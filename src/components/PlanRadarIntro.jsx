import { Activity, Gauge } from 'lucide-react'

export const PlanRadarIntro = () => (
  <section className="mb-6 border-b border-slate-200 pb-5 text-slate-700" aria-labelledby="plan-radar-title">
    <h4 id="plan-radar-title" className="text-xl font-bold text-primary">As duas bússolas que guiam sua jornada</h4>
    <dl className="mt-4 grid gap-4 md:grid-cols-2">
      <div>
        <dt className="flex items-center gap-2 text-sm font-bold text-primary"><Gauge size={18} /> Radar de Velocidade</dt>
        <dd className="mt-1 text-sm leading-relaxed">Mostra o ritmo da sua rotina, onde as urgências tomam espaço e como você se relaciona com o tempo de Cronos.</dd>
      </div>
      <div>
        <dt className="flex items-center gap-2 text-sm font-bold text-primary"><Activity size={18} /> Radar de Vitalidade</dt>
        <dd className="mt-1 text-sm leading-relaxed">Revela quais áreas recarregam ou drenam sua energia e ajuda a reconhecer o tempo vivido de Kairós.</dd>
      </div>
    </dl>
    <p className="mt-4 text-sm leading-relaxed"><strong className="text-primary">Recalibração dinâmica.</strong> Sua energia muda. Nos ciclos com cadernos adaptáveis, os próximos envios acompanham as novas avaliações.</p>
  </section>
)
