// IA Analytics Voice — recebe áudio base64 e devolve transcrição via ElevenLabs STT.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ELEVENLABS_API_KEY = Deno.env.get("ELEVENLABS_API_KEY");

function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY não configurado");
    const { audio_base64, mime_type } = await req.json();
    if (!audio_base64) throw new Error("audio_base64 requerido");

    const bytes = b64ToBytes(audio_base64);
    const mt = mime_type || "audio/webm";
    const ext = mt.includes("mp4") ? "mp4" : mt.includes("ogg") ? "ogg" : mt.includes("wav") ? "wav" : "webm";
    const blob = new Blob([bytes], { type: mt });

    const fd = new FormData();
    fd.append("file", blob, `audio.${ext}`);
    fd.append("model_id", "scribe_v2");
    fd.append("language_code", "por");

    const resp = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": ELEVENLABS_API_KEY },
      body: fd,
    });
    const text = await resp.text();
    if (!resp.ok) throw new Error(`ElevenLabs ${resp.status}: ${text.slice(0, 300)}`);
    const j = JSON.parse(text);

    return new Response(JSON.stringify({ ok: true, transcript: j.text ?? "" }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("ia-analytics-voice error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
