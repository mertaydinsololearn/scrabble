// Veritabanını otomatik temizler. Ayrı bir zamanlanmış görev gerekmez: ana sayfa (oyun listesi)
// açıldığında, yanıt gönderildikten sonra arka planda çalışır; en fazla 15 dakikada bir kez.

import { tx } from "./db";
import { RULES_VERSION } from "./tdk";

/** Başlatılmamış lobi, son hareketten (katılma, takım değiştirme, sohbet) bu kadar saat sonra silinir. */
export const LOBBY_MAX_HOURS = 1;
/** Biten oyun, bittikten bu kadar saat sonra silinir (sohbet ve tepkiler dahil). */
export const FINISHED_MAX_HOURS = 3;
/** Hiç hamle yapılmayan (terk edilmiş) devam eden oyun bu kadar gün sonra silinir. */
export const INACTIVE_MAX_DAYS = 30;
const RUN_EVERY_MINUTES = 15;

let lastLocalAttempt = 0;

export async function maybeCleanup(): Promise<void> {
  // Aynı sunucu örneğinde gereksiz veritabanı sorgusu yapma.
  if (Date.now() - lastLocalAttempt < 5 * 60 * 1000) return;
  lastLocalAttempt = Date.now();

  await tx(async (c) => {
    // Aynı anda iki temizlik çalışmasın.
    const lock = await c.query<{ ok: boolean }>("SELECT pg_try_advisory_xact_lock(727002) AS ok");
    if (!lock.rows[0].ok) return;
    const last = await c.query<{ recent: boolean }>(
      `SELECT last_run > now() - ($1 || ' minutes')::interval AS recent FROM maintenance WHERE id = 'cleanup'`,
      [String(RUN_EVERY_MINUTES)],
    );
    if (last.rows[0]?.recent) return;
    await c.query(
      `INSERT INTO maintenance (id, last_run) VALUES ('cleanup', now())
       ON CONFLICT (id) DO UPDATE SET last_run = now()`,
    );

    // game_players ve chat_messages tabloları ON DELETE CASCADE ile birlikte silinir.
    const lobbies = await c.query(
      `DELETE FROM games WHERE status = 'lobby' AND updated_at < now() - ($1 || ' hours')::interval`,
      [String(LOBBY_MAX_HOURS)],
    );
    const finished = await c.query(
      `DELETE FROM games WHERE status = 'finished' AND updated_at < now() - ($1 || ' hours')::interval`,
      [String(FINISHED_MAX_HOURS)],
    );
    const abandoned = await c.query(
      `DELETE FROM games WHERE status = 'active' AND updated_at < now() - ($1 || ' days')::interval`,
      [String(INACTIVE_MAX_DAYS)],
    );
    // Eski kurallarla kaydedilmiş kelime sonuçları artık kullanılmıyor.
    const words = await c.query("DELETE FROM word_cache WHERE rules_version <> $1", [RULES_VERSION]);

    const total = (lobbies.rowCount ?? 0) + (finished.rowCount ?? 0) + (abandoned.rowCount ?? 0) + (words.rowCount ?? 0);
    if (total > 0) {
      console.info(
        `Temizlik: ${lobbies.rowCount} lobi, ${finished.rowCount} biten oyun, ${abandoned.rowCount} terk edilmiş oyun, ${words.rowCount} eski kelime kaydı silindi.`,
      );
    }
  });
}
