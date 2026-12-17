import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AuthForm from "@/components/AuthForm";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getSessionUser()) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  return (
    <main className="page">
      <AuthForm next={next} />
    </main>
  );
}
