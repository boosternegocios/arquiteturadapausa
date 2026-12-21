import { mkdirSync, writeFileSync } from 'node:fs'
import { prepareBrandEmail } from '../docs/n8n/email-brand.mjs'
import { planTemplates } from '../src/lib/planTemplates.js'
const root = new URL('../docs/n8n/',import.meta.url)
mkdirSync(new URL('previews/',root),{recursive:true})
const source = '// Preparar e-mail · Antonio + Sora · Arquitetura da Pausa\n' + prepareBrandEmail.toString() + '\nconst incoming = $input.first().json;\nreturn [{json:prepareBrandEmail(incoming)}];\n'
writeFileSync(new URL('preparar-email.txt',root),source)
const sample = {event_key:'preview-only',user:{name:'Aline',email:'preview@example.com'},payload:{evaluation_id:'preview-evaluation'},is_test:true}
const cases = [
  ['01-confirmacao','email_confirmation',{confirmation_url:'https://example.com/confirmation-preview'}],
  ['02-confirmado','user_email_confirmed',{}],
  ['03-boas-vindas-rascunho','welcome_notebook',{notebook:{title:'Caderno de Boas-Vindas — arquivo pendente',asset_url:'https://example.com/arquivo-pendente.pdf'}}],
  ['04-planos','fatigue_assessment_completed',{}],
  ['05-caderno','notebook_due',{notebook:{id:10,title:'Cansaço Mental',asset_url:'https://example.com/caderno-mental.pdf'},evaluation:{primary_fatigue:'mental'}}],
  ...['diagnostico-pontual','ciclo-trimestral','jornada-semestral','jornada-anual'].map((slug,i)=>[`${i+6}-compra-${slug}`,'plan_purchased',{plan:{slug,name:['Diagnóstico Pontual','Ciclo Trimestral','Jornada Sustentável Semestral','Jornada Anual Imersiva'][i]}}]),
  ['10-diamante','mentorship_application',{}],
]
for(const [name,event,fields] of cases)writeFileSync(new URL(`previews/${name}.html`,root),prepareBrandEmail({...sample,event,...fields}).html)
const confirmation = prepareBrandEmail({...sample,is_test:false,event:'email_confirmation',confirmation_url:'https://example.com/supabase-confirmation-placeholder',user:{name:'SUPABASE_NAME_PLACEHOLDER',email:'placeholder@example.com'}}).html
  .replaceAll('https://example.com/supabase-confirmation-placeholder','{{ .ConfirmationURL }}').replaceAll('Olá, SUPABASE_NAME_PLACEHOLDER,','{{ if .Data.full_name }}Olá, {{ .Data.full_name }},{{ else }}Olá,{{ end }}')
writeFileSync(new URL('supabase-confirmacao.html',root),confirmation)
writeFileSync(new URL('plan-copy-update.json',root),JSON.stringify(planTemplates.filter(plan=>plan.slug!=='diagnostico-pontual').map(plan=>({slug:plan.slug,description:plan.description,benefits_text:plan.benefits_text,cancellation_policy:plan.cancellation_policy,cta_label:plan.cta_label,duration_months:plan.duration_months})),null,2))
console.log('Generated n8n renderer, 10 email previews and Supabase confirmation template.')
