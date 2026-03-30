import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { v4 as uuidv4 } from "uuid";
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

type PushPromptInput = z.infer<typeof PushPromptSchema>;
type PullResultsInput = z.infer<typeof PullResultsSchema>;
type ListPromptsInput = z.infer<typeof ListPromptsSchema>;

export function registerPromptTools(server: McpServer): void {
  // --- vpc_push_prompt ---
  server.registerTool(
    "vpc_push_prompt",
    {
      title: "Push Prompt to VPC",
      description: `Push a prompt or instruction from local Claude to the VPC context store, tagged for a specific project/session.

Args:
  - project_id (string): Project identifier (e.g. "webapp-v2")
  - prompt_name (string): Human-readable label for the prompt
  - content (string): Full prompt text / instructions
  - priority (enum): "immediate", "queued", or "reference" (default: "queued")
  - target_session (string?): Optional TMUX session name to auto-dispatch to
  - metadata (object?): Optional { tags: string[], notes: string }

Returns:
  - prompt_id: UUID of the stored prompt
  - status: "stored" or "dispatched" (dispatched if target_session was set and send succeeded)
  - target_session: session name or null`,
      inputSchema: PushPromptSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PushPromptInput) => {
      // Ensure project exists
      upsertProject(params.project_id);

      const promptId = uuidv4();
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

      // If target_session is specified and priority is immediate, dispatch now
      if (params.target_session && params.priority === "immediate") {
        try {
          await sendToTmuxPane(params.target_session, 0, params.content, true);
          status = "dispatched";
        } catch {
          // Store succeeded, dispatch failed — still return stored
          status = "stored";
        }
      }

      const output = {
        prompt_id: promptId,
        status,
        target_session: params.target_session ?? null,
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_pull_results ---
  server.registerTool(
    "vpc_pull_results",
    {
      title: "Pull Results from VPC",
      description: `Pull execution results, logs, and outputs from VPC for a specific prompt or the latest prompt in a project.

Args:
  - project_id (string): Project identifier
  - prompt_id (string?): Specific prompt UUID, or omit for latest
  - include_logs (boolean): Include execution logs (default: true)
  - include_files (boolean): Include output file listing (default: false)
  - max_log_lines (number): Max log lines to return (default: 200, max: 2000)

Returns:
  - prompt_id, status, result_summary, logs, output_files, completed_at`,
      inputSchema: PullResultsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: PullResultsInput) => {
      const prompt = params.prompt_id
        ? getPrompt(params.prompt_id)
        : getLatestPrompt(params.project_id);

      if (!prompt) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: params.prompt_id
                ? `No prompt found with ID '${params.prompt_id}'`
                : `No prompts found for project '${params.project_id}'`,
            },
          ],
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

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_list_prompts ---
  server.registerTool(
    "vpc_list_prompts",
    {
      title: "List VPC Prompts",
      description: `List all prompts in the VPC context store, filterable by project, status, and tags.

Args:
  - project_id (string?): Filter by project
  - status (enum): Filter by status: "pending", "running", "completed", "failed", "all" (default: "all")
  - tags (string[]?): Filter by tags (OR match)
  - limit (number): Max results (default: 20, max: 100)
  - offset (number): Pagination offset (default: 0)

Returns:
  - prompts: array of { prompt_id, project_id, prompt_name, status, created_at, priority }
  - total: total count
  - has_more: boolean`,
      inputSchema: ListPromptsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListPromptsInput) => {
      const { prompts, total } = listPrompts(
        params.project_id ?? null,
        params.status ?? null,
        params.tags ?? null,
        params.limit,
        params.offset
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

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );
}
