"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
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

type PresenceEntry = { status: "online" | "away" };
type VoiceEntry = { voiceChannel: string | null; isMuted: boolean; isDeafened: boolean; isScreenSharing: boolean };

const IDLE_TIMEOUT_MS = 20 * 60 * 1000;

export function useGlobalPresence(currentUser: any) {
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceEntry>>({});
  const [voiceMap, setVoiceMap] = useState<Record<string, VoiceEntry>>({});
  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [myStatus, setMyStatus] = useState<"online" | "away">("online");

  const currentUserId = currentUser?.id;
  const channelRef = useRef<any>(null);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const statusRef = useRef(myStatus);
  statusRef.current = myStatus;

  // 1. Fetch Profiles
  useEffect(() => {
    const fetchProfiles = async () => {
      const { data } = await supabase.from("profiles").select("*");
      if (data) setAllProfiles(data);
    };
    fetchProfiles();
  }, []);

  // 2. The Global Socket )
  useEffect(() => {
    if (!currentUserId) return;

      const channel = supabase.channel("app_presence", {
      config: { 
        presence: { key: currentUserId },
        broadcast: { self: true } 
      },
    });

    channel.on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, any[]>;
      const next: Record<string, PresenceEntry> = {};
      Object.entries(state).forEach(([key, presences]) => {
        const first = presences[0];
        if (first?.status) {
          next[key] = { status: first.status };
        }
      });
      setPresenceMap(next);
    });

    // Listen for Voice Updates (Fire-and-forget broadcast)
    channel.on("broadcast", { event: "voice_state" }, (message) => {
      const { user_id, voiceChannel, isMuted, isDeafened, isScreenSharing } = message.payload;
      if (!user_id) return;
      setVoiceMap((prev) => ({
        ...prev,
        [user_id]: { voiceChannel, isMuted, isDeafened, isScreenSharing },
      }));
    });

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ status: statusRef.current });
      }
    });

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [currentUserId]);

  // 3. Broadcast Voice State (Called by AppShell)
  const broadcastVoiceState = useCallback((state: Omit<VoiceEntry, "user_id">) => {
    if (channelRef.current?.state !== "joined") return;
    channelRef.current.send({
      type: "broadcast",
      event: "voice_state",
      payload: { user_id: currentUserId, ...state },
    }).catch(console.error);
  }, [currentUserId]);

  // 4. Update Online/Offline Status
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || channel.state !== "joined") return;
    channel.track({ status: myStatus }).catch(console.error);
  }, [myStatus]);

  // 5. Idle Timer
  useEffect(() => {
    if (!currentUserId) return;
    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => setMyStatus("away"), IDLE_TIMEOUT_MS);
    };
    const onActivity = () => {
      if (statusRef.current === "away") setMyStatus("online");
      resetIdleTimer();
    };
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    resetIdleTimer();
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [currentUserId]);

  // 6. Merge Presence (Status) + Voice Map
  const users = useMemo<GlobalUser[]>(() => {
    const statusOrder = { online: 0, away: 1, offline: 2 };
    return allProfiles
      .map<GlobalUser>((p) => {
        const isLocal = p.id === currentUserId;
        const voice = voiceMap[p.id] || { voiceChannel: null, isMuted: false, isDeafened: false, isScreenSharing: false };
        
        return {
          user_id: p.id,
          username: p.username,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          avatar_color: p.avatar_color || "bg-accent",
          status: (presenceMap[p.id]?.status as GlobalStatus) || "offline",
          voiceChannel: voice.voiceChannel,
          isMuted: voice.isMuted,
          isDeafened: voice.isDeafened,
          isScreenSharing: voice.isScreenSharing,
          isLocal,
        };
      })
      .sort((a, b) => {
        const diff = statusOrder[a.status] - statusOrder[b.status];
        if (diff !== 0) return diff;
        return (a.display_name || a.username || "").localeCompare(b.display_name || b.username || "");
      });
  }, [allProfiles, presenceMap, voiceMap, currentUserId]);

  return { users, broadcastVoiceState };
}