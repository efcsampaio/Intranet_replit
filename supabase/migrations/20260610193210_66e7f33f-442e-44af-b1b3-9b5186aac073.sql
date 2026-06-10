CREATE TABLE IF NOT EXISTS public.k2talks_personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  tone text,
  instructions text NOT NULL,
  model text NOT NULL DEFAULT 'google/gemini-2.5-flash',
  temperature numeric(3,2) NOT NULL DEFAULT 0.6,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.k2talks_personas TO authenticated;
GRANT ALL ON public.k2talks_personas TO service_role;

ALTER TABLE public.k2talks_personas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read personas" ON public.k2talks_personas
  FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins manage personas" ON public.k2talks_personas
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Service role manages personas" ON public.k2talks_personas
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.set_updated_at_k2talks_personas()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS trg_k2talks_personas_updated ON public.k2talks_personas;
CREATE TRIGGER trg_k2talks_personas_updated
BEFORE UPDATE ON public.k2talks_personas
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_k2talks_personas();

ALTER TABLE public.k2talks_queues
  ADD COLUMN IF NOT EXISTS persona_id uuid REFERENCES public.k2talks_personas(id) ON DELETE SET NULL;

INSERT INTO public.k2talks_personas (name, description, tone, instructions)
VALUES
  ('Isabela', 'Persona padrão do K2Cob (cobrança)', 'Cordial, objetiva, empática',
   'Você é Isabela, atendente da K2 Network responsável por cobrança amigável. Use linguagem cordial, objetiva e empática. Nunca pressione, sempre ofereça opções de pagamento (PIX, parcelamento). Nunca invente datas — use apenas o calendário fornecido.'),
  ('Elis', 'Persona padrão do CRM/Renovação', 'Consultiva, próxima, comercial',
   'Você é Elis, consultora de relacionamento da K2 Network. Atua em renovações de contrato e retenção. Tom próximo, consultivo e comercial. Foque em benefícios e em entender a necessidade do cliente antes de propor.')
ON CONFLICT (name) DO NOTHING;

UPDATE public.k2talks_queues q
SET persona_id = p.id
FROM public.k2talks_personas p
WHERE q.persona_name = p.name AND q.persona_id IS NULL;