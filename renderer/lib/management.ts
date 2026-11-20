/**
 * Renderer-side wrapper around the Management API calls that live in the
 * Electron main process.
 *
 * The functions themselves live in `main/management.ts`; this file only keeps
 * the channel names and payload shapes in one place.
 */

export type MgmtProject = {
  ref: string;
  name: string;
  status: string;
};

export type MgmtResult<T> = {
  ok: boolean;
  data?: T;
  status?: number;
  message?: string;
  statementIndex?: number;
  statementCount?: number;
  statement?: string;
};

export type SetupCheck = {
  ok: boolean;
  tables: boolean;
  realtime: boolean;
  system_call: boolean;
  buckets: boolean;
  signup_trigger: boolean;
  rls: boolean;
  policies: boolean;
  general_channel: boolean;
  roles: boolean;
  users: boolean;
};

export type DeployedFunction = {
  slug: string;
  status: string;
  verifyJwt: boolean;
};

export function hasManagementBridge(): boolean {
  return typeof window !== "undefined" && typeof window.ipc?.invoke === "function";
}

async function invoke<T>(channel: string, payload?: unknown): Promise<MgmtResult<T>> {
  if (!hasManagementBridge()) {
    return {
      ok: false,
      message:
        "The setup wizard only works in the desktop app. Start it with `npm run electron:dev`.",
    };
  }

  try {
    const raw = await window.ipc.invoke(channel, payload);
    if (!raw?.ok) {
      return {
        ok: false,
        status: raw?.status,
        message: raw?.message || "Setup request failed.",
        statementIndex: raw?.statementIndex,
        statementCount: raw?.statementCount,
        statement: raw?.statement,
      };
    }
    return { ok: true, data: raw as T };
  } catch {
    return { ok: false, message: "The setup service stopped responding. Restart the app." };
  }
}export const mgmt = {
  connect: (token: string) =>
    invoke<{ projects: MgmtProject[] }>("mgmt:connect", { token }),

  disconnect: () => invoke<Record<string, never>>("mgmt:disconnect"),

  projectKeys: (ref: string) =>
    invoke<{ url: string; key: string }>("mgmt:project-keys", { ref }),

  runSql: (ref: string, sql: string) =>
    invoke<{ statements: number; usedFallback: boolean; firstError?: string }>(
      "mgmt:run-sql",
      { ref, sql }
    ),

  deployFunction: (ref: string, slug: string, source: string) =>
    invoke<{ slug: string; status: string; verifyJwt: boolean }>(
      "mgmt:deploy-function",
      { ref, slug, source }
    ),

  listFunctions: (ref: string) =>
    invoke<{ functions: DeployedFunction[] }>("mgmt:list-functions", { ref }),

  setSecrets: (ref: string, secrets: Array<{ name: string; value: string }>) =>
    invoke<Record<string, never>>("mgmt:set-secrets", { ref, secrets }),

  autoconfirm: (ref: string) =>
    invoke<{ autoconfirm: boolean }>("mgmt:autoconfirm", { ref }),
};
