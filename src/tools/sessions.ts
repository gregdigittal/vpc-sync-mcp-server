import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ListSessionsSchema,
  SessionCaptureSchema,
  SendToSessionSchema,
} from "../schemas/tools.js";
import {
  listTmuxSessions,
  captureTmuxPane,
  sendToTmuxPane,
} from "../services/tmux.js";
import { logTool, logToolResult } from "../log.js";

type ListSessionsInput = z.infer<typeof ListSessionsSchema>;
type SessionCaptureInput = z.infer<typeof SessionCaptureSchema>;
type SendToSessionInput = z.infer<typeof SendToSessionSchema>;

export function registerSessionTools(server: McpServer): void {
  server.registerTool(
    "vpc_list_sessions",
    {
      title: "List TMUX Sessions",
      description:
        "List all active TMUX sessions on the VPC with their status, window count, and pane count.",
      inputSchema: ListSessionsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListSessionsInput) => {
      logTool("vpc_list_sessions", { filter: params.filter ?? "(none)" });

      try {
        const sessions = await listTmuxSessions(params.filter);
        const output = { sessions };

        logToolResult("vpc_list_sessions", true, `count=${sessions.length}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_list_sessions", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_session_capture",
    {
      title: "Capture TMUX Pane",
      description:
        "Capture the current visible content and scrollback buffer from a TMUX session pane.",
      inputSchema: SessionCaptureSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: SessionCaptureInput) => {
      logTool("vpc_session_capture", {
        session_name: params.session_name,
        pane_index: params.pane_index,
        history_lines: params.history_lines,
      });

      try {
        const content = await captureTmuxPane(
          params.session_name,
          params.pane_index,
          params.history_lines,
        );

        const output = {
          session_name: params.session_name,
          pane_content: content,
          captured_at: new Date().toISOString(),
        };

        logToolResult("vpc_session_capture", true, `lines=${content.split("\n").length}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_session_capture", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_send_to_session",
    {
      title: "Send to TMUX Session",
      description:
        "Send a command or text to a specific TMUX pane. Used to dispatch prompts to Claude Code sessions.",
      inputSchema: SendToSessionSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (params: SendToSessionInput) => {
      logTool("vpc_send_to_session", {
        session_name: params.session_name,
        pane_index: params.pane_index,
        text_length: params.text.length,
        press_enter: params.press_enter,
      });

      try {
        await sendToTmuxPane(
          params.session_name,
          params.pane_index,
          params.text,
          params.press_enter,
        );

        const output = {
          sent: true,
          session_name: params.session_name,
          timestamp: new Date().toISOString(),
        };

        logToolResult("vpc_send_to_session", true);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_send_to_session", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );
}
