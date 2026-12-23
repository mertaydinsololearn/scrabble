import { q } from "./db";
import { REACTIONS } from "./game/constants";
import { GameError } from "./game/types";
const MAX_LEN = 300;

export interface ChatRow {
  id: number;
  userId: string;
  username: string;
  kind: "msg" | "react";
  body: string;
  moveNo: number | null;
  team: number | null;
  at: string;
}

interface Membership {
  username: string;
  team: number | null;
  status: string;
  moveNo: number;
  teamSize: number | null;
  left: boolean;
}

async function membership(gameId: string, userId: string): Promise<Membership> {
  const rows = await q<{
    username: string; team: number | null; status: string; team_size: number | null;
    move_no: number | null; left_game: boolean | null;
  }>(
    `SELECT u.username, gp.team, g.status, g.team_size,
            (g.state->>'moveNo')::int AS move_no,
            (SELECT (p->>'left')::boolean FROM jsonb_array_elements(g.state->'players') p WHERE p->>'userId' = $2 LIMIT 1) AS left_game
     FROM game_players gp JOIN games g ON g.id = gp.game_id JOIN users u ON u.id = gp.user_id
     WHERE gp.game_id = $1 AND gp.user_id = $2`,
    [gameId, userId],
  );
  const r = rows[0];
  if (!r) throw new GameError("Bu oyunda değilsin.");
  return { username: r.username, team: r.team, status: r.status, moveNo: r.move_no ?? 0, teamSize: r.team_size, left: !!r.left_game };
}

async function rateLimit(gameId: string, userId: string) {
  const rows = await q<{ recent: number }>(
    `SELECT count(*)::int AS recent FROM chat_messages
     WHERE game_id = $1 AND user_id = $2 AND created_at > now() - interval '5 seconds'`,
    [gameId, userId],
  );
  if (rows[0].recent >= 5) throw new GameError("Çok hızlı yazıyorsun, biraz bekle.");
}

export async function postMessage(userId: string, gameId: string, text: unknown, toTeam: boolean) {
  const body = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LEN);
  if (!body) throw new GameError("Boş mesaj gönderilemez.");
  const m = await membership(gameId, userId);
  if (m.left) throw new GameError("Oyundan ayrıldığın için mesaj gönderemezsin.");
  const team = toTeam && m.teamSize && m.team !== null ? m.team : null;
  await rateLimit(gameId, userId);
  await q(
    "INSERT INTO chat_messages (game_id, user_id, username, kind, body, team) VALUES ($1, $2, $3, 'msg', $4, $5)",
    [gameId, userId, m.username, body, team],
  );
  // Sohbet de hareket sayılır (lobi ve terk edilmiş oyun temizliği için).
  await q("UPDATE games SET updated_at = now() WHERE id = $1", [gameId]);
}

/** Bir hamleye tepki: kişi başı hamle başına tek tepki; aynı emoji tekrar seçilirse kaldırılır. */
export async function postReaction(userId: string, gameId: string, emoji: unknown, moveNo: unknown) {
  const e = String(emoji ?? "");
  const mv = Number(moveNo);
  if (e !== "" && !REACTIONS.includes(e)) throw new GameError("Geçersiz tepki.");
  const m = await membership(gameId, userId);
  if (m.status === "lobby") throw new GameError("Oyun henüz başlamadı.");
  if (!Number.isInteger(mv) || mv < 1 || mv > m.moveNo) throw new GameError("Geçersiz hamle.");
  await rateLimit(gameId, userId);
  const prev = await q<{ body: string }>(
    `DELETE FROM chat_messages WHERE game_id = $1 AND user_id = $2 AND kind = 'react' AND move_no = $3 RETURNING body`,
    [gameId, userId, mv],
  );
  const body = prev[0]?.body === e ? "" : e; // aynı emojiye tekrar basmak tepkiyi kaldırır
  await q(
    "INSERT INTO chat_messages (game_id, user_id, username, kind, body, move_no) VALUES ($1, $2, $3, 'react', $4, $5)",
    [gameId, userId, m.username, body, mv],
  );
}

/** afterId'den sonraki mesajlar; ilk yüklemede son 300 kayıt. Takım mesajları yalnızca o takıma gider. */
export async function fetchChat(gameId: string, userId: string, afterId: number): Promise<ChatRow[]> {
  const t = await q<{ team: number | null }>("SELECT team FROM game_players WHERE game_id = $1 AND user_id = $2", [gameId, userId]);
  const myTeam = t[0]?.team ?? -1;
  type Row = { id: string; user_id: string; username: string; kind: "msg" | "react"; body: string; move_no: number | null; team: number | null; created_at: string };
  const cols = "id, user_id, username, kind, body, move_no, team, created_at";
  const rows =
    afterId > 0
      ? await q<Row>(
          `SELECT ${cols} FROM chat_messages WHERE game_id = $1 AND id > $2 AND (team IS NULL OR team = $3) ORDER BY id LIMIT 300`,
          [gameId, afterId, myTeam],
        )
      : (
          await q<Row>(
            `SELECT ${cols} FROM chat_messages WHERE game_id = $1 AND (team IS NULL OR team = $2) ORDER BY id DESC LIMIT 300`,
            [gameId, myTeam],
          )
        ).reverse();
  return rows.map((r) => ({
    id: Number(r.id),
    userId: r.user_id,
    username: r.username,
    kind: r.kind,
    body: r.body,
    moveNo: r.move_no,
    team: r.team,
    at: r.created_at,
  }));
}
