
-- Tabela de comunicados do letreiro
CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message text NOT NULL,
  level text NOT NULL CHECK (level IN ('baixo','medio','alto')),
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índice parcial para busca rápida do anúncio ativo
CREATE INDEX announcements_active_idx ON public.announcements(active) WHERE active = true;

-- Habilitar RLS
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- Leitura pública para usuários autenticados
CREATE POLICY "Anyone can read announcements"
  ON public.announcements FOR SELECT
  TO anon, authenticated
  USING (true);

-- Escrita aberta (controle de permissão feito na aplicação enquanto auth é mock)
CREATE POLICY "Authenticated users can insert announcements"
  ON public.announcements FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Authenticated users can update announcements"
  ON public.announcements FOR UPDATE
  TO anon, authenticated
  USING (true);

CREATE POLICY "Authenticated users can delete announcements"
  ON public.announcements FOR DELETE
  TO anon, authenticated
  USING (true);

-- Publicar para realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;
