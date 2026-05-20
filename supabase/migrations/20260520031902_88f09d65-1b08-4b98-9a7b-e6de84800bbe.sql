
-- Tabela nap_kmz
CREATE TABLE IF NOT EXISTS public.nap_kmz (
  id           bigserial PRIMARY KEY,
  nome_kmz     text NOT NULL UNIQUE,
  tipo         text NOT NULL,
  prefixo      text NOT NULL,
  nome_exibido text NOT NULL,
  lat          double precision NOT NULL,
  lng          double precision NOT NULL,
  raw_coords   text,
  criado_em    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nap_kmz_prefixo ON public.nap_kmz(prefixo);
CREATE INDEX IF NOT EXISTS idx_nap_kmz_tipo ON public.nap_kmz(tipo);

ALTER TABLE public.nap_kmz ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read nap_kmz"
  ON public.nap_kmz FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins manage nap_kmz"
  ON public.nap_kmz FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Colunas em naps
ALTER TABLE public.naps ADD COLUMN IF NOT EXISTS tipo_nap text DEFAULT 'CA';
ALTER TABLE public.naps ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE public.naps ADD COLUMN IF NOT EXISTS lng double precision;

-- Bucket Storage
INSERT INTO storage.buckets (id, name, public)
VALUES ('kmz-imports', 'kmz-imports', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read kmz-imports"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'kmz-imports');

CREATE POLICY "Admins upload kmz-imports"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'kmz-imports' AND has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins update kmz-imports"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'kmz-imports' AND has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins delete kmz-imports"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'kmz-imports' AND has_role(auth.uid(), 'admin'::app_role));
