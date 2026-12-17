
import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __ogSubmissionPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __ogSchemaReadyPromise: Promise<void> | undefined;
}

const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  member_code TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'member', 'faculty')),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, member_code)
);

CREATE TABLE IF NOT EXISTS sprints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sprint_number INT NOT NULL,
  title TEXT NOT NULL,
  deadline_at TIMESTAMPTZ NULL,
  watch_id TEXT UNIQUE NOT NULL,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_sources TEXT NOT NULL DEFAULT 'r2,youtube,drive',
  lock_after_deadline BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, sprint_number)
);

CREATE TABLE IF NOT EXISTS submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'r2'
    CHECK (source_type IN ('r2', 'youtube', 'drive')),
  external_url TEXT NOT NULL DEFAULT '',
  external_id TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'video/mp4',
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  duration_seconds DOUBLE PRECISION NULL,
  presentation_order INT NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sprint_id, member_id)
);

CREATE TABLE IF NOT EXISTS submission_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  action TEXT NOT NULL
    CHECK (action IN ('uploaded', 'replaced', 'deleted')),
  file_name TEXT NOT NULL,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sprint_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sprint_id UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  target_member_id UUID NULL REFERENCES members(id) ON DELETE CASCADE,
  submission_id UUID NULL REFERENCES submissions(id) ON DELETE CASCADE,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_members_project
  ON members(project_id);

CREATE INDEX IF NOT EXISTS idx_sprints_project
  ON sprints(project_id, sprint_number);

CREATE INDEX IF NOT EXISTS idx_sprints_watch_id
  ON sprints(watch_id);

CREATE INDEX IF NOT EXISTS idx_submissions_sprint_order
  ON submissions(sprint_id, presentation_order, submitted_at);

CREATE INDEX IF NOT EXISTS idx_submission_logs_sprint
  ON submission_logs(sprint_id, logged_at DESC);

CREATE INDEX IF NOT EXISTS idx_sprint_reviews_sprint
  ON sprint_reviews(sprint_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sprint_reviews_target
  ON sprint_reviews(sprint_id, target_member_id, created_at DESC);
`;

function buildPgConnection(connectionString: string) {
  const url = new URL(connectionString);
  const sslMode = url.searchParams.get("sslmode");

  const needsSsl =
    Boolean(sslMode && sslMode !== "disable") ||
    process.env.PGSSLMODE === "require";

  // Avoid pg-connection-string overriding SSL configuration.
  url.searchParams.delete("sslmode");

  return {
    connectionString: url.toString(),
    ssl: needsSsl
      ? { rejectUnauthorized: false }
      : undefined,
  };
}

function createPool(): Pool {
  const rawConnectionString = process.env.DATABASE_URL;

  if (!rawConnectionString) {
    throw new Error(
      "DATABASE_URL environment variable is not configured."
    );
  }

  const { connectionString, ssl } =
    buildPgConnection(rawConnectionString);

  const maxConnections = Math.min(
    Math.max(Number(process.env.PG_POOL_MAX) || 3, 1),
    10
  );

  return new Pool({
    connectionString,
    ssl,
    max: maxConnections,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
    allowExitOnIdle: true,
  });
}

export function getPool(): Pool {
  if (!global.__ogSubmissionPool) {
    global.__ogSubmissionPool = createPool();
  }

  return global.__ogSubmissionPool;
}

/**
 * Ensures schema tables exist once per server instance.
 * Checks table existence first to avoid unnecessary DDL.
 */
export async function ensureSchema(): Promise<void> {
  if (!global.__ogSchemaReadyPromise) {
    global.__ogSchemaReadyPromise = (async () => {
      const pool = getPool();

      const check = await pool.query(
        `SELECT to_regclass('public.submission_logs') AS tbl`
      );

      if (!check.rows[0]?.tbl) {
        await pool.query(SCHEMA_SQL);
      }

      await pool.query(`
        ALTER TABLE projects
          ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka';

        ALTER TABLE projects
          ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

        ALTER TABLE sprints
          ADD COLUMN IF NOT EXISTS allowed_sources TEXT NOT NULL DEFAULT 'r2,youtube,drive';

        ALTER TABLE sprints
          ADD COLUMN IF NOT EXISTS lock_after_deadline BOOLEAN NOT NULL DEFAULT FALSE;

        ALTER TABLE submissions
          ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'r2';

        ALTER TABLE submissions
          ADD COLUMN IF NOT EXISTS external_url TEXT NOT NULL DEFAULT '';

        ALTER TABLE submissions
          ADD COLUMN IF NOT EXISTS external_id TEXT NOT NULL DEFAULT '';

        ALTER TABLE submission_logs
          DROP CONSTRAINT IF EXISTS submission_logs_action_check;

        ALTER TABLE submission_logs
          ADD CONSTRAINT submission_logs_action_check
          CHECK (action IN ('uploaded', 'replaced', 'deleted'));

        ALTER TABLE members
          DROP CONSTRAINT IF EXISTS members_role_check;

        ALTER TABLE members
          ADD CONSTRAINT members_role_check
          CHECK (role IN ('manager', 'member', 'faculty'));

        CREATE TABLE IF NOT EXISTS sprint_reviews (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          sprint_id UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
          member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
          target_member_id UUID NULL REFERENCES members(id) ON DELETE CASCADE,
          submission_id UUID NULL REFERENCES submissions(id) ON DELETE CASCADE,
          comment TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE sprint_reviews
          ADD COLUMN IF NOT EXISTS target_member_id UUID NULL REFERENCES members(id) ON DELETE CASCADE;

        ALTER TABLE sprint_reviews
          ADD COLUMN IF NOT EXISTS submission_id UUID NULL REFERENCES submissions(id) ON DELETE CASCADE;

        CREATE INDEX IF NOT EXISTS idx_sprint_reviews_sprint
          ON sprint_reviews(sprint_id, created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_sprint_reviews_target
          ON sprint_reviews(sprint_id, target_member_id, created_at DESC);
      `);
    })().catch((err: unknown) => {
      global.__ogSchemaReadyPromise = undefined;
      throw err;
    });
  }

  await global.__ogSchemaReadyPromise;
}

export async function isProjectArchived(projectId: string): Promise<boolean> {
  await ensureSchema();
  const res = await getPool().query(`SELECT is_archived FROM projects WHERE id = $1`, [
    projectId,
  ]);
  return Boolean(res.rows[0]?.is_archived);
}
