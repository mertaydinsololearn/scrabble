import { json, readBody, withUser } from "@/lib/api";
import {
  challengeLastPlay,
  exchangeTiles,
  leaveGame,
  passTurn,
  playMove,
  setTeam,
  startLobbyGame,
} from "@/lib/games";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withUser(async (user) => {
    const { id } = await ctx.params;
    const b = await readBody(req);
    switch (b.type) {
      case "start":
        await startLobbyGame(user.id, id);
        return json({ ok: true });
      case "play":
        return json({ ok: true, ...(await playMove(user.id, id, b.placements)) });
      case "pass":
        await passTurn(user.id, id);
        return json({ ok: true });
      case "exchange":
        await exchangeTiles(user.id, id, b.tiles);
        return json({ ok: true });
      case "challenge":
        return json({ ok: true, ...(await challengeLastPlay(user.id, id)) });
      case "team":
        await setTeam(user.id, id, Number(b.team));
        return json({ ok: true });
      case "leave":
        await leaveGame(user.id, id);
        return json({ ok: true });
      default:
        return json({ error: "Bilinmeyen işlem." }, 400);
    }
  });
}
