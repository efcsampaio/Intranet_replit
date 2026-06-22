INSERT INTO public.k2talks_queue_agents (queue_key, user_id, role_in_queue, active)
SELECT 'renovacao', user_id, role_in_queue, true
FROM public.k2talks_queue_agents
WHERE queue_key = 'k2cob' AND active = true
ON CONFLICT DO NOTHING;