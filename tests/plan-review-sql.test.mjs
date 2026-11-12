import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('review installer creates five plans and notebook engine; reruns preserve existing active plan and IDs', async () => {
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
    await db.exec(await readFile(new URL('../supabase/migrations/20261103010000_plan_cycles.sql', import.meta.url), 'utf8'))
    const existing = (await db.query("INSERT INTO plans(slug,name,amount_cents,evaluation_credits,is_active) VALUES('diagnostico-pontual','Diagnóstico',6700,1,true) RETURNING id")).rows[0].id
    const sql = await readFile(new URL('../docs/sql/configurar-planos-revisao.sql', import.meta.url), 'utf8')
    await db.exec(sql)
    const first = (await db.query('SELECT id,slug,is_active FROM plans ORDER BY slug')).rows
    assert.equal(first.length, 5)
    assert.equal(first.filter(p => p.is_active).length, 1)
    assert.equal(first.find(p => p.slug === 'diagnostico-pontual').id, existing)
    const annual = (await db.query("SELECT * FROM plans WHERE slug='jornada-anual'")).rows[0]
    assert.deepEqual(annual.notebook_rules.crisis, [5, 6, 7])
    assert.equal(annual.notebook_rules.slots.length, 12)
    assert.equal(annual.evaluation_credits, 6)
    assert.equal(annual.installment_amount_cents, 12700)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM notebook_assets')).rows[0].n, 15)
    assert.equal((await db.query('SELECT count(*)::int AS n FROM automation_webhook_deliveries')).rows[0].n, 0)
    await db.exec(sql)
    assert.deepEqual((await db.query('SELECT id,slug,is_active FROM plans ORDER BY slug')).rows, first)
  } finally { await db.close() }
})
