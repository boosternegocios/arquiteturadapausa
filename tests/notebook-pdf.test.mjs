import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { NOTEBOOK_FILE_LIMIT, removeNotebookAttachment, saveNotebookPdf, validateNotebookPdf } from '../src/lib/notebookFiles.js'
import { notebookDeliveryAsset } from '../supabase/functions/_shared/notebook-assets.ts'

test('PDF upload rejects fake/large files and preserves previous attachment on metadata failure', async () => {
  const pdf = new File(['%PDF-1.4\n%%EOF'], 'caderno.pdf', { type: 'application/pdf' })
  await validateNotebookPdf(pdf)
  await assert.rejects(validateNotebookPdf(new File(['fake'], 'caderno.pdf', { type: 'application/pdf' })), /válido/)
  await assert.rejects(validateNotebookPdf(new File(['%PDF-'], 'caderno.html')), /Selecione/)
  await assert.rejects(validateNotebookPdf({ name:'large.pdf',type:'application/pdf',size:NOTEBOOK_FILE_LIMIT+1 }), /20 MB/)
  const uploaded = [], removed = [], patches = []
  let fail = false
  const client = {
    storage: { from: () => ({
      upload: async (path, file, options) => { uploaded.push({path,file,options}); return {} },
      remove: async paths => { removed.push(...paths); return {} },
    }) },
    from: () => ({ update: patch => { patches.push(patch); return {eq: () => ({select: () => ({single: async () => fail ? {error:new Error('DB')} : {data:{id:1,...patch}}})})} } }),
  }
  const saved = await saveNotebookPdf(client, 1, pdf)
  assert.equal(saved.file_name, 'caderno.pdf')
  assert.equal(saved.asset_url, null)
  assert.match(saved.storage_path, /^1\/[0-9a-f-]{36}\.pdf$/)
  assert.equal(uploaded[0].options.upsert, false)
  assert.equal(removed.length, 0)
  fail = true
  await assert.rejects(saveNotebookPdf(client,1,pdf), /anterior foi mantido/)
  assert.deepEqual(removed, [uploaded[1].path])
  assert.notEqual(uploaded[0].path,uploaded[1].path)
})

test('attachment deletion is conditional and only deletes the detached file; cleanup failures are reported', async () => {
  const asset={id:2,storage_path:'2/example.pdf',file_name:'example.pdf',file_size:100}
  const removed=[],filters=[]
  let databaseError=false,storageError=false
  const client={
    from:()=>({update:patch=>{
      assert.deepEqual(patch,{asset_url:null,storage_path:null,file_name:null,file_size:null})
      const query={eq:(key,value)=>{filters.push([key,value]);return query},is:(key,value)=>{filters.push([key,value]);return query},select:()=>({single:async()=>databaseError?{error:new Error('changed')}:{data:{id:2,...patch}}})}
      return query
    }}),
    storage:{from:()=>({remove:async paths=>{removed.push(...paths);return {error:storageError?new Error('Storage failed'):null}}})},
  }
  databaseError=true
  await assert.rejects(removeNotebookAttachment(client,asset),/Atualize a lista/)
  assert.equal(removed.length,0)
  databaseError=false
  const result=await removeNotebookAttachment(client,asset)
  assert.equal(result.asset.storage_path,null)
  assert.deepEqual(removed,['2/example.pdf'])
  assert.ok(filters.some(([key,value])=>key==='storage_path'&&value===asset.storage_path))
  storageError=true
  const incomplete=await removeNotebookAttachment(client,asset)
  assert.ok(incomplete.storageError)
  assert.equal(incomplete.asset.storage_path,null)
  const count=removed.length
  await removeNotebookAttachment(client,{id:2,asset_url:'https://example.invalid/file.pdf'})
  assert.equal(removed.length,count)
})

test('PDF email payload gets a fresh private download URL and signing errors stop delivery', async () => {
  const originalFetch=globalThis.fetch, originalDeno=globalThis.Deno
  globalThis.Deno={env:{get:key=>({SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture'})[key]}}
  const asset={storage_path:'1/00000000-0000-4000-8000-000000000001.pdf',file_name:'caderno.pdf'}
  try {
    globalThis.fetch=async (url, init) => {
      assert.match(url,/\/storage\/v1\/object\/sign\/notebook-files\/1\//)
      assert.equal(JSON.parse(init.body).expiresIn,604800)
      return Response.json({signedURL:'/object/sign/notebook-files/1/example.pdf?token=test'})
    }
    const delivery=await notebookDeliveryAsset(asset)
    assert.equal(delivery.asset_url,'https://fixture.invalid/storage/v1/object/sign/notebook-files/1/example.pdf?token=test')
    assert.equal(delivery.file_name,'caderno.pdf')
    assert.equal(delivery.mime_type,'application/pdf')
    globalThis.fetch=async()=>new Response(null,{status:404})
    await assert.rejects(notebookDeliveryAsset(asset),/gerar o link/)
    assert.equal((await notebookDeliveryAsset({asset_url:'https://material.invalid/file.pdf'})).asset_url,'https://material.invalid/file.pdf')
  } finally {globalThis.fetch=originalFetch;globalThis.Deno=originalDeno}
})

test('private PDF storage permits admins and entitled crisis owners, blocks other users and invalid references', async () => {
  const db=new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth; CREATE SCHEMA storage;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('email',current_setting('request.jwt.claim.email',true)) $$;
      CREATE TABLE public.admins(email text);
      CREATE TABLE public.evaluations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,status text,created_at timestamptz DEFAULT now(),scores jsonb);
      CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(),bucket_id text,name text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA public,auth,storage TO authenticated;
      GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
      GRANT SELECT ON public.admins TO authenticated;
    `)
    for(const name of ['20260918010000_add_mercado_pago_payments.sql','20260918030000_add_plan_support.sql','20260918000000_add_automation_events.sql','20261008030000_add_webhook_automation_configs.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'))
    }
    await db.exec(await readFile(new URL('../supabase/contact_requests.sql',import.meta.url),'utf8'))
    for(const name of ['20261103010000_plan_cycles.sql','20261104010000_notebook_tracks.sql','20261209010000_notebook_pdf_uploads.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'))
    }
    const owner='00000000-0000-4000-8000-000000000001'
    const path='1/00000000-0000-4000-8000-000000000001.pdf'
    await db.query('INSERT INTO auth.users VALUES($1)',[owner])
    const order=(await db.query(`INSERT INTO payment_orders(user_id,status,amount_cents,external_reference) VALUES($1,'approved',100,'pdf-test') RETURNING id`,[owner])).rows[0].id
    await db.query(`INSERT INTO plan_enrollments(user_id,order_id,started_at,ends_at,plan_snapshot) VALUES($1,$2,now(),now()+interval '1 year','{"notebook_rules":{"crisis":[1]}}')`,[owner,order])
    await db.exec("INSERT INTO admins VALUES('admin@example.com')")
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('notebook-files',$1)",[path])
    await db.query('UPDATE notebook_assets SET storage_path=$1,file_name=$2,file_size=100 WHERE id=1',[path,'caderno.pdf'])
    await assert.rejects(db.query("UPDATE notebook_assets SET storage_path='2/00000000-0000-4000-8000-000000000002.pdf',file_name='missing.pdf',file_size=100 WHERE id=2"), /Envie o PDF/)
    await assert.rejects(db.query("UPDATE notebook_assets SET file_size=NULL WHERE id=1"), /notebook_pdf_source/)
    await db.exec("SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false); SELECT set_config('request.jwt.claim.email','other@example.com',false)")
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0)
    await assert.rejects(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('notebook-files','2/00000000-0000-4000-8000-000000000002.pdf')"),/row-level security/)
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner])
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,1)
    await db.exec("SELECT set_config('request.jwt.claim.email','admin@example.com',false)")
    await db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('notebook-files','2/00000000-0000-4000-8000-000000000002.pdf')")
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,2)
    assert.equal((await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name",[path])).rows.length,0)
    await db.exec('UPDATE notebook_assets SET storage_path=NULL,file_name=NULL,file_size=NULL WHERE id=1')
    assert.equal((await db.query("DELETE FROM storage.objects WHERE name=$1 RETURNING name",[path])).rows.length,1)
    await db.exec('RESET ROLE; UPDATE plan_enrollments SET status=\'cancelled\'; SET ROLE authenticated;')
    await db.exec("SELECT set_config('request.jwt.claim.email','owner@example.com',false)")
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length,0)
  } finally {await db.close()}
})
