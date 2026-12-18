"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const BASE_TITLE = "Türkçe Scrabble";
const SOUND_KEY = "scrabble_ses";

function readSoundPref(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "0";
  } catch {
    return true;
  }
}

/**
 * Sıra sana geldiğinde: kısa bir ses, (izin verildiyse ve sekme arka plandaysa) tarayıcı bildirimi
 * ve yanıp sönen sekme başlığı. Süreli oyunlarda son 10 ve 5 saniyede uyarı sesi.
 */
export function useTurnAlerts(opts: { gameId: string; myTurn: boolean; remaining: number | null; finished: boolean }) {
  const { gameId, myTurn, remaining, finished } = opts;
  const [soundOn, setSoundOn] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const audioRef = useRef<AudioContext | null>(null);
  const prevTurn = useRef<boolean | null>(null);
  const lastBeep = useRef<number | null>(null);
  const soundRef = useRef(true);

  useEffect(() => {
    const pref = readSoundPref();
    setSoundOn(pref);
    soundRef.current = pref;
    if (typeof window !== "undefined" && "Notification" in window) setPermission(Notification.permission);
    // Tarayıcılar sesi ancak bir kullanıcı etkileşiminden sonra çalmaya izin verir.
    const unlock = () => {
      try {
        if (!audioRef.current) {
          const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (Ctx) audioRef.current = new Ctx();
        }
        audioRef.current?.resume();
      } catch {
        /* ses desteklenmiyor */
      }
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const tone = useCallback((notes: [number, number][], volume = 0.18) => {
    const ctx = audioRef.current;
    if (!ctx || !soundRef.current || ctx.state !== "running") return;
    let t = ctx.currentTime;
    for (const [freq, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      t += dur * 0.8;
    }
  }, []);

  const chime = useCallback(() => tone([[660, 0.16], [880, 0.16], [1175, 0.3]]), [tone]);
  const tick = useCallback(() => tone([[1000, 0.08]], 0.12), [tone]);
  const pop = useCallback(() => tone([[740, 0.07], [988, 0.1]], 0.08), [tone]);

  // Sıra bana geçti mi?
  useEffect(() => {
    const was = prevTurn.current;
    prevTurn.current = myTurn;
    if (was === null || was || !myTurn || finished) return; // ilk yüklemede uyarma
    chime();
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      try {
        const n = new Notification("Sıra sende!", { body: "Türkçe Scrabble'da hamle sırası sende.", tag: `sira-${gameId}` });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        /* bazı mobil tarayıcılar sayfadan bildirime izin vermez */
      }
    }
  }, [myTurn, finished, gameId, chime]);

  // Sekme başlığı: sıra bendeyken ve sekme arka plandayken yanıp söner.
  useEffect(() => {
    if (!myTurn || finished) {
      document.title = BASE_TITLE;
      return;
    }
    let on = false;
    const t = setInterval(() => {
      if (document.hidden) {
        on = !on;
        document.title = on ? "🔔 Sıra sende!" : BASE_TITLE;
      } else {
        document.title = `(Sıra sende) ${BASE_TITLE}`;
      }
    }, 1000);
    document.title = `(Sıra sende) ${BASE_TITLE}`;
    return () => {
      clearInterval(t);
      document.title = BASE_TITLE;
    };
  }, [myTurn, finished]);

  // Süre azalıyor uyarısı
  useEffect(() => {
    if (!myTurn || remaining === null) {
      lastBeep.current = null;
      return;
    }
    if ((remaining === 10 || remaining === 5) && lastBeep.current !== remaining) {
      lastBeep.current = remaining;
      tick();
    }
  }, [myTurn, remaining, tick]);

  const toggleSound = useCallback(() => {
    setSoundOn((s) => {
      const next = !s;
      soundRef.current = next;
      try {
        localStorage.setItem(SOUND_KEY, next ? "1" : "0");
      } catch {
        /* depolama yok */
      }
      if (next) setTimeout(() => chime(), 50);
      return next;
    });
  }, [chime]);

  const requestPermission = useCallback(async () => {
    if (!("Notification" in window)) return;
    try {
      const p = await Notification.requestPermission();
      setPermission(p);
    } catch {
      /* desteklenmiyor */
    }
  }, []);

  return { soundOn, toggleSound, permission, requestPermission, pop };
}
