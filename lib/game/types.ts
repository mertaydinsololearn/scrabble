export interface BoardTile {
  /** Gösterilen harf (büyük Türkçe harf). */
  l: string;
  /** Joker mi? Jokerin puanı 0'dır. */
  b: boolean;
  /** Taşı koyan oyuncunun koltuğu. */
  s: number;
  /** Hangi hamlede kondu. */
  m: number;
}

export type Cell = BoardTile | null;
export type Board = Cell[][];

export interface Placement {
  r: number;
  c: number;
  /** Harf; joker için oyuncunun seçtiği harf. */
  l: string;
  b: boolean;
}

export interface FormedWord {
  word: string; // büyük harf
  score: number;
  cells: [number, number][];
}

export type ValidationMode = "auto" | "challenge";

export interface PlayerState {
  userId: string;
  username: string;
  /** Raf: harfler, joker için "?" */
  rack: string[];
  score: number;
  left: boolean;
  /** Takım modunda 0 (Mavi) ya da 1 (Turuncu); bireysel oyunda null. */
  team: number | null;
}

export interface LastPlay {
  seat: number;
  moveNo: number;
  placements: Placement[];
  words: FormedWord[];
  score: number;
  drawn: string[];
  prevPasses: number;
  challengeable: boolean;
}

export type LogKind =
  | "order"
  | "play"
  | "pass"
  | "timeout"
  | "exchange"
  | "challenge-upheld"
  | "challenge-rejected"
  | "leave"
  | "end";

export interface LogEntry {
  at: number;
  seat: number | null;
  kind: LogKind;
  text: string;
  score?: number;
  /** Kelime hamlelerinde hamle numarası (tepkiler için). */
  moveNo?: number;
}

/** Oyunun en yüksek puanlı hamlesi (tek turda kazanılan toplam puan). */
export interface BestWord {
  /** Hamlede oluşan kelimeler, virgülle ayrılmış. */
  word: string;
  /** Hamlenin puanı: o turda oluşan bütün kelimelerin toplamı (7 taş bonusu hariç). */
  score: number;
  /** Bu puanı alan oyuncular (eşitlikte birden fazla). */
  seats: number[];
  bonus: number;
}

export interface GameState {
  board: Board;
  bag: string[];
  players: PlayerState[];
  turn: number;
  turnStartedAt: number;
  consecutivePasses: number;
  moveNo: number;
  tileSets: number;
  /** Takım modunda takım başına oyuncu sayısı (2, 3, 4); bireysel oyunda null. */
  teamSize?: number | null;
  lastPlay: LastPlay | null;
  /** Geçerli sayılan bütün kelime hamleleri (en iyi hamle bonusu için). score: kelimelerin toplamı, 7 taş bonusu hariç. */
  plays?: { seat: number; moveNo: number; score?: number; words: { word: string; score: number }[] }[];
  /** Oyun sonunda en yüksek puanlı kelime bonusu. */
  bestWord?: BestWord | null;
  /** Oyun sonunda Elo puan değişimleri (koltuk sırasıyla); puanlanmadıysa null ve ratingNote dolu. */
  ratingChanges?: { before: number; after: number; delta: number }[] | null;
  ratingNote?: string | null;
  log: LogEntry[];
  finished: boolean;
  endReason?: string;
  winners?: number[];
  /** Oyun sonunda: oyuncunun elindeki taşlardan düşülen / eklenen puan. */
  endAdjustments?: number[];
}

export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameError";
  }
}
