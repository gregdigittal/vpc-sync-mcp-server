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
import type { ProjectContext } from "../types.js";

type SyncContextInput = z.infer<typeof SyncContextSchema>;
type ListProjectsInput = z.infer<typeof ListProjectsSchema>;

export function registerContextTools(server: McpServer): void {
  // --- vpc_sync_context ---
  server.registerTool(
    "vpc_sync_context",
    {
      title: "Sync Project Context",
      description: `Push or pull a structured project context blob between local Claude and VPC. Context includes description, requirements, architecture notes, key decisions, file manifest, and environment config.

Args:
  - project_id (string): Project identifier
  - direction (enum): "push" or "pull"
  - context (object?): Required for push. Shape: { description, requirements[], architecture_notes, key_decisions[], file_manifest[], environment[] }

Returns (push):
  - project_id, status: "synced", last_updated

Returns (pull):
  - project_id, context (full blob), last_updated, synced_from`,
      inputSchema: SyncContextSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: SyncContextInput) => {
      if (params.direction === "push") {
        if (!params.context) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Error: 'context' is required when direction is 'push'.",
              },
            ],
          };
        }

        const project = upsertProject(
          params.project_id,
          params.context.description,
          JSON.stringify(params.context)
        );

        const output = {
          project_id: project.project_id,
          status: "synced" as const,
          last_updated: project.updated_at,
        };

        return {
          content: [
            { type: "text" as const, text: JSON.stringify(output, null, 2) },
          ],
          structuredContent: output,
        };
      } else {
        // pull
        const project = getProject(params.project_id);
        if (!project) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `No project found with ID '${params.project_id}'. Use vpc_list_projects to see available projects.`,
              },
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

        return {
          content: [
            { type: "text" as const, text: JSON.stringify(output, null, 2) },
          ],
          structuredContent: output,
        };
      }
    }
  );

  // --- vpc_list_projects ---
  server.registerTool(
    "vpc_list_projects",
    {
      title: "List VPC Projects",
      description: `List all projects with context stored on the VPC, including prompt counts and active TMUX sessions.

Args:
  - limit (number): Max results (default: 20, max: 100)
  - offset (number): Pagination offset (default: 0)

Returns:
  - projects: array of { project_id, description, last_updated, prompt_count, active_sessions }
  - total, has_more`,
      inputSchema: ListProjectsSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListProjectsInput) => {
      const { projects, total } = listProjects(params.limit, params.offset);

      // Get tmux sessions to match against projects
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
              s.name.toLowerCase().includes(p.project_id.toLowerCase())
            )
            .map((s) => s.name),
        })),
        total,
        has_more: total > params.offset + projects.length,
      };

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(output, null, 2) },
        ],
        structuredContent: output,
      };
    }
  );
}
