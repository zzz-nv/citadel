"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AlertTriangle, ArrowLeft, Check, Loader2 } from "lucide-react";
import {
  isDevNewInstall,
  isRepairMode,
  isSetupComplete,
  markSetupComplete,
  readStoredConfig,
  saveConfig,
  setDevNewInstall,
  setRepairMode,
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
import { ChooseScreen } from "@/components/setup/ChooseScreen";
import { JoinFlow } from "@/components/setup/JoinFlow";
import {
  CopyButton,
  Field,
  LinkChip,
  Note,
  NoteButton,
  PrimaryButton,
  SecondaryButton,
  inputClass,
} from "@/components/setup/ui";

const STEPS = [
  {
    id: 1,
    title: "Database",
    hint: "Connect your project",
    description:
      "Link this computer to a Supabase project. Citadel does the database work for you.",
  },
  {
    id: 2,
    title: "Schema",
    hint: "Create the tables",
    description:
      "Creates the tables, buckets, policies and triggers, then checks every one of them.",
  },
  {
    id: 3,
    title: "Functions",
    hint: "Deploy the two functions",
    description: "Deploys the two functions the app uses for voice and images.",
  },
  {
    id: 4,
    title: "Voice keys",
    hint: "Add your LiveKit keys",
    description:
      "Stores your LiveKit keys inside Supabase. They are never saved on this computer.",
  },
  {
    id: 5,
    title: "Sign-ups",
    hint: "Allow accounts without email",
    description:
      "Turns off email confirmation so accounts need only a username and password.",
  },
];

type StepStatus = "idle" | "busy" | "ok" | "fail";
type Flow = "choose" | "host" | "join";

export default function Setup() {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [flow, setFlow] = useState<Flow>("choose");
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [devNewInstall, setDevNewInstallState] = useState(false);
  const [repair, setRepair] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const [token, setToken] = useState("");
  const [projects, setProjects] = useState<MgmtProject[]>([]);
  const [selectedRef, setSelectedRef] = useState("");
  const [projectUrl, setProjectUrl] = useState("");
  const [guard, setGuard] = useState<{ url: string; key: string } | null>(null);

  const [checks, setChecks] = useState<SetupCheck | null>(null);
  const [functionState, setFunctionState] = useState<Record<string, StepStatus>>({});
  const [remoteFunctions, setRemoteFunctions] = useState<DeployedFunction[]>([]);

  const [livekitUrl, setLivekitUrl] = useState("");
  const [livekitKey, setLivekitKey] = useState("");
  const [livekitSecret, setLivekitSecret] = useState("");

  const clientRef = useRef<SupabaseClient | null>(null);

  useEffect(() => {
    setMounted(true);
    setDevNewInstallState(isDevNewInstall());

    const repairing = isRepairMode();
    setRepair(repairing);
    if (repairing) setFlow("host");

    if (isSetupComplete() && !repairing) router.replace("/");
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

  const goBack = () => {
    setError("");
    setNote("");
    if (step === 1) {
      setFlow("choose");
      return;
    }
    setStep(step - 1);
  };

  const handleConnect = () =>
    run(async () => {
      const result = await mgmt.connect(token);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setProjects(result.data.projects);
      if (result.data.projects.length === 0) {
        setError("This account has no projects yet. Create one on supabase.com first.");
      }
    });

  const adoptProject = (url: string, key: string, probe: SupabaseClient) => {
    saveConfig({ supabaseUrl: url, supabaseKey: key });
    clientRef.current = probe;
    setProjectUrl(url);
    setGuard(null);
    setStep(2);
  };

  const handlePickProject = () =>
    run(async () => {
      setGuard(null);

      if (!selectedRef) {
        setError("Pick a project first.");
        return;
      }

      const keys = await mgmt.projectKeys(selectedRef);
      if (!keys.ok) {
        setError(keys.message);
        return;
      }

      const url = keys.data.url;
      const key = keys.data.key;

      const health = await fetch(`${url}/auth/v1/health`, {
        method: "GET",
        cache: "no-store",
        headers: { apikey: key },
      }).catch(() => null);

      if (!health || !health.ok) {
        setError(
          "The project did not answer. If it was just created, wait a minute and try again."
        );
        return;
      }

      // Throwaway client: it only checks the schema and must never take part
      // in auth, or it would share a storage key with the app's client.
      const makeProbe = () =>
        createClient(url, key, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

      const probe = makeProbe();
      let existing: SetupCheck | null = null;
      try {
        const { data, error: checkError } = await probe.rpc("setup_check");
        if (!checkError && data) existing = data as SetupCheck;
      } catch {
        // No setup_check function yet: fresh project.
      }

      const stored = readStoredConfig();
      const isThisDevice = stored?.supabaseUrl === url;

      if (existing?.ok && existing.users && !((repair || isDevNewInstall()) && isThisDevice)) {
        // Not an error: the owner may still proceed, and any other person
        // should join with an invite code instead.
        setGuard({ url, key });
        return;
      }

      adoptProject(url, key, probe);
    });

  const handleOwnerOverride = () =>
    run(async () => {
      if (!guard) return;

      setRepairMode(true);
      setRepair(true);

      const probe = createClient(guard.url, guard.key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

      adoptProject(guard.url, guard.key, probe);
    });

  const readChecks = async (): Promise<SetupCheck | null> => {
    const client = clientRef.current;
    if (!client) {
      setError("Lost the connection details. Go back to step 1.");
      return null;
    }

    // Right after setup.sql runs, PostgREST may still be serving an old schema
    // cache. It is a timing issue, not a failure, so give it a few seconds.
    let lastMessage = "";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data, error: rpcError } = await client.rpc("setup_check");
      if (!rpcError) return data as SetupCheck;

      lastMessage = rpcError.message;

      const staleCache =
        rpcError.code === "PGRST202" ||
        /schema cache|could not find the function/i.test(rpcError.message);

      if (!staleCache) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }

    setError(`The check failed: ${lastMessage}`);
    return null;
  };

  const applyChecks = (result: SetupCheck): boolean => {
    setChecks(result);
    if (result?.ok) return true;

    const missing = Object.entries(result ?? {})
      .filter(([key, value]) => key !== "ok" && value !== true)
      .map(([key]) => key.replace(/_/g, " "));
    setError(`The database is still missing: ${missing.join(", ")}.`);
    return false;
  };

  const handleSchema = () =>
    run(async () => {
      const result = await mgmt.runSql(selectedRef, SETUP_SQL);

      if (!result.ok) {
        setShowSql(true);
        setError(
          result.statement
            ? `The database refused statement ${result.statementIndex} of ${result.statementCount}: "${result.statement}". ${result.message}`
            : result.message
        );
        return;
      }

      const result2 = await readChecks();
      if (!result2 || !applyChecks(result2)) return;

      setNote(
        result.data.usedFallback
          ? "Applied in parts, because the script was too large for one call."
          : ""
      );
      setStep(3);
    });

  const handleRecheck = () =>
    run(async () => {
      const result2 = await readChecks();
      if (!result2 || !applyChecks(result2)) return;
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
        listed.data.functions
          .filter((entry) => entry.status === "ACTIVE")
          .map((entry) => entry.slug)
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

      const stored = readStoredConfig();
      if (isDevNewInstall()) setDevNewInstall(false);
      if (stored) markSetupComplete(stored.supabaseUrl);
      setRepairMode(false);

      // Full reload: the app builds its Supabase client from localStorage, so a
      // soft route change would leave it empty on the login screen.
      window.location.replace("/login");
    });

  if (!mounted) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    );
  }

  if (flow === "choose") {
    return (
      <ChooseScreen
        onHost={() => {
          setFlow("host");
          setStep(1);
        }}
        onJoin={() => setFlow("join")}
      />
    );
  }

  if (flow === "join") {
    return <JoinFlow onBack={() => setFlow("choose")} />;
  }

  if (!hasManagementBridge()) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-app p-10">
        <div className="max-w-lg rounded-2xl border border-subtle bg-sidebar p-10">
          <h1 className="mb-3 text-2xl font-semibold text-main">Desktop app required</h1>
          <p className="text-base leading-relaxed text-muted">
            Setup talks to Supabase from the desktop process. Start Citadel with
            <code className="mx-1 rounded bg-input px-1.5 py-0.5 text-main">
              npm run electron:dev
            </code>
            instead of the browser build.
          </p>
        </div>
      </div>
    );
  }

  const current = STEPS[step - 1];

  return (
    <div className="h-screen w-full overflow-hidden bg-app font-sans text-main">
      <div className="mx-auto flex h-full w-full max-w-[1320px]">
        <aside className="flex h-full w-[340px] flex-shrink-0 flex-col overflow-hidden border-r border-subtle bg-sidebar px-10 py-10">
          <div className="mb-10 flex items-center gap-3">
            <img
              src="/images/logo.png"
              alt=""
              className="h-12 w-12 object-contain"
              onError={(event) => {
                (event.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
            <div>
              <p className="text-lg font-semibold">Citadel</p>
              <p className="text-sm text-muted">First-time setup</p>
            </div>
          </div>

          <ol className="flex flex-col gap-1">
            {STEPS.map((item) => {
              const status = step > item.id ? "done" : step === item.id ? "active" : "todo";

              return (
                <li
                  key={item.id}
                  className={`flex items-center gap-3 rounded-xl px-3 py-3 ${
                    status === "active" ? "bg-hover" : ""
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
                      status === "done"
                        ? "border-accent bg-accent text-white"
                        : status === "active"
                          ? "border-accent text-accent"
                          : "border-subtle text-muted"
                    }`}
                  >
                    {status === "done" ? <Check className="h-4 w-4" /> : item.id}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block text-base ${
                        status === "todo" ? "text-muted" : "text-main"
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="block truncate text-sm text-muted">{item.hint}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          <p className="mt-auto text-sm leading-relaxed text-muted">
            After these five steps you sign in, and Citadel runs one last check
            before opening.
          </p>
        </aside>

        <main className="flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden px-16">
          <div className="w-full max-w-3xl">
            <div className="mb-6 flex items-center gap-5">
              <button
                onClick={goBack}
                disabled={busy}
                className="-ml-4 inline-flex items-center gap-2 rounded-lg px-4 py-3 text-base text-muted transition-colors hover:bg-hover hover:text-main disabled:opacity-50"
              >
                <ArrowLeft className="h-5 w-5" /> Back
              </button>
              <span className="text-base text-muted">
                Step {step} of {STEPS.length}
              </span>
            </div>

            {repair && (
              <Note className="mb-6">
                Repair mode. This device is already connected to a Citadel, so this
                project is allowed even though it has accounts.
              </Note>
            )}

            {devNewInstall && (
              <Note className="mb-6">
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
              </Note>
            )}

            <div key={step} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-200">
              <h1 className="mb-2 text-4xl font-semibold text-main">{current.title}</h1>
              <p className="mb-6 max-w-2xl text-lg leading-relaxed text-muted">
                {current.description}
              </p>

              {projectUrl && step > 1 && (
                <p className="-mt-4 mb-4 font-mono text-sm text-muted">{projectUrl}</p>
              )}

              {error && (
                <div className="mb-6 flex items-start gap-3 rounded-xl border border-red-500/50 bg-red-500/10 px-5 py-4 text-base text-red-400">
                  <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {note && (
                <div className="mb-6 rounded-xl border border-subtle bg-input px-5 py-4 text-base text-muted">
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
                  guard={guard}
                  onOwnerOverride={handleOwnerOverride}
                  onDismissGuard={() => setGuard(null)}
                />
              )}

              {step === 2 && (
                <StepSchema
                  busy={busy}
                  checks={checks}
                  showSql={showSql}
                  onToggleSql={() => setShowSql((value) => !value)}
                  onRun={handleSchema}
                  onRecheck={handleRecheck}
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
                  allowSkip={repair}
                  onSkip={() => setStep(5)}
                />
              )}

              {step === 5 && <StepAuth busy={busy} onRun={handleAutoconfirm} />}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function StepDatabase({
  token,
  setToken,
  busy,
  projects,
  selectedRef,
  setSelectedRef,
  onConnect,
  onContinue,
  guard,
  onOwnerOverride,
  onDismissGuard,
}: {
  token: string;
  setToken: (value: string) => void;
  busy: boolean;
  projects: MgmtProject[];
  selectedRef: string;
  setSelectedRef: (value: string) => void;
  onConnect: () => void;
  onContinue: () => void;
  guard: { url: string; key: string } | null;
  onOwnerOverride: () => void;
  onDismissGuard: () => void;
}) {
  return (
    <div>
      <Note className="mb-6">
        <p>
          Create a token at{" "}
          <LinkChip href="https://supabase.com/dashboard/account/tokens">
            supabase.com/dashboard/account/tokens
          </LinkChip>
        </p>
        <p className="mt-2">Used once to set up your project, never saved. Delete it afterwards.</p>
        <p className="mt-2">
          Need a project?{" "}
          <LinkChip href="https://supabase.com/dashboard/projects">
            Create a blank one
          </LinkChip>
          .
        </p>
      </Note>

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
          <div className="mt-6 mb-3 text-base font-semibold text-main">Pick the project</div>
          <div className="grid max-h-[200px] gap-2 overflow-y-auto pr-1">
            {projects.map((project) => (
              <button
                key={project.ref}
                onClick={() => setSelectedRef(project.ref)}
                className={`flex items-center justify-between rounded-xl border px-5 py-4 text-left transition-colors ${
                  selectedRef === project.ref
                    ? "border-accent bg-accent/10"
                    : "border-subtle bg-input hover:border-muted"
                }`}
              >
                <span>
                  <span className="block text-base text-main">{project.name}</span>
                  <span className="block font-mono text-xs text-muted">{project.ref}</span>
                </span>
                <span className="text-xs text-muted">{project.status}</span>
              </button>
            ))}
          </div>

          <div className="mt-5">
            <PrimaryButton onClick={onContinue} disabled={!selectedRef} busy={busy}>
              Use this project
            </PrimaryButton>
          </div>
        </>
      )}

      {guard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-[560px] rounded-xl border border-subtle bg-sidebar p-6 shadow-2xl">
            <h2 className="mb-2 text-2xl font-semibold text-main">
              This project already belongs to a Citadel
            </h2>
            <p className="text-base leading-relaxed text-muted">
              If you are its owner, continue and repair. Anyone else should go back
              and join with an invite code instead.
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <SecondaryButton onClick={onDismissGuard}>Cancel</SecondaryButton>
              <PrimaryButton onClick={onOwnerOverride} busy={busy}>
                I am the owner
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StepSchema({
  busy,
  checks,
  showSql,
  onToggleSql,
  onRun,
  onRecheck,
}: {
  busy: boolean;
  checks: SetupCheck | null;
  showSql: boolean;
  onToggleSql: () => void;
  onRun: () => void;
  onRecheck: () => void;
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
        ["Owner role", checks.roles],
      ]
    : [];

  return (
    <div>
      {checks && (
        <div className="mb-8 grid gap-2 rounded-xl border border-subtle bg-input p-6 text-base">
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

      <div className="flex flex-wrap items-center gap-3">
        <PrimaryButton onClick={onRun} busy={busy}>
          {checks ? "Run it again" : "Set up the database"}
        </PrimaryButton>

        {checks && (
          <SecondaryButton onClick={onRecheck} busy={busy}>
            Check again
          </SecondaryButton>
        )}

        <SecondaryButton onClick={onToggleSql}>
          {showSql ? "Hide the SQL" : "Show the SQL"}
        </SecondaryButton>
      </div>

      {showSql && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-10">
          <div className="flex h-full max-h-[80vh] w-full max-w-3xl flex-col rounded-xl border border-subtle bg-sidebar p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold text-main">Setup SQL</h2>
              <CopyButton value={SETUP_SQL} label="Copy SQL" />
            </div>
            <p className="mb-3 text-sm leading-relaxed text-muted">
              Only needed if the automatic step fails. Paste it into the{" "}
              <LinkChip href="https://supabase.com/dashboard/project/_/sql/new">
                Supabase SQL editor
              </LinkChip>
              , run it, close this, then press Check again.
            </p>
            <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-subtle bg-input p-4 text-xs leading-relaxed text-muted">
              {SETUP_SQL}
            </pre>
            <div className="mt-4 flex justify-end">
              <SecondaryButton onClick={onToggleSql}>Close</SecondaryButton>
            </div>
          </div>
        </div>
      )}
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
      <div className="mb-8 grid gap-2 rounded-xl border border-subtle bg-input p-6">
        {rows.map(([slug, label]) => {
          const status = state[slug] ?? "idle";
          return (
            <div key={slug} className="flex items-center justify-between text-base">
              <span>
                <span className="text-main">{slug}</span>
                <span className="ml-3 text-sm text-muted">{label}</span>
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
        <p className="mb-8 text-sm text-muted">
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
  allowSkip,
  onSkip,
}: {
  busy: boolean;
  url: string;
  setUrl: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  secret: string;
  setSecret: (value: string) => void;
  onSave: () => void;
  allowSkip: boolean;
  onSkip: () => void;
}) {
  return (
    <div>
      <Note className="mb-6">
        Copy these from <LinkChip href="https://cloud.livekit.io">cloud.livekit.io</LinkChip> →
        Settings → Keys. Lost your secret? Create a new key; the old one keeps
        working for any other Citadel that already uses it.
      </Note>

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

      {allowSkip && (
        <NoteButton onClick={onSkip}>
          Keep the existing LiveKit secrets and continue
        </NoteButton>
      )}
    </div>
  );
}

function StepAuth({ busy, onRun }: { busy: boolean; onRun: () => void }) {
  return (
    <div>
      <Note className="mb-6">
        After this you will create your account on the normal Citadel sign-in
        screen. The first account becomes the owner of this Citadel.
      </Note>

      <PrimaryButton onClick={onRun} busy={busy}>
        Allow sign-ups without email
      </PrimaryButton>
    </div>
  );
}
