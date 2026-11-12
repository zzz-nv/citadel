"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

export function MicTest({ deviceId }: { deviceId: string }) {
  const [isTesting, setIsTesting] = useState(false);
  const [error, setError] = useState(false);
  
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  // Tracks the pending restart timer and whether the component is still mounted,
  // so a device switch or unmount during the 100ms window cannot open the mic
  // into a stream that nobody will clean up.
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  // Incremented on every start/stop so a stale in-flight getUserMedia resolution
  // can detect that it has been superseded and stop its own stream.
  const runIdRef = useRef(0);

  const stopTest = () => {
    runIdRef.current += 1;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(console.error);
      audioCtxRef.current = null;
    }
    setIsTesting(false);
  };

  const startTest = async () => {
    const runId = ++runIdRef.current;
    try {
      const constraints = {
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          autoGainControl: true,
          noiseSuppression: true,
          echoCancellation: false, // Turns off the "walkie-talkie" chopping effect
          sampleRate: 48000, // Forces high-quality studio audio
        },
      };
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints);

      // Superseded (device changed / stopped / unmounted) while awaiting the
      // permission prompt. Release the hardware immediately.
      if (runId !== runIdRef.current || !mountedRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      streamRef.current = stream;
      
      // Use Web Audio API for high-fidelity playback
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContext({ sampleRate: 48000 });
      audioCtxRef.current = ctx;
      
      const source = ctx.createMediaStreamSource(stream);
      const gainNode = ctx.createGain();
      gainNode.gain.value = 1.0; // Adjust this if it's too loud
      
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      setIsTesting(true);
      setError(false);
    } catch (err) {
      console.error("Mic test failed:", err);
      if (mountedRef.current) setError(true);
    }
  };

  const toggleTest = () => {
    if (isTesting) stopTest();
    else startTest();
  };

  // Cleanup on unmount (closing settings)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTest();
    };
  }, []);

  // Restart if device changes while testing
  useEffect(() => {
    if (!isTesting) return;
    stopTest();
    // Tracked so unmounting inside this window cancels it instead of opening
    // the microphone after cleanup has already run.
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (mountedRef.current) startTest();
    }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={toggleTest}
        className={`w-full flex items-center justify-center gap-2 py-3 rounded-lg font-semibold transition-all duration-75 border ${
          isTesting 
            ? "bg-red-500/10 border-red-500/20 text-red-400 hover:bg-red-500/20" 
            : "bg-sidebar border-subtle hover:bg-hover text-main transition-colors duration-75"
        }`}
      >
        {isTesting ? (
          <>
            <Square className="w-4 h-4 fill-current" /> Stop Testing
          </>
        ) : (
          <>
            <Mic className="w-4 h-4" /> Test Microphone
          </>
        )}
      </button>

      {isTesting && (
        <p className="text-xs text-yellow-500/80 text-center animate-in fade-in">
          ⚠️ Use headphones to prevent audio feedback (echo).
        </p>
      )}
      {error && (
        <p className="text-xs text-red-400 text-center">Could not access microphone.</p>
      )}
    </div>
  );
}