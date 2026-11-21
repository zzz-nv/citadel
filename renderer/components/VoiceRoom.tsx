"use client";

import { useState, useEffect, useRef } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useConnectionState,
  useRoomContext
} from "@livekit/components-react";
import { ConnectionState, LocalAudioTrack, LocalParticipant, RemoteTrackPublication, RoomEvent, Track } from "livekit-client";


import "@livekit/components-styles";
import { supabase } from "@/lib/supabase";

import { SOUNDS } from "@/lib/sounds";
const MAX_KRISP_RETRIES = 5;

export function VoiceRoom({
  roomName,
  isMuted,
  isDeafened,
  selectedInputId,
  selectedOutputId,
  onEffectiveRoomChange,
  onLocalParticipantChange,
  userVolumes, 
  screenVolumes,
  activeScreenShareId,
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
  screenVolumes: Record<string, number>;
  activeScreenShareId: string | null;
  globalUsers: any[];
  children: React.ReactNode;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Stable ref so the unmount cleanup can clear the live room without listing
  // the callback in the effect deps (AppShell passes it inline).
  const onEffectiveRoomRef = useRef(onEffectiveRoomChange);
  onEffectiveRoomRef.current = onEffectiveRoomChange;

  useEffect(() => {
    let isMounted = true;
    setToken(null);
    setServerUrl(null);
    setError(null);

    if (!roomName) return;

    const connect = async () => {
      try {
        const { data, error: fnError } = await supabase.functions.invoke(
          "livekit-token",
          { body: { roomName } }
        );
        if (fnError) throw fnError;

        // The function owns the URL. There is no build-time fallback: the app
        // must work against whichever backend this computer was set up with.
        const url: string | null = data.url || null;

        if (!url) throw new Error("Voice server is not configured");

        if (isMounted) {
          setToken(data.token);
          setServerUrl(url);
        }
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
        serverUrl={serverUrl ?? ""}
        connect={!!token && !!serverUrl}
        audio={false} // Only pre warm the mic if joining unmuted
        video={false} // MicInitializer is the single owner of mic state
        options={{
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
        <VolumeController userVolumes={userVolumes} screenVolumes={screenVolumes} globalUsers={globalUsers} />
        <ScreenShareSubscription activeIdentity={activeScreenShareId} />
       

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
    let attaching = false;
    let rerun = false;
    let retries = 0;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;

    const attach = async () => {
      if (cancelled) return;
      if (attaching) { rerun = true; return; } // coalesce overlapping triggers
      attaching = true;
      try {
        await new Promise((r) => setTimeout(r, 300)); // let the AudioContext settle
        if (cancelled) return;

        const track = room.localParticipant.getTrackPublication(Track.Source.Microphone)
          ?.track as LocalAudioTrack | undefined;
        if (!track || track === attachedTrack) return;

        if (!audioContext || audioContext.state === "closed") audioContext = new AudioContext();
        if (audioContext.state === "suspended") await audioContext.resume();
        if (cancelled) return;

        await (track as any).setAudioContext(audioContext);
        if (cancelled) return;

        const { KrispNoiseFilter } = await import("@livekit/krisp-noise-filter");
        if (cancelled) return;

        await track.setProcessor(KrispNoiseFilter());
        attachedTrack = track;
        retries = 0;
      } catch (err) {
        console.error("[krisp] attach failed", err);
        if (!cancelled && retries++ < MAX_KRISP_RETRIES) {
          retryTimeout = setTimeout(attach, 1000);
        }
      } finally {
        attaching = false;
        if (rerun && !cancelled) { rerun = false; void attach(); }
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
      attachedTrack?.stopProcessor().catch(() => {});
      if (audioContext && audioContext.state !== "closed") audioContext.close().catch(() => {});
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
  const room = useRoomContext();
  const onRoomRef = useRef(onEffectiveRoomChange);
  onRoomRef.current = onEffectiveRoomChange;

  // Only report the room if LiveKit is actually connected AND the room context
  // matches the requested roomName. This prevents the instant teleport on click.
  const isActuallyInRoom = room && room.name === roomName;
  const effectiveRoom = (state === ConnectionState.Connected && isActuallyInRoom) ? roomName : null;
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


function stopMic(p: LocalParticipant | undefined) {
  if (!p) return;
  p.setMicrophoneEnabled(false).catch(() => {});
  p.audioTrackPublications.forEach((pub) => {
    try {
      pub.track?.stop();
      pub.track?.mediaStreamTrack?.stop();
    } catch {}
  });
}

// Single owner of mic state. Applies !isMuted on every (re)connect and every
// mute change; calls are chained so rapid toggles always end on the last value.
function MicInitializer({ isMuted }: { isMuted: boolean }) {
  const connectionState = useConnectionState();
  const { localParticipant } = useLocalParticipant();
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!localParticipant) return;

    if (connectionState === ConnectionState.Connected) {
      queueRef.current = queueRef.current
        .then(() => localParticipant.setMicrophoneEnabled(!isMuted))
        .catch(console.error);
      return;
    }

    // Reconnecting / SignalReconnecting are transient: leave the track alone.
    if (connectionState === ConnectionState.Disconnected) stopMic(localParticipant);
  }, [connectionState, localParticipant, isMuted]);

  // Last chance to release the mic on unmount (route change, offline teardown).
  useEffect(() => () => stopMic(localParticipant), [localParticipant]);

  return null;
}


function ScreenShareSubscription({ activeIdentity }: { activeIdentity: string | null }) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    // Nothing screen-related is received until the user picks a stream. This is
    // a real unsubscribe, not a hidden element: no video download, no audio.
    const apply = () => {
      room.remoteParticipants.forEach((participant) => {
        const watching = !!activeIdentity && participant.identity === activeIdentity;

        (participant.getTrackPublication(Track.Source.ScreenShare) as RemoteTrackPublication | undefined)
          ?.setSubscribed(watching);
        (participant.getTrackPublication(Track.Source.ScreenShareAudio) as RemoteTrackPublication | undefined)
          ?.setSubscribed(watching);
      });
    };

    apply();
    room.on(RoomEvent.TrackPublished, apply);
    room.on(RoomEvent.TrackSubscribed, apply);
    room.on(RoomEvent.ParticipantConnected, apply);

    return () => {
      room.off(RoomEvent.TrackPublished, apply);
      room.off(RoomEvent.TrackSubscribed, apply);
      room.off(RoomEvent.ParticipantConnected, apply);
    };
  }, [room, activeIdentity]);

  return null;
}

function VolumeController({
  userVolumes,
  screenVolumes,
  globalUsers,
}: {
  userVolumes: Record<string, number>;
  screenVolumes: Record<string, number>;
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

        const micRaw =
          userVolumes[participant.identity] ?? (profile ? userVolumes[profile.user_id] : undefined) ?? 100;
        const streamRaw =
          screenVolumes[participant.identity] ?? (profile ? screenVolumes[profile.user_id] : undefined) ?? 100;

        const micVolume = Math.max(0, Math.min(1, micRaw / 100));
        const streamVolume = Math.max(0, Math.min(1, streamRaw / 100));

        participant.audioTrackPublications.forEach((pub) => {
          const track = pub.audioTrack;
          if (!track || track.kind !== 'audio') return;

          // Screen share audio is its own level; everything else is the person.
          (track as any).setVolume(pub.source === Track.Source.ScreenShareAudio ? streamVolume : micVolume);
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
  }, [room, userVolumes, screenVolumes]);

  return null;
}

