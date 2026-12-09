-- Consulta somente leitura, sem respostas, dados de clientes ou URLs privadas.
SELECT jsonb_build_object(
  'plans', (SELECT jsonb_agg(jsonb_build_object(
    'slug', slug, 'active', is_active, 'credits', evaluation_credits,
    'notebooks', notebook_count, 'has_track', notebook_rules IS NOT NULL
  ) ORDER BY sort_order) FROM public.plans),
  'functions', jsonb_build_object(
    'release_credits', to_regprocedure('public.release_plan_credits(uuid)') IS NOT NULL,
    'prepare_benefits', to_regprocedure('public.prepare_plan_benefits()') IS NOT NULL,
    'choose_notebook', to_regprocedure('public.choose_plan_notebook(jsonb,integer,jsonb,integer[])') IS NOT NULL,
    'claim_deliveries', to_regprocedure('public.claim_webhook_deliveries(integer)') IS NOT NULL
  ),
  'notebook_materials', (SELECT count(*) FROM public.notebook_assets WHERE asset_url IS NOT NULL OR storage_path IS NOT NULL),
  'pdf_bucket', (SELECT jsonb_build_object('private',NOT public,'limit_bytes',file_size_limit)
    FROM storage.buckets WHERE id='notebook-files'),
  'webhooks', (SELECT jsonb_agg(jsonb_build_object(
    'event', event_type, 'active', is_active,
    'configured', nullif(trim(webhook_url), '') IS NOT NULL,
    'delay_seconds', delay_seconds
  ) ORDER BY sort_order) FROM public.automation_webhook_configs),
  'delivery_status', (SELECT jsonb_object_agg(status, total) FROM (
    SELECT status, count(*) AS total FROM public.automation_webhook_deliveries GROUP BY status
  ) counts),
  'processor_cron', (SELECT jsonb_agg(jsonb_build_object(
    'name', jobname, 'schedule', schedule, 'active', active
  )) FROM cron.job WHERE command LIKE '%process-automation-webhooks%')
) AS deployment_check;
