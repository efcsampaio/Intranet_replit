-- 1) Deduplica k2cob_outreach mantendo o registro mais antigo por (contrato, bucket, dia UTC)
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY ixc_contract_id, bucket_key, ((sent_at AT TIME ZONE 'UTC')::date)
           ORDER BY sent_at ASC, id ASC
         ) AS rn
  FROM public.k2cob_outreach
)
DELETE FROM public.k2cob_outreach o
USING ranked r
WHERE o.id = r.id AND r.rn > 1;

-- 2) Índice único parcial: impede duplicar disparo no mesmo dia/bucket para o mesmo contrato
CREATE UNIQUE INDEX IF NOT EXISTS k2cob_outreach_unique_daily_bucket
  ON public.k2cob_outreach (
    ixc_contract_id,
    bucket_key,
    ((sent_at AT TIME ZONE 'UTC')::date)
  );