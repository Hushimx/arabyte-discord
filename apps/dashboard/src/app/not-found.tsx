import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="font-mono text-sm text-accent">404</p>
      <h1 className="mt-2 text-2xl font-bold">Nothing here</h1>
      <p className="mt-2 text-sm text-muted">This page doesn't exist, or you can't manage that server.</p>
      <Link href="/dashboard" className="btn-primary mt-6">
        Back to your servers
      </Link>
    </main>
  );
}
