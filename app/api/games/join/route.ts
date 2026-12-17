import { json, readBody, withUser } from "@/lib/api";
import { joinGame } from "@/lib/games";

export async function POST(req: Request) {
  return withUser(async (user) => {
    const b = await readBody(req);
    const id = await joinGame(user.id, {
      code: typeof b.code === "string" ? b.code : undefined,
      id: typeof b.id === "string" ? b.id : undefined,
    });
    return json({ id });
  });
}
