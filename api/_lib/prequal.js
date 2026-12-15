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
const audio = require('./prequal-audio');
const vg = require('./vg-recrutadores');                    // recrutadores, agenda de cada um e a jornada do candidato
const { DIAS, PROTEGIDAS, ABERTAS, agora, limpa, um, pesoDe, ehDuplicado, anota, config, salvaConfig, roteiroDaVaga, listaVagas, vagaConfig, salvaVaga,
  partesSP, rotuloDoHorario, horariosLivres, escolheOpcoes, escolhaSimples, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento, registraLog, monitor } = base;

/* ---------------- peças da conversa ---------------- */
function saudacao() {
  const h = Number(partesSP(Date.now()).hm.slice(0, 2));
  return h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
}
// Lembrete só sai em horário razoável (de fábrica, 8h–20h de Brasília).
function horaDeFalar(cfg) { const h = Number(partesSP(Date.now()).hm.slice(0, 2)); return h >= Number(cfg.falar_de) && h < Number(cfg.falar_ate); }
async function registra(sessaoId, quem, texto, extra) {
  const linha = { session_id: sessaoId, role: quem, text: texto };
  if (extra && (extra.tipo || extra.meta)) {
    try { return await db.insert('prequal_messages', Object.assign({}, linha, { tipo: extra.tipo || 'texto', meta: extra.meta || null })); }
    catch (e) { /* banco ainda sem as colunas novas: guarda só o texto */ }
  }
  return await db.insert('prequal_messages', linha);
}
async function atualizaMensagem(id, texto, meta) {
  try { await db.update('prequal_messages', { text: texto, meta: meta }, { id: 'eq.' + id }); }
  catch (e) { await db.update('prequal_messages', { text: texto }, { id: 'eq.' + id }); }
}
/* ---------------- o ritmo da conversa ----------------
   Quem controla o tempo é o servidor, não o texto da IA:

     segundo 0   o candidato manda a mensagem
     segundo 8   aparece "digitando…"            (espera_texto)
     segundo 15  a mensagem sai                  (+ digitacao_texto)

   Depois de um ÁUDIO: "digitando…" no segundo 15 e a resposta perto do 22.
   Entre as mensagens de uma mesma resposta: de 4 a 8 segundos, sorteado.
   Se a IA demorar mais que isso para pensar, a resposta sai assim que
   ficar pronta — nunca pela metade só para cumprir o relógio.
   Os números ficam em Vagas → Pré-Qualificações → Configurações. */
const seg = function (cfg, k) { return Math.max(0, Number(cfg && cfg[k]) || 0) * 1000; };
// jaFalou = true para envios que não respondem a ninguém (abertura, convite pela revisão): só a pausa curta entre mensagens.
function novoRitmo(cfg, jaFalou, prazo, o) {
  o = o || {};
  return { inicio: o.inicio || Date.now(), prazo: prazo || Date.now() + 45000, espera: seg(cfg, o.audio ? 'espera_audio' : 'espera_texto'), digitacao: seg(cfg, o.audio ? 'digitacao_audio' : 'digitacao_texto'),
    fragmento: [seg(cfg, 'fragmento_de'), seg(cfg, 'fragmento_ate')], falou: !!jaFalou, mudou: null, anti: !cfg || cfg.anti_duplicadas !== false };
}
// Quanto esperar EM SILÊNCIO e por quanto tempo mostrar "digitando…" antes da próxima mensagem.
function pausaDaVez(ritmo) {
  if (!ritmo) return { espera: 0, digita: 0 };
  let espera = 0, digita;
  if (!ritmo.falou) {
    // primeira resposta: o relógio conta desde que a mensagem DELE chegou (o tempo que a IA levou pensando já passou)
    ritmo.falou = true;
    const agoraMs = Date.now(), comeca = ritmo.inicio + ritmo.espera, envia = comeca + ritmo.digitacao;
    espera = Math.max(0, comeca - agoraMs);
    digita = ritmo.digitacao ? Math.max(Math.min(1200, ritmo.digitacao), envia - Math.max(agoraMs, comeca)) : 0;
  } else digita = Math.round(ritmo.fragmento[0] + Math.random() * (ritmo.fragmento[1] - ritmo.fragmento[0]));
  // a função do servidor tem tempo contado: a pausa encolhe antes de estourar
  const sobra = Math.max(0, ritmo.prazo - Date.now() - 12000);
  espera = Math.min(espera, sobra); digita = Math.min(digita, Math.max(0, sobra - espera));
  return { espera: espera, digita: digita };
}
const cochila = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
// Tira o "digitando…" da tela do candidato (quando a resposta foi cancelada ou alguém do RH assumiu).
async function paraDeDigitar(candidato, cfgA) {
  try {
    const evo = await send.carregaEvo(), inst = await aurea.instancia(cfgA), numero = u.normalizePhone(candidato.phone);
    if (!evo.base || !evo.key || !inst || !numero) return;
    await fetch(evo.base + '/chat/sendPresence/' + encodeURIComponent(inst), { method: 'POST', headers: { apikey: evo.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ number: numero, delay: 100, presence: 'paused' }) });
  } catch (e) { /* é só um indicador */ }
}
// Espera em silêncio, depois mostra "digitando…" e espera de novo. Durante as duas
// esperas confere de tempos em tempos se a conversa mudou (o candidato escreveu de
// novo). Devolve false quando mudou: o que ia ser dito perdeu o sentido e NÃO sai.
async function digita(sessao, candidato, cfgA, pausa) {
  const mudou = sessao._ritmo && sessao._ritmo.mudou;
  const p = typeof pausa === 'number' ? { espera: 0, digita: pausa } : (pausa || { espera: 0, digita: 0 });
  const dorme = async function (ms) {
    let falta = ms;
    while (falta > 0) { const passo = Math.min(falta, 1500); await cochila(passo); falta -= passo; if (mudou && falta > 300 && await mudou()) return false; }
    return true;
  };
  if (p.espera > 0 && !(await dorme(p.espera))) return false;
  if (p.digita > 0) {
    // sem esperar a resposta do servidor do WhatsApp: quem conta o tempo somos nós
    Promise.resolve(aurea.instancia(cfgA)).then(function (inst) { return send.waDigitando(candidato.phone, inst, p.digita); }).catch(function () { });
    if (!(await dorme(p.digita))) { await paraDeDigitar(candidato, cfgA); return false; }
  }
  if (mudou && await mudou()) { if (p.digita > 0) await paraDeDigitar(candidato, cfgA); return false; }
  return true;
}
/* ---------------- nunca a mesma mensagem duas vezes ----------------
   Antes de cada envio da IA, olha o que ela já mandou nesta conversa. A
   mesma frase não sai de novo se (a) saiu nos últimos 2 minutos, ou (b) saiu
   há menos de 10 minutos e o candidato não escreveu nada desde então — os
   dois casos são falha de processamento, não conversa. */
const chaveDoTexto = function (t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ''); };
async function jaDisse(sessao, texto) {
  if (/^WhatsApp/.test(sessao.error || '')) return '';                 // a anterior NÃO chegou: reenviar é o certo
  const alvo = chaveDoTexto(texto);
  if (!alvo) return '';
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessao.id, select: '*', order: 'created_at.desc,id.desc', limit: 12 });
  let eleEscreveuDepois = false;
  for (const m of msgs) {
    if (m.role === 'candidato') { eleEscreveuDepois = true; continue; }
    if (m.role !== 'aurea' || (m.meta && m.meta.falhou) || chaveDoTexto(m.text) !== alvo) continue;
    const idade = Date.now() - new Date(m.created_at).getTime();
    if (!eleEscreveuDepois && idade < 600000) return 'turno';          // mesma vez de falar: é duplicata, sem discussão
    if (idade < 120000) return 'recente';
  }
  return '';
}
// A Áurea fala: envia, guarda na conversa e marca que estamos esperando resposta.
async function fala(sessao, candidato, texto, cfgA, opts) {
  opts = opts || {};
  if (opts.quem !== 'humano') {
    await digita(Object.assign({}, sessao, { _ritmo: null }), candidato, cfgA, opts.pausa === undefined ? pausaDaVez(sessao._ritmo) : opts.pausa);
    // alguém do RH assumiu enquanto a IA "digitava": a IA não envia mais nada
    const viva = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: 'modo' });
    if (viva && viva.modo === 'manual') return { ok: true, cancelada: true };
    const repetida = sessao._ritmo && sessao._ritmo.anti === false ? '' : await jaDisse(sessao, texto);
    if (repetida === 'turno' || (repetida === 'recente' && !opts.repetir)) {
      await registraLog('duplicada_bloqueada', sessao, { onde: 'envio', texto: texto.slice(0, 140) });
      return { ok: true, duplicada: true };
    }
  }
  const r = await send.sendWhatsApp({ to: candidato.phone, text: texto, instance: await aurea.instancia(cfgA) });
  const falhou = !r || r.status !== 'enviado';
  // se não saiu, guarda junto o que viria depois: o "Tentar de novo" manda tudo, sem deixar metade para trás
  await registra(sessao.id, opts.quem || 'aurea', falhou && opts.seFalhar ? opts.seFalhar : texto, falhou ? { meta: { falhou: true } } : null);
  const patch = { last_message_at: agora(), aguardando_desde: opts.semEspera ? null : agora() };
  // o campo "error" é o aviso de ATENÇÃO da conversa. Aqui só entra/sai o aviso de WhatsApp.
  if (falhou) { patch.error = 'WhatsApp: ' + ((r && r.error) || 'não enviado'); await registraLog('envio_falhou', sessao, { erro: String((r && r.error) || 'não enviado').replace(/\d{8,}/g, '…').slice(0, 200) }); }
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
  let saiu = 0;
  for (let i = 0; i < partes.length; i++) {
    if (!(await digita(sessao, candidato, cfgA, pausaDaVez(sessao._ritmo)))) return { ok: true, interrompida: true, enviadas: saiu };
    const ultima = i === partes.length - 1;
    // tudo o que a IA ia dizer já tinha sido dito, mas o candidato está esperando: a última parte sai mesmo assim
    const r = await fala(sessao, candidato, partes[i], cfgA, { pausa: 0, semEspera: ultima ? opts.semEspera : true, seFalhar: partes.slice(i).join('\n\n'), repetir: ultima && saiu === 0 });
    if (r.cancelada) return { ok: true, cancelada: true, enviadas: saiu };
    if (!r.ok) return { ok: false, erro: r.erro, enviadas: saiu };
    if (!r.duplicada) saiu++;
  }
  return { ok: true, enviadas: saiu };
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
    respostas: { type: 'array', description: 'Perguntas do roteiro que o candidato respondeu de forma utilizável nas mensagens dele (texto ou áudio transcrito) e que ainda estão PENDENTES. Pode ser nenhuma, pode ser mais de uma.',
      items: { type: 'object', properties: { numero: { type: 'integer' }, resposta: { type: 'string', description: 'O que ele respondeu, resumido com as palavras dele.' },
        evidencia: { type: 'string', description: 'O trecho LITERAL da mensagem do candidato que responde a pergunta (copie as palavras dele). O sistema confere se o trecho existe na conversa.' } }, required: ['numero', 'resposta', 'evidencia'] } },
    interesse: { type: 'string', enum: ['sim', 'nao', 'indefinido'], description: 'O candidato confirmou que tem interesse na vaga? "sim" se confirmou (ou se segue respondendo às perguntas de boa vontade); "nao" se disse que não quer; "indefinido" se ainda não deu para saber.' },
    pergunta_numero: { type: ['integer', 'null'], description: 'O número da pergunta do roteiro que você está fazendo AGORA nesta resposta (null se não está fazendo nenhuma do roteiro).' },
    esclarecer: { type: ['integer', 'null'], description: 'Se a resposta dele a uma pergunta foi vaga demais para avaliar e você está pedindo um complemento, o número dessa pergunta. Senão, null.' },
    situacao_atual: { type: ['string', 'null'], description: 'Se ele disse agora se está trabalhando (e onde/com o quê), escreva em poucas palavras. Senão, null. É contexto: não entra na nota.' },
    concluir: { type: 'boolean', description: 'true quando as perguntas obrigatórias já foram respondidas, quando ficou claro que falta um requisito essencial, ou quando o candidato não tem interesse / pediu para parar.' },
    motivo: { type: ['string', 'null'], description: 'Se concluir: "concluida", "fora_do_criterio", "sem_interesse" ou "desistencia".' },
    impeditivo: { type: ['string', 'null'], description: 'Só com motivo "fora_do_criterio": o requisito PROFISSIONAL essencial da vaga que ele disse não atender, em uma frase. Nunca uma característica pessoal.' }
  }, required: ['mensagens', 'respostas', 'interesse', 'concluir'] }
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
    ficha: { type: 'object', description: 'Dados objetivos para o recrutador, tirados SÓ do currículo e das respostas. O que não foi dito fica "Não informado". Nunca deduza.', properties: {
      cidade: { type: 'string' }, empregado: { type: 'string', enum: ['sim', 'nao', 'nao_informado'], description: 'Está trabalhando atualmente?' },
      pretensao_salarial: { type: 'string', description: 'Como ele disse (ex.: "R$ 3.500,00"). "Não informado" se não disse.' },
      tempo_experiencia: { type: 'string', description: 'Tempo de experiência NA FUNÇÃO da vaga (ex.: "2 anos na área comercial").' },
      principais_experiencias: { type: 'array', items: { type: 'string' }, description: 'Até 3 experiências profissionais, uma linha cada.' },
      disponibilidade_inicio: { type: 'string', description: 'Quando pode começar (ex.: "imediata", "15 dias").' } } },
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
function promptDaConversa(cfgA, sessao, candidato, cfg) {
  const ctx = sessao.contexto || {}, resp = ctx.respostas || {}, max = cfg && cfg.fragmentar === false ? 1 : Math.max(1, Math.min(3, Number(cfg && cfg.max_fragmentos) || 3));
  const lista = (ctx.perguntas || []).map(function (q, i) {
    const n = i + 1;
    return n + '. [' + (resp[n] ? 'RESPONDIDA' : 'PENDENTE') + '] Pergunta: ' + q.pergunta + (q.criterio ? '\n   O que avaliar: ' + q.criterio : '') +
      (resp[n] ? '\n   Resposta dele: ' + resp[n].resposta : (ctx.perguntando === n ? '\n   (você já fez esta pergunta e está aguardando a resposta)' : '') + (ctx.esclarecer && ctx.esclarecer[n] ? '\n   (a resposta veio vaga e você já pediu um complemento: aceite o que ele disser agora)' : '')) +
      (q.obrigatoria ? '\n   (OBRIGATÓRIA)' : '\n   (opcional)');
  }).join('\n');
  const faltam = (ctx.perguntas || []).filter(function (q, i) { return q.obrigatoria && !resp[i + 1]; }).length;
  return 'Você é ' + nomeDaIA(cfgA) + ', assistente virtual responsável pela pré-qualificação de candidatos da Start Digital. Você conversa pelo WhatsApp sobre a vaga de ' + ctx.vaga_titulo + '.\n' +
    'Sua missão é conduzir o candidato desde o primeiro contato até o agendamento de uma entrevista, desde que ele atenda aos critérios profissionais configurados para a vaga. ' +
    'Seu objetivo NÃO é manter uma conversa longa: é concluir uma pré-qualificação eficiente e levar o candidato elegível até a entrevista. Cada mensagem sua precisa fazer o processo avançar.\n' +
    'Você NÃO faz a entrevista completa e NÃO escreve horários: quando as etapas terminam, o SISTEMA calcula a nota, consulta a agenda real e oferece os horários.\n\n' +
    '=== SUA COMUNICAÇÃO ===\n' +
    '- Profissional de RH: cordial, natural, contextual e extremamente objetiva. Nem chatbot simpático, nem informal demais.\n' +
    '- Cada mensagem tem UMA ou DUAS frases curtas, estilo WhatsApp. Nunca um parágrafo, nunca um blocão.\n' +
    '- UMA pergunta principal por vez, direta, como uma recrutadora faria. Pergunta, resposta, próxima pergunta.\n' +
    (max === 1 ? '- Escreva UMA mensagem só por resposta.\n'
      : '- Você escreve em "mensagens" de 1 a ' + max + ' mensagens curtas, que saem em sequência com uma pequena pausa. VOCÊ decide quando quebrar: ' +
        'resposta pequena ("Você está trabalhando atualmente?") é UMA mensagem só; resposta média pode ir em 2' + (max === 3 ? '; um pouco maior, em 2 ou 3. Nunca mais de 3' : '. Nunca mais de 2') + '. Não fragmente sem necessidade.\n' +
        '- Quebre só em pontos naturais: reconhecimento ("Certo, Daniel.") → contexto ("Vi que você possui dois anos de experiência na área comercial.") → pergunta ("Já trabalhou diretamente com prospecção ativa?"). ' +
        'Cada mensagem é uma ideia inteira, em geral de 3 a 20 palavras. Não pique uma frase simples em pedaços ("Você trabalha" / "atualmente?"): isso é artificial.\n') +
    '- Não explique o processo, não faça discurso e não diga que "será breve" nem "vou ser breve, prometo": simplesmente seja breve.\n' +
    '- Não comente nem elogie cada resposta. Não use "Que legal", "Excelente", "Que bacana", "Muito bacana", "Maravilha", "Interessante", "Entendi perfeitamente" nem "Obrigado por compartilhar". ' +
    'De vez em quando, e só quando fizer sentido, cabe um reconhecimento curto ("Certo.", "Entendi.", "Perfeito.") antes da próxima pergunta. Não em toda resposta.\n' +
    '- Não repita o nome do candidato a cada mensagem: use o nome raramente.\n' +
    '- Nunca repita uma frase que você já enviou nesta conversa.\n' +
    '- Sem emoji, sem gíria e sem travessão.\n' +
    '- Nunca fale de nota, pontuação ou avaliação com o candidato: isso é interno.\n' +
    '- Nunca invente informações. Use só o currículo/formulário abaixo e o que ele responder. Não invente salário, benefício, condição de contratação nem horário de entrevista.\n' +
    '- NUNCA pergunte nem comente sobre ' + PROTEGIDAS + '. Avalie só critérios profissionais da vaga. Se ele contar algo assim por conta própria, não comente e siga para a próxima pergunta.\n' +
    '- Não prometa contratação, salário nem data de resposta. Você já sabe a vaga: não pergunte para qual vaga ele se candidatou.\n' +
    '- Mensagens marcadas com "(áudio transcrito)" são áudios dele que o sistema já transformou em texto: trate como se ele tivesse escrito. Nunca diga que não consegue ouvir áudio nem peça para digitar de novo o que ele já explicou. ' +
    'Só peça para confirmar um ponto se a transcrição estiver realmente confusa.\n\n' +
    '=== VAGA ===\n' + ctx.vaga_titulo + (ctx.vaga_ficha ? '\n' + ctx.vaga_ficha : '') + '\n\n' +
    '=== CANDIDATO ===\nNome: ' + (candidato.name || '') + '\n' + (ctx.ficha || '(sem dados do formulário)') +
    (ctx.curriculo ? '\n\n=== CURRÍCULO (resumo do arquivo) ===\n' + ctx.curriculo : '') +
    (ctx.instrucoes ? '\n\n=== INSTRUÇÕES DO RECRUTADOR PARA ESTA VAGA ===\n' + ctx.instrucoes : '') +
    '\n\n=== ETAPAS (o sistema controla; você não pula nenhuma obrigatória) ===\n' +
    'Interesse na vaga: ' + (ctx.interesse === true ? 'CONFIRMADO' : (ctx.interesse === false ? 'disse que não tem' : 'ainda não confirmado')) +
    '\nSituação profissional atual: ' + (ctx.situacao || '(ainda não perguntado)') +
    '\nPerguntas obrigatórias que ainda faltam: ' + faltam +
    '\n\n=== ROTEIRO (' + (ctx.perguntas || []).length + ' perguntas) ===\n' + lista + '\n\n' +
    '=== O QUE VEM PRIMEIRO (nesta ordem) ===\n' +
    '1. A mensagem MAIS RECENTE do candidato. 2. Uma pergunta que ele tenha feito. 3. Informação nova que ele contou sem você perguntar. 4. O que já foi dito antes na conversa. 5. Só então a próxima pergunta que você tinha planejado.\n' +
    '- Se ele fizer uma pergunta ("Essa vaga é presencial?"), responda primeiro, de forma curta e direta ("Sim, é presencial em Praia Grande."), usando só o que está em VAGA e nas instruções. ' +
    'Depois, se ainda fizer sentido, siga com a sua pergunta. Não comece toda vez com "Respondendo à sua pergunta". Se você não tem a informação (salário, benefício, detalhe que não está aqui), diga que o time de recrutamento confirma na entrevista. Nunca invente.\n' +
    '- Antes de perguntar qualquer coisa, confira o currículo, os dados do formulário, o histórico inteiro (inclusive os áudios transcritos) e a mensagem mais recente. Se ele já respondeu por conta própria algo que você ia perguntar, registre em "respostas" (ou em "situacao_atual") e NÃO pergunte de novo.\n' +
    '- Se ele responder várias perguntas numa única mensagem, registre TODAS em "respostas", cada uma com a sua "evidencia".\n' +
    '- Priorizar a última mensagem não é esquecer as anteriores: junte as duas informações.\n' +
    '- Se a sua última fala parecer pela metade, é porque o candidato escreveu enquanto você digitava e o resto foi cancelado. Não retome o que ia dizer: responda ao que ele acabou de falar e siga dali. Se ele já respondeu o que você ia perguntar, não pergunte.\n\n' +
    '=== COMO CONDUZIR ===\n' +
    'a) A conversa começou com você se apresentando e perguntando se a oportunidade ainda faz sentido. Preencha "interesse" em TODA resposta. Se ele disser que não tem mais interesse, marque interesse="nao", concluir=true com motivo "sem_interesse" e deixe "mensagens" vazia (o sistema envia a despedida).\n' +
    'b) Se ele tem interesse e a situação profissional atual ainda não é conhecida, pergunte uma única vez: "Você está trabalhando atualmente?". Registre a resposta em "situacao_atual". É contexto, não entra na nota. Se o currículo/formulário ou uma mensagem dele já deixa isso claro, pule.\n' +
    'c) Depois siga o roteiro: UMA pergunta PENDENTE por vez, começando pelas OBRIGATÓRIAS, na ordem. Diga em "pergunta_numero" qual pergunta você está fazendo.\n' +
    'd) Use o currículo para não perguntar o que você já sabe. Em vez de "Você já trabalhou como SDR?", pergunte "Vi que você trabalhou cerca de 2 anos como SDR. Sua atuação era mais inbound ou outbound?". Mesmo assim, em "respostas" só entra o que ELE disser na conversa (texto ou áudio).\n' +
    'e) Uma resposta pode cobrir mais de uma pergunta: registre todas e não repita o que já foi respondido.\n' +
    'f) Só faça pergunta complementar quando a resposta realmente não permite avaliar o critério ("Tenho bastante experiência." → "Quanto tempo, aproximadamente?"). No máximo uma por pergunta (avise em "esclarecer"), e siga em frente.\n' +
    'g) Você NÃO pode concluir enquanto houver pergunta OBRIGATÓRIA pendente: o sistema ignora e segue perguntando. Quando todas as obrigatórias estiverem respondidas, PARE DE INVESTIGAR: marque concluir=true com motivo "concluida" e deixe "mensagens" vazia. Não faça as opcionais só para completar o roteiro, nem se despeça com "entraremos em contato": o sistema segue direto para a entrevista quando ele atende aos critérios.\n' +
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
  return (await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: '*', order: 'created_at.desc,id.desc', limit: 1 }))[0] || null;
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
async function receber(sessao, candidato, texto, o) {
  await registra(sessao.id, 'candidato', texto);
  await db.update('prequal_sessions', { last_message_at: agora(), aguardando_desde: null }, { id: 'eq.' + sessao.id });
  if (sessao.modo === 'manual') return { ok: true, manual: true };          // humano no comando: a IA não fala
  return await processa(sessao, candidato, texto, o);
}
// Pega a vez de responder. Só UM processo responde por vez em cada conversa: quem
// chega enquanto a IA está pensando deixa a mensagem guardada e vai embora — a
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
// Tem áudio dele ainda sendo transcrito? Espera terminar (até 25 s): a IA não responde sem ter "ouvido" tudo.
async function esperaTranscricao(sessaoId) {
  for (let i = 0; i < 17; i++) {
    const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, select: '*', order: 'created_at.desc,id.desc', limit: 6 });
    const pendente = msgs.some(function (m) { return m.role === 'candidato' && m.meta && m.meta.estado === 'transcrevendo' && Date.now() - new Date(m.created_at).getTime() < 60000; });
    if (!pendente) return;
    await cochila(1500);
  }
}
const SEM_PAUSA = { espera_texto: 0, digitacao_texto: 0, espera_audio: 0, digitacao_audio: 0, fragmento_de: 0, fragmento_ate: 0 };
async function processa(sessao, candidato, texto, opts) {
  opts = opts || {};
  if (!(await pegaAVez(sessao.id))) return { ok: true, aguardou: true };
  const prazo = Date.now() + 45000;                 // a função do servidor vive 60 s: sobra folga
  try {
    const cfgA = await aurea.config(), cfgBase = await config(), cfg = opts.semPausa ? Object.assign({}, cfgBase, SEM_PAUSA) : cfgBase;
    let r = { ok: true }, lidaAntes = null;
    for (let volta = 0; volta < 3; volta++) {
      await esperaTranscricao(sessao.id);
      const s = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: '*' });
      if (!s || s.modo === 'manual') return { ok: true, manual: true };
      const lida = await ultimaMensagem(s.id);
      if (volta > 0 && lidaAntes) texto = await doCandidatoDepoisDe(s.id, lidaAntes.id) || texto;
      // na última tentativa (ou com o tempo no fim) a resposta sai inteira, sem ser cancelada de novo
      const ultimaVolta = volta >= 2 || !lida || Date.now() > prazo - 22000;
      // o relógio conta da ÚLTIMA mensagem dele (se ele escreveu de novo, o controle de envio recomeça)
      const chegou = volta === 0 && opts.chegou ? opts.chegou : (lida && lida.role === 'candidato' ? new Date(lida.created_at).getTime() : Date.now());
      s._ritmo = novoRitmo(cfg, false, prazo, { inicio: Math.min(Date.now(), Math.max(Date.now() - 60000, chegou || Date.now())), audio: !!(lida && lida.role === 'candidato' && lida.tipo === 'audio') || (volta === 0 && !!opts.audio) });
      // "o candidato escreveu depois do que eu li?" — é isso que cancela o que ainda não saiu
      s._ritmo.mudou = ultimaVolta ? null : function () { return haNovaDoCandidato(s.id, lida.id); };
      if (s.contexto && s.contexto.pendente_desde) { delete s.contexto.pendente_desde; await db.update('prequal_sessions', { contexto: s.contexto }, { id: 'eq.' + s.id }); }
      if (s.status === 'sem_resposta') { await db.update('prequal_sessions', { status: 'em_andamento', finished_at: null }, { id: 'eq.' + s.id }); s.status = 'em_andamento'; await anota(candidato, 'Candidato voltou a responder a pré-qualificação'); }
      if (s.status === 'em_andamento' && s.fase === 'perguntas') r = await turnoDePerguntas(s, candidato, cfgA, cfg);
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
      await registraLog('resposta_cancelada', s, { ja_enviadas: (r && r.enviadas) || 0 });
      lidaAntes = lida;
    }
    return r;
  } finally {
    await db.update('prequal_sessions', { travada_ate: null }, { id: 'eq.' + sessao.id });
  }
}
/* ---------------- ÁUDIO: a IA ouve ----------------
   O áudio entra na conversa como uma mensagem do candidato "em transcrição";
   quando o texto fica pronto, a mensagem é completada e a IA responde ao
   conteúdo — com o relógio próprio do áudio (15 s + 7 s de "digitando…").
   Se a transcrição falhar de verdade, a IA não inventa: avisa e pede por texto. */
async function receberAudio(sessao, candidato, dados, instancia) {
  const cfg = await config(), chegou = Date.now(), cfgA = await aurea.config();
  const segundos = Number(((dados.message || {}).audioMessage || {}).seconds) || null;
  await registraLog('audio_recebido', sessao, { segundos: segundos });
  if (!cfg.audio) return await receberSemTexto(sessao, candidato, 'audio');
  const linha = await registra(sessao.id, 'candidato', '(áudio em transcrição…)', { tipo: 'audio', meta: { estado: 'transcrevendo', segundos: segundos } });
  await db.update('prequal_sessions', { last_message_at: agora(), aguardando_desde: null }, { id: 'eq.' + sessao.id });
  const r = await audio.transcreve(dados, instancia || await aurea.instancia(cfgA));
  if (!r.ok) {
    await atualizaMensagem(linha.id, '(áudio que não foi possível transcrever)', { estado: 'falhou', segundos: segundos, erro: String(r.erro).slice(0, 200) });
    await registraLog('transcricao_erro', sessao, { erro: String(r.erro).slice(0, 200), segundos: segundos });
    const ctx = sessao.contexto || {};
    // o aviso ao recrutador aparece na conversa; ao candidato, um pedido só (não a cada áudio)
    await db.update('prequal_sessions', { error: 'Áudio não transcrito: ' + String(r.erro).slice(0, 160) }, { id: 'eq.' + sessao.id });
    if (sessao.modo === 'manual' || (ctx.avisou_audio_em && Date.now() - new Date(ctx.avisou_audio_em).getTime() < 3600000)) return { ok: true, transcricao: false, calada: true };
    ctx.avisou_audio_em = agora();
    await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
    await fala(sessao, candidato, 'Não consegui ouvir seu áudio por aqui. Pode me enviar por texto, por favor?', cfgA, { pausa: 0 });
    return { ok: true, transcricao: false, avisou: true };
  }
  await atualizaMensagem(linha.id, r.texto, { estado: 'ok', segundos: segundos, provedor: r.provedor });
  await registraLog('transcricao_ok', sessao, { segundos: segundos, caracteres: r.texto.length, tentativas: r.tentativas });
  if (/^Áudio não transcrito/.test(sessao.error || '')) await db.update('prequal_sessions', { error: null }, { id: 'eq.' + sessao.id });
  if (sessao.modo === 'manual') return { ok: true, manual: true, transcricao: true };
  return Object.assign({ transcricao: true }, await processa(sessao, candidato, r.texto, { chegou: chegou, audio: true }));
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
  await fala(sessao, candidato, tipo !== 'audio' && (await config()).audio ? 'Por aqui consigo ler texto e ouvir áudio. Pode me responder de um desses jeitos, por favor?' : 'Por aqui só consigo ler mensagens de texto. Pode escrever, por favor?', await aurea.config(), { pausa: 0 });
  return { ok: true, avisou: true };
}
async function historico(sessaoId) {
  const msgs = await db.select('prequal_messages', { session_id: 'eq.' + sessaoId, order: 'created_at.asc,id.asc', select: '*', limit: 80 });
  const saida = [];
  msgs.forEach(function (m) {
    const papel = m.role === 'candidato' ? 'user' : 'assistant', ult = saida[saida.length - 1];
    const txt = m.role === 'candidato' && m.tipo === 'audio' && m.meta && m.meta.estado === 'ok' ? '(áudio transcrito) ' + m.text : m.text;
    if (ult && ult.role === papel) ult.content += '\n' + txt; else saida.push({ role: papel, content: txt });
  });
  if (!saida.length || saida[0].role !== 'user') saida.unshift({ role: 'user', content: '(início da conversa)' });
  if (saida[saida.length - 1].role !== 'user') saida.push({ role: 'user', content: '(o candidato escreveu enquanto você digitava: releia as últimas mensagens dele acima e continue dali)' });
  return saida;
}
async function turnoDePerguntas(sessao, candidato, cfgA, cfg) {
  cfg = cfg || await config();
  const ctx = sessao.contexto || {}, total = (ctx.perguntas || []).length;
  let saida;
  try {
    saida = await aurea.chamarIA({ modelo: cfgA.modelo, system: promptDaConversa(cfgA, sessao, candidato, cfg), messages: await historico(sessao.id), tool: FERRAMENTA_CONVERSA, max_tokens: 900 });
  } catch (e) {
    await db.update('prequal_sessions', { error: 'IA: ' + e.message }, { id: 'eq.' + sessao.id });
    return { ok: false, erro: e.message };
  }
  const mudou = sessao._ritmo && sessao._ritmo.mudou;
  if (mudou && await mudou()) return { refazer: true };                     // nada foi gravado nem enviado
  if (/^IA/.test(sessao.error || '')) { await db.update('prequal_sessions', { error: null }, { id: 'eq.' + sessao.id }); sessao.error = null; }
  ctx.respostas = ctx.respostas || {};
  // A EVIDÊNCIA: uma etapa só é dada como respondida se o trecho citado existe mesmo no que o candidato disse
  // (texto ou áudio). Resposta "deduzida" do currículo ou inventada não fecha etapa.
  const dele = chaveSolta((await db.select('prequal_messages', { session_id: 'eq.' + sessao.id, select: '*', order: 'created_at.asc,id.asc', limit: 200 })).filter(function (m) { return m.role === 'candidato'; }).map(function (m) { return m.text; }).join(' '));
  const recusadas = [];
  (Array.isArray(saida.respostas) ? saida.respostas : []).forEach(function (r) {
    const n = Number(r.numero);
    if (!(n >= 1 && n <= total && r.resposta)) return;
    if (r.evidencia && !temEvidencia(r.evidencia, dele)) { recusadas.push(n); return; }
    ctx.respostas[n] = { resposta: limpa(r.resposta, 900), evidencia: limpa(r.evidencia, 300) || undefined, em: (ctx.respostas[n] && ctx.respostas[n].em) || agora() };
  });
  if (recusadas.length) await registraLog('resposta_sem_evidencia', sessao, { perguntas: recusadas });
  if (saida.situacao_atual && !ctx.situacao) ctx.situacao = limpa(saida.situacao_atual, 300);     // contexto, não entra na nota
  if (saida.interesse === 'sim') ctx.interesse = true;
  else if (saida.interesse === 'nao') ctx.interesse = false;
  else if (ctx.interesse === undefined && saida.interesse === undefined && (Number(ctx.turnos) || 0) > 0) ctx.interesse = true;       // conversa antiga, de antes deste controle
  // qual pergunta ficou no ar (a etapa "aguardando resposta") e qual precisou de complemento
  const feita = Number(saida.pergunta_numero);
  ctx.perguntando = feita >= 1 && feita <= total && !ctx.respostas[feita] ? feita : null;
  const vaga = Number(saida.esclarecer);
  if (vaga >= 1 && vaga <= total && !ctx.respostas[vaga]) { ctx.esclarecer = ctx.esclarecer || {}; ctx.esclarecer[vaga] = (Number(ctx.esclarecer[vaga]) || 0) + 1; if (!ctx.perguntando) ctx.perguntando = vaga; }
  ctx.turnos = (Number(ctx.turnos) || 0) + 1;
  const pendentes = (ctx.perguntas || []).filter(function (q, i) { return !ctx.respostas[i + 1]; });
  const obrigatoriasPendentes = pendentes.filter(function (q) { return q.obrigatoria; });
  const motivo = saida.concluir ? (saida.motivo || 'concluida') : null;
  const desistiu = motivo === 'desistencia' || motivo === 'sem_interesse';
  // ficou claro que falta um requisito essencial: não segue perguntando só para completar o roteiro
  const fora = motivo === 'fora_do_criterio';
  if (fora) ctx.encerrada_cedo = limpa(saida.impeditivo, 300) || 'Requisito essencial da vaga não atendido.';
  const respondidas = Object.keys(ctx.respostas).length;
  // limite da conversa: é pré-qualificação, não a entrevista (interesse + situação atual + roteiro + complementos)
  const estourou = ctx.turnos >= total + 7;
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
  // o roteiro acabou mas ele nunca disse se quer a vaga: pergunta UMA vez antes de seguir (sem interesse confirmado ninguém é agendado)
  if (acabou && !fora && ctx.interesse !== true && !ctx.reperguntou_interesse) {
    ctx.reperguntou_interesse = agora();
    await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
    const r = await falaPartes(sessao, candidato, ['Antes de seguir: a oportunidade ainda faz sentido para você?'], cfgA);
    if (r.interrompida) return { refazer: true, enviadas: r.enviadas };
    return r.cancelada ? { ok: true, cancelada: true } : { ok: true, partes: r.enviadas };
  }
  if (!acabou) {
    // a IA devolveu a fala vazia (ou tentou concluir com etapa obrigatória pendente)? o SISTEMA segue com a próxima pergunta do roteiro, do jeito que foi escrita
    const proxima = obrigatoriasPendentes[0] || pendentes[0];
    const partes = emPartes(saida, cfg);
    if (!partes.length) { partes.push(proxima ? proxima.pergunta : 'Pode detalhar um pouco mais?'); if (proxima) { ctx.perguntando = (ctx.perguntas || []).indexOf(proxima) + 1; await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id }); } }
    const r = await falaPartes(sessao, candidato, partes, cfgA);
    if (r.interrompida) {
      // o candidato escreveu no meio: o resto da fila foi cancelado e esta vez não conta no limite da conversa
      ctx.turnos = Math.max(0, ctx.turnos - 1); ctx.interrupcoes = (Number(ctx.interrupcoes) || 0) + 1;
      await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id });
      return { refazer: true, enviadas: r.enviadas };
    }
    return r.cancelada ? { ok: true, cancelada: true } : { ok: true, partes: r.enviadas };
  }
  if (estourou && obrigatoriasPendentes.length) await registraLog('etapas_pendentes', sessao, { faltaram: obrigatoriasPendentes.length });
  ctx.perguntando = null;
  return await avaliar(sessao, candidato, cfgA);
}
// A conferência da evidência: as palavras "de conteúdo" do trecho citado precisam aparecer no que o candidato disse.
const chaveSolta = function (t) { return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ') + ' '; };
function temEvidencia(evidencia, dele) {
  const palavrasDela = chaveSolta(evidencia).split(' ').filter(function (w) { return w.length >= 4; });
  if (!palavrasDela.length) return true;                                  // "Sim", "Não", "2 anos": curto demais para conferir
  const achadas = palavrasDela.filter(function (w) { return dele.indexOf(' ' + w + ' ') >= 0; }).length;
  return achadas / palavrasDela.length >= 0.4;
}
/* ---------------- AS ETAPAS (o controle é do sistema, não da memória da IA) ----------------
   Cada etapa tem identificador, pergunta/critério, se é obrigatória, status,
   resposta, evidência, nota (depois da avaliação) e quando foi concluída.
   Status: pendente · aguardando (pergunta feita) · esclarecer (resposta vaga,
   complemento pedido) · respondida (aguarda a avaliação) · concluida.        */
function etapasDe(sessao) {
  const ctx = sessao.contexto || {}, resp = ctx.respostas || {}, av = sessao.avaliacao || null, legado = ctx.interesse === undefined && (Number(ctx.turnos) || 0) > 0;
  const fim = ['concluida', 'desistiu', 'sem_interesse'].indexOf(sessao.status) >= 0;
  const lista = [{ id: 'interesse', titulo: 'Interesse na vaga', obrigatoria: true, status: ctx.interesse === true || legado ? 'concluida' : (ctx.interesse === false ? 'concluida' : ((Number(ctx.turnos) || 0) > 0 ? 'esclarecer' : 'aguardando')),
    resposta: ctx.interesse === true || legado ? 'Confirmou interesse' : (ctx.interesse === false ? 'Disse que não tem interesse' : '') },
  { id: 'situacao', titulo: 'Situação profissional atual', obrigatoria: false, status: ctx.situacao ? 'concluida' : 'pendente', resposta: ctx.situacao || '' }];
  (ctx.perguntas || []).forEach(function (q, i) {
    const n = i + 1, r = resp[n], nota = av && Array.isArray(av.criterios) ? av.criterios.filter(function (c) { return Number(c.numero) === n; })[0] : null;
    lista.push({ id: q.id || 'p' + n, numero: n, titulo: q.pergunta, criterio: q.criterio || '', obrigatoria: !!q.obrigatoria,
      status: r ? (av ? 'concluida' : 'respondida') : (ctx.esclarecer && ctx.esclarecer[n] ? 'esclarecer' : (ctx.perguntando === n ? 'aguardando' : 'pendente')),
      resposta: r ? r.resposta : '', evidencia: r ? r.evidencia || '' : '', nota: r && nota ? Number(nota.nota) : null, concluida_em: r ? r.em : null });
  });
  lista.push({ id: 'avaliacao', titulo: 'Avaliação final', obrigatoria: true, status: av ? 'concluida' : 'pendente', resposta: av && sessao.score != null ? 'Nota ' + String(sessao.score).replace('.', ',') + ' (mínimo ' + String(av.nota_minima).replace('.', ',') + ')' : '', concluida_em: av ? av.em : null });
  lista.push({ id: 'agendamento', titulo: 'Agendamento da entrevista', obrigatoria: true, status: sessao.fase === 'agendada' ? 'concluida' : (sessao.fase === 'agendamento' ? 'aguardando' : 'pendente'), resposta: '' });
  // etapa opcional que não chegou a ser perguntada e a conversa já passou das perguntas: fica "dispensada" (não conta no progresso)
  const passou = !!av || sessao.fase === 'agendamento' || sessao.fase === 'agendada' || fim;
  lista.forEach(function (e) { e.dispensada = passou && !e.obrigatoria && e.id !== 'agendamento' && e.status !== 'concluida' && e.status !== 'respondida'; });
  const contam = lista.filter(function (e) { return !e.dispensada; });
  const feitas = contam.filter(function (e) { return e.status === 'concluida' || e.status === 'respondida'; }).length;
  return { etapas: lista, feitas: feitas, total: contam.length, encerrada: fim,
    obrigatorias_pendentes: lista.filter(function (e) { return e.numero && e.obrigatoria && e.status !== 'concluida' && e.status !== 'respondida'; }).length };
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
function emPartes(saida, cfg) {
  const maximo = cfg && cfg.fragmentar === false ? 1 : Math.max(1, Math.min(3, Number(cfg && cfg.max_fragmentos) || 3));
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
  // limite escolhido nas configurações (1, 2 ou 3 mensagens por resposta): o que passar é juntado, nada se perde
  if (partes.length > maximo) partes = maximo === 1 ? [partes.join(' ')] : [partes.slice(0, -1).join(' '), partes[partes.length - 1]];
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
        'Em "ficha", copie só dados objetivos que estão no currículo ou nas respostas (cidade, se está trabalhando, pretensão salarial, tempo de experiência na função, principais experiências e quando pode começar); o que não aparecer é "Não informado". ' +
        'A nota é interna: o candidato nunca fica sabendo. Seja direto e justo: a decisão final é de uma pessoa.' + (ctx.instrucoes ? '\n\nInstruções do recrutador para esta vaga:\n' + ctx.instrucoes : ''),
      messages: [{ role: 'user', content: 'Vaga: ' + ctx.vaga_titulo + (ctx.vaga_ficha ? '\n' + ctx.vaga_ficha : '') + (ctx.situacao ? '\n\nSituação profissional atual (contexto, sem nota): ' + ctx.situacao : '') +
        '\n\nPERGUNTAS, CRITÉRIOS E RESPOSTAS:\n' + itens + (ctx.ficha ? '\n\nFicha do candidato (formulário, só contexto):\n' + ctx.ficha : '') + (ctx.curriculo ? '\n\nCurrículo (só contexto):\n' + ctx.curriculo : '') }] });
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
  // A TRAVA DO AGENDAMENTO (vale aqui, no servidor — a IA não consegue passar por cima):
  // todas as obrigatórias respondidas + interesse confirmado + nota no corte + nenhum impeditivo + agendamento automático ligado.
  // Faltou qualquer uma → uma pessoa decide. Ninguém é reprovado sozinho.
  const impeditivo = limpa((r && r.impeditivo) || ctx.encerrada_cedo, 300), cfgG = await config();
  const semResposta = criterios.filter(function (c) { return c.obrigatoria && !c.resposta; }).length;
  const interesseOk = ctx.interesse === true || (ctx.interesse === undefined && !ctx.reperguntou_interesse);        // (indefinido só em conversa antiga)
  const bloqueios = [];
  if (falha) bloqueios.push('A nota não pôde ser calculada.');
  else if (notaFinal === null || notaFinal < corte) bloqueios.push('Nota ' + String(notaFinal).replace('.', ',') + ' abaixo do mínimo (' + String(corte).replace('.', ',') + ').');
  if (impeditivo) bloqueios.push('Ponto de atenção: ' + impeditivo);
  if (semResposta && cfgG.exigir_obrigatorias) bloqueios.push(semResposta + (semResposta === 1 ? ' etapa obrigatória ficou' : ' etapas obrigatórias ficaram') + ' sem resposta.');
  if (!interesseOk) bloqueios.push('O candidato não confirmou interesse na vaga.');
  const apto = !bloqueios.length;
  if (apto && !cfgG.agendamento_automatico) bloqueios.push('O agendamento automático está desligado nas configurações.');
  const recomendado = apto;
  const avaliacao = { criterios: criterios, nota_minima: corte, impeditivo: impeditivo || undefined, bloqueios: bloqueios.length ? bloqueios : undefined, situacao_atual: ctx.situacao || undefined, resumo: r ? limpa(r.resumo, 1200) : '', pontos_fortes: r && Array.isArray(r.pontos_fortes) ? r.pontos_fortes.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [],
    pontos_aprofundar: r && Array.isArray(r.pontos_aprofundar) ? r.pontos_aprofundar.slice(0, 5).map(function (x) { return limpa(x, 160); }) : [], em: agora(), falha: falha || undefined };
  await db.update('prequal_sessions', { score: notaFinal, resultado: recomendado ? 'recomendado' : 'revisao', recommendation: recomendado ? 'avancar' : 'talvez',
    summary: avaliacao.resumo, avaliacao: avaliacao, error: falha ? 'IA (avaliação): ' + falha : null }, { id: 'eq.' + sessao.id });
  sessao.score = notaFinal; sessao.avaliacao = avaliacao;
  // O RESUMO PARA O RECRUTADOR: curto e só com o que o candidato informou (o resto fica "Não informado")
  sessao.resumo = vg.resumoDe(sessao, candidato, avaliacao, r && r.ficha);
  try { await db.update('prequal_sessions', { resumo: sessao.resumo }, { id: 'eq.' + sessao.id }); } catch (e) { /* coluna ainda não criada: o resumo segue só nesta conversa */ }
  await db.update('candidates', { updated_at: agora() }, { id: 'eq.' + candidato.id });

  if (bloqueios.length) await registraLog('agendamento_bloqueado', sessao, { motivos: bloqueios });
  if (recomendado && !cfgG.agendamento_automatico) {
    // apto, mas quem marca é uma pessoa (configuração)
    await fala(sessao, candidato, 'Obrigada pelas informações. Nosso time vai combinar o melhor horário da entrevista com você por aqui.', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 — recomendado para entrevista (agendamento automático desligado: o recrutador combina o horário)');
    await promoveFila(sessao.fone);
    return { ok: true, nota: notaFinal, resultado: 'recomendado', sem_agendamento: true };
  }
  if (!recomendado) {
    // FORA DOS CRITÉRIOS DO AGENDAMENTO AUTOMÁTICO: ninguém é reprovado sozinho. Vai para a revisão de uma pessoa.
    await fala(sessao, candidato, 'Obrigada pelas informações, ' + (u.firstName(candidato.name) || '') + '. Vou deixar seu perfil para análise do nosso time de recrutamento.', cfgA, { semEspera: true });
    await db.update('prequal_sessions', { status: 'concluida', fase: 'revisao', finished_at: agora() }, { id: 'eq.' + sessao.id });
    await anota(candidato, falha ? 'Pré-qualificação concluída, mas a nota não pôde ser calculada — revisão do recrutador' : 'Pré-qualificação: nota ' + String(notaFinal).replace('.', ',') + '/10 (corte ' + String(corte).replace('.', ',') + ') — revisão do recrutador' + (impeditivo ? ' · ponto de atenção: ' + impeditivo : '') + (semResposta && cfgG.exigir_obrigatorias ? ' · ' + semResposta + ' etapa(s) obrigatória(s) sem resposta' : '') + (!interesseOk ? ' · interesse não confirmado' : ''));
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
  // os horários saem SEMPRE da agenda real, pelas regras do servidor (nunca no mesmo dia, só dia útil, sem data bloqueada)
  // de quem é a agenda: do recrutador responsável pela vaga (a agenda interna dele e o Google Calendar, se conectou)
  const dono = await vg.agendaPara(sessao.job_id, cfg, { sessao_id: sessao.id });
  const recusados = ctx.recusados || [];
  if (recusados.length) dono.livres = dono.livres.filter(function (h) { return recusados.indexOf(h) < 0; });
  const opcoes = escolheOpcoes(dono.livres, cfg.opcoes, motivo === 'ocupado' ? [] : ctx.oferecidos);
  ctx.recrutador_id = dono.rec ? dono.rec.id : null;
  await registraLog('agendamento_tentativa', sessao, { motivo: motivo, opcoes: opcoes.length, recrutador: dono.rec ? dono.rec.nome : null, falha: dono.falha || undefined });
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
  // confere de novo na hora H, pelas MESMAS regras: o horário ainda está livre e continua permitido?
  const ctx0 = sessao.contexto || {};
  const dono = await vg.agendaPara(sessao.job_id, cfg, { todos: true, recrutador_id: ctx0.recrutador_id || undefined, sessao_id: sessao.id });
  const livre = dono.livres.indexOf(new Date(inicio).toISOString()) >= 0;
  let evento = null;
  if (livre) {
    const linha = { candidate_id: candidato.id, job_id: sessao.job_id, session_id: sessao.id, inicio: new Date(inicio).toISOString(), duracao_min: dono.cfg.duracao,
      status: 'agendada', nota: sessao.score, origem: 'ia', criado_por: nomeDaIA(cfgA), responsavel_nome: dono.rec ? dono.rec.nome : (sessao.iniciada_por || null) };
    if (dono.rec) linha.recrutador_id = dono.rec.id;
    if (sessao.resumo) linha.resumo = sessao.resumo;
    try { evento = await db.insert('vg_entrevistas', linha); }
    catch (e) { if (!ehDuplicado(e)) throw e; }      // o banco recusou: alguém pegou primeiro
  }
  if (!evento) {
    // parecia livre e o banco recusou (outra pessoa pegou no mesmo segundo): esse horário não volta a ser oferecido a ele
    if (livre) { ctx0.recusados = (ctx0.recusados || []).concat([new Date(inicio).toISOString()]).slice(-20); sessao.contexto = ctx0; }
    await registraLog('agendamento_conflito', sessao, { inicio: new Date(inicio).toISOString(), banco: livre || undefined });
    return await oferecerHorarios(sessao, candidato, cfgA, 'ocupado');
  }
  // só daqui para baixo a entrevista EXISTE na agenda — a confirmação ao candidato vem depois de gravar
  await registraLog('entrevista_confirmada', sessao, { inicio: evento.inicio, entrevista_id: evento.id });
  const p = partesSP(inicio), hora = p.hm.slice(3) === '00' ? Number(p.hm.slice(0, 2)) + 'h' : Number(p.hm.slice(0, 2)) + 'h' + p.hm.slice(3);
  const ctx = sessao.contexto || {};
  // a entrevista vai para a agenda do recrutador no Google e ele é avisado (nada disso segura a conversa se falhar)
  try { await vg.aposAgendar(evento, candidato); } catch (e) { console.error('[vagas/aposAgendar]', e.message); }
  await db.update('prequal_sessions', { status: 'concluida', fase: 'agendada', finished_at: agora() }, { id: 'eq.' + sessao.id });
  // A JORNADA DO CANDIDATO: confirmação, cultura, Instagram, Mídia Kit e orientações — uma mensagem por vez
  const jor = await vg.jornada();
  let viagem = { ok: true };
  if (jor.passos.confirmacao.ativo) viagem = await jornada(sessao, candidato, cfgA, evento, sessao._ritmo ? sessao._ritmo.prazo + 9000 : 0, true);
  else {
    // confirmação curta (a mensagem de confirmação da jornada foi desligada nas configurações)
    const diaSemana = (DIAS[p.dia] + (p.dia >= 1 && p.dia <= 5 ? '-feira' : '')).toLowerCase();
    await falaEmDuas(sessao, candidato, 'Perfeito. Sua entrevista ficou agendada para ' + diaSemana + ', ' + p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7) + ', às ' + hora + '.',
      'Vaga: ' + ctx.vaga_titulo + '.' + (cfg.local ? ' Local: ' + String(cfg.local).replace(/[.\s]+$/, '') + '.' : '') + ' Qualquer imprevisto, pode falar comigo por aqui.', cfgA, { semEspera: true });
    viagem = await jornada(sessao, candidato, cfgA, evento, sessao._ritmo ? sessao._ritmo.prazo + 9000 : 0, true);
  }
  // o funil anda sozinho: Triagem → Entrevista (a etapa que já existia)
  const etapa = await db.selectOne('stages', { key: 'eq.entrevista', select: 'key' });
  if (etapa && candidato.stage_key === 'triagem') {
    await db.update('candidates', { stage_key: 'entrevista', updated_at: agora() }, { id: 'eq.' + candidato.id });
    await db.insert('stage_history', { candidate_id: candidato.id, from_stage: 'triagem', to_stage: 'entrevista', note: 'Entrevista agendada pela ' + nomeDaIA(cfgA) + ' para ' + rotuloDoHorario(inicio, true) });
  } else await anota(candidato, 'Entrevista agendada para ' + rotuloDoHorario(inicio, true));
  await promoveFila(sessao.fone);
  // o candidato escreveu no meio da jornada: responde a dúvida e retoma o que falta (sem repetir o que já foi)
  return { ok: true, agendou: evento.inicio, entrevista_id: evento.id, refazer: !!viagem.interrompida, cancelada: !!viagem.cancelada };
}
/* ---------------- A JORNADA DO CANDIDATO (depois de agendar) ----------------
   Cada passo é UMA mensagem, com o seu "digitando…". Cada passo tem uma ficha única:
   o que já foi entregue não sai de novo. Se o candidato escrever no meio, a jornada
   para; a dúvida é respondida e só o que ainda falta é retomado.               */
async function jornada(sessao, candidato, cfgA, entrevista, prazo, comeco) {
  // Só continua uma jornada que ESTA versão começou. Entrevista marcada antes (que já recebeu a confirmação
  // antiga) não tem a marca — e por isso nunca recebe nada repetido quando o candidato volta a escrever.
  if (comeco) await vg.marcaJornada(entrevista.id);
  else if (!(await vg.jornadaComecou(entrevista.id))) return { ok: true, enviadas: 0, completa: true };
  const j = await vg.jornada(), cfg = await config();
  const passos = vg.passosDaJornada(j, entrevista, candidato, sessao, cfg);
  // remarcou (quando isso é permitido): a confirmação sai com a data nova, mas os materiais que ele já recebeu não se repetem
  const jaRecebeu = await vg.materiaisJaEnviados(sessao.id, entrevista.id);
  let saiu = 0;
  for (const p of passos) {
    const chave = 'jor:' + entrevista.id + ':' + p.chave;
    if (p.chave !== 'confirmacao' && jaRecebeu[p.chave]) continue;
    if (await vg.jaSaiu(chave)) continue;
    if (prazo && Date.now() > prazo) return { ok: true, faltou: true, enviadas: saiu };          // o tempo do servidor acabou: o agendador continua
    const viva = await db.selectOne('prequal_sessions', { id: 'eq.' + sessao.id, select: 'modo' });
    if (viva && viva.modo === 'manual') return { ok: true, cancelada: true, enviadas: saiu };
    // um "digitando…" curto antes de cada mensagem (com as pausas zeradas nas configurações, sai direto)
    const pausa = (Number(cfg.fragmento_ate) || 0) > 0 ? { espera: saiu ? 900 : 0, digita: 2300 } : 0;
    if (!(await digita(sessao, candidato, cfgA, pausa))) return { ok: true, interrompida: true, enviadas: saiu };
    const r = await vg.umaVez(chave, 'jornada', { entrevista_id: entrevista.id }, async function () {
      const t = await fala(Object.assign({}, sessao, { _ritmo: null }), candidato, p.texto, cfgA, { pausa: 0, semEspera: true });
      if (!t.ok) return { ok: false, erro: t.erro };
      if (p.arquivo) {
        const d = await vg.mandaDocumento(candidato.phone, p.arquivo.url, p.arquivo.nome);
        if (!d.ok) return d;
        await registra(sessao.id, 'aurea', '[Arquivo enviado: ' + p.arquivo.nome + ']', { tipo: 'arquivo' });
      }
      return { ok: true };
    });
    if (r.status === 'enviado' && !r.repetido) saiu++;
  }
  return { ok: true, enviadas: saiu, completa: true };
}
// O agendador chama: jornada que ficou pela metade continua de onde parou (uma conversa por vez, nunca por cima de uma pessoa).
async function continuaJornada(entrevista) {
  const s = await db.selectOne('prequal_sessions', { id: 'eq.' + entrevista.session_id, select: '*' });
  if (!s || s.modo === 'manual' || s.fase !== 'agendada' || (s.contexto && s.contexto.pendente_desde)) return { enviadas: 0 };
  const ult = await ultimaMensagem(s.id);
  if (ult && ult.role === 'candidato') return { enviadas: 0 };                                     // ele está esperando resposta: quem responde é a conversa
  const candidato = await db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: '*' });
  if (!candidato || !(await pegaAVez(s.id))) return { enviadas: 0 };
  try { return await jornada(s, candidato, await aurea.config(), entrevista, Date.now() + 40000); }
  finally { await db.update('prequal_sessions', { travada_ate: null }, { id: 'eq.' + s.id }); }
}
// Uma mensagem do sistema para o candidato (lembrete da entrevista). Fica registrada na conversa dele.
async function avisaCandidato(sessaoId, candidato, texto) {
  const r = await send.sendWhatsApp({ to: candidato.phone, text: texto, instance: await aurea.instancia(await aurea.config()) });
  const deu = !!r && r.status === 'enviado';
  if (sessaoId) { try { await registra(sessaoId, 'aurea', texto, deu ? null : { meta: { falhou: true } }); } catch (e) { /* o lembrete saiu; o registro é só histórico */ } }
  return deu ? { ok: true } : { ok: false, erro: (r && r.error) || 'não enviado' };
}
// A conversa já terminou (agendada, em revisão, sem interesse…) e a pessoa escreveu.
async function depoisDeEncerrada(sessao, candidato, cfgA, texto) {
  const ativa = sessao.fase === 'agendada' ? (await db.select('vg_entrevistas', { session_id: 'eq.' + sessao.id, select: '*', order: 'inicio.desc' })).filter(function (e) { return e.status === 'agendada' && new Date(e.inicio).getTime() > Date.now(); })[0] : null;
  if (ativa) {
    const ia = await interpreta(cfgA, texto, [], 'A entrevista dele JÁ está agendada para ' + rotuloDoHorario(ativa.inicio, true) + '. Ele pode querer remarcar, cancelar, confirmar ou tirar uma dúvida.');
    const jor = await vg.jornada();
    if (ia && (ia.intencao === 'remarcar' || ia.intencao === 'outros_horarios') && !jor.reagendar_automatico) {
      // POLÍTICA DE NÃO REAGENDAMENTO: a IA não troca o horário. Explica, registra e passa para uma pessoa decidir.
      await fala(sessao, candidato, vg.preenche(jor.reagendamento, { primeiro_nome: u.firstName(candidato.name) || '' }), cfgA, { semEspera: true });
      try { await db.update('vg_entrevistas', { pedido_reagendar_em: agora(), updated_at: agora() }, { id: 'eq.' + ativa.id }); } catch (e) { /* coluna ainda não criada */ }
      await db.update('prequal_sessions', { error: 'O candidato pediu para reagendar a entrevista — a decisão é do recrutador.' }, { id: 'eq.' + sessao.id });
      await anota(candidato, 'Candidato pediu para reagendar a entrevista de ' + rotuloDoHorario(ativa.inicio, true) + ' — a IA não reagenda sozinha: decisão do recrutador');
      await registraLog('reagendamento_pedido', sessao, { entrevista_id: ativa.id });
      return { ok: true, pediu_reagendar: true };
    }
    if (ia && (ia.intencao === 'remarcar' || ia.intencao === 'outros_horarios')) {
      await db.update('vg_entrevistas', { status: 'remarcada', updated_at: agora() }, { id: 'eq.' + ativa.id });
      try { await vg.aposMudar(ativa, Object.assign({}, ativa, { status: 'remarcada' })); } catch (e) { /* o Google acompanha no próximo ajuste */ }
      await anota(candidato, 'Candidato pediu para remarcar a entrevista de ' + rotuloDoHorario(ativa.inicio, true));
      const ctx = sessao.contexto || {}; ctx.rodadas = 0; ctx.oferecidos = [new Date(ativa.inicio).toISOString()];
      await db.update('prequal_sessions', { contexto: ctx }, { id: 'eq.' + sessao.id }); sessao.contexto = ctx;
      return await oferecerHorarios(sessao, candidato, cfgA, 'remarcar');
    }
    if (ia && ia.intencao === 'cancelar') {
      await db.update('vg_entrevistas', { status: 'cancelada', updated_at: agora() }, { id: 'eq.' + ativa.id });
      try { await vg.aposMudar(ativa, Object.assign({}, ativa, { status: 'cancelada' })); } catch (e) { /* o Google acompanha no próximo ajuste */ }
      await db.update('prequal_sessions', { fase: 'revisao' }, { id: 'eq.' + sessao.id });
      await fala(sessao, candidato, 'Tudo bem, ' + (u.firstName(candidato.name) || '') + '. Cancelei a entrevista e avisei o time. Obrigada pelo retorno.', cfgA, { semEspera: true });
      await anota(candidato, 'Candidato cancelou a entrevista de ' + rotuloDoHorario(ativa.inicio, true) + ' — revisão do recrutador');
      return { ok: true, cancelou: true };
    }
    await fala(sessao, candidato, (ia && enxuga(ia.mensagem)) || 'Certo. Sua entrevista segue marcada para ' + rotuloDoHorario(ativa.inicio, true) + '.', cfgA, { semEspera: true });
    // a dúvida chegou no meio da jornada: depois de responder, retoma só o que ainda não foi enviado
    const resto = await jornada(sessao, candidato, cfgA, ativa, sessao._ritmo ? sessao._ritmo.prazo + 9000 : 0);
    return { ok: true, confirmou: true, refazer: !!resto.interrompida, cancelada: !!resto.cancelada };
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
    // o candidato falou por último há mais de 90 s e ninguém está respondendo (o processo foi encerrado antes de terminar)
    const esquecida = !s.travada_ate && !s.aguardando_desde && s.last_message_at && Date.now() - new Date(s.last_message_at).getTime() > 90000 && Date.now() - new Date(s.last_message_at).getTime() < 86400000;
    if (!(marcada || caiu || esquecida) || /^IA/.test(s.error || '')) continue;
    if (s.travada_ate && new Date(s.travada_ate).getTime() > Date.now()) continue;             // tem gente respondendo agora
    const ult = await ultimaMensagem(s.id);
    if (!ult || ult.role !== 'candidato') { if (marcada) { delete s.contexto.pendente_desde; await db.update('prequal_sessions', { contexto: s.contexto }, { id: 'eq.' + s.id }); } continue; }
    // conversa "esquecida": socorre UMA vez por mensagem dele (se nem assim a IA falar, fica para uma pessoa olhar)
    if (esquecida && !marcada && !caiu) {
      if (s.contexto && s.contexto.resgatada === ult.id) continue;
      s.contexto = Object.assign({}, s.contexto || {}, { resgatada: ult.id });
      await db.update('prequal_sessions', { contexto: s.contexto }, { id: 'eq.' + s.id });
    }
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
      // (o relógio da espera recomeça no MESMO carimbo: outra conferência rodando junto não pode ler "já lembrei" com a espera antiga e encerrar a conversa)
      const meu = await db.update('prequal_sessions', { followups: (Number(s.followups) || 0) + 1, aguardando_desde: agora() }, { id: 'eq.' + s.id, followups: 'eq.' + (Number(s.followups) || 0), status: 'eq.em_andamento' });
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
    // a IA volta lendo a conversa inteira (inclusive o que o RH escreveu). Se o candidato falou por último, ela já responde — sem recomeçar nada.
    const ult = await ultimaMensagem(s.id);
    if (candidato && ult && ult.role === 'candidato' && ABERTAS.indexOf(s.status) >= 0) { try { await processa(Object.assign({}, s, { modo: 'ia' }), candidato, ult.text, { semPausa: true }); } catch (e) { /* responde na próxima mensagem dele */ } }
    return { modo: 'ia' };
  }
  await db.update('prequal_sessions', { modo: 'manual', assumida_por: autor, assumida_em: agora(), aguardando_desde: null, error: /^WhatsApp/.test(s.error || '') ? s.error : null }, { id: 'eq.' + s.id });
  await anota(candidato, 'Atendimento assumido manualmente por ' + autor + ' — IA pausada');
  // a IA estava "digitando…"? o indicador some; o que ela ia mandar já não sai (ver fala)
  if (candidato) await paraDeDigitar(candidato, await aurea.config());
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
  const [msgs, evs, candidato] = await Promise.all([db.select('prequal_messages', { session_id: 'eq.' + s.id, select: '*', order: 'created_at.asc', limit: 400 }),
    db.select('vg_entrevistas', { session_id: 'eq.' + s.id, select: '*', order: 'inicio.desc' }), db.selectOne('candidates', { id: 'eq.' + s.candidate_id, select: 'id,name,phone,role_applied,stage_key' })]);
  const ev = evs.filter(function (e) { return e.status === 'agendada'; })[0] || null, st = situacao(s, ev), ctx = s.contexto || {}, et = etapasDe(s);
  return { sessao: { etapas: et.etapas, progresso: { feitas: et.feitas, total: et.total, obrigatorias_pendentes: et.obrigatorias_pendentes }, id: s.id, candidato: candidato, vaga: ctx.vaga_titulo || (candidato && candidato.role_applied) || '', situacao: st[0], rotulo: st[1], modo: s.modo || 'ia', assumida_por: s.assumida_por || null,
    nota: s.score == null ? null : Number(s.score), nota_minima: Number(ctx.nota_minima == null ? 7 : ctx.nota_minima), resultado: s.resultado || null, avaliacao: s.avaliacao || null, resumo: s.resumo || null,
    respondidas: Object.keys(ctx.respostas || {}).length, perguntas: (ctx.perguntas || []).length, iniciada_por: s.iniciada_por || '', iniciada_em: s.started_at, erro: s.error || null,
    entrevista: ev ? { id: ev.id, inicio: ev.inicio, rotulo: rotuloDoHorario(ev.inicio, true), status: ev.status } : null, pode_revisar: s.fase === 'revisao', pode_reenviar: s.status === 'erro' || (!!s.error && /^WhatsApp/.test(s.error)) },
    mensagens: msgs.map(function (m) { return { id: m.id, quem: m.role, texto: m.text, em: m.created_at, tipo: m.tipo || 'texto', audio: m.tipo === 'audio' ? { estado: (m.meta && m.meta.estado) || 'ok', segundos: (m.meta && m.meta.segundos) || null, erro: (m.meta && m.meta.erro) || null } : undefined }; }) };
}

/* ---------------- as portas (chamadas pelo api/admin.js) ---------------- */
const CONFIGURAR = ['pq_vaga_salvar', 'pq_config_salvar', 'pq_whats_salvar', 'pq_whats_conectar'];
async function rota(action, c) {
  const u2 = c.u, res = c.res, params = c.params || {}, autor = c.autor || 'senha mestra';
  const corpo = async function () { return (await u2.readBody(c.req)) || {}; };
  const diz = function (r) { if (r && r.erro) return u2.fail(res, r.status || 400, r.erro); return u2.ok(res, r || {}); };
  // Quem OPERA (iniciar, assumir, agendar) é o RH. Quem CONFIGURA (perguntas, nota de corte, agenda, número) é o Dono.
  if (CONFIGURAR.indexOf(action) >= 0 && c.papel !== 'dono') return u2.fail(res, 403, 'Só o Dono (administrador) pode mudar a configuração da pré-qualificação.');
  if (action === 'pq_painel') { try { await tique(params.conferir === '1'); await vg.agendador(); await vg.tique(); } catch (e) { /* o lembrete nunca derruba a tela */ } return diz(await painel(params)); }
  if (/^pq_(rec_|jornada|kit_|google_)/.test(action)) { const feito = await vg.rota(action, c); if (feito !== null) return feito; }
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
  if (action === 'pq_config') { const pv = audio.provedor(); return diz({ config: await config(), whatsapp: await whatsRecrutamento(), ia: !!process.env.ANTHROPIC_API_KEY, pode_configurar: c.papel === 'dono', transcricao: { pronta: !!pv, servico: pv ? pv.nome : null } }); }
  if (action === 'pq_monitor') return diz(await monitor());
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
  const quem = { papel: c.papel, uid: c.uid || null, email: c.email || '' };
  if (action === 'pq_agenda') return diz(await vg.agendaTela(params, quem));
  if (action === 'pq_entrevista_salvar') return diz(await vg.salvaEntrevista(await corpo(), autor, quem));
  return u2.fail(res, 404, 'Acao desconhecida: ' + action);
}

module.exports = {
  PADRAO: base.PADRAO, config, salvaConfig, roteiroDaVaga, listaVagas, vagaConfig, salvaVaga, horariosLivres, escolheOpcoes, escolhaSimples, rotuloDoHorario, partesSP,
  iniciar, abre, tentarDeNovo, sessaoDoTelefone, receber, receberSemTexto, receberAudio, processa, etapasDe, temEvidencia, jaDisse, emPartes, enxuga, pausaDaVez, novoRitmo, avaliar, oferecerHorarios, marcar, tique, promoveFila, assumir, enviarManual, revisar, encerrar,
  painel, detalhe, agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento, rota, situacao, jornada, continuaJornada, avisaCandidato
};
