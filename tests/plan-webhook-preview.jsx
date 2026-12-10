import React from 'react'
import { createRoot } from 'react-dom/client'
import { PlanWebhookTest } from '../src/components/PlanWebhookTest'
import { planTemplates } from '../src/lib/planTemplates'
import { cyclePayloadFromForm } from '../src/lib/planCatalog'
import '../src/index.css'

createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-8">{planTemplates.map((p,i)=><article key={p.slug} className="flex items-center justify-between gap-3 rounded-xl bg-white p-4"><h2 className="text-lg text-primary">{p.name}</h2><PlanWebhookTest plan={{...cyclePayloadFromForm(p),id:`00000000-0000-4000-8000-00000000000${i+1}`,name:p.name,evaluation_credits:Number(p.evaluation_credits),is_active:false}}/></article>)}</main>)
