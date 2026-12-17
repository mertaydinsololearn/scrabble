import { json, withUser } from "@/lib/api";
import { gameView } from "@/lib/games";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await ctx.params;
    const known = Number(new URL(req.url).searchParams.get("v"));
    const view = await gameView(id, user.id);
    // İstemcideki sürüm güncelse sadece "değişmedi" döner (süre aşımları gameView içinde işlenir).
    if (known && view.version === known) return json({ unchanged: true, version: view.version, serverNow: view.serverNow });
    return json(view);
  });
}
