UPDATE public.nap_monitor_alarms
SET resolvido_em = now(),
    detalhes = COALESCE(detalhes, '{}'::jsonb) || jsonb_build_object('resolvido_manual', true, 'motivo_resolucao', 'clientes online no IXC - alarme manual travado')
WHERE prefixo_nap = '477' AND resolvido_em IS NULL;