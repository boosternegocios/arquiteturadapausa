import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PlanCard } from '../src/components/PlanCard'
import { PlanCycleFields } from '../src/components/PlanCycleFields'
import { planTemplates } from '../src/lib/planTemplates'
import { cyclePayloadFromForm } from '../src/lib/planCatalog'
import '../src/index.css'

export const Preview = () => {
  const [form, setForm] = useState(planTemplates[1])
  const [selection, setSelection] = useState('')
  return <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
    <h1 className="text-3xl font-bold text-primary">Planos da Arquitetura da Pausa</h1>
    <p role="status" className="text-sm text-primary">{selection || 'Prévia local com dados de exemplo'}</p>
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {planTemplates.map(p => <PlanCard key={p.slug} plan={{ ...cyclePayloadFromForm(p), evaluation_credits: p.evaluation_credits, name: p.name, description: p.description, amount_cents: Number(p.price)*100 }} onPurchase={(_, mode) => setSelection(`${p.name}: ${mode}`)} onApply={() => setSelection('Solicitar avaliação inicial')} />)}
    </div>
    <section className="max-w-xl rounded-lg border border-slate-200 bg-white p-5"><h2 className="mb-4 text-xl font-bold text-primary">Configuração do plano</h2><PlanCycleFields form={form} onChange={setForm} /></section>
  </main>
}
createRoot(document.getElementById('root')).render(<Preview />)
