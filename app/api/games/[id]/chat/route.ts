import { json, readBody, withUser } from "@/lib/api";
import { postMessage, postReaction } from "@/lib/chat";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await ctx.params;
    const b = await readBody(req);
    if (b.reaction !== undefined) await postReaction(user.id, id, b.reaction, b.moveNo);
    else await postMessage(user.id, id, b.text, b.team === true);
    return json({ ok: true });
  });
}
