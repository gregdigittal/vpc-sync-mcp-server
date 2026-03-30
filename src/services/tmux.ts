import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { TmuxSession } from "../types.js";

const execFileAsync = promisify(execFile);

/**
 * List all tmux sessions with metadata.
 */
export async function listTmuxSessions(
  filter?: string
): Promise<TmuxSession[]> {
  try {
    const { stdout } = await execFileAsync("tmux", [
      "list-sessions",
      "-F",
      "#{session_name}\t#{session_created}\t#{session_attached}\t#{session_windows}",
    ]);

    const sessions: TmuxSession[] = [];

    for (const line of stdout.trim().split("\n")) {
      if (!line.trim()) continue;
      const [name, created, attached, windows] = line.split("\t");

      if (filter && !name.includes(filter)) continue;

      // Get pane count for this session
      let panes = 1;
      try {
        const { stdout: paneOut } = await execFileAsync("tmux", [
          "list-panes",
          "-t",
          name,
          "-F",
          "#{pane_index}",
        ]);
        panes = paneOut.trim().split("\n").length;
      } catch {
        // ignore
      }

      sessions.push({
        name,
        created: new Date(parseInt(created) * 1000).toISOString(),
        attached: attached === "1",
        windows: parseInt(windows) || 1,
        panes,
      });
    }

    return sessions;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("no server running") || msg.includes("no sessions")) {
      return [];
    }
    throw new Error(`Failed to list tmux sessions: ${msg}`);
  }
}

/**
 * Capture scrollback buffer content from a tmux pane.
 */
export async function captureTmuxPane(
  sessionName: string,
  paneIndex: number,
  historyLines: number
): Promise<string> {
  try {
    const target = `${sessionName}:.${paneIndex}`;
    const { stdout } = await execFileAsync("tmux", [
      "capture-pane",
      "-t",
      target,
      "-p",
      "-S",
      `-${historyLines}`,
    ]);
    return stdout;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to capture pane ${sessionName}:${paneIndex}: ${msg}`
    );
  }
}

/**
 * Send text to a tmux pane. Uses send-keys for safety.
 * Input is sanitized to prevent shell injection.
 */
export async function sendToTmuxPane(
  sessionName: string,
  paneIndex: number,
  text: string,
  pressEnter: boolean
): Promise<void> {
  // Sanitize: strip control characters except standard whitespace
  const sanitized = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

  const target = `${sessionName}:.${paneIndex}`;
  const args = ["send-keys", "-t", target, sanitized];
  if (pressEnter) {
    args.push("Enter");
  }

  try {
    await execFileAsync("tmux", args);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to send to ${target}: ${msg}`);
  }
}
