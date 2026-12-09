import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FileText, Save, Upload } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { NOTEBOOKS } from '../lib/notebooks'
import { NOTEBOOK_ASSET_FIELDS, notebookDownloadUrl, saveNotebookPdf, validateNotebookPdf } from '../lib/notebookFiles'

export const NotebookLibrary = () => {
  const [assets, setAssets] = useState(null)
  const [id, setId] = useState(1)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [opening, setOpening] = useState(false)
  const [message, setMessage] = useState(null)
  const inputRef = useRef(null)

  useEffect(() => {
    let alive = true
    supabase.from('notebook_assets').select(NOTEBOOK_ASSET_FIELDS).then(({ data, error }) => {
      if (!alive) return
      if (error) { setMessage({ error: true, text: 'Não foi possível carregar o acervo. Verifique a atualização dos arquivos de cadernos no Supabase.' }); return }
      const loaded = Object.fromEntries(data.map(asset => [asset.id, asset]))
      setAssets(loaded)
      setUrl(loaded[1]?.asset_url || '')
    })
    return () => { alive = false }
  }, [])

  const selectFile = async (event) => {
    const input = event.target
    const selected = input.files?.[0]
    setFile(null)
    setMessage(null)
    if (!selected) return
    try {
      await validateNotebookPdf(selected)
      setFile(selected)
    } catch (error) {
      input.value = ''
      setMessage({ error: true, text: error.message })
    }
  }

  const savePdf = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const data = await saveNotebookPdf(supabase, id, file)
      setAssets(prev => ({ ...prev, [data.id]: data }))
      setUrl('')
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      setMessage({ error: false, text: 'PDF anexado e salvo. Ele será usado nos próximos envios deste caderno.' })
    } catch (error) {
      setMessage({ error: true, text: error.message })
    } finally { setSaving(false) }
  }

  const saveLink = async (event) => {
    event.preventDefault()
    setMessage(null)
    const link = url.trim()
    try {
      if (!link || new URL(link).protocol !== 'https:') throw new Error('HTTPS')
    } catch {
      setMessage({ error: true, text: 'Informe um endereço HTTPS válido.' })
      return
    }
    setSaving(true)
    try {
      const { data, error } = await supabase.from('notebook_assets').update({
        asset_url: link, storage_path: null, file_name: null, file_size: null,
      }).eq('id', id).select(NOTEBOOK_ASSET_FIELDS).single()
      if (error) throw error
      setAssets(prev => ({ ...prev, [data.id]: data }))
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      setMessage({ error: false, text: 'Link salvo. Os próximos envios deste caderno usarão esse endereço.' })
    } catch {
      setMessage({ error: true, text: 'Não foi possível salvar o link do caderno.' })
    } finally { setSaving(false) }
  }

  const open = async () => {
    const target = window.open('', '_blank')
    if (target) target.opener = null
    setOpening(true)
    try {
      const link = await notebookDownloadUrl(supabase, assets[id])
      if (!link) throw new Error('O caderno ainda não tem material cadastrado.')
      if (target) target.location.replace(link)
      else throw new Error('Permita abrir uma nova aba para visualizar o caderno.')
    } catch (error) {
      target?.close()
      setMessage({ error: true, text: error.message })
    } finally { setOpening(false) }
  }

  const current = assets?.[id]
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="text-xl font-bold text-primary">Acervo de cadernos</h3>
    <p className="mt-1 text-sm text-slate-600">Escolha o caderno e anexe o PDF que será entregue aos clientes. Os planos usam este mesmo acervo.</p>
    {message && <p role={message.error ? 'alert' : 'status'} className={`mt-4 rounded-xl border p-3 text-sm font-semibold ${message.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{message.text}</p>}
    {assets && <div className="mt-5 space-y-4">
      <label className="block text-sm font-bold text-primary">Caderno
        <select disabled={saving} value={id} onChange={event => {
          const next = Number(event.target.value)
          setId(next); setUrl(assets[next]?.asset_url || ''); setFile(null); setMessage(null)
          if (inputRef.current) inputRef.current.value = ''
        }} className="mt-2 block w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-slate-800">
          {NOTEBOOKS.map(n => <option key={n.id} value={n.id}>{n.id}. {n.title}{assets[n.id]?.storage_path ? ' · PDF anexado' : assets[n.id]?.asset_url ? ' · Link cadastrado' : ' · Sem material'}</option>)}
        </select>
      </label>
      {(current?.storage_path || current?.asset_url) && <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-primary/15 bg-mint/10 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3"><FileText className="mt-1 shrink-0 text-primary" size={20} /><div className="min-w-0">
          <p className="break-words text-sm font-bold text-primary">{current.file_name || 'Link cadastrado'}</p>
          <p className="mt-1 text-xs text-slate-600">{current.storage_path ? `PDF salvo · ${(current.file_size / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB` : 'Material disponível por endereço externo'}</p>
        </div></div>
        <button type="button" disabled={saving || opening} onClick={open} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-primary/20 bg-white px-4 py-2 text-sm font-bold text-primary disabled:opacity-60"><ExternalLink size={15} />{opening ? 'Abrindo...' : current.storage_path ? 'Abrir PDF' : 'Abrir material'}</button>
      </div>}
      <div className="rounded-xl border-2 border-dashed border-primary/20 bg-slate-50 p-4 sm:p-5">
        <label className="block text-sm font-bold text-primary"><span className="mb-3 flex items-center gap-2"><Upload size={18} />{current?.storage_path ? 'Substituir PDF' : 'Anexar arquivo PDF'}</span>
          <input ref={inputRef} type="file" accept=".pdf,application/pdf" disabled={saving} onChange={selectFile} className="block w-full min-w-0 text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-primary file:px-3 file:py-2 file:font-bold file:text-white" />
        </label>
        <p className="mt-3 text-xs text-slate-500">PDF de até 20 MB. Após escolher, clique em Salvar PDF.{current?.asset_url ? ' O PDF substituirá o link nos próximos envios.' : ''}</p>
        {file && <p className="mt-3 break-words text-sm font-medium text-primary">Selecionado: {file.name}</p>}
        <button type="button" onClick={savePdf} disabled={!file || saving} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-pink px-5 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto"><Save size={16} />{saving ? 'Salvando...' : 'Salvar PDF'}</button>
      </div>
      <details className="rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer text-sm font-bold text-primary">Prefiro usar um link externo</summary>
        <form onSubmit={saveLink} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block min-w-0 flex-1 text-sm font-medium text-slate-600">Link do HTML ou PDF
            <input type="url" required disabled={saving} value={url} onChange={event => setUrl(event.target.value)} placeholder="https://" className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" />
          </label>
          <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-60"><Save size={16} />Salvar link</button>
        </form>
        {current?.storage_path && <p className="mt-3 text-xs text-slate-500">Ao salvar o link, ele passará a ser o material deste caderno no lugar do PDF.</p>}
      </details>
    </div>}
  </section>
}
