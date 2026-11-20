/**
 * Backend settings for this computer.
 *
 * These are deliberately NOT prefixed with `citadel_`. The Developer tab's
 * "Clear Cache & Reload" wipes every `citadel_*` key, and the saved backend
 * has to survive that. Only the Danger zone reset deletes these.
 */

export type SetupConfig = {
  supabaseUrl: string;
  supabaseKey: string;
  livekitUrl?: string;
};

export const CONFIG_KEY = "setup_config_v1";
export const COMPLETE_KEY = "setup_complete_v1";
export const VERIFIED_KEY = "setup_verified_v1";
export const REPAIR_KEY = "setup_repair_v1";
export const DEV_NEW_INSTALL_KEY = "setup_dev_new_install_v1";

const isDevelopment = process.env.NODE_ENV === "development";

type SetupComplete = {
  url: string;
  verifiedAt: string;
};

const trimUrl = (value: unknown): string =>
  typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";

function readJson<T>(key: string): T | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** What the user saved on this computer. Used by the setup gate. */
export function readStoredConfig(): SetupConfig | null {
  const parsed = readJson<Partial<SetupConfig>>(CONFIG_KEY);
  if (!parsed) return null;

  const supabaseUrl = trimUrl(parsed.supabaseUrl);
  const supabaseKey =
    typeof parsed.supabaseKey === "string" ? parsed.supabaseKey.trim() : "";

  if (!supabaseUrl || !supabaseKey) return null;

  return {
    supabaseUrl,
    supabaseKey,
    livekitUrl: trimUrl(parsed.livekitUrl) || undefined,
  };
}

/**
 * Development only: pretend this computer has never been set up. It ignores
 * the .env fallback and makes the setup gate insist on the wizard, without
 * deleting the saved settings.
 */
export function isDevNewInstall(): boolean {
  if (!isDevelopment || typeof window === "undefined") return false;

  try {
    return localStorage.getItem(DEV_NEW_INSTALL_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDevNewInstall(on: boolean): void {
  if (!isDevelopment || typeof window === "undefined") return;

  if (on) localStorage.setItem(DEV_NEW_INSTALL_KEY, "1");
  else localStorage.removeItem(DEV_NEW_INSTALL_KEY);
}

/**
 * Development only: lets `npm run next:dev` use the keys already in
 * renderer/.env.local instead of retyping them on every test. Production
 * builds contain no env values, and this is never treated as a finished
 * setup — it only saves typing in the wizard.
 */
export function devConfig(): SetupConfig | null {
  if (!isDevelopment || isDevNewInstall()) return null;

  const supabaseUrl = trimUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ""
  ).trim();

  if (!supabaseUrl || !supabaseKey) return null;

  return {
    supabaseUrl,
    supabaseKey,
    livekitUrl: trimUrl(process.env.NEXT_PUBLIC_LIVEKIT_URL) || undefined,
  };
}

/**
 * Saved settings, falling back to the dev env. `supabase.ts` builds its client
 * from this, so it must never return a half-filled config.
 */
export function loadConfig(): SetupConfig | null {
  return readStoredConfig() ?? devConfig();
}

export function saveConfig(config: SetupConfig): void {
  if (typeof window === "undefined") return;

  localStorage.setItem(
    CONFIG_KEY,
    JSON.stringify({
      supabaseUrl: trimUrl(config.supabaseUrl),
      supabaseKey: config.supabaseKey.trim(),
      livekitUrl: trimUrl(config.livekitUrl) || undefined,
    })
  );
}

export function clearConfig(): void {
  if (typeof window === "undefined") return;

  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(COMPLETE_KEY);
  localStorage.removeItem(VERIFIED_KEY);
  localStorage.removeItem(REPAIR_KEY);
}

/**
 * True only when settings were saved AND a setup run finished against that
 * exact project. A stale flag from a different URL does not count.
 */
export function isSetupComplete(): boolean {
  if (isDevNewInstall()) return false;

  const stored = readStoredConfig();
  if (!stored) return false;

  const done = readJson<SetupComplete>(COMPLETE_KEY);
  return !!done && trimUrl(done.url) === stored.supabaseUrl;
}

export function markSetupComplete(url: string): void {
  if (typeof window === "undefined") return;

  const record: SetupComplete = {
    url: trimUrl(url),
    verifiedAt: new Date().toISOString(),
  };

  localStorage.setItem(COMPLETE_KEY, JSON.stringify(record));
}

/**
 * True once the first run passed the voice and upload check. The app does not
 * open before this — it is the last gate.
 */
export function isSetupVerified(): boolean {
  if (isDevNewInstall()) return false;

  const stored = readStoredConfig();
  if (!stored) return false;

  const done = readJson<SetupComplete>(VERIFIED_KEY);
  return !!done && trimUrl(done.url) === stored.supabaseUrl;
}

export function markSetupVerified(url: string): void {
  if (typeof window === "undefined") return;

  const record: SetupComplete = {
    url: trimUrl(url),
    verifiedAt: new Date().toISOString(),
  };

  localStorage.setItem(VERIFIED_KEY, JSON.stringify(record));
}

export function clearSetupVerified(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(VERIFIED_KEY);
}

/**
 * Set by the check page when it fails, so the wizard may run against a project
 * that already has accounts — the one exception to the "already a Citadel"
 * guard. Only for the project this device is already configured with.
 */
export function isRepairMode(): boolean {
  if (typeof window === "undefined") return false;

  try {
    return localStorage.getItem(REPAIR_KEY) === "1";
  } catch {
    return false;
  }
}

export function setRepairMode(on: boolean): void {
  if (typeof window === "undefined") return;

  if (on) localStorage.setItem(REPAIR_KEY, "1");
  else localStorage.removeItem(REPAIR_KEY);
}
