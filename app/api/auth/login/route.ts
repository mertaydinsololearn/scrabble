import { createSessionCookie, findUserByName, verifyPassword } from "@/lib/auth";
import { errorResponse, json, readBody } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await readBody(req);
    const username = String(body.username ?? "");
    const password = String(body.password ?? "");
    const user = await findUserByName(username);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return json({ error: "Kullanıcı adı veya şifre hatalı." }, 401);
    }
    await createSessionCookie({ id: user.id, username: user.username });
    return json({ ok: true, user: { id: user.id, username: user.username } });
  } catch (e) {
    return errorResponse(e);
  }
}
