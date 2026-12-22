// ============================================================
// WEBHOOK DO WHATSAPP (Evolution API)
// Recebe as respostas dos candidatos e entrega para a Aurea.
// Endereço: /api/webhook?k=CHAVE
// ============================================================
'use strict';

const crypto = require('crypto');
const db = require('./_lib/db');
const u = require('./_lib/util');
const aurea = require('./_lib/aurea');
const vagas = require('./_lib/vagas');
const prequal = require('./_lib/prequal');
const pqBase = require('./_lib/prequal-base');

// A vaga desta pessoa termina no WhatsApp ou no site?
// Sem vaga (ou sem a coluna preenchida) vale o de sempre: WhatsApp.
async function vagaUsaWhatsApp(candidato) {
  if (!candidato || !candidato.job_id) return true;
  try {
    const v = await vagas.porId(candidato.job_id);
    return !v || v.usa_whatsapp !== false;
  } catch (e) { return true; }
}

// chave derivada do APP_SECRET — não precisa de variável nova
function chaveWebhook() {
  const base = process.env.APP_SECRET || process.env.ADMIN_SECRET || 'start-rh';
  return crypto.createHmac('sha256', base).update('webhook-whatsapp').digest('hex').slice(0, 32);
}

// evita processar a mesma mensagem duas vezes (Evolution reenvia)
const VISTAS = new Set();
function jaVista(id) {
  if (!id) return false;
  if (VISTAS.has(id)) return true;
  VISTAS.add(id);
  if (VISTAS.size > 500) {
    const it = VISTAS.values();
    for (let i = 0; i < 250; i++) VISTAS.delete(it.next().value);
  }
  return false;
}

// A MESMA MENSAGEM PODE CHEGAR DUAS VEZES: a Evolution reenvia quando a
// resposta demora, e o servidor pode ter mais de uma copia no ar ao mesmo
// tempo. A memoria de uma copia (acima) nao basta — quem decide e o BANCO:
// cada mensagem entra em wa_recebidas uma unica vez (a chave e o
// identificador dela). Chegou de novo? O banco recusa e nada e processado.
async function jaRecebida(id, tipo) {
  if (!id) return false;
  if (jaVista(id)) return true;
  try { await db.insert('wa_recebidas', { id: String(id).slice(0, 120), tipo: tipo || null }); return false; }
  catch (e) { return pqBase.ehDuplicado(e); }      // (se a tabela ainda nao existir, vale so a memoria)
}

// RESPONDER LOGO E TRABALHAR DEPOIS: a conversa da pre-qualificacao tem
// esperas de proposito (8 s em silencio, 7 s "digitando..."). Se o webhook
// so respondesse no fim, a Evolution acharia que falhou e mandaria de novo.
// Na Vercel, o pedido pode ser encerrado e o trabalho continua ate terminar
// (waitUntil). Fora dela (testes locais), o trabalho e feito antes de responder.
function emSegundoPlano(promessa) {
  try {
    const guarda = globalThis[Symbol.for('@vercel/request-context')];
    const ctx = guarda && typeof guarda.get === 'function' ? guarda.get() : null;
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(promessa.catch(function (e) { console.error('[webhook] segundo plano', e); }));
      return true;
    }
  } catch (e) { /* sem o recurso: segue do jeito antigo */ }
  return false;
}

// ------------------------------------------------------------
// DIARIO DO WEBHOOK
// Guarda as ultimas batidas — inclusive as ignoradas. Sem isto,
// quando a Aurea nao responde, nao da para saber se a Evolution
// nao chamou ou se chamou e a gente descartou.
// ------------------------------------------------------------
const MAX_BATIDAS = 25;

async function anota(dados) {
  try {
    const reg = await db.selectOne('settings', { key: 'eq.webhook_log', select: 'value' });
    const itens = (reg && reg.value && Array.isArray(reg.value.itens)) ? reg.value.itens : [];
    itens.unshift(Object.assign({ em: new Date().toISOString() }, dados));
    await db.upsert('settings', {
      key: 'webhook_log', value: { itens: itens.slice(0, MAX_BATIDAS) }
    }, 'key');
  } catch (e) { /* diario nunca pode derrubar o webhook */ }
}

// Que tipo de coisa a pessoa mandou. Video importa: e ele que
// fecha o processo seletivo.
function tipoDaMensagem(msg) {
  if (!msg) return 'outro';
  if (msg.videoMessage || msg.ptvMessage || msg.videoMessageV2) return 'video';
  const doc = msg.documentMessage || msg.documentWithCaptionMessage;
  if (doc) {
    const mime = String((doc.message && doc.message.documentMessage && doc.message.documentMessage.mimetype) ||
      doc.mimetype || '');
    if (/^video\//i.test(mime)) return 'video';
    return 'documento';
  }
  if (msg.audioMessage) return 'audio';
  if (msg.imageMessage) return 'imagem';
  if (msg.stickerMessage) return 'figurinha';
  if (msg.conversation || msg.extendedTextMessage) return 'texto';
  return 'outro';
}

function extrairTexto(msg) {
  if (!msg) return '';
  if (typeof msg.conversation === 'string') return msg.conversation;
  if (msg.extendedTextMessage && msg.extendedTextMessage.text) return msg.extendedTextMessage.text;
  if (msg.imageMessage && msg.imageMessage.caption) return msg.imageMessage.caption;
  if (msg.videoMessage && msg.videoMessage.caption) return msg.videoMessage.caption;
  if (msg.buttonsResponseMessage && msg.buttonsResponseMessage.selectedDisplayText) {
    return msg.buttonsResponseMessage.selectedDisplayText;
  }
  if (msg.listResponseMessage && msg.listResponseMessage.title) return msg.listResponseMessage.title;
  return '';
}

module.exports = async function handler(req, res) {
  u.setBaseFromReq(req);

  const params = (req.query && Object.keys(req.query).length)
    ? req.query
    : Object.fromEntries(new URL(req.url, 'http://x').searchParams.entries());

  // A Evolution reenvia em caso de erro, então respondemos 200 quase sempre.
  const responder = function (payload) { return u.json(res, 200, payload); };

  // O AGENDADOR DAS VAGAS (o banco chama a cada 10 minutos, com a chave dele): agenda dos recrutadores
  // pelo WhatsApp, lembretes ao candidato e a jornada que ficou pela metade. Não é mensagem do WhatsApp.
  if (params.vg_tique) {
    try {
      const r = await require('./_lib/vg-recrutadores').tiquePorChave(params.vg_tique, process.env.VG_RELOGIO_TESTE === '1' ? params.agora : undefined);
      // A AGENDA DA PROSPECÇÃO pega carona no mesmo relógio (mesma chave): acerta as reuniões com a Agenda Comercial
      // e manda os lembretes. Se falhar, não atrapalha o que as Vagas já fizeram.
      if (r && !r.erro) { try { r.prospeccao = await require('./_lib/pr-agenda').tique({ agora: process.env.VG_RELOGIO_TESTE === '1' ? params.agora : undefined }); } catch (e) { console.error('[prospeccao/tique]', e.message); } }
      return u.json(res, r && r.erro ? (r.status || 400) : 200, r && r.erro ? { ok: false, error: r.erro } : Object.assign({ ok: true }, r));
    } catch (e) { console.error('[vagas/tique]', e.message); return u.json(res, 200, { ok: false, error: 'falhou' }); }
  }

  // O RELÓGIO DOS AGENTES DE IA (o banco chama de minuto em minuto, só quando há tarefa vencida na fila):
  // é ele que faz o Suporte e o Head responderem na hora marcada. Mesma chave do agendador das Vagas.
  if (params.ia_tique) {
    try {
      const r = await require('./_lib/ia-atendimento').tiquePorChave(params.ia_tique, process.env.VG_RELOGIO_TESTE === '1' ? params.agora : undefined);
      return u.json(res, r && r.erro ? (r.status || 400) : 200, r && r.erro ? { ok: false, error: r.erro } : Object.assign({ ok: true }, r));
    } catch (e) { console.error('[agentes/tique]', e.message); return u.json(res, 200, { ok: false, error: 'falhou' }); }
  }

  if (params.k !== chaveWebhook()) {
    // Grava mesmo assim: e exatamente o sintoma de APP_SECRET trocado.
    await anota({ decisao: 'chave invalida', chave_recebida: String(params.k || '').slice(0, 8) + '…' });
    return u.json(res, 401, { ok: false, error: 'chave invalida' });
  }
  if (req.method === 'GET') {
    return responder({ ok: true, servico: 'webhook whatsapp da Aurea', pronto: true });
  }

  let body;
  try { body = await u.readBody(req); } catch (e) { return responder({ ok: true, ignorado: 'corpo invalido' }); }

  try {
    const evento = body.event || body.Event || '';
    const d0 = body.data || body.Data || body;
    const k0 = d0.key || {};
    const de0 = String(k0.remoteJid || d0.remoteJid || '').split('@')[0];

    async function descarta(motivo) {
      await anota({ decisao: motivo, evento: evento || '(sem evento)', de: de0, de_mim: !!k0.fromMe });
      return responder({ ok: true, ignorado: motivo });
    }

    if (evento && evento.replace('.', '_').toLowerCase().indexOf('messages_upsert') < 0) {
      return descarta('evento ' + evento);
    }

    // AGENTES DE IA: tudo o que chega pelos números dos agentes (conexões "agente-…") é do atendimento nos grupos.
    // Fica aqui, ANTES do resto, para nunca cair no fluxo de recrutamento — e porque o agente precisa ver até as
    // próprias mensagens (é assim que ele sabe o que o time já disse no grupo).
    const instanciaIa = String(body.instance || body.instanceName || '');
    if (instanciaIa.indexOf('agente-') === 0) {
      try { return responder({ ok: true, resultado: await require('./_lib/ia-atendimento').recebe(instanciaIa, d0) }); }
      catch (e) { console.error('[agentes/recebe]', e.message); return responder({ ok: true, erro: 'agentes' }); }
    }

    const d = d0;
    const key = k0;
    if (key.fromMe) return descarta('mensagem nossa');

    const jid = String(key.remoteJid || d.remoteJid || '');
    if (jid.indexOf('@g.us') >= 0) return descarta('mensagem de grupo');
    if (jid.indexOf('@broadcast') >= 0) return descarta('status');

    const tipo = tipoDaMensagem(d.message);
    if (await jaRecebida(key.id, tipo)) {
      await pqBase.registraLog('duplicada_bloqueada', null, { onde: 'webhook', tipo: tipo, final_do_numero: de0.slice(-4) });
      return descarta('repetida');
    }

    const texto = String(extrairTexto(d.message) || '').trim();
    const tail = u.phoneTail(jid.split('@')[0]);

    // PRÉ-QUALIFICAÇÃO DA TRIAGEM: áudio/foto sem texto no meio da conversa.
    // Áudio é transcrito e respondido. Foto/figurinha: a IA pede para a pessoa escrever.
    if (!texto && tipo !== 'video' && tail) {
      const daTriagem = await conversaDaTriagem(tail);
      // AUDIO: a IA ouve (transcreve) e responde ao conteudo. Vale tambem depois de agendada (ele pode pedir para remarcar por audio).
      if (daTriagem && tipo === 'audio') {
        await anota({ decisao: 'pre-qualificacao (audio)', evento: evento, de: de0, tipo: tipo, quem: daTriagem.candidato.name });
        const ouvindo = prequal.receberAudio(daTriagem.sessao, daTriagem.candidato, d, String(body.instance || body.instanceName || ''));
        if (emSegundoPlano(ouvindo)) return responder({ ok: true, aceito: true });
        return responder({ ok: true, resultado: await ouvindo });
      }
      if (daTriagem && daTriagem.sessao.status === 'em_andamento') {
        await anota({ decisao: 'pre-qualificacao (sem texto)', evento: evento, de: de0, tipo: tipo, quem: daTriagem.candidato.name });
        return responder({ ok: true, resultado: await prequal.receberSemTexto(daTriagem.sessao, daTriagem.candidato, tipo) });
      }
    }
    // Video sem legenda nao pode ser descartado: e a entrega do candidato.
    if (!texto && tipo !== 'video') return descarta('sem texto');

    if (!tail) return descarta('telefone invalido');

    const achados = await db.select('candidates', {
      phone_digits: 'like.*' + tail, archived: 'eq.false',
      order: 'created_at.desc', select: '*', limit: 5
    });

    // Número que não se cadastrou na landing. A regra do funil é clara:
    // a Aurea só fala com quem preencheu o formulário. Quem chega solto
    // fica registrado aqui para alguém do time olhar, e nada é enviado.
    if (!achados.length) {
      await anota({
        decisao: 'sem cadastro na landing', evento: evento, de: de0, texto: texto.slice(0, 60)
      });
      return responder({ ok: true, ignorado: 'sem cadastro na landing' });
    }

    // PRÉ-QUALIFICAÇÃO DA TRIAGEM: se o recrutador iniciou a conversa pela
    // Triagem, é ela quem recebe a resposta (com a vaga e o contexto dela).
    // Quem não tem conversa da Triagem segue igualzinho a antes.
    if (texto) {
      const daTriagem = await prequal.sessaoDoTelefone(achados);
      if (daTriagem) {
        await anota({ decisao: 'pre-qualificacao', evento: evento, de: de0, tipo: tipo, texto: texto.slice(0, 60), quem: daTriagem.candidato.name });
        const conversando = prequal.receber(daTriagem.sessao, daTriagem.candidato, texto, { chegou: Date.now() });
        if (emSegundoPlano(conversando)) return responder({ ok: true, aceito: true });
        return responder({ ok: true, resultado: await conversando });
      }
    }

    // se houver mais de um, prioriza quem tem conversa aberta
    let candidato = achados[0];
    let sessaoAberta = null;
    const ABERTAS = ['em_andamento', 'escolhendo_vaga'];
    for (const c of achados) {
      const sessoes = await db.select('prequal_sessions', {
        candidate_id: 'eq.' + c.id, order: 'started_at.desc', select: '*', limit: 5
      });
      const s = sessoes.filter(function (x) { return ABERTAS.indexOf(x.status) >= 0; })[0];
      if (s) { candidato = c; sessaoAberta = s; break; }
    }

    // ainda estava decidindo qual vaga quer
    await anota({
      decisao: 'entregue', evento: evento, de: de0, tipo: tipo,
      texto: texto.slice(0, 60) || '(' + tipo + ')', quem: candidato.name
    });

    if (sessaoAberta && sessaoAberta.status === 'escolhendo_vaga') {
      const r = await aurea.receberEscolhaDeVaga(candidato, sessaoAberta, texto);
      return responder({ ok: true, resultado: r });
    }

    // ---- quem veio da landing ----
    // Primeira mensagem: dispara as perguntas e o pedido do vídeo.
    // Depois disso: a Aurea conversa, tira dúvidas, e só fecha quando
    // recebe as respostas E o vídeo.
    // Só entra aqui se a vaga dela for de WhatsApp. Vaga marcada para
    // terminar no site não dispara vídeo nem pré-qualificação — se a
    // pessoa chamar assim mesmo, cai no fluxo normal e a Aurea conversa.
    if (candidato.source === 'landing' && await vagaUsaWhatsApp(candidato)) {
      const r = candidato.wa_sequencia_em
        ? await aurea.acompanharDaLanding(candidato, texto, tipo)
        : await aurea.receberDaLanding(candidato);
      return responder({ ok: true, resultado: r });
    }

    // ---- os outros seguem no fluxo antigo, com a Aurea conversando ----
    const r = sessaoAberta
      ? await aurea.receber(candidato, texto)
      : await aurea.receberSemConversa(candidato, texto);
    return responder({ ok: true, resultado: r });
  } catch (e) {
    console.error('[webhook]', e);
    await anota({ decisao: 'erro', erro: e.message });
    return responder({ ok: true, erro: e.message });
  }
};

// Este telefone está numa conversa de pré-qualificação iniciada pela Triagem?
async function conversaDaTriagem(tail) {
  const achados = await db.select('candidates', {
    phone_digits: 'like.*' + tail, archived: 'eq.false',
    order: 'created_at.desc', select: '*', limit: 5
  });
  return achados.length ? await prequal.sessaoDoTelefone(achados) : null;
}

module.exports.chaveWebhook = chaveWebhook;
