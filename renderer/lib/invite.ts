/**
 * Invite codes.
 *
 * A code carries exactly two things: the Supabase URL and the publishable key.
 * Both are public by design — the same values every client already uses. No
 * account, no token, no secret.
 */

export type Invite = {
  supabaseUrl: string;
  supabaseKey: string;
};

const URL_PATTERN = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i;

export function encodeInvite(config: Invite): string {
  const payload = JSON.stringify({
    v: 1,
    url: config.supabaseUrl,
    key: config.supabaseKey,
  });

  const base64 = btoa(unescape(encodeURIComponent(payload)));
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeInvite(code: string): Invite | null {
  try {
    const normalised = code.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalised + "=".repeat((4 - (normalised.length % 4)) % 4);
    const parsed = JSON.parse(decodeURIComponent(escape(atob(padded))));

    const supabaseUrl =
      typeof parsed?.url === "string" ? parsed.url.trim().replace(/\/+$/, "") : "";
    const supabaseKey = typeof parsed?.key === "string" ? parsed.key.trim() : "";

    if (!URL_PATTERN.test(supabaseUrl)) return null;
    if (!supabaseKey) return null;

    return { supabaseUrl, supabaseKey };
  } catch {
    return null;
  }
}
