-- Adiciona valores faltantes ao enum renovacao_outreach_button
-- Necessário porque o webhook grava 'assinar_agora'/'recusa_presente' para os
-- botões do template renov_ia_assinatura_72h, mas o enum só tinha
-- ('presente','atendente','agora_nao'). Escrita falhava silenciosamente.
ALTER TYPE renovacao_outreach_button ADD VALUE IF NOT EXISTS 'assinar_agora';
ALTER TYPE renovacao_outreach_button ADD VALUE IF NOT EXISTS 'recusa_presente';
ALTER TYPE renovacao_outreach_button ADD VALUE IF NOT EXISTS 'renovou';