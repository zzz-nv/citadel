"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { LocalAudioTrack, Track } from "livekit-client";

const AudioVolumeContext = createContext<number>(0);

export function AudioVolumeProvider({ children }: { children: ReactNode }) {
  const [volume, setVolume] = useState(0);
  const { localParticipant } = useLocalParticipant();

  useEffect(() => {
    if (!localParticipant) return;

    let cancelled = false;
    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let animationFrame: number;

    const setup = async () => {
      if (cancelled) return;
      
      const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
      const track = pub?.audioTrack as LocalAudioTrack;

      if (!track) {
        setTimeout(setup, 500);
        return;
      }

      try {
        const { KrispNoiseFilter } = await import("@livekit/krisp-noise-filter");
        if (cancelled) return;
        
        const processor = KrispNoiseFilter();

        audioContext = new AudioContext();
        // Force the browser to wake up the audio context
        if (audioContext.state === "suspended") {
          await audioContext.resume();
        }
        await track.setAudioContext(audioContext);
        
        await track.setProcessor(processor);
        await processor.setEnabled(true);
        
        /*console.log("✅ Krisp ACTIVE and attached.");*/

        const setupAnalyser = () => {
          // If the component unmounted while waiting, abort completely
          if (cancelled) return;

          const processedTrack = processor.processedTrack;
          if (!processedTrack) {
            setTimeout(setupAnalyser, 100);
            return;
          }

          if (!audioContext) return;

          analyser = audioContext.createAnalyser();
          analyser.fftSize = 256;
          const source = audioContext.createMediaStreamSource(new MediaStream([processedTrack]));
          source.connect(analyser);

          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          
          const checkVolume = () => {
            if (cancelled || !analyser) return;
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
            setVolume((sum / dataArray.length) / 255); 
            animationFrame = requestAnimationFrame(checkVolume);
          };
          checkVolume();
        };

        setupAnalyser();

      } catch (err) {
        console.error("❌ Krisp/Audio setup failed:", err);
      }
    };

    setup();

    return () => {
      cancelled = true;
      if (animationFrame) cancelAnimationFrame(animationFrame);
      if (audioContext && audioContext.state !== "closed") {
        audioContext.close().catch(console.error);
      }
      analyser = null;
    };
  }, [localParticipant]);

  return (
    <AudioVolumeContext.Provider value={volume}>
      {children}
    </AudioVolumeContext.Provider>
  );
}

export const useAudioVolume = () => useContext(AudioVolumeContext);