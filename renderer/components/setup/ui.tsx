"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";

export const inputClass =
  "w-full rounded-lg border border-subtle bg-input px-4 py-3.5 text-base text-main outline-none transition-colors focus:border-accent";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // app:// is not always treated as a secure context; fall back.
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    return true;
  } catch {
    return false;
  }
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  busy,
  full,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  full?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className={`flex items-center justify-center gap-2 rounded-xl bg-accent px-7 py-4 text-base font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${
        full ? "w-full" : ""
      }`}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  busy,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className="flex items-center justify-center gap-2 rounded-xl border border-subtle px-5 py-3 text-sm font-medium text-muted transition-colors hover:border-muted hover:text-main disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="mb-4 block">
      <span className="mb-2 block text-base font-semibold text-main">{label}</span>
      {children}
      {hint && <span className="mt-2 block text-sm text-muted">{hint}</span>}
    </label>
  );
}

/** Amber: the one colour for "this matters, read it". */
export function Note({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-base leading-relaxed text-amber-200 ${className}`}
    >
      {children}
    </div>
  );
}

/** Amber button, for the important-but-optional action. */
export function NoteButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="mt-5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-5 py-3 text-sm font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function CopyButton({
  value,
  label = "Copy",
  compact,
}: {
  value: string;
  label?: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(value)) setCopied(true);
      }}
      className={`inline-flex items-center gap-2 rounded-lg border border-subtle bg-input font-medium text-main transition-colors hover:border-accent ${
        compact ? "px-3 py-1.5 text-xs" : "px-4 py-2.5 text-sm"
      }`}
    >
      {copied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4" />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function LinkChip({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        // Primary path: ask the main process to hand this to the system browser.
        // The href remains so right-click sees a real link.
        event.preventDefault();
        window.ipc?.invoke?.("open-external", href);
      }}
      className="text-blue-400 underline underline-offset-2 transition-colors hover:text-blue-300"
    >
      {children}
    </a>
  );
}

/** Back / Close: colour changes on hover, hit area grows invisibly. */
export function TextButton({
  children,
  onClick,
  disabled,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-2 rounded-lg px-4 py-3 text-base text-muted transition-colors hover:text-main disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

/** The numbered instructions for a step. Normal colours: this is the main thing. */
export function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="mb-6 space-y-2.5 text-base leading-relaxed text-main">
      {items.map((item, index) => (
        <li key={index} className="flex gap-3">
          <span className="w-4 flex-shrink-0 text-muted">{index + 1}.</span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** A URL on its own line, with a visible copy button. */
export function LinkRow({ href, label }: { href: string; label: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <LinkChip href={href}>{label}</LinkChip>
      <CopyButton value={href} compact label="Copy link" />
    </span>
  );
}

