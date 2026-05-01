// Gera um loop de ambiente de call center via ElevenLabs SFX,
// converte para PCM 16-bit mono 44.1kHz e salva no Storage (bucket bot-audio).
// A URL pública resultante é gravada em whatsapp_ai_config.tts_ambient_url.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
// Importa diretamente o build sem WebWorker (evita "node:vm" no edge runtime).
import { MPEGDecoder } from "https://esm.sh/mpg123-decoder@1.0.3/dist/mpg123-decoder.min.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const TARGET_SR = 44100;

function downsampleOrPassthrough(
  input: Float32Array,
  inputSr: number,
  targetSr: number,
): Float32Array {
  if (inputSr === targetSr) return input;
  const ratio = inputSr / targetSr;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i * ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const t = srcIdx - i0;
    out[i] = input[i0] * (1 - t) + input[i1] * t;
  }
  return out;
}

function floatToPcm16(input: Float32Array): Uint8Array {
  const buf = new ArrayBuffer(input.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < input.length; i++) {
    let s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const ELEVEN_KEY = Deno.env.get("ELEVENLABS_API_KEY");
    const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!ELEVEN_KEY) {
      return new Response(JSON.stringify({ error: "ELEVENLABS_API_KEY não configurada" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const prompt = body.prompt ??
      "Subtle call center background ambience: distant indistinct human chatter, soft keyboard typing, muted office hum. No music, no clear voices, no phone rings. Continuous loop, low intensity.";
    const duration = Math.min(Math.max(Number(body.duration ?? 22), 5), 22);

    console.log("[ambient] gerando SFX:", { duration, prompt: prompt.slice(0, 80) });

    // 1) Gera SFX em MP3
    const sfxRes = await fetch("https://api.elevenlabs.io/v1/sound-generation", {
      method: "POST",
      headers: { "xi-api-key": ELEVEN_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        text: prompt,
        duration_seconds: duration,
        prompt_influence: 0.4,
      }),
    });
    if (!sfxRes.ok) {
      const err = await sfxRes.text();
      console.error("[ambient] sfx fail:", sfxRes.status, err.slice(0, 300));
      return new Response(JSON.stringify({ error: "ElevenLabs SFX falhou", detail: err.slice(0, 300) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const mp3Buf = new Uint8Array(await sfxRes.arrayBuffer());
    console.log("[ambient] mp3 baixado:", mp3Buf.length, "bytes");

    // 2) Decode MP3 → Float32 PCM
    const decoder = new MPEGDecoder();
    await decoder.ready;
    const decoded = decoder.decode(mp3Buf);
    decoder.free();

    if (!decoded.channelData?.length) {
      return new Response(JSON.stringify({ error: "decode mp3 vazio" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // mono mix
    const ch0 = decoded.channelData[0];
    const ch1 = decoded.channelData[1] ?? ch0;
    const mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;

    // 3) Resample → 44.1kHz
    const resampled = downsampleOrPassthrough(mono, decoded.sampleRate, TARGET_SR);

    // 4) Float32 → PCM16 little-endian
    const pcm = floatToPcm16(resampled);
    console.log("[ambient] pcm pronto:", pcm.length, "bytes (", (pcm.length / 2 / TARGET_SR).toFixed(2), "s )");

    // 5) Upload ao Storage
    const supa = createClient(SUPA_URL, SERVICE_KEY);
    const filename = `call-center-${Date.now()}.pcm`;
    const { error: upErr } = await supa.storage
      .from("bot-audio")
      .upload(filename, pcm, {
        contentType: "application/octet-stream",
        upsert: true,
      });
    if (upErr) {
      console.error("[ambient] upload fail:", upErr);
      return new Response(JSON.stringify({ error: "upload falhou", detail: upErr.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: pub } = supa.storage.from("bot-audio").getPublicUrl(filename);
    const url = pub.publicUrl;

    // 6) Atualiza config (linha única)
    const { data: cfgRow } = await supa
      .from("whatsapp_ai_config")
      .select("id")
      .limit(1)
      .maybeSingle();
    if (cfgRow?.id) {
      await supa
        .from("whatsapp_ai_config")
        .update({ tts_ambient_url: url })
        .eq("id", cfgRow.id);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        url,
        sample_rate: TARGET_SR,
        duration_seconds: pcm.length / 2 / TARGET_SR,
        bytes: pcm.length,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[ambient] erro:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
