import { readFile, writeFile, stat, readdir, mkdir } from "node:fs/promises";
import { join, resolve, relative, dirname } from "node:path";
import { ALLOWED_BASE_DIR, MAX_FILE_SIZE_KB } from "../constants.js";
import type { DirEntry } from "../types.js";

/**
 * Validate that a path is within the allowed base directory.
 * Prevents directory traversal attacks.
 */
export function validatePath(inputPath: string): string {
  const resolved = resolve(inputPath);
  const base = resolve(ALLOWED_BASE_DIR);

  if (!resolved.startsWith(base + "/") && resolved !== base) {
    throw new Error(
      `Path '${inputPath}' is outside allowed directory '${ALLOWED_BASE_DIR}'. ` +
        `All file operations must be within the base directory.`
    );
  }

  // Extra check: reject paths with ".." components even if resolve handled them
  if (inputPath.includes("..")) {
    throw new Error(`Path traversal ('..') is not allowed.`);
  }

  return resolved;
}

/**
 * Read a file from the VPC filesystem.
 */
export async function readVpcFile(
  path: string,
  maxSizeKb: number,
  encoding: "utf8" | "base64"
): Promise<{ content: string; sizeBytes: number }> {
  const safePath = validatePath(path);
  const clampedMax = Math.min(maxSizeKb, MAX_FILE_SIZE_KB);

  const stats = await stat(safePath);
  if (!stats.isFile()) {
    throw new Error(`'${path}' is not a file.`);
  }
  if (stats.size > clampedMax * 1024) {
    throw new Error(
      `File is ${Math.round(stats.size / 1024)}KB, exceeds max ${clampedMax}KB. ` +
        `Increase max_size_kb (up to ${MAX_FILE_SIZE_KB}) or read a smaller file.`
    );
  }

  const buf = await readFile(safePath);
  const content =
    encoding === "base64" ? buf.toString("base64") : buf.toString("utf8");

  return { content, sizeBytes: stats.size };
}

/**
 * Write a file to the VPC filesystem.
 */
export async function writeVpcFile(
  path: string,
  content: string,
  encoding: "utf8" | "base64",
  createDirs: boolean
): Promise<{ sizeBytes: number }> {
  const safePath = validatePath(path);

  if (createDirs) {
    await mkdir(dirname(safePath), { recursive: true });
  }

  const buf =
    encoding === "base64"
      ? Buffer.from(content, "base64")
      : Buffer.from(content, "utf8");

  await writeFile(safePath, buf);
  return { sizeBytes: buf.length };
}

/**
 * List directory contents.
 */
export async function listDirectory(
  path: string,
  recursive: boolean,
  maxDepth: number,
  pattern?: string
): Promise<DirEntry[]> {
  const safePath = validatePath(path);
  const entries: DirEntry[] = [];

  await walkDir(safePath, entries, 0, maxDepth, recursive, pattern);
  return entries;
}

async function walkDir(
  dirPath: string,
  entries: DirEntry[],
  depth: number,
  maxDepth: number,
  recursive: boolean,
  pattern?: string
): Promise<void> {
  if (depth > maxDepth) return;

  const items = await readdir(dirPath, { withFileTypes: true });

  for (const item of items) {
    // Skip hidden files
    if (item.name.startsWith(".")) continue;

    const fullPath = join(dirPath, item.name);

    // Glob-style pattern matching (simple)
    if (pattern) {
      const regex = new RegExp(
        "^" + pattern.replace(/\*/g, ".*").replace(/\?/g, ".") + "$"
      );
      if (!regex.test(item.name)) {
        if (!item.isDirectory()) continue;
      }
    }

    try {
      const stats = await stat(fullPath);
      const relPath = relative(resolve(ALLOWED_BASE_DIR), fullPath);

      entries.push({
        name: relPath,
        type: item.isDirectory() ? "dir" : "file",
        size: stats.size,
        modified: stats.mtime.toISOString(),
      });

      if (recursive && item.isDirectory()) {
        await walkDir(fullPath, entries, depth + 1, maxDepth, recursive, pattern);
      }
    } catch {
      // Skip inaccessible entries
    }
  }
}
