import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { leaderboard } from "@/lib/games";
import { PROVISIONAL_GAMES } from "@/lib/rating";

export const metadata = { title: "Sıralama · Türkçe Scrabble" };
export const dynamic = "force-dynamic";

export default async function RankingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/giris?next=/siralama");
  const rows = await leaderboard(100);
  return (
    <main className="page">
      <section className="card">
        <h2>Sıralama</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Satrançtaki gibi Elo puanı. Herkes 1200 ile başlar; ilk {PROVISIONAL_GAMES} oyunda puan daha hızlı değişir (yanında “?” olanlar).
        </p>
        {rows.length === 0 ? (
          <p className="muted">Henüz puanlı oyun oynanmadı.</p>
        ) : (
          <table className="ranking">
            <thead>
              <tr>
                <th>#</th>
                <th>Oyuncu</th>
                <th>Puan</th>
                <th>Oyun</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={r.id === user.id ? "me" : ""}>
                  {/* Eşit puanlılar aynı sırayı paylaşır (ana sayfadaki sırayla aynı). */}
                  <td>{rows.findIndex((x) => x.rating === r.rating) + 1}</td>
                  <td>{r.username}</td>
                  <td className="num">
                    {r.rating}
                    {r.rated_games < PROVISIONAL_GAMES && <span className="prov">?</span>}
                  </td>
                  <td className="num muted">{r.rated_games}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
