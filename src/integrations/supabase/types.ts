export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      announcements: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          id: string
          level: string
          message: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          level: string
          message: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          id?: string
          level?: string
          message?: string
          updated_at?: string
        }
        Relationships: []
      }
      anticipation_runs: {
        Row: {
          accepted: number
          capacity: number
          created_at: string
          declined: number
          id: string
          invited: number
          notes: string | null
          occupied: number
          run_date: string
          target_date: string
          vacancies: number
          weekday: number
        }
        Insert: {
          accepted?: number
          capacity: number
          created_at?: string
          declined?: number
          id?: string
          invited?: number
          notes?: string | null
          occupied: number
          run_date: string
          target_date: string
          vacancies: number
          weekday: number
        }
        Update: {
          accepted?: number
          capacity?: number
          created_at?: string
          declined?: number
          id?: string
          invited?: number
          notes?: string | null
          occupied?: number
          run_date?: string
          target_date?: string
          vacancies?: number
          weekday?: number
        }
        Relationships: []
      }
      atlas_actions: {
        Row: {
          assigned_to: string | null
          created_at: string
          descricao: string | null
          due_at: string | null
          executed_at: string | null
          executed_by: string | null
          id: string
          insight_id: string | null
          modulo: string
          prioridade: Database["public"]["Enums"]["atlas_insight_priority"]
          result_metric: Json
          status: Database["public"]["Enums"]["atlas_action_status"]
          target_url: string | null
          tenant_id: string
          titulo: string
          updated_at: string
        }
        Insert: {
          assigned_to?: string | null
          created_at?: string
          descricao?: string | null
          due_at?: string | null
          executed_at?: string | null
          executed_by?: string | null
          id?: string
          insight_id?: string | null
          modulo?: string
          prioridade?: Database["public"]["Enums"]["atlas_insight_priority"]
          result_metric?: Json
          status?: Database["public"]["Enums"]["atlas_action_status"]
          target_url?: string | null
          tenant_id?: string
          titulo: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          created_at?: string
          descricao?: string | null
          due_at?: string | null
          executed_at?: string | null
          executed_by?: string | null
          id?: string
          insight_id?: string | null
          modulo?: string
          prioridade?: Database["public"]["Enums"]["atlas_insight_priority"]
          result_metric?: Json
          status?: Database["public"]["Enums"]["atlas_action_status"]
          target_url?: string | null
          tenant_id?: string
          titulo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "atlas_actions_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "atlas_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_campaign_events: {
        Row: {
          campaign_id: string
          campaign_lead_id: string | null
          created_at: string
          created_by: string | null
          event_type: string
          id: string
          payload: Json
        }
        Insert: {
          campaign_id: string
          campaign_lead_id?: string | null
          created_at?: string
          created_by?: string | null
          event_type: string
          id?: string
          payload?: Json
        }
        Update: {
          campaign_id?: string
          campaign_lead_id?: string | null
          created_at?: string
          created_by?: string | null
          event_type?: string
          id?: string
          payload?: Json
        }
        Relationships: [
          {
            foreignKeyName: "atlas_campaign_events_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "atlas_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atlas_campaign_events_campaign_lead_id_fkey"
            columns: ["campaign_lead_id"]
            isOneToOne: false
            referencedRelation: "atlas_campaign_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_campaign_leads: {
        Row: {
          address_key: string | null
          assigned_to: string | null
          attempts: number
          campaign_id: string
          created_at: string
          current_stage: Database["public"]["Enums"]["atlas_funnel_stage"]
          fail_reason: string | null
          id: string
          last_interaction_at: string | null
          lead_ref: Json
          next_action_at: string | null
          phone: string | null
          status: Database["public"]["Enums"]["atlas_lead_status"]
          template_id: string | null
          updated_at: string
          whatsapp: string | null
        }
        Insert: {
          address_key?: string | null
          assigned_to?: string | null
          attempts?: number
          campaign_id: string
          created_at?: string
          current_stage?: Database["public"]["Enums"]["atlas_funnel_stage"]
          fail_reason?: string | null
          id?: string
          last_interaction_at?: string | null
          lead_ref?: Json
          next_action_at?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["atlas_lead_status"]
          template_id?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          address_key?: string | null
          assigned_to?: string | null
          attempts?: number
          campaign_id?: string
          created_at?: string
          current_stage?: Database["public"]["Enums"]["atlas_funnel_stage"]
          fail_reason?: string | null
          id?: string
          last_interaction_at?: string | null
          lead_ref?: Json
          next_action_at?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["atlas_lead_status"]
          template_id?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "atlas_campaign_leads_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "atlas_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atlas_campaign_leads_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "atlas_wa_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_campaigns: {
        Row: {
          assigned_to: string | null
          auto_pause_reason: string | null
          batch_interval_minutes: number
          batch_size: number
          created_at: string
          created_by: string | null
          dry_run: boolean
          finished_at: string | null
          flow_id: string | null
          id: string
          last_batch_at: string | null
          max_leads: number
          metrics_cache: Json
          name: string
          paused_at: string | null
          pilot_confirmed_at: string | null
          pilot_confirmed_by: string | null
          pilot_finished_at: string | null
          pilot_mode: boolean
          pilot_started_at: string | null
          rules: Json
          source: string
          source_nap_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["atlas_campaign_status"]
          template_id: string | null
          tenant_id: string
          updated_at: string
        }
        Insert: {
          assigned_to?: string | null
          auto_pause_reason?: string | null
          batch_interval_minutes?: number
          batch_size?: number
          created_at?: string
          created_by?: string | null
          dry_run?: boolean
          finished_at?: string | null
          flow_id?: string | null
          id?: string
          last_batch_at?: string | null
          max_leads?: number
          metrics_cache?: Json
          name: string
          paused_at?: string | null
          pilot_confirmed_at?: string | null
          pilot_confirmed_by?: string | null
          pilot_finished_at?: string | null
          pilot_mode?: boolean
          pilot_started_at?: string | null
          rules?: Json
          source?: string
          source_nap_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["atlas_campaign_status"]
          template_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          auto_pause_reason?: string | null
          batch_interval_minutes?: number
          batch_size?: number
          created_at?: string
          created_by?: string | null
          dry_run?: boolean
          finished_at?: string | null
          flow_id?: string | null
          id?: string
          last_batch_at?: string | null
          max_leads?: number
          metrics_cache?: Json
          name?: string
          paused_at?: string | null
          pilot_confirmed_at?: string | null
          pilot_confirmed_by?: string | null
          pilot_finished_at?: string | null
          pilot_mode?: boolean
          pilot_started_at?: string | null
          rules?: Json
          source?: string
          source_nap_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["atlas_campaign_status"]
          template_id?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "atlas_campaigns_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "atlas_flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atlas_campaigns_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "atlas_wa_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_copilot_runs: {
        Row: {
          created_at: string
          duration_ms: number
          errors: Json
          finished_at: string | null
          id: string
          insights_generated: number
          insights_updated: number
          run_type: string
          started_at: string
          tenant_id: string
        }
        Insert: {
          created_at?: string
          duration_ms?: number
          errors?: Json
          finished_at?: string | null
          id?: string
          insights_generated?: number
          insights_updated?: number
          run_type: string
          started_at?: string
          tenant_id?: string
        }
        Update: {
          created_at?: string
          duration_ms?: number
          errors?: Json
          finished_at?: string | null
          id?: string
          insights_generated?: number
          insights_updated?: number
          run_type?: string
          started_at?: string
          tenant_id?: string
        }
        Relationships: []
      }
      atlas_flow_steps: {
        Row: {
          condition: Json | null
          created_at: string
          flow_id: string
          id: string
          next_step_id: string | null
          step_order: number
          step_type: Database["public"]["Enums"]["atlas_flow_step_type"]
          template_id: string | null
          updated_at: string
          wait_hours: number | null
        }
        Insert: {
          condition?: Json | null
          created_at?: string
          flow_id: string
          id?: string
          next_step_id?: string | null
          step_order: number
          step_type: Database["public"]["Enums"]["atlas_flow_step_type"]
          template_id?: string | null
          updated_at?: string
          wait_hours?: number | null
        }
        Update: {
          condition?: Json | null
          created_at?: string
          flow_id?: string
          id?: string
          next_step_id?: string | null
          step_order?: number
          step_type?: Database["public"]["Enums"]["atlas_flow_step_type"]
          template_id?: string | null
          updated_at?: string
          wait_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "atlas_flow_steps_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "atlas_flows"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_flows: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          status: Database["public"]["Enums"]["atlas_flow_status"]
          tenant_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          status?: Database["public"]["Enums"]["atlas_flow_status"]
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          status?: Database["public"]["Enums"]["atlas_flow_status"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      atlas_insights: {
        Row: {
          acao_recomendada: Json
          categoria: Database["public"]["Enums"]["atlas_insight_category"]
          confianca: number
          created_at: string
          descricao: string | null
          dismissed_at: string | null
          dismissed_by: string | null
          entity_ref: Json
          expires_at: string | null
          id: string
          impacto: Database["public"]["Enums"]["atlas_insight_impact"]
          modulo: string
          origem: Database["public"]["Enums"]["atlas_insight_source"]
          payload: Json
          prioridade: Database["public"]["Enums"]["atlas_insight_priority"]
          rule_key: string
          status: Database["public"]["Enums"]["atlas_insight_status"]
          tenant_id: string
          titulo: string
          updated_at: string
        }
        Insert: {
          acao_recomendada?: Json
          categoria: Database["public"]["Enums"]["atlas_insight_category"]
          confianca?: number
          created_at?: string
          descricao?: string | null
          dismissed_at?: string | null
          dismissed_by?: string | null
          entity_ref?: Json
          expires_at?: string | null
          id?: string
          impacto?: Database["public"]["Enums"]["atlas_insight_impact"]
          modulo?: string
          origem?: Database["public"]["Enums"]["atlas_insight_source"]
          payload?: Json
          prioridade: Database["public"]["Enums"]["atlas_insight_priority"]
          rule_key: string
          status?: Database["public"]["Enums"]["atlas_insight_status"]
          tenant_id?: string
          titulo: string
          updated_at?: string
        }
        Update: {
          acao_recomendada?: Json
          categoria?: Database["public"]["Enums"]["atlas_insight_category"]
          confianca?: number
          created_at?: string
          descricao?: string | null
          dismissed_at?: string | null
          dismissed_by?: string | null
          entity_ref?: Json
          expires_at?: string | null
          id?: string
          impacto?: Database["public"]["Enums"]["atlas_insight_impact"]
          modulo?: string
          origem?: Database["public"]["Enums"]["atlas_insight_source"]
          payload?: Json
          prioridade?: Database["public"]["Enums"]["atlas_insight_priority"]
          rule_key?: string
          status?: Database["public"]["Enums"]["atlas_insight_status"]
          tenant_id?: string
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      atlas_intelligence: {
        Row: {
          clientes: number
          computed_at: string
          conversao_estimada: number
          created_at: string
          dimensao: string
          disparos: number
          entregues: number
          flag_exploracao: boolean
          id: string
          intervalo_confianca_lower: number
          intervalo_confianca_upper: number
          percentual_exploracao: number
          qualificados: number
          rank_exploitacao: number
          respondidos: number
          score_confianca: number
          source_run_id: string
          tamanho_amostra: number
          taxa_conversao: number
          taxa_entrega: number
          taxa_qualificacao: number
          taxa_resposta: number
          valor: string
          versao: number
        }
        Insert: {
          clientes?: number
          computed_at?: string
          conversao_estimada?: number
          created_at?: string
          dimensao: string
          disparos?: number
          entregues?: number
          flag_exploracao?: boolean
          id?: string
          intervalo_confianca_lower?: number
          intervalo_confianca_upper?: number
          percentual_exploracao?: number
          qualificados?: number
          rank_exploitacao?: number
          respondidos?: number
          score_confianca?: number
          source_run_id: string
          tamanho_amostra?: number
          taxa_conversao?: number
          taxa_entrega?: number
          taxa_qualificacao?: number
          taxa_resposta?: number
          valor: string
          versao?: number
        }
        Update: {
          clientes?: number
          computed_at?: string
          conversao_estimada?: number
          created_at?: string
          dimensao?: string
          disparos?: number
          entregues?: number
          flag_exploracao?: boolean
          id?: string
          intervalo_confianca_lower?: number
          intervalo_confianca_upper?: number
          percentual_exploracao?: number
          qualificados?: number
          rank_exploitacao?: number
          respondidos?: number
          score_confianca?: number
          source_run_id?: string
          tamanho_amostra?: number
          taxa_conversao?: number
          taxa_entrega?: number
          taxa_qualificacao?: number
          taxa_resposta?: number
          valor?: string
          versao?: number
        }
        Relationships: []
      }
      atlas_intelligence_calibration: {
        Row: {
          campaign_lead_id: string | null
          created_at: string
          dimensao: string
          erro: number
          id: string
          opportunity_id: number | null
          previsao: number
          realizado: number
          recommendation_id: string | null
          valor: string
        }
        Insert: {
          campaign_lead_id?: string | null
          created_at?: string
          dimensao: string
          erro: number
          id?: string
          opportunity_id?: number | null
          previsao: number
          realizado: number
          recommendation_id?: string | null
          valor: string
        }
        Update: {
          campaign_lead_id?: string | null
          created_at?: string
          dimensao?: string
          erro?: number
          id?: string
          opportunity_id?: number | null
          previsao?: number
          realizado?: number
          recommendation_id?: string | null
          valor?: string
        }
        Relationships: [
          {
            foreignKeyName: "atlas_intelligence_calibration_recommendation_id_fkey"
            columns: ["recommendation_id"]
            isOneToOne: false
            referencedRelation: "atlas_intelligence"
            referencedColumns: ["id"]
          },
        ]
      }
      atlas_nap_eligibility: {
        Row: {
          active_clients_count: number
          addresses_count: number
          checked_at: string
          created_at: string
          eligible: boolean
          error: string | null
          has_addresses: boolean
          has_datastone: boolean
          has_geo: boolean
          has_leads: boolean
          opportunities_count: number
          prefixo_nap: string
          reason: string
          updated_at: string
        }
        Insert: {
          active_clients_count?: number
          addresses_count?: number
          checked_at?: string
          created_at?: string
          eligible?: boolean
          error?: string | null
          has_addresses?: boolean
          has_datastone?: boolean
          has_geo?: boolean
          has_leads?: boolean
          opportunities_count?: number
          prefixo_nap: string
          reason?: string
          updated_at?: string
        }
        Update: {
          active_clients_count?: number
          addresses_count?: number
          checked_at?: string
          created_at?: string
          eligible?: boolean
          error?: string | null
          has_addresses?: boolean
          has_datastone?: boolean
          has_geo?: boolean
          has_leads?: boolean
          opportunities_count?: number
          prefixo_nap?: string
          reason?: string
          updated_at?: string
        }
        Relationships: []
      }
      atlas_nap_score: {
        Row: {
          componentes: Json
          computed_at: string
          prefixo_nap: string
          score: number
        }
        Insert: {
          componentes?: Json
          computed_at?: string
          prefixo_nap: string
          score: number
        }
        Update: {
          componentes?: Json
          computed_at?: string
          prefixo_nap?: string
          score?: number
        }
        Relationships: [
          {
            foreignKeyName: "atlas_nap_score_prefixo_nap_fkey"
            columns: ["prefixo_nap"]
            isOneToOne: true
            referencedRelation: "nap_commercial"
            referencedColumns: ["prefixo_nap"]
          },
          {
            foreignKeyName: "atlas_nap_score_prefixo_nap_fkey"
            columns: ["prefixo_nap"]
            isOneToOne: true
            referencedRelation: "nap_coords"
            referencedColumns: ["prefixo_nap"]
          },
          {
            foreignKeyName: "atlas_nap_score_prefixo_nap_fkey"
            columns: ["prefixo_nap"]
            isOneToOne: true
            referencedRelation: "naps"
            referencedColumns: ["prefixo_nap"]
          },
        ]
      }
      atlas_opportunities: {
        Row: {
          automation_owner: string | null
          bairro: string | null
          best_contact_window: string | null
          campaign_id: string | null
          cep: string | null
          cidade: string | null
          closed_by_agent: string | null
          closed_note: string | null
          confidence: number | null
          contract_status: string | null
          converted_at: string | null
          cpf: string
          created_at: string
          created_by: string | null
          current_provider: string | null
          enriched_at: string | null
          enrichment_score: number | null
          expected_revenue: number | null
          first_contact_at: string | null
          handoff_assigned_to: string | null
          handoff_at: string | null
          handoff_briefing: string | null
          handoff_conversation_id: string | null
          handoff_intent: string | null
          handoff_owner_id: string | null
          handoff_required: boolean
          handoff_suggested_plan: string | null
          handoff_summary: string | null
          id: number
          idade: number | null
          intent_score: number
          last_contact_at: string | null
          last_repositioned_at: string | null
          last_status_change_at: string
          logradouro: string | null
          main_complaints: string | null
          nap_id: string
          nome: string | null
          notes: string | null
          numero: string | null
          origem: string | null
          reason_lost: string | null
          reposition_count: number
          reposition_reason: string | null
          reposition_scheduled_at: string | null
          score: number | null
          status: string
          telefone: string | null
          updated_at: string
          updated_by: string | null
          whatsapp: string | null
          willingness_to_change: string | null
        }
        Insert: {
          automation_owner?: string | null
          bairro?: string | null
          best_contact_window?: string | null
          campaign_id?: string | null
          cep?: string | null
          cidade?: string | null
          closed_by_agent?: string | null
          closed_note?: string | null
          confidence?: number | null
          contract_status?: string | null
          converted_at?: string | null
          cpf: string
          created_at?: string
          created_by?: string | null
          current_provider?: string | null
          enriched_at?: string | null
          enrichment_score?: number | null
          expected_revenue?: number | null
          first_contact_at?: string | null
          handoff_assigned_to?: string | null
          handoff_at?: string | null
          handoff_briefing?: string | null
          handoff_conversation_id?: string | null
          handoff_intent?: string | null
          handoff_owner_id?: string | null
          handoff_required?: boolean
          handoff_suggested_plan?: string | null
          handoff_summary?: string | null
          id?: number
          idade?: number | null
          intent_score?: number
          last_contact_at?: string | null
          last_repositioned_at?: string | null
          last_status_change_at?: string
          logradouro?: string | null
          main_complaints?: string | null
          nap_id: string
          nome?: string | null
          notes?: string | null
          numero?: string | null
          origem?: string | null
          reason_lost?: string | null
          reposition_count?: number
          reposition_reason?: string | null
          reposition_scheduled_at?: string | null
          score?: number | null
          status?: string
          telefone?: string | null
          updated_at?: string
          updated_by?: string | null
          whatsapp?: string | null
          willingness_to_change?: string | null
        }
        Update: {
          automation_owner?: string | null
          bairro?: string | null
          best_contact_window?: string | null
          campaign_id?: string | null
          cep?: string | null
          cidade?: string | null
          closed_by_agent?: string | null
          closed_note?: string | null
          confidence?: number | null
          contract_status?: string | null
          converted_at?: string | null
          cpf?: string
          created_at?: string
          created_by?: string | null
          current_provider?: string | null
          enriched_at?: string | null
          enrichment_score?: number | null
          expected_revenue?: number | null
          first_contact_at?: string | null
          handoff_assigned_to?: string | null
          handoff_at?: string | null
          handoff_briefing?: string | null
          handoff_conversation_id?: string | null
          handoff_intent?: string | null
          handoff_owner_id?: string | null
          handoff_required?: boolean
          handoff_suggested_plan?: string | null
          handoff_summary?: string | null
          id?: number
          idade?: number | null
          intent_score?: number
          last_contact_at?: string | null
          last_repositioned_at?: string | null
          last_status_change_at?: string
          logradouro?: string | null
          main_complaints?: string | null
          nap_id?: string
          nome?: string | null
          notes?: string | null
          numero?: string | null
          origem?: string | null
          reason_lost?: string | null
          reposition_count?: number
          reposition_reason?: string | null
          reposition_scheduled_at?: string | null
          score?: number | null
          status?: string
          telefone?: string | null
          updated_at?: string
          updated_by?: string | null
          whatsapp?: string | null
          willingness_to_change?: string | null
        }
        Relationships: []
      }
      atlas_recommendation_history: {
        Row: {
          acao_executada: string | null
          categoria: string | null
          created_at: string
          executado_em: string | null
          id: string
          insight_id: string | null
          modulo: string | null
          motivo: string | null
          receita_gerada: number | null
          recomendacao: Json
          recomendado_em: string
          resultado: string | null
          resultado_payload: Json
          rule_key: string | null
          tempo_ate_execucao_s: number | null
          tenant_id: string
          titulo: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          acao_executada?: string | null
          categoria?: string | null
          created_at?: string
          executado_em?: string | null
          id?: string
          insight_id?: string | null
          modulo?: string | null
          motivo?: string | null
          receita_gerada?: number | null
          recomendacao?: Json
          recomendado_em?: string
          resultado?: string | null
          resultado_payload?: Json
          rule_key?: string | null
          tempo_ate_execucao_s?: number | null
          tenant_id?: string
          titulo: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          acao_executada?: string | null
          categoria?: string | null
          created_at?: string
          executado_em?: string | null
          id?: string
          insight_id?: string | null
          modulo?: string | null
          motivo?: string | null
          receita_gerada?: number | null
          recomendacao?: Json
          recomendado_em?: string
          resultado?: string | null
          resultado_payload?: Json
          rule_key?: string | null
          tempo_ate_execucao_s?: number | null
          tenant_id?: string
          titulo?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      atlas_timeline_events: {
        Row: {
          created_at: string
          descricao: string | null
          entity_ref: Json
          event_type: string
          id: string
          modulo: string
          payload: Json
          severity: string
          tenant_id: string
          titulo: string
        }
        Insert: {
          created_at?: string
          descricao?: string | null
          entity_ref?: Json
          event_type: string
          id?: string
          modulo?: string
          payload?: Json
          severity?: string
          tenant_id?: string
          titulo: string
        }
        Update: {
          created_at?: string
          descricao?: string | null
          entity_ref?: Json
          event_type?: string
          id?: string
          modulo?: string
          payload?: Json
          severity?: string
          tenant_id?: string
          titulo?: string
        }
        Relationships: []
      }
      atlas_wa_templates: {
        Row: {
          body_preview: string | null
          category: string | null
          created_at: string
          id: string
          language: string
          meta_name: string
          raw: Json | null
          status: Database["public"]["Enums"]["atlas_wa_template_status"]
          tenant_id: string
          updated_at: string
          variables: Json
        }
        Insert: {
          body_preview?: string | null
          category?: string | null
          created_at?: string
          id?: string
          language?: string
          meta_name: string
          raw?: Json | null
          status?: Database["public"]["Enums"]["atlas_wa_template_status"]
          tenant_id?: string
          updated_at?: string
          variables?: Json
        }
        Update: {
          body_preview?: string | null
          category?: string | null
          created_at?: string
          id?: string
          language?: string
          meta_name?: string
          raw?: Json | null
          status?: Database["public"]["Enums"]["atlas_wa_template_status"]
          tenant_id?: string
          updated_at?: string
          variables?: Json
        }
        Relationships: []
      }
      bot_marketing_materials: {
        Row: {
          active: boolean
          caption: string | null
          created_at: string
          description: string | null
          file_url: string
          id: string
          is_default_for_plans: boolean
          kind: string
          mime_type: string | null
          tags: string[] | null
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          caption?: string | null
          created_at?: string
          description?: string | null
          file_url: string
          id?: string
          is_default_for_plans?: boolean
          kind?: string
          mime_type?: string | null
          tags?: string[] | null
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          caption?: string | null
          created_at?: string
          description?: string | null
          file_url?: string
          id?: string
          is_default_for_plans?: boolean
          kind?: string
          mime_type?: string | null
          tags?: string[] | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      bot_support_redirect_log: {
        Row: {
          bot_reply: string
          client_name: string | null
          context: Json
          conversation_id: string | null
          created_at: string
          id: string
          persona: string | null
          phone: string | null
          user_message: string
        }
        Insert: {
          bot_reply: string
          client_name?: string | null
          context?: Json
          conversation_id?: string | null
          created_at?: string
          id?: string
          persona?: string | null
          phone?: string | null
          user_message: string
        }
        Update: {
          bot_reply?: string
          client_name?: string | null
          context?: Json
          conversation_id?: string | null
          created_at?: string
          id?: string
          persona?: string | null
          phone?: string | null
          user_message?: string
        }
        Relationships: []
      }
      caixas_consultas_log: {
        Row: {
          agendamento_id: number | null
          capacidade_portas: number | null
          clientes_ativos: number
          clientes_inativos: number
          consultado_em: string | null
          id: number
          numero_caixa: number
          percentual_ocupacao: number | null
          status_ocupacao: string
        }
        Insert: {
          agendamento_id?: number | null
          capacidade_portas?: number | null
          clientes_ativos: number
          clientes_inativos: number
          consultado_em?: string | null
          id?: number
          numero_caixa: number
          percentual_ocupacao?: number | null
          status_ocupacao: string
        }
        Update: {
          agendamento_id?: number | null
          capacidade_portas?: number | null
          clientes_ativos?: number
          clientes_inativos?: number
          consultado_em?: string | null
          id?: number
          numero_caixa?: number
          percentual_ocupacao?: number | null
          status_ocupacao?: string
        }
        Relationships: []
      }
      caixas_nap: {
        Row: {
          atualizado_em: string | null
          atualizado_por: string | null
          capacidade_portas: number | null
          criado_em: string | null
          id: number
          latitude: number | null
          localizacao: string | null
          longitude: number | null
          numero_caixa: number | null
          observacoes: string | null
          prefixo_login: string
          raio_metros: number | null
        }
        Insert: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          capacidade_portas?: number | null
          criado_em?: string | null
          id?: number
          latitude?: number | null
          localizacao?: string | null
          longitude?: number | null
          numero_caixa?: number | null
          observacoes?: string | null
          prefixo_login: string
          raio_metros?: number | null
        }
        Update: {
          atualizado_em?: string | null
          atualizado_por?: string | null
          capacidade_portas?: number | null
          criado_em?: string | null
          id?: number
          latitude?: number | null
          localizacao?: string | null
          longitude?: number | null
          numero_caixa?: number | null
          observacoes?: string | null
          prefixo_login?: string
          raio_metros?: number | null
        }
        Relationships: []
      }
      campaign_aborted_dispatches: {
        Row: {
          aborted_at: string
          client_name: string | null
          created_at: string
          function_name: string | null
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          ixc_enriquecer_id: string | null
          metadata: Json
          phone: string
          queue_key: string | null
        }
        Insert: {
          aborted_at?: string
          client_name?: string | null
          created_at?: string
          function_name?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          ixc_enriquecer_id?: string | null
          metadata?: Json
          phone: string
          queue_key?: string | null
        }
        Update: {
          aborted_at?: string
          client_name?: string | null
          created_at?: string
          function_name?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          ixc_enriquecer_id?: string | null
          metadata?: Json
          phone?: string
          queue_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_aborted_dispatches_ixc_enriquecer_id_fkey"
            columns: ["ixc_enriquecer_id"]
            isOneToOne: false
            referencedRelation: "ixc_enriquecer"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_config_audit: {
        Row: {
          campaign_key: string
          changed_at: string
          changed_by: string | null
          field: string
          id: string
          new_value: Json | null
          old_value: Json | null
        }
        Insert: {
          campaign_key: string
          changed_at?: string
          changed_by?: string | null
          field: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Update: {
          campaign_key?: string
          changed_at?: string
          changed_by?: string | null
          field?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Relationships: []
      }
      campaign_dispatch_config: {
        Row: {
          campaign_key: string
          pausado: boolean
          payload_override: Json | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          campaign_key: string
          pausado?: boolean
          payload_override?: Json | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          campaign_key?: string
          pausado?: boolean
          payload_override?: Json | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_dispatch_config_campaign_key_fkey"
            columns: ["campaign_key"]
            isOneToOne: true
            referencedRelation: "campaign_registry"
            referencedColumns: ["key"]
          },
        ]
      }
      campaign_registry: {
        Row: {
          ativo: boolean
          cadencia_humana: string | null
          criado_em: string
          cron_job_name: string | null
          descricao: string | null
          edge_function: string
          grupo: string
          key: string
          label: string
          outreach_status_filter: string | null
          outreach_table: string | null
          outreach_time_column: string | null
          persona: string | null
          teto_teorico_dia: number | null
        }
        Insert: {
          ativo?: boolean
          cadencia_humana?: string | null
          criado_em?: string
          cron_job_name?: string | null
          descricao?: string | null
          edge_function: string
          grupo: string
          key: string
          label: string
          outreach_status_filter?: string | null
          outreach_table?: string | null
          outreach_time_column?: string | null
          persona?: string | null
          teto_teorico_dia?: number | null
        }
        Update: {
          ativo?: boolean
          cadencia_humana?: string | null
          criado_em?: string
          cron_job_name?: string | null
          descricao?: string | null
          edge_function?: string
          grupo?: string
          key?: string
          label?: string
          outreach_status_filter?: string | null
          outreach_table?: string | null
          outreach_time_column?: string | null
          persona?: string | null
          teto_teorico_dia?: number | null
        }
        Relationships: []
      }
      campaign_run_log: {
        Row: {
          blocked: number | null
          campaign_key: string
          error_message: string | null
          failed: number | null
          finished_at: string | null
          id: string
          limit_configurado: number | null
          no_phone: number | null
          payload_used: Json | null
          pool_size: number | null
          run_id: string | null
          sent: number | null
          started_at: string
          status: string | null
        }
        Insert: {
          blocked?: number | null
          campaign_key: string
          error_message?: string | null
          failed?: number | null
          finished_at?: string | null
          id?: string
          limit_configurado?: number | null
          no_phone?: number | null
          payload_used?: Json | null
          pool_size?: number | null
          run_id?: string | null
          sent?: number | null
          started_at?: string
          status?: string | null
        }
        Update: {
          blocked?: number | null
          campaign_key?: string
          error_message?: string | null
          failed?: number | null
          finished_at?: string | null
          id?: string
          limit_configurado?: number | null
          no_phone?: number | null
          payload_used?: Json | null
          pool_size?: number | null
          run_id?: string | null
          sent?: number | null
          started_at?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_run_log_campaign_key_fkey"
            columns: ["campaign_key"]
            isOneToOne: false
            referencedRelation: "campaign_registry"
            referencedColumns: ["key"]
          },
        ]
      }
      churn_campaigns: {
        Row: {
          activation_date: string | null
          campaign_label: string | null
          campaign_lifecycle: string
          cancellation_category: string | null
          cancellation_date: string
          cancellation_reason: string | null
          city: string | null
          client_name: string
          conversation_id: string | null
          converted_at: string | null
          created_at: string
          current_provider: string | null
          detected_pain_points: Json | null
          detected_sentiment: string | null
          handoff_briefing: string | null
          handoff_humano_due_at: string | null
          handoff_humano_em: string | null
          handoff_sent_at: string | null
          id: string
          ixc_client_id: string
          ixc_contract_id: string
          offer_presented: Json | null
          offer_used: string | null
          old_plan_name: string | null
          old_plan_value: number | null
          phone: string
          recuperado_em: string | null
          recuperado_origem: string | null
          responded_at: string | null
          responsavel_id: string | null
          scheduled_callback_at: string | null
          scheduled_callback_note: string | null
          scheduled_send_at: string | null
          segunda_chamada_em: string | null
          selected_by: string | null
          sent_at: string | null
          status: string
          status_winback: string
          suggested_plan: string | null
          tenure_days: number | null
          total_tentativas: number
          ultimo_contato_em: string | null
          updated_at: string
          winback_note: string | null
        }
        Insert: {
          activation_date?: string | null
          campaign_label?: string | null
          campaign_lifecycle?: string
          cancellation_category?: string | null
          cancellation_date: string
          cancellation_reason?: string | null
          city?: string | null
          client_name: string
          conversation_id?: string | null
          converted_at?: string | null
          created_at?: string
          current_provider?: string | null
          detected_pain_points?: Json | null
          detected_sentiment?: string | null
          handoff_briefing?: string | null
          handoff_humano_due_at?: string | null
          handoff_humano_em?: string | null
          handoff_sent_at?: string | null
          id?: string
          ixc_client_id: string
          ixc_contract_id: string
          offer_presented?: Json | null
          offer_used?: string | null
          old_plan_name?: string | null
          old_plan_value?: number | null
          phone: string
          recuperado_em?: string | null
          recuperado_origem?: string | null
          responded_at?: string | null
          responsavel_id?: string | null
          scheduled_callback_at?: string | null
          scheduled_callback_note?: string | null
          scheduled_send_at?: string | null
          segunda_chamada_em?: string | null
          selected_by?: string | null
          sent_at?: string | null
          status?: string
          status_winback?: string
          suggested_plan?: string | null
          tenure_days?: number | null
          total_tentativas?: number
          ultimo_contato_em?: string | null
          updated_at?: string
          winback_note?: string | null
        }
        Update: {
          activation_date?: string | null
          campaign_label?: string | null
          campaign_lifecycle?: string
          cancellation_category?: string | null
          cancellation_date?: string
          cancellation_reason?: string | null
          city?: string | null
          client_name?: string
          conversation_id?: string | null
          converted_at?: string | null
          created_at?: string
          current_provider?: string | null
          detected_pain_points?: Json | null
          detected_sentiment?: string | null
          handoff_briefing?: string | null
          handoff_humano_due_at?: string | null
          handoff_humano_em?: string | null
          handoff_sent_at?: string | null
          id?: string
          ixc_client_id?: string
          ixc_contract_id?: string
          offer_presented?: Json | null
          offer_used?: string | null
          old_plan_name?: string | null
          old_plan_value?: number | null
          phone?: string
          recuperado_em?: string | null
          recuperado_origem?: string | null
          responded_at?: string | null
          responsavel_id?: string | null
          scheduled_callback_at?: string | null
          scheduled_callback_note?: string | null
          scheduled_send_at?: string | null
          segunda_chamada_em?: string | null
          selected_by?: string | null
          sent_at?: string | null
          status?: string
          status_winback?: string
          suggested_plan?: string | null
          tenure_days?: number | null
          total_tentativas?: number
          ultimo_contato_em?: string | null
          updated_at?: string
          winback_note?: string | null
        }
        Relationships: []
      }
      churn_contratos_hist: {
        Row: {
          data_ativacao: string | null
          data_cancelamento: string | null
          data_renovacao: string | null
          fidelidade_meses: number | null
          id_cliente: number | null
          id_contrato: number
          motivo_cancelamento: string | null
          status_contrato: string | null
          synced_at: string
        }
        Insert: {
          data_ativacao?: string | null
          data_cancelamento?: string | null
          data_renovacao?: string | null
          fidelidade_meses?: number | null
          id_cliente?: number | null
          id_contrato: number
          motivo_cancelamento?: string | null
          status_contrato?: string | null
          synced_at?: string
        }
        Update: {
          data_ativacao?: string | null
          data_cancelamento?: string | null
          data_renovacao?: string | null
          fidelidade_meses?: number | null
          id_cliente?: number | null
          id_contrato?: number
          motivo_cancelamento?: string | null
          status_contrato?: string | null
          synced_at?: string
        }
        Relationships: []
      }
      client_outreach_log: {
        Row: {
          ai_model: string | null
          campaign_id: string | null
          client_name: string | null
          client_response_summary: string | null
          conversation_id: string | null
          created_at: string
          current_provider: string | null
          detected_churn_reason: string | null
          ended_at: string | null
          engagement_level:
            | Database["public"]["Enums"]["outreach_engagement_level"]
            | null
          generated_by: string
          id: string
          ixc_client_id: string
          ixc_contract_id: string | null
          last_client_message_at: string | null
          main_objections: Json | null
          message_count: number | null
          next_contact_reason: string | null
          next_contact_status: Database["public"]["Enums"]["outreach_next_status"]
          next_contact_suggested_at: string | null
          outreach_type: Database["public"]["Enums"]["outreach_type"]
          phone: string
          provider_disclosed: boolean
          raw_ai_payload: Json | null
          return_probability: number | null
          return_window:
            | Database["public"]["Enums"]["outreach_return_window"]
            | null
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sentiment_with_k2:
            | Database["public"]["Enums"]["outreach_sentiment"]
            | null
          signals: Json | null
          summary: string | null
          triggered_at: string
          updated_at: string
        }
        Insert: {
          ai_model?: string | null
          campaign_id?: string | null
          client_name?: string | null
          client_response_summary?: string | null
          conversation_id?: string | null
          created_at?: string
          current_provider?: string | null
          detected_churn_reason?: string | null
          ended_at?: string | null
          engagement_level?:
            | Database["public"]["Enums"]["outreach_engagement_level"]
            | null
          generated_by?: string
          id?: string
          ixc_client_id: string
          ixc_contract_id?: string | null
          last_client_message_at?: string | null
          main_objections?: Json | null
          message_count?: number | null
          next_contact_reason?: string | null
          next_contact_status?: Database["public"]["Enums"]["outreach_next_status"]
          next_contact_suggested_at?: string | null
          outreach_type?: Database["public"]["Enums"]["outreach_type"]
          phone: string
          provider_disclosed?: boolean
          raw_ai_payload?: Json | null
          return_probability?: number | null
          return_window?:
            | Database["public"]["Enums"]["outreach_return_window"]
            | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sentiment_with_k2?:
            | Database["public"]["Enums"]["outreach_sentiment"]
            | null
          signals?: Json | null
          summary?: string | null
          triggered_at?: string
          updated_at?: string
        }
        Update: {
          ai_model?: string | null
          campaign_id?: string | null
          client_name?: string | null
          client_response_summary?: string | null
          conversation_id?: string | null
          created_at?: string
          current_provider?: string | null
          detected_churn_reason?: string | null
          ended_at?: string | null
          engagement_level?:
            | Database["public"]["Enums"]["outreach_engagement_level"]
            | null
          generated_by?: string
          id?: string
          ixc_client_id?: string
          ixc_contract_id?: string | null
          last_client_message_at?: string | null
          main_objections?: Json | null
          message_count?: number | null
          next_contact_reason?: string | null
          next_contact_status?: Database["public"]["Enums"]["outreach_next_status"]
          next_contact_suggested_at?: string | null
          outreach_type?: Database["public"]["Enums"]["outreach_type"]
          phone?: string
          provider_disclosed?: boolean
          raw_ai_payload?: Json | null
          return_probability?: number | null
          return_window?:
            | Database["public"]["Enums"]["outreach_return_window"]
            | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sentiment_with_k2?:
            | Database["public"]["Enums"]["outreach_sentiment"]
            | null
          signals?: Json | null
          summary?: string | null
          triggered_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      clientes_geolocalizacao: {
        Row: {
          atualizado_em: string | null
          endereco_completo: string | null
          geocodificacao_erro: string | null
          geocodificacao_status: string
          geocodificacao_tentativas: number
          id_cliente: number
          latitude: number | null
          longitude: number | null
        }
        Insert: {
          atualizado_em?: string | null
          endereco_completo?: string | null
          geocodificacao_erro?: string | null
          geocodificacao_status?: string
          geocodificacao_tentativas?: number
          id_cliente: number
          latitude?: number | null
          longitude?: number | null
        }
        Update: {
          atualizado_em?: string | null
          endereco_completo?: string | null
          geocodificacao_erro?: string | null
          geocodificacao_status?: string
          geocodificacao_tentativas?: number
          id_cliente?: number
          latitude?: number | null
          longitude?: number | null
        }
        Relationships: []
      }
      clientes_ixc: {
        Row: {
          bairro: string | null
          cidade: string | null
          cnpj_cpf: string | null
          data_ativacao: string | null
          data_cancelamento: string | null
          endereco: string | null
          id_cliente: number
          id_contrato: number
          login_pppoe: string | null
          logradouro: string | null
          nome: string | null
          numero: string | null
          prefixo_nap: string | null
          status_cliente: string | null
          status_internet: string | null
          sync_em: string
        }
        Insert: {
          bairro?: string | null
          cidade?: string | null
          cnpj_cpf?: string | null
          data_ativacao?: string | null
          data_cancelamento?: string | null
          endereco?: string | null
          id_cliente: number
          id_contrato: number
          login_pppoe?: string | null
          logradouro?: string | null
          nome?: string | null
          numero?: string | null
          prefixo_nap?: string | null
          status_cliente?: string | null
          status_internet?: string | null
          sync_em?: string
        }
        Update: {
          bairro?: string | null
          cidade?: string | null
          cnpj_cpf?: string | null
          data_ativacao?: string | null
          data_cancelamento?: string | null
          endereco?: string | null
          id_cliente?: number
          id_contrato?: number
          login_pppoe?: string | null
          logradouro?: string | null
          nome?: string | null
          numero?: string | null
          prefixo_nap?: string | null
          status_cliente?: string | null
          status_internet?: string | null
          sync_em?: string
        }
        Relationships: []
      }
      comercial_instaladas_cache: {
        Row: {
          cache_key: string
          created_at: string
          expires_at: string
          mes_referencia: string
          payload: Json
          refreshed_at: string
          source_hash: string
          updated_at: string
        }
        Insert: {
          cache_key: string
          created_at?: string
          expires_at: string
          mes_referencia: string
          payload?: Json
          refreshed_at?: string
          source_hash?: string
          updated_at?: string
        }
        Update: {
          cache_key?: string
          created_at?: string
          expires_at?: string
          mes_referencia?: string
          payload?: Json
          refreshed_at?: string
          source_hash?: string
          updated_at?: string
        }
        Relationships: []
      }
      contratos_renovacao: {
        Row: {
          assinatura_recusada_at: string | null
          assinatura_reminder_count: number
          assinatura_reminder_sent_at: string | null
          bucket_vencimento:
            | Database["public"]["Enums"]["renovacao_bucket"]
            | null
          cliente_bairro: string | null
          cliente_cidade: string | null
          cliente_cpf_cnpj: string | null
          cliente_endereco: string | null
          cliente_nome: string | null
          cliente_telefone: string | null
          created_at: string
          data_assinatura: string | null
          data_ativacao: string | null
          data_expiracao: string | null
          data_renovacao_efetiva: string | null
          data_renovacao_ixc: string | null
          dias_para_vencer: number | null
          fidelidade_meses: number | null
          id: string
          id_filial: string | null
          ixc_cliente_id: string | null
          ixc_contrato_id: string
          ixc_ultima_atualizacao: string | null
          observacoes: string | null
          plano_nome: string | null
          plano_revertido_at: string | null
          proxima_tentativa_at: string | null
          raw_ixc: Json | null
          renovacao_automatica: boolean | null
          renovacao_cooldown_until: string | null
          responsavel_user_id: string | null
          status_contrato: string | null
          status_internet: string | null
          status_negociacao: Database["public"]["Enums"]["renovacao_status_negociacao"]
          synced_at: string
          ultimo_contato_at: string | null
          updated_at: string
          valor_mensal: number | null
        }
        Insert: {
          assinatura_recusada_at?: string | null
          assinatura_reminder_count?: number
          assinatura_reminder_sent_at?: string | null
          bucket_vencimento?:
            | Database["public"]["Enums"]["renovacao_bucket"]
            | null
          cliente_bairro?: string | null
          cliente_cidade?: string | null
          cliente_cpf_cnpj?: string | null
          cliente_endereco?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          created_at?: string
          data_assinatura?: string | null
          data_ativacao?: string | null
          data_expiracao?: string | null
          data_renovacao_efetiva?: string | null
          data_renovacao_ixc?: string | null
          dias_para_vencer?: number | null
          fidelidade_meses?: number | null
          id?: string
          id_filial?: string | null
          ixc_cliente_id?: string | null
          ixc_contrato_id: string
          ixc_ultima_atualizacao?: string | null
          observacoes?: string | null
          plano_nome?: string | null
          plano_revertido_at?: string | null
          proxima_tentativa_at?: string | null
          raw_ixc?: Json | null
          renovacao_automatica?: boolean | null
          renovacao_cooldown_until?: string | null
          responsavel_user_id?: string | null
          status_contrato?: string | null
          status_internet?: string | null
          status_negociacao?: Database["public"]["Enums"]["renovacao_status_negociacao"]
          synced_at?: string
          ultimo_contato_at?: string | null
          updated_at?: string
          valor_mensal?: number | null
        }
        Update: {
          assinatura_recusada_at?: string | null
          assinatura_reminder_count?: number
          assinatura_reminder_sent_at?: string | null
          bucket_vencimento?:
            | Database["public"]["Enums"]["renovacao_bucket"]
            | null
          cliente_bairro?: string | null
          cliente_cidade?: string | null
          cliente_cpf_cnpj?: string | null
          cliente_endereco?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          created_at?: string
          data_assinatura?: string | null
          data_ativacao?: string | null
          data_expiracao?: string | null
          data_renovacao_efetiva?: string | null
          data_renovacao_ixc?: string | null
          dias_para_vencer?: number | null
          fidelidade_meses?: number | null
          id?: string
          id_filial?: string | null
          ixc_cliente_id?: string | null
          ixc_contrato_id?: string
          ixc_ultima_atualizacao?: string | null
          observacoes?: string | null
          plano_nome?: string | null
          plano_revertido_at?: string | null
          proxima_tentativa_at?: string | null
          raw_ixc?: Json | null
          renovacao_automatica?: boolean | null
          renovacao_cooldown_until?: string | null
          responsavel_user_id?: string | null
          status_contrato?: string | null
          status_internet?: string | null
          status_negociacao?: Database["public"]["Enums"]["renovacao_status_negociacao"]
          synced_at?: string
          ultimo_contato_at?: string | null
          updated_at?: string
          valor_mensal?: number | null
        }
        Relationships: []
      }
      crm_blacklist: {
        Row: {
          active: boolean
          client_name: string | null
          created_at: string
          created_by: string | null
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          phone: string | null
          reason: string
          reason_category: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone?: string | null
          reason: string
          reason_category?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone?: string | null
          reason?: string
          reason_category?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_master_contact: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string | null
          notify_financeiro_daily_sales: boolean
          notify_k2cob_ai_help: boolean
          notify_k2cob_client_response: boolean
          notify_k2cob_daily_summary: boolean
          notify_k2cob_pix_paid: boolean
          notify_k2cob_unlock_report: boolean
          notify_on_ai_help_request: boolean
          notify_on_client_response: boolean
          notify_on_outreach_summary: boolean
          phone: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string | null
          notify_financeiro_daily_sales?: boolean
          notify_k2cob_ai_help?: boolean
          notify_k2cob_client_response?: boolean
          notify_k2cob_daily_summary?: boolean
          notify_k2cob_pix_paid?: boolean
          notify_k2cob_unlock_report?: boolean
          notify_on_ai_help_request?: boolean
          notify_on_client_response?: boolean
          notify_on_outreach_summary?: boolean
          phone: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string | null
          notify_financeiro_daily_sales?: boolean
          notify_k2cob_ai_help?: boolean
          notify_k2cob_client_response?: boolean
          notify_k2cob_daily_summary?: boolean
          notify_k2cob_pix_paid?: boolean
          notify_k2cob_unlock_report?: boolean
          notify_on_ai_help_request?: boolean
          notify_on_client_response?: boolean
          notify_on_outreach_summary?: boolean
          phone?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_master_notifications: {
        Row: {
          client_name: string | null
          conversation_id: string | null
          created_at: string
          error: string | null
          id: string
          kind: string
          payload: Json | null
          phone: string | null
          sent_ok: boolean | null
        }
        Insert: {
          client_name?: string | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          payload?: Json | null
          phone?: string | null
          sent_ok?: boolean | null
        }
        Update: {
          client_name?: string | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          payload?: Json | null
          phone?: string | null
          sent_ok?: boolean | null
        }
        Relationships: []
      }
      crm_optout: {
        Row: {
          created_at: string
          id: string
          phone: string
          reason: string | null
          source: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          phone: string
          reason?: string | null
          source?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          phone?: string
          reason?: string | null
          source?: string | null
        }
        Relationships: []
      }
      crm_outbound_log: {
        Row: {
          function_name: string | null
          id: number
          phone: string
          queue_key: string | null
          reason: string | null
          sent_at: string
          status: string
        }
        Insert: {
          function_name?: string | null
          id?: number
          phone: string
          queue_key?: string | null
          reason?: string | null
          sent_at?: string
          status?: string
        }
        Update: {
          function_name?: string | null
          id?: number
          phone?: string
          queue_key?: string | null
          reason?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: []
      }
      dashboard_historico_cache: {
        Row: {
          end_date: string
          kind: string
          payload: Json
          period_key: string
          refreshed_at: string
          start_date: string
        }
        Insert: {
          end_date: string
          kind: string
          payload?: Json
          period_key: string
          refreshed_at?: string
          start_date: string
        }
        Update: {
          end_date?: string
          kind?: string
          payload?: Json
          period_key?: string
          refreshed_at?: string
          start_date?: string
        }
        Relationships: []
      }
      datastone_person_cache: {
        Row: {
          cached_at: string
          cpf: string
          expires_at: string
          neighborhood: string | null
          number: string | null
          postal_code: string | null
          priority: number | null
          street: string | null
        }
        Insert: {
          cached_at?: string
          cpf: string
          expires_at?: string
          neighborhood?: string | null
          number?: string | null
          postal_code?: string | null
          priority?: number | null
          street?: string | null
        }
        Update: {
          cached_at?: string
          cpf?: string
          expires_at?: string
          neighborhood?: string | null
          number?: string | null
          postal_code?: string | null
          priority?: number | null
          street?: string | null
        }
        Relationships: []
      }
      datastone_person_enriched: {
        Row: {
          cpf: string
          enriched_at: string
          expires_at: string
          name: string | null
          number: string | null
          postal_code: string | null
          street: string | null
          whatsapp_ddd: string | null
          whatsapp_number: string | null
        }
        Insert: {
          cpf: string
          enriched_at?: string
          expires_at?: string
          name?: string | null
          number?: string | null
          postal_code?: string | null
          street?: string | null
          whatsapp_ddd?: string | null
          whatsapp_number?: string | null
        }
        Update: {
          cpf?: string
          enriched_at?: string
          expires_at?: string
          name?: string | null
          number?: string | null
          postal_code?: string | null
          street?: string | null
          whatsapp_ddd?: string | null
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      datastone_query_log: {
        Row: {
          bbox: Json | null
          ceps: string[]
          created_at: string
          duration_ms: number
          error: string | null
          http_status: number | null
          id: string
          leads_returned: number
          provider: string
          removed_by_active_client: number
          request_id: string | null
          requester_id: string | null
          unique_addresses: number
        }
        Insert: {
          bbox?: Json | null
          ceps?: string[]
          created_at?: string
          duration_ms?: number
          error?: string | null
          http_status?: number | null
          id?: string
          leads_returned?: number
          provider?: string
          removed_by_active_client?: number
          request_id?: string | null
          requester_id?: string | null
          unique_addresses?: number
        }
        Update: {
          bbox?: Json | null
          ceps?: string[]
          created_at?: string
          duration_ms?: number
          error?: string | null
          http_status?: number | null
          id?: string
          leads_returned?: number
          provider?: string
          removed_by_active_client?: number
          request_id?: string | null
          requester_id?: string | null
          unique_addresses?: number
        }
        Relationships: []
      }
      dispatch_calendar_lead_carryover: {
        Row: {
          campaign_key: string
          created_at: string
          from_date: string
          id: string
          lead_ref: Json
          mailling: string | null
          reason: string
          to_date: string
        }
        Insert: {
          campaign_key: string
          created_at?: string
          from_date: string
          id?: string
          lead_ref?: Json
          mailling?: string | null
          reason: string
          to_date: string
        }
        Update: {
          campaign_key?: string
          created_at?: string
          from_date?: string
          id?: string
          lead_ref?: Json
          mailling?: string | null
          reason?: string
          to_date?: string
        }
        Relationships: []
      }
      dispatch_calendar_reschedule_rules: {
        Row: {
          active: boolean
          campaign_key: string
          created_at: string
          id: string
          max_retries: number
          offset_days: number
          target_mailling: string | null
          trigger: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          campaign_key: string
          created_at?: string
          id?: string
          max_retries?: number
          offset_days?: number
          target_mailling?: string | null
          trigger: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          campaign_key?: string
          created_at?: string
          id?: string
          max_retries?: number
          offset_days?: number
          target_mailling?: string | null
          trigger?: string
          updated_at?: string
        }
        Relationships: []
      }
      dispatch_calendar_schedule: {
        Row: {
          auto_generated: boolean
          campaign_key: string
          cap: number
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          scheduled_date: string
          source_schedule_id: string | null
          status: string
          updated_at: string
          window_end: string
          window_start: string
        }
        Insert: {
          auto_generated?: boolean
          campaign_key: string
          cap?: number
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          scheduled_date: string
          source_schedule_id?: string | null
          status?: string
          updated_at?: string
          window_end?: string
          window_start?: string
        }
        Update: {
          auto_generated?: boolean
          campaign_key?: string
          cap?: number
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          scheduled_date?: string
          source_schedule_id?: string | null
          status?: string
          updated_at?: string
          window_end?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispatch_calendar_schedule_source_schedule_id_fkey"
            columns: ["source_schedule_id"]
            isOneToOne: false
            referencedRelation: "dispatch_calendar_schedule"
            referencedColumns: ["id"]
          },
        ]
      }
      elis_evaluations: {
        Row: {
          auto_generated: boolean
          campaign_id: string | null
          classificacao: string | null
          conversation_id: string
          created_at: string
          duration_seconds: number | null
          handoff_realizado: boolean
          id: string
          loss_reason: string | null
          message_count: number | null
          plano_contratado: string | null
          plano_recomendado: string | null
          resultado_final: string | null
          reviewed_at: string | null
          supervisor_id: string | null
          supervisor_note: string | null
          template_name: string | null
          updated_at: string
        }
        Insert: {
          auto_generated?: boolean
          campaign_id?: string | null
          classificacao?: string | null
          conversation_id: string
          created_at?: string
          duration_seconds?: number | null
          handoff_realizado?: boolean
          id?: string
          loss_reason?: string | null
          message_count?: number | null
          plano_contratado?: string | null
          plano_recomendado?: string | null
          resultado_final?: string | null
          reviewed_at?: string | null
          supervisor_id?: string | null
          supervisor_note?: string | null
          template_name?: string | null
          updated_at?: string
        }
        Update: {
          auto_generated?: boolean
          campaign_id?: string | null
          classificacao?: string | null
          conversation_id?: string
          created_at?: string
          duration_seconds?: number | null
          handoff_realizado?: boolean
          id?: string
          loss_reason?: string | null
          message_count?: number | null
          plano_contratado?: string | null
          plano_recomendado?: string | null
          resultado_final?: string | null
          reviewed_at?: string | null
          supervisor_id?: string | null
          supervisor_note?: string | null
          template_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "elis_evaluations_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "atlas_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elis_evaluations_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      financeiro_projecoes: {
        Row: {
          created_at: string
          id: string
          month: number
          projecao_cancelamentos: number
          projecao_faturamento: number
          projecao_filial_1: number
          projecao_filial_10: number
          projecao_filial_9: number
          projecao_gastos: number
          updated_at: string
          updated_by: string | null
          year: number
        }
        Insert: {
          created_at?: string
          id?: string
          month: number
          projecao_cancelamentos?: number
          projecao_faturamento?: number
          projecao_filial_1?: number
          projecao_filial_10?: number
          projecao_filial_9?: number
          projecao_gastos?: number
          updated_at?: string
          updated_by?: string | null
          year: number
        }
        Update: {
          created_at?: string
          id?: string
          month?: number
          projecao_cancelamentos?: number
          projecao_faturamento?: number
          projecao_filial_1?: number
          projecao_filial_10?: number
          projecao_filial_9?: number
          projecao_gastos?: number
          updated_at?: string
          updated_by?: string | null
          year?: number
        }
        Relationships: []
      }
      gamification_badges: {
        Row: {
          active: boolean
          code: string
          created_at: string
          criteria: Json | null
          description: string
          icon: string
          id: string
          name: string
          tier: Database["public"]["Enums"]["badge_tier"]
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          criteria?: Json | null
          description: string
          icon?: string
          id?: string
          name: string
          tier?: Database["public"]["Enums"]["badge_tier"]
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          criteria?: Json | null
          description?: string
          icon?: string
          id?: string
          name?: string
          tier?: Database["public"]["Enums"]["badge_tier"]
        }
        Relationships: []
      }
      gamification_kudos: {
        Row: {
          created_at: string
          from_user_id: string
          id: string
          message: string
          points: number
          to_user_id: string
        }
        Insert: {
          created_at?: string
          from_user_id: string
          id?: string
          message: string
          points?: number
          to_user_id: string
        }
        Update: {
          created_at?: string
          from_user_id?: string
          id?: string
          message?: string
          points?: number
          to_user_id?: string
        }
        Relationships: []
      }
      gamification_leader_evaluations: {
        Row: {
          created_at: string
          evaluated_user_id: string
          evaluator_id: string
          id: string
          notes: string | null
          period_month: number
          period_year: number
          points_awarded: number
          score: number
        }
        Insert: {
          created_at?: string
          evaluated_user_id: string
          evaluator_id: string
          id?: string
          notes?: string | null
          period_month: number
          period_year: number
          points_awarded?: number
          score: number
        }
        Update: {
          created_at?: string
          evaluated_user_id?: string
          evaluator_id?: string
          id?: string
          notes?: string | null
          period_month?: number
          period_year?: number
          points_awarded?: number
          score?: number
        }
        Relationships: []
      }
      gamification_mission_completions: {
        Row: {
          completed_at: string
          id: string
          mission_id: string
          points_awarded: number
          user_id: string
        }
        Insert: {
          completed_at?: string
          id?: string
          mission_id: string
          points_awarded: number
          user_id: string
        }
        Update: {
          completed_at?: string
          id?: string
          mission_id?: string
          points_awarded?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gamification_mission_completions_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "gamification_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      gamification_missions: {
        Row: {
          active: boolean
          auto_complete_rule: Json | null
          created_at: string
          created_by: string | null
          description: string
          end_date: string | null
          icon: string | null
          id: string
          points_reward: number
          start_date: string
          target_department: string | null
          target_role: string | null
          target_team_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          auto_complete_rule?: Json | null
          created_at?: string
          created_by?: string | null
          description: string
          end_date?: string | null
          icon?: string | null
          id?: string
          points_reward?: number
          start_date?: string
          target_department?: string | null
          target_role?: string | null
          target_team_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          auto_complete_rule?: Json | null
          created_at?: string
          created_by?: string | null
          description?: string
          end_date?: string | null
          icon?: string | null
          id?: string
          points_reward?: number
          start_date?: string
          target_department?: string | null
          target_role?: string | null
          target_team_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gamification_missions_target_team_id_fkey"
            columns: ["target_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      gamification_points: {
        Row: {
          awarded_by: string | null
          created_at: string
          description: string
          id: string
          metadata: Json | null
          points: number
          reference_id: string | null
          source: Database["public"]["Enums"]["points_source"]
          user_id: string
        }
        Insert: {
          awarded_by?: string | null
          created_at?: string
          description: string
          id?: string
          metadata?: Json | null
          points: number
          reference_id?: string | null
          source: Database["public"]["Enums"]["points_source"]
          user_id: string
        }
        Update: {
          awarded_by?: string | null
          created_at?: string
          description?: string
          id?: string
          metadata?: Json | null
          points?: number
          reference_id?: string | null
          source?: Database["public"]["Enums"]["points_source"]
          user_id?: string
        }
        Relationships: []
      }
      gamification_reward_redemptions: {
        Row: {
          id: string
          notes: string | null
          points_spent: number
          processed_at: string | null
          processed_by: string | null
          requested_at: string
          reward_id: string
          status: Database["public"]["Enums"]["redemption_status"]
          user_id: string
        }
        Insert: {
          id?: string
          notes?: string | null
          points_spent: number
          processed_at?: string | null
          processed_by?: string | null
          requested_at?: string
          reward_id: string
          status?: Database["public"]["Enums"]["redemption_status"]
          user_id: string
        }
        Update: {
          id?: string
          notes?: string | null
          points_spent?: number
          processed_at?: string | null
          processed_by?: string | null
          requested_at?: string
          reward_id?: string
          status?: Database["public"]["Enums"]["redemption_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gamification_reward_redemptions_reward_id_fkey"
            columns: ["reward_id"]
            isOneToOne: false
            referencedRelation: "gamification_rewards"
            referencedColumns: ["id"]
          },
        ]
      }
      gamification_rewards: {
        Row: {
          active: boolean
          created_at: string
          description: string
          id: string
          image_url: string | null
          name: string
          points_cost: number
          stock: number | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          description: string
          id?: string
          image_url?: string | null
          name: string
          points_cost: number
          stock?: number | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          image_url?: string | null
          name?: string
          points_cost?: number
          stock?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      gamification_user_badges: {
        Row: {
          badge_id: string
          earned_at: string
          id: string
          user_id: string
        }
        Insert: {
          badge_id: string
          earned_at?: string
          id?: string
          user_id: string
        }
        Update: {
          badge_id?: string
          earned_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gamification_user_badges_badge_id_fkey"
            columns: ["badge_id"]
            isOneToOne: false
            referencedRelation: "gamification_badges"
            referencedColumns: ["id"]
          },
        ]
      }
      installation_contacts: {
        Row: {
          anticipation_invited_at: string | null
          anticipation_original_scheduled_at: string | null
          anticipation_responded_at: string | null
          anticipation_status: string | null
          anticipation_target_date: string | null
          bairro: string | null
          city: string | null
          client_id: string
          client_name: string
          confirmed_at: string | null
          confirmed_keep_original: boolean
          created_at: string
          endereco: string | null
          hora_fim: string | null
          hora_inicio: string | null
          id: string
          internal_notes: string | null
          last_handoff_notified_at: string | null
          nap_alert_prefixo: string | null
          nap_alert_sent_at: string | null
          numero: string | null
          original_scheduled_at: string | null
          os_id: string
          periodo: string | null
          phone: string
          prefixo_nap_sugerida: string | null
          reschedule_reason: string | null
          rescheduled_at: string | null
          scheduled_at: string
          status_contato: string
          status_ixc: string | null
          tecnico_id: string | null
          tecnico_name: string | null
          updated_at: string
          whatsapp_message: string | null
          whatsapp_sent_at: string | null
        }
        Insert: {
          anticipation_invited_at?: string | null
          anticipation_original_scheduled_at?: string | null
          anticipation_responded_at?: string | null
          anticipation_status?: string | null
          anticipation_target_date?: string | null
          bairro?: string | null
          city?: string | null
          client_id: string
          client_name: string
          confirmed_at?: string | null
          confirmed_keep_original?: boolean
          created_at?: string
          endereco?: string | null
          hora_fim?: string | null
          hora_inicio?: string | null
          id?: string
          internal_notes?: string | null
          last_handoff_notified_at?: string | null
          nap_alert_prefixo?: string | null
          nap_alert_sent_at?: string | null
          numero?: string | null
          original_scheduled_at?: string | null
          os_id: string
          periodo?: string | null
          phone: string
          prefixo_nap_sugerida?: string | null
          reschedule_reason?: string | null
          rescheduled_at?: string | null
          scheduled_at: string
          status_contato?: string
          status_ixc?: string | null
          tecnico_id?: string | null
          tecnico_name?: string | null
          updated_at?: string
          whatsapp_message?: string | null
          whatsapp_sent_at?: string | null
        }
        Update: {
          anticipation_invited_at?: string | null
          anticipation_original_scheduled_at?: string | null
          anticipation_responded_at?: string | null
          anticipation_status?: string | null
          anticipation_target_date?: string | null
          bairro?: string | null
          city?: string | null
          client_id?: string
          client_name?: string
          confirmed_at?: string | null
          confirmed_keep_original?: boolean
          created_at?: string
          endereco?: string | null
          hora_fim?: string | null
          hora_inicio?: string | null
          id?: string
          internal_notes?: string | null
          last_handoff_notified_at?: string | null
          nap_alert_prefixo?: string | null
          nap_alert_sent_at?: string | null
          numero?: string | null
          original_scheduled_at?: string | null
          os_id?: string
          periodo?: string | null
          phone?: string
          prefixo_nap_sugerida?: string | null
          reschedule_reason?: string | null
          rescheduled_at?: string | null
          scheduled_at?: string
          status_contato?: string
          status_ixc?: string | null
          tecnico_id?: string | null
          tecnico_name?: string | null
          updated_at?: string
          whatsapp_message?: string | null
          whatsapp_sent_at?: string | null
        }
        Relationships: []
      }
      ixc_churn_filter_options: {
        Row: {
          color: string | null
          created_at: string
          id: string
          key: string
          kind: string
          label: string
          last_seen_at: string
          sort_order: number
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          key: string
          kind: string
          label: string
          last_seen_at?: string
          sort_order?: number
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          key?: string
          kind?: string
          label?: string
          last_seen_at?: string
          sort_order?: number
        }
        Relationships: []
      }
      ixc_enriquecer: {
        Row: {
          auto_aborted_at: string | null
          client_name: string | null
          created_at: string
          enriched_at: string | null
          enriched_by: string | null
          enriched_note: string | null
          error_count: number
          first_error_at: string
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          last_error_at: string
          last_error_reason: string | null
          metadata: Json
          phone: string
          source_queue: string | null
          status_cliente: string | null
          updated_at: string
        }
        Insert: {
          auto_aborted_at?: string | null
          client_name?: string | null
          created_at?: string
          enriched_at?: string | null
          enriched_by?: string | null
          enriched_note?: string | null
          error_count?: number
          first_error_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_error_at?: string
          last_error_reason?: string | null
          metadata?: Json
          phone: string
          source_queue?: string | null
          status_cliente?: string | null
          updated_at?: string
        }
        Update: {
          auto_aborted_at?: string | null
          client_name?: string | null
          created_at?: string
          enriched_at?: string | null
          enriched_by?: string | null
          enriched_note?: string | null
          error_count?: number
          first_error_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_error_at?: string
          last_error_reason?: string | null
          metadata?: Json
          phone?: string
          source_queue?: string | null
          status_cliente?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ixc_query_log: {
        Row: {
          action: string
          created_at: string
          details: Json | null
          id: string
          ok: boolean
        }
        Insert: {
          action: string
          created_at?: string
          details?: Json | null
          id?: string
          ok?: boolean
        }
        Update: {
          action?: string
          created_at?: string
          details?: Json | null
          id?: string
          ok?: boolean
        }
        Relationships: []
      }
      k2cob_agent_presence: {
        Row: {
          entered_at: string
          last_heartbeat: string
          status: string
          user_id: string
        }
        Insert: {
          entered_at?: string
          last_heartbeat?: string
          status?: string
          user_id: string
        }
        Update: {
          entered_at?: string
          last_heartbeat?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      k2cob_assignment_state: {
        Row: {
          id: boolean
          last_assigned_user_id: string | null
          updated_at: string
        }
        Insert: {
          id?: boolean
          last_assigned_user_id?: string | null
          updated_at?: string
        }
        Update: {
          id?: boolean
          last_assigned_user_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      k2cob_auto_dispatch_config: {
        Row: {
          cooldown_days: number
          enabled: boolean
          hour_end: number
          hour_start: number
          id: string
          last_run_at: string | null
          last_run_summary: Json | null
          per_round: Json
          updated_at: string
          updated_by: string | null
          weekdays: number[]
        }
        Insert: {
          cooldown_days?: number
          enabled?: boolean
          hour_end?: number
          hour_start?: number
          id?: string
          last_run_at?: string | null
          last_run_summary?: Json | null
          per_round?: Json
          updated_at?: string
          updated_by?: string | null
          weekdays?: number[]
        }
        Update: {
          cooldown_days?: number
          enabled?: boolean
          hour_end?: number
          hour_start?: number
          id?: string
          last_run_at?: string | null
          last_run_summary?: Json | null
          per_round?: Json
          updated_at?: string
          updated_by?: string | null
          weekdays?: number[]
        }
        Relationships: []
      }
      k2cob_carteira_snapshots: {
        Row: {
          bucket_key: string
          dias_atraso: number | null
          ixc_contract_id: string
          snapshot_date: string
          status_label: string
          valor_em_aberto: number | null
        }
        Insert: {
          bucket_key: string
          dias_atraso?: number | null
          ixc_contract_id: string
          snapshot_date: string
          status_label: string
          valor_em_aberto?: number | null
        }
        Update: {
          bucket_key?: string
          dias_atraso?: number | null
          ixc_contract_id?: string
          snapshot_date?: string
          status_label?: string
          valor_em_aberto?: number | null
        }
        Relationships: []
      }
      k2cob_contratos_alvo: {
        Row: {
          city: string | null
          client_name: string | null
          created_at: string
          data_ativacao: string | null
          dias_atraso: number | null
          id: string
          ixc_client_id: string
          ixc_contract_id: string
          phone: string | null
          pix_cached_at: string | null
          pix_emv: string | null
          pix_last_error: string | null
          pix_titulo_id: string | null
          pix_valor: string | null
          pix_vencimento: string | null
          plano: string | null
          plano_valor: number | null
          raw: Json | null
          snapshot_em: string
          status_internet: string
          status_label: string
          titulos_em_aberto: number | null
          updated_at: string
          valor_em_aberto: number | null
          vencimento_mais_antigo: string | null
        }
        Insert: {
          city?: string | null
          client_name?: string | null
          created_at?: string
          data_ativacao?: string | null
          dias_atraso?: number | null
          id?: string
          ixc_client_id: string
          ixc_contract_id: string
          phone?: string | null
          pix_cached_at?: string | null
          pix_emv?: string | null
          pix_last_error?: string | null
          pix_titulo_id?: string | null
          pix_valor?: string | null
          pix_vencimento?: string | null
          plano?: string | null
          plano_valor?: number | null
          raw?: Json | null
          snapshot_em?: string
          status_internet: string
          status_label: string
          titulos_em_aberto?: number | null
          updated_at?: string
          valor_em_aberto?: number | null
          vencimento_mais_antigo?: string | null
        }
        Update: {
          city?: string | null
          client_name?: string | null
          created_at?: string
          data_ativacao?: string | null
          dias_atraso?: number | null
          id?: string
          ixc_client_id?: string
          ixc_contract_id?: string
          phone?: string | null
          pix_cached_at?: string | null
          pix_emv?: string | null
          pix_last_error?: string | null
          pix_titulo_id?: string | null
          pix_valor?: string | null
          pix_vencimento?: string | null
          plano?: string | null
          plano_valor?: number | null
          raw?: Json | null
          snapshot_em?: string
          status_internet?: string
          status_label?: string
          titulos_em_aberto?: number | null
          updated_at?: string
          valor_em_aberto?: number | null
          vencimento_mais_antigo?: string | null
        }
        Relationships: []
      }
      k2cob_conversation_events: {
        Row: {
          conversation_id: string
          created_at: string
          created_by: string | null
          event_type: string
          from_user_id: string | null
          id: string
          metadata: Json | null
          note: string | null
          to_user_id: string | null
        }
        Insert: {
          conversation_id: string
          created_at?: string
          created_by?: string | null
          event_type: string
          from_user_id?: string | null
          id?: string
          metadata?: Json | null
          note?: string | null
          to_user_id?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          event_type?: string
          from_user_id?: string | null
          id?: string
          metadata?: Json | null
          note?: string | null
          to_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "k2cob_conversation_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "k2cob_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      k2cob_conversations: {
        Row: {
          assigned_at: string | null
          assigned_to: string | null
          client_name: string | null
          closed_at: string | null
          closed_by: string | null
          closing_note: string | null
          created_at: string
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          last_inbound_at: string | null
          last_message_at: string | null
          origem: string | null
          outcome: string | null
          payment_checked_at: string | null
          payment_confirmed_at: string | null
          phone: string
          pix_sent_at: string | null
          pix_titulo_id: string | null
          prioridade: string
          status: string
          unread_count: number
          updated_at: string
        }
        Insert: {
          assigned_at?: string | null
          assigned_to?: string | null
          client_name?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          origem?: string | null
          outcome?: string | null
          payment_checked_at?: string | null
          payment_confirmed_at?: string | null
          phone: string
          pix_sent_at?: string | null
          pix_titulo_id?: string | null
          prioridade?: string
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Update: {
          assigned_at?: string | null
          assigned_to?: string | null
          client_name?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_inbound_at?: string | null
          last_message_at?: string | null
          origem?: string | null
          outcome?: string | null
          payment_checked_at?: string | null
          payment_confirmed_at?: string | null
          phone?: string
          pix_sent_at?: string | null
          pix_titulo_id?: string | null
          prioridade?: string
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      k2cob_inadimplencia_baseline: {
        Row: {
          ano: number
          contrato_status: string | null
          created_at: string
          data_pagamento: string | null
          data_vencimento: string | null
          id_cliente: string | null
          id_titulo: string
          mes: number
          updated_at: string
          valor: number | null
        }
        Insert: {
          ano: number
          contrato_status?: string | null
          created_at?: string
          data_pagamento?: string | null
          data_vencimento?: string | null
          id_cliente?: string | null
          id_titulo: string
          mes: number
          updated_at?: string
          valor?: number | null
        }
        Update: {
          ano?: number
          contrato_status?: string | null
          created_at?: string
          data_pagamento?: string | null
          data_vencimento?: string | null
          id_cliente?: string | null
          id_titulo?: string
          mes?: number
          updated_at?: string
          valor?: number | null
        }
        Relationships: []
      }
      k2cob_inadimplencia_titulos_cache: {
        Row: {
          ano: number
          mes: number
          payload: Json
          updated_at: string
        }
        Insert: {
          ano: number
          mes: number
          payload: Json
          updated_at?: string
        }
        Update: {
          ano?: number
          mes?: number
          payload?: Json
          updated_at?: string
        }
        Relationships: []
      }
      k2cob_ixc_mes_cache: {
        Row: {
          ano: number
          mes: number
          payload: Json
          updated_at: string
        }
        Insert: {
          ano: number
          mes: number
          payload: Json
          updated_at?: string
        }
        Update: {
          ano?: number
          mes?: number
          payload?: Json
          updated_at?: string
        }
        Relationships: []
      }
      k2cob_messages: {
        Row: {
          body: string | null
          conversation_id: string
          created_at: string
          direction: string
          error_detail: string | null
          id: string
          imported_at: string | null
          imported_from: string | null
          media_type: string | null
          media_url: string | null
          original_created_at: string | null
          sent_by: string | null
          wa_message_id: string | null
          wa_status: string | null
        }
        Insert: {
          body?: string | null
          conversation_id: string
          created_at?: string
          direction: string
          error_detail?: string | null
          id?: string
          imported_at?: string | null
          imported_from?: string | null
          media_type?: string | null
          media_url?: string | null
          original_created_at?: string | null
          sent_by?: string | null
          wa_message_id?: string | null
          wa_status?: string | null
        }
        Update: {
          body?: string | null
          conversation_id?: string
          created_at?: string
          direction?: string
          error_detail?: string | null
          id?: string
          imported_at?: string | null
          imported_from?: string | null
          media_type?: string | null
          media_url?: string | null
          original_created_at?: string | null
          sent_by?: string | null
          wa_message_id?: string | null
          wa_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "k2cob_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "k2cob_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      k2cob_os_classificacao_cache: {
        Row: {
          classificacao: string
          created_at: string
          desc_hash: string | null
          os_id: string
          tipo: string
          updated_at: string
        }
        Insert: {
          classificacao: string
          created_at?: string
          desc_hash?: string | null
          os_id: string
          tipo: string
          updated_at?: string
        }
        Update: {
          classificacao?: string
          created_at?: string
          desc_hash?: string | null
          os_id?: string
          tipo?: string
          updated_at?: string
        }
        Relationships: []
      }
      k2cob_outreach: {
        Row: {
          bucket_key: string
          conversation_id: string | null
          delivered_at: string | null
          dias_atraso_at_send: number | null
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string
          message_id: string | null
          read_at: string | null
          replied_at: string | null
          sent_at: string
          status_label_at_send: string
          template_name: string | null
          wa_message_id: string | null
        }
        Insert: {
          bucket_key: string
          conversation_id?: string | null
          delivered_at?: string | null
          dias_atraso_at_send?: number | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id: string
          message_id?: string | null
          read_at?: string | null
          replied_at?: string | null
          sent_at?: string
          status_label_at_send: string
          template_name?: string | null
          wa_message_id?: string | null
        }
        Update: {
          bucket_key?: string
          conversation_id?: string | null
          delivered_at?: string | null
          dias_atraso_at_send?: number | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string
          message_id?: string | null
          read_at?: string | null
          replied_at?: string | null
          sent_at?: string
          status_label_at_send?: string
          template_name?: string | null
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "k2cob_outreach_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "k2cob_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "k2cob_outreach_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "k2cob_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      k2cob_payment_checks: {
        Row: {
          check_count: number
          checked_at: string
          conversation_id: string
          created_at: string
          updated_at: string
        }
        Insert: {
          check_count?: number
          checked_at?: string
          conversation_id: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          check_count?: number
          checked_at?: string
          conversation_id?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "k2cob_payment_checks_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "k2cob_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      k2cob_projecao_inadimplencia_base: {
        Row: {
          ano: number
          dias_atraso_snapshot: number | null
          ixc_contract_id: string
          mes: number
          snapshot_em: string
        }
        Insert: {
          ano: number
          dias_atraso_snapshot?: number | null
          ixc_contract_id: string
          mes: number
          snapshot_em?: string
        }
        Update: {
          ano?: number
          dias_atraso_snapshot?: number | null
          ixc_contract_id?: string
          mes?: number
          snapshot_em?: string
        }
        Relationships: []
      }
      k2cob_projecao_snapshots: {
        Row: {
          ano: number
          created_at: string
          fonte: string
          id: string
          mes: number
          projetado_cancel: number
          projetado_retido: number
          real_cancel: number
          real_retido: number
          snapshot_date: string
        }
        Insert: {
          ano: number
          created_at?: string
          fonte: string
          id?: string
          mes: number
          projetado_cancel?: number
          projetado_retido?: number
          real_cancel?: number
          real_retido?: number
          snapshot_date: string
        }
        Update: {
          ano?: number
          created_at?: string
          fonte?: string
          id?: string
          mes?: number
          projetado_cancel?: number
          projetado_retido?: number
          real_cancel?: number
          real_retido?: number
          snapshot_date?: string
        }
        Relationships: []
      }
      k2cob_projecoes_mensais: {
        Row: {
          ano: number
          created_at: string
          fonte: string
          id: string
          mes: number
          projetado_cancel: number
          projetado_retido: number
          real_cancel: number
          real_retido: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          ano: number
          created_at?: string
          fonte: string
          id?: string
          mes: number
          projetado_cancel?: number
          projetado_retido?: number
          real_cancel?: number
          real_retido?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ano?: number
          created_at?: string
          fonte?: string
          id?: string
          mes?: number
          projetado_cancel?: number
          projetado_retido?: number
          real_cancel?: number
          real_retido?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      k2cob_resend_queue: {
        Row: {
          attempts: number
          body: string
          conversation_id: string | null
          created_at: string
          error: string | null
          id: string
          original_message_id: string | null
          phone: string
          sent_at: string | null
          status: string
          wa_message_id: string | null
        }
        Insert: {
          attempts?: number
          body: string
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          original_message_id?: string | null
          phone: string
          sent_at?: string | null
          status?: string
          wa_message_id?: string | null
        }
        Update: {
          attempts?: number
          body?: string
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          original_message_id?: string | null
          phone?: string
          sent_at?: string | null
          status?: string
          wa_message_id?: string | null
        }
        Relationships: []
      }
      k2cob_sync_runs: {
        Row: {
          atualizados: number | null
          detalhes: Json | null
          erro: string | null
          finalizado_em: string | null
          id: string
          iniciado_em: string
          inseridos: number | null
          ok: boolean | null
          removidos: number | null
          total_alvos: number | null
        }
        Insert: {
          atualizados?: number | null
          detalhes?: Json | null
          erro?: string | null
          finalizado_em?: string | null
          id?: string
          iniciado_em?: string
          inseridos?: number | null
          ok?: boolean | null
          removidos?: number | null
          total_alvos?: number | null
        }
        Update: {
          atualizados?: number | null
          detalhes?: Json | null
          erro?: string | null
          finalizado_em?: string | null
          id?: string
          iniciado_em?: string
          inseridos?: number | null
          ok?: boolean | null
          removidos?: number | null
          total_alvos?: number | null
        }
        Relationships: []
      }
      k2cob_titulos_historico: {
        Row: {
          created_at: string
          data_baixa: string | null
          data_pagamento: string | null
          data_vencimento: string | null
          dia_vencimento: number | null
          dia_vencimento_grupo: number | null
          dias_atraso: number | null
          filial_id: string | null
          id: number
          ixc_cliente_id: string | null
          ixc_contract_id: string | null
          ixc_titulo_id: string
          pago_em_dia: boolean | null
          raw: Json | null
          status: string | null
          synced_at: string
          updated_at: string
          valor: number | null
        }
        Insert: {
          created_at?: string
          data_baixa?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          dia_vencimento?: number | null
          dia_vencimento_grupo?: number | null
          dias_atraso?: number | null
          filial_id?: string | null
          id?: number
          ixc_cliente_id?: string | null
          ixc_contract_id?: string | null
          ixc_titulo_id: string
          pago_em_dia?: boolean | null
          raw?: Json | null
          status?: string | null
          synced_at?: string
          updated_at?: string
          valor?: number | null
        }
        Update: {
          created_at?: string
          data_baixa?: string | null
          data_pagamento?: string | null
          data_vencimento?: string | null
          dia_vencimento?: number | null
          dia_vencimento_grupo?: number | null
          dias_atraso?: number | null
          filial_id?: string | null
          id?: number
          ixc_cliente_id?: string | null
          ixc_contract_id?: string | null
          ixc_titulo_id?: string
          pago_em_dia?: boolean | null
          raw?: Json | null
          status?: string | null
          synced_at?: string
          updated_at?: string
          valor?: number | null
        }
        Relationships: []
      }
      k2cob_unlock_events: {
        Row: {
          already_used_in_cycle: boolean | null
          client_name: string | null
          comprovante_resumo: string | null
          conversation_id: string | null
          created_at: string
          id: string
          ixc_contrato_id: string
          ixc_response: Json | null
          motivo: string | null
          navigation_confirmed: boolean | null
          phone: string | null
          success: boolean
          unlock_kind: string
        }
        Insert: {
          already_used_in_cycle?: boolean | null
          client_name?: string | null
          comprovante_resumo?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          ixc_contrato_id: string
          ixc_response?: Json | null
          motivo?: string | null
          navigation_confirmed?: boolean | null
          phone?: string | null
          success?: boolean
          unlock_kind: string
        }
        Update: {
          already_used_in_cycle?: boolean | null
          client_name?: string | null
          comprovante_resumo?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          ixc_contrato_id?: string
          ixc_response?: Json | null
          motivo?: string | null
          navigation_confirmed?: boolean | null
          phone?: string | null
          success?: boolean
          unlock_kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "k2cob_unlock_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "k2cob_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      k2talks_personas: {
        Row: {
          active: boolean
          created_at: string
          description: string | null
          id: string
          instructions: string
          model: string
          name: string
          temperature: number
          tone: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          description?: string | null
          id?: string
          instructions: string
          model?: string
          name: string
          temperature?: number
          tone?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string | null
          id?: string
          instructions?: string
          model?: string
          name?: string
          temperature?: number
          tone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      k2talks_queue_agents: {
        Row: {
          active: boolean
          created_at: string
          id: string
          queue_key: string
          role_in_queue: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          queue_key: string
          role_in_queue?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          queue_key?: string
          role_in_queue?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "k2talks_queue_agents_queue_key_fkey"
            columns: ["queue_key"]
            isOneToOne: false
            referencedRelation: "k2talks_queues"
            referencedColumns: ["key"]
          },
        ]
      }
      k2talks_queues: {
        Row: {
          active: boolean
          allowed_roles: string[]
          color: string | null
          conversations_table: string
          created_at: string
          description: string | null
          icon: string | null
          is_default: boolean
          key: string
          messages_table: string
          name: string
          persona_id: string | null
          persona_name: string
          persona_role: string | null
          route_path: string | null
          send_function: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          allowed_roles?: string[]
          color?: string | null
          conversations_table: string
          created_at?: string
          description?: string | null
          icon?: string | null
          is_default?: boolean
          key: string
          messages_table: string
          name: string
          persona_id?: string | null
          persona_name: string
          persona_role?: string | null
          route_path?: string | null
          send_function: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          allowed_roles?: string[]
          color?: string | null
          conversations_table?: string
          created_at?: string
          description?: string | null
          icon?: string | null
          is_default?: boolean
          key?: string
          messages_table?: string
          name?: string
          persona_id?: string | null
          persona_name?: string
          persona_role?: string | null
          route_path?: string | null
          send_function?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "k2talks_queues_persona_id_fkey"
            columns: ["persona_id"]
            isOneToOne: false
            referencedRelation: "k2talks_personas"
            referencedColumns: ["id"]
          },
        ]
      }
      kommo_contacts: {
        Row: {
          created_at: string
          email: string | null
          first_name: string | null
          id: number
          last_name: string | null
          lead_id: number | null
          name: string | null
          phone: string | null
          phone_e164: string | null
          raw: Json
          responsible_user_id: number | null
          sync_at: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          id: number
          last_name?: string | null
          lead_id?: number | null
          name?: string | null
          phone?: string | null
          phone_e164?: string | null
          raw?: Json
          responsible_user_id?: number | null
          sync_at?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          id?: number
          last_name?: string | null
          lead_id?: number | null
          name?: string | null
          phone?: string | null
          phone_e164?: string | null
          raw?: Json
          responsible_user_id?: number | null
          sync_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kommo_contacts_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "kommo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      kommo_leads: {
        Row: {
          closed_at_kommo: string | null
          created_at: string
          created_at_kommo: string | null
          id: number
          is_deleted: boolean
          name: string | null
          pipeline_id: number | null
          price: number | null
          raw: Json
          responsible_user_id: number | null
          source: string | null
          status_id: number | null
          sync_at: string
          tags: string[] | null
          updated_at: string
          updated_at_kommo: string | null
        }
        Insert: {
          closed_at_kommo?: string | null
          created_at?: string
          created_at_kommo?: string | null
          id: number
          is_deleted?: boolean
          name?: string | null
          pipeline_id?: number | null
          price?: number | null
          raw?: Json
          responsible_user_id?: number | null
          source?: string | null
          status_id?: number | null
          sync_at?: string
          tags?: string[] | null
          updated_at?: string
          updated_at_kommo?: string | null
        }
        Update: {
          closed_at_kommo?: string | null
          created_at?: string
          created_at_kommo?: string | null
          id?: number
          is_deleted?: boolean
          name?: string | null
          pipeline_id?: number | null
          price?: number | null
          raw?: Json
          responsible_user_id?: number | null
          source?: string | null
          status_id?: number | null
          sync_at?: string
          tags?: string[] | null
          updated_at?: string
          updated_at_kommo?: string | null
        }
        Relationships: []
      }
      kommo_messages: {
        Row: {
          author_name: string | null
          channel: string | null
          chat_id: string | null
          contact_id: number | null
          content: string | null
          created_at: string
          direction: string | null
          id: string
          lead_id: number | null
          media_url: string | null
          raw: Json
          sent_at: string | null
        }
        Insert: {
          author_name?: string | null
          channel?: string | null
          chat_id?: string | null
          contact_id?: number | null
          content?: string | null
          created_at?: string
          direction?: string | null
          id: string
          lead_id?: number | null
          media_url?: string | null
          raw?: Json
          sent_at?: string | null
        }
        Update: {
          author_name?: string | null
          channel?: string | null
          chat_id?: string | null
          contact_id?: number | null
          content?: string | null
          created_at?: string
          direction?: string | null
          id?: string
          lead_id?: number | null
          media_url?: string | null
          raw?: Json
          sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kommo_messages_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "kommo_contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kommo_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "kommo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      kommo_opportunities: {
        Row: {
          attempts: number
          channel: string | null
          created_at: string
          first_seen_at: string
          handoff_at: string | null
          handoff_owner_id: string | null
          id: string
          intent_score: number
          last_action_at: string | null
          last_customer_msg_at: string | null
          lead_id: number
          next_action_at: string | null
          notes: string | null
          pipeline_id: number | null
          raw: Json
          reason_lost: string | null
          status_elis: string
          status_id: number | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          channel?: string | null
          created_at?: string
          first_seen_at?: string
          handoff_at?: string | null
          handoff_owner_id?: string | null
          id?: string
          intent_score?: number
          last_action_at?: string | null
          last_customer_msg_at?: string | null
          lead_id: number
          next_action_at?: string | null
          notes?: string | null
          pipeline_id?: number | null
          raw?: Json
          reason_lost?: string | null
          status_elis?: string
          status_id?: number | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          channel?: string | null
          created_at?: string
          first_seen_at?: string
          handoff_at?: string | null
          handoff_owner_id?: string | null
          id?: string
          intent_score?: number
          last_action_at?: string | null
          last_customer_msg_at?: string | null
          lead_id?: number
          next_action_at?: string | null
          notes?: string | null
          pipeline_id?: number | null
          raw?: Json
          reason_lost?: string | null
          status_elis?: string
          status_id?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kommo_opportunities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "kommo_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      kommo_sync_runs: {
        Row: {
          error_msg: string | null
          errors: number
          fetched: number
          finished_at: string | null
          id: string
          inserted: number
          job: string
          started_at: string
          status: string
          updated: number
          window_from: string | null
          window_to: string | null
        }
        Insert: {
          error_msg?: string | null
          errors?: number
          fetched?: number
          finished_at?: string | null
          id?: string
          inserted?: number
          job: string
          started_at?: string
          status?: string
          updated?: number
          window_from?: string | null
          window_to?: string | null
        }
        Update: {
          error_msg?: string | null
          errors?: number
          fetched?: number
          finished_at?: string | null
          id?: string
          inserted?: number
          job?: string
          started_at?: string
          status?: string
          updated?: number
          window_from?: string | null
          window_to?: string | null
        }
        Relationships: []
      }
      last_mile_equipamento: {
        Row: {
          atendimentos_90d: number | null
          cancelamento_flag: boolean | null
          cliente_nome: string | null
          cliente_telefone: string | null
          contrato_status: string | null
          contrato_status_internet: string | null
          data_comodato: string | null
          descricao: string | null
          filial_id: string | null
          id: string
          ixc_cliente_id: string | null
          ixc_comodato_id: string
          ixc_contrato_id: string | null
          ixc_produto_id: string | null
          mac: string | null
          metricas_synced_at: string | null
          modelo_id: string | null
          os_abertas_30d: number | null
          os_totais_90d: number | null
          patrimonio: string | null
          serial: string | null
          status_comodato: string | null
          synced_at: string | null
          ultima_os_at: string | null
        }
        Insert: {
          atendimentos_90d?: number | null
          cancelamento_flag?: boolean | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          contrato_status?: string | null
          contrato_status_internet?: string | null
          data_comodato?: string | null
          descricao?: string | null
          filial_id?: string | null
          id?: string
          ixc_cliente_id?: string | null
          ixc_comodato_id: string
          ixc_contrato_id?: string | null
          ixc_produto_id?: string | null
          mac?: string | null
          metricas_synced_at?: string | null
          modelo_id?: string | null
          os_abertas_30d?: number | null
          os_totais_90d?: number | null
          patrimonio?: string | null
          serial?: string | null
          status_comodato?: string | null
          synced_at?: string | null
          ultima_os_at?: string | null
        }
        Update: {
          atendimentos_90d?: number | null
          cancelamento_flag?: boolean | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          contrato_status?: string | null
          contrato_status_internet?: string | null
          data_comodato?: string | null
          descricao?: string | null
          filial_id?: string | null
          id?: string
          ixc_cliente_id?: string | null
          ixc_comodato_id?: string
          ixc_contrato_id?: string | null
          ixc_produto_id?: string | null
          mac?: string | null
          metricas_synced_at?: string | null
          modelo_id?: string | null
          os_abertas_30d?: number | null
          os_totais_90d?: number | null
          patrimonio?: string | null
          serial?: string | null
          status_comodato?: string | null
          synced_at?: string | null
          ultima_os_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "last_mile_equipamento_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "last_mile_equipamento_modelo"
            referencedColumns: ["id"]
          },
        ]
      }
      last_mile_equipamento_modelo: {
        Row: {
          ativo: boolean | null
          categoria: string | null
          created_at: string | null
          descricao: string
          fabricante: string | null
          id: string
          ixc_produto_id: string
          updated_at: string | null
        }
        Insert: {
          ativo?: boolean | null
          categoria?: string | null
          created_at?: string | null
          descricao: string
          fabricante?: string | null
          id?: string
          ixc_produto_id: string
          updated_at?: string | null
        }
        Update: {
          ativo?: boolean | null
          categoria?: string | null
          created_at?: string | null
          descricao?: string
          fabricante?: string | null
          id?: string
          ixc_produto_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      last_mile_sync_runs: {
        Row: {
          atualizados: number | null
          erros: number | null
          finished_at: string | null
          id: string
          mensagem: string | null
          novos: number | null
          processados: number | null
          started_at: string | null
          status: string | null
          tipo: string
        }
        Insert: {
          atualizados?: number | null
          erros?: number | null
          finished_at?: string | null
          id?: string
          mensagem?: string | null
          novos?: number | null
          processados?: number | null
          started_at?: string | null
          status?: string | null
          tipo: string
        }
        Update: {
          atualizados?: number | null
          erros?: number | null
          finished_at?: string | null
          id?: string
          mensagem?: string | null
          novos?: number | null
          processados?: number | null
          started_at?: string | null
          status?: string | null
          tipo?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          cdn_disney: boolean | null
          cdn_globoplay: boolean | null
          cdn_netflix: boolean | null
          cdn_youtube: boolean | null
          cep: string
          city: string | null
          created_at: string
          download: number | null
          gaming_servers: Json | null
          has_ipv6: boolean | null
          hops: number | null
          id: string
          ip_owner: string | null
          ipv4: string | null
          jitter: number | null
          name: string
          packet_loss: number | null
          ping: number | null
          plan: string | null
          price: string | null
          provider: string
          region: string | null
          upload: number | null
          whatsapp: string
        }
        Insert: {
          cdn_disney?: boolean | null
          cdn_globoplay?: boolean | null
          cdn_netflix?: boolean | null
          cdn_youtube?: boolean | null
          cep: string
          city?: string | null
          created_at?: string
          download?: number | null
          gaming_servers?: Json | null
          has_ipv6?: boolean | null
          hops?: number | null
          id?: string
          ip_owner?: string | null
          ipv4?: string | null
          jitter?: number | null
          name: string
          packet_loss?: number | null
          ping?: number | null
          plan?: string | null
          price?: string | null
          provider: string
          region?: string | null
          upload?: number | null
          whatsapp: string
        }
        Update: {
          cdn_disney?: boolean | null
          cdn_globoplay?: boolean | null
          cdn_netflix?: boolean | null
          cdn_youtube?: boolean | null
          cep?: string
          city?: string | null
          created_at?: string
          download?: number | null
          gaming_servers?: Json | null
          has_ipv6?: boolean | null
          hops?: number | null
          id?: string
          ip_owner?: string | null
          ipv4?: string | null
          jitter?: number | null
          name?: string
          packet_loss?: number | null
          ping?: number | null
          plan?: string | null
          price?: string | null
          provider?: string
          region?: string | null
          upload?: number | null
          whatsapp?: string
        }
        Relationships: []
      }
      lembrete_sorte_ultima_chamada_outreach: {
        Row: {
          alvo_id: string
          conversation_id: string | null
          created_at: string
          data_vencimento: string | null
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          phone: string
          template_name: string
          wa_error: string | null
          wa_message_id: string | null
          wa_status: string
        }
        Insert: {
          alvo_id: string
          conversation_id?: string | null
          created_at?: string
          data_vencimento?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone: string
          template_name: string
          wa_error?: string | null
          wa_message_id?: string | null
          wa_status?: string
        }
        Update: {
          alvo_id?: string
          conversation_id?: string | null
          created_at?: string
          data_vencimento?: string | null
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone?: string
          template_name?: string
          wa_error?: string | null
          wa_message_id?: string | null
          wa_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "lembrete_sorte_ultima_chamada_outreach_alvo_id_fkey"
            columns: ["alvo_id"]
            isOneToOne: true
            referencedRelation: "lembrete_vencimento_alvo"
            referencedColumns: ["id"]
          },
        ]
      }
      lembrete_vencimento_alvo: {
        Row: {
          client_name: string | null
          conversation_id: string | null
          created_at: string
          data_disparo: string | null
          data_vencimento: string
          dispatch_reason: string | null
          dispatch_status: string
          dispatched_at: string | null
          encerrado_bot: boolean
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string
          ixc_titulo_id: string | null
          motivo_encerramento: string | null
          phone: string | null
          pix_cached_at: string | null
          pix_emv: string | null
          pix_pago_confirmed_at: string | null
          updated_at: string
          valor: number | null
          wa_message_id: string | null
        }
        Insert: {
          client_name?: string | null
          conversation_id?: string | null
          created_at?: string
          data_disparo?: string | null
          data_vencimento: string
          dispatch_reason?: string | null
          dispatch_status?: string
          dispatched_at?: string | null
          encerrado_bot?: boolean
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id: string
          ixc_titulo_id?: string | null
          motivo_encerramento?: string | null
          phone?: string | null
          pix_cached_at?: string | null
          pix_emv?: string | null
          pix_pago_confirmed_at?: string | null
          updated_at?: string
          valor?: number | null
          wa_message_id?: string | null
        }
        Update: {
          client_name?: string | null
          conversation_id?: string | null
          created_at?: string
          data_disparo?: string | null
          data_vencimento?: string
          dispatch_reason?: string | null
          dispatch_status?: string
          dispatched_at?: string | null
          encerrado_bot?: boolean
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string
          ixc_titulo_id?: string | null
          motivo_encerramento?: string | null
          phone?: string | null
          pix_cached_at?: string | null
          pix_emv?: string | null
          pix_pago_confirmed_at?: string | null
          updated_at?: string
          valor?: number | null
          wa_message_id?: string | null
        }
        Relationships: []
      }
      lembrete_vencimento_outreach: {
        Row: {
          alvo_id: string | null
          conversation_id: string | null
          created_at: string
          id: string
          ixc_client_id: string | null
          ixc_contract_id: string | null
          phone: string | null
          template_name: string | null
          wa_error: string | null
          wa_message_id: string | null
          wa_status: string | null
        }
        Insert: {
          alvo_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone?: string | null
          template_name?: string | null
          wa_error?: string | null
          wa_message_id?: string | null
          wa_status?: string | null
        }
        Update: {
          alvo_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          phone?: string | null
          template_name?: string | null
          wa_error?: string | null
          wa_message_id?: string | null
          wa_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lembrete_vencimento_outreach_alvo_id_fkey"
            columns: ["alvo_id"]
            isOneToOne: true
            referencedRelation: "lembrete_vencimento_alvo"
            referencedColumns: ["id"]
          },
        ]
      }
      liquidez_goals: {
        Row: {
          created_at: string
          created_by: string | null
          goal_value: number
          id: string
          month: number
          updated_at: string
          year: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          goal_value?: number
          id?: string
          month: number
          updated_at?: string
          year: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          goal_value?: number
          id?: string
          month?: number
          updated_at?: string
          year?: number
        }
        Relationships: []
      }
      nap_faixa_numeracao: {
        Row: {
          bairro: string | null
          criado_em: string | null
          numero_fim: number
          numero_ini: number
          origem: string | null
          osm_id: number | null
          osm_tentado_em: string | null
          prefixo_nap: string
          rua: string
        }
        Insert: {
          bairro?: string | null
          criado_em?: string | null
          numero_fim: number
          numero_ini: number
          origem?: string | null
          osm_id?: number | null
          osm_tentado_em?: string | null
          prefixo_nap: string
          rua: string
        }
        Update: {
          bairro?: string | null
          criado_em?: string | null
          numero_fim?: number
          numero_ini?: number
          origem?: string | null
          osm_id?: number | null
          osm_tentado_em?: string | null
          prefixo_nap?: string
          rua?: string
        }
        Relationships: []
      }
      nap_geocode: {
        Row: {
          endereco_usado: string | null
          fonte: string | null
          geocodificado_em: string
          latitude: number | null
          longitude: number | null
          prefixo_nap: string
        }
        Insert: {
          endereco_usado?: string | null
          fonte?: string | null
          geocodificado_em?: string
          latitude?: number | null
          longitude?: number | null
          prefixo_nap: string
        }
        Update: {
          endereco_usado?: string | null
          fonte?: string | null
          geocodificado_em?: string
          latitude?: number | null
          longitude?: number | null
          prefixo_nap?: string
        }
        Relationships: []
      }
      nap_kmz: {
        Row: {
          criado_em: string
          id: number
          lat: number
          lng: number
          nome_exibido: string
          nome_kmz: string
          prefixo: string
          prefixo_nap: string | null
          raw_coords: string | null
          tipo: string
        }
        Insert: {
          criado_em?: string
          id?: number
          lat: number
          lng: number
          nome_exibido: string
          nome_kmz: string
          prefixo: string
          prefixo_nap?: string | null
          raw_coords?: string | null
          tipo: string
        }
        Update: {
          criado_em?: string
          id?: number
          lat?: number
          lng?: number
          nome_exibido?: string
          nome_kmz?: string
          prefixo?: string
          prefixo_nap?: string | null
          raw_coords?: string | null
          tipo?: string
        }
        Relationships: []
      }
      nap_monitor_alarms: {
        Row: {
          ativos_total: number
          detalhes: Json | null
          id: string
          ocorreu_em: string
          prefixo_nap: string
          resolvido_em: string | null
          whatsapp_enviado: boolean
        }
        Insert: {
          ativos_total: number
          detalhes?: Json | null
          id?: string
          ocorreu_em?: string
          prefixo_nap: string
          resolvido_em?: string | null
          whatsapp_enviado?: boolean
        }
        Update: {
          ativos_total?: number
          detalhes?: Json | null
          id?: string
          ocorreu_em?: string
          prefixo_nap?: string
          resolvido_em?: string | null
          whatsapp_enviado?: boolean
        }
        Relationships: []
      }
      nap_monitor_state: {
        Row: {
          alarm_started_at: string | null
          in_alarm: boolean
          last_ativos: number
          last_check_at: string
          last_offline: number
          last_online: number
          prefixo_nap: string
        }
        Insert: {
          alarm_started_at?: string | null
          in_alarm?: boolean
          last_ativos?: number
          last_check_at?: string
          last_offline?: number
          last_online?: number
          prefixo_nap: string
        }
        Update: {
          alarm_started_at?: string | null
          in_alarm?: boolean
          last_ativos?: number
          last_check_at?: string
          last_offline?: number
          last_online?: number
          prefixo_nap?: string
        }
        Relationships: []
      }
      naps: {
        Row: {
          atualizado_em: string
          bairro_base: string | null
          descricao: string | null
          lat: number | null
          lng: number | null
          logradouro_base: string | null
          logradouros: string[] | null
          nome_exibido: string | null
          num_max: number | null
          num_min: number | null
          prefixo_nap: string
          qtd_logradouros: number | null
          tipo_nap: string | null
          total_clientes: number | null
        }
        Insert: {
          atualizado_em?: string
          bairro_base?: string | null
          descricao?: string | null
          lat?: number | null
          lng?: number | null
          logradouro_base?: string | null
          logradouros?: string[] | null
          nome_exibido?: string | null
          num_max?: number | null
          num_min?: number | null
          prefixo_nap: string
          qtd_logradouros?: number | null
          tipo_nap?: string | null
          total_clientes?: number | null
        }
        Update: {
          atualizado_em?: string
          bairro_base?: string | null
          descricao?: string | null
          lat?: number | null
          lng?: number | null
          logradouro_base?: string | null
          logradouros?: string[] | null
          nome_exibido?: string | null
          num_max?: number | null
          num_min?: number | null
          prefixo_nap?: string
          qtd_logradouros?: number | null
          tipo_nap?: string | null
          total_clientes?: number | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          department: string | null
          email: string | null
          extra_permissions: string[]
          extra_sidebar_items: string[]
          id: string
          is_leader: boolean
          ixc_funcionario_id: string | null
          must_change_password: boolean
          name: string | null
          role: Database["public"]["Enums"]["app_role"]
          team_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          department?: string | null
          email?: string | null
          extra_permissions?: string[]
          extra_sidebar_items?: string[]
          id?: string
          is_leader?: boolean
          ixc_funcionario_id?: string | null
          must_change_password?: boolean
          name?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          team_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          department?: string | null
          email?: string | null
          extra_permissions?: string[]
          extra_sidebar_items?: string[]
          id?: string
          is_leader?: boolean
          ixc_funcionario_id?: string | null
          must_change_password?: boolean
          name?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          team_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      renovacao_outreach: {
        Row: {
          attempt: number
          button_clicked:
            | Database["public"]["Enums"]["renovacao_outreach_button"]
            | null
          created_at: string
          failure_category:
            | Database["public"]["Enums"]["renovacao_outreach_failure_category"]
            | null
          failure_reason: string | null
          id: string
          ixc_cliente_id: string | null
          ixc_contrato_id: string | null
          meta_message_id: string | null
          metadata: Json | null
          persona: string
          phone: string | null
          renovacao_id: string | null
          replied_at: string | null
          sent_at: string
          status: Database["public"]["Enums"]["renovacao_outreach_status"]
          template_name: string | null
          triggered_by: string | null
          updated_at: string
        }
        Insert: {
          attempt?: number
          button_clicked?:
            | Database["public"]["Enums"]["renovacao_outreach_button"]
            | null
          created_at?: string
          failure_category?:
            | Database["public"]["Enums"]["renovacao_outreach_failure_category"]
            | null
          failure_reason?: string | null
          id?: string
          ixc_cliente_id?: string | null
          ixc_contrato_id?: string | null
          meta_message_id?: string | null
          metadata?: Json | null
          persona?: string
          phone?: string | null
          renovacao_id?: string | null
          replied_at?: string | null
          sent_at?: string
          status?: Database["public"]["Enums"]["renovacao_outreach_status"]
          template_name?: string | null
          triggered_by?: string | null
          updated_at?: string
        }
        Update: {
          attempt?: number
          button_clicked?:
            | Database["public"]["Enums"]["renovacao_outreach_button"]
            | null
          created_at?: string
          failure_category?:
            | Database["public"]["Enums"]["renovacao_outreach_failure_category"]
            | null
          failure_reason?: string | null
          id?: string
          ixc_cliente_id?: string | null
          ixc_contrato_id?: string | null
          meta_message_id?: string | null
          metadata?: Json | null
          persona?: string
          phone?: string | null
          renovacao_id?: string | null
          replied_at?: string | null
          sent_at?: string
          status?: Database["public"]["Enums"]["renovacao_outreach_status"]
          template_name?: string | null
          triggered_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "renovacao_outreach_renovacao_id_fkey"
            columns: ["renovacao_id"]
            isOneToOne: false
            referencedRelation: "contratos_renovacao"
            referencedColumns: ["id"]
          },
        ]
      }
      retencao_final_alvo: {
        Row: {
          assigned_to: string | null
          campaign_id: string | null
          city: string | null
          client_name: string
          conversation_id: string | null
          cpf_cnpj: string | null
          created_at: string
          data_ativacao: string | null
          enrichment_error: string | null
          fallback_phones: string[] | null
          handoff_briefing: string | null
          handoff_sent_at: string | null
          id: string
          import_batch_id: string | null
          imported_by: string | null
          ixc_client_id: string | null
          ixc_contract_id: string | null
          last_message_at: string | null
          motivo_categoria: string
          motivo_raw: string | null
          outcome: string | null
          outcome_note: string | null
          phone: string | null
          plano: string | null
          plano_valor: number | null
          responded_at: string | null
          scheduled_send_at: string | null
          sent_at: string | null
          status: string
          tenure_days: number | null
          total_tentativas: number
          updated_at: string
          valor_em_aberto: number | null
        }
        Insert: {
          assigned_to?: string | null
          campaign_id?: string | null
          city?: string | null
          client_name: string
          conversation_id?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          data_ativacao?: string | null
          enrichment_error?: string | null
          fallback_phones?: string[] | null
          handoff_briefing?: string | null
          handoff_sent_at?: string | null
          id?: string
          import_batch_id?: string | null
          imported_by?: string | null
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_message_at?: string | null
          motivo_categoria?: string
          motivo_raw?: string | null
          outcome?: string | null
          outcome_note?: string | null
          phone?: string | null
          plano?: string | null
          plano_valor?: number | null
          responded_at?: string | null
          scheduled_send_at?: string | null
          sent_at?: string | null
          status?: string
          tenure_days?: number | null
          total_tentativas?: number
          updated_at?: string
          valor_em_aberto?: number | null
        }
        Update: {
          assigned_to?: string | null
          campaign_id?: string | null
          city?: string | null
          client_name?: string
          conversation_id?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          data_ativacao?: string | null
          enrichment_error?: string | null
          fallback_phones?: string[] | null
          handoff_briefing?: string | null
          handoff_sent_at?: string | null
          id?: string
          import_batch_id?: string | null
          imported_by?: string | null
          ixc_client_id?: string | null
          ixc_contract_id?: string | null
          last_message_at?: string | null
          motivo_categoria?: string
          motivo_raw?: string | null
          outcome?: string | null
          outcome_note?: string | null
          phone?: string | null
          plano?: string | null
          plano_valor?: number | null
          responded_at?: string | null
          scheduled_send_at?: string | null
          sent_at?: string | null
          status?: string
          tenure_days?: number | null
          total_tentativas?: number
          updated_at?: string
          valor_em_aberto?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "retencao_final_alvo_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "retencao_final_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      retencao_final_campaigns: {
        Row: {
          aberta_em: string
          aberta_por: string | null
          created_at: string
          encerrada_em: string | null
          encerrada_por: string | null
          id: string
          nome: string
          observacoes: string | null
          stats: Json
          updated_at: string
        }
        Insert: {
          aberta_em?: string
          aberta_por?: string | null
          created_at?: string
          encerrada_em?: string | null
          encerrada_por?: string | null
          id?: string
          nome: string
          observacoes?: string | null
          stats?: Json
          updated_at?: string
        }
        Update: {
          aberta_em?: string
          aberta_por?: string | null
          created_at?: string
          encerrada_em?: string | null
          encerrada_por?: string | null
          id?: string
          nome?: string
          observacoes?: string | null
          stats?: Json
          updated_at?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          created_at: string
          dashboard_cards: string[]
          hidden_tabs: Json
          id: string
          role: Database["public"]["Enums"]["app_role"]
          sidebar_items: string[]
          updated_at: string
        }
        Insert: {
          created_at?: string
          dashboard_cards?: string[]
          hidden_tabs?: Json
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          sidebar_items?: string[]
          updated_at?: string
        }
        Update: {
          created_at?: string
          dashboard_cards?: string[]
          hidden_tabs?: Json
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          sidebar_items?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      rua_osm: {
        Row: {
          bairro: string | null
          coords: Json
          criado_em: string
          nome: string
          nome_norm: string
          osm_id: number
        }
        Insert: {
          bairro?: string | null
          coords: Json
          criado_em?: string
          nome: string
          nome_norm: string
          osm_id: number
        }
        Update: {
          bairro?: string | null
          coords?: Json
          criado_em?: string
          nome?: string
          nome_norm?: string
          osm_id?: number
        }
        Relationships: []
      }
      sales_goals: {
        Row: {
          created_at: string
          created_by: string | null
          goal_value: number
          id: string
          month: number
          seller_id: string | null
          updated_at: string
          year: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          goal_value?: number
          id?: string
          month: number
          seller_id?: string | null
          updated_at?: string
          year: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          goal_value?: number
          id?: string
          month?: number
          seller_id?: string | null
          updated_at?: string
          year?: number
        }
        Relationships: []
      }
      security_events: {
        Row: {
          created_at: string
          details: Json | null
          device_type: string | null
          event_type: string
          id: string
          page_url: string | null
          severity: string
          user_agent: string | null
          user_email: string | null
          user_id: string
          user_name: string | null
        }
        Insert: {
          created_at?: string
          details?: Json | null
          device_type?: string | null
          event_type: string
          id?: string
          page_url?: string | null
          severity?: string
          user_agent?: string | null
          user_email?: string | null
          user_id: string
          user_name?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          device_type?: string | null
          event_type?: string
          id?: string
          page_url?: string | null
          severity?: string
          user_agent?: string | null
          user_email?: string | null
          user_id?: string
          user_name?: string | null
        }
        Relationships: []
      }
      sync_control: {
        Row: {
          atualizado_em: string
          criado_em: string
          id: string
          proxima_pagina_full: number
          total_registros_ultimo_sync: number | null
          ultimo_sync_full: string | null
          ultimo_sync_incremental: string | null
        }
        Insert: {
          atualizado_em?: string
          criado_em?: string
          id: string
          proxima_pagina_full?: number
          total_registros_ultimo_sync?: number | null
          ultimo_sync_full?: string | null
          ultimo_sync_incremental?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          proxima_pagina_full?: number
          total_registros_ultimo_sync?: number | null
          ultimo_sync_full?: string | null
          ultimo_sync_incremental?: string | null
        }
        Relationships: []
      }
      teams: {
        Row: {
          created_at: string
          department: string | null
          description: string | null
          id: string
          leader_id: string | null
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          department?: string | null
          description?: string | null
          id?: string
          leader_id?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          department?: string | null
          description?: string | null
          id?: string
          leader_id?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      torre_performance_diaria: {
        Row: {
          aderencia_rota_pct: number | null
          almoco_minutos: number | null
          created_at: string
          dia: string
          horas_ignicao: number | null
          id: string
          km_rodado: number | null
          nome_tecnico: string | null
          ociosidade_minutos: number | null
          os_concluidas: number | null
          paradas_qtd: number | null
          tempo_medio_os_min: number | null
          updated_at: string
          user_id: string | null
          vehicle_id: string
        }
        Insert: {
          aderencia_rota_pct?: number | null
          almoco_minutos?: number | null
          created_at?: string
          dia: string
          horas_ignicao?: number | null
          id?: string
          km_rodado?: number | null
          nome_tecnico?: string | null
          ociosidade_minutos?: number | null
          os_concluidas?: number | null
          paradas_qtd?: number | null
          tempo_medio_os_min?: number | null
          updated_at?: string
          user_id?: string | null
          vehicle_id: string
        }
        Update: {
          aderencia_rota_pct?: number | null
          almoco_minutos?: number | null
          created_at?: string
          dia?: string
          horas_ignicao?: number | null
          id?: string
          km_rodado?: number | null
          nome_tecnico?: string | null
          ociosidade_minutos?: number | null
          os_concluidas?: number | null
          paradas_qtd?: number | null
          tempo_medio_os_min?: number | null
          updated_at?: string
          user_id?: string | null
          vehicle_id?: string
        }
        Relationships: []
      }
      torre_sync_runs: {
        Row: {
          error: string | null
          eventos_inseridos: number | null
          eventos_lidos: number | null
          finished_at: string | null
          id: string
          meta: Json | null
          source: string
          started_at: string
          status: string
          veiculos_atualizados: number | null
        }
        Insert: {
          error?: string | null
          eventos_inseridos?: number | null
          eventos_lidos?: number | null
          finished_at?: string | null
          id?: string
          meta?: Json | null
          source?: string
          started_at?: string
          status?: string
          veiculos_atualizados?: number | null
        }
        Update: {
          error?: string | null
          eventos_inseridos?: number | null
          eventos_lidos?: number | null
          finished_at?: string | null
          id?: string
          meta?: Json | null
          source?: string
          started_at?: string
          status?: string
          veiculos_atualizados?: number | null
        }
        Relationships: []
      }
      torre_telemetria_eventos: {
        Row: {
          created_at: string
          endereco: string | null
          event_type: string | null
          id: number
          ignition: boolean | null
          lat: number | null
          lng: number | null
          odometer_km: number | null
          raw: Json | null
          speed_kmh: number | null
          ts: string
          vehicle_id: string
        }
        Insert: {
          created_at?: string
          endereco?: string | null
          event_type?: string | null
          id?: number
          ignition?: boolean | null
          lat?: number | null
          lng?: number | null
          odometer_km?: number | null
          raw?: Json | null
          speed_kmh?: number | null
          ts: string
          vehicle_id: string
        }
        Update: {
          created_at?: string
          endereco?: string | null
          event_type?: string | null
          id?: number
          ignition?: boolean | null
          lat?: number | null
          lng?: number | null
          odometer_km?: number | null
          raw?: Json | null
          speed_kmh?: number | null
          ts?: string
          vehicle_id?: string
        }
        Relationships: []
      }
      torre_veiculos_mapeamento: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          ixc_funcionario_id: string | null
          nome_tecnico: string
          observacoes: string | null
          placa: string | null
          updated_at: string
          user_id: string | null
          vehicle_id: string
        }
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          ixc_funcionario_id?: string | null
          nome_tecnico: string
          observacoes?: string | null
          placa?: string | null
          updated_at?: string
          user_id?: string | null
          vehicle_id: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          ixc_funcionario_id?: string | null
          nome_tecnico?: string
          observacoes?: string | null
          placa?: string | null
          updated_at?: string
          user_id?: string | null
          vehicle_id?: string
        }
        Relationships: []
      }
      user_messages: {
        Row: {
          created_at: string
          email: string | null
          id: string
          lead_id: string | null
          message: string
          name: string
          phone: string | null
          subject: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          lead_id?: string | null
          message: string
          name: string
          phone?: string | null
          subject: string
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          lead_id?: string | null
          message?: string
          name?: string
          phone?: string | null
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_ai_config: {
        Row: {
          churn_model: string | null
          elis_base_prompt: string
          enabled: boolean
          handoff_keywords: string[] | null
          humanization_guide: string
          id: string
          max_messages_per_conversation: number
          max_response_chars: number
          model: string
          rag_threshold: number
          rag_top_k: number
          system_prompt: string
          temperature: number
          tts_ambient_enabled: boolean
          tts_ambient_url: string | null
          tts_ambient_volume: number
          tts_enabled: boolean
          tts_max_chars: number
          tts_model_id: string
          tts_provider: string
          tts_similarity_boost: number
          tts_speed: number
          tts_stability: number
          tts_style: number
          tts_trigger: string
          tts_use_speaker_boost: boolean
          tts_voice_id: string
          tts_voice_name: string
          updated_at: string
        }
        Insert: {
          churn_model?: string | null
          elis_base_prompt?: string
          enabled?: boolean
          handoff_keywords?: string[] | null
          humanization_guide?: string
          id?: string
          max_messages_per_conversation?: number
          max_response_chars?: number
          model?: string
          rag_threshold?: number
          rag_top_k?: number
          system_prompt: string
          temperature?: number
          tts_ambient_enabled?: boolean
          tts_ambient_url?: string | null
          tts_ambient_volume?: number
          tts_enabled?: boolean
          tts_max_chars?: number
          tts_model_id?: string
          tts_provider?: string
          tts_similarity_boost?: number
          tts_speed?: number
          tts_stability?: number
          tts_style?: number
          tts_trigger?: string
          tts_use_speaker_boost?: boolean
          tts_voice_id?: string
          tts_voice_name?: string
          updated_at?: string
        }
        Update: {
          churn_model?: string | null
          elis_base_prompt?: string
          enabled?: boolean
          handoff_keywords?: string[] | null
          humanization_guide?: string
          id?: string
          max_messages_per_conversation?: number
          max_response_chars?: number
          model?: string
          rag_threshold?: number
          rag_top_k?: number
          system_prompt?: string
          temperature?: number
          tts_ambient_enabled?: boolean
          tts_ambient_url?: string | null
          tts_ambient_volume?: number
          tts_enabled?: boolean
          tts_max_chars?: number
          tts_model_id?: string
          tts_provider?: string
          tts_similarity_boost?: number
          tts_speed?: number
          tts_stability?: number
          tts_style?: number
          tts_trigger?: string
          tts_use_speaker_boost?: boolean
          tts_voice_id?: string
          tts_voice_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      whatsapp_conversations: {
        Row: {
          assigned_at: string | null
          assigned_to: string | null
          closed_at: string | null
          closed_by: string | null
          closing_note: string | null
          created_at: string
          elis_closed_silent_at: string | null
          elis_nudge_count: number
          elis_nudge_sent_at: string | null
          human_handoff: boolean
          id: string
          interest_score: number | null
          last_message_at: string
          lead_id: string | null
          outcome: string | null
          phone: string
          queue_key: string | null
          status: string
          summary: string | null
          updated_at: string
        }
        Insert: {
          assigned_at?: string | null
          assigned_to?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          elis_closed_silent_at?: string | null
          elis_nudge_count?: number
          elis_nudge_sent_at?: string | null
          human_handoff?: boolean
          id?: string
          interest_score?: number | null
          last_message_at?: string
          lead_id?: string | null
          outcome?: string | null
          phone: string
          queue_key?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
        }
        Update: {
          assigned_at?: string | null
          assigned_to?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          elis_closed_silent_at?: string | null
          elis_nudge_count?: number
          elis_nudge_sent_at?: string | null
          human_handoff?: boolean
          id?: string
          interest_score?: number | null
          last_message_at?: string
          lead_id?: string | null
          outcome?: string | null
          phone?: string
          queue_key?: string | null
          status?: string
          summary?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_conversations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_knowledge_base: {
        Row: {
          active: boolean
          category: string | null
          content: string
          created_at: string
          embedding: string | null
          id: string
          metadata: Json | null
          source: string
          title: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          category?: string | null
          content: string
          created_at?: string
          embedding?: string | null
          id?: string
          metadata?: Json | null
          source?: string
          title?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          category?: string | null
          content?: string
          created_at?: string
          embedding?: string | null
          id?: string
          metadata?: Json | null
          source?: string
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      whatsapp_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          delivered_at: string | null
          error_detail: string | null
          failed_at: string | null
          id: string
          metadata: Json | null
          read_at: string | null
          role: string
          status: string | null
          wa_message_id: string | null
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          delivered_at?: string | null
          error_detail?: string | null
          failed_at?: string | null
          id?: string
          metadata?: Json | null
          read_at?: string | null
          role: string
          status?: string | null
          wa_message_id?: string | null
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          delivered_at?: string | null
          error_detail?: string | null
          failed_at?: string | null
          id?: string
          metadata?: Json | null
          read_at?: string | null
          role?: string
          status?: string | null
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_outreach: {
        Row: {
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          lead_id: string | null
          message: string
          mode: string
          phone: string
          sent_at: string | null
          status: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          lead_id?: string | null
          message: string
          mode?: string
          phone: string
          sent_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          lead_id?: string | null
          message?: string
          mode?: string
          phone?: string
          sent_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_outreach_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_pending_followups: {
        Row: {
          conversation_id: string
          created_at: string
          error: string | null
          id: string
          kind: string
          metadata: Json
          phone: string
          processed_at: string | null
          received_at: string
          scheduled_for: string
          status: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          metadata?: Json
          phone: string
          processed_at?: string | null
          received_at?: string
          scheduled_for: string
          status?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          metadata?: Json
          phone?: string
          processed_at?: string | null
          received_at?: string
          scheduled_for?: string
          status?: string
        }
        Relationships: []
      }
      whatsapp_settings: {
        Row: {
          auto_send_enabled: boolean
          cooldown_days: number
          default_outreach_template: string | null
          id: string
          message_template: string
          outreach_enabled: boolean
          outreach_template_default: string
          outreach_template_speedtest: string
          score_threshold: number
          template_language: string
          updated_at: string
          winback_template: string
        }
        Insert: {
          auto_send_enabled?: boolean
          cooldown_days?: number
          default_outreach_template?: string | null
          id?: string
          message_template?: string
          outreach_enabled?: boolean
          outreach_template_default?: string
          outreach_template_speedtest?: string
          score_threshold?: number
          template_language?: string
          updated_at?: string
          winback_template?: string
        }
        Update: {
          auto_send_enabled?: boolean
          cooldown_days?: number
          default_outreach_template?: string | null
          id?: string
          message_template?: string
          outreach_enabled?: boolean
          outreach_template_default?: string
          outreach_template_speedtest?: string
          score_threshold?: number
          template_language?: string
          updated_at?: string
          winback_template?: string
        }
        Relationships: []
      }
    }
    Views: {
      atlas_metrics_by_horario: {
        Row: {
          clientes: number | null
          computed_at: string | null
          disparos: number | null
          entregues: number | null
          horario: number | null
          qualificados: number | null
          respondidos: number | null
        }
        Relationships: []
      }
      atlas_metrics_by_template: {
        Row: {
          clientes: number | null
          computed_at: string | null
          disparos: number | null
          entregues: number | null
          qualificados: number | null
          respondidos: number | null
          template: string | null
        }
        Relationships: []
      }
      atlas_metrics_by_tentativa: {
        Row: {
          clientes: number | null
          computed_at: string | null
          disparos: number | null
          entregues: number | null
          qualificados: number | null
          respondidos: number | null
          tentativa_numero: number | null
        }
        Relationships: []
      }
      elis_learnings_v: {
        Row: {
          melhor_template: string | null
          melhor_template_envios: number | null
          melhor_template_vendas: number | null
          motivo_principal_perda: string | null
          motivos_top: Json | null
          tempo_medio_handoff_s: number | null
          total_amarelo: number | null
          total_avaliadas: number | null
          total_em_aberto: number | null
          total_handoff: number | null
          total_perdas: number | null
          total_vendas: number | null
          total_verde: number | null
          total_vermelho: number | null
          vendas_pos_handoff: number | null
        }
        Relationships: []
      }
      nap_commercial: {
        Row: {
          bairro: string | null
          cancelados_prox_12m: number | null
          capacidade: number | null
          lat: number | null
          livres: number | null
          lng: number | null
          nome_exibido: string | null
          ocupacao_pct: number | null
          ocupados: number | null
          prefixo_nap: string | null
          updated_at: string | null
        }
        Relationships: []
      }
      nap_coords: {
        Row: {
          clientes_geo: number | null
          lat: number | null
          lng: number | null
          prefixo_nap: string | null
        }
        Insert: {
          clientes_geo?: never
          lat?: number | null
          lng?: number | null
          prefixo_nap?: string | null
        }
        Update: {
          clientes_geo?: never
          lat?: number | null
          lng?: number | null
          prefixo_nap?: string | null
        }
        Relationships: []
      }
      nap_ocupacao: {
        Row: {
          cancelados_ultimo_ano: number | null
          capacidade: number | null
          id: string | null
          numero_caixa: number | null
          numero_nap: string | null
          ocupacao_pct: number | null
          total_ativos: number | null
        }
        Relationships: []
      }
      nap_resumo: {
        Row: {
          bairros: string[] | null
          ocupacao_pct: number | null
          prefixo_nap: string | null
          qtd_ruas: number | null
          status_cor: string | null
          total_clientes_nap: number | null
        }
        Relationships: []
      }
      nap_ruas: {
        Row: {
          bairro: string | null
          capacidade: number | null
          ocupacao_pct: number | null
          prefixo_nap: string | null
          qtd_clientes_na_rua: number | null
          rua: string | null
          status_cor: string | null
          total_clientes_nap: number | null
        }
        Relationships: []
      }
      profiles_public: {
        Row: {
          avatar_url: string | null
          department: string | null
          is_leader: boolean | null
          name: string | null
          role: Database["public"]["Enums"]["app_role"] | null
          team_id: string | null
          user_id: string | null
        }
        Insert: {
          avatar_url?: string | null
          department?: string | null
          is_leader?: boolean | null
          name?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
          team_id?: string | null
          user_id?: string | null
        }
        Update: {
          avatar_url?: string | null
          department?: string | null
          is_leader?: boolean | null
          name?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
          team_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin_dispatch_ops_overview: { Args: never; Returns: Json }
      admin_list_cron_jobs: {
        Args: never
        Returns: {
          active: boolean
          command: string
          jobname: string
          schedule: string
        }[]
      }
      admin_list_cron_runs: {
        Args: { _jobname: string; _limit?: number }
        Returns: {
          end_time: string
          return_message: string
          runid: number
          start_time: string
          status: string
        }[]
      }
      admin_spam_overlap_today: {
        Args: never
        Returns: {
          campanhas: string[]
          phone: string
          total: number
        }[]
      }
      apply_nap_kmz_to_naps: {
        Args: never
        Returns: {
          naps_atualizadas: number
          naps_inseridas: number
        }[]
      }
      atlas_intelligence_refresh_views: { Args: never; Returns: undefined }
      atlas_recommendation_history_stats: {
        Args: { p_tenant?: string }
        Returns: Json
      }
      atualizar_descricoes_naps: {
        Args: never
        Returns: {
          out_descricao: string
          out_prefixo_nap: string
        }[]
      }
      atualizar_descricoes_naps_if_stale: {
        Args: never
        Returns: {
          executed: boolean
          rows_affected: number
        }[]
      }
      caixas_proximas: {
        Args: {
          p_excluir?: number
          p_lat: number
          p_lng: number
          p_raio_km?: number
        }
        Returns: {
          capacidade_portas: number
          distancia_km: number
          latitude: number
          localizacao: string
          longitude: number
          numero_caixa: number
        }[]
      }
      campaign_run_log_prune: { Args: never; Returns: number }
      campaign_sent_today: { Args: { _key: string }; Returns: number }
      can_edit_nap_capacity: { Args: { _user_id: string }; Returns: boolean }
      can_read_k2talks_churn: {
        Args: { _conversation_id: string; _phone: string; _user_id?: string }
        Returns: boolean
      }
      can_read_k2talks_lead: {
        Args: { _lead_id: string; _user_id?: string }
        Returns: boolean
      }
      elis_build_evaluation: {
        Args: { _conversation_id: string }
        Returns: undefined
      }
      expand_bairro_abbrev: { Args: { p: string }; Returns: string }
      extract_nap_prefix: { Args: { login: string }; Returns: string }
      get_monthly_ranking: {
        Args: { _limit?: number; _month: number; _year: number }
        Returns: {
          avatar_url: string
          department: string
          name: string
          rank: number
          team_name: string
          total_points: number
          user_id: string
        }[]
      }
      get_naps_para_geocodificar: {
        Args: { p_limit?: number }
        Returns: {
          bairro: string
          numero_mediano: number
          prefixo_nap: string
          rua: string
        }[]
      }
      get_renov_cron_secret: { Args: never; Returns: string }
      get_user_month_points: {
        Args: { _month: number; _user_id: string; _year: number }
        Returns: number
      }
      get_user_total_points: { Args: { _user_id: string }; Returns: number }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_k2talks_queue_member:
        | { Args: { _queue_key: string; _user_id?: string }; Returns: boolean }
        | { Args: { _user_id: string }; Returns: boolean }
      is_k2talks_queue_supervisor: {
        Args: { _queue_key: string; _user_id: string }
        Returns: boolean
      }
      is_leader_of: {
        Args: { _leader_id: string; _target_user_id: string }
        Returns: boolean
      }
      k2_norm_name: { Args: { s: string }; Returns: string }
      k2cob_analytics_mensal: {
        Args: { p_months?: number }
        Returns: {
          base_ativa_inicio_mes: number
          bloqueados_qtd: number
          churn_pct: number
          churn_qtd: number
          churn_vigente_pct: number
          churn_vigente_qtd: number
          inadimplentes_qtd: number
          mes: string
          pagaram_em_dia_qtd: number
        }[]
      }
      k2cob_analytics_mes_breakdown: {
        Args: { p_mes: string }
        Returns: {
          bloqueados_qtd: number
          dia_grupo: number
          inadimplentes_qtd: number
          pagaram_em_dia_qtd: number
          titulos_total: number
        }[]
      }
      k2cob_assign_next: { Args: { _conversation_id: string }; Returns: string }
      k2cob_bucket_key: {
        Args: { p_dias: number; p_status: string }
        Returns: string
      }
      k2cob_bucket_order: { Args: { p_key: string }; Returns: number }
      k2cob_churn_vigente_motivos: {
        Args: { p_mes: string }
        Returns: {
          fonte: string
          qtd: number
        }[]
      }
      k2cob_claim: { Args: { _conversation_id: string }; Returns: boolean }
      k2cob_close: {
        Args: { _conversation_id: string; _note?: string; _outcome?: string }
        Returns: boolean
      }
      k2cob_funnel_30d: {
        Args: never
        Returns: {
          acionados: number
          bucket_key: string
          evoluiram: number
          interagiram: number
          solucionados: number
        }[]
      }
      k2cob_import_history: {
        Args: {
          _conversation_id: string
          _days?: number
          _origin: string
          _phone: string
        }
        Returns: number
      }
      k2cob_mark_read: {
        Args: { _conversation_id: string }
        Returns: undefined
      }
      k2cob_projecao_inadimplencia: {
        Args: { p_ano: number; p_mes: number }
        Returns: {
          proj_cancel: number
          real_cancel: number
          real_retido: number
        }[]
      }
      k2cob_projecao_inadimplencia_base_lista: {
        Args: { p_ano: number; p_mes: number }
        Returns: {
          categoria: string
          data_cancelamento: string
          dias_atraso_atual: number
          dias_atraso_snapshot: number
          ixc_contract_id: string
          nome: string
          status_atual: string
        }[]
      }
      k2cob_projecao_inadimplencia_lista: {
        Args: { p_ano: number; p_kind: string; p_mes: number }
        Returns: {
          client_name: string
          data_ativacao: string
          dias_atraso: number
          ixc_contract_id: string
          phone: string
          valor_em_aberto: number
        }[]
      }
      k2cob_transfer:
        | {
            Args: { _conversation_id: string; _to_user_id?: string }
            Returns: boolean
          }
        | {
            Args: {
              _conversation_id: string
              _note?: string
              _to_user_id?: string
            }
            Returns: boolean
          }
      k2talks_list_whatsapp_conversations: {
        Args: { _limit?: number; _queue_keys: string[] }
        Returns: {
          assigned_at: string
          assigned_to: string
          human_handoff: boolean
          id: string
          last_message_at: string
          phone: string
          queue_key: string
          status: string
        }[]
      }
      lembrete_d1_breakdown_mes: {
        Args: { p_mes?: string }
        Returns: {
          dia_grupo: number
          disparado: number
          pendente: number
          projecao: number
          sem_telefone: number
        }[]
      }
      lembrete_d1_em_atendimento_hoje: {
        Args: { p_data?: string }
        Returns: {
          assigned_to: string
          client_name: string
          id: string
          last_message_at: string
          phone: string
          status: string
        }[]
      }
      lembrete_d1_estimativa_mes: {
        Args: { p_mes?: string }
        Returns: {
          outros_alvo: number
          pending_alvo: number
          sent_alvo: number
          skipped_alvo: number
          total_titulos_mes: number
        }[]
      }
      match_ixc_by_names: {
        Args: { names: string[] }
        Returns: {
          cidade: string
          id_cliente: number
          match_key: string
          nome: string
          status_cliente: string
          status_internet: string
        }[]
      }
      match_knowledge: {
        Args: {
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          category: string
          content: string
          id: string
          similarity: number
          source: string
          title: string
        }[]
      }
      normalize_nap_prefix: { Args: { p: string }; Returns: string }
      normalize_street: { Args: { p: string }; Returns: string }
      resolve_nap_prefixo: {
        Args: { p_numero: string; p_rua: string }
        Returns: string
      }
      retencao_final_close_campaign: {
        Args: { _close_notes?: string; _new_name: string; _notes?: string }
        Returns: {
          closed_campaign_id: string
          new_campaign_id: string
        }[]
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      sync_lembrete_d1_calendar: { Args: never; Returns: undefined }
      unaccent: { Args: { "": string }; Returns: string }
    }
    Enums: {
      app_role:
        | "admin"
        | "comercial"
        | "suporte"
        | "financeiro"
        | "rh"
        | "noc"
        | "supervisor"
        | "cobranca"
        | "pap"
        | "hd1"
      atlas_action_status:
        | "pendente"
        | "em_andamento"
        | "concluida"
        | "descartada"
      atlas_campaign_status:
        | "draft"
        | "ready"
        | "running"
        | "paused"
        | "finished"
        | "archived"
      atlas_flow_status: "draft" | "active" | "archived"
      atlas_flow_step_type:
        | "send_template"
        | "wait"
        | "branch"
        | "assign_human"
        | "end"
      atlas_funnel_stage:
        | "selecionado"
        | "disparo_simulado"
        | "falha"
        | "entregue"
        | "interagiu"
        | "venceu"
        | "parou_interagir"
        | "sem_interacao_48h"
        | "reimpacto_agendado"
        | "perdido"
        | "opt_out"
      atlas_insight_category:
        | "comercial"
        | "campanhas"
        | "financeiro"
        | "infraestrutura"
        | "expansao"
        | "churn"
        | "operacional"
        | "executivo"
      atlas_insight_impact:
        | "receita_alta"
        | "receita_media"
        | "reducao_churn"
        | "economia_operacional"
        | "baixo"
      atlas_insight_priority: "critica" | "alta" | "media" | "baixa"
      atlas_insight_source: "rule_engine" | "ai" | "manual"
      atlas_insight_status:
        | "novo"
        | "visto"
        | "em_andamento"
        | "concluido"
        | "ignorado"
        | "expirado"
      atlas_lead_status:
        | "pending"
        | "active"
        | "won"
        | "lost"
        | "opt_out"
        | "sending"
      atlas_wa_template_status: "approved" | "pending" | "disabled"
      badge_tier: "bronze" | "prata" | "ouro" | "platina" | "diamante"
      outreach_engagement_level: "frio" | "morno" | "quente" | "muito_quente"
      outreach_next_status:
        | "pending_review"
        | "approved"
        | "rejected"
        | "executed"
        | "none"
      outreach_return_window: "agora" | "30d" | "90d" | "6m_plus" | "nunca"
      outreach_sentiment:
        | "revoltado"
        | "chateado"
        | "neutro"
        | "receptivo"
        | "saudoso"
      outreach_type: "winback" | "followup" | "remarketing" | "retencao_final"
      points_source:
        | "venda"
        | "instalacao"
        | "curso"
        | "missao"
        | "kudos"
        | "avaliacao_lider"
        | "retencao"
        | "manual"
        | "resgate"
        | "bonus_mensal"
      redemption_status: "pendente" | "aprovado" | "entregue" | "cancelado"
      renovacao_bucket:
        | "vencido"
        | "vence_30d"
        | "vence_60d"
        | "vence_90d"
        | "acima_90d"
        | "sem_vencimento"
      renovacao_outreach_button:
        | "presente"
        | "atendente"
        | "agora_nao"
        | "assinar_agora"
        | "recusa_presente"
        | "renovou"
      renovacao_outreach_failure_category:
        | "phone_missing"
        | "phone_invalid"
        | "blocked"
        | "optout"
        | "meta_error"
        | "other"
      renovacao_outreach_status:
        | "sent"
        | "delivered"
        | "read"
        | "replied"
        | "failed"
      renovacao_status_negociacao:
        | "pendente"
        | "em_negociacao"
        | "renovado"
        | "recusou_renovar"
        | "perdido"
        | "aguardando_novo_contato"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "admin",
        "comercial",
        "suporte",
        "financeiro",
        "rh",
        "noc",
        "supervisor",
        "cobranca",
        "pap",
        "hd1",
      ],
      atlas_action_status: [
        "pendente",
        "em_andamento",
        "concluida",
        "descartada",
      ],
      atlas_campaign_status: [
        "draft",
        "ready",
        "running",
        "paused",
        "finished",
        "archived",
      ],
      atlas_flow_status: ["draft", "active", "archived"],
      atlas_flow_step_type: [
        "send_template",
        "wait",
        "branch",
        "assign_human",
        "end",
      ],
      atlas_funnel_stage: [
        "selecionado",
        "disparo_simulado",
        "falha",
        "entregue",
        "interagiu",
        "venceu",
        "parou_interagir",
        "sem_interacao_48h",
        "reimpacto_agendado",
        "perdido",
        "opt_out",
      ],
      atlas_insight_category: [
        "comercial",
        "campanhas",
        "financeiro",
        "infraestrutura",
        "expansao",
        "churn",
        "operacional",
        "executivo",
      ],
      atlas_insight_impact: [
        "receita_alta",
        "receita_media",
        "reducao_churn",
        "economia_operacional",
        "baixo",
      ],
      atlas_insight_priority: ["critica", "alta", "media", "baixa"],
      atlas_insight_source: ["rule_engine", "ai", "manual"],
      atlas_insight_status: [
        "novo",
        "visto",
        "em_andamento",
        "concluido",
        "ignorado",
        "expirado",
      ],
      atlas_lead_status: [
        "pending",
        "active",
        "won",
        "lost",
        "opt_out",
        "sending",
      ],
      atlas_wa_template_status: ["approved", "pending", "disabled"],
      badge_tier: ["bronze", "prata", "ouro", "platina", "diamante"],
      outreach_engagement_level: ["frio", "morno", "quente", "muito_quente"],
      outreach_next_status: [
        "pending_review",
        "approved",
        "rejected",
        "executed",
        "none",
      ],
      outreach_return_window: ["agora", "30d", "90d", "6m_plus", "nunca"],
      outreach_sentiment: [
        "revoltado",
        "chateado",
        "neutro",
        "receptivo",
        "saudoso",
      ],
      outreach_type: ["winback", "followup", "remarketing", "retencao_final"],
      points_source: [
        "venda",
        "instalacao",
        "curso",
        "missao",
        "kudos",
        "avaliacao_lider",
        "retencao",
        "manual",
        "resgate",
        "bonus_mensal",
      ],
      redemption_status: ["pendente", "aprovado", "entregue", "cancelado"],
      renovacao_bucket: [
        "vencido",
        "vence_30d",
        "vence_60d",
        "vence_90d",
        "acima_90d",
        "sem_vencimento",
      ],
      renovacao_outreach_button: [
        "presente",
        "atendente",
        "agora_nao",
        "assinar_agora",
        "recusa_presente",
        "renovou",
      ],
      renovacao_outreach_failure_category: [
        "phone_missing",
        "phone_invalid",
        "blocked",
        "optout",
        "meta_error",
        "other",
      ],
      renovacao_outreach_status: [
        "sent",
        "delivered",
        "read",
        "replied",
        "failed",
      ],
      renovacao_status_negociacao: [
        "pendente",
        "em_negociacao",
        "renovado",
        "recusou_renovar",
        "perdido",
        "aguardando_novo_contato",
      ],
    },
  },
} as const
