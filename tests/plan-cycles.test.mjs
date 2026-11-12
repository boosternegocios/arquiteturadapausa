import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { cyclePayloadFromForm, emptyCycleFields } from '../src/lib/planCatalog.js'
import { planTemplates } from '../src/lib/planTemplates.js'
import { notebookRulesPreset } from '../src/lib/notebooks.js'

test('form validates installments, notebook duration and session month', () => {
  assert.throws(() => cyclePayloadFromForm({ ...emptyCycleFields, installment_count: '3' }))
  assert.throws(() => cyclePayloadFromForm({ ...emptyCycleFields, notebook_count: '3', duration_months: '2' }))
  assert.throws(() => cyclePayloadFromForm({ ...emptyCycleFields, session_month: '6', duration_months: '3' }))
  const p = cyclePayloadFromForm({ ...emptyCycleFields, duration_months: '3', notebook_count: '3', installment_count: '3', installment_price: '89,00' })
  assert.equal(p.installment_amount_cents * p.installment_count, 26700)
})

test('cycles: approval, scheduled credits, notebook diagnosis, isolation, cancellation and delivery claims', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE TABLE public.admins(email text);
      CREATE TABLE public.evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,status text,created_at timestamptz DEFAULT now(),scores jsonb);
    `)
    for (const name of ['20260918010000_add_mercado_pago_payments.sql', '20260918030000_add_plan_support.sql', '20260918000000_add_automation_events.sql', '20261008030000_add_webhook_automation_configs.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    }
    await db.exec(await readFile(new URL('../supabase/contact_requests.sql', import.meta.url), 'utf8'))
    await db.exec("INSERT INTO plans(slug,name,evaluation_credits,amount_cents) VALUES('legacy','Plano existente',1,3000)")
    await db.exec(await readFile(new URL('../supabase/migrations/20261103010000_plan_cycles.sql', import.meta.url), 'utf8'))
    await db.exec(await readFile(new URL('../supabase/migrations/20261104010000_notebook_tracks.sql', import.meta.url), 'utf8'))
    const form = planTemplates.find(template => template.slug === 'diagnostico-pontual')
    const payload = {
      ...cyclePayloadFromForm(form),
      name: form.name, slug: form.slug, description: form.description,
      evaluation_credits: Number(form.evaluation_credits), amount_cents: Number(form.price) * 100,
      currency: 'BRL', mercado_pago_title: form.name, sort_order: 1, is_active: form.is_active,
    }
    const fields = Object.keys(payload)
    const { rows: [savedPlan] } = await db.query(
      `INSERT INTO plans (${fields.join(', ')}) VALUES (${fields.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING amount_cents, evaluation_credits, is_active, benefits`,
      Object.values(payload).map(value => Array.isArray(value) ? JSON.stringify(value) : value),
    )
    assert.equal(savedPlan.amount_cents, 6700)
    assert.equal(savedPlan.evaluation_credits, 1)
    assert.equal(savedPlan.is_active, false)
    assert.equal(savedPlan.benefits.length, 2)
    assert.equal((await db.query("SELECT amount_cents FROM plans WHERE slug='legacy'")).rows[0].amount_cents, 3000)
    const user = '00000000-0000-4000-8000-000000000001'
    const order = '00000000-0000-4000-8000-000000000002'
    const plan = { name: 'Trimestral', sale_mode: 'purchase', duration_months: 3, evaluation_interval_days: 30, notebook_count: 3, notebook_start: 'diagnosis', group_meetings: 0 }
    await db.query('INSERT INTO auth.users VALUES($1)', [user])
    await db.query(`INSERT INTO payment_orders(id,user_id,status,amount_cents,credits_purchased,external_reference,plan_snapshot) VALUES($1,$2,'pending',26000,3,'test',$3)`, [order,user,JSON.stringify(plan)])
    const count = async (sql) => Number((await db.query(sql)).rows[0].n)
    assert.equal(await count('SELECT count(*) n FROM plan_enrollments'),0)
    await db.query(`UPDATE payment_orders SET status='approved',paid_at=now() WHERE id=$1`,[order])
    await db.query('SELECT release_plan_credits($1)',[order])
    await db.query('SELECT release_plan_credits($1)',[order])
    await db.query(`UPDATE payment_orders SET status='approved' WHERE id=$1`,[order])
    assert.equal(await count('SELECT count(*) n FROM plan_enrollments'),1)
    assert.equal(await count('SELECT count(*) n FROM evaluation_credits'),1)
    await db.query(`INSERT INTO evaluation_credits(user_id,source_order_id,source_credit_index) VALUES($1,$2,3) ON CONFLICT DO NOTHING`,[user,order])
    assert.equal(await count('SELECT count(*) n FROM evaluation_credits'),1)
    assert.equal(await count("SELECT count(*) n FROM plan_benefit_schedule WHERE kind='notebook_due' AND due_at IS NULL"),3)
    await db.exec(`UPDATE automation_webhook_configs SET is_active=true,webhook_url='https://example.invalid/n8n' WHERE event_type IN ('plan_purchased','notebook_due')`)
    await db.exec('SELECT prepare_plan_benefits()')
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='plan_purchased'"),1)
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='notebook_due'"),0)
    // An unrelated completed evaluation cannot start this cycle's notebooks.
    await db.query(`INSERT INTO evaluations(user_id,status,scores) VALUES($1,'completed','{"fisico":80}')`,[user])
    await db.exec('SELECT prepare_plan_benefits()')
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='notebook_due'"),0)
    const evaluation = (await db.query(`INSERT INTO evaluations(user_id,status,scores) VALUES($1,'completed','{"fisico":80,"criativo":90}') RETURNING id`,[user])).rows[0].id
    await db.query('UPDATE evaluation_credits SET consumed_evaluation_id=$1,status=\'consumed\' WHERE source_order_id=$2',[evaluation,order])
    await db.exec('SELECT prepare_plan_benefits(); SELECT prepare_plan_benefits();')
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='notebook_due'"),1)
    await db.exec("UPDATE plan_benefit_schedule SET due_at=now()-interval '1 second' WHERE kind='credit' AND sequence=2; SELECT prepare_plan_benefits();")
    assert.equal(await count('SELECT count(*) n FROM evaluation_credits'),2)
    const claimed = (await db.query('SELECT * FROM claim_webhook_deliveries(50)')).rows
    assert.equal(claimed.length,2)
    assert.equal((await db.query('SELECT * FROM claim_webhook_deliveries(50)')).rows.length,0)
    await db.query(`UPDATE payment_orders SET status='refunded' WHERE id=$1`,[order])
    await db.exec("UPDATE plan_benefit_schedule SET due_at=now()-interval '1 second' WHERE processed_at IS NULL; SELECT prepare_plan_benefits();")
    assert.equal(await count("SELECT count(*) n FROM plan_enrollments WHERE status='cancelled'"),1)
    assert.equal(await count("SELECT count(*) n FROM evaluation_credits WHERE status='available'"),0)
    assert.equal(await count('SELECT count(*) n FROM evaluation_credits'),2)
    // A legacy handler trying to grant future credits is blocked at the database boundary.
    await db.query(`INSERT INTO evaluation_credits(user_id,source_order_id,source_credit_index) VALUES($1,$2,3) ON CONFLICT DO NOTHING`,[user,order])
    assert.equal(await count('SELECT count(*) n FROM evaluation_credits'),2)
    const annualOrder = '00000000-0000-4000-8000-000000000003'
    const annual = { ...plan, evaluation_credits:0, duration_months:12,notebook_count:12,notebook_start:'purchase',kit_included:true,session_month:6,group_meetings:4 }
    await db.query(`INSERT INTO payment_orders(id,user_id,status,amount_cents,credits_purchased,external_reference,plan_snapshot) VALUES($1,$2,'approved',129000,0,'annual',$3)`,[annualOrder,user,JSON.stringify(annual)])
    assert.equal((await db.query('SELECT release_plan_credits($1) n',[annualOrder])).rows[0].n,0)
    assert.equal(await count("SELECT count(*) n FROM plan_benefit_schedule WHERE kind='individual_session_due'"),1)
    assert.equal(await count("SELECT count(*) n FROM plan_benefit_schedule WHERE kind='group_meeting_due'"),4)
    await db.exec("SELECT prepare_plan_benefits(); SELECT prepare_plan_benefits();")
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='notebook_due'"),2)
    const mentor = (await db.query(`INSERT INTO plans(slug,name,evaluation_credits,amount_cents,sale_mode) VALUES('mentor','Mentoria',1,400000,'application') RETURNING id`)).rows[0].id
    await db.exec("UPDATE automation_webhook_configs SET is_active=true,webhook_url='https://example.invalid/n8n' WHERE event_type='mentorship_application'")
    await db.query("INSERT INTO contact_requests(user_id,nome,email,telefone,requested_plan_id,request_kind) VALUES($1,'Teste','teste@example.com','34999999999',$2,'mentorship_application')",[user,mentor])
    assert.equal(await count("SELECT count(*) n FROM automation_events WHERE event_type='mentorship_application'"),1)
    assert.equal(await count("SELECT count(*) n FROM automation_webhook_deliveries WHERE event_type='mentorship_application'"),1)

    const scores = { mental:80,fisico:80,emocional:70,sensorial:55,social:40,criativo:30,espiritual:10 }
    const semi = notebookRulesPreset('jornada-semestral')
    const choose = async (rules, slot, radar, sent = []) => (await db.query('SELECT choose_plan_notebook($1,$2,$3,$4) AS id', [JSON.stringify(rules),slot,JSON.stringify(radar),sent])).rows[0].id
    assert.equal(await choose(semi,1,scores),10)
    assert.equal(await choose(semi,2,scores,[10]),1)
    assert.equal(await choose(semi,4,scores,[10,1,3]),9)
    assert.equal(await choose(semi,4,scores,[10,9,1,3]),11)
    assert.equal(await choose(semi,1,{ mental:80 }),null)

    const adaptive = { ...notebookRulesPreset('jornada-anual'), crisis:[6,7,8] }
    const recalibrated = { ...scores, mental:0, fisico:0, emocional:80 }
    assert.equal(await choose(adaptive,2,recalibrated,[10]),11)
    const annualSelection = []
    for (let slot = 1; slot <= 12; slot++) annualSelection.push(await choose(adaptive,slot,slot < 3 ? scores : recalibrated,annualSelection))
    assert.deepEqual([...annualSelection].sort((a,b) => a-b),[1,2,3,4,5,9,10,11,12,13,14,15])
    const trackOrder = '00000000-0000-4000-8000-000000000004'
    const track = { ...annual, evaluation_credits:6,evaluation_interval_days:60,notebook_start:'diagnosis',notebook_rules:adaptive }
    await db.query(`INSERT INTO payment_orders(id,user_id,status,amount_cents,credits_purchased,external_reference,plan_snapshot,paid_at) VALUES($1,$2,'approved',129000,6,'track',$3,now()-interval '65 days')`,[trackOrder,user,JSON.stringify(track)])
    const { id: enrollmentId } = (await db.query('SELECT id FROM plan_enrollments WHERE order_id=$1',[trackOrder])).rows[0]
    assert.equal(await count("SELECT count(*) n FROM plan_benefit_schedule WHERE kind='radar_recalibration_due'"),5)
    await db.exec('SELECT prepare_plan_benefits()')
    const getNotebookDeliveries = async () => (await db.query("SELECT id,status,payload FROM automation_webhook_deliveries WHERE event_type='notebook_due' AND payload->'enrollment'->>'id'=$1 ORDER BY (payload->'benefit'->>'sequence')::int",[enrollmentId])).rows
    assert.equal((await getNotebookDeliveries()).length,0)
    const completeRadar = async (radar, credit, completedAt) => {
      const { id } = (await db.query(`INSERT INTO evaluations(user_id,status,scores,diagnosis_completed_at) VALUES($1,'completed',$2,$3) RETURNING id`,[user,JSON.stringify(radar),completedAt])).rows[0]
      await db.query("UPDATE evaluation_credits SET consumed_evaluation_id=$1,status='consumed' WHERE source_order_id=$2 AND source_credit_index=$3",[id,trackOrder,credit])
    }
    await completeRadar(scores,1,new Date(Date.now()-61*86400000).toISOString())
    await db.exec('SELECT prepare_plan_benefits(); SELECT prepare_plan_benefits();')
    const deliveries = await getNotebookDeliveries()
    assert.deepEqual(deliveries.map(d => d.payload.notebook.id),[10])
    await completeRadar(recalibrated,2,new Date().toISOString())
    await db.query("UPDATE automation_webhook_deliveries SET status='sent' WHERE id=$1",[deliveries[0].id])
    await db.exec('SELECT prepare_plan_benefits()')
    const next = await getNotebookDeliveries()
    assert.deepEqual(next.map(d => d.payload.notebook.id),[10,11])
    assert.equal(new Date(next[1].payload.benefit.due_at) - new Date(next[0].payload.benefit.due_at),30*86400000)

    await db.exec("CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$")
    assert.equal((await db.query('SELECT * FROM get_crisis_notebooks($1)',[enrollmentId])).rows.length,0)
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user])
    assert.deepEqual((await db.query('SELECT id FROM get_crisis_notebooks($1)',[enrollmentId])).rows.map(n => n.id),[6,7,8])
  } finally { await db.close() }
})
