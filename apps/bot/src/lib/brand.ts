/** Arabyte brand colors, shared by embeds and image cards. */
export const brand = {
  bg: "#0F1115",
  panel: "#181B22",
  grid: "#1B1F27",
  text: "#F4F4EF",
  muted: "#8D95A3",
  track: "#2A2F3A",
  accent: "#2EE6A8",
  /** Voice levels, next to the accent used for chat levels. */
  voice: "#8B7CF6",
  danger: "#EF4444",
  warn: "#F59E0B",
} as const;

export function hexToInt(hex: string): number {
  return Number.parseInt(hex.replace("#", ""), 16);
}

export const colors = {
  accent: hexToInt(brand.accent),
  voice: hexToInt(brand.voice),
  danger: hexToInt(brand.danger),
  warn: hexToInt(brand.warn),
  muted: hexToInt(brand.muted),
} as const;
