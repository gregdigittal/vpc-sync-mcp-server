import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import {
  DEFAULT_PORT,
  DEFAULT_BIND,
  API_KEY,
  SERVER_VERSION,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
} from "./constants.js";
import { closeDb } from "./services/database.js";
import { registerPromptTools } from "./tools/prompts.js";
import { registerSessionTools } from "./tools/sessions.js";
import { registerContextTools } from "./tools/context.js";
import { registerFileTools } from "./tools/files.js";
import { registerWorkflowTools } from "./tools/workflow.js";
import { log } from "./log.js";

// --- Global error handlers ---
process.on("uncaughtException", (err) => {
  log("ERROR", `Uncaught exception: ${err.message}\n${err.stack}`);
});
process.on("unhandledRejection", (reason) => {
  log("ERROR", `Unhandled rejection: ${reason}`);
});
process.on("exit", (code) => {
  log("INFO", `Process exit with code ${code}`);
});

// --- Rate limiter ---
const requestCounts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientIp: string): boolean {
  const now = Date.now();
  const entry = requestCounts.get(clientIp);

  if (!entry || now > entry.resetAt) {
    requestCounts.set(clientIp, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }

  entry.count++;
  return entry.count <= RATE_LIMIT_MAX;
}

// --- Tool count for health endpoint ---
const TOOL_COUNT = 13;

// --- Server factory ---
function createServer(): McpServer {
  const server = new McpServer({
    name: "vpc-sync-mcp-server",
    version: SERVER_VERSION,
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

  // Session tracking
  const sessions = new Map<
    string,
    { server: McpServer; transport: StreamableHTTPServerTransport }
  >();

  // Request logger middleware
  app.use((req, _res, next) => {
    const sessionId = req.headers["mcp-session-id"] || "(new)";
    log(
      "INFO",
      `HTTP ${req.method} ${req.path} session=${sessionId} content-type=${req.headers["content-type"] || "-"}`,
    );
    next();
  });

  // Health endpoint
  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      server: "vpc-sync-mcp-server",
      version: SERVER_VERSION,
      tools: TOOL_COUNT,
      sessions: sessions.size,
      uptime: process.uptime(),
    });
  });

  // Auth middleware for /mcp
  function checkAuth(
    req: express.Request,
    res: express.Response,
  ): boolean {
    if (!API_KEY) return true;
    const authHeader = req.headers.authorization;
    if (!authHeader || authHeader !== `Bearer ${API_KEY}`) {
      log("WARN", `Auth failed from ${req.ip || req.socket.remoteAddress}`);
      res
        .status(401)
        .json({ error: "Unauthorized. Provide Authorization: Bearer <key>" });
      return false;
    }
    return true;
  }

  // POST /mcp — main request handler
  app.post("/mcp", async (req, res) => {
    if (!checkAuth(req, res)) return;

    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    if (!checkRateLimit(clientIp)) {
      log("WARN", `Rate limit exceeded for ${clientIp}`);
      res.status(429).json({ error: "Rate limit exceeded." });
      return;
    }

    try {
      const sessionId = req.headers["mcp-session-id"] as string | undefined;

      if (sessionId && sessions.has(sessionId)) {
        // Existing session
        const session = sessions.get(sessionId)!;
        await session.transport.handleRequest(req, res, req.body);
      } else {
        // New session — create server + transport
        const server = createServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
        });

        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid && sessions.has(sid)) {
            log("INFO", `Session closed: ${sid}`);
            sessions.delete(sid);
            server.close();
          }
        };

        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);

        const sid = transport.sessionId;
        if (sid) {
          sessions.set(sid, { server, transport });
          log("INFO", `New session created: ${sid}`);
        }
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      log("ERROR", `MCP POST error: ${msg}`);
      if (!res.headersSent) {
        res.status(500).json({ error: "Internal server error" });
      }
    }
  });

  // GET /mcp — SSE stream for server-to-client notifications
  app.get("/mcp", async (req, res) => {
    if (!checkAuth(req, res)) return;

    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      await session.transport.handleRequest(req, res);
    } else {
      res.status(400).json({
        error: "No valid session. Send an initialize request first via POST.",
      });
    }
  });

  // DELETE /mcp — session cleanup
  app.delete("/mcp", async (req, res) => {
    if (!checkAuth(req, res)) return;

    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    if (sessionId && sessions.has(sessionId)) {
      const session = sessions.get(sessionId)!;
      await session.transport.handleRequest(req, res);
      sessions.delete(sessionId);
      session.server.close();
      log("INFO", `Session deleted via DELETE: ${sessionId}`);
    } else {
      res.status(200).json({ status: "ok" });
    }
  });

  const port = parseInt(process.env.PORT || String(DEFAULT_PORT));
  const bind = process.env.BIND || DEFAULT_BIND;

  const httpServer = app.listen(port, bind, () => {
    log("INFO", `vpc-sync-mcp-server v${SERVER_VERSION} started`);
    log("INFO", `Listening on http://${bind}:${port}/mcp`);
    log("INFO", `Health check: http://${bind}:${port}/health`);
    log("INFO", `Tools registered: ${TOOL_COUNT}`);
    if (API_KEY) {
      log("INFO", "Auth: Bearer token required");
    } else {
      log("WARN", "No VPC_SYNC_API_KEY set — running WITHOUT auth");
    }
  });

  // Graceful shutdown
  const shutdown = (): void => {
    log("INFO", "Shutting down...");
    for (const [sid, session] of sessions) {
      log("INFO", `Closing session ${sid}`);
      session.transport.close();
      session.server.close();
    }
    httpServer.close(() => {
      closeDb();
      log("INFO", "Server stopped.");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// --- Main ---
runHTTP().catch((error) => {
  log("ERROR", `Fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
