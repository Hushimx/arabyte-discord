import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { getSession } from "@/lib/session";

const ERRORS: Record<string, string> = {
  cancelled: "Login was cancelled.",
  state: "That login link expired. Try again.",
  login: "Discord didn't accept the login. Try again.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getSession()) redirect("/dashboard");
  const { error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <Logo size={88} />
      <p className="mt-8 font-mono text-sm text-accent">
        <span className="text-muted">~/arabyte $</span> ./dashboard
      </p>
      <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Arabyte Bot</h1>
      <p className="mt-4 text-muted">
        Welcome cards, levels, moderation, logs and reaction roles for your server. Sign in with Discord to manage them.
      </p>
      {error ? (
        <p role="alert" className="mt-6 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger">
          {ERRORS[error] ?? "Something went wrong. Try again."}
        </p>
      ) : null}
      <Link href="/api/auth/login" prefetch={false} className="btn-primary mt-8 px-6 text-base">
        Sign in with Discord
      </Link>
      <p className="mt-4 text-xs text-muted">You'll only see servers where you have the Manage Server permission.</p>
    </main>
  );
}
