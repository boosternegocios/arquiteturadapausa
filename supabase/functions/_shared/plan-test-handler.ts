import { serviceFetch } from './automation-webhooks.ts'
import { PlanTestError, runPlanWebhookTest } from './plan-webhook-test.ts'

export async function handlePlanTest(req: Request) {
  const origin=req.headers.get('Origin')
  const allowed=(Deno.env.get('ALLOWED_ORIGINS') || 'https://app.arquiteturadapausa.com').split(',').map(s=>s.trim())
  const cors={'Access-Control-Allow-Origin':origin && allowed.includes(origin)?origin:'https://app.arquiteturadapausa.com',
    'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS',Vary:'Origin'}
  const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}})
  if(origin && !allowed.includes(origin))return json({error:'Origem não permitida.'},403)
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors})
  if(req.method!=='POST')return json({error:'Método não permitido.'},405)
  try {
    const jwt=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim()
    if(!jwt || jwt===Deno.env.get('SUPABASE_ANON_KEY'))return json({error:'Entre com uma conta administradora.'},401)
    const auth=await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`,{headers:{apikey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',Authorization:`Bearer ${jwt}`}})
    if(!auth.ok)return json({error:'Sessão inválida. Entre novamente.'},401)
    const user=await auth.json()
    if(!user.id || !user.email)return json({error:'Sessão inválida.'},401)
    const admin=await serviceFetch(`admins?email=eq.${encodeURIComponent(user.email)}&select=email&limit=1`)
    if(!admin?.ok || !(await admin.json()).length)return json({error:'Somente administradores podem enviar testes.'},403)
    const body=await req.json().catch(()=>null)
    if(!body || typeof body!=='object' || Array.isArray(body))return json({error:'Dados do teste inválidos.'},400)
    return json(await runPlanWebhookTest(body,user))
  } catch(error) {
    return json({error:error instanceof Error?error.message:'Não foi possível enviar o teste.'},error instanceof PlanTestError?error.status:500)
  }
}
