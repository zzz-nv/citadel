"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { loadConfig } from "@/lib/config";

export type NetworkStatus = "online" | "offline" | "reconnecting";

type NetworkContextValue = {
  status: NetworkStatus;
  isOnline: boolean;
  isOffline: boolean;
  isReconnecting: boolean;
  /** Increments every time connectivity is (re)established. Use as a remount key. */
  epoch: number;
  /** Force an immediate reachability check. Resolves true when reachable. */
  retry: () => Promise<boolean>;
};

const NetworkContext = createContext<NetworkContextValue | null>(null);

// How long a disconnect must last before we commit to the offline screen.
const OFFLINE_GRACE_MS = 2000;
// How often to re-probe while degraded. One tiny request every 5s is the cost
// of reliable recovery; it is not per-feature fetch spam.
const OFFLINE_POLL_MS = 5000;
const RECONNECT_BACKOFF_MS = [1000, 2000, 4000, 8000];
const PROBE_TIMEOUT_MS = 5000;

/**
 * Real reachability check. `navigator.onLine` only reports whether a network
 * interface exists, not whether the internet (or Supabase) is reachable, so a
 * probe is required to avoid getting stuck on "reconnecting" with a dead link.
 */
export async function probeReachability(
  timeoutMs = PROBE_TIMEOUT_MS
): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;

  const config = loadConfig();
  // No backend configured yet: never trap the user on an offline screen.
  if (!config) return true;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.supabaseUrl}/auth/v1/health`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        apikey: config.supabaseKey,
      },
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<NetworkStatus>(() =>
    typeof navigator !== "undefined" && navigator.onLine === false
      ? "offline"
      : "online"
  );
  const [epoch, setEpoch] = useState(0);

  // Mirror status in a ref so listeners and async callbacks always read the
  // current value instead of the value captured when they were registered.
  // This is what the previous implementation got wrong.
  const statusRef = useRef<NetworkStatus>(status);
  statusRef.current = status;

  const mountedRef = useRef(true);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffIndexRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    };
  }, []);

  const markOnline = useCallback(() => {
    if (!mountedRef.current) return;
    if (statusRef.current === "online") return;
    backoffIndexRef.current = 0;
    statusRef.current = "online";
    setStatus("online");
    // Signal to consumers (VoiceRoom key) that a fresh session is required.
    setEpoch((e) => e + 1);
  }, []);

  // Explicit user-initiated reconnect. Always starts a new epoch, even if we
  // already believe we are online, so a wedged connection is genuinely rebuilt.
  const forceReconnect = useCallback(() => {
    if (!mountedRef.current) return;
    backoffIndexRef.current = 0;
    statusRef.current = "online";
    setStatus("online");
    setEpoch((e) => e + 1);
  }, []);

  const markOffline = useCallback(() => {
    if (!mountedRef.current) return;
    if (statusRef.current === "offline") return;
    statusRef.current = "offline";
    setStatus("offline");
  }, []);

  const markReconnecting = useCallback(() => {
    if (!mountedRef.current) return;
    if (statusRef.current === "reconnecting") return;
    statusRef.current = "reconnecting";
    setStatus("reconnecting");
  }, []);

  // In-flight dedupe: repeated Retry clicks must not launch parallel probes,
  // each of which would bump `epoch` and trigger another rebuild.
  const retryInFlightRef = useRef<Promise<boolean> | null>(null);

  const retry = useCallback(async (): Promise<boolean> => {
    if (retryInFlightRef.current) return retryInFlightRef.current;

    const run = (async () => {
      try {
        const ok = await probeReachability();
        if (!mountedRef.current) return ok;
        if (ok) forceReconnect();
        return ok;
      } finally {
        retryInFlightRef.current = null;
      }
    })();

    retryInFlightRef.current = run;
    return run;
  }, [forceReconnect]);

  // Browser events. Registered exactly once; they read live state via refs.
  useEffect(() => {
    const clearGrace = () => {
      if (graceTimerRef.current) {
        clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
    };

    const onOnline = () => {
      clearGrace();
      if (statusRef.current === "online") return;
      // Ask the server before claiming we are back.
      markReconnecting();
      void retry();
    };

    const onOffline = () => {
      if (statusRef.current !== "online") return;
      clearGrace();
      // Short grace period so a blip during navigation doesn't flash the screen.
      graceTimerRef.current = setTimeout(() => markOffline(), OFFLINE_GRACE_MS);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      clearGrace();
    };
  }, [markOffline, markReconnecting, retry]);

  // Recovery loop. Runs whenever we are not confirmed online, so recovery works
  // even on platforms that never dispatch an `online` event.
  useEffect(() => {
    if (status === "online") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (cancelled) return;
      const delay =
        status === "reconnecting"
          ? RECONNECT_BACKOFF_MS[
              Math.min(backoffIndexRef.current, RECONNECT_BACKOFF_MS.length - 1)
            ]
          : OFFLINE_POLL_MS;
      backoffIndexRef.current += 1;
      timer = setTimeout(tick, delay);
    };

    const tick = async () => {
      if (cancelled) return;
      const ok = await probeReachability();
      if (cancelled) return;
      if (ok) {
        markOnline();
        return;
      }
      schedule();
    };

    timer = setTimeout(
      tick,
      status === "reconnecting" ? RECONNECT_BACKOFF_MS[0] : OFFLINE_POLL_MS
    );

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [status, markOnline]);

  const value: NetworkContextValue = {
    status,
    isOnline: status === "online",
    isOffline: status === "offline",
    isReconnecting: status === "reconnecting",
    epoch,
    retry,
  };
  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetworkStatus(): NetworkContextValue {
  const ctx = useContext(NetworkContext);
  if (!ctx) {
    throw new Error("useNetworkStatus must be used within a <NetworkProvider>");
  }
  return ctx;
}
