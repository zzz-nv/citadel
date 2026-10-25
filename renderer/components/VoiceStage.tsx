"use client";

import { useTracks, VideoTrack, isTrackReference } from "@livekit/components-react";
import { Track } from "livekit-client";
import { MonitorUp, Loader2, Maximize2, Minimize2, PictureInPicture } from "lucide-react";
import { useState, useEffect, useRef } from "react";

export function VoiceStage({ channelName, activeScreenShareId }: { channelName: string, activeScreenShareId: string | null }) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const controlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  const screenShareTrack = tracks.find(
    (t) => t.source === Track.Source.ScreenShare && 
           (!activeScreenShareId || t.participant.identity === activeScreenShareId)
  );
  const participantTracks = tracks.filter((t) => t.source === Track.Source.Camera);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (isFullscreen && !screenShareTrack) {
      document.exitFullscreen().catch(console.error);
      setIsFullscreen(false);
    }
  }, [isFullscreen, screenShareTrack]);

  const handleMouseMove = () => {
    if (!isFullscreen) return;
    setShowControls(true);
    
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 1500);
  };

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
      setIsFullscreen(true);
      setShowControls(true);
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = setTimeout(() => setShowControls(false), 1500);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const togglePiP = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.error("Picture-in-Picture failed:", err);
    }
  };

  if (tracks.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#000000]">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <>
      {/* NORMAL STAGE VIEW */}
      <div className="flex-1 flex flex-col bg-[#000000] p-4 min-h-0 relative">
        
        {/* Main Video Area */}
        <div className="flex-1 flex items-center justify-center bg-[#050508] border border-subtle rounded-xl overflow-hidden relative shadow-lg group">
          {screenShareTrack && isTrackReference(screenShareTrack) ? (
            <>
              <VideoTrack 
                trackRef={screenShareTrack} 
                className="w-full h-full object-contain [&::-webkit-media-controls]:hidden" 
                ref={videoRef}
              />
              <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-lg text-white text-sm flex items-center gap-2 border border-white/10 z-10">
                <MonitorUp className="w-4 h-4 text-green-400" />
                {screenShareTrack.participant.name || "User"} is sharing
              </div>
              
              {/* Stacked Video Controls */}
              <div className="absolute bottom-4 right-4 flex flex-col gap-2 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
                <button 
                  onClick={togglePiP}
                  className="bg-black/60 hover:bg-black/90 backdrop-blur-md p-2 rounded-lg text-white border border-white/10 cursor-pointer"
                  title="Picture in Picture"
                >
                  <PictureInPicture className="w-5 h-5" />
                </button>
                <button 
                  onClick={toggleFullscreen}
                  className="bg-black/60 hover:bg-black/90 backdrop-blur-md p-2 rounded-lg text-white border border-white/10 cursor-pointer"
                  title="Toggle Fullscreen"
                >
                  <Maximize2 className="w-5 h-5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center text-muted">
              <MonitorUp className="w-16 h-16 mb-4 opacity-20" />
              <p className="text-xl">No one is sharing their screen</p>
            </div>
          )}
        </div>

        {/* Bottom Row: Voice Participants */}
        <div className="h-28 mt-4 flex gap-4 overflow-x-auto">
          {participantTracks.map((trackRef) => (
            <div 
              key={trackRef.participant.sid} 
              className="min-w-[160px] bg-sidebar rounded-xl border border-subtle flex flex-col items-center justify-center p-2 relative overflow-hidden"
            >
              <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-lg font-bold text-white mb-2 z-10">
                 {(trackRef.participant.name || "U")[0].toUpperCase()}
              </div>
              <span className="text-sm text-main font-medium truncate w-full text-center z-10">
                {trackRef.participant.name || "User"}
              </span>
              {isTrackReference(trackRef) && (
                <div className="absolute inset-0 opacity-0 hover:opacity-100 transition-opacity bg-black z-20">
                   <VideoTrack 
                     trackRef={trackRef} 
                     className="w-full h-full object-cover [&::-webkit-media-controls]:hidden" 
                   />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* FULLSCREEN OVERLAY */}
      {isFullscreen && screenShareTrack && isTrackReference(screenShareTrack) && (
        <div 
          className={`fixed inset-0 z-[9999] bg-black flex items-center justify-center ${!showControls ? 'cursor-none' : ''}`}
          onMouseMove={handleMouseMove}
        >
          <VideoTrack 
            trackRef={screenShareTrack} 
            className="w-full h-full object-contain [&::-webkit-media-controls]:hidden" 
          />
          
          {/* Auto-hiding Exit Button */}
          <button 
            onClick={toggleFullscreen}
            className={`absolute bottom-6 right-6 bg-black/60 hover:bg-black/90 p-3 rounded-full text-white z-[10000] transition-opacity duration-300 border border-white/10 cursor-pointer ${showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            title="Exit Fullscreen"
          >
            <Minimize2 className="w-6 h-6" />
          </button>
        </div>
      )}
    </>
  );
}