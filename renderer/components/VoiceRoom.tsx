"use client";

import { useState, useEffect } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useConnectionState,
} from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import "@livekit/components-styles";
import { supabase } from "@/lib/supabase";

export function VoiceRoom({
  roomName,
  isMuted,
  onConnectionStateChange,
  children,
}: {
  roomName: string;
  isMuted: boolean;
  onConnectionStateChange: (state: ConnectionState) => void;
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
          audio={!isMuted}
          video={false}
        >
          <RoomAudioRenderer />
          <MicSync isMuted={isMuted} />
          <ConnectionObserver onConnectionStateChange={onConnectionStateChange} />
        </LiveKitRoom>
      ) : null}
      {children}
    </>
  );
}

function MicSync({ isMuted }: { isMuted: boolean }) {
  const { localParticipant } = useLocalParticipant();
  useEffect(() => {
    if (localParticipant) {
      localParticipant.setMicrophoneEnabled(!isMuted).catch(console.error);
    }
  }, [isMuted, localParticipant]);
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