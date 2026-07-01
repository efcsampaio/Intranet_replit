UPDATE public.k2talks_queues
SET icon = 'Headset',
    description = COALESCE(description, 'Suporte técnico HD1 — handoff da Sofia (Lembrete D-1) para clientes com problemas de conexão ou suspeita de fraude no boleto.')
WHERE key = 'suporte_hd1';

UPDATE public.k2talks_queues
SET icon = COALESCE(icon, 'MessagesSquare')
WHERE key = 'lembrete_d1' AND icon IS NULL;