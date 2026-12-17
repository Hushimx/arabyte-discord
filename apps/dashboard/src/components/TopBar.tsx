import Link from "next/link";
import { userAvatarUrl } from "@/lib/discord";
import type { Session } from "@/lib/session";
import { Logo } from "./Logo";

export function TopBar({ session }: { session: Session }) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-3 font-bold">
          <Logo size={32} />
          <span>Arabyte Bot</span>
        </Link>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={userAvatarUrl({ id: session.userId, avatar: session.avatar })} alt="" width={32} height={32} className="rounded-full" />
          <span className="hidden text-sm sm:inline">{session.username}</span>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="btn-ghost min-h-9 px-3 py-1.5 text-xs">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
