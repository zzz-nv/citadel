"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Room } from "livekit-client";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  isSetupComplete,
  isSetupVerified,
  markSetupVerified,
  readStoredConfig,
  setRepairMode,
  clearSetupVerified,
} from "@/lib/config";
import { LinkChip, PrimaryButton, SecondaryButton } from "@/components/setup/ui";

// 1x1 transparent PNG, used once to prove uploads work.
const TEST_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type Test = {
  state: "idle" | "busy" | "ok" | "fail";
  message: string;
};

export default function SetupCheck() {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [voice, setVoice] = useState<Test>({ state: "idle", message: "" });
  const [image, setImage] = useState<Test>({ state: "idle", message: "" });
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const clientRef = useRef<typeof supabase | null>(null);
  const urlRef = useRef("");
  const startedRef = useRef(false);

  useEffect(() => {
    setMounted(true);

    const config = readStoredConfig();
    if (!config || !isSetupComplete()) {
      router.replace("/setup");
      return;
    }

    // Reuse the app's single client: a second one would fight over the same
    // session storage key.
    const client = supabase;
    if (!client) {
      router.replace("/setup");
      return;
    }

    clientRef.current = client;
    urlRef.current = config.supabaseUrl;

    client.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.replace("/login");
        return;
      }
      if (isSetupVerified()) {
        router.replace("/");
        return;
      }
      if (!startedRef.current) {
        startedRef.current = true;
        void runTests();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function runTests() {
    const client = clientRef.current;
    if (!client) return;

    setBusy(true);
    setDone(false);

    let voiceOk = false;
    setVoice({ state: "busy", message: "" });
    try {
      const { data, error } = await client.functions.invoke("livekit-token", {
        // Must be a real channel: livekit-token refuses rooms that do not exist.
        // setup.sql seeds this one, so a fresh project always has it.
        body: { roomName: "voice-1" },
      });
      if (error) throw error;
      if (!data?.token || !data?.url) {
        throw new Error("The function returned no token or URL. Check the LiveKit secrets.");
      }

      // Minting only proves the secrets exist. Connecting proves they are
      // right, because the LiveKit server verifies the signature.
      const room = new Room();
      try {
        await room.connect(data.url, data.token);
      } finally {
        await room.disconnect().catch(() => {});
      }

      voiceOk = true;
      setVoice({ state: "ok", message: "" });
    } catch (err: any) {
      setVoice({ state: "fail", message: err?.message || "Voice did not connect." });
    }

    let imageOk = false;
    setImage({ state: "busy", message: "" });
    try {
      const signed = await client.functions.invoke("storage-sign", {
        body: {
          action: "upload",
          bucket: "chat-attachments",
          contentType: "image/png",
        },
      });
      if (signed.error) throw signed.error;
      if (!signed.data?.path || !signed.data?.token) {
        throw new Error(signed.data?.error || "The function returned no upload slot.");
      }

      const bytes = Uint8Array.from(atob(TEST_PNG), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes], { type: "image/png" });

      const { error: uploadError } = await client.storage
        .from("chat-attachments")
        .uploadToSignedUrl(signed.data.path, signed.data.token, blob, {
          contentType: "image/png",
        });
      if (uploadError) throw uploadError;

      const removed = await client.functions.invoke("storage-sign", {
        body: {
          action: "delete",
          bucket: "chat-attachments",
          paths: [signed.data.path],
        },
      });
      if (removed.error) throw removed.error;

      imageOk = true;
      setImage({ state: "ok", message: "" });
    } catch (err: any) {
      setImage({ state: "fail", message: err?.message || "Image upload failed." });
    }

    if (voiceOk && imageOk && urlRef.current) {
      markSetupVerified(urlRef.current);
      setDone(true);
    }

    setBusy(false);
  }

  if (!mounted) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    );
  }

  const ref = urlRef.current.replace("https://", "").split(".")[0];
  const functionsUrl = `https://supabase.com/dashboard/project/${ref}/functions`;

  if (done) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-app p-12 text-main">
        <div className="w-full max-w-2xl">
          <ShieldCheck className="mb-6 h-12 w-12 text-green-400" />
          <h1 className="mb-3 text-4xl font-semibold">Everything checks out</h1>
          <p className="mb-10 text-lg leading-relaxed text-muted">
            Voice and image upload both work. Your citadel is ready.
          </p>
          <PrimaryButton onClick={() => window.location.replace("/")}>
            Open citadel
          </PrimaryButton>
        </div>
      </div>
    );
  }

  const failed = voice.state === "fail" || image.state === "fail";

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-app p-12 text-main">
      <div className="w-full max-w-2xl">
        <h1 className="mb-3 text-4xl font-semibold">
          {failed ? "One check did not pass" : "Checking your citadel"}
        </h1>
        <p className="mb-10 text-lg leading-relaxed text-muted">
          {failed
            ? "Voice or image upload is not working yet. Text chat would still work, but citadel stays closed until this passes."
            : "Two quick checks before the app opens. This takes a few seconds."}
        </p>

        <div className="mb-10 rounded-xl border border-subtle bg-input px-6">
          <Row label="Voice" test={voice} />
          <Row label="Image upload" test={image} />
        </div>

        {failed && (
          <>
            <p className="mb-8 text-base leading-relaxed text-muted">
              The usual cause is a wrong or missing LiveKit secret. Fix it in{" "}
              <LinkChip href={functionsUrl}>Supabase → Edge Functions → Secrets</LinkChip>
              , then press Try again. If the problem is the database or the
              functions themselves, Back to setup re-runs those steps.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <PrimaryButton onClick={() => void runTests()} busy={busy}>
                Try again
              </PrimaryButton>

              <SecondaryButton
                onClick={() => {
                  clearSetupVerified();
                  setRepairMode(true);
                  window.location.replace("/setup");
                }}
              >
                Back to setup
              </SecondaryButton>
            </div>

            <p className="mt-8 text-sm leading-relaxed text-muted">
              Back to setup needs your Supabase access token again. Nothing is
              deleted; the same project is repaired.
            </p>
          </>
        )}

        {!failed && busy && (
          <p className="text-sm text-muted">
            Keep this window open. If you close it, the check runs again next
            time you open citadel.
          </p>
        )}
      </div>
    </div>
  );
}

function Row({ label, test }: { label: string; test: Test }) {
  return (
    <div className="flex items-start justify-between gap-6 border-b border-subtle py-5 last:border-b-0">
      <span className="text-lg text-main">{label}</span>
      <span className="text-right">
        <span className="inline-flex items-center gap-2 text-base">
          {test.state === "busy" && <Loader2 className="h-4 w-4 animate-spin text-accent" />}
          {test.state === "ok" && <Check className="h-4 w-4 text-green-400" />}
          {test.state === "fail" && <X className="h-4 w-4 text-red-400" />}
          <span
            className={
              test.state === "ok"
                ? "text-green-400"
                : test.state === "fail"
                  ? "text-red-400"
                  : test.state === "busy"
                    ? "text-accent"
                    : "text-muted"
            }
          >
            {test.state === "ok"
              ? "passed"
              : test.state === "fail"
                ? "failed"
                : test.state === "busy"
                  ? "checking…"
                  : "waiting"}
          </span>
        </span>
        {test.message && (
          <span className="mt-1 block max-w-md text-sm text-red-400">{test.message}</span>
        )}
      </span>
    </div>
  );
}
