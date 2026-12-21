BEGIN;

-- Copy changes apply to the catalog for future purchases. Existing order and
-- enrollment snapshots, prices, installment amounts and payment processing stay intact.
UPDATE public.plans SET cancellation_policy = 'O plano pode ser cancelado a qualquer momento, sem multas, entrando em vigência a partir do mês seguinte. Não há reembolso proporcional para o mês em que o cancelamento foi solicitado.'
WHERE slug IN ('ciclo-trimestral','jornada-semestral','jornada-anual');
UPDATE public.plans SET
  description='A experiência mais completa da Arquitetura da Pausa: material físico em casa, encontros a cada virada de estação e análise da sua evolução em vídeo no 6º mês.',
  benefits=jsonb_build_array(
    '6 autoavaliações para recalibrar o Radar de Vitalidade, uma a cada 60 dias',
    'Kit físico: livro Carreira é Ação dedicado + Workbook Oficial impresso',
    'Vídeo individual de análise dos seus radares no 6º mês, com ajustes para o segundo semestre',
    '4 Pausas da Estação: encontros trimestrais online ao vivo em grupo',
    '1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia',
    'Acesso ao Acervo de Crise desde a compra'),
  cta_label='Garantir Plano Anual com Kit e Vídeo de Evolução'
WHERE slug='jornada-anual';
UPDATE public.plans SET duration_months=8,
  benefits=jsonb_build_array(
    'Diagnóstico de abertura completo: Radar de Velocidade + Radar de Vitalidade',
    '8 sessões individuais online de 50 minutos, mensais, com Carolina Rocha',
    'Conversa de encaixe telefônica de 15 minutos antes da mentoria',
    'Pauta construída junto com você a cada sessão',
    'Relatório de fechamento de ciclo',
    'Gestão de energia e hábitos: não substitui acompanhamento psicológico ou psiquiátrico'),
  cancellation_policy='O Ciclo pode ser cancelado a qualquer momento. No pagamento à vista, o reembolso é proporcional às sessões não realizadas, deduzindo-se o desconto de R$ 400. Sessões já fruídas são recalculadas pelo valor unitário de R$ 550. No parcelado, parcelas vincendas de sessões não efetuadas são canceladas.'
WHERE slug='ciclo-diamante';

-- Message 2 comes from an actual Auth confirmation, never a browser assertion.
INSERT INTO public.automation_webhook_configs(event_type,label,description,webhook_url,delay_seconds,is_active,sort_order)
SELECT 'user_email_confirmed','E-mail confirmado','Enviado após a confirmação do e-mail pelo Supabase Auth.',webhook_url,delay_seconds,is_active,2
FROM public.automation_webhook_configs WHERE event_type='user_registered'
ON CONFLICT(event_type) DO NOTHING;
INSERT INTO public.automation_webhook_configs(event_type,label,description,sort_order)
VALUES('user_email_confirmed','E-mail confirmado','Enviado após a confirmação do e-mail pelo Supabase Auth.',2)
ON CONFLICT(event_type) DO NOTHING;

CREATE OR REPLACE FUNCTION public.queue_verified_email_welcome() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE config record; event_id uuid; key text; message jsonb;
BEGIN
  IF NEW.email_confirmed_at IS NULL OR NEW.email IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.email_confirmed_at IS NOT NULL THEN RETURN NEW; END IF;
  END IF;
  SELECT * INTO config FROM public.automation_webhook_configs
    WHERE event_type='user_email_confirmed' AND is_active AND webhook_url IS NOT NULL;
  IF NOT FOUND THEN RETURN NEW; END IF;
  key:='email_confirmed:'||NEW.id::text;
  message:=jsonb_build_object('event','user_email_confirmed','event_key',key,'source','supabase_auth',
    'occurred_at',NEW.email_confirmed_at,
    'user',jsonb_build_object('id',NEW.id,'email',NEW.email,'name',NEW.raw_user_meta_data->>'full_name'));
  INSERT INTO public.automation_events(event_type,event_key,source,user_id,user_email,payload,delivery_status,delivery_target)
    VALUES('user_email_confirmed',key,'supabase_auth',NEW.id,NEW.email,message,'pending','webhook_config')
    ON CONFLICT DO NOTHING RETURNING id INTO event_id;
  IF event_id IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.automation_webhook_deliveries(config_id,event_id,event_type,event_key,payload,webhook_url,scheduled_for)
    VALUES(config.id,event_id,'user_email_confirmed',key,message,config.webhook_url,now()+make_interval(secs=>config.delay_seconds))
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.queue_verified_email_welcome() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS arqpausa_verified_email_welcome ON auth.users;
CREATE TRIGGER arqpausa_verified_email_welcome AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.queue_verified_email_welcome();

-- Retire the old generic welcome only if both events use the same email workflow.
UPDATE public.automation_webhook_configs old_config SET is_active=false
WHERE old_config.event_type='user_registered' AND EXISTS (
  SELECT 1 FROM public.automation_webhook_configs confirmed
  WHERE confirmed.event_type='user_email_confirmed' AND confirmed.is_active
    AND confirmed.webhook_url=old_config.webhook_url
);

COMMIT;
