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

  if (error) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center bg-app text-red-400">
        <p>Error joining voice: {error}</p>
      </div>
    );
  }

  // CRITICAL FIX: Keep {children} in the exact same position in the tree.
  // If we return <>{children}</> vs <><LiveKitRoom>{children}</>, React unmounts the UI.
  return (
    <>
      {token ? (
        <LiveKitRoom
          key={roomName}
          token={token}
          serverUrl={serverUrl}
          connect={true}
          audio={true}
          video={false}
        >
          <RoomAudioRenderer />
          <ConnectionObserver onConnectionStateChange={onConnectionStateChange} />
          <ParticipantBridge onParticipantChange={onLocalParticipantChange} />
          <DeafenController isDeafened={isDeafened} />
        </LiveKitRoom>
      ) : null}
      {children}
    </>
  );
}




function DeafenController({ isDeafened }: { isDeafened: boolean }) {
  const room = useRoomContext();

  useEffect(() => {
    const updateVolume = () => {
      room.remoteParticipants.forEach(participant => {
        participant.audioTrackPublications.forEach(publication => {
          if (publication.audioTrack) {
            // TypeScript needs to know this is a RemoteAudioTrack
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
