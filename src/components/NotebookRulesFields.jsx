import { NOTEBOOKS } from '../lib/notebooks'

const input = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800'
const modes = [['primary', 'Maior cansaço do radar'], ['secondary', 'Segundo maior cansaço'], ['adaptive', 'Fila dinâmica'], ['fixed', 'Caderno fixo']]

export function NotebookRulesFields({ form, onChange }) {
  const count = Math.min(15, Math.max(0, Number(form.notebook_count) || 0))
  if (!count) return null
  const rules = { interval_days: 30, recalibration_days: 0, crisis: [], ...form.notebook_rules }
  const slots = Array.from({ length: count }, (_, i) => form.notebook_rules?.slots?.[i] || { mode: i === 0 && form.notebook_start === 'diagnosis' ? 'primary' : 'adaptive' })
  const set = (patch) => onChange(prev => ({ ...prev, notebook_rules: { ...rules, slots, ...patch } }))
  const updateSlot = (index, slot) => set({ slots: slots.map((s, i) => i === index ? slot : s) })
  return (
    <fieldset className="min-w-0 space-y-4 border-t border-slate-200 pt-4">
      <legend className="font-bold text-primary">Trilha de cadernos</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-600">Intervalo entre envios (dias)
          <input className={input} type="number" min="1" max="366" value={rules.interval_days} onChange={e => set({ interval_days: Number(e.target.value) })} />
        </label>
        <label className="text-sm text-slate-600">Convite para refazer o radar (dias; 0 desativa)
          <input className={input} type="number" min="0" max="366" value={rules.recalibration_days} onChange={e => set({ recalibration_days: Number(e.target.value) })} />
        </label>
      </div>
      <ol className="divide-y divide-slate-100">
        {slots.map((slot, index) => <li className="grid items-start gap-2 py-2 sm:grid-cols-[6rem_1fr_1fr]" key={index}>
          <span className="pt-2 text-sm font-bold text-primary">Envio {index + 1}</span>
          <select aria-label={`Regra do envio ${index + 1}`} className={input} value={slot.mode} onChange={e => updateSlot(index, { mode: e.target.value, ...(e.target.value === 'fixed' ? { id: 1 } : {}) })}>
            {modes.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
          {slot.mode === 'fixed' && <select aria-label={`Caderno do envio ${index + 1}`} className={input} value={slot.id} onChange={e => updateSlot(index, { mode: 'fixed', id: Number(e.target.value) })}>
            {NOTEBOOKS.map(n => <option key={n.id} value={n.id}>{n.id}. {n.title}</option>)}
          </select>}
        </li>)}
      </ol>
      {count <= 12 && <details className="rounded-lg border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-bold text-primary">Acervo de Crise ({rules.crisis.length}/3)</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {NOTEBOOKS.map(n => <label key={n.id} className="flex items-start gap-2 text-sm text-slate-600">
            <input className="mt-1" type="checkbox" checked={rules.crisis.includes(n.id)} disabled={!rules.crisis.includes(n.id) && rules.crisis.length === 3} onChange={e => set({ crisis: e.target.checked ? [...rules.crisis, n.id] : rules.crisis.filter(id => id !== n.id) })} />
            {n.id}. {n.title}
          </label>)}
        </div>
      </details>}
    </fieldset>
  )
}
