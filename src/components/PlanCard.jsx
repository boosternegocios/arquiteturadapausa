import { Check, CreditCard, Send } from 'lucide-react'
import { formatPlanPrice } from '../lib/payments'

export const PlanCard = ({ plan, busy, onPurchase, onApply }) => {
  const application = plan.sale_mode === 'application'
  const installments = Number(plan.installment_count || 1)
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-lg border border-slate-200 border-t-4 border-t-mint bg-white p-5">
      {plan.badge && <span className="self-start rounded bg-mint/20 px-2 py-1 text-xs font-bold text-primary">{plan.badge}</span>}
      <h4 className="text-xl font-bold text-primary">{plan.name}</h4>
      <div className="text-primary">
        {installments > 1 && plan.installment_amount_cents > 0 && <p className="text-xl font-bold">{installments}x {formatPlanPrice({ ...plan, amount_cents: plan.installment_amount_cents })}</p>}
        <p className="text-sm font-bold">{formatPlanPrice(plan)} à vista</p>
        {installments > 1 && plan.installment_amount_cents > 0 && <p className="text-xs text-slate-500">Total parcelado: {formatPlanPrice({ ...plan, amount_cents: installments * plan.installment_amount_cents })}</p>}
      </div>
      {plan.description && <p className="text-sm leading-relaxed text-slate-600">{plan.description}</p>}
      <ul className="space-y-2 text-sm text-slate-600">
        {(plan.benefits?.length ? plan.benefits : [`${plan.evaluation_credits} autoavaliação(ões)`]).map((benefit, i) => <li key={i} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-primary" /><span className="min-w-0 break-words">{benefit}</span></li>)}
      </ul>
      {plan.cancellation_policy && <details className="text-xs leading-relaxed text-slate-500"><summary className="cursor-pointer font-bold">Política de cancelamento</summary><p className="mt-2 whitespace-pre-wrap">{plan.cancellation_policy}</p></details>}
      <div className="mt-auto space-y-2 pt-2">
        <button type="button" disabled={busy} onClick={() => application ? onApply(plan) : onPurchase(plan, 'cash')} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-3 text-sm font-bold text-white disabled:opacity-60">
          {application ? <Send size={17} className="shrink-0" /> : <CreditCard size={17} className="shrink-0" />}<span>{busy ? 'Aguarde...' : plan.cta_label || (application ? 'Solicitar avaliação inicial' : 'Comprar plano')}{!application && installments > 1 && <span className="block text-xs font-medium">À vista: {formatPlanPrice(plan)}</span>}</span>
        </button>
        {!application && installments > 1 && <button type="button" disabled={busy} onClick={() => onPurchase(plan, 'installments')} className="w-full rounded-lg border border-primary px-3 py-2.5 text-sm font-bold text-primary disabled:opacity-60">Pagar em {installments} parcelas</button>}
      </div>
    </article>
  )
}
