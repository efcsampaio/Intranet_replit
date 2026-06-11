ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'pap';

UPDATE public.role_permissions
SET sidebar_items = ARRAY(SELECT unnest(sidebar_items) EXCEPT SELECT 'home')
WHERE role = 'comercial';