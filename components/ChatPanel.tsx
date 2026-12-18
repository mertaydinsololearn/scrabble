"use client";

import { useEffect, useRef, useState } from "react";
import { TEAM_NAMES } from "@/lib/game/constants";
import type { ChatRow } from "@/lib/chat";

export type { ChatRow };

/** Her (kişi, hamle) için son tepki geçerlidir; boş tepki = kaldırıldı. */
export function aggregateReactions(rows: ChatRow[], myUserId: string) {
  const latest = new Map<string, ChatRow>();
  for (const r of rows) if (r.kind === "react" && r.moveNo) latest.set(`${r.userId}|${r.moveNo}`, r);
  const byMove = new Map<number, Map<string, { count: number; mine: boolean; names: string[] }>>();
  for (const r of latest.values()) {
    if (!r.body || !r.moveNo) continue;
    const m = byMove.get(r.moveNo) ?? new Map();
    const e = m.get(r.body) ?? { count: 0, mine: false, names: [] };
    e.count += 1;
    e.mine ||= r.userId === myUserId;
    e.names.push(r.username);
    m.set(r.body, e);
    byMove.set(r.moveNo, m);
  }
  return byMove;
}

export default function ChatPanel({
  rows,
  myUserId,
  teamOf,
  myTeam,
  canPost,
  onSend,
  onSeen,
}: {
  rows: ChatRow[];
  myUserId: string;
  /** Takım oyununda userId → takım (renkli isimler için). */
  teamOf: Map<string, number | null>;
  /** Takım oyunundaysam takımım; değilse null. */
  myTeam: number | null;
  canPost: boolean;
  onSend: (text: string, toTeam: boolean) => Promise<boolean>;
  onSeen: (lastId: number) => void;
}) {
  const msgs = rows.filter((r) => r.kind === "msg");
  const [text, setText] = useState("");
  const [toTeam, setToTeam] = useState(false);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastId = msgs.length ? msgs[msgs.length - 1].id : 0;

  // Yeni mesaj gelince (kullanıcı yukarı kaydırmadıysa) en alta in.
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  // Panel ekrandayken mesajlar okunmuş sayılır.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onSeen(lastId);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [lastId, onSeen]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    const ok = await onSend(t, toTeam);
    setSending(false);
    if (ok) {
      setText("");
      stick.current = true;
    }
  }

  return (
    <div className="card chat" id="sohbet" ref={boxRef}>
      <h2>Sohbet</h2>
      <div
        className="chat-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {msgs.length === 0 && <p className="muted small" style={{ margin: 0 }}>Henüz mesaj yok. İlk selamı sen ver!</p>}
        {msgs.map((m) => {
          const t = teamOf.get(m.userId);
          return (
            <div key={m.id} className={`chat-msg ${m.userId === myUserId ? "mine" : ""} ${m.team !== null ? "team-only" : ""}`}>
              <span className={`chat-name ${t === 0 ? "t0" : t === 1 ? "t1" : ""}`}>{m.username}</span>
              {m.team !== null && <span className="badge small-badge">takım</span>}
              <span className="chat-body">{m.body}</span>
            </div>
          );
        })}
      </div>
      {canPost ? (
        <form className="chat-form" onSubmit={send}>
          {myTeam !== null && (
            <div className="chat-channel">
              <button type="button" className={!toTeam ? "active" : ""} onClick={() => setToTeam(false)}>
                Herkese
              </button>
              <button type="button" className={toTeam ? `active t${myTeam}` : ""} onClick={() => setToTeam(true)}>
                {TEAM_NAMES[myTeam]} takıma
              </button>
            </div>
          )}
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              type="text"
              value={text}
              maxLength={300}
              placeholder={toTeam ? "Sadece takım arkadaşların görür…" : "Mesaj yaz…"}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => onSeen(lastId)}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button className="btn" disabled={sending || !text.trim()}>
              Gönder
            </button>
          </div>
        </form>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>Mesaj göndermek için oyunda olmalısın.</p>
      )}
    </div>
  );
}
