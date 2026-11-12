"use client";

import { useState, useEffect } from "react";

export function KeybindRecorder({ currentBind, onChange }: { currentBind: string, onChange: (bind: string) => void }) {
  const [isRecording, setIsRecording] = useState(false);

  useEffect(() => {
    if (!isRecording) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Ignore if they just press a modifier key alone
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

      const parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Meta');
      
      parts.push(e.key.toUpperCase());
      
      onChange(parts.join('+'));
      setIsRecording(false);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isRecording, onChange]);

  return (
    <button
      onClick={() => setIsRecording(!isRecording)}
      className={`px-4 py-2 rounded-lg border font-mono text-sm shadow-sm transition-all min-w-[140px] ${
        isRecording 
          ? 'bg-accent/20 border-accent text-accent animate-pulse' 
          : 'bg-input border-subtle text-main hover:bg-hover transition-colors duration-75'
      }`}
    >
      {isRecording ? 'Press keys...' : currentBind}
    </button>
  );
}