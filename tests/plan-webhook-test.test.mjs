import {test} from 'node:test'
import assert from 'node:assert/strict'
import {handlePlanTest} from '../supabase/functions/_shared/plan-test-handler.ts'

test('admin production tests use recipient override and actual PDF, never create purchases or auto-retry',async()=>{
  const oldFetch=globalThis.fetch,oldDeno=globalThis.Deno
  globalThis.Deno={env:{get:key=>({SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'service-test',SUPABASE_ANON_KEY:'anon',N8N_WEBHOOK_SECRET:'shared-test'})[key]}}
  const plan={id:'00000000-0000-4000-8000-000000000001',slug:'ciclo-trimestral',name:'Trimestral',is_active:false,sale_mode:'purchase',notebook_count:3,notebook_rules:{slots:[{mode:'primary'},{mode:'fixed',id:1},{mode:'fixed',id:2}]}}
  const calls=[],deliveries=[],posted=[]
  let admin=true,configured=true,confirmed=true,httpOk=true,hasAsset=true,testUrl=false
  globalThis.fetch=async(url,init={})=>{
    calls.push({url,init})
    if(url.endsWith('/auth/v1/user'))return Response.json({id:'admin-id',email:'admin@example.com'})
    if(url.includes('/admins?'))return Response.json(admin?[{email:'admin@example.com'}]:[])
    if(url.includes('/plans?'))return Response.json([plan])
    if(url.includes('/automation_webhook_configs?'))return Response.json(configured?[{id:'config',is_active:false,webhook_url:testUrl?'https://n8n.example/webhook-test/x':'https://n8n.example/webhook/x'}]:[])
    if(url.includes('/rpc/choose_plan_notebook')){const args=JSON.parse(init.body);return Response.json(args.slot_number===1?10:args.slot_number-1)}
    if(url.includes('/notebook_assets?'))return Response.json(hasAsset?[{id:10,title:'Cansaço Mental',storage_path:'10/00000000-0000-4000-8000-000000000001.pdf',file_name:'mental.pdf'}]:[])
    if(url.includes('/storage/v1/object/sign/'))return Response.json({signedURL:'/object/sign/notebook-files/10/file.pdf?token=fixture'})
    if(url.includes('/automation_webhook_deliveries')){deliveries.push(JSON.parse(init.body));return new Response(null,{status:201})}
    if(url.startsWith('https://n8n.example/')){posted.push(JSON.parse(init.body));assert.equal(init.headers['X-Webhook-Secret'],'shared-test');return Response.json({sent:confirmed},{status:httpOk?200:500})}
    throw new Error(`Unexpected side effect: ${url}`)
  }
  const request=body=>new Request('https://fixture.invalid/test',{method:'POST',headers:{Authorization:'Bearer admin-session','Content-Type':'application/json',Origin:'https://app.arquiteturadapausa.com'},body:JSON.stringify(body)})
  const body={plan_id:plan.id,email:' Test@Example.com ',event_type:'notebook_due',sequence:1,fatigue:'mental'}
  try{
    assert.equal((await handlePlanTest(new Request('https://fixture.invalid/test',{method:'POST'}))).status,401)
    admin=false;assert.equal((await handlePlanTest(request(body))).status,403)
    admin=true;configured=false;assert.equal((await handlePlanTest(request(body))).status,400)
    configured=true;testUrl=true;assert.equal((await handlePlanTest(request(body))).status,400)
    testUrl=false
    const response=await handlePlanTest(request(body))
    assert.equal(response.status,200)
    assert.equal((await response.json()).success,true)
    assert.equal(posted.length,1)
    assert.equal(posted[0].user.email,'test@example.com')
    assert.equal(posted[0].user.id,null)
    assert.equal(posted[0].is_test,true)
    assert.equal(posted[0].plan.is_active,false)
    assert.equal(posted[0].notebook.file_name,'mental.pdf')
    assert.match(posted[0].notebook.asset_url,/\/storage\/v1\/object\/sign\//)
    assert.equal(deliveries[0].status,'sent')
    assert.equal(deliveries[0].payload.is_test,true)
    assert.equal(deliveries[0].attempt_count,1)
    confirmed=false
    assert.equal((await handlePlanTest(request(body))).status,502)
    assert.equal(deliveries.at(-1).status,'failed')
    confirmed=true;httpOk=false
    assert.equal((await handlePlanTest(request({...body,event_type:'plan_purchased'}))).status,502)
    assert.equal(deliveries.at(-1).status,'failed')
    httpOk=true;hasAsset=false
    const count=posted.length
    assert.equal((await handlePlanTest(request(body))).status,400)
    assert.equal(posted.length,count)
    assert.equal((await handlePlanTest(request({...body,email:'invalid'}))).status,400)
    assert.equal((await handlePlanTest(request({...body,event_type:'kit_fulfillment_due'}))).status,400)
    assert.ok(calls.every(({url})=>!url.includes('payment_orders')&&!url.includes('evaluation_credits')))
  }finally{globalThis.fetch=oldFetch;globalThis.Deno=oldDeno}
})
