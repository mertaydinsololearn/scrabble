import { attachDatabasePool } from "@vercel/functions";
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
    const p = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
      maxLifetimeSeconds: 60,
      ssl: local || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: false },
    });
    // Boşta kopan bağlantılar süreci çökertmesin.
    p.on("error", (e) => console.error("Postgres havuz hatası:", e.message));
    // Vercel: fonksiyon uykuya geçmeden boştaki bağlantıları kapatır.
    try {
      attachDatabasePool(p);
    } catch {
      /* Vercel dışında (yerel) çalışırken gerekmez */
    }
    globalThis.__scrabblePool = p;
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
ALTER TABLE games ADD COLUMN IF NOT EXISTS team_size INT;
ALTER TABLE word_cache ADD COLUMN IF NOT EXISTS rules_version INT NOT NULL DEFAULT 1;
ALTER TABLE game_players ADD COLUMN IF NOT EXISTS team INT;
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  username TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  move_no INT,
  team INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_game_idx ON chat_messages (game_id, id);
CREATE TABLE IF NOT EXISTS maintenance (
  id TEXT PRIMARY KEY,
  last_run TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS games_cleanup_idx ON games (status, updated_at);
ALTER TABLE users ADD COLUMN IF NOT EXISTS rating INT NOT NULL DEFAULT 1200;
ALTER TABLE users ADD COLUMN IF NOT EXISTS rated_games INT NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN IF NOT EXISTS rated_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS rating_history (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  rating_before INT NOT NULL,
  rating_after INT NOT NULL,
  delta INT NOT NULL,
  players INT NOT NULL,
  team_size INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (game_id, user_id)
);
CREATE INDEX IF NOT EXISTS rating_history_user_idx ON rating_history (user_id, id DESC);
CREATE INDEX IF NOT EXISTS users_rating_idx ON users (rating DESC) WHERE rated_games > 0;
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

const CONNECTION_CODES = new Set(["ECONNRESET", "EPIPE", "ETIMEDOUT", "ECONNREFUSED", "57P01", "57P02", "57P03", "08000", "08001", "08003", "08006"]);

/** Kopmuş / zaman aşımına uğramış bağlantı hatası mı? */
export function isConnectionError(e: unknown): boolean {
  const err = e as { code?: string; message?: string };
  if (err?.code && CONNECTION_CODES.has(err.code)) return true;
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect|Client has encountered a connection error|Connection ended|socket hang up/i.test(
    err?.message ?? "",
  );
}

/** Bağlantı koptuysa bir kez daha dener (sunucusuz ortamda uyuyan bağlantılar için). */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isConnectionError(e)) throw e;
    console.warn("Veritabanı bağlantısı koptu, tekrar deneniyor:", (e as Error).message);
    await new Promise((r) => setTimeout(r, 300));
    return fn();
  }
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return withRetry(async () => {
    await ensureSchema();
    const r = await pool().query(text, params);
    return r.rows as T[];
  });
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  return withRetry(async () => {
    await ensureSchema();
    const c = await pool().connect();
    let broken = false;
    try {
      await c.query("BEGIN");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      broken = isConnectionError(e);
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      // Kopmuş bağlantıyı havuza geri koyma.
      c.release(broken ? true : undefined);
    }
  });
}
