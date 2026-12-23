// Türkçe Scrabble sabitleri: harf seti, puanlar ve tahta düzeni.

export const BOARD_SIZE = 15;
export const CENTER = 7;
export const RACK_SIZE = 7;
export const BINGO_BONUS = 50;
/** Oyun sonunda en yüksek puanlı tek kelimeyi yazan(lar)a verilen bonus. */
export const BEST_WORD_BONUS = 10;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const BLANK = "?";
export const TEAM_SIZES = [2, 3, 4];
export const TEAM_NAMES = ["Mavi", "Turuncu"];
export const REACTIONS = ["👏", "🔥", "😮", "😂", "😢", "🤔"];

/** Türk alfabesi sırası (sıra kurası için). */
export const ALPHABET = "ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ";

/** Harf: [adet, puan] — standart 100 taşlık Türkçe Scrabble seti. */
export const LETTER_DISTRIBUTION: Record<string, [number, number]> = {
  A: [12, 1],
  E: [8, 1],
  İ: [7, 1],
  K: [7, 1],
  L: [7, 1],
  R: [6, 1],
  N: [5, 1],
  T: [5, 1],
  I: [4, 2],
  M: [4, 2],
  O: [3, 2],
  S: [3, 2],
  U: [3, 2],
  B: [2, 3],
  D: [2, 3],
  Ü: [2, 3],
  Y: [2, 3],
  C: [2, 4],
  Ç: [2, 4],
  Ş: [2, 4],
  Z: [2, 4],
  G: [1, 5],
  H: [1, 5],
  P: [1, 5],
  F: [1, 7],
  Ö: [1, 7],
  V: [1, 7],
  Ğ: [1, 8],
  J: [1, 10],
  [BLANK]: [2, 0],
};

export function letterValue(letter: string): number {
  return LETTER_DISTRIBUTION[letter]?.[1] ?? 0;
}

export function isLetter(letter: string): boolean {
  return letter.length === 1 && ALPHABET.includes(letter);
}

/** 5 ve üzeri oyuncuda torba iki set taşla doldurulur (10 kişiye kadar yetmesi için). */
export function tileSetsFor(playerCount: number): number {
  return playerCount <= 4 ? 1 : 2;
}

export type Premium = "TW" | "DW" | "TL" | "DL" | "ST" | null;

const TW = ["0,0", "0,7", "0,14", "7,0", "7,14", "14,0", "14,7", "14,14"];
const DW = [
  "1,1", "2,2", "3,3", "4,4", "10,10", "11,11", "12,12", "13,13",
  "1,13", "2,12", "3,11", "4,10", "10,4", "11,3", "12,2", "13,1",
];
const TL = [
  "1,5", "1,9", "5,1", "5,5", "5,9", "5,13",
  "9,1", "9,5", "9,9", "9,13", "13,5", "13,9",
];
const DL = [
  "0,3", "0,11", "2,6", "2,8", "3,0", "3,7", "3,14", "6,2", "6,6", "6,8", "6,12", "7,3",
  "7,11", "8,2", "8,6", "8,8", "8,12", "11,0", "11,7", "11,14", "12,6", "12,8", "14,3", "14,11",
];

export const PREMIUMS: Premium[][] = Array.from({ length: BOARD_SIZE }, (_, r) =>
  Array.from({ length: BOARD_SIZE }, (_, c) => {
    const k = `${r},${c}`;
    if (r === CENTER && c === CENTER) return "ST"; // Başlangıç yıldızı: kelime 2 katı
    if (TW.includes(k)) return "TW";
    if (DW.includes(k)) return "DW";
    if (TL.includes(k)) return "TL";
    if (DL.includes(k)) return "DL";
    return null;
  }),
);

export function toUpperTr(s: string): string {
  return s.toLocaleUpperCase("tr-TR");
}

export function toLowerTr(s: string): string {
  return s.toLocaleLowerCase("tr-TR");
}
