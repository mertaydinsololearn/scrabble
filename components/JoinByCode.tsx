"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "./fetcher";

export default function JoinByCode({ code }: { code: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<{ id: string }>("/api/games/join", { code })
      .then((r) => router.replace(`/oyun/${r.id}`))
      .catch((e: Error) => setError(e.message));
  }, [code, router]);

  return (
    <div className="card auth-wrap">
      {error ? (
        <div className="stack">
          <div className="error">{error}</div>
          <Link href="/">Ana sayfaya dön</Link>
        </div>
      ) : (
        <p className="muted">{code} kodlu oyuna katılıyorsun…</p>
      )}
    </div>
  );
}
