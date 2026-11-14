"use client";

import { useState, useEffect, useRef } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useConnectionState,
  useRoomContext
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
  onEffectiveRoomChange,
  onLocalParticipantChange,
  userVolumes, 
  globalUsers,
  playSound,
  children,
}: {
  roomName: string;
  isMuted: boolean;
  isDeafened: boolean;
  selectedInputId: string;
  selectedOutputId: string;
  onEffectiveRoomChange: (room: string | null) => void;
  onLocalParticipantChange: (p: LocalParticipant | null) => void;
  playSound: (sound: { name: string; volume: number }) => void;
  userVolumes: Record<string, number>;
  globalUsers: any[];
  children: React.ReactNode;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serverUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL!;

  // Stable ref so the unmount cleanup can clear the live room without listing
  // the callback in the effect deps (AppShell passes it inline).
  const onEffectiveRoomRef = useRef(onEffectiveRoomChange);
  onEffectiveRoomRef.current = onEffectiveRoomChange;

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
    return () => {
      isMounted = false;
      // SAFETY NET: unmounting this component means we are no longer in a live
      // voice session. Clear the live room explicitly, because LiveKit's own
      // observer cannot fire after the component tree is gone.
      onEffectiveRoomRef.current(null);
    };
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
        audio={!isMuted} // Only pre warm if joining unmuted
        video={false}
        options={{
          publishDefaults: {
            stopMicTrackOnMute: true, // Physically release the OS mic hardware when muted
          },
          audioCaptureDefaults: {
            autoGainControl: true,
            noiseSuppression: true,
            echoCancellation: false, 
            sampleRate: 48000,      
          }
        }}
      >
        <RoomAudioRenderer muted={isDeafened} />
        <MicInitializer isMuted={isMuted} />
        <ConnectionObserver
          onEffectiveRoomChange={onEffectiveRoomChange}
          roomName={roomName}
        />
        <VoiceEventObserver playSound={playSound} />
        <ParticipantBridge onParticipantChange={onLocalParticipantChange} selectedInputId={selectedInputId} />
        <OutputDeviceController selectedOutputId={selectedOutputId} />
        <KrispController />
        <VolumeController userVolumes={userVolumes} globalUsers={globalUsers} />
       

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
    let attachedMediaTrack: MediaStreamTrack | null = null;
    let audioContext: AudioContext | null = null;
    let cancelled = false;
    let retryTimeout: NodeJS.Timeout | null = null;

    const attach = async () => {
      if (cancelled) return;

      //tiny delay to let the AudioContext settle
      await new Promise(resolve => setTimeout(resolve, 300));
      // Unmount (or a newer attach) may have happened during the sleep. Bail
      // out before creating an AudioContext that cleanup already ran for.
      if (cancelled) return;

      const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as
        | LocalAudioTrack
        | undefined;

      if (!track) return;
      const mediaTrack = track.mediaStreamTrack;
      if (track === attachedTrack && mediaTrack === attachedMediaTrack) return;

      try {
        if (!audioContext || audioContext.state === "closed") {
          audioContext = new AudioContext();
        }
        if (audioContext.state === "suspended") {
          await audioContext.resume();
        }
        if (cancelled) return;

        await (track as any).setAudioContext(audioContext);
        // setAudioContext is async; if we unmounted while awaiting it, close the
        // context we just created instead of leaving it orphaned.
        if (cancelled) {
          if (audioContext && audioContext.state !== "closed") {
            audioContext.close().catch(() => {});
          }
          audioContext = null;
          return;
        }

        const { KrispNoiseFilter } = await import("@livekit/krisp-noise-filter");
        if (cancelled) return;

        const processor = KrispNoiseFilter();
        await track.setProcessor(processor);

        attachedTrack = track;
        attachedMediaTrack = mediaTrack;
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
    room.on(RoomEvent.TrackUnmuted, attach);
    room.on(RoomEvent.Connected, attach);

    attach();

    return () => {
      cancelled = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      room.off(RoomEvent.LocalTrackPublished, attach);
      room.off(RoomEvent.TrackUnmuted, attach);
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
  const onChangeRef = useRef(onParticipantChange);
  onChangeRef.current = onParticipantChange;

  // Only re-run when the participant itself changes. Depending on the callback
  // (an inline arrow in AppShell) re-ran this on every parent render and its
  // cleanup nulled the ref, so a mute click could be dropped mid-render.
  useEffect(() => {
    onChangeRef.current(localParticipant);
  }, [localParticipant]);

  useEffect(() => {
    return () => onChangeRef.current(null);
  }, []);

  // Track the device already applied *per room*, so switching rooms does not
  // re-run a device swap on the freshly published track.
  const appliedDeviceRef = useRef<{ room: any; deviceId: string } | null>(null);

  useEffect(() => {
    if (!room || !selectedInputId) return;
    if (
      appliedDeviceRef.current?.room === room &&
      appliedDeviceRef.current?.deviceId === selectedInputId
    ) {
      return;
    }
    appliedDeviceRef.current = { room, deviceId: selectedInputId };

    (async () => {
      try {
        await room.switchActiveDevice("audioinput", selectedInputId, false);
      } catch (e) {
        console.warn("Failed to switch input device", e);
      }
    })();
  }, [room, selectedInputId]);

  return null;
}

function ConnectionObserver({
  onEffectiveRoomChange,
  roomName,
}: {
  onEffectiveRoomChange: (room: string | null) => void;
  roomName: string;
}) {
  const state = useConnectionState();
  const onRoomRef = useRef(onEffectiveRoomChange);
  onRoomRef.current = onEffectiveRoomChange;

  // THE AUTHORITY. This is derived directly from LiveKit hooks on every render
  // and published to presence. It is the only thing that decides "in voice".
  const effectiveRoom = state === ConnectionState.Connected ? roomName : null;
  useEffect(() => {
    onRoomRef.current(effectiveRoom);
  }, [effectiveRoom]);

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

  // Physically kill the capture track when the transport is not connected. The
  // presence socket and the audio socket are independent, so a presence blip
  // must never leave the mic publishing into a dead room.
  const stopMic = () => {
    const p = localParticipant as any;
    if (!p) return;
    p.setMicrophoneEnabled(false).catch(() => {});
    p.audioTrackPublications?.forEach((pub: any) => {
      try {
        pub.track?.stop();
        pub.track?.mediaStreamTrack?.stop();
      } catch {}
    });
  };

  useEffect(() => {
    if (connectionState === ConnectionState.Connected && localParticipant) {
      // If LiveKit's state disagrees with our UI state, force them to match.
      // (isMicrophoneEnabled === isMuted means they are out of sync)
      if (localParticipant.isMicrophoneEnabled === isMuted) {
        localParticipant.setMicrophoneEnabled(!isMuted).catch(console.error);
      }
      return;
    }

    // Only stop the mic on a full disconnect. 
    // If we stop it on Reconnecting, LiveKit won't rebuild the track when it reconnects.
    if (connectionState === ConnectionState.Disconnected) {
      stopMic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionState, localParticipant, isMuted]);

  // Unmounting is the last chance to release the mic (route change, offline
  // teardown). LiveKit may never emit Disconnected after the tree is gone.
  useEffect(() => {
    return () => stopMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localParticipant]);

  return null;
}


function VolumeController({
  userVolumes,
  globalUsers,
}: {
  userVolumes: Record<string, number>;
  globalUsers: any[];
}) {
  const room = useRoomContext();
  const globalUsersRef = useRef(globalUsers);
  globalUsersRef.current = globalUsers;

  useEffect(() => {
    if (!room) return;

    const applyVolumes = () => {
      room.remoteParticipants.forEach((participant) => {
        const profile = globalUsersRef.current.find(
          (u) => u.username === participant.identity || u.user_id === participant.identity
        );
        const raw = userVolumes[participant.identity] ?? (profile ? userVolumes[profile.user_id] : undefined) ?? 100;
        
        const vol = Math.max(0, Math.min(1, raw / 100));

        participant.audioTrackPublications.forEach((pub) => {
          if (pub.audioTrack && pub.audioTrack.kind === 'audio') {
            (pub.audioTrack as any).setVolume(vol);
          }
        });
      });
    };

    applyVolumes();
    room.on(RoomEvent.TrackSubscribed, applyVolumes);
    room.on(RoomEvent.ParticipantConnected, applyVolumes);
    room.on(RoomEvent.TrackUnmuted, applyVolumes); 

    return () => {
      room.off(RoomEvent.TrackSubscribed, applyVolumes);
      room.off(RoomEvent.ParticipantConnected, applyVolumes);
      room.off(RoomEvent.TrackUnmuted, applyVolumes);
    };
  }, [room, userVolumes]);

  return null;
}

