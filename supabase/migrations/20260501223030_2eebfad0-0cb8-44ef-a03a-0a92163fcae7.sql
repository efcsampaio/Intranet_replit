-- Bucket público para áudios reutilizáveis do bot
INSERT INTO storage.buckets (id, name, public)
VALUES ('bot-audio', 'bot-audio', true)
ON CONFLICT (id) DO NOTHING;

-- Políticas: leitura pública, escrita só por admins
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-audio public read') THEN
    CREATE POLICY "bot-audio public read"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'bot-audio');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-audio admin write') THEN
    CREATE POLICY "bot-audio admin write"
      ON storage.objects FOR INSERT
      WITH CHECK (bucket_id = 'bot-audio' AND public.has_role(auth.uid(), 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-audio admin update') THEN
    CREATE POLICY "bot-audio admin update"
      ON storage.objects FOR UPDATE
      USING (bucket_id = 'bot-audio' AND public.has_role(auth.uid(), 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-audio admin delete') THEN
    CREATE POLICY "bot-audio admin delete"
      ON storage.objects FOR DELETE
      USING (bucket_id = 'bot-audio' AND public.has_role(auth.uid(), 'admin'));
  END IF;
END $$;

-- Configuração do som ambiente
ALTER TABLE public.whatsapp_ai_config
  ADD COLUMN IF NOT EXISTS tts_ambient_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tts_ambient_volume numeric NOT NULL DEFAULT 0.15,
  ADD COLUMN IF NOT EXISTS tts_ambient_url text;