# E-mails da Arquitetura da Pausa com Gmail

O sistema escolhe o evento, o destinatário, o momento e, quando aplicável, o PDF. O n8n envia. Você pode usar um único workflow e colar a mesma URL nos gatilhos desejados. Nenhuma conexão Gmail foi criada automaticamente.

## 1. Conectar o Gmail

No n8n, adicione um nó **Gmail**, crie sua credencial e entre com a conta que será remetente.

- **n8n Cloud:** na credencial Gmail OAuth2 use **Sign in with Google**.
- **n8n próprio:** no Google Cloud crie um projeto, habilite a **Gmail API**, configure o consentimento OAuth e crie um cliente OAuth do tipo **Web application**. Copie da credencial n8n o **OAuth Redirect URL** e cadastre-o nos redirecionamentos autorizados do cliente Google. Copie Client ID e Client Secret para a credencial n8n e entre com a conta remetente. Se o aplicativo estiver em teste, cadastre essa conta como usuário de teste. Para uso contínuo, revise o modo de publicação e a validade da autorização conforme o guia oficial.

Não envie senha, Client Secret ou código de autorização pelo chat.

Referência: https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service

## 2. Criar a entrada

Crie um workflow chamado **Arquitetura da Pausa — E-mails**. Primeiro nó: **Webhook**, renomeado para **Receber evento**.

- HTTP Method: **POST**.
- Path: use o identificador aleatório gerado pelo n8n ou um caminho exclusivo.
- Respond: **Using Respond to Webhook Node**.
- Ao publicar/ativar o workflow, copie **Production URL**. O endereço é do seu n8n, não do site. Não use `/webhook-test/`.
- Se `N8N_WEBHOOK_SECRET` estiver configurado no Supabase, configure o Webhook com Header Auth, nome `X-Webhook-Secret` e o mesmo valor. Sem esse segredo configurado, a URL exclusiva fica sendo a entrada; antes de uso amplo, combine uma credencial de cabeçalho e configure-a nas duas pontas.

Referência: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook

## 3. Preparar todos os assuntos e mensagens

Depois do Webhook, adicione um nó **Code**, nome exato **Preparar e-mail**, modo **Run Once for All Items**. Cole o conteúdo do arquivo `preparar-email.txt` desta pasta.

O código contém textos iniciais editáveis para os 13 gatilhos, coloca `[TESTE]` no assunto dos testes, preserva o destinatário escolhido e gera o botão correto. Não usa dados de clientes reais para os exemplos de teste. Revise os textos com a cliente antes de ativar as automações para clientes.

## 4. Guardar os envios para evitar repetições

Na aba **Data Tables** do n8n, crie `envios_arquitetura` com as colunas de texto `event_key`, `status` e `sent_at`.

Depois de Preparar e-mail:

1. Adicione **Data Table → Row → Get**, selecione a tabela e filtre `event_key` igual a `{{ $('Preparar e-mail').first().json.event_key }}`. Limite a uma linha. Nas configurações desse nó, ative **Always Output Data** para continuar quando a busca não achar nada.
2. Adicione **If**: o campo `{{ $json.status }}` é igual a `sent`?
3. **True:** já foi enviado; conecte diretamente à resposta de sucesso, sem passar pelo Gmail.
4. **False:** continue para decidir se há caderno.

Após o Gmail concluir, use **Data Table → Row → Upsert** com a mesma chave e os valores:

- `event_key`: `{{ $('Preparar e-mail').first().json.event_key }}`
- `status`: `sent`
- `sent_at`: `{{ $now.toISO() }}`

Isso reconhece novas tentativas de envios concluídos. Não garante execução única em cenários concorrentes ou falha entre o Gmail e o registro; se houver volume que permita essas condições, use uma fila com bloqueio/chave única. Antes de repetir um teste com erro de tempo, confira se a execução anterior já enviou.

Referência: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.datatable

## 5. Separar e-mails com e sem PDF

Na saída False anterior, adicione outro **If**: `{{ $('Preparar e-mail').first().json.event }}` igual a `notebook_due`.

### True: baixar o PDF e enviá-lo

Adicione **HTTP Request**, nome **Baixar PDF**:

- Method: **GET**.
- URL: `{{ $('Preparar e-mail').first().json.notebook.asset_url }}`.
- Authentication: **None**; o endereço temporário já autoriza o download.
- Options → Response → Response Format: **File**.
- Put Output in Field: `caderno`.
- Mantenha erros de download interrompendo o fluxo.

Depois adicione um **Code** chamado **Nome do anexo**:

```js
const item = $input.first();
if (!item.binary?.caderno) throw new Error('O PDF não foi baixado.');
item.binary.caderno.fileName = $('Preparar e-mail').first().json.notebook.file_name || 'caderno.pdf';
return [item];
```

Depois adicione **Gmail**, chamado **Enviar com PDF**:

- Credencial: sua conta Gmail.
- Resource: **Message**.
- Operation: **Send**.
- To: `{{ $('Preparar e-mail').first().json.recipient }}`.
- Subject: `{{ $('Preparar e-mail').first().json.subject }}`.
- Email Type: **HTML**.
- Message: `{{ $('Preparar e-mail').first().json.html }}`.
- Options → Attachments → Add Attachment → Attachment Field Name (in Input): `caderno`.
- Sender Name: `Arquitetura da Pausa`.

Conecte esse Gmail ao Upsert da etapa 4.

### False: enviar sem anexo

Crie outro Gmail **Enviar sem PDF**, com os mesmos To, Subject, HTML e Message. Não configure Attachments. Conecte ao mesmo Upsert da etapa 4.

Não use “Continue on Fail” no Gmail. O registro e a resposta de sucesso devem acontecer somente após o envio.

Referências:
https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httpRequest
https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.gmail/message-operations

## 6. Confirmar o sucesso

Adicione **Respond to Webhook**, chamado **Confirmar envio**:

- Respond With: **JSON**.
- Response Body: `{"sent":true}`.
- Response Code: **200**.

Conecte a esse nó o Upsert e o ramo “já enviado”. Nunca responda `sent:true` no começo nem no caminho de erro.

O sistema espera uma confirmação rápida. Download e envio demorados podem terminar no n8n depois de o painel indicar tempo esgotado; confira Executions antes de clicar de novo. Nos envios reais há novas tentativas automáticas com a mesma chave.

Referência: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook

## 7. Conectar ao painel e testar

1. Publique/ative o workflow no n8n.
2. Copie a Production URL do Webhook.
3. Em https://app.arquiteturadapausa.com/admin abra **Webhooks**.
4. Cole a mesma URL em cada gatilho que usará este workflow e salve. Pode manter o gatilho desativado enquanto testa.
5. Em **Planos**, clique em **Testar** no plano escolhido.
6. Preencha seu e-mail. Escolha o tipo de e-mail; para cadernos escolha o envio da trilha e o maior cansaço simulado.
7. Clique em **Enviar teste para este e-mail**. O teste chama imediatamente a URL de produção salva; ignora o atraso e funciona com o plano pausado. Não cria compra, avaliação ou crédito e não se repete automaticamente.
8. Confira **Executions** no n8n e caixa de entrada/spam do Gmail de destino. Para cadernos confira também se o PDF recebido é o esperado.
9. Em **Webhooks → Últimos envios**, os testes aparecem com a identificação “Teste”.
10. Após aprovar os textos e receber os testes, ative os gatilhos desejados e salve. Ative os planos somente depois da revisão.

Diagnóstico Pontual não permite teste de caderno porque não inclui esse benefício. Para o Diamante, teste “Solicitação da mentoria”. Trimestral/Semestral/Anual permitem os envios de suas trilhas.

Ativar um gatilho pode colocar benefícios já vencidos ainda não processados na fila. Revise seus ciclos antes de ativar. Os testes isolados não processam essa fila.

## 8. Gatilhos e prazos

| Evento | Mensagem sugerida | Atraso no painel |
| --- | --- | --- |
| user_registered | Boas-vindas | 0 ou o prazo desejado |
| fatigue_assessment_started | Confirmação de início | 0; opcional |
| assessment_draft_stale | Continuar avaliação | 1 dia, por exemplo |
| fatigue_assessment_completed | Convite a solicitar plano | 2 dias, por exemplo; confere novamente se não solicitou |
| plan_requested | Solicitação recebida | 0 ou o prazo desejado |
| plan_purchased | Compra confirmada | 0 |
| notebook_due | PDF do caderno | 0; a trilha já define os 30 dias |
| radar_recalibration_due | Refazer o radar | 0; o plano já define o intervalo |
| kit_fulfillment_due | Kit em preparação | 0; equipe organiza logística |
| individual_session_due | Agendar sessão | 0; calendário do plano define o marco |
| group_meeting_due | Etapa do encontro em grupo | 0; calendário define o marco, não a data real de uma reunião |
| plan_cycle_ended | Encerramento/continuidade | 0 |
| mentorship_application | Candidatura recebida | 0 |

Não coloque Wait de 30/60 dias no n8n: os agendamentos pertencem ao sistema.

## 9. URLs do sistema para botões

| Uso | Endereço |
| --- | --- |
| Entrar | https://app.arquiteturadapausa.com/entrar |
| Cadastro | https://app.arquiteturadapausa.com/cadastro |
| Iniciar a jornada | https://app.arquiteturadapausa.com/autoavaliacao |
| Histórico e continuar avaliação | https://app.arquiteturadapausa.com/perfil |
| Comprar plano / avaliações disponíveis | https://app.arquiteturadapausa.com/creditos |
| Solicitar plano personalizado | https://app.arquiteturadapausa.com/plano-de-acao |
| Radar de Velocidade | https://app.arquiteturadapausa.com/radar-velocidade |
| Radar de Vitalidade | https://app.arquiteturadapausa.com/radar-vitalidade |
| Exercícios | https://app.arquiteturadapausa.com/exercicios |
| Admin | https://app.arquiteturadapausa.com/admin |

O PDF usa o URL recebido em `notebook.asset_url`, que muda por envio. As páginas da jornada exigem login; o n8n não precisa consultar respostas privadas nem de uma chave de administrador para enviar esses e-mails.
