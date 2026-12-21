import { NotebookRulesFields } from './NotebookRulesFields'

const inputClass = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800'

export const PlanCycleFields = ({ form, onChange }) => {
  const field = (key, value) => onChange(prev => ({ ...prev, [key]: value }))
  return (
    <fieldset className="min-w-0 space-y-4 border-t border-slate-200 pt-4">
      <legend className="font-bold text-primary">Ciclo e benefícios</legend>
      <label className="block text-sm text-slate-600">Contratação
        <select className={inputClass} value={form.sale_mode} onChange={e => field('sale_mode', e.target.value)}>
          <option value="purchase">Compra direta</option><option value="application">Solicitação de avaliação inicial</option>
        </select>
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[
          ['duration_months', 'Duração em meses', 0, 36],
          ['evaluation_interval_days', 'Intervalo das avaliações (dias)', 0, 366],
          ['notebook_count', 'Envios de cadernos', 0, 15],
          ['group_meetings', 'Encontros em grupo', 0, 36],
          ['installment_count', 'Número de parcelas', 1, 12],
        ].map(([key, label, min, max]) => (
          <label key={key} className="block min-w-0 text-sm text-slate-600">{label}
            <input className={inputClass} type="number" min={min} max={max} value={form[key]} onChange={e => field(key, e.target.value)} />
          </label>
        ))}
        <label className="block text-sm text-slate-600">Valor de cada parcela (R$)
          <input className={inputClass} inputMode="decimal" value={form.installment_price} onChange={e => field('installment_price', e.target.value)} />
        </label>
      </div>
      {Number(form.notebook_count) > 0 && <label className="block text-sm text-slate-600">Primeiro caderno
        <select className={inputClass} value={form.notebook_start} onChange={e => field('notebook_start', e.target.value)}>
          <option value="diagnosis">Após o diagnóstico do ciclo</option><option value="purchase">Após a confirmação do pagamento</option>
        </select>
      </label>}
      <NotebookRulesFields form={form} onChange={onChange} />
      <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={form.kit_included} onChange={e => field('kit_included', e.target.checked)} />Kit físico incluído</label>
      <label className="block text-sm text-slate-600">Mês da análise individual (sessão ou vídeo, conforme os benefícios)
        <input className={inputClass} type="number" min="1" max="36" value={form.session_month} onChange={e => field('session_month', e.target.value)} />
      </label>
      {[
        ['badge', 'Selo de destaque'], ['cta_label', 'Texto do botão'],
      ].map(([key, label]) => <label key={key} className="block text-sm text-slate-600">{label}<input className={inputClass} value={form[key]} onChange={e => field(key, e.target.value)} /></label>)}
      <label className="block text-sm text-slate-600">Benefícios (um por linha)<textarea className={`${inputClass} min-h-32`} value={form.benefits_text} onChange={e => field('benefits_text', e.target.value)} /></label>
      <label className="block text-sm text-slate-600">Política de cancelamento<textarea className={`${inputClass} min-h-24`} value={form.cancellation_policy} onChange={e => field('cancellation_policy', e.target.value)} /></label>
    </fieldset>
  )
}
