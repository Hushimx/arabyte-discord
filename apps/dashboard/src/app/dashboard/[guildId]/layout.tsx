import Link from "next/link";
import { GuildNav } from "@/components/GuildNav";
import { TopBar } from "@/components/TopBar";
import { requireGuild } from "@/lib/access";
import { guildIconUrl } from "@/lib/discord";

export default async function GuildLayout({ children, params }: { children: React.ReactNode; params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { session, guild } = await requireGuild(guildId);
  const icon = guildIconUrl(guild, 96);

  return (
    <>
      <TopBar session={session} />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap gap-8">
          <aside className="w-full lg:w-60 lg:shrink-0">
            <Link href="/dashboard" className="mb-4 inline-block text-xs text-muted hover:text-ink">
              ← All servers
            </Link>
            <div className="mb-4 flex items-center gap-3">
              {icon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={icon} alt="" width={44} height={44} className="h-11 w-11 rounded-xl" />
              ) : (
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-panel-2 font-bold" aria-hidden>
                  {guild.name.slice(0, 1)}
                </span>
              )}
              <p className="min-w-0 truncate font-bold">{guild.name}</p>
            </div>
            <GuildNav guildId={guildId} />
          </aside>
          <main className="min-w-0 flex-[999_1_560px]">{children}</main>
        </div>
      </div>
    </>
  );
}
