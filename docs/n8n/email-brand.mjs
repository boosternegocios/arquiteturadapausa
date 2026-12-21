// Portable renderer: the build script embeds this function in the n8n Code node.
// Texts supplied by the client. Authentication links must come from Supabase Auth.
export function prepareBrandEmail(incoming) {
  const b = incoming.body || incoming
  const key = b.event_key || incoming.headers?.['x-idempotency-key'] || b.request_id
  if (!key || !b.user?.email) throw new Error('Webhook sem identificador ou e-mail de destino.')
  const base = 'https://app.arquiteturadapausa.com'
  const site = 'https://arquiteturadapausa.com'
  const whatsapp = 'https://wa.me/5511997677347'
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const safeUrl = value => {
    const url = String(value)
    if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s<>"']*)?$/i.test(url)) throw new Error('Link inválido para o e-mail.')
    return esc(url)
  }
  const p = text => ({ type:'p',text })
  const cta = (label,href) => ({ type:'cta',label,href })
  const radars = { type:'radars' }
  const introRadars = 'Seus resultados nos Radares de Velocidade e Vitalidade já trouxeram indícios sobre onde está o principal dreno da sua energia. Eles são o coração da Arquitetura da Pausa e funcionam como bússolas que guiam sua jornada:'
  const futureRadars = 'Seus resultados nos Radares de Velocidade e Vitalidade trarão indícios sobre onde está o principal dreno da sua energia. Eles são o coração da Arquitetura da Pausa e funcionam como bússolas que guiam sua jornada:'
  const half = 'Mas sabemos que identificar o problema é apenas metade do caminho. A outra metade é ter um plano gentil e realista para resolvê-lo — sem tentar "consertar tudo de uma vez" e acabar exausta(o) no processo.'
  const dynamic = 'Seu plano recalibra conforme você evolui — porque sua energia não é estática, e nosso método respeita isso.'
  const closing = 'Lembre-se: pausa também é caminho. E esse caminho pode ser mais leve quando você não precisa trilhá-lo sozinha(o).'
  const disclaimer = 'A Arquitetura da Pausa trabalha gestão de energia e hábitos. Não substitui acompanhamento psicológico ou psiquiátrico, mas pode caminhar junto com ele.'
  const updatedCancellation = 'O plano pode ser cancelado a qualquer momento, sem multas, entrando em vigência a partir do mês seguinte. Não há reembolso proporcional para o mês em que o cancelamento foi solicitado.'
  let template

  if (b.event === 'email_confirmation') {
    if (!b.confirmation_url) throw new Error('A confirmação exige o link real gerado pelo Supabase Auth.')
    template = { id:1,subject:'Confirme seu e-mail — Arquitetura da Pausa',eyebrow:'UM GESTO DE CUIDADO',title:'Seu primeiro\npasso de pausa.',confirmation:true,blocks:[
      p('Que bom que você chegou até aqui. Criar uma conta na Arquitetura da Pausa é um gesto de cuidado — e a gente não quer transformar essa experiência em mais uma tarefa corrida e burocrática.'),
      p('Se você está lendo isto de madrugada, respira. Você pode ativar sua conta agora ou quando puder, pois ela não expira e o nosso relógio obedece ao seu ritmo, não ao contrário.'),
      p('Para ativar sua conta, é só clicar em:'),cta('Confirmar meu e-mail →',b.confirmation_url),
    ] }
  } else if (['user_email_confirmed','email_confirmed'].includes(b.event)) {
    template = { id:2,subject:'Seu e-mail está confirmado. Sua pausa começa no seu ritmo.',eyebrow:'SUA CONTA ESTÁ CONFIRMADA',title:'Arquitete\nsua pausa.',blocks:[
      p('Agora que seu e-mail está confirmado você pode fazer sua autoavaliação no seu ritmo para ver como está o seu Radar de Velocidade e de Vitalidade e descobrir que aspectos estão drenando a sua energia. Eles funcionam como bússolas que guiam sua jornada:'),
      radars,cta('Fazer autoavaliação →',base+'/autoavaliacao'),
      p('A partir daí, o caminho é seu: você pode fazer um diagnóstico pontual, uma trilha mais longa ou uma conversa individual com a Carolina.'),
      p('Uma coisa antes de você ir: se surgir qualquer dúvida, responda este e-mail ou fale com a gente no WhatsApp. A gente lê. De verdade.'),
    ] }
  } else if (b.event === 'welcome_notebook') {
    if (!b.notebook?.asset_url) throw new Error('O Caderno de Boas-Vindas ainda não foi cadastrado. Mantenha este envio desativado.')
    template = { id:3,subject:'Seu Caderno de Boas-Vindas chegou! Aproveite a leitura 📚',eyebrow:'BEM-VINDA(O) À JORNADA',title:'Uma leitura.\nNovos caminhos.',blocks:[
      p('É um prazer ter você com a gente! Ficamos muito felizes que você tenha se interessado pelo nosso Caderno de Boas-Vindas!'),
      p('Recomendamos que você salve o arquivo para acessar sempre que quiser. Boa leitura!'),
      p('Ah! Caso você ainda não tenha feito, não se esqueça de realizar sua autoavaliação gratuita no nosso site, para saber mais sobre a sua relação com o tempo e com o descanso e conhecer atividades e micro-hábitos que possam te ajudar a arquitetar sua pausa.'),
      p('Se você já fez sua autoavaliação, seus Radares de Velocidade e Vitalidade já trouxeram indícios sobre o que está drenando a sua energia, mas sabemos que identificar o problema é apenas metade do caminho. A outra metade é ter um plano gentil e realista para resolvê-lo — sem tentar "consertar tudo de uma vez" e acabar exausta(o) no processo.'),
      p('É exatamente para isso que existe a Arquitetura da Pausa.'),
      p('Diferente de cursos que jogam uma enxurrada de conteúdo no seu colo, nosso método se adapta ao seu ritmo:'),
      p('Você recebe 1 Caderno Temático por mês, sendo o primeiro focado no seu cansaço predominante e os seguintes, com outros conteúdos essenciais relacionados à gestão do tempo, da energia e das pausas, para que você absorva, pratique e não se sobrecarregue.'),
      p(dynamic),p('Se você sentiu que esse é o momento de transformar esse diagnóstico em ação, confira as condições especiais para quem já iniciou essa jornada com a gente:'),
      cta('Faça sua autoavaliação gratuita →',base+'/autoavaliacao'),p(closing),
    ] }
  } else if (b.event === 'fatigue_assessment_completed') {
    template = { id:4,subject:'Seu diagnóstico está pronto. E agora, que próximo passo você vai arquitetar?',eyebrow:'DO DIAGNÓSTICO À AÇÃO',title:'Escolha\nseu ritmo.',blocks:[
      p('Você deu o primeiro — e mais importante — passo: parou para olhar para si.'),p(introRadars),radars,p(half),
      p('Diferente de cursos que jogam uma enxurrada de conteúdo no seu colo, nossa metodologia é adaptativa ao seu ritmo:'),
      p('Você recebe 1 Caderno Temático por mês, focado no seu cansaço predominante.'),
      p('Nos meses seguintes, vamos enviar outros conteúdos essenciais relacionados à gestão do tempo, da energia e das pausas, para que você absorva, pratique e não se sobrecarregue.'),
      p(dynamic),p('Se você sentiu que esse é o momento de transformar esse diagnóstico em ação, confira as condições especiais para quem já iniciou essa jornada com a gente:'),
      cta('Conheça os planos e escolha seu ritmo →',base+'/creditos'),p(closing),
    ] }
  } else if (b.event === 'notebook_due') {
    if (!b.notebook?.asset_url) throw new Error('Caderno sem endereço do PDF.')
    const fatigue = {mental:'Mental',fisico:'Físico',emocional:'Emocional',sensorial:'Sensorial',social:'Social',criativo:'Criativo',espiritual:'Espiritual'}[b.evaluation?.primary_fatigue]
    const selection = fatigue
      ? `Seu Radar de Vitalidade indicou Cansaço ${fatigue}. Com base na sua autoavaliação e na trilha do seu plano, seu Caderno Temático deste mês é “${b.notebook.title}”.`
      : `Com base na sua autoavaliação e na trilha do seu plano, selecionamos um conteúdo para te ajudar a atuar onde você está demandando: “${b.notebook.title}”.`
    template = { id:5,subject:'🧭 Seu Radar recalibrou. O Caderno do Mês está na sua mesa.',preheader:'Veja seu próximo passo na jornada da Arquitetura da Pausa.',eyebrow:'SEU CADERNO DO MÊS',title:'Um próximo passo.\nNo seu tempo.',blocks:[
      p(introRadars),radars,p(selection),{type:'notebook',title:b.notebook.title},
      p('A sua energia não é estática e a sua jornada na Arquitetura da Pausa respeita isso. Este material não é mais uma tarefa para a sua lista de pendências. É o antídoto para ela. Leia no seu ritmo! 📘'),
      cta('Acessar meu Caderno Temático →',b.notebook.asset_url),
    ] }
  } else if (b.event === 'plan_purchased' && ['diagnostico-pontual','ciclo-trimestral','jornada-semestral','jornada-anual'].includes(b.plan?.slug)) {
    const slug = b.plan.slug
    const id = {'diagnostico-pontual':6,'ciclo-trimestral':7,'jornada-semestral':8,'jornada-anual':9}[slug]
    const months = {'ciclo-trimestral':3,'jornada-semestral':6,'jornada-anual':12}[slug]
    const opening = slug === 'jornada-anual' ? 'Que bom ter você de volta por aqui. Cuidar da própria energia e ritmo é um gesto de gentileza estratégica.' : 'Que bom ter você de volta. Cuidar da própria energia e ritmo é um gesto de gentileza estratégica.'
    const journey = slug === 'ciclo-trimestral'
      ? 'Quando nos sentimos muito esgotados, tentar resolver tudo de uma vez costuma gerar ainda mais cansaço. Por isso, ao longo dos próximos 3 meses, nós vamos caminhar juntos para substituir o piloto automático por pausas conscientes.'
      : months ? `Acelerar a vida levou anos e mudar hábitos exige paciência, tempo e maturidade para não transferir a ansiedade da produtividade para o próprio descanso. Este plano foi pensado exatamente para que você possa respirar e construir novos hábitos sem pressa. Por isso, ao longo dos próximos ${months} meses, vamos caminhar juntos para substituir o piloto automático por pausas conscientes.` : null
    const evolution = id >= 8
      ? 'Ao concluir, compare seus Radares de Velocidade e Vitalidade no momento anterior e atual. Você fará isso a cada 60 dias e este diagnóstico pode te ajudar a reordenar a rotina com mais consciência e com menos críticas.'
      : 'Ao concluir, compare seus Radares de Velocidade e Vitalidade no momento anterior e atual. Este diagnóstico é uma contribuição para te ajudar a reordenar a rotina com mais consciência e com menos críticas.'
    template = { id,subject:'Vamos calibrar seu ritmo no seu próprio tempo? 🧭',eyebrow:b.plan.name || 'SEU PLANO ESTÁ LIBERADO',title:'Seu ritmo.\nSeu próprio tempo.',policy:id>=7?(b.plan.cancellation_policy || updatedCancellation):null,blocks:[
      p(opening),...(journey?[p(journey)]:[]),
      p('Seu acesso à nova autoavaliação já está liberado. Lembre-se de que não há pressa: nosso relógio obedece ao seu tempo, e não o contrário.'),
      p(futureRadars),radars,p('Quando se sentir pronto(a), aqui está o passo a passo:'),
      {type:'step',number:'01',title:'Acesse sua avaliação',text:'Entre na sua área logada e responda às questões sem filtros nem pressa.'},
      {type:'step',number:'02',title:'Acompanhe sua evolução',text:evolution},
      ...(id===9?[
        p('Nos reuniremos a cada virada de estação para fazer rodas de conversa em que discutiremos conceitos aprendidos e hábitos internalizados.'),
        p('No seu 6º mês de jornada, você receberá um vídeo sobre os seus radares para avaliar sua evolução e traçar os ajustes para o segundo semestre.'),
      ]:[]),
      {type:'step',number:'03',title:'Pratique o essencial adotando micro-hábitos',text:'Com base no seu principal cansaço, faça e refaça os exercícios sugeridos porque às vezes demoramos para internalizar o que aprendemos. Constância é mais importante do que a intensidade.'},
      cta('Acessar minha autoavaliação →',base+'/autoavaliacao'),p('Conte com a gente nessa jornada.'),
    ] }
  } else if (b.event === 'mentorship_application') {
    template = { id:10,subject:'Vamos conversar sobre o seu Ciclo Diamante?',eyebrow:'CONVERSA DE ENCAIXE · CICLO DIAMANTE',title:'Uma conversa.\nUm novo caminho.',policy:b.plan?.cancellation_policy || 'O Ciclo pode ser cancelado a qualquer momento. No pagamento à vista, o reembolso é proporcional às sessões não realizadas, deduzindo-se o desconto de R$ 400. Sessões já fruídas são recalculadas pelo valor unitário de R$ 550. No parcelado, parcelas vincendas de sessões não efetuadas são canceladas.',blocks:[
      p('Que bom ter você de volta por aqui. Cuidar da própria energia e ritmo é um gesto de gentileza estratégica.'),
      p('Se você está recebendo este e-mail, é porque solicitou uma conversa de encaixe para o Plano Diamante, que consiste em um processo de Mentoria Estruturado para Arquitetar sua Pausa. Ele é ideal para pessoas que entendem que o que falta não é mais um conteúdo mas sim alguém que segure o fio da meada, caminhando junto mês a mês.'),
      p('Diferente de uma Mentoria de Carreira ou de plano de ação personalizado, que pode ser demandado de maneira pontual por alguém que fez a autoavaliação e os exercícios da Arquitetura da Pausa, o Diamante tem um passo a passo estruturado com base nas teses de mais de 90 pesquisadores que foram estudados para montar nosso método.'),
      p('Seu formato consiste em 8 sessões mensais online com a Carolina Rocha, com a duração de 50 minutos, indicadas para casos pré-clínicos de fadiga ou estresse crônico, mas insuficiente para casos de depressão e outros transtornos que precisam de acompanhamento psiquiátrico ou psicológico. Ele é um método poderoso para discutir hábitos e estilo de vida, mas não para curar processos de adoecimento que demandam o olhar de profissionais da saúde, podendo sim atuar como um complemento a tratamentos médicos e psiquiátricos.'),
      p('O que é necessário para que a pessoa possa fazer o método? O essencial é saber que está fadigada mas, além disso, ter vontade de mudar sua gestão energética e ter uma postura aberta para mudar alguns hábitos e rotinas.'),
      p('A conversa de encaixe é uma etapa essencial, em que a anamnese da pessoa indica se a Arquitetura da Pausa pode ajudá-la.'),
      p('Se você tem interesse em fazer a conversa de encaixe, por favor responda este e-mail indicando 4 opções de datas/horários em que você teria disponibilidade para uma conversa telefônica de 15 minutos.'),
    ] }
  } else {
    const fallback = {
      user_registered:['Bem-vinda à Arquitetura da Pausa','Sua conta foi criada. Acesse sua jornada e comece sua autoavaliação.','Acessar minha jornada','/autoavaliacao'],
      fatigue_assessment_started:['Sua autoavaliação começou','Você já deu o primeiro passo. Suas respostas ficam salvas para continuar quando precisar.','Continuar pelo histórico','/perfil'],
      assessment_draft_stale:['Sua pausa pode continuar de onde parou','Sua autoavaliação ainda está em andamento. No seu perfil, encontre a avaliação e clique em Continuar.','Continuar minha avaliação','/perfil'],
      plan_requested:['Recebemos sua solicitação de plano','Sua solicitação de plano personalizado foi recebida. Nossa equipe dará continuidade ao atendimento.','Acessar meu perfil','/perfil'],
      plan_purchased:['Seu plano foi confirmado','O pagamento do seu plano foi confirmado. Acompanhe as avaliações e os benefícios disponíveis na sua conta.','Ver meus créditos e planos','/creditos'],
      radar_recalibration_due:['É hora de recalibrar seu radar','Uma nova etapa da sua jornada está disponível. Acesse sua conta para iniciar a próxima autoavaliação.','Ver minhas avaliações disponíveis','/creditos'],
      kit_fulfillment_due:['Seu kit está em preparação','A etapa do seu kit físico começou. Nossa equipe organizará os dados necessários para a entrega.','Acessar minha conta','/perfil'],
      individual_session_due:['Chegou o mês da sua análise individual','Seu ciclo chegou à etapa da análise individual de evolução. Nossa equipe organizará o material previsto no seu plano.','Acessar minha conta','/perfil'],
      group_meeting_due:['Sua próxima Pausa da Estação','Seu ciclo chegou a uma nova etapa dos encontros em grupo. A equipe informará a data e o acesso ao encontro.','Acompanhar meu ciclo','/perfil'],
      plan_cycle_ended:['Seu ciclo chegou ao fim','Revisite sua evolução e os compromissos registrados no seu perfil. Você também pode conhecer os planos disponíveis para continuar.','Consultar meu histórico','/perfil'],
    }[b.event]
    if (!fallback) throw new Error('Evento de e-mail não configurado: '+b.event)
    template = {id:b.event,subject:fallback[0],eyebrow:'ARQUITETURA DA PAUSA',title:fallback[0],blocks:[p(fallback[1]),cta(fallback[2],base+fallback[3])]}
  }

  const bodyFont = "'Sora',Arial,Helvetica,sans-serif"
  const titleFont = "'Antonio','Arial Narrow',Arial,sans-serif"
  const paragraph = text => `<p style="margin:0 0 22px;font-family:${bodyFont};font-size:15px;line-height:27px;color:#004A4B;overflow-wrap:break-word;">${esc(text)}</p>`
  const blockHtml = block => {
    if (block.type==='p') return paragraph(block.text)
    if (block.type==='cta') return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 30px;width:100%;"><tr><td align="left"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#E96197" style="background:#E96197;"><a class="email-button" href="${safeUrl(block.href)}" style="display:inline-block;padding:18px 26px;border:1px solid #E96197;color:#002728;font-family:${titleFont};font-size:19px;font-weight:600;line-height:26px;letter-spacing:.3px;text-transform:uppercase;text-decoration:none;text-align:center;">${esc(block.label)}</a></td></tr></table></td></tr></table>`
    if (block.type==='notebook') return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 26px;border-top:1px solid #A8C8BF;border-bottom:1px solid #A8C8BF;"><tr><td style="padding:20px 0;"><p style="margin:0 0 8px;font-family:${bodyFont};font-size:10px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#004A4B;">SELECIONADO PARA VOCÊ · PDF EM ANEXO</p><p style="margin:0;font-family:${titleFont};font-size:29px;font-weight:600;line-height:38px;text-transform:uppercase;color:#004A4B;">${esc(block.title)}</p></td></tr></table>`
    if (block.type==='step') return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;"><tr><td width="46" valign="top" style="width:46px;color:#E96197;font-family:${titleFont};font-size:29px;font-weight:600;line-height:36px;">${block.number}</td><td valign="top"><p style="margin:0 0 6px;font-family:${bodyFont};font-size:15px;font-weight:600;line-height:24px;color:#004A4B;">${esc(block.title)}</p><p style="margin:0;font-family:${bodyFont};font-size:14px;line-height:25px;color:#004A4B;">${esc(block.text)}</p></td></tr></table>`
    if (block.type==='radars') return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 28px;background:#004A4B;"><tr><td style="padding:23px 24px 20px;"><p style="margin:0 0 9px;font-family:${titleFont};font-size:22px;font-weight:600;line-height:28px;letter-spacing:.3px;text-transform:uppercase;color:#39E3BD;">🏎️ Radar de Velocidade</p><p style="margin:0;font-family:${bodyFont};font-size:13px;line-height:24px;color:#F8F3E9;">Mede o ritmo da sua rotina. Ele revela se você está vivendo no piloto automático, correndo contra o tempo e acumulando urgências que drenam sua energia. É a sua relação com <strong>Cronos</strong>.</p></td></tr><tr><td style="padding:20px 24px 24px;border-top:1px solid #357776;"><p style="margin:0 0 9px;font-family:${titleFont};font-size:22px;font-weight:600;line-height:28px;letter-spacing:.3px;text-transform:uppercase;color:#39E3BD;">🔋 Radar de Vitalidade</p><p style="margin:0;font-family:${bodyFont};font-size:13px;line-height:24px;color:#F8F3E9;">Mede o seu “tanque de combustível”. Aponta quais áreas da sua vida (física, mental, emocional, sensorial, social, criativa e espiritual) estão recarregando suas baterias e quais estão consumindo sua reserva sem você perceber. É a sua capacidade de habitar <strong>Kairós</strong>.</p></td></tr></table>`
    return ''
  }
  const name = b.user.name || b.user.full_name || ''
  const preheader = template.preheader || template.subject
  const html = `<!doctype html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(template.subject)}</title>
<!--[if !mso]><!--><link href="https://fonts.googleapis.com/css2?family=Antonio:wght@400;600&family=Sora:wght@400;500;600&display=swap" rel="stylesheet"><!--<![endif]-->
<style>body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}table{border-collapse:collapse}img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}body{margin:0!important;padding:0!important;width:100%!important}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}@media screen and (max-width:640px){.email-outer{padding:0!important}.email-container{width:100%!important;max-width:100%!important}.email-pad{padding-left:24px!important;padding-right:24px!important}.email-hero{font-size:40px!important;line-height:48px!important}.email-button{display:block!important;font-size:18px!important;padding:17px 20px!important}.email-logo{width:120px!important;height:auto!important}}</style>
<!--[if mso]><style>body,table,td,p,a{font-family:Arial,sans-serif!important}h1{font-family:'Arial Narrow',Arial,sans-serif!important}</style><![endif]--></head>
<body style="background-color:#E9EDE7;margin:0;padding:0;"><div style="display:none;font-size:1px;line-height:1px;color:#E9EDE7;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(preheader)}&#847; &#847; &#847; &#847; &#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#E9EDE7"><tr><td class="email-outer" align="center" style="padding:34px 16px;">
<!--[if mso]><table role="presentation" width="640" align="center"><tr><td><![endif]-->
<table role="presentation" class="email-container" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;background:#F8F3E9;">
<tr><td class="email-pad" bgcolor="#002728" style="padding:24px 40px;background:#002728;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle"><img class="email-logo" src="https://arquiteturadapausa.com/wp-content/uploads/2026/03/logotipo_carolrocha_branco-300x157.webp" width="132" height="69" alt="Carol Rocha · Mentoria e Negócios" style="display:block;width:132px;height:69px;color:#F8F3E9;font-family:Arial,sans-serif;font-size:12px;"></td><td align="right" valign="middle" style="color:#39E3BD;font-family:${bodyFont};font-size:9px;font-weight:600;line-height:17px;letter-spacing:2px;">ARQUITETURA<br>DA PAUSA®</td></tr></table></td></tr>
<tr><td class="email-pad" bgcolor="#004A4B" style="background:#004A4B;padding:34px 40px 38px;"><p style="margin:0 0 20px;font-family:${bodyFont};font-size:10px;font-weight:600;line-height:18px;letter-spacing:2.5px;text-transform:uppercase;color:#39E3BD;">— ${esc(template.eyebrow)}</p><h1 class="email-hero" style="margin:0;font-family:${titleFont};font-size:49px;font-weight:600;line-height:59px;letter-spacing:-.5px;text-transform:uppercase;color:#F8F3E9;">${esc(template.title).replace(/\n/g,'<br>')}</h1><table role="presentation" width="52" cellpadding="0" cellspacing="0" border="0" style="width:52px;margin-top:23px;"><tr><td height="5" bgcolor="#E96197" style="height:5px;line-height:5px;font-size:1px;background:#E96197;">&nbsp;</td></tr></table></td></tr>
<tr><td class="email-pad" bgcolor="#F8F3E9" style="background:#F8F3E9;padding:36px 40px 16px;">${paragraph(name?'Olá, '+name+',':'Olá,')}${template.blocks.map(blockHtml).join('')}
<p style="margin:26px 0 4px;font-family:${bodyFont};font-size:14px;line-height:25px;color:#004A4B;">Um abraço,<br><strong>Equipe Arquitetura da Pausa®</strong></p><p style="margin:7px 0 29px;font-family:${titleFont};font-size:22px;font-weight:600;line-height:30px;text-transform:uppercase;color:#004A4B;">Pausa também é caminho.</p>
${b.is_test?'<p style="margin:0 0 20px;padding:12px;border:1px solid #D992AF;color:#004A4B;font-family:Arial,sans-serif;font-size:11px;line-height:18px;">PRÉVIA DE TESTE · Envio solicitado pelo painel administrativo.</p>':''}</td></tr>
<tr><td class="email-pad" bgcolor="#F8F3E9" style="padding:0 40px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="33%" height="2" bgcolor="#39E3BD" style="height:2px;font-size:1px;line-height:2px;">&nbsp;</td><td width="34%" height="2" bgcolor="#E96197" style="height:2px;font-size:1px;line-height:2px;">&nbsp;</td><td width="33%" height="2" bgcolor="#004A4B" style="height:2px;font-size:1px;line-height:2px;">&nbsp;</td></tr></table></td></tr>
<tr><td class="email-pad" bgcolor="#002728" style="background:#002728;padding:28px 40px 30px;">
${template.confirmation?`<p style="margin:0 0 16px;font-family:${bodyFont};font-size:11px;line-height:20px;color:#D5E3DE;">Você recebeu este e-mail porque criou uma conta em arquiteturadapausa.com. Se não foi você, desconsidere.</p>`:`<p style="margin:0 0 16px;font-family:${bodyFont};font-size:11px;line-height:20px;color:#D5E3DE;">${esc(disclaimer)}</p>`}
${template.policy?`<p style="margin:0 0 20px;font-family:${bodyFont};font-size:10px;line-height:19px;color:#D5E3DE;"><strong>Política de cancelamento</strong><br>${esc(template.policy)}</p>`:''}
<p style="margin:0;font-family:${bodyFont};font-size:11px;line-height:22px;color:#D5E3DE;">Precisa de ajuda? Responda este e-mail ou <a href="${whatsapp}" style="color:#39E3BD;text-decoration:underline;">fale com a gente no WhatsApp</a>.</p><p style="margin:17px 0 0;font-family:${bodyFont};font-size:10px;line-height:19px;color:#B6D0C7;">© ${new Date().getFullYear()} Arquitetura da Pausa® · Carolina Rocha<br><a href="${site}" style="color:#B6D0C7;text-decoration:underline;">arquiteturadapausa.com</a></p></td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`
  return { ...b,event_key:key,recipient:b.user.email,subject:(b.is_test?'[TESTE] ':'')+template.subject,html,template_id:template.id,
    requires_pdf:['notebook_due','welcome_notebook'].includes(b.event),preheader }
}
