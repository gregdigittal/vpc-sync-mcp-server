import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ReadFileSchema,
  WriteFileSchema,
  ListDirSchema,
} from "../schemas/tools.js";
import {
  readVpcFile,
  writeVpcFile,
  listDirectory,
} from "../services/filesystem.js";
import { logTool, logToolResult } from "../log.js";

type ReadFileInput = z.infer<typeof ReadFileSchema>;
type WriteFileInput = z.infer<typeof WriteFileSchema>;
type ListDirInput = z.infer<typeof ListDirSchema>;

export function registerFileTools(server: McpServer): void {
  server.registerTool(
    "vpc_read_file",
    {
      title: "Read VPC File",
      description:
        "Read a file from the VPC filesystem. All paths must be within the configured base directory.",
      inputSchema: ReadFileSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ReadFileInput) => {
      logTool("vpc_read_file", { path: params.path, encoding: params.encoding });

      try {
        const { content, sizeBytes } = await readVpcFile(
          params.path,
          params.max_size_kb,
          params.encoding,
        );

        const output = {
          path: params.path,
          content,
          size_bytes: sizeBytes,
          encoding: params.encoding,
        };

        logToolResult("vpc_read_file", true, `${sizeBytes} bytes`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_read_file", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_write_file",
    {
      title: "Write VPC File",
      description:
        "Write a file to the VPC filesystem. All paths must be within the configured base directory.",
      inputSchema: WriteFileSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: WriteFileInput) => {
      logTool("vpc_write_file", { path: params.path, encoding: params.encoding });

      try {
        const { sizeBytes } = await writeVpcFile(
          params.path,
          params.content,
          params.encoding,
          params.create_dirs,
        );

        const output = {
          path: params.path,
          size_bytes: sizeBytes,
          status: "written" as const,
        };

        logToolResult("vpc_write_file", true, `${sizeBytes} bytes`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_write_file", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );

  server.registerTool(
    "vpc_list_dir",
    {
      title: "List VPC Directory",
      description:
        "List directory contents on the VPC filesystem. All paths must be within the configured base directory.",
      inputSchema: ListDirSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListDirInput) => {
      logTool("vpc_list_dir", { path: params.path, recursive: params.recursive });

      try {
        const entries = await listDirectory(
          params.path,
          params.recursive,
          params.max_depth,
          params.pattern,
        );

        const output = { path: params.path, entries };

        logToolResult("vpc_list_dir", true, `entries=${entries.length}`);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        logToolResult("vpc_list_dir", false, msg);
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Error: ${msg}` }],
        };
      }
    },
  );
}
