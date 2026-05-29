-- Reset estado da NAP 477 para que próximo tick reenvie alarme via Evolution
UPDATE public.nap_monitor_alarms SET resolvido_em = now() WHERE prefixo_nap='477' AND resolvido_em IS NULL;
UPDATE public.nap_monitor_state SET in_alarm=false WHERE prefixo_nap='477';