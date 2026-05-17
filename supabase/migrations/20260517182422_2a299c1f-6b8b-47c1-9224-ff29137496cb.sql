-- Tabela principal das caixas (NAP)
CREATE TABLE IF NOT EXISTS public.caixas_nap (
  id                bigserial PRIMARY KEY,
  numero_caixa      integer NOT NULL UNIQUE,
  prefixo_login     text    NOT NULL,
  capacidade_portas integer,
  localizacao       text,
  latitude          numeric(10,8),
  longitude         numeric(11,8),
  raio_metros       integer DEFAULT 500,
  observacoes       text,
  atualizado_por    text,
  atualizado_em     timestamptz,
  criado_em         timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_caixas_nap_numero
  ON public.caixas_nap (numero_caixa);

CREATE INDEX IF NOT EXISTS idx_caixas_nap_lat_lng
  ON public.caixas_nap (latitude, longitude);

-- Histórico de consultas de ocupação
CREATE TABLE IF NOT EXISTS public.caixas_consultas_log (
  id                  bigserial PRIMARY KEY,
  numero_caixa        integer NOT NULL,
  agendamento_id      bigint,
  clientes_ativos     integer NOT NULL,
  clientes_inativos   integer NOT NULL,
  capacidade_portas   integer,
  percentual_ocupacao numeric(5,2),
  status_ocupacao     text NOT NULL,
  consultado_em       timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_caixas_log_numero
  ON public.caixas_consultas_log (numero_caixa);

CREATE INDEX IF NOT EXISTS idx_caixas_log_data
  ON public.caixas_consultas_log (consultado_em);

-- Cache de geolocalização dos clientes
CREATE TABLE IF NOT EXISTS public.clientes_geolocalizacao (
  id_cliente        bigint PRIMARY KEY,
  endereco_completo text,
  latitude          numeric(10,8),
  longitude         numeric(11,8),
  atualizado_em     timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clientes_geo_lat_lng
  ON public.clientes_geolocalizacao (latitude, longitude);

-- Função para buscar caixas próximas por coordenadas (Haversine)
CREATE OR REPLACE FUNCTION public.caixas_proximas(
  p_lat     float,
  p_lng     float,
  p_raio_km float DEFAULT 2,
  p_excluir integer DEFAULT NULL
)
RETURNS TABLE (
  numero_caixa      integer,
  capacidade_portas integer,
  localizacao       text,
  latitude          numeric,
  longitude         numeric,
  distancia_km      float
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    c.numero_caixa,
    c.capacidade_portas,
    c.localizacao,
    c.latitude,
    c.longitude,
    (6371 * acos(
      cos(radians(p_lat)) * cos(radians(c.latitude)) *
      cos(radians(c.longitude) - radians(p_lng)) +
      sin(radians(p_lat)) * sin(radians(c.latitude))
    ))::float AS distancia_km
  FROM public.caixas_nap c
  WHERE
    c.latitude IS NOT NULL
    AND c.longitude IS NOT NULL
    AND (p_excluir IS NULL OR c.numero_caixa <> p_excluir)
    AND (6371 * acos(
        cos(radians(p_lat)) * cos(radians(c.latitude)) *
        cos(radians(c.longitude) - radians(p_lng)) +
        sin(radians(p_lat)) * sin(radians(c.latitude))
      )) <= p_raio_km
  ORDER BY distancia_km ASC;
END;
$$;

-- RLS
ALTER TABLE public.caixas_nap ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caixas_consultas_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes_geolocalizacao ENABLE ROW LEVEL SECURITY;

-- Admins podem fazer tudo
CREATE POLICY "Admins manage caixas_nap"
  ON public.caixas_nap FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins view caixas_consultas_log"
  ON public.caixas_consultas_log FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins manage clientes_geolocalizacao"
  ON public.clientes_geolocalizacao FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
