"use client";

import { useState } from "react";
import { api } from "./fetcher";

function safeNext(next: string | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export default function AuthForm({ next }: { next?: string }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "register" && password !== password2) {
      setError("Şifreler aynı değil.");
      return;
    }
    setBusy(true);
    try {
      await api(mode === "login" ? "/api/auth/login" : "/api/auth/register", { username, password });
      window.location.href = safeNext(next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap card">
      <div className="tabs" role="tablist">
        <button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")} type="button">
          Giriş yap
        </button>
        <button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")} type="button">
          Hesap oluştur
        </button>
      </div>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          Kullanıcı adı
          <input type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </label>
        <label className="field">
          Şifre
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {mode === "register" && (
          <label className="field">
            Şifre (tekrar)
            <input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} required />
          </label>
        )}
        {error && <div className="error">{error}</div>}
        <button className="btn" disabled={busy}>
          {busy ? "Bekle…" : mode === "login" ? "Giriş yap" : "Hesabı oluştur"}
        </button>
        {mode === "register" && (
          <p className="muted small" style={{ margin: 0 }}>
            E-posta gerekmez. Şifreni unutursan hesap kurtarılamaz, o yüzden aklında tut.
          </p>
        )}
      </form>
    </div>
  );
}
