import type { ReactNode } from "react";

export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      {description ? <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p> : null}
    </header>
  );
}

export function Card({ title, description, children, aside }: { title?: string; description?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
      {title ? (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
          </div>
          {aside}
        </div>
      ) : null}
      <div className="space-y-5">{children}</div>
    </section>
  );
}

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

/** An on/off switch. Unchecked boxes aren't sent with a form, so read it with `formData.get(name) === "on"`. */
export function Toggle({ name, label, description, defaultChecked }: { name: string; label: string; description?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-muted">{description}</span> : null}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
        <span className="h-6 w-11 rounded-full border border-line bg-bg transition peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40" />
        <span className="absolute left-1 top-1 h-4 w-4 rounded-full bg-muted transition peer-checked:translate-x-5 peer-checked:bg-accent-ink" />
      </span>
    </label>
  );
}

type ChannelOption = { id: string; name: string; category: string | null; type?: number };

function groupByCategory<T extends { category: string | null }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category ?? "No category";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups];
}

export function ChannelSelect({
  id,
  name,
  channels,
  defaultValue,
  noneLabel = "None",
}: {
  id?: string;
  name: string;
  channels: ChannelOption[];
  defaultValue?: string | null;
  noneLabel?: string;
}) {
  return (
    <select id={id ?? name} name={name} defaultValue={defaultValue ?? ""} className="input">
      <option value="">{noneLabel}</option>
      {groupByCategory(channels).map(([category, list]) => (
        <optgroup key={category} label={category}>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.type === 2 ? "🔊 " : "# "}
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function RoleSelect({
  id,
  name,
  roles,
  required,
  defaultValue,
  noneLabel,
}: {
  id?: string;
  name: string;
  roles: { id: string; name: string }[];
  required?: boolean;
  defaultValue?: string | null;
  /** When set, the first option means "no role" and can be picked. */
  noneLabel?: string;
}) {
  return (
    <select id={id ?? name} name={name} required={required} defaultValue={defaultValue ?? ""} className="input">
      <option value="" disabled={!noneLabel}>
        {noneLabel ?? "Pick a role"}
      </option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          @{r.name}
        </option>
      ))}
    </select>
  );
}

/** A scrollable list of checkboxes; read it with `formData.getAll(name)`. */
export function CheckList({
  name,
  items,
  defaultValues,
  empty,
}: {
  name: string;
  items: { id: string; label: string; sub?: string | null; color?: string | null }[];
  defaultValues: string[];
  empty: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const selected = new Set(defaultValues);
  return (
    <div className="max-h-64 overflow-y-auto rounded-lg border border-line bg-bg p-1">
      {items.map((item) => (
        <label key={item.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm hover:bg-panel-2">
          <input type="checkbox" name={name} value={item.id} defaultChecked={selected.has(item.id)} className="h-4 w-4 accent-[#2EE6A8]" />
          {item.color !== undefined ? (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color ?? "#9AA2B0" }} aria-hidden />
          ) : null}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.sub ? <span className="shrink-0 text-xs text-muted">{item.sub}</span> : null}
        </label>
      ))}
    </div>
  );
}

const SAVED_MESSAGES: Record<string, string> = {
  panel: "Saved. The bot posts or updates the panel within about 10 seconds.",
  giveaway: "Giveaway saved. The bot posts it within about 10 seconds.",
  ending: "The giveaway will end and the winners will be announced within about 10 seconds.",
  cancelled: "Giveaway cancelled. The bot updates its message within about 10 seconds.",
  deleted: "Deleted.",
};

export function Flash({ saved, error }: { saved?: string; error?: string }) {
  if (error) {
    return (
      <div role="alert" className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
        {error}
      </div>
    );
  }
  if (saved) {
    return (
      <div role="status" className="mb-6 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-accent">
        {SAVED_MESSAGES[saved] ?? "Saved. The bot picks up changes within 30 seconds."}
      </div>
    );
  }
  return null;
}

export function Badge({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        on ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-accent" : "bg-muted"}`} aria-hidden />
      {children}
    </span>
  );
}

/** A plain dropdown for a fixed list of choices. */
export function Select({
  id,
  name,
  options,
  defaultValue,
}: {
  id?: string;
  name: string;
  options: readonly (readonly [value: string, label: string])[];
  defaultValue?: string;
}) {
  return (
    <select id={id ?? name} name={name} defaultValue={defaultValue} className="input">
      {options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function NumberInput({ name, defaultValue, min, max, step }: { name: string; defaultValue: number; min: number; max: number; step?: number }) {
  return <input id={name} name={name} type="number" inputMode="numeric" defaultValue={defaultValue} min={min} max={max} step={step ?? 1} required className="input" />;
}
