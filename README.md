# Arabyte Bot

Arabyte's own Discord bot and web dashboard. It handles welcome image cards, levels, moderation, server logs, tickets, giveaways, raid and anti-nuke protection, and reaction roles. It's written in TypeScript and stores its data in MySQL.

```
packages/core      shared database schema, settings and logic for levels, moderation, tickets and giveaways (Drizzle ORM)
apps/bot           the Discord bot (discord.js v14, @napi-rs/canvas for image cards)
apps/dashboard     the web dashboard (Next.js, sign in with Discord)
```

## Features

| Area | What it does |
| --- | --- |
| Welcome & farewell | Posts a message and an image card (avatar, name, member number) on join and leave. Gives auto roles to new members. Messages support `{user}` `{username}` `{server}` `{count}`. |
| Levels | Two separate levels. **Chat level:** 15–25 XP per message, once a minute. **Voice level:** 10 XP per minute in voice when the member isn't alone, muted, deafened or AFK. Includes an XP multiplier, no-XP channels, separate level-up messages for chat and voice, and role rewards tied to either level that stack or replace. `/rank` shows both levels on one card; `/leaderboard` has a chat and a voice board. |
| Moderation | `/ban` `/unban` `/kick` `/timeout` `/untimeout` `/warn` `/warnings` `/clearwarnings` `/purge` `/slowmode` `/lock` `/unlock`. Bans, kicks, timeouts, warnings, purges and locks are saved as numbered cases and posted to the mod-log channel. Role hierarchy is checked before any action. |
| Server log | Logs member joins and leaves, deleted messages and edited messages to a log channel. |
| Tickets | Panels with an "Open a ticket" button, made in the dashboard. Each ticket is a private channel for the member and the panel's staff roles, with **Close**, **Claim**, **Reopen** and **Delete** buttons. Deleting saves an HTML transcript to the ticket log and can DM it to the member. Staff also have `/ticket claim|add|remove|rename|close`. Includes a limit on open tickets per member. |
| Giveaways | `/giveaway start` (or the dashboard) posts a giveaway with a 🎉 **Enter** button. Optional requirements are a role or a minimum level. Winners are drawn fairly from members still in the server, and the giveaway ends on time even across restarts. Also `/giveaway end|reroll|cancel|list`. |
| Protection | **Raids:** when too many accounts join at once, raid mode kicks or times out new members and pauses invites for a while (`/raidmode on|off|status` by hand). **New accounts:** kicks accounts younger than N days, or times them out until they're old enough. **Anti-nuke:** anyone who bans, kicks or deletes channels and roles too fast loses their roles, or is kicked or banned. Bots added by untrusted members are removed. Alerts go to a staff channel with an optional ping. Spam and bad words stay with Discord's AutoMod. |
| Music | `/play` takes a song name or a YouTube, Spotify or SoundCloud link (tracks, playlists and albums). Names are searched on YouTube by default, or YouTube Music or SoundCloud. Spotify has no audio, so each Spotify track is found on YouTube and played from there. The now-playing message has Pause, Skip, Stop, Loop and Queue buttons. Also `/skip` `/stop` `/pause` `/resume` `/queue` `/nowplaying` `/volume` `/loop` `/shuffle` `/remove` `/seek`. The bot leaves 2 minutes after the queue ends or everyone leaves. Audio runs through NodeLink, a Lavalink-compatible server (the `nodelink` container, settings in `nodelink/config.js`). If YouTube won't play a song, NodeLink looks for it on SoundCloud. |
| Reaction roles | Members react to a message to get a role and remove the reaction to lose it. Works with unicode and custom emoji. You can set these up from the dashboard or with `/reactionrole`. |
| Dashboard | Sign in with Discord. It lists the servers you can manage. Each server has pages for Overview, Welcome, Levels, Moderation & logs, Protection, Tickets, Giveaways and Reaction roles. Settings reach the bot within 30 seconds. Panels and giveaways made in the dashboard are posted within about 10 seconds. |

Slash commands: `/help` `/ping` `/dashboard` `/play` `/skip` `/stop` `/pause` `/resume` `/queue` `/nowplaying` `/volume` `/loop` `/shuffle` `/remove` `/seek` `/rank` `/leaderboard` `/xp give|set|reset` (chat or voice) `/welcome` (preview the card) `/reactionrole add|remove|list` `/ticket …` `/giveaway …` `/raidmode …`, plus the moderation commands above.

## 1. Create the Discord application

1. Go to <https://discord.com/developers/applications>, click **New Application** and name it (for example *Arabyte*).
2. **Bot** tab:
   - **Reset Token** and copy the token. It goes in `DISCORD_TOKEN`.
   - Under *Privileged Gateway Intents*, turn on **SERVER MEMBERS INTENT** and **MESSAGE CONTENT INTENT**. Without them the bot can't log in.
3. **General Information**: copy the **Application ID** into `DISCORD_CLIENT_ID`.
4. **OAuth2**:
   - Copy the **Client Secret** into `DISCORD_CLIENT_SECRET`.
   - Under **Redirects**, add `<DASHBOARD_URL>/api/auth/callback`. Examples: `http://localhost:3000/api/auth/callback` on your machine, or `https://bot.arabyte.dev/api/auth/callback` in production.

## 2. Configure

```bash
cp .env.example .env
openssl rand -base64 48   # paste the result into SESSION_SECRET
```

Fill in the Discord values and change both MySQL passwords. `DEV_GUILD_ID` is your server's ID. If you set it, slash commands show up there instantly. If you leave it empty, they register globally, which can take up to an hour.

## 3. Run it

### With Docker (recommended for the server)

```bash
docker compose up -d --build
docker compose logs -f bot
```

This starts MySQL 8.4, NodeLink (the music audio server), the bot and the dashboard on port 3000. Set `LAVALINK_PASSWORD` in `.env` first (the bot uses the Lavalink protocol to talk to NodeLink, hence the name). The bot runs the database migrations and registers the slash commands each time it starts. Set `REGISTER_COMMANDS_ON_START=0` to skip registration.

In production, put the dashboard behind HTTPS using Caddy, Nginx or Cloudflare Tunnel. Set `DASHBOARD_URL` to the `https://` address and add that address's callback in the Developer Portal. The session cookie is marked secure automatically when the URL starts with `https://`.

### For development (Node 20.11+)

```bash
npm install
docker compose up -d mysql     # or point DATABASE_URL at any MySQL 8 / MariaDB 10.6+
npm run db:migrate
npm run dev:bot                # in one terminal
npm run dev:dashboard          # in another → http://localhost:3000
```

## 4. Add the bot to the server

Open the dashboard, sign in and click **Add bot** next to your server. The invite asks only for the permissions the bot uses. It does **not** ask for Administrator. It does ask for Manage Server, which is needed to pause invites during a raid.

Then, in **Server Settings → Roles**, drag the bot's role **near the top**:
- above every role it should give out (auto roles, level rewards, reaction roles),
- above the members it should moderate,
- and, for anti-nuke, above your staff roles. Anti-nuke can only take roles from people whose highest role is below the bot's.

Discord doesn't let a bot manage roles that are higher than its own.

Suggested setup for Arabyte:
- Welcome channel `#welcome`
- Mod log `#mod-log`
- Server log a new private `#server-log`
- No-XP channels `#welcome`, `#rules`, `#announcements`
- Ticket panel in a new `#support` text channel. New tickets go in the `STAFF` category or a new `TICKETS` category, with `@Moderator` as staff and the ticket log in a private `#ticket-log`.
- Protection: raids on, new accounts at 3 days, anti-nuke on with `@Admin` as the only trusted role, and alerts in `#mod-log` pinging `@Moderator`.

## Useful scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the bot (`apps/bot/dist`) and the dashboard |
| `npm run typecheck` | Type-checks all three packages |
| `npm test` | Bot unit tests |
| `TEST_DATABASE_URL=mysql://… npm run test:db -w @arabyte/bot` | Database tests. **They wipe that database**, so use a throwaway one |
| `npm run cards:preview -w @arabyte/bot` | Renders sample welcome and rank cards into `apps/bot/samples/` |
| `npm run commands:deploy` | Registers slash commands without starting the bot |
| `npm run db:generate` | Writes a new migration after you change `packages/core/src/schema.ts` |

## Notes

- Fonts in `apps/bot/assets/fonts` (Space Grotesk, JetBrains Mono, Noto Kufi Arabic) are under the SIL Open Font License. See `LICENSE-OFL.txt`.
- Music settings live in `nodelink/config.js`. It keeps only YouTube, SoundCloud, Spotify, Bandcamp and direct links, and turns off the third-party services NodeLink uses by default (a public YouTube signature decoder, an unofficial Spotify token service, IP rotation and background probing).
- Music plays from YouTube, which is against YouTube's terms of service. YouTube also blocks some server IPs; if every song fails with a sign-in or bot error, that's YouTube refusing this server. Spotify links need Spotify API keys: Spotify's public token no longer works with LavaSrc 4.8.3. To set them, add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` from a free app at <https://developer.spotify.com/dashboard> (`sh scripts/set-spotify-keys.sh` on the server asks for them and restarts NodeLink).
- Never commit `.env`. It's in `.gitignore`. If the token ever leaks, reset it in the Developer Portal.
