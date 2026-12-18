import { json, withUser } from "@/lib/api";
import { fetchChat } from "@/lib/chat";
import { gameView } from "@/lib/games";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await ctx.params;
    const params = new URL(req.url).searchParams;
    const known = Number(params.get("v"));
    const afterChat = Math.max(0, Number(params.get("c")) || 0);
    const view = await gameView(id, user.id);
    const chat = await fetchChat(id, user.id, afterChat);
    // İstemcideki sürüm güncelse oyun durumu yerine sadece "değişmedi" döner (sohbet her zaman gelir).
    if (known && view.version === known) return json({ unchanged: true, version: view.version, serverNow: view.serverNow, chat });
    return json({ ...view, chat });
  });
}
