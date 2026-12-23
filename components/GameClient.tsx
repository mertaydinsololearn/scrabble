"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameView } from "@/lib/games";
import { ALPHABET, BEST_WORD_BONUS, BLANK, BOARD_SIZE, LETTER_DISTRIBUTION, PREMIUMS, REACTIONS, TEAM_NAMES, isLetter, letterValue, toUpperTr } from "@/lib/game/constants";
import { analyzePlay } from "@/lib/game/engine";
import type { Board as BoardT, Placement } from "@/lib/game/types";
import ChatPanel, { aggregateReactions, type ChatRow } from "./ChatPanel";
import { api } from "./fetcher";
import { turnLabel } from "./Dashboard";
import { useTurnAlerts } from "./useTurnAlerts";

type Game = NonNullable<GameView["game"]>;
type Alerts = ReturnType<typeof useTurnAlerts>;
type Reactions = ReturnType<typeof aggregateReactions>;
interface Pending extends Placement {
  rackIdx: number;
}
interface FloatEmoji {
  key: number;
  emoji: string;
  name: string;
}

const PREMIUM_LABEL: Record<string, string> = { TW: "K×3", DW: "K×2", TL: "H×3", DL: "H×2", ST: "★" };

export default function GameClient({ id, userId }: { id: string; userId: string }) {
  const [view, setView] = useState<GameView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState<ChatRow[]>([]);
  const [seenId, setSeenId] = useState(0);
  const [floats, setFloats] = useState<FloatEmoji[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const versionRef = useRef(0);
  const offsetRef = useRef(0);
  const lastChatId = useRef(0);
  const chatLoaded = useRef(false);
  const popRef = useRef<() => void>(() => {});

  const refresh = useCallback(
    async (force = false) => {
      try {
        const v = force ? 0 : versionRef.current;
        type Resp = (GameView | { unchanged: true; version: number; serverNow: number }) & { chat?: ChatRow[] };
        const r = await api<Resp>(`/api/games/${id}?v=${v}&c=${lastChatId.current}`);
        offsetRef.current = r.serverNow - Date.now();

        const fresh = (r.chat ?? []).filter((m) => m.id > lastChatId.current);
        if (fresh.length) {
          lastChatId.current = fresh[fresh.length - 1].id;
          setChat((prev) => [...prev, ...fresh]);
          if (chatLoaded.current) {
            const others = fresh.filter((m) => m.userId !== userId);
            if (others.some((m) => m.kind === "msg")) popRef.current();
            const reacts = others.filter((m) => m.kind === "react" && m.body);
            if (reacts.length) {
              const items = reacts.map((m) => ({ key: m.id, emoji: m.body, name: m.username }));
              setFloats((f) => [...f, ...items]);
              setTimeout(() => setFloats((f) => f.filter((x) => !items.some((i) => i.key === x.key))), 2400);
            }
          } else {
            setSeenId(lastChatId.current); // eski mesajlar okunmamış sayılmaz
          }
        }
        chatLoaded.current = true;

        if ("unchanged" in r) return;
        versionRef.current = r.version;
        setView(r);
        setLoadError(null);
      } catch (e) {
        setLoadError((e as Error).message);
      }
    },
    [id, userId],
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

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const game = view?.game ?? null;
  const myTurn = !!game && !game.finished && game.mySeat >= 0 && game.turn === game.mySeat && !game.players[game.mySeat]?.left;
  const remaining =
    game && view?.turnSeconds && !game.finished
      ? Math.max(0, Math.ceil((game.turnStartedAt + view.turnSeconds * 1000 - (now + offsetRef.current)) / 1000))
      : null;
  const alerts = useTurnAlerts({ gameId: id, myTurn, remaining, finished: !!game?.finished });
  popRef.current = alerts.pop;

  const reactions = useMemo(() => aggregateReactions(chat, userId), [chat, userId]);
  const unread = chat.filter((m) => m.kind === "msg" && m.userId !== userId && m.id > seenId).length;
  const onSeen = useCallback((last: number) => setSeenId((s) => Math.max(s, last)), []);

  const teamOf = useMemo(() => {
    const m = new Map<string, number | null>();
    if (view?.lobby) for (const p of view.lobby) m.set(p.userId, view.teamSize ? p.team : null);
    if (view?.game) for (const p of view.game.players) m.set(p.userId, p.team);
    return m;
  }, [view]);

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

  async function sendChat(text: string, toTeam: boolean) {
    try {
      await api(`/api/games/${id}/chat`, { text, team: toTeam });
      await refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  async function react(emoji: string, moveNo: number) {
    try {
      await api(`/api/games/${id}/chat`, { reaction: emoji, moveNo });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!view) {
    return <div className="card">{loadError ? <div className="error">{loadError}</div> : <p className="muted">Oyun yükleniyor…</p>}</div>;
  }

  const me = game && game.mySeat >= 0 ? game.players[game.mySeat] : null;
  const myTeam = view.teamSize ? (game ? game.myTeam : (view.lobby?.find((m) => m.userId === userId)?.team ?? null)) : null;
  const chatEl = (
    <ChatPanel
      rows={chat}
      myUserId={userId}
      teamOf={teamOf}
      myTeam={myTeam}
      canPost={game ? !!me && !me.left : view.isMember}
      onSend={sendChat}
      onSeen={onSeen}
    />
  );

  if (view.status === "lobby" || !game) {
    return <Lobby view={view} userId={userId} busy={busy} error={error} act={act} chatEl={chatEl} />;
  }

  return (
    <PlayView
      key={view.id}
      view={view}
      game={game}
      busy={busy}
      error={error}
      notice={notice}
      setError={setError}
      act={act}
      remaining={remaining}
      myTurn={myTurn}
      chatEl={chatEl}
      unread={unread}
      reactions={reactions}
      onReact={react}
      floats={floats}
      alerts={alerts}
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
  chatEl,
}: {
  view: GameView;
  userId: string;
  busy: boolean;
  error: string | null;
  act: (b: Record<string, unknown>) => Promise<boolean>;
  chatEl: React.ReactNode;
}) {
  const members = view.lobby ?? [];
  const isHost = view.hostId === userId;
  const [copied, setCopied] = useState(false);
  const link = typeof window !== "undefined" ? `${window.location.origin}/katil/${view.code}` : "";
  const ts = view.teamSize;
  const me = members.find((m) => m.userId === userId);
  const teamCounts = [0, 1].map((t) => members.filter((m) => m.team === t).length);
  const canStart = ts ? members.length === ts * 2 && teamCounts[0] === ts && teamCounts[1] === ts : members.length >= 2;

  async function joinHere() {
    const r = await fetch("/api/games/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: view.id }),
    });
    if (r.ok) window.location.reload();
    else alert((await r.json()).error ?? "Katılamadın.");
  }

  const memberItem = (m: (typeof members)[number]) => (
    <li key={m.userId}>
      <span>
        {m.username}
        <span className="rating-tag" title="Elo puanı">
          {m.rating}
          {m.provisional ? "?" : ""}
        </span>{" "}
        {m.userId === view.hostId && <span className="badge">kurucu</span>}
        {m.userId === userId && <span className="muted"> (sen)</span>}
      </span>
    </li>
  );

  return (
    <div className="grid-2">
      <section className="card stack">
        <h2>{ts ? `Takım oyunu · ${ts}v${ts}` : "Oyun lobisi"}</h2>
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
          {ts ? (
            <li>
              İki takım, takım başına {ts} oyuncu. Sıra takımlar arasında dönüşümlü; takımın puanı üyelerinin puanlarının toplamı.
              Takım arkadaşlarının rafını görebilir, takım sohbetinden konuşabilirsiniz.
            </li>
          ) : (
            <li>En fazla {view.maxPlayers} oyuncu{view.maxPlayers >= 5 ? " (5+ oyuncuda torbaya iki set taş konur)" : ""}</li>
          )}
          <li>{view.validation === "challenge" ? "İtiraz usulü: sözlüğe yalnızca itiraz edilince bakılır" : "Otomatik kontrol: her kelime TDK sözlüğünden kontrol edilir"}</li>
          <li>Hamle süresi: {turnLabel(view.turnSeconds)}</li>
          <li>Lobide 1 saat hiç hareket olmazsa (katılma, takım değiştirme, sohbet) lobi otomatik silinir.</li>
        </ul>
        {error && <div className="error">{error}</div>}
        {view.isMember ? (
          <div className="row">
            {isHost ? (
              <button className="btn" disabled={busy || !canStart} onClick={() => act({ type: "start" })}>
                Oyunu başlat ({members.length}{ts ? `/${ts * 2}` : ""} oyuncu)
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
        {isHost && !canStart && (
          <p className="muted small" style={{ margin: 0 }}>
            {ts
              ? `Başlatmak için ${ts * 2} oyuncu ve her takımda ${ts} kişi gerekli. Kodu arkadaşlarına gönder.`
              : "Başlatmak için en az 2 oyuncu gerekli. Kodu arkadaşlarına gönder."}
          </p>
        )}
      </section>
      <div className="stack" style={{ gap: 16 }}>
        <section className="card">
          <h2>
            Oyuncular ({members.length}/{view.maxPlayers})
          </h2>
          {ts ? (
            <div className="team-grid">
              {[0, 1].map((t) => (
                <div key={t} className={`team-block t${t}`}>
                  <div className="team-head">
                    <span>
                      <i className={`dot t${t}`} />
                      {TEAM_NAMES[t]} takımı
                    </span>
                    <span className="muted small">
                      {teamCounts[t]}/{ts}
                    </span>
                  </div>
                  <ul className="players">{members.filter((m) => m.team === t).map(memberItem)}</ul>
                  {me && me.team !== t && (
                    <button className="btn secondary small" disabled={busy || teamCounts[t] >= ts} onClick={() => act({ type: "team", team: t })}>
                      {teamCounts[t] >= ts ? "Takım dolu" : "Bu takıma geç"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <ul className="players">{members.map(memberItem)}</ul>
          )}
          <p className="muted small">
            {ts
              ? "Başlarken herkes torbadan bir taş çeker; alfabede başa en yakın harfi çekenin takımı başlar."
              : "Başlarken herkes torbadan bir taş çeker; alfabede başa en yakın harfi çeken ilk oynar ve sıra buna göre belirlenir."}
          </p>
        </section>
        {view.isMember && chatEl}
      </div>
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
  remaining,
  myTurn,
  chatEl,
  unread,
  reactions,
  onReact,
  floats,
  alerts,
}: {
  view: GameView;
  game: Game;
  busy: boolean;
  error: string | null;
  notice: string | null;
  setError: (e: string | null) => void;
  act: (b: Record<string, unknown>, okMsg?: (r: Record<string, unknown>) => string | null) => Promise<boolean>;
  remaining: number | null;
  myTurn: boolean;
  chatEl: React.ReactNode;
  unread: number;
  reactions: Reactions;
  onReact: (emoji: string, moveNo: number) => void;
  floats: FloatEmoji[];
  alerts: Alerts;
}) {
  const rack = game.myRack;
  // Yalnızca kendi rafım değişince (hamle, değiştirme, itiraz) yerel taşlar sıfırlanır; başkalarının hamlesi
  // sıra dışında yapılan denemeleri silmez.
  const rackKey = rack.join(",");

  const [pending, setPending] = useState<Pending[]>([]);
  const [order, setOrder] = useState<number[]>(() => rack.map((_, i) => i));
  const [selected, setSelected] = useState<number | null>(null);
  const [exchangeMode, setExchangeMode] = useState(false);
  const [exchangeSel, setExchangeSel] = useState<number[]>([]);
  const [blankAt, setBlankAt] = useState<{ r: number; c: number; rackIdx: number } | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [showBag, setShowBag] = useState(false);
  // Klavye ile yazma: tıklanan kare imleç olur, yazılan harf raftan alınıp oraya konur.
  const [cursor, setCursor] = useState<{ r: number; c: number; dir: "h" | "v"; end?: boolean } | null>(null);
  const [kbNotice, setKbNotice] = useState<{ text: string; warn: boolean } | null>(null);
  const kbInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      setCursor(null);
    }
  }, [rackKey, rack]);

  // Başka bir oyuncu bir kareyi doldurduysa oradaki bekleyen taşı rafa döndür.
  useEffect(() => {
    setPending((p) => p.filter((t) => !game.board[t.r][t.c]));
  }, [game.board]);


  const usedIdx = new Set(pending.map((p) => p.rackIdx));
  const placements: Placement[] = pending.map(({ r, c, l, b }) => ({ r, c, l, b }));

  const preview = useMemo(() => {
    if (pending.length === 0) return null;
    try {
      const a = analyzePlay(game.board as BoardT, placements);
      return { ok: true as const, words: a.words, score: a.score, bingo: a.bingo, text: "" };
    } catch (e) {
      return { ok: false as const, text: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, game.board]);

  // Sıra bende değilken "Dene" butonu: dizilen kelimeleri TDK'dan kontrol eder. Taşlar ya da tahta
  // değişince sonuç geçersiz olur ve gizlenir.
  const checkKey = preview?.ok ? `${game.moveNo}|${JSON.stringify(placements)}` : "";
  const [checkRaw, setCheck] = useState<{ key: string; state: "loading" | "done" | "error"; valid?: Record<string, boolean>; error?: string } | null>(null);
  const check = !myTurn && checkRaw && checkRaw.key === checkKey ? checkRaw : null;

  async function tryWord() {
    if (!checkKey || myTurn) return;
    const key = checkKey;
    setCheck({ key, state: "loading" });
    try {
      const r = await api<{ words: { word: string; valid: boolean }[] }>(`/api/games/${view.id}/check`, { placements });
      const valid: Record<string, boolean> = {};
      for (const w of r.words) valid[w.word] = w.valid;
      setCheck((c) => (c && c.key === key ? { key, state: "done", valid } : c));
    } catch (e) {
      setCheck((c) => (c && c.key === key ? { key, state: "error", error: (e as Error).message } : c));
    }
  }


  // Sıra bende olmasa da taş koyup kelime ve puan denemesi yapılabilir; sadece "Oyna" sırada açılır.
  const mySeatPlayer = game.mySeat >= 0 ? game.players[game.mySeat] : null;
  const canPlace = !!mySeatPlayer && !mySeatPlayer.left && !game.finished && !exchangeMode;

  function flash(text: string, warn = true) {
    setKbNotice({ text, warn });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setKbNotice(null), 3000);
  }

  function place(r: number, c: number, rackIdx: number) {
    if (!canPlace || game.board[r][c] || pending.some((p) => p.r === r && p.c === c)) return;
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
      if (cursor) setCursor({ r, c, dir: cursor.dir });
      return;
    }
    if (selected !== null) {
      place(r, c, selected);
      return;
    }
    if (!canPlace) return;
    // Aynı kareye tekrar tıklamak yazma yönünü değiştirir (→ / ↓).
    if (cursor && cursor.r === r && cursor.c === c) setCursor({ r, c, dir: cursor.dir === "h" ? "v" : "h" });
    else setCursor({ r, c, dir: cursor?.dir ?? "h" });
    kbInput.current?.focus({ preventScroll: true });
  }

  const inBounds = (r: number, c: number) => r >= 0 && c >= 0 && r < BOARD_SIZE && c < BOARD_SIZE;
  const step = (dir: "h" | "v", r: number, c: number, d: number) => (dir === "h" ? [r, c + d] : [r + d, c]) as [number, number];

  function typeLetter(raw: string) {
    if (!cursor || !canPlace) return;
    const L = toUpperTr(raw);
    if (!isLetter(L)) return;
    if (cursor.end) {
      flash("Tahtanın kenarına geldin.");
      return;
    }
    // Tahtadaki dolu kareleri atla.
    let [r, c] = [cursor.r, cursor.c];
    while (inBounds(r, c) && game.board[r][c]) [r, c] = step(cursor.dir, r, c, 1);
    if (!inBounds(r, c)) {
      flash("Tahtanın kenarına geldin.");
      return;
    }
    // Bu karede bekleyen bir taş varsa onu rafa geri koyup yerine yenisini koy.
    const rest = pending.filter((p) => !(p.r === r && p.c === c));
    const used = new Set(rest.map((p) => p.rackIdx));
    let idx = rack.findIndex((t, i) => t === L && !used.has(i));
    let blank = false;
    if (idx < 0) {
      idx = rack.findIndex((t, i) => t === BLANK && !used.has(i));
      if (idx < 0) {
        flash(`Rafında ${L} harfi yok.`);
        return;
      }
      blank = true;
      flash(`Rafında ${L} yok, jokeri ${L} olarak koydum.`, false);
    }
    setPending([...rest, { r, c, l: L, b: blank, rackIdx: idx }]);
    setSelected(null);
    let [nr, nc] = step(cursor.dir, r, c, 1);
    while (inBounds(nr, nc) && game.board[nr][nc]) [nr, nc] = step(cursor.dir, nr, nc, 1);
    setCursor(inBounds(nr, nc) ? { r: nr, c: nc, dir: cursor.dir } : { r, c, dir: cursor.dir, end: true });
  }

  function backspace() {
    if (!cursor) return;
    if (cursor.end || pending.some((p) => p.r === cursor.r && p.c === cursor.c)) {
      setPending((p) => p.filter((t) => !(t.r === cursor.r && t.c === cursor.c)));
      setCursor({ r: cursor.r, c: cursor.c, dir: cursor.dir });
      return;
    }
    let [r, c] = step(cursor.dir, cursor.r, cursor.c, -1);
    while (inBounds(r, c) && game.board[r][c]) [r, c] = step(cursor.dir, r, c, -1);
    if (!inBounds(r, c)) return;
    setPending((p) => p.filter((t) => !(t.r === r && t.c === c)));
    setCursor({ r, c, dir: cursor.dir });
  }

  function onKbKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!cursor) return;
    const move = (dr: number, dc: number, dir: "h" | "v") => {
      e.preventDefault();
      const r = cursor.r + dr, c = cursor.c + dc;
      if (inBounds(r, c)) setCursor({ r, c, dir });
    };
    switch (e.key) {
      case "ArrowRight": return move(0, 1, "h");
      case "ArrowLeft": return move(0, -1, "h");
      case "ArrowDown": return move(1, 0, "v");
      case "ArrowUp": return move(-1, 0, "v");
      case "Backspace":
        e.preventDefault();
        return backspace();
      case "Escape":
        e.preventDefault();
        setCursor(null);
        kbInput.current?.blur();
        return;
      case " ":
        e.preventDefault();
        setCursor({ ...cursor, dir: cursor.dir === "h" ? "v" : "h", end: false });
        return;
      case "Enter":
        e.preventDefault();
        if (myTurn && !busy && pending.length > 0 && preview?.ok) submitPlay();
        else if (!myTurn && preview?.ok) tryWord();
        return;
    }
  }

  // Mobil klavyeler tuş olayı göndermeyebilir: girdi kutusunda hep bir boşluk tutulur,
  // silinirse geri tuşu, yeni karakter gelirse harf sayılır.
  function onKbInput(e: React.FormEvent<HTMLInputElement>) {
    const v = e.currentTarget.value;
    if (v.length === 0) backspace();
    else for (const ch of v.replace(/^ /, "")) if (ch !== " ") typeLetter(ch);
    e.currentTarget.value = " ";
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

  const playerItem = (p: Game["players"][number], i: number) => (
    <li key={p.userId} className={`${i === game.turn && !game.finished ? "current" : ""} ${p.left ? "left" : ""}`}>
      <span>
        {!game.teamScores && game.winners.includes(i) && "🏆 "}
        {p.username}
        <span className="rating-tag" title="Elo puanı">
          {p.rating}
          {p.provisional ? "?" : ""}
        </span>
        {i === game.mySeat && <span className="muted"> (sen)</span>}
      </span>
      <span className="score">{p.score}</span>
      <span className="sub">
        {p.left
          ? "Oyundan ayrıldı"
          : game.finished && game.endAdjustments
            ? `Kalan taşlar: ${p.rack?.length ? p.rack.map((t) => (t === BLANK ? "joker" : t)).join(" ") : "yok"} (${signed(game.endAdjustments[i])})`
            : p.rack
              ? `Rafı: ${p.rack.map((t) => (t === BLANK ? "★" : t)).join(" ")}`
              : `${p.rackCount} taş`}
      </span>
    </li>
  );

  const lastMove = game.lastPlay?.moveNo ?? -1;
  const me = game.mySeat >= 0 ? game.players[game.mySeat] : null;
  const current = game.players[game.turn];

  return (
    <div className="game-layout">
      <div className="g-board">
        <div className="mobile-status">
          <span>
            {game.finished ? "Oyun bitti" : myTurn ? <strong>Sıra sende</strong> : <>Sıra: <strong>{current?.username}</strong></>}
            {game.teamScores && (
              <span className="mini-score">
                {" "}· <b className="c0">{game.teamScores[0]}</b>–<b className="c1">{game.teamScores[1]}</b>
              </span>
            )}
          </span>
          <span>
            {remaining !== null && <span className={`timer ${remaining <= 10 ? "low" : ""}`}>{formatTime(remaining)} · </span>}
            {unread > 0 && (
              <a href="#sohbet" className="unread">
                💬 {unread}
              </a>
            )}{" "}
            <button className="link-btn" onClick={() => setShowBag(true)}>
              Torba {game.bagCount}
            </button>
          </span>
        </div>
        <div className="board-wrap">
          <input
            ref={kbInput}
            className="kb-input"
            type="text"
            defaultValue=" "
            inputMode="text"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-label="Harf yaz"
            onKeyDown={onKbKeyDown}
            onInput={onKbInput}
            onBlur={() => setTimeout(() => document.activeElement !== kbInput.current && setCursor(null), 150)}
          />
          <div className="board">
            {game.board.map((row, r) =>
              row.map((cell, c) => {
                const pend = pending.find((p) => p.r === r && p.c === c);
                const prem = PREMIUMS[r][c];
                const key = `${r},${c}`;
                return (
                  <div
                    key={key}
                    className={`cell ${prem ?? ""} ${dragOver === key ? "drop-target" : ""} ${cursor && cursor.r === r && cursor.c === c ? "cursor" : ""}`}
                    onClick={() => onCellClick(r, c)}
                    onDragOver={(e) => {
                      if (canPlace && !cell) {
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
                    {cursor && cursor.r === r && cursor.c === c && (
                      <span className="cursor-arrow" aria-hidden>
                        {cursor.dir === "h" ? "▶" : "▼"}
                      </span>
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
          <span><i style={{ background: "#c9ecd2", boxShadow: "inset 0 0 0 2px #2f8f4e" }} />son hamle</span>
          <span><i style={{ background: "#e4dbfb", boxShadow: "inset 0 0 0 2px #7a5fc4" }} />henüz oynanmamış taşların</span>
          <span className="kb-hint">Klavye: bir kareye tıkla ve yaz · boşluk yön değiştirir · ⌫ siler · Enter oynar (sıran değilse dener) · Esc bırakır</span>
        </div>
      </div>

      {me && !me.left && !game.finished && (
          <div className="rack-bar g-controls">
            {(
              <div className="lm-wrap">
                <LastMoveBar game={game} reactions={reactions} onReact={onReact} myTurn={myTurn} />
                {floats.length > 0 && (
                  <div className="react-toasts" aria-live="polite">
                    {floats.slice(-3).map((f) => (
                      <span key={f.key} className="react-toast">
                        <span className="te">{f.emoji}</span>
                        {f.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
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
                    draggable={canPlace}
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
              ) : kbNotice ? (
                <span className={kbNotice.warn ? "bad" : "muted"}>{kbNotice.text}</span>
              ) : preview && !preview.ok ? (
                <span className="bad">{preview.text}</span>
              ) : preview && preview.ok ? (
                <span className="try-words">
                  {preview.words.map((w, i) => {
                    const v = check?.state === "done" ? check.valid?.[w.word] : undefined;
                    return (
                      <span key={i} className={`try-word ${v === true ? "ok" : v === false ? "no" : ""}`}>
                        {w.word} <small>({w.score})</small>
                        {v === true && " ✓"}
                        {v === false && " ✗"}
                      </span>
                    );
                  })}
                  <span className="good">
                    → {preview.score} puan{preview.bingo ? " (+50 bonus dahil)" : ""}
                  </span>
                  {!myTurn && (
                    <span className="muted">
                      {" "}
                      · deneme
                      {!check && ": geçerli mi görmek için Dene'ye bas"}
                      {check?.state === "loading" && ": TDK'ya soruluyor…"}
                      {check?.state === "done" &&
                        (Object.values(check.valid ?? {}).every(Boolean) ? ": kelimeler geçerli" : ": geçersiz kelime var")}
                      {check?.state === "error" && `: kontrol edilemedi (${check.error})`}
                    </span>
                  )}
                </span>
              ) : myTurn ? (
                <span className="muted">Taş seçip kareye dokun, sürükle ya da kareye tıklayıp klavyeyle yaz.</span>
              ) : (
                <span className="muted">Sıra {current?.username} oyuncusunda. Bu arada taşları dizip kelime deneyebilirsin.</span>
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
                  {myTurn ? (
                    <button className="btn" disabled={busy || pending.length === 0 || !preview?.ok} onClick={submitPlay}>
                      {busy ? "Kontrol ediliyor…" : "Oyna"}
                    </button>
                  ) : (
                    <button
                      className="btn try"
                      disabled={!preview?.ok || check?.state === "loading"}
                      onClick={tryWord}
                      title="Sıra sende değilken dizdiğin kelimeyi TDK'dan kontrol eder ve puanını gösterir"
                    >
                      {check?.state === "loading" ? "Bakılıyor…" : "Dene"}
                    </button>
                  )}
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
              Kazanan:{" "}
              <strong>
                {game.teamScores
                  ? [0, 1]
                      .filter((t) => game.winners.some((w) => game.players[w].team === t))
                      .map((t) => `${TEAM_NAMES[t]} takımı (${game.players.filter((p) => p.team === t).map((p) => p.username).join(", ")})`)
                      .join(" ve ")
                  : game.winners.map((i) => game.players[i].username).join(", ")}
              </strong>
            </p>
            {game.bestWord && (
              <p style={{ margin: "0 0 6px" }}>
                🏅 En yüksek puanlı hamle: <strong>{game.bestWord.word}</strong> ({game.bestWord.score}) — {game.bestWord.names.join(", ")}{" "}
                <span className="pts">+{BEST_WORD_BONUS}</span>
              </p>
            )}
            <p className="muted small" style={{ margin: 0 }}>{game.endReason}</p>
            {game.ratingChanges ? (
              <ul className="rating-results">
                {game.players
                  .map((p, i) => ({ p, i, ch: game.ratingChanges![i] }))
                  .sort((a, b) => b.ch.delta - a.ch.delta)
                  .map(({ p, i, ch }) => (
                    <li key={p.userId}>
                      {p.username}
                      {i === game.mySeat && <span className="muted"> (sen)</span>}: {ch.before} → <strong>{ch.after}</strong>{" "}
                      <span className={ch.delta > 0 ? "up" : ch.delta < 0 ? "down" : ""}>
                        ({ch.delta > 0 ? `+${ch.delta}` : ch.delta})
                      </span>
                    </li>
                  ))}
              </ul>
            ) : (
              game.ratingNote && <p className="muted small" style={{ margin: "8px 0 0" }}>{game.ratingNote}</p>
            )}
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
            {remaining !== null && <span className={`timer ${remaining <= 10 ? "low" : ""}`}>{formatTime(remaining)}</span>}
          </div>
          <div className="alert-row">
            <button className="btn secondary small" onClick={alerts.toggleSound}>
              {alerts.soundOn ? "🔔 Ses açık" : "🔕 Ses kapalı"}
            </button>
            {alerts.permission === "default" && (
              <button className="btn secondary small" onClick={alerts.requestPermission}>
                Bildirimlere izin ver
              </button>
            )}
            {alerts.permission === "denied" && <span className="muted small">Bildirimler tarayıcıda engelli</span>}
          </div>
          <div className="status-line muted">
            <button className="link-btn" onClick={() => setShowBag(true)}>
              Torbada {game.bagCount} taş · kalan harfler
            </button>
            <span>Kod {view.code}</span>
          </div>
          {game.teamScores ? (
            [0, 1].map((t) => (
              <div key={t} className={`team-block t${t}`}>
                <div className="team-head">
                  <span>
                    <i className={`dot t${t}`} />
                    {game.finished && game.winners.some((w) => game.players[w].team === t) && "🏆 "}
                    {TEAM_NAMES[t]} takımı{game.myTeam === t && <span className="muted"> (sen)</span>}
                  </span>
                  <span className="score">{game.teamScores![t]}</span>
                </div>
                <ul className="players">{game.players.map((p, i) => (p.team === t ? playerItem(p, i) : null))}</ul>
              </div>
            ))
          ) : (
            <ul className="players">{game.players.map((p, i) => playerItem(p, i))}</ul>
          )}
          {game.bestWord && !game.finished && (
            <p className="best-word small" style={{ margin: 0 }}>
              🏅 En iyi hamle: <strong>{game.bestWord.word}</strong> ({game.bestWord.score}) · {game.bestWord.names.join(", ")}
              <span className="muted"> — oyun sonunda +{BEST_WORD_BONUS}</span>
            </p>
          )}
          {game.lastPlay && (
            <p className="muted small" style={{ margin: 0 }}>
              Son hamle: {game.players[game.lastPlay.seat].username} — {game.lastPlay.words.map((w) => w.word).join(", ")} ({game.lastPlay.score})
              {game.lastPlay.challengeable && " · itiraz edilebilir"}
            </p>
          )}
        </div>

        {chatEl}

        <div className="card">
          <h2>Hamleler</h2>
          <ul className="log">
            {[...game.log].reverse().map((l, i) => (
              <li key={i}>
                {l.text}{" "}
                {l.score !== undefined && <span className={l.score < 0 ? "neg" : "pts"}>{signed(l.score)}</span>}
                {l.moveNo !== undefined && reactions.get(l.moveNo) && (
                  <span className="log-reacts">
                    {[...reactions.get(l.moveNo)!.entries()].map(([e, info]) => (
                      <span key={e} title={info.names.join(", ")}>
                        {e}
                        {info.count > 1 ? info.count : ""}
                      </span>
                    ))}
                  </span>
                )}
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

// Son olay satırında gösterilen olaylar ve simgeleri (kelime hamlesi ayrıca gösterilir).
const EVENT_ICONS: Record<string, string> = {
  pass: "⏭️",
  timeout: "⏱️",
  exchange: "🔄",
  "challenge-upheld": "⚖️",
  "challenge-rejected": "⚖️",
  leave: "🚪",
};

function LastMoveBar({
  game,
  reactions,
  onReact,
  myTurn,
}: {
  game: Game;
  reactions: Reactions;
  onReact: (emoji: string, moveNo: number) => void;
  myTurn: boolean;
}) {
  // En son olan olay: kelime, pas, süre dolması, taş değiştirme, itiraz ya da ayrılma.
  const ev = [...game.log].reverse().find((l) => l.kind === "play" || l.kind in EVENT_ICONS);
  const lp = game.lastPlay;
  const isPlay = !!ev && ev.kind === "play" && !!lp && ev.moveNo === lp.moveNo;
  const current = game.players[game.turn];
  const nameClass = (seat: number | null) => {
    const t = seat !== null ? game.players[seat]?.team : null;
    return t === 0 ? "c0" : t === 1 ? "c1" : "";
  };
  const turnChip = myTurn ? (
    <span className="turn-chip mine">🔔 Sıra sende</span>
  ) : (
    <span className="turn-chip" title={`Sıra ${current?.username} oyuncusunda`}>
      Sıra: <span className={nameClass(game.turn)}>{current?.username}</span>
    </span>
  );

  if (!isPlay) {
    return (
      <div className="lastmove">
        {turnChip}
        <span className="lm-text" title={ev?.text}>
          {ev ? (
            <>
              {EVENT_ICONS[ev.kind] ?? "•"} {ev.text.replace(/\.$/, "")}
            </>
          ) : (
            <span className="muted">Henüz hamle yapılmadı</span>
          )}
        </span>
      </div>
    );
  }

  const mover = game.players[lp!.seat];
  const mine = reactions.get(lp!.moveNo);
  const me = game.mySeat >= 0 ? game.players[game.mySeat] : null;
  const canReact = !!me && !me.left && lp!.seat !== game.mySeat;
  return (
    <div className="lastmove">
      {turnChip}
      <span className="lm-text">
        <span className={nameClass(lp!.seat)}>{mover.username}</span>: {lp!.words.map((w) => w.word).join(", ")}{" "}
        <span className="pts">+{lp!.score}</span>
      </span>
      <span className="reacts">
        {REACTIONS.map((e) => {
          const info = mine?.get(e);
          if (!canReact && !info) return null;
          return (
            <button
              key={e}
              className={`react ${info?.mine ? "mine" : ""}`}
              disabled={!canReact}
              title={info ? info.names.join(", ") : "Tepki ver"}
              onClick={() => onReact(e, lp!.moveNo)}
            >
              {e}
              {info && <span className="rc">{info.count}</span>}
            </button>
          );
        })}
      </span>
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
