import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { cyclePayloadFromForm } from '../src/lib/planCatalog.js'
import { planTemplates } from '../src/lib/planTemplates.js'

const start = Date.parse('2026-01-15T12:00:00Z')
const day = 86400000
const user = '00000000-0000-4000-8000-000000000001'
const order = '00000000-0000-4000-8000-000000000002'
const scores = { mental: 80, fisico: 60, emocional: 40, sensorial: 30, social: 20, criativo: 10, espiritual: 0 }

async function fixture() {
  const db = new PGlite()
  await db.exec(`
    CREATE SCHEMA test_clock;
    CREATE FUNCTION test_clock.now() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT current_setting('test.clock')::timestamptz $$;
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
    CREATE TABLE public.admins(email text);
    CREATE TABLE public.evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid,
      status text, created_at timestamptz DEFAULT test_clock.now(), scores jsonb);
  `)
  await db.query("SELECT set_config('test.clock',$1,false)", [new Date(start).toISOString()])
  for (const file of [
    'migrations/20260918010000_add_mercado_pago_payments.sql',
    'migrations/20260918030000_add_plan_support.sql',
    'migrations/20260918000000_add_automation_events.sql',
    'migrations/20261008030000_add_webhook_automation_configs.sql',
    'contact_requests.sql',
    'migrations/20261103010000_plan_cycles.sql',
    'migrations/20261104010000_notebook_tracks.sql',
  ]) {
    // Only the isolated database clock changes. Production SQL is untouched.
    const sql = await readFile(new URL(`../supabase/${file}`, import.meta.url), 'utf8')
    await db.exec(sql.replace(/\bnow\(\)/g, 'test_clock.now()'))
  }
  return db
}

for (const slug of ['ciclo-trimestral', 'jornada-semestral', 'jornada-anual']) {
  test(`${slug}: complete calendar, no early or repeated notebooks, confirmation gates the next slot`, async () => {
    const db = await fixture()
    try {
      const template = planTemplates.find(plan => plan.slug === slug)
      const form = slug === 'jornada-anual'
        ? { ...template, notebook_rules: { ...template.notebook_rules, crisis: [5, 6, 7] } }
        : template
      const plan = { ...cyclePayloadFromForm(form), name: template.name, evaluation_credits: Number(template.evaluation_credits) }
      const clock = milliseconds => db.query("SELECT set_config('test.clock',$1,false)", [new Date(start + milliseconds).toISOString()])
      const prepare = () => db.exec('SELECT prepare_plan_benefits()')
      const deliveries = async () => (await db.query(`
        SELECT id, status, payload FROM automation_webhook_deliveries
        WHERE event_type='notebook_due' ORDER BY (payload->'benefit'->>'sequence')::int
      `)).rows
      const confirm = id => db.query("UPDATE automation_webhook_deliveries SET status='sent' WHERE id=$1", [id])

      await db.query('INSERT INTO auth.users VALUES($1)', [user])
      await db.query(`INSERT INTO payment_orders(id,user_id,status,amount_cents,credits_purchased,external_reference,plan_snapshot,paid_at)
        VALUES($1,$2,'approved',26000,$3,'simulation',$4,test_clock.now())`, [order, user, plan.evaluation_credits, JSON.stringify(plan)])
      await db.exec("UPDATE automation_webhook_configs SET is_active=true,webhook_url='https://example.invalid/notebook' WHERE event_type='notebook_due'")
      await prepare()
      assert.equal((await deliveries()).length, 0, 'Diagnosis must finish before the first notebook')

      const { rows: [evaluation] } = await db.query(`INSERT INTO evaluations(user_id,status,scores,diagnosis_completed_at)
        VALUES($1,'completed',$2,test_clock.now()) RETURNING id`, [user, JSON.stringify(scores)])
      await db.query("UPDATE evaluation_credits SET consumed_evaluation_id=$1,status='consumed' WHERE source_order_id=$2 AND source_credit_index=1", [evaluation.id, order])
      await prepare()
      await prepare()
      let queued = await deliveries()
      assert.equal(queued.length, 1)
      assert.equal(queued[0].payload.notebook.id, 10)

      const calendar = (await db.query("SELECT sequence,due_at FROM plan_benefit_schedule WHERE kind='notebook_due' ORDER BY sequence")).rows
      assert.equal(calendar.length, plan.notebook_count)
      for (const slot of calendar) assert.equal(Date.parse(slot.due_at) - start, (slot.sequence - 1) * 30 * day)

      for (let slot = 2; slot <= plan.notebook_count; slot++) {
        // Even if its date arrives, an unconfirmed previous delivery blocks it.
        await clock((slot - 1) * 30 * day)
        await prepare()
        assert.equal((await deliveries()).length, slot - 1)
        await confirm(queued.at(-1).id)

        // Move to one second before the next due time, then to the exact boundary.
        await clock((slot - 1) * 30 * day - 1000)
        await prepare()
        assert.equal((await deliveries()).length, slot - 1)
        await clock((slot - 1) * 30 * day)
        await prepare()
        await prepare()
        queued = await deliveries()
        assert.equal(queued.length, slot)
        assert.equal(new Set(queued.map(item => item.payload.notebook.id)).size, slot)
      }
      await confirm(queued.at(-1).id)
      await clock((plan.notebook_count + 1) * 30 * day)
      await prepare()
      assert.equal((await deliveries()).length, plan.notebook_count, 'No extra notebook after the contracted track')
      const ids = queued.map(item => item.payload.notebook.id)
      if (slug === 'ciclo-trimestral') assert.deepEqual(ids, [10, 1, 2])
      if (slug === 'jornada-semestral') assert.deepEqual(ids, [10, 1, 3, 9, 2, 4])
      if (slug === 'jornada-anual') assert.deepEqual([...ids].sort((a, b) => a - b), [1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14, 15])
    } finally {
      await db.close()
    }
  })
}
