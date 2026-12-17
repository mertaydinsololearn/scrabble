export async function api<T = Record<string, unknown>>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* boş yanıt */
  }
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.href = `/giris?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Bir hata oluştu.");
  return data as T;
}
