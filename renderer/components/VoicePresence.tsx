"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MicOff, HeadphoneOff } from "lucide-react";
import { useParticipants, useLocalParticipant } from "@livekit/components-react";
import { LocalAudioTrack, Track } from "livekit-client";
import { useMediaStreamVolume } from "@/hooks/useMediaStreamVolume";
import type { GlobalUser } from "@/hooks/useGlobalPresence";

type VoiceUser = GlobalUser;

/**
 * Presentational only. There is no Supabase logic here: `app_presence` (via
 * useGlobalPresence) is the single source of truth for voice membership and
 * mute/deafen/share flags. The right sidebar and the channel list therefore
 * read the exact same array and can never disagree.
 */
export function VoicePresence({
  roomName,
  globalUsers,
  isDeafened,
  voiceAnimation,
  userVolumes,
  onWatchStream,
  onUserContextMenu,
}: {
  roomName: string;
  globalUsers: GlobalUser[];
  isDeafened: boolean;
  voiceAnimation: string;
  userVolumes: Record<string, number>;
  onWatchStream: (userId: string) => void;
  onUserContextMenu: (user: any, e: React.MouseEvent) => void;
}) {
  const [hoveredUser, setHoveredUser] = useState<{ user: VoiceUser; rect: DOMRect } | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // The whole point of the unification: a plain filter of the global array.
  const allUsers = useMemo<VoiceUser[]>(
    () => globalUsers.filter((u) => u.voiceChannel === roomName),
    [globalUsers, roomName]
  );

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

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  if (allUsers.length === 0) return null;

  return (
    <>
      <ul className="ml-10 mt-2 space-y-3">
        {allUsers.map((u) => {
          const displayName = u.display_name || u.username;

          return (
            <SidebarUserRow
              key={u.user_id}
              u={u}
              avatarUrl={u.avatar_url}
              displayName={displayName}
              voiceAnimation={voiceAnimation}
              localIsDeafened={isDeafened}
              onLiveEnter={handleLiveEnter}
              onLiveLeave={handleLiveLeave}
              onUserContextMenu={onUserContextMenu}
              userVolumes={userVolumes}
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

function RemoteSpeakingSidebarUserRow({ u, avatarUrl, displayName, voiceAnimation, localIsDeafened, onLiveEnter, onLiveLeave, onUserContextMenu, userVolumes }: any) {
  const participants = useParticipants();
  const participant = participants.find(
    (p) => p.identity === u.username || p.identity === u.user_id
  );

  const streamTrack =
    participant?.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
  const volume = useMediaStreamVolume(streamTrack);

  const localVol = userVolumes[u.user_id] ?? userVolumes[u.username] ?? 100;
  const isLocallyMuted = localVol === 0;

  const isMuted = !!localIsDeafened || !!u.isDeafened || !!u.isMuted || isLocallyMuted;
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
            className="bg-red-500 hover:bg-red-600 text-white text-[10px] font-bold px-2 py-[3px] rounded-md tracking-wide uppercase cursor-pointer transition-colors"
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
