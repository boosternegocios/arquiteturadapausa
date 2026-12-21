import { useId, useRef, useState } from 'react'
import { FlaskConical, Send, X } from 'lucide-react'
import { supabase } from '../lib/supabase'

const common = [
  ['user_registered','Cadastro realizado'],['user_email_confirmed','E-mail confirmado'],['fatigue_assessment_started','Autoavaliação iniciada'],
  ['assessment_draft_stale','Lembrete de avaliação em rascunho'],['fatigue_assessment_completed','Concluiu e não solicitou plano'],
  ['plan_requested','Solicitação de plano personalizado'],
]
const eventsFor = plan => [...common,
  plan.sale_mode === 'application' ? ['mentorship_application','Solicitação da mentoria'] : ['plan_purchased','Compra do plano'],
  ...(Number(plan.notebook_count)>0 ? [['notebook_due','Envio de caderno temático']] : []),
  ...(Number(plan.notebook_rules?.recalibration_days)>0 && Number(plan.evaluation_credits)>1 ? [['radar_recalibration_due','Convite para refazer o radar']] : []),
  ...(plan.kit_included ? [['kit_fulfillment_due','Kit físico']] : []),
  ...(plan.session_month ? [['individual_session_due','Análise individual de evolução']] : []),
  ...(Number(plan.group_meetings)>0 ? [['group_meeting_due','Pausa da Estação']] : []),
  ...(Number(plan.duration_months)>0 ? [['plan_cycle_ended','Encerramento do ciclo']] : []),
]

export function PlanWebhookTest({ plan }) {
  const titleId=useId()
  const dialog=useRef(null)
  const [email,setEmail]=useState('')
  const [event,setEvent]=useState(Number(plan.notebook_count)>0?'notebook_due':plan.sale_mode==='application'?'mentorship_application':'plan_purchased')
  const [sequence,setSequence]=useState(1)
  const [fatigue,setFatigue]=useState('mental')
  const [scheduled,setScheduled]=useState(false)
  const [cycleId,setCycleId]=useState(()=>crypto.randomUUID())
  const [schedule,setSchedule]=useState([])
  const [sending,setSending]=useState(false)
  const [message,setMessage]=useState(null)
  const fields='mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-800'

  const send=async e=>{
    e.preventDefault();setSending(true);setMessage(null);setSchedule([])
    try {
      const {data,error}=await supabase.functions.invoke('test-plan-webhook',{body:{plan_id:plan.id,email,event_type:event,sequence,fatigue,
        test_mode:scheduled && event==='notebook_due'?'scheduled_cycle':'immediate',test_cycle_id:cycleId}})
      if(error){
        const details=await error.context?.json?.().catch(()=>null)
        throw new Error(details?.error||error.message)
      }
      if(!data?.success)throw new Error(data?.error||'O teste não foi confirmado.')
      setMessage({error:false,text:data.message})
      if(data.scheduled){setSchedule(data.schedule||[]);setCycleId(crypto.randomUUID())}
    } catch(error){setMessage({error:true,text:error.message||'Não foi possível enviar o teste.'})}
    finally {setSending(false)}
  }
  return <>
    <button type="button" onClick={()=>{setMessage(null);dialog.current.showModal()}} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-white px-3 text-xs font-bold text-primary hover:bg-mint/20"><FlaskConical size={14}/>Testar</button>
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={e=>{if(sending)e.preventDefault()}} className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-2xl border-0 bg-white p-0 text-left shadow-2xl backdrop:bg-slate-950/50">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-5 sm:p-6">
        <div><h3 id={titleId} className="text-xl font-bold text-primary">Testar e-mail do plano</h3><p className="mt-1 text-sm font-medium text-slate-600">{plan.name}</p></div>
        <button type="button" aria-label="Fechar teste" disabled={sending} onClick={()=>dialog.current.close()} className="rounded-lg p-2 text-slate-500 disabled:opacity-50"><X size={18}/></button>
      </div>
      <form onSubmit={send} className="space-y-4 p-5 sm:p-6">
        <p className="rounded-xl bg-mint/15 p-3 text-sm text-primary">Usa a URL de produção salva em Webhooks, mesmo com o gatilho ou plano pausados. Os testes não criam compras, avaliações ou créditos.</p>
        <label className="block text-sm font-bold text-primary">E-mail que receberá o teste<input autoFocus required type="email" disabled={sending} value={email} onChange={e=>setEmail(e.target.value)} placeholder="pessoa@exemplo.com" className={fields}/></label>
        <label className="block text-sm font-bold text-primary">Tipo de e-mail<select disabled={sending} value={event} onChange={e=>{setEvent(e.target.value);setMessage(null);setSchedule([]);setScheduled(false)}} className={fields}>{eventsFor(plan).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        {event==='notebook_due' && Number(plan.notebook_count)>=3 && <label className="flex items-start gap-3 rounded-xl border border-primary/15 bg-mint/10 p-3 text-sm text-primary"><input type="checkbox" disabled={sending} checked={scheduled} onChange={e=>{setScheduled(e.target.checked);setMessage(null);setSchedule([])}} className="mt-1 h-4 w-4 shrink-0"/><span><span className="font-bold">Testar ciclo automático com 3 cadernos</span><span className="mt-1 block text-xs">Agenda os três primeiros cadernos para daqui a 2, 4 e 6 minutos. O processador automático pode levar até mais um minuto para cada disparo.</span></span></label>}
        {event==='notebook_due' && <div className="grid gap-4 sm:grid-cols-2">
          {!scheduled && <label className="block text-sm font-bold text-primary">Envio da trilha<select disabled={sending} value={sequence} onChange={e=>setSequence(Number(e.target.value))} className={fields}>{Array.from({length:Number(plan.notebook_count)},(_,i)=><option key={i} value={i+1}>Envio {i+1}</option>)}</select></label>}
          <label className="block text-sm font-bold text-primary">Maior cansaço simulado<select disabled={sending} value={fatigue} onChange={e=>setFatigue(e.target.value)} className={fields}>{[['mental','Mental'],['fisico','Físico'],['emocional','Emocional'],['sensorial','Sensorial'],['social','Social'],['criativo','Criativo'],['espiritual','Espiritual']].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
          <p className="text-xs text-slate-500 sm:col-span-2">O sistema escolhe um PDF real do acervo conforme a trilha. Os dados do radar são exemplos para este teste.</p>
        </div>}
        {message && <p role={message.error?'alert':'status'} className={`rounded-xl border p-3 text-sm font-medium ${message.error?'border-red-200 bg-red-50 text-red-700':'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{message.text}</p>}
        {schedule.length>0 && <ol className="space-y-2 text-sm text-primary">{schedule.map(item=><li key={item.sequence} className="rounded-lg bg-slate-50 p-3"><strong>{item.sequence}. {item.title}</strong><span className="mt-1 block text-xs">Previsto para {new Date(item.scheduled_for).toLocaleString('pt-BR')}</span></li>)}</ol>}
        <button type="submit" disabled={sending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-pink px-4 py-3 text-sm font-bold text-white disabled:opacity-50"><Send size={16}/>{sending?(scheduled?'Agendando ciclo...':'Enviando teste...'):(scheduled?'Agendar 3 envios automáticos':'Enviar teste para este e-mail')}</button>
        <p className="text-xs text-slate-500">Confira o recebimento na caixa de entrada ou no spam. A confirmação indica que o n8n concluiu o envio.</p>
      </form>
    </dialog>
  </>
}
