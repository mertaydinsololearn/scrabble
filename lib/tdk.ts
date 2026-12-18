// TDK Güncel Türkçe Sözlük kontrolü.
//
// ernbaltaci/tdk-api (@technoeren/tdk-api) kütüphanesinin kullandığı uç noktanın aynısını
// (https://sozluk.gov.tr/gts?ara=...) kullanır. Kütüphanenin isExistWord() fonksiyonu TDK'dan
// sonuç dönmesini yeterli saydığı için özel isimleri (ör. "Ankara") ve ekleri (ör. "-lik")
// de kabul ediyordu; Scrabble kuralları bunları yasakladığı için yanıt burada filtreleniyor.

import { q } from "./db";
import { toLowerTr } from "./game/constants";

const TDK_URL = "https://sozluk.gov.tr/gts?ara=";
/** Filtre kuralları değişince artırılır; eski önbellek kayıtları yeniden kontrol edilir. */
const RULES_VERSION = 5;
const memoryCache = new Map<string, boolean>();

export class TdkUnavailableError extends Error {
  constructor() {
    super("TDK sözlüğüne şu anda ulaşılamıyor. Biraz sonra tekrar dene.");
    this.name = "TdkUnavailableError";
  }
}

interface TdkEntry {
  madde?: string;
  ozel_mi?: string;
  lisan?: string | null;
  anlamlarListe?: { anlam?: string | null }[] | null;
}

/** "Türk alfabesinin yedinci harfinin adı, okunuşu" gibi harf adı anlamları. */
const LETTER_NAME = /alfabesinin .*harfinin adı/i;
/** Batı dillerinden alınma kelimeler (TDK "lisan" alanı). */
const WESTERN_ORIGIN = /^(İngilizce|Fransızca|Almanca|İtalyanca|İspanyolca|Portekizce|Latince|Yunanca|Rusça|Felemenkçe|Macarca|Lehçe)/;

/** â, î, û gibi şapkalı harfleri düzleştirir: "kâr" → "kar". */
function flatten(s: string): string {
  return toLowerTr(s).replace(/[âà]/g, "a").replace(/[îì]/g, "i").replace(/[ûù]/g, "u");
}

export function isAcceptedEntry(entry: TdkEntry, word: string): boolean {
  const madde = (entry.madde ?? "").trim();
  if (!madde) return false;
  if (entry.ozel_mi === "1") return false; // özel isim
  if (madde.startsWith("-") || madde.endsWith("-")) return false; // ek / takı
  if (madde !== toLowerTr(madde)) return false; // büyük harfli: özel ad, kısaltma
  if (/[\s.]/.test(madde)) return false; // birleşik madde, kısaltma
  // TDK'da "eskimiş" olarak işaretli kelimeler (jale, şimal, mektep…) de kabul edilir.
  const meanings = (entry.anlamlarListe ?? []).map((a) => (a.anlam ?? "").trim()).filter(Boolean);
  // Sadece harf adı olan maddeler (fe, ce, je, pe…) kelime sayılmaz. "ve" gibi başka anlamı olanlar ayrı madde olarak geçer.
  if (meanings.length > 0 && meanings.every((m) => LETTER_NAME.test(m))) return false;
  // Batı dillerinden gelip TDK'nın tek anlam olarak Türkçe karşılığını gösterdiği kelimeler (fut → "► ayak").
  // "futbol", "tren", "otobüs" gibi kendi tanımı olan alıntı kelimeler kabul edilmeye devam eder.
  if (WESTERN_ORIGIN.test((entry.lisan ?? "").trim()) && meanings.length > 0 && meanings.every((m) => m.startsWith("►"))) {
    return false;
  }
  return flatten(madde) === word;
}

async function fetchTdk(word: string): Promise<boolean> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(TDK_URL + encodeURIComponent(word), {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (compatible; TurkceScrabble/1.0)",
        },
        signal: AbortSignal.timeout(7000),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`TDK HTTP ${res.status}`);
      const data: unknown = await res.json();
      if (!Array.isArray(data)) return false; // {"error":"Sonuç bulunamadı"}
      return (data as TdkEntry[]).some((e) => isAcceptedEntry(e, word));
    } catch (e) {
      lastErr = e;
    }
  }
  console.error("TDK hatası", word, lastErr);
  throw new TdkUnavailableError();
}

/** Tek kelime: tahtadaki büyük harfli kelimeyi alır. */
export async function isValidWord(upperWord: string): Promise<boolean> {
  const word = toLowerTr(upperWord);
  if (memoryCache.has(word)) return memoryCache.get(word)!;

  const rows = await q<{ valid: boolean }>("SELECT valid FROM word_cache WHERE word = $1 AND rules_version = $2", [word, RULES_VERSION]);
  if (rows[0]) {
    memoryCache.set(word, rows[0].valid);
    return rows[0].valid;
  }

  const valid = await fetchTdk(word);
  memoryCache.set(word, valid);
  await q(
    `INSERT INTO word_cache (word, valid, rules_version) VALUES ($1, $2, $3)
     ON CONFLICT (word) DO UPDATE SET valid = $2, rules_version = $3, checked_at = now()`,
    [word, valid, RULES_VERSION],
  );
  return valid;
}

/** Sözlükte bulunmayan kelimeleri döndürür. */
export async function findInvalidWords(words: string[]): Promise<string[]> {
  const unique = [...new Set(words)];
  const results = await Promise.all(unique.map(async (w) => [w, await isValidWord(w)] as const));
  return results.filter(([, ok]) => !ok).map(([w]) => w);
}
