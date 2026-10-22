"use client";

import { useTracks, VideoTrack, isTrackReference } from "@livekit/components-react";
import { Track } from "livekit-client";
import { MonitorUp, Loader2 } from "lucide-react";

export function VoiceStage({ channelName }: { channelName: string }) {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  const screenShareTrack = tracks.find((t) => t.source === Track.Source.ScreenShare);
  const participantTracks = tracks.filter((t) => t.source === Track.Source.Camera);

  if (tracks.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#000000]">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-[#000000] p-4 min-h-0 relative">
      
      {/* Main Video Area */}
      <div className="flex-1 flex items-center justify-center bg-[#050508] border border-subtle rounded-xl overflow-hidden relative shadow-lg">
        {screenShareTrack && isTrackReference(screenShareTrack) ? (
          <>
            <VideoTrack 
              trackRef={screenShareTrack} 
              className="w-full h-full object-contain" 
            />
            <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-lg text-white text-sm flex items-center gap-2 border border-white/10">
              <MonitorUp className="w-4 h-4 text-green-400" />
              {screenShareTrack.participant.name || "User"} is sharing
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
            {/* Avatar */}
            <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-lg font-bold text-white mb-2 z-10">
               {(trackRef.participant.name || "U")[0].toUpperCase()}
            </div>
            <span className="text-sm text-main font-medium truncate w-full text-center z-10">
              {trackRef.participant.name || "User"}
            </span>

            {/* Video if camera is on (hover to reveal) */}
            {isTrackReference(trackRef) && (
              <div className="absolute inset-0 opacity-0 hover:opacity-100 transition-opacity bg-black z-20">
                 <VideoTrack trackRef={trackRef} className="w-full h-full object-cover" />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}