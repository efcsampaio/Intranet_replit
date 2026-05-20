-- 1) Função para extrair o prefixo de NAP a partir do login PPPoE
CREATE OR REPLACE FUNCTION public.extract_nap_prefix(login text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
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
    RETURN lower(sufixo);
  END IF;
  RETURN tipo || '_' || sufixo;
END;
$$;

-- 2) Trigger para manter prefixo_nap sempre atualizado em clientes_ixc
CREATE OR REPLACE FUNCTION public.tg_clientes_ixc_set_prefixo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.prefixo_nap := public.extract_nap_prefix(NEW.login_pppoe);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clientes_ixc_set_prefixo ON public.clientes_ixc;
CREATE TRIGGER trg_clientes_ixc_set_prefixo
BEFORE INSERT OR UPDATE OF login_pppoe ON public.clientes_ixc
FOR EACH ROW EXECUTE FUNCTION public.tg_clientes_ixc_set_prefixo();

-- 3) Backfill nos clientes existentes
UPDATE public.clientes_ixc
SET prefixo_nap = public.extract_nap_prefix(login_pppoe)
WHERE login_pppoe IS NOT NULL
  AND prefixo_nap IS DISTINCT FROM public.extract_nap_prefix(login_pppoe);

-- 4) Reaplica enriquecimento de descrição/total_clientes/faixa nas NAPs
SELECT count(*) FROM public.atualizar_descricoes_naps();