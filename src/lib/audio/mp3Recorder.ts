type LameEncoder = {
  encodeBuffer: (left: Int16Array, right?: Int16Array) => Int8Array;
  flush: () => Int8Array;
};

declare global {
  interface Window {
    lamejs?: {
      Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => LameEncoder;
    };
    webkitAudioContext?: typeof AudioContext;
  }
}

let lameLoadPromise: Promise<void> | null = null;

const loadLame = async () => {
  if (window.lamejs?.Mp3Encoder) return;
  if (lameLoadPromise) return lameLoadPromise;

  lameLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-k2-lame="true"]');
    const script = existing ?? document.createElement("script");

    const done = () => {
      if (window.lamejs?.Mp3Encoder) resolve();
      else reject(new Error("Codificador MP3 indisponível."));
    };

    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => reject(new Error("Falha ao carregar codificador MP3.")), {
      once: true,
    });

    if (!existing) {
      script.src = "/vendor/lame.min.js";
      script.async = true;
      script.dataset.k2Lame = "true";
      document.head.appendChild(script);
    } else {
      window.setTimeout(done, 0);
    }
  });

  return lameLoadPromise;
};

const floatToInt16 = (input: Float32Array) => {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
};

const mergeSamples = (chunks: Int16Array[]) => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
};

export class BrowserMp3Recorder {
  private audioCtx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private samples: Int16Array[] = [];
  private sampleRate = 44100;
  private recording = false;

  constructor(private readonly config: { bitRate?: number } = {}) {}

  async start(stream: MediaStream) {
    await loadLame();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("Web Audio indisponível neste navegador.");

    this.audioCtx = new AudioCtx();
    await this.audioCtx.resume?.();
    this.sampleRate = this.audioCtx.sampleRate || 44100;
    this.samples = [];
    this.recording = true;

    this.source = this.audioCtx.createMediaStreamSource(stream);
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;

    this.processor.onaudioprocess = (event) => {
      if (!this.recording) return;
      const channel = event.inputBuffer.getChannelData(0);
      this.samples.push(floatToInt16(channel));
    };

    this.source.connect(this.processor);
    this.processor.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);
  }

  async stop() {
    this.recording = false;
    this.disconnectAudioGraph();

    const pcm = mergeSamples(this.samples);
    this.samples = [];
    if (pcm.length === 0) return new Blob([], { type: "audio/mpeg" });

    await loadLame();
    const encoder = new window.lamejs!.Mp3Encoder(1, this.sampleRate, this.config.bitRate ?? 96);
    const mp3Chunks: Int8Array[] = [];
    const maxSamples = 1152;

    for (let i = 0; i < pcm.length; i += maxSamples) {
      const mp3Buffer = encoder.encodeBuffer(pcm.subarray(i, i + maxSamples));
      if (mp3Buffer.length > 0) mp3Chunks.push(mp3Buffer);
    }

    const end = encoder.flush();
    if (end.length > 0) mp3Chunks.push(end);

    const blobParts = mp3Chunks.map((chunk) => {
      const copy = new Uint8Array(chunk.length);
      copy.set(chunk);
      return copy.buffer.slice(0);
    });

    return new Blob(blobParts, { type: "audio/mpeg" });
  }

  cancel() {
    this.recording = false;
    this.samples = [];
    this.disconnectAudioGraph();
  }

  private disconnectAudioGraph() {
    try { this.source?.disconnect(); } catch {}
    try { this.processor?.disconnect(); } catch {}
    try { this.silentGain?.disconnect(); } catch {}
    this.processor = null;
    this.source = null;
    this.silentGain = null;

    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
  }
}