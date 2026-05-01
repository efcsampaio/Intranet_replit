
-- Bucket público para materiais de marketing do Bot IA
INSERT INTO storage.buckets (id, name, public)
VALUES ('bot-marketing', 'bot-marketing', true)
ON CONFLICT (id) DO NOTHING;

-- Policies do bucket
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-marketing public read') THEN
    CREATE POLICY "bot-marketing public read"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'bot-marketing');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-marketing authenticated write') THEN
    CREATE POLICY "bot-marketing authenticated write"
      ON storage.objects FOR INSERT
      WITH CHECK (bucket_id = 'bot-marketing' AND auth.role() = 'authenticated');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-marketing authenticated update') THEN
    CREATE POLICY "bot-marketing authenticated update"
      ON storage.objects FOR UPDATE
      USING (bucket_id = 'bot-marketing' AND auth.role() = 'authenticated');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot-marketing authenticated delete') THEN
    CREATE POLICY "bot-marketing authenticated delete"
      ON storage.objects FOR DELETE
      USING (bucket_id = 'bot-marketing' AND auth.role() = 'authenticated');
  END IF;
END $$;

-- Tabela de materiais de marketing usados pelo Bot IA
CREATE TABLE IF NOT EXISTS public.bot_marketing_materials (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL DEFAULT 'image', -- image | pdf | video | document
  file_url TEXT NOT NULL,
  mime_type TEXT,
  caption TEXT, -- legenda padrão enviada junto do arquivo
  tags TEXT[] DEFAULT '{}',
  is_default_for_plans BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.bot_marketing_materials ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot_marketing_materials read auth') THEN
    CREATE POLICY "bot_marketing_materials read auth"
      ON public.bot_marketing_materials FOR SELECT
      TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'bot_marketing_materials write auth') THEN
    CREATE POLICY "bot_marketing_materials write auth"
      ON public.bot_marketing_materials FOR ALL
      TO authenticated USING (true) WITH CHECK (true);
  END IF;
END $$;

CREATE TRIGGER trg_bot_marketing_materials_updated_at
  BEFORE UPDATE ON public.bot_marketing_materials
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Garantir apenas 1 default por flag (soft constraint via índice parcial)
CREATE UNIQUE INDEX IF NOT EXISTS bot_marketing_one_default_plans
  ON public.bot_marketing_materials ((1)) WHERE is_default_for_plans = true AND active = true;
