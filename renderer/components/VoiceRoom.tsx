"use client";

import { useState, useEffect } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useConnectionState,
  useRoomContext,
  useTracks
} from "@livekit/components-react";
import { ConnectionState, LocalAudioTrack, LocalParticipant, RoomEvent, Track } from "livekit-client";


import "@livekit/components-styles";
import { supabase } from "@/lib/supabase";

import { SOUNDS } from "@/lib/sounds";

export function VoiceRoom({
  roomName,
  isMuted,
  isDeafened,
  selectedInputId,
  selectedOutputId,
  onConnectionStateChange,
  onLocalParticipantChange,
  playSound,
  children,
}: {
  roomName: string;
  isMuted: boolean;
  isDeafened: boolean;
  selectedInputId: string;
  selectedOutputId: string;
  onConnectionStateChange: (state: ConnectionState) => void;
  onLocalParticipantChange: (p: LocalParticipant | null) => void;
  playSound: (sound: { name: string; volume: number }) => void;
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
        audio={true} // Pre-warm the mic hardware on join
        video={false}
        options={{
          audioCaptureDefaults: {
            autoGainControl: true,
            echoCancellation: true,
           
          }
        }}
      >
        <RoomAudioRenderer volume={isDeafened ? 0 : 1} />
        <MicInitializer isMuted={isMuted} />
        <ConnectionObserver onConnectionStateChange={onConnectionStateChange} />
        <VoiceEventObserver playSound={playSound} />
        <ParticipantBridge onParticipantChange={onLocalParticipantChange} selectedInputId={selectedInputId} />
        <OutputDeviceController selectedOutputId={selectedOutputId} />
        <KrispController />

        {children}
      </LiveKitRoom>
    </>
  );
}





function OutputDeviceController({ selectedOutputId }: { selectedOutputId: string }) {
  const room = useRoomContext();

  useEffect(() => {
    // If there is no specific device selected, do nothing.
    if (!room || !selectedOutputId || selectedOutputId === "") return;

    // Use LiveKit's internal method. It handles all <audio> elements natively.
    room.switchActiveDevice("audiooutput", selectedOutputId).catch((err) => {
     
    });
  }, [room, selectedOutputId]);

  return null;
}

function KrispController() {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    let attachedTrack: LocalAudioTrack | null = null;
    let audioContext: AudioContext | null = null;
    let cancelled = false;
    let retryTimeout: NodeJS.Timeout | null = null;

    const attach = async () => {
      if (cancelled) return;

      //tiny delay to let the AudioContext settle
      await new Promise(resolve => setTimeout(resolve, 300));

      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as
        | LocalAudioTrack
        | undefined;

      if (!track) return;
      if (track === attachedTrack) return;

      try {
        if (!audioContext || audioContext.state === "closed") {
          audioContext = new AudioContext();
        }
        if (audioContext.state === "suspended") {
          await audioContext.resume();
        }

        await (track as any).setAudioContext(audioContext);

        const { KrispNoiseFilter } = await import("@livekit/krisp-noise-filter");
        if (cancelled) return;

        const processor = KrispNoiseFilter();
        await track.setProcessor(processor);

        attachedTrack = track;
        console.log("[krisp] processor attached to", track.sid);
      } catch (err) {
        console.error("[krisp] attach failed, retrying in 200ms", err);
        if (!cancelled) {
          if (retryTimeout) clearTimeout(retryTimeout);
          retryTimeout = setTimeout(attach, 200);
        }
      }
    };

    room.on(RoomEvent.LocalTrackPublished, attach);
    room.on(RoomEvent.Connected, attach);

    attach();

    return () => {
      cancelled = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      room.off(RoomEvent.LocalTrackPublished, attach);
      room.off(RoomEvent.Connected, attach);

      if (attachedTrack) {
        attachedTrack.stopProcessor().catch(() => {});
      }
      if (audioContext && audioContext.state !== "closed") {
        audioContext.close().catch(() => {});
      }
    };
  }, [room]);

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
  const connectionState = useConnectionState(); 

  useEffect(() => {
    onParticipantChange(localParticipant);
    return () => onParticipantChange(null);
  }, [localParticipant, onParticipantChange]);

    useEffect(() => {
    if (!room || !selectedInputId) return;
    (async () => {
      try {
        // Switch device and apply it to the track, but keep it muted
        await (room as any).switchActiveDevice("audioinput", selectedInputId, false);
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

function VoiceEventObserver({ playSound }: { playSound: (sound: { name: string; volume: number }) => void }) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    const handleParticipantConnected = () => playSound(SOUNDS.CONNECT);
    const handleParticipantDisconnected = () => playSound(SOUNDS.DISCONNECT);

    room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      room.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
      room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [room, playSound]);

  return null;
}


function MicInitializer({ isMuted }: { isMuted: boolean }) {
  const connectionState = useConnectionState();
  const { localParticipant } = useLocalParticipant();

  useEffect(() => {
    if (connectionState === ConnectionState.Connected && localParticipant) {
      // If the user joined muted, immediately mute the pre warmed track
      if (isMuted && localParticipant.isMicrophoneEnabled) {
        localParticipant.setMicrophoneEnabled(false).catch(console.error);
      }
    }
  }, [connectionState, localParticipant, isMuted]);

  return null;
}
