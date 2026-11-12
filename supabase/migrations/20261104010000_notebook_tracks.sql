BEGIN;

ALTER TABLE public.plans ADD COLUMN notebook_rules jsonb CHECK (jsonb_typeof(notebook_rules) = 'object');

CREATE TABLE public.notebook_assets (
  id integer PRIMARY KEY CHECK (id BETWEEN 1 AND 15),
  title text NOT NULL,
  asset_url text CHECK (asset_url ~ '^https://[^[:space:]]+$')
);
INSERT INTO public.notebook_assets (id,title) VALUES
 (1,'A Relação com o Tempo'),(2,'Gestão de Energia'),(3,'Aceleração Social'),(4,'Ilusão do Controle'),
 (5,'Papel das Pausas'),(6,'Burnout'),(7,'Fadiga Crônica'),(8,'Redução da Jornada'),
 (9,'Cansaço Físico'),(10,'Cansaço Mental'),(11,'Cansaço Emocional'),(12,'Cansaço Social'),
 (13,'Cansaço Sensorial'),(14,'Cansaço Criativo'),(15,'Cansaço Espiritual');
ALTER TABLE public.notebook_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY notebook_assets_admin_read ON public.notebook_assets FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email'));
CREATE POLICY notebook_assets_admin_update ON public.notebook_assets FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email'));
REVOKE ALL ON public.notebook_assets FROM PUBLIC,anon,authenticated;
GRANT SELECT, UPDATE(asset_url) ON public.notebook_assets TO authenticated;
GRANT SELECT ON public.notebook_assets TO service_role;

ALTER TABLE public.plan_benefit_schedule
  DROP CONSTRAINT plan_benefit_schedule_kind_check,
  ADD CONSTRAINT plan_benefit_schedule_kind_check CHECK (kind IN ('credit','plan_purchased','notebook_due','kit_fulfillment_due','individual_session_due','group_meeting_due','plan_cycle_ended','radar_recalibration_due')),
  ADD COLUMN notebook_id integer REFERENCES public.notebook_assets(id);
CREATE UNIQUE INDEX plan_benefit_notebook_once ON public.plan_benefit_schedule(enrollment_id,notebook_id)
  WHERE notebook_id IS NOT NULL;

-- Links are not part of the public plan catalog.
CREATE FUNCTION public.get_crisis_notebooks(p_enrollment_id uuid)
RETURNS TABLE(id integer,title text,asset_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT a.id,a.title,a.asset_url
  FROM plan_enrollments e
  JOIN payment_orders o ON o.id=e.order_id
  JOIN notebook_assets a ON (e.plan_snapshot->'notebook_rules'->'crisis') @> to_jsonb(ARRAY[a.id])
  WHERE e.id=p_enrollment_id AND e.user_id=auth.uid() AND e.status='active' AND o.status='approved'
    AND (e.ends_at IS NULL OR e.ends_at>now())
  ORDER BY a.id;
$$;
REVOKE ALL ON FUNCTION public.get_crisis_notebooks(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_crisis_notebooks(uuid) TO authenticated;

CREATE FUNCTION public.schedule_radar_recalibration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE gap_days integer; step integer; due timestamptz;
BEGIN
  gap_days := coalesce((NEW.plan_snapshot->'notebook_rules'->>'recalibration_days')::integer,0);
  IF gap_days < 1 OR NEW.ends_at IS NULL THEN RETURN NEW; END IF;
  FOR step IN 1..least(36,greatest(coalesce((NEW.plan_snapshot->>'evaluation_credits')::integer,0)-1,0)) LOOP
    due := NEW.started_at + make_interval(days => gap_days*step);
    EXIT WHEN due >= NEW.ends_at;
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at)
      VALUES(NEW.id,'radar_recalibration_due',step,due);
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER schedule_radar_recalibration AFTER INSERT ON public.plan_enrollments
  FOR EACH ROW EXECUTE FUNCTION public.schedule_radar_recalibration();

-- The first ranked row wins ties in the client's biological priority order.
CREATE FUNCTION public.choose_plan_notebook(rules jsonb, slot_number integer, scores jsonb, reserved integer[])
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  WITH slot AS (SELECT rules->'slots'->(slot_number-1) AS rule),
  fatigue AS (
    SELECT code, row_number() OVER (
      ORDER BY least(100,greatest(0,round((scores->>category)::numeric*100/max_score))) DESC, priority
    ) AS rank
    FROM (VALUES
      ('mental',10,80,1),('fisico',9,80,2),('emocional',11,80,3),('sensorial',13,80,4),
      ('social',12,80,5),('criativo',14,90,6),('espiritual',15,50,7)
    ) AS ranking(category,code,max_score,priority)
    WHERE jsonb_typeof(scores->category)='number'
  ), choices AS (
    SELECT (rule->>'id')::integer AS code, 0 AS priority FROM slot WHERE rule->>'mode'='fixed'
    UNION ALL
    SELECT code, (CASE WHEN rule->>'mode'='secondary' AND rank=1 THEN 8 ELSE rank END)::integer
    FROM fatigue CROSS JOIN slot WHERE rule->>'mode' IN ('primary','secondary','adaptive')
    UNION ALL
    SELECT code, 10+code FROM generate_series(1,8) AS code CROSS JOIN slot WHERE rule->>'mode'='adaptive'
  )
  SELECT c.code FROM choices c CROSS JOIN slot
  WHERE NOT (c.code=ANY(coalesce(reserved,ARRAY[]::integer[])))
    AND NOT (coalesce(rules->'crisis','[]') @> to_jsonb(ARRAY[c.code]))
    AND (rule->>'mode'='fixed' OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(rules->'slots') AS fixed
      WHERE fixed->>'mode'='fixed' AND (fixed->>'id')::integer=c.code
    ))
    AND (rule->>'mode'='fixed' OR (SELECT count(*) FROM fatigue)=7)
  ORDER BY c.priority LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.prepare_plan_benefits() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b record; ev record; payload jsonb; queued integer := 0; anchor_at timestamptz; rules jsonb; chosen integer; asset jsonb;
BEGIN
  FOR b IN SELECT e.order_id FROM plan_enrollments e JOIN payment_orders o ON o.id=e.order_id
    WHERE e.status='active' AND o.status='approved' AND EXISTS (
      SELECT 1 FROM plan_benefit_schedule s WHERE s.enrollment_id=e.id AND s.kind='credit' AND s.processed_at IS NULL AND s.due_at<=now()
    ) LOOP
    PERFORM release_plan_credits(b.order_id);
  END LOOP;

  FOR b IN SELECT DISTINCT e.id,e.started_at,e.plan_snapshot FROM plan_enrollments e JOIN plan_benefit_schedule s ON s.enrollment_id=e.id
    WHERE e.status='active' AND s.kind='notebook_due' AND (s.due_at IS NULL OR
      (e.plan_snapshot->>'notebook_start'='purchase' AND s.processed_at IS NULL AND e.plan_snapshot->'notebook_rules' IS NOT NULL)) LOOP
    IF b.plan_snapshot->>'notebook_start'='purchase' THEN
      anchor_at := b.started_at;
    ELSE
      SELECT min(coalesce(v.diagnosis_completed_at,v.created_at)) INTO anchor_at
      FROM evaluations v JOIN evaluation_credits c ON c.consumed_evaluation_id=v.id
      JOIN plan_enrollments e ON e.order_id=c.source_order_id WHERE e.id=b.id AND v.status='completed';
    END IF;
    IF anchor_at IS NOT NULL THEN
      UPDATE plan_benefit_schedule SET due_at=CASE
        WHEN b.plan_snapshot->'notebook_rules'->>'interval_days' IS NOT NULL
        THEN anchor_at+make_interval(days => (sequence-1)*(b.plan_snapshot->'notebook_rules'->>'interval_days')::integer)
        ELSE anchor_at+make_interval(months => sequence-1) END
      WHERE enrollment_id=b.id AND kind='notebook_due' AND processed_at IS NULL
        AND (due_at IS NULL OR b.plan_snapshot->>'notebook_start'='purchase');
    END IF;
  END LOOP;

  FOR b IN SELECT s.*,e.user_id,e.order_id,e.plan_snapshot,e.started_at,o.user_email,c.id AS config_id,c.webhook_url,c.delay_seconds
    FROM plan_benefit_schedule s JOIN plan_enrollments e ON e.id=s.enrollment_id JOIN payment_orders o ON o.id=e.order_id
    JOIN automation_webhook_configs c ON c.event_type=s.kind AND c.is_active AND c.webhook_url IS NOT NULL
    WHERE e.status='active' AND o.status='approved' AND s.kind<>'credit' AND s.due_at<=now() AND s.processed_at IS NULL
      AND (s.kind<>'notebook_due' OR e.plan_snapshot->'notebook_rules'->>'interval_days' IS NULL OR (
        s.due_at+make_interval(secs => c.delay_seconds)<=now()
        AND NOT EXISTS (
          SELECT 1 FROM plan_benefit_schedule earlier
          WHERE earlier.enrollment_id=s.enrollment_id AND earlier.kind=s.kind AND earlier.sequence<s.sequence
            AND NOT EXISTS (SELECT 1 FROM automation_webhook_deliveries d WHERE d.event_key=earlier.id::text AND d.status='sent')
        )
      ))
    ORDER BY s.due_at,s.sequence LIMIT 100 FOR UPDATE OF s SKIP LOCKED LOOP
    SELECT v.id,v.scores INTO ev FROM evaluations v JOIN evaluation_credits c ON c.consumed_evaluation_id=v.id
      WHERE c.source_order_id=b.order_id AND v.status='completed'
      ORDER BY coalesce(v.diagnosis_completed_at,v.created_at) DESC,v.id LIMIT 1;
    rules := b.plan_snapshot->'notebook_rules';
    asset := NULL;
    IF b.kind='notebook_due' AND rules->>'interval_days' IS NOT NULL THEN
      SELECT choose_plan_notebook(rules,b.sequence,ev.scores,array_agg(s.notebook_id)) INTO chosen
      FROM plan_benefit_schedule s WHERE s.enrollment_id=b.enrollment_id AND s.notebook_id IS NOT NULL;
      IF chosen IS NULL THEN CONTINUE; END IF;
      SELECT jsonb_build_object('id',id,'title',title,'asset_url',asset_url) INTO asset FROM notebook_assets WHERE id=chosen;
      UPDATE plan_benefit_schedule SET notebook_id=chosen WHERE id=b.id;
    END IF;
    payload := jsonb_build_object('event',b.kind,'event_key',b.id::text,'occurred_at',b.due_at,
      'user',jsonb_build_object('id',b.user_id,'email',b.user_email),'plan',b.plan_snapshot,
      'enrollment',jsonb_build_object('id',b.enrollment_id,'order_id',b.order_id,'started_at',b.started_at),
      'benefit',jsonb_build_object('id',b.id,'sequence',b.sequence,'due_at',b.due_at),
      'evaluation',jsonb_build_object('id',ev.id,'scores',ev.scores));
    IF asset IS NOT NULL THEN payload := payload || jsonb_build_object('notebook',asset); END IF;
    INSERT INTO automation_webhook_deliveries(config_id,event_type,event_key,payload,webhook_url,scheduled_for)
      VALUES(b.config_id,b.kind,b.id::text,payload,b.webhook_url,b.due_at+make_interval(secs=>b.delay_seconds)) ON CONFLICT DO NOTHING;
    UPDATE plan_benefit_schedule SET processed_at=now() WHERE id=b.id;
    queued:=queued+1;
  END LOOP;
  RETURN queued;
END $$;

INSERT INTO public.automation_webhook_configs(event_type,label,description,sort_order)
  VALUES ('radar_recalibration_due','Convite para refazer o Radar de Vitalidade','Convida a recalibrar a trilha no intervalo configurado no plano.',13)
  ON CONFLICT(event_type) DO NOTHING;
UPDATE public.automation_webhook_configs
SET label='Envio de caderno temático', description='Envia ao n8n o caderno selecionado pela trilha do plano.'
WHERE event_type='notebook_due';

COMMIT;
