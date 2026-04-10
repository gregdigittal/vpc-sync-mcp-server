import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DispatchWorkflowSchema } from "../schemas/tools.js";
import {
  upsertProject,
  insertPrompt,
  getRecentPrompts,
} from "../services/database.js";
import { listTmuxSessions, sendToTmuxPane } from "../services/tmux.js";
import { writeVpcFile } from "../services/filesystem.js";
import { logTool, logToolResult } from "../log.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

type DispatchWorkflowInput = z.infer<typeof DispatchWorkflowSchema>;

export function registerWorkflowTools(server: McpServer): void {
  server.registerTool(
    "vpc_dispatch_workflow",
    {
      title: "Dispatch Workflow to VPC",
      description:
        "Dispatch a multi-step workflow: store a prompt, optionally write supporting files, and send the prompt to a target TMUX session running Claude Code.",
      inputSchema: DispatchWorkflowSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (params: DispatchWorkflowInput) => {
      logTool("vpc_dispatch_workflow", {
        project_id: params.project_id,
        prompt_name: params.prompt_name,
        target_session: params.target_session,
        auto_send: params.auto_send,
        files: params.supporting_files?.length ?? 0,
      });

      try {
        upsertProject(params.project_id);

        // Write supporting files
        const filesWritten: string[] = [];
        if (params.supporting_files) {
          for (const file of params.supporting_files) {
            await writeVpcFile(file.path, file.content, "utf8", true);
            filesWritten.push(file.path);
          }
        }

        // Store prompt
        const promptId = crypto.randomUUID();
        insertPrompt({
          prompt_id: promptId,
          project_id: params.project_id,
          prompt_name: params.prompt_name,
          content: params.prompt_content,
          priority: "immediate",
          status: params.auto_send ? "running" : "pending",
          target_session: params.target_session,
          metadata_json: null,
        });

        // Dispatch to TMUX if auto_send
        let dispatched = false;
        if (params.auto_send) {
          try {
            await sendToTmuxPane(params.target_session, 0, params.prompt_content, true);
            dispatched = true;
          } catch {
            dispatched = false;
          }
        }

        const output = {
          prompt_id: promptId,
          files_written: filesWritten,
          dispatched,
          session_name: params.target_session,
        };

        logToolResult("vpc_dispatch_workflow", true, `dispatched=${dispatched}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_dispatch_workflow", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_get_status",
    {
      title: "VPC Status Overview",
      description:
        "Get a holistic status view of the VPC: all TMUX sessions, recent prompts, disk usage, and uptime. Takes no arguments.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      logTool("vpc_get_status", {});

      try {
        // Get sessions
        let sessions: Array<{
          name: string;
          attached: boolean;
          active_prompt: string | null;
        }> = [];
        try {
          const tmuxSessions = await listTmuxSessions();
          sessions = tmuxSessions.map((s) => ({
            name: s.name,
            attached: s.attached,
            active_prompt: null,
          }));
        } catch {
          // tmux not running
        }

        // Get recent prompts
        const recentPrompts = getRecentPrompts(10).map((p) => ({
          prompt_id: p.prompt_id,
          project_id: p.project_id,
          status: p.status,
          name: p.prompt_name,
        }));

        // Get disk usage
        let diskUsage = { total: "unknown", available: "unknown" };
        try {
          const { stdout } = await execFileAsync("df", [
            "-h",
            "--output=size,avail",
            "/",
          ]);
          const lines = stdout.trim().split("\n");
          if (lines.length >= 2) {
            const parts = lines[1].trim().split(/\s+/);
            diskUsage = {
              total: parts[0] || "unknown",
              available: parts[1] || "unknown",
            };
          }
        } catch {
          // ignore
        }

        // Get uptime
        let uptime = "unknown";
        try {
          const { stdout } = await execFileAsync("uptime", ["-p"]);
          uptime = stdout.trim();
        } catch {
          // ignore
        }

        const output = {
          sessions,
          recent_prompts: recentPrompts,
          disk_usage: diskUsage,
          uptime,
        };

        logToolResult("vpc_get_status", true, `sessions=${sessions.length}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_get_status", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );
}
