INSERT INTO public.atlas_wa_templates (tenant_id, meta_name, language, category, body_preview, variables, status)
VALUES
('k2','k2_elis_reengajamento_v1','pt_BR','MARKETING',
E'*Oi, {{1}}! Aqui é a Elis, da K2 Network 💙*\n\nFaz um tempinho que você demonstrou interesse em conhecer nossos planos de internet fibra e eu queria retomar essa conversa com você, sem compromisso.\n\nTemos condições novas rodando essa semana pra sua região, com instalação rápida e Wi-Fi de alto desempenho.\n\nPosso te mandar o plano ideal pro seu endereço?',
'["nome"]'::jsonb,'approved'),
('k2','k2_elis_reengajamento_v2','pt_BR','MARKETING',
E'*Oi! Aqui é a Elis, da K2 Network 💙*\n\nFaz um tempinho que você demonstrou interesse em conhecer nossos planos de internet fibra e eu queria retomar essa conversa com você, sem compromisso.\n\nTemos condições novas rodando essa semana pra sua região, com instalação rápida e Wi-Fi de alto desempenho.\n\nPosso te mandar o plano ideal pro seu endereço?',
'[]'::jsonb,'approved')
ON CONFLICT (tenant_id, meta_name, language) DO UPDATE
SET body_preview = EXCLUDED.body_preview,
    variables = EXCLUDED.variables,
    category = EXCLUDED.category,
    status = EXCLUDED.status,
    updated_at = now();