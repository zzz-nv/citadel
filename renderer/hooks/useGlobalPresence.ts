"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export type GlobalStatus = "online" | "away" | "offline";

export type GlobalUser = {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  avatar_color: string;
  status: GlobalStatus;
  voiceChannel: string | null;
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
  isLocal: boolean;
};

type PresenceEntry = { status: "online" | "away"; voiceChannel: string | null; t: number };
type PresencePayload = { status?: string; voiceChannel?: string | null; t?: number };
type VoiceFlags = { isMuted: boolean; isDeafened: boolean; isScreenSharing: boolean };
type MyVoice = VoiceFlags & { voiceChannel: string | null };
// A room change learned from a broadcast before presence has confirmed it.
type Hint = { voiceChannel: string | null; t: number };

export type VoiceStateInput = VoiceFlags & {
  voiceChannel: string | null;
  /** true = deliberate leave (hang-up), skips the reconnect grace period. */
  immediate?: boolean;
};

const IDLE_TIMEOUT_MS = 20 * 60 * 1000;
const FLAG_COALESCE_MS = 250;      // max one flag broadcast per window
const LEAVE_GRACE_MS = 3000;       // ignore LiveKit reconnect blips
const PROVISIONAL_TTL_MS = 3000;   // how long a broadcast-only join may stand unconfirmed
const SYNC_RETRY_MS = 1500;
const SYNC_RETRY_MAX = 3;
const REPLY_MIN_GAP_MS = 1000;
const REPLY_JITTER_MS = 250;
const TRACK_RETRY_MS = 2000;
const NO_FLAGS: VoiceFlags = { isMuted: false, isDeafened: false, isScreenSharing: false };

// removeChannel is async; creating the same topic before it finishes can attach
// listeners to a dying channel. Every setup waits for the previous teardown.
let pendingRemoval: Promise<unknown> = Promise.resolve();

type Timers = Record<string, ReturnType<typeof setTimeout> | undefined>;
function clearT(timers: Timers, name: string) {
  const t = timers[name];
  if (t) clearTimeout(t);
  delete timers[name];
}
function setT(timers: Timers, name: string, fn: () => void, ms: number) {
  clearT(timers, name);
  timers[name] = setTimeout(() => {
    delete timers[name];
    fn();
  }, ms);
}

function sameMap(a: Record<string, string>, b: Record<string, string>) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

// One user can have several presence entries (two windows, or a stale entry from
// a dropped socket). Prefer the entry that is in voice, then the newest.
function pickWinner(metas: PresencePayload[]): PresencePayload | null {
  let best: PresencePayload | null = null;
  for (const m of metas) {
    if (!m?.status) continue;
    if (!best) { best = m; continue; }
    const bv = !!best.voiceChannel;
    const mv = !!m.voiceChannel;
    if (mv !== bv ? mv : (m.t ?? 0) > (best.t ?? 0)) best = m;
  }
  return best;
}

export function useGlobalPresence(currentUser: any) {
  const currentUserId: string | undefined = currentUser?.id;

  // ---- Render state ----
  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceEntry>>({});
  const [voiceRoomMap, setVoiceRoomMap] = useState<Record<string, string>>({}); // userId -> room (in voice only)
  const [voiceFlags, setVoiceFlags] = useState<Record<string, VoiceFlags>>({});
  const [myVoice, setMyVoice] = useState<MyVoice>({ voiceChannel: null, ...NO_FLAGS });
  const [myStatus, setMyStatus] = useState<"online" | "away">("online");

  // ---- Machinery (never drives rendering) ----
  const userIdRef = useRef<string | undefined>(currentUserId);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const joinedRef = useRef(false);

  // What we publish. `t` is a per-sender monotonic version stamped on every
  // transition and sent identically through track() and broadcast().
  const selfRef = useRef({ status: "online" as "online" | "away", voiceChannel: null as string | null, t: 0 });
  const lastStampRef = useRef(0);
  const flagsRef = useRef<VoiceFlags>({ ...NO_FLAGS });
  const lastFlagSentRef = useRef(0);
  const lastReplyAtRef = useRef(0);

  // Receive side
  const presenceRef = useRef<Record<string, PresenceEntry>>({});
  const hintsRef = useRef<Record<string, Hint>>({});        // broadcast state newer than presence
  const latestTsRef = useRef<Record<string, number>>({});   // highest t seen per user, any channel
  const expiredTsRef = useRef<Record<string, number>>({});  // join hints that timed out unconfirmed
  const effectiveRef = useRef<Record<string, string>>({});
  const flagsSeenRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Timers>({});

  useEffect(() => {
    userIdRef.current = currentUserId;
  }, [currentUserId]);

  // 1. Profiles
  useEffect(() => {
    const fetchProfiles = async () => {
      const { data } = await supabase.from("profiles").select("*");
      if (data) setAllProfiles(data);
    };
    fetchProfiles();
  }, []);

  // ---- Sender ----
  // Strictly increasing even if the system clock steps backwards.
  const stamp = useCallback(() => {
    const t = Math.max(Date.now(), lastStampRef.current + 1);
    lastStampRef.current = t;
    selfRef.current.t = t;
    return t;
  }, []);

  const syncMyVoice = useCallback(() => {
    const next: MyVoice = { voiceChannel: selfRef.current.voiceChannel, ...flagsRef.current };
    setMyVoice((prev) =>
      prev.voiceChannel === next.voiceChannel &&
      prev.isMuted === next.isMuted &&
      prev.isDeafened === next.isDeafened &&
      prev.isScreenSharing === next.isScreenSharing
        ? prev
        : next
    );
  }, []);

  // Authoritative path (slow to replicate, survives for late joiners, cleared on
  // disconnect). Sends the current payload whole and never re-stamps, so a retry
  // carries the same t as the broadcast of the same transition.
  const flushTrack = useCallback(() => {
    const ch = channelRef.current;
    if (!ch || !joinedRef.current) return;
    const retry = () => setT(timersRef.current, "track", flushTrack, TRACK_RETRY_MS);
    ch.track({ ...selfRef.current })
      .then((res) => { if (res !== "ok") retry(); })
      .catch(retry);
  }, []);

  // Fast path (UI). Always a full snapshot: room + t + flags. Sent on join,
  // switch, leave, flag changes and snapshot replies.
  const broadcastVoice = useCallback(() => {
    clearT(timersRef.current, "flags");
    const ch = channelRef.current;
    const me = userIdRef.current;
    if (!ch || !joinedRef.current || !me) return;
    lastFlagSentRef.current = Date.now();
    const s = selfRef.current;
    ch.send({
      type: "broadcast",
      event: "voice_state",
      payload: {
        user_id: me,
        voiceChannel: s.voiceChannel,
        t: s.t,
        ...(s.voiceChannel ? flagsRef.current : NO_FLAGS),
      },
    }).catch(() => {});
  }, []);

  // Leading + trailing coalescing for flag-only changes.
  const scheduleFlags = useCallback(() => {
    if (!selfRef.current.voiceChannel || timersRef.current.flags) return;
    const wait = FLAG_COALESCE_MS - (Date.now() - lastFlagSentRef.current);
    if (wait <= 0) broadcastVoice();
    else setT(timersRef.current, "flags", broadcastVoice, wait);
  }, [broadcastVoice]);

  const sendSyncRequest = useCallback(() => {
    const ch = channelRef.current;
    const me = userIdRef.current;
    if (!ch || !joinedRef.current || !me) return;
    ch.send({ type: "broadcast", event: "voice_sync_request", payload: { user_id: me } }).catch(() => {});
  }, []);

  // Only clients in voice answer, throttled and jittered.
  const scheduleReply = useCallback(() => {
    if (!selfRef.current.voiceChannel || timersRef.current.reply) return;
    const gap = Math.max(0, REPLY_MIN_GAP_MS - (Date.now() - lastReplyAtRef.current));
    setT(
      timersRef.current,
      "reply",
      () => {
        lastReplyAtRef.current = Date.now();
        if (selfRef.current.voiceChannel) broadcastVoice();
      },
      gap + Math.random() * REPLY_JITTER_MS
    );
  }, [broadcastVoice]);

  // ---- Receiver ----
  // Effective room per user: a broadcast hint wins only while it is newer than
  // what presence reports; otherwise presence is the truth.
  const recompute = useCallback(() => {
    const next: Record<string, string> = {};
    const ids = new Set([...Object.keys(presenceRef.current), ...Object.keys(hintsRef.current)]);
    ids.forEach((id) => {
      const p = presenceRef.current[id];
      const h = hintsRef.current[id];
      const room = h && h.t > (p?.t ?? 0) ? h.voiceChannel : (p?.voiceChannel ?? null);
      if (room) next[id] = room;
    });

    const prev = effectiveRef.current;
    effectiveRef.current = next;
    setVoiceRoomMap((cur) => (sameMap(cur, next) ? cur : next));

    const gone = Object.keys(prev).filter((id) => !next[id]);
    if (gone.length) {
      gone.forEach((id) => flagsSeenRef.current.delete(id));
      setVoiceFlags((cur) => {
        const copy = { ...cur };
        gone.forEach((id) => delete copy[id]);
        return copy;
      });
    }
  }, []);

  // A provisional join that presence never confirmed: drop it, fall back to
  // presence, and remember it so later flag broadcasts can't resurrect it.
  const expireHint = useCallback(
    (id: string) => {
      const h = hintsRef.current[id];
      if (!h) return;
      expiredTsRef.current[id] = h.t;
      delete hintsRef.current[id];
      const pt = presenceRef.current[id]?.t;
      if (pt === undefined) delete latestTsRef.current[id];
      else latestTsRef.current[id] = pt;
      recompute();
    },
    [recompute]
  );

  const startSyncRetry = useCallback(() => {
    let attempts = 0;
    const tick = () => {
      const me = userIdRef.current;
      const missing = Object.keys(effectiveRef.current).some(
        (id) => id !== me && !flagsSeenRef.current.has(id)
      );
      if (!missing || attempts >= SYNC_RETRY_MAX) return;
      attempts += 1;
      sendSyncRequest();
      setT(timersRef.current, "sync", tick, SYNC_RETRY_MS);
    };
    setT(timersRef.current, "sync", tick, SYNC_RETRY_MS);
  }, [sendSyncRequest]);

  // ---- Public API: called by AppShell ----
  // Merge one profile row (or a partial patch) into the list this hook renders.
  // Used for optimistic local saves and for the profiles realtime subscription,
  // so the members list, voice tiles and popouts never need a restart.
  const patchProfile = useCallback((row: any) => {
    if (!row?.id) return;
    setAllProfiles((prev) => {
      const index = prev.findIndex((p) => p.id === row.id);
      if (index === -1) return [...prev, row];
      const merged = { ...prev[index], ...row };
      const next = [...prev];
      next[index] = merged;
      return next;
    });
  }, []);

  const removeProfile = useCallback((id: string) => {
    if (!id) return;
    setAllProfiles((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const leaveVoice = useCallback(() => {
    clearT(timersRef.current, "grace");
    clearT(timersRef.current, "flags");
    if (selfRef.current.voiceChannel !== null) {
      selfRef.current.voiceChannel = null; // clear the room only, never untrack()
      stamp();
      broadcastVoice(); // receivers apply a leave instantly
      flushTrack();     // same t
    }
    syncMyVoice();
  }, [stamp, broadcastVoice, flushTrack, syncMyVoice]);

  const setVoiceState = useCallback(
    (input: VoiceStateInput) => {
      const flags: VoiceFlags = {
        isMuted: !!input.isMuted,
        isDeafened: !!input.isDeafened,
        isScreenSharing: !!input.isScreenSharing,
      };
      const f = flagsRef.current;
      const flagsChanged =
        f.isMuted !== flags.isMuted ||
        f.isDeafened !== flags.isDeafened ||
        f.isScreenSharing !== flags.isScreenSharing;
      flagsRef.current = flags;

      const room = input.voiceChannel ?? null;
      const self = selfRef.current;

      if (room) {
        clearT(timersRef.current, "grace"); // a reconnect cancels a pending leave
        if (self.voiceChannel !== room) {
          // Join or switch: one stamp, two transports.
          self.voiceChannel = room;
          stamp();
          broadcastVoice(); // fast: others show us now (provisional)
          flushTrack();     // authoritative: confirms with the same t
        } else if (flagsChanged) {
          scheduleFlags();
        }
      } else if (self.voiceChannel) {
        if (input.immediate) {
          leaveVoice();
          return;
        }
        // Not a deliberate hang-up: likely a LiveKit blip or a room switch in progress.
        if (!timersRef.current.grace) setT(timersRef.current, "grace", leaveVoice, LEAVE_GRACE_MS);
        if (flagsChanged) scheduleFlags();
      }
      syncMyVoice();
    },
    [stamp, broadcastVoice, flushTrack, scheduleFlags, leaveVoice, syncMyVoice]
  );

  // 2. Status flips: new version, same full payload
  useEffect(() => {
    selfRef.current.status = myStatus;
    stamp();
    flushTrack();
  }, [myStatus, stamp, flushTrack]);

  // 3. The socket
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    const timers = timersRef.current;

    const start = async () => {
      await pendingRemoval;
      if (cancelled) return;

      const ch = supabase.channel("app_presence", {
        // Our own state is applied locally, so no echo is needed.
        config: { presence: { key: currentUserId }, broadcast: { self: false } },
      });
      channel = ch;

      ch.on("presence", { event: "sync" }, () => {
        const state = ch.presenceState() as unknown as Record<string, PresencePayload[]>;
        const next: Record<string, PresenceEntry> = {};
        for (const [key, metas] of Object.entries(state)) {
          const w = pickWinner(metas);
          if (w) {
            next[key] = {
              status: w.status === "away" ? "away" : "online",
              voiceChannel: w.voiceChannel ?? null,
              t: w.t ?? 0,
            };
          }
        }
        presenceRef.current = next;
        setPresenceMap(next);

        for (const id of Object.keys(next)) {
          const pt = next[id].t;
          if (pt > (latestTsRef.current[id] ?? 0)) latestTsRef.current[id] = pt;

          // Presence caught up with a broadcast hint: confirmed, drop hint + timer.
          const h = hintsRef.current[id];
          if (h && pt >= h.t) {
            delete hintsRef.current[id];
            clearT(timers, `hint:${id}`);
          }
          const ex = expiredTsRef.current[id];
          if (ex !== undefined && pt >= ex) delete expiredTsRef.current[id];
        }

        // Users that left presence: forget them, except a live provisional join
        // (their presence entry may simply not have replicated yet).
        for (const id of Object.keys(latestTsRef.current)) {
          if (next[id]) continue;
          const h = hintsRef.current[id];
          if (h && h.voiceChannel) continue;
          delete hintsRef.current[id];
          delete latestTsRef.current[id];
          delete expiredTsRef.current[id];
          clearT(timers, `hint:${id}`);
        }

        recompute();
      });

      ch.on("broadcast", { event: "voice_state" }, ({ payload }) => {
        const id: string | undefined = payload?.user_id;
        if (!id || id === userIdRef.current) return;

        const t = typeof payload.t === "number" ? payload.t : 0;
        if (t < (latestTsRef.current[id] ?? 0)) return; // older than what we already have
        latestTsRef.current[id] = t;

        const room =
          typeof payload.voiceChannel === "string" && payload.voiceChannel ? payload.voiceChannel : null;

        // Flags
        if (room) {
          flagsSeenRef.current.add(id);
          const nf: VoiceFlags = {
            isMuted: !!payload.isMuted,
            isDeafened: !!payload.isDeafened,
            isScreenSharing: !!payload.isScreenSharing,
          };
          setVoiceFlags((prev) => {
            const p = prev[id];
            if (p && p.isMuted === nf.isMuted && p.isDeafened === nf.isDeafened && p.isScreenSharing === nf.isScreenSharing) {
              return prev;
            }
            return { ...prev, [id]: nf };
          });
        } else {
          flagsSeenRef.current.delete(id);
          setVoiceFlags((prev) => {
            if (!(id in prev)) return prev;
            const copy = { ...prev };
            delete copy[id];
            return copy;
          });
        }

        // Room: presence already at (or past) this version means no hint is needed.
        const p = presenceRef.current[id];
        if (p && p.t >= t) { recompute(); return; }
        // Already timed out unconfirmed at this version: don't resurrect it.
        if (t <= (expiredTsRef.current[id] ?? -1)) { recompute(); return; }

        const ex = hintsRef.current[id];
        if (!ex || ex.t !== t || ex.voiceChannel !== room) {
          hintsRef.current[id] = { voiceChannel: room, t };
          if (room) setT(timers, `hint:${id}`, () => expireHint(id), PROVISIONAL_TTL_MS); // joins are provisional
          else clearT(timers, `hint:${id}`);                                              // leaves apply as-is
        }
        recompute();
      });

      ch.on("broadcast", { event: "voice_sync_request" }, ({ payload }) => {
        if (!payload?.user_id || payload.user_id === userIdRef.current) return;
        scheduleReply();
      });

      ch.subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          // Runs on every (re)join: re-assert our state, then ask for everyone else's.
          joinedRef.current = true;
          stamp();
          flushTrack();
          if (selfRef.current.voiceChannel) broadcastVoice();
          sendSyncRequest();
          startSyncRetry();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          joinedRef.current = false;
        }
      });

      channelRef.current = ch;
    };

    void start();

    return () => {
      cancelled = true;
      joinedRef.current = false;
      channelRef.current = null;
      clearT(timers, "sync");
      clearT(timers, "reply");
      clearT(timers, "track");
      Object.keys(timers).filter((k) => k.startsWith("hint:")).forEach((k) => clearT(timers, k));
      presenceRef.current = {};
      hintsRef.current = {};
      latestTsRef.current = {};
      expiredTsRef.current = {};
      effectiveRef.current = {};
      flagsSeenRef.current.clear();
      setPresenceMap({});
      setVoiceRoomMap({});
      setVoiceFlags({});
      if (channel) pendingRemoval = supabase.removeChannel(channel).catch(() => {});
    };
  }, [currentUserId, stamp, flushTrack, broadcastVoice, sendSyncRequest, scheduleReply, startSyncRetry, recompute, expireHint]);

  // 4. Idle timer (throttled; being in a call counts as active)
  useEffect(() => {
    if (!currentUserId) return;
    const timers = timersRef.current;
    let lastReset = 0;

    const arm = () => {
      setT(
        timers,
        "idle",
        () => {
          if (selfRef.current.voiceChannel) { arm(); return; }
          setMyStatus("away");
        },
        IDLE_TIMEOUT_MS
      );
    };
    const onActivity = () => {
      const now = Date.now();
      if (selfRef.current.status === "away") setMyStatus("online");
      else if (now - lastReset < 1000) return;
      lastReset = now;
      arm();
    };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    arm();
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      clearT(timers, "idle");
    };
  }, [currentUserId]);

  // 5. Clear every timer on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.keys(timers).forEach((k) => clearT(timers, k));
    };
  }, []);

  // 6. Merge: status from presence, room from presence-or-fresher-hint, flags only while in voice
  const users = useMemo<GlobalUser[]>(() => {
    const statusOrder = { online: 0, away: 1, offline: 2 };
    return allProfiles
      .map<GlobalUser>((p) => {
        const isLocal = !!currentUserId && p.id === currentUserId;
        const presence = presenceMap[p.id];

        const voiceChannel = isLocal ? myVoice.voiceChannel : voiceRoomMap[p.id] ?? null;
        const flags: VoiceFlags = !voiceChannel
          ? NO_FLAGS
          : isLocal
            ? myVoice
            : voiceFlags[p.id] ?? NO_FLAGS;

        // A user announced via broadcast whose presence hasn't arrived yet is online.
        const status: GlobalStatus =
          presence?.status ?? (!isLocal && voiceChannel ? "online" : "offline");

        return {
          user_id: p.id,
          username: p.username,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          avatar_color: p.avatar_color || "bg-accent",
          status,
          voiceChannel,
          isMuted: flags.isMuted,
          isDeafened: flags.isDeafened,
          isScreenSharing: flags.isScreenSharing,
          isLocal,
        };
      })
      .sort((a, b) => {
        const diff = statusOrder[a.status] - statusOrder[b.status];
        if (diff !== 0) return diff;
        return (a.display_name || a.username || "").localeCompare(b.display_name || b.username || "");
      });
  }, [allProfiles, presenceMap, voiceRoomMap, voiceFlags, myVoice, currentUserId]);

  return { users, setVoiceState, patchProfile, removeProfile };
}