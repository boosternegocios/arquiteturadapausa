import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { NOTEBOOKS } from '../lib/notebooks'

export const NotebookLibrary = () => {
  const [assets, setAssets] = useState(null)
  const [id, setId] = useState(1)
  const [url, setUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    let alive = true
    supabase.from('notebook_assets').select('id,asset_url').then(({ data, error }) => {
      if (!alive) return
      if (error) { setMessage({ error: true, text: 'Não foi possível carregar o acervo. Verifique se a atualização dos cadernos foi aplicada no Supabase.' }); return }
      const loaded = Object.fromEntries(data.map(asset => [asset.id, asset.asset_url]))
      setAssets(loaded)
      setUrl(loaded[1] || '')
    })
    return () => { alive = false }
  }, [])

  const save = async (e) => {
    e.preventDefault()
    setMessage(null)
    const link = url.trim()
    try {
      if (link && new URL(link).protocol !== 'https:') throw new Error('HTTPS')
    } catch {
      setMessage({ error: true, text: 'Informe um endereço HTTPS válido.' })
      return
    }
    setSaving(true)
    try {
      const { data, error } = await supabase.from('notebook_assets').update({ asset_url: link || null }).eq('id', id).select('id,asset_url').single()
      if (error) throw error
      setAssets(prev => ({ ...prev, [data.id]: data.asset_url }))
      setMessage({ error: false, text: 'Link atualizado.' })
    } catch (error) {
      console.error('Erro ao salvar link do caderno:', error)
      setMessage({ error: true, text: 'Não foi possível salvar o link do caderno.' })
    } finally { setSaving(false) }
  }

  return <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
    <h3 className="mb-4 text-xl font-bold text-primary">Acervo de cadernos</h3>
    {message && <p role={message.error ? 'alert' : 'status'} className={`mb-4 text-sm font-semibold ${message.error ? 'text-red-700' : 'text-emerald-700'}`}>{message.text}</p>}
    {assets && <form onSubmit={save} className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
      <label className="min-w-0 text-sm font-medium text-slate-600">Caderno
        <select disabled={saving} value={id} onChange={e => { const next = Number(e.target.value); setId(next); setUrl(assets[next] || ''); setMessage(null) }} className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          {NOTEBOOKS.map(n => <option key={n.id} value={n.id}>{n.id}. {n.title}{assets[n.id] ? '' : ' (sem link)'}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm font-medium text-slate-600">Link do HTML ou PDF
        <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" />
      </label>
      <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-60"><Save size={16} />{saving ? 'Salvando...' : 'Salvar link'}</button>
    </form>}
  </section>
}
