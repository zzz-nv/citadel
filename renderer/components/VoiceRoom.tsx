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
  selectedInputId,
  selectedOutputId,
  onConnectionStateChange,
  onLocalParticipantChange,
  children,
}: {
  roomName: string;
  isMuted: boolean;
  isDeafened: boolean;
  selectedInputId: string;
  selectedOutputId: string;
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
        <ParticipantBridge onParticipantChange={onLocalParticipantChange} selectedInputId={selectedInputId} />
        <DeafenController isDeafened={isDeafened} />
        <OutputDeviceController selectedOutputId={selectedOutputId} />
        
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

function OutputDeviceController({ selectedOutputId }: { selectedOutputId: string }) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room || !selectedOutputId) return;

    const applySinkId = () => {
      document.querySelectorAll("audio").forEach(async (el: any) => {
        if (typeof el.setSinkId === "function") {
          try {
            await el.setSinkId(selectedOutputId);
          } catch (e) {
            console.warn("setSinkId failed", e);
          }
        }
      });
    };

    room.switchActiveDevice("audiooutput", selectedOutputId).catch(() => {});
    applySinkId();

    room.on(RoomEvent.TrackSubscribed, applySinkId);
    room.on(RoomEvent.ParticipantConnected, applySinkId);

    return () => {
      room.off(RoomEvent.TrackSubscribed, applySinkId);
      room.off(RoomEvent.ParticipantConnected, applySinkId);
    };
  }, [room, selectedOutputId]);

  return null;
}

function ParticipantBridge({
  onParticipantChange,
  selectedInputId,
}: {
  onParticipantChange: (p: LocalParticipant | null) => void;
  selectedInputId: string;
}) {
  const { localParticipant } = useLocalParticipant();
  const room = useRoomContext();

  useEffect(() => {
    onParticipantChange(localParticipant);
    return () => onParticipantChange(null);
  }, [localParticipant, onParticipantChange]);

  useEffect(() => {
    if (!room || !selectedInputId) return;
    (async () => {
      try {
        await (room as any).switchActiveDevice("audioinput", selectedInputId, true);
      } catch (e) {
        console.warn("Failed to switch input device", e);
      }
    })();
  }, [room, selectedInputId]);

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