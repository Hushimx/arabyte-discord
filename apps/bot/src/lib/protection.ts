/**
 * In-memory counters for raid and anti-nuke protection. They are pure (time is passed in) so they can be unit tested.
 */

/** Counts events per key inside a sliding time window, keeping a label for each event. */
export class SlidingWindow<T = string> {
  private readonly events = new Map<string, { at: number; value: T }[]>();

  /** Records an event and returns every event for the key still inside the window. */
  add(key: string, value: T, now: number, windowMs: number): T[] {
    const list = (this.events.get(key) ?? []).filter((e) => now - e.at < windowMs);
    list.push({ at: now, value });
    this.events.set(key, list);
    return list.map((e) => e.value);
  }

  clear(key: string): void {
    this.events.delete(key);
  }

  /** Drops keys with no events in the window, so the map doesn't grow forever. */
  sweep(now: number, windowMs: number): void {
    for (const [key, list] of this.events) {
      if (list.every((e) => now - e.at >= windowMs)) this.events.delete(key);
    }
  }
}

/** Which servers are in raid mode, and until when. */
export class RaidModes {
  private readonly until = new Map<string, number>();

  start(guildId: string, untilMs: number): void {
    this.until.set(guildId, Math.max(untilMs, this.until.get(guildId) ?? 0));
  }

  stop(guildId: string): boolean {
    return this.until.delete(guildId);
  }

  /** The end time if raid mode is on right now, otherwise null. */
  active(guildId: string, now: number): number | null {
    const end = this.until.get(guildId);
    if (end === undefined) return null;
    if (end <= now) {
      this.until.delete(guildId);
      return null;
    }
    return end;
  }
}

export type NukeKind = "ban" | "kick" | "channel delete" | "role delete";

/** Turns ["ban", "ban", "channel delete"] into "2 bans, 1 channel delete". */
export function describeActions(kinds: NukeKind[]): string {
  const counts = new Map<NukeKind, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${n} ${k}${n === 1 ? "" : "s"}`).join(", ");
}

/** How long to time out a too-new account: until it reaches the minimum age, at most Discord's 28-day limit. */
export function accountAgeTimeoutMs(createdAt: number, minDays: number, now: number): number {
  const remaining = createdAt + minDays * 86_400_000 - now;
  return Math.max(60_000, Math.min(remaining, 28 * 86_400_000));
}
