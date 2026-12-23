import { randomUUID } from "crypto";
import { q, tx } from "./db";
import { MAX_PLAYERS, MIN_PLAYERS, TEAM_SIZES, toUpperTr } from "./game/constants";
import {
  analyzePlay,
  applyChallenge,
  applyExchange,
  applyLeave,
  applyPass,
  applyPlay,
  applyTimeouts,
  bestMoveOf,
  canChallenge,
  playWouldEndGame,
  startGame,
  teamScores,
} from "./game/engine";
import { GameError, GameState, Placement, ValidationMode } from "./game/types";
import { findInvalidWords } from "./tdk";
import { MIN_PLAYS_FOR_RATING, PROVISIONAL_GAMES, applyFloor, isRatedGame, ratingChanges } from "./rating";

export type GameStatus = "lobby" | "active" | "finished";

interface GameRow {
  id: string;
  code: string;
  host_id: string;
  status: GameStatus;
  max_players: number;
  validation: ValidationMode;
  turn_seconds: number | null;
  is_public: boolean;
  team_size: number | null;
  rated_at: string | null;
  state: GameState | null;
  version: number;
  created_at: string;
}

const CODE_CHARS = "ABCDEFGHJKLMNPRSTUVYZ23456789";
function newCode(): string {
  const a = new Uint32Array(6);
  crypto.getRandomValues(a);
  return [...a].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}

async function loadGame(id: string): Promise<GameRow> {
  const rows = await q<GameRow>("SELECT * FROM games WHERE id = $1", [id]);
  if (!rows[0]) throw new GameError("Oyun bulunamadı.");
  return rows[0];
}

async function lobbyMembers(gameId: string) {
  return q<{ user_id: string; username: string; team: number | null }>(
    `SELECT gp.user_id, u.username, gp.team FROM game_players gp JOIN users u ON u.id = gp.user_id
     WHERE gp.game_id = $1 ORDER BY gp.joined_at`,
    [gameId],
  );
}

/**
 * Oyun durumunu iyimser kilitle günceller: okunan sürüm değişmişse tekrar dener.
 * fn null dönerse değişiklik yapılmaz.
 */
async function mutateState(
  id: string,
  fn: (row: GameRow, state: GameState) => GameState | null | Promise<GameState | null>,
): Promise<GameRow> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await loadGame(id);
    if (!row.state || row.status === "lobby") throw new GameError("Oyun henüz başlamadı.");
    const next = await fn(row, row.state);
    if (!next) return row;
    const status: GameStatus = next.finished ? "finished" : "active";
    const updated = await q<GameRow>(
      `UPDATE games SET state = $1, status = $2, version = version + 1, updated_at = now()
       WHERE id = $3 AND version = $4 RETURNING *`,
      [JSON.stringify(next), status, id, row.version],
    );
    if (updated[0]) {
      // Oyun bittiyse Elo puanlarını hemen işle (başarısız olursa bir sonraki görüntülemede tekrar denenir).
      if (updated[0].status === "finished" && !updated[0].rated_at) {
        await applyRatings(id).catch((e) => console.error("Puan hesaplama hatası:", e));
      }
      return updated[0];
    }
  }
  throw new GameError("Oyun aynı anda güncellendi, lütfen tekrar dene.");
}

function seatOf(state: GameState, userId: string): number {
  return state.players.findIndex((p) => p.userId === userId);
}

// ---------------------------------------------------------------------------
// Lobi
// ---------------------------------------------------------------------------

export interface CreateOptions {
  maxPlayers: number;
  validation: ValidationMode;
  turnSeconds: number | null;
  isPublic: boolean;
  /** 2, 3, 4 → 2v2, 3v3, 4v4 takım oyunu; null → herkes tek başına. */
  teamSize: number | null;
}

export async function createGame(userId: string, opts: CreateOptions): Promise<string> {
  const teamSize = opts.teamSize !== null && TEAM_SIZES.includes(Number(opts.teamSize)) ? Number(opts.teamSize) : null;
  const maxPlayers = teamSize ? teamSize * 2 : Math.round(Number(opts.maxPlayers));
  if (!(maxPlayers >= MIN_PLAYERS && maxPlayers <= MAX_PLAYERS)) {
    throw new GameError(`Oyuncu sayısı ${MIN_PLAYERS} ile ${MAX_PLAYERS} arasında olmalı.`);
  }
  const validation: ValidationMode = opts.validation === "challenge" ? "challenge" : "auto";
  const allowed = [null, 35, 60, 90, 120, 300, 86400];
  const turnSeconds = allowed.includes(opts.turnSeconds) ? opts.turnSeconds : null;
  const id = randomUUID();
  await tx(async (c) => {
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const r = await c.query(
        `INSERT INTO games (id, code, host_id, status, max_players, validation, turn_seconds, is_public, team_size)
         VALUES ($1, $2, $3, 'lobby', $4, $5, $6, $7, $8) ON CONFLICT (code) DO NOTHING`,
        [id, code, userId, maxPlayers, validation, turnSeconds, !!opts.isPublic, teamSize],
      );
      if (r.rowCount) break;
      if (i === 4) throw new GameError("Oyun kodu üretilemedi, tekrar dene.");
    }
    await c.query("INSERT INTO game_players (game_id, user_id, team) VALUES ($1, $2, $3)", [id, userId, teamSize ? 0 : null]);
  });
  return id;
}

/** Takım oyununda yeni gelen oyuncuyu daha az kişili takıma koyar. */
async function pickTeam(c: import("pg").PoolClient, game: GameRow): Promise<number | null> {
  if (!game.team_size) return null;
  const r = await c.query<{ team: number | null; n: number }>(
    "SELECT team, count(*)::int AS n FROM game_players WHERE game_id = $1 GROUP BY team",
    [game.id],
  );
  const count = (t: number) => r.rows.find((x) => x.team === t)?.n ?? 0;
  return count(1) < count(0) ? 1 : 0;
}

export async function setTeam(userId: string, gameId: string, team: number) {
  if (team !== 0 && team !== 1) throw new GameError("Geçersiz takım.");
  await tx(async (c) => {
    const g = await c.query<GameRow>("SELECT * FROM games WHERE id = $1 FOR UPDATE", [gameId]);
    const game = g.rows[0];
    if (!game) throw new GameError("Oyun bulunamadı.");
    if (!game.team_size) throw new GameError("Bu oyun takım oyunu değil.");
    if (game.status !== "lobby") throw new GameError("Oyun başladıktan sonra takım değiştirilemez.");
    const me = await c.query("SELECT 1 FROM game_players WHERE game_id = $1 AND user_id = $2", [gameId, userId]);
    if (!me.rowCount) throw new GameError("Bu lobide değilsin.");
    const n = await c.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM game_players WHERE game_id = $1 AND team = $2 AND user_id <> $3",
      [gameId, team, userId],
    );
    if (n.rows[0].n >= game.team_size) throw new GameError("Bu takım dolu.");
    await c.query("UPDATE game_players SET team = $1 WHERE game_id = $2 AND user_id = $3", [team, gameId, userId]);
    await c.query("UPDATE games SET version = version + 1, updated_at = now() WHERE id = $1", [gameId]);
  });
}

export async function joinGame(userId: string, codeOrId: { code?: string; id?: string }): Promise<string> {
  return tx(async (c) => {
    const where = codeOrId.id ? "id = $1" : "code = $1";
    const key = codeOrId.id ?? toUpperTr((codeOrId.code ?? "").trim());
    const g = await c.query<GameRow>(`SELECT * FROM games WHERE ${where} FOR UPDATE`, [key]);
    const game = g.rows[0];
    if (!game) throw new GameError("Bu kodla bir oyun bulunamadı.");
    const already = await c.query("SELECT 1 FROM game_players WHERE game_id = $1 AND user_id = $2", [game.id, userId]);
    if (already.rowCount) return game.id;
    if (game.status !== "lobby") throw new GameError("Bu oyun başlamış, artık katılınamaz.");
    const count = await c.query<{ n: string }>("SELECT count(*) AS n FROM game_players WHERE game_id = $1", [game.id]);
    if (Number(count.rows[0].n) >= game.max_players) throw new GameError("Oyun dolu.");
    const team = await pickTeam(c, game);
    await c.query("INSERT INTO game_players (game_id, user_id, team) VALUES ($1, $2, $3)", [game.id, userId, team]);
    await c.query("UPDATE games SET version = version + 1, updated_at = now() WHERE id = $1", [game.id]);
    return game.id;
  });
}

export async function startLobbyGame(userId: string, gameId: string) {
  await tx(async (c) => {
    const g = await c.query<GameRow>("SELECT * FROM games WHERE id = $1 FOR UPDATE", [gameId]);
    const game = g.rows[0];
    if (!game) throw new GameError("Oyun bulunamadı.");
    if (game.host_id !== userId) throw new GameError("Oyunu yalnızca kuran kişi başlatabilir.");
    if (game.status !== "lobby") throw new GameError("Oyun zaten başladı.");
    const members = await c.query<{ user_id: string; username: string; team: number | null }>(
      `SELECT gp.user_id, u.username, gp.team FROM game_players gp JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = $1 ORDER BY gp.joined_at`,
      [gameId],
    );
    if (members.rows.length < MIN_PLAYERS) throw new GameError("Başlatmak için en az 2 oyuncu gerekli.");
    const ts = game.team_size;
    if (ts) {
      if (members.rows.length !== ts * 2) {
        throw new GameError(`${ts}v${ts} oyun için tam ${ts * 2} oyuncu gerekli (şu an ${members.rows.length}).`);
      }
      const counts = [0, 1].map((t) => members.rows.filter((m) => m.team === t).length);
      if (counts[0] !== ts || counts[1] !== ts) {
        throw new GameError(`Takımlar eşit değil (Mavi ${counts[0]}, Turuncu ${counts[1]}). Birinin takım değiştirmesi gerekiyor.`);
      }
    }
    const state = startGame(
      members.rows.map((m) => ({ userId: m.user_id, username: m.username, team: ts ? m.team : null })),
      undefined,
      undefined,
      ts ?? null,
    );
    await c.query(
      "UPDATE games SET state = $1, status = 'active', version = version + 1, updated_at = now() WHERE id = $2",
      [JSON.stringify(state), gameId],
    );
  });
}

export async function leaveGame(userId: string, gameId: string) {
  const row = await loadGame(gameId);
  if (row.status === "lobby") {
    await tx(async (c) => {
      await c.query("DELETE FROM game_players WHERE game_id = $1 AND user_id = $2", [gameId, userId]);
      const rest = await c.query<{ user_id: string }>(
        "SELECT user_id FROM game_players WHERE game_id = $1 ORDER BY joined_at",
        [gameId],
      );
      if (rest.rows.length === 0) {
        await c.query("DELETE FROM games WHERE id = $1", [gameId]);
      } else {
        // Kurucu ayrılırsa ev sahipliği sıradaki oyuncuya geçer.
        const newHost = row.host_id === userId ? rest.rows[0].user_id : row.host_id;
        await c.query("UPDATE games SET host_id = $1, version = version + 1, updated_at = now() WHERE id = $2", [newHost, gameId]);
      }
    });
    return;
  }
  await mutateState(gameId, (_r, s) => {
    const seat = seatOf(s, userId);
    if (seat < 0) throw new GameError("Bu oyunda oyuncu değilsin.");
    return applyLeave(s, seat);
  });
}

// ---------------------------------------------------------------------------
// Oyun hamleleri
// ---------------------------------------------------------------------------

function parsePlacements(raw: unknown): Placement[] {
  if (!Array.isArray(raw)) throw new GameError("Geçersiz hamle.");
  return raw.map((p) => {
    const o = p as Record<string, unknown>;
    return {
      r: Number(o.r),
      c: Number(o.c),
      l: toUpperTr(String(o.l ?? "")),
      b: o.b === true,
    };
  });
}

export async function playMove(userId: string, gameId: string, rawPlacements: unknown) {
  const placements = parsePlacements(rawPlacements);
  const row = await loadGame(gameId);
  if (!row.state || row.status !== "active") throw new GameError("Oyun aktif değil.");
  const state = applyTimeouts(row.state, row.turn_seconds) ?? row.state;
  const seat = seatOf(state, userId);
  if (seat < 0) throw new GameError("Bu oyunda oyuncu değilsin.");
  if (state.turn !== seat) throw new GameError("Sıra sende değil.");

  const analysis = analyzePlay(state.board, placements);
  const words = analysis.words.map((w) => w.word);
  // Otomatik modda her hamle; itiraz modunda yalnızca oyunu bitiren son hamle (itiraz
  // edilemeyeceği için) TDK'dan kontrol edilir.
  const mustCheck = row.validation === "auto" || playWouldEndGame(state, seat, placements);
  if (mustCheck) {
    const invalid = await findInvalidWords(words);
    if (invalid.length) {
      throw new GameError(`TDK sözlüğünde bulunamadı: ${invalid.join(", ")}`);
    }
  }

  let result: { words: string[]; score: number } | null = null;
  await mutateState(gameId, (r, s) => {
    const cur = applyTimeouts(s, r.turn_seconds) ?? s;
    const out = applyPlay(cur, seat, placements, { challengeable: r.validation === "challenge" });
    const now = out.analysis.words.map((w) => w.word);
    if (mustCheck && now.join("|") !== words.join("|")) {
      throw new GameError("Tahta değişti, hamleni tekrar dene.");
    }
    result = { words: now, score: out.analysis.score };
    return out.state;
  });
  return result!;
}

export async function passTurn(userId: string, gameId: string) {
  await mutateState(gameId, (r, s) => {
    const cur = applyTimeouts(s, r.turn_seconds) ?? s;
    const seat = seatOf(cur, userId);
    return applyPass(cur, seat);
  });
}

export async function exchangeTiles(userId: string, gameId: string, rawTiles: unknown) {
  if (!Array.isArray(rawTiles)) throw new GameError("Geçersiz istek.");
  const tiles = rawTiles.map((t) => (t === "?" ? "?" : toUpperTr(String(t))));
  await mutateState(gameId, (r, s) => {
    const cur = applyTimeouts(s, r.turn_seconds) ?? s;
    return applyExchange(cur, seatOf(cur, userId), tiles);
  });
}

export async function challengeLastPlay(userId: string, gameId: string) {
  const row = await loadGame(gameId);
  if (!row.state || row.status !== "active") throw new GameError("Oyun aktif değil.");
  const seat = seatOf(row.state, userId);
  if (!canChallenge(row.state, seat)) throw new GameError("Şu anda itiraz edilebilecek bir hamle yok.");
  const lp = row.state.lastPlay!;
  const invalid = await findInvalidWords(lp.words.map((w) => w.word));
  let upheld = false;
  await mutateState(gameId, (_r, s) => {
    if (!s.lastPlay || s.lastPlay.moveNo !== lp.moveNo || !canChallenge(s, seat)) {
      throw new GameError("İtiraz süresi doldu: sıradaki oyuncu hamlesini yaptı.");
    }
    upheld = invalid.length > 0;
    return applyChallenge(s, seat, invalid);
  });
  return { upheld, invalid };
}

/** Süresi dolan turları işler (oyuncular sayfayı yokladıkça çalışır). */
export async function tickTimeouts(gameId: string) {
  const row = await loadGame(gameId);
  if (row.status !== "active" || !row.state || !row.turn_seconds) return;
  if (!applyTimeouts(row.state, row.turn_seconds)) return;
  await mutateState(gameId, (r, s) => applyTimeouts(s, r.turn_seconds));
}

// ---------------------------------------------------------------------------
// İstemciye gönderilen görünüm (rakiplerin rafları gizli)
// ---------------------------------------------------------------------------

/**
 * Biten oyunun Elo puanlarını bir kez işler. games.rated_at ve rating_history'deki tekil kayıt
 * sayesinde aynı oyun iki kez puanlanamaz.
 */
export async function applyRatings(gameId: string) {
  await tx(async (c) => {
    const g = await c.query<GameRow>("SELECT * FROM games WHERE id = $1 FOR UPDATE", [gameId]);
    const game = g.rows[0];
    if (!game || game.status !== "finished" || game.rated_at || !game.state) return;
    const s = game.state;
    if (!isRatedGame(s)) {
      s.ratingChanges = null;
      s.ratingNote = `Bu oyun puanları değiştirmedi: ${MIN_PLAYS_FOR_RATING}'ten az kelime oynandı.`;
      await c.query("UPDATE games SET rated_at = now(), state = $1, version = version + 1 WHERE id = $2", [JSON.stringify(s), gameId]);
      return;
    }
    const ids = s.players.map((p) => p.userId);
    const u = await c.query<{ id: string; rating: number; rated_games: number }>(
      "SELECT id, rating, rated_games FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE",
      [ids],
    );
    const byId = new Map(u.rows.map((r) => [r.id, r]));
    const inputs = s.players.map((p) => ({
      rating: byId.get(p.userId)?.rating ?? 1200,
      ratedGames: byId.get(p.userId)?.rated_games ?? 0,
      score: p.score,
      left: p.left,
      team: p.team,
    }));
    const deltas = ratingChanges(inputs, s.winners ?? [], !!s.teamSize);
    s.ratingChanges = [];
    for (let i = 0; i < s.players.length; i++) {
      const before = inputs[i].rating;
      const after = applyFloor(before + deltas[i]);
      s.ratingChanges.push({ before, after, delta: after - before });
      await c.query("UPDATE users SET rating = $1, rated_games = rated_games + 1 WHERE id = $2", [after, s.players[i].userId]);
      await c.query(
        `INSERT INTO rating_history (user_id, game_id, rating_before, rating_after, delta, players, team_size)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (game_id, user_id) DO NOTHING`,
        [s.players[i].userId, gameId, before, after, after - before, s.players.length, s.teamSize ?? null],
      );
    }
    s.ratingNote = null;
    await c.query("UPDATE games SET rated_at = now(), state = $1, version = version + 1 WHERE id = $2", [JSON.stringify(s), gameId]);
  });
}

async function ratingsOf(ids: string[]) {
  const rows = await q<{ id: string; rating: number; rated_games: number }>(
    "SELECT id, rating, rated_games FROM users WHERE id = ANY($1)",
    [ids],
  );
  return new Map(rows.map((r) => [r.id, { rating: r.rating, provisional: r.rated_games < PROVISIONAL_GAMES }]));
}

export async function gameView(gameId: string, userId: string) {
  await tickTimeouts(gameId);
  let row = await loadGame(gameId);
  if (row.status === "finished" && !row.rated_at) {
    await applyRatings(gameId).catch((e) => console.error("Puan hesaplama hatası:", e));
    row = await loadGame(gameId);
  }
  const base = {
    id: row.id,
    code: row.code,
    status: row.status,
    hostId: row.host_id,
    maxPlayers: row.max_players,
    validation: row.validation,
    turnSeconds: row.turn_seconds,
    isPublic: row.is_public,
    teamSize: row.team_size,
    version: row.version,
    serverNow: Date.now(),
  };

  if (row.status === "lobby" || !row.state) {
    const members = await lobbyMembers(gameId);
    const lr = await ratingsOf(members.map((m) => m.user_id));
    return {
      ...base,
      isMember: members.some((m) => m.user_id === userId),
      lobby: members.map((m) => ({
        userId: m.user_id,
        username: m.username,
        team: m.team,
        rating: lr.get(m.user_id)?.rating ?? 1200,
        provisional: lr.get(m.user_id)?.provisional ?? true,
      })),
      game: null,
    };
  }

  const s = row.state;
  const seat = seatOf(s, userId);
  const myTeam = seat >= 0 ? s.players[seat].team : null;
  const pr = await ratingsOf(s.players.map((p) => p.userId));
  return {
    ...base,
    isMember: seat >= 0,
    lobby: null,
    game: {
      board: s.board,
      bagCount: s.bag.length,
      tileSets: s.tileSets,
      turn: s.turn,
      turnStartedAt: s.turnStartedAt,
      moveNo: s.moveNo,
      mySeat: seat,
      myTeam,
      teamScores: s.teamSize ? teamScores(s) : null,
      myRack: seat >= 0 ? s.players[seat].rack : [],
      canChallenge: seat >= 0 && canChallenge(s, seat),
      players: s.players.map((p, i) => ({
        seat: i,
        userId: p.userId,
        username: p.username,
        score: p.score,
        rackCount: p.rack.length,
        left: p.left,
        team: p.team ?? null,
        // Oyun bitip puanlandıysa oyun öncesi puan gösterilir (değişim ayrıca ratingChanges'ta).
        rating: s.ratingChanges?.[i]?.before ?? pr.get(p.userId)?.rating ?? 1200,
        provisional: pr.get(p.userId)?.provisional ?? true,
        // Oyun bitince kalan taşlar herkese gösterilir; takım modunda takım arkadaşları birbirinin rafını görür.
        rack: s.finished || (s.teamSize && myTeam !== null && p.team === myTeam && i !== seat) ? p.rack : undefined,
      })),
      lastPlay: s.lastPlay
        ? {
            seat: s.lastPlay.seat,
            moveNo: s.lastPlay.moveNo,
            words: s.lastPlay.words.map((w) => ({ word: w.word, score: w.score })),
            score: s.lastPlay.score,
            challengeable: s.lastPlay.challengeable,
          }
        : null,
      log: s.log.slice(-80),
      finished: s.finished,
      endReason: s.endReason ?? null,
      winners: s.winners ?? [],
      endAdjustments: s.endAdjustments ?? null,
      ratingChanges: s.ratingChanges ?? null,
      ratingNote: s.ratingNote ?? null,
      // Oyun sürerken o ana kadarki en yüksek kelime; bitince bonus verilen kelime.
      bestWord: (() => {
        const b = s.finished ? (s.bestWord ?? null) : bestMoveOf(s);
        return b ? { word: b.word, score: b.score, names: b.seats.map((i) => s.players[i].username) } : null;
      })(),
    },
  };
}

export type GameView = Awaited<ReturnType<typeof gameView>>;

export async function listGames(userId: string) {
  const mine = await q<{
    id: string; code: string; status: GameStatus; max_players: number; state: GameState | null;
    updated_at: string; players: number; host_id: string; team_size: number | null;
  }>(
    `SELECT g.id, g.code, g.status, g.max_players, g.state, g.updated_at, g.host_id, g.team_size,
            (SELECT count(*)::int FROM game_players x WHERE x.game_id = g.id) AS players
     FROM games g JOIN game_players gp ON gp.game_id = g.id
     WHERE gp.user_id = $1 ORDER BY g.updated_at DESC LIMIT 50`,
    [userId],
  );
  const open = await q<{ id: string; code: string; max_players: number; validation: string; turn_seconds: number | null; team_size: number | null; host: string; players: number }>(
    `SELECT g.id, g.code, g.max_players, g.validation, g.turn_seconds, g.team_size, u.username AS host,
            (SELECT count(*)::int FROM game_players x WHERE x.game_id = g.id) AS players
     FROM games g JOIN users u ON u.id = g.host_id
     WHERE g.status = 'lobby' AND g.is_public = true
       AND g.updated_at > now() - interval '1 hour'
       AND NOT EXISTS (SELECT 1 FROM game_players y WHERE y.game_id = g.id AND y.user_id = $1)
     ORDER BY g.created_at DESC LIMIT 30`,
    [userId],
  );
  return {
    mine: mine.map((g) => {
      const s = g.state;
      const seat = s ? s.players.findIndex((p) => p.userId === userId) : -1;
      return {
        id: g.id,
        code: g.code,
        status: g.status,
        maxPlayers: g.max_players,
        teamSize: g.team_size,
        teamScores: s && s.teamSize ? teamScores(s) : null,
        playerCount: s ? s.players.length : g.players,
        players: s ? s.players.map((p) => ({ username: p.username, score: p.score, left: p.left, team: p.team ?? null })) : [],
        myTurn: !!s && !s.finished && s.turn === seat,
        turnName: s && !s.finished ? s.players[s.turn]?.username : null,
        iWon: !!s?.finished && (s.winners ?? []).includes(seat),
        updatedAt: g.updated_at,
        isHost: g.host_id === userId,
      };
    }),
    open: open.filter((g) => g.players < g.max_players),
  };
}

/**
 * Deneme kontrolü: sıra oyuncuda değilken dizdiği taşların oluşturduğu kelimeleri ve puanı hesaplar,
 * kelimeleri TDK'dan kontrol eder. Oyun durumunu değiştirmez.
 */
export async function checkPlacements(userId: string, gameId: string, rawPlacements: unknown) {
  const placements = parsePlacements(rawPlacements);
  const row = await loadGame(gameId);
  if (!row.state || row.status !== "active") throw new GameError("Oyun aktif değil.");
  const seat = seatOf(row.state, userId);
  if (seat < 0 || row.state.players[seat].left) throw new GameError("Bu oyunda oyuncu değilsin.");
  // Denemede yalnızca kendi rafındaki taşlar kullanılabilir (sözlüğü serbestçe sorgulamaya izin verme).
  const rack = [...row.state.players[seat].rack];
  for (const p of placements) {
    const i = rack.indexOf(p.b ? "?" : p.l);
    if (i < 0) throw new GameError("Rafında olmayan bir taş kullanamazsın.");
    rack.splice(i, 1);
  }
  const analysis = analyzePlay(row.state.board, placements);
  const invalid = new Set(await findInvalidWords(analysis.words.map((w) => w.word)));
  return {
    words: analysis.words.map((w) => ({ word: w.word, score: w.score, valid: !invalid.has(w.word) })),
    score: analysis.score,
    bingo: analysis.bingo,
    moveNo: row.state.moveNo,
  };
}

/** Ana sayfa için: kendi puanım, sıram ve son puan değişimlerim. */
export async function myRating(userId: string) {
  const u = await q<{ rating: number; rated_games: number }>("SELECT rating, rated_games FROM users WHERE id = $1", [userId]);
  const me = u[0] ?? { rating: 1200, rated_games: 0 };
  const rank =
    me.rated_games > 0
      ? (await q<{ n: number }>("SELECT count(*)::int + 1 AS n FROM users WHERE rated_games > 0 AND rating > $1", [me.rating]))[0].n
      : null;
  const history = await q<{ delta: number; rating_after: number; players: number; team_size: number | null; created_at: string }>(
    `SELECT delta, rating_after, players, team_size, created_at FROM rating_history
     WHERE user_id = $1 ORDER BY id DESC LIMIT 20`,
    [userId],
  );
  return {
    rating: me.rating,
    ratedGames: me.rated_games,
    provisional: me.rated_games < PROVISIONAL_GAMES,
    rank,
    history: history.reverse().map((h) => ({ delta: h.delta, after: h.rating_after, players: h.players, teamSize: h.team_size, at: h.created_at })),
  };
}

export async function leaderboard(limit = 100) {
  return q<{ id: string; username: string; rating: number; rated_games: number }>(
    `SELECT id, username, rating, rated_games FROM users WHERE rated_games > 0
     ORDER BY rating DESC, rated_games DESC, username LIMIT $1`,
    [limit],
  );
}
