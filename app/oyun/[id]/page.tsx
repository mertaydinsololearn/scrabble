import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import GameClient from "@/components/GameClient";

export default async function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) redirect(`/giris?next=/oyun/${encodeURIComponent(id)}`);
  return (
    <main className="page game-page">
      <GameClient id={id} userId={user.id} />
    </main>
  );
}
