import { z } from "zod";

// --- Context & Prompt Management ---

export const PushPromptSchema = z.object({
  project_id: z.string().min(1).max(100).describe("Project identifier (e.g. 'webapp-v2')"),
  prompt_name: z.string().min(1).max(200).describe("Human-readable prompt label"),
  content: z.string().min(1).describe("Full prompt text / instructions"),
  priority: z.enum(["immediate", "queued", "reference"]).default("queued").describe("Execution priority"),
  target_session: z.string().optional().describe("Optional TMUX session name to target"),
  metadata: z.object({
    tags: z.array(z.string()).default([]),
    notes: z.string().default(""),
  }).optional().describe("Optional metadata: tags and notes"),
}).strict();

export const PullResultsSchema = z.object({
  project_id: z.string().min(1).describe("Project identifier"),
  prompt_id: z.string().optional().describe("Specific prompt ID, or omit for latest"),
  include_logs: z.boolean().default(true).describe("Include execution logs"),
  include_files: z.boolean().default(false).describe("Include output file listing"),
  max_log_lines: z.number().int().min(1).max(2000).default(200).describe("Max log lines to return"),
}).strict();

export const ListPromptsSchema = z.object({
  project_id: z.string().optional().describe("Filter by project"),
  status: z.enum(["pending", "running", "completed", "failed", "all"]).default("all").describe("Filter by status"),
  tags: z.array(z.string()).optional().describe("Filter by tags (OR match)"),
  limit: z.number().int().min(1).max(100).default(20).describe("Max results"),
  offset: z.number().int().min(0).default(0).describe("Pagination offset"),
}).strict();

// --- TMUX Session Management ---

export const ListSessionsSchema = z.object({
  filter: z.string().optional().describe("Name pattern to filter sessions"),
}).strict();

export const SessionCaptureSchema = z.object({
  session_name: z.string().min(1).describe("TMUX session name"),
  pane_index: z.number().int().min(0).default(0).describe("Pane index within session"),
  history_lines: z.number().int().min(1).max(5000).default(500).describe("Lines of scrollback to capture"),
}).strict();

export const SendToSessionSchema = z.object({
  session_name: z.string().min(1).describe("TMUX session name"),
  pane_index: z.number().int().min(0).default(0).describe("Pane index"),
  text: z.string().min(1).describe("Text or command to send"),
  press_enter: z.boolean().default(true).describe("Press Enter after sending"),
}).strict();

// --- Project Context Sync ---

export const ProjectContextSchema = z.object({
  description: z.string().describe("Project description"),
  requirements: z.array(z.string()).default([]).describe("List of requirements"),
  architecture_notes: z.string().default("").describe("Architecture notes"),
  key_decisions: z.array(z.string()).default([]).describe("Key decisions made"),
  file_manifest: z.array(z.object({
    path: z.string(),
    description: z.string(),
  })).default([]).describe("Key files and their purposes"),
  environment: z.array(z.object({
    key: z.string(),
    value: z.string(),
  })).default([]).describe("Environment variables / config"),
});

export const SyncContextSchema = z.object({
  project_id: z.string().min(1).describe("Project identifier"),
  direction: z.enum(["push", "pull"]).describe("Sync direction"),
  context: ProjectContextSchema.optional().describe("Context blob (required for push)"),
}).strict();

export const ListProjectsSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20).describe("Max results"),
  offset: z.number().int().min(0).default(0).describe("Pagination offset"),
}).strict();

// --- File Transfer ---

export const ReadFileSchema = z.object({
  path: z.string().min(1).describe("Absolute path on VPC"),
  max_size_kb: z.number().int().min(1).max(5000).default(500).describe("Max file size in KB"),
  encoding: z.enum(["utf8", "base64"]).default("utf8").describe("File encoding"),
}).strict();

export const WriteFileSchema = z.object({
  path: z.string().min(1).describe("Absolute path to write"),
  content: z.string().describe("File content"),
  encoding: z.enum(["utf8", "base64"]).default("utf8").describe("Content encoding"),
  create_dirs: z.boolean().default(true).describe("Create parent directories if missing"),
}).strict();

export const ListDirSchema = z.object({
  path: z.string().min(1).describe("Directory path"),
  recursive: z.boolean().default(false).describe("Recurse into subdirectories"),
  max_depth: z.number().int().min(1).max(10).default(2).describe("Max recursion depth"),
  pattern: z.string().optional().describe("Glob-style filter (e.g. '*.ts')"),
}).strict();

// --- Workflow Orchestration ---

export const DispatchWorkflowSchema = z.object({
  project_id: z.string().min(1).describe("Project identifier"),
  prompt_name: z.string().min(1).describe("Human-readable prompt label"),
  prompt_content: z.string().min(1).describe("Full prompt content"),
  target_session: z.string().min(1).describe("TMUX session to dispatch to"),
  supporting_files: z.array(z.object({
    path: z.string(),
    content: z.string(),
  })).optional().describe("Files to write before dispatching"),
  auto_send: z.boolean().default(false).describe("Send to TMUX immediately if true"),
}).strict();
