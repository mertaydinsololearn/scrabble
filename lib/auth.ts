import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { q } from "./db";

export const SESSION_COOKIE = "scrabble_oturum";
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  username: string;
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET tanımlı değil.");
    return new TextEncoder().encode("gelistirme-icin-gizli-anahtar-degistir");
  }
  return new TextEncoder().encode(s);
}

export function normalizeUsername(u: string): string {
  return u.trim().toLocaleLowerCase("tr-TR");
}

export function validateCredentials(username: string, password: string): string | null {
  const u = username.trim();
  if (!/^[A-Za-z0-9_.ÇĞİÖŞÜçğıöşü]{3,20}$/.test(u)) {
    return "Kullanıcı adı 3-20 karakter olmalı; harf, rakam, nokta ve alt çizgi kullanılabilir.";
  }
  if (password.length < 6 || password.length > 100) return "Şifre en az 6 karakter olmalı.";
  return null;
}

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

export async function createSessionCookie(user: SessionUser) {
  const token = await new SignJWT({ u: user.username })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub || typeof payload.u !== "string") return null;
    return { id: payload.sub, username: payload.u };
  } catch {
    return null;
  }
}

export async function findUserByName(username: string) {
  const rows = await q<{ id: string; username: string; password_hash: string }>(
    "SELECT id, username, password_hash FROM users WHERE username_key = $1",
    [normalizeUsername(username)],
  );
  return rows[0] ?? null;
}
