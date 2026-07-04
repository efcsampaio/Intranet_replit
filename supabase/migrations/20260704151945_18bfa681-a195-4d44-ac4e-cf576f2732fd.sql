
-- Colapsa lembrete_vencimento_outreach para 1 linha por alvo, mantendo o registro
-- "mais forte" (com wa_message_id e melhor wa_status) e adiciona UNIQUE(alvo_id)
-- para que o dispatch possa fazer upsert e evitar múltiplas linhas por retentativa.

WITH ranked AS (
  SELECT id, alvo_id,
    ROW_NUMBER() OVER (
      PARTITION BY alvo_id
      ORDER BY
        (wa_message_id IS NOT NULL) DESC,
        CASE wa_status
          WHEN 'read' THEN 4
          WHEN 'delivered' THEN 3
          WHEN 'sent' THEN 2
          WHEN 'failed' THEN 1
          ELSE 0
        END DESC,
        created_at DESC
    ) AS rn
  FROM public.lembrete_vencimento_outreach
  WHERE alvo_id IS NOT NULL
)
DELETE FROM public.lembrete_vencimento_outreach o
USING ranked r
WHERE o.id = r.id AND r.rn > 1;

ALTER TABLE public.lembrete_vencimento_outreach
  ADD CONSTRAINT lembrete_vencimento_outreach_alvo_id_key UNIQUE (alvo_id);

CREATE INDEX IF NOT EXISTS idx_lembrete_outreach_wa_message_id
  ON public.lembrete_vencimento_outreach (wa_message_id);
