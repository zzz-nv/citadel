"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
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
    <label className="mb-5 block">
      <span className="mb-2 block text-sm font-semibold text-main">{label}</span>
      {children}
      {hint && <span className="mt-2 block text-sm text-muted">{hint}</span>}
    </label>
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
    <button
      type="button"
      onClick={() => {
        window.ipc?.invoke?.("open-external", href);
      }}
      className="text-accent underline underline-offset-2 transition-opacity hover:opacity-80"
    >
      {children}
    </button>
  );
}

/**
 * Username + password, shared by the host flow and the join flow.
 * The confirm field exists because a mistyped password still produces a valid
 * session — you would only find out the day you log out.
 */
export function AccountForm({
  client,
  onSuccess,
}: {
  client: SupabaseClient;
  onSuccess: () => void;
}) {
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  const submit = async () => {
    setError("");

    const name = username.trim();
    if (!name) {
      setError("Pick a username.");
      return;
    }
    if (password.length < 6) {
      setError("Use a password of at least 6 characters.");
      return;
    }
    if (mode === "signup" && password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }

    setWorking(true);
    try {
      const email = `${name.toLowerCase().replace(/\s+/g, "")}@example.com`;

      if (mode === "signup") {
        const { error: signUpError } = await client.auth.signUp({
          email,
          password,
          options: { data: { username: name } },
        });
        if (signUpError) throw signUpError;
      } else {
        const { error: signInError } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw signInError;
      }

      const {
        data: { session },
      } = await client.auth.getSession();

      if (!session) {
        throw new Error(
          "No session came back. Email confirmation is probably still on for this project."
        );
      }

      onSuccess();
    } catch (err: any) {
      setError(err?.message || "Could not sign you in.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <div>
      {error && (
        <div className="mb-6 rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <Field label="Username">
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className={inputClass}
          placeholder="your name"
          autoComplete="off"
        />
      </Field>

      <Field label="Password">
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
          autoComplete="new-password"
        />
      </Field>

      {mode === "signup" && (
        <Field label="Password again" hint="So a typo can't lock you out later.">
          <input
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className={inputClass}
            autoComplete="new-password"
          />
        </Field>
      )}

      <PrimaryButton onClick={submit} busy={working}>
        {mode === "signup" ? "Create my account" : "Sign in"}
      </PrimaryButton>

      <button
        onClick={() => {
          setMode(mode === "signup" ? "signin" : "signup");
          setError("");
        }}
        className="mt-5 block text-sm text-muted hover:text-main"
      >
        {mode === "signup" ? "I already have an account" : "Create a new account"}
      </button>
    </div>
  );
}
