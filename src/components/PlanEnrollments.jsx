import { useEffect, useState } from 'react'
import { BookOpen, CalendarDays } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatEvaluationDate } from '../lib/evaluationHistory'
import { NOTEBOOKS } from '../lib/notebooks'
import { notebookDownloadUrl } from '../lib/notebookFiles'

const CrisisLibrary = ({ enrollmentId }) => {
  const [notebooks, setNotebooks] = useState([])
  const [openingId, setOpeningId] = useState(null)
  const [openError, setOpenError] = useState('')
  useEffect(() => {
    let alive = true
    supabase.rpc('get_crisis_notebooks', { p_enrollment_id: enrollmentId }).then(({ data, error }) => {
      if (alive && !error) setNotebooks(data || [])
    })
    return () => { alive = false }
  }, [enrollmentId])
  if (!notebooks.length) return null
  const openNotebook = async (notebook) => {
    const target = window.open('', '_blank')
    if (target) target.opener = null
    setOpeningId(notebook.id)
    setOpenError('')
    try {
      const link = await notebookDownloadUrl(supabase, notebook)
      if (!link || !target) throw new Error('Permita abrir uma nova aba para visualizar o caderno.')
      target.location.replace(link)
    } catch (error) {
      target?.close()
      setOpenError(error.message)
    } finally { setOpeningId(null) }
  }
  return <div className="mt-4 border-t border-primary/15 pt-3">
    <h6 className="text-sm font-bold text-primary">Acervo de Crise</h6>
    <ul className="mt-2 space-y-2 text-sm">{notebooks.map(n => <li key={n.id}>
      {n.storage_path ? <button type="button" disabled={openingId !== null} onClick={() => openNotebook(n)} className="text-left text-primary underline underline-offset-4 disabled:opacity-60">{openingId === n.id ? 'Abrindo...' : n.title}</button> : n.asset_url ? <a className="text-primary underline underline-offset-4" href={n.asset_url} target="_blank" rel="noreferrer">{n.title}</a> : <span className="text-slate-600">{n.title} · Material ainda indisponível</span>}
    </li>)}</ul>
    {openError && <p role="alert" className="mt-2 text-sm text-red-700">{openError}</p>}
  </div>
}

export const PlanEnrollments = ({ userId }) => {
  const [enrollments, setEnrollments] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase.from('plan_enrollments').select('*, plan_benefit_schedule(*)').eq('user_id', userId).order('started_at', { ascending: false })
      .then(({ data, error: fetchError }) => {
        if (cancelled) return
        if (fetchError) { setEnrollments([]); setError('Não foi possível carregar seus ciclos agora.') }
        else { setError(''); setEnrollments(data || []) }
      })
    return () => { cancelled = true }
  }, [userId])
  if (error) return <p role="status" className="mb-4 text-sm text-slate-500">{error}</p>
  if (!enrollments.length) return null
  const labels = { credit: 'Autoavaliação', notebook_due: 'Caderno temático', radar_recalibration_due: 'Convite para refazer o radar', individual_session_due: 'Análise individual de evolução', group_meeting_due: 'Pausa da Estação', kit_fulfillment_due: 'Kit físico' }
  return <div className="mb-6 space-y-3">
    <h4 className="flex items-center gap-2 text-lg font-bold text-primary"><CalendarDays size={20} />Meus ciclos</h4>
    {enrollments.map(e => <article key={e.id} className="min-w-0 rounded-lg border border-primary/20 bg-mint/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="font-bold text-primary">{e.plan_snapshot.name}</h5><span className="text-xs font-bold text-primary">{e.status === 'cancelled' ? 'Cancelado' : e.ends_at && new Date(e.ends_at) < new Date() ? 'Período encerrado' : 'Ativo'}</span></div>
      <p className="mt-1 text-xs text-slate-600">Início: {formatEvaluationDate(e.started_at)}{e.ends_at ? ` · Fim: ${formatEvaluationDate(e.ends_at)}` : ''}</p>
      <details className="mt-3 text-sm text-primary"><summary className="cursor-pointer font-bold">Calendário de benefícios</summary>
        <ul className="mt-3 divide-y divide-primary/10">{e.plan_benefit_schedule.filter(b => labels[b.kind]).sort((a,b) => new Date(a.due_at || '9999-01-01') - new Date(b.due_at || '9999-01-01')).map(b => <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="flex items-center gap-2"><BookOpen size={14} className="shrink-0" />{NOTEBOOKS.find(n => n.id === b.notebook_id)?.title || `${labels[b.kind]} ${b.sequence}`}</span>
          <span className="text-xs text-slate-600">{e.status === 'cancelled' && !b.processed_at ? 'Cancelado' : b.processed_at ? b.kind === 'credit' ? 'Liberada' : 'Encaminhado para envio' : b.due_at ? formatEvaluationDate(b.due_at) : 'Aguardando diagnóstico do ciclo'}</span>
        </li>)}</ul>
      </details>
      {e.plan_snapshot.notebook_rules?.crisis?.length > 0 && <CrisisLibrary enrollmentId={e.id} />}
    </article>)}
  </div>
}
