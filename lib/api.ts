import { NextResponse } from "next/server";
import { getSessionUser, SessionUser } from "./auth";
import { GameError } from "./game/types";
import { TdkUnavailableError } from "./tdk";
import { isConnectionError } from "./db";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(e: unknown) {
  if (e instanceof GameError) return json({ error: e.message }, 400);
  if (e instanceof TdkUnavailableError) return json({ error: e.message }, 503);
  console.error(e);
  const msg = (e as Error)?.message ?? "";
  if (/DATABASE_URL tanımlı değil/.test(msg)) {
    return json({ error: "Veritabanı ayarı eksik: Vercel'de DATABASE_URL değişkeni bulunamadı." }, 500);
  }
  if (/AUTH_SECRET tanımlı değil/.test(msg)) {
    return json({ error: "Ayar eksik: Vercel'de AUTH_SECRET değişkeni bulunamadı." }, 500);
  }
  if (isConnectionError(e)) {
    return json({ error: "Veritabanına bağlanılamadı. Birkaç saniye sonra tekrar dene." }, 503);
  }
  const code = (e as { code?: string })?.code;
  return json({ error: `Sunucu hatası. Biraz sonra tekrar dene.${code ? ` (hata kodu: ${code})` : ""}` }, 500);
}

export async function withUser(fn: (user: SessionUser) => Promise<Response>): Promise<Response> {
  try {
    const user = await getSessionUser();
    if (!user) return json({ error: "Önce giriş yapmalısın." }, 401);
    return await fn(user);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
