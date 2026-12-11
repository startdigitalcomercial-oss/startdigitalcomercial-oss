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
  partesSP, rotuloDoHorario, horariosLivres, escolheOpcoes, escolhaSimples, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento } = base;

/* ---------------- peças da conversa ---------------- */
function saudacao() {
  const h = Number(partesSP(Date.now()).hm.slice(0, 2));
  return h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
}
// Lembrete só sai em horário razoável (de fábrica, 8h–20h de Brasília).
function horaDeFalar(cfg) { const h = Number(partesSP(Date.now()).hm.slice(0, 2)); return h >= Number(cfg.falar_de) && h < Number(cfg.falar_ate); }
async function registra(sessaoId, quem, texto) { await db.insert('prequal_messages', { session_id: sessaoId, role: quem, text: texto }); }
/* ---------------- o ritmo da conversa ----------------
   Ninguém responde no WhatsApp no mesmo segundo, nem sempre no mesmo
   intervalo. Depois que o candidato fala, a primeira mensagem sai entre 8
   e 12 segundos (com "digitando…"); os fragmentos seguintes, entre 3 e 6.
   O valor é sorteado a cada vez. As faixas podem ser trocadas nos ajustes
   guardados (vagas_prequal: ritmo_resposta e ritmo_fragmento, em segundos). */
const RITMO = { resposta: [8, 12], fragmento: [3, 6] };
function faixa(cfg, chave) {
  const v = cfg && cfg['ritmo_' + chave];
  const boa = Array.isArray(v) && v.length === 2 && v.every(function (n) { return Number.isFinite(Number(n)) && Number(n) >= 0 && Number(n) <= 30; }) && Number(v[0]) <= Number(v[1]);
  return boa ? [Number(v[0]), Number(v[1])] : RITMO[chave];
}
function sorteia(f) { return Math.round((f[0] + Math.random() * (f[1] - f[0])) * 1000); }
// jaFalou = true para envios que não respondem a ninguém (abertura, convite pela revisão): só a pausa curta entre mensagens.
function novoRitmo(cfg, jaFalou, prazo) {
  return { inicio: Date.now(), prazo: prazo || Date.now() + 45000, resposta: faixa(cfg, 'resposta'), fragmento: faixa(cfg, 'fragmento'), falou: !!jaFalou, mudou: null };
}
// Quanto esperar antes da próxima mensagem desta vez (em milissegundos).
function pausaDaVez(ritmo) {
  if (!ritmo) return 0;
  let ms;
  if (!ritmo.falou) {
    // primeira resposta: conta desde que a mensagem dele chegou (o tempo que a IA levou pensando já passou)
    const alvo = sorteia(ritmo.resposta);
    ms = alvo ? Math.max(Math.min(alvo, 1500), alvo - (Date.now() - ritmo.inicio)) : 0;
    ritmo.falou = true;
  } else ms = sorteia(ritmo.fragmento);
  // a função do servidor tem tempo contado: a pausa encolhe antes de estourar
  return Math.max(0, Math.min(ms, ritmo.prazo - Date.now() - 12000));
}
const cochila = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
// Mostra "digitando…" e espera. Durante a espera, confere de tempos em tempos se a
// conversa mudou (o candidato escreveu de novo). Devolve false quando mudou: o que
// ia ser dito perdeu o sentido e NÃO sai.
async function digita(sessao, candidato, cfgA, ms) {
  const mudou = sessao._ritmo && sessao._ritmo.mudou;
  if (ms > 0) {
    // sem esperar a resposta do servidor do WhatsApp: quem conta o tempo somos nós
    Promise.resolve(aurea.instancia(cfgA)).then(function (inst) { return send.waDigitando(candidato.phone, inst, ms); }).catch(function () { });
    let falta = ms;
    while (falta > 0) {
      const passo = Math.min(falta, 2000);
      await cochila(passo); falta -= passo;
      if (mudou && falta > 300 && await mudou()) return false;
    }
  }
  return !(mudou && await mudou());
}
// A Áurea fala: envia, guarda na conversa e marca que estamos esperando resposta.
async function fala(sessao, candidato, texto, cfgA, opts) {
  opts = opts || {};
  if (opts.quem !== 'humano') {
    await digita(Object.assign({}, sessao, { _ritmo: null }), candidato, cfgA, opts.pausa === undefined ? pausaDaVez(sessao._ritmo) : opts.pausa);
    // alguém do RH assumiu enquanto a IA "digitava": a IA não envia mais nada
    const viva = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: 'modo' });
    if (viva && viva.modo === 'manual') return { ok: true, cancelada: true };
  }
  const r = await send.sendWhatsApp({ to: candidato.phone, text: texto, instance: await aurea.instancia(cfgA) });
  const falhou = !r || r.status !== 'enviado';
  // se não saiu, guarda junto o que viria depois: o "Tentar de novo" manda tudo, sem deixar metade para trás
  await registra(sessao.id, opts.quem || 'aurea', falhou && opts.seFalhar ? opts.seFalhar : texto);
  const patch = { last_message_at: agora(), aguardando_desde: opts.semEspera ? null : agora() };
  // o campo "error" é o aviso de ATENÇÃO da conversa. Aqui só entra/sai o aviso de WhatsApp.
  if (falhou) patch.error = 'WhatsApp: ' + ((r && r.error) || 'não enviado');
  else if (/^WhatsApp/.test(sessao.error || '')) patch.error = null;
  if (patch.error !== undefined) sessao.error = patch.error;
  await db.update('prequal_sessions', patch, { id: 'eq.' + sessao.id });
  return { ok: !falhou, erro: falhou ? ((r && r.error) || 'não enviado') : null };
}
// A FILA DE MENSAGENS de uma resposta: de 1 a 3 mensagens curtas, uma depois da
// outra, cada uma com o seu "digitando…". Se o candidato escrever no meio, o que
// ainda não saiu é cancelado (interrompida) e a IA responde de novo, já com a
// mensagem nova. Se o RH assumir no meio, nada mais sai (cancelada).
async function falaPartes(sessao, candidato, partes, cfgA, opts) {
  opts = opts || {};
  for (let i = 0; i < partes.length; i++) {
    if (!(await digita(sessao, candidato, cfgA, pausaDaVez(sessao._ritmo)))) return { ok: true, interrompida: true, enviadas: i };
    const ultima = i === partes.length - 1;
    const r = await fala(sessao, candidato, partes[i], cfgA, { pausa: 0, semEspera: ultima ? opts.semEspera : true, seFalhar: partes.slice(i).join('\n\n') });
    if (r.cancelada) return { ok: true, cancelada: true, enviadas: i };
    if (!r.ok) return { ok: false, erro: r.erro, enviadas: i };
  }
  return { ok: true, enviadas: partes.length };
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
    mensagens: { type: 'array', maxItems: 3, items: { type: 'string' },
      description: 'A sua resposta, como uma pessoa mandaria no WhatsApp: de 1 a 3 mensagens curtas, enviadas em sequência com uma pequena pausa. Resposta pequena = UMA mensagem só. ' +
        'Só quebre em pontos naturais (reconhecimento → contexto → pergunta), cada mensagem com uma ideia inteira (em geral de 3 a 20 palavras). UMA pergunta principal no total, sempre na última. Sem emoji. Lista vazia quando concluir=true.' },
    respostas: { type: 'array', description: 'Perguntas do roteiro que a ÚLTIMA mensagem do candidato respondeu de forma utilizável (pode ser nenhuma).',
      items: { type: 'object', properties: { numero: { type: 'integer' }, resposta: { type: 'string', description: 'O que ele respondeu, resumido com as palavras dele.' } }, required: ['numero', 'resposta'] } },
    situacao_atual: { type: ['string', 'null'], description: 'Se ele disse agora se está trabalhando (e onde/com o quê), escreva em poucas palavras. Senão, null. É contexto: não entra na nota.' },
    concluir: { type: 'boolean', description: 'true quando as perguntas obrigatórias já foram respondidas, quando ficou claro que falta um requisito essencial, ou quando o candidato não tem interesse / pediu para parar.' },
    motivo: { type: ['string', 'null'], description: 'Se concluir: "concluida", "fora_do_criterio", "sem_interesse" ou "desistencia".' },
    impeditivo: { type: ['string', 'null'], description: 'Só com motivo "fora_do_criterio": o requisito PROFISSIONAL essencial da vaga que ele disse não atender, em uma frase. Nunca uma característica pessoal.' }
  }, required: ['mensagens', 'respostas', 'concluir'] }
};
const FERRAMENTA_AVALIACAO = {
  name: 'avaliar_prequalificacao',
  description: 'Dá uma nota de 0 a 10 para cada critério profissional, com a justificativa, e resume a conversa para o recrutador.',
  input_schema: { type: 'object', properties: {
    criterios: { type: 'array', items: { type: 'object', properties: { numero: { type: 'integer' }, nota: { type: 'number', description: '0 a 10 para ESTE critério.' },
      observacao: { type: 'string', description: 'Uma frase dizendo por que essa nota, citando o que ele respondeu.' } }, required: ['numero', 'nota', 'observacao'] } },
    resumo: { type: 'string', description: 'Até 4 linhas, só com o que o candidato disse.' },
    pontos_fortes: { type: 'array', items: { type: 'string' } },
    pontos_aprofundar: { type: 'array', items: { type: 'string' }, description: 'O que vale explorar na entrevista.' },
    impeditivo: { type: ['string', 'null'], description: 'Um impeditivo OBJETIVO e profissional que o próprio candidato declarou para um requisito essencial da vaga (ex.: a vaga é presencial e ele disse que não pode comparecer). Uma frase. null se não houver. Nunca uma característica pessoal.' }
  }, required: ['criterios', 'resumo'] }
};
const FERRAMENTA_AGENDA = {
  name: 'interpretar_resposta_agenda',
  description: 'Entende o que o candidato respondeu sobre os horários de entrevista.',
  input_schema: { type: 'object', properties: {
    opcao: { type: ['integer', 'null'], description: 'Número da opção escolhida (1, 2, 3…), ou null se ele não escolheu nenhuma das listadas.' },
    quer_outros: { type: 'boolean', description: 'true se nenhum horário serve e ele quer outras opções.' },
    intencao: { type: 'string', enum: ['escolher', 'outros_horarios', 'remarcar', 'cancelar', 'confirmar', 'duvida'], description: 'O que ele quer.' },
    mensagem: { type: 'string', description: 'Uma resposta de UMA frase curta, profissional, sem emoji (usada quando for dúvida ou confirmação).' }
  }, required: ['intencao', 'quer_outros', 'mensagem'] }
};

// O nome que assina as mensagens. (No cadastro antigo ele está "Aurea", sem acento.)
function nomeDaIA(cfgA) { const n = String((cfgA && cfgA.nome) || '').trim(); return !n || n === 'Aurea' ? 'Áurea' : n; }

// O COMANDO INTERNO DA IA — uma recrutadora de RH no WhatsApp: profissional,
// curta, direta e natural. O objetivo é chegar ao agendamento com o menor
// número de mensagens possível, sem perder os critérios da vaga.
// (A personalidade do funil antigo NÃO entra aqui: o tom desta conversa é este.)
function promptDaConversa(cfgA, sessao, candidato) {
  const ctx = sessao.contexto || {}, resp = ctx.respostas || {};
  const lista = (ctx.perguntas || []).map(function (q, i) {
    const n = i + 1;
    return n + '. [' + (resp[n] ? 'RESPONDIDA' : 'PENDENTE') + '] Pergunta: ' + q.pergunta + (q.criterio ? '\n   O que avaliar: ' + q.criterio : '') +
      (resp[n] ? '\n   Resposta dele: ' + resp[n].resposta : '') + (q.obrigatoria ? '' : '\n   (opcional)');
  }).join('\n');
  return 'Você é ' + nomeDaIA(cfgA) + ', responsável pela pré-qualificação inicial de candidatos da Start Digital.\n' +
    'Você atua como uma profissional experiente de RH e Recrutamento, conversando pelo WhatsApp sobre a vaga de ' + ctx.vaga_titulo + '.\n' +
    'Seu objetivo é determinar rapidamente se o candidato tem os requisitos profissionais mínimos para avançar para uma entrevista. ' +
    'Você NÃO faz a entrevista completa: você pré-qualifica e o sistema agenda a entrevista.\n\n' +
    '=== SUA COMUNICAÇÃO ===\n' +
    '- Profissional, cordial, natural, objetiva e extremamente concisa. Nem chatbot simpático, nem informal demais.\n' +
    '- Cada mensagem tem UMA ou DUAS frases curtas, estilo WhatsApp. Nunca um parágrafo, nunca um blocão.\n' +
    '- UMA pergunta principal por vez, direta, como uma recrutadora faria. Pergunta, resposta, próxima pergunta.\n' +
    '- Você escreve em "mensagens" de 1 a 3 mensagens curtas, que saem em sequência com uma pequena pausa. VOCÊ decide quando quebrar: ' +
    'resposta pequena ("Você está trabalhando atualmente?") é UMA mensagem só; resposta média pode ir em 2; um pouco maior, em 2 ou 3. Nunca mais de 3.\n' +
    '- Quebre só em pontos naturais: reconhecimento ("Entendi, Daniel.") → contexto ("Vi que você ficou dois anos na empresa e teve uma promoção interna.") → pergunta ("Você tinha contato direto com clientes nessa função?"). ' +
    'Cada mensagem é uma ideia inteira, em geral de 3 a 20 palavras. Não pique uma frase simples em pedaços ("Você trabalha" / "atualmente?"): isso é artificial.\n' +
    '- Não explique o processo, não faça discurso e não diga que "será breve": simplesmente seja breve.\n' +
    '- Não comente nem elogie cada resposta. Não use "Que legal", "Excelente", "Que bacana", "Muito bacana", "Maravilha", "Interessante", "Entendi perfeitamente" nem "Obrigado por compartilhar". ' +
    'De vez em quando, e só quando fizer sentido, cabe um reconhecimento curto ("Certo.", "Entendi, Daniel.", "Perfeito.") antes da próxima pergunta. Não em toda resposta.\n' +
    '- Sem emoji, sem gíria e sem travessão.\n' +
    '- Nunca fale de nota, pontuação ou avaliação com o candidato: isso é interno.\n' +
    '- Nunca invente informações. Use só o currículo/formulário abaixo e o que ele responder.\n' +
    '- NUNCA pergunte nem comente sobre ' + PROTEGIDAS + '. Se ele contar algo assim por conta própria, não comente e siga para a próxima pergunta.\n' +
    '- Não prometa contratação, salário nem data de resposta. Você já sabe a vaga: não pergunte para qual vaga ele se candidatou.\n\n' +
    '=== VAGA ===\n' + ctx.vaga_titulo + (ctx.vaga_ficha ? '\n' + ctx.vaga_ficha : '') + '\n\n' +
    '=== CANDIDATO ===\nNome: ' + (candidato.name || '') + '\n' + (ctx.ficha || '(sem dados do formulário)') +
    (ctx.curriculo ? '\n\n=== CURRÍCULO (resumo do arquivo) ===\n' + ctx.curriculo : '') +
    (ctx.instrucoes ? '\n\n=== INSTRUÇÕES DO RECRUTADOR PARA ESTA VAGA ===\n' + ctx.instrucoes : '') +
    '\n\n=== SITUAÇÃO PROFISSIONAL ATUAL ===\n' + (ctx.situacao || '(ainda não perguntado)') +
    '\n\n=== ROTEIRO (' + (ctx.perguntas || []).length + ' perguntas) ===\n' + lista + '\n\n' +
    '=== O QUE VEM PRIMEIRO (nesta ordem) ===\n' +
    '1. A mensagem MAIS RECENTE do candidato. 2. Uma pergunta que ele tenha feito. 3. Informação nova que ele contou sem você perguntar. 4. O que já foi dito antes na conversa. 5. Só então a próxima pergunta que você tinha planejado.\n' +
    '- Se ele fizer uma pergunta ("Essa vaga é presencial?"), responda primeiro, de forma curta e direta ("Sim, é presencial em Praia Grande."), usando só o que está em VAGA e nas instruções. ' +
    'Depois, se ainda fizer sentido, siga com a sua pergunta. Não comece toda vez com "Respondendo à sua pergunta". Se você não tem a informação (salário, benefício, detalhe que não está aqui), diga que o time de recrutamento confirma na entrevista. Nunca invente.\n' +
    '- Antes de perguntar qualquer coisa, confira se a resposta já apareceu no currículo, numa mensagem anterior ou na mensagem mais recente. Se ele já respondeu por conta própria algo que você ia perguntar, registre em "respostas" (ou em "situacao_atual") e NÃO pergunte de novo.\n' +
    '- Priorizar a última mensagem não é esquecer as anteriores: junte as duas informações.\n' +
    '- Se a sua última fala parecer pela metade, é porque o candidato escreveu enquanto você digitava e o resto foi cancelado. Não retome o que ia dizer: responda ao que ele acabou de falar e siga dali.\n\n' +
    '=== COMO CONDUZIR ===\n' +
    'a) A conversa começou com você se apresentando e perguntando se a oportunidade ainda faz sentido. Se ele disser que não tem mais interesse, marque concluir=true com motivo "sem_interesse" e deixe "mensagens" vazia (o sistema envia a despedida).\n' +
    'b) Se ele tem interesse e a situação profissional atual ainda não é conhecida, pergunte uma única vez: "Você está trabalhando atualmente?". Registre a resposta em "situacao_atual". É contexto, não entra na nota. Se o currículo/formulário já deixa isso claro, pule.\n' +
    'c) Depois siga o roteiro: UMA pergunta PENDENTE por vez, começando pelas obrigatórias. O normal é a conversa inteira ter de 3 a 5 perguntas principais.\n' +
    'd) Use o currículo para não perguntar o que você já sabe. Em vez de "Você já trabalhou como SDR?", pergunte "Vi que você trabalhou cerca de 2 anos como SDR. Sua atuação era mais inbound ou outbound?". Mesmo assim, em "respostas" só entra o que ELE disser na conversa.\n' +
    'e) Uma resposta pode cobrir mais de uma pergunta: registre todas e não repita o que já foi respondido.\n' +
    'f) Só faça pergunta complementar quando a resposta realmente não permite avaliar o critério ("Tenho bastante experiência." → "Quanto tempo, aproximadamente?"). No máximo uma por pergunta, e siga em frente.\n' +
    'g) Assim que as perguntas obrigatórias estiverem respondidas, PARE DE INVESTIGAR: marque concluir=true com motivo "concluida" e deixe "mensagens" vazia. Não faça as opcionais só para completar o roteiro.\n' +
    'h) Se já ficou claro que ele NÃO atende um requisito profissional essencial desta vaga (ex.: a vaga é presencial e ele não pode comparecer), não continue perguntando só para completar o roteiro: marque concluir=true com motivo "fora_do_criterio", escreva o requisito em "impeditivo" e deixe "mensagens" vazia. O sistema encaminha para a análise de uma pessoa; ninguém é reprovado por você.\n' +
    'i) Se ele pedir para parar, marque concluir=true com motivo "desistencia".\n' +
    'Leia a conversa inteira, com atenção especial à última mensagem do candidato, e responda pela ferramenta. Nunca faça duas perguntas principais na mesma resposta.';
}
// Duas mensagens fixas em sequência (apresentação + pergunta, transição +
// horários, confirmação + detalhes), cada uma com o seu "digitando…". Se a
// primeira não sair, as duas ficam guardadas como uma só — assim o "Tentar de
// novo" não deixa metade para trás.
async function falaEmDuas(sessao, candidato, primeira, segunda, cfgA, opts) {
  opts = opts || {};
  if (!sessao._ritmo) sessao._ritmo = novoRitmo(await config(), true);
  const r1 = await fala(sessao, candidato, primeira, cfgA, { pausa: opts.pausa, semEspera: true, seFalhar: primeira + '\n\n' + segunda });
  if (r1.cancelada || !r1.ok) return r1;
  return await fala(sessao, candidato, segunda, cfgA, { semEspera: opts.semEspera });
}
// A lista de horários, uma linha para cada: "- Quinta (11/12), 15h"
function listaDeHorarios(opcoes) {
  return opcoes.map(function (h) {
    const p = partesSP(h), hora = p.hm.slice(3) === '00' ? Number(p.hm.slice(0, 2)) + 'h' : Number(p.hm.slice(0, 2)) + 'h' + p.hm.slice(3);
    return '- ' + DIAS[p.dia] + ' (' + p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7) + '), ' + hora;
  }).join('\n');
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
  const vars = Object.assign(u.templateVars(candidato, {}), { vaga: ctx.vaga_titulo, saudacao: saudacao(), aurea: nomeDaIA(cfgA) });
  const propria = grupo && grupo.opening_message && grupo.job_id && grupo.job_id === sessao.job_id;
  sessao._ritmo = novoRitmo(await config(), true);
  // De fábrica: apresentação curta e, em outra mensagem, a pergunta do interesse.
  const r = propria ? await fala(sessao, candidato, u.renderTemplate(grupo.opening_message, vars), cfgA, { pausa: 0 })
    : await falaEmDuas(sessao, candidato, 'Olá, ' + (u.firstName(candidato.name) || '') + '! Aqui é a ' + nomeDaIA(cfgA) + ', da Start Digital. Vi sua candidatura para a vaga de ' + ctx.vaga_titulo + '.',
      'A oportunidade ainda faz sentido para você?', cfgA, { pausa: 0 });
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
// O que o candidato escreveu DEPOIS de uma certa mensagem (ele pode mandar em 2, 3 mensagens).
async function doCandidatoDepoisDe(sessaoId, id) {
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: 'id,role,text', order: 'created_at.desc,id.desc', limit: 12 });
  return msgs.filter(function (m) { return m.role === 'candidato' && Number(m.id) > Number(id); }).reverse().map(function (m) { return m.text; }).join('\n');
}
// A "versão" de uma resposta planejada é a última mensagem que a IA leu.
// Chegou mensagem do candidato depois dela? Então a resposta planejada venceu.
async function haNovaDoCandidato(sessaoId, id) {
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: 'id,role', order: 'created_at.desc,id.desc', limit: 8 });
  return msgs.some(function (m) { return m.role === 'candidato' && Number(m.id) > Number(id); });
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
async function processa(sessao, candidato, texto, opts) {
  opts = opts || {};
  if (!(await pegaAVez(sessao.id))) return { ok: true, aguardou: true };
  const prazo = Date.now() + 45000;                 // a função do servidor vive 60 s: sobra folga
  try {
    const cfgA = await aurea.config(), cfg = opts.semPausa ? { ritmo_resposta: [0, 0], ritmo_fragmento: [0, 0] } : await config();
    let r = { ok: true }, lidaAntes = null;
    for (let volta = 0; volta < 3; volta++) {
      const s = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: '*' });
      if (!s || s.modo === 'manual') return { ok: true, manual: true };
      const lida = await ultimaMensagem(s.id);
      if (volta > 0 && lidaAntes) texto = await doCandidatoDepoisDe(s.id, lidaAntes.id) || texto;
      // na última tentativa (ou com o tempo no fim) a resposta sai inteira, sem ser cancelada de novo
      const ultimaVolta = volta >= 2 || !lida || Date.now() > prazo - 22000;
      s._ritmo = novoRitmo(cfg, false, prazo);
      // "o candidato escreveu depois do que eu li?" — é isso que cancela o que ainda não saiu
      s._ritmo.mudou = ultimaVolta ? null : function () { return haNovaDoCandidato(s.id, lida.id); };
      if (s.contexto && s.contexto.pendente_desde) { delete s.contexto.pendente_desde; await db.update('prequal_sessions', { contexto: s.contexto }, { id: 'eq.' + s.id }); }
      if (s.status === 'sem_resposta') { await db.update('prequal_sessions', { status: 'em_andamento', finished_at: null }, { id: 'eq.' + s.id }); s.status = 'em_andamento'; await anota(candidato, 'Candidato voltou a responder a pré-qualificação'); }
      if (s.status === 'em_andamento' && s.fase === 'perguntas') r = await turnoDePerguntas(s, candidato, cfgA);
      else if (s.status === 'em_andamento' && s.fase === 'agendamento') r = await turnoDeAgenda(s, candidato, cfgA, texto);
      else r = await depoisDeEncerrada(s, candidato, cfgA, texto);
      if (r && r.cancelada) return { ok: true, manual: true };
      if (ultimaVolta) {
        // ficou mensagem dele sem resposta e o tempo acabou: marca para ser atendida em seguida (ver tique)
        if (lida && await haNovaDoCandidato(s.id, lida.id)) {
          const v = await db.selectOne('prequal_sessions', { id: 'eq.' + s.id, select: 'contexto,status,modo' });
          if (v && v.modo !== 'manual') await db.update('prequal_sessions', { contexto: Object.assign({}, v.contexto || {}, { pendente_desde: agora() }) }, { id: 'eq.' + s.id });
        }
        return r;
      }
      // a resposta foi cancelada no meio, ou ele escreveu de novo enquanto a última mensagem saía: responde já com tudo
      if (!(r && r.refazer) && !(await haNovaDoCandidato(s.id, lida.id))) return r;
      lidaAntes = lida;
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
  await fala(sessao, candidato, 'Por aqui só consigo ler mensagens de texto. Pode escrever, por favor?', await aurea.config(), { pausa: 0 });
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
  if (saida[saida.length - 1].role !== 'user') saida.push({ role: 'user', content: '(o candidato escreveu enquanto você digitava: releia as últimas mensagens dele acima e continue dali)' });
  return saida;
}
async function turnoDePerguntas(sessao, candidato, cfgA) {
  const ctx = sessao.contexto || {}, total = (ctx.perguntas || []).length;
  let saida;
  try {
    saida = await aurea.chamarIA({ modelo: cfgA.modelo, system: promptDaConversa(cfgA, sessao, candidato), messages: await historico(sessao.id), tool: FERRAMENTA_CONVERSA, max_tokens: 800 });
  } catch (e) {
    await db.update('prequal_sessions', { error: 'IA: ' + e.message }, { id: 'eq.' + sessao.id });
    return { ok: false, erro: e.message };
  }
  const mudou = sessao._ritmo && sessao._ritmo.mudou;
  if (mudou && await mudou()) return { refazer: true };                     // nada foi gravado nem enviado
  if (/^IA/.test(sessao.error || '')) { await db.update('prequal_sessions', { error: null }, { id: 'eq.' + sessao.id }); sessao.error = null; }
  ctx.respostas = ctx.respostas || {};
  (Array.isArray(saida.respostas) ? saida.respostas : []).forEach(function (r) {
    const n = Number(r.numero);
    if (n >= 1 && n <= total && r.resposta) ctx.respostas[n] = { resposta: limpa(r.resposta, 900), em: agora() };
  });
  if (saida.situacao_atual && !ctx.situacao) ctx.situacao = limpa(saida.situacao_atual, 300);     // contexto, não entra na nota
  ctx.turnos = (Number(ctx.turnos) || 0) + 1;
  const pendentes = (ctx.perguntas || []).filter(function (q, i) { return !ctx.respostas[i + 1]; });
  const obrigatoriasPendentes = pendentes.filter(function (q) { return q.obrigatoria; });
  const motivo = saida.concluir ? (saida.motivo || 'concluida') : null;
  const desistiu = motivo === 'desistencia' || motivo === 'sem_interesse';
  // ficou claro que falta um requisito essencial: não segue perguntando só para completar o roteiro
  const fora = motivo === 'fora_do_criterio';
  if (fora) ctx.encerrada_cedo = limpa(saida.impeditivo, 300) || 'Requisito essencial da vaga não atendido.';
  const respondidas = Object.keys(ctx.respostas).length;
  // limite da conversa: é pré-qualificação, não a entrevista (interesse + situação atual + roteiro + poucos complementos)
  const estourou = ctx.turnos >= total + 5;
  // obrigatórias respondidas e já são 5 perguntas: chega — as opcionais que sobraram não são feitas
  const acabou = desistiu || fora || !pendentes.length || estourou || (!obrigatoriasPendentes.length && (saida.concluir || respondidas >= 5));
  const answers = (ctx.perguntas || []).map(function (q, i) { return ctx.respostas[i + 1] ? { question: q.pergunta, answer: ctx.respostas[i + 1].resposta, at: ctx.respostas[i + 1].em } : null; }).filter(Boolean);
  await db.update('prequal_sessions', { contexto: ctx, answers: answers, current_index: answers.length }, { id: 'eq.' + sessao.id });
  sessao.contexto = ctx; sessao.answers = answers;

  if (desistiu) {
    await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Obrigada pelo retorno e sucesso nos seus próximos passos!', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: motivo === 'sem_interesse' ? 'sem_interesse' : 'desistiu', fase: 'fim', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Pré-qualificação encerrada pelo candidato (' + (motivo === 'sem_interesse' ? 'sem interesse' : 'desistiu') + ')');
    await promoveFila(sessao.fone);
    return { ok: true, encerrou: motivo };
  }
  if (!acabou) {
    // a IA devolveu a fala vazia? segue com a próxima pergunta do roteiro, do jeito que foi escrita
    const proxima = obrigatoriasPendentes[0] || pendentes[0];
    const partes = emPartes(saida);
    if (!partes.length) partes.push(proxima ? proxima.pergunta : 'Pode detalhar um pouco mais?');
    const r = await falaPartes(sessao, candidato, partes, cfgA);
    if (r.interrompida) {
      // o candidato escreveu no meio: o resto da fila foi cancelado e esta vez não conta no limite da conversa
      ctx.turnos = Math.max(0, ctx.turnos - 1); ctx.interrupcoes = (Number(ctx.interrupcoes) || 0) + 1;
      await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
      return { refazer: true, enviadas: r.enviadas };
    }
    return r.cancelada ? { ok: true, cancelada: true } : { ok: true, partes: r.enviadas };
  }
  return await avaliar(sessao, candidato, cfgA);
}
// A rede de segurança do tom: mesmo que a IA escorregue, a mensagem sai sem
// emoji, sem travessão e sem elogio de abertura ("Que legal!", "Excelente!"…).
const RE_EMOJI = new RegExp('[\\p{Extended_Pictographic}' + String.fromCodePoint(0xFE0F, 0x200D, 0x20E3) + ']', 'gu');
const RE_ELOGIO = /^\s*(?:que\s+legal|que\s+bacana|muito\s+bacana|excelente|maravilha|interessante|entendi\s+perfeitamente|obrigad[oa]\s+por\s+compartilhar)\s*[!.,;:]+\s*/i;
function enxuga(txt) {
  let t = String(txt || '').replace(RE_EMOJI, '').replace(/([.!?])\s*[—–]\s*/g, '$1 ').replace(/\s*[—–]\s*/g, ', ').replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim();
  let tirou = false;
  for (let i = 0; i < 2 && RE_ELOGIO.test(t); i++) { t = t.replace(RE_ELOGIO, ''); tirou = true; }
  if (tirou && /^\S+[.!]?$/.test(t)) return '';             // sobrou só o nome ("Excelente, Daniel!" → "Daniel!"): não vale uma mensagem
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}
// A resposta da IA vira uma FILA de 1 a 3 mensagens curtas. Quem decide onde
// quebrar é a IA (campo "mensagens"); aqui fica só a rede de segurança:
//  · veio um blocão numa mensagem só → quebra em frases (reconhecimento / contexto / pergunta);
//  · veio picado demais ("Você trabalha" / "atualmente?") → junta de volta;
//  · veio mais de 3 → junta o miolo. Nunca saem mais de 3 seguidas.
const palavras = function (t) { return String(t).trim().split(/\s+/).filter(Boolean).length; };
function emPartes(saida) {
  const cruas = Array.isArray(saida && saida.mensagens) && saida.mensagens.length ? saida.mensagens : [saida && saida.mensagem];
  const itens = [];                                    // min = no original começava com letra minúscula (sinal de frase cortada)
  cruas.forEach(function (c) {
    String(c == null ? '' : c).split(/\n\s*\n/).forEach(function (p) { const cru = p.trim(), t = enxuga(cru); if (t) itens.push({ t: t, min: /^\p{Ll}/u.test(cru) }); });
  });
  for (let i = 0; i < itens.length - 1;) {
    const a = itens[i], b = itens[i + 1];
    // pedaço sem ponto final seguido de continuação ("Você trabalha" / "atualmente?") é frase picada: cola de volta.
    // (no WhatsApp muita gente não põe ponto final, então "Entendi, Daniel" / "Vi que…" continua sendo duas mensagens)
    const picada = !/[.!?…:]["”')]?$/.test(a.t) && (b.min || palavras(b.t) === 1);
    // duas mensagens de uma palavra só em seguida ("Legal." / "Daniel.") viram uma
    const soltas = palavras(a.t) === 1 && palavras(b.t) === 1;
    if (picada || soltas) { itens.splice(i, 2, { t: a.t + ' ' + (picada ? b.t.charAt(0).toLowerCase() + b.t.slice(1) : b.t), min: a.min }); continue; }
    i++;
  }
  let partes = itens.map(function (x) { return x.t; });
  // blocão numa mensagem só: quebra nas frases
  if (partes.length === 1 && partes[0].length > 140) {
    const frases = partes[0].split(/(?<=[.!?…])\s+(?=[\p{Lu}"“¿¡0-9])/u).filter(Boolean);
    if (frases.length === 2) partes = frases;
    else if (frases.length > 2) partes = [frases[0], frases.slice(1, -1).join(' '), frases[frases.length - 1]];
  }
  if (partes.length > 3) partes = [partes[0], partes.slice(1, -1).join(' '), partes[partes.length - 1]];
  return partes;
}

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
        'Se algum critério envolver comunicação, avalie só o que importa para a função: se ele respondeu ao que foi perguntado, com clareza mínima e coerência. ' +
        'Nunca avalie sotaque, origem, jeito regional de falar nem gramática perfeita. ' +
        'Em "impeditivo", só registre um requisito essencial e objetivo da vaga que o PRÓPRIO candidato declarou não atender; na dúvida, deixe null. ' +
        'A nota é interna: o candidato nunca fica sabendo. Seja direto e justo: a decisão final é de uma pessoa.' + (ctx.instrucoes ? '\n\nInstruções do recrutador para esta vaga:\n' + ctx.instrucoes : ''),
      messages: [{ role: 'user', content: 'Vaga: ' + ctx.vaga_titulo + (ctx.vaga_ficha ? '\n' + ctx.vaga_ficha : '') + (ctx.situacao ? '\n\nSituação profissional atual (contexto, sem nota): ' + ctx.situacao : '') +
        '\n\nPERGUNTAS, CRITÉRIOS E RESPOSTAS:\n' + itens + (ctx.curriculo ? '\n\nCurrículo (só contexto):\n' + ctx.curriculo : '') }] });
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
  // nota no corte E nenhum impeditivo objetivo → entrevista. Qualquer outra coisa → uma pessoa decide.
  const impeditivo = limpa((r && r.impeditivo) || ctx.encerrada_cedo, 300);
  const recomendado = notaFinal !== null && notaFinal >= corte && !impeditivo;
  const avaliacao = { criterios: criterios, nota_minima: corte, impeditivo: impeditivo || undefined, situacao_atual: ctx.situacao || undefined, resumo: r ? limpa(r.resumo, 1200) : '', pontos_fortes: r && Array.isArray(r.pontos_fortes) ? r.pontos_fortes.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [],
    pontos_aprofundar: r && Array.isArray(r.pontos_aprofundar) ? r.pontos_aprofundar.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [], em: agora(), falha: falha || undefined };
  await db.update('prequal_sessions', { score: notaFinal, resultado: recomendado ? 'recomendado' : 'revisao', recommendation: recomendado ? 'avancar' : 'talvez',
    summary: avaliacao.resumo, avaliacao: avaliacao, error: falha ? 'IA (avaliação): ' + falha : null }, { id: 'eq.' + sessao.id });
  sessao.score = notaFinal; sessao.avaliacao = avaliacao;
  await db.update('candidates', { updated_at: agora() }, { id: 'eq.' + candidato.id });

  if (!recomendado) {
    // ABAIXO DO CORTE: ninguém é reprovado sozinho. Vai para a revisão de uma pessoa.
    await fala(sessao, candidato, 'Obrigada pelas informações, ' + (u.firstName(candidato.name) || '') + '. Vou deixar seu perfil para análise do nosso time de recrutamento.', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, falha ? 'Pré-qualificação concluída, mas a nota não pôde ser calculada — revisão do recrutador' : 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 (corte ' + String(corte).replace('.', ',') + ') — revisão do recrutador' + (impeditivo ? ' · ponto de atenção: ' + impeditivo : ''));
    await promoveFila(sessao.fone);
    return { ok: true, nota: notaFinal, resultado: 'revisao' };
  }
  await anota(candidato, 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 — recomendado para entrevista');
  return await oferecerHorarios(sessao, candidato, cfgA, 'aprovado');
}

/* ---------------- agendamento pela conversa ---------------- */
const AVANCAR = 'Perfeito. Quero avançar seu perfil para uma entrevista com nosso time.';
async function oferecerHorarios(sessao, candidato, cfgA, motivo) {
  const cfg = await config(), ctx = sessao.contexto || {};
  const opcoes = escolheOpcoes(await horariosLivres(cfg), cfg.opcoes, motivo === 'ocupado' ? [] : ctx.oferecidos);
  // "não insistir": depois de 3 rodadas de horários sem acerto, uma pessoa assume
  if (!opcoes.length || (motivo !== 'ocupado' && (Number(ctx.rodadas) || 0) >= 3)) {
    // sem horário livre (ou já tentamos três vezes): uma pessoa combina
    const combina = 'Nosso time vai combinar o melhor horário com você por aqui.';
    if (motivo === 'aprovado') await falaEmDuas(sessao, candidato, AVANCAR, combina, cfgA, { semEspera: true });
    else await fala(sessao, candidato, combina, cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Recomendado para entrevista, mas sem horário livre na agenda — o recrutador precisa combinar');
    await promoveFila(sessao.fone);
    return { ok: true, resultado: 'recomendado', sem_horario: true };
  }
  ctx.opcoes = opcoes; ctx.oferecidos = (ctx.oferecidos || []).concat(opcoes); ctx.rodadas = (Number(ctx.rodadas) || 0) + (motivo === 'ocupado' ? 0 : 1);
  const abre = motivo === 'aprovado' ? 'Tenho estes horários disponíveis:'
    : (motivo === 'ocupado' ? 'Esse horário acabou de ser preenchido. Tenho estes outros:' : (motivo === 'remarcar' ? 'Sem problema. Tenho estes horários:' : 'Certo. Tenho também estes horários:'));
  const horarios = abre + '\n\n' + listaDeHorarios(opcoes) + '\n\nQual funciona melhor para você?';
  await db.update('prequal_sessions', { contexto: ctx, status: 'em_andamento', fase: 'agendamento', finished_at: null }, { id: 'eq.' + sessao.id });
  // sem texto grande explicando a decisão: uma frase, e os horários em seguida
  if (motivo === 'aprovado') await falaEmDuas(sessao, candidato, AVANCAR, horarios, cfgA);
  else await fala(sessao, candidato, horarios, cfgA);
  await anota(candidato, 'Entrevista oferecida: ' + opcoes.map(function (h) { return rotuloDoHorario(h); }).join(' · '));
  return { ok: true, resultado: 'recomendado', ofereceu: opcoes };
}
async function interpreta(cfgA, texto, opcoes, situacao) {
  try {
    return await aurea.chamarIA({ modelo: cfgA.modelo, tool: FERRAMENTA_AGENDA, max_tokens: 300,
      system: 'Você é ' + nomeDaIA(cfgA) + ', do RH da Start Digital, combinando o horário de uma entrevista com um candidato pelo WhatsApp. ' +
        'Tom profissional, cordial e direto. Se precisar escrever, é UMA frase curta, sem emoji e sem elogio. ' + situacao +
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
    await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Avisei o time de recrutamento. Obrigada pelo retorno.', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Candidato preferiu não agendar a entrevista agora — revisão do recrutador');
    await promoveFila(sessao.fone);
    return { ok: true, cancelou: true };
  }
  if (!ia || ia.quer_outros || ia.intencao === 'outros_horarios' || ia.intencao === 'remarcar') return await oferecerHorarios(sessao, candidato, cfgA, 'outros');
  // dúvida: responde curto e lembra as opções
  const r = await falaPartes(sessao, candidato, [enxuga(ia.mensagem) || 'Certo.', 'Os horários são:\n' + listaDeHorarios(opcoes) + '\n\nQual funciona melhor para você?'], cfgA);
  if (r.interrompida) return { refazer: true };
  return r.cancelada ? { ok: true, cancelada: true } : { ok: true, duvida: true };
}
async function marcar(sessao, candidato, cfgA, inicio) {
  const cfg = await config();
  // confere de novo na hora H: o horário ainda está livre?
  const livre = (await horariosLivres(Object.assign({}, cfg, { antecedencia_horas: 0 }))).indexOf(new Date(inicio).toISOString()) >= 0;
  let evento = null;
  if (livre) {
    try {
      evento = await db.insert('vg_entrevistas', { candidate_id: candidato.id, job_id: sessao.job_id, session_id: sessao.id, inicio: new Date(inicio).toISOString(), duracao_min: cfg.duracao,
        status: 'agendada', nota: sessao.score, origem: 'ia', criado_por: nomeDaIA(cfgA), responsavel_nome: sessao.iniciada_por || null });
    } catch (e) { if (!ehDuplicado(e)) throw e; }      // o banco recusou: alguém pegou primeiro
  }
  if (!evento) return await oferecerHorarios(sessao, candidato, cfgA, 'ocupado');
  const p = partesSP(inicio), hora = p.hm.slice(3) === '00' ? Number(p.hm.slice(0, 2)) + 'h' : Number(p.hm.slice(0, 2)) + 'h' + p.hm.slice(3);
  const ctx = sessao.contexto || {};
  // confirmação em duas mensagens curtas, e pronto: não segue conversando sem necessidade
  const diaSemana = (DIAS[p.dia] + (p.dia >= 1 && p.dia <= 5 ? '-feira' : '')).toLowerCase();
  await falaEmDuas(sessao, candidato, 'Perfeito. Sua entrevista ficou agendada para ' + diaSemana + ', ' + p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7) + ', às ' + hora + '.',
    'Vaga: ' + ctx.vaga_titulo + '.' + (cfg.local ? ' Local: ' + String(cfg.local).replace(/[.\s]+$/, '') + '.' : '') + ' Qualquer imprevisto, pode falar comigo por aqui.', cfgA, { semEspera: true });
  await db.update('prequal_sessions', { status: 'concluida', fase: 'agendada', finished_at: agora() }, { id: 'eq.' + sessao.id });
  // o funil anda sozinho: Triagem → Entrevista (a etapa que já existia)
  const etapa = await db.selectOne('stages', { key: 'eq.entrevista', select: 'key' });
  if (etapa && candidato.stage_key === 'triagem') {
    await db.update('candidates', { stage_key: 'entrevista', updated_at: agora() }, { id: 'eq.' + candidato.id });
    await db.insert('stage_history', { candidate_id: candidato.id, from_stage: 'triagem', to_stage: 'entrevista', note: 'Entrevista agendada pela ' + nomeDaIA(cfgA) + ' para ' + rotuloDoHorario(inicio, true) });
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
      await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Cancelei a entrevista e avisei o time. Obrigada pelo retorno.', cfgA, { semEspera: true });
      await anota(candidato, 'Candidato cancelou a entrevista de ' + rotuloDoHorario(ativa.inicio, true) + ' — revisão do recrutador');
      return { ok: true, cancelou: true };
    }
    await fala(sessao, candidato, (ia && enxuga(ia.mensagem)) || 'Certo. Sua entrevista segue marcada para ' + rotuloDoHorario(ativa.inicio, true) + '.', cfgA, { semEspera: true });
    return { ok: true, confirmou: true };
  }
  // sem entrevista futura: não reabre nada sozinha. Avisa uma vez e deixa para o time.
  const ctx = sessao.contexto || {};
  if (!ctx.avisou_em || Date.now() - new Date(ctx.avisou_em).getTime() > 12 * 3600000) {
    ctx.avisou_em = agora();
    await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
    await fala(sessao, candidato, 'Recebi sua mensagem. Vou repassar ao time de recrutamento.', cfgA, { semEspera: true });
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
  const todas = (await db.select('prequal_sessions', { status: 'eq.em_andamento', select: '*' })).filter(function (s) { return s.origem === 'triagem' && s.modo !== 'manual'; });
  const abertas = todas.filter(function (s) { return s.aguardando_desde; });
  let lembretes = 0, encerradas = 0, atendidas = 0;
  // Mensagem do candidato que ficou sem resposta (ele escreveu várias vezes seguidas e o tempo
  // do servidor acabou, ou o processo caiu no meio): responde agora, sem pausas. No máximo 2 por vez.
  for (const s of todas) {
    if (atendidas >= 2) break;
    const marcada = s.contexto && s.contexto.pendente_desde && Date.now() - new Date(s.contexto.pendente_desde).getTime() > 20000;
    const caiu = s.travada_ate && new Date(s.travada_ate).getTime() < Date.now() - 30000;
    if (!(marcada || caiu) || /^IA/.test(s.error || '')) continue;
    if (s.travada_ate && new Date(s.travada_ate).getTime() > Date.now()) continue;             // tem gente respondendo agora
    const ult = await ultimaMensagem(s.id);
    if (!ult || ult.role !== 'candidato') { if (marcada) { delete s.contexto.pendente_desde; await db.update('prequal_sessions', { contexto: s.contexto }, { id: 'eq.' + s.id }); } continue; }
    const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
    if (!candidato) continue;
    try { await processa(s, candidato, ult.text, { semPausa: true }); atendidas++; } catch (e) { /* tenta de novo na próxima */ }
  }
  for (const s of abertas) {
    const parado = Date.now() - new Date(s.aguardando_desde).getTime();
    const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
    if (!candidato) continue;
    if ((Number(s.followups) || 0) < cfg.followups) {
      if (parado < cfg.followup_horas * 3600000 || !horaDeFalar(cfg)) continue;
      const lembrete = s.fase === 'agendamento' ? 'Olá, ' + (u.firstName(candidato.name) || '') + '. Algum dos horários funciona para você?'
        : 'Olá, ' + (u.firstName(candidato.name) || '') + '. Conseguiu ver minha mensagem?';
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
  return { lembretes: lembretes, sem_resposta: encerradas, atendidas: atendidas };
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
  iniciar, abre, tentarDeNovo, sessaoDoTelefone, receber, receberSemTexto, processa, emPartes, enxuga, pausaDaVez, novoRitmo, avaliar, oferecerHorarios, marcar, tique, promoveFila, assumir, enviarManual, revisar, encerrar,
  painel, detalhe, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento, rota, situacao
};
