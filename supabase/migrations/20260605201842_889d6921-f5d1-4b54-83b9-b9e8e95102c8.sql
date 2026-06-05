DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'k2cob_contratos_alvo'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_contratos_alvo;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'k2cob_outreach'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_outreach;
  END IF;
END $$;