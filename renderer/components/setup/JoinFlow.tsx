"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import {
  saveConfig,
  markSetupComplete,
  markSetupVerified,
} from "@/lib/config";
import { decodeInvite } from "@/lib/invite";
import { CopyButton, PrimaryButton, inputClass } from "@/components/setup/ui";

export function JoinFlow({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const join = async () => {
    setError("");

    const parsed = decodeInvite(code);
    if (!parsed) {
      setError(
        "That code does not look right. Copy the whole thing again from the host's Settings → Invite a friend."
      );
      return;
    }

    setBusy(true);
    try {
      const health = await fetch(`${parsed.supabaseUrl}/auth/v1/health`, {
        method: "GET",
        cache: "no-store",
        headers: { apikey: parsed.supabaseKey },
      }).catch(() => null);

      if (!health || !health.ok) {
        throw new Error("That Citadel is not answering. Check the code and your connection.");
      }

      saveConfig({
        supabaseUrl: parsed.supabaseUrl,
        supabaseKey: parsed.supabaseKey,
      });

      // The host already passed the voice and upload checks, so this device is
      // verified from the moment it joins.
      markSetupComplete(parsed.supabaseUrl);
      markSetupVerified(parsed.supabaseUrl);

      // Full reload so the app builds its client from the settings just saved.
      window.location.replace("/login");
    } catch (err: any) {
      setError(err?.message || "Could not reach that Citadel.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-app p-12 text-main">
      <div className="w-full max-w-2xl">
        <button
          onClick={onBack}
          className="mb-12 inline-flex items-center gap-2 text-sm text-muted transition-colors hover:text-main"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        <h1 className="mb-4 text-4xl font-semibold">Paste your invite code</h1>
        <p className="mb-10 text-lg leading-relaxed text-muted">
          It looks like a long line of letters and numbers. It contains the
          address of your friend&apos;s Citadel and its public key — nothing else.
        </p>

        {error && (
          <div className="mb-8 rounded-xl border border-red-500/50 bg-red-500/10 px-5 py-4 text-base text-red-400">
            {error}
          </div>
        )}

        <textarea
          value={code}
          onChange={(event) => setCode(event.target.value)}
          rows={5}
          spellCheck={false}
          placeholder="eyJ2IjoxLCJ1cmwiOiJodHRwczovL..."
          className={`${inputClass} resize-none font-mono text-sm leading-relaxed`}
        />

        <div className="mt-8 flex items-center gap-4">
          <PrimaryButton onClick={join} busy={busy} disabled={!code.trim()}>
            Join this Citadel
          </PrimaryButton>
          {code.trim() && <CopyButton value={code.trim()} label="Copy code" />}
        </div>

        <p className="mt-10 text-sm leading-relaxed text-muted">
          You will sign in on the next screen. If it is a new account, it is
          created on your friend&apos;s Citadel.
        </p>
      </div>
    </div>
  );
}
