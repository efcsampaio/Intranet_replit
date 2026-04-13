
-- Create sales_goals table
CREATE TABLE public.sales_goals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12),
  seller_id TEXT,
  goal_value NUMERIC NOT NULL DEFAULT 0,
  created_by UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Unique constraint for upsert
CREATE UNIQUE INDEX uq_sales_goals_year_month_seller
  ON public.sales_goals (year, month, COALESCE(seller_id, '__global__'));

-- Enable RLS
ALTER TABLE public.sales_goals ENABLE ROW LEVEL SECURITY;

-- Security definer function to check admin role (avoids recursion)
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = _user_id AND role = 'admin'::app_role
  )
$$;

-- All authenticated can read
CREATE POLICY "Authenticated can read sales_goals"
  ON public.sales_goals FOR SELECT
  TO authenticated
  USING (true);

-- Only admin can insert
CREATE POLICY "Admin can insert sales_goals"
  ON public.sales_goals FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin(auth.uid()));

-- Only admin can update
CREATE POLICY "Admin can update sales_goals"
  ON public.sales_goals FOR UPDATE
  TO authenticated
  USING (public.is_admin(auth.uid()));

-- Only admin can delete
CREATE POLICY "Admin can delete sales_goals"
  ON public.sales_goals FOR DELETE
  TO authenticated
  USING (public.is_admin(auth.uid()));

-- Trigger for updated_at
CREATE TRIGGER update_sales_goals_updated_at
  BEFORE UPDATE ON public.sales_goals
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
