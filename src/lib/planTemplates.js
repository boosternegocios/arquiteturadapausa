import { emptyCycleFields } from './planCatalog.js'
import { notebookRulesPreset } from './notebooks.js'

const base = { ...emptyCycleFields, is_active: false, sort_order: '1' }
const caderno = '1 Caderno Temático por mês com conceitos e exercícios adaptados ao principal drenador de energia'
const cancellation = 'O plano pode ser cancelado a qualquer momento, sem multas, entrando em vigência a partir do mês seguinte. Não há reembolso proporcional para o mês em que o cancelamento foi solicitado.'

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
    cancellation_policy: cancellation, cta_label: 'Iniciar plano trimestral',
  },
  {
    ...base, slug: 'jornada-semestral', name: 'Jornada Sustentável Semestral', price: '470', evaluation_credits: '3', evaluation_interval_days: '60', duration_months: '6', notebook_count: '6', installment_count: '6', installment_price: '79', badge: 'Melhor Custo-Benefício',
    description: 'Mudar hábitos que levaram anos para serem formados leva tempo. Se você já tentou resolver tudo de uma vez e voltou para o início, este plano foi desenhado com o tempo de maturação que a mudança de verdade exige.',
    benefits_text: `3 autoavaliações completas, a cada 60 dias, com relatórios comparativos\n${caderno}`,
    cancellation_policy: cancellation, cta_label: 'Garantir plano semestral',
  },
  {
    ...base, slug: 'jornada-anual', name: 'Jornada Anual Imersiva', price: '1290', evaluation_credits: '6', evaluation_interval_days: '60', duration_months: '12', notebook_count: '12', installment_count: '12', installment_price: '127', badge: 'Experiência Completa', kit_included: true, session_month: '6', group_meetings: '4',
    description: 'A experiência mais completa da Arquitetura da Pausa: material físico em casa, encontros a cada virada de estação e análise da sua evolução em vídeo no 6º mês.',
    benefits_text: `6 autoavaliações para recalibrar o Radar de Vitalidade, uma a cada 60 dias\nKit físico: livro Carreira é Ação dedicado + Workbook Oficial impresso\nVídeo individual de análise dos seus radares no 6º mês, com ajustes para o segundo semestre\n4 Pausas da Estação: encontros trimestrais online ao vivo em grupo\n${caderno}\nAcesso ao Acervo de Crise desde a compra`,
    cancellation_policy: cancellation,
    cta_label: 'Garantir Plano Anual com Kit e Vídeo de Evolução',
  },
  {
    ...base, slug: 'ciclo-diamante', name: 'Ciclo Diamante — Mentoria Individual', price: '4000', evaluation_credits: '1', sale_mode: 'application', duration_months: '8', installment_count: '8', installment_price: '550', badge: 'Vagas Limitadas',
    description: 'Você já fez o diagnóstico, já testou os micro-hábitos, talvez até já tenha passado por um dos outros ciclos e, mesmo assim, sente que volta para o mesmo padrão após momentos de pressão ou stress. É hora de olhar para seus impulsionadores de fadiga e vitalidade com alguém do seu lado, sessão a sessão.',
    benefits_text: 'Diagnóstico de abertura completo: Radar de Velocidade + Radar de Vitalidade\n8 sessões individuais online de 50 minutos, mensais, com Carolina Rocha\nConversa de encaixe telefônica de 15 minutos antes da mentoria\nPauta construída junto com você a cada sessão\nRelatório de fechamento de ciclo\nGestão de energia e hábitos: não substitui acompanhamento psicológico ou psiquiátrico',
    cancellation_policy: 'O Ciclo pode ser cancelado a qualquer momento. No pagamento à vista, o reembolso é proporcional às sessões não realizadas, deduzindo-se o desconto de R$ 400. Sessões já fruídas são recalculadas pelo valor unitário de R$ 550. No parcelado, parcelas vincendas de sessões não efetuadas são canceladas.',
    cta_label: 'Solicitar uma avaliação inicial',
  },
].map(template => ({ ...template, notebook_rules: notebookRulesPreset(template.slug) }))
