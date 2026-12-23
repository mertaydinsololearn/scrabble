// Saf oyun motoru: veritabanı veya sözlük bilgisi içermez.
// Hem sunucuda (yetkili kontrol) hem tarayıcıda (puan önizlemesi) kullanılır.

import {
  ALPHABET,
  BEST_WORD_BONUS,
  BINGO_BONUS,
  BLANK,
  BOARD_SIZE,
  CENTER,
  LETTER_DISTRIBUTION,
  PREMIUMS,
  RACK_SIZE,
  TEAM_NAMES,
  TEAM_SIZES,
  isLetter,
  letterValue,
  tileSetsFor,
} from "./constants";
import {
  BestWord,
  Board,
  FormedWord,
  GameError,
  GameState,
  LogEntry,
  LogKind,
  Placement,
  PlayerState,
} from "./types";

export type Rand = () => number;

export const cryptoRandom: Rand = () => {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};

export function shuffle<T>(arr: T[], rand: Rand = cryptoRandom): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createBag(sets: number, rand: Rand = cryptoRandom): string[] {
  const bag: string[] = [];
  for (const [letter, [count]] of Object.entries(LETTER_DISTRIBUTION)) {
    for (let i = 0; i < count * sets; i++) bag.push(letter);
  }
  return shuffle(bag, rand);
}

export function emptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => null));
}

export function isBoardEmpty(board: Board): boolean {
  return board.every((row) => row.every((c) => c === null));
}

function rackValue(rack: string[]): number {
  return rack.reduce((s, l) => s + (l === BLANK ? 0 : letterValue(l)), 0);
}

function addLog(state: GameState, seat: number | null, kind: LogKind, text: string, score?: number, moveNo?: number) {
  const entry: LogEntry = { at: Date.now(), seat, kind, text };
  if (score !== undefined) entry.score = score;
  if (moveNo !== undefined) entry.moveNo = moveNo;
  state.log.push(entry);
  if (state.log.length > 300) state.log = state.log.slice(-300);
}

function draw(state: GameState, n: number): string[] {
  return state.bag.splice(0, Math.min(n, state.bag.length));
}

export function activeSeats(state: GameState): number[] {
  return state.players.map((p, i) => (p.left ? -1 : i)).filter((i) => i >= 0);
}

/** Sıra kurası için harf sırası: joker en başta, sonra alfabe sırası. */
function orderRank(tile: string): number {
  return tile === BLANK ? -1 : ALPHABET.indexOf(tile);
}

// ---------------------------------------------------------------------------
// Oyunu başlatma
// ---------------------------------------------------------------------------

export function teamScores(state: GameState): number[] {
  const totals = [0, 0];
  for (const p of state.players) if (p.team === 0 || p.team === 1) totals[p.team] += p.score;
  return totals;
}

export function startGame(
  members: { userId: string; username: string; team?: number | null }[],
  rand: Rand = cryptoRandom,
  now = Date.now(),
  teamSize: number | null = null,
): GameState {
  if (members.length < 2) throw new GameError("Oyunu başlatmak için en az 2 oyuncu gerekli.");
  if (members.length > 10) throw new GameError("Bir oyunda en fazla 10 oyuncu olabilir.");
  if (teamSize !== null) {
    if (!TEAM_SIZES.includes(teamSize)) throw new GameError("Takım boyutu 2, 3 ya da 4 olmalı.");
    if (members.length !== teamSize * 2) {
      throw new GameError(`${teamSize}v${teamSize} oyun için tam ${teamSize * 2} oyuncu gerekli.`);
    }
    const counts = [0, 0];
    for (const m of members) {
      if (m.team !== 0 && m.team !== 1) throw new GameError("Her oyuncunun bir takımı olmalı.");
      counts[m.team] += 1;
    }
    if (counts[0] !== teamSize || counts[1] !== teamSize) throw new GameError("İki takımın oyuncu sayısı eşit olmalı.");
  }

  const tileSets = tileSetsFor(members.length);

  // Kurallar: her oyuncu bir taş çeker, alfabe başına en yakın harfi çeken başlar
  // ve oyuncular bu sıraya göre oturur. Eşitlikte rastgele.
  const orderBag = createBag(tileSets, rand);
  const draws = members.map((m, i) => ({ m, tile: orderBag[i], tie: rand() }));
  draws.sort((a, b) => orderRank(a.tile) - orderRank(b.tile) || a.tie - b.tie);

  // Takım modunda: en iyi taşı çekenin takımı başlar, sıra takımlar arasında dönüşümlüdür.
  let ordered = draws;
  if (teamSize !== null) {
    const startTeam = draws[0].m.team;
    const first = draws.filter((d) => d.m.team === startTeam);
    const second = draws.filter((d) => d.m.team !== startTeam);
    ordered = [];
    for (let i = 0; i < teamSize; i++) ordered.push(first[i], second[i]);
  }

  const state: GameState = {
    board: emptyBoard(),
    bag: createBag(tileSets, rand),
    players: ordered.map((d) => ({
      userId: d.m.userId,
      username: d.m.username,
      rack: [],
      score: 0,
      left: false,
      team: teamSize !== null ? (d.m.team as number) : null,
    })),
    turn: 0,
    turnStartedAt: now,
    consecutivePasses: 0,
    moveNo: 0,
    tileSets,
    teamSize,
    lastPlay: null,
    log: [],
    finished: false,
  };
  for (const p of state.players) p.rack = draw(state, RACK_SIZE);

  const desc = draws.map((d) => `${d.m.username}: ${d.tile === BLANK ? "joker" : d.tile}`).join(", ");
  const startText =
    teamSize !== null
      ? `${TEAM_NAMES[state.players[0].team!]} takımı başlıyor, sıra takımlar arasında dönüşümlü. İlk hamle ${state.players[0].username} oyuncusunda.`
      : `İlk hamle ${state.players[0].username} oyuncusunda.`;
  addLog(state, null, "order", `Sıra kurası — ${desc}. ${startText}`);
  return state;
}

// ---------------------------------------------------------------------------
// Hamle analizi (tahta kuralları + puan)
// ---------------------------------------------------------------------------

export interface PlayAnalysis {
  words: FormedWord[];
  score: number;
  bingo: boolean;
}

export function analyzePlay(board: Board, placements: Placement[]): PlayAnalysis {
  if (placements.length === 0) throw new GameError("Tahtaya taş koymadın.");
  if (placements.length > RACK_SIZE) throw new GameError("Bir hamlede en fazla 7 taş konabilir.");

  const seen = new Set<string>();
  for (const p of placements) {
    if (!Number.isInteger(p.r) || !Number.isInteger(p.c) || p.r < 0 || p.c < 0 || p.r >= BOARD_SIZE || p.c >= BOARD_SIZE) {
      throw new GameError("Tahta dışına taş konamaz.");
    }
    if (!isLetter(p.l)) throw new GameError(`Geçersiz harf: ${p.l}`);
    const k = `${p.r},${p.c}`;
    if (seen.has(k)) throw new GameError("Aynı kareye iki taş konamaz.");
    seen.add(k);
    if (board[p.r][p.c]) throw new GameError("Dolu bir kareye taş konamaz.");
  }

  const rows = new Set(placements.map((p) => p.r));
  const cols = new Set(placements.map((p) => p.c));
  if (rows.size > 1 && cols.size > 1) throw new GameError("Taşlar tek bir satır ya da sütun üzerinde olmalı.");

  const first = isBoardEmpty(board);
  const temp: (null | { l: string; b: boolean; isNew: boolean })[][] = board.map((row) =>
    row.map((c) => (c ? { l: c.l, b: c.b, isNew: false } : null)),
  );
  for (const p of placements) temp[p.r][p.c] = { l: p.l, b: p.b, isNew: true };

  if (first) {
    if (!seen.has(`${CENTER},${CENTER}`)) throw new GameError("İlk kelime ortadaki yıldızdan geçmeli.");
    if (placements.length < 2) throw new GameError("İlk kelime en az iki harfli olmalı.");
  }

  // Yön ve boşluksuzluk
  let dir: "h" | "v";
  if (placements.length === 1) {
    const p = placements[0];
    const hasH = (p.c > 0 && temp[p.r][p.c - 1]) || (p.c < BOARD_SIZE - 1 && temp[p.r][p.c + 1]);
    dir = hasH ? "h" : "v";
  } else {
    dir = rows.size === 1 ? "h" : "v";
  }
  if (dir === "h") {
    const r = placements[0].r;
    const cs = placements.map((p) => p.c);
    for (let c = Math.min(...cs); c <= Math.max(...cs); c++) {
      if (!temp[r][c]) throw new GameError("Kelimenin harfleri arasında boşluk olamaz.");
    }
  } else {
    const c = placements[0].c;
    const rs = placements.map((p) => p.r);
    for (let r = Math.min(...rs); r <= Math.max(...rs); r++) {
      if (!temp[r][c]) throw new GameError("Kelimenin harfleri arasında boşluk olamaz.");
    }
  }

  if (!first) {
    const touches = placements.some(({ r, c }) =>
      [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].some(
        ([rr, cc]) => rr >= 0 && cc >= 0 && rr < BOARD_SIZE && cc < BOARD_SIZE && board[rr][cc],
      ),
    );
    if (!touches) throw new GameError("Yeni kelime tahtadaki taşlara bağlanmalı.");
  }

  const wordAt = (r: number, c: number, d: "h" | "v"): FormedWord | null => {
    const dr = d === "v" ? 1 : 0;
    const dc = d === "h" ? 1 : 0;
    let sr = r, sc = c;
    while (sr - dr >= 0 && sc - dc >= 0 && temp[sr - dr][sc - dc]) { sr -= dr; sc -= dc; }
    const cells: [number, number][] = [];
    let rr = sr, cc = sc;
    while (rr < BOARD_SIZE && cc < BOARD_SIZE && temp[rr][cc]) { cells.push([rr, cc]); rr += dr; cc += dc; }
    if (cells.length < 2) return null;
    let sum = 0;
    let mult = 1;
    let word = "";
    for (const [r2, c2] of cells) {
      const t = temp[r2][c2]!;
      word += t.l;
      let v = t.b ? 0 : letterValue(t.l);
      if (t.isNew) {
        const prem = PREMIUMS[r2][c2];
        if (prem === "DL") v *= 2;
        else if (prem === "TL") v *= 3;
        else if (prem === "DW" || prem === "ST") mult *= 2;
        else if (prem === "TW") mult *= 3;
      }
      sum += v;
    }
    return { word, score: sum * mult, cells };
  };

  const words: FormedWord[] = [];
  const main = wordAt(placements[0].r, placements[0].c, dir);
  if (main) words.push(main);
  const cross = dir === "h" ? "v" : "h";
  for (const p of placements) {
    const w = wordAt(p.r, p.c, cross);
    if (w) words.push(w);
  }
  if (words.length === 0) throw new GameError("En az iki harfli bir kelime oluşturmalısın.");

  const bingo = placements.length === RACK_SIZE;
  const score = words.reduce((s, w) => s + w.score, 0) + (bingo ? BINGO_BONUS : 0);
  return { words, score, bingo };
}

// ---------------------------------------------------------------------------
// Durum değiştiren işlemler. Hepsi yeni bir durum döndürür.
// ---------------------------------------------------------------------------

function assertTurn(state: GameState, seat: number) {
  if (state.finished) throw new GameError("Oyun bitti.");
  if (seat < 0 || seat >= state.players.length || state.players[seat].left) throw new GameError("Bu oyunda oyuncu değilsin.");
  if (state.turn !== seat) throw new GameError("Sıra sende değil.");
}

function closeChallengeWindow(state: GameState) {
  if (state.lastPlay) state.lastPlay.challengeable = false;
}

function nextTurn(state: GameState, now: number) {
  const n = state.players.length;
  for (let i = 1; i <= n; i++) {
    const s = (state.turn + i) % n;
    if (!state.players[s].left) {
      state.turn = s;
      break;
    }
  }
  state.turnStartedAt = now;
}

/** Raftan taşları düşer; yoksa hata. Joker taşlar "?" olarak düşülür. */
function takeFromRack(rack: string[], tiles: string[]): string[] {
  const r = [...rack];
  for (const t of tiles) {
    const i = r.indexOf(t);
    if (i < 0) throw new GameError("Rafında olmayan bir taş kullanamazsın.");
    r.splice(i, 1);
  }
  return r;
}

/** Hamle oyunu bitirecek mi? (Torba boş ve raf boşalıyor) */
export function playWouldEndGame(state: GameState, seat: number, placements: Placement[]): boolean {
  return state.bag.length === 0 && state.players[seat].rack.length === placements.length;
}

export interface PlayResult {
  state: GameState;
  analysis: PlayAnalysis;
}

export function applyPlay(
  input: GameState,
  seat: number,
  placements: Placement[],
  opts: { challengeable: boolean; now?: number },
): PlayResult {
  const now = opts.now ?? Date.now();
  const state = structuredClone(input);
  assertTurn(state, seat);
  const analysis = analyzePlay(state.board, placements);
  const player = state.players[seat];
  player.rack = takeFromRack(player.rack, placements.map((p) => (p.b ? BLANK : p.l)));

  closeChallengeWindow(state);
  state.moveNo += 1;
  for (const p of placements) state.board[p.r][p.c] = { l: p.l, b: p.b, s: seat, m: state.moveNo };
  player.score += analysis.score;
  const drawn = draw(state, RACK_SIZE - player.rack.length);
  player.rack.push(...drawn);

  const prevPasses = state.consecutivePasses;
  state.consecutivePasses = 0;
  const wentOut = player.rack.length === 0 && state.bag.length === 0;
  state.lastPlay = {
    seat,
    moveNo: state.moveNo,
    placements,
    words: analysis.words,
    score: analysis.score,
    drawn,
    prevPasses,
    challengeable: opts.challengeable && !wentOut,
  };
  state.plays = [
    ...(state.plays ?? []),
    {
      seat,
      moveNo: state.moveNo,
      score: analysis.score - (analysis.bingo ? BINGO_BONUS : 0), // en iyi hamle bonusunda 7 taş bonusu sayılmaz
      words: analysis.words.map((w) => ({ word: w.word, score: w.score })),
    },
  ];
  const wordsText = analysis.words.map((w) => `${w.word} (${w.score})`).join(", ");
  addLog(state, seat, "play", `${player.username}: ${wordsText}${analysis.bingo ? " + 50 bonus" : ""}`, analysis.score, state.moveNo);

  if (wentOut) {
    endGame(state, `${player.username} elindeki tüm taşları bitirdi.`, seat);
  } else {
    nextTurn(state, now);
  }
  return { state, analysis };
}

export function applyPass(input: GameState, seat: number, opts: { now?: number; timeout?: boolean } = {}): GameState {
  const now = opts.now ?? Date.now();
  const state = structuredClone(input);
  assertTurn(state, seat);
  closeChallengeWindow(state);
  state.consecutivePasses += 1;
  const name = state.players[seat].username;
  addLog(state, seat, opts.timeout ? "timeout" : "pass", opts.timeout ? `${name}: süre doldu, pas.` : `${name} pas geçti.`);
  if (checkAllPassedTwice(state)) return state;
  nextTurn(state, now);
  return state;
}

function checkAllPassedTwice(state: GameState): boolean {
  if (state.consecutivePasses >= activeSeats(state).length * 2) {
    endGame(state, "Bütün oyuncular arka arkaya iki kez pas geçti.", null);
    return true;
  }
  return false;
}

export function applyExchange(input: GameState, seat: number, tiles: string[], rand: Rand = cryptoRandom, now = Date.now()): GameState {
  const state = structuredClone(input);
  assertTurn(state, seat);
  if (tiles.length === 0) throw new GameError("Değiştirmek için en az bir taş seç.");
  if (state.bag.length < tiles.length) throw new GameError(`Torbada yeterli taş yok (torbada ${state.bag.length} taş var).`);
  const player = state.players[seat];
  player.rack = takeFromRack(player.rack, tiles);
  closeChallengeWindow(state);
  const drawn = draw(state, tiles.length);
  player.rack.push(...drawn);
  state.bag = shuffle([...state.bag, ...tiles], rand);
  state.consecutivePasses = 0;
  addLog(state, seat, "exchange", `${player.username} ${tiles.length} taş değiştirdi.`);
  nextTurn(state, now);
  return state;
}

/** İtiraz edilebilir son hamle var mı ve bu oyuncu itiraz edebilir mi? */
export function canChallenge(state: GameState, seat: number): boolean {
  const lp = state.lastPlay;
  return (
    !state.finished &&
    !!lp &&
    lp.challengeable &&
    lp.seat !== seat &&
    seat >= 0 &&
    seat < state.players.length &&
    !state.players[seat].left &&
    // Takım modunda yalnızca rakip takım itiraz edebilir.
    (!state.teamSize || state.players[seat].team !== state.players[lp.seat].team)
  );
}

/**
 * İtirazı sonuçlandırır. invalidWords sözlükte bulunamayan kelimelerdir.
 * - Kelime(ler) geçersizse: hamle geri alınır, taşlar oyuncuya döner, oyuncu sırasını kaybeder.
 * - Hepsi geçerliyse: itiraz eden, kelimenin puanı kadar puan kaybeder.
 */
export function applyChallenge(input: GameState, challengerSeat: number, invalidWords: string[]): GameState {
  const state = structuredClone(input);
  if (!canChallenge(state, challengerSeat)) throw new GameError("Şu anda itiraz edilebilecek bir hamle yok.");
  const lp = state.lastPlay!;
  const mover = state.players[lp.seat];
  const challenger = state.players[challengerSeat];

  if (invalidWords.length > 0) {
    for (const p of lp.placements) state.board[p.r][p.c] = null;
    mover.rack = takeFromRack(mover.rack, lp.drawn);
    mover.rack.push(...lp.placements.map((p) => (p.b ? BLANK : p.l)));
    state.bag = shuffle([...state.bag, ...lp.drawn]);
    mover.score -= lp.score;
    // Hamlesi geri alınan oyuncu sırasını kaybetmiş sayılır (pas gibi).
    state.consecutivePasses = lp.prevPasses + 1;
    lp.challengeable = false;
    addLog(
      state,
      challengerSeat,
      "challenge-upheld",
      `${challenger.username} itiraz etti: ${invalidWords.join(", ")} sözlükte yok. ${mover.username} taşlarını geri aldı ve sırasını kaybetti.`,
      -lp.score,
    );
    // Geri alınan hamle en iyi hamle yarışından çıkar.
    state.plays = (state.plays ?? []).filter((p) => p.moveNo !== lp.moveNo);
    state.lastPlay = null;
    checkAllPassedTwice(state);
  } else {
    challenger.score -= lp.score;
    lp.challengeable = false;
    addLog(
      state,
      challengerSeat,
      "challenge-rejected",
      `${challenger.username} itiraz etti ama kelime(ler) geçerli. ${challenger.username} ${lp.score} puan kaybetti.`,
      -lp.score,
    );
  }
  return state;
}

export function applyLeave(input: GameState, seat: number, rand: Rand = cryptoRandom, now = Date.now()): GameState {
  const state = structuredClone(input);
  if (state.finished) throw new GameError("Oyun zaten bitti.");
  const p = state.players[seat];
  if (!p || p.left) throw new GameError("Bu oyunda oyuncu değilsin.");
  p.left = true;
  state.bag = shuffle([...state.bag, ...p.rack], rand);
  p.rack = [];
  if (state.lastPlay?.seat === seat) state.lastPlay.challengeable = false;
  addLog(state, seat, "leave", `${p.username} oyundan ayrıldı.`);
  if (state.teamSize) {
    const emptyTeam = [0, 1].find((t) => !state.players.some((q) => q.team === t && !q.left));
    if (emptyTeam !== undefined) {
      endGame(state, `${TEAM_NAMES[emptyTeam]} takımında oyuncu kalmadı.`, null, 1 - emptyTeam);
      return state;
    }
  }
  const active = activeSeats(state);
  if (active.length < 2) {
    endGame(state, "Diğer oyuncular ayrıldığı için oyun bitti.", null);
    return state;
  }
  if (state.turn === seat) nextTurn(state, now);
  checkAllPassedTwice(state);
  return state;
}

/** Süre aşımı olan turları otomatik pas olarak işler. Değişiklik yoksa null döner. */
export function applyTimeouts(input: GameState, turnSeconds: number | null, now = Date.now()): GameState | null {
  if (!turnSeconds || input.finished) return null;
  const ms = turnSeconds * 1000;
  if (now - input.turnStartedAt < ms) return null;
  let state = input;
  let guard = 0;
  while (!state.finished && now - state.turnStartedAt >= ms && guard++ < 50) {
    const deadline = state.turnStartedAt + ms;
    state = applyPass(state, state.turn, { now: deadline, timeout: true });
  }
  return state;
}

export function endGame(state: GameState, reason: string, outSeat: number | null, forceTeam?: number) {
  state.finished = true;
  state.endReason = reason;
  closeChallengeWindow(state);
  const adj = state.players.map(() => 0);
  let leftovers = 0;
  state.players.forEach((p, i) => {
    if (p.left) return;
    const v = rackValue(p.rack);
    adj[i] -= v;
    leftovers += v;
  });
  if (outSeat !== null) adj[outSeat] += leftovers;
  state.players.forEach((p, i) => (p.score += adj[i]));
  state.endAdjustments = adj;
  // Tek turda en çok puan alan hamleyi yapan(lar)a +10 (kazanan belirlenmeden önce).
  const top = bestMoveOf(state);
  state.bestWord = top ? { ...top, bonus: BEST_WORD_BONUS } : null;
  if (top) {
    for (const i of top.seats) state.players[i].score += BEST_WORD_BONUS;
    const names = top.seats.map((i) => state.players[i].username).join(", ");
    addLog(state, null, "end", `En yüksek puanlı hamle: ${top.word} (${top.score}) — ${names} +${BEST_WORD_BONUS} puan.`, BEST_WORD_BONUS);
  }
  if (state.teamSize) {
    const totals = teamScores(state);
    const best = Math.max(...totals);
    const winTeams = forceTeam !== undefined ? [forceTeam] : [0, 1].filter((t) => totals[t] === best);
    state.winners = state.players.map((p, i) => (winTeams.includes(p.team!) ? i : -1)).filter((i) => i >= 0);
    const names = winTeams.map((t) => `${TEAM_NAMES[t]} takımı`).join(" ve ");
    addLog(state, null, "end", `Oyun bitti: ${reason} Kazanan: ${names} (${TEAM_NAMES[0]} ${totals[0]} – ${TEAM_NAMES[1]} ${totals[1]}).`);
    return;
  }
  const active = activeSeats(state);
  const best = Math.max(...active.map((i) => state.players[i].score));
  state.winners = active.filter((i) => state.players[i].score === best);
  addLog(state, null, "end", `Oyun bitti: ${reason} Kazanan: ${state.winners.map((i) => state.players[i].username).join(", ")}.`);
}

/**
 * Şu ana kadar tek turda en çok puan alan hamle: o hamlede oluşan bütün kelimelerin puanı toplanır,
 * 7 taş bonusu (+50) sayılmaz. Oyundan ayrılan oyuncuların hamleleri sayılmaz. Eşitlikte bütün sahipleri döner.
 */
export function bestMoveOf(state: GameState): Omit<BestWord, "bonus"> | null {
  let best: Omit<BestWord, "bonus"> | null = null;
  for (const play of state.plays ?? []) {
    if (state.players[play.seat]?.left) continue;
    const score = play.words.reduce((s, w) => s + w.score, 0);
    const word = play.words.map((w) => w.word).join(", ");
    if (!best || score > best.score) best = { word, score, seats: [play.seat] };
    else if (score === best.score && !best.seats.includes(play.seat)) best.seats.push(play.seat);
  }
  return best;
}

export function rackCount(p: PlayerState): number {
  return p.rack.length;
}
