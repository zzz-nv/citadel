"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { MicOff } from "lucide-react";
import { supabase } from "@/lib/supabase";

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
  const [remoteUsers, setRemoteUsers] = useState<any[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const trackPresenceRef = useRef(trackPresence);
  trackPresenceRef.current = trackPresence;

  useEffect(() => {
    let cancelled = false;
    const channelName = `voice_presence:${roomName}`;
    const expectedTopic = `realtime:${channelName}`;

    const existing = supabase.getChannels().find((c) => c.topic === expectedTopic);

    if (existing) {
      channelRef.current = existing;
      const state = existing.presenceState();
      setRemoteUsers(Object.values(state).flat());
      return () => {};
    }

    const channel = supabase.channel(channelName, {
      config: { presence: { key: currentUser.id } },
    });

    channel.on("presence", { event: "sync" }, () => {
      if (cancelled) return;
      const state = channel.presenceState();
      setRemoteUsers(Object.values(state).flat());
    });

    channel.subscribe((status) => {
      if (cancelled) return;
      if (status === "SUBSCRIBED" && trackPresenceRef.current) {
        channel.track({
          user_id: currentUser.id,
          username: currentUser.user_metadata?.username || "User",
          isMuted: false,
        }).catch(console.error);
      }
    });

    channelRef.current = channel;

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomName, currentUser.id]);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;
    if (trackPresence) {
      channel.track({
        user_id: currentUser.id,
        username: currentUser.user_metadata?.username || "User",
        isMuted,
      }).catch(console.error);
    } else {
      channel.untrack().catch(console.error);
    }
  }, [trackPresence, currentUser.id, currentUser.user_metadata?.username, isMuted]);

  const allUsers = useMemo(() => {
    const users = remoteUsers.filter((u) => u.user_id !== currentUser.id);

    if (trackPresence) {
      users.unshift({
        user_id: currentUser.id,
        username: currentUser.user_metadata?.username || "User",
        isMuted,
        isLocal: true,
      });
    }

    return users;
  }, [remoteUsers, trackPresence, isMuted, currentUser]);

  if (allUsers.length === 0) return null;

  return (
    <ul className="ml-10 mt-2 space-y-3">
      {allUsers.map((u: any) => (
        <li
          key={u.user_id}
          // CHANGED: All names are text-main (white) now.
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