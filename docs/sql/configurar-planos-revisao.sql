-- Cadastro dos cinco planos para revisão. Novos planos começam pausados.
-- Reexecução preserva IDs, compras e o estado ativo/pausado de planos existentes.
BEGIN;

DO $setup$
BEGIN
  IF to_regclass('public.plan_enrollments') IS NULL THEN
    RAISE EXCEPTION 'A migração de ciclos (20261103010000_plan_cycles.sql) precisa ser aplicada primeiro.';
  END IF;
  IF to_regprocedure('public.choose_plan_notebook(jsonb,integer,jsonb,integer[])') IS NULL THEN
    EXECUTE $notebook_migration$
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
$notebook_migration$;
  END IF;
END
$setup$;

WITH modelos AS (
  SELECT * FROM jsonb_populate_recordset(NULL::public.plans, $planos$
[
  {
    "slug": "diagnostico-pontual",
    "name": "Diagnóstico Pontual",
    "description": "Sentiu que alguma coisa mudou desde a última vez que parou para pensar nisso, mas não sabe dizer o quê? Quer entender de maneira pontual que aspecto está drenando sua energia? O diagnóstico situacional pode ser um excelente ponto de partida!",
    "evaluation_credits": 1,
    "amount_cents": 6700,
    "currency": "BRL",
    "mercado_pago_title": "Diagnóstico Pontual",
    "sort_order": 1,
    "is_active": false,
    "sale_mode": "purchase",
    "duration_months": 0,
    "evaluation_interval_days": 0,
    "notebook_count": 0,
    "notebook_start": "diagnosis",
    "installment_count": 1,
    "installment_amount_cents": null,
    "badge": null,
    "cta_label": "Atualizar meu diagnóstico por R$ 67",
    "benefits": [
      "Autoavaliação completa: atualização do Radar de Velocidade e Radar de Vitalidade",
      "Relatório comparativo do diagnóstico anterior com o atual"
    ],
    "cancellation_policy": null,
    "kit_included": false,
    "session_month": null,
    "group_meetings": 0
  },
  {
    "slug": "ciclo-trimestral",
    "name": "Ciclo Trimestral",
    "description": "Você sente o peso do cansaço todo santo dia, mas a intenção de pausar sempre perde para a urgência da agenda. Este pacote existe para te ajudar a ampliar seu entendimento quanto a esse ciclo vicioso.",
    "evaluation_credits": 3,
    "amount_cents": 26000,
    "currency": "BRL",
    "mercado_pago_title": "Ciclo Trimestral",
    "sort_order": 2,
    "is_active": false,
    "sale_mode": "purchase",
    "duration_months": 3,
    "evaluation_interval_days": 30,
    "notebook_count": 3,
    "notebook_start": "diagnosis",
    "installment_count": 3,
    "installment_amount_cents": 8900,
    "badge": "Mais Procurado",
    "cta_label": "Iniciar plano trimestral",
    "benefits": [
      "Autoavaliação mensal para recalibrar seu diagnóstico",
      "1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia"
    ],
    "cancellation_policy": "Sem reembolso proporcional.",
    "kit_included": false,
    "session_month": null,
    "group_meetings": 0,
    "notebook_rules": {
      "interval_days": 30,
      "slots": [
        {
          "mode": "primary"
        },
        {
          "mode": "fixed",
          "id": 1
        },
        {
          "mode": "fixed",
          "id": 2
        }
      ],
      "crisis": [],
      "recalibration_days": 0
    }
  },
  {
    "slug": "jornada-semestral",
    "name": "Jornada Sustentável Semestral",
    "description": "Mudar hábitos que levaram anos para serem formados leva tempo. Se você já tentou resolver tudo de uma vez e voltou para o início, este plano foi desenhado com o tempo de maturação que a mudança de verdade exige.",
    "evaluation_credits": 3,
    "amount_cents": 47000,
    "currency": "BRL",
    "mercado_pago_title": "Jornada Sustentável Semestral",
    "sort_order": 3,
    "is_active": false,
    "sale_mode": "purchase",
    "duration_months": 6,
    "evaluation_interval_days": 60,
    "notebook_count": 6,
    "notebook_start": "diagnosis",
    "installment_count": 6,
    "installment_amount_cents": 7900,
    "badge": "Melhor Custo-Benefício",
    "cta_label": "Garantir plano semestral",
    "benefits": [
      "3 autoavaliações completas, a cada 60 dias, com relatórios comparativos",
      "1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia"
    ],
    "cancellation_policy": "Sem reembolso proporcional.",
    "kit_included": false,
    "session_month": null,
    "group_meetings": 0,
    "notebook_rules": {
      "interval_days": 30,
      "slots": [
        {
          "mode": "primary"
        },
        {
          "mode": "fixed",
          "id": 1
        },
        {
          "mode": "fixed",
          "id": 3
        },
        {
          "mode": "secondary"
        },
        {
          "mode": "fixed",
          "id": 2
        },
        {
          "mode": "fixed",
          "id": 4
        }
      ],
      "crisis": [],
      "recalibration_days": 60
    }
  },
  {
    "slug": "jornada-anual",
    "name": "Jornada Anual Imersiva",
    "description": "A experiência mais completa da Arquitetura da Pausa: o único plano com material físico em casa e uma conversa individual com a Carolina.",
    "evaluation_credits": 6,
    "amount_cents": 129000,
    "currency": "BRL",
    "mercado_pago_title": "Jornada Anual Imersiva",
    "sort_order": 4,
    "is_active": false,
    "sale_mode": "purchase",
    "duration_months": 12,
    "evaluation_interval_days": 60,
    "notebook_count": 12,
    "notebook_start": "diagnosis",
    "installment_count": 12,
    "installment_amount_cents": 12700,
    "badge": "Experiência Completa",
    "cta_label": "Garantir Plano Anual com Kit e Sessão Individual",
    "benefits": [
      "6 autoavaliações para recalibrar o Radar de Vitalidade, uma a cada 60 dias",
      "Kit físico: livro Carreira é Ação dedicado + Workbook Oficial impresso",
      "Sessão Individual de Calibração (30 min) com Carolina Rocha, no 6º mês",
      "4 Pausas da Estação: encontros trimestrais online ao vivo em grupo",
      "1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia",
      "Acesso ao Acervo de Crise desde a compra"
    ],
    "cancellation_policy": "Em caso de saída antecipada do plano à vista, o desconto concedido será deduzido do valor estornado, cobrando-se o valor cheio do plano pelos meses utilizados. Para cancelamento do plano, em caso de pagamento mensal, os valores dos itens do pacote serão abatidos do reembolso das parcelas futuras (Kit Físico: R$150; Sessão Individual de 30 min: R$250).",
    "kit_included": true,
    "session_month": 6,
    "group_meetings": 4,
    "notebook_rules": {
      "interval_days": 30,
      "slots": [
        {
          "mode": "primary"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        },
        {
          "mode": "adaptive"
        }
      ],
      "crisis": [
        5,
        6,
        7
      ],
      "recalibration_days": 60
    }
  },
  {
    "slug": "ciclo-diamante",
    "name": "Ciclo Diamante — Mentoria Individual",
    "description": "Você já fez o diagnóstico, já testou os micro-hábitos, talvez até já tenha passado por um dos outros ciclos e, mesmo assim, sente que volta para o mesmo padrão após momentos de pressão ou stress. É hora de olhar para seus impulsionadores de fadiga e vitalidade com alguém do seu lado, sessão a sessão.",
    "evaluation_credits": 1,
    "amount_cents": 400000,
    "currency": "BRL",
    "mercado_pago_title": "Ciclo Diamante — Mentoria Individual",
    "sort_order": 5,
    "is_active": false,
    "sale_mode": "application",
    "duration_months": 0,
    "evaluation_interval_days": 0,
    "notebook_count": 0,
    "notebook_start": "diagnosis",
    "installment_count": 8,
    "installment_amount_cents": 55000,
    "badge": "Vagas Limitadas",
    "cta_label": "Solicitar uma avaliação inicial",
    "benefits": [
      "Diagnóstico de abertura completo: Radar de Velocidade + Radar de Vitalidade",
      "8 sessões individuais de 50 minutos, quinzenais, com Carolina Rocha, podendo se ajustar para mensal",
      "Pauta construída junto com você a cada sessão",
      "Relatório de fechamento de ciclo",
      "Gestão de energia e hábitos: não substitui acompanhamento psicológico ou psiquiátrico"
    ],
    "cancellation_policy": "O cancelamento pode ser solicitado a qualquer momento. No pagamento à vista (R$ 4.000), o reembolso é proporcional às sessões não realizadas, deduzindo o desconto de R$ 400 e recalculando as sessões utilizadas pelo valor padrão de R$ 550/sessão. No parcelado (8x R$ 550), cancelam-se as parcelas vincendas das sessões não efetuadas. Reagendamentos com no mínimo 24 horas de antecedência; ausências sem aviso prévio de 24h ou sem justificativa contam como sessão realizada, sem reembolso.",
    "kit_included": false,
    "session_month": null,
    "group_meetings": 0
  }
]
$planos$::jsonb)
)
INSERT INTO public.plans (slug, name, description, evaluation_credits, amount_cents, currency, mercado_pago_title, sort_order, is_active, sale_mode, duration_months, evaluation_interval_days, notebook_count, notebook_start, installment_count, installment_amount_cents, badge, cta_label, benefits, cancellation_policy, kit_included, session_month, group_meetings, notebook_rules)
SELECT slug, name, description, evaluation_credits, amount_cents, currency, mercado_pago_title, sort_order, is_active, sale_mode, duration_months, evaluation_interval_days, notebook_count, notebook_start, installment_count, installment_amount_cents, badge, cta_label, benefits, cancellation_policy, kit_included, session_month, group_meetings, notebook_rules FROM modelos
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  evaluation_credits = EXCLUDED.evaluation_credits,
  amount_cents = EXCLUDED.amount_cents,
  currency = EXCLUDED.currency,
  mercado_pago_title = EXCLUDED.mercado_pago_title,
  sort_order = EXCLUDED.sort_order,
  sale_mode = EXCLUDED.sale_mode,
  duration_months = EXCLUDED.duration_months,
  evaluation_interval_days = EXCLUDED.evaluation_interval_days,
  notebook_count = EXCLUDED.notebook_count,
  notebook_start = EXCLUDED.notebook_start,
  installment_count = EXCLUDED.installment_count,
  installment_amount_cents = EXCLUDED.installment_amount_cents,
  badge = EXCLUDED.badge,
  cta_label = EXCLUDED.cta_label,
  benefits = EXCLUDED.benefits,
  cancellation_policy = EXCLUDED.cancellation_policy,
  kit_included = EXCLUDED.kit_included,
  session_month = EXCLUDED.session_month,
  group_meetings = EXCLUDED.group_meetings,
  notebook_rules = EXCLUDED.notebook_rules;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT name AS plano, CASE WHEN is_active THEN 'Ativo' ELSE 'Pausado para revisão' END AS status,
  amount_cents / 100.0 AS valor_a_vista, evaluation_credits AS avaliacoes, notebook_count AS cadernos
FROM public.plans
WHERE slug IN ('diagnostico-pontual','ciclo-trimestral','jornada-semestral','jornada-anual','ciclo-diamante')
ORDER BY sort_order;
