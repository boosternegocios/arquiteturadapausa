BEGIN;

ALTER TABLE public.plans
  DROP CONSTRAINT IF EXISTS plans_evaluation_credits_check,
  ADD COLUMN sale_mode text NOT NULL DEFAULT 'purchase' CHECK (sale_mode IN ('purchase', 'application')),
  ADD COLUMN duration_months integer NOT NULL DEFAULT 0 CHECK (duration_months BETWEEN 0 AND 36),
  ADD COLUMN evaluation_interval_days integer NOT NULL DEFAULT 0 CHECK (evaluation_interval_days BETWEEN 0 AND 366),
  ADD COLUMN notebook_count integer NOT NULL DEFAULT 0 CHECK (notebook_count BETWEEN 0 AND 36),
  ADD COLUMN notebook_start text NOT NULL DEFAULT 'diagnosis' CHECK (notebook_start IN ('purchase', 'diagnosis')),
  ADD COLUMN installment_count integer NOT NULL DEFAULT 1 CHECK (installment_count BETWEEN 1 AND 12),
  ADD COLUMN installment_amount_cents integer CHECK (installment_amount_cents > 0),
  ADD COLUMN badge text,
  ADD COLUMN cta_label text,
  ADD COLUMN benefits jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(benefits) = 'array'),
  ADD COLUMN cancellation_policy text,
  ADD COLUMN kit_included boolean NOT NULL DEFAULT false,
  ADD COLUMN session_month integer,
  ADD COLUMN group_meetings integer NOT NULL DEFAULT 0 CHECK (group_meetings BETWEEN 0 AND 36),
  ADD CONSTRAINT plans_evaluation_credits_check CHECK (evaluation_credits BETWEEN 0 AND 100),
  ADD CONSTRAINT plans_notebook_duration_check CHECK (notebook_count <= duration_months),
  ADD CONSTRAINT plans_notebook_diagnosis_check CHECK (NOT is_active OR notebook_count = 0 OR notebook_start <> 'diagnosis' OR evaluation_credits > 0),
  ADD CONSTRAINT plans_session_month_check CHECK (session_month BETWEEN 1 AND duration_months),
  ADD CONSTRAINT plans_installment_price_check CHECK (installment_count = 1 OR installment_amount_cents IS NOT NULL);

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS payment_orders_credits_purchased_check,
  ADD CONSTRAINT payment_orders_credits_purchased_check CHECK (credits_purchased BETWEEN 0 AND 100),
  ADD COLUMN plan_snapshot jsonb,
  ADD COLUMN payment_option text NOT NULL DEFAULT 'cash' CHECK (payment_option IN ('cash', 'installments')),
  ADD COLUMN installment_count integer NOT NULL DEFAULT 1 CHECK (installment_count BETWEEN 1 AND 12);

CREATE TABLE public.plan_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.payment_orders(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  plan_snapshot jsonb NOT NULL,
  started_at timestamptz NOT NULL,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.plan_benefit_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.plan_enrollments(id),
  kind text NOT NULL CHECK (kind IN ('credit', 'plan_purchased', 'notebook_due', 'kit_fulfillment_due', 'individual_session_due', 'group_meeting_due', 'plan_cycle_ended')),
  sequence integer NOT NULL,
  due_at timestamptz,
  processed_at timestamptz,
  UNIQUE(enrollment_id, kind, sequence)
);
CREATE INDEX ON public.plan_benefit_schedule(due_at) WHERE processed_at IS NULL;
ALTER TABLE public.evaluations ADD COLUMN diagnosis_completed_at timestamptz;
CREATE FUNCTION public.stamp_diagnosis_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='completed' AND NEW.diagnosis_completed_at IS NULL THEN NEW.diagnosis_completed_at:=now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_diagnosis_completion BEFORE INSERT OR UPDATE OF status ON public.evaluations FOR EACH ROW EXECUTE FUNCTION public.stamp_diagnosis_completion();
ALTER TABLE public.plan_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_benefit_schedule ENABLE ROW LEVEL SECURITY;
CREATE POLICY enrollments_read ON public.plan_enrollments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.admins WHERE email = auth.jwt()->>'email'));
CREATE POLICY benefit_schedule_read ON public.plan_benefit_schedule FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.plan_enrollments e WHERE e.id = enrollment_id));

-- Payment approval creates a snapshot and a durable calendar in the same transaction.
CREATE FUNCTION public.activate_plan_cycle() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p jsonb; enrollment uuid; start_at timestamptz; months integer; i integer;
BEGIN
  IF NEW.status <> 'approved' OR NEW.plan_snapshot IS NULL THEN RETURN NEW; END IF;
  p := NEW.plan_snapshot;
  IF p->>'sale_mode' = 'application' THEN RAISE EXCEPTION 'Application plans cannot be purchased'; END IF;
  start_at := coalesce(NEW.paid_at, now());
  months := coalesce((p->>'duration_months')::integer, 0);
  INSERT INTO plan_enrollments(order_id,user_id,plan_snapshot,started_at,ends_at)
    VALUES (NEW.id,NEW.user_id,p,start_at,CASE WHEN months > 0 THEN start_at + make_interval(months => months) END)
    ON CONFLICT (order_id) DO NOTHING RETURNING id INTO enrollment;
  IF enrollment IS NULL THEN RETURN NEW; END IF;
  INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at) VALUES(enrollment,'plan_purchased',1,start_at);
  FOR i IN 1..NEW.credits_purchased LOOP
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at)
      VALUES(enrollment,'credit',i,start_at + make_interval(days => (i-1)*coalesce((p->>'evaluation_interval_days')::integer,0)));
  END LOOP;
  FOR i IN 1..coalesce((p->>'notebook_count')::integer,0) LOOP
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at)
      VALUES(enrollment,'notebook_due',i,CASE WHEN p->>'notebook_start' = 'purchase' THEN start_at + make_interval(months => i-1) END);
  END LOOP;
  IF coalesce((p->>'kit_included')::boolean,false) THEN
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at) VALUES(enrollment,'kit_fulfillment_due',1,start_at);
  END IF;
  IF (p->>'session_month')::integer IS NOT NULL THEN
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at) VALUES(enrollment,'individual_session_due',1,start_at + make_interval(months => (p->>'session_month')::integer-1));
  END IF;
  FOR i IN 1..coalesce((p->>'group_meetings')::integer,0) LOOP
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at)
      VALUES(enrollment,'group_meeting_due',i,start_at + make_interval(months => ((i-1)*months/greatest((p->>'group_meetings')::integer,1))));
  END LOOP;
  IF months > 0 THEN
    INSERT INTO plan_benefit_schedule(enrollment_id,kind,sequence,due_at) VALUES(enrollment,'plan_cycle_ended',1,start_at + make_interval(months => months));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activate_plan_cycle AFTER INSERT OR UPDATE OF status ON public.payment_orders FOR EACH ROW EXECUTE FUNCTION public.activate_plan_cycle();

-- Used by every payment entry point. Repeated notifications cannot grant credits twice.
CREATE FUNCTION public.release_plan_credits(p_order_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o payment_orders; added integer;
BEGIN
  SELECT * INTO o FROM payment_orders WHERE id=p_order_id AND status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved order not found'; END IF;
  IF o.plan_snapshot IS NULL THEN
    INSERT INTO evaluation_credits(user_id,source_order_id,source_credit_index,credit_type,status)
      SELECT o.user_id,o.id,i,'evaluation','available' FROM generate_series(1,o.credits_purchased) i
      ON CONFLICT (source_order_id,source_credit_index) DO NOTHING;
  ELSE
    INSERT INTO evaluation_credits(user_id,source_order_id,source_credit_index,credit_type,status)
      SELECT o.user_id,o.id,b.sequence,'evaluation','available' FROM plan_benefit_schedule b
      JOIN plan_enrollments e ON e.id=b.enrollment_id
      WHERE e.order_id=o.id AND e.status='active' AND b.kind='credit' AND b.due_at<=now()
      ON CONFLICT (source_order_id,source_credit_index) DO NOTHING;
    UPDATE plan_benefit_schedule b SET processed_at=now() FROM plan_enrollments e
      WHERE e.id=b.enrollment_id AND e.order_id=o.id AND e.status='active' AND b.kind='credit' AND b.due_at<=now() AND b.processed_at IS NULL;
  END IF;
  SELECT count(*) INTO added FROM evaluation_credits WHERE source_order_id=o.id;
  RETURN added;
END $$;

-- The existing minute cron calls this before dispatching HTTP deliveries.
CREATE FUNCTION public.prepare_plan_benefits() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; cfg record; ev record; payload jsonb; queued integer := 0; anchor_at timestamptz;
BEGIN
  FOR b IN SELECT e.order_id FROM plan_enrollments e JOIN payment_orders o ON o.id=e.order_id
    WHERE e.status='active' AND o.status='approved' AND EXISTS (
      SELECT 1 FROM plan_benefit_schedule s WHERE s.enrollment_id=e.id AND s.kind='credit' AND s.processed_at IS NULL AND s.due_at<=now()
    ) LOOP
    PERFORM release_plan_credits(b.order_id);
  END LOOP;
  -- A diagnosis must use a credit from this enrollment; starting another evaluation never replaces it.
  FOR b IN SELECT DISTINCT e.id,e.started_at FROM plan_enrollments e JOIN plan_benefit_schedule s ON s.enrollment_id=e.id
    WHERE e.status='active' AND s.kind='notebook_due' AND s.due_at IS NULL LOOP
    SELECT min(coalesce(v.diagnosis_completed_at,v.created_at)) INTO anchor_at FROM evaluations v JOIN evaluation_credits c ON c.consumed_evaluation_id=v.id
      JOIN plan_enrollments e ON e.order_id=c.source_order_id WHERE e.id=b.id AND v.status='completed';
    IF anchor_at IS NOT NULL THEN
      UPDATE plan_benefit_schedule SET due_at=anchor_at+make_interval(months => sequence-1) WHERE enrollment_id=b.id AND kind='notebook_due' AND due_at IS NULL;
    END IF;
  END LOOP;
  FOR b IN SELECT s.*,e.user_id,e.order_id,e.plan_snapshot,e.started_at,o.user_email FROM plan_benefit_schedule s
    JOIN plan_enrollments e ON e.id=s.enrollment_id JOIN payment_orders o ON o.id=e.order_id
    WHERE e.status='active' AND o.status='approved' AND s.kind<>'credit' AND s.due_at<=now() AND s.processed_at IS NULL
    ORDER BY s.due_at LIMIT 100 FOR UPDATE OF s SKIP LOCKED LOOP
    SELECT * INTO cfg FROM automation_webhook_configs WHERE event_type=b.kind AND is_active AND webhook_url IS NOT NULL;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT v.id,v.scores INTO ev FROM evaluations v JOIN evaluation_credits c ON c.consumed_evaluation_id=v.id
      WHERE c.source_order_id=b.order_id AND v.status='completed' ORDER BY v.created_at DESC LIMIT 1;
    payload := jsonb_build_object('event',b.kind,'event_key',b.id::text,'occurred_at',b.due_at,
      'user',jsonb_build_object('id',b.user_id,'email',b.user_email),
      'plan',b.plan_snapshot,'enrollment',jsonb_build_object('id',b.enrollment_id,'order_id',b.order_id,'started_at',b.started_at),
      'benefit',jsonb_build_object('id',b.id,'sequence',b.sequence,'due_at',b.due_at),
      'evaluation',jsonb_build_object('id',ev.id,'scores',ev.scores));
    INSERT INTO automation_webhook_deliveries(config_id,event_type,event_key,payload,webhook_url,scheduled_for)
      VALUES(cfg.id,b.kind,b.id::text,payload,cfg.webhook_url,b.due_at+make_interval(secs=>cfg.delay_seconds)) ON CONFLICT DO NOTHING;
    UPDATE plan_benefit_schedule SET processed_at=now() WHERE id=b.id;
    queued:=queued+1;
  END LOOP;
  RETURN queued;
END $$;

CREATE FUNCTION public.cancel_plan_benefits() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.status IN ('refunded','charged_back','cancelled') THEN
    UPDATE plan_enrollments SET status='cancelled' WHERE order_id=NEW.id;
    UPDATE evaluation_credits SET status='revoked' WHERE source_order_id=NEW.id AND status='available';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cancel_plan_benefits AFTER UPDATE OF status ON payment_orders FOR EACH ROW EXECUTE FUNCTION cancel_plan_benefits();

REVOKE ALL ON FUNCTION public.release_plan_credits(uuid), public.prepare_plan_benefits() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.release_plan_credits(uuid), public.prepare_plan_benefits() TO service_role;

INSERT INTO automation_webhook_configs(event_type,label,description,sort_order) VALUES
 ('plan_purchased','Plano adquirido','Pagamento confirmado e ciclo iniciado.',6),
 ('notebook_due','Caderno temático do mês','Entrega mensal com plano, mês do ciclo e diagnóstico para selecionar o caderno no n8n.',7),
 ('kit_fulfillment_due','Kit físico a enviar','Solicita organização da entrega do kit físico.',8),
 ('individual_session_due','Sessão individual do ciclo','Dispara no mês da sessão configurado no plano.',9),
 ('group_meeting_due','Pausa da Estação','Dispara nos marcos dos encontros do ciclo; a data ao vivo é organizada pela equipe.',10),
 ('plan_cycle_ended','Ciclo encerrado','Dispara ao final da duração contratada.',11),
 ('mentorship_application','Avaliação inicial da mentoria solicitada','Inscrição no Ciclo Diamante para análise da equipe.',12)
 ON CONFLICT(event_type) DO NOTHING;
ALTER TABLE public.contact_requests ADD COLUMN requested_plan_id uuid REFERENCES public.plans(id), ADD COLUMN request_kind text NOT NULL DEFAULT 'personalized_plan';
ALTER TABLE public.automation_webhook_deliveries DROP CONSTRAINT automation_webhook_deliveries_status_check;
ALTER TABLE public.automation_webhook_deliveries ADD CONSTRAINT automation_webhook_deliveries_status_check
  CHECK(status IN ('pending','processing','sent','failed','skipped'));
CREATE FUNCTION public.claim_webhook_deliveries(p_limit integer DEFAULT 30)
RETURNS SETOF public.automation_webhook_deliveries LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  WITH candidates AS (
    SELECT id FROM automation_webhook_deliveries
    WHERE (status='pending' AND scheduled_for<=now()) OR (status='processing' AND updated_at<now()-interval '10 minutes')
    ORDER BY scheduled_for LIMIT least(greatest(p_limit,1),100) FOR UPDATE SKIP LOCKED
  ) UPDATE automation_webhook_deliveries d SET status='processing',updated_at=now()
    FROM candidates c WHERE d.id=c.id RETURNING d.*;
$$;
REVOKE ALL ON FUNCTION public.claim_webhook_deliveries(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_deliveries(integer) TO service_role;

-- Older payment handlers cannot release future credits before their calendar date.
CREATE FUNCTION public.guard_plan_credit_release() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM payment_orders WHERE id=NEW.source_order_id AND plan_snapshot IS NOT NULL) AND NOT EXISTS (
    SELECT 1 FROM plan_enrollments e JOIN plan_benefit_schedule b ON b.enrollment_id=e.id JOIN payment_orders o ON o.id=e.order_id
    WHERE e.order_id=NEW.source_order_id AND e.status='active' AND o.status='approved'
      AND b.kind='credit' AND b.sequence=NEW.source_credit_index AND b.due_at<=now()
  ) THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_plan_credit_release BEFORE INSERT ON evaluation_credits FOR EACH ROW EXECUTE FUNCTION guard_plan_credit_release();

CREATE FUNCTION public.queue_mentorship_application() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p jsonb; ev uuid; cfg record; key text;
BEGIN
  IF NEW.request_kind <> 'mentorship_application' THEN RETURN NEW; END IF;
  key := 'mentorship_application:' || NEW.id;
  p := jsonb_build_object('event','mentorship_application','event_key',key,'occurred_at',NEW.created_at,
    'user',jsonb_build_object('id',NEW.user_id,'email',NEW.email,'name',NEW.nome,'phone',NEW.telefone),
    'contact',jsonb_build_object('nome',NEW.nome,'email',NEW.email,'telefone',NEW.telefone,'mensagem',NEW.mensagem),
    'requested_plan',(SELECT jsonb_build_object('id',id,'slug',slug,'name',name) FROM plans WHERE id=NEW.requested_plan_id));
  INSERT INTO automation_events(event_type,event_key,source,user_id,user_email,payload)
    VALUES('mentorship_application',key,'contact_requests',NEW.user_id,NEW.email,p) RETURNING id INTO ev;
  FOR cfg IN SELECT * FROM automation_webhook_configs WHERE event_type='mentorship_application' AND is_active AND webhook_url IS NOT NULL LOOP
    INSERT INTO automation_webhook_deliveries(config_id,event_id,event_type,event_key,payload,webhook_url,scheduled_for)
      VALUES(cfg.id,ev,'mentorship_application',key,p,cfg.webhook_url,now()+make_interval(secs=>cfg.delay_seconds));
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER queue_mentorship_application AFTER INSERT ON contact_requests FOR EACH ROW EXECUTE FUNCTION queue_mentorship_application();
COMMIT;
