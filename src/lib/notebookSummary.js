const fatigueNames = {9:'físico',10:'mental',11:'emocional',12:'social',13:'sensorial',14:'criativo',15:'espiritual'}

export function notebookDeliverySummary(notebookId, plans = []) {
  const id = Number(notebookId)
  return plans.flatMap(plan => {
    const rules = plan.notebook_rules
    const count = Number(plan.notebook_count) || 0
    if (!count || !rules?.slots?.length) return []
    const name = `${plan.name}${plan.is_active === false ? ' (pausado para novas compras)' : ''}`
    if ((rules.crisis || []).includes(id)) return [{name,kind:'crisis',text:'Acervo de Crise: acesso na área de membros desde a compra. Não é enviado na sequência mensal.'}]
    const slots = rules.slots.slice(0,count)
    const fixedIds = slots.filter(slot => slot.mode === 'fixed').map(slot => slot.id)
    const start = plan.notebook_start === 'purchase' ? 'a confirmação do pagamento' : 'a conclusão da autoavaliação do ciclo'
    const gap = Number(rules.interval_days)
    const cadence = gap > 0 ? `um envio a cada ${gap} dia${gap===1?'':'s'}` : 'um envio por mês'
    const uses = []
    const adaptive = []
    slots.forEach((slot,index) => {
      const sequence = index + 1
      const when = index === 0 ? `após ${start}` : `${gap > 0 ? `${index*gap} dias` : `${index} mês(es)`} após ${start}`
      if (slot.mode === 'fixed' && slot.id === id) {
        uses.push(`${sequence}º envio, ${when}`)
      }
      if (fixedIds.includes(id)) return
      if (slot.mode === 'primary' && fatigueNames[id]) uses.push(`${sequence}º envio, ${when}, se o cansaço ${fatigueNames[id]} for o predominante no radar`)
      if (slot.mode === 'secondary' && fatigueNames[id]) uses.push(`${sequence}º envio, ${when}, se o cansaço ${fatigueNames[id]} for a segunda prioridade disponível no radar`)
      if (slot.mode === 'adaptive' && (fatigueNames[id] || (id>=1 && id<=8))) adaptive.push(sequence)
    })
    if (adaptive.length) {
      const range = adaptive.length===1 ? `no ${adaptive[0]}º envio` : `entre o ${adaptive[0]}º e o ${adaptive.at(-1)}º envio`
      uses.push(fatigueNames[id]
        ? `pode entrar ${range}, conforme o radar mais recente e os cadernos ainda não enviados`
        : `pode entrar ${range}, após os cadernos de cansaço disponíveis, sem repetir os já enviados`)
      uses.push(`calendário iniciado após ${start}`)
    }
    return uses.length ? [{name,kind:'email',text:`${uses.join('; ')}. Trilha: ${cadence}.`}] : []
  })
}
