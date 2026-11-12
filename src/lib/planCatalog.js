import { notebookRulesPreset, validateNotebookRules } from './notebooks.js'

export const emptyCycleFields = {
  sale_mode: 'purchase', duration_months: '0', evaluation_interval_days: '0',
  notebook_count: '0', notebook_start: 'diagnosis', installment_count: '1',
  installment_price: '', badge: '', cta_label: '', benefits_text: '',
  cancellation_policy: '', kit_included: false, session_month: '', group_meetings: '0',
  notebook_rules: null,
}

export const cycleFieldsFromPlan = (plan) => ({
  ...emptyCycleFields,
  ...Object.fromEntries(['sale_mode', 'notebook_start', 'badge', 'cta_label', 'cancellation_policy', 'kit_included']
    .filter(key => plan[key] != null).map(key => [key, plan[key]])),
  ...Object.fromEntries(['duration_months', 'evaluation_interval_days', 'notebook_count', 'installment_count', 'group_meetings']
    .map(key => [key, String(plan[key] ?? emptyCycleFields[key])])),
  session_month: plan.session_month == null ? '' : String(plan.session_month),
  installment_price: plan.installment_amount_cents ? String(plan.installment_amount_cents / 100) : '',
  benefits_text: (plan.benefits || []).join('\n'),
  notebook_rules: plan.notebook_rules ?? notebookRulesPreset(plan.slug),
})

export const parseMoneyCents = (value) => Math.round(Number(String(value).replace(',', '.')) * 100)

export const cyclePayloadFromForm = (form) => {
  const payload = {
    sale_mode: form.sale_mode,
    duration_months: Number(form.duration_months),
    evaluation_interval_days: Number(form.evaluation_interval_days),
    notebook_count: Number(form.notebook_count),
    notebook_start: form.notebook_start,
    installment_count: Number(form.installment_count),
    installment_amount_cents: form.installment_price ? parseMoneyCents(form.installment_price) : null,
    badge: form.badge.trim() || null,
    cta_label: form.cta_label.trim() || null,
    benefits: form.benefits_text.split('\n').map(line => line.trim()).filter(Boolean),
    cancellation_policy: form.cancellation_policy.trim() || null,
    kit_included: Boolean(form.kit_included),
    session_month: form.session_month === '' ? null : Number(form.session_month),
    group_meetings: Number(form.group_meetings),
  }
  for (const [key, max] of [['duration_months', 36], ['evaluation_interval_days', 366], ['notebook_count', 36], ['group_meetings', 36]]) {
    if (!Number.isInteger(payload[key]) || payload[key] < 0 || payload[key] > max) throw new Error('Confira as quantidades e os intervalos dos benefícios.')
  }
  if (!Number.isInteger(payload.installment_count) || payload.installment_count < 1 || payload.installment_count > 12) throw new Error('Informe entre 1 e 12 parcelas.')
  if (payload.installment_count > 1 && !(payload.installment_amount_cents > 0)) throw new Error('Informe o valor de cada parcela.')
  if (payload.notebook_count > payload.duration_months) throw new Error('A quantidade de cadernos mensais não pode ultrapassar a duração do ciclo.')
  if (payload.session_month !== null && (!Number.isInteger(payload.session_month) || payload.session_month < 1 || payload.session_month > payload.duration_months)) throw new Error('O mês da sessão deve estar dentro do ciclo.')
  if (!['purchase', 'application'].includes(payload.sale_mode) || !['purchase', 'diagnosis'].includes(payload.notebook_start)) throw new Error('Configuração de plano inválida.')
  const configured = form.notebook_rules || { interval_days: 30, recalibration_days: 0, crisis: [], slots: [] }
  const slots = Array.from({ length: Math.min(payload.notebook_count, 15) }, (_, i) => configured.slots[i] || { mode: i === 0 && form.notebook_start === 'diagnosis' ? 'primary' : 'adaptive' })
  if (payload.notebook_count && payload.notebook_start === 'purchase' && slots[0].mode !== 'fixed') throw new Error('Para enviar o primeiro caderno após o pagamento, escolha um caderno fixo para o primeiro envio.')
  if (payload.notebook_count || form.notebook_rules) payload.notebook_rules = validateNotebookRules({ ...configured, slots }, payload.notebook_count, form.is_active)
  return payload
}
