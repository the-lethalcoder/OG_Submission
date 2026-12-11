import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Error: DATABASE_URL is not set.");
  process.exit(1);
}

const schemaPath = path.resolve(process.cwd(), "src/lib/schema.sql");
const sql = fs.readFileSync(schemaPath, "utf8");

const url = new URL(connectionString);
const sslMode = url.searchParams.get("sslmode");
const needsSsl =
  Boolean(sslMode && sslMode !== "disable") ||
  url.hostname.includes("aivencloud.com");
url.searchParams.delete("sslmode");

const pool = new pg.Pool({
  connectionString: url.toString(),
  ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
});

try {
  await pool.query(sql);
  console.log("Database schema initialized successfully.");
} finally {
  await pool.end();
}
