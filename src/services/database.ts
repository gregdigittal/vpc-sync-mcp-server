import Database from "better-sqlite3";
import { DB_PATH } from "../constants.js";
import type { ProjectRecord, PromptRecord } from "../types.js";

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    initSchema();
  }
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
  }
}

function initSchema(): void {
  const d = getDb();
  d.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      project_id TEXT PRIMARY KEY,
      description TEXT,
      context_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prompts (
      prompt_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id),
      prompt_name TEXT NOT NULL,
      content TEXT NOT NULL,
      priority TEXT DEFAULT 'queued',
      status TEXT DEFAULT 'pending',
      target_session TEXT,
      metadata_json TEXT,
      result_summary TEXT,
      logs_json TEXT,
      output_files_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_prompts_project ON prompts(project_id);
    CREATE INDEX IF NOT EXISTS idx_prompts_status ON prompts(status);
  `);
}

// --- Project helpers ---

export function upsertProject(
  projectId: string,
  description?: string | null,
  contextJson?: string | null
): ProjectRecord {
  const d = getDb();
  const existing = d
    .prepare("SELECT * FROM projects WHERE project_id = ?")
    .get(projectId) as ProjectRecord | undefined;

  if (existing) {
    d.prepare(
      `UPDATE projects SET
        description = COALESCE(?, description),
        context_json = COALESCE(?, context_json),
        updated_at = datetime('now')
      WHERE project_id = ?`
    ).run(description ?? null, contextJson ?? null, projectId);
  } else {
    d.prepare(
      `INSERT INTO projects (project_id, description, context_json)
       VALUES (?, ?, ?)`
    ).run(projectId, description ?? null, contextJson ?? null);
  }

  return d
    .prepare("SELECT * FROM projects WHERE project_id = ?")
    .get(projectId) as ProjectRecord;
}

export function getProject(projectId: string): ProjectRecord | undefined {
  return getDb()
    .prepare("SELECT * FROM projects WHERE project_id = ?")
    .get(projectId) as ProjectRecord | undefined;
}

export function listProjects(
  limit: number,
  offset: number
): { projects: ProjectRecord[]; total: number } {
  const d = getDb();
  const total = (
    d.prepare("SELECT COUNT(*) as cnt FROM projects").get() as { cnt: number }
  ).cnt;
  const projects = d
    .prepare("SELECT * FROM projects ORDER BY updated_at DESC LIMIT ? OFFSET ?")
    .all(limit, offset) as ProjectRecord[];
  return { projects, total };
}

// --- Prompt helpers ---

export function insertPrompt(prompt: Omit<PromptRecord, "created_at" | "updated_at" | "completed_at" | "result_summary" | "logs_json" | "output_files_json">): PromptRecord {
  const d = getDb();
  d.prepare(
    `INSERT INTO prompts (prompt_id, project_id, prompt_name, content, priority, status, target_session, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    prompt.prompt_id,
    prompt.project_id,
    prompt.prompt_name,
    prompt.content,
    prompt.priority,
    prompt.status,
    prompt.target_session,
    prompt.metadata_json
  );
  return d
    .prepare("SELECT * FROM prompts WHERE prompt_id = ?")
    .get(prompt.prompt_id) as PromptRecord;
}

export function getPrompt(promptId: string): PromptRecord | undefined {
  return getDb()
    .prepare("SELECT * FROM prompts WHERE prompt_id = ?")
    .get(promptId) as PromptRecord | undefined;
}

export function getLatestPrompt(projectId: string): PromptRecord | undefined {
  return getDb()
    .prepare(
      "SELECT * FROM prompts WHERE project_id = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(projectId) as PromptRecord | undefined;
}

export function listPrompts(
  projectId: string | null,
  status: string | null,
  tags: string[] | null,
  limit: number,
  offset: number
): { prompts: PromptRecord[]; total: number } {
  const d = getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (projectId) {
    conditions.push("project_id = ?");
    params.push(projectId);
  }
  if (status && status !== "all") {
    conditions.push("status = ?");
    params.push(status);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const total = (
    d.prepare(`SELECT COUNT(*) as cnt FROM prompts ${where}`).get(...params) as {
      cnt: number;
    }
  ).cnt;

  let rows = d
    .prepare(
      `SELECT * FROM prompts ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as PromptRecord[];

  // Filter by tags in application layer (JSON field)
  if (tags && tags.length > 0) {
    rows = rows.filter((row) => {
      if (!row.metadata_json) return false;
      try {
        const meta = JSON.parse(row.metadata_json) as { tags?: string[] };
        return tags.some((t) => meta.tags?.includes(t));
      } catch {
        return false;
      }
    });
  }

  return { prompts: rows, total };
}

export function updatePromptStatus(
  promptId: string,
  status: string,
  resultSummary?: string,
  logsJson?: string,
  outputFilesJson?: string
): void {
  const d = getDb();
  d.prepare(
    `UPDATE prompts SET
      status = ?,
      result_summary = COALESCE(?, result_summary),
      logs_json = COALESCE(?, logs_json),
      output_files_json = COALESCE(?, output_files_json),
      completed_at = CASE WHEN ? IN ('completed', 'failed') THEN datetime('now') ELSE completed_at END,
      updated_at = datetime('now')
    WHERE prompt_id = ?`
  ).run(status, resultSummary ?? null, logsJson ?? null, outputFilesJson ?? null, status, promptId);
}

export function getPromptCountForProject(projectId: string): number {
  const d = getDb();
  return (
    d
      .prepare("SELECT COUNT(*) as cnt FROM prompts WHERE project_id = ?")
      .get(projectId) as { cnt: number }
  ).cnt;
}

export function getRecentPrompts(limit: number): PromptRecord[] {
  return getDb()
    .prepare("SELECT * FROM prompts ORDER BY created_at DESC LIMIT ?")
    .all(limit) as PromptRecord[];
}
