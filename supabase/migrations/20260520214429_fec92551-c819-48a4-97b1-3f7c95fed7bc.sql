-- 1) Função canonicalizadora
CREATE OR REPLACE FUNCTION public.normalize_nap_prefix(p text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  m text[];
  tipo text;
  num text;
  suf text;
BEGIN
  IF p IS NULL OR p = '' THEN
    RETURN NULL;
  END IF;

  -- ARG_/DG_ : separa parte numérica (com zeros à esquerda) de sufixo alfabético
  m := regexp_match(p, '^(ARG|DG)_0*([0-9]+)([a-zA-Z]*)$', 'i');
  IF m IS NOT NULL THEN
    tipo := upper(m[1]);
    num  := m[2];
    suf  := lower(COALESCE(m[3], ''));
    RETURN tipo || '_' || num || suf;
  END IF;

  -- CA puro (só dígitos) -> remove zeros à esquerda
  IF p ~ '^[0-9]+$' THEN
    RETURN ltrim(p, '0');
  END IF;

  RETURN p;
END;
$$;

-- 2) Atualiza extract_nap_prefix para retornar já canonicalizado
CREATE OR REPLACE FUNCTION public.extract_nap_prefix(login text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  m text[];
  tipo text;
  sufixo text;
BEGIN
  IF login IS NULL OR login = '' THEN
    RETURN NULL;
  END IF;
  m := regexp_match(login, '^([a-zA-Z]+)_([a-zA-Z0-9]+)@', 'i');
  IF m IS NULL THEN
    RETURN NULL;
  END IF;
  tipo := upper(m[1]);
  sufixo := m[2];
  IF tipo = 'CA' THEN
    RETURN public.normalize_nap_prefix(sufixo);
  END IF;
  RETURN public.normalize_nap_prefix(tipo || '_' || sufixo);
END;
$$;

-- 3) Normaliza clientes_ixc (trigger tg_clientes_ixc_set_prefixo já vai recalcular)
UPDATE public.clientes_ixc
SET prefixo_nap = public.normalize_nap_prefix(prefixo_nap)
WHERE prefixo_nap IS NOT NULL
  AND prefixo_nap IS DISTINCT FROM public.normalize_nap_prefix(prefixo_nap);

-- 4) Normaliza nap_kmz
UPDATE public.nap_kmz
SET prefixo_nap = public.normalize_nap_prefix(prefixo_nap)
WHERE prefixo_nap IS NOT NULL
  AND prefixo_nap IS DISTINCT FROM public.normalize_nap_prefix(prefixo_nap);

-- 5) Mescla duplicatas na tabela naps
DO $$
DECLARE
  r RECORD;
  canon text;
  exists_target boolean;
BEGIN
  -- Trata em duas fases: primeiro merges (canônico já existe), depois renames simples
  FOR r IN
    SELECT prefixo_nap, lat, lng, tipo_nap, nome_exibido, descricao,
           logradouro_base, bairro_base, num_min, num_max, total_clientes,
           qtd_logradouros, logradouros
    FROM public.naps
  LOOP
    canon := public.normalize_nap_prefix(r.prefixo_nap);
    IF canon IS NULL OR canon = r.prefixo_nap THEN
      CONTINUE;
    END IF;

    SELECT EXISTS(SELECT 1 FROM public.naps WHERE prefixo_nap = canon) INTO exists_target;

    IF exists_target THEN
      -- preserva geolocalização/tipo/nome do KMZ se o canônico estiver sem
      UPDATE public.naps t
      SET lat          = COALESCE(t.lat,          r.lat),
          lng          = COALESCE(t.lng,          r.lng),
          tipo_nap     = COALESCE(t.tipo_nap,     r.tipo_nap),
          nome_exibido = COALESCE(t.nome_exibido, r.nome_exibido)
      WHERE t.prefixo_nap = canon;

      DELETE FROM public.naps WHERE prefixo_nap = r.prefixo_nap;
    ELSE
      UPDATE public.naps SET prefixo_nap = canon WHERE prefixo_nap = r.prefixo_nap;
    END IF;
  END LOOP;
END $$;

-- 6) Reagrega clientes nas NAPs
SELECT public.atualizar_descricoes_naps();