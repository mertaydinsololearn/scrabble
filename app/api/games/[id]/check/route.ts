import { json, readBody, withUser } from "@/lib/api";
import { checkPlacements } from "@/lib/games";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await ctx.params;
    const b = await readBody(req);
    return json(await checkPlacements(user.id, id, b.placements));
  });
}
