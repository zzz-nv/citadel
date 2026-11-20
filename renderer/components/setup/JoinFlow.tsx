"use client";

import { useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, Loader2 } from "lucide-react";
import { saveConfig, markSetupComplete } from "@/lib/config";
import { decodeInvite, type Invite } from "@/lib/invite";
import { AccountForm, CopyButton, PrimaryButton, inputClass } from "@/components/setup/ui";

export function JoinFlow({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<"code" | "account">("code");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [client, setClient] = useState<SupabaseClient | null>(null);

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

      saveConfig({ supabaseUrl: parsed.supabaseUrl, supabaseKey: parsed.supabaseKey });
      setClient(createClient(parsed.supabaseUrl, parsed.supabaseKey));
      setInvite(parsed);
      setStep("account");
    } catch (err: any) {
      setError(err?.message || "Could not reach that Citadel.");
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (!invite) return;
    markSetupComplete(invite.supabaseUrl);
    // Full reload so the app builds its client from the just-saved settings.
    window.location.replace("/");
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-app p-10 text-main">
      <div className="w-full max-w-2xl">
        <button
          onClick={() => (step === "code" ? onBack() : setStep("code"))}
          className="mb-10 inline-flex items-center gap-2 text-sm text-muted transition-colors hover:text-main"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>

        <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">
          Join a Citadel · step {step === "code" ? 1 : 2} of 2
        </p>

        {step === "code" ? (
          <>
            <h1 className="mb-3 text-3xl font-semibold">Paste your invite code</h1>
            <p className="mb-8 text-base leading-relaxed text-muted">
              It looks like a long line of letters and numbers. It contains the
              address of your friend&apos;s Citadel and its public key.
            </p>

            {error && (
              <div className="mb-6 rounded-xl border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                {error}
              </div>
            )}

            <textarea
              value={code}
              onChange={(event) => setCode(event.target.value)}
              rows={4}
              spellCheck={false}
              placeholder="eyJ2IjoxLCJ1cmwiOiJodHRwczovL..."
              className={`${inputClass} resize-none font-mono text-sm`}
            />

            <div className="mt-6 flex items-center gap-3">
              <PrimaryButton onClick={join} busy={busy} disabled={!code.trim()}>
                Connect
              </PrimaryButton>
              {code.trim() && <CopyButton value={code.trim()} label="Copy code" />}
            </div>
          </>
        ) : (
          <>
            <h1 className="mb-3 text-3xl font-semibold">Create your account</h1>
            <p className="mb-8 text-base leading-relaxed text-muted">
              You are joining{" "}
              <span className="text-main">{invite?.supabaseUrl.replace("https://", "")}</span>.
              Pick a username and password for this Citadel.
            </p>

            {client && (
              <AccountForm
                client={client}
                onSuccess={finish}
              />
            )}

            {!client && <Loader2 className="h-6 w-6 animate-spin text-accent" />}
          </>
        )}
      </div>
    </div>
  );
}
