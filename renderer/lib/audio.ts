let audioCtx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();

export const initAudio = () => {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: "interactive" });
  }
};

export const preloadSound = async (name: string) => {
  if (!audioCtx) initAudio();
  if (buffers.has(name) || !audioCtx) return;

  try {
    // Absolute path from the app root. A relative URL would resolve against the
    // current route (e.g. app://-/login/sounds/join.mp3) and 404 in production.
    const soundUrl = `/sounds/${name}.mp3`;
    const res = await fetch(soundUrl);
    
    if (!res.ok) throw new Error(`Failed to fetch sound: ${res.status}`);
    
    const arrayBuffer = await res.arrayBuffer();
    const buffer = await audioCtx.decodeAudioData(arrayBuffer);
    buffers.set(name, buffer);
  } catch (e) {
    console.error(`Failed to load sound: ${name}`, e);
  }
};

export const playSound = (name: string, volume = 0.5) => {
  if (!audioCtx || !buffers.has(name)) return;
  
  // Resume context if suspended 
  if (audioCtx.state === 'suspended') audioCtx.resume();

  const source = audioCtx.createBufferSource();
  source.buffer = buffers.get(name)!;
  
  const gainNode = audioCtx.createGain();
  gainNode.gain.value = volume;
  
  source.connect(gainNode).connect(audioCtx.destination);
  source.start(0);
};