import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GlobalFonts, createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { brand } from "./brand";

// ── Fonts ─────────────────────────────────────────────────────────────

const here = path.dirname(fileURLToPath(import.meta.url));
/** assets/fonts, found from src/lib (dev, tsx) or dist (built bundle). */
const FONT_DIR =
  process.env.ARABYTE_FONT_DIR ??
  [path.resolve(here, "../../assets/fonts"), path.resolve(here, "assets/fonts"), path.resolve(here, "../assets/fonts")].find((dir) =>
    existsSync(path.join(dir, "SpaceGrotesk-Bold.ttf")),
  ) ??
  path.resolve(here, "../../assets/fonts");

let fontsReady = false;
function ensureFonts(): void {
  if (fontsReady) return;
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "SpaceGrotesk-Bold.ttf"), "AB Grotesk");
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "JetBrainsMono-Bold.ttf"), "AB Mono");
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "JetBrainsMono-Medium.ttf"), "AB Mono Medium");
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "NotoKufiArabic-Bold.ttf"), "AB Kufi");
  fontsReady = true;
}

/** Latin first, Arabic as the fallback, so names in either script render. */
const DISPLAY = "'AB Grotesk', 'AB Kufi'";
const MONO = "'AB Mono', 'AB Kufi'";
const MONO_MEDIUM = "'AB Mono Medium', 'AB Kufi'";

// ── Helpers ───────────────────────────────────────────────────────────

async function toImage(avatar: Buffer | null | undefined): Promise<Image | null> {
  if (!avatar) return null;
  try {
    return await loadImage(avatar);
  } catch {
    return null;
  }
}

export async function fetchAvatar(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

function drawBackground(ctx: SKRSContext2D, w: number, h: number, accent: string): void {
  ctx.fillStyle = brand.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = brand.grid;
  for (let x = 15; x < w; x += 30) {
    for (let y = 15; y < h; y += 30) {
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = accent;
  ctx.fillRect(0, h - 8, w, 8);
}

function drawAvatar(ctx: SKRSContext2D, img: Image | null, name: string, cx: number, cy: number, r: number, accent: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 7, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  ctx.fillStyle = brand.bg;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (img) {
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = brand.panel;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = brand.text;
    ctx.font = `${Math.round(r * 0.9)}px ${DISPLAY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText([...name.trim()][0]?.toUpperCase() ?? "?", cx, cy + r * 0.05);
  }
  ctx.restore();
}

/** Shrinks the font until `text` fits `maxWidth`, then cuts it with an ellipsis if it still does not. */
function fitText(ctx: SKRSContext2D, text: string, maxWidth: number, size: number, minSize: number, family: string): string {
  let s = size;
  ctx.font = `${s}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && s > minSize) {
    s -= 2;
    ctx.font = `${s}px ${family}`;
  }
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(chars.join("") + "…").width > maxWidth) chars.pop();
  return chars.join("") + "…";
}

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

// ── Welcome card ──────────────────────────────────────────────────────

export interface WelcomeCardInput {
  displayName: string;
  serverName: string;
  memberCount: number;
  avatar?: Buffer | null;
  accent?: string;
  /** "welcome" or "goodbye" */
  kind?: "welcome" | "goodbye";
}

export async function renderWelcomeCard(input: WelcomeCardInput): Promise<Buffer> {
  ensureFonts();
  const W = 1100;
  const H = 400;
  const accent = input.accent ?? brand.accent;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  drawBackground(ctx, W, H, accent);

  const img = await toImage(input.avatar);
  drawAvatar(ctx, img, input.displayName, 210, 196, 118, accent);

  const x = 390;
  const maxW = W - x - 70;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const goodbye = input.kind === "goodbye";

  ctx.font = `24px ${MONO_MEDIUM}`;
  ctx.fillStyle = brand.muted;
  const prompt = "~/arabyte $ ";
  ctx.fillText(prompt, x, 100);
  const pw = ctx.measureText(prompt).width;
  ctx.fillStyle = accent;
  ctx.fillText(goodbye ? "./goodbye.sh" : "./welcome.sh", x + pw, 100);

  // Arabic names reach well below the baseline, so the next line keeps a wide gap.
  ctx.fillStyle = brand.text;
  const name = fitText(ctx, input.displayName, maxW, 72, 40, DISPLAY);
  ctx.fillText(name, x, 190);

  ctx.fillStyle = "#C9CDD4";
  const server = fitText(ctx, `${goodbye ? "left" : "joined"} ${input.serverName}`, maxW, 34, 22, DISPLAY);
  ctx.fillText(server, x, 266);

  ctx.font = `26px ${MONO}`;
  ctx.fillStyle = accent;
  const count = input.memberCount.toLocaleString("en");
  ctx.fillText(goodbye ? `${count} members now` : `member #${count}`, x, 328);

  return canvas.toBuffer("image/png");
}

// ── Rank card ─────────────────────────────────────────────────────────

export interface RankCardInput {
  displayName: string;
  username?: string;
  avatar?: Buffer | null;
  rank: number;
  level: number;
  current: number;
  needed: number;
  totalXp: number;
  accent?: string;
}

export async function renderRankCard(input: RankCardInput): Promise<Buffer> {
  ensureFonts();
  const W = 1000;
  const H = 300;
  const accent = input.accent ?? brand.accent;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  drawBackground(ctx, W, H, accent);

  const img = await toImage(input.avatar);
  drawAvatar(ctx, img, input.displayName, 150, 146, 92, accent);

  const x = 290;
  const right = W - 60;
  ctx.textBaseline = "alphabetic";

  // Rank and level, right-aligned
  ctx.textAlign = "right";
  ctx.font = `56px ${DISPLAY}`;
  ctx.fillStyle = accent;
  const levelText = String(input.level);
  ctx.fillText(levelText, right, 98);
  const lw = ctx.measureText(levelText).width;
  ctx.font = `22px ${MONO}`;
  ctx.fillStyle = brand.muted;
  ctx.fillText("LVL", right - lw - 12, 98);
  const lvlLabelW = ctx.measureText("LVL").width;
  ctx.font = `56px ${DISPLAY}`;
  ctx.fillStyle = brand.text;
  const rankText = `#${input.rank}`;
  const rankRight = right - lw - 12 - lvlLabelW - 34;
  ctx.fillText(rankText, rankRight, 98);
  const rw = ctx.measureText(rankText).width;
  ctx.font = `22px ${MONO}`;
  ctx.fillStyle = brand.muted;
  ctx.fillText("RANK", rankRight - rw - 12, 98);
  const statsLeft = rankRight - rw - 12 - ctx.measureText("RANK").width;

  // Name
  ctx.textAlign = "left";
  ctx.fillStyle = brand.text;
  const name = fitText(ctx, input.displayName, Math.max(160, statsLeft - x - 30), 50, 28, DISPLAY);
  ctx.fillText(name, x, 98);
  if (input.username && input.username !== input.displayName) {
    ctx.fillStyle = brand.muted;
    const handle = fitText(ctx, `@${input.username}`, Math.max(160, statsLeft - x - 30), 22, 16, MONO_MEDIUM);
    ctx.fillText(handle, x, 132);
  }

  // XP numbers
  ctx.font = `22px ${MONO_MEDIUM}`;
  ctx.fillStyle = brand.muted;
  ctx.fillText(`total ${compact.format(input.totalXp)} xp`, x, 196);
  ctx.textAlign = "right";
  ctx.fillStyle = brand.text;
  ctx.fillText(`${compact.format(input.current)} / ${compact.format(input.needed)} XP`, right, 196);

  // Progress bar
  const barY = 214;
  const barH = 30;
  const barW = right - x;
  roundRect(ctx, x, barY, barW, barH, barH / 2);
  ctx.fillStyle = brand.track;
  ctx.fill();
  const ratio = Math.max(0, Math.min(1, input.needed > 0 ? input.current / input.needed : 0));
  if (ratio > 0) {
    roundRect(ctx, x, barY, Math.max(barH, barW * ratio), barH, barH / 2);
    ctx.fillStyle = accent;
    ctx.fill();
  }

  return canvas.toBuffer("image/png");
}
