import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface IxcOs {
  os_id?: string;
  client_id?: string;
  client_name?: string;
  phone?: string;
  city?: string;
  scheduled_at?: string;
  data_agendamento?: string;
  hora_agendamento?: string;
  tecnico_name?: string;
  tecnico_id?: string;
  periodo?: string;
}

function onlyDigits(s: string | undefined | null): string {
  return (s ?? "").replace(/\D+/g, "");
}

function buildScheduledAt(os: IxcOs): string | null {
  if (os.scheduled_at) return os.scheduled_at;
  if (os.data_agendamento) {
    const time = os.hora_agendamento ?? "00:00:00";
    return `${os.data_agendamento}T${time}`;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const days_ahead: number = Number(body?.days_ahead ?? 7);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false },
    });

    // Chamar ixc-query
    let osList: IxcOs[] = [];
    try {
      const ixcRes = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SERVICE_KEY}`,
        },
        body: JSON.stringify({ action: "list_os_instalacao", days_ahead }),
      });
      const ixcData = await ixcRes.json();
      osList = Array.isArray(ixcData?.os) ? ixcData.os : [];
    } catch (e) {
      console.error("ixc-query falhou:", e);
      osList = [];
    }

    let synced = 0;
    let skipped = 0;

    for (const os of osList) {
      const os_id = String(os.os_id ?? "").trim();
      const client_id = String(os.client_id ?? "").trim();
      const client_name = String(os.client_name ?? "").trim();
      const phone = onlyDigits(os.phone);
      const scheduled_at = buildScheduledAt(os);

      if (!os_id || !client_id || !phone || !scheduled_at) {
        skipped++;
        continue;
      }

      // Buscar existente para preservar status finais e período já salvo
      const { data: existing } = await admin
        .from("installation_contacts")
        .select("id, status_contato, status_ixc, periodo, anticipation_status, anticipation_target_date, nap_alert_sent_at, nap_alert_prefixo")
        .eq("os_id", os_id)
        .maybeSingle();

      const preserveStatus =
        existing?.status_contato === "confirmado" ||
        existing?.status_contato === "reagendar" ||
        existing?.status_contato === "tecnico_a_caminho";

      const newStatusIxc = (os as any).status_ixc ?? null;

      // Período: fonte oficial é o "Melhor horário agendamento" da OS no IXC
      // (já mapeado em ixc-query). Nunca sobrescrever um valor válido com null.
      const periodoFinal = os.periodo ?? existing?.periodo ?? null;

      // Resolve NAP sugerida via função SQL (nap_faixa_numeracao)
      let prefixo_nap_sugerida: string | null = null;
      const enderecoOs = (os as any).endereco ?? null;
      const numeroOs = (os as any).numero ?? null;
      // Extrai só o nome da rua do endereço formatado
      // ex.: "SP São Bernardo do Campo 09854-130 Alvarenga - Rua Elizabeth Lobo Garcia, 423"
      //   → "Rua Elizabeth Lobo Garcia"
      let ruaOs: string | null = null;
      if (enderecoOs) {
        const afterDash = String(enderecoOs).split(" - ").pop() ?? "";
        const beforeComma = afterDash.split(",")[0]?.trim() ?? "";
        ruaOs = beforeComma || String(enderecoOs);
      }
      if (ruaOs) {
        try {
          const { data: napRes } = await admin.rpc("resolve_nap_prefixo", {
            p_rua: ruaOs,
            p_numero: numeroOs != null ? String(numeroOs) : null,
          });
          if (napRes) prefixo_nap_sugerida = String(napRes);
        } catch (e) {
          console.warn("resolve_nap_prefixo falhou:", e);
        }
      }


      const payload: Record<string, unknown> = {
        os_id,
        client_id,
        client_name: client_name || "Sem nome",
        phone,
        city: os.city ?? null,
        scheduled_at,
        tecnico_name: os.tecnico_name ?? null,
        tecnico_id: os.tecnico_id ?? null,
        periodo: periodoFinal,
        hora_inicio: (os as any).hora_inicio ?? null,
        hora_fim: (os as any).hora_fim ?? null,
        status_ixc: newStatusIxc,
        endereco: enderecoOs,
        numero: numeroOs,
        bairro: (os as any).bairro ?? null,
        prefixo_nap_sugerida,
      };
      // Auto-promove para "finalizada" quando IXC marca F (finalizada).
      // Auto-promove para "tecnico_a_caminho" quando IXC entra em EX
      // (em execução). O trigger do banco irá disparar a notificação.
      if (newStatusIxc === "F" && existing?.status_contato !== "finalizada") {
        payload.status_contato = "finalizada";
      } else if (
        newStatusIxc === "EX" &&
        existing?.status_contato !== "tecnico_a_caminho" &&
        existing?.status_contato !== "finalizada" &&
        existing?.status_contato !== "concluida"
      ) {
        payload.status_contato = "tecnico_a_caminho";
      } else if (!preserveStatus) {
        // Regra: se o agendamento é para hoje (fuso BR), entra já como
        // "confirmado" automaticamente — evita dupla validação com o cliente
        // quando o comercial agendou e sobe para o mesmo dia.
        const hojeBR = new Date(Date.now() - 3 * 3600 * 1000) // UTC-3
          .toISOString()
          .slice(0, 10);
        const ehHoje = scheduled_at.slice(0, 10) === hojeBR;
        const jaConfirmado = existing?.status_contato === "confirmado";

        if (ehHoje && !jaConfirmado && existing?.status_contato !== "finalizada" && existing?.status_contato !== "concluida") {
          payload.status_contato = "confirmado";
          payload.confirmed_at = new Date().toISOString();
          payload.reschedule_reason = "Auto-confirmado: agendamento para o mesmo dia";
        } else {
          payload.status_contato = existing?.status_contato ?? "nao_contatado";
        }
      }


      // Detecta antecipação efetivada: cliente quis antecipar e o IXC moveu
      // a OS para a data oferecida → marca como "anticipated" para parar o "piscando".
      if (
        existing?.anticipation_status === "wants_anticipate" &&
        existing?.anticipation_target_date &&
        scheduled_at.slice(0, 10) === existing.anticipation_target_date
      ) {
        payload.anticipation_status = "anticipated";
      }

      const { data: upserted, error } = await admin
        .from("installation_contacts")
        .upsert(payload, { onConflict: "os_id" })
        .select("id")
        .maybeSingle();

      if (error) {
        console.error("upsert error", error);
        skipped++;
      } else {
        synced++;

        // Dispara alerta de NAP crítica (fire-and-forget) quando houver NAP
        // sugerida e ainda não tiver sido notificado para esse prefixo.
        const contactId = upserted?.id ?? existing?.id;
        const shouldAlert =
          contactId &&
          prefixo_nap_sugerida &&
          (existing?.nap_alert_prefixo !== prefixo_nap_sugerida ||
            !existing?.nap_alert_sent_at);
        if (shouldAlert) {
          fetch(`${SUPABASE_URL}/functions/v1/agenda-nap-alerta-infra`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${SERVICE_KEY}`,
            },
            body: JSON.stringify({ installation_contact_id: contactId }),
          }).catch((e) => console.warn("nap-alerta dispatch falhou:", e));
        }

        // Geocodifica cliente automaticamente se ainda não tem lat/lng.
        // Fire-and-forget para não atrasar a sync.
        if (client_id) {
          const idNum = Number(client_id);
          if (Number.isFinite(idNum)) {
            (async () => {
              try {
                const { data: geo } = await admin
                  .from("clientes_geolocalizacao")
                  .select("latitude")
                  .eq("id_cliente", idNum)
                  .maybeSingle();
                if (geo?.latitude != null) return;
                fetch(`${SUPABASE_URL}/functions/v1/geocodificar-clientes-pendentes`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${SERVICE_KEY}`,
                  },
                  body: JSON.stringify({ ids: [idNum] }),
                }).catch((e) => console.warn("geo dispatch falhou:", e));
              } catch (e) {
                console.warn("geo check falhou:", e);
              }
            })();
          }
        }
      }
    }

    // Refresh status_ixc das OS já no banco mas que não vieram nesta sync
    // (ex.: clientes que voltaram para "Aguardando agendamento" no IXC e
    // sumiram do range, ou ficaram com status_ixc null por sincs antigas).
    let refreshed = 0;
    try {
      const startRange = new Date();
      startRange.setUTCHours(0, 0, 0, 0);
      const endRange = new Date(
        startRange.getTime() + (days_ahead + 1) * 86400000,
      );
      const { data: dbRows } = await admin
        .from("installation_contacts")
        .select("os_id, status_ixc")
        .gte("scheduled_at", startRange.toISOString())
        .lte("scheduled_at", endRange.toISOString());

      const syncedIds = new Set(
        osList.map((o) => String(o.os_id ?? "").trim()).filter(Boolean),
      );
      const orphanIds = (dbRows ?? [])
        .map((r: any) => String(r.os_id))
        .filter((id) => id && !syncedIds.has(id));

      console.log("[orphan] dbRows=", (dbRows ?? []).length, "syncedIds=", syncedIds.size, "orphanIds=", orphanIds.length);
      if (orphanIds.length) {
        const stRes = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_KEY}`,
          },
          body: JSON.stringify({
            action: "get_os_statuses",
            os_ids: orphanIds,
          }),
        });
        const stData = await stRes.json();
        const statuses: Record<string, string | null> = stData?.statuses ?? {};
        console.log("[orphan] statuses=", JSON.stringify(statuses));
        for (const id of orphanIds) {
          // Se a lookup não retornou status para esse OS, NÃO sobrescreve com null —
          // mantém o valor antigo no banco para evitar apagar status existentes.
          if (!(id in statuses)) {
            console.log("[orphan] skip", id, "(no status returned)");
            continue;
          }
          const newStatus = statuses[id] ?? null;
          const { data: upd, error } = await admin
            .from("installation_contacts")
            .update({ status_ixc: newStatus })
            .eq("os_id", id)
            .select("os_id, status_ixc");
          if (error) {
            console.error("[orphan] update err for", id, error);
          } else {
            console.log("[orphan] updated", id, "→", newStatus, "rows=", upd?.length ?? 0);
            refreshed++;
          }
        }
      }
    } catch (e) {
      console.error("orphan refresh failed:", e);
    }

    return new Response(
      JSON.stringify({ ok: true, synced, skipped, refreshed }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e) {
    console.error("agenda-instalacoes-sync error:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String(e?.message ?? e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
