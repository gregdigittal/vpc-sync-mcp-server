// --- Server ---
export const DEFAULT_PORT = 3847;
export const DEFAULT_BIND = "127.0.0.1";
export const SERVER_VERSION = "2.0.0";

// --- Auth ---
export const API_KEY = process.env.VPC_SYNC_API_KEY || "";

// --- Rate limiting ---
export const RATE_LIMIT_MAX = 100;
export const RATE_LIMIT_WINDOW_MS = 60_000;

// --- Filesystem ---
export const ALLOWED_BASE_DIR = process.env.VPC_SYNC_BASE_DIR || process.env.HOME || "/home";
export const MAX_FILE_SIZE_KB = 5000;
export const DEFAULT_FILE_SIZE_KB = 500;

// --- Database ---
export const DB_PATH = process.env.VPC_SYNC_DB_PATH || "vpc-sync.db";

// --- Pagination ---
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

// --- TMUX ---
export const DEFAULT_HISTORY_LINES = 500;
export const MAX_HISTORY_LINES = 5000;

// --- Content ---
export const CHARACTER_LIMIT = 100_000;
export const MAX_LOG_LINES = 2000;
export const DEFAULT_LOG_LINES = 200;
