// ============================================================
// Espelho local do Supabase (SO PARA TESTE) — imita a API REST
// (PostgREST) na parte que o sistema usa, com dados em memoria.
// Nao vai para producao. Uso: node tools/mock-supabase.js
// ============================================================
'use strict';

const http = require('http');
const crypto = require('crypto');

const uuid = function () { return crypto.randomUUID(); };
const agora = function () { return new Date().toISOString(); };

// A carteira do espelho nasce no MES CORRENTE, nao numa data fixa.
// Com mes fixo o teste envelhece sozinho: passou o mes, a virada
// automatica roda, e metade das conferencias quebra sem ninguem ter
// mexido em nada.
const HOJE_SP = (function () {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const p = iso.split('-');
  return { ano: Number(p[0]), mes: Number(p[1]), dia: Number(p[2]) };
})();
const REF_MES = HOJE_SP.mes;
const REF_ANO = HOJE_SP.ano;

/* ---------------- dados iniciais (iguais aos do banco real) ---------------- */
const DISC_WORDS = [
  ['Decidido', 'Entusiasmado', 'Paciente', 'Preciso'],
  ['Ousado', 'Sociável', 'Calmo', 'Analítico'],
  ['Competitivo', 'Otimista', 'Leal', 'Cuidadoso'],
  ['Direto', 'Falante', 'Estável', 'Detalhista'],
  ['Determinado', 'Animado', 'Prestativo', 'Organizado'],
  ['Firme', 'Persuasivo', 'Tranquilo', 'Sistemático'],
  ['Assertivo', 'Expressivo', 'Compreensivo', 'Metódico'],
  ['Corajoso', 'Divertido', 'Constante', 'Perfeccionista'],
  ['Objetivo', 'Comunicativo', 'Gentil', 'Criterioso'],
  ['Exigente', 'Espontâneo', 'Acolhedor', 'Racional'],
  ['Focado em resultado', 'Popular', 'Bom ouvinte', 'Questionador'],
  ['Impaciente', 'Impulsivo', 'Conformado', 'Reservado'],
  ['Líder', 'Inspirador', 'Colaborador', 'Técnico'],
  ['Rápido', 'Alegre', 'Ponderado', 'Cauteloso'],
  ['Independente', 'Extrovertido', 'Cooperativo', 'Disciplinado'],
  ['Confrontador', 'Convincente', 'Diplomático', 'Formal'],
  ['Ambicioso', 'Carismático', 'Confiável', 'Exato'],
  ['Autoconfiante', 'Entrosado', 'Sereno', 'Lógico'],
  ['Direto ao ponto', 'Emotivo', 'Previsível', 'Reflexivo'],
  ['Controlador', 'Sonhador', 'Rotineiro', 'Crítico'],
  ['Pioneiro', 'Simpático', 'Tolerante', 'Consciencioso'],
  ['Vencedor', 'Brincalhão', 'Modesto', 'Rigoroso'],
  ['Enérgico', 'Aberto', 'Discreto', 'Meticuloso'],
  ['Realizador', 'Espirituoso', 'Harmonioso', 'Investigativo']
];

const QUIZ_ID = '33333333-3333-4333-8333-333333333333';
const MOD1 = '11111111-1111-4111-8111-111111111111';
const MOD2 = '22222222-2222-4222-8222-222222222222';

const DB = {
  stages: [
    ['triagem', 'Triagem', '#0ea5e9', 1, 'normal'],
    ['entrevista', 'Entrevista', '#8b5cf6', 2, 'normal'],
    ['teste', 'Teste', '#f59e0b', 3, 'normal'],
    ['concluido', 'Concluído', '#00a15c', 4, 'hired'],
    ['nao_seguiu', 'Não seguiu', '#8e8e93', 5, 'rejected']
  ].map(function (r, i) { return { id: i + 1, key: r[0], name: r[1], color: r[2], position: r[3], kind: r[4] }; }),

  settings: [
    { key: 'company', value: { name: 'StartDigital', primary_color: '#22c55e', logo_url: '', site: '', support_email: 'suporte@exemplo.test' } },
    { key: 'aurea', value: { nome: 'Aurea', ativa: true, pausa_primeira: 10000, pausa_entre_mensagens: 4000, auto_ao_receber_formulario: true, horario_comercial: false, hora_inicio: 8, hora_fim: 20, modelo: 'claude-sonnet-4-6', instancia_whatsapp: '', personalidade: 'Você é a Aurea, do time de recrutamento da StartDigital.\n\nCOMO VOCÊ ESCREVE\nComo uma pessoa de verdade no WhatsApp. Frases curtas.\nNUNCA use travessão (— ou –). Use vírgula, ponto ou quebre em duas frases.\nNão diz que é uma IA, um bot ou um assistente virtual.' } },
    { key: 'conhecimento', value: { texto: 'ONDE FICA\nA StartDigital fica em Praia Grande, São Paulo.\n\nHORÁRIO\n08h45 às 18h.\n\nMODELO DE TRABALHO\n100% presencial. Não temos vaga remota nem híbrida, nenhuma.\n\nCONTRATAÇÃO\nPor enquanto todas as vagas são no regime PJ.\n\nBENEFÍCIOS\n🏋️ TotalPass\n📚 Amazon — R$ 100,00 em livros a cada trimestre\n🎧 Spotify Premium\n🛡️ Seguro de vida sem custo\n🦷 Plano odontológico sem custo\n📈 Plano de carreira interno (PDI)\n💰 Bônus por meta anual\n🎖️ Premiações por tempo de empresa\n\nPRAZO DO PROCESSO SELETIVO\nNão existe data definida. O processo segue até ser concluído.' } },
    { key: 'origens', value: { lista: ['Formulário do site', 'Indeed', 'LinkedIn', 'Catho'] } },
    { key: 'landing', value: { whatsapp: '5513996003897', badge: 'Estamos contratando', headline_1: 'Se o seu trabalho é', headline_destaque: 'extraordinário,', headline_2: 'seu lugar é aqui.', sub: 'Somos um time movido por resultado, cultura e gente boa de verdade!', sobre_titulo_1: 'Uma agência que', sobre_destaque: 'transforma negócios', sobre_titulo_2: 'de verdade', sobre_texto: 'A Start é uma agência digital focada em performance, construída para entregar o que realmente importa: resultado.\n\nSomos um time com 💜 sangue roxo, que joga em alta performance, evolui rápido e cresce junto.\n\nSe você curte desafio, evolução constante o seu lugar é aqui.' } },
    { key: 'form', value: { headline: 'Trabalhe na StartDigital', subhead: 'Preencha o formulário abaixo. Levamos o seu tempo a sério: leia com calma e responda com sinceridade.', roles: ['Social Media', 'Gestor de Tráfego', 'Designer', 'Redator / Copywriter', 'Comercial / SDR', 'Atendimento / CS', 'Outra'], open: true } }
  ],

  message_templates: [
    { key: 'landing_wa_1_ola', channel: 'whatsapp', name: 'Landing 1 — saudação', subject: null, body: 'Oi {{primeiro_nome}}, tudo bem?\n\nAqui é a Aurea, do time da StartDigital. Que bom ter você por aqui!' },
    { key: 'landing_wa_perguntas_padrao', channel: 'whatsapp', name: 'Landing — perguntas padrão (todas as vagas)', subject: null, body: 'E mais duas rapidinhas, só pra gente te conhecer:\n\nQual é a sua música favorita?\n\nE quanto está o preço do combustível hoje?' },
    { key: 'landing_wa_3_cadastro', channel: 'whatsapp', name: 'Landing 3 — link do cadastro', subject: null, body: 'E pra fechar, preenche o seu cadastro neste link:\n{{link_cadastro}}\n\nÉ rapidinho e é por ele que a gente organiza tudo por aqui.' },
    { key: 'landing_wa_1_perguntas', channel: 'whatsapp', name: 'Landing 1 — saudação e perguntas', subject: null, body: 'Olá, {{primeiro_nome}}!\n\nAntes de avançar para a próxima fase, me responde:\n\n1.) Quanto tempo de experiência você tem com Meta Ads e Google Ads?\n\n2.) Tem disponibilidade pra trabalhar presencial em Praia Grande, das 08h40 às 18h?\n\n3.) E quanto você já rodou em Ads?\n\n4.) Está disposto a crescer dentro de uma empresa no setor de Marketing em Praia Grande?' },
    { key: 'landing_wa_2_video', channel: 'whatsapp', name: 'Landing 2 — pedido do vídeo', subject: null, body: '📽️ Envie um vídeo de até 1 minuto se apresentando e falando da sua trajetória profissional na área de {{vaga}}. 😄\n\nO vídeo é usado só no nosso processo seletivo interno e não vai ser divulgado.' },
    { key: 'landing_wa_3_obrigado', channel: 'whatsapp', name: 'Landing 3 — agradecimento', subject: null, body: 'Recebido, {{primeiro_nome}}! 💜\n\nObrigada por participar do nosso processo seletivo.\n\nEntraremos em contato caso você passe para a próxima fase.' },
    { key: 'landing_wa_4_redes', channel: 'whatsapp', name: 'Landing 4 — nossas redes', subject: null, body: 'Enquanto isso, dá uma olhada na gente:\n\n*Perfil oficial da Start*\ninstagram.com/startdigital_oficial\n\n*Perfil de carreiras*\ninstagram.com/somossangueroxo' },
    { key: 'welcome_email_senha', channel: 'email', name: 'Boas-vindas com criação de senha', subject: 'Bem-vindo(a) à StartDigital, {{primeiro_nome}}!', body: 'Olá {{primeiro_nome}}!\n\nVocê foi aprovado(a) para {{vaga}}.\n\nCrie a sua senha aqui:\n{{link_senha}}\n\nSeu e-mail de acesso: {{email}}\n\nEquipe StartDigital' },
    { key: 'welcome_email', channel: 'email', name: 'Boas-vindas — E-mail', subject: 'Bem-vindo(a) à StartDigital, {{primeiro_nome}}!', body: 'Olá {{primeiro_nome}}, tudo bem?\n\nVocê foi aprovado(a) para a vaga de {{vaga}}.\n\nAcesse a sua área de integração:\n{{link_portal}}\n\nEquipe StartDigital' },
    { key: 'welcome_whatsapp', channel: 'whatsapp', name: 'Boas-vindas — WhatsApp', subject: null, body: 'Oi {{primeiro_nome}}! *Você foi aprovado(a)* para {{vaga}}.\n\n👉 {{link_portal}}' },
    { key: 'team_welcome_email', channel: 'email', name: 'Cadastro do colaborador — E-mail', subject: 'Cadastro concluído, {{primeiro_nome}}! Bem-vindo(a) ao time', body: 'Olá {{primeiro_nome}}, tudo bem?\n\nSeu cadastro na StartDigital foi concluído.\n\nO QUE VEM AGORA\nVocê passa a receber por aqui os avisos de eventos, novidades e planos do time.\n\nEquipe StartDigital' },
    { key: 'team_welcome_whatsapp', channel: 'whatsapp', name: 'Cadastro do colaborador — WhatsApp', subject: null, body: 'Oi {{primeiro_nome}}! Aqui é a equipe da *StartDigital* 💚\n\nSeu cadastro foi concluído com sucesso. Bom ter você com a gente!' },
    { key: 'team_welcome_sms', channel: 'sms', name: 'Cadastro do colaborador — SMS', subject: null, body: 'StartDigital: {{primeiro_nome}}, cadastro concluido! Enviamos os detalhes por e-mail. Bom ter voce no time.' },
    { key: 'welcome_sms', channel: 'sms', name: 'Boas-vindas — SMS', subject: null, body: 'StartDigital: {{primeiro_nome}}, voce foi aprovado(a)! Enviamos por e-mail o link da sua area de integracao. Confira a caixa de entrada e o spam.' },
    { key: 'disc_invite_email', channel: 'email', name: 'Convite Teste DISC — E-mail', subject: 'Seu teste de perfil — StartDigital', body: 'Olá {{primeiro_nome}}, faça seu teste: {{link_disc}}' },
    { key: 'disc_invite_whatsapp', channel: 'whatsapp', name: 'Convite Teste DISC — WhatsApp', subject: null, body: 'Oi {{primeiro_nome}}! Teste de perfil: {{link_disc}}' },
    { key: 'disc_invite_sms', channel: 'sms', name: 'Convite Teste DISC — SMS', subject: null, body: 'StartDigital: {{primeiro_nome}}, a proxima etapa e o teste de perfil, leva 10 min. O link foi para o seu e-mail. Veja tambem o spam.' },
    { key: 'quiz_invite_email', channel: 'email', name: 'Convite Quiz — E-mail', subject: 'Seu quiz — StartDigital', body: 'Olá {{primeiro_nome}}, seu quiz: {{link_quiz}}' },
    { key: 'quiz_invite_whatsapp', channel: 'whatsapp', name: 'Convite Quiz — WhatsApp', subject: null, body: 'Oi {{primeiro_nome}}! Quiz ao vivo: {{link_quiz}}' },
    { key: 'quiz_invite_sms', channel: 'sms', name: 'Convite Quiz — SMS', subject: null, body: 'StartDigital: {{primeiro_nome}}, seu quiz sera ao vivo na chamada com um avaliador. Enviamos os detalhes por e-mail.' },
    { key: 'reject_email', channel: 'email', name: 'Retorno negativo — E-mail', subject: 'Retorno do processo — StartDigital', body: 'Olá {{primeiro_nome}}, seguimos com outro candidato para {{vaga}}. Obrigado!' },
    { key: 'application_received_email', channel: 'email', name: 'Confirmação de inscrição (automático)', subject: 'Recebemos a sua candidatura — StartDigital', body: 'Olá {{primeiro_nome}}, recebemos sua candidatura para {{vaga}}. Até breve!' }
  ].map(function (t, i) { return Object.assign({ id: i + 1, updated_at: agora() }, t); }),

  disc_questions: DISC_WORDS.map(function (ws, i) {
    return {
      id: i + 1, position: i + 1, active: true,
      words: ws.map(function (w, j) { return { w: w, t: ['D', 'I', 'S', 'C'][j] }; })
    };
  }),

  quizzes: [{ id: QUIZ_ID, title: 'Quiz de Seleção — StartDigital', description: 'Respondido ao vivo, com avaliador presente. Sem consulta e sem IA.', time_limit_min: 20, pass_score: 70, active: true, created_at: agora() }],

  quiz_questions: [
    { position: 1, kind: 'single', prompt: 'Um cliente manda mensagem às 18h dizendo que a campanha dele parou de rodar. Qual a primeira coisa que você faz?', options: [{ id: 'a', text: 'Espero o dia seguinte para verificar com calma' }, { id: 'b', text: 'Confirmo o recebimento, verifico a conta e dou um retorno com o que encontrei' }, { id: 'c', text: 'Encaminho para outra pessoa e sigo com o meu trabalho' }, { id: 'd', text: 'Respondo que provavelmente é problema da plataforma' }], correct: ['b'], points: 1 },
    { position: 2, kind: 'single', prompt: 'O que significa CTR em uma campanha de anúncios?', options: [{ id: 'a', text: 'Custo total por resultado' }, { id: 'b', text: 'Taxa de cliques (cliques dividido por impressões)' }, { id: 'c', text: 'Conversões totais registradas' }, { id: 'd', text: 'Classificação de tráfego relevante' }], correct: ['b'], points: 1 },
    { position: 3, kind: 'multiple', prompt: 'Selecione TODAS as atitudes que combinam com trabalho bem feito no dia a dia da Start:', options: [{ id: 'a', text: 'Avisar quando algo vai atrasar, antes do prazo estourar' }, { id: 'b', text: 'Deixar o gestor perguntar para só então dar status' }, { id: 'c', text: 'Registrar o que foi combinado por escrito' }, { id: 'd', text: 'Cumprir os horários de disponibilidade acordados' }], correct: ['a', 'c', 'd'], points: 2 },
    { position: 4, kind: 'single', prompt: 'Você recebeu uma tarefa e não entendeu completamente o que foi pedido. O melhor caminho é:', options: [{ id: 'a', text: 'Fazer do jeito que imagino e entregar' }, { id: 'b', text: 'Não fazer e esperar alguém cobrar' }, { id: 'c', text: 'Perguntar de forma objetiva, dizendo o que entendi e o que ficou em dúvida' }, { id: 'd', text: 'Pedir para outra pessoa fazer no meu lugar' }], correct: ['c'], points: 1 },
    { position: 5, kind: 'text', prompt: 'Em até 5 linhas: por que você quer trabalhar na StartDigital e o que entrega de diferente?', options: [], correct: [], points: 2 }
  ].map(function (q) { return Object.assign({ id: uuid(), quiz_id: QUIZ_ID }, q); }),

  modules: [
    { id: MOD1, position: 1, title: 'Módulo 1 — Boas-vindas e Cultura', description: 'O ponto de partida: quem somos, no que acreditamos e como trabalhamos.', published: true, created_at: agora() },
    { id: MOD2, position: 2, title: 'Módulo 2 — Sua Função e as Rotinas', description: 'O que se espera de você no dia a dia e como a operação remota funciona.', published: true, created_at: agora() }
  ],

  lessons: [
    { module_id: MOD1, position: 1, title: 'Aula 1 — Boas-vindas', description: 'Mensagem de boas-vindas da liderança e o que esperar dos primeiros dias.', duration: '5 min', video_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', materials: [{ label: 'Manual de boas-vindas (PDF)', url: 'https://example.com/manual.pdf' }] },
    { module_id: MOD1, position: 2, title: 'Aula 2 — A empresa e a nossa cultura', description: 'História, propósito, valores e comportamento que a gente valoriza.', duration: '12 min', video_url: null, materials: [] },
    { module_id: MOD2, position: 1, title: 'Aula 3 — Suas funções', description: 'Responsabilidades, entregas esperadas e como o trabalho é avaliado.', duration: '15 min', video_url: null, materials: [] },
    { module_id: MOD2, position: 2, title: 'Aula 4 — Rotinas da Start no dia a dia', description: 'Horários, reuniões, ferramentas e o ritual do escritório.', duration: '10 min', video_url: null, materials: [] }
  ].map(function (l) { return Object.assign({ id: uuid(), published: true, created_at: agora() }, l); }),

  prequal_groups: [{
    id: 'g-padrao', name: 'Pré-qualificação geral',
    description: 'Perguntas iniciais para qualquer vaga.', role_target: null,
    active: true, is_default: true, auto_on_apply: true,
    opening_message: 'Oi {{primeiro_nome}}! Aqui é a Aurea, da *StartDigital*. Posso te fazer umas perguntas rápidas?',
    closing_message: 'Prontinho, {{primeiro_nome}}! Obrigada. Já encaminhei tudo para o time.',
    created_at: agora()
  }, {
    id: 'gggg1111-1111-4111-8111-111111111111', name: 'Gestor de Tráfego',
    description: 'Roteiro curto de quem chega pelo WhatsApp.', role_target: 'Gestor de Tráfego',
    active: true, is_default: false, auto_on_apply: false, job_id: null,
    opening_message: 'Boa! Aqui é a Aurea, da StartDigital. Vou te fazer 5 perguntinhas rápidas sobre a vaga de {{vaga}}, leva 2 minutos.',
    closing_message: 'Show, {{primeiro_nome}}! Era isso. Obrigada pelas respostas — se você passar nesta primeira etapa, a gente entra em contato para agendar a conversa com o time.',
    created_at: agora()
  }],

  prequal_questions: [
    ['Me conta rapidinho: qual foi a sua última experiência de trabalho e por quanto tempo?', 'Tempo de casa e estabilidade.', 1],
    ['Você já trabalhou com marketing digital? Com o que exatamente?', 'Experiência na área e frente de atuação.', 2],
    ['Você mora em Praia Grande ou região, e consegue vir trabalhar presencial das 08h45 às 18h?', 'ELIMINATÓRIO: todas as vagas são presenciais.', 3],
    ['Qual a sua disponibilidade de horário e quando poderia começar?', 'Compatibilidade e prazo de entrada.', 2],
    ['Qual a sua pretensão salarial?', 'Cabe no orçamento da vaga.', 2],
    ['Por que você quer trabalhar na StartDigital?', 'Interesse real e pesquisa prévia.', 1]
  ].map(function (q, i) {
    return {
      id: 'q' + (i + 1), group_id: 'g-padrao', position: i + 1,
      question: q[0], objective: q[1], required: true, weight: q[2]
    };
  }).concat([
    ['Quanto tempo de experiência você tem como gestor de tráfego?', 'Tempo na função.', 2],
    ['Quanto tempo de experiência em Meta Ads e Google Ads?', 'Precisa ter rodado nas duas.', 2],
    ['Você tem disponibilidade para trabalhar presencial, no horário comercial, das 08h45 às 18h?', 'ELIMINATÓRIO: a vaga é presencial.', 3],
    ['Já rodou quanto em Ads? (soma aproximada de verba investida)', 'Volume de verba já gerenciada.', 2],
    ['Última e mais importante: qual é a sua música favorita?', 'Quebra-gelo, sem peso na nota.', 0]
  ].map(function (q, i) {
    return {
      id: 'gt' + (i + 1), group_id: 'gggg1111-1111-4111-8111-111111111111', position: i + 1,
      question: q[0], objective: q[1], required: true, weight: q[2]
    };
  })),

  jobs: [
    {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      slug: 'gestor-de-trafego-pleno', title: 'Gestor de Tráfego Pleno',
      summary: 'Gestão e otimização de campanhas no Meta Ads e Google Ads para nossa carteira de clientes.',
      description: 'Você vai cuidar de uma carteira de clientes de ponta a ponta.',
      salary: 'R$ 2.200 + Comissões', employment_type: 'PJ', work_mode: 'presencial',
      location: 'Praia Grande, SP', schedule: '08h45 às 18h', area: 'Tráfego Pago', seniority: 'Pleno',
      requirements: ['Experiência como gestor de tráfego', 'Meta Ads e Google Ads'],
      responsibilities: ['Planejar e subir campanhas'], benefits: ['Comissão por resultado'],
      prequal_group_id: 'gggg1111-1111-4111-8111-111111111111', whatsapp_message: null,
      wa_perguntas: 'Antes de avançar para a próxima fase, me responde:\n\n1.) Quanto tempo de experiência você tem com Meta Ads e Google Ads?\n\n2.) Você já rodou quanto em Ads?\n\n3.) Qual curso você já fez de tráfego pago?',
      campos_form: ['pretensao', 'cpf', 'cidade', 'indicacao', 'curriculo'],
      usa_whatsapp: true,
      active: true, featured: true, position: 1, views: 0,
      created_at: agora(), updated_at: agora()
    },
    {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      slug: 'gestor-de-trafego-jr', title: 'Gestor de Tráfego Jr',
      summary: 'Apoio na criação e gestão de campanhas, com foco em aprendizado.',
      description: 'Vaga para quem está começando.',
      salary: 'R$ 1.500 + Comissões', employment_type: 'PJ', work_mode: 'presencial',
      location: 'Praia Grande, SP', schedule: '08h45 às 18h', area: 'Tráfego Pago', seniority: 'Júnior',
      requirements: ['Noções de Meta Ads'], responsibilities: ['Apoiar as campanhas'], benefits: ['Treinamento'],
      prequal_group_id: 'gggg1111-1111-4111-8111-111111111111', whatsapp_message: null,
      wa_perguntas: 'Antes de avançar para a próxima fase, me responde:\n\n1.) Quanto tempo de experiência você tem com Meta Ads e Google Ads?\n\n2.) Você já rodou quanto em Ads?\n\n3.) Qual curso você já fez de tráfego pago?',
      usa_whatsapp: true,
      active: true, featured: false, position: 2, views: 0,
      created_at: agora(), updated_at: agora()
    },
    // Uma vaga que NAO passa pelo WhatsApp: a inscricao termina no site.
    {
      id: 'aaaa3333-3333-4333-8333-333333333333',
      slug: 'assistente-administrativo', title: 'Assistente Administrativo',
      summary: 'Rotinas administrativas e apoio ao time comercial.',
      description: 'Organização, planilhas e atendimento interno.',
      salary: 'R$ 1.800', employment_type: 'PJ', work_mode: 'presencial',
      location: 'Praia Grande, SP', schedule: '08h45 às 18h', area: 'Administrativo', seniority: 'Júnior',
      requirements: ['Organização'], responsibilities: ['Cuidar das rotinas'], benefits: ['Vale transporte'],
      prequal_group_id: null, whatsapp_message: null, wa_perguntas: null,
      campos_form: ['cidade', 'experiencia'],
      usa_whatsapp: false,
      active: true, featured: false, position: 3, views: 0,
      created_at: agora(), updated_at: agora()
    }
  ],

  // ---- financeiro: os mesmos 10 clientes ficticios do banco de verdade ----
  finance_clients: [
    { id: 'ffff0001-0001-4001-8001-000000000001', cliente: 'VITRAUX', valor: 2500, setup: 1500, hospedagem: 120, vencimento_dia: 9, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Ketery', telefone: '13 3496-5502', observacao: '', destaque: false, ativo: true, position: 1, created_at: agora(), updated_at: agora() },
    { id: 'ffff0002-0002-4002-8002-000000000002', cliente: 'LABELE', valor: 2000, setup: 0, hospedagem: 90, vencimento_dia: 10, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Bruno', telefone: '11 93209-7227', observacao: '', destaque: false, ativo: true, position: 2, created_at: agora(), updated_at: agora() },
    { id: 'ffff0003-0003-4003-8003-000000000003', cliente: 'TR BRAND', valor: 2700, setup: 2000, hospedagem: 150, vencimento_dia: 20, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Tiago', telefone: '11 95313-4378', observacao: '', destaque: false, ativo: true, position: 3, created_at: agora(), updated_at: agora() },
    { id: 'ffff0004-0004-4004-8004-000000000004', cliente: 'ANDERSON COSTA', valor: 1390, setup: 0, hospedagem: 90, vencimento_dia: 10, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Gil', telefone: '83 8831-3182', observacao: '', destaque: false, ativo: true, position: 4, created_at: agora(), updated_at: agora() },
    { id: 'ffff0005-0005-4005-8005-000000000005', cliente: 'ESDRAS EDUCACIONAL', valor: 1390, setup: 800, hospedagem: 120, vencimento_dia: 30, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'aguardando', pago_em: null, responsavel: 'Eduardo', telefone: '11 96603-3037', observacao: '', destaque: false, ativo: true, position: 5, created_at: agora(), updated_at: agora() },
    { id: 'ffff0006-0006-4006-8006-000000000006', cliente: 'ESCOLA DOM MANOEL', valor: 997, setup: 0, hospedagem: 90, vencimento_dia: 30, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Sandra', telefone: '11 95902-2651', observacao: '', destaque: true, ativo: true, position: 6, created_at: agora(), updated_at: agora() },
    { id: 'ffff0007-0007-4007-8007-000000000007', cliente: 'CEB', valor: 1000, setup: 1200, hospedagem: 180, vencimento_dia: 30, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'aguardando', pago_em: null, responsavel: 'Alessandra', telefone: '34 634 386339', observacao: 'Primeiro pgto 30/01', destaque: true, ativo: true, position: 7, created_at: agora(), updated_at: agora() },
    { id: 'ffff0008-0008-4008-8008-000000000008', cliente: 'EDUCARE', valor: 1000, setup: 900, hospedagem: 90, vencimento_dia: 30, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'inadimplente', pago_em: null, responsavel: 'Marcelo', telefone: '13 97401-8786', observacao: 'Atrasado desde 30/06', destaque: false, ativo: true, position: 8, created_at: agora(), updated_at: agora() },
    { id: 'ffff0009-0009-4009-8009-000000000009', cliente: 'BENE VIEIRA', valor: 2800, setup: 1500, hospedagem: 220, vencimento_dia: 20, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'pago', pago_em: agora(), responsavel: 'Wellington', telefone: '13 99603-7333', observacao: 'Imobiliaria', destaque: false, ativo: true, position: 9, created_at: agora(), updated_at: agora() },
    { id: 'ffff0010-0010-4010-8010-000000000010', cliente: 'BRAZ', valor: 1200, setup: 0, hospedagem: 90, vencimento_dia: 30, ref_mes: REF_MES, ref_ano: REF_ANO, status: 'inadimplente', pago_em: null, responsavel: 'Tania Izelli', telefone: '44 9979-0712', observacao: 'Cobranca enviada', destaque: false, ativo: true, position: 10, created_at: agora(), updated_at: agora() }
  ],

  // ---- START PLAY: os 7 premios da roleta ----
  op_gestores: [
    ['Rafael', 'azul'], ['Bruno', 'laranja'], ['Júnior', 'verdeagua'], ['Renan', 'amarelo'],
    ['Igor', 'magenta'], ['William', 'verde'], ['Gabriel', 'violeta']
  ].map(function (r, i) {
    return {
      id: 'bbbb000' + (i + 1) + '-000' + (i + 1) + '-400' + (i + 1) + '-800' + (i + 1) + '-00000000000' + (i + 1),
      nome: r[0], collaborator_id: null, cor: r[1], ativo: true, position: i + 1,
      lider_id: null, capacidade: 20, created_at: agora(), updated_at: agora()
    };
  }),
  op_clientes: [],
  op_eventos: [],
  op_onboardings: [],
  op_reunioes: [],
  op_equipe: [], op_gestor_lideres: [], op_renovacoes: [], op_cancelamentos: [], op_planos: [], op_fechamentos: [],
  op_google_contas: [],

  play_prizes: [
    ['PIX R$ 100', 'Cai na sua chave Pix', 100, 'dinheiro', 'roxo'],
    ['Vale Outback', 'Jantar por nossa conta', null, 'comida', 'rosa'],
    ['Day Off', 'Um dia de folga, voce escolhe', null, 'folga', 'azul'],
    ['PIX R$ 50', 'Cai na sua chave Pix', 50, 'dinheiro', 'lilas'],
    ['iFood R$ 100', 'Credito no app', 100, 'comida', 'laranja'],
    ['Surpresa', 'So contamos na hora', null, 'sorte', 'amarelo'],
    ['Vale Presente', 'Voce escolhe onde usar', null, 'presente', 'verde']
  ].map(function (r, i) {
    return {
      id: 'aaaa000' + (i + 1) + '-000' + (i + 1) + '-400' + (i + 1) + '-800' + (i + 1) + '-00000000000' + (i + 1),
      nome: r[0], descricao: r[1], valor: r[2], icone: r[3], cor: r[4],
      ativo: true, position: i + 1, created_at: agora(), updated_at: agora()
    };
  }),
  play_spins: [],

  finance_customers: [],
  finance_expenses: [],

  prequal_sessions: [],
  prequal_messages: [],
  vg_entrevistas: [],
  vg_recrutadores: [], vg_google_contas: [], vg_envios: [],
  wa_recebidas: [], pq_log: [],
  candidates: [],
  stage_history: [],
  disc_results: [],
  quiz_attempts: [],
  lesson_progress: [],
  message_logs: [],
  collaborators: [
    { id: 'cccc0001-0001-4001-8001-000000000001', token: 'colabtoken000000000001', name: 'Marina Ribeiro', nickname: 'Marina', cpf: '52998224725', email: 'marina@startdigital.com.br', phone: '13 99111-2233', phone_digits: '5513991112233', role_title: 'Social Media', area: 'Criacao', active: true, source: 'painel', created_at: agora(), updated_at: agora() },
    { id: 'cccc0002-0002-4002-8002-000000000002', token: 'colabtoken000000000002', name: 'Diego Ramos', nickname: 'Diego', cpf: '11144477735', email: 'diego@startdigital.com.br', phone: '13 99444-5566', phone_digits: '5513994445566', role_title: 'Gestor de Trafego', area: 'Trafego', active: true, source: 'painel', created_at: agora(), updated_at: agora() }
  ],

  benefit_vouchers: [
    { id: 'bbbb0001-0001-4001-8001-000000000001', nome: 'Amazon Prime', valor: 50, descricao: 'Assinatura Amazon Prime - liberado a cada 3 meses.', ativo: true, position: 1, created_at: agora(), updated_at: agora() }
  ],
  benefit_releases: [],

  broadcasts: [],
  panel_users: [],
  panel_invites: [],
  // GAMIFICACAO COMERCIAL — a equipe, os leads de verdade e a agenda
  // CONTRATOS — modelos, signatarios, autorizacoes, contratos, assinaturas e trilha
  ct_modelos: [], ct_signatarios: [], ct_autorizacoes: [], ct_contratos: [], ct_assinaturas: [], ct_eventos: [], ct_bonus: [],
  ct_envios: [], ct_visuais: [],
  gm_time: [],
  cm_leads: [],
  cm_reunioes: [],
  audit_log: [],

  // MODULO COMERCIAL — simulacoes. Nascem vazias: o espelho nao
  // inventa participante nem lead, senao o teste comeca contando
  // numero que ninguem cadastrou.
  sim_participantes: [],
  sim_leads: [],

  // META EM TEMPO REAL — nasce vazia de proposito. Placar que
  // comeca com dinheiro que ninguem lancou mente para a equipe.
  meta_lancamentos: []
};

/* ---------------- defaults por tabela ---------------- */
const DEFAULTS = {
  candidates: function () { return { id: uuid(), extra: {}, wa_sequencia_em: null, cadastro_em: null, job_id: null, indicacao: null, curriculo_url: null, curriculo_nome: null, source: 'formulario', source_detail: null, stage_key: 'triagem', password_hash: null, password_salt: null, rating: null, notes: null, member_access: false, archived: false, created_at: agora(), updated_at: agora() }; },
  stage_history: function () { return { id: seq('stage_history'), created_at: agora(), note: null, from_stage: null, to_stage: null }; },
  benefit_vouchers: function () { return { id: uuid(), valor: 0, descricao: null, ativo: true, position: 1, created_at: agora(), updated_at: agora() }; },
  benefit_releases: function () { return { id: uuid(), status: 'liberado', voucher_id: null, liberado_por: null, liberado_em: agora(), pix_chave: null, pix_tipo: null, asaas_id: null, asaas_status: null, comprovante_url: null, falha_motivo: null, solicitado_em: null, pago_em: null, created_at: agora(), updated_at: agora() }; },
  op_gestores: function () { return { id: uuid(), collaborator_id: null, cor: 'azul', ativo: true, position: 1, lider_id: null, capacidade: 20, created_at: agora(), updated_at: agora() }; },
  op_clientes: function () { return { id: uuid(), customer_id: null, gestor_id: null, categoria: null, satisfacao: null, fase: 'onboarding', status: 'ativo', entrou_em: agora().slice(0, 10), excluido_em: null, created_at: agora(), updated_at: agora(), saude: 'saudavel', risco: null, produtos: [], nicho: null, origem: null, closer: null, sdr: null, contrato_inicio: null, contrato_meses: null, renovacao_em: null, renovacao_auto: false, ativado_em: null, cancelado_em: null }; },
  op_eventos: function () { return { id: uuid(), de: null, para: null, quem: null, observacao: null, quando: agora(), gestor_id: null, lider_id: null, valor_centavos: null, dados: null, criado_em: agora() + String(seq('op_eventos')).padStart(9, '0') }; },
  // NOVA OPERACAO (Start Intelligence)
  op_equipe: function () { return { id: uuid(), collaborator_id: null, ativo: true, position: 1, created_at: agora(), updated_at: agora() }; },
  op_gestor_lideres: function () { return { id: uuid(), lider_id: null, desde: agora(), quem: null }; },
  op_renovacoes: function () { return { id: uuid(), status: 'aguardando', valor_atual_centavos: null, valor_novo_centavos: null, meses: null, probabilidade: null, responsavel: null, proxima_acao: null, observacoes: null, gestor_id: null, lider_id: null, concluida_em: null, atualizado_por: null, created_at: agora(), updated_at: agora() }; },
  op_cancelamentos: function () { return { id: uuid(), tipo: 'total', status: 'solicitado', efetivo_em: null, motivo2: null, retencao: null, recuperavel: null, classificacao: 'em_analise', classificado_por: null, produtos: [], valor_centavos: null, permanencia_dias: null, gestor_id: null, lider_id: null, closer: null, sdr: null, observacao: null, criado_por: null, created_at: agora(), updated_at: agora() }; },
  op_planos: function () { return { id: uuid(), origem: 'head', cliente_id: null, fechamento_id: null, acao: null, responsavel: null, prioridade: 'media', prazo: null, status: 'aberto', resultado_esperado: null, resultado: null, historico: [], criado_por: null, created_at: agora(), updated_at: agora() }; },
  op_fechamentos: function () { return { id: uuid(), dono_id: '00000000-0000-0000-0000-000000000000', dono_nome: null, lider_id: null, status: 'preenchendo', numeros: null, texto: {}, parecer: {}, versao: 1, historico: [], enviado_em: null, enviado_por: null, validado_em: null, validado_por: null, created_at: agora(), updated_at: agora() }; },
  op_onboardings: function () { return { id: uuid(), gestor_id: null, situacao: 'a_iniciar', inicio_previsto: null, iniciado_em: null, prazo: null, concluido_em: null, observacao: null, created_at: agora(), updated_at: agora() }; },
  op_reunioes: function () { return { id: uuid(), cliente_id: null, gestor_id: null, fim: null, status: 'agendada', link: null, observacao: null, origem: 'sistema', externo_id: null, externo_conta: null, resolvido_em: null, resolvido_por: null, created_at: agora(), updated_at: agora() }; },
  op_google_contas: function () { return { id: uuid(), panel_user_id: null, email: null, access_token: null, refresh_token: null, expira_em: null, escopo: null, ultimo_sync: null, created_at: agora(), updated_at: agora() }; },
  play_prizes: function () { return { id: uuid(), descricao: null, valor: null, icone: 'presente', cor: 'roxo', ativo: true, position: 1, created_at: agora(), updated_at: agora() }; },
  play_spins: function () { return { id: uuid(), prize_id: null, prize_descricao: null, prize_cor: 'roxo', client_token: null, criado_em: agora() }; },
    finance_customers: function () { return { id: uuid(), telefone: null, responsavel: null, observacoes: null, ativo: true, created_at: agora(), updated_at: agora() }; },
  finance_expenses: function () { return { id: uuid(), valor: 0, data: agora().slice(0, 10), observacao: null, created_at: agora(), updated_at: agora() }; },
  finance_clients: function () { return { id: uuid(), valor: 0, setup: 0, hospedagem: 0, vencimento_dia: 10, status: 'aguardando', pago_em: null, ref_mes: REF_MES, ref_ano: REF_ANO, customer_id: null, excluida_em: null, pago_em: null, responsavel: null, telefone: null, observacao: null, destaque: false, ativo: true, position: 1, created_at: agora(), updated_at: agora() }; },
  disc_results: function () { return { id: uuid(), answers: {}, created_at: agora() }; },
  quiz_attempts: function () { return { id: uuid(), answers: {}, score: null, max_score: null, percent: null, passed: null, focus_lost: 0, paste_blocked: 0, integrity_flags: [], started_at: agora(), finished_at: null }; },
  lesson_progress: function () { return { completed: true, completed_at: agora() }; },
  message_logs: function () { return { id: seq('message_logs'), created_at: agora() }; },
  modules: function () { return { id: uuid(), published: true, position: 1, description: null, created_at: agora() }; },
  lessons: function () { return { id: uuid(), published: true, position: 1, description: null, video_url: null, duration: null, materials: [], created_at: agora() }; },
  quizzes: function () { return { id: uuid(), time_limit_min: 20, pass_score: 70, active: true, created_at: agora() }; },
  quiz_questions: function () { return { id: uuid(), kind: 'single', options: [], correct: [], points: 1, position: 1 }; },
  disc_questions: function () { return { id: seq('disc_questions'), active: true }; },
  settings: function () { return { value: {} }; },
  message_templates: function () { return { id: seq('message_templates'), updated_at: agora() }; },
  jobs: function () { return { id: uuid(), requirements: [], responsibilities: [], benefits: [], campos_form: [], usa_whatsapp: true, active: true, featured: false, position: 1, views: 0, prequal_group_id: null, wa_perguntas: null, created_at: agora(), updated_at: agora() }; },
  prequal_groups: function () { return { id: uuid(), active: true, is_default: false, auto_on_apply: true, job_id: null, nota_minima: 7, instrucoes: null, opening_message: null, closing_message: null, role_target: null, description: null, created_at: agora() }; },
  prequal_questions: function () { return { id: uuid(), position: 1, required: true, weight: 1, objective: null, active: true }; },
  prequal_sessions: function () { return { id: uuid(), channel: 'whatsapp', status: 'aguardando', current_index: 0, answers: [], score: null, recommendation: null, summary: null, job_id: null, video_em: null, respostas_ok: false, last_message_at: null, started_at: agora(), finished_at: null, error: null, origem: null, modo: 'ia', fase: null, avaliacao: null, resultado: null, contexto: null, followups: 0, aguardando_desde: null, travada_ate: null, iniciada_por: null, assumida_por: null, assumida_em: null, fone: null }; },
  // AGENDA DE VAGAS: entrevistas com candidatos
  vg_entrevistas: function () { return { id: uuid(), job_id: null, session_id: null, duracao_min: 30, status: 'agendada', responsavel_id: null, responsavel_nome: null, nota: null, observacoes: null, origem: 'ia', google_event_id: null, criado_por: null, recrutador_id: null, resumo: null, google: null, compareceu_em: null, pedido_reagendar_em: null, created_at: agora(), updated_at: agora() }; },
  // RECRUTADORES, a conta Google de cada um e as fichas de envio (uma por mensagem automatica)
  vg_recrutadores: function () { return { id: uuid(), collaborator_id: null, user_id: null, foto: null, whatsapp: null, email: null, setor: null, vagas: [], todas: false, disponibilidade: null, duracao_min: null, prioridade: 1, avisos: {}, ativo: true, created_at: agora(), updated_at: agora() }; },
  vg_google_contas: function () { return { email: null, acesso: null, renovacao: null, expira_em: null, escopo: null, erro: null, conectado_em: agora(), updated_at: agora() }; },
  vg_envios: function () { return { id: uuid(), entrevista_id: null, recrutador_id: null, status: 'enviando', tentativas: 1, erro: null, criado_em: agora(), atualizado_em: agora() }; },
  prequal_messages: function () { return { id: seq('prequal_messages'), tipo: 'texto', meta: null, created_at: agora() }; },
  // IA de recrutamento: mensagens ja recebidas do WhatsApp (uma vez so) e o diario tecnico
  wa_recebidas: function () { return { tipo: null, em: agora() }; },
  pq_log: function () { return { id: seq('pq_log'), em: agora(), session_id: null, candidate_id: null, detalhe: null }; },
  panel_users: function () { return { id: uuid(), role: 'leitura', active: true, must_change: true, password_hash: null, password_salt: null, last_login_at: null, created_by: null, collaborator_id: null, modulos: null, design: null, design_tour_em: null, design_escolhido_em: null, created_at: agora(), updated_at: agora() }; },
  panel_invites: function () { return { id: uuid(), role: 'rh', modulos: null, anotacao: null, created_by: null, created_by_id: null, created_at: agora(), tentativas: 0, falhas_desde: null, usos: 0, usado_em: null, user_id: null, collaborator_id: null, cancelado_em: null }; },
  audit_log: function () { return { id: seq('audit_log'), detail: {}, created_at: agora() }; },
  broadcasts: function () { return { id: uuid(), total: 0, sent: 0, failed: 0, detail: {}, created_at: agora() }; },
  collaborators: function () { return { id: uuid(), token: uuid().replace(/-/g, ''), active: true, source: 'formulario', work_mode: null, welcomed_at: null, notes: null, accessibility: null, accessibility_detail: null, accessibility_support: null, created_at: agora(), updated_at: agora() }; },
  ct_modelos: function () { return { id: uuid(), padrao: true, ativo: true, created_at: agora(), updated_at: agora() }; },
  ct_signatarios: function () { return { id: uuid(), cargo: null, ordem: 0, ativo: true, created_at: agora() }; },
  ct_autorizacoes: function () { return { id: uuid(), collaborator_id: null, nome_assinatura: null, ip: null, user_agent: null, criado_em: agora(), revogado_em: null }; },
  ct_contratos: function () { return { id: uuid(), versao: 1, substitui_id: null, status: 'aguardando', tipo: 'padrao', endereco: null, bonus: [], pdf_layout: 1, token_semente: null, modelo_atualizado_em: null, personalizacao: null, pdf_hash: null, token_hash: null, expira_em: null, envio: {}, concluido_em: null, created_at: agora(), updated_at: agora() }; },
  ct_assinaturas: function () { return { id: uuid(), user_id: null, papel: null, ordem: 0, status: 'pendente', metodo: null, autorizacao_id: null, assinado_em: null, ip: null, user_agent: null, hash_documento: null, nome_digitado: null, consentimento_versao: null, consentimento_texto: null, sessao: null, otp_hash: null, otp_expira: null, otp_tentativas: 0, otp_envios: 0, otp_ultimo: null, otp_canal: null, otp_validado_em: null, created_at: agora() }; },
  ct_eventos: function () { return { id: uuid(), autor: null, ip: null, created_at: agora() }; },
  ct_bonus: function () { return { id: uuid(), descricao: '', ativo: true, created_at: agora(), updated_at: agora() }; },
  ct_envios: function () { return { id: uuid(), status: 'enviando', tentativas: 1, erro: null, criado_em: agora(), atualizado_em: agora() }; },
  ct_visuais: function () { return { updated_at: agora() }; },
  gm_time: function () { return { id: uuid(), ativo: true, meta_centavos: null, meta_qtd: null, foto: null, foto_v: 0, created_at: agora(), updated_at: agora() }; },
  cm_leads: function () { return { id: uuid(), instagram: null, cnpj: null, observacao: null, sdr_id: null, criado_por: null, excluido_em: null, created_at: agora(), updated_at: agora() }; },
  cm_reunioes: function () { return { id: uuid(), sdr_id: null, duracao_min: 60, status: 'agendada', status_em: null, reagendada: 0, criado_por: null, created_at: agora(), updated_at: agora() }; },
  sim_participantes: function () { return { id: uuid(), funcao: 'sdr', user_id: null, ativo: true, observacao: null, created_at: agora(), updated_at: agora() }; },
  sim_leads: function () {
    return { id: uuid(), contato: null, cidade: null, cnpj: null, nicho: null,
      agendado: false, agendado_em: null, comparecimento: 'aguardando',
      observacoes: null, qualificacao: 'pendente', excluido_em: null,
      created_at: agora(), updated_at: agora() };
  },
  meta_lancamentos: function () {
    return { id: uuid(), tipo: 'comercial', servico: null, observacao: null,
      user_id: null, user_nome: null, excluido_em: null,
      closer_id: null, sdr_id: null, reuniao_id: null, lead_id: null,
      created_at: agora(), updated_at: agora() };
  }
};

// MODULOS NOVOS descrevem as proprias tabelas em arquivos pequenos (tools/mock-<modulo>.js):
// o que a linha ganha ao nascer, o que o banco recusa repetir e as "visoes" (tabelas montadas na hora).
const EXTENSOES = [require('./mock-prospeccao.js')];
const UNICOS_EXTRA = {}, VISOES = {};
EXTENSOES.forEach(function (e) {
  Object.assign(DEFAULTS, e.padroes ? e.padroes(uuid, agora) : {});
  Object.assign(UNICOS_EXTRA, e.unicos || {});
  Object.assign(VISOES, e.visoes || {});
});

const contadores = {};
function seq(t) {
  if (contadores[t] === undefined) {
    contadores[t] = (DB[t] || []).reduce(function (m, r) { return Math.max(m, Number(r.id) || 0); }, 0);
  }
  return ++contadores[t];
}

/* ---------------- cadastro de clientes do espelho ----------------
   No banco de verdade a migracao criou um cadastro para cada cliente
   das cobrancas. Aqui fazemos o mesmo na largada, senao a tela
   "Clientes" nasce vazia no espelho local. */
(function backfillClientes() {
  const chave = function (nome) {
    return String(nome || '').normalize('NFD').replace(new RegExp('[' + String.fromCharCode(768) + '-' + String.fromCharCode(879) + ']', 'g'), '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  };
  const porChave = {};
  DB.finance_clients.forEach(function (r) {
    const k = chave(r.cliente);
    if (!k) return;
    if (!porChave[k]) {
      porChave[k] = {
        id: uuid(), nome: r.cliente, chave: k,
        telefone: r.telefone || null, responsavel: r.responsavel || null,
        observacoes: null, ativo: true, created_at: agora(), updated_at: agora()
      };
      DB.finance_customers.push(porChave[k]);
    }
    r.customer_id = porChave[k].id;
  });
})();

/* ---------------- filtros ---------------- */
function norm(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}
function combina(row, campo, expr) {
  const val = row[campo];
  if (expr === 'is.null') return val === null || val === undefined;
  if (expr === 'not.is.null') return val !== null && val !== undefined;
  if (expr === 'is.true') return val === true;
  if (expr === 'is.false') return val === false;
  if (expr.startsWith('eq.')) {
    const alvo = norm(expr.slice(3));
    if (typeof val === 'boolean' || typeof alvo === 'boolean') return String(val) === String(alvo);
    return String(val) === String(alvo);
  }
  if (expr.startsWith('neq.')) return String(val) !== String(norm(expr.slice(4)));
  if (expr.startsWith('like.')) {
    const padrao = expr.slice(5).replace(/[.*+?^${}()|[\]\\]/g, function (m) { return m === '*' ? m : '\\' + m; });
    return new RegExp('^' + padrao.replace(/\*/g, '.*') + '$').test(String(val == null ? '' : val));
  }
  // comparacoes de ordem: datas e numeros (gte/lte/gt/lt)
  if (/^(gte|lte|gt|lt)\./.test(expr)) {
    const op = expr.slice(0, expr.indexOf('.'));
    const cru = expr.slice(op.length + 1);
    if (val === null || val === undefined) return false;
    const a = isNaN(Number(val)) || isNaN(Number(cru)) ? String(val) : Number(val);
    const b = isNaN(Number(val)) || isNaN(Number(cru)) ? String(cru) : Number(cru);
    if (op === 'gte') return a >= b;
    if (op === 'lte') return a <= b;
    if (op === 'gt') return a > b;
    return a < b;
  }
  if (expr.startsWith('in.')) {
    const lista = expr.slice(3).replace(/^\(|\)$/g, '').split(',')
      .map(function (x) { return String(norm(x.trim().replace(/^"|"$/g, ''))); });
    return lista.indexOf(String(val)) >= 0;
  }
  // Um espelho que ignora filtro que nao conhece mente para o teste:
  // ele devolve linhas a mais e o teste passa onde a producao falharia.
  console.error('[mock-supabase] filtro desconhecido, devolvendo nada:', campo, expr);
  return false;
}

const IGNORAR = ['select', 'order', 'limit', 'offset', 'on_conflict'];

function aplica(rows, params) {
  let out = rows.slice();
  Object.keys(params).forEach(function (k) {
    if (IGNORAR.indexOf(k) >= 0) return;
    out = out.filter(function (r) { return combina(r, k, params[k]); });
  });
  if (params.order) {
    // No PostgREST a PRIMEIRA chave manda; as seguintes so desempatam.
    // (order=ref_ano.desc,ref_mes.desc = ano primeiro, mes depois)
    const chaves = params.order.split(',').map(function (o) {
      const p = o.split('.');
      return { campo: p[0], dir: p[1] === 'desc' ? -1 : 1 };
    });
    out.sort(function (a, b) {
      for (let i = 0; i < chaves.length; i++) {
        const campo = chaves[i].campo, dir = chaves[i].dir;
        const x = a[campo], y = b[campo];
        if (x === y) continue;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (x > y ? 1 : -1) * dir;
      }
      return 0;
    });
  }
  if (params.offset) out = out.slice(Number(params.offset));
  if (params.limit) out = out.slice(0, Number(params.limit));
  // projecao de colunas (igual ao ?select= do PostgREST)
  if (params.select && params.select !== '*') {
    const cols = params.select.split(',').map(function (c) { return c.trim(); });
    out = out.map(function (r) {
      const o = {};
      cols.forEach(function (c) { if (c in r) o[c] = r[c]; });
      return o;
    });
  }
  return out;
}

/* ---------------- Realtime de mentira ----------------
   O Supabase Realtime fala WebSocket com um protocolo simples (o
   "Phoenix"): o cliente manda phx_join para entrar num canal e um
   heartbeat de tempos em tempos; o servidor responde phx_reply e
   empurra mensagens "broadcast". Aqui esta o minimo disso, escrito
   a mao porque o projeto nao tem dependencia nenhuma — nem no
   espelho de testes.

   Segue a documentacao do protocolo 1.0.0 (JSON em quadros de
   texto). Se o cliente do placar conversa direito com isto, ele
   esta mandando as mensagens no formato que a documentacao pede. */
const RT = { clientes: [], quebrado: false, recusa: false, mudo: false, enviados: [] };

function rtQuadro(texto) {
  const dados = Buffer.from(texto, 'utf8');
  let cab;
  if (dados.length < 126) cab = Buffer.from([0x81, dados.length]);
  else if (dados.length < 65536) {
    cab = Buffer.alloc(4); cab[0] = 0x81; cab[1] = 126; cab.writeUInt16BE(dados.length, 2);
  } else {
    cab = Buffer.alloc(10); cab[0] = 0x81; cab[1] = 127;
    cab.writeUInt32BE(0, 2); cab.writeUInt32BE(dados.length, 6);
  }
  return Buffer.concat([cab, dados]);
}

function rtManda(cli, obj) {
  try { cli.socket.write(rtQuadro(JSON.stringify(obj))); } catch (e) { }
}

function rtEspalha(topico, evento, payload) {
  if (RT.mudo) return;
  RT.clientes.forEach(function (cli) {
    if (!cli.topicos[topico]) return;
    rtManda(cli, {
      topic: topico, event: 'broadcast', ref: null,
      payload: { type: 'broadcast', event: evento, payload: payload }
    });
  });
}

function rtDerrubaTodos() {
  RT.clientes.slice().forEach(function (cli) { try { cli.socket.destroy(); } catch (e) { } });
  RT.clientes = [];
}

function rtRecebe(cli, texto) {
  // "Mudo": a conexao continua aberta, mas ninguem responde. E o que
  // acontece quando o roteador perde a internet e o wi-fi segue
  // ligado — o pior tipo de queda, porque nada avisa.
  if (RT.mudo) return;
  let m;
  try { m = JSON.parse(texto); } catch (e) { return; }
  if (m.event === 'heartbeat' && m.topic === 'phoenix') {
    return rtManda(cli, { topic: 'phoenix', event: 'phx_reply', ref: m.ref,
      payload: { status: 'ok', response: {} } });
  }
  if (m.event === 'phx_join') {
    // O canal de verdade exige o prefixo "realtime:" e a configuracao.
    // O espelho exige tambem, senao um cliente errado passaria aqui
    // e quebraria la.
    const certo = /^realtime:.+/.test(String(m.topic || '')) &&
      m.payload && m.payload.config && m.ref && m.join_ref;
    if (!certo) {
      return rtManda(cli, { topic: m.topic, event: 'phx_reply', ref: m.ref,
        payload: { status: 'error', response: { reason: 'join mal formado' } } });
    }
    cli.topicos[m.topic] = true;
    return rtManda(cli, { topic: m.topic, event: 'phx_reply', ref: m.ref, join_ref: m.join_ref,
      payload: { status: 'ok', response: { postgres_changes: [] } } });
  }
  if (m.event === 'phx_leave') { delete cli.topicos[m.topic]; }
}

function rtLiga(req, socket) {
  const url = new URL(req.url, 'http://localhost');
  const chave = req.headers['sec-websocket-key'];
  if (url.pathname !== '/realtime/v1/websocket' || !chave || RT.recusa ||
      !url.searchParams.get('apikey')) {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  const aceite = crypto.createHash('sha1')
    .update(chave + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
    'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + aceite + '\r\n\r\n');

  const cli = { socket: socket, topicos: {}, resto: Buffer.alloc(0) };
  RT.clientes.push(cli);
  const sai = function () { RT.clientes = RT.clientes.filter(function (x) { return x !== cli; }); };
  socket.on('close', sai);
  socket.on('error', sai);

  socket.on('data', function (pedaco) {
    cli.resto = Buffer.concat([cli.resto, pedaco]);
    // Um quadro pode chegar em pedacos, e varios podem chegar juntos.
    for (;;) {
      const b = cli.resto;
      if (b.length < 2) return;
      const op = b[0] & 0x0f;
      const mascarado = (b[1] & 0x80) !== 0;
      let tam = b[1] & 0x7f, pos = 2;
      if (tam === 126) { if (b.length < 4) return; tam = b.readUInt16BE(2); pos = 4; }
      else if (tam === 127) { if (b.length < 10) return; tam = b.readUInt32BE(6); pos = 10; }
      const total = pos + (mascarado ? 4 : 0) + tam;
      if (b.length < total) return;
      let dados = b.subarray(pos + (mascarado ? 4 : 0), total);
      if (mascarado) {
        const masc = b.subarray(pos, pos + 4);
        dados = Buffer.from(dados);
        for (let i = 0; i < dados.length; i++) dados[i] ^= masc[i % 4];
      }
      cli.resto = b.subarray(total);
      if (op === 0x8) { try { socket.end(); } catch (e) { } sai(); return; }
      if (op === 0x9) { try { socket.write(Buffer.from([0x8a, 0])); } catch (e) { } continue; }
      if (op === 0x1) rtRecebe(cli, dados.toString('utf8'));
    }
  });
}

/* ---------------- servidor ---------------- */
const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://localhost');
  // como o depósito de arquivos de verdade: o navegador pode enviar um arquivo direto para cá (o Mídia Kit grande)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const m = url.pathname.match(/^\/rest\/v1\/([A-Za-z0-9_]+)$/);
  const responder = function (status, data, headers) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    Object.keys(headers || {}).forEach(function (h) { res.setHeader(h, headers[h]); });
    res.end(JSON.stringify(data));
  };
  // ---------- Realtime: o grito "mudou!" ----------
  // O servidor de verdade recebe este POST e repassa a mensagem para
  // quem estiver ouvindo o canal por WebSocket. O espelho faz igual.
  if (url.pathname === '/realtime/v1/api/broadcast' && req.method === 'POST') {
    let corpo = '';
    req.on('data', function (c) { corpo += c; });
    req.on('end', function () {
      // Chave de teste: simula o canal recusando o aviso, para provar
      // que uma venda NAO deixa de ser gravada por causa disso.
      if (RT.quebrado) return responder(500, { message: 'canal fora do ar (simulado)' });
      let dados = {};
      try { dados = JSON.parse(corpo || '{}'); } catch (e) { }
      (dados.messages || []).forEach(function (msg) {
        RT.enviados.push({ topic: msg.topic, event: msg.event, payload: msg.payload });
        rtEspalha('realtime:' + msg.topic, msg.event, msg.payload);
      });
      responder(202, {});
    });
    return;
  }
  // Botoes de teste do canal (so existem no espelho).
  if (url.pathname === '/realtime/v1/_teste') {
    const q = url.searchParams;
    if (q.get('quebra') !== null) RT.quebrado = q.get('quebra') === '1';
    if (q.get('recusa') !== null) RT.recusa = q.get('recusa') === '1';
    if (q.get('mudo') !== null) RT.mudo = q.get('mudo') === '1';
    if (q.get('derruba') === '1') rtDerrubaTodos();
    if (q.get('limpa') === '1') RT.enviados = [];
    return responder(200, {
      conectados: RT.clientes.length, quebrado: RT.quebrado,
      recusa: RT.recusa, enviados: RT.enviados
    });
  }

  // ---------- Storage (curriculos) ----------
  // O espelho guarda o arquivo em memoria so para o teste conferir que
  // ele chegou inteiro e que o link temporario e gerado.
  if (url.pathname.indexOf('/storage/v1/object/upload/sign/') === 0) {
    const caminhoEnvio = url.pathname.replace('/storage/v1/object/upload/sign/', '');
    if (req.method === 'POST') return responder(200, { url: '/object/upload/sign/' + caminhoEnvio + '?token=falso' });
    let recebidos = 0;
    const pedacos = [];
    req.on('data', function (c) { recebidos += c.length; if (recebidos <= 8 * 1024 * 1024) pedacos.push(c); });
    req.on('end', function () {
      global.__arquivos = global.__arquivos || {}; global.__arquivos[caminhoEnvio] = { bytes: recebidos, tipo: req.headers['content-type'] };
      // o conteudo fica guardado a parte (ate 8 MB), para quem pede o link temporario conseguir baixar de volta
      global.__arquivosDados = global.__arquivosDados || {}; global.__arquivosDados[caminhoEnvio] = Buffer.concat(pedacos);
      responder(200, { Key: caminhoEnvio });
    });
    return;
  }
  if (url.pathname.indexOf('/storage/v1/object/sign/') === 0) {
    const caminho = url.pathname.replace('/storage/v1/object/sign/', '');
    if (!global.__arquivos || !global.__arquivos[caminho]) {
      return responder(404, { message: 'arquivo nao encontrado' });
    }
    // GET no link temporario = baixar o arquivo (o POST acima dele e o pedido do link)
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': global.__arquivos[caminho].tipo || 'application/octet-stream' });
      return res.end((global.__arquivosDados && global.__arquivosDados[caminho]) || Buffer.alloc(0));
    }
    return responder(200, { signedURL: '/object/sign/' + caminho + '?token=falso' });
  }
  if (url.pathname.indexOf('/storage/v1/object/') === 0 && req.method === 'DELETE') {
    const caminho = url.pathname.replace('/storage/v1/object/', '');
    if (global.__arquivos) delete global.__arquivos[caminho];
    if (global.__arquivosDados) delete global.__arquivosDados[caminho];
    return responder(200, { message: 'Successfully deleted' });
  }
  if (url.pathname.indexOf('/storage/v1/object/') === 0) {
    const caminho = url.pathname.replace('/storage/v1/object/', '');
    let bytes = 0;
    req.on('data', function (c) { bytes += c.length; });
    req.on('end', function () {
      global.__arquivos = global.__arquivos || {};
      global.__arquivos[caminho] = { bytes: bytes, tipo: req.headers['content-type'] };
      responder(200, { Key: caminho });
    });
    return;
  }
  if (url.pathname === '/__arquivos') return responder(200, global.__arquivos || {});
  if (url.pathname === '/__trava-antiga') { global.__travaAntiga = url.searchParams.get('ligada') === '1'; return responder(200, { ligada: global.__travaAntiga }); }

  if (!m) return responder(404, { message: 'rota nao suportada: ' + url.pathname });

  const tabela = m[1];
  if (!DB[tabela]) DB[tabela] = [];
  const params = Object.fromEntries(url.searchParams.entries());

  let corpo = '';
  req.on('data', function (c) { corpo += c; });
  req.on('end', function () {
    let body = null;
    if (corpo) { try { body = JSON.parse(corpo); } catch (e) { return responder(400, { message: 'json invalido' }); } }

    if (req.method === 'GET') {
      const fonte = VISOES[tabela] ? VISOES[tabela](DB) : DB[tabela];
      const rows = aplica(fonte, params);
      const prefer = req.headers['prefer'] || '';
      if (prefer.indexOf('count=exact') >= 0) {
        const total = aplica(fonte, Object.assign({}, params, { limit: undefined, offset: undefined })).length;
        return responder(200, rows, { 'Content-Range': '0-' + Math.max(0, rows.length - 1) + '/' + total });
      }
      return responder(200, rows);
    }

    if (req.method === 'POST') {
      const arr = Array.isArray(body) ? body : [body];
      const conflito = params.on_conflict ? params.on_conflict.split(',') : null;

      // OS INDICES UNICOS DO BANCO DE VERDADE.
      // Um espelho que aceita o que a producao recusa e um espelho que
      // mente: o teste passa e o sistema quebra em producao. Entao aqui
      // as mesmas travas valem.
      const UNICOS = {
        // uma cobranca por cliente em cada competencia
        finance_clients: function (r) {
          // indice PARCIAL: cobranca apagada nao ocupa a vaga do mes
          if (r.excluida_em) return null;
          return [String(r.cliente || '').trim().toLowerCase(), r.ref_mes, r.ref_ano].join('|');
        },
        // um cadastro por cliente (a chave e o nome sem acento/caixa)
        finance_customers: function (r) { return 'cli|' + String(r.chave || ''); },
        // START PLAY: uma etiqueta de giro so pode existir uma vez
        play_spins: function (r) { return r.client_token ? 'giro|' + r.client_token : null; },
        // um gestor por nome; um cliente do Financeiro em uma carteira so
        op_gestores: function (r) { return 'gestor|' + String(r.nome || '').trim().toLowerCase(); },
        // NOVA OPERACAO: uma pessoa por funcao, uma renovacao por vencimento, um pedido
        // de cancelamento total aberto por cliente e um fechamento por semana/nivel/dono
        op_equipe: function (r) { return 'equipe|' + r.papel + '|' + String(r.nome || '').trim().toLowerCase(); },
        op_renovacoes: function (r) { return 'ren|' + r.cliente_id + '|' + r.vence_em; },
        op_cancelamentos: function (r) { return r.tipo === 'total' && r.status === 'solicitado' ? 'canc|' + r.cliente_id : null; },
        op_fechamentos: function (r) { return 'fech|' + r.semana + '|' + r.nivel + '|' + r.dono_id; },
        // ACESSO: um colaborador tem no maximo UM usuario (indice parcial,
        // igual ao do banco) e o hash de um convite nunca se repete.
        panel_users: function (r) { return r.collaborator_id ? 'colab|' + r.collaborator_id : null; },
        panel_invites: function (r) { return 'conv|' + String(r.token_hash || ''); },
        // GAMIFICACAO: uma pessoa aparece uma vez so na equipe
        gm_time: function (r) { return 'gmtime|' + String(r.collaborator_id || ''); },
        // CONTRATOS: a etiqueta do pedido nao se repete (duplo clique), nem o signatario
        ct_contratos: function (r) { return 'ctidem|' + String(r.idem || ''); },
        ct_signatarios: function (r) { return 'ctsig|' + String(r.user_id || ''); },
        // uma ficha de envio por contrato + signatario + canal + etapa (e o que impede mensagem repetida)
        ct_envios: function (r) { return 'ctenvio|' + [r.contrato_id, r.assinatura_id, r.canal, r.etapa].join('|'); },
        ct_visuais: function (r) { return 'ctvisual|' + String(r.user_id || ''); },
        // COMERCIAL: um usuario do painel vira UM participante ativo so.
        // Indice parcial igual ao do banco: desativado libera a vaga.
        sim_participantes: function (r) {
          if (!r.user_id || r.ativo === false) return null;
          return 'simpart|' + r.user_id;
        },
        op_clientes: function (r) {
          if (r.excluido_em || !r.customer_id) return null;
          return 'opcli|' + r.customer_id;
        },
        // um onboarding em aberto por cliente
        op_onboardings: function (r) {
          if (['a_iniciar', 'em_andamento'].indexOf(String(r.situacao)) < 0) return null;
          return 'onb|' + r.cliente_id;
        },
        // o mesmo evento externo nunca entra duas vezes
        op_reunioes: function (r) { return r.externo_id ? 'reu|' + r.origem + '|' + r.externo_id : null; },
        op_google_contas: function (r) { return 'gc|' + String(r.dono || ''); },
        // PRE-QUALIFICACAO DA TRIAGEM: uma conversa aberta por candidato
        // (indice parcial, igual ao do banco) e um candidato por horario.
        prequal_sessions: function (r) {
          if (r.origem !== 'triagem' || ['em_andamento', 'na_fila'].indexOf(String(r.status)) < 0) return null;
          return 'pqtri|' + r.candidate_id;
        },
        // um horario por RECRUTADOR (sem recrutador: um por horario, como sempre foi)
        // (com /__trava-antiga?ligada=1 o espelho imita o banco ANTES do arquivo 2026-12-17b: um candidato por horário na empresa inteira)
        vg_entrevistas: function (r) { return r.status === 'agendada' ? 'vgent|' + (global.__travaAntiga ? '*' : (r.recrutador_id || '-')) + '|' + new Date(r.inicio).toISOString() : null; },
        vg_envios: function (r) { return 'vgenvio|' + r.chave; },
        vg_google_contas: function (r) { return 'vggoogle|' + r.recrutador_id; },
        wa_recebidas: function (r) { return 'wa|' + r.id; },
        // um beneficio em aberto por colaborador
        benefit_releases: function (r) {
          if (['liberado', 'processando'].indexOf(String(r.status)) < 0) return null;
          return 'aberto|' + r.collaborator_id;
        }
      };
      Object.assign(UNICOS, UNICOS_EXTRA);
      if (!conflito && UNICOS[tabela]) {
        // a regra devolve UMA chave ou VARIAS (tabela com mais de um indice unico)
        const chavesDe = function (x) { return [].concat(UNICOS[tabela](x) || []).filter(Boolean); };
        const jaNoBanco = {};
        DB[tabela].forEach(function (x) { chavesDe(x).forEach(function (k) { jaNoBanco[k] = true; }); });
        for (const r of arr) {
          const ks = chavesDe(r), bateu = ks.filter(function (k) { return jaNoBanco[k]; })[0];
          if (bateu) {
            return responder(409, {
              code: '23505',
              message: 'duplicate key value violates unique constraint',
              details: 'Key ' + bateu + ' already exists.'
            });
          }
          ks.forEach(function (k) { jaNoBanco[k] = true; });
        }
      }

      const criados = arr.map(function (r) {
        if (conflito) {
          const achado = DB[tabela].find(function (x) {
            return conflito.every(function (c) { return String(x[c]) === String(r[c]); });
          });
          if (achado) { Object.assign(achado, r); return achado; }
        }
        const novo = Object.assign(DEFAULTS[tabela] ? DEFAULTS[tabela]() : { id: uuid() }, r);
        if (tabela === 'candidates') novo.phone_digits = String(novo.phone || '').replace(/\D/g, '');
        DB[tabela].push(novo);
        return novo;
      });
      return responder(201, criados);
    }

    if (req.method === 'PATCH') {
      // No banco de verdade existe um gatilho que recusa alterar um
      // giro ja sorteado. O espelho precisa recusar igual, senao o
      // teste passa aqui e o sistema quebra la.
      if (tabela === 'play_spins') {
        return responder(400, { message: 'O resultado de um giro do START PLAY nao pode ser alterado.' });
      }
      const alvos = aplica(DB[tabela], params);
      alvos.forEach(function (r) {
        Object.assign(r, body);
        if (tabela === 'candidates') r.phone_digits = String(r.phone || '').replace(/\D/g, '');
      });
      return responder(200, alvos);
    }

    if (req.method === 'DELETE') {
      const alvos = aplica(DB[tabela], params);
      DB[tabela] = DB[tabela].filter(function (r) { return alvos.indexOf(r) < 0; });
      return responder(200, alvos);
    }

    return responder(405, { message: 'metodo nao suportado' });
  });
});

server.on('upgrade', function (req, socket) { rtLiga(req, socket); });

server.listen(54321, function () { console.log('mock supabase em http://127.0.0.1:54321'); });
