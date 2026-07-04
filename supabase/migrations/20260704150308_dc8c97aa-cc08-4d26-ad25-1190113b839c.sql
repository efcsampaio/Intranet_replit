REVOKE ALL ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) TO service_role;