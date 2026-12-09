# Planos e automações dos ciclos

Implementação iniciada em 03/11/2026. Migrações e nove Edge Functions publicadas em 09/12/2026 no projeto `noybugsrzlxbzjgstjff`. A versão do site acompanha a branch `main` pelo Vercel. Os quatro planos novos permanecem pausados para revisão.

## Cadastro

Admin > Planos permite carregar cinco modelos editáveis. Carregar um modelo não cria nem ativa o plano. As compras antigas conservam suas condições; novas compras guardam uma cópia das condições do plano no pedido e no ciclo.

Os preços são de uma compra única: R$ 67; trimestral R$ 260 à vista ou 3 x R$ 89 (R$ 267); semestral R$ 470 ou 6 x R$ 79 (R$ 474); anual R$ 1.290 ou 12 x R$ 127 (R$ 1.524). Não existe cobrança recorrente nesta implementação. O Diamante exibe R$ 4.000 ou 8 x R$ 550, mas abre uma solicitação de avaliação inicial, sem checkout e sem liberar crédito pela aplicação.

Os modelos de caderno usam o diagnóstico do ciclo como primeiro gatilho e 30 dias entre os envios. O trimestral usa 30 dias entre avaliações; o semestral e o anual, 60. O anual prevê seis avaliações contando a inicial. Intervalo zero entre avaliações libera todos os créditos juntos. Veja [trilhas de cadernos e configuração no n8n](notebook-tracks-n8n.md) para o contrato atual; o exemplo abaixo é o formato legado.

Kit e sessão individual geram tarefas para a equipe via n8n. Endereço de entrega e agendamentos são obtidos pela equipe/n8n. Encontros em grupo geram marcos igualmente distribuídos pelo ciclo, a partir do início, não reservas em datas de eventos ao vivo. Políticas de cancelamento são informativas; cálculo de reembolso e cancelamento de parcelas precisam ser realizados no provedor de pagamento. Estornos/cancelamentos confirmados no pedido suspendem entregas futuras e revogam créditos ainda disponíveis.

## Webhooks

Admin > Webhooks: configurar URL, atraso e ativação por gatilho. Nenhuma URL é pré-configurada.

| Evento | Momento base |
| --- | --- |
| `plan_purchased` | Confirmação de pagamento |
| `notebook_due` | Cada mês do calendário de cadernos |
| `kit_fulfillment_due` | Início do ciclo com kit |
| `individual_session_due` | Início do mês configurado (mês 6 = início + 5 meses) |
| `group_meeting_due` | Marcos dos encontros do ciclo |
| `plan_cycle_ended` | Final do período contratado |
| `mentorship_application` | Formulário do Diamante recebido |

O atraso soma-se à data base. A função `process-automation-webhooks`, já chamada pelo cron a cada minuto, prepara os benefícios e processa as entregas. Uma configuração desativada não gera novas entregas; benefícios vencidos ainda não agendados entram na fila quando a configuração é ativada. Entregas já agendadas mantêm URL/atraso capturados. Para suspender um ciclo, o pedido deve receber confirmação de cancelamento/estorno.

Exemplo de caderno:

```json
{
  "event": "notebook_due",
  "event_key": "id-unico-do-beneficio",
  "delivery_id": "id-da-entrega",
  "user": { "id": "id-do-usuario", "email": "cliente@example.com" },
  "plan": { "slug": "ciclo-trimestral", "name": "Ciclo Trimestral", "notebook_count": 3 },
  "enrollment": { "id": "id-do-ciclo", "order_id": "id-do-pedido", "started_at": "2026-11-03T12:00:00Z" },
  "benefit": { "id": "id-unico-do-beneficio", "sequence": 1, "due_at": "2026-11-03T12:00:00Z" },
  "evaluation": { "id": "id-da-avaliacao", "scores": { "mental": 72 }, "primary_fatigue": "mental", "tied_fatigues": ["mental"] }
}
```

No contrato atual, a plataforma já escolhe o material e entrega `notebook.id`, `notebook.title` e `notebook.asset_url`. Para PDFs anexados, n8n baixa o arquivo e o inclui no e-mail. O maior cansaço usa percentuais normalizados porque as categorias têm máximos diferentes (80, 90 ou 50 pontos). Empates usam a prioridade Mental, Físico, Emocional, Sensorial, Social, Criativo e Espiritual. O diagnóstico considerado pertence ao ciclo comprado. Veja o guia de trilhas para a seleção dinâmica e o tratamento dos links temporários.

Deduplicar persistentemente por `event_key` antes de enviar email/PDF. O mesmo valor vai em `X-Idempotency-Key`. Há até cinco tentativas com espera crescente e recuperação de processamento interrompido após dez minutos. O destino HTTP pode ter recebido uma tentativa cuja resposta se perdeu, por isso a deduplicação no n8n é necessária. Resposta HTTP 2xx confirma recebimento pelo n8n, não a entrega de email ao destinatário.

Os materiais reais e os novos fluxos n8n ainda precisam ser cadastrados e testados. O sistema permite anexar PDFs no painel e produz o gatilho com o material escolhido; n8n baixa o PDF e faz o envio.

## Publicação e validação

1. Aplicar `supabase/migrations/20261103010000_plan_cycles.sql` depois das migrações anteriores.
2. Publicar todas as funções que incluem o shared atualizado: `create-payment-order`, `create-payment-preference`, `process-card-payment`, `process-pix-payment`, `mercado-pago-webhook`, `dispatch-journey-event`, `start-paid-evaluation`, `send-plan-request`, `process-automation-webhooks`.
3. Manter `verify_jwt = false` somente no processador, com a autenticação interna por segredo/admin existente. Conferir o cron existente e executar uma chamada autenticada ao processador.
4. Publicar o frontend. Criar os planos a partir dos modelos e confirmar os dois pontos ainda pendentes antes de ativá-los.
5. Configurar os webhooks para um fluxo de teste e testar com comprador/cartão de teste do Mercado Pago. Conferir as condições de parcelamento sem juros da conta para o total efetivo coincidir com o preço anunciado; o Brick restringe quantidade de parcelas, mas não define taxas do provedor. Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/card-payment-brick/advanced-features/configure-installments

`npm test` executa testes em PostgreSQL local PGlite e simulações HTTP, sem dados de clientes. `npm run lint` e `npm run build` validam frontend. A prévia visual fica em `/tests/plans-preview.html` no Vite e usa dados de exemplo. `node tests/plans-ui.qa.mjs` verifica 375, 768 e 1440px com Chrome instalado e servidor na porta 5184.
