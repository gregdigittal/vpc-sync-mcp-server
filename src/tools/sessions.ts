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

type ListSessionsInput = z.infer<typeof ListSessionsSchema>;
type SessionCaptureInput = z.infer<typeof SessionCaptureSchema>;
type SendToSessionInput = z.infer<typeof SendToSessionSchema>;

export function registerSessionTools(server: McpServer): void {
  // --- vpc_list_sessions ---
  server.registerTool(
    "vpc_list_sessions",
    {
      title: "List TMUX Sessions",
      description: `List all active TMUX sessions on the VPC with their status, window count, and pane count.

Args:
  - filter (string?): Optional name pattern to filter sessions

Returns:
  - sessions: array of { name, created, attached, windows, panes }`,
      inputSchema: ListSessionsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListSessionsInput) => {
      const sessions = await listTmuxSessions(params.filter);

      const output = { sessions };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_session_capture ---
  server.registerTool(
    "vpc_session_capture",
    {
      title: "Capture TMUX Pane",
      description: `Capture the current visible content and scrollback buffer from a TMUX session pane. Useful for checking Claude Code output.

Args:
  - session_name (string): TMUX session name
  - pane_index (number): Pane index within the session (default: 0)
  - history_lines (number): Lines of scrollback to capture (default: 500, max: 5000)

Returns:
  - session_name, pane_content (captured text), captured_at (ISO timestamp)`,
      inputSchema: SessionCaptureSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: SessionCaptureInput) => {
      const content = await captureTmuxPane(
        params.session_name,
        params.pane_index,
        params.history_lines
      );

      const output = {
        session_name: params.session_name,
        pane_content: content,
        captured_at: new Date().toISOString(),
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_send_to_session ---
  server.registerTool(
    "vpc_send_to_session",
    {
      title: "Send to TMUX Session",
      description: `Send a command or text to a specific TMUX pane. Used to dispatch prompts to Claude Code sessions. Input is sanitized to prevent shell escape sequences.

Args:
  - session_name (string): TMUX session name
  - pane_index (number): Pane index (default: 0)
  - text (string): Text or command to send
  - press_enter (boolean): Press Enter after sending (default: true)

Returns:
  - sent: boolean, session_name, timestamp`,
      inputSchema: SendToSessionSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (params: SendToSessionInput) => {
      await sendToTmuxPane(
        params.session_name,
        params.pane_index,
        params.text,
        params.press_enter
      );

      const output = {
        sent: true,
        session_name: params.session_name,
        timestamp: new Date().toISOString(),
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );
}
