"use client";

import { useFormStatus } from "react-dom";

export function SubmitButton({ children = "Save changes", variant = "primary" }: { children?: React.ReactNode; variant?: "primary" | "danger" | "ghost" }) {
  const { pending } = useFormStatus();
  const cls = variant === "danger" ? "btn-danger" : variant === "ghost" ? "btn-ghost" : "btn-primary";
  return (
    <button type="submit" className={cls} disabled={pending} aria-busy={pending}>
      {pending ? "Saving…" : children}
    </button>
  );
}
