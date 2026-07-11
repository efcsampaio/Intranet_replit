
-- 1. Fix mutable search_path on k2_norm_name
CREATE OR REPLACE FUNCTION public.k2_norm_name(s text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $function$
  SELECT upper(
    translate(
      trim(regexp_replace(coalesce(s,''), '\s+', ' ', 'g')),
      'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
      'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
    )
  );
$function$;

-- 2. Restrict SELECT on Kommo tables + dispatch carryover to CRM/sales roles
DROP POLICY IF EXISTS "authenticated read kommo_contacts" ON public.kommo_contacts;
CREATE POLICY "crm roles read kommo_contacts" ON public.kommo_contacts
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
  OR has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'comercial'::app_role)
  OR has_role(auth.uid(), 'suporte'::app_role)
  OR has_role(auth.uid(), 'cobranca'::app_role)
);

DROP POLICY IF EXISTS "authenticated read kommo_leads" ON public.kommo_leads;
CREATE POLICY "crm roles read kommo_leads" ON public.kommo_leads
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
  OR has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'comercial'::app_role)
  OR has_role(auth.uid(), 'suporte'::app_role)
  OR has_role(auth.uid(), 'cobranca'::app_role)
);

DROP POLICY IF EXISTS "authenticated read kommo_messages" ON public.kommo_messages;
CREATE POLICY "crm roles read kommo_messages" ON public.kommo_messages
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
  OR has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'comercial'::app_role)
  OR has_role(auth.uid(), 'suporte'::app_role)
  OR has_role(auth.uid(), 'cobranca'::app_role)
);

DROP POLICY IF EXISTS "authenticated read kommo_opportunities" ON public.kommo_opportunities;
CREATE POLICY "crm roles read kommo_opportunities" ON public.kommo_opportunities
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
  OR has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'comercial'::app_role)
  OR has_role(auth.uid(), 'suporte'::app_role)
  OR has_role(auth.uid(), 'cobranca'::app_role)
);

DROP POLICY IF EXISTS "authenticated read carryover" ON public.dispatch_calendar_lead_carryover;
CREATE POLICY "campaign roles read carryover" ON public.dispatch_calendar_lead_carryover
FOR SELECT TO authenticated
USING (
  has_role(auth.uid(), 'admin'::app_role)
  OR has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'comercial'::app_role)
  OR has_role(auth.uid(), 'cobranca'::app_role)
);
