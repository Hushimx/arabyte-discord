/**
 * Leveling math. Uses the curve most Discord servers already know:
 * going from level n to n + 1 costs 5n² + 50n + 100 XP.
 * `xp` everywhere is the member's TOTAL xp.
 */

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level: number): number {
  return 5 * level * level + 50 * level + 100;
}

/** Total XP needed to reach `level` from zero. */
export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let n = 0; n < level; n++) total += xpToNext(n);
  return total;
}

/** The level a member is at with `xp` total XP. */
export function levelFromXp(xp: number): number {
  let level = 0;
  let remaining = xp;
  while (remaining >= xpToNext(level)) {
    remaining -= xpToNext(level);
    level++;
  }
  return level;
}

export interface LevelProgress {
  level: number;
  /** XP earned inside the current level. */
  current: number;
  /** XP the current level needs in total. */
  needed: number;
  /** 0..1 */
  ratio: number;
}

export function progressFor(xp: number): LevelProgress {
  const level = levelFromXp(xp);
  const current = xp - totalXpForLevel(level);
  const needed = xpToNext(level);
  return { level, current, needed, ratio: needed === 0 ? 0 : current / needed };
}

/** Random XP for one counted message, before the server's multiplier. */
export function messageXp(random: () => number = Math.random): number {
  return 15 + Math.floor(random() * 11); // 15..25
}

/** XP for each full minute in voice. */
export const VOICE_XP_PER_MINUTE = 10;

/** A member earns message XP at most once per this many milliseconds. */
export const MESSAGE_XP_COOLDOWN_MS = 60_000;
