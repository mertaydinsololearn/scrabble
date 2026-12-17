import { describe, expect, it } from "vitest";
import {
  analyzePlay,
  applyChallenge,
  applyExchange,
  applyLeave,
  applyPass,
  applyPlay,
  applyTimeouts,
  createBag,
  emptyBoard,
  startGame,
} from "../lib/game/engine";
import { GameState, Placement } from "../lib/game/types";

function seeded(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

const members = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, username: `oyuncu${i}` }));

function row(word: string, r: number, c: number): Placement[] {
  return [...word].map((l, i) => ({ r, c: c + i, l, b: false }));
}
function col(word: string, r: number, c: number): Placement[] {
  return [...word].map((l, i) => ({ r: r + i, c, l, b: false }));
}

/** Testte rafı istediğimiz harflerle doldurur. */
function withRack(state: GameState, seat: number, letters: string[]): GameState {
  const s = structuredClone(state);
  s.players[seat].rack = letters;
  return s;
}

describe("harf seti", () => {
  it("100 taş, 2 joker", () => {
    const bag = createBag(1);
    expect(bag.length).toBe(100);
    expect(bag.filter((x) => x === "?").length).toBe(2);
    expect(bag.filter((x) => x === "A").length).toBe(12);
  });
  it("5+ oyuncuda iki takım", () => {
    const s = startGame(members(10), seeded());
    expect(s.tileSets).toBe(2);
    expect(s.bag.length).toBe(200 - 70);
    s.players.forEach((p) => expect(p.rack.length).toBe(7));
  });
  it("10'dan fazla oyuncu kabul edilmez", () => {
    expect(() => startGame(members(11))).toThrow();
  });
});

describe("hamle analizi", () => {
  it("ilk kelime yıldızdan geçmeli ve 2 kat puan", () => {
    const board = emptyBoard();
    expect(() => analyzePlay(board, row("KAR", 0, 0))).toThrow(/yıldız/);
    // K(1)+A(1)+R(1)=3, yıldız ×2 = 6
    const a = analyzePlay(board, row("KAR", 7, 6));
    expect(a.score).toBe(6);
    expect(a.words.map((w) => w.word)).toEqual(["KAR"]);
  });

  it("boşluk ve bağlantı kontrolü", () => {
    const board = emptyBoard();
    expect(() => analyzePlay(board, [...row("KA", 7, 6), { r: 7, c: 9, l: "R", b: false }])).toThrow(/boşluk/);
    expect(() => analyzePlay(board, [{ r: 7, c: 7, l: "A", b: false }, { r: 8, c: 8, l: "B", b: false }])).toThrow(/satır/);
  });

  it("çapraz kelimeler ve harf katları, joker 0 puan", () => {
    let s = startGame(members(2), seeded());
    s = withRack(s, 0, ["K", "A", "R", "E", "L", "M", "N"]);
    s = applyPlay(s, 0, row("KAR", 7, 6), { challengeable: false }).state;
    // İkinci oyuncu A'nın altından dikey "AT" yerine "ALT"? A(7,7) -> L(8,7) -> T(9,7)
    s = withRack(s, 1, ["L", "T", "?", "E", "E", "E", "E"]);
    const pl: Placement[] = [
      { r: 8, c: 7, l: "L", b: false },
      { r: 9, c: 7, l: "T", b: true },
    ];
    const a = analyzePlay(s.board, pl);
    expect(a.words.map((w) => w.word)).toEqual(["ALT"]);
    // A=1 (eski, prim yok), L (8,7) normal = 1, T joker = 0 → 2
    expect(a.score).toBe(2);
    const r = applyPlay(s, 1, pl, { challengeable: false });
    expect(r.state.players[1].rack.filter((x) => x === "?").length).toBe(0);
    expect(r.state.turn).toBe(0);
  });

  it("7 taş bonusu", () => {
    const board = emptyBoard();
    const a = analyzePlay(board, row("KALEMLİ", 7, 4));
    expect(a.bingo).toBe(true);
    expect(a.score).toBeGreaterThan(50);
  });
});

describe("pas, değiştirme, itiraz, bitiş", () => {
  it("herkes iki kez pas geçince oyun biter ve kalan taşlar düşülür", () => {
    let s = startGame(members(3), seeded());
    for (let i = 0; i < 6; i++) s = applyPass(s, s.turn);
    expect(s.finished).toBe(true);
    s.players.forEach((p) => expect(p.score).toBeLessThanOrEqual(0));
  });

  it("taş değiştirme sırayı geçirir, raf 7 kalır", () => {
    let s = startGame(members(2), seeded());
    const before = s.bag.length;
    s = applyExchange(s, 0, s.players[0].rack.slice(0, 3));
    expect(s.players[0].rack.length).toBe(7);
    expect(s.bag.length).toBe(before);
    expect(s.turn).toBe(1);
  });

  it("geçerli kelimeye itiraz edene ceza", () => {
    let s = startGame(members(3), seeded());
    s = withRack(s, 0, ["K", "A", "R", "E", "L", "M", "N"]);
    s = applyPlay(s, 0, row("KAR", 7, 6), { challengeable: true }).state;
    s = applyChallenge(s, 2, []);
    expect(s.players[2].score).toBe(-6);
    expect(s.players[0].score).toBe(6);
    expect(() => applyChallenge(s, 1, [])).toThrow();
  });

  it("geçersiz kelimeye itiraz: taşlar geri döner", () => {
    let s = startGame(members(2), seeded());
    s = withRack(s, 0, ["X".replace("X", "Z"), "Z", "A", "E", "L", "M", "N"]);
    const bagBefore = s.bag.length;
    s = applyPlay(s, 0, row("ZZA", 7, 6), { challengeable: true }).state;
    expect(s.players[0].score).toBeGreaterThan(0);
    s = applyChallenge(s, 1, ["ZZA"]);
    expect(s.players[0].score).toBe(0);
    expect(s.board[7][7]).toBeNull();
    expect([...s.players[0].rack].sort()).toEqual(["A", "E", "L", "M", "N", "Z", "Z"].sort());
    expect(s.bag.length).toBe(bagBefore);
    expect(s.turn).toBe(1);
  });

  it("torba boşken rafı bitiren oyuncu diğerlerinin taş puanını alır", () => {
    let s = startGame(members(2), seeded());
    s.bag = [];
    s = withRack(s, 0, ["K", "A", "R"]);
    s = withRack(s, 1, ["J", "A"]); // 10 + 1
    s = applyPlay(s, 0, row("KAR", 7, 6), { challengeable: true }).state;
    expect(s.finished).toBe(true);
    expect(s.players[0].score).toBe(6 + 11);
    expect(s.players[1].score).toBe(-11);
    expect(s.winners).toEqual([0]);
  });

  it("süre aşımı otomatik pas", () => {
    let s = startGame(members(2), seeded(), 1000);
    const t = applyTimeouts(s, 60, 1000 + 61_000);
    expect(t).not.toBeNull();
    expect(t!.turn).toBe(1);
    expect(t!.turnStartedAt).toBe(61_000);
    // Herkes uzun süre yoksa iki tur sonra oyun biter
    s = applyTimeouts(s, 60, 1000 + 3600_000)!;
    expect(s.finished).toBe(true);
  });

  it("ayrılan oyuncu atlanır, tek kişi kalınca oyun biter", () => {
    let s = startGame(members(3), seeded());
    s = applyLeave(s, 0);
    expect(s.turn).toBe(1);
    expect(s.finished).toBe(false);
    s = applyLeave(s, 2);
    expect(s.finished).toBe(true);
    expect(s.winners).toEqual([1]);
  });
});
