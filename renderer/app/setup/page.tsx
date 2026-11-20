"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Room } from "livekit-client";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  isDevNewInstall,
  isSetupComplete,
  markSetupComplete,
  readStoredConfig,
  saveConfig,
  setDevNewInstall,
} from "@/lib/config";
import {
  hasManagementBridge,
  mgmt,
  type DeployedFunction,
  type MgmtProject,
  type SetupCheck,
} from "@/lib/management";
import {
  LIVEKIT_TOKEN_SOURCE,
  SETUP_SQL,
  STORAGE_SIGN_SOURCE,
} from "@/lib/setup-assets";

const STEPS = [
  { id: 1, title: "Database", hint: "Connect your project" },
  { id: 2, title: "Schema", hint: "Create the tables" },
  { id: 3, title: "Functions", hint: "Deploy the two functions" },
  { id: 4, title: "Voice keys", hint: "Add your LiveKit keys" },
  { id: 5, title: "Sign-ups", hint: "Allow accounts without email" },
  { id: 6, title: "Account", hint: "Create your login" },
  { id: 7, title: "Final test", hint: "Check voice and images" },
];

// 1x1 transparent PNG, used once to prove uploads work.
const TEST_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type StepStatus = "idle" | "busy" | "ok" | "fail";

export default function Setup() {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [finished, setFinished] = useState(false);
  const [devNewInstall, setDevNewInstallState] = useState(false);

  const [token, setToken] = useState("");
  const [projects, setProjects] = useState<MgmtProject[]>([]);
  const [selectedRef, setSelectedRef] = useState("");
  const [projectUrl, setProjectUrl] = useState("");

  const [checks, setChecks] = useState<SetupCheck | null>(null);
  const [functionState, setFunctionState] = useState<Record<string, StepStatus>>({});
  const [remoteFunctions, setRemoteFunctions] = useState<DeployedFunction[]>([]);

  const [livekitUrl, setLivekitUrl] = useState("");
  const [livekitKey, setLivekitKey] = useState("");
  const [livekitSecret, setLivekitSecret] = useState("");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"signup" | "signin">("signup");

  const [voiceState, setVoiceState] = useState<StepStatus>("idle");
  const [voiceError, setVoiceError] = useState("");
  const [imageState, setImageState] = useState<StepStatus>("idle");
  const [imageError, setImageError] = useState("");

  const clientRef = useRef<SupabaseClient | null>(null);

  useEffect(() => {
    setMounted(true);
    setDevNewInstallState(isDevNewInstall());
    if (isSetupComplete()) router.replace("/");
  }, [router]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await action();
    } catch (err: any) {
      setError(err?.message || "Something went wrong. Try that step again.");
    } finally {
      setBusy(false);
    }
  };

  const handleConnect = () =>
    run(async () => {
      const result = await mgmt.connect(token);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setProjects(result.data.projects);
      // The main process keeps the token now; the page does not need a copy.
      setToken("");
      if (result.data.projects.length === 0) {
        setError("This account has no projects yet. Create one on supabase.com first.");
      }
    });

  const handlePickProject = () =>
    run(async () => {
      if (!selectedRef) {
        setError("Pick a project first.");
        return;
      }

      const keys = await mgmt.projectKeys(selectedRef);
      if (!keys.ok) {
        setError(keys.message);
        return;
      }

      const health = await fetch(`${keys.data.url}/auth/v1/health`, {
        method: "GET",
        cache: "no-store",
        headers: { apikey: keys.data.key },
      }).catch(() => null);

      if (!health || !health.ok) {
        setError(
          "The project did not answer. If it was just created, wait a minute and try again."
        );
        return;
      }

      saveConfig({ supabaseUrl: keys.data.url, supabaseKey: keys.data.key });
      clientRef.current = createClient(keys.data.url, keys.data.key);
      setProjectUrl(keys.data.url);
      setStep(2);
    });

  const handleSchema = () =>
    run(async () => {
      const result = await mgmt.runSql(selectedRef, SETUP_SQL);
      if (!result.ok) {
        setError(
          result.statement
            ? `The database refused statement ${result.statementIndex} of ${result.statementCount}: "${result.statement}". ${result.message}`
            : result.message
        );
        return;
      }

      const client = clientRef.current;
      if (!client) {
        setError("Lost the connection details. Go back to step 1.");
        return;
      }

      const { data, error: rpcError } = await client.rpc("setup_check");
      if (rpcError) {
        setError(`The script ran, but the check failed: ${rpcError.message}`);
        return;
      }

      const result2 = data as SetupCheck;
      setChecks(result2);

      if (!result2?.ok) {
        const missing = Object.entries(result2 ?? {})
          .filter(([key, value]) => key !== "ok" && value !== true)
          .map(([key]) => key.replace(/_/g, " "));
        setError(`The database is still missing: ${missing.join(", ")}.`);
        return;
      }

      setNote(result.data.usedFallback ? "Applied in parts, because the script was too large for one call." : "");
      setStep(3);
    });

  const handleFunctions = () =>
    run(async () => {
      const queue: Array<[string, string]> = [
        ["livekit-token", LIVEKIT_TOKEN_SOURCE],
        ["storage-sign", STORAGE_SIGN_SOURCE],
      ];

      for (const [slug, source] of queue) {
        setFunctionState((prev) => ({ ...prev, [slug]: "busy" }));
        const result = await mgmt.deployFunction(selectedRef, slug, source);
        if (!result.ok) {
          setFunctionState((prev) => ({ ...prev, [slug]: "fail" }));
          setError(`${slug}: ${result.message}`);
          return;
        }
        setFunctionState((prev) => ({ ...prev, [slug]: "ok" }));
      }

      const listed = await mgmt.listFunctions(selectedRef);
      if (!listed.ok) {
        setError(listed.message);
        return;
      }

      setRemoteFunctions(listed.data.functions);

      const active = new Set(
        listed.data.functions.filter((entry) => entry.status === "ACTIVE").map((entry) => entry.slug)
      );
      if (!active.has("livekit-token") || !active.has("storage-sign")) {
        setError("Supabase did not list both functions as active. Deploy them again.");
        return;
      }

      setStep(4);
    });

  const handleSecrets = () =>
    run(async () => {
      const values = [
        { name: "LIVEKIT_URL", value: livekitUrl.trim() },
        { name: "LIVEKIT_API_KEY", value: livekitKey.trim() },
        { name: "LIVEKIT_API_SECRET", value: livekitSecret.trim() },
      ];

      if (values.some((entry) => !entry.value)) {
        setError("Fill in all three LiveKit values.");
        return;
      }

      if (!/^wss?:\/\//.test(values[0].value)) {
        setError("The LiveKit URL should start with wss://");
        return;
      }

      const result = await mgmt.setSecrets(selectedRef, values);
      if (!result.ok) {
        setError(result.message);
        return;
      }

      // The secret has done its job; nothing keeps a copy.
      setLivekitSecret("");
      setStep(5);
    });

  const handleAutoconfirm = () =>
    run(async () => {
      const result = await mgmt.autoconfirm(selectedRef);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      if (!result.data.autoconfirm) {
        setError("Supabase saved the change but still reports email confirmation as required.");
        return;
      }
      setStep(6);
    });

  const handleAccount = () =>
    run(async () => {
      const client = clientRef.current;
      if (!client) {
        setError("Lost the connection details. Go back to step 1.");
        return;
      }

      const name = username.trim();
      if (!name || password.length < 6) {
        setError("Pick a username and a password of at least 6 characters.");
        return;
      }

      const email = `${name.toLowerCase().replace(/\s+/g, "")}@example.com`;

      if (authMode === "signup") {
        const { error: signUpError } = await client.auth.signUp({
          email,
          password,
          options: { data: { username: name } },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
      } else {
        const { error: signInError } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) {
          setError(signInError.message);
          return;
        }
      }

      const {
        data: { session },
      } = await client.auth.getSession();

      if (!session) {
        setError(
          "The account exists but no session came back. Email confirmation is probably still on."
        );
        return;
      }

      setStep(7);
    });

  const finish = async () => {
    if (isDevNewInstall()) setDevNewInstall(false);
    const stored = readStoredConfig();
    if (stored) markSetupComplete(stored.supabaseUrl);
    await mgmt.disconnect();
    setFinished(true);
  };

  const handleTests = () =>
    run(async () => {
      const client = clientRef.current;
      if (!client) {
        setError("Lost the connection details. Go back to step 1.");
        return;
      }

      let voiceOk = false;
      setVoiceState("busy");
      setVoiceError("");
      try {
        const { data, error: fnError } = await client.functions.invoke(
          "livekit-token",
          { body: { roomName: `setup-test-${Date.now()}` } }
        );
        if (fnError) throw fnError;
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
        setVoiceState("ok");
      } catch (err: any) {
        setVoiceState("fail");
        setVoiceError(err?.message || "Voice did not connect.");
      }

      let imageOk = false;
      setImageState("busy");
      setImageError("");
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
        setImageState("ok");
      } catch (err: any) {
        setImageState("fail");
        setImageError(err?.message || "Image upload failed.");
      }

      if (voiceOk && imageOk) {
        await finish();
      }
    });

  if (!mounted) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    );
  }

  if (!hasManagementBridge()) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app p-10">
        <div className="max-w-md rounded-xl border border-subtle bg-sidebar p-8">
          <h1 className="mb-3 text-xl font-semibold text-main">Desktop app required</h1>
          <p className="text-sm leading-relaxed text-muted">
            Setup talks to Supabase from the desktop process. Start Citadel with
            <code className="mx-1 rounded bg-input px-1.5 py-0.5 text-main">npm run electron:dev</code>
            instead of the browser build.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-app font-sans text-main">
      <aside className="flex w-72 flex-shrink-0 flex-col border-r border-subtle bg-sidebar p-6">
        <div className="mb-8 flex items-center gap-3">
          <img
            src="/images/logo.png"
            alt=""
            className="h-10 w-10 object-contain"
            onError={(event) => {
              (event.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
          <div>
            <p className="text-sm font-semibold">Citadel</p>
            <p className="text-xs text-muted">First-time setup</p>
          </div>
        </div>

        <ol className="flex flex-col gap-1">
          {STEPS.map((item) => {
            const status =
              step > item.id ? "done" : step === item.id ? "active" : "todo";

            return (
              <li
                key={item.id}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${
                  status === "active" ? "bg-hover" : ""
                }`}
              >
                <span
                  className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                    status === "done"
                      ? "border-accent bg-accent text-white"
                      : status === "active"
                        ? "border-accent text-accent"
                        : "border-subtle text-muted"
                  }`}
                >
                  {status === "done" ? <Check className="h-3.5 w-3.5" /> : item.id}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-sm ${
                      status === "todo" ? "text-muted" : "text-main"
                    }`}
                  >
                    {item.title}
                  </span>
                  <span className="block truncate text-xs text-muted">{item.hint}</span>
                </span>
              </li>
            );
          })}
        </ol>

        <p className="mt-auto text-xs leading-relaxed text-muted">
          Citadel will not open until every step passes.
        </p>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-1 items-start justify-center overflow-y-auto p-10">
          <div className="w-full max-w-2xl pb-16">
            {finished ? (
              <Finished
                onOpen={() => window.location.replace("/")}
              />
            ) : (
              <>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">
                  Step {step} of {STEPS.length}
                </p>
                <h1 className="mb-2 text-2xl font-semibold text-main">
                  {STEPS[step - 1].title}
                </h1>

                {projectUrl && step > 1 && (
                  <p className="mb-6 text-sm text-muted">{projectUrl}</p>
                )}

                {devNewInstall && (
                  <div className="mb-6 rounded-lg border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-300">
                    Pretend-new-install mode is on, so saved settings are ignored.
                    <button
                      className="ml-2 underline"
                      onClick={() => {
                        setDevNewInstall(false);
                        setDevNewInstallState(false);
                      }}
                    >
                      Turn it off
                    </button>
                  </div>
                )}

                {error && (
                  <div className="mb-6 flex items-start gap-3 rounded-lg border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {note && (
                  <div className="mb-6 rounded-lg border border-subtle bg-input px-4 py-3 text-sm text-muted">
                    {note}
                  </div>
                )}

                {step === 1 && (
                  <StepDatabase
                    token={token}
                    setToken={setToken}
                    busy={busy}
                    projects={projects}
                    selectedRef={selectedRef}
                    setSelectedRef={setSelectedRef}
                    onConnect={handleConnect}
                    onContinue={handlePickProject}
                  />
                )}

                {step === 2 && (
                  <StepSchema
                    busy={busy}
                    checks={checks}
                    onRun={handleSchema}
                  />
                )}

                {step === 3 && (
                  <StepFunctions
                    busy={busy}
                    state={functionState}
                    remote={remoteFunctions}
                    onRun={handleFunctions}
                  />
                )}

                {step === 4 && (
                  <StepSecrets
                    busy={busy}
                    url={livekitUrl}
                    setUrl={setLivekitUrl}
                    apiKey={livekitKey}
                    setApiKey={setLivekitKey}
                    secret={livekitSecret}
                    setSecret={setLivekitSecret}
                    onSave={handleSecrets}
                  />
                )}

                {step === 5 && <StepAuth busy={busy} onRun={handleAutoconfirm} />}

                {step === 6 && (
                  <StepAccount
                    busy={busy}
                    mode={authMode}
                    setMode={setAuthMode}
                    username={username}
                    setUsername={setUsername}
                    password={password}
                    setPassword={setPassword}
                    onSubmit={handleAccount}
                  />
                )}

                {step === 7 && (
                  <StepTests
                    busy={busy}
                    voiceState={voiceState}
                    voiceError={voiceError}
                    imageState={imageState}
                    imageError={imageError}
                    onRun={handleTests}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function PrimaryButton({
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
      className="mt-6 flex items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

function Field({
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
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const inputClass =
  "w-full rounded-lg border border-subtle bg-input px-4 py-3 text-sm text-main outline-none transition-colors focus:border-accent";

function StepDatabase({
  token,
  setToken,
  busy,
  projects,
  selectedRef,
  setSelectedRef,
  onConnect,
  onContinue,
}: {
  token: string;
  setToken: (value: string) => void;
  busy: boolean;
  projects: MgmtProject[];
  selectedRef: string;
  setSelectedRef: (value: string) => void;
  onConnect: () => void;
  onContinue: () => void;
}) {
  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        Create a blank project on supabase.com, then connect it here. Citadel
        creates the tables, buckets and functions for you.
      </p>

      <div className="mb-6 rounded-lg border border-subtle bg-input px-4 py-3 text-sm">
        <p className="text-main">Create a token at supabase.com/dashboard/account/tokens</p>
        <p className="mt-1 text-muted">
          Used once to set up your project, never saved. Delete it afterwards.
        </p>
      </div>

      <Field label="Access token">
        <input
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          className={inputClass}
          placeholder="sbp_…"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>

      <PrimaryButton onClick={onConnect} disabled={!token.trim()} busy={busy}>
        Connect
      </PrimaryButton>

      {projects.length > 0 && (
        <>
          <div className="mt-8 mb-2 text-xs font-bold uppercase tracking-wider text-muted">
            Project
          </div>
          <div className="grid gap-2">
            {projects.map((project) => (
              <button
                key={project.ref}
                onClick={() => setSelectedRef(project.ref)}
                className={`flex items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors ${
                  selectedRef === project.ref
                    ? "border-accent bg-accent/10"
                    : "border-subtle bg-input hover:border-muted"
                }`}
              >
                <span>
                  <span className="block text-sm text-main">{project.name}</span>
                  <span className="block text-xs text-muted">{project.ref}</span>
                </span>
                <span className="text-xs text-muted">{project.status}</span>
              </button>
            ))}
          </div>

          <PrimaryButton onClick={onContinue} disabled={!selectedRef} busy={busy}>
            Use this project
          </PrimaryButton>
        </>
      )}
    </div>
  );
}

function StepSchema({
  busy,
  checks,
  onRun,
}: {
  busy: boolean;
  checks: SetupCheck | null;
  onRun: () => void;
}) {
  const rows = checks
    ? [
        ["Tables", checks.tables],
        ["Realtime", checks.realtime],
        ["Call messages", checks.system_call],
        ["Buckets", checks.buckets],
        ["Sign-up trigger", checks.signup_trigger],
        ["Row-level security", checks.rls],
        ["Policies", checks.policies],
        ["#general channel", checks.general_channel],
      ]
    : [];

  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        Creates the three tables, both storage buckets, the policies, the
        sign-up trigger and the realtime publication, then checks every one of
        them.
      </p>

      {checks && (
        <div className="mb-6 grid gap-1.5 rounded-lg border border-subtle bg-input p-4 text-sm">
          {rows.map(([label, ok]) => (
            <div key={label as string} className="flex items-center justify-between">
              <span className="text-muted">{label}</span>
              <span className={ok ? "text-green-400" : "text-red-400"}>
                {ok ? "ready" : "missing"}
              </span>
            </div>
          ))}
        </div>
      )}

      <PrimaryButton onClick={onRun} busy={busy}>
        {checks ? "Run it again" : "Set up the database"}
      </PrimaryButton>
    </div>
  );
}

function StepFunctions({
  busy,
  state,
  remote,
  onRun,
}: {
  busy: boolean;
  state: Record<string, StepStatus>;
  remote: DeployedFunction[];
  onRun: () => void;
}) {
  const rows = [
    ["livekit-token", "Voice tokens"],
    ["storage-sign", "Image uploads"],
  ];

  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        Deploys both functions with JWT verification off, because they check the
        signed-in user themselves.
      </p>

      <div className="mb-6 grid gap-2 rounded-lg border border-subtle bg-input p-4">
        {rows.map(([slug, label]) => {
          const status = state[slug] ?? "idle";
          return (
            <div key={slug} className="flex items-center justify-between text-sm">
              <span>
                <span className="text-main">{slug}</span>
                <span className="ml-2 text-xs text-muted">{label}</span>
              </span>
              <span
                className={
                  status === "ok"
                    ? "text-green-400"
                    : status === "fail"
                      ? "text-red-400"
                      : status === "busy"
                        ? "text-accent"
                        : "text-muted"
                }
              >
                {status === "ok"
                  ? "deployed"
                  : status === "fail"
                    ? "failed"
                    : status === "busy"
                      ? "deploying…"
                      : "waiting"}
              </span>
            </div>
          );
        })}
      </div>

      {remote.length > 0 && (
        <p className="mb-6 text-xs text-muted">
          Supabase lists: {remote.map((entry) => `${entry.slug} (${entry.status})`).join(", ")}
        </p>
      )}

      <PrimaryButton onClick={onRun} busy={busy}>
        Deploy functions
      </PrimaryButton>
    </div>
  );
}

function StepSecrets({
  busy,
  url,
  setUrl,
  apiKey,
  setApiKey,
  secret,
  setSecret,
  onSave,
}: {
  busy: boolean;
  url: string;
  setUrl: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  secret: string;
  setSecret: (value: string) => void;
  onSave: () => void;
}) {
  return (
    <div>
      <p className="mb-4 text-sm leading-relaxed text-muted">
        Copy these from your LiveKit project (Settings → Keys). They are sent to
        Supabase as function secrets and are not saved by Citadel.
      </p>

      <Field label="LiveKit URL">
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          className={inputClass}
          placeholder="wss://your-project.livekit.cloud"
          spellCheck={false}
        />
      </Field>

      <Field label="API key">
        <input
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          className={inputClass}
          spellCheck={false}
        />
      </Field>

      <Field label="API secret" hint="Cleared from this screen as soon as it is saved.">
        <input
          type="password"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          className={inputClass}
          autoComplete="off"
        />
      </Field>

      <PrimaryButton onClick={onSave} busy={busy}>
        Save to Supabase
      </PrimaryButton>
    </div>
  );
}

function StepAuth({ busy, onRun }: { busy: boolean; onRun: () => void }) {
  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        Citadel accounts use a username and password, so no email is ever sent.
        This turns off Supabase&apos;s &quot;Confirm email&quot; requirement.
      </p>

      <PrimaryButton onClick={onRun} busy={busy}>
        Allow sign-ups without email
      </PrimaryButton>
    </div>
  );
}

function StepAccount({
  busy,
  mode,
  setMode,
  username,
  setUsername,
  password,
  setPassword,
  onSubmit,
}: {
  busy: boolean;
  mode: "signup" | "signin";
  setMode: (mode: "signup" | "signin") => void;
  username: string;
  setUsername: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        This is your own login on the new backend. Pick something you will
        remember — you can create more accounts later for friends.
      </p>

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

      <PrimaryButton onClick={onSubmit} busy={busy}>
        {mode === "signup" ? "Create my account" : "Sign in"}
      </PrimaryButton>

      <button
        onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
        className="mt-4 block text-sm text-muted hover:text-main"
      >
        {mode === "signup" ? "I already have an account" : "Create a new account"}
      </button>
    </div>
  );
}

function StepTests({
  busy,
  voiceState,
  voiceError,
  imageState,
  imageError,
  onRun,
}: {
  busy: boolean;
  voiceState: StepStatus;
  voiceError: string;
  imageState: StepStatus;
  imageError: string;
  onRun: () => void;
}) {
  const row = (label: string, state: StepStatus, message: string) => (
    <div className="flex items-start justify-between gap-4 border-b border-subtle py-3 last:border-b-0">
      <span className="text-sm text-main">{label}</span>
      <span className="text-right text-sm">
        <span
          className={
            state === "ok"
              ? "text-green-400"
              : state === "fail"
                ? "text-red-400"
                : state === "busy"
                  ? "text-accent"
                  : "text-muted"
          }
        >
          {state === "ok"
            ? "passed"
            : state === "fail"
              ? "failed"
              : state === "busy"
                ? "testing…"
                : "not tested"}
        </span>
        {message && <span className="mt-1 block text-xs text-red-400">{message}</span>}
      </span>
    </div>
  );

  return (
    <div>
      <p className="mb-6 text-sm leading-relaxed text-muted">
        Voice connects to a throwaway room, which proves the LiveKit keys are
        correct. Images upload a single pixel and delete it again.
      </p>

      <div className="mb-6 rounded-lg border border-subtle bg-input px-4">
        {row("Voice", voiceState, voiceError)}
        {row("Image upload", imageState, imageError)}
      </div>

      <PrimaryButton onClick={onRun} busy={busy}>
        Run the final test
      </PrimaryButton>
    </div>
  );
}

function Finished({ onOpen }: { onOpen: () => void }) {
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <ShieldCheck className="h-8 w-8 text-green-400" />
        <h1 className="text-2xl font-semibold text-main">Setup complete</h1>
      </div>

      <p className="mb-6 text-sm leading-relaxed text-muted">
        Your backend is ready and this computer is connected to it.
      </p>

      <div className="mb-8 rounded-lg border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-300">
        Delete your Supabase access token now at
        supabase.com/dashboard/account/tokens. Citadel never saved it, but the
        token still exists on Supabase&apos;s side.
      </div>

      <PrimaryButton onClick={onOpen}>
        Open Citadel <ChevronRight className="h-4 w-4" />
      </PrimaryButton>
    </div>
  );
}
