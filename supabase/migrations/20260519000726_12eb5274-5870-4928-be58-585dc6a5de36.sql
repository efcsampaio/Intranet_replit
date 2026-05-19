
-- Tabela de descrições por NAP
CREATE TABLE IF NOT EXISTS public.naps (
  prefixo_nap text PRIMARY KEY,
  descricao text,
  logradouro_base text,
  bairro_base text,
  num_min int,
  num_max int,
  total_clientes int,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.naps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage naps" ON public.naps;
CREATE POLICY "Admins manage naps" ON public.naps
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Authenticated read naps" ON public.naps;
CREATE POLICY "Authenticated read naps" ON public.naps
  FOR SELECT TO authenticated USING (true);

-- Função que recalcula descrições por NAP
CREATE OR REPLACE FUNCTION public.atualizar_descricoes_naps()
RETURNS TABLE(prefixo_nap text, descricao text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT
      c.prefixo_nap,
      c.endereco,
      -- logradouro: tudo antes da primeira vírgula, removendo parênteses
      NULLIF(trim(regexp_replace(split_part(c.endereco, ',', 1), '\s*\([^)]*\)\s*', ' ', 'g')), '') AS logradouro,
      -- número: primeiro número após a primeira vírgula
      NULLIF((regexp_match(split_part(c.endereco, ',', 2), '(\d+)'))[1], '')::int AS numero,
      -- bairro: entre "—" e a próxima vírgula
      NULLIF(trim((regexp_match(c.endereco, '—\s*([^,]+)'))[1]), '') AS bairro
    FROM public.clientes_ixc c
    WHERE c.prefixo_nap IS NOT NULL
      AND c.endereco IS NOT NULL
      AND (
        (EXISTS (SELECT 1 FROM public.clientes_ixc x WHERE x.status_internet = 'A')
         AND c.status_internet = 'A')
        OR NOT EXISTS (SELECT 1 FROM public.clientes_ixc x WHERE x.status_internet = 'A')
      )
  ),
  log_freq AS (
    SELECT prefixo_nap, logradouro, count(*) AS n,
           row_number() OVER (PARTITION BY prefixo_nap ORDER BY count(*) DESC, logradouro) AS rk
    FROM base WHERE logradouro IS NOT NULL
    GROUP BY prefixo_nap, logradouro
  ),
  bai_freq AS (
    SELECT prefixo_nap, bairro, count(*) AS n,
           row_number() OVER (PARTITION BY prefixo_nap ORDER BY count(*) DESC, bairro) AS rk
    FROM base WHERE bairro IS NOT NULL
    GROUP BY prefixo_nap, bairro
  ),
  topo AS (
    SELECT
      b.prefixo_nap,
      (SELECT l.logradouro FROM log_freq l WHERE l.prefixo_nap = b.prefixo_nap AND l.rk = 1) AS logradouro_base,
      (SELECT br.bairro FROM bai_freq br WHERE br.prefixo_nap = b.prefixo_nap AND br.rk = 1) AS bairro_base
    FROM base b
    GROUP BY b.prefixo_nap
  ),
  nums AS (
    SELECT
      b.prefixo_nap,
      min(b.numero) AS num_min,
      max(b.numero) AS num_max,
      count(*) AS total_clientes
    FROM base b
    JOIN topo t ON t.prefixo_nap = b.prefixo_nap
    WHERE b.logradouro IS NOT DISTINCT FROM t.logradouro_base
      AND b.bairro IS NOT DISTINCT FROM t.bairro_base
      AND b.numero IS NOT NULL
    GROUP BY b.prefixo_nap
  ),
  final AS (
    SELECT
      t.prefixo_nap,
      t.logradouro_base,
      t.bairro_base,
      n.num_min,
      n.num_max,
      COALESCE(n.total_clientes, 0) AS total_clientes,
      'NAP ' || t.prefixo_nap || ' - '
        || COALESCE(t.logradouro_base, 'logradouro desconhecido')
        || COALESCE(', ' || t.bairro_base, '')
        || CASE
             WHEN n.num_min IS NOT NULL AND n.num_max IS NOT NULL
               THEN ', atende atualmente dos números ' || n.num_min || ' ao ' || n.num_max
             ELSE ''
           END AS descricao
    FROM topo t
    LEFT JOIN nums n ON n.prefixo_nap = t.prefixo_nap
  )
  INSERT INTO public.naps AS d
    (prefixo_nap, descricao, logradouro_base, bairro_base, num_min, num_max, total_clientes, atualizado_em)
  SELECT f.prefixo_nap, f.descricao, f.logradouro_base, f.bairro_base, f.num_min, f.num_max, f.total_clientes, now()
  FROM final f
  ON CONFLICT (prefixo_nap) DO UPDATE
    SET descricao = EXCLUDED.descricao,
        logradouro_base = EXCLUDED.logradouro_base,
        bairro_base = EXCLUDED.bairro_base,
        num_min = EXCLUDED.num_min,
        num_max = EXCLUDED.num_max,
        total_clientes = EXCLUDED.total_clientes,
        atualizado_em = now()
  RETURNING d.prefixo_nap, d.descricao;
END;
$$;
