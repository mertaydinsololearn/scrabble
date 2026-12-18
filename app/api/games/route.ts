import { json, readBody, withUser } from "@/lib/api";
import { createGame, listGames } from "@/lib/games";
import { ValidationMode } from "@/lib/game/types";

export async function GET() {
  return withUser(async (user) => json(await listGames(user.id)));
}

export async function POST(req: Request) {
  return withUser(async (user) => {
    const b = await readBody(req);
    const turnSeconds = b.turnSeconds === null || b.turnSeconds === "" || b.turnSeconds === undefined ? null : Number(b.turnSeconds);
    const id = await createGame(user.id, {
      maxPlayers: Number(b.maxPlayers ?? 4),
      validation: (b.validation as ValidationMode) ?? "auto",
      turnSeconds,
      isPublic: b.isPublic !== false,
      teamSize: b.teamSize === null || b.teamSize === undefined || b.teamSize === "" ? null : Number(b.teamSize),
    });
    return json({ id });
  });
}
