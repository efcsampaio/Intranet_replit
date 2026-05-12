DELETE FROM public.ixc_churn_filter_options
WHERE kind = 'reason' AND key NOT LIKE 'ixc_%';