import { notebookDeliveryAsset } from './notebook-assets.ts'

type JsonRecord = Record<string, unknown>

export type AutomationEventLog = {
  id?: string
  event_type?: string
  event_key?: string | null
}

type WebhookConfig = {
  id: string
  event_type: string
  webhook_url: string
  delay_seconds: number | null
  is_active: boolean
}

type WebhookDelivery = {
  id: string
  event_id: string | null
  event_type: string
  event_key: string | null
  webhook_url: string
  payload: JsonRecord
  attempt_count: number | null
}

export const serviceFetch = async (path: string, init: RequestInit = {}) => {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  if (!SUPABASE_URL || !SERVICE_KEY) return null

  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      ...(init.headers || {}),
    },
  })
}

const postWithTimeout = async (url: string, init: RequestInit, timeoutMs = 10000) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timeout)
  }
}

const updateDelivery = async (deliveryId: string, payload: JsonRecord) => {
  await serviceFetch(`automation_webhook_deliveries?id=eq.${encodeURIComponent(deliveryId)}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      ...payload,
      updated_at: new Date().toISOString(),
    }),
  })
}

export const findExistingEvent = async (eventKey: string) => {
  const response = await serviceFetch(
    `automation_events?event_key=eq.${encodeURIComponent(eventKey)}&select=id,event_key&limit=1`,
    { method: "GET" },
  )
  if (!response?.ok) return null
  const rows = await response.json().catch(() => [])
  return Array.isArray(rows) && rows.length > 0 ? rows[0] as AutomationEventLog : null
}

export const logAutomationEvent = async (params: {
  eventType: string
  eventKey?: string | null
  source: string
  userId?: string | null
  userEmail?: string | null
  payload: JsonRecord
  deliveryStatus?: "pending" | "sent" | "failed" | "skipped"
  deliveryTarget?: string | null
  deliveredAt?: string | null
  errorMessage?: string | null
}) => {
  try {
    const response = await serviceFetch("automation_events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        event_type: params.eventType,
        event_key: params.eventKey ?? null,
        source: params.source,
        user_id: params.userId ?? null,
        user_email: params.userEmail ?? null,
        payload: params.payload,
        delivery_status: params.deliveryStatus ?? "pending",
        delivery_target: params.deliveryTarget ?? "webhook_config",
        delivered_at: params.deliveredAt ?? null,
        error_message: params.errorMessage ?? null,
      }),
    })

    if (!response?.ok) return null
    const rows = await response.json().catch(() => [])
    return Array.isArray(rows) && rows.length > 0 ? rows[0] as AutomationEventLog : null
  } catch (e) {
    console.warn("Falha ao registrar evento de automação (ignorado):", e)
    return null
  }
}

const fetchActiveConfigs = async (eventType: string) => {
  const response = await serviceFetch(
    `automation_webhook_configs?event_type=eq.${encodeURIComponent(eventType)}&is_active=eq.true&webhook_url=not.is.null&select=*`,
    { method: "GET" },
  )
  if (!response?.ok) return []
  const rows = await response.json().catch(() => [])
  return Array.isArray(rows) ? rows as WebhookConfig[] : []
}

const buildScheduledDate = (delaySeconds: number | null | undefined) => {
  const safeDelay = Math.max(0, Number(delaySeconds) || 0)
  return new Date(Date.now() + safeDelay * 1000).toISOString()
}

export const enqueueConfiguredWebhooks = async (params: {
  eventType: string
  eventKey?: string | null
  eventId?: string | null
  payload: JsonRecord
}) => {
  const configs = await fetchActiveConfigs(params.eventType)
  let queued = 0

  for (const config of configs) {
    const response = await serviceFetch("automation_webhook_deliveries", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        config_id: config.id,
        event_id: params.eventId ?? null,
        event_type: params.eventType,
        event_key: params.eventKey ?? null,
        payload: params.payload,
        webhook_url: config.webhook_url,
        scheduled_for: buildScheduledDate(config.delay_seconds),
        status: "pending",
      }),
    })

    if (response?.ok) queued += 1
    if (response && !response.ok && response.status !== 409) {
      const details = await response.text().catch(() => "")
      console.warn("Falha ao agendar webhook:", response.status, details)
    }
  }

  return queued
}

const getEvaluationStatus = async (evaluationId: string) => {
  const response = await serviceFetch(
    `evaluations?id=eq.${encodeURIComponent(evaluationId)}&select=id,status&limit=1`,
    { method: "GET" },
  )
  if (!response?.ok) return null
  const rows = await response.json().catch(() => [])
  return Array.isArray(rows) && rows.length > 0 ? rows[0]?.status as string | null : null
}

const hasPlanRequestForEvaluation = async (evaluationId: string) => {
  const evaluationResponse = await serviceFetch(
    `evaluations?id=eq.${encodeURIComponent(evaluationId)}&select=id,plan_requested_at,plan_request_id&limit=1`,
    { method: "GET" },
  )

  if (!evaluationResponse?.ok) throw new Error('Não foi possível consultar a solicitação de plano da avaliação.')
  if (evaluationResponse.ok) {
    const rows = await evaluationResponse.json().catch(() => [])
    const evaluation = Array.isArray(rows) && rows.length > 0 ? rows[0] as JsonRecord : null
    if (!evaluation) throw new Error('Autoavaliação não encontrada para verificar a solicitação de plano.')
    if (evaluation?.plan_requested_at || evaluation?.plan_request_id) return true
  }

  const requestResponse = await serviceFetch(
    `contact_requests?evaluation_id=eq.${encodeURIComponent(evaluationId)}&select=id&limit=1`,
    { method: "GET" },
  )

  if (!requestResponse?.ok) throw new Error('Não foi possível consultar as solicitações de plano.')
  const requestRows = await requestResponse.json().catch(() => [])
  return Array.isArray(requestRows) && requestRows.length > 0
}

const getNestedPayload = (delivery: WebhookDelivery) => {
  const payload = delivery.payload && typeof delivery.payload === "object" ? delivery.payload : {}
  const nested = payload.payload
  return nested && typeof nested === "object" ? nested as JsonRecord : {}
}

export const processDueWebhookDeliveries = async (limit = 30) => {
  const response = await serviceFetch('rpc/claim_webhook_deliveries', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_limit: limit }),
  })

  if (!response?.ok) {
    const details = await response?.text().catch(() => "")
    throw new Error(`Não foi possível buscar webhooks pendentes. ${details}`)
  }

  const deliveries = await response.json().catch(() => []) as WebhookDelivery[]
  const secret = Deno.env.get("N8N_WEBHOOK_SECRET")
  let sent = 0
  let failed = 0
  let skipped = 0

  for (const delivery of deliveries) {
    const attemptCount = Number(delivery.attempt_count || 0) + 1

    try {
      if (delivery.payload?.enrollment) {
        const enrollment = delivery.payload.enrollment as JsonRecord
        const enrollmentResponse = await serviceFetch(`plan_enrollments?id=eq.${encodeURIComponent(String(enrollment.id))}&select=status,order_id&limit=1`)
        if (!enrollmentResponse?.ok) throw new Error('Não foi possível validar o ciclo.')
        const enrollments = await enrollmentResponse.json()
        if (enrollments[0]?.status !== 'active') {
          skipped += 1
          await updateDelivery(delivery.id, { status: 'skipped', error_message: 'Ciclo cancelado.', delivered_at: new Date().toISOString() })
          continue
        }
        const evaluation = delivery.payload.evaluation as JsonRecord | undefined
        const scores = (evaluation?.scores || {}) as JsonRecord
        const maxima: Record<string, number> = { mental: 80, fisico: 80, emocional: 80, sensorial: 80, social: 80, criativo: 90, espiritual: 50 }
        const ranked = Object.entries(maxima).filter(([key]) => typeof scores[key] === 'number')
          .map(([key, max]) => ({ category: key, percent: Math.min(100, Math.max(0, Math.round(Number(scores[key]) / max * 100))) }))
          .sort((a,b) => b.percent-a.percent)
        const top = ranked[0]
        delivery.payload.evaluation = { ...evaluation, primary_fatigue: top?.category || null, tied_fatigues: top ? ranked.filter(item => item.percent === top.percent).map(item => item.category) : [] }
        delivery.payload.delivery_id = delivery.id
      }
      if (delivery.event_type === "assessment_draft_stale") {
        const nestedPayload = getNestedPayload(delivery)
        const evaluationId = typeof nestedPayload.evaluation_id === "string" ? nestedPayload.evaluation_id : null
        const status = evaluationId ? await getEvaluationStatus(evaluationId) : null

        if (status !== "draft") {
          skipped += 1
          await updateDelivery(delivery.id, {
            status: "skipped",
            attempt_count: attemptCount,
            delivered_at: new Date().toISOString(),
            error_message: status ? "A avaliação já não está mais em rascunho." : "Avaliação não encontrada.",
          })
          continue
        }
      }

      if (delivery.event_type === "fatigue_assessment_completed") {
        const nestedPayload = getNestedPayload(delivery)
        const evaluationId = typeof nestedPayload.evaluation_id === "string" ? nestedPayload.evaluation_id : null
        if (!evaluationId) throw new Error('Evento de conclusão sem identificação da autoavaliação.')
        const hasPlanRequest = await hasPlanRequestForEvaluation(evaluationId)

        if (hasPlanRequest) {
          skipped += 1
          await updateDelivery(delivery.id, {
            status: "skipped",
            attempt_count: attemptCount,
            delivered_at: new Date().toISOString(),
            error_message: "Plano personalizado já solicitado para esta autoavaliação.",
          })
          continue
        }
      }

      if (delivery.event_type === 'notebook_due' && delivery.payload.notebook) {
        const notebook = delivery.payload.notebook as JsonRecord
        const linkResponse = await serviceFetch(`notebook_assets?id=eq.${encodeURIComponent(String(notebook.id))}&select=asset_url,storage_path,file_name`)
        if (!linkResponse?.ok) throw new Error('Não foi possível consultar o link do caderno.')
        const links = await linkResponse.json()
        if (!links[0]) throw new Error('Caderno não encontrado no acervo.')
        delivery.payload.notebook = { ...notebook, ...await notebookDeliveryAsset(links[0]) }
      }

      const webhookResponse = await postWithTimeout(delivery.webhook_url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Arqpausa-Event": delivery.event_type,
          "X-Idempotency-Key": delivery.event_key || delivery.id,
          ...(secret ? { "X-Webhook-Secret": secret } : {}),
        },
        body: JSON.stringify(delivery.payload),
      })

      if (!webhookResponse.ok) {
        const details = await webhookResponse.text().catch(() => "")
        throw new Error(`Webhook respondeu ${webhookResponse.status}: ${details.slice(0, 300)}`)
      }

      if (delivery.event_type === 'notebook_due' && delivery.payload.notebook) {
        const confirmation = await webhookResponse.json().catch(() => null)
        if (confirmation?.sent !== true) throw new Error('O n8n ainda não confirmou o envio do caderno (sent: true).')
      }

      sent += 1
      await updateDelivery(delivery.id, {
        status: "sent",
        payload: delivery.payload,
        attempt_count: attemptCount,
        delivered_at: new Date().toISOString(),
        error_message: null,
      })
    } catch (error) {
      failed += 1
      const message = error instanceof Error ? error.message : String(error)
      await updateDelivery(delivery.id, {
        status: attemptCount < 5 ? 'pending' : 'failed',
        scheduled_for: new Date(Date.now() + Math.min(3600, 60 * 2 ** attemptCount) * 1000).toISOString(),
        attempt_count: attemptCount,
        error_message: message,
      })
    }
  }

  return {
    processed: deliveries.length,
    sent,
    failed,
    skipped,
  }
}
