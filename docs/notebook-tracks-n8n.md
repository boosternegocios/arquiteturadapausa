# Trilhas de cadernos e n8n

## Configuração no painel

1. Em **Admin > Planos > Acervo de cadernos**, os 15 títulos aparecem em uma lista, cada um com seu próprio material. Na linha do tema, clique em **Anexar PDF**, escolha um arquivo de até 20 MB e clique em **Salvar PDF**. A mesma linha mostra nome, tamanho, **Abrir PDF**, **Alterar PDF** e **Excluir PDF**. A exclusão pede confirmação e remove somente o anexo; mantém o tema e as regras dos planos. O PDF fica em um bucket privado do Supabase. O mesmo acervo atende todos os planos. Como alternativa, clique em **Usar link** e salve um endereço HTTPS do HTML ou PDF. A segurança de uma hospedagem externa é configurada naquele serviço.
2. Em **Trilha de cadernos**, defina a quantidade de envios, o intervalo em dias e a regra de cada posição: caderno fixo, maior cansaço, segundo maior cansaço ou fila dinâmica. Para começar no pagamento, escolha um caderno fixo no primeiro envio. Os modelos da cliente aguardam o diagnóstico do ciclo.
3. No anual, selecione **três** títulos no **Acervo de Crise** e cadastre seus links antes de ativar o plano. Eles ficam disponíveis em **Meus ciclos** desde a compra e não entram na fila de e-mails. A escolha fica registrada no ciclo comprado. Exemplo para a cliente revisar: Burnout, Fadiga Crônica e Papel das Pausas.
4. Em **Admin > Webhooks**, configure **Envio de caderno temático** e **Convite para refazer o Radar de Vitalidade**. O intervalo da trilha controla a frequência; o atraso do webhook é adicional. Os convites são agendados desde a compra e limitados ao número de reavaliações disponíveis no plano.

| Modelo | Sequência inicial |
| --- | --- |
| Diagnóstico Pontual | Sem cadernos; o relatório comparativo fica no perfil, com convite para o Trimestral quando disponível. |
| Trimestral | Maior cansaço → Relação com o Tempo → Gestão de Energia. |
| Semestral | Maior cansaço → Relação com o Tempo → Aceleração Social → segundo maior cansaço disponível → Gestão de Energia → Ilusão do Controle. |
| Anual | Primeiro o maior cansaço; depois fila dinâmica, com 12 envios no total e 3 títulos escolhidos para o Acervo de Crise. |

A fila dinâmica reavalia o último Radar de Vitalidade concluído com crédito daquele ciclo. Prioriza cansaços não enviados na ordem dos percentuais, depois os temas dos eixos I e II na ordem do acervo. Empates no percentual exibido: Mental, Físico, Emocional, Sensorial, Social, Criativo e Espiritual. Escolhas fixas futuras ficam reservadas. O sistema não precisa chamar um serviço de IA para aplicar essa regra.

## Fluxo de envio

O evento `notebook_due` traz `user.email`, `plan.slug`, `benefit.sequence` e `notebook: { id, title, asset_url }`. O ID identifica o caderno mesmo quando o n8n mantém seu próprio mapeamento de links e `asset_url` vem nulo. Use o assunto **Seu Caderno de Prática Chegou**.

Para PDFs anexados pelo painel, o sistema gera `notebook.asset_url` válido por sete dias, mais `file_name`, `mime_type` e `asset_url_expires_at`. No n8n, baixe esse URL durante o processamento e use o arquivo como anexo do e-mail; o anexo recebido não expira. Se preferir enviar apenas o link temporário, informe a validade ao destinatário. Cada tentativa gera um link atualizado. O Acervo de Crise na área de membros gera um novo acesso a cada clique, validando o direito ao material. Substituir o PDF não altera anexos de e-mails já enviados.

1. Verifique o `event_key` (também enviado em `X-Idempotency-Key`). Guarde a confirmação por essa chave no n8n para que uma nova tentativa não dispare o mesmo e-mail. Se a chave já foi confirmada, devolva a confirmação anterior.
2. Envie o e-mail com o link. Depois do sucesso, devolva HTTP 200 com `{"sent":true}`. Configure o nó [Respond to Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook/) depois do envio. A resposta não deve ser enviada no início do fluxo nem no caminho de falha.
3. Sem confirmação, o sistema tenta novamente com o mesmo caderno. Depois de esgotar as tentativas automáticas, **Webhooks > Tentar novamente** recoloca a entrega na fila. A próxima posição aguarda a confirmação da anterior. O sistema não interpreta o envio como prova de abertura ou leitura pelo destinatário.

`radar_recalibration_due` é um fluxo separado: envie um convite para iniciar a nova autoavaliação; o novo radar só muda a fila depois de concluído.

## Publicação

Aplique `20261104010000_notebook_tracks.sql` depois da migração de ciclos `20261103010000_plan_cycles.sql`. Publique `process-automation-webhooks` e as outras funções que embutem o módulo compartilhado `automation-webhooks.ts` (`dispatch-journey-event`, `start-paid-evaluation` e `send-plan-request`). Os pagamentos precisam estar na versão com `plan_snapshot`, conforme a [publicação inicial de ciclos](plan-cycles-n8n.md). A configuração da trilha vale para novas compras e não dispara entregas retroativas. Teste com uma URL de n8n de homologação antes de ativar o envio real.

Para anexar PDFs, aplique também `20261209010000_notebook_pdf_uploads.sql` antes de publicar o frontend e as funções. O upload valida extensão, tipo, assinatura PDF e limite de tamanho; o bucket restringe tipo/tamanho e as políticas restringem escrita a administradores. Leitura direta é permitida apenas a administradores e titulares do Acervo de Crise de ciclos ativos.
