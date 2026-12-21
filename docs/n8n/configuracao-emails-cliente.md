# E-mails da cliente · dezembro de 2026

O workflow `Arquitetura da Pausa — E-mails e Cadernos` usa o nó **Preparar e-mail** com os textos em `email-brand.mjs`. Rode `node scripts/build-email-brand.mjs` para gerar o código portátil e as dez prévias HTML. O remetente continua sendo a credencial **Gmail Booster**; o endereço contato@arquiteturadapausa.com será configurado pelo responsável depois.

| Texto | Origem |
| --- | --- |
| 1. Confirmação de e-mail | Supabase Auth, com o link real `{{ .ConfirmationURL }}`. HTML em `supabase-confirmacao.html`. Não enviar um link genérico do site. |
| 2. E-mail confirmado | `user_email_confirmed`, criado pelo trigger de confirmação de Auth da migração abaixo. |
| 3. Caderno de Boas-Vindas | Rascunho `welcome_notebook`; nenhum gatilho configurado enquanto o arquivo estiver pendente. |
| 4. Divulgação dos planos | `fatigue_assessment_completed`; preserva a condição existente de não ter solicitado plano ao chegar o prazo. |
| 5. Caderno mensal | `notebook_due`, com o PDF real, título da trilha e cansaço do radar. Cadernos fixos de tempo/energia usam seu título real. |
| 6–9. Compra de plano | `plan_purchased`, separado pelo `plan.slug`. |
| 10. Conversa de encaixe | `mentorship_application`, 8 sessões mensais e resposta ao e-mail para combinar horários. |

As demais mensagens já existentes mantêm seu propósito com o novo layout. A decisão final do usuário é **compra única parcelada no cartão**, sem transformar os planos em assinaturas recorrentes.

## Banco e confirmação

Aplicar `supabase/migrations/20261221010000_email_journey_and_plan_copy.sql` **após publicar o renderizador no n8n**. A migração:

- Atualiza as descrições, benefícios e políticas do catálogo, sem alterar preços, parcelas ou snapshots das compras existentes.
- Troca no catálogo a sessão do 6º mês do anual por vídeo de evolução e a mentoria do Diamante por sessões mensais.
- Cria `user_email_confirmed` a partir da confirmação real do Supabase Auth, com chave única por usuário e sem enviar mensagens retroativas.
- Reaproveita a URL do antigo cadastro e desativa o aviso genérico antigo apenas se ambos usam o mesmo fluxo de e-mail.

Colar o conteúdo de `supabase-confirmacao.html` em **Supabase → Authentication → Email templates → Confirm signup**. A entrega dessa confirmação depende do remetente/SMTP ou hook de e-mail configurado no Auth; a credencial Gmail do n8n não é automaticamente uma configuração de SMTP do Supabase. Não alterar a exigência de confirmação de conta só para trocar o layout.

## Aparência e compatibilidade

Cores extraídas do site: mint `#39E3BD`, rosa `#E96197`, verde `#004A4B`, verde escuro `#002728` e creme `#F8F3E9`. Antonio nos títulos e Sora no texto, com fontes alternativas para clientes que bloqueiam fontes externas. Gmail pode usar essas alternativas; o HTML mantém texto acessível e responsivo.

## Testar

Admin → Planos → Testar. Use o destinatário aprovado. O título do e-mail recebe `[TESTE]`. Um resultado de sucesso exige `sent:true` do n8n após o Gmail. O PDF é anexado e o botão também aponta para o link temporário do material. As mensagens de teste não criam compras nem créditos.
