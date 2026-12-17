import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handlePlanTest } from '../supabase/functions/_shared/plan-test-handler.ts'

const cycle = '00000000-0000-4000-8000-000000000010'
const planId = '00000000-0000-4000-8000-000000000001'
const env = { SUPABASE_URL:'https://fixture.invalid', SUPABASE_SERVICE_ROLE_KEY:'test-service', SUPABASE_ANON_KEY:'anon' }

test('scheduled test queues exactly three distinct PDFs at 2/4/6 minutes, with idempotency and no immediate email or commercial records', async () => {
  const oldFetch = globalThis.fetch, oldDeno = globalThis.Deno, oldNow = Date.now
  const now = Date.parse('2026-12-17T12:00:00Z')
  Date.now = () => now
  globalThis.Deno = { env:{get:key=>env[key]} }
  let queued = [], inserts = 0, missing = false, repeat = false
  const choices = [10,1,2], observed = []
  globalThis.fetch = async (url, init={}) => {
    observed.push(url)
    if(url.endsWith('/auth/v1/user'))return Response.json({id:'admin-id',email:'admin@example.com'})
    if(url.includes('/admins?'))return Response.json([{email:'admin@example.com'}])
    if(url.includes('/plans?'))return Response.json([{id:planId,notebook_count:3,notebook_rules:{slots:[{mode:'primary'},{mode:'fixed',id:1},{mode:'fixed',id:2}]}}])
    if(url.includes('/automation_webhook_configs?'))return Response.json([{id:'config',webhook_url:'https://n8n.invalid/webhook/test'}])
    if(url.includes('/automation_webhook_deliveries?')) {
      if(url.includes('event_key=like.'))return Response.json(url.includes(cycle)?queued:[])
      return Response.json(queued.filter(row=>['pending','processing'].includes(row.status)))
    }
    if(url.endsWith('/automation_webhook_deliveries') && init.method==='POST') {
      inserts++
      queued=JSON.parse(init.body).map((row,index)=>({...row,id:`delivery-${index+1}`}))
      return Response.json(queued,{status:201})
    }
    if(url.includes('/rpc/choose_plan_notebook')) {
      const args=JSON.parse(init.body)
      assert.equal(args.reserved.length,args.slot_number-1)
      return Response.json(repeat?10:choices[args.slot_number-1])
    }
    if(url.includes('/notebook_assets?'))return Response.json(missing?[]:[{id:1,title:'Caderno de teste',storage_path:'1/00000000-0000-4000-8000-000000000001.pdf'}])
    throw new Error(`Unexpected side effect: ${url}`)
  }
  const body={plan_id:planId,email:'test@example.com',event_type:'notebook_due',test_mode:'scheduled_cycle',test_cycle_id:cycle,fatigue:'mental'}
  const request=changes=>new Request('https://fixture.invalid/test',{method:'POST',headers:{Authorization:'Bearer admin-session','Content-Type':'application/json'},body:JSON.stringify({...body,...changes})})
  try {
    const result=await handlePlanTest(request())
    assert.equal(result.status,200)
    assert.equal((await result.json()).scheduled,true)
    assert.equal(inserts,1)
    assert.deepEqual(queued.map(row=>row.payload.notebook.id),[10,1,2])
    assert.deepEqual(queued.map(row=>Date.parse(row.scheduled_for)-now),[120000,240000,360000])
    assert(queued.every(row=>row.status==='pending' && row.payload.is_test && row.payload.user.id===null && !row.payload.enrollment))
    assert.equal(new Set(queued.map(row=>row.event_key)).size,3)
    assert.equal((await handlePlanTest(request())).status,200)
    assert.equal(inserts,1,'A repeated request must reuse the same cycle')
    assert.equal((await handlePlanTest(request({test_cycle_id:'00000000-0000-4000-8000-000000000011'}))).status,409)
    assert.equal((await handlePlanTest(request({email:'someone-else@example.com'}))).status,409)
    queued=[]; missing=true
    assert.equal((await handlePlanTest(request())).status,400)
    assert.equal(inserts,1,'No partial cycle when a PDF is missing')
    missing=false; repeat=true
    assert.equal((await handlePlanTest(request())).status,400)
    assert.equal(inserts,1,'Do not queue repeated notebooks')
    assert(observed.every(url=>!url.includes('/payment_orders')&&!url.includes('/evaluation_credits')&&!url.includes('/plan_enrollments')))
  } finally {globalThis.fetch=oldFetch;globalThis.Deno=oldDeno;Date.now=oldNow}
})

