import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import JoinByCode from "@/components/JoinByCode";

export default async function JoinPage({ params }: { params: Promise<{ kod: string }> }) {
  const { kod } = await params;
  const user = await getSessionUser();
  if (!user) redirect(`/giris?next=/katil/${encodeURIComponent(kod)}`);
  return (
    <main className="page">
      <JoinByCode code={kod} />
    </main>
  );
}
