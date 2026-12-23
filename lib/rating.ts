// Satrançtaki gibi Elo puanlaması. Saf hesaplama; veritabanı bilgisi içermez.
//
// - Herkes 1200 ile başlar. İlk 15 puanlı oyunda K = 40, sonra K = 20.
// - Sadece kazanma / beraberlik / kaybetme sayılır, puan farkı sayılmaz.
// - 3+ oyunculu oyunlar ikili karşılaşmalar gibi hesaplanır: bir oyuncunun önünde bitirmek o oyuncuya karşı galibiyettir.
//   Toplam, rakip sayısına bölünür; böylece 10 kişilik oyun 1'e 1 oyundan daha fazla puan oynatmaz.
// - Takım oyunlarında takımın kayıtlı bir puanı yoktur, puanı sadece oyuncular kazanır/kaybeder.
//   Kazanan takımın her oyuncusu kazanır, kaybedenin her oyuncusu kaybeder. Ne kadar olacağını takımların
//   gücü belirler: takım gücü = o oyundaki oyuncularının ortalama puanı. Her oyuncu kendi K değeriyle hesaplanır.
// - Oyundan ayrılan oyuncu, oyunda kalan herkese karşı kaybetmiş sayılır.

import type { GameState } from "./game/types";

export const START_RATING = 1200;
export const PROVISIONAL_GAMES = 15;
export const K_PROVISIONAL = 40;
export const K_ESTABLISHED = 20;
/** Bundan az kelime hamlesi yapılan oyunlar puanı değiştirmez. */
export const MIN_PLAYS_FOR_RATING = 4;
const RATING_FLOOR = 100;

export function kFactor(ratedGames: number): number {
  return ratedGames < PROVISIONAL_GAMES ? K_PROVISIONAL : K_ESTABLISHED;
}

/** a'nın b'ye karşı beklenen sonucu (0..1). */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export interface RatingPlayer {
  rating: number;
  ratedGames: number;
  score: number;
  left: boolean;
  team: number | null;
}

/** Geçerli (itirazla geri alınmamış) kelime hamlesi sayısı. */
export function countedPlays(state: GameState): number {
  const reverted = state.log.filter((l) => l.kind === "challenge-upheld").length;
  return Math.max(0, state.moveNo - reverted);
}

export function isRatedGame(state: GameState): boolean {
  return state.finished && countedPlays(state) >= MIN_PLAYS_FOR_RATING;
}

/**
 * Her oyuncunun puan değişimini (tam sayı) döndürür.
 * winners: oyunun kazananları (takım oyununda kazanan takımın bütün üyeleri).
 */
export function ratingChanges(players: RatingPlayer[], winners: number[], teamMode: boolean): number[] {
  if (teamMode) return teamRatingChanges(players, winners);
  const n = players.length;
  return players.map((me, i) => {
    let sum = 0;
    let opponents = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      opponents++;
      sum += pairResult(players, i, j) - expectedScore(me.rating, players[j].rating);
    }
    if (opponents === 0) return 0;
    return Math.round((kFactor(me.ratedGames) * sum) / opponents);
  });
}

/** Takım oyunu: takım ortalamalarından beklenen sonuç, takımın sonucu; her oyuncu kendi K'sıyla. */
function teamRatingChanges(players: RatingPlayer[], winners: number[]): number[] {
  const avg = (t: number) => {
    const m = players.filter((p) => p.team === t);
    return m.reduce((s, p) => s + p.rating, 0) / Math.max(1, m.length);
  };
  const teamWon = (t: number) => winners.some((w) => players[w]?.team === t);
  return players.map((me) => {
    if (me.team !== 0 && me.team !== 1) return 0;
    const other = 1 - me.team;
    const expected = expectedScore(avg(me.team), avg(other));
    // Oyundan ayrılan oyuncu, takımı kazansa bile kaybetmiş sayılır.
    const result = me.left ? 0 : teamWon(me.team) && teamWon(other) ? 0.5 : teamWon(me.team) ? 1 : 0;
    return Math.round(kFactor(me.ratedGames) * (result - expected));
  });
}

/** Bireysel oyunda i'nin j'ye karşı sonucu: 1 galibiyet, 0.5 beraberlik, 0 mağlubiyet. */
function pairResult(players: RatingPlayer[], i: number, j: number): number {
  const a = players[i];
  const b = players[j];
  if (a.left && b.left) return 0.5;
  if (a.left) return 0;
  if (b.left) return 1;
  if (a.score > b.score) return 1;
  if (a.score < b.score) return 0;
  return 0.5;
}

export function applyFloor(rating: number): number {
  return Math.max(RATING_FLOOR, rating);
}
