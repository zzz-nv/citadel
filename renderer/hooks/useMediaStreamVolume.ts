"use client";

import { useEffect, useState } from "react";

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext();
  if (sharedCtx.state === "suspended") sharedCtx.resume().catch(() => {});
  return sharedCtx;
}


const VOLUME_EPSILON = 0.01;
const SAMPLE_INTERVAL_MS = 33

export function useMediaStreamVolume(track: MediaStreamTrack | null): number {
  const [volume, setVolume] = useState(0);

  useEffect(() => {
    if (!track) {
      setVolume(0);
      return;
    }

    let cancelled = false;
    const ctx = getCtx();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    let last = 0;
    let lastSample = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      if (!document.hidden && now - lastSample >= SAMPLE_INTERVAL_MS) {
        lastSample = now;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const next = sum / data.length / 255;
        if (Math.abs(next - last) >= VOLUME_EPSILON) {
          last = next;
          setVolume(next);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      try { source.disconnect(); } catch {}
      try { analyser.disconnect(); } catch {}
    };
  }, [track]);

  return volume;
}