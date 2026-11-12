import { serviceFetch } from './automation-webhooks.ts'

export const planPaymentTerms = (plan: Record<string, unknown>, option: unknown) => {
  if (plan.sale_mode === 'application') throw new Error('Este plano funciona por solicitação de avaliação inicial.')
  if (option !== undefined && !['cash', 'installments'].includes(String(option))) throw new Error('Condição de pagamento inválida.')
  const installmentCount = option === 'installments' ? Number(plan.installment_count) : 1
  const amountCents = option === 'installments'
    ? Number(plan.installment_amount_cents) * installmentCount
    : Number(plan.amount_cents)
  if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 12 || !Number.isInteger(amountCents) || amountCents <= 0) throw new Error('Condição de pagamento indisponível.')
  return { amountCents, installmentCount, paymentOption: option === 'installments' ? 'installments' : 'cash' }
}

export const releaseOrderCredits = async (orderId: unknown) => {
  const response = await serviceFetch('rpc/release_plan_credits', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_order_id: orderId }),
  })
  if (!response?.ok) throw new Error('Pagamento confirmado, mas não foi possível liberar os benefícios. A confirmação será reprocessada.')
  return Number(await response.json())
}
