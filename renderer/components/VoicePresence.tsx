"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { MicOff, HeadphoneOff } from "lucide-react";
import { useParticipants, useLocalParticipant  } from "@livekit/components-react";
import { LocalAudioTrack, Track } from "livekit-client";
import { supabase } from "@/lib/supabase";
import { useMediaStreamVolume } from "@/hooks/useMediaStreamVolume";

type PresenceMeta = {
  user_id: string;
  username: string;
  isMuted: boolean;
  isScreenSharing: boolean;
  isDeafened: boolean;
};

type MuteBroadcast = {
  user_id?: string;
  username?: string;
  isMuted?: boolean;
  isScreenSharing?: boolean;
  isDeafened?: boolean;
};

type VoiceUser = {
  user_id: string;
  username: string;
  isMuted: boolean;
  isScreenSharing: boolean;
  isDeafened: boolean;
  isLocal?: boolean;
};

export function VoicePresence({
  roomName,
  currentUser,
  trackPresence,
  isMuted,
  isScreenSharing,
  isDeafened,
  onWatchStream,
  globalUsers,
  voiceAnimation,
  onUserContextMenu,
}: {
  roomName: string;
  currentUser: any;
  trackPresence: boolean;
  isMuted: boolean;
  isScreenSharing: boolean;
  isDeafened: boolean;
  onWatchStream: (userId: string) => void;
  globalUsers: any[];
  voiceAnimation: string;
  onUserContextMenu: (user: any, e: React.MouseEvent) => void;
}) {
  const [remoteUsers, setRemoteUsers] = useState<PresenceMeta[]>([]);
  const [muteOverrides, setMuteOverrides] = useState<Record<string, boolean>>({});
  const [shareOverrides, setShareOverrides] = useState<Record<string, boolean>>({});
  const [deafenOverrides, setDeafenOverrides] = useState<Record<string, boolean>>({});
  const [hoveredUser, setHoveredUser] = useState<{ user: VoiceUser; rect: DOMRect } | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const trackPresenceRef = useRef(trackPresence);
  trackPresenceRef.current = trackPresence;

  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const isScreenSharingRef = useRef(isScreenSharing);
  isScreenSharingRef.current = isScreenSharing;

  const isDeafenedRef = useRef(isDeafened);
  isDeafenedRef.current = isDeafened;

  const wasTrackingRef = useRef(false);
  const lastBroadcastMuteRef = useRef<boolean | null>(null);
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

    const broadcastMute = (muted: boolean, sharing: boolean, deafened: boolean) => {
      if (channel.state !== "joined") return;
      lastBroadcastMuteRef.current = muted;
      channel
        .send({
          type: "broadcast",
          event: "mute",
          payload: {
            user_id: currentUserId,
            username,
            isMuted: muted,
            isScreenSharing: sharing,
            isDeafened: deafened,
          },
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

      if (newKeys.length > 0 && wasTrackingRef.current) {
        broadcastMute(isMutedRef.current, isScreenSharingRef.current, isDeafenedRef.current);
      }
    });

    channel.on("broadcast", { event: "mute" }, (message) => {
      if (cancelled) return;
      const payload = message.payload as MuteBroadcast | undefined;
      if (!payload?.user_id || typeof payload.isMuted !== "boolean") return;
      if (payload.user_id === currentUserId) return;

      const { user_id, isMuted: muted, isScreenSharing: sharing, isDeafened: deafened } = payload;
      setMuteOverrides((prev) =>
        prev[user_id] === muted ? prev : { ...prev, [user_id]: muted },
      );
      setShareOverrides((prev) =>
        prev[user_id] === sharing ? prev : { ...prev, [user_id]: !!sharing },
      );
      setDeafenOverrides((prev) =>
        prev[user_id] === deafened ? prev : { ...prev, [user_id]: !!deafened },
      );
    });

    channel.subscribe((status) => {
      if (cancelled) return;

      if (status === "SUBSCRIBED" && trackPresenceRef.current) {
        wasTrackingRef.current = true;
        lastBroadcastMuteRef.current = isMutedRef.current;
        channel
          .track({
            user_id: currentUserId,
            username,
            isMuted: isMutedRef.current,
            isScreenSharing: isScreenSharingRef.current,
            isDeafened: isDeafenedRef.current,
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
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [roomName, currentUserId, username]);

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
    if (channel.state !== "joined") return;

    wasTrackingRef.current = true;
    lastBroadcastMuteRef.current = isMutedRef.current;
    channel
      .track({
        user_id: currentUserId,
        username,
        isMuted: isMutedRef.current,
        isScreenSharing: isScreenSharingRef.current,
        isDeafened: isDeafenedRef.current,
      })
      .catch(console.error);
  }, [trackPresence, currentUserId, username]);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !trackPresence || !wasTrackingRef.current) return;

    const timeout = setTimeout(() => {
      if (channel.state !== "joined") return;
      lastBroadcastMuteRef.current = isMuted;
      channel
        .send({
          type: "broadcast",
          event: "mute",
          payload: {
            user_id: currentUserId,
            username,
            isMuted,
            isScreenSharing,
            isDeafened,
          },
        })
        .catch(console.error);
    }, 120);

    return () => clearTimeout(timeout);
  }, [isMuted, isScreenSharing, isDeafened, trackPresence, currentUserId, username]);

  const allUsers = useMemo<VoiceUser[]>(() => {
    const users: VoiceUser[] = remoteUsers
      .filter((u) => u.user_id !== currentUserId)
      .map((u) => ({
        user_id: u.user_id,
        username: u.username,
        isMuted: muteOverrides[u.user_id] ?? u.isMuted,
        isScreenSharing: shareOverrides[u.user_id] ?? u.isScreenSharing,
        isDeafened: deafenOverrides[u.user_id] ?? u.isDeafened,
      }));

    if (trackPresence) {
      users.unshift({
        user_id: currentUserId,
        username,
        isMuted,
        isScreenSharing,
        isDeafened,
        isLocal: true,
      });
    }

    
    
    const uniqueUsers = new Map();
    users.forEach(u => uniqueUsers.set(u.user_id, u));
    return Array.from(uniqueUsers.values());
  }, [
    remoteUsers,
    muteOverrides,
    shareOverrides,
    deafenOverrides,
    trackPresence,
    isMuted,
    isScreenSharing,
    isDeafened,
    currentUserId,
    username,
  ]);

  const handleLiveEnter = (user: VoiceUser, e: React.MouseEvent<HTMLSpanElement>) => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    setHoveredUser({ user, rect: e.currentTarget.getBoundingClientRect() });
  };

  const handleLiveLeave = () => {
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredUser(null);
    }, 150);
  };

  const handlePopoverEnter = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
  };

  if (allUsers.length === 0) return null;

  return (
    <>
      <ul className="ml-10 mt-2 space-y-3">
        {allUsers.map((u) => {
          const profile = globalUsers?.find(g => g.user_id === u.user_id);
          const avatarUrl = profile?.avatar_url;
          const displayName = profile?.display_name || u.username;

          return (
            <SidebarUserRow
              key={u.user_id}
              u={u}
              avatarUrl={avatarUrl}
              displayName={displayName}
              voiceAnimation={voiceAnimation}
              localIsDeafened={isDeafened}
              onLiveEnter={handleLiveEnter}
              onLiveLeave={handleLiveLeave}
              onUserContextMenu={onUserContextMenu}
            />
          );
        })}
      </ul>

      {hoveredUser && typeof document !== "undefined" && createPortal(
        <div
          style={{
            position: "fixed",
            left: hoveredUser.rect.right + 8,
            top: hoveredUser.rect.top,
          }}
          onMouseEnter={handlePopoverEnter}
          onMouseLeave={handleLiveLeave}
          className="z-[9999] bg-sidebar border border-subtle rounded-lg shadow-xl p-2 w-32 flex flex-col items-center"
        >
          <p className="text-xs text-muted mb-2 text-center truncate w-full">
            {hoveredUser.user.username}'s Stream
          </p>
          <button
            onClick={() => onWatchStream(hoveredUser.user.username)}
            className="w-full bg-accent hover:opacity-90 text-white text-xs font-semibold py-1.5 rounded transition-all duration-75"
          >
            Watch Stream
          </button>
        </div>,
        document.body
      )}
    </>
  );
}

// --- COMPONENTS ---

function SidebarUserRow(props: any) {
  return props.u.isLocal ? (
    <LocalSpeakingSidebarUserRow {...props} />
  ) : (
    <RemoteSpeakingSidebarUserRow {...props} />
  );
}

function LocalSpeakingSidebarUserRow({ u, avatarUrl, displayName, voiceAnimation, localIsDeafened, onLiveEnter, onLiveLeave, onUserContextMenu }: any) {
  const { localParticipant } = useLocalParticipant();
  const [processedTrack, setProcessedTrack] = useState<MediaStreamTrack | null>(null);

  // Continuous poll: never stops, so a stale track from a previous room
  // is always replaced once the new room's Krisp processor attaches.
  useEffect(() => {
    if (!localParticipant) return;
    let cancelled = false;
    const poll = () => {
      if (cancelled) return;
      const micTrack = localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      const processed = micTrack?.getProcessor()?.processedTrack ?? null;
      setProcessedTrack(prev => (prev === processed ? prev : processed));
      setTimeout(poll, 150);
    };
    poll();
    return () => { cancelled = true; };
  }, [localParticipant]);

  const volume = useMediaStreamVolume(processedTrack);
  const isMuted = !!localIsDeafened || !!u.isDeafened || !!u.isMuted;
  const isSpeaking = !isMuted && volume > 0.04;

  return (
    <SidebarUserRowUI
      u={u}
      avatarUrl={avatarUrl}
      displayName={displayName}
      isSpeaking={isSpeaking}
      voiceAnimation={voiceAnimation}
      onLiveEnter={onLiveEnter}
      onLiveLeave={onLiveLeave}
      onUserContextMenu={onUserContextMenu}
    />
  );
}

function RemoteSpeakingSidebarUserRow({ u, avatarUrl, displayName, voiceAnimation, localIsDeafened, onLiveEnter, onLiveLeave, onUserContextMenu }: any) {
  const participants = useParticipants();
  const participant = participants.find(
    (p) => p.identity === u.username || p.identity === u.user_id
  );

  const streamTrack =
    participant?.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
  const volume = useMediaStreamVolume(streamTrack);

  const isMuted = !!localIsDeafened || !!u.isDeafened || !!u.isMuted;
  const isSpeaking = !!participant && !isMuted && volume > 0.04;

  return (
    <SidebarUserRowUI
      u={u}
      avatarUrl={avatarUrl}
      displayName={displayName}
      isSpeaking={isSpeaking}
      voiceAnimation={voiceAnimation}
      onLiveEnter={onLiveEnter}
      onLiveLeave={onLiveLeave}
      onUserContextMenu={onUserContextMenu}
    />
  );
}

function SidebarUserRowUI({ u, avatarUrl, displayName, isSpeaking, voiceAnimation, onLiveEnter, onLiveLeave, onUserContextMenu }: any) {
  // 1. Ring Logic
  const showRing = isSpeaking && voiceAnimation === "ring";
  
  // 2. Name Text Logic
  let nameContent: React.ReactNode = displayName;
  // We lock the width to flex-1 and handle text truncation safely
  let nameClasses = "transition-all duration-75 origin-left inline-block ";
  
  if (isSpeaking) {
    if (voiceAnimation === "wave") {
      nameContent = <span className="animate-wave">{displayName}</span>;
    } else if (voiceAnimation === "glow") {
      nameClasses += "text-glow-green font-bold";
    } else if (voiceAnimation === "grow") {
      // scale-110 makes it pop, but because the parent has overflow-hidden, it won't push the layout
      nameClasses += "scale-110 font-bold";
    }
  }

  return (
    <li 
      onContextMenu={(e) => onUserContextMenu(u, e)}
      className="flex items-center text-base text-main min-w-0 relative group cursor-pointer"
    >
      
      <div 
        className={`w-8 h-8 rounded-full bg-accent mr-3 flex items-center justify-center text-xs font-bold text-white flex-shrink-0 relative ring-2 ${
        showRing ? 'ring-green-500' : 'ring-transparent'
        }`}
      >
        <span className="z-0">{displayName[0].toUpperCase()}</span>
        {avatarUrl && (
          <img 
            src={avatarUrl} 
            alt="Avatar" 
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', borderRadius: '9999px', zIndex: 10 }} 
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        )}
      </div>
      
      {/* OVERFLOW HIDDEN ON THE WRAPPER PREVENTS GROW FROM PUSHING ICONS */}
      <div className="flex-1 min-w-0 overflow-hidden py-1">
        <span className={`${nameClasses} truncate w-full`}>{nameContent}</span>
      </div>

      <div className="flex items-center gap-2 ml-auto flex-shrink-0">
        {u.isScreenSharing && (
          <span
            onMouseEnter={(e) => onLiveEnter(u, e)}
            onMouseLeave={onLiveLeave}
            className="bg-red-500 hover:bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded uppercase cursor-pointer transition-colors"
          >
            Live
          </span>
        )}

        {u.isDeafened ? (
          <HeadphoneOff className="w-4 h-4 text-red-400 flex-shrink-0" />
        ) : u.isMuted ? (
          <MicOff className="w-4 h-4 text-red-400 flex-shrink-0" />
        ) : null}
      </div>
    </li>
  );
}