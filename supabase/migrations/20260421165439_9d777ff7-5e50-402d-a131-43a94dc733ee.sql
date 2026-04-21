
-- =========================================
-- TIMES
-- =========================================
CREATE TABLE public.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  department TEXT,
  leader_id UUID,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER trg_teams_updated_at
BEFORE UPDATE ON public.teams
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================
-- PROFILES: liderança + time
-- =========================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_leader BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- =========================================
-- ENUM origem dos pontos
-- =========================================
CREATE TYPE public.points_source AS ENUM (
  'venda',
  'instalacao',
  'curso',
  'missao',
  'kudos',
  'avaliacao_lider',
  'retencao',
  'manual',
  'resgate',
  'bonus_mensal'
);

CREATE TYPE public.redemption_status AS ENUM (
  'pendente', 'aprovado', 'entregue', 'cancelado'
);

CREATE TYPE public.badge_tier AS ENUM (
  'bronze', 'prata', 'ouro', 'platina', 'diamante'
);

-- =========================================
-- EXTRATO DE PONTOS
-- =========================================
CREATE TABLE public.gamification_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  points INTEGER NOT NULL,
  source public.points_source NOT NULL,
  reference_id TEXT,
  description TEXT NOT NULL,
  awarded_by UUID,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_gp_user_created ON public.gamification_points (user_id, created_at DESC);
CREATE INDEX idx_gp_source ON public.gamification_points (source);
CREATE INDEX idx_gp_created ON public.gamification_points (created_at DESC);

ALTER TABLE public.gamification_points ENABLE ROW LEVEL SECURITY;

-- =========================================
-- MISSÕES
-- =========================================
CREATE TABLE public.gamification_missions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT DEFAULT 'target',
  points_reward INTEGER NOT NULL DEFAULT 0,
  start_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  end_date TIMESTAMPTZ,
  target_role TEXT,
  target_department TEXT,
  target_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  auto_complete_rule JSONB,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_missions_updated_at
BEFORE UPDATE ON public.gamification_missions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.gamification_missions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.gamification_mission_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id UUID NOT NULL REFERENCES public.gamification_missions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  points_awarded INTEGER NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (mission_id, user_id)
);

ALTER TABLE public.gamification_mission_completions ENABLE ROW LEVEL SECURITY;

-- =========================================
-- BADGES / CONQUISTAS
-- =========================================
CREATE TABLE public.gamification_badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'award',
  tier public.badge_tier NOT NULL DEFAULT 'bronze',
  criteria JSONB,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.gamification_badges ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.gamification_user_badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  badge_id UUID NOT NULL REFERENCES public.gamification_badges(id) ON DELETE CASCADE,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, badge_id)
);

ALTER TABLE public.gamification_user_badges ENABLE ROW LEVEL SECURITY;

-- =========================================
-- KUDOS
-- =========================================
CREATE TABLE public.gamification_kudos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID NOT NULL,
  to_user_id UUID NOT NULL,
  message TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 5,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user_id <> to_user_id)
);

CREATE INDEX idx_kudos_to ON public.gamification_kudos (to_user_id, created_at DESC);
CREATE INDEX idx_kudos_from ON public.gamification_kudos (from_user_id, created_at DESC);

ALTER TABLE public.gamification_kudos ENABLE ROW LEVEL SECURITY;

-- =========================================
-- PRÊMIOS
-- =========================================
CREATE TABLE public.gamification_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  image_url TEXT,
  points_cost INTEGER NOT NULL,
  stock INTEGER,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_rewards_updated_at
BEFORE UPDATE ON public.gamification_rewards
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.gamification_rewards ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.gamification_reward_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  reward_id UUID NOT NULL REFERENCES public.gamification_rewards(id) ON DELETE RESTRICT,
  points_spent INTEGER NOT NULL,
  status public.redemption_status NOT NULL DEFAULT 'pendente',
  notes TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  processed_by UUID
);

ALTER TABLE public.gamification_reward_redemptions ENABLE ROW LEVEL SECURITY;

-- =========================================
-- AVALIAÇÃO DE LÍDER
-- =========================================
CREATE TABLE public.gamification_leader_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluator_id UUID NOT NULL,
  evaluated_user_id UUID NOT NULL,
  period_year INTEGER NOT NULL,
  period_month INTEGER NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (evaluator_id, evaluated_user_id, period_year, period_month)
);

ALTER TABLE public.gamification_leader_evaluations ENABLE ROW LEVEL SECURITY;

-- =========================================
-- FUNÇÕES SECURITY DEFINER
-- =========================================
CREATE OR REPLACE FUNCTION public.is_leader_of(_leader_id UUID, _target_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p_leader
    JOIN public.profiles p_target ON p_target.team_id = p_leader.team_id
    WHERE p_leader.user_id = _leader_id
      AND p_leader.is_leader = true
      AND p_target.user_id = _target_user_id
      AND p_leader.team_id IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.get_user_total_points(_user_id UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(SUM(points), 0)::int FROM public.gamification_points WHERE user_id = _user_id;
$$;

CREATE OR REPLACE FUNCTION public.get_user_month_points(_user_id UUID, _year INT, _month INT)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(SUM(points), 0)::int
  FROM public.gamification_points
  WHERE user_id = _user_id
    AND EXTRACT(YEAR FROM created_at) = _year
    AND EXTRACT(MONTH FROM created_at) = _month;
$$;

-- Ranking público controlado (top N + posição do solicitante)
CREATE OR REPLACE FUNCTION public.get_monthly_ranking(_year INT, _month INT, _limit INT DEFAULT 10)
RETURNS TABLE (
  rank BIGINT,
  user_id UUID,
  name TEXT,
  avatar_url TEXT,
  department TEXT,
  team_name TEXT,
  total_points INTEGER
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH monthly AS (
    SELECT
      gp.user_id,
      SUM(gp.points)::int AS total_points
    FROM public.gamification_points gp
    WHERE EXTRACT(YEAR FROM gp.created_at) = _year
      AND EXTRACT(MONTH FROM gp.created_at) = _month
    GROUP BY gp.user_id
  ),
  ranked AS (
    SELECT
      ROW_NUMBER() OVER (ORDER BY m.total_points DESC, p.name ASC) AS rank,
      m.user_id,
      COALESCE(p.name, p.email, 'Usuário') AS name,
      p.avatar_url,
      p.department,
      t.name AS team_name,
      m.total_points
    FROM monthly m
    JOIN public.profiles p ON p.user_id = m.user_id
    LEFT JOIN public.teams t ON t.id = p.team_id
  )
  SELECT * FROM ranked WHERE rank <= _limit
  UNION
  SELECT * FROM ranked WHERE user_id = auth.uid()
  ORDER BY rank ASC;
$$;

-- Trigger pra limitar 3 kudos por mês
CREATE OR REPLACE FUNCTION public.check_kudos_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  monthly_count INT;
BEGIN
  SELECT COUNT(*) INTO monthly_count
  FROM public.gamification_kudos
  WHERE from_user_id = NEW.from_user_id
    AND EXTRACT(YEAR FROM created_at) = EXTRACT(YEAR FROM NEW.created_at)
    AND EXTRACT(MONTH FROM created_at) = EXTRACT(MONTH FROM NEW.created_at);

  IF monthly_count >= 3 THEN
    RAISE EXCEPTION 'Limite de 3 kudos por mês atingido';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_check_kudos_limit
BEFORE INSERT ON public.gamification_kudos
FOR EACH ROW EXECUTE FUNCTION public.check_kudos_limit();

-- Trigger: ao criar kudos, credita pontos automaticamente
CREATE OR REPLACE FUNCTION public.award_kudos_points()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.gamification_points (user_id, points, source, description, awarded_by, reference_id)
  VALUES (
    NEW.to_user_id,
    NEW.points,
    'kudos',
    'Kudos recebido: ' || NEW.message,
    NEW.from_user_id,
    NEW.id::text
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_award_kudos_points
AFTER INSERT ON public.gamification_kudos
FOR EACH ROW EXECUTE FUNCTION public.award_kudos_points();

-- Trigger: ao completar missão, credita os pontos
CREATE OR REPLACE FUNCTION public.award_mission_points()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  mission_title TEXT;
BEGIN
  SELECT title INTO mission_title FROM public.gamification_missions WHERE id = NEW.mission_id;
  INSERT INTO public.gamification_points (user_id, points, source, description, reference_id)
  VALUES (
    NEW.user_id,
    NEW.points_awarded,
    'missao',
    'Missão concluída: ' || COALESCE(mission_title, 'sem título'),
    NEW.mission_id::text
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_award_mission_points
AFTER INSERT ON public.gamification_mission_completions
FOR EACH ROW EXECUTE FUNCTION public.award_mission_points();

-- Trigger: ao avaliar líder, credita pontos
CREATE OR REPLACE FUNCTION public.award_evaluation_points()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.points_awarded > 0 THEN
    INSERT INTO public.gamification_points (user_id, points, source, description, awarded_by, reference_id, metadata)
    VALUES (
      NEW.evaluated_user_id,
      NEW.points_awarded,
      'avaliacao_lider',
      'Avaliação do líder: ' || NEW.score || ' estrelas',
      NEW.evaluator_id,
      NEW.id::text,
      jsonb_build_object('score', NEW.score, 'period_year', NEW.period_year, 'period_month', NEW.period_month)
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_award_evaluation_points
AFTER INSERT ON public.gamification_leader_evaluations
FOR EACH ROW EXECUTE FUNCTION public.award_evaluation_points();

-- =========================================
-- RLS POLICIES
-- =========================================

-- TEAMS
CREATE POLICY "Authenticated can read teams"
ON public.teams FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admin can insert teams"
ON public.teams FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin can update teams"
ON public.teams FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY "Admin can delete teams"
ON public.teams FOR DELETE TO authenticated USING (is_admin(auth.uid()));

-- POINTS
CREATE POLICY "Users can view own points"
ON public.gamification_points FOR SELECT TO authenticated
USING (auth.uid() = user_id OR is_admin(auth.uid()) OR is_leader_of(auth.uid(), user_id));

CREATE POLICY "Admin and leaders can insert points"
ON public.gamification_points FOR INSERT TO authenticated
WITH CHECK (
  is_admin(auth.uid())
  OR (awarded_by = auth.uid() AND is_leader_of(auth.uid(), user_id))
);

-- MISSIONS
CREATE POLICY "Authenticated can view missions"
ON public.gamification_missions FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admin can manage missions insert"
ON public.gamification_missions FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin can manage missions update"
ON public.gamification_missions FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY "Admin can manage missions delete"
ON public.gamification_missions FOR DELETE TO authenticated USING (is_admin(auth.uid()));

-- MISSION COMPLETIONS
CREATE POLICY "Users see own completions"
ON public.gamification_mission_completions FOR SELECT TO authenticated
USING (auth.uid() = user_id OR is_admin(auth.uid()) OR is_leader_of(auth.uid(), user_id));

CREATE POLICY "Admin can register completions"
ON public.gamification_mission_completions FOR INSERT TO authenticated
WITH CHECK (is_admin(auth.uid()));

-- BADGES (catálogo público para autenticados)
CREATE POLICY "Authenticated can view badges"
ON public.gamification_badges FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admin manages badges insert"
ON public.gamification_badges FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin manages badges update"
ON public.gamification_badges FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY "Admin manages badges delete"
ON public.gamification_badges FOR DELETE TO authenticated USING (is_admin(auth.uid()));

-- USER BADGES
CREATE POLICY "Users see own badges and admin sees all"
ON public.gamification_user_badges FOR SELECT TO authenticated
USING (auth.uid() = user_id OR is_admin(auth.uid()));

CREATE POLICY "Admin grants badges"
ON public.gamification_user_badges FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

-- KUDOS
CREATE POLICY "Users see kudos sent or received"
ON public.gamification_kudos FOR SELECT TO authenticated
USING (auth.uid() = from_user_id OR auth.uid() = to_user_id OR is_admin(auth.uid()));

CREATE POLICY "Users can send kudos"
ON public.gamification_kudos FOR INSERT TO authenticated WITH CHECK (auth.uid() = from_user_id);

-- REWARDS catálogo
CREATE POLICY "Authenticated can view rewards"
ON public.gamification_rewards FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admin manages rewards insert"
ON public.gamification_rewards FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin manages rewards update"
ON public.gamification_rewards FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY "Admin manages rewards delete"
ON public.gamification_rewards FOR DELETE TO authenticated USING (is_admin(auth.uid()));

-- REWARD REDEMPTIONS
CREATE POLICY "Users see own redemptions"
ON public.gamification_reward_redemptions FOR SELECT TO authenticated
USING (auth.uid() = user_id OR is_admin(auth.uid()));

CREATE POLICY "Users can request redemption"
ON public.gamification_reward_redemptions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admin can update redemption"
ON public.gamification_reward_redemptions FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

-- LEADER EVALUATIONS
CREATE POLICY "Evaluator and evaluated see evaluations"
ON public.gamification_leader_evaluations FOR SELECT TO authenticated
USING (
  auth.uid() = evaluator_id
  OR auth.uid() = evaluated_user_id
  OR is_admin(auth.uid())
);

CREATE POLICY "Leaders can evaluate their team"
ON public.gamification_leader_evaluations FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = evaluator_id
  AND (is_admin(auth.uid()) OR is_leader_of(auth.uid(), evaluated_user_id))
);

-- =========================================
-- SEED de badges iniciais
-- =========================================
INSERT INTO public.gamification_badges (code, name, description, icon, tier) VALUES
  ('first_blood', 'Primeira Vitória', 'Conquistou os primeiros 10 pontos', 'sparkles', 'bronze'),
  ('hot_streak', 'Em Chamas', 'Atingiu 100 pontos no mês', 'flame', 'prata'),
  ('top_performer', 'Top Performer', 'Atingiu 500 pontos no mês', 'rocket', 'ouro'),
  ('legend', 'Lenda', 'Atingiu 1000 pontos no mês', 'crown', 'platina'),
  ('mvp', 'MVP do Mês', 'Ficou em #1 no ranking mensal', 'trophy', 'diamante'),
  ('team_player', 'Time Unido', 'Enviou 3 kudos em um mês', 'heart-handshake', 'prata'),
  ('learner', 'Eterno Aprendiz', 'Concluiu 5 cursos no Fiberschool', 'graduation-cap', 'ouro'),
  ('closer', 'Closer Master', 'Fechou 10 vendas no mês', 'handshake', 'ouro')
ON CONFLICT (code) DO NOTHING;
