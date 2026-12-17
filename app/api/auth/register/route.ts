import { randomUUID } from "crypto";
import { createSessionCookie, hashPassword, normalizeUsername, validateCredentials } from "@/lib/auth";
import { errorResponse, json, readBody } from "@/lib/api";
import { q } from "@/lib/db";

export async function POST(req: Request) {
  try {
    const body = await readBody(req);
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const problem = validateCredentials(username, password);
    if (problem) return json({ error: problem }, 400);

    const id = randomUUID();
    const hash = await hashPassword(password);
    const rows = await q<{ id: string }>(
      `INSERT INTO users (id, username, username_key, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (username_key) DO NOTHING RETURNING id`,
      [id, username, normalizeUsername(username), hash],
    );
    if (!rows[0]) return json({ error: "Bu kullanıcı adı alınmış." }, 409);
    await createSessionCookie({ id, username });
    return json({ ok: true, user: { id, username } });
  } catch (e) {
    return errorResponse(e);
  }
}
