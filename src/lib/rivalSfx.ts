/**
 * 🔊 Efeitos sonoros sintetizados via Web Audio API para a "Parada da Concorrência".
 * Sem dependências externas, sem chave de API, sem latência de rede.
 */

let ctx: AudioContext | null = null;
function getCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = (window.AudioContext || (window as any).webkitAudioContext);
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** "Swoosh" caótico — concorrência entrando em pânico */
export function playPanicSwoosh() {
  const ac = getCtx();
  if (!ac) return;
  const now = ac.currentTime;

  // Ruído de "vento/correria"
  const bufferSize = ac.sampleRate * 1.2;
  const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  }
  const noise = ac.createBufferSource();
  noise.buffer = buffer;
  const noiseFilter = ac.createBiquadFilter();
  noiseFilter.type = "bandpass";
  noiseFilter.frequency.setValueAtTime(800, now);
  noiseFilter.frequency.exponentialRampToValueAtTime(2200, now + 0.6);
  noiseFilter.frequency.exponentialRampToValueAtTime(500, now + 1.2);
  const noiseGain = ac.createGain();
  noiseGain.gain.setValueAtTime(0.0001, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.25, now + 0.08);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
  noise.connect(noiseFilter).connect(noiseGain).connect(ac.destination);
  noise.start(now);
  noise.stop(now + 1.25);

  // Slide cartoon descendente (tipo "uéééé" de derrota)
  const osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(880, now + 0.05);
  osc.frequency.exponentialRampToValueAtTime(140, now + 1.0);
  const oscGain = ac.createGain();
  oscGain.gain.setValueAtTime(0.0001, now + 0.05);
  oscGain.gain.exponentialRampToValueAtTime(0.18, now + 0.15);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
  osc.connect(oscGain).connect(ac.destination);
  osc.start(now + 0.05);
  osc.stop(now + 1.15);
}

/** Bipe curto sincronizado com o piscar do texto */
export function playBlinkBeep() {
  const ac = getCtx();
  if (!ac) return;
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = "square";
  osc.frequency.setValueAtTime(660, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
  osc.connect(gain).connect(ac.destination);
  osc.start(now);
  osc.stop(now + 0.14);
}
