// Type definitions for vpc-sync-mcp-server

export interface ProjectContext {
  description: string;
  requirements: string[];
  architecture_notes: string;
  key_decisions: string[];
  file_manifest: Array<{ path: string; description: string }>;
  environment: Array<{ key: string; value: string }>;
}

export interface ProjectRecord {
  project_id: string;
  description: string | null;
  context_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface PromptRecord {
  prompt_id: string;
  project_id: string;
  prompt_name: string;
  content: string;
  priority: string;
  status: string;
  target_session: string | null;
  metadata_json: string | null;
  result_summary: string | null;
  logs_json: string | null;
  output_files_json: string | null;
  created_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface TmuxSession {
  name: string;
  created: string;
  attached: boolean;
  windows: number;
  panes: number;
}

export interface DirEntry {
  name: string;
  type: "file" | "dir";
  size: number;
  modified: string;
}

export enum Priority {
  IMMEDIATE = "immediate",
  QUEUED = "queued",
  REFERENCE = "reference",
}

export enum PromptStatus {
  PENDING = "pending",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  ALL = "all",
}

export enum SyncDirection {
  PUSH = "push",
  PULL = "pull",
}

export enum FileEncoding {
  UTF8 = "utf8",
  BASE64 = "base64",
}
