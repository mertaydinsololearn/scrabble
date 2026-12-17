import { Pool, PoolClient } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __scrabblePool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __scrabbleSchema: Promise<void> | undefined;
}

function connectionString(): string {
  // Neon: DATABASE_URL zaten havuzlu (pooled). Prisma Postgres: havuzlu adres DATABASE_URL_POOLED.
  const url = process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL tanımlı değil. .env.example dosyasına bak.");
  return url;
}

export function pool(): Pool {
  if (!globalThis.__scrabblePool) {
    const url = connectionString();
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalThis.__scrabblePool = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 10_000,
      ssl: local || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__scrabblePool;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  max_players INT NOT NULL,
  validation TEXT NOT NULL,
  turn_seconds INT,
  is_public BOOLEAN NOT NULL DEFAULT true,
  state JSONB,
  version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS games_status_idx ON games (status, is_public, created_at DESC);
CREATE TABLE IF NOT EXISTS game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX IF NOT EXISTS game_players_user_idx ON game_players (user_id);
CREATE TABLE IF NOT EXISTS word_cache (
  word TEXT PRIMARY KEY,
  valid BOOLEAN NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

/** Tabloları ilk istekte otomatik oluşturur (ayrı migration adımı gerekmez). */
export function ensureSchema(): Promise<void> {
  if (!globalThis.__scrabbleSchema) {
    globalThis.__scrabbleSchema = (async () => {
      const c = await pool().connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(727001)");
        await c.query(SCHEMA);
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    })().catch((e) => {
      globalThis.__scrabbleSchema = undefined;
      throw e;
    });
  }
  return globalThis.__scrabbleSchema;
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const r = await pool().query(text, params);
  return r.rows as T[];
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
