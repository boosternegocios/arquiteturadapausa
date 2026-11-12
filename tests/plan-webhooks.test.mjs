import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stripTypeScriptTypes } from 'node:module'
import { readFile } from 'node:fs/promises'
import { planPaymentTerms } from '../supabase/functions/_shared/plan-payments.ts'
import { processDueWebhookDeliveries } from '../supabase/functions/_shared/automation-webhooks.ts'

test('payment and automation Edge Function sources parse as TypeScript', async () => {
  for (const name of ['create-payment-order','create-payment-preference','process-card-payment','process-pix-payment','mercado-pago-webhook','send-plan-request','process-automation-webhooks']) {
    stripTypeScriptTypes(await readFile(new URL(`../supabase/functions/${name}/index.ts`,import.meta.url),'utf8'))
  }
})

test('checkout derives amounts from server plan; application is never a purchase', () => {
  const plan = { amount_cents: 26000, installment_count: 3, installment_amount_cents: 8900 }
  assert.equal(planPaymentTerms(plan, 'cash').amountCents,26000)
  assert.equal(planPaymentTerms(plan, 'installments').amountCents,26700)
  assert.throws(() => planPaymentTerms({ ...plan, sale_mode: 'application' }, 'cash'))
  assert.throws(() => planPaymentTerms(plan,'arbitrary'))
})

test('webhook dispatch validates cancellation, reports normalized fatigue and retries failures', async () => {
  const originalFetch = globalThis.fetch
  const originalDeno = globalThis.Deno
  globalThis.Deno = { env: { get: key => ({ SUPABASE_URL: 'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-key' })[key] } }
  try {
    for (const [cancelled,fail,status,confirmation] of [[true,false,'skipped',true],[false,false,'sent',true],[false,true,'pending',false],[false,false,'pending',false]]) {
      const updates = []
      const posted = []
      globalThis.fetch = async (url, init = {}) => {
        if (url.includes('claim_webhook_deliveries')) return Response.json([{ id: 'delivery-1',event_key:'benefit-1',event_type:'notebook_due',attempt_count:0,webhook_url:'https://n8n.invalid/test',payload:{ enrollment:{ id:'cycle-1' }, notebook:{id:9,title:'Cansaço Físico'}, evaluation:{ scores:{ fisico:80,criativo:90,espiritual:25 } } } }])
        if (url.includes('plan_enrollments')) return Response.json([{ status: cancelled ? 'cancelled' : 'active' }])
        if (url.includes('automation_webhook_deliveries')) { updates.push(JSON.parse(init.body)); return new Response(null,{status:204}) }
        if (url.includes('notebook_assets')) return Response.json([{asset_url:'https://material.invalid/caderno-9.html'}])
        if (url.startsWith('https://n8n.invalid')) { posted.push(JSON.parse(init.body)); assert.equal(init.headers['X-Idempotency-Key'],'benefit-1'); return Response.json({sent:confirmation},{status:fail ? 503 : 200}) }
        throw new Error(`Unexpected request: ${url}`)
      }
      await processDueWebhookDeliveries()
      assert.equal(updates.at(-1).status,status)
      assert.equal(posted.length,cancelled ? 0 : 1)
      if (posted.length) {
        assert.deepEqual(posted[0].evaluation.tied_fatigues,['fisico','criativo'])
        assert.equal(posted[0].notebook.asset_url,'https://material.invalid/caderno-9.html')
      }
    }
  } finally { globalThis.fetch = originalFetch; globalThis.Deno = originalDeno }
})
