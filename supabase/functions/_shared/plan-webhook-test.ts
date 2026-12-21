import { serviceFetch } from './automation-webhooks.ts'
import { notebookDeliveryAsset } from './notebook-assets.ts'

type Row = Record<string, any>
const commonEvents = ['user_registered','user_email_confirmed','fatigue_assessment_started','assessment_draft_stale','fatigue_assessment_completed','plan_requested']
export function planTestEvents(plan: Row) {
  return [...commonEvents, plan.sale_mode === 'application' ? 'mentorship_application' : 'plan_purchased',
    ...(Number(plan.notebook_count) > 0 ? ['notebook_due'] : []),
    ...(Number(plan.notebook_rules?.recalibration_days) > 0 && Number(plan.evaluation_credits) > 1 ? ['radar_recalibration_due'] : []),
    ...(plan.kit_included ? ['kit_fulfillment_due'] : []),
    ...(plan.session_month ? ['individual_session_due'] : []),
    ...(Number(plan.group_meetings) > 0 ? ['group_meeting_due'] : []),
    ...(Number(plan.duration_months) > 0 ? ['plan_cycle_ended'] : []),
  ]
}

export class PlanTestError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

async function rows(path: string) {
  const response = await serviceFetch(path)
  if (!response?.ok) throw new PlanTestError('Não foi possível consultar a configuração do teste.', 500)
  return response.json()
}

export async function runPlanWebhookTest(body: Row, admin: Row) {
  const id = String(body.plan_id || '')
  const email = String(body.email || '').trim().toLowerCase()
  const event = String(body.event_type || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new PlanTestError('Plano inválido.')
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PlanTestError('Informe um e-mail de destino válido.')
  const plan = (await rows(`plans?id=eq.${encodeURIComponent(id)}&select=*&limit=1`))[0]
  if (!plan) throw new PlanTestError('Plano não encontrado.', 404)
  if (!planTestEvents(plan).includes(event)) throw new PlanTestError('Este gatilho não faz parte dos benefícios deste plano.')
  const config = (await rows(`automation_webhook_configs?event_type=eq.${encodeURIComponent(event)}&select=id,webhook_url&limit=1`))[0]
  let target: URL
  try { target = new URL(config?.webhook_url) } catch { throw new PlanTestError('Cadastre e salve a URL de produção deste gatilho em Admin → Webhooks antes de testar.') }
  if (target.protocol !== 'https:' || target.username || target.password || /\/webhook-test(?:\/|$)/i.test(target.pathname)) throw new PlanTestError('Use uma URL HTTPS de produção do n8n, sem /webhook-test/.')
  if (body.test_mode === 'scheduled_cycle') {
    if (event !== 'notebook_due' || Number(plan.notebook_count) < 3) throw new PlanTestError('O ciclo automático precisa de um plano com pelo menos três cadernos.')
    return scheduleNotebookTest(body, admin, plan, config, target, email)
  }
  if (body.test_mode && body.test_mode !== 'immediate') throw new PlanTestError('Modo de teste inválido.')

  const now = new Date().toISOString()
  const key = `test:${crypto.randomUUID()}`
  const payload: Row = {
    event, event_key: key, occurred_at: now, source: 'admin_plan_test', is_test: true,
    test: { requested_by: admin.id, recipient_email: email },
    user: { id: null, email, name: 'Pessoa de Teste', phone: null },
    plan, payload: { evaluation_id: null, status: event === 'fatigue_assessment_completed' ? 'completed' : 'draft', plan_requested: event === 'plan_requested' },
    links: { login:'https://app.arquiteturadapausa.com/entrar', profile:'https://app.arquiteturadapausa.com/perfil', assessment:'https://app.arquiteturadapausa.com/autoavaliacao', plan_request:'https://app.arquiteturadapausa.com/plano-de-acao', credits:'https://app.arquiteturadapausa.com/creditos' },
  }
  if (event === 'notebook_due') {
    const sequence = Number(body.sequence || 1)
    if (!Number.isInteger(sequence) || sequence < 1 || sequence > Number(plan.notebook_count)) throw new PlanTestError('Escolha um envio válido da trilha.')
    const maxima: Row = { mental:80, fisico:80, emocional:80, sensorial:80, social:80, criativo:90, espiritual:50 }
    const fatigue = String(body.fatigue || 'mental')
    if (!Object.hasOwn(maxima, fatigue)) throw new PlanTestError('Escolha um cansaço válido.')
    const scores = Object.fromEntries(Object.entries(maxima).map(([k,v]) => [k, k === fatigue ? v : Math.round(Number(v) / 4)]))
    const reserved: number[] = []
    for (let slot = 1; slot <= sequence; slot++) {
      const response = await serviceFetch('rpc/choose_plan_notebook', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:plan.notebook_rules,slot_number:slot,scores,reserved})})
      if (!response?.ok) throw new PlanTestError('Não foi possível simular a trilha do plano.', 500)
      const chosen = await response.json()
      if (!chosen) throw new PlanTestError('Revise as regras da trilha: não foi encontrado um caderno disponível para este envio.')
      reserved.push(Number(chosen))
    }
    const asset = (await rows(`notebook_assets?id=eq.${reserved.at(-1)}&select=*&limit=1`))[0]
    if (!asset || (!asset.storage_path && !asset.asset_url)) throw new PlanTestError('O caderno selecionado não tem PDF ou link. Cadastre o material no acervo antes de testar.')
    payload.notebook = { id:asset.id, title:asset.title, ...await notebookDeliveryAsset(asset) }
    payload.benefit = { id:null, sequence, due_at:now }
    payload.evaluation = { id:null, scores, primary_fatigue:fatigue, tied_fatigues:[fatigue] }
  }
  let success = false
  let failure = ''
  try {
    const response = await fetch(target.href, {
      method:'POST',headers:{'Content-Type':'application/json','X-Arqpausa-Event':event,'X-Idempotency-Key':key,
        ...(Deno.env.get('N8N_WEBHOOK_SECRET') ? {'X-Webhook-Secret':Deno.env.get('N8N_WEBHOOK_SECRET')!} : {})},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(15000),redirect:'error',
    })
    if (!response.ok) throw new Error(`O n8n respondeu HTTP ${response.status}. Confira a execução do fluxo.`)
    const confirmation = await response.json().catch(()=>null)
    if (confirmation?.sent !== true) throw new Error('O n8n recebeu o teste, mas não confirmou o e-mail. Após enviar pelo Gmail, responda {"sent":true}.')
    success = true
  } catch(error) {
    failure = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      ? 'O n8n não confirmou o envio a tempo. Confira a execução no n8n antes de repetir o teste.'
      : error instanceof TypeError ? 'Não foi possível conectar ao n8n. Confira a URL de produção e se o workflow está publicado.'
      : error instanceof Error ? error.message : 'Não foi possível chamar o webhook de produção.'
  }
  // Final statuses only: test deliveries never enter the automatic retry queue.
  const logged = await serviceFetch('automation_webhook_deliveries', {
    method:'POST',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},
    body:JSON.stringify({config_id:config.id,event_type:event,event_key:key,payload,webhook_url:target.href,scheduled_for:now,
      status:success?'sent':'failed',attempt_count:1,delivered_at:success?new Date().toISOString():null,error_message:failure||null}),
  }).catch(()=>null)
  if (!success) throw new PlanTestError(failure, 502)
  return { success:true,event_key:key,logged:Boolean(logged?.ok),message:`O n8n confirmou o envio de teste para ${email}.${logged?.ok?'':' Não foi possível registrar o teste no histórico.'}` }
}

// A disposable test cycle uses the real durable delivery queue and minute cron.
// It has no payment order, enrollment, credits or customer evaluation.
async function scheduleNotebookTest(body: Row, admin: Row, plan: Row, config: Row, target: URL, email: string) {
  const cycle = String(body.test_cycle_id || '')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cycle)) throw new PlanTestError('Identificador do ciclo de teste inválido.')
  const prefix = `test-cycle:${cycle}:`
  const existingPath = `automation_webhook_deliveries?config_id=eq.${config.id}&event_key=like.${encodeURIComponent(prefix + '*')}&select=id,status,scheduled_for,payload&order=scheduled_for.asc`
  const summarize = (records: Row[]) => ({
    success: true, scheduled: true, cycle_id: cycle,
    schedule: records.map(item => ({ sequence: item.payload.test.sequence, notebook_id: item.payload.notebook.id,
      title: item.payload.notebook.title, scheduled_for: item.scheduled_for, status: item.status })),
    message: `Ciclo de teste agendado para ${email}: três cadernos, com intervalo de dois minutos. Acompanhe os horários e as confirmações em Webhooks → Últimos envios.`,
  })
  const existing = await rows(existingPath)
  if (existing.length) {
    if (existing.length !== 3 || existing.some((item: Row) => item.payload?.test?.requested_by !== admin.id || item.payload?.user?.email !== email || item.payload?.plan?.id !== plan.id)) {
      throw new PlanTestError('Este identificador já pertence a outro teste.', 409)
    }
    return summarize(existing)
  }
  const pending = await rows(`automation_webhook_deliveries?payload->>source=eq.admin_scheduled_plan_test&payload->test->>requested_by=eq.${encodeURIComponent(admin.id)}&status=in.(pending,processing)&select=id&limit=1`)
  if (pending.length) throw new PlanTestError('Já existe um ciclo de teste automático em andamento. Aguarde a conclusão em Webhooks → Últimos envios.', 409)

  const maxima: Row = { mental:80, fisico:80, emocional:80, sensorial:80, social:80, criativo:90, espiritual:50 }
  const fatigue = String(body.fatigue || 'mental')
  if (!Object.hasOwn(maxima, fatigue)) throw new PlanTestError('Escolha um cansaço válido.')
  const scores = Object.fromEntries(Object.entries(maxima).map(([key, max]) => [key, key === fatigue ? max : Math.round(Number(max) / 4)]))
  const reserved: number[] = []
  const notebooks: Row[] = []
  for (let slot = 1; slot <= 3; slot++) {
    const response = await serviceFetch('rpc/choose_plan_notebook', { method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({rules:plan.notebook_rules,slot_number:slot,scores,reserved}) })
    if (!response?.ok) throw new PlanTestError('Não foi possível preparar a trilha do teste.', 500)
    const id = Number(await response.json())
    if (!id || reserved.includes(id)) throw new PlanTestError('A trilha não possui três cadernos diferentes disponíveis.')
    const asset = (await rows(`notebook_assets?id=eq.${id}&select=*&limit=1`))[0]
    if (!asset || (!asset.storage_path && !asset.asset_url)) throw new PlanTestError(`Anexe o PDF do envio ${slot} antes de agendar o teste.`)
    reserved.push(id)
    notebooks.push({id, title:asset.title})
  }
  const start = Date.now()
  const deliveries = notebooks.map((notebook, index) => {
    const sequence = index + 1
    const due = new Date(start + sequence * 120000).toISOString()
    const key = prefix + sequence
    return { config_id:config.id, event_type:'notebook_due', event_key:key, webhook_url:target.href,
      status:'pending', scheduled_for:due, attempt_count:0,
      payload:{ event:'notebook_due', event_key:key, occurred_at:due, source:'admin_scheduled_plan_test', is_test:true,
        test:{cycle_id:cycle, sequence, total:3, interval_seconds:120, requested_by:admin.id, recipient_email:email},
        user:{id:null,email,name:'Pessoa de Teste',phone:null}, plan, notebook,
        benefit:{id:null,sequence,due_at:due}, evaluation:{id:null,scores,primary_fatigue:fatigue,tied_fatigues:[fatigue]} },
    }
  })
  const inserted = await serviceFetch('automation_webhook_deliveries', { method:'POST',
    headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(deliveries) })
  if (inserted?.status === 409) {
    const retry = await rows(existingPath)
    if (retry.length !== 3 || retry.some((item: Row) => item.payload?.test?.requested_by !== admin.id || item.payload?.user?.email !== email || item.payload?.plan?.id !== plan.id)) {
      throw new PlanTestError('Não foi possível confirmar o agendamento do ciclo. Confira o histórico antes de tentar novamente.', 409)
    }
    return summarize(retry)
  }
  if (!inserted?.ok) throw new PlanTestError('Não foi possível agendar o ciclo de teste.', 500)
  return summarize(await inserted.json())
}
