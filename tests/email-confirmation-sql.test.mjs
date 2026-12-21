import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

test('welcome follows real Auth confirmation once, preserves prices/snapshots and does not backfill old users',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb);
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE TABLE admins(email text);
      CREATE TABLE plans(slug text,description text,benefits jsonb,cta_label text,cancellation_policy text,duration_months integer,amount_cents integer,installment_count integer);
      INSERT INTO plans(slug,amount_cents,installment_count) VALUES('jornada-anual',129000,12);
      INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001','old@example.com',now(),'{}');`)
    for(const file of ['20260918000000_add_automation_events.sql','20261008030000_add_webhook_automation_configs.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
    await db.exec("UPDATE automation_webhook_configs SET is_active=true,webhook_url='https://n8n.example/webhook/test',delay_seconds=60 WHERE event_type='user_registered'")
    const sql=await readFile(new URL('../supabase/migrations/20261221010000_email_journey_and_plan_copy.sql',import.meta.url),'utf8')
    await db.exec(sql)
    assert.equal((await db.query('SELECT * FROM automation_webhook_deliveries')).rows.length,0)
    assert.equal((await db.query("SELECT is_active FROM automation_webhook_configs WHERE event_type='user_registered'")).rows[0].is_active,false)
    await db.exec("INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000002','new@example.com',null,'{\"full_name\":\"Ana\"}')")
    assert.equal((await db.query('SELECT * FROM automation_webhook_deliveries')).rows.length,0)
    await db.exec("UPDATE auth.users SET email_confirmed_at=now() WHERE email='new@example.com'")
    let records=(await db.query('SELECT * FROM automation_webhook_deliveries')).rows
    assert.equal(records.length,1)
    assert.equal(records[0].payload.user.name,'Ana')
    assert.equal(records[0].payload.event,'user_email_confirmed')
    await db.exec("UPDATE auth.users SET email_confirmed_at=now() WHERE email='new@example.com'")
    await db.exec(sql)
    records=(await db.query('SELECT * FROM automation_webhook_deliveries')).rows
    assert.equal(records.length,1)
    const plan=(await db.query("SELECT * FROM plans WHERE slug='jornada-anual'")).rows[0]
    assert.equal(plan.amount_cents,129000);assert.equal(plan.installment_count,12)
    assert(plan.benefits.some(text=>text.includes('Vídeo individual')))
  }finally{await db.close()}
})
