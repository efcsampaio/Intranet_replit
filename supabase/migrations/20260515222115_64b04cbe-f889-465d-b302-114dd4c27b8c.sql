
-- Cria conversas (com DDI 55) para os 3 que ainda não têm
insert into public.whatsapp_conversations (phone, status, last_message_at)
select '55' || ic.phone, 'open', ic.anticipation_invited_at
from public.installation_contacts ic
where ic.anticipation_invited_at is not null
  and not exists (
    select 1 from public.whatsapp_conversations c where c.phone = '55' || ic.phone
  );

-- Insere a mensagem real do template para cada um dos 4 (idempotente via metadata)
insert into public.whatsapp_messages (conversation_id, role, content, status, metadata, created_at)
select
  c.id,
  'bot',
  'Olá ' || split_part(initcap(lower(ic.client_name)), ' ', 1) || '! 👋' || E'\n\n' ||
    'Sua instalação está agendada para *' || to_char(ic.scheduled_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '*.' || E'\n\n' ||
    'Surgiu uma vaga para *amanhã, ' || to_char(ic.anticipation_target_date, 'DD/MM/YYYY') || '* — quer antecipar? ' ||
    'Toque em *Quero antecipar* ou *Não, manter agendamento*.',
  'sent',
  jsonb_build_object(
    'kind', 'agenda_antecipacao',
    'template', 'agenda_antecipacao',
    'target_date', to_char(ic.anticipation_target_date, 'YYYY-MM-DD'),
    'installation_id', ic.id::text,
    'backfill', true
  ),
  ic.anticipation_invited_at
from public.installation_contacts ic
join public.whatsapp_conversations c on c.phone = '55' || ic.phone
where ic.anticipation_invited_at is not null
  and not exists (
    select 1 from public.whatsapp_messages m
    where m.conversation_id = c.id
      and m.metadata->>'kind' = 'agenda_antecipacao'
      and m.metadata->>'installation_id' = ic.id::text
  );
