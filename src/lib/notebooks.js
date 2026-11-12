export const NOTEBOOKS = [
  'A Relação com o Tempo', 'Gestão de Energia', 'Aceleração Social', 'Ilusão do Controle',
  'Papel das Pausas', 'Burnout', 'Fadiga Crônica', 'Redução da Jornada', 'Cansaço Físico',
  'Cansaço Mental', 'Cansaço Emocional', 'Cansaço Social', 'Cansaço Sensorial', 'Cansaço Criativo',
  'Cansaço Espiritual',
].map((title, index) => ({ id: index + 1, title }))

const fixed = (id) => ({ mode: 'fixed', id })
const first = { mode: 'primary' }

export const notebookRulesPreset = (slug) => {
  if (slug === 'ciclo-trimestral') return { interval_days: 30, slots: [first, fixed(1), fixed(2)], crisis: [], recalibration_days: 0 }
  if (slug === 'jornada-semestral') return { interval_days: 30, slots: [first, fixed(1), fixed(3), { mode: 'secondary' }, fixed(2), fixed(4)], crisis: [], recalibration_days: 60 }
  if (slug === 'jornada-anual') return { interval_days: 30, slots: [first, ...Array.from({ length: 11 }, () => ({ mode: 'adaptive' }))], crisis: [], recalibration_days: 60 }
  return null
}

export const validateNotebookRules = (rules, count, active) => {
  if (!count) return null
  if (!rules || !Number.isInteger(rules.interval_days) || rules.interval_days < 1 || rules.interval_days > 366) throw new Error('Informe um intervalo de 1 a 366 dias entre cadernos.')
  if (!Number.isInteger(rules.recalibration_days) || rules.recalibration_days < 0 || rules.recalibration_days > 366) throw new Error('Informe um intervalo válido para os convites de recalibração.')
  if (rules.slots.length !== count || rules.slots.some(slot => !['fixed', 'primary', 'secondary', 'adaptive'].includes(slot.mode))) throw new Error('Configure uma regra para cada envio de caderno.')
  const ids = [...rules.crisis, ...rules.slots.filter(s => s.mode === 'fixed').map(s => s.id)]
  if (ids.some(id => !Number.isInteger(id) || id < 1 || id > 15) || new Set(ids).size !== ids.length) throw new Error('Escolha cadernos diferentes para os envios fixos e para o Acervo de Crise.')
  if (count + rules.crisis.length > 15) throw new Error('O total de envios e cadernos do Acervo de Crise não pode ultrapassar 15.')
  if (rules.crisis.length > 3 || (active && count === 12 && rules.crisis.length !== 3)) throw new Error('Selecione os três cadernos do Acervo de Crise antes de ativar o plano com 12 envios.')
  return rules
}
