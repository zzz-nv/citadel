import { ipcMain } from "electron";

/**
 * Supabase Management API calls for the setup wizard.
 *
 * Everything here runs in Electron's main process: it avoids CORS and keeps the
 * access token out of the page. The token lives in this module's memory only —
 * never on disk, never in a log line, never in an error message. It is dropped
 * on disconnect and when the app quits.
 */

const API_BASE = "https://api.supabase.com";
const SHORT_TIMEOUT_MS = 30_000;
const DEPLOY_TIMEOUT_MS = 60_000;
const SQL_TIMEOUT_MS = 120_000;

let token: string | null = null;
let allowedRefs = new Set<string>();

export function clearManagementSession(): void {
  token = null;
  allowedRefs = new Set();
}

type Failure = { ok: false; status?: number; message: string };

function messageFor(status: number, data: any): string {
  const serverMessage =
    typeof data?.message === "string"
      ? data.message
      : typeof data?.error === "string"
        ? data.error
        : "";

  const detail = serverMessage ? ` ${serverMessage.slice(0, 300)}` : "";

  switch (status) {
    case 401:
      return `Supabase rejected the access token. Create a new one and try again.${detail}`;
    case 403:
      return `That token cannot access this project.${detail}`;
    case 404:
      return `Supabase could not find that project.${detail}`;
    case 429:
      return `Supabase is rate-limiting this. Wait a minute, then try again.${detail}`;
    default:
      if (status >= 500) {
        return `Supabase returned an error (${status}). Try again in a moment.${detail}`;
      }
      return `Supabase refused the request (${status}).${detail}`;
  }
}

async function request(
  path: string,
  init: RequestInit = {},
  timeoutMs = SHORT_TIMEOUT_MS
): Promise<{ res: Response; data: any; text: string }> {
  if (!token) throw new Error("Not connected to Supabase. Paste your access token first.");

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new Error("Could not reach Supabase. Check your internet connection.");
  }

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text.slice(0, 300) };
    }
  }

  return { res, data, text };
}

function requireRef(value: unknown): string {
  const ref = typeof value === "string" ? value.trim() : "";
  if (!ref) throw new Error("No project selected.");
  if (!allowedRefs.has(ref)) throw new Error("That project is not in the list you connected.");
  return ref;
}

function projectUrl(ref: string): string {
  return `https://${ref}.supabase.co`;
}

/** Removes the outer `begin; … commit;` so one API call is not a nested transaction. */
function stripLeadingComments(statement: string): string {
  return statement
    .replace(/^(?:\s*--[^\n]*(?:\n|$)|\s*\/\*[\s\S]*?\*\/)*/g, "")
    .trim();
}

function isTransactionStatement(statement: string): boolean {
  return /^(begin|commit|rollback)\b/i.test(stripLeadingComments(statement));
}

function hasSqlContent(statement: string): boolean {
  return stripLeadingComments(statement).length > 0;
}

/**
 * Drops the transaction wrapper while keeping everything else. The file starts
 * with comments, so this splits first instead of matching the raw text.
 */
function withoutOuterTransaction(sql: string): string {
  const statements = splitSqlStatements(sql);
  const kept = statements.filter(
    (statement) => hasSqlContent(statement) && !isTransactionStatement(statement)
  );

  if (kept.length === statements.length) return sql;
  return kept.join("\n;\n");
}

/**
 * Splits a SQL script on top-level semicolons, respecting quotes, comments and
 * dollar-quoted bodies. Used only if Supabase rejects the whole script in one
 * call.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let buffer = "";
  let index = 0;
  let dollarTag: string | null = null;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];

    if (inLineComment) {
      buffer += char;
      if (char === "\n") inLineComment = false;
      index += 1;
      continue;
    }

    if (inBlockComment) {
      buffer += char;
      if (char === "*" && next === "/") {
        buffer += next;
        index += 2;
        inBlockComment = false;
        continue;
      }
      index += 1;
      continue;
    }

    if (dollarTag) {
      if (sql.startsWith(dollarTag, index)) {
        buffer += dollarTag;
        index += dollarTag.length;
        dollarTag = null;
        continue;
      }
      buffer += char;
      index += 1;
      continue;
    }

    if (inSingle) {
      buffer += char;
      if (char === "'") {
        if (next === "'") {
          buffer += next;
          index += 2;
          continue;
        }
        inSingle = false;
      }
      index += 1;
      continue;
    }

    if (inDouble) {
      buffer += char;
      if (char === '"') inDouble = false;
      index += 1;
      continue;
    }

    if (char === "-" && next === "-") {
      buffer += char + next;
      index += 2;
      inLineComment = true;
      continue;
    }

    if (char === "/" && next === "*") {
      buffer += char + next;
      index += 2;
      inBlockComment = true;
      continue;
    }

    if (char === "'") {
      buffer += char;
      index += 1;
      inSingle = true;
      continue;
    }

    if (char === '"') {
      buffer += char;
      index += 1;
      inDouble = true;
      continue;
    }

    if (char === "$") {
      const match = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(index));
      if (match) {
        dollarTag = match[0];
        buffer += dollarTag;
        index += dollarTag.length;
        continue;
      }
    }

    if (char === ";") {
      statements.push(buffer);
      buffer = "";
      index += 1;
      continue;
    }

    buffer += char;
    index += 1;
  }

  if (buffer.trim()) statements.push(buffer);

  return statements.map((statement) => statement.trim()).filter(Boolean);
}

function statementPreview(statement: string): string {
  const firstLine = statement.split("\n")[0].replace(/\s+/g, " ").trim();
  return firstLine.length > 90 ? `${firstLine.slice(0, 90)}…` : firstLine;
}

async function runQuery(
  ref: string,
  query: string
): Promise<{ ok: boolean; status?: number; message?: string }> {
  const { res, data } = await request(
    `/v1/projects/${ref}/database/query`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, disable_statement_timeout: true }),
    },
    SQL_TIMEOUT_MS
  );

  if (!res.ok) {
    return { ok: false, status: res.status, message: messageFor(res.status, data) };
  }
  return { ok: true };
}

function handle(
  channel: string,
  handler: (payload: any) => Promise<unknown>
): void {
  ipcMain.handle(channel, async (_event, payload) => {
    try {
      return await handler(payload ?? {});
    } catch (error: any) {
      // Never surface anything but the message. No request objects, no headers.
      return {
        ok: false,
        message: typeof error?.message === "string" ? error.message : "Setup request failed.",
      };
    }
  });
}

export function registerManagementHandlers(): void {
  handle("mgmt:connect", async ({ token: rawToken }) => {
    clearManagementSession();

    const value = typeof rawToken === "string" ? rawToken.trim() : "";
    if (!value) return { ok: false, message: "Paste your access token first." };

    token = value;

    const { res, data } = await request("/v1/projects");
    if (!res.ok) {
      clearManagementSession();
      return { ok: false, status: res.status, message: messageFor(res.status, data) };
    }

    const projects = (Array.isArray(data) ? data : [])
      .map((project: any) => ({
        ref: (project?.ref ?? project?.id ?? "") as string,
        name: (project?.name ?? project?.ref ?? "Untitled") as string,
        status: (project?.status ?? "UNKNOWN") as string,
      }))
      .filter((project: { ref: string }) => project.ref);

    allowedRefs = new Set(projects.map((project: { ref: string }) => project.ref));

    return { ok: true, projects };
  });

  handle("mgmt:disconnect", async () => {
    clearManagementSession();
    return { ok: true };
  });

  handle("mgmt:project-keys", async ({ ref }) => {
    const projectRef = requireRef(ref);

    const { res, data } = await request(
      `/v1/projects/${projectRef}/api-keys?reveal=true`
    );
    if (!res.ok) {
      return { ok: false, status: res.status, message: messageFor(res.status, data) };
    }

    const keys: any[] = Array.isArray(data) ? data : [];
    const publishable =
      keys.find((key) => key?.type === "publishable" && key?.api_key) ??
      keys.find((key) => key?.name === "anon" && key?.api_key);

    if (!publishable?.api_key) {
      return {
        ok: false,
        message:
          "This project has no publishable key available. Check it in Project Settings → API.",
      };
    }

    return {
      ok: true,
      url: projectUrl(projectRef),
      key: publishable.api_key as string,
    };
  });

  handle("mgmt:run-sql", async ({ ref, sql }) => {
    const projectRef = requireRef(ref);
    const script = typeof sql === "string" ? sql : "";
    if (!script.trim()) return { ok: false, message: "Nothing to run." };

    const whole = await runQuery(projectRef, withoutOuterTransaction(script));
    if (whole.ok) {
      return { ok: true, statements: 1, usedFallback: false };
    }

    const statements = splitSqlStatements(script).filter(
      (statement) => hasSqlContent(statement) && !isTransactionStatement(statement)
    );

    if (statements.length === 0) {
      return { ok: false, message: whole.message, usedFallback: false };
    }

    for (let index = 0; index < statements.length; index += 1) {
      const result = await runQuery(projectRef, statements[index]);
      if (!result.ok) {
        return {
          ok: false,
          message: result.message,
          usedFallback: true,
          statementIndex: index + 1,
          statementCount: statements.length,
          statement: statementPreview(statements[index]),
        };
      }
    }

    return {
      ok: true,
      statements: statements.length,
      usedFallback: true,
      firstError: whole.message,
    };
  });

  handle("mgmt:deploy-function", async ({ ref, slug, source }) => {
    const projectRef = requireRef(ref);
    if (!token) throw new Error("Not connected to Supabase. Paste your access token first.");
    const functionSlug = typeof slug === "string" ? slug.trim() : "";
    const body = typeof source === "string" ? source : "";

    if (!functionSlug) return { ok: false, message: "Missing function name." };
    if (!body.trim()) return { ok: false, message: "Missing function source." };

    const form = new FormData();
    form.append(
      "metadata",
      JSON.stringify({
        name: functionSlug,
        verify_jwt: false,
        entrypoint_path: "index.ts",
        import_map_path: "",
        static_patterns: [],
      })
    );
    form.append("file", new Blob([body], { type: "text/plain" }), "index.ts");

    let res: Response;
    try {
      res = await fetch(
        `${API_BASE}/v1/projects/${projectRef}/functions/deploy?slug=${encodeURIComponent(functionSlug)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(DEPLOY_TIMEOUT_MS),
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        }
      );
    } catch {
      throw new Error("Could not reach Supabase while deploying the function.");
    }

    const text = await res.text();
    let data: any = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text.slice(0, 300) };
      }
    }

    if (!res.ok) {
      return { ok: false, status: res.status, message: messageFor(res.status, data) };
    }

    return {
      ok: true,
      slug: functionSlug,
      status: (data?.status ?? "ACTIVE") as string,
      verifyJwt: data?.verify_jwt === true,
    };
  });

  handle("mgmt:list-functions", async ({ ref }) => {
    const projectRef = requireRef(ref);
    const { res, data } = await request(`/v1/projects/${projectRef}/functions`);
    if (!res.ok) {
      return { ok: false, status: res.status, message: messageFor(res.status, data) };
    }

    const functions = (Array.isArray(data) ? data : []).map((entry: any) => ({
      slug: entry?.slug as string,
      status: (entry?.status ?? "UNKNOWN") as string,
      verifyJwt: entry?.verify_jwt === true,
    }));

    return { ok: true, functions };
  });

  handle("mgmt:set-secrets", async ({ ref, secrets }) => {
    const projectRef = requireRef(ref);
    const list = (Array.isArray(secrets) ? secrets : [])
      .filter(
        (entry: any) =>
          typeof entry?.name === "string" &&
          entry.name.trim() &&
          typeof entry?.value === "string"
      )
      .map((entry: any) => ({ name: entry.name.trim(), value: entry.value }));

    if (list.length === 0) {
      return { ok: false, message: "No secrets to save." };
    }

    const { res, data } = await request(
      `/v1/projects/${projectRef}/secrets`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(list),
      },
      DEPLOY_TIMEOUT_MS
    );

    if (!res.ok) {
      return { ok: false, status: res.status, message: messageFor(res.status, data) };
    }

    return { ok: true };
  });

  handle("mgmt:autoconfirm", async ({ ref }) => {
    const projectRef = requireRef(ref);

    const patch = await request(`/v1/projects/${projectRef}/config/auth`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mailer_autoconfirm: true }),
    });

    if (!patch.res.ok) {
      return {
        ok: false,
        status: patch.res.status,
        message: messageFor(patch.res.status, patch.data),
      };
    }

    const check = await request(`/v1/projects/${projectRef}/config/auth`);
    if (!check.res.ok) {
      return {
        ok: false,
        status: check.res.status,
        message: messageFor(check.res.status, check.data),
      };
    }

    return { ok: true, autoconfirm: check.data?.mailer_autoconfirm === true };
  });
}
