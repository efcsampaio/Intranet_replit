
# Bot de Voz — Validação de Instalação com Técnico

## Fluxo em alto nível

```text
Técnico liga p/ DID Twilio
        │
        ▼
Twilio Voice ──webhook──► edge: install-voice-entry
        │                    (pede ID do contrato via DTMF ou voz)
        ▼
edge: install-voice-turn  ◄── loop de conversa ──►  Técnico
   • STT (ElevenLabs scribe_v2)
   • LLM (Lovable AI Gateway) com tools:
        - ixc_get_contrato(id)
        - ixc_get_sinal(login_pppoe)   → RX/TX ONU
        - ixc_ativar_contrato(id)
        - escalate_human(motivo)
   • TTS (ElevenLabs stream) → <Play> no Twilio
        │
        ├── tudo OK → ativa contrato → despede → hangup
        │
        └── qualquer falha → escalate_human()
                 │
                 ▼
        Twilio <Dial><Conference>  "install-<sid>"
        + REST API chama atendente (K2Talks) na mesma conf
        + bot faz breve resumo por voz e sai (<Leave>)
        + grava transcrição + status em install_voice_calls
```

## O que vamos construir

### 1. Conector & credenciais
- Conectar **Twilio** via `standard_connectors--connect` (número DID já existente ou comprar).
- ElevenLabs já está conectado (usado em `ia-analytics-tts` / `-voice`).
- IXC já tem `DEVLEM1_API_TOKEN` e `ixc-desbloqueio-confianca`.

### 2. Novas edge functions
- `install-voice-entry` — TwiML inicial, pergunta "qual o número do contrato?" e envia pro turn.
- `install-voice-turn` — recebe áudio do técnico, roda STT → LLM (com tools abaixo) → TTS → devolve TwiML com `<Play>` + `<Record>` do próximo turno.
- `install-voice-tools` — implementa as tools chamadas pelo LLM:
  - `ixc_get_contrato(id)` → status, login pppoe, endereço
  - `ixc_get_sinal(login)` → consulta `radusuarios`/`radacct` ou endpoint de sinal ONU (RX dBm)
  - `ixc_ativar_contrato(id)` → muda status para "Ativo" (endpoint IXC a mapear; provavelmente `cliente_contrato` PUT `status=A`)
  - `escalate_human(motivo, resumo)` → cria ticket + move call para conferência
- `install-voice-escalate` — recebe pedido de escalonamento, retorna TwiML `<Dial><Conference>` + dispara ligação outbound pro atendente K2Talks disponível.
- `install-voice-status-callback` — grava eventos (ringing/answered/completed) em `install_voice_calls`.

### 3. Schema (migration)
- `install_voice_calls`: id, twilio_call_sid, tecnico_phone, contrato_id, login_pppoe, sinal_rx, status_final (`ativado` | `escalonado` | `falha`), motivo_escalonamento, atendente_id, transcript (jsonb), audio_url, duração, created_at.
- `install_voice_turns`: call_id, ordem, role (`bot`|`tecnico`), texto, audio_url, tool_calls jsonb.
- RLS: admins e role `k2talks_agent` leem tudo; escrita só service_role (edge functions).

### 4. UI (frontend)
Nova aba **"Validação de Instalação"** dentro de K2Talks (`src/pages/K2Talks.tsx`):
- Lista chamadas em andamento (realtime na `install_voice_calls`).
- Badge "Bot pediu ajuda" quando status = `escalonando` → botão **Entrar na conferência** (dispara Twilio outbound pro atendente logado).
- Detalhe: transcrição turn-a-turn, player do áudio, dados do contrato/sinal consultados no IXC.

### 5. Sistema prompt do bot (resumo)
Persona curta ("Central K2 Network"), objetiva. Roteiro:
1. Cumprimenta, pede confirmação de: nº do contrato, nome do cliente.
2. Consulta contrato no IXC → confirma endereço com técnico.
3. Pede login pppoe (ou pega do contrato) → consulta sinal.
   - Regra: RX entre **-8 e -27 dBm** → OK; fora disso ou offline → escala.
4. Pergunta se cliente testou navegação/WiFi. Se "não" → escala.
5. Se tudo OK → chama `ixc_ativar_contrato` → confirma por voz → despede → hangup.
6. Em qualquer erro/dúvida → `escalate_human` com motivo.

## Detalhes técnicos

- **Latência de voz**: usar ElevenLabs `eleven_turbo_v2_5` + streaming TTS, MP3 hospedado temporariamente em Supabase Storage bucket público `install-voice-tts` (Twilio `<Play>` precisa de URL).
- **STT**: gravar cada turno com `<Record maxLength="30" playBeep="false" trim="trim-silence">`, enviar o `RecordingUrl` pro `install-voice-turn` que baixa e joga em ElevenLabs `scribe_v2`.
- **Conferência**: `<Dial><Conference startConferenceOnEnter="true" endConferenceOnExit="false" statusCallback=".../install-voice-status-callback">install-<CallSid></Conference></Dial>`. Bot entra com `<Say>` de resumo e sai via API (`POST /Conferences/{sid}/Participants/{callSid}` DELETE).
- **Ativação IXC**: precisamos confirmar o endpoint exato (`ixc-desbloqueio-confianca` só desbloqueia; ativação de contrato novo é outra chamada). Vou investigar durante a build; se não achar, faço fallback pedindo confirmação humana antes de ativar.
- **Fraud/geo**: ativar SMS Geo Permissions e comprar DID BR apenas.
- **Custo**: Twilio Voice BR ~ US$ 0,014/min inbound + TTS/STT ElevenLabs (~ 1k chars/min). Chamada média 2–3 min ≈ US$ 0,15.

## Pendências que resolvo na build
1. Mapear endpoint IXC de "ativar contrato" e endpoint de sinal ONU (RX). Vou usar o probe existente (`k2cob-ixc-probe`) como referência e testar candidatos: `cliente_contrato` (PUT), `radusuarios`, `onus`.
2. Definir quem é "atendente disponível" — usar `k2talks_queue_agents` + `k2cob_agent_presence` já existentes.
3. Comprar/definir número DID Twilio (você me passa ou eu deixo config em secret `TWILIO_INSTALL_VOICE_NUMBER`).

## Entregáveis desta iteração
- 5 edge functions + 1 migration + 1 aba no K2Talks + integração ElevenLabs/Twilio.
- Modo **shadow**: primeira semana o bot NÃO ativa contratos — só coleta dados, escala tudo e mostra o que teria feito. Só depois de validado ligamos o `ixc_ativar_contrato` de verdade.

Confirma e eu começo a implementar (pedindo pra conectar o Twilio no primeiro passo).
