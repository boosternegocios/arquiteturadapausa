import { emptyCycleFields } from './planCatalog.js'
import { notebookRulesPreset } from './notebooks.js'

const base = { ...emptyCycleFields, is_active: false, sort_order: '1' }
const caderno = '1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia'

export const planTemplates = [
  {
    ...base, slug: 'diagnostico-pontual', name: 'Diagnóstico Pontual', price: '67', evaluation_credits: '1',
    description: 'Sentiu que alguma coisa mudou desde a última vez que parou para pensar nisso, mas não sabe dizer o quê? Quer entender de maneira pontual que aspecto está drenando sua energia? O diagnóstico situacional pode ser um excelente ponto de partida!',
    benefits_text: 'Autoavaliação completa: atualização do Radar de Velocidade e Radar de Vitalidade\nRelatório comparativo do diagnóstico anterior com o atual',
    cta_label: 'Atualizar meu diagnóstico por R$ 67',
  },
  {
    ...base, slug: 'ciclo-trimestral', name: 'Ciclo Trimestral', price: '260', evaluation_credits: '3', evaluation_interval_days: '30', duration_months: '3', notebook_count: '3', installment_count: '3', installment_price: '89', badge: 'Mais Procurado',
    description: 'Você sente o peso do cansaço todo santo dia, mas a intenção de pausar sempre perde para a urgência da agenda. Este pacote existe para te ajudar a ampliar seu entendimento quanto a esse ciclo vicioso.',
    benefits_text: `Autoavaliação mensal para recalibrar seu diagnóstico\n${caderno}`,
    cancellation_policy: 'Sem reembolso proporcional.', cta_label: 'Iniciar plano trimestral',
  },
  {
    ...base, slug: 'jornada-semestral', name: 'Jornada Sustentável Semestral', price: '470', evaluation_credits: '3', evaluation_interval_days: '60', duration_months: '6', notebook_count: '6', installment_count: '6', installment_price: '79', badge: 'Melhor Custo-Benefício',
    description: 'Mudar hábitos que levaram anos para serem formados leva tempo. Se você já tentou resolver tudo de uma vez e voltou para o início, este plano foi desenhado com o tempo de maturação que a mudança de verdade exige.',
    benefits_text: `3 autoavaliações completas, a cada 60 dias, com relatórios comparativos\n${caderno}`,
    cancellation_policy: 'Sem reembolso proporcional.', cta_label: 'Garantir plano semestral',
  },
  {
    ...base, slug: 'jornada-anual', name: 'Jornada Anual Imersiva', price: '1290', evaluation_credits: '6', evaluation_interval_days: '60', duration_months: '12', notebook_count: '12', installment_count: '12', installment_price: '127', badge: 'Experiência Completa', kit_included: true, session_month: '6', group_meetings: '4',
    description: 'A experiência mais completa da Arquitetura da Pausa: o único plano com material físico em casa e uma conversa individual com a Carolina.',
    benefits_text: `6 autoavaliações para recalibrar o Radar de Vitalidade, uma a cada 60 dias\nKit físico: livro Carreira é Ação dedicado + Workbook Oficial impresso\nSessão Individual de Calibração (30 min) com Carolina Rocha, no 6º mês\n4 Pausas da Estação: encontros trimestrais online ao vivo em grupo\n${caderno}\nAcesso ao Acervo de Crise desde a compra`,
    cancellation_policy: 'Em caso de saída antecipada do plano à vista, o desconto concedido será deduzido do valor estornado, cobrando-se o valor cheio do plano pelos meses utilizados. Para cancelamento do plano, em caso de pagamento mensal, os valores dos itens do pacote serão abatidos do reembolso das parcelas futuras (Kit Físico: R$150; Sessão Individual de 30 min: R$250).',
    cta_label: 'Garantir Plano Anual com Kit e Sessão Individual',
  },
  {
    ...base, slug: 'ciclo-diamante', name: 'Ciclo Diamante — Mentoria Individual', price: '4000', evaluation_credits: '1', sale_mode: 'application', installment_count: '8', installment_price: '550', badge: 'Vagas Limitadas',
    description: 'Você já fez o diagnóstico, já testou os micro-hábitos, talvez até já tenha passado por um dos outros ciclos e, mesmo assim, sente que volta para o mesmo padrão após momentos de pressão ou stress. É hora de olhar para seus impulsionadores de fadiga e vitalidade com alguém do seu lado, sessão a sessão.',
    benefits_text: 'Diagnóstico de abertura completo: Radar de Velocidade + Radar de Vitalidade\n8 sessões individuais de 50 minutos, quinzenais, com Carolina Rocha, podendo se ajustar para mensal\nPauta construída junto com você a cada sessão\nRelatório de fechamento de ciclo\nGestão de energia e hábitos: não substitui acompanhamento psicológico ou psiquiátrico',
    cancellation_policy: 'O cancelamento pode ser solicitado a qualquer momento. No pagamento à vista (R$ 4.000), o reembolso é proporcional às sessões não realizadas, deduzindo o desconto de R$ 400 e recalculando as sessões utilizadas pelo valor padrão de R$ 550/sessão. No parcelado (8x R$ 550), cancelam-se as parcelas vincendas das sessões não efetuadas. Reagendamentos com no mínimo 24 horas de antecedência; ausências sem aviso prévio de 24h ou sem justificativa contam como sessão realizada, sem reembolso.',
    cta_label: 'Solicitar uma avaliação inicial',
  },
].map(template => ({ ...template, notebook_rules: notebookRulesPreset(template.slug) }))
