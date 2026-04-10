/**
 * Central logging — all output goes to stdout so it's captured by tee / tmux.
 * stderr is reserved for MCP protocol messages from the SDK.
 */
export function log(level: "INFO" | "WARN" | "ERROR", message: string): void {
  const ts = new Date().toISOString();
  console.log(`[${ts}] [${level}] ${message}`);
}

export function logTool(toolName: string, args: Record<string, unknown>): void {
  const summary = Object.entries(args)
    .map(([k, v]) => {
      const val = typeof v === "string" && v.length > 80 ? v.slice(0, 80) + "..." : v;
      return `${k}=${JSON.stringify(val)}`;
    })
    .join(" ");
  log("INFO", `TOOL ${toolName} ${summary}`);
}

export function logToolResult(toolName: string, ok: boolean, detail?: string): void {
  const status = ok ? "OK" : "ERR";
  log(ok ? "INFO" : "ERROR", `TOOL ${toolName} → ${status}${detail ? ` ${detail}` : ""}`);
}
