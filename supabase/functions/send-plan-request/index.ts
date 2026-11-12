// Edge Function: send-plan-request
// Recebe os dados do formulário "Plano de Ação" e envia por email via SMTP (Hostinger).
// Registra a solicitação na tabela contact_requests e agenda as automações.
//
// Secrets necessários (configurados no Supabase):
//   SMTP_HOST      -> servidor SMTP. Hostinger: "smtp.hostinger.com" (ou "smtp.titan.email" se for Titan)
//   SMTP_PORT      -> porta. Normalmente 465 (SSL). Pode ser 587 (STARTTLS).
//   SMTP_USER      -> a caixa de email criada na Hostinger (também é o remetente), ex: plano@dominio.com
//   SMTP_PASSWORD  -> a senha dessa caixa de email
//   MAIL_TO        -> (opcional) email que recebe; default abaixo
// Variáveis locais de teste, não configurar em produção:
//   LOCAL_DEV_ALLOW_UNAUTHENTICATED=true
//   LOCAL_DEV_SKIP_EMAIL_DELIVERY=true
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são injetadas automaticamente pelo runtime.

import { serve } from "https://deno.land/std@0.208.0/http/server.ts"
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts"
import {
  enqueueConfiguredWebhooks,
  logAutomationEvent,
  processDueWebhookDeliveries,
  serviceFetch,
} from "../_shared/automation-webhooks.ts"

const DEFAULT_TO = "roselli.carolina@gmail.com"
const SUBJECT = "Nova solicitação de plano personalizado - Arquitetura da Pausa"
const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:4173",
  "https://arquiteturadapausa.com",
  "https://www.arquiteturadapausa.com",
  "https://app.arquiteturadapausa.com",
]

const allowedOrigins = () =>
  (Deno.env.get("ALLOWED_ORIGINS") ?? DEFAULT_ALLOWED_ORIGINS.join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)

const isAllowedOrigin = (req: Request) => {
  const origin = req.headers.get("Origin")
  return !origin || allowedOrigins().includes(origin)
}

const corsHeaders = (req: Request) => {
  const origin = req.headers.get("Origin")
  const allowOrigin = origin && allowedOrigins().includes(origin)
    ? origin
    : DEFAULT_ALLOWED_ORIGINS[0]

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  }
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  })

const textValue = (value: unknown, maxLength: number) =>
  String(value ?? "").trim().slice(0, maxLength)

const uuidValue = (value: unknown) => {
  const text = textValue(value, 80)
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)
    ? text
    : null
}

const escapeHtml = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

const getUserMetadata = (user: Record<string, unknown>) => {
  const userMetadata = user.user_metadata
  if (userMetadata && typeof userMetadata === "object") return userMetadata as Record<string, unknown>

  const rawMetadata = user.raw_user_meta_data
  if (rawMetadata && typeof rawMetadata === "object") return rawMetadata as Record<string, unknown>

  return {}
}

const dispatchPlanRequestWebhook = async (
  eventPayload: Record<string, unknown>,
  userId?: string | null,
  userEmail?: string | null,
  eventKey?: string | null,
) => {
  const eventType = String(eventPayload.event || 'plan_requested')

  try {
    const loggedEvent = await logAutomationEvent({
      eventType,
      source: "send-plan-request",
      eventKey: eventKey ?? null,
      userId,
      userEmail,
      payload: eventPayload,
      deliveryStatus: "pending",
    })

    await enqueueConfiguredWebhooks({
      eventType,
      eventKey: eventKey ?? null,
      eventId: loggedEvent?.id ?? null,
      payload: eventPayload,
    })

    await processDueWebhookDeliveries(20)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.warn("Falha ao agendar webhook de plano (ignorado):", message)
  }
}

const getAuthenticatedUser = async (req: Request) => {
  const authHeader = req.headers.get("Authorization") ?? ""
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim()
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
  const allowLocalUnauthenticated = Deno.env.get("LOCAL_DEV_ALLOW_UNAUTHENTICATED") === "true"

  if (!jwt || (anonKey && jwt === anonKey)) {
    if (allowLocalUnauthenticated) {
      return {
        id: "00000000-0000-0000-0000-000000000000",
        email: "local-dev@arquiteturadapausa.test",
        user_metadata: { full_name: "Usuário Local de Teste" },
      }
    }
    return null
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!SUPABASE_URL || !SERVICE_KEY) {
    if (allowLocalUnauthenticated) {
      return {
        id: "00000000-0000-0000-0000-000000000000",
        email: "local-dev@arquiteturadapausa.test",
        user_metadata: { full_name: "Usuário Local de Teste" },
      }
    }
    throw new Error("Configuração Supabase ausente no servidor.")
  }

  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${jwt}`,
    },
  })

  if (!response.ok) return null
  return response.json()
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: isAllowedOrigin(req) ? 200 : 403, headers: corsHeaders(req) })
  }
  if (!isAllowedOrigin(req)) return json(req, { error: "Origem não permitida." }, 403)
  if (req.method !== "POST") return json(req, { error: "Método não permitido." }, 405)

  try {
    const user = await getAuthenticatedUser(req)
    if (!user) return json(req, { error: "Usuário não autenticado." }, 401)

    const payload = await req.json()
    const nome = textValue(payload.nome, 120)
    const email = textValue(payload.email, 254).toLowerCase()
    const telefone = textValue(payload.telefone, 30)
    const mensagem = textValue(payload.mensagem, 1000)
    let evaluationId = uuidValue(payload.evaluation_id)
    const requestedPlanId = uuidValue(payload.requested_plan_id)
    if (payload.requested_plan_id && !requestedPlanId) return json(req, { error: 'Plano informado é inválido.' }, 400)
    let requestedPlan: Record<string, unknown> | null = null
    if (requestedPlanId) {
      const response = await serviceFetch(`plans?id=eq.${requestedPlanId}&is_active=eq.true&sale_mode=eq.application&select=id,name,slug&limit=1`)
      if (!response?.ok) throw new Error('Não foi possível validar o plano.')
      const plans = await response.json()
      requestedPlan = plans[0] || null
      if (!requestedPlan) return json(req, { error: 'Plano de mentoria indisponível.' }, 400)
    }
    if (!evaluationId && !requestedPlanId && !payload.evaluation_id) {
      const response = await serviceFetch(`evaluations?user_id=eq.${encodeURIComponent(String(user.id))}&status=eq.completed&select=id&order=created_at.desc&limit=1`)
      if (!response?.ok) throw new Error('Não foi possível vincular a avaliação.')
      evaluationId = (await response.json())[0]?.id || null
    }

    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    const phoneDigits = telefone.replace(/\D/g, "")

    if (!nome || !email || !telefone) {
      return json(req, { error: "Preencha nome, email e telefone." }, 400)
    }
    if (!emailOk || phoneDigits.length < 8) {
      return json(req, { error: "Informe um email e telefone válidos." }, 400)
    }

    if (payload.evaluation_id && !evaluationId) {
      return json(req, { error: "Avaliação informada é inválida." }, 400)
    }

    if (evaluationId && typeof user.id === "string") {
      const evaluationResponse = await serviceFetch(
        `evaluations?id=eq.${encodeURIComponent(evaluationId)}&user_id=eq.${encodeURIComponent(user.id)}&select=id&limit=1`,
        { method: "GET" },
      )

      if (!evaluationResponse?.ok) {
        return json(req, { error: "Não foi possível validar a avaliação informada." }, 500)
      }

      const evaluationRows = await evaluationResponse.json().catch(() => [])
      if (!Array.isArray(evaluationRows) || evaluationRows.length === 0) {
        return json(req, { error: "Avaliação não encontrada para este usuário." }, 403)
      }
    }

    const SMTP_HOST = Deno.env.get("SMTP_HOST") ?? "smtp.hostinger.com"
    const SMTP_PORT = Number(Deno.env.get("SMTP_PORT") ?? "465")
    const SMTP_USER = Deno.env.get("SMTP_USER")
    const SMTP_PASSWORD = Deno.env.get("SMTP_PASSWORD")
    const MAIL_TO = Deno.env.get("MAIL_TO") ?? DEFAULT_TO
    const skipEmailDelivery = Deno.env.get("LOCAL_DEV_SKIP_EMAIL_DELIVERY") === "true" || !SMTP_USER || !SMTP_PASSWORD

    const linha = (label: string, valor: string) =>
      `<tr>
         <td style="padding:10px 16px; background:#f7f3ec; font-weight:bold; color:#004b4c; width:150px; border-bottom:1px solid #ece5d8;">${label}</td>
         <td style="padding:10px 16px; color:#1f2937; border-bottom:1px solid #ece5d8;">${valor || "—"}</td>
       </tr>`

    const html = `
      <div style="background:#fcfaf5; padding:32px; font-family:Arial,Helvetica,sans-serif;">
        <div style="max-width:560px; margin:0 auto; background:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #ece5d8;">
          <div style="background:#004b4c; padding:24px 32px;">
            <h1 style="margin:0; color:#ffffff; font-size:18px; letter-spacing:0.5px;">Arquitetura da Pausa</h1>
            <p style="margin:6px 0 0; color:#1ed7a4; font-size:13px; font-weight:bold;">Nova solicitação de plano personalizado</p>
          </div>
          <div style="padding:28px 32px;">
            <p style="margin:0 0 20px; color:#4a5568; font-size:14px;">Um usuário concluiu a reflexão e solicitou um plano de ação personalizado. Dados de contato:</p>
            <table style="width:100%; border-collapse:collapse; font-size:14px; border:1px solid #ece5d8; border-radius:8px; overflow:hidden;">
              ${linha("Nome", escapeHtml(nome))}
              ${linha("E-mail", escapeHtml(email))}
              ${linha("Telefone", escapeHtml(telefone))}
              ${linha("Mensagem", escapeHtml(mensagem))}
            </table>
            <p style="margin:24px 0 0; font-size:12px; color:#9ca3af;">Enviado automaticamente pelo app Arquitetura da Pausa. Responda este email para falar direto com a pessoa.</p>
          </div>
        </div>
      </div>
    `

    const texto =
      `Nova solicitação de plano personalizado - Arquitetura da Pausa\n\n` +
      `Nome: ${nome}\nE-mail: ${email}\nTelefone: ${telefone}\nMensagem: ${mensagem || "—"}\n`

    if (skipEmailDelivery) {
      console.info('Aviso SMTP desativado; a solicitação segue para registro e automação.')
    } else {
      // Envia o email via SMTP (Hostinger)
      const client = new SMTPClient({
        connection: {
          hostname: SMTP_HOST,
          port: SMTP_PORT,
          tls: SMTP_PORT === 465, // 465 = SSL implícito; 587 = STARTTLS
          auth: { username: SMTP_USER, password: SMTP_PASSWORD },
        },
      })

      try {
        await client.send({
          from: `Arquitetura da Pausa <${SMTP_USER}>`,
          to: MAIL_TO,
          replyTo: email,
          subject: requestedPlanId ? 'Nova solicitação de avaliação inicial da mentoria' : SUBJECT,
          content: texto,
          html,
        })
      } catch (emailError) {
        console.warn('Aviso por email indisponível; a solicitação será registrada para automação.', emailError)
      } finally {
        await client.close().catch(() => {})
      }
    }

    // A mentoria é uma aplicação própria e não solicita o plano personalizado da avaliação.
    let contactRequestId: string | null = null
    const requestedAt = new Date().toISOString()
    try {
      const SUPABASE_URL = Deno.env.get("SUPABASE_URL")
      const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
      if (SUPABASE_URL && SERVICE_KEY) {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/contact_requests`, {
          method: "POST",
          headers: {
            apikey: SERVICE_KEY,
            Authorization: `Bearer ${SERVICE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify({
            user_id: typeof user.id === "string" ? user.id : null,
            evaluation_id: evaluationId,
            requested_plan_id: requestedPlanId,
            request_kind: requestedPlanId ? 'mentorship_application' : 'personalized_plan',
            nome,
            email,
            telefone,
            mensagem: mensagem || null,
          }),
        })

        if (response.ok) {
          const rows = await response.json().catch(() => [])
          contactRequestId = Array.isArray(rows) && rows.length > 0 && typeof rows[0]?.id === "string"
            ? rows[0].id
            : null
        } else {
          const details = await response.text().catch(() => "")
          throw new Error(`Falha ao registrar solicitação: ${response.status} ${details.slice(0,100)}`)
        }

        if (evaluationId && !requestedPlanId) {
          await fetch(`${SUPABASE_URL}/rest/v1/evaluations?id=eq.${encodeURIComponent(evaluationId)}`, {
            method: "PATCH",
            headers: {
              apikey: SERVICE_KEY,
              Authorization: `Bearer ${SERVICE_KEY}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: JSON.stringify({
              plan_requested_at: requestedAt,
              plan_request_id: contactRequestId,
            }),
          })
        }
      }
    } catch (e) {
      throw e
    }

    const userMetadata = getUserMetadata(user)
    const eventPayload = {
      event: requestedPlanId ? 'mentorship_application' : 'plan_requested',
      requested_plan: requestedPlan,
      source: "arq_pausa_app",
      occurred_at: new Date().toISOString(),
      request_id: crypto.randomUUID(),
      evaluation: {
        id: evaluationId,
        plan_requested_at: evaluationId && !requestedPlanId ? requestedAt : null,
      },
      user: {
        id: user.id ?? null,
        email: user.email ?? email,
        name: userMetadata.full_name ?? userMetadata.name ?? nome,
        phone: userMetadata.phone ?? telefone,
      },
      contact: {
        nome,
        email,
        telefone,
        mensagem,
        has_message: mensagem.length > 0,
      },
      plan_request: {
        id: contactRequestId,
        evaluation_id: evaluationId,
      },
      routing: {
        notify_owner: true,
        manual_review_required: mensagem.length > 0,
        automatic_reply_allowed: mensagem.length === 0,
      },
    }

    await dispatchPlanRequestWebhook(
      eventPayload,
      typeof user.id === "string" ? user.id : null,
      typeof user.email === "string" ? user.email : email,
      requestedPlanId ? `mentorship_application:${contactRequestId}` : evaluationId ? `plan_requested:${evaluationId}` : null,
    )

    return json(req, { success: true })
  } catch (err) {
    console.error("Erro interno:", err)
    return json(req, { error: "Erro interno ao processar a solicitação." }, 500)
  }
})
