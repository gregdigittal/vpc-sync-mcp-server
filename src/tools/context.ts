import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { SyncContextSchema, ListProjectsSchema } from "../schemas/tools.js";
import {
  upsertProject,
  getProject,
  listProjects,
  getPromptCountForProject,
} from "../services/database.js";
import { listTmuxSessions } from "../services/tmux.js";
import { logTool, logToolResult } from "../log.js";
import type { ProjectContext } from "../types.js";

type SyncContextInput = z.infer<typeof SyncContextSchema>;
type ListProjectsInput = z.infer<typeof ListProjectsSchema>;

export function registerContextTools(server: McpServer): void {
  server.registerTool(
    "vpc_sync_context",
    {
      title: "Sync Project Context",
      description:
        "Push or pull a structured project context blob between local Claude and VPC. Context includes description, requirements, architecture notes, key decisions, file manifest, and environment config.",
      inputSchema: SyncContextSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: SyncContextInput) => {
      logTool("vpc_sync_context", {
        project_id: params.project_id,
        direction: params.direction,
      });

      try {
        if (params.direction === "push") {
          if (!params.context) {
            logToolResult("vpc_sync_context", false, "missing context for push");
            return {
              isError: true,
              content: [
                { type: "text" as const, text: "Error: 'context' is required when direction is 'push'." },
              ],
            };
          }

          const project = upsertProject(
            params.project_id,
            params.context.description,
            JSON.stringify(params.context),
          );

          const output = {
            project_id: project.project_id,
            status: "synced" as const,
            last_updated: project.updated_at,
          };

          logToolResult("vpc_sync_context", true, "pushed");
          return {
            content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
          };
        }

        // pull
        const project = getProject(params.project_id);
        if (!project) {
          logToolResult("vpc_sync_context", false, "project not found");
          return {
            isError: true,
            content: [
              { type: "text" as const, text: `No project found with ID '${params.project_id}'.` },
            ],
          };
        }

        let context: ProjectContext | null = null;
        if (project.context_json) {
          try {
            context = JSON.parse(project.context_json) as ProjectContext;
          } catch {
            context = null;
          }
        }

        const output = {
          project_id: project.project_id,
          context,
          last_updated: project.updated_at,
          synced_from: "vpc" as const,
        };

        logToolResult("vpc_sync_context", true, "pulled");
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_sync_context", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_list_projects",
    {
      title: "List VPC Projects",
      description:
        "List all projects with context stored on the VPC, including prompt counts and active TMUX sessions.",
      inputSchema: ListProjectsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListProjectsInput) => {
      logTool("vpc_list_projects", { limit: params.limit, offset: params.offset });

      try {
        const { projects, total } = listProjects(params.limit, params.offset);

        let sessions: Awaited<ReturnType<typeof listTmuxSessions>> = [];
        try {
          sessions = await listTmuxSessions();
        } catch {
          // tmux not running
        }

        const output = {
          projects: projects.map((p) => ({
            project_id: p.project_id,
            description: p.description,
            last_updated: p.updated_at,
            prompt_count: getPromptCountForProject(p.project_id),
            active_sessions: sessions
              .filter((s) =>
                s.name.toLowerCase().includes(p.project_id.toLowerCase()),
              )
              .map((s) => s.name),
          })),
          total,
          has_more: total > params.offset + projects.length,
        };

        logToolResult("vpc_list_projects", true, `count=${projects.length}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_list_projects", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );
}
