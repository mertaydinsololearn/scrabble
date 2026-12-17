"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameView } from "@/lib/games";
import { ALPHABET, BLANK, LETTER_DISTRIBUTION, PREMIUMS, letterValue } from "@/lib/game/constants";
import { analyzePlay } from "@/lib/game/engine";
import type { Board as BoardT, Placement } from "@/lib/game/types";
import { api } from "./fetcher";
import { turnLabel } from "./Dashboard";

type Game = NonNullable<GameView["game"]>;
interface Pending extends Placement {
  rackIdx: number;
}

const PREMIUM_LABEL: Record<string, string> = { TW: "K×3", DW: "K×2", TL: "H×3", DL: "H×2", ST: "★" };

export default function GameClient({ id, userId }: { id: string; userId: string }) {
  const [view, setView] = useState<GameView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const versionRef = useRef(0);
  const offsetRef = useRef(0);

  const refresh = useCallback(
    async (force = false) => {
      try {
        const v = force ? 0 : versionRef.current;
        const r = await api<GameView | { unchanged: true; version: number; serverNow: number }>(`/api/games/${id}?v=${v}`);
        offsetRef.current = r.serverNow - Date.now();
        if ("unchanged" in r) return;
        versionRef.current = r.version;
        setView(r);
        setLoadError(null);
      } catch (e) {
        setLoadError((e as Error).message);
      }
    },
    [id],
  );

  useEffect(() => {
    refresh(true);
    let t: ReturnType<typeof setTimeout>;
    const loop = () => {
      t = setTimeout(async () => {
        await refresh();
        loop();
      }, document.hidden ? 8000 : 2500);
    };
    loop();
    return () => clearTimeout(t);
  }, [refresh]);

  async function act(body: Record<string, unknown>, okMsg?: (r: Record<string, unknown>) => string | null) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api(`/api/games/${id}/action`, body);
      if (okMsg) setNotice(okMsg(r));
      await refresh(true);
      return true;
    } catch (e) {
      setError((e as Error).message);
      await refresh(true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return <div className="card">{loadError ? <div className="error">{loadError}</div> : <p className="muted">Oyun yükleniyor…</p>}</div>;
  }

  if (view.status === "lobby" || !view.game) {
    return <Lobby view={view} userId={userId} busy={busy} error={error} act={act} />;
  }

  return (
    <PlayView
      key={view.id}
      view={view}
      game={view.game}
      busy={busy}
      error={error}
      notice={notice}
      setError={setError}
      act={act}
      offsetRef={offsetRef}
    />
  );
}

// ---------------------------------------------------------------------------
// Lobi
// ---------------------------------------------------------------------------

function Lobby({
  view,
  userId,
  busy,
  error,
  act,
}: {
  view: GameView;
  userId: string;
  busy: boolean;
  error: string | null;
  act: (b: Record<string, unknown>) => Promise<boolean>;
}) {
  const members = view.lobby ?? [];
  const isHost = view.hostId === userId;
  const [copied, setCopied] = useState(false);
  const link = typeof window !== "undefined" ? `${window.location.origin}/katil/${view.code}` : "";

  async function joinHere() {
    const r = await fetch("/api/games/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: view.id }),
    });
    if (r.ok) window.location.reload();
    else alert((await r.json()).error ?? "Katılamadın.");
  }

  return (
    <div className="grid-2">
      <section className="card stack">
        <h2>Oyun lobisi</h2>
        <div>
          <div className="muted small">Oyun kodu</div>
          <div className="code-box">{view.code}</div>
        </div>
        <div className="row">
          <button
            className="btn secondary small"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                prompt("Bağlantıyı kopyala:", link);
              }
            }}
          >
            {copied ? "Kopyalandı ✓" : "Davet bağlantısını kopyala"}
          </button>
        </div>
        <ul className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>En fazla {view.maxPlayers} oyuncu{view.maxPlayers >= 5 ? " (5+ oyuncuda torbaya iki takım taş konur)" : ""}</li>
          <li>{view.validation === "challenge" ? "İtiraz usulü: sözlüğe yalnızca itiraz edilince bakılır" : "Otomatik kontrol: her kelime TDK sözlüğünden kontrol edilir"}</li>
          <li>Hamle süresi: {turnLabel(view.turnSeconds)}</li>
        </ul>
        {error && <div className="error">{error}</div>}
        {view.isMember ? (
          <div className="row">
            {isHost ? (
              <button className="btn" disabled={busy || members.length < 2} onClick={() => act({ type: "start" })}>
                Oyunu başlat ({members.length} oyuncu)
              </button>
            ) : (
              <span className="muted">Kurucunun oyunu başlatması bekleniyor…</span>
            )}
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                if (await act({ type: "leave" })) window.location.href = "/";
              }}
            >
              Lobiden ayrıl
            </button>
          </div>
        ) : (
          <button className="btn" onClick={joinHere} disabled={members.length >= view.maxPlayers}>
            {members.length >= view.maxPlayers ? "Oyun dolu" : "Bu oyuna katıl"}
          </button>
        )}
        {isHost && members.length < 2 && <p className="muted small" style={{ margin: 0 }}>Başlatmak için en az 2 oyuncu gerekli. Kodu arkadaşlarına gönder.</p>}
      </section>
      <section className="card">
        <h2>
          Oyuncular ({members.length}/{view.maxPlayers})
        </h2>
        <ul className="players">
          {members.map((m) => (
            <li key={m.userId}>
              <span>
                {m.username} {m.userId === view.hostId && <span className="badge">kurucu</span>}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted small">Başlarken herkes torbadan bir taş çeker; alfabede başa en yakın harfi çeken ilk oynar ve sıra buna göre belirlenir.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Oyun ekranı
// ---------------------------------------------------------------------------

function PlayView({
  view,
  game,
  busy,
  error,
  notice,
  setError,
  act,
  offsetRef,
}: {
  view: GameView;
  game: Game;
  busy: boolean;
  error: string | null;
  notice: string | null;
  setError: (e: string | null) => void;
  act: (b: Record<string, unknown>, okMsg?: (r: Record<string, unknown>) => string | null) => Promise<boolean>;
  offsetRef: React.RefObject<number>;
}) {
  const rack = game.myRack;
  const rackKey = rack.join(",") + "|" + game.moveNo;
  const myTurn = !game.finished && game.mySeat >= 0 && game.turn === game.mySeat && !game.players[game.mySeat]?.left;

  const [pending, setPending] = useState<Pending[]>([]);
  const [order, setOrder] = useState<number[]>(() => rack.map((_, i) => i));
  const [selected, setSelected] = useState<number | null>(null);
  const [exchangeMode, setExchangeMode] = useState(false);
  const [exchangeSel, setExchangeSel] = useState<number[]>([]);
  const [blankAt, setBlankAt] = useState<{ r: number; c: number; rackIdx: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [showBag, setShowBag] = useState(false);

  // Raf değişince (hamle yapıldı / taş çekildi) yerel seçimleri sıfırla.
  const lastRackKey = useRef(rackKey);
  useEffect(() => {
    if (lastRackKey.current !== rackKey) {
      lastRackKey.current = rackKey;
      setPending([]);
      setOrder(rack.map((_, i) => i));
      setSelected(null);
      setExchangeMode(false);
      setExchangeSel([]);
    }
  }, [rackKey, rack]);

  // Başka bir oyuncu bir kareyi doldurduysa oradaki bekleyen taşı rafa döndür.
  useEffect(() => {
    setPending((p) => p.filter((t) => !game.board[t.r][t.c]));
  }, [game.board]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const base = "Türkçe Scrabble";
    document.title = myTurn ? `(Sıra sende) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [myTurn]);

  const usedIdx = new Set(pending.map((p) => p.rackIdx));
  const placements: Placement[] = pending.map(({ r, c, l, b }) => ({ r, c, l, b }));

  const preview = useMemo(() => {
    if (pending.length === 0) return null;
    try {
      const a = analyzePlay(game.board as BoardT, placements);
      return { ok: true as const, text: `${a.words.map((w) => w.word).join(", ")} → ${a.score} puan${a.bingo ? " (+50 bonus dahil)" : ""}` };
    } catch (e) {
      return { ok: false as const, text: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, game.board]);

  const remaining =
    view.turnSeconds && !game.finished ? Math.max(0, Math.ceil((game.turnStartedAt + view.turnSeconds * 1000 - (now + (offsetRef.current ?? 0))) / 1000)) : null;

  function place(r: number, c: number, rackIdx: number) {
    if (!myTurn || game.board[r][c] || pending.some((p) => p.r === r && p.c === c)) return;
    const letter = rack[rackIdx];
    if (letter === undefined || usedIdx.has(rackIdx)) return;
    if (letter === BLANK) {
      setBlankAt({ r, c, rackIdx });
      return;
    }
    setPending((p) => [...p, { r, c, l: letter, b: false, rackIdx }]);
    setSelected(null);
  }

  function onCellClick(r: number, c: number) {
    setError(null);
    const pi = pending.findIndex((p) => p.r === r && p.c === c);
    if (pi >= 0) {
      setPending((p) => p.filter((_, i) => i !== pi));
      return;
    }
    if (selected !== null) place(r, c, selected);
  }

  function onRackClick(idx: number) {
    if (exchangeMode) {
      setExchangeSel((s) => (s.includes(idx) ? s.filter((x) => x !== idx) : [...s, idx]));
      return;
    }
    setSelected((s) => (s === idx ? null : idx));
  }

  function shuffleRack() {
    setOrder((o) => {
      const a = [...o];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    });
  }

  async function submitPlay() {
    const ok = await act({ type: "play", placements }, (r) => `${(r.words as string[]).join(", ")} — ${r.score} puan`);
    if (ok) setPending([]);
  }

  // Sürükle-bırak (masaüstü)
  function onDrop(e: React.DragEvent, r: number, c: number) {
    e.preventDefault();
    setDragOver(null);
    const data = e.dataTransfer.getData("text/plain");
    if (data.startsWith("rack:")) place(r, c, Number(data.slice(5)));
    else if (data.startsWith("pend:")) {
      const [pr, pc] = data.slice(5).split(",").map(Number);
      if (game.board[r][c] || pending.some((p) => p.r === r && p.c === c)) return;
      setPending((p) => p.map((t) => (t.r === pr && t.c === pc ? { ...t, r, c } : t)));
    }
  }

  // Görünmeyen taşlar: tam set − tahtadakiler − benim rafım (= torba + rakiplerin rafları).
  const unseen = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [l, [n]] of Object.entries(LETTER_DISTRIBUTION)) counts[l] = n * game.tileSets;
    for (const row of game.board) for (const cell of row) if (cell) counts[cell.b ? BLANK : cell.l] -= 1;
    for (const t of rack) counts[t] -= 1;
    return counts;
  }, [game.board, rack, game.tileSets]);
  const unseenTotal = Object.values(unseen).reduce((a, b) => a + b, 0);
  const opponentTiles = game.players.reduce((sum, p, i) => sum + (i !== game.mySeat && !p.left ? p.rackCount : 0), 0);

  const lastMove = game.lastPlay?.moveNo ?? -1;
  const me = game.mySeat >= 0 ? game.players[game.mySeat] : null;
  const current = game.players[game.turn];

  return (
    <div className="game-layout">
      <div className="g-board">
        <div className="mobile-status">
          <span>{game.finished ? "Oyun bitti" : myTurn ? <strong>Sıra sende</strong> : <>Sıra: <strong>{current?.username}</strong></>}</span>
          <span>
            {remaining !== null && <span className={`timer ${remaining <= 15 ? "low" : ""}`}>{formatTime(remaining)} · </span>}
            <button className="link-btn" onClick={() => setShowBag(true)}>
              Torba {game.bagCount}
            </button>
          </span>
        </div>
        <div className="board-wrap">
          <div className="board">
            {game.board.map((row, r) =>
              row.map((cell, c) => {
                const pend = pending.find((p) => p.r === r && p.c === c);
                const prem = PREMIUMS[r][c];
                const key = `${r},${c}`;
                return (
                  <div
                    key={key}
                    className={`cell ${prem ?? ""} ${dragOver === key ? "drop-target" : ""}`}
                    onClick={() => onCellClick(r, c)}
                    onDragOver={(e) => {
                      if (myTurn && !cell) {
                        e.preventDefault();
                        setDragOver(key);
                      }
                    }}
                    onDragLeave={() => setDragOver((d) => (d === key ? null : d))}
                    onDrop={(e) => onDrop(e, r, c)}
                  >
                    {prem && !cell && !pend && <span className="prem">{PREMIUM_LABEL[prem]}</span>}
                    {cell && (
                      <div className={`tile ${cell.b ? "blank" : ""} ${cell.m === lastMove ? "last" : ""}`}>
                        <span className="l">{cell.l}</span>
                        <span className="v">{cell.b ? "" : letterValue(cell.l)}</span>
                      </div>
                    )}
                    {pend && (
                      <div
                        className={`tile pending ${pend.b ? "blank" : ""}`}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", `pend:${r},${c}`)}
                      >
                        <span className="l">{pend.l}</span>
                        <span className="v">{pend.b ? "" : letterValue(pend.l)}</span>
                      </div>
                    )}
                  </div>
                );
              }),
            )}
          </div>
        </div>
        <div className="legend">
          <span><i style={{ background: "var(--tw)" }} />K×3 kelime 3 katı</span>
          <span><i style={{ background: "var(--dw)" }} />K×2 kelime 2 katı</span>
          <span><i style={{ background: "var(--tl)" }} />H×3 harf 3 katı</span>
          <span><i style={{ background: "var(--dl)" }} />H×2 harf 2 katı</span>
        </div>
      </div>

      {me && !me.left && !game.finished && (
          <div className="rack-bar g-controls">
            <div
              className="rack"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const data = e.dataTransfer.getData("text/plain");
                if (data.startsWith("pend:")) {
                  const [pr, pc] = data.slice(5).split(",").map(Number);
                  setPending((p) => p.filter((t) => !(t.r === pr && t.c === pc)));
                }
              }}
            >
              {order.map((idx) =>
                usedIdx.has(idx) || rack[idx] === undefined ? (
                  <div key={idx} className="rack-slot" />
                ) : (
                  <button
                    key={idx}
                    className={`rack-tile ${selected === idx ? "selected" : ""} ${exchangeSel.includes(idx) ? "exchange" : ""}`}
                    onClick={() => onRackClick(idx)}
                    draggable={myTurn && !exchangeMode}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", `rack:${idx}`)}
                    aria-label={rack[idx] === BLANK ? "Joker" : rack[idx]}
                  >
                    <span className="l">{rack[idx] === BLANK ? "" : rack[idx]}</span>
                    <span className="v">{rack[idx] === BLANK ? "0" : letterValue(rack[idx])}</span>
                  </button>
                ),
              )}
            </div>

            <div className="preview">
              {exchangeMode ? (
                <span>Değiştirmek istediğin taşlara dokun ({exchangeSel.length} seçili). Torbada {game.bagCount} taş var.</span>
              ) : preview ? (
                <span className={preview.ok ? "good" : "bad"}>{preview.text}</span>
              ) : myTurn ? (
                <span className="muted">Rafından bir taş seç, sonra tahtada bir kareye dokun (ya da sürükle).</span>
              ) : (
                <span className="muted">Sıra {current?.username} oyuncusunda.</span>
              )}
            </div>

            {error && <div className="error">{error}</div>}
            {notice && <div className="notice">{notice}</div>}

            <div className="actions">
              {exchangeMode ? (
                <>
                  <button
                    className="btn"
                    disabled={busy || exchangeSel.length === 0}
                    onClick={() => act({ type: "exchange", tiles: exchangeSel.map((i) => rack[i]) }, () => "Taşların değiştirildi.")}
                  >
                    Seçilenleri değiştir
                  </button>
                  <button className="btn secondary" onClick={() => { setExchangeMode(false); setExchangeSel([]); }}>
                    Vazgeç
                  </button>
                </>
              ) : (
                <>
                  <button className="btn" disabled={!myTurn || busy || pending.length === 0 || !preview?.ok} onClick={submitPlay}>
                    {busy ? "Kontrol ediliyor…" : "Oyna"}
                  </button>
                  <button className="btn secondary" disabled={pending.length === 0} onClick={() => setPending([])}>
                    Geri al
                  </button>
                  <button className="btn secondary" onClick={shuffleRack}>
                    Karıştır
                  </button>
                  <button
                    className="btn secondary"
                    disabled={!myTurn || busy}
                    onClick={() => {
                      setPending([]);
                      setSelected(null);
                      setExchangeMode(true);
                    }}
                  >
                    Değiştir
                  </button>
                  <button
                    className="btn secondary"
                    disabled={!myTurn || busy}
                    onClick={() => {
                      if (confirm("Pas geçmek istediğine emin misin?")) act({ type: "pass" });
                    }}
                  >
                    Pas
                  </button>
                </>
              )}
              {game.canChallenge && (
                <button
                  className="btn warn"
                  disabled={busy}
                  onClick={() => {
                    const lp = game.lastPlay!;
                    const words = lp.words.map((w) => w.word).join(", ");
                    if (
                      confirm(
                        `${game.players[lp.seat].username} oyuncusunun ${words} hamlesine itiraz edilsin mi?\n\nKelime sözlükte varsa sen ${lp.score} puan kaybedersin.`,
                      )
                    ) {
                      act({ type: "challenge" }, (r) =>
                        r.upheld ? `İtiraz haklı çıktı: ${(r.invalid as string[]).join(", ")} sözlükte yok.` : "Kelime(ler) sözlükte var, itiraz reddedildi.",
                      );
                    }
                  }}
                >
                  İtiraz et
                </button>
              )}
            </div>
          </div>
        )}

      <aside className="side g-info">
        {game.finished && (
          <div className="finished-banner">
            <h2>Oyun bitti</h2>
            <p style={{ margin: "0 0 6px" }}>
              Kazanan: <strong>{game.winners.map((i) => game.players[i].username).join(", ")}</strong>
            </p>
            <p className="muted small" style={{ margin: 0 }}>{game.endReason}</p>
            <p style={{ margin: "10px 0 0" }}>
              <Link href="/">Ana sayfaya dön</Link>
            </p>
          </div>
        )}

        <div className="card stack" style={{ gap: 10 }}>
          <div className="status-line">
            <span>
              {game.finished ? "Bitti" : myTurn ? <strong>Sıra sende</strong> : <>Sıra: <strong>{current?.username}</strong></>}
            </span>
            {remaining !== null && <span className={`timer ${remaining <= 15 ? "low" : ""}`}>{formatTime(remaining)}</span>}
          </div>
          <div className="status-line muted">
            <button className="link-btn" onClick={() => setShowBag(true)}>
              Torbada {game.bagCount} taş · kalan harfler
            </button>
            <span>Kod {view.code}</span>
          </div>
          <ul className="players">
            {game.players.map((p, i) => (
              <li key={p.userId} className={`${i === game.turn && !game.finished ? "current" : ""} ${p.left ? "left" : ""}`}>
                <span>
                  {game.winners.includes(i) && "🏆 "}
                  {p.username}
                  {i === game.mySeat && <span className="muted"> (sen)</span>}
                </span>
                <span className="score">{p.score}</span>
                <span className="sub">
                  {p.left
                    ? "Oyundan ayrıldı"
                    : game.finished && game.endAdjustments
                      ? `Kalan taşlar: ${p.rack?.length ? p.rack.map((t) => (t === BLANK ? "joker" : t)).join(" ") : "yok"} (${signed(game.endAdjustments[i])})`
                      : `${p.rackCount} taş`}
                </span>
              </li>
            ))}
          </ul>
          {game.lastPlay && (
            <p className="muted small" style={{ margin: 0 }}>
              Son hamle: {game.players[game.lastPlay.seat].username} — {game.lastPlay.words.map((w) => w.word).join(", ")} ({game.lastPlay.score})
              {game.lastPlay.challengeable && " · itiraz edilebilir"}
            </p>
          )}
        </div>

        <div className="card">
          <h2>Hamleler</h2>
          <ul className="log">
            {[...game.log].reverse().map((l, i) => (
              <li key={i}>
                {l.text}{" "}
                {l.score !== undefined && <span className={l.score < 0 ? "neg" : "pts"}>{signed(l.score)}</span>}
              </li>
            ))}
          </ul>
        </div>

        {me && !me.left && !game.finished && (
          <button
            className="btn danger"
            onClick={async () => {
              if (confirm("Oyundan ayrılırsan geri dönemezsin. Taşların torbaya geri konur. Emin misin?")) {
                if (await act({ type: "leave" })) window.location.href = "/";
              }
            }}
          >
            Oyundan ayrıl
          </button>
        )}
      </aside>

      {showBag && (
        <div className="modal-back" onClick={() => setShowBag(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Kalan harfler ({unseenTotal})</strong>
            <p className="muted small" style={{ margin: "4px 0 0" }}>
              Torbada {game.bagCount} taş var.
              {opponentTiles > 0 &&
                ` Rakiplerin rafları gizli olduğu için onların elindeki ${opponentTiles} taş da listeye dahil.`}{" "}
              Tahtadaki ve senin rafındaki taşlar düşülmüştür.
            </p>
            <div className="bag-grid">
              {[...ALPHABET, BLANK].map((l) => (
                <div key={l} className={`bag-item ${unseen[l] <= 0 ? "none" : ""}`}>
                  <span className="bl">{l === BLANK ? "★" : l}</span>
                  <span className="bc">{Math.max(0, unseen[l])}</span>
                </div>
              ))}
            </div>
            <p className="muted small" style={{ margin: "0 0 10px" }}>★ = joker</p>
            <button className="btn secondary" onClick={() => setShowBag(false)}>
              Kapat
            </button>
          </div>
        </div>
      )}

      {blankAt && (
        <div className="modal-back" onClick={() => setBlankAt(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Joker hangi harf olsun?</strong>
            <p className="muted small" style={{ margin: "4px 0 0" }}>Joker 0 puandır ve seçtiğin harf oyun boyunca değişmez.</p>
            <div className="letter-grid">
              {[...ALPHABET].map((l) => (
                <button
                  key={l}
                  onClick={() => {
                    setPending((p) => [...p, { r: blankAt.r, c: blankAt.c, l, b: true, rackIdx: blankAt.rackIdx }]);
                    setBlankAt(null);
                    setSelected(null);
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
            <button className="btn secondary" onClick={() => setBlankAt(null)}>
              Vazgeç
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function formatTime(sec: number) {
  if (sec >= 3600) return `${Math.floor(sec / 3600)} sa ${Math.floor((sec % 3600) / 60)} dk`;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

function signed(n: number) {
  return n > 0 ? `+${n}` : String(n);
}
