/**
 * Renders sample cards to apps/bot/samples so you can check the design without Discord.
 *   npm run cards:preview -w @arabyte/bot
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { progressFor } from "@arabyte/core/levels";
import { renderRankCard, renderWelcomeCard } from "../src/lib/cards";

function fakeAvatar(hue: number): Buffer {
  const c = createCanvas(256, 256);
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 256, 256);
  g.addColorStop(0, `hsl(${hue}, 70%, 55%)`);
  g.addColorStop(1, `hsl(${(hue + 60) % 360}, 70%, 35%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return c.toBuffer("image/png");
}

const out = path.resolve(import.meta.dirname, "../samples");
await mkdir(out, { recursive: true });

await writeFile(
  path.join(out, "welcome-latin.png"),
  await renderWelcomeCard({ displayName: "Hushim", serverName: "Arabyte", memberCount: 1284, avatar: fakeAvatar(160) }),
);
await writeFile(
  path.join(out, "welcome-arabic.png"),
  await renderWelcomeCard({ displayName: "هاشم الجيلاني", serverName: "Arabyte", memberCount: 7, avatar: null }),
);
await writeFile(
  path.join(out, "goodbye.png"),
  await renderWelcomeCard({ displayName: "A really long display name that will not fit", serverName: "Arabyte", memberCount: 1283, kind: "goodbye", avatar: fakeAvatar(20) }),
);

const xp = 12_480;
const p = progressFor(xp);
await writeFile(
  path.join(out, "rank.png"),
  await renderRankCard({ displayName: "Hushim", username: "uf5", avatar: fakeAvatar(200), rank: 3, level: p.level, current: p.current, needed: p.needed, totalXp: xp }),
);
await writeFile(
  path.join(out, "rank-arabic.png"),
  await renderRankCard({ displayName: "محمد", username: "mohammed.dev", avatar: null, rank: 128, level: 0, current: 40, needed: 100, totalXp: 40, accent: "#5865F2" }),
);
console.log("Cards written to", out);
