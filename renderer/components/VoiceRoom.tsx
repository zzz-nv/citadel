"use client";

import { useState, useEffect } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useConnectionState,
  useRoomContext,
} from "@livekit/components-react";
import { ConnectionState, LocalParticipant, RoomEvent } from "livekit-client";
import "@livekit/components-styles";
import { supabase } from "@/lib/supabase";

export function VoiceRoom({
  roomName,
  isMuted,
  isDeafened,
  onConnectionStateChange,
  onLocalParticipantChange,
  children,
}: {
  roomName: string;
  isMuted: boolean;
  isDeafened: boolean;
  onConnectionStateChange: (state: ConnectionState) => void;
  onLocalParticipantChange: (p: LocalParticipant | null) => void;
  children: React.ReactNode;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serverUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL!;

  useEffect(() => {
    let isMounted = true;
    setToken(null);
    setError(null);

    if (!roomName) return;

    const connect = async () => {
      try {
        const { data, error: fnError } = await supabase.functions.invoke(
          "livekit-token",
          { body: { roomName } }
        );
        if (fnError) throw fnError;
        if (isMounted) setToken(data.token);
      } catch (err: any) {
        if (isMounted) setError(err.message || "Failed to connect");
      }
    };

    connect();
    return () => { isMounted = false; };
  }, [roomName]);

  return (
    <>
      {/* Show error as a small banner so the app doesn't disappear */}
      {error && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[100] bg-red-500 text-white px-4 py-2 rounded-lg shadow-lg text-sm font-medium">
          Voice Error: {error}
        </div>
      )}

      <LiveKitRoom
        token={token || ""}
        serverUrl={serverUrl}
        connect={!!token}
        audio={true}
        video={false}
       
      >
        <RoomAudioRenderer />
        <ConnectionObserver onConnectionStateChange={onConnectionStateChange} />
        <ParticipantBridge onParticipantChange={onLocalParticipantChange} />
        <DeafenController isDeafened={isDeafened} />
        
       
        {children}
      </LiveKitRoom>
    </>
  );
}

function DeafenController({ isDeafened }: { isDeafened: boolean }) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    const updateVolume = () => {
      room.remoteParticipants.forEach(participant => {
        participant.audioTrackPublications.forEach(publication => {
          if (publication.audioTrack) {
            (publication.audioTrack as any).setVolume(isDeafened ? 0 : 1);
          }
        });
      });
    };

    updateVolume();

    room.on(RoomEvent.TrackSubscribed, updateVolume);
    room.on(RoomEvent.ParticipantConnected, updateVolume);

    return () => {
      room.off(RoomEvent.TrackSubscribed, updateVolume);
      room.off(RoomEvent.ParticipantConnected, updateVolume);
    };
  }, [isDeafened, room]);

  return null;
}

function ParticipantBridge({ onParticipantChange }: { onParticipantChange: (p: LocalParticipant | null) => void }) {
  const { localParticipant } = useLocalParticipant();

  useEffect(() => {
    onParticipantChange(localParticipant);
    return () => onParticipantChange(null);
  }, [localParticipant, onParticipantChange]);

  return null;
}

function ConnectionObserver({
  onConnectionStateChange,
}: {
  onConnectionStateChange: (state: ConnectionState) => void;
}) {
  const state = useConnectionState();

  useEffect(() => {
    onConnectionStateChange(state);
  }, [state, onConnectionStateChange]);

  return null;
}