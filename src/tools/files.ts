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

type ReadFileInput = z.infer<typeof ReadFileSchema>;
type WriteFileInput = z.infer<typeof WriteFileSchema>;
type ListDirInput = z.infer<typeof ListDirSchema>;

export function registerFileTools(server: McpServer): void {
  // --- vpc_read_file ---
  server.registerTool(
    "vpc_read_file",
    {
      title: "Read VPC File",
      description: `Read a file from the VPC filesystem. All paths must be within the configured base directory. Use for pulling code, configs, or outputs back to local Claude.

Args:
  - path (string): Absolute path on VPC
  - max_size_kb (number): Max file size in KB (default: 500, max: 5000)
  - encoding (enum): "utf8" or "base64" (default: "utf8")

Returns:
  - path, content, size_bytes, encoding`,
      inputSchema: ReadFileSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ReadFileInput) => {
      const { content, sizeBytes } = await readVpcFile(
        params.path,
        params.max_size_kb,
        params.encoding
      );

      const output = {
        path: params.path,
        content,
        size_bytes: sizeBytes,
        encoding: params.encoding,
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_write_file ---
  server.registerTool(
    "vpc_write_file",
    {
      title: "Write VPC File",
      description: `Write a file to the VPC filesystem. All paths must be within the configured base directory. Use for pushing scripts, configs, or prompts.

Args:
  - path (string): Absolute path to write
  - content (string): File content
  - encoding (enum): "utf8" or "base64" (default: "utf8")
  - create_dirs (boolean): Create parent directories if missing (default: true)

Returns:
  - path, size_bytes, status: "written"`,
      inputSchema: WriteFileSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: WriteFileInput) => {
      const { sizeBytes } = await writeVpcFile(
        params.path,
        params.content,
        params.encoding,
        params.create_dirs
      );

      const output = {
        path: params.path,
        size_bytes: sizeBytes,
        status: "written" as const,
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );

  // --- vpc_list_dir ---
  server.registerTool(
    "vpc_list_dir",
    {
      title: "List VPC Directory",
      description: `List directory contents on the VPC filesystem. All paths must be within the configured base directory.

Args:
  - path (string): Directory path
  - recursive (boolean): Recurse into subdirectories (default: false)
  - max_depth (number): Max recursion depth (default: 2, max: 10)
  - pattern (string?): Glob-style filter (e.g. "*.ts")

Returns:
  - path, entries: array of { name, type, size, modified }`,
      inputSchema: ListDirSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (params: ListDirInput) => {
      const entries = await listDirectory(
        params.path,
        params.recursive,
        params.max_depth,
        params.pattern
      );

      const output = {
        path: params.path,
        entries,
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
      };
    }
  );
}
