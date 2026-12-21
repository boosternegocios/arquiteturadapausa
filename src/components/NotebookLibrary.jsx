import { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, FileText, Link2, Pencil, Save, Trash2, Upload, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { NOTEBOOKS } from '../lib/notebooks'
import { notebookDeliverySummary } from '../lib/notebookSummary'
import { NOTEBOOK_ASSET_FIELDS, NOTEBOOK_BUCKET, notebookDownloadUrl, removeNotebookAttachment, saveNotebookPdf, validateNotebookPdf } from '../lib/notebookFiles'

const actionClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-primary hover:bg-slate-50 disabled:opacity-50'
const dangerClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2.5 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50'

function NotebookRow({ notebook, asset, plans, onUpdate }) {
  const [editor, setEditor] = useState(null)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingCleanup, setPendingCleanup] = useState(null)
  const [message, setMessage] = useState(null)
  const inputRef = useRef(null)
  const actionRef = useRef(null)
  const hasPdf = Boolean(asset.storage_path)
  const hasMaterial = hasPdf || Boolean(asset.asset_url)
  const usage = notebookDeliverySummary(notebook.id, plans)

  const edit = (mode) => {
    setEditor(mode); setUrl(asset.asset_url || ''); setFile(null); setMessage(null); setConfirmDelete(false)
  }

  const selectFile = async (event) => {
    const input = event.target
    const selected = input.files?.[0]
    setFile(null); setMessage(null)
    if (!selected) return
    setBusy(true)
    try {
      await validateNotebookPdf(selected)
      setFile(selected)
    } catch (error) {
      input.value = ''
      setMessage({ error: true, text: error.message })
    } finally { setBusy(false) }
  }

  const savePdf = async () => {
    setBusy(true); setMessage(null)
    try {
      const data = await saveNotebookPdf(supabase, notebook.id, file)
      onUpdate(data)
      setFile(null); setEditor(null)
      setMessage({ error: false, text: 'PDF salvo neste caderno.' })
    } catch (error) { setMessage({ error: true, text: error.message }) }
    finally { setBusy(false) }
  }

  const saveLink = async (event) => {
    event.preventDefault()
    const link = url.trim()
    try {
      if (!link || new URL(link).protocol !== 'https:') throw new Error('HTTPS')
    } catch {
      setMessage({ error: true, text: 'Informe um endereço HTTPS válido.' })
      return
    }
    setBusy(true); setMessage(null)
    try {
      const { data, error } = await supabase.from('notebook_assets').update({
        asset_url: link, storage_path: null, file_name: null, file_size: null,
      }).eq('id', notebook.id).select(NOTEBOOK_ASSET_FIELDS).single()
      if (error) throw error
      onUpdate(data); setEditor(null); setFile(null)
      setMessage({ error: false, text: 'Link salvo neste caderno.' })
    } catch { setMessage({ error: true, text: 'Não foi possível salvar o link do caderno.' }) }
    finally { setBusy(false) }
  }

  const open = async () => {
    const target = window.open('', '_blank')
    if (target) target.opener = null
    setOpening(true)
    try {
      const link = await notebookDownloadUrl(supabase, asset)
      if (!link || !target) throw new Error('Permita abrir uma nova aba para visualizar o caderno.')
      target.location.replace(link)
    } catch (error) {
      target?.close()
      setMessage({ error: true, text: error.message })
    } finally { setOpening(false) }
  }

  const remove = async () => {
    setBusy(true); setMessage(null)
    try {
      const result = await removeNotebookAttachment(supabase, asset)
      onUpdate(result.asset)
      setEditor(null); setFile(null); setConfirmDelete(false)
      if (result.storageError) {
        setPendingCleanup(asset.storage_path)
        setMessage({ error: true, text: 'O PDF foi retirado deste caderno, mas falta apagar o arquivo do armazenamento. Clique em Tentar excluir arquivo.' })
      } else {
        setMessage({ error: false, text: hasPdf ? 'PDF excluído. Você pode anexar um novo arquivo neste caderno.' : 'Link removido deste caderno.' })
      }
      requestAnimationFrame(() => actionRef.current?.focus())
    } catch (error) { setMessage({ error: true, text: error.message }) }
    finally { setBusy(false) }
  }

  const retryCleanup = async () => {
    setBusy(true)
    try {
      const { error } = await supabase.storage.from(NOTEBOOK_BUCKET).remove([pendingCleanup])
      if (error) throw error
      setPendingCleanup(null)
      setMessage({ error: false, text: 'Arquivo excluído do armazenamento.' })
    } catch {
      setMessage({ error: true, text: 'Não foi possível apagar o arquivo do armazenamento. Tente novamente.' })
    } finally { setBusy(false) }
  }

  return <li className="min-w-0 p-4 sm:p-5">
    <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${hasMaterial ? 'bg-mint/25 text-primary' : 'bg-slate-100 text-slate-500'}`}>{String(notebook.id).padStart(2, '0')}</span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h4 className="text-lg font-bold text-primary">{notebook.title}</h4>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${hasMaterial ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{hasMaterial && <Check size={12} />}{hasPdf ? 'PDF anexado' : hasMaterial ? 'Link cadastrado' : 'Sem material'}</span>
          </div>
          {hasPdf ? <p className="mt-1 break-all text-xs leading-relaxed text-slate-600"><FileText size={13} className="mr-1 inline" />{asset.file_name}<span className="ml-2 whitespace-nowrap text-slate-400">{(asset.file_size / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB</span></p>
            : <p className="mt-1 text-xs text-slate-500">{hasMaterial ? 'Material disponível por link externo.' : 'Anexe o PDF correspondente a este tema.'}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {hasMaterial && <button type="button" disabled={busy || opening} onClick={open} className={actionClass}><ExternalLink size={15} />{opening ? 'Abrindo...' : hasPdf ? 'Abrir PDF' : 'Abrir link'}</button>}
        <button ref={actionRef} type="button" disabled={busy} onClick={() => edit('pdf')} className={hasMaterial ? actionClass : 'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50'}>{hasMaterial ? <Pencil size={15} /> : <Upload size={15} />}{hasPdf ? 'Alterar PDF' : 'Anexar PDF'}</button>
        {hasMaterial ? <button type="button" disabled={busy} onClick={() => { setConfirmDelete(true); setEditor(null); setMessage(null) }} className={dangerClass}><Trash2 size={15} />{hasPdf ? 'Excluir PDF' : 'Excluir link'}</button>
          : <button type="button" disabled={busy} onClick={() => edit('link')} className={actionClass}><Link2 size={15} />Usar link</button>}
      </div>
    </div>
    {message && <p role={message.error ? 'alert' : 'status'} className={`mt-3 rounded-lg px-3 py-2 text-sm font-medium ${message.error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{message.text}</p>}
    <div className="mt-4 rounded-lg border-l-2 border-mint bg-slate-50 px-4 py-3">
      <p className="text-xs font-bold uppercase tracking-wide text-primary">Como e quando este caderno é usado</p>
      {usage.length ? <ul className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">{usage.map(item=><li key={item.name}><strong className="text-primary">{item.name}:</strong> {item.text}</li>)}</ul>
        : <p className="mt-2 text-xs leading-relaxed text-slate-600">Não participa da trilha nem do Acervo de Crise dos planos atualmente configurados.</p>}
    </div>
    {pendingCleanup && <button type="button" onClick={retryCleanup} disabled={busy} className={`mt-2 ${dangerClass}`}>Tentar excluir arquivo</button>}
    {confirmDelete && <div role="group" aria-label={`Confirmar exclusão de ${notebook.title}`} className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-bold text-red-800">{hasPdf ? 'Excluir o PDF' : 'Excluir o link'} de “{notebook.title}”?</p>
      {hasPdf && <p className="mt-1 break-all text-sm text-red-700">{asset.file_name}</p>}
      <p className="mt-2 text-sm text-slate-600">Este caderno ficará sem material até você cadastrar outro. O tema e as regras dos planos serão mantidos.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} onClick={() => { setConfirmDelete(false); actionRef.current?.focus() }} className={actionClass}>Cancelar</button>
        <button type="button" disabled={busy} onClick={remove} className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Trash2 size={15} />{busy ? 'Excluindo...' : 'Confirmar exclusão'}</button>
      </div>
    </div>}
    {editor && <div className="mt-4 rounded-xl border border-primary/15 bg-slate-50 p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h5 className="text-sm font-bold text-primary">{editor === 'pdf' ? hasPdf ? 'Alterar PDF' : 'Anexar PDF' : 'Cadastrar link'} · {notebook.title}</h5>
        <button type="button" disabled={busy} aria-label={`Fechar edição de ${notebook.title}`} onClick={() => { setEditor(null); setFile(null); actionRef.current?.focus() }} className="rounded-lg p-2 text-slate-500 hover:bg-white"><X size={18} /></button>
      </div>
      {editor === 'pdf' ? <>
        <label className="block text-sm font-medium text-slate-700">Arquivo PDF de {notebook.title}
          <input ref={inputRef} type="file" accept=".pdf,application/pdf" disabled={busy} onChange={selectFile} className="mt-2 block w-full min-w-0 text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2.5 file:font-bold file:text-primary" />
        </label>
        <p className="mt-3 text-xs text-slate-500">PDF de até 20 MB.{hasMaterial ? ' Ao salvar, o arquivo substituirá somente o material deste caderno.' : ''}</p>
        {file && <p className="mt-3 break-all text-sm text-primary">Selecionado: {file.name}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={savePdf} disabled={!file || busy} className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-pink px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Save size={16} />{busy ? 'Salvando...' : 'Salvar PDF'}</button>
          <button type="button" disabled={busy} onClick={() => { setEditor('link'); setMessage(null) }} className={actionClass}><Link2 size={15} />Usar link externo</button>
        </div>
      </> : <form onSubmit={saveLink} className="space-y-3">
        <label className="block text-sm font-medium text-slate-700">Link do HTML ou PDF de {notebook.title}
          <input type="url" required disabled={busy} value={url} onChange={event => setUrl(event.target.value)} placeholder="https://" className="mt-2 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5" />
        </label>
        {hasPdf && <p className="text-xs text-slate-500">Ao salvar o link, ele passará a ser o material deste caderno no lugar do PDF.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Save size={15} />{busy ? 'Salvando...' : 'Salvar link'}</button>
          <button type="button" disabled={busy} onClick={() => { setEditor('pdf'); setFile(null); setMessage(null) }} className={actionClass}><Upload size={15} />Anexar PDF</button>
        </div>
      </form>}
    </div>}
  </li>
}

export const NotebookLibrary = ({ plans = [] }) => {
  const [assets, setAssets] = useState(null)
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    let alive = true
    supabase.from('notebook_assets').select(NOTEBOOK_ASSET_FIELDS).then(({ data, error }) => {
      if (!alive) return
      if (error) { setLoadError('Não foi possível carregar os cadernos. Atualize a página para tentar novamente.'); return }
      setAssets(Object.fromEntries((data || []).map(asset => [asset.id, asset])))
    })
    return () => { alive = false }
  }, [])
  const count = assets ? NOTEBOOKS.filter(n => assets[n.id]?.storage_path || assets[n.id]?.asset_url).length : 0
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <div className="flex flex-col gap-3 border-b border-slate-200 bg-mint/10 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div><h3 className="text-xl font-bold text-primary">Acervo de cadernos</h3><p className="mt-1 text-sm text-slate-600">Anexe o PDF na linha do tema correspondente. Cada caderno tem seu próprio arquivo.</p><p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">Resumos para novas compras; ciclos existentes mantêm a trilha da compra. Cada caderno é enviado uma vez por ciclo, após a confirmação do anterior pelo n8n. O horário considera o atraso do webhook.</p></div>
      {assets && <span className="shrink-0 self-start rounded-full bg-white px-3 py-2 text-xs font-bold text-primary">{count} de {NOTEBOOKS.length} com material</span>}
    </div>
    {loadError ? <p role="alert" className="m-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
      : !assets ? <p role="status" className="p-6 text-sm text-slate-500">Carregando cadernos...</p>
        : <ul aria-label="Lista de cadernos" className="divide-y divide-slate-100">{NOTEBOOKS.map(notebook => <NotebookRow key={notebook.id} notebook={notebook} plans={plans} asset={assets[notebook.id] || {id:notebook.id}} onUpdate={data => setAssets(prev => ({...prev,[data.id]:data}))} />)}</ul>}
  </section>
}
