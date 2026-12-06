"use client";

import { useState, useEffect } from "react";
import { useLocalParticipant, useParticipants, useTracks } from "@livekit/components-react";
import { LocalAudioTrack, Track } from "livekit-client";
import { Mic, MicOff, Headphones, HeadphoneOff, MonitorUp, PhoneOff, Play, UserX } from "lucide-react";
import { useMediaStreamVolume } from "@/hooks/useMediaStreamVolume";

function PrivateStageAvatar({ isLocal, profile, voiceAnimation, isMuted, isDeafened, userVolumes }: { isLocal: boolean, profile: any, voiceAnimation: string, isMuted: boolean, isDeafened: boolean, userVolumes: any }) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  
  // Find the remote participant. Fallback to user_id if username isn't set.
  const participant = isLocal 
    ? localParticipant 
    : participants.find(p => p.identity === profile?.username || p.identity === profile?.id);
  
  // If they are not in the LiveKit room yet, they are "Ringing..."
  const isJoined = isLocal || !!participant;

  const [processedTrack, setProcessedTrack] = useState<MediaStreamTrack | null>(null);

  useEffect(() => {
    if (!isLocal || !localParticipant) return;
    let cancelled = false;
    const poll = () => {
      if (cancelled) return;
      const micTrack = localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      // Fallback to raw track if Krisp is taking a second to attach
      const processed = micTrack?.getProcessor()?.processedTrack || micTrack?.mediaStreamTrack || null;
      setProcessedTrack(prev => (prev === processed ? prev : processed));
      setTimeout(poll, 150);
    };
    poll();
    return () => { cancelled = true; };
  }, [isLocal, localParticipant]);

  const streamTrack = isLocal 
    ? processedTrack 
    : (participant?.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null);
    
  const volume = useMediaStreamVolume(streamTrack);
  const localVol = userVolumes?.[profile?.id] ?? userVolumes?.[profile?.username] ?? 100;
  const isLocallyMuted = localVol === 0;
  const isSpeaking = volume > 0.04 && isJoined && !isDeafened && !isMuted && !isLocallyMuted;

  const showRing = isSpeaking && voiceAnimation === "ring";
  
  let nameClasses = "text-sm font-medium transition-all duration-75 origin-left inline-block ";
  let nameContent = isLocal ? "You" : (isJoined ? (profile?.display_name || profile?.username) : "Not Connected");

  if (!isJoined) {
    nameClasses += " text-muted";
  } else {
    nameClasses += " text-main";
  }

  if (isSpeaking) {
    if (voiceAnimation === "wave") nameContent = <span className="animate-wave">{nameContent}</span>;
    if (voiceAnimation === "glow") nameClasses += " text-glow-green font-bold";
    if (voiceAnimation === "grow") nameClasses += " scale-110 font-bold text-accent";
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className={`w-20 h-20 rounded-full flex items-center justify-center text-2xl font-bold text-white relative transition-all duration-100 ${
        !isJoined 
          ? 'bg-sidebar border-2 border-dashed border-muted' 
          : `${profile?.avatar_color || 'bg-accent'} overflow-hidden ${showRing ? 'ring-4 ring-green-500 ring-offset-2 ring-offset-sidebar scale-110' : 'ring-0 scale-100'}`
      }`}>
        {!isJoined ? (
          <UserX className="w-8 h-8 text-muted/50" />
        ) : profile?.avatar_url ? (
          <img src={profile.avatar_url} className="w-full h-full object-cover" />
        ) : (
          (profile?.display_name || profile?.username || 'U')[0].toUpperCase()
        )}

        {isJoined && (isDeafened || isMuted) && (
          <div className="absolute inset-0 bg-black/55 flex items-center justify-center text-white">
            {isDeafened ? <HeadphoneOff className="w-8 h-8" /> : <MicOff className="w-8 h-8" />}
          </div>
        )}
      </div>
      <span className={nameClasses}>
        {nameContent}
      </span>
    </div>
  );
}

export function PrivateStage({
  user, currentProfile, dmTarget, voiceAnimation,
  isMuted, isDeafened, remoteIsMuted, remoteIsDeafened, isScreenSharing, activeScreenShareId,
  onMuteToggle, onDeafenToggle, onScreenShareToggle,
  setShowVoiceStage, onWatchStream, onHangUp, onUserContextMenu, userVolumes
}: any) {
  // Check if anyone (local or remote) is currently sharing their screen
  const screenTracks = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });
  const hasScreenShare = screenTracks.length > 0;

  return (
    <div className="h-64 bg-sidebar/30 border-b border-subtle flex flex-col flex-shrink-0 relative z-20">
      <div className="flex-1 flex items-center justify-center gap-16">
        <PrivateStageAvatar isLocal={true} profile={currentProfile} voiceAnimation={voiceAnimation} isMuted={isMuted} isDeafened={isDeafened} userVolumes={userVolumes} />
        <div onContextMenu={(e) => onUserContextMenu(dmTarget, e)} className="cursor-pointer">
          <PrivateStageAvatar isLocal={false} profile={dmTarget} voiceAnimation={voiceAnimation} isMuted={remoteIsMuted} isDeafened={remoteIsDeafened} userVolumes={userVolumes} />
        </div>
      </div>

      <div className="h-16 flex items-center justify-center gap-3 bg-app/20">
        <button onClick={onMuteToggle} className={`p-2.5 rounded-full transition-all ${isMuted ? 'bg-red-500 text-white' : 'bg-sidebar text-muted hover:text-main'}`}>
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>
        <button onClick={onDeafenToggle} className={`p-2.5 rounded-full transition-all ${isDeafened ? 'bg-red-500 text-white' : 'bg-sidebar text-muted hover:text-main'}`}>
          {isDeafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
        </button>
        
        {hasScreenShare && (
          <button 
            onClick={() => {
              const sharer = screenTracks[0]?.participant.identity;
              if (sharer) onWatchStream(sharer);
            }} 
            className="px-3 py-2 text-red-500 hover:text-red-400 font-bold text-sm rounded-lg transition-colors flex items-center gap-1.5 animate-in fade-in"
          >
            <Play className="w-4 h-4" /> Watch Stream
          </button>
        )}
        
        <button onClick={onScreenShareToggle} className={`p-2.5 rounded-full transition-all ${isScreenSharing ? 'bg-green-500 text-white' : 'bg-sidebar text-muted hover:text-main'}`}>
          <MonitorUp className="w-5 h-5" />
        </button>
        <button onClick={onHangUp} className="p-2.5 rounded-full bg-red-500 text-white hover:opacity-90">
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}