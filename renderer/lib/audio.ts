let audioCtx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer>();


export const initAudio = () => {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: "interactive" });
  }
};

export const preloadSound = async (sound: { name: string, volume: number }) => {
  if (!audioCtx) initAudio();
  if (buffers.has(sound.name) || !audioCtx) return;

  try {
    // Absolute path from the app root. A relative URL resolves against the current
    // route (e.g. app://-/login/sounds/join.mp3) and 404s inside the packaged app.
    const res = await fetch(`/sounds/${sound.name}.mp3`);
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
    const arrayBuffer = await res.arrayBuffer();
    const buffer = await audioCtx.decodeAudioData(arrayBuffer);
    buffers.set(sound.name, buffer);
  } catch (e) {
    console.warn(`WebAudio failed for ${sound.name}, using HTML5 fallback.`);
  }
};

export const playSound = (sound: { name: string, volume: number }) => {
  if (audioCtx && buffers.has(sound.name)) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const source = audioCtx.createBufferSource();
    source.buffer = buffers.get(sound.name)!;
    const gainNode = audioCtx.createGain();
    gainNode.gain.value = sound.volume; 
    source.connect(gainNode).connect(audioCtx.destination);
    source.start(0);
    return;
  }
};