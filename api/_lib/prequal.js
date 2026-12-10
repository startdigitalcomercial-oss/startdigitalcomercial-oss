'use strict';
/* ============================================================
   PRÉ-QUALIFICAÇÃO INTELIGENTE — o fluxo da Triagem

   Triagem → o recrutador escolhe candidatos → a Áurea chama cada
   um no WhatsApp → conversa (não é formulário) → nota de 0 a 10
   explicada critério por critério → se passou do corte, oferece
   horários e agenda a entrevista; se não passou, fica em
   "Revisão do recrutador" (ninguém é reprovado sozinho).

   REAPROVEITA o que já existia: as tabelas prequal_* (roteiros,
   perguntas, conversas), a Áurea (api/_lib/aurea.js: chamada da
   IA, personalidade, instância do WhatsApp) e o envio pelo
   WhatsApp (api/_lib/send.js). O funil antigo (landing → Áurea →
   link do cadastro) não é tocado: as conversas daqui são
   marcadas com origem = 'triagem'.

   REGRAS QUE NÃO MUDAM:
   · a nota usa só critérios profissionais da vaga. Característica
     pessoal protegida não entra — nem se a pessoa contar sozinha;
   · a nota final é calculada AQUI (média pelos pesos), não é um
     número solto que a IA devolve;
   · humano assumiu = IA calada. Nunca os dois ao mesmo tempo;
   · um horário de entrevista nunca é dado a duas pessoas (quem
     garante é o índice único do banco).
   ============================================================ */
const db = require('./db');
const u = require('./util');
const send = require('./send');
const aurea = require('./aurea');
const vagas = require('./vagas');
const base = require('./prequal-base');
const { DIAS, PROTEGIDAS, ABERTAS, agora, limpa, um, pesoDe, ehDuplicado, anota, config, salvaConfig, roteiroDaVaga, listaVagas, vagaConfig, salvaVaga,
  partesSP, rotuloDoHorario, horariosLivres, escolheOpcoes, textoDasOpcoes, escolhaSimples, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento } = base;

/* ---------------- peças da conversa ---------------- */
function saudacao() {
  const h = Number(partesSP(Date.now()).hm.slice(0, 2));
  return h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
}
// Lembrete só sai em horário razoável (de fábrica, 8h–20h de Brasília).
function horaDeFalar(cfg) { const h = Number(partesSP(Date.now()).hm.slice(0, 2)); return h >= Number(cfg.falar_de) && h < Number(cfg.falar_ate); }
async function registra(sessaoId, quem, texto) { await db.insert('prequal_messages', { session_id: sessaoId, role: quem, text: texto }); }
// A Áurea fala: envia, guarda na conversa e marca que estamos esperando resposta.
async function fala(sessao, candidato, texto, cfgA, opts) {
  opts = opts || {};
  const r = await send.sendWhatsAppComPausa({ to: candidato.phone, text: texto, instance: await aurea.instancia(cfgA),
    pausa: opts.pausa === undefined ? Number(cfgA.pausa_entre_mensagens === undefined ? 4000 : cfgA.pausa_entre_mensagens) : opts.pausa });
  const falhou = !r || r.status !== 'enviado';
  await registra(sessao.id, opts.quem || 'aurea', texto);
  const patch = { last_message_at: agora(), aguardando_desde: opts.semEspera ? null : agora() };
  // o campo "error" é o aviso de ATENÇÃO da conversa. Aqui só entra/sai o aviso de WhatsApp.
  if (falhou) patch.error = 'WhatsApp: ' + ((r && r.error) || 'não enviado');
  else if (/^WhatsApp/.test(sessao.error || '')) patch.error = null;
  if (patch.error !== undefined) sessao.error = patch.error;
  await db.update('prequal_sessions', patch, { id: 'eq.' + sessao.id });
  return { ok: !falhou, erro: falhou ? ((r && r.error) || 'não enviado') : null };
}
// O que o sistema sabe do candidato (formulário). Nada é inventado.
function fichaDoCandidato(c) {
  const linhas = [['Cidade', [c.city, c.state].filter(Boolean).join('/')], ['Experiência', c.experience], ['Formação', c.education], ['Ferramentas', c.tools],
    ['Disponibilidade', c.availability], ['Inglês', c.english_level], ['Por que a Start', c.why_start], ['Pontos fortes (dito por ele)', c.strengths]];
  const extras = c.extra && typeof c.extra === 'object' ? Object.keys(c.extra).slice(0, 12).map(function (k) { return [k, typeof c.extra[k] === 'string' ? c.extra[k] : JSON.stringify(c.extra[k])]; }) : [];
  return linhas.concat(extras).filter(function (l) { return l[1] && String(l[1]).trim(); })
    .map(function (l) { return '- ' + l[0] + ': ' + String(l[1]).replace(/\s+/g, ' ').slice(0, 400); }).join('\n');
}
// Se o currículo é um PDF, a IA lê e resume (uma vez). Qualquer falha: segue sem.
async function resumoDoCurriculo(candidato, cfgA) {
  if (!candidato.curriculo_url || !/\.pdf$/i.test(String(candidato.curriculo_nome || candidato.curriculo_url))) return '';
  try {
    const link = await db.linkTemporario('curriculos', candidato.curriculo_url, 120);
    if (!link) return '';
    const r = await fetch(link);
    if (!r.ok) return '';
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > 3500000 || bytes.slice(0, 5).toString('latin1') !== '%PDF-') return '';
    const txt = await aurea.chamarIA({ modelo: cfgA.modelo, max_tokens: 500,
      system: 'Você extrai fatos de currículos. Responda em português, em até 10 linhas curtas: cargos (com empresa e período), formação, ferramentas e cidade. Copie só o que está escrito; não deduza nem elogie. Não mencione ' + PROTEGIDAS + '.',
      messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }, { type: 'text', text: 'Resuma os fatos profissionais deste currículo.' }] }] });
    return String(txt || '').trim().slice(0, 1800);
  } catch (e) { return ''; }
}

const FERRAMENTA_CONVERSA = {
  name: 'conduzir_prequalificacao',
  description: 'Escreve a próxima mensagem da conversa e registra o que o candidato já respondeu.',
  input_schema: { type: 'object', properties: {
    mensagem: { type: 'string', description: 'A próxima mensagem no WhatsApp. Curta (até 3 linhas), natural, UMA pergunta só.' },
    respostas: { type: 'array', description: 'Perguntas do roteiro que a ÚLTIMA mensagem do candidato respondeu de forma utilizável (pode ser nenhuma).',
      items: { type: 'object', properties: { numero: { type: 'integer' }, resposta: { type: 'string', description: 'O que ele respondeu, resumido com as palavras dele.' } }, required: ['numero', 'resposta'] } },
    concluir: { type: 'boolean', description: 'true quando todas as perguntas pendentes já foram respondidas, ou o candidato pediu para parar / não tem interesse.' },
    motivo: { type: ['string', 'null'], description: 'Se concluir: "concluida", "desistencia" ou "sem_interesse".' }
  }, required: ['mensagem', 'respostas', 'concluir'] }
};
const FERRAMENTA_AVALIACAO = {
  name: 'avaliar_prequalificacao',
  description: 'Dá uma nota de 0 a 10 para cada critério profissional, com a justificativa, e resume a conversa para o recrutador.',
  input_schema: { type: 'object', properties: {
    criterios: { type: 'array', items: { type: 'object', properties: { numero: { type: 'integer' }, nota: { type: 'number', description: '0 a 10 para ESTE critério.' },
      observacao: { type: 'string', description: 'Uma frase dizendo por que essa nota, citando o que ele respondeu.' } }, required: ['numero', 'nota', 'observacao'] } },
    resumo: { type: 'string', description: 'Até 4 linhas, só com o que o candidato disse.' },
    pontos_fortes: { type: 'array', items: { type: 'string' } },
    pontos_aprofundar: { type: 'array', items: { type: 'string' }, description: 'O que vale explorar na entrevista.' }
  }, required: ['criterios', 'resumo'] }
};
const FERRAMENTA_AGENDA = {
  name: 'interpretar_resposta_agenda',
  description: 'Entende o que o candidato respondeu sobre os horários de entrevista.',
  input_schema: { type: 'object', properties: {
    opcao: { type: ['integer', 'null'], description: 'Número da opção escolhida (1, 2, 3…), ou null se ele não escolheu nenhuma das listadas.' },
    quer_outros: { type: 'boolean', description: 'true se nenhum horário serve e ele quer outras opções.' },
    intencao: { type: 'string', enum: ['escolher', 'outros_horarios', 'remarcar', 'cancelar', 'confirmar', 'duvida'], description: 'O que ele quer.' },
    mensagem: { type: 'string', description: 'Uma resposta curta e natural para o candidato (usada quando for dúvida ou confirmação).' }
  }, required: ['intencao', 'quer_outros', 'mensagem'] }
};

function promptDaConversa(cfgA, sessao, candidato) {
  const ctx = sessao.contexto || {}, resp = ctx.respostas || {};
  const lista = (ctx.perguntas || []).map(function (q, i) {
    const n = i + 1;
    return n + '. [' + (resp[n] ? 'RESPONDIDA' : 'PENDENTE') + '] Pergunta: ' + q.pergunta + (q.criterio ? '\n   O que avaliar: ' + q.criterio : '') +
      (resp[n] ? '\n   Resposta dele: ' + resp[n].resposta : '') + (q.obrigatoria ? '' : '\n   (opcional)');
  }).join('\n');
  return (cfgA.personalidade || '') + '\n\n' +
    'Você é ' + (cfgA.nome || 'Áurea') + ', responsável pela pré-qualificação inicial da Start Digital.\n' +
    'Seu objetivo é conhecer melhor o candidato para a vaga de ' + ctx.vaga_titulo + '.\n' +
    'Faça perguntas curtas, naturais e profissionais. É uma conversa pelo WhatsApp, não um formulário: reaja ao que ele disse antes de emendar a próxima pergunta.\n' +
    'Nunca invente informações. Use só o currículo/formulário abaixo e o que ele responder.\n' +
    'NUNCA pergunte nem comente sobre ' + PROTEGIDAS + '. Se ele contar algo assim por conta própria, não comente e siga para a próxima pergunta.\n' +
    'Não prometa contratação, salário nem data de resposta. Você já sabe a vaga: não pergunte para qual vaga ele se candidatou.\n\n' +
    '=== VAGA ===\n' + ctx.vaga_titulo + (ctx.vaga_ficha ? '\n' + ctx.vaga_ficha : '') + '\n\n' +
    '=== CANDIDATO ===\nNome: ' + (candidato.name || '') + '\n' + (ctx.ficha || '(sem dados do formulário)') +
    (ctx.curriculo ? '\n\n=== CURRÍCULO (resumo do arquivo) ===\n' + ctx.curriculo : '') +
    (ctx.instrucoes ? '\n\n=== INSTRUÇÕES DO RECRUTADOR PARA ESTA VAGA ===\n' + ctx.instrucoes : '') +
    '\n\n=== ROTEIRO (' + (ctx.perguntas || []).length + ' perguntas) ===\n' + lista + '\n\n' +
    '=== SUA TAREFA AGORA ===\n' +
    'Leia a última mensagem do candidato.\n' +
    '- Em "respostas", registre as perguntas PENDENTES que ela respondeu de forma utilizável (uma resposta pode cobrir mais de uma).\n' +
    '- Se a resposta veio vaga ("tenho bastante experiência"), faça UMA pergunta complementar objetiva antes de seguir — no máximo uma por pergunta, para não virar interrogatório.\n' +
    '- Depois, na "mensagem", faça a próxima pergunta PENDENTE, do seu jeito, ligando ao que ele acabou de dizer. Quando o currículo já traz algo sobre o tema, cite isso em vez de perguntar do zero.\n' +
    '- Quando não sobrar pergunta pendente, marque concluir=true (a mensagem pode ficar vazia: o sistema envia o fechamento).\n' +
    '- Se ele pedir para parar ou disser que não tem interesse, marque concluir=true com o motivo e agradeça com gentileza na mensagem.\n' +
    'Nunca repita pergunta já respondida. Nunca faça duas perguntas na mesma mensagem.';
}

/* ---------------- iniciar ---------------- */
async function outrasNoMesmoFone(candidato, ignorarId) {
  const cauda = u.phoneTail(candidato.phone);
  if (!cauda) return [];
  const abertas = await db.select('prequal_sessions', { status: 'eq.em_andamento', select: 'id,candidate_id,fone,origem' });
  return abertas.filter(function (s) { return s.id !== ignorarId && s.origem === 'triagem' && s.fone === cauda; });
}
async function iniciar(candidateId, autor) {
  const candidato = await db.selectOne('candidates', { id: 'eq.' + limpa(candidateId, 60), select: '*' });
  if (!candidato) return { erro: 'Candidato não encontrado.', status: 404 };
  if (candidato.archived) return { erro: 'Esse candidato está arquivado.' };
  if (!u.phoneTail(candidato.phone)) return { erro: candidato.name + ' não tem WhatsApp cadastrado.' };
  const vaga = candidato.job_id ? await vagas.porId(candidato.job_id) : vagas.reconhecer(candidato.role_applied || '', await vagas.todas());
  if (!vaga) return { erro: candidato.name + ' não está ligado a nenhuma vaga.' };
  const roteiro = await roteiroDaVaga(vaga);
  const ativas = roteiro ? roteiro.perguntas.filter(function (q) { return q.active !== false; }) : [];
  if (!ativas.length) return { erro: 'A vaga "' + vaga.title + '" ainda não tem perguntas de pré-qualificação. Configure em Vagas → Pré-Qualificações.' };
  if (roteiro.proprio && roteiro.grupo.active === false) return { erro: 'A pré-qualificação da vaga "' + vaga.title + '" está desligada.' };
  const cfgA = await aurea.config();
  if (!process.env.ANTHROPIC_API_KEY) return { erro: 'A inteligência artificial não está configurada (ANTHROPIC_API_KEY).' };

  // já existe conversa da Triagem aberta para ESTA candidatura?
  const minhas = await db.select('prequal_sessions', { candidate_id: 'eq.' + candidato.id, select: '*', order: 'started_at.desc' });
  const aberta = minhas.filter(function (s) { return s.origem === 'triagem' && ABERTAS.indexOf(s.status) >= 0; })[0];
  if (aberta) return { erro: 'Já existe uma pré-qualificação em andamento com ' + candidato.name + '.', status: 409, ja: true };
  // conversa do funil antigo ainda aberta: encerra aquela (não ficam duas IAs falando)
  // (mesmo desfecho que o "reiniciar" do funil antigo já dava: a conversa velha é fechada)
  for (const s of minhas) if (s.origem !== 'triagem' && ['em_andamento', 'escolhendo_vaga'].indexOf(s.status) >= 0) {
    await db.update('prequal_sessions', { status: 'desistiu', finished_at: agora(), summary: s.summary || 'Encerrada: o recrutador iniciou a pré-qualificação pela Triagem.' }, { id: 'eq.' + s.id });
  }

  const ocupado = (await outrasNoMesmoFone(candidato, null)).length > 0;       // mesma pessoa, outra vaga
  const contexto = {
    vaga_id: vaga.id, vaga_titulo: vaga.title, vaga_ficha: [vaga.summary, vaga.location ? 'Local: ' + vaga.location : '', vaga.work_mode ? 'Modelo: ' + vaga.work_mode : '', vaga.schedule ? 'Horário: ' + vaga.schedule : ''].filter(Boolean).join('\n').slice(0, 900),
    nota_minima: Number(roteiro.grupo.nota_minima == null ? 7 : roteiro.grupo.nota_minima), instrucoes: roteiro.grupo.instrucoes || '',
    // as perguntas ficam CONGELADAS na conversa: mudar o roteiro depois não mexe em quem já começou
    perguntas: ativas.map(function (q) { return { id: q.id, pergunta: q.question, criterio: q.objective || '', peso: pesoDe(q.weight), obrigatoria: q.required !== false }; }),
    respostas: {}, complementos: {}, turnos: 0, ficha: fichaDoCandidato(candidato), curriculo: '', oferecidos: [], rodadas: 0
  };
  let sessao;
  try {
    sessao = await db.insert('prequal_sessions', { candidate_id: candidato.id, group_id: roteiro.grupo.id, job_id: vaga.id, origem: 'triagem', modo: 'ia', fase: 'perguntas',
      status: ocupado ? 'na_fila' : 'em_andamento', current_index: 0, answers: [], contexto: contexto, fone: u.phoneTail(candidato.phone), iniciada_por: autor || 'sistema', last_message_at: agora() });
  } catch (e) {
    // o índice único do banco barrou: outra pessoa iniciou no mesmo instante
    if (ehDuplicado(e)) return { erro: 'Já existe uma pré-qualificação em andamento com ' + candidato.name + '.', status: 409, ja: true };
    throw e;
  }
  await anota(candidato, 'Pré-qualificação (' + vaga.title + ') iniciada por ' + (autor || 'sistema') + (ocupado ? ' — na fila: a pessoa está em outra conversa agora' : ''));
  if (ocupado) return { id: sessao.id, na_fila: true, nome: candidato.name };
  const r = await abre(sessao, candidato, cfgA);
  return { id: sessao.id, nome: candidato.name, enviado: r.ok, erro_envio: r.erro || undefined };
}
// A primeira mensagem (e, de quebra, a leitura do currículo).
async function abre(sessao, candidato, cfgA) {
  const ctx = sessao.contexto || {};
  if (!ctx.curriculo) {
    const cv = await resumoDoCurriculo(candidato, cfgA);
    if (cv) { ctx.curriculo = cv; await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id }); }
  }
  // Abertura própria só vale se foi escrita para ESTA vaga. Roteiro emprestado
  // (o padrão do funil antigo) usa a abertura natural de fábrica.
  const grupo = await db.selectOne('prequal_groups', { id: 'eq.' + sessao.group_id, select: 'opening_message,job_id' });
  const vars = Object.assign(u.templateVars(candidato, {}), { vaga: ctx.vaga_titulo, saudacao: saudacao(), aurea: cfgA.nome || 'Áurea' });
  const texto = grupo && grupo.opening_message && grupo.job_id && grupo.job_id === sessao.job_id ? u.renderTemplate(grupo.opening_message, vars)
    : 'Olá, ' + (u.firstName(candidato.name) || '') + '! ' + saudacao() + ' 😊\n\nAqui é a ' + (cfgA.nome || 'Áurea') + ', da Start Digital.\n\nVi que você se candidatou para a vaga de ' + ctx.vaga_titulo +
      ' e queria conhecer um pouco melhor sua experiência.\n\nPodemos conversar rapidinho por aqui?';
  const r = await fala(sessao, candidato, texto, cfgA, { pausa: 0 });
  if (!r.ok) await db.update('prequal_sessions', { status: 'erro', error: 'WhatsApp: ' + r.erro }, { id: 'eq.' + sessao.id });
  return r;
}
// Algo falhou (WhatsApp fora do ar, IA sem responder): tenta de novo a mesma conversa.
async function tentarDeNovo(sessaoId) {
  const sessao = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(sessaoId, 60), select: '*' });
  if (!sessao || sessao.origem !== 'triagem') return { erro: 'Conversa não encontrada.', status: 404 };
  const candidato = await db.selectOne('candidates', { id: 'eq.' + sessao.candidate_id, select: '*' });
  if (!candidato) return { erro: 'Candidato não encontrado.', status: 404 };
  const cfgA = await aurea.config();
  if (sessao.status === 'erro') {
    // a primeira mensagem nunca saiu: começa do zero
    const outra = (await db.select('prequal_sessions', { candidate_id: 'eq.' + candidato.id, select: 'id,origem,status' })).some(function (s) { return s.id !== sessao.id && s.origem === 'triagem' && ABERTAS.indexOf(s.status) >= 0; });
    if (outra) return { erro: 'Já existe outra pré-qualificação em andamento com esse candidato.', status: 409 };
    if ((await outrasNoMesmoFone(candidato, sessao.id)).length) return { erro: 'Essa pessoa está em outra conversa agora. Tente de novo quando ela terminar.', status: 409 };
    await db.remove('prequal_messages', { session_id: 'eq.' + sessao.id });
    await db.update('prequal_sessions', { status: 'em_andamento', error: null }, { id: 'eq.' + sessao.id });
    const r = await abre(Object.assign({}, sessao, { status: 'em_andamento', error: null }), candidato, cfgA);
    return r.ok ? { ok: true } : { erro: 'O WhatsApp continua sem enviar: ' + r.erro, status: 502 };
  }
  const ult = (await db.select('prequal_messages', { session_id: 'eq.' + sessao.id, select: 'id,role,text', order: 'created_at.desc,id.desc', limit: 1 }))[0];
  if (!sessao.error || !ult) return { erro: 'Não há nada pendente nesta conversa.' };
  // a pessoa respondeu e a IA não conseguiu continuar: refaz a vez dela
  if (ult.role === 'candidato') {
    if (sessao.modo === 'manual') return { erro: 'A conversa está em atendimento manual.' };
    const r = await processa(sessao, candidato, ult.text);
    return r && r.ok === false ? { erro: 'A IA continua sem responder: ' + (r.erro || 'falha'), status: 502 } : { ok: true };
  }
  if (!/^WhatsApp/.test(sessao.error)) return { erro: 'Não há mensagem pendente de envio nesta conversa.' };
  // a nossa última mensagem não foi entregue: reenvia a mesma
  const r = await send.sendWhatsApp({ to: candidato.phone, text: ult.text, instance: await aurea.instancia(cfgA) });
  if (!r || r.status !== 'enviado') return { erro: 'O WhatsApp continua sem enviar: ' + ((r && r.error) || 'falha'), status: 502 };
  await db.update('prequal_sessions', { error: null, aguardando_desde: ABERTAS.indexOf(sessao.status) >= 0 ? agora() : null }, { id: 'eq.' + sessao.id });
  return { ok: true };
}

/* ---------------- receber (o candidato respondeu) ---------------- */
// Qual conversa da Triagem deve receber a mensagem deste telefone?
// 1º quem está com a conversa aberta; depois a conversa mais recente que
// já terminou (agendada, em revisão…) nos últimos 45 dias. Conversa que
// nunca chegou a sair (erro) ou que está na fila não recebe nada.
async function sessaoDoTelefone(candidatos) {
  let melhor = null;
  for (const c of candidatos) {
    const sessoes = (await db.select('prequal_sessions', { candidate_id: 'eq.' + c.id, select: '*', order: 'started_at.desc', limit: 8 })).filter(function (s) { return s.origem === 'triagem'; });
    for (const s of sessoes) {
      const quando = new Date(s.last_message_at || s.started_at || 0).getTime();
      // por quanto tempo uma conversa JÁ ENCERRADA ainda "atende" esse telefone:
      // sem resposta 30 dias (ele pode voltar), agendada/em revisão 21 dias, o resto 3 dias
      const dias = s.status === 'sem_resposta' ? 30 : (s.fase === 'agendada' || s.fase === 'revisao' ? 21 : 3);
      const peso = s.status === 'em_andamento' ? 3 : (['na_fila', 'erro'].indexOf(s.status) < 0 && Date.now() - quando < dias * 86400000 ? 1 : 0);
      if (peso && (!melhor || peso > melhor.peso || (peso === melhor.peso && quando > melhor.quando))) melhor = { peso: peso, quando: quando, sessao: s, candidato: c };
    }
  }
  return melhor;
}
async function ultimaMensagem(sessaoId) {
  return (await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: 'id,role,text', order: 'created_at.desc,id.desc', limit: 1 }))[0] || null;
}
// O que o candidato escreveu desde a nossa última fala (ele pode mandar em 2, 3 mensagens).
async function ultimasDoCandidato(sessaoId) {
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: 'id,role,text', order: 'created_at.desc,id.desc', limit: 12 });
  const juntas = [];
  for (const m of msgs) { if (m.role !== 'candidato') break; juntas.unshift(m.text); }
  return juntas.join('\n');
}
async function receber(sessao, candidato, texto) {
  await registra(sessao.id, 'candidato', texto);
  await db.update('prequal_sessions', { last_message_at: agora(), aguardando_desde: null }, { id: 'eq.' + sessao.id });
  if (sessao.modo === 'manual') return { ok: true, manual: true };          // humano no comando: a IA não fala
  return await processa(sessao, candidato, texto);
}
// Pega a vez de responder. Só UM processo responde por vez: quem chega
// enquanto a IA está pensando deixa a mensagem guardada e vai embora — a
// IA lê tudo junto antes de falar. (troca atômica: o banco decide quem ganhou)
async function pegaAVez(sessaoId) {
  const ate = new Date(Date.now() + 90000).toISOString();
  if (await db.update('prequal_sessions', { travada_ate: ate }, { id: 'eq.' + sessaoId, travada_ate: 'is.null' })) return true;
  const viva = await db.selectOne('prequal_sessions', { id: 'eq.' + sessaoId, select: 'travada_ate' });
  if (!viva) return false;
  if (!viva.travada_ate) return pegaAVez(sessaoId);                          // soltaram agorinha: tenta de novo
  if (new Date(viva.travada_ate).getTime() > Date.now()) return false;      // tem gente respondendo
  // a trava venceu (o processo anterior morreu no meio): toma para si
  return !!(await db.update('prequal_sessions', { travada_ate: ate }, { id: 'eq.' + sessaoId, travada_ate: 'eq.' + viva.travada_ate }));
}
async function processa(sessao, candidato, texto) {
  if (!(await pegaAVez(sessao.id))) return { ok: true, aguardou: true };
  try {
    const cfgA = await aurea.config();
    let r = { ok: true };
    for (let volta = 0; volta < 3; volta++) {
      const s = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: '*' });
      if (!s || s.modo === 'manual') return { ok: true, manual: true };
      const lida = await ultimaMensagem(s.id);
      if (volta > 0) texto = await ultimasDoCandidato(s.id) || texto;
      // chegou mais mensagem enquanto a IA pensava? então a resposta ainda não vale: lê de novo
      const chegouMais = volta >= 2 ? async function () { return false; } : async function () { const u2 = await ultimaMensagem(s.id); return !!u2 && !!lida && u2.id !== lida.id && u2.role === 'candidato'; };
      if (s.status === 'sem_resposta') { await db.update('prequal_sessions', { status: 'em_andamento', finished_at: null }, { id: 'eq.' + s.id }); s.status = 'em_andamento'; await anota(candidato, 'Candidato voltou a responder a pré-qualificação'); }
      if (s.status === 'em_andamento' && s.fase === 'perguntas') r = await turnoDePerguntas(s, candidato, cfgA, chegouMais);
      else if (s.status === 'em_andamento' && s.fase === 'agendamento') r = await turnoDeAgenda(s, candidato, cfgA, texto);
      else r = await depoisDeEncerrada(s, candidato, cfgA, texto);
      if (r && r.refazer) continue;
      // a pessoa escreveu de novo enquanto a resposta era digitada? responde também
      const fim = await ultimaMensagem(s.id);
      if (!(volta < 2 && fim && lida && fim.role === 'candidato' && fim.id !== lida.id)) return r;
    }
    return r;
  } finally {
    await db.update('prequal_sessions', { travada_ate: null }, { id: 'eq.' + sessao.id });
  }
}
// Mídia sem texto (áudio, foto, figurinha) no meio da conversa: a IA só lê
// texto. Avisa uma vez por hora, com educação, em vez de ficar muda.
async function receberSemTexto(sessao, candidato, tipo) {
  const nomes = { audio: 'áudio', imagem: 'imagem', figurinha: 'figurinha', documento: 'arquivo', video: 'vídeo' };
  await registra(sessao.id, 'candidato', '[' + (nomes[tipo] || 'mensagem sem texto') + ']');
  await db.update('prequal_sessions', { last_message_at: agora() }, { id: 'eq.' + sessao.id });
  if (sessao.modo === 'manual' || sessao.status !== 'em_andamento') return { ok: true, calada: true };
  const ctx = sessao.contexto || {};
  if (ctx.avisou_midia_em && Date.now() - new Date(ctx.avisou_midia_em).getTime() < 3600000) return { ok: true, calada: true };
  ctx.avisou_midia_em = agora();
  await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
  await fala(sessao, candidato, 'Por aqui eu só consigo ler mensagem de texto 😊 Pode me escrever?', await aurea.config(), { pausa: 0 });
  return { ok: true, avisou: true };
}
async function historico(sessaoId) {
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, order: 'created_at.asc,id.asc', select: 'role,text', limit: 80 });
  const saida = [];
  msgs.forEach(function (m) {
    const papel = m.role === 'candidato' ? 'user' : 'assistant', ult = saida[saida.length - 1];
    if (ult && ult.role === papel) ult.content += '\n' + m.text; else saida.push({ role: papel, content: m.text });
  });
  if (!saida.length || saida[0].role !== 'user') saida.unshift({ role: 'user', content: '(início da conversa)' });
  if (saida[saida.length - 1].role !== 'user') saida.push({ role: 'user', content: '(sem mensagem nova)' });
  return saida;
}
async function turnoDePerguntas(sessao, candidato, cfgA, chegouMais) {
  const ctx = sessao.contexto || {}, total = (ctx.perguntas || []).length;
  let saida;
  try {
    saida = await aurea.chamarIA({ modelo: cfgA.modelo, system: promptDaConversa(cfgA, sessao, candidato), messages: await historico(sessao.id), tool: FERRAMENTA_CONVERSA, max_tokens: 800 });
  } catch (e) {
    await db.update('prequal_sessions', { error: 'IA: ' + e.message }, { id: 'eq.' + sessao.id });
    return { ok: false, erro: e.message };
  }
  if (chegouMais && await chegouMais()) return { refazer: true };          // nada foi gravado nem enviado
  if (/^IA/.test(sessao.error || '')) { await db.update('prequal_sessions', { error: null }, { id: 'eq.' + sessao.id }); sessao.error = null; }
  ctx.respostas = ctx.respostas || {};
  (Array.isArray(saida.respostas) ? saida.respostas : []).forEach(function (r) {
    const n = Number(r.numero);
    if (n >= 1 && n <= total && r.resposta) ctx.respostas[n] = { resposta: limpa(r.resposta, 900), em: agora() };
  });
  ctx.turnos = (Number(ctx.turnos) || 0) + 1;
  const pendentes = (ctx.perguntas || []).filter(function (q, i) { return !ctx.respostas[i + 1]; });
  const obrigatoriasPendentes = pendentes.filter(function (q) { return q.obrigatoria; });
  const motivo = saida.concluir ? (saida.motivo || 'concluida') : null;
  const desistiu = motivo === 'desistencia' || motivo === 'sem_interesse';
  // limite da conversa: é pré-qualificação, não a entrevista
  const estourou = ctx.turnos >= total * 2 + 4;
  const acabou = desistiu || !pendentes.length || estourou || (saida.concluir && !obrigatoriasPendentes.length);
  const answers = (ctx.perguntas || []).map(function (q, i) { return ctx.respostas[i + 1] ? { question: q.pergunta, answer: ctx.respostas[i + 1].resposta, at: ctx.respostas[i + 1].em } : null; }).filter(Boolean);
  await db.update('prequal_sessions', { contexto: ctx, answers: answers, current_index: answers.length }, { id: 'eq.' + sessao.id });
  sessao.contexto = ctx; sessao.answers = answers;

  if (desistiu) {
    await fala(sessao, candidato, aurea_semIA(saida.mensagem) || 'Tudo bem! Obrigada pelo seu tempo. 😊', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: motivo === 'sem_interesse' ? 'sem_interesse' : 'desistiu', fase: 'fim', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Pré-qualificação encerrada pelo candidato (' + (motivo === 'sem_interesse' ? 'sem interesse' : 'desistiu') + ')');
    await promoveFila(sessao.fone);
    return { ok: true, encerrou: motivo };
  }
  if (!acabou) {
    // a IA devolveu a fala vazia? segue com a próxima pergunta do roteiro, do jeito que foi escrita
    const proxima = obrigatoriasPendentes[0] || pendentes[0];
    await fala(sessao, candidato, aurea_semIA(saida.mensagem) || (proxima ? proxima.pergunta : 'Pode me contar um pouco mais?'), cfgA);
    return { ok: true };
  }
  return await avaliar(sessao, candidato, cfgA);
}
// tira travessão e floreio de IA (a mesma regra da personalidade)
function aurea_semIA(txt) { return String(txt || '').replace(/\s*[—–]\s*/g, ', ').replace(/[ \t]+\n/g, '\n').trim(); }

/* ---------------- a nota (explicada) ---------------- */
async function avaliar(sessao, candidato, cfgA) {
  const ctx = sessao.contexto || {}, resp = ctx.respostas || {};
  const itens = (ctx.perguntas || []).map(function (q, i) {
    return (i + 1) + '. ' + q.pergunta + (q.criterio ? '\n   O que avaliar: ' + q.criterio : '') + '\n   Resposta: ' + (resp[i + 1] ? resp[i + 1].resposta : '(não respondeu)');
  }).join('\n\n');
  let r = null, falha = '';
  try {
    r = await aurea.chamarIA({ modelo: cfgA.modelo, tool: FERRAMENTA_AVALIACAO, max_tokens: 1400,
      system: 'Você avalia uma pré-qualificação de recrutamento da Start Digital para o recrutador humano. Dê uma nota de 0 a 10 para CADA critério, olhando só o que o candidato respondeu sobre requisitos profissionais da vaga. ' +
        'Não deduza competência só porque um cargo aparece no currículo: vale o que ele explicou. Não invente nada. Se não respondeu, a nota é 0. ' +
        'É PROIBIDO usar na nota, ou citar no resumo, ' + PROTEGIDAS + ' — mesmo que ele tenha contado. Ignore essas informações por completo. ' +
        'Seja direto e justo: a decisão final é de uma pessoa.' + (ctx.instrucoes ? '\n\nInstruções do recrutador para esta vaga:\n' + ctx.instrucoes : ''),
      messages: [{ role: 'user', content: 'Vaga: ' + ctx.vaga_titulo + '\n\nPERGUNTAS, CRITÉRIOS E RESPOSTAS:\n' + itens + (ctx.curriculo ? '\n\nCurrículo (só contexto):\n' + ctx.curriculo : '') }] });
  } catch (e) { falha = e.message; }

  // A NOTA FINAL é conta nossa: média das notas pelos pesos de cada pergunta.
  const criterios = (ctx.perguntas || []).map(function (q, i) {
    const n = i + 1, dado = r && Array.isArray(r.criterios) ? r.criterios.filter(function (c) { return Number(c.numero) === n; })[0] : null;
    const respondeu = !!resp[n];
    let nota = dado ? Math.max(0, Math.min(10, Number(dado.nota) || 0)) : 0;
    if (!respondeu) nota = 0;
    return { numero: n, pergunta: q.pergunta, criterio: q.criterio, peso: q.peso, obrigatoria: q.obrigatoria, resposta: respondeu ? resp[n].resposta : '',
      nota: um(nota), observacao: respondeu ? limpa(dado && dado.observacao, 400) : 'Não respondeu.', conta: respondeu || q.obrigatoria };
  });
  const validos = criterios.filter(function (c) { return c.conta; });
  const somaPesos = validos.reduce(function (s, c) { return s + c.peso; }, 0);
  const notaFinal = falha || !somaPesos ? null : um(validos.reduce(function (s, c) { return s + c.nota * c.peso; }, 0) / somaPesos);
  const corte = Number(ctx.nota_minima == null ? 7 : ctx.nota_minima);
  const recomendado = notaFinal !== null && notaFinal >= corte;
  const avaliacao = { criterios: criterios, nota_minima: corte, resumo: r ? limpa(r.resumo, 1200) : '', pontos_fortes: r && Array.isArray(r.pontos_fortes) ? r.pontos_fortes.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [],
    pontos_aprofundar: r && Array.isArray(r.pontos_aprofundar) ? r.pontos_aprofundar.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [], em: agora(), falha: falha || undefined };
  await db.update('prequal_sessions', { score: notaFinal, resultado: recomendado ? 'recomendado' : 'revisao', recommendation: recomendado ? 'avancar' : 'talvez',
    summary: avaliacao.resumo, avaliacao: avaliacao, error: falha ? 'IA (avaliação): ' + falha : null }, { id: 'eq.' + sessao.id });
  sessao.score = notaFinal; sessao.avaliacao = avaliacao;
  await db.update('candidates', { updated_at: agora() }, { id: 'eq.' + candidato.id });

  if (!recomendado) {
    // ABAIXO DO CORTE: ninguém é reprovado sozinho. Vai para a revisão de uma pessoa.
    await fala(sessao, candidato, 'Obrigada pelas respostas, ' + (u.firstName(candidato.name) || '') + '! 😊\n\nVou passar suas informações para o time e a gente te dá um retorno por aqui.', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, falha ? 'Pré-qualificação concluída, mas a nota não pôde ser calculada — revisão do recrutador' : 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 (corte ' + String(corte).replace('.', ',') + ') — revisão do recrutador');
    await promoveFila(sessao.fone);
    return { ok: true, nota: notaFinal, resultado: 'revisao' };
  }
  await anota(candidato, 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 — recomendado para entrevista');
  return await oferecerHorarios(sessao, candidato, cfgA, 'aprovado');
}

/* ---------------- agendamento pela conversa ---------------- */
async function oferecerHorarios(sessao, candidato, cfgA, motivo) {
  const cfg = await config(), ctx = sessao.contexto || {};
  const opcoes = escolheOpcoes(await horariosLivres(cfg), cfg.opcoes, motivo === 'ocupado' ? [] : ctx.oferecidos);
  const nome = u.firstName(candidato.name) || '';
  // "não insistir": depois de 3 rodadas de horários sem acerto, uma pessoa assume
  if (!opcoes.length || (motivo !== 'ocupado' && (Number(ctx.rodadas) || 0) >= 3)) {
    // sem horário livre (ou já tentamos três vezes): uma pessoa combina
    await fala(sessao, candidato, (motivo === 'aprovado' ? nome + ', obrigada pelas respostas 😊\n\nSeu perfil faz sentido para avançarmos para a próxima etapa.\n\n' : '') +
      'Vou pedir para o nosso time combinar o melhor horário da conversa com você por aqui, tudo bem?', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Recomendado para entrevista, mas sem horário livre na agenda — o recrutador precisa combinar');
    await promoveFila(sessao.fone);
    return { ok: true, resultado: 'recomendado', sem_horario: true };
  }
  ctx.opcoes = opcoes; ctx.oferecidos = (ctx.oferecidos || []).concat(opcoes); ctx.rodadas = (Number(ctx.rodadas) || 0) + (motivo === 'ocupado' ? 0 : 1);
  const abre = motivo === 'aprovado' ? nome + ', obrigada pelas respostas 😊\n\nSeu perfil faz sentido para avançarmos para a próxima etapa.\n\nQuero agendar uma conversa com nosso time. Tenho estes horários disponíveis:'
    : (motivo === 'ocupado' ? 'Esse horário acabou de ser preenchido 😕\n\nTenho estes outros:' : (motivo === 'remarcar' ? 'Sem problema! Tenho estes horários:' : 'Claro! Tenho também estes horários:'));
  await db.update('prequal_sessions', { contexto: ctx, status: 'em_andamento', fase: 'agendamento', finished_at: null }, { id: 'eq.' + sessao.id });
  await fala(sessao, candidato, abre + '\n\n' + textoDasOpcoes(opcoes) + '\n\nQual funciona melhor para você?', cfgA);
  await anota(candidato, 'Entrevista oferecida: ' + opcoes.map(function (h) { return rotuloDoHorario(h); }).join(' · '));
  return { ok: true, resultado: 'recomendado', ofereceu: opcoes };
}
async function interpreta(cfgA, texto, opcoes, situacao) {
  try {
    return await aurea.chamarIA({ modelo: cfgA.modelo, tool: FERRAMENTA_AGENDA, max_tokens: 300,
      system: (cfgA.personalidade || '') + '\n\nVocê está combinando o horário de uma entrevista com um candidato pelo WhatsApp. ' + situacao +
        (opcoes.length ? '\n\nHORÁRIOS OFERECIDOS:\n' + opcoes.map(function (h, i) { return (i + 1) + '. ' + rotuloDoHorario(h, true); }).join('\n') : '') +
        '\n\nDiga o que ele quer. Só marque "opcao" se a resposta apontar claramente para UM dos horários listados. Não invente horário que não está na lista.',
      messages: [{ role: 'user', content: texto }] });
  } catch (e) { return null; }
}
async function turnoDeAgenda(sessao, candidato, cfgA, texto) {
  const ctx = sessao.contexto || {}, opcoes = ctx.opcoes || [];
  let indice = escolhaSimples(texto, opcoes), ia = null;
  if (indice < 0) {
    ia = await interpreta(cfgA, texto, opcoes, 'Você acabou de mostrar os horários abaixo e perguntou qual funciona melhor.');
    if (ia && ia.opcao && opcoes[Number(ia.opcao) - 1]) indice = Number(ia.opcao) - 1;
  }
  if (indice >= 0) return await marcar(sessao, candidato, cfgA, opcoes[indice]);
  if (ia && ia.intencao === 'cancelar') {
    await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Avisei o time por aqui. Obrigada!', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Candidato preferiu não agendar a entrevista agora — revisão do recrutador');
    await promoveFila(sessao.fone);
    return { ok: true, cancelou: true };
  }
  if (!ia || ia.quer_outros || ia.intencao === 'outros_horarios' || ia.intencao === 'remarcar') return await oferecerHorarios(sessao, candidato, cfgA, 'outros');
  // dúvida: responde curto e lembra as opções
  await fala(sessao, candidato, (aurea_semIA(ia.mensagem) || 'Entendi!') + '\n\nOs horários são:\n' + textoDasOpcoes(opcoes) + '\n\nQual fica melhor?', cfgA);
  return { ok: true, duvida: true };
}
async function marcar(sessao, candidato, cfgA, inicio) {
  const cfg = await config();
  // confere de novo na hora H: o horário ainda está livre?
  const livre = (await horariosLivres(Object.assign({}, cfg, { antecedencia_horas: 0 }))).indexOf(new Date(inicio).toISOString()) >= 0;
  let evento = null;
  if (livre) {
    try {
      evento = await db.insert('vg_entrevistas', { candidate_id: candidato.id, job_id: sessao.job_id, session_id: sessao.id, inicio: new Date(inicio).toISOString(), duracao_min: cfg.duracao,
        status: 'agendada', nota: sessao.score, origem: 'ia', criado_por: cfgA.nome || 'Áurea', responsavel_nome: sessao.iniciada_por || null });
    } catch (e) { if (!ehDuplicado(e)) throw e; }      // o banco recusou: alguém pegou primeiro
  }
  if (!evento) return await oferecerHorarios(sessao, candidato, cfgA, 'ocupado');
  const p = partesSP(inicio), hora = p.hm.slice(3) === '00' ? Number(p.hm.slice(0, 2)) + 'h' : Number(p.hm.slice(0, 2)) + 'h' + p.hm.slice(3);
  const ctx = sessao.contexto || {};
  await fala(sessao, candidato, 'Perfeito, ' + (u.firstName(candidato.name) || '') + '! 😊\n\nSua entrevista ficou agendada para:\n\n📅 ' + DIAS[p.dia] + (p.dia >= 1 && p.dia <= 5 ? '-feira' : '') + ', ' + p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7) +
    '\n🕒 ' + hora + '\n\nVaga: ' + ctx.vaga_titulo + (cfg.local ? '\n📍 ' + cfg.local : '') + '\n\nQualquer imprevisto, pode falar comigo por aqui.', cfgA, { semEspera: true });
  await db.update('prequal_sessions', { status: 'concluida', fase: 'agendada', finished_at: agora() }, { id: 'eq.' + sessao.id });
  // o funil anda sozinho: Triagem → Entrevista (a etapa que já existia)
  const etapa = await db.selectOne('stages', { key: 'eq.entrevista', select: 'key' });
  if (etapa && candidato.stage_key === 'triagem') {
    await db.update('candidates', { stage_key: 'entrevista', updated_at: agora() }, { id: 'eq.' + candidato.id });
    await db.insert('stage_history', { candidate_id: candidato.id, from_stage: 'triagem', to_stage: 'entrevista', note: 'Entrevista agendada pela ' + (cfgA.nome || 'Áurea') + ' para ' + rotuloDoHorario(inicio, true) });
  } else await anota(candidato, 'Entrevista agendada para ' + rotuloDoHorario(inicio, true));
  await promoveFila(sessao.fone);
  return { ok: true, agendou: evento.inicio, entrevista_id: evento.id };
}
// A conversa já terminou (agendada, em revisão, sem interesse…) e a pessoa escreveu.
async function depoisDeEncerrada(sessao, candidato, cfgA, texto) {
  const ativa = sessao.fase === 'agendada' ? (await db.select('vg_entrevistas', { session_id: 'eq.' + sessao.id, select: '*', order: 'inicio.desc' })).filter(function (e) { return e.status === 'agendada' && new Date(e.inicio).getTime() > Date.now(); })[0] : null;
  if (ativa) {
    const ia = await interpreta(cfgA, texto, [], 'A entrevista dele JÁ está agendada para ' + rotuloDoHorario(ativa.inicio, true) + '. Ele pode querer remarcar, cancelar, confirmar ou tirar uma dúvida.');
    if (ia && (ia.intencao === 'remarcar' || ia.intencao === 'outros_horarios')) {
      await db.update('vg_entrevistas', { status: 'remarcada', updated_at: agora() }, { id: 'eq.' + ativa.id });
      await anota(candidato, 'Candidato pediu para remarcar a entrevista de ' + rotuloDoHorario(ativa.inicio, true));
      const ctx = sessao.contexto || {}; ctx.rodadas = 0; ctx.oferecidos = [new Date(ativa.inicio).toISOString()];
      await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id }); sessao.contexto = ctx;
      return await oferecerHorarios(sessao, candidato, cfgA, 'remarcar');
    }
    if (ia && ia.intencao === 'cancelar') {
      await db.update('vg_entrevistas', { status: 'cancelada', updated_at: agora() }, { id: 'eq.' + ativa.id });
      await db.update('prequal_sessions', { fase: 'revisao' }, { id: 'eq.' + sessao.id });
      await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Cancelei por aqui e avisei o time. Obrigada por avisar!', cfgA, { semEspera: true });
      await anota(candidato, 'Candidato cancelou a entrevista de ' + rotuloDoHorario(ativa.inicio, true) + ' — revisão do recrutador');
      return { ok: true, cancelou: true };
    }
    await fala(sessao, candidato, (ia && aurea_semIA(ia.mensagem)) || 'Combinado! Sua entrevista segue marcada para ' + rotuloDoHorario(ativa.inicio, true) + '. 😊', cfgA, { semEspera: true });
    return { ok: true, confirmou: true };
  }
  // sem entrevista futura: não reabre nada sozinha. Avisa uma vez e deixa para o time.
  const ctx = sessao.contexto || {};
  if (!ctx.avisou_em || Date.now() - new Date(ctx.avisou_em).getTime() > 12 * 3600000) {
    ctx.avisou_em = agora();
    await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
    await fala(sessao, candidato, 'Recebi sua mensagem 😊 Vou passar para o time e alguém te responde por aqui.', cfgA, { semEspera: true });
  }
  await db.update('prequal_sessions', { error: 'O candidato escreveu depois do fim da conversa — vale olhar.' }, { id: 'eq.' + sessao.id });
  return { ok: true, repassou: true };
}

/* ---------------- fila por telefone e "sem resposta" ---------------- */
// A mesma pessoa em duas vagas: uma conversa por vez no mesmo WhatsApp.
async function promoveFila(fone) {
  if (!fone) return;
  const todas = await db.select('prequal_sessions', { fone: 'eq.' + fone, select: '*', order: 'started_at.asc' });
  if (todas.some(function (s) { return s.origem === 'triagem' && s.status === 'em_andamento'; })) return;
  const proxima = todas.filter(function (s) { return s.origem === 'triagem' && s.status === 'na_fila'; })[0];
  if (!proxima) return;
  const candidato = await db.selectOne('candidates', { id: 'eq.' + proxima.candidate_id, select: '*' });
  if (!candidato) return;
  await db.update('prequal_sessions', { status: 'em_andamento', last_message_at: agora() }, { id: 'eq.' + proxima.id });
  await abre(Object.assign({}, proxima, { status: 'em_andamento' }), candidato, await aurea.config());
}
// Roda de tempos em tempos (quando alguém está com o painel aberto e a
// cada mensagem que chega): um lembrete, e depois "Sem resposta". Nunca insiste.
let ULTIMO_TIQUE = 0;
async function tique(forca) {
  if (!forca && Date.now() - ULTIMO_TIQUE < 45000) return { pulou: true };
  ULTIMO_TIQUE = Date.now();
  const cfg = await config(), cfgA = await aurea.config();
  const abertas = (await db.select('prequal_sessions', { status: 'eq.em_andamento', select: '*' })).filter(function (s) { return s.origem === 'triagem' && s.modo !== 'manual' && s.aguardando_desde; });
  let lembretes = 0, encerradas = 0;
  for (const s of abertas) {
    const parado = Date.now() - new Date(s.aguardando_desde).getTime();
    const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
    if (!candidato) continue;
    if ((Number(s.followups) || 0) < cfg.followups) {
      if (parado < cfg.followup_horas * 3600000 || !horaDeFalar(cfg)) continue;
      const lembrete = s.fase === 'agendamento' ? 'Oi, ' + (u.firstName(candidato.name) || '') + '! Conseguiu ver os horários que te mandei? 😊 É só me dizer qual fica melhor.'
        : 'Oi, ' + (u.firstName(candidato.name) || '') + '! Conseguiu ver minha mensagem? 😊 Quando puder, é só responder por aqui.';
      // só manda quem conseguir "carimbar" o lembrete no banco — dois painéis abertos não mandam dois
      const meu = await db.update('prequal_sessions', { followups: (Number(s.followups) || 0) + 1 }, { id: 'eq.' + s.id, followups: 'eq.' + (Number(s.followups) || 0), status: 'eq.em_andamento' });
      if (!meu) continue;
      await fala(s, candidato, lembrete, cfgA, { pausa: 0 });
      lembretes++;
    } else if (parado >= cfg.sem_resposta_horas * 3600000) {
      const meu = await db.update('prequal_sessions', { status: 'sem_resposta', finished_at: agora(), aguardando_desde: null }, { id: 'eq.' + s.id, status: 'eq.em_andamento' });
      if (!meu) continue;
      await anota(candidato, 'Pré-qualificação sem resposta do candidato (depois de ' + cfg.followups + ' lembrete' + (cfg.followups === 1 ? '' : 's') + ')');
      await promoveFila(s.fone);
      encerradas++;
    }
  }
  return { lembretes: lembretes, sem_resposta: encerradas };
}

/* ---------------- humano assume / devolve ---------------- */
async function assumir(sessaoId, autor, devolver) {
  const s = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(sessaoId, 60), select: '*' });
  if (!s || s.origem !== 'triagem') return { erro: 'Conversa não encontrada.', status: 404 };
  const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
  if (devolver) {
    await db.update('prequal_sessions', { modo: 'ia', assumida_por: null, assumida_em: null }, { id: 'eq.' + s.id });
    await anota(candidato, 'Atendimento devolvido para a IA por ' + autor);
    return { modo: 'ia' };
  }
  await db.update('prequal_sessions', { modo: 'manual', assumida_por: autor, assumida_em: agora(), aguardando_desde: null, error: /^WhatsApp/.test(s.error || '') ? s.error : null }, { id: 'eq.' + s.id });
  await anota(candidato, 'Atendimento assumido manualmente por ' + autor + ' — IA pausada');
  return { modo: 'manual' };
}
async function enviarManual(sessaoId, texto, autor) {
  const s = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(sessaoId, 60), select: '*' });
  if (!s || s.origem !== 'triagem') return { erro: 'Conversa não encontrada.', status: 404 };
  if (s.modo !== 'manual') return { erro: 'Assuma a conversa antes de escrever: a IA ainda está atendendo.' };
  texto = String(texto == null ? '' : texto).trim().slice(0, 1500);
  if (!texto) return { erro: 'Escreva a mensagem.' };
  const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
  const r = await fala(s, candidato, texto, await aurea.config(), { pausa: 0, quem: 'humano', semEspera: true });
  return r.ok ? { ok: true } : { erro: 'O WhatsApp não enviou: ' + r.erro, status: 502 };
}
// Encerrar na mão uma conversa que ainda está aberta (ex.: o recrutador
// assumiu, resolveu por telefone e não precisa mais da IA).
async function encerrar(sessaoId, autor) {
  const s = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(sessaoId, 60), select: '*' });
  if (!s || s.origem !== 'triagem') return { erro: 'Conversa não encontrada.', status: 404 };
  if (ABERTAS.indexOf(s.status) < 0 && s.status !== 'erro') return { erro: 'Essa conversa já está encerrada.' };
  const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
  await db.update('prequal_sessions', { status: 'concluida', fase: s.resultado ? 'revisao' : 'fim', finished_at: agora(), aguardando_desde: null, error: null }, { id: 'eq.' + s.id });
  if (candidato) await anota(candidato, 'Pré-qualificação encerrada manualmente por ' + autor);
  await promoveFila(s.fone);
  return { ok: true };
}
// O recrutador decide o que fazer com quem ficou em revisão.
async function revisar(sessaoId, decisao, autor) {
  const s = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(sessaoId, 60), select: '*' });
  if (!s || s.origem !== 'triagem') return { erro: 'Conversa não encontrada.', status: 404 };
  if (s.fase !== 'revisao') return { erro: 'Essa conversa não está em revisão.' };
  const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
  if (decisao === 'agendar') {
    const outra = (await outrasNoMesmoFone(candidato, s.id)).length > 0;
    if (outra) return { erro: 'Essa pessoa está em outra conversa agora. Tente de novo quando ela terminar.' };
    await anota(candidato, 'Revisão do recrutador (' + autor + '): convidar para entrevista');
    const ctx = s.contexto || {}; ctx.rodadas = 0;
    await db.update('prequal_sessions', { contexto: ctx, resultado: 'recomendado' }, { id: 'eq.' + s.id }); s.contexto = ctx;
    return await oferecerHorarios(s, candidato, await aurea.config(), 'aprovado');
  }
  await db.update('prequal_sessions', { fase: 'fim', error: null }, { id: 'eq.' + s.id });
  await anota(candidato, 'Revisão do recrutador (' + autor + '): conversa encerrada, sem convite');
  return { ok: true };
}

/* ---------------- leitura para as telas ---------------- */
function situacao(s, entrevista) {
  if (s.status === 'erro') return ['erro', 'Falha no envio'];
  if (s.status === 'na_fila') return ['fila', 'Na fila'];
  if (s.status === 'sem_resposta') return ['sem_resposta', 'Sem resposta'];
  if (s.status === 'desistiu' || s.status === 'sem_interesse') return ['desistiu', s.status === 'sem_interesse' ? 'Sem interesse' : 'Desistiu'];
  if (s.fase === 'agendada') return entrevista && entrevista.status === 'agendada' ? ['agendada', 'Entrevista agendada'] : ['pre_qualificado', 'Pré-qualificado'];
  if (s.fase === 'revisao') return ['revisao', 'Revisão do recrutador'];
  if (s.fase === 'agendamento') return ['agendando', 'Escolhendo horário'];
  if (s.fase === 'fim') return ['fim', 'Encerrada'];
  return ['andamento', 'Pré-qualificação em andamento'];
}
async function painel(params) {
  // as mais novas primeiro (e com teto): o banco devolve no máximo 1000 linhas por pedido,
  // e são justamente as conversas recentes que a tela precisa mostrar
  const sessoes = (await db.select('prequal_sessions', { origem: 'eq.triagem', select: 'id,candidate_id,job_id,status,fase,modo,score,resultado,last_message_at,started_at,error', order: 'started_at.desc', limit: 1000 }));
  const eventos = await db.select('vg_entrevistas', { select: 'id,session_id,candidate_id,inicio,status', order: 'inicio.desc', limit: 1000 });
  const mapa = {};
  sessoes.forEach(function (s) {                                     // a mais recente de cada candidato vence
    if (mapa[s.candidate_id]) return;
    const ev = eventos.filter(function (e) { return e.session_id === s.id && e.status === 'agendada'; })[0] || null, st = situacao(s, ev);
    mapa[s.candidate_id] = { id: s.id, situacao: st[0], rotulo: st[1], modo: s.modo || 'ia', nota: s.score == null ? null : Number(s.score), resultado: s.resultado || null,
      entrevista: ev ? ev.inicio : null, atencao: !!s.error };
  });
  eventos.forEach(function (e) {
    if (e.status !== 'agendada' || new Date(e.inicio).getTime() < Date.now() - 86400000) return;
    if (!mapa[e.candidate_id]) mapa[e.candidate_id] = { id: null, situacao: 'agendada', rotulo: 'Entrevista agendada', modo: 'manual', nota: null, resultado: null, entrevista: e.inicio, atencao: false };
    else if (!mapa[e.candidate_id].entrevista) mapa[e.candidate_id].entrevista = e.inicio;
  });
  const lista = Object.keys(mapa).map(function (k) { return mapa[k]; }), conta = function (x) { return lista.filter(function (m) { return m.situacao === x; }).length; };
  const indicadores = { iniciadas: lista.length, andamento: conta('andamento') + conta('agendando') + conta('fila'), pre_qualificados: lista.filter(function (m) { return m.resultado === 'recomendado'; }).length,
    agendadas: conta('agendada'), revisao: conta('revisao'), sem_resposta: conta('sem_resposta') };
  const selo = require('crypto').createHash('sha256').update(JSON.stringify([mapa, indicadores])).digest('hex').slice(0, 16);
  if (params && params.selo === selo) return { igual: true, selo: selo };
  return { mapa: mapa, indicadores: indicadores, selo: selo };
}
async function detalhe(params) {
  let s = null;
  if (params.id) s = await db.selectOne('prequal_sessions', { id: 'eq.' + limpa(params.id, 60), select: '*' });
  else if (params.candidate_id) s = (await db.select('prequal_sessions', { candidate_id: 'eq.' + limpa(params.candidate_id, 60), select: '*', order: 'started_at.desc' })).filter(function (x) { return x.origem === 'triagem'; })[0] || null;
  if (!s || s.origem !== 'triagem') return { sessao: null, mensagens: [] };
  const [msgs, evs, candidato] = await Promise.all([db.select('prequal_messages', { session_id: 'eq.' + s.id, select: 'id,role,text,created_at', order: 'created_at.asc', limit: 400 }),
    db.select('vg_entrevistas', { session_id: 'eq.' + s.id, select: '*', order: 'inicio.desc' }), db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: 'id,name,phone,role_applied,stage_key' })]);
  const ev = evs.filter(function (e) { return e.status === 'agendada'; })[0] || null, st = situacao(s, ev), ctx = s.contexto || {};
  return { sessao: { id: s.id, candidato: candidato, vaga: ctx.vaga_titulo || (candidato && candidato.role_applied) || '', situacao: st[0], rotulo: st[1], modo: s.modo || 'ia', assumida_por: s.assumida_por || null,
    nota: s.score == null ? null : Number(s.score), nota_minima: Number(ctx.nota_minima == null ? 7 : ctx.nota_minima), resultado: s.resultado || null, avaliacao: s.avaliacao || null,
    respondidas: Object.keys(ctx.respostas || {}).length, perguntas: (ctx.perguntas || []).length, iniciada_por: s.iniciada_por || '', iniciada_em: s.started_at, erro: s.error || null,
    entrevista: ev ? { id: ev.id, inicio: ev.inicio, rotulo: rotuloDoHorario(ev.inicio, true), status: ev.status } : null, pode_revisar: s.fase === 'revisao', pode_reenviar: s.status === 'erro' || (!!s.error && /^WhatsApp/.test(s.error)) },
    mensagens: msgs.map(function (m) { return { id: m.id, quem: m.role, texto: m.text, em: m.created_at }; }) };
}

/* ---------------- as portas (chamadas pelo api/admin.js) ---------------- */
const CONFIGURAR = ['pq_vaga_salvar', 'pq_config_salvar', 'pq_whats_salvar', 'pq_whats_conectar'];
async function rota(action, c) {
  const u2 = c.u, res = c.res, params = c.params || {}, autor = c.autor || 'senha mestra';
  const corpo = async function () { return (await u2.readBody(c.req)) || {}; };
  const diz = function (r) { if (r && r.erro) return u2.fail(res, r.status || 400, r.erro); return u2.ok(res, r || {}); };
  // Quem OPERA (iniciar, assumir, agendar) é o RH. Quem CONFIGURA (perguntas, nota de corte, agenda, número) é o Dono.
  if (CONFIGURAR.indexOf(action) >= 0 && c.papel !== 'dono') return u2.fail(res, 403, 'Só o Dono (administrador) pode mudar a configuração da pré-qualificação.');
  if (action === 'pq_painel') { try { await tique(params.conferir === '1'); } catch (e) { /* o lembrete nunca derruba a tela */ } return diz(await painel(params)); }
  if (action === 'pq_sessao') return diz(await detalhe(params));
  if (action === 'pq_iniciar') return diz(await iniciar((await corpo()).candidate_id, autor));
  if (action === 'pq_reenviar') return diz(await tentarDeNovo((await corpo()).id));
  if (action === 'pq_assumir') { const b = await corpo(); return diz(await assumir(b.id, autor, b.devolver === true)); }
  if (action === 'pq_enviar') { const b = await corpo(); return diz(await enviarManual(b.id, b.texto, autor)); }
  if (action === 'pq_encerrar') return diz(await encerrar((await corpo()).id, autor));
  if (action === 'pq_revisar') { const b = await corpo(); return diz(await revisar(b.id, b.decisao, autor)); }
  if (action === 'pq_vagas') return diz({ vagas: await listaVagas() });
  if (action === 'pq_vaga') return diz(await vagaConfig(params.job_id));
  if (action === 'pq_vaga_salvar') return diz(await salvaVaga(await corpo()));
  if (action === 'pq_config') return diz({ config: await config(), whatsapp: await whatsRecrutamento(), ia: !!process.env.ANTHROPIC_API_KEY, pode_configurar: c.papel === 'dono' });
  if (action === 'pq_config_salvar') return diz(await salvaConfig(await corpo()));
  if (action === 'pq_whats_salvar') return diz(await salvaWhatsRecrutamento((await corpo()).instancia));
  if (action === 'pq_whats_conectar') {
    const b = await corpo(), nome = limpa(b.instancia, 40);
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(nome)) return u2.fail(res, 400, 'Dê um nome para a instância (letras, números, hífen e underline; 3 a 40 caracteres).');
    const principal = ((await db.selectOne('settings', { key: 'eq.whatsapp', select: 'value' })) || {}).value || {};
    if (principal.instance === nome) return u2.fail(res, 400, 'Esse é o WhatsApp principal do sistema. Para um número só de vagas, use outro nome.');
    const r = b.recriar ? await send.waQrCode(nome) : await send.waCriarInstancia(nome);
    if (!r.ok) return u2.fail(res, 400, r.error);
    await salvaWhatsRecrutamento(nome);                         // guarda SÓ na Áurea: o WhatsApp principal não muda
    const wh = await send.waWebhook(nome, u2.appUrl() + '/api/webhook?k=' + c.chaveWebhook());
    return u2.ok(res, { base64: r.base64, pairingCode: r.pairingCode, ja_conectada: !!r.ja_conectada, webhook_ok: wh.ok, webhook_erro: wh.error || null });
  }
  if (action === 'pq_agenda') return diz(await agenda(params));
  if (action === 'pq_entrevista_salvar') return diz(await salvaEntrevista(await corpo(), autor));
  return u2.fail(res, 404, 'Acao desconhecida: ' + action);
}

module.exports = {
  PADRAO: base.PADRAO, config, salvaConfig, roteiroDaVaga, listaVagas, vagaConfig, salvaVaga, horariosLivres, escolheOpcoes, escolhaSimples, rotuloDoHorario, partesSP,
  iniciar, abre, tentarDeNovo, sessaoDoTelefone, receber, receberSemTexto, processa, avaliar, oferecerHorarios, marcar, tique, promoveFila, assumir, enviarManual, revisar, encerrar,
  painel, detalhe, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento, rota, situacao
};
