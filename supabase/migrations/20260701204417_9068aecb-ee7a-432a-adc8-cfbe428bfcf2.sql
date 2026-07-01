-- Renomear para eliminar ambiguidade com o overload de 3 args (p_kind)
DROP FUNCTION IF EXISTS public.k2cob_projecao_inadimplencia_lista(integer, integer);

CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia_base_lista(p_ano integer, p_mes integer)
RETURNS TABLE(
  ixc_contract_id text,
  nome text,
  dias_atraso_snapshot integer,
  dias_atraso_atual integer,
  status_atual text,
  categoria text,
  data_cancelamento date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_inicio date := make_date(p_ano, p_mes, 1);
  v_fim date := (make_date(p_ano, p_mes, 1) + interval '1 month - 1 day')::date;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    b.ixc_contract_id,
    COALESCE(ci.razao, ci.fantasia, ci.id_contrato::text)::text AS nome,
    b.dias_atraso_snapshot,
    a.dias_atraso AS dias_atraso_atual,
    COALESCE(a.status_label, ci.status_internet)::text AS status_atual,
    CASE
      WHEN ci.status_internet = 'D'
        OR (ci.data_cancelamento IS NOT NULL AND ci.data_cancelamento BETWEEN v_inicio AND LEAST(v_fim, v_hoje))
        THEN 'cancelado'
      WHEN ci.status_internet = 'A'
        AND ci.data_cancelamento IS NULL
        AND (
          a.ixc_contract_id IS NULL
          OR a.status_label NOT IN ('em_atraso', 'bloqueio_auto')
          OR COALESCE(a.dias_atraso, 0) <= 0
        )
        THEN 'retido'
      ELSE 'em_aberto'
    END AS categoria,
    ci.data_cancelamento
  FROM public.k2cob_projecao_inadimplencia_base b
  LEFT JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
  LEFT JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = b.ixc_contract_id
  WHERE b.ano = p_ano AND b.mes = p_mes
  ORDER BY categoria, nome;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia_base_lista(integer, integer) TO authenticated;