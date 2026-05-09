// IA Analytics TTS — Tefinho voice (ElevenLabs)
import { encode as base64Encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ELEVENLABS_API_KEY = Deno.env.get("ELEVENLABS_API_KEY");
const TEFINHO_VOICE_ID = "kRqj4FYMI1DwPMoDJEib";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    if (!ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY não configurado");
    const { text, voice_id } = await req.json();
    const cleanText = String(text || "").trim().slice(0, 2000);
    if (!cleanText) throw new Error("text requerido");

    const vid = voice_id || TEFINHO_VOICE_ID;
    const resp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${vid}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": ELEVENLABS_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: cleanText,
          model_id: "eleven_turbo_v2_5",
          language_code: "pt",
          voice_settings: {
            stability: 0.30,
            similarity_boost: 0.72,
            style: 0.65,
            use_speaker_boost: true,
            speed: 1.06,
          },
          apply_text_normalization: "auto",
        }),
      }
    );

    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(`ElevenLabs TTS falhou: ${resp.status} ${err}`);
    }

    const buf = await resp.arrayBuffer();
    const audio_base64 = base64Encode(new Uint8Array(buf));

    return new Response(JSON.stringify({ ok: true, audio_base64, mime_type: "audio/mpeg" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
