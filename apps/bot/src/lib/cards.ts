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

export interface RankStats {
  rank: number;
  level: number;
  current: number;
  needed: number;
  totalXp: number;
}

export interface RankCardInput {
  displayName: string;
  username?: string;
  avatar?: Buffer | null;
  chat: RankStats;
  voice: RankStats;
  accent?: string;
}

/** One level row: label, level and rank on the left, XP on the right, then the bar. */
function drawLevelRow(
  ctx: SKRSContext2D,
  label: string,
  stats: RankStats,
  x: number,
  right: number,
  top: number,
  color: string,
): void {
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `20px ${MONO}`;
  ctx.fillStyle = brand.muted;
  ctx.fillText(label, x, top + 30);
  let cursor = x + ctx.measureText(label).width + 18;
  ctx.font = `34px ${DISPLAY}`;
  ctx.fillStyle = color;
  const lvl = `LVL ${stats.level}`;
  ctx.fillText(lvl, cursor, top + 32);
  cursor += ctx.measureText(lvl).width + 16;
  ctx.font = `24px ${MONO_MEDIUM}`;
  ctx.fillStyle = brand.text;
  ctx.fillText(`#${stats.rank}`, cursor, top + 31);

  ctx.textAlign = "right";
  ctx.font = `20px ${MONO_MEDIUM}`;
  ctx.fillStyle = brand.text;
  const xpText = `${compact.format(stats.current)} / ${compact.format(stats.needed)} XP`;
  ctx.fillText(xpText, right, top + 30);
  ctx.fillStyle = brand.muted;
  ctx.fillText(`total ${compact.format(stats.totalXp)} · `, right - ctx.measureText(xpText).width, top + 30);

  const barY = top + 44;
  const barH = 22;
  const barW = right - x;
  roundRect(ctx, x, barY, barW, barH, barH / 2);
  ctx.fillStyle = brand.track;
  ctx.fill();
  const ratio = Math.max(0, Math.min(1, stats.needed > 0 ? stats.current / stats.needed : 0));
  if (ratio > 0) {
    roundRect(ctx, x, barY, Math.max(barH, barW * ratio), barH, barH / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

export async function renderRankCard(input: RankCardInput): Promise<Buffer> {
  ensureFonts();
  const W = 1000;
  const H = 340;
  const accent = input.accent ?? brand.accent;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  drawBackground(ctx, W, H, accent);

  const img = await toImage(input.avatar);
  drawAvatar(ctx, img, input.displayName, 150, H / 2, 92, accent);

  const x = 290;
  const right = W - 60;

  // Name
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = brand.text;
  const name = fitText(ctx, input.displayName, right - x, 46, 26, DISPLAY);
  ctx.fillText(name, x, 76);
  if (input.username && input.username !== input.displayName) {
    ctx.fillStyle = brand.muted;
    const handle = fitText(ctx, `@${input.username}`, right - x, 20, 14, MONO_MEDIUM);
    ctx.fillText(handle, x, 106);
  }

  drawLevelRow(ctx, "CHAT", input.chat, x, right, 128, accent);
  drawLevelRow(ctx, "VOICE", input.voice, x, right, 222, brand.voice);

  return canvas.toBuffer("image/png");
}
