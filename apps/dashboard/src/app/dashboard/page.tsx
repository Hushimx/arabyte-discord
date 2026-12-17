import Link from "next/link";
import { TopBar } from "@/components/TopBar";
import { manageableGuilds, requireSession } from "@/lib/access";
import { guildIconUrl, inviteUrl } from "@/lib/discord";

export const metadata = { title: "Your servers" };

export default async function ServersPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const session = await requireSession();
  const guilds = await manageableGuilds(session);
  const { invite } = await searchParams;

  return (
    <>
      <TopBar session={session} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">Your servers</h1>
        <p className="mt-2 text-sm text-muted">Servers where you can manage settings. Add the bot to a server to set it up.</p>
        {invite ? (
          <p role="status" className="mt-6 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
            The bot isn't in that server yet. Add it first, then come back.
          </p>
        ) : null}

        {guilds.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-line bg-panel p-8 text-center text-muted">
            You don't manage any servers. Ask a server owner for the Manage Server permission.
          </p>
        ) : (
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {guilds.map((g) => {
              const icon = guildIconUrl(g);
              return (
                <li key={g.id} className="flex items-center gap-4 rounded-2xl border border-line bg-panel p-4">
                  {icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={icon} alt="" width={56} height={56} className="h-14 w-14 rounded-2xl" />
                  ) : (
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-2 text-lg font-bold" aria-hidden>
                      {g.name.slice(0, 1)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{g.name}</p>
                    <p className="text-xs text-muted">{g.botIn ? "Bot added" : "Bot not added"}</p>
                  </div>
                  {g.botIn ? (
                    <Link href={`/dashboard/${g.id}`} className="btn-primary">
                      Manage
                    </Link>
                  ) : (
                    <a href={inviteUrl(g.id)} className="btn-ghost">
                      Add bot
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
