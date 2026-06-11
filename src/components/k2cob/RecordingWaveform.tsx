import { useEffect, useRef } from "react";

interface Props {
  stream: MediaStream | null;
  seconds: number;
}

/**
 * Onda sonora discreta em tom verde para feedback visual da gravação.
 * Lê o áudio do MediaStream via Web Audio AnalyserNode e desenha barras
 * verticais animadas em tempo real.
 */
export default function RecordingWaveform({ stream, seconds }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!stream) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    audioCtx.resume?.().catch(() => {});
    ctxRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;
    let quietFrames = 0;

    const draw = () => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const w = c.width;
      const h = c.height;
      ctx.clearRect(0, 0, w, h);
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((sum, v) => sum + v, 0) / Math.max(1, data.length);
      quietFrames = avg < 3 ? quietFrames + 1 : 0;
      const bars = 32;
      const step = Math.floor(data.length / bars);
      const barW = w / bars - 2;
      for (let i = 0; i < bars; i++) {
        const fallback = 0.16 + Math.abs(Math.sin(frame * 0.08 + i * 0.55)) * 0.34;
        const live = data[i * step] / 255;
        const v = quietFrames > 8 ? fallback : Math.max(live, fallback * 0.35);
        const bh = Math.max(2, v * h * 0.9);
        const x = i * (barW + 2);
        const y = (h - bh) / 2;
        ctx.fillStyle = `rgba(34, 197, 94, ${0.45 + v * 0.5})`;
        ctx.fillRect(x, y, barW, bh);
      }
      frame += 1;
      rafRef.current = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      try { source.disconnect(); } catch {}
      try { analyser.disconnect(); } catch {}
      audioCtx.close().catch(() => {});
    };
  }, [stream]);

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <div className="flex items-center gap-3 px-3 py-2 rounded-md bg-green-500/5 border border-green-500/20">
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75 animate-ping" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
      </span>
      <canvas ref={canvasRef} width={320} height={28} className="flex-1 h-7" />
      <span className="text-xs font-mono text-green-300/90 tabular-nums">{mm}:{ss}</span>
    </div>
  );
}
