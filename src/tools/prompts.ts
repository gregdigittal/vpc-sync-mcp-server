import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  PushPromptSchema,
  PullResultsSchema,
  ListPromptsSchema,
} from "../schemas/tools.js";
import {
  upsertProject,
  insertPrompt,
  getPrompt,
  getLatestPrompt,
  listPrompts,
} from "../services/database.js";
import { sendToTmuxPane } from "../services/tmux.js";
import { logTool, logToolResult } from "../log.js";

type PushPromptInput = z.infer<typeof PushPromptSchema>;
type PullResultsInput = z.infer<typeof PullResultsSchema>;
type ListPromptsInput = z.infer<typeof ListPromptsSchema>;

export function registerPromptTools(server: McpServer): void {
  server.registerTool(
    "vpc_push_prompt",
    {
      title: "Push Prompt to VPC",
      description:
        "Push a prompt or instruction from local Claude to the VPC context store, tagged for a specific project/session. If target_session is set and priority is 'immediate', dispatches to that TMUX session.",
      inputSchema: PushPromptSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PushPromptInput) => {
      logTool("vpc_push_prompt", {
        project_id: params.project_id,
        prompt_name: params.prompt_name,
        priority: params.priority,
        target_session: params.target_session ?? "(none)",
      });

      try {
        upsertProject(params.project_id);

        const promptId = crypto.randomUUID();
        let status = "stored";

        insertPrompt({
          prompt_id: promptId,
          project_id: params.project_id,
          prompt_name: params.prompt_name,
          content: params.content,
          priority: params.priority,
          status: "pending",
          target_session: params.target_session ?? null,
          metadata_json: params.metadata ? JSON.stringify(params.metadata) : null,
        });

        if (params.target_session && params.priority === "immediate") {
          try {
            await sendToTmuxPane(params.target_session, 0, params.content, true);
            status = "dispatched";
          } catch {
            status = "stored";
          }
        }

        const output = {
          prompt_id: promptId,
          status,
          target_session: params.target_session ?? null,
        };

        logToolResult("vpc_push_prompt", true, `id=${promptId} status=${status}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_push_prompt", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_pull_results",
    {
      title: "Pull Results from VPC",
      description:
        "Pull execution results, logs, and outputs from VPC for a specific prompt or the latest prompt in a project.",
      inputSchema: PullResultsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PullResultsInput) => {
      logTool("vpc_pull_results", {
        project_id: params.project_id,
        prompt_id: params.prompt_id ?? "(latest)",
      });

      try {
        const prompt = params.prompt_id
          ? getPrompt(params.prompt_id)
          : getLatestPrompt(params.project_id);

        if (!prompt) {
          const msg = params.prompt_id
            ? `No prompt found with ID '${params.prompt_id}'`
            : `No prompts found for project '${params.project_id}'`;
          logToolResult("vpc_pull_results", false, msg);
          return {
            isError: true,
            content: [{ type: "text" as const, text: msg }],
          };
        }

        let logs: string[] = [];
        if (params.include_logs && prompt.logs_json) {
          try {
            const allLogs = JSON.parse(prompt.logs_json) as string[];
            logs = allLogs.slice(-params.max_log_lines);
          } catch {
            logs = [];
          }
        }

        let outputFiles: Array<{ name: string; path: string; size: number }> = [];
        if (params.include_files && prompt.output_files_json) {
          try {
            outputFiles = JSON.parse(prompt.output_files_json);
          } catch {
            outputFiles = [];
          }
        }

        const output = {
          prompt_id: prompt.prompt_id,
          status: prompt.status,
          result_summary: prompt.result_summary ?? "",
          logs,
          output_files: outputFiles,
          completed_at: prompt.completed_at,
        };

        logToolResult("vpc_pull_results", true, `status=${prompt.status}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_pull_results", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_list_prompts",
    {
      title: "List VPC Prompts",
      description:
        "List all prompts in the VPC context store, filterable by project, status, and tags.",
      inputSchema: ListPromptsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListPromptsInput) => {
      logTool("vpc_list_prompts", {
        project_id: params.project_id ?? "(all)",
        status: params.status ?? "all",
      });

      try {
        const { prompts, total } = listPrompts(
          params.project_id ?? null,
          params.status ?? null,
          params.tags ?? null,
          params.limit,
          params.offset,
        );

        const output = {
          prompts: prompts.map((p) => ({
            prompt_id: p.prompt_id,
            project_id: p.project_id,
            prompt_name: p.prompt_name,
            status: p.status,
            created_at: p.created_at,
            priority: p.priority,
          })),
          total,
          has_more: total > params.offset + prompts.length,
        };

        logToolResult("vpc_list_prompts", true, `count=${prompts.length} total=${total}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_list_prompts", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );
}
