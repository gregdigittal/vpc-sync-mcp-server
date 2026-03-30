import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import express from "express";
import { DEFAULT_PORT, DEFAULT_BIND, API_KEY, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS } from "./constants.js";
import { closeDb } from "./services/database.js";
import { registerPromptTools } from "./tools/prompts.js";
import { registerSessionTools } from "./tools/sessions.js";
import { registerContextTools } from "./tools/context.js";
import { registerFileTools } from "./tools/files.js";
import { registerWorkflowTools } from "./tools/workflow.js";

// --- Rate limiter ---
const requestCounts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientIp: string): boolean {
  const now = Date.now();
  const entry = requestCounts.get(clientIp);

  if (!entry || now > entry.resetAt) {
    requestCounts.set(clientIp, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }

  entry.count++;
  return entry.count <= RATE_LIMIT_MAX;
}

// --- Server setup ---
function createServer(): McpServer {
  const server = new McpServer({
    name: "vpc-sync-mcp-server",
    version: "1.0.0",
  });

  registerPromptTools(server);
  registerSessionTools(server);
  registerContextTools(server);
  registerFileTools(server);
  registerWorkflowTools(server);

  return server;
}

// --- HTTP transport ---
async function runHTTP(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  // Track sessions for stateful connections
  const sessions = new Map<string, { server: McpServer; transport: StreamableHTTPServerTransport }>();

  // Health check
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", server: "vpc-sync-mcp-server", version: "1.0.0" });
  });

  // MCP endpoint - POST (main requests)
  app.post("/mcp", async (req, res) => {
    // Auth check
    if (API_KEY) {
      const authHeader = req.headers.authorization;
      if (!authHeader || authHeader !== `Bearer ${API_KEY}`) {
        res.status(401).json({ error: "Unauthorized. Provide Authorization: Bearer <key>" });
        return;
      }
    }

    // Rate limit
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: "Rate limit exceeded. Max 100 requests per minute." });
      return;
    }

    try {
      const sessionId = req.headers["mcp-session-id"] as string | undefined;

      if (sessionId && sessions.has(sessionId)) {
        // Existing session
        const session = sessions.get(sessionId)!;
        await session.transport.handleRequest(req, res, req.body);
      } else {
        // New session - create server and transport
        const server = createServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          enableJsonResponse: true,
        });

        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid && sessions.has(sid)) {
            sessions.delete(sid);
            server.close();
          }
        };

        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);

        const sid = transport.sessionId;
        if (sid) {
          sessions.set(sid, { server, transport });
        }
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("MCP request error:", msg);
      if (!res.headersSent) {
        res.status(500).json({ error: "Internal server error" });
      }
    }
  });

  // MCP endpoint - GET (SSE stream for notifications)
  app.get("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      await session.transport.handleRequest(req, res);
    } else {
      res.status(400).json({ error: "No valid session. Send an initialize request first via POST." });
    }
  });

  // MCP endpoint - DELETE (session cleanup)
  app.delete("/mcp", async (req, res) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      await session.transport.handleRequest(req, res);
      sessions.delete(sessionId);
      session.server.close();
    } else {
      res.status(200).json({ status: "ok" });
    }
  });

  const port = parseInt(process.env.PORT || String(DEFAULT_PORT));
  const bind = process.env.BIND || DEFAULT_BIND;

  const httpServer = app.listen(port, bind, () => {
    console.error(`vpc-sync-mcp-server running on http://${bind}:${port}/mcp`);
    console.error(`Health check: http://${bind}:${port}/health`);
    if (API_KEY) {
      console.error("Auth: Bearer token required");
    } else {
      console.error("WARNING: No VPC_SYNC_API_KEY set — running without auth");
    }
  });

  const shutdown = (): void => {
    console.error("\nShutting down...");
    for (const [, session] of sessions) {
      session.transport.close();
      session.server.close();
    }
    httpServer.close(() => {
      closeDb();
      console.error("Server stopped.");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// --- stdio transport ---
async function runStdio(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("vpc-sync-mcp-server running on stdio");

  process.on("SIGINT", () => {
    closeDb();
    process.exit(0);
  });
}

// --- Main ---
const transport = process.env.TRANSPORT || "http";
if (transport === "stdio") {
  runStdio().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
  });
} else {
  runHTTP().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
  });
}
