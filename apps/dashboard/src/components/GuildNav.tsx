"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const ITEMS = [
  { href: "", label: "Overview" },
  { href: "/welcome", label: "Welcome & farewell" },
  { href: "/leveling", label: "Levels" },
  { href: "/moderation", label: "Moderation & logs" },
  { href: "/protection", label: "Protection" },
  { href: "/tickets", label: "Tickets" },
  { href: "/giveaways", label: "Giveaways" },
  { href: "/reaction-roles", label: "Reaction roles" },
];

export function GuildNav({ guildId }: { guildId: string }) {
  const pathname = usePathname();
  const base = `/dashboard/${guildId}`;
  const nav = useRef<HTMLElement>(null);
  // On phones the menu scrolls sideways; bring the current page's tab into view.
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = nav.current;
    if (el && box && box.scrollWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - 16;
  }, [pathname]);
  return (
    <nav ref={nav} aria-label="Server settings" className="flex gap-1 overflow-x-auto lg:flex-col">
      {ITEMS.map((item) => {
        const href = base + item.href;
        const active = item.href === "" ? pathname === base : pathname.startsWith(href);
        return (
          <Link
            key={item.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              active ? "bg-accent/15 text-accent" : "text-muted hover:bg-panel hover:text-ink"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
