'use strict';
/* ============================================================
   CONTRATOS — ENVIO AUTOMÁTICO E RÉGUA DE ACOMPANHAMENTO

   O que mora aqui:
     - as mensagens (WhatsApp e e-mail) do contrato, com os textos
       que a administração pode trocar em Contratos → Configurações;
     - o envio SEM REPETIÇÃO: cada mensagem tem uma "ficha" única
       por contrato + signatário + canal + etapa (tabela ct_envios).
       A ficha é criada ANTES de enviar; se ela já existe, não envia
       de novo. Se um canal falhou, só ele é tentado outra vez;
     - a régua: um lembrete por dia útil, até o limite configurado,
       só para quem ainda não assinou;
     - o "tique": a função que o agendador chama de tempos em tempos.
       Ela não depende de ninguém estar com o painel aberto.

   ETAPAS
     0        envio inicial do contrato
     1..N     lembretes (N = "quantidade máxima", 7 por padrão)
     80       "recebemos a sua assinatura" (faltam outras partes)
     90       contrato concluído (cópia final)
     100+     reenvio manual feito por alguém no painel
   ============================================================ */

const db = require('./db');
const u = require('./util');
const send = require('./send');

const ct = function () { return require('./contratos'); };      // sob demanda: os dois arquivos se conhecem
const FUSO = 'America/Sao_Paulo';
const TENTATIVAS = 3;
const HORA_LIMITE = 20;                                         // depois disso não se manda lembrete a ninguém

const PADRAO = {
  ativo: true, intervalo: 1, maximo: 7, hora: 10, whatsapp: true, email: true,
  msg_inicial: 'Olá, {{cliente_primeiro_nome}}! Tudo bem?\n\nSeu contrato com a Start Digital está disponível para assinatura.\n\nAcesse o link abaixo para conferir e assinar:\n\n{{link_assinatura}}\n\nQualquer dúvida, estamos à disposição.',
  lembretes: [
    'Olá, {{cliente_primeiro_nome}}!\n\nSeu contrato com a Start ainda está aguardando assinatura.\n\nSegue o link para concluir:\n\n{{link_assinatura}}',
    'Olá, {{cliente_primeiro_nome}}!\n\nPassando para lembrar que seu contrato está disponível para assinatura.\n\n{{link_assinatura}}',
    '{{cliente_primeiro_nome}}, tudo bem?\n\nIdentificamos que sua assinatura ainda está pendente. Precisa de alguma ajuda para concluir?\n\n{{link_assinatura}}',
    'Olá, {{cliente_primeiro_nome}}!\n\nSeu contrato com a Start segue disponível. A assinatura é feita pelo celular e leva poucos minutos:\n\n{{link_assinatura}}',
    '{{cliente_primeiro_nome}}, tudo certo por aí?\n\nSe ficou alguma dúvida sobre o contrato, é só responder esta mensagem que a nossa equipe ajuda.\n\nO link para assinar continua o mesmo:\n\n{{link_assinatura}}',
    'Olá, {{cliente_primeiro_nome}}!\n\nEstamos com tudo pronto para começar. Falta apenas a sua assinatura no contrato:\n\n{{link_assinatura}}',
    'Olá, {{cliente_primeiro_nome}}!\n\nSeu contrato com a Start continua aguardando assinatura.\n\nSegue novamente o link para conclusão:\n\n{{link_assinatura}}\n\nCaso tenha alguma dúvida, nossa equipe está à disposição.'
  ],
  msg_recebida: '{{cliente_primeiro_nome}}, recebemos a sua assinatura. Obrigado!\n\nAssim que todas as partes assinarem, você recebe aqui a cópia final do contrato.',
  msg_final: '{{cliente_primeiro_nome}}, seu contrato com a Start foi concluído com sucesso!\n\nVocê pode acessar sua cópia assinada pelo link abaixo:\n\n{{link_documento_final}}\n\nSeja bem-vindo à Start Digital!',
  email_inicial: {
    assunto: '{{cliente_primeiro_nome}}, seu contrato com a Start está disponível',
    corpo: 'Olá, {{cliente_primeiro_nome}}!\n\nSeu contrato referente à contratação de nossos serviços está disponível para assinatura eletrônica.\n\nPara acessar o documento, clique no botão abaixo.',
    botao: 'REVISAR E ASSINAR CONTRATO',
    depois: 'Após a conclusão, você receberá uma cópia do documento assinado.\n\nAtenciosamente,\nEquipe Start Digital'
  },
  email_lembrete: {
    assunto: 'Lembrete: seu contrato com a Start aguarda assinatura',
    corpo: 'Olá, {{cliente_primeiro_nome}}!\n\nIdentificamos que seu contrato ainda está aguardando assinatura eletrônica.\n\nClique abaixo para acessar o documento e concluir o processo.',
    botao: 'ASSINAR MEU CONTRATO',
    depois: 'Caso tenha alguma dúvida, entre em contato com nossa equipe.\n\nAtenciosamente,\nStart Digital'
  },
  email_final: {
    assunto: '{{cliente_primeiro_nome}}, seu contrato com a Start foi concluído',
    corpo: 'Olá, {{cliente_primeiro_nome}}!\n\nSeu contrato com a Start foi concluído com sucesso, com a assinatura de todas as partes.\n\nA cópia assinada segue em anexo. Você também pode acessá-la pelo botão abaixo.',
    botao: 'ACESSAR MEU CONTRATO',
    depois: 'Seja bem-vindo à Start Digital!\n\nAtenciosamente,\nEquipe Start Digital'
  },
  // feriados nacionais de data fixa; a administração acrescenta os móveis e os locais
  feriados: [
    { data: '2026-01-01', todo_ano: true, motivo: 'Confraternização Universal' }, { data: '2026-04-21', todo_ano: true, motivo: 'Tiradentes' },
    { data: '2026-05-01', todo_ano: true, motivo: 'Dia do Trabalho' }, { data: '2026-09-07', todo_ano: true, motivo: 'Independência' },
    { data: '2026-10-12', todo_ano: true, motivo: 'Nossa Senhora Aparecida' }, { data: '2026-11-02', todo_ano: true, motivo: 'Finados' },
    { data: '2026-11-15', todo_ano: true, motivo: 'Proclamação da República' }, { data: '2026-11-20', todo_ano: true, motivo: 'Consciência Negra' },
    { data: '2026-12-25', todo_ano: true, motivo: 'Natal' }
  ]
};
const CAMPOS_MSG = ['cliente_primeiro_nome', 'link_assinatura', 'link_documento_final'];

function agoraIso() { return new Date().toISOString(); }
function texto(v, max) { return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max); }
function inteiro(v, min, max, padrao) { const n = Math.round(Number(v)); return n >= min && n <= max ? n : padrao; }

/* ---------------- a configuração (com os padrões pedidos) ---------------- */
function normaliza(v) {
  v = v && typeof v === 'object' ? v : {};
  const c = {
    ativo: v.ativo !== false, intervalo: inteiro(v.intervalo, 1, 5, PADRAO.intervalo), maximo: inteiro(v.maximo, 1, 10, PADRAO.maximo),
    hora: inteiro(v.hora, 7, 19, PADRAO.hora), whatsapp: v.whatsapp !== false, email: v.email !== false,
    msg_inicial: texto(v.msg_inicial, 1500) || PADRAO.msg_inicial, msg_recebida: texto(v.msg_recebida, 1500) || PADRAO.msg_recebida, msg_final: texto(v.msg_final, 1500) || PADRAO.msg_final
  };
  const lista = Array.isArray(v.lembretes) ? v.lembretes : [];
  c.lembretes = PADRAO.lembretes.map(function (p, i) { return texto(lista[i], 1500) || p; });
  ['email_inicial', 'email_lembrete', 'email_final'].forEach(function (k) {
    const e = v[k] && typeof v[k] === 'object' ? v[k] : {}, p = PADRAO[k];
    c[k] = { assunto: texto(e.assunto, 160) || p.assunto, corpo: texto(e.corpo, 3000) || p.corpo, botao: texto(e.botao, 60) || p.botao, depois: e.depois === undefined ? p.depois : texto(e.depois, 2000) };
  });
  c.feriados = (Array.isArray(v.feriados) ? v.feriados : PADRAO.feriados).filter(function (f) { return f && /^\d{4}-\d{2}-\d{2}$/.test(String(f.data || '')); })
    .map(function (f) { return { data: f.data, todo_ano: f.todo_ano === true, motivo: texto(f.motivo, 80) }; }).slice(0, 200);
  return c;
}
// Confere o que a administração quer salvar. Devolve { erro } ou { valor } (a configuração inteira, já arrumada).
function confere(atual, patch) {
  patch = patch && typeof patch === 'object' ? patch : {};
  const n = function (k, min, max, nome) {
    if (patch[k] === undefined) return '';
    const v = Number(patch[k]);
    return Number.isInteger(v) && v >= min && v <= max ? '' : nome + ' vai de ' + min + ' a ' + max + '.';
  };
  const erro = n('intervalo', 1, 5, 'O intervalo (em dias úteis)') || n('maximo', 1, 10, 'A quantidade de lembretes') || n('hora', 7, 19, 'O horário de envio');
  if (erro) return { erro: erro };
  if (patch.whatsapp === false && patch.email === false) return { erro: 'Deixe pelo menos um canal ligado (WhatsApp ou e-mail).' };
  // um texto que perdeu o link não serve para nada: o cliente não teria por onde assinar
  const semLink = function (t, campo) { return t !== undefined && String(t).trim() && String(t).indexOf('{{' + campo + '}}') < 0; };
  if (semLink(patch.msg_inicial, 'link_assinatura')) return { erro: 'A mensagem inicial precisa ter {{link_assinatura}} — é por ele que o cliente assina.' };
  if (Array.isArray(patch.lembretes) && patch.lembretes.some(function (t) { return semLink(t, 'link_assinatura'); })) return { erro: 'Todo lembrete precisa ter {{link_assinatura}}.' };
  if (semLink(patch.msg_final, 'link_documento_final')) return { erro: 'A mensagem do contrato concluído precisa ter {{link_documento_final}}.' };
  const estranho = JSON.stringify(patch).match(/\{\{\s*([a-z_]+)\s*\}\}/g);
  const fora = (estranho || []).map(function (x) { return x.replace(/[{}\s]/g, ''); }).filter(function (x) { return CAMPOS_MSG.indexOf(x) < 0; })[0];
  if (fora) return { erro: 'Campo desconhecido nas mensagens: {{' + fora + '}}. Use só ' + CAMPOS_MSG.map(function (x) { return '{{' + x + '}}'; }).join(', ') + '.' };
  if (patch.feriados !== undefined) {
    if (!Array.isArray(patch.feriados) || patch.feriados.some(function (f) { return !f || !/^\d{4}-\d{2}-\d{2}$/.test(String(f.data || '')) || isNaN(new Date(f.data + 'T12:00:00Z').getTime()); })) return { erro: 'Confira as datas dos feriados.' };
    const visto = {};
    patch.feriados = patch.feriados.filter(function (f) { const k = (f.todo_ano ? f.data.slice(5) : f.data); if (visto[k]) return false; visto[k] = true; return true; })
      .sort(function (a, b) { return a.data.slice(5) < b.data.slice(5) ? -1 : (a.data.slice(5) > b.data.slice(5) ? 1 : (a.data < b.data ? -1 : 1)); });
  }
  return { valor: normaliza(Object.assign({}, atual, patch)) };
}

/* ---------------- relógio e dias úteis (sempre no horário de São Paulo) ---------------- */
// O relógio pode ser adiantado SÓ nos testes locais (CT_RELOGIO_TESTE=1). Em produção vale a hora de verdade.
function relogio(forcado) {
  const d = forcado && process.env.CT_RELOGIO_TESTE === '1' && !isNaN(new Date(forcado).getTime()) ? new Date(forcado) : new Date();
  const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
  return { dia: p.year + '-' + p.month + '-' + p.day, hora: Number(p.hour), iso: d.toISOString(), ms: d.getTime() };
}
function diaDe(iso) { return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
function maisDia(dia, n) { const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function feriado(dia, cfg) { return (cfg.feriados || []).some(function (f) { return f.todo_ano ? f.data.slice(5) === dia.slice(5) : f.data === dia; }); }
function diaUtil(dia, cfg) { const s = new Date(dia + 'T12:00:00Z').getUTCDay(); return s !== 0 && s !== 6 && !feriado(dia, cfg); }
// quantos dias úteis existem DEPOIS de "de" até "ate" (contando "ate")
function uteisEntre(de, ate, cfg) { let n = 0; for (let d = maisDia(de, 1), i = 0; d <= ate && i < 400; d = maisDia(d, 1), i++) if (diaUtil(d, cfg)) n++; return n; }
function proximoUtil(dia, cfg, passos) { let d = dia; for (let i = 0, n = 0; n < (passos || 1) && i < 400; i++) { d = maisDia(d, 1); if (diaUtil(d, cfg)) n++; } return d; }

/* ---------------- as mensagens ---------------- */
function preenche(t, vars) { return String(t || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, function (_, k) { return vars[k] == null ? '' : String(vars[k]); }); }
function h(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function paragrafos(t, cor) { return String(t || '').split(/\n{2,}/).filter(function (x) { return x.trim(); }).map(function (x) { return '<p class="txt" style="margin:0 0 14px;font-size:15px;line-height:1.6;color:' + cor + '">' + h(x.trim()).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
// O e-mail do contrato: o raio e o nome da Start no alto, o texto, um botão grande e o rodapé.
function emailHtml(o) {
  const fonte = '-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif', base = u.appUrl();
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>' + h(o.assunto) + '</title>' +
    '<style>@media (max-width:620px){.env{padding:12px !important}.bloco{padding:26px 22px !important}}@media (prefers-color-scheme:dark){.bg{background:#0b0d12 !important}.cartao{background:#151922 !important}.txt{color:#e8ebf2 !important}.txt2{color:#9aa3b5 !important}.fio{border-color:#2a3040 !important}}</style></head>' +
    '<body class="bg" style="margin:0;padding:0;background:#eef1f6"><div style="display:none;max-height:0;overflow:hidden">' + h(String(o.corpo || '').replace(/\s+/g, ' ').slice(0, 110)) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="bg" style="background:#eef1f6"><tr><td class="env" align="center" style="padding:28px 16px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="cartao" style="max-width:560px;background:#ffffff;border-radius:16px;font-family:' + fonte + '">' +
    '<tr><td class="bloco" style="padding:30px 36px 8px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
      (base ? '<td style="padding-right:10px"><img src="' + h(base) + '/icone-192.png" width="36" height="36" alt="" style="display:block;border-radius:9px"></td>' : '') +
      '<td class="txt" style="font-size:18px;font-weight:700;letter-spacing:-.01em;color:#12151c">StartDigital</td></tr></table></td></tr>' +
    '<tr><td class="bloco" style="padding:18px 36px 6px">' + paragrafos(o.corpo, '#232936') + '</td></tr>' +
    (o.url ? '<tr><td class="bloco" align="center" style="padding:8px 36px 22px"><a href="' + h(o.url) + '" style="display:inline-block;background:#4f5bd5;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:.04em;padding:15px 28px;border-radius:12px">' + h(o.botao || 'ABRIR') + '</a>' +
      '<div class="txt2" style="margin-top:14px;font-size:12px;line-height:1.5;color:#6b7385;word-break:break-all">Se o botão não abrir, copie este endereço:<br>' + h(o.url) + '</div></td></tr>' : '') +
    (o.depois ? '<tr><td class="bloco" style="padding:0 36px 14px">' + paragrafos(o.depois, '#232936') + '</td></tr>' : '') +
    '<tr><td class="bloco fio txt2" style="padding:16px 36px 26px;border-top:1px solid #e3e7ef;font-size:12px;line-height:1.55;color:#6b7385">Mensagem automática do sistema de contratos da Start Digital. Assinatura eletrônica com registro de data, hora e código de integridade do documento.' +
      (o.parar ? '<br>Não quer mais receber estes lembretes? <a href="' + h(o.parar) + '" style="color:#6b7385">Parar de receber</a>.' : '') + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}
function emailTexto(o) { return o.corpo + (o.url ? '\n\n' + (o.botao || 'Abrir') + ':\n' + o.url : '') + (o.depois ? '\n\n' + o.depois : '') + (o.parar ? '\n\nPara não receber mais lembretes: ' + o.parar : ''); }

// E-mail direto no Resend (o mesmo serviço do resto do sistema), para poder levar o PDF em anexo.
async function mandaEmail(o) {
  const chave = process.env.RESEND_API_KEY;
  if (!chave) return { status: 'falhou', erro: 'RESEND_API_KEY nao configurada' };
  const corpo = { from: process.env.MAIL_FROM || 'StartDigital <onboarding@resend.dev>', to: [o.para], subject: o.assunto || '(sem assunto)', text: o.texto || '', html: o.html || undefined };
  if (process.env.MAIL_BCC) corpo.bcc = [process.env.MAIL_BCC];
  if (o.anexos && o.anexos.length) corpo.attachments = o.anexos.map(function (a) { return { filename: a.nome, content: a.arquivo.toString('base64') }; });
  try {
    const res = await fetch((process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '') + '/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const dados = await res.json().catch(function () { return {}; });
    if (!res.ok) return { status: 'falhou', erro: String((dados && (dados.message || dados.name)) || ('HTTP ' + res.status)).slice(0, 200) };
    return { status: 'enviado' };
  } catch (e) { return { status: 'falhou', erro: String(e.message).slice(0, 200) }; }
}
async function instanciaZap() {
  try { const w = await db.selectOne('settings', { key: 'eq.whatsapp', select: 'value' }); return (w && w.value && w.value.instance) || process.env.EVOLUTION_INSTANCE || ''; }
  catch (e) { return process.env.EVOLUTION_INSTANCE || ''; }
}
async function mandaZap(para, txt) {
  try { const r = await send.sendWhatsApp({ to: para, text: txt, instance: await instanciaZap() }); return { status: r.status === 'enviado' ? 'enviado' : 'falhou', erro: r.error ? String(r.error).slice(0, 200) : null }; }
  catch (e) { return { status: 'falhou', erro: String(e.message).slice(0, 200) }; }
}

/* ---------------- o envio sem repetição ---------------- */
// o: { c, a, canal, etapa, dia, destino, envia }   envia() devolve { status: 'enviado'|'falhou', erro }
// Devolve { status, repetido }. "repetido" = já havia sido tratado antes; nada saiu agora.
async function despacha(o) {
  const chave = { contrato_id: 'eq.' + o.c.id, assinatura_id: 'eq.' + o.a.id, canal: 'eq.' + o.canal, etapa: 'eq.' + o.etapa };
  let ficha = null;
  try { ficha = await db.insert('ct_envios', { contrato_id: o.c.id, assinatura_id: o.a.id, canal: o.canal, etapa: o.etapa, dia: o.dia, status: 'enviando', tentativas: 1, criado_em: agoraIso(), atualizado_em: agoraIso() }); }
  catch (e) {
    const ja = await db.selectOne('ct_envios', Object.assign({ select: '*' }, chave));
    if (!ja) return { status: 'falhou', erro: String(e.message).slice(0, 200) };
    if (ja.status === 'enviado' || ja.status === 'sem_destino') return { status: ja.status, repetido: true };
    // falhou (ou ficou "enviando" porque o servidor caiu no meio): tenta de novo SÓ este canal, com calma e com limite
    const parado = Date.now() - new Date(ja.atualizado_em).getTime();
    if ((Number(ja.tentativas) || 1) >= TENTATIVAS || parado < (ja.status === 'enviando' ? 10 : 4) * 60000) return { status: ja.status === 'enviando' ? 'falhou' : ja.status, repetido: true };
    ficha = await db.update('ct_envios', { status: 'enviando', tentativas: (Number(ja.tentativas) || 1) + 1, atualizado_em: agoraIso() }, { id: 'eq.' + ja.id, tentativas: 'eq.' + ja.tentativas, status: 'eq.' + ja.status });
    if (!ficha) return { status: 'falhou', repetido: true };                 // outra chamada pegou primeiro
  }
  if (!o.destino) { await db.update('ct_envios', { status: 'sem_destino', atualizado_em: agoraIso() }, { id: 'eq.' + ficha.id }); return { status: 'sem_destino' }; }
  let r;
  try { r = await o.envia(); } catch (e) { r = { status: 'falhou', erro: String(e.message).slice(0, 200) }; }
  await db.update('ct_envios', { status: r.status, erro: r.erro || null, atualizado_em: agoraIso() }, { id: 'eq.' + ficha.id });
  return r;
}

// Para quem vai cada coisa. Cliente: WhatsApp e e-mail do contrato. Signatário da Start: o e-mail do login dele.
async function contatoDe(c, a) {
  if (a.tipo === 'cliente') return { nome: u.firstName(c.responsavel || c.cliente_nome), whatsapp: c.whatsapp || '', email: c.email || '' };
  let email = '';
  try { const p = a.user_id ? await db.selectOne('panel_users', { id: 'eq.' + a.user_id, select: 'email,active' }) : null; if (p && p.active !== false) email = p.email || ''; } catch (e) { /* sem e-mail: fica sem destino */ }
  return { nome: u.firstName(a.nome), whatsapp: '', email: email };
}
function linkDe(c, a, urlCliente) { return a.tipo === 'cliente' ? urlCliente : u.appUrl() + '/admin#contrato=' + c.id; }

// Manda UMA etapa a UM signatário pelos canais ligados. Devolve { whatsapp: status, email: status }.
async function mandaEtapa(c, a, etapa, o) {
  const cfg = o.cfg, contato = await contatoDe(c, a), url = linkDe(c, a, o.url), saida = {};
  const vars = { cliente_primeiro_nome: contato.nome, link_assinatura: url, link_documento_final: o.url_final || url };
  const zap = etapa === 0 || etapa >= 100 ? cfg.msg_inicial : (etapa === 80 ? cfg.msg_recebida : (etapa === 90 ? cfg.msg_final : cfg.lembretes[Math.min(etapa, cfg.lembretes.length) - 1]));
  const modelo = etapa === 0 || etapa >= 100 ? cfg.email_inicial : (etapa === 90 ? cfg.email_final : cfg.email_lembrete);
  const canais = (o.canais || ['whatsapp', 'email']).filter(function (k) { return cfg[k] !== false || o.forcar; });
  for (const canal of canais) {
    if (canal === 'whatsapp') {
      if (a.tipo !== 'cliente') continue;                                    // signatário da Start é avisado por e-mail
      saida.whatsapp = (await despacha({ c: c, a: a, canal: 'whatsapp', etapa: etapa, dia: o.dia, destino: contato.whatsapp,
        envia: function () { return mandaZap(contato.whatsapp, preenche(zap, vars)); } })).status;
    } else {
      const eh80 = etapa === 80;
      const m = { assunto: preenche(eh80 ? 'Recebemos a sua assinatura' : modelo.assunto, vars), corpo: preenche(eh80 ? cfg.msg_recebida : modelo.corpo, vars),
        botao: eh80 ? '' : modelo.botao, url: eh80 ? '' : (etapa === 90 ? vars.link_documento_final : url), depois: eh80 ? 'Atenciosamente,\nEquipe Start Digital' : preenche(modelo.depois, vars),
        parar: a.tipo === 'cliente' && etapa >= 1 && etapa < 80 && o.url ? o.url + '?parar=1' : '' };
      saida.email = (await despacha({ c: c, a: a, canal: 'email', etapa: etapa, dia: o.dia, destino: contato.email,
        envia: function () { return mandaEmail({ para: contato.email, assunto: m.assunto, texto: emailTexto(m), html: emailHtml(m), anexos: o.anexos }); } })).status;
    }
  }
  return saida;
}
function resumoEnvio(r) {
  const um = function (rot, s) { return s === undefined ? '' : rot + ': ' + (s === 'enviado' ? 'enviado' : (s === 'sem_destino' ? 'sem contato' : 'NÃO enviado')); };
  return [um('WhatsApp', r.whatsapp), um('e-mail', r.email)].filter(Boolean).join('; ');
}

/* ---------------- os momentos do contrato ---------------- */
// DIA 0: o contrato acabou de nascer. Manda pelos dois canais e liga a régua.
async function envioInicial(c, url, autor) {
  const cfg = (await ct().config()).automacao, t = relogio(), ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: '*', order: 'ordem.asc' });
  const cliente = ass.filter(function (a) { return a.tipo === 'cliente'; })[0];
  const envio = {};
  if (cliente) {
    // o primeiro envio sai pelos DOIS canais, mesmo que um esteja desligado para os lembretes
    const r = await mandaEtapa(c, cliente, 0, { cfg: cfg, url: url, dia: t.dia, forcar: true });
    ['email', 'whatsapp'].forEach(function (k) { if (r[k] !== undefined) envio[k] = { status: r[k] === 'enviado' ? 'enviado' : (r[k] === 'sem_destino' ? 'sem_destino' : 'falhou'), em: agoraIso() }; });
    await ct().evento(c.id, 'envio', 'Contrato enviado ao cliente — ' + resumoEnvio(r), autor);
  }
  const regua = cfg.ativo ? { ativa: true, inicio: agoraIso(), por: autor || 'sistema' } : null;
  await db.update('ct_contratos', { envio: envio, regua: regua, updated_at: agoraIso() }, { id: 'eq.' + c.id });
  if (regua) await ct().evento(c.id, 'regua', 'Acompanhamento automático iniciado: um lembrete por dia útil, até ' + cfg.maximo + ', enquanto a assinatura estiver pendente', 'sistema');
  return envio;
}
// Reenvio pedido por alguém no painel (o link já é o novo). Fica no histórico como etapa 100, 101…
async function reenvio(c, url, canais, autor) {
  const cfg = (await ct().config()).automacao, t = relogio();
  const cliente = await db.selectOne('ct_assinaturas', { contrato_id: 'eq.' + c.id, tipo: 'eq.cliente', select: '*' });
  if (!cliente) return c.envio || {};
  const antes = await db.select('ct_envios', { contrato_id: 'eq.' + c.id, etapa: 'gte.100', select: 'etapa' });
  const etapa = 100 + antes.reduce(function (m, x) { return Math.max(m, Number(x.etapa) - 99); }, 0);
  const r = await mandaEtapa(c, cliente, etapa, { cfg: cfg, url: url, dia: t.dia, canais: canais, forcar: true });
  const envio = Object.assign({}, c.envio || {});
  ['email', 'whatsapp'].forEach(function (k) { if (r[k] !== undefined) envio[k] = { status: r[k] === 'enviado' ? 'enviado' : (r[k] === 'sem_destino' ? 'sem_destino' : 'falhou'), em: agoraIso() }; });
  await db.update('ct_contratos', { envio: envio, updated_at: agoraIso() }, { id: 'eq.' + c.id });
  await ct().evento(c.id, 'envio', 'Link reenviado por ' + (autor || 'senha mestra') + ' — ' + resumoEnvio(r), autor);
  return envio;
}
async function encerra(contratoId, motivo, quem) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + contratoId, select: 'id,regua' });
  if (!c || !c.regua || !c.regua.ativa) return false;
  await db.update('ct_contratos', { regua: Object.assign({}, c.regua, { ativa: false, pausada: false, motivo: motivo, encerrada_em: agoraIso(), manual: motivo === 'limite' }) }, { id: 'eq.' + c.id });
  const NOME = { assinado: 'todas as assinaturas pendentes foram registradas', limite: 'limite de lembretes atingido sem assinatura — acompanhamento manual da closer', cancelado: 'contrato cancelado', substituido: 'contrato substituído por nova versão', pedido: 'o signatário pediu para não receber mais lembretes', desligado: 'automação desligada nas configurações' };
  await ct().evento(c.id, 'regua', 'Acompanhamento automático encerrado: ' + (NOME[motivo] || motivo), quem || 'sistema');
  return true;
}
// O cliente assinou, mas ainda falta alguém da Start: avisa que a assinatura chegou.
async function assinaturaRecebida(c, a) {
  const cfg = (await ct().config()).automacao;
  return mandaEtapa(c, a, 80, { cfg: cfg, url: '', dia: relogio().dia, forcar: true });
}
// TODOS assinaram: a cópia final vai por e-mail (com o PDF em anexo) e por WhatsApp (com o link seguro).
async function entregaFinal(c, urlFinal, arquivo) {
  const cfg = (await ct().config()).automacao;
  const cliente = await db.selectOne('ct_assinaturas', { contrato_id: 'eq.' + c.id, tipo: 'eq.cliente', select: '*' });
  await encerra(c.id, 'assinado');
  if (!cliente) return {};
  const r = await mandaEtapa(c, cliente, 90, { cfg: cfg, url: urlFinal, url_final: urlFinal, dia: relogio().dia, forcar: true, anexos: arquivo ? [{ nome: c.codigo + '.pdf', arquivo: arquivo }] : null });
  await ct().evento(c.id, 'copia_final', 'Cópia final enviada ao cliente — ' + resumoEnvio(r), 'sistema');
  return r;
}

/* ---------------- pausar, retomar, parar ---------------- */
async function comando(id, acao, autor) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + String(id || '').slice(0, 60), select: '*' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!autor.gestor && !(autor.membro && autor.membro.id === c.closer_id)) return { erro: 'Esse contrato não é seu.', status: 403 };
  const quem = autor.nome || 'senha mestra', r = c.regua || {};
  if (acao === 'pausar') {
    if (!r.ativa) return { erro: 'O acompanhamento automático não está ativo neste contrato.' };
    if (r.pausada) return { ok: true };
    await db.update('ct_contratos', { regua: Object.assign({}, r, { pausada: true, pausada_por: quem, pausada_em: agoraIso() }) }, { id: 'eq.' + c.id });
    await ct().evento(c.id, 'regua', 'Acompanhamento automático pausado por ' + quem, quem);
    return { ok: true };
  }
  if (acao === 'retomar') {
    if (c.status !== 'aguardando') return { erro: 'Só dá para acompanhar um contrato que ainda espera assinatura.' };
    if (r.ativa && !r.pausada) return { ok: true };
    const cfg = (await ct().config()).automacao;
    const feitos = new Set((await db.select('ct_envios', { contrato_id: 'eq.' + c.id, select: 'etapa' })).map(function (e) { return Number(e.etapa); }).filter(function (e) { return e >= 1 && e < 80; })).size;
    if (!r.ativa && feitos >= cfg.maximo) return { erro: 'Os ' + cfg.maximo + ' lembretes automáticos deste contrato já foram enviados. Para insistir, use "Reenviar link".' };
    // contrato antigo (de antes da automação) ou régua já encerrada: começa a contar de hoje
    const nova = r.ativa ? Object.assign({}, r, { pausada: false, retomada_em: agoraIso() }) : { ativa: true, inicio: r.inicio || agoraIso(), retomada_em: agoraIso(), por: quem };
    await db.update('ct_contratos', { regua: nova }, { id: 'eq.' + c.id });
    await ct().evento(c.id, 'regua', 'Acompanhamento automático ' + (r.ativa ? 'retomado' : 'ligado') + ' por ' + quem, quem);
    return { ok: true };
  }
  return { erro: 'Ação desconhecida.' };
}
// O próprio cliente pediu para parar (link no rodapé do e-mail). Só para os lembretes: o contrato continua valendo.
async function parar(token) {
  const c = await ct().porToken(token);
  if (!c) return { erro: 'Este link não vale mais.', status: 404 };
  if (await encerra(c.id, 'pedido', c.responsavel)) return { ok: true, parou: true };
  return { ok: true, parou: false };
}

/* ---------------- o tique: o que o agendador chama ---------------- */
let ULTIMO = 0;
// o: { agora (só em teste), forca }.  Devolve um resumo do que fez.
async function tique(o) {
  o = o || {};
  const saida = { rodou: false, contratos: 0, lembretes: 0, repetidos: 0, encerrados: 0 };
  // freio: uma rodada a cada 3 minutos basta (o agendador e o painel podem chamar ao mesmo tempo)
  if (!o.forca && !o.agora) {
    if (Date.now() - ULTIMO < 180000) return saida;
    ULTIMO = Date.now();
    try {
      const m = await db.selectOne('settings', { key: 'eq.contratos_tique', select: 'value' });
      if (m && m.value && Date.now() - new Date(m.value.em).getTime() < 180000) return saida;
      await db.upsert('settings', { key: 'contratos_tique', value: { em: agoraIso() } }, 'key');
    } catch (e) { /* sem a marca: roda assim mesmo — o envio já é protegido contra repetição */ }
  }
  const cfg = (await ct().config()).automacao, t = relogio(o.agora);
  saida.rodou = true;
  const abertos = (await db.select('ct_contratos', { status: 'eq.aguardando', select: '*' })).filter(function (c) { return c.regua && c.regua.ativa; });
  const dentro = diaUtil(t.dia, cfg) && t.hora >= cfg.hora && t.hora < HORA_LIMITE;
  for (const c of abertos) {
    saida.contratos++;
    const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: '*', order: 'ordem.asc' });
    const pend = ass.filter(function (a) { return a.status !== 'assinado'; });
    if (!pend.length) { if (await encerra(c.id, 'assinado')) saida.encerrados++; continue; }
    if (!cfg.ativo || c.regua.pausada) continue;                             // desligada nas configurações ou pausada: não manda nada, mas não perde a conta
    const envios = await db.select('ct_envios', { contrato_id: 'eq.' + c.id, select: '*' });
    const lemb = envios.filter(function (e) { return e.etapa >= 1 && e.etapa < 80; });
    const feitas = Array.from(new Set(lemb.map(function (e) { return Number(e.etapa); })));
    const ultimoDia = lemb.reduce(function (m, e) { return e.dia > m ? e.dia : m; }, diaDe(c.regua.inicio));
    // o link que vai na mensagem: o mesmo já enviado; se venceu, nasce um novo (o vencido não abria mais mesmo)
    let url = c.expira_em && new Date(c.expira_em).getTime() < t.ms ? null : ct().linkAtual(c);
    const garanteLink = async function () { if (!url) { url = (await ct().novoLink(c.id, (await ct().config()).validade_dias)).url; await ct().evento(c.id, 'link_novo', 'Novo link de assinatura gerado pelo acompanhamento automático (o anterior venceu)', 'sistema'); } return url; };
    const manda = async function (etapa, soFalhas) {
      let algum = false; const partes = [];
      for (const a of pend) {
        // antes de cada disparo: a pessoa ainda não assinou MESMO?
        const agora = await db.selectOne('ct_assinaturas', { id: 'eq.' + a.id, select: 'status' });
        if (!agora || agora.status === 'assinado') continue;
        let canais = null;
        if (soFalhas) {
          canais = envios.filter(function (e) { return e.assinatura_id === a.id && Number(e.etapa) === etapa && (e.status === 'falhou' || e.status === 'enviando'); }).map(function (e) { return e.canal; });
          if (!canais.length) continue;
        }
        const r = await mandaEtapa(c, a, etapa, { cfg: cfg, url: await garanteLink(), dia: t.dia, canais: canais });
        if (r.whatsapp === 'enviado' || r.email === 'enviado') algum = true;
        if (resumoEnvio(r)) partes.push(u.firstName(a.nome) + ' — ' + resumoEnvio(r));
      }
      return { algum: algum, partes: partes };
    };
    // 1) um canal falhou hoje? repete só ele (o envio inicial, a qualquer hora do mesmo dia; lembrete, só no horário)
    const falhasHoje = Array.from(new Set(envios.filter(function (e) { return e.dia === t.dia && e.etapa < 80 && (e.status === 'falhou' || e.status === 'enviando') && (Number(e.tentativas) || 1) < TENTATIVAS; }).map(function (e) { return Number(e.etapa); })));
    for (const etapa of falhasHoje) {
      if (etapa >= 1 && !dentro) continue;
      const r = await manda(etapa, true);
      if (r.algum) { saida.repetidos++; await ct().evento(c.id, 'lembrete', (etapa === 0 ? 'Envio inicial' : 'Lembrete ' + etapa) + ' repetido no canal que havia falhado — ' + r.partes.join(' · '), 'sistema'); }
    }
    if (!dentro) continue;
    // 2) já deu o limite? passa para o acompanhamento manual (sem cancelar o contrato)
    if (feitas.length >= cfg.maximo) { if (t.dia > ultimoDia && await encerra(c.id, 'limite')) saida.encerrados++; continue; }
    // 3) é dia de lembrete? no máximo um por dia útil — os dias perdidos NÃO se acumulam
    if (uteisEntre(ultimoDia, t.dia, cfg) < cfg.intervalo) continue;
    const etapa = feitas.length + 1;
    const r = await manda(etapa, false);
    if (r.partes.length) { saida.lembretes++; await ct().evento(c.id, 'lembrete', 'Lembrete ' + etapa + ' de ' + cfg.maximo + ' — ' + r.partes.join(' · '), 'sistema'); }
  }
  if (saida.lembretes || saida.repetidos || saida.encerrados) { try { await require('./meta').avisa('ct'); } catch (e) { /* aviso da tela é opcional */ } }
  return saida;
}
// O endereço e o segredo que o agendador do banco usa para chamar o tique. Ficam no banco (não em variável de ambiente).
async function agendador() {
  const base = u.appUrl();
  let v = {};
  try { const r = await db.selectOne('settings', { key: 'eq.contratos_cron', select: 'value' }); if (r && r.value) v = r.value; } catch (e) { return null; }
  if (v.k && (v.url === base || !base || /localhost|127\.0\.0\.1/.test(base))) return v;
  const novo = { k: v.k || require('crypto').randomBytes(24).toString('hex'), url: base && !/localhost|127\.0\.0\.1/.test(base) ? base : (v.url || base) };
  try { await db.upsert('settings', { key: 'contratos_cron', value: novo }, 'key'); } catch (e) { /* tenta na próxima */ }
  return novo;
}
async function tiquePorChave(k, agora) {
  const v = await agendador();
  if (!v || !v.k || !u.safeEqual(String(k || ''), v.k)) return { erro: 'Chave inválida.', status: 403 };
  return tique({ agora: agora });
}

/* ---------------- o que a tela do contrato mostra ---------------- */
function acompanhamento(c, ass, envios, cfg, agora) {
  const r = c.regua || null, t = relogio(agora);
  const cliente = ass.filter(function (a) { return a.tipo === 'cliente'; })[0];
  const lemb = envios.filter(function (e) { return e.etapa >= 1 && e.etapa < 80; });
  const feitas = Array.from(new Set(lemb.map(function (e) { return Number(e.etapa); }))).length;
  const ult = envios.slice().sort(function (a, b) { return a.atualizado_em < b.atualizado_em ? 1 : -1; });
  const doCanal = function (canal) {
    const e = ult.filter(function (x) { return x.canal === canal && (!cliente || x.assinatura_id === cliente.id); })[0];
    return e ? { status: e.status === 'enviando' ? 'falhou' : e.status, em: e.atualizado_em, etapa: e.etapa } : null;
  };
  const status = !r ? 'sem' : (r.ativa ? (r.pausada ? 'pausada' : 'ativa') : 'encerrada');
  let proximo = null;
  if (status === 'ativa' && cfg.ativo && feitas < cfg.maximo) {
    const base = lemb.reduce(function (m, e) { return e.dia > m ? e.dia : m; }, diaDe(r.inicio));
    let dia = proximoUtil(base, cfg, cfg.intervalo);
    if (dia < t.dia || (dia === t.dia && t.hora >= HORA_LIMITE)) dia = diaUtil(t.dia, cfg) && t.hora < HORA_LIMITE ? t.dia : proximoUtil(t.dia, cfg, 1);
    proximo = { dia: dia, hora: cfg.hora, hoje: dia === t.dia, amanha: dia === maisDia(t.dia, 1) };
  }
  const nomeDe = {}; ass.forEach(function (a) { nomeDe[a.id] = a.nome; });
  return {
    status: status, motivo: r && !r.ativa ? (r.motivo || '') : '', manual: !!(r && r.manual), pausada_por: r && r.pausada ? (r.pausada_por || '') : '',
    enviados: feitas, maximo: cfg.maximo, ultimo_em: ult.length ? ult[0].atualizado_em : null, proximo: proximo,
    canais: { whatsapp: doCanal('whatsapp'), email: doCanal('email') }, desligada: !cfg.ativo,
    historico: ult.map(function (e) { return { etapa: Number(e.etapa), canal: e.canal, quem: nomeDe[e.assinatura_id] || '', status: e.status === 'enviando' ? 'falhou' : e.status, em: e.atualizado_em, tentativas: Number(e.tentativas) || 1 }; })
  };
}

module.exports = {
  PADRAO, CAMPOS_MSG, normaliza, confere, relogio, diaDe, diaUtil, uteisEntre, proximoUtil, maisDia, preenche, emailHtml,
  despacha, envioInicial, reenvio, encerra, assinaturaRecebida, entregaFinal, comando, parar, tique, tiquePorChave, agendador, acompanhamento
};
