import React from 'react'
import { createRoot } from 'react-dom/client'
import { NotebookLibrary } from '../src/components/NotebookLibrary'
import { planTemplates } from '../src/lib/planTemplates'
import { cyclePayloadFromForm } from '../src/lib/planCatalog'
import '../src/index.css'

const plans=planTemplates.map(plan=>({...cyclePayloadFromForm(plan),name:plan.name,is_active:true,notebook_rules:plan.slug==='jornada-anual'?{...plan.notebook_rules,crisis:[5,6,7]}:plan.notebook_rules}))
createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-5xl p-4 sm:p-8"><NotebookLibrary plans={plans} /></main>)
