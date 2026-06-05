ALTER TABLE public.retencao_final_alvo REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.retencao_final_alvo;