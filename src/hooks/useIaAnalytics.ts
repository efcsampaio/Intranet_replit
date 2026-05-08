import { useCallback, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export interface ChartConfig {
  type: "bar" | "line" | "pie" | "table" | "number";
  title: string;
  subtitle: string;
  x_axis_label: string;
  y_axis_label: string;
  value_format: "number" | "currency";
}

export interface DataPoint {
  label: string;
  value: number;
  [extra: string]: any;
}

export interface AnalyticsResult {
  chart_config: ChartConfig;
  data: DataPoint[];
  total: number;
  raw_count: number;
}

const HISTORY_KEY = "ia-analytics-history";

export function useIaAnalytics() {
  const [question, setQuestion] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [result, setResult] = useState<AnalyticsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const speak = useCallback(async (text: string) => {
    if (!text?.trim()) return;
    try {
      stopSpeaking();
      setIsSpeaking(true);
      const { data, error } = await supabase.functions.invoke("ia-analytics-tts", {
        body: { text },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "Falha no TTS");
      const audio = new Audio(`data:${data.mime_type};base64,${data.audio_base64}`);
      audioRef.current = audio;
      audio.onended = () => { setIsSpeaking(false); audioRef.current = null; };
      audio.onerror = () => { setIsSpeaking(false); audioRef.current = null; };
      await audio.play();
    } catch (e: any) {
      setIsSpeaking(false);
      toast.error("Tefinho não conseguiu falar", { description: e?.message });
    }
  }, [stopSpeaking]);

  const greet = useCallback(() => {
    const greetings = [
      "E aí, chefe! Bora trabalhar? Me diz o que você quer descobrir nos dados de hoje.",
      "Opa, tô aqui! Pode mandar a pergunta que eu busco os números pra você.",
      "Fala comigo! Qual relatório a gente vai gerar agora?",
    ];
    const msg = greetings[Math.floor(Math.random() * greetings.length)];
    speak(msg);
  }, [speak]);

  const pushHistory = (q: string) => {
    setHistory(prev => {
      const next = [q, ...prev.filter(x => x !== q)].slice(0, 5);
      try { sessionStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const submitQuestion = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setIsLoading(true);
    setError(null);
    setQuestion(trimmed);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("ia-analytics-query", {
        body: { question: trimmed },
      });
      if (fnErr) throw fnErr;
      if (!data?.ok) throw new Error(data?.error || "Falha ao processar");
      setResult({
        chart_config: data.chart_config,
        data: data.data,
        total: data.total,
        raw_count: data.raw_count,
      });
      pushHistory(trimmed);
    } catch (e: any) {
      const msg = e?.message || "Erro desconhecido";
      setError(msg);
      toast.error("Falha na consulta", { description: msg });
    } finally {
      setIsLoading(false);
    }
  }, []);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((t) => (window as any).MediaRecorder?.isTypeSupported?.(t)) || "";
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => stream.getTracks().forEach(t => t.stop());
      mediaRecorderRef.current = mr;
      mr.start();
      setIsRecording(true);
    } catch (e: any) {
      toast.error("Microfone indisponível", { description: e?.message });
    }
  }, []);

  const stopRecording = useCallback(async () => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    setIsRecording(false);

    const stopped = new Promise<void>((resolve) => {
      mr.addEventListener("stop", () => resolve(), { once: true });
    });
    mr.stop();
    await stopped;

    const recordedType = mr.mimeType || "audio/webm";
    const blob = new Blob(chunksRef.current, { type: recordedType });
    if (!blob.size) return;

    setIsLoading(true);
    try {
      const b64 = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result));
        r.onerror = rej;
        r.readAsDataURL(blob);
      });
      const { data, error: fnErr } = await supabase.functions.invoke("ia-analytics-voice", {
        body: { audio_base64: b64, mime_type: recordedType },
      });
      if (fnErr) throw fnErr;
      if (!data?.ok) throw new Error(data?.error || "Falha na transcrição");
      const transcript = String(data.transcript || "").trim();
      if (!transcript) {
        toast.warning("Não foi possível entender o áudio");
        setIsLoading(false);
        return;
      }
      setQuestion(transcript);
      setIsLoading(false);
      await submitQuestion(transcript);
    } catch (e: any) {
      setIsLoading(false);
      toast.error("Falha no áudio", { description: e?.message });
    }
  }, [submitQuestion]);

  const clearResult = useCallback(() => {
    setResult(null);
    setError(null);
    setQuestion("");
  }, []);

  return {
    question, setQuestion,
    isLoading, isRecording, isSpeaking,
    result, error, history,
    submitQuestion, startRecording, stopRecording, clearResult,
    speak, greet, stopSpeaking,
  };
}
