"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { MicOff } from "lucide-react";
import { supabase } from "@/lib/supabase";

type PresenceMeta = {
  user_id: string;
  username: string;
  isMuted: boolean;
};

type MuteBroadcast = {
  user_id?: string;
  username?: string;
  isMuted?: boolean;
};

type VoiceUser = {
  user_id: string;
  username: string;
  isMuted: boolean;
  isLocal?: boolean;
};

// Presence is only used for the roster (who is in the room). It is NOT used for
// mute changes: Supabase allows at most 5 presence updates per client per 30s
// (track + untrack both count) and closes the channel with
// "ClientPresenceRateLimitReached" beyond that. When the channel closes, the
// server drops this client's presence, so everyone else sees them disappear
// while their LiveKit audio keeps working. Mute changes go over Broadcast.
export function VoicePresence({
  roomName,
  currentUser,
  trackPresence,
  isMuted,
}: {
  roomName: string;
  currentUser: any;
  trackPresence: boolean;
  isMuted: boolean;
}) {
  const [remoteUsers, setRemoteUsers] = useState<PresenceMeta[]>([]);
  const [muteOverrides, setMuteOverrides] = useState<Record<string, boolean>>({});
  const channelRef = useRef<RealtimeChannel | null>(null);

  const trackPresenceRef = useRef(trackPresence);
  trackPresenceRef.current = trackPresence;

  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  // True only while this instance has an actual presence entry in this channel.
  const wasTrackingRef = useRef(false);
  // Last mute value we broadcast, so we never send duplicates.
  const lastBroadcastMuteRef = useRef<boolean | null>(null);
  // Presence keys seen on the previous sync, to detect newly arrived peers.
  const knownPresenceKeysRef = useRef<Set<string>>(new Set());

  const username: string = currentUser.user_metadata?.username || "User";
  const currentUserId: string = currentUser.id;

  useEffect(() => {
    let cancelled = false;
    const channelName = `voice_presence:${roomName}`;

    wasTrackingRef.current = false;
    lastBroadcastMuteRef.current = null;
    knownPresenceKeysRef.current = new Set();

    const channel = supabase.channel(channelName, {
      config: { presence: { key: currentUserId } },
    });

    const broadcastMute = (muted: boolean) => {
      if (channel.state !== "joined") return;
      lastBroadcastMuteRef.current = muted;
      channel
        .send({
          type: "broadcast",
          event: "mute",
          payload: { user_id: currentUserId, username, isMuted: muted },
        })
        .catch(console.error);
    };

    channel.on("presence", { event: "sync" }, () => {
      if (cancelled) return;

      const state = channel.presenceState() as Record<string, PresenceMeta[]>;
      const keys = Object.keys(state);
      const newKeys = keys.filter((k) => !knownPresenceKeysRef.current.has(k));
      knownPresenceKeysRef.current = new Set(keys);

      setRemoteUsers(Object.values(state).flat());

      // Someone new showed up: replay our mute state, because mute changes
      // travel by broadcast and the newcomer missed the earlier ones.
      if (newKeys.length > 0 && wasTrackingRef.current) {
        broadcastMute(isMutedRef.current);
      }
    });

    // Mute state updates. Broadcast is fire-and-forget and not rate limited the
    // way presence is, so this is safe to call on every toggle.
    channel.on("broadcast", { event: "mute" }, (message) => {
      if (cancelled) return;
      const payload = message.payload as MuteBroadcast | undefined;
      if (!payload?.user_id || typeof payload.isMuted !== "boolean") return;
      if (payload.user_id === currentUserId) return;

      const { user_id, isMuted: muted } = payload;
      setMuteOverrides((prev) =>
        prev[user_id] === muted ? prev : { ...prev, [user_id]: muted },
      );
    });

    channel.subscribe((status) => {
      if (cancelled) return;

      if (status === "SUBSCRIBED" && trackPresenceRef.current) {
        // Exactly one presence write per join. The payload carries the mute
        // state as it was at join time; later changes use broadcast.
        wasTrackingRef.current = true;
        lastBroadcastMuteRef.current = isMutedRef.current;
        channel
          .track({
            user_id: currentUserId,
            username,
            isMuted: isMutedRef.current,
          })
          .catch(console.error);
      }

      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        console.warn(`[presence] ${channelName} -> ${status}`);
      }
    });

    channelRef.current = channel;

    return () => {
      cancelled = true;
      wasTrackingRef.current = false;
      lastBroadcastMuteRef.current = null;
      knownPresenceKeysRef.current = new Set();
      
      // Immediately remove the channel
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomName, currentUserId, username]);

  // Join / leave only: one track() when entering the room, one untrack() when
  // leaving. Never called for mute changes (that is what tripped the limit).
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;

    if (!trackPresence) {
      if (wasTrackingRef.current) {
        wasTrackingRef.current = false;
        lastBroadcastMuteRef.current = null;
        channel.untrack().catch(console.error);
      }
      return;
    }

    if (wasTrackingRef.current) return;
    // Not joined yet: the subscribe callback will do the initial track().
    if (channel.state !== "joined") return;

    wasTrackingRef.current = true;
    lastBroadcastMuteRef.current = isMutedRef.current;
    channel
      .track({
        user_id: currentUserId,
        username,
        isMuted: isMutedRef.current,
      })
      .catch(console.error);
  }, [trackPresence, currentUserId, username]);

  // Mute changes for the room we are actually in.
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !trackPresence || !wasTrackingRef.current) return;
    if (lastBroadcastMuteRef.current === isMuted) return;

    const timeout = setTimeout(() => {
      if (channel.state !== "joined") return;
      lastBroadcastMuteRef.current = isMuted;
      channel
        .send({
          type: "broadcast",
          event: "mute",
          payload: { user_id: currentUserId, username, isMuted },
        })
        .catch(console.error);
    }, 120);

    return () => clearTimeout(timeout);
  }, [isMuted, trackPresence, currentUserId, username]);

  const allUsers = useMemo<VoiceUser[]>(() => {
    const users: VoiceUser[] = remoteUsers
      .filter((u) => u.user_id !== currentUserId)
      .map((u) => ({
        user_id: u.user_id,
        username: u.username,
        // Broadcast overrides the presence snapshot, which goes stale as soon
        // as someone mutes after joining.
        isMuted: muteOverrides[u.user_id] ?? u.isMuted,
      }));

    if (trackPresence) {
      users.unshift({
        user_id: currentUserId,
        username,
        isMuted,
        isLocal: true,
      });
    }

    return users;
  }, [remoteUsers, muteOverrides, trackPresence, isMuted, currentUserId, username]);

  if (allUsers.length === 0) return null;

  return (
    <ul className="ml-10 mt-2 space-y-3">
      {allUsers.map((u) => (
        <li
          key={u.user_id}
          className="flex items-center text-base text-main min-w-0"
        >
          <div className="w-8 h-8 rounded-full bg-accent mr-3 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
            {(u.username || "?")[0].toUpperCase()}
          </div>
          <span className="truncate">{u.username}</span>
          {u.isMuted && (
            <MicOff className="w-4 h-4 ml-auto text-red-400 flex-shrink-0" />
          )}
        </li>
      ))}
    </ul>
  );
}
