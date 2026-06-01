// Web Audio API Sound Effects Synthesizer helper

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
  return audioCtx;
}

export function playHoverTick() {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  
  osc.type = "sine";
  osc.frequency.setValueAtTime(600, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.05);
  
  gain.gain.setValueAtTime(0.01, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
  
  osc.connect(gain);
  gain.connect(ctx.destination);
  
  osc.start();
  osc.stop(ctx.currentTime + 0.05);
}

export function playSelectSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();
  
  osc1.type = "sine";
  osc1.frequency.setValueAtTime(330, ctx.currentTime); // E4
  osc1.frequency.setValueAtTime(659.25, ctx.currentTime + 0.08); // E5
  
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(440, ctx.currentTime); // A4
  osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
  
  gain.gain.setValueAtTime(0.08, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
  
  osc1.connect(gain);
  osc2.connect(gain);
  gain.connect(ctx.destination);
  
  osc1.start();
  osc2.start();
  osc1.stop(ctx.currentTime + 0.35);
  osc2.stop(ctx.currentTime + 0.35);
}

export function playToggleSound(isOpen: boolean) {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  
  osc.type = "sine";
  
  if (isOpen) {
    // Ascending chime
    osc.frequency.setValueAtTime(261.63, ctx.currentTime); // C4
    osc.frequency.exponentialRampToValueAtTime(523.25, ctx.currentTime + 0.15); // C5
  } else {
    // Descending chime
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
    osc.frequency.exponentialRampToValueAtTime(261.63, ctx.currentTime + 0.15); // C4
  }
  
  gain.gain.setValueAtTime(0.05, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
  
  osc.connect(gain);
  gain.connect(ctx.destination);
  
  osc.start();
  osc.stop(ctx.currentTime + 0.2);
}

export function playDissipateSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  
  // Create beautiful sparkling wind noise using multiple quick oscillators
  const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6 arpeggio
  
  notes.forEach((freq, index) => {
    const timeOffset = index * 0.04;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, ctx.currentTime + timeOffset);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, ctx.currentTime + timeOffset + 0.15);
    
    gain.gain.setValueAtTime(0.03, ctx.currentTime + timeOffset);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + timeOffset + 0.2);
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start(ctx.currentTime + timeOffset);
    osc.stop(ctx.currentTime + timeOffset + 0.25);
  });
}
