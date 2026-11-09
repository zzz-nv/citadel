// Centralized list of all UI sound filenames 
export const SOUNDS = {
  CONNECT: { name: 'connect', volume: 0.2 },
  DISCONNECT: { name: 'disconnect', volume: 0.2 },
  MUTE: { name: 'toggle-off', volume: 0.2 },
  UNMUTE: { name: 'toggle-on', volume: 0.2 },
  SUCCESS: { name: 'success', volume: 0.2 },
  ERROR: { name: 'error', volume: 0.2 }
} as const;