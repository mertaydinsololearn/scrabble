"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "./fetcher";

interface MyGame {
  id: string;
  code: string;
  status: "lobby" | "active" | "finished";
  maxPlayers: number;
  teamSize: number | null;
  teamScores: number[] | null;
  playerCount: number;
  players: { username: string; score: number; left: boolean }[];
  myTurn: boolean;
  turnName: string | null;
  iWon: boolean;
}
interface OpenGame {
  id: string;
  code: string;
  max_players: number;
  validation: string;
  turn_seconds: number | null;
  team_size: number | null;
  host: string;
  players: number;
}

export const TURN_OPTIONS: { label: string; value: number | null }[] = [
  { label: "Süre yok", value: null },
  { label: "35 saniye", value: 35 },
  { label: "60 saniye", value: 60 },
  { label: "90 saniye", value: 90 },
  { label: "2 dakika (kurallardaki)", value: 120 },
  { label: "5 dakika", value: 300 },
  { label: "24 saat (yazışmalı)", value: 86400 },
];

export function turnLabel(s: number | null) {
  if (s === null) return "Süre yok";
  // Listede olmayan eski ayarlar (ör. 30 sn ile kurulmuş oyunlar) için de doğru yazı.
  return TURN_OPTIONS.find((o) => o.value === s)?.label ?? `${s} saniye`;
}

interface MyRating {
  rating: number;
  ratedGames: number;
  provisional: boolean;
  rank: number | null;
  history: { delta: number; after: number; players: number; teamSize: number | null; at: string }[];
}

function RatingCard({ me }: { me: MyRating }) {
  const pts = [me.history.length ? me.history[0].after - me.history[0].delta : me.rating, ...me.history.map((h) => h.after)];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const W = 220;
  const H = 44;
  const path = pts
    .map((v, i) => {
      const x = pts.length === 1 ? W / 2 : (i / (pts.length - 1)) * W;
      const y = max === min ? H / 2 : H - 4 - ((v - min) / (max - min)) * (H - 8);
      return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <section className="card rating-card">
      <div>
        <div className="muted small">Puanın</div>
        <div className="rating-big">
          {me.rating}
          {me.provisional && <span className="prov" title="İlk 15 oyunda puanın daha hızlı değişir">?</span>}
        </div>
        <div className="muted small">
          {me.ratedGames === 0
            ? "Henüz puanlı oyun oynamadın. Herkes 1200 ile başlar."
            : `${me.rank}. sırada · ${me.ratedGames} puanlı oyun`}
          {" · "}
          <Link href="/siralama">Sıralama</Link>
        </div>
      </div>
      {me.history.length > 0 && (
        <div className="rating-trend">
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-label="Son oyunlardaki puan değişimi">
            <path d={path} fill="none" stroke="var(--green-2)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <div className="deltas">
            {me.history.slice(-8).map((h, i) => (
              <span key={i} className={h.delta > 0 ? "up" : h.delta < 0 ? "down" : ""}>
                {h.delta > 0 ? `+${h.delta}` : h.delta}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function Dashboard() {
  const router = useRouter();
  const [mine, setMine] = useState<MyGame[]>([]);
  const [me, setMe] = useState<MyRating | null>(null);
  const [open, setOpen] = useState<OpenGame[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [maxPlayers, setMaxPlayers] = useState(4);
  const [teamSize, setTeamSize] = useState<number | null>(null);
  const [validation, setValidation] = useState<"auto" | "challenge">("auto");
  const [turnSeconds, setTurnSeconds] = useState<number | null>(null);
  const [isPublic, setIsPublic] = useState(true);
  const [code, setCode] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await api<{ mine: MyGame[]; open: OpenGame[]; me: MyRating }>("/api/games");
      setMe(r.me);
      setMine(r.mine);
      setOpen(r.open);
      setLoaded(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string }>("/api/games", { maxPlayers, validation, turnSeconds, isPublic, teamSize });
      router.push(`/oyun/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function join(body: { code?: string; id?: string }) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string }>("/api/games/join", body);
      router.push(`/oyun/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const active = mine.filter((g) => g.status !== "finished");
  const finished = mine.filter((g) => g.status === "finished");

  return (
    <div className="stack" style={{ gap: 16 }}>
      {error && <div className="error">{error}</div>}
      {me && <RatingCard me={me} />}
      <div className="grid-2">
        <section className="card stack">
          <h2>Yeni oyun kur</h2>
          <label className="field">
            Oyun türü
            <select value={String(teamSize)} onChange={(e) => setTeamSize(e.target.value === "null" ? null : Number(e.target.value))}>
              <option value="null">Herkes tek başına</option>
              <option value="2">Takım: 2v2 (4 oyuncu)</option>
              <option value="3">Takım: 3v3 (6 oyuncu)</option>
              <option value="4">Takım: 4v4 (8 oyuncu)</option>
            </select>
          </label>
          {teamSize === null && (
            <label className="field">
              En fazla oyuncu
              <select value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))}>
                {Array.from({ length: 9 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n} oyuncu{n >= 5 ? " (iki set taş)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            Kelime kontrolü
            <select value={validation} onChange={(e) => setValidation(e.target.value as "auto" | "challenge")}>
              <option value="auto">Otomatik: her hamle TDK&apos;dan kontrol edilir</option>
              <option value="challenge">İtiraz usulü: sözlüğe sadece itiraz edilince bakılır</option>
            </select>
          </label>
          <label className="field">
            Hamle süresi
            <select value={String(turnSeconds)} onChange={(e) => setTurnSeconds(e.target.value === "null" ? null : Number(e.target.value))}>
              {TURN_OPTIONS.map((o) => (
                <option key={String(o.value)} value={String(o.value)}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="row small" style={{ fontWeight: 600 }}>
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            Açık oyunlar listesinde görünsün
          </label>
          <button className="btn" onClick={create} disabled={busy}>
            Oyunu kur
          </button>
        </section>

        <section className="card stack">
          <h2>Kodla katıl</h2>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) join({ code });
            }}
          >
            <input
              type="text"
              placeholder="Örn. K7MZ2P"
              value={code}
              onChange={(e) => setCode(e.target.value.toLocaleUpperCase("tr-TR"))}
              maxLength={6}
              style={{ flex: 1, letterSpacing: "0.15em", fontWeight: 700 }}
            />
            <button className="btn" disabled={busy}>
              Katıl
            </button>
          </form>
          <h2 style={{ marginTop: 8 }}>Açık oyunlar</h2>
          {open.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              {loaded ? "Şu an katılmayı bekleyen açık oyun yok." : "Yükleniyor…"}
            </p>
          ) : (
            <ul className="game-list">
              {open.map((g) => (
                <li key={g.id}>
                  <div>
                    <span>
                      <strong>{g.host}</strong> kurdu · {g.team_size ? `Takım ${g.team_size}v${g.team_size} · ` : ""}
                      {g.players}/{g.max_players} oyuncu
                      <br />
                      <span className="muted small">
                        {g.validation === "challenge" ? "İtiraz usulü" : "Otomatik kontrol"} · {turnLabel(g.turn_seconds)}
                      </span>
                    </span>
                    <button className="btn small" onClick={() => join({ id: g.id })} disabled={busy}>
                      Katıl
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card stack">
        <h2>Oyunlarım</h2>
        {active.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {loaded ? "Devam eden oyunun yok. Yeni bir oyun kur ya da birine katıl." : "Yükleniyor…"}
          </p>
        ) : (
          <ul className="game-list">
            {active.map((g) => (
              <li key={g.id}>
                <Link href={`/oyun/${g.id}`}>
                  <span>
                    {g.status === "lobby" ? (
                      <>
                        Lobi <span className="muted">· kod {g.code}</span>
                      </>
                    ) : (
                      g.teamScores
                        ? `Mavi ${g.teamScores[0]} – Turuncu ${g.teamScores[1]}`
                        : g.players.map((p) => `${p.username} ${p.score}`).join(" · ")
                    )}
                    <br />
                    <span className="muted small">
                      {g.teamSize ? `Takım ${g.teamSize}v${g.teamSize} · ` : ""}
                      {g.playerCount}/{g.maxPlayers} oyuncu
                    </span>
                  </span>
                  {g.status === "lobby" ? (
                    <span className="badge lobby">Başlamayı bekliyor</span>
                  ) : g.myTurn ? (
                    <span className="badge turn">Sıra sende</span>
                  ) : (
                    <span className="badge">Sıra: {g.turnName}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {finished.length > 0 && (
          <>
            <h2 style={{ marginTop: 10 }}>Biten oyunlar</h2>
            <p className="muted small" style={{ margin: "-6px 0 0" }}>Biten oyunlar 3 saat sonra otomatik silinir.</p>
            <ul className="game-list">
              {finished.slice(0, 10).map((g) => (
                <li key={g.id}>
                  <Link href={`/oyun/${g.id}`}>
                    <span>
                      {g.teamScores
                        ? `Mavi ${g.teamScores[0]} – Turuncu ${g.teamScores[1]}`
                        : g.players.map((p) => `${p.username} ${p.score}`).join(" · ")}
                    </span>
                    <span className={`badge ${g.iWon ? "win" : ""}`}>{g.iWon ? "Kazandın" : "Bitti"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
