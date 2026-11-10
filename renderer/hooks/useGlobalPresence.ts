"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  isLocal: boolean;
};

type PresenceEntry = { status: "online" | "away"; voiceChannel: string | null };

const IDLE_TIMEOUT_MS = 20 * 60 * 1000;

export function useGlobalPresence(currentUser: any, activeVoiceChannel: string | null) {
  const [presenceMap, setPresenceMap] = useState<Record<string, PresenceEntry>>({});
  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [myStatus, setMyStatus] = useState<"online" | "away">("online");

  const currentUserId = currentUser?.id;
  const channelRef = useRef<any>(null);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);
  const statusRef = useRef(myStatus);
  statusRef.current = myStatus;
  const inVoiceRef = useRef(!!activeVoiceChannel);
  inVoiceRef.current = !!activeVoiceChannel;
  const voiceChannelRef = useRef(activeVoiceChannel);
  voiceChannelRef.current = activeVoiceChannel;

  useEffect(() => {
    // `currentUser` is passed as null while offline, so this hook performs no
    // requests and opens no realtime channel in that state.
    if (!currentUserId) return;

    const fetchProfiles = async () => {
      const { data } = await supabase.from("profiles").select("*");
      if (data) setAllProfiles(data);
    };
    fetchProfiles();
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase.channel("app_presence", {
      config: { presence: { key: currentUserId } },
    });

    channel.on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, any[]>;
      const next: Record<string, PresenceEntry> = {};
      Object.entries(state).forEach(([key, presences]) => {
        const first = presences[0];
        if (first?.status) {
          next[key] = {
            status: first.status,
            voiceChannel: first.voiceChannel || null,
          };
        }
      });
      setPresenceMap(next);
    });

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ status: statusRef.current, voiceChannel: voiceChannelRef.current });
      }
    });

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [currentUserId]);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || channel.state !== "joined") return;
    channel.track({ status: myStatus, voiceChannel: activeVoiceChannel }).catch(console.error);
  }, [myStatus, activeVoiceChannel]);

  useEffect(() => {
    if (!currentUserId) return;

    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (inVoiceRef.current) return;
      idleTimerRef.current = setTimeout(() => {
        setMyStatus("away");
      }, IDLE_TIMEOUT_MS);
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

  useEffect(() => {
    if (activeVoiceChannel) {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (statusRef.current === "away") setMyStatus("online");
    } else {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => setMyStatus("away"), IDLE_TIMEOUT_MS);
    }
  }, [activeVoiceChannel]);

  const users = useMemo<GlobalUser[]>(() => {
    const statusOrder = { online: 0, away: 1, offline: 2 };
    return allProfiles
      .map<GlobalUser>((p) => ({
        user_id: p.id,
        username: p.username,
        display_name: p.display_name,
        avatar_url: p.avatar_url,
        avatar_color: p.avatar_color || "bg-accent",
        status: (presenceMap[p.id]?.status as GlobalStatus) || "offline",
        voiceChannel: presenceMap[p.id]?.voiceChannel || null,
        isLocal: p.id === currentUserId,
      }))
      .sort((a, b) => {
        const diff = statusOrder[a.status] - statusOrder[b.status];
        if (diff !== 0) return diff;
        return (a.display_name || a.username || "").localeCompare(b.display_name || b.username || "");
      });
  }, [allProfiles, presenceMap, currentUserId]);

  return { users };
}