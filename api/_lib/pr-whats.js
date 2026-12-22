'use strict';
/* ============================================================
   PROSPECÇÃO — MEUS WHATSAPPS
   ------------------------------------------------------------
   Os números de WhatsApp usados para prospectar. Cada número é
   uma "conexão" criada no servidor do WhatsApp (Evolution) e
   ligada pelo QR code, como no WhatsApp Web.

   TRÊS CUIDADOS QUE MANDAM AQUI:

   1. ESTE MÓDULO SÓ MEXE NO QUE É DELE. Toda conexão criada aqui
      nasce com o nome começando em "prosp-" e fica registrada na
      tabela pr_whatsapps. Nenhuma função daqui encosta numa
      conexão com outro nome — a do RH, a da IA de recrutamento e
      a dos avisos ficam intocadas.

   2. O ESTADO VEM DO SERVIDOR, NÃO DA NOSSA MEMÓRIA. "Conectado"
      só aparece quando o servidor do WhatsApp diz que está. Se o
      servidor não responde, a tela avisa e mostra o último estado
      conhecido, sem inventar.

   3. O NÚMERO NINGUÉM DIGITA. O telefone de cada conexão é lido
      do servidor depois que o QR code é escaneado.

   A API Oficial (Meta) entra numa etapa própria; aqui ela aparece
   como "ainda não configurada".
   ============================================================ */
const crypto = require('crypto');
const db = require('./db');
const u = require('./util');
const send = require('./send');

const PREFIXO = 'prosp-';
const TIPOS = { conexao: 'Conexão por QR code', oficial: 'API Oficial (Meta)' };
const ESTADOS = { aguardando: 'Aguardando o QR code', conectado: 'Conectado', desconectado: 'Desconectado', ausente: 'Não existe no servidor' };
// o que o servidor do WhatsApp responde → o nosso estado
const DO_SERVIDOR = { open: 'conectado', connecting: 'aguardando', close: 'desconectado', closed: 'desconectado' };

function agora() { return new Date().toISOString(); }
function limpa(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
function idDe(v) { return eUuid(v) ? String(v) : '00000000-0000-0000-0000-000000000000'; }
function semAcento(v) { return String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); }
function paraTela(w) {
  return { id: w.id, apelido: w.apelido, tipo: w.tipo, tipo_nome: TIPOS[w.tipo] || w.tipo, numero: w.numero || '', estado: w.estado, estado_nome: ESTADOS[w.estado] || w.estado, estado_em: w.estado_em,
    conectado_em: w.conectado_em || null, responsavel_id: w.responsavel_id || null, criado_por: w.criado_por || '', criado_em: w.created_at };
}

/* ---------------- a conversa com o servidor do WhatsApp ---------------- */
// A mensagem de erro da Evolution vem em formatos diferentes conforme a versão: junta o que for texto.
function erroDe(data, status) {
  const achata = function (x) {
    if (x === null || x === undefined) return '';
    if (typeof x === 'string') return x;
    if (Array.isArray(x)) return x.map(achata).filter(Boolean).join(' | ');
    if (typeof x === 'object') return achata(x.response !== undefined ? x.response : (x.message !== undefined ? x.message : x.error));
    return String(x);
  };
  return limpa(achata(data), 240) || ('HTTP ' + status);
}
async function evo(caminho, opts) {
  const e = await send.carregaEvo();
  if (!e.base || !e.key) return { ok: false, status: 0, semServidor: true, erro: 'O servidor do WhatsApp ainda não está configurado (Ajustes → WhatsApp).' };
  opts = opts || {};
  const corta = new AbortController(), t = setTimeout(function () { corta.abort(); }, opts.espera || 15000);
  try {
    const r = await fetch(e.base + caminho, { method: opts.method || 'GET', headers: { apikey: e.key, 'Content-Type': 'application/json' }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: corta.signal });
    const texto = await r.text();
    let data = null;
    if (texto) { try { data = JSON.parse(texto); } catch (x) { data = texto.slice(0, 300); } }
    return { ok: r.ok, status: r.status, data: data, erro: r.ok ? '' : erroDe(data, r.status) };
  } catch (x) {
    return { ok: false, status: 0, foraDoAr: true, erro: x.name === 'AbortError' ? 'o servidor do WhatsApp demorou demais para responder' : 'não consegui falar com o servidor do WhatsApp' };
  } finally { clearTimeout(t); }
}
// Todas as conexões que existem no servidor (as nossas e as dos outros módulos): nome, estado e número.
async function doServidor() {
  const r = await evo('/instance/fetchInstances', { espera: 12000 });
  if (!r.ok) return { ok: false, semServidor: !!r.semServidor, erro: r.erro, lista: [] };
  const arr = Array.isArray(r.data) ? r.data : ((r.data && r.data.instances) || null);
  if (!Array.isArray(arr)) return { ok: false, erro: 'o servidor do WhatsApp respondeu de um jeito que não entendi', lista: [] };
  return { ok: true, lista: arr.map(function (it) {
    const i = (it && it.instance) || it || {};
    // o número conectado vem em campos diferentes conforme a versão da Evolution
    const cru = i.ownerJid || i.owner || i.number || i.wuid || (i.profile && i.profile.wuid) || '';
    return { nome: i.instanceName || i.name || '', estado: String(i.connectionStatus || i.status || i.state || '').toLowerCase(), numero: String(cru).split('@')[0].replace(/\D/g, '') };
  }).filter(function (i) { return i.nome; }) };
}
// a figura do QR code às vezes vem sem o começo que o navegador precisa para mostrar
function figura(b64) { const t = String(b64 || ''); return !t ? null : (t.indexOf('data:') === 0 ? t : 'data:image/png;base64,' + t); }
// só deixa passar conexão que é deste módulo (a trava contra mexer na do RH por engano)
function nossa(w) { return !!(w && w.tipo === 'conexao' && w.instancia && w.instancia.indexOf(PREFIXO) === 0); }

async function auditoria(autor, acao, alvo, detalhe) {
  try { await db.insert('audit_log', { user_id: autor.uid || null, user_name: autor.nome, user_email: autor.email || '', action: acao, target: alvo || null, detail: detalhe || {} }); }
  catch (e) { console.error('[prospeccao/whatsapp]', e.message); }
}
async function linha(id) { return db.selectOne('pr_whatsapps', { id: 'eq.' + idDe(id), excluido_em: 'is.null', select: '*' }); }
// grava o estado novo só quando mudou (e marca a hora em que conectou)
async function guardaEstado(w, estado, numero) {
  const muda = {};
  if (estado && estado !== w.estado) { muda.estado = estado; muda.estado_em = agora(); if (estado === 'conectado') muda.conectado_em = agora(); }
  if (numero && numero !== w.numero) muda.numero = numero;
  if (!Object.keys(muda).length) return w;
  muda.updated_at = agora();
  try { return (await db.update('pr_whatsapps', muda, { id: 'eq.' + w.id })) || Object.assign(w, muda); } catch (e) { return Object.assign(w, muda); }
}

/* ---------------- a lista ---------------- */
async function lista(c) {
  let rows = await db.select('pr_whatsapps', { excluido_em: 'is.null', select: '*', order: 'created_at.asc', limit: 500 });
  const serv = await doServidor(), porNome = {};
  serv.lista.forEach(function (i) { porNome[i.nome] = i; });
  if (serv.ok) {
    // acerta o que mudou desde a última olhada (alguém desconectou pelo celular, por exemplo)
    const antes = rows;
    const depois = await u.emParalelo(rows, 6, async function (w) {
      if (!nossa(w)) return w;
      const i = porNome[w.instancia];
      return guardaEstado(w, i ? (DO_SERVIDOR[i.estado] || 'desconectado') : 'ausente', i && i.estado === 'open' ? i.numero : '');
    });
    rows = antes.map(function (w, k) { return depois[k] && !depois[k].falhou ? depois[k] : w; });
  }
  // o mesmo telefone ligado em duas conexões: uma derruba a outra. Avisa em qual.
  const apelidoDe = {};
  rows.forEach(function (w) { if (w.instancia) apelidoDe[w.instancia] = w.apelido; });
  const donos = {};
  serv.lista.forEach(function (i) { if (i.estado === 'open' && i.numero) (donos[i.numero] = donos[i.numero] || []).push(i.nome); });
  const pessoas = c.pessoas ? await c.pessoas() : [];
  const numeros = rows.map(function (w) {
    const t = paraTela(w), outros = (w.estado === 'conectado' && w.numero && donos[w.numero] ? donos[w.numero] : []).filter(function (n) { return n !== w.instancia; });
    if (outros.length) t.repetido_em = outros.map(function (n) { return apelidoDe[n] || 'outra área do sistema'; });
    return t;
  });
  const conta = function (f) { return numeros.filter(f).length; };
  return { numeros: numeros, pessoas: pessoas, tipos: TIPOS,
    servidor: { configurado: !serv.semServidor, ok: serv.ok, erro: serv.ok ? '' : serv.erro, total: serv.ok ? serv.lista.length : null },
    resumo: { total: numeros.length, conectados: conta(function (n) { return n.estado === 'conectado'; }), aguardando: conta(function (n) { return n.estado === 'aguardando'; }),
      parados: conta(function (n) { return n.estado === 'desconectado' || n.estado === 'ausente'; }) },
    oficial: { configurada: false } };
}

/* ---------------- criar uma conexão ---------------- */
async function responsavelValido(id, c) {
  if (!id) return { id: null };
  if (!eUuid(id)) return { erro: 'Responsável inválido.' };
  const p = (c.pessoas ? await c.pessoas() : []).filter(function (x) { return x.id === id; })[0];
  return p ? { id: p.id } : { erro: 'Essa pessoa não tem acesso à Prospecção.' };
}
async function apelidoLivre(apelido, menosId) {
  const todos = await db.select('pr_whatsapps', { excluido_em: 'is.null', select: 'id,apelido' });
  return !todos.some(function (w) { return w.id !== menosId && semAcento(w.apelido) === semAcento(apelido); });
}
async function criar(body, autor, c) {
  const b = body || {}, apelido = limpa(b.apelido, 60);
  if (b.tipo === 'oficial') return { erro: 'A API Oficial ainda não está configurada neste sistema. Por enquanto, use a conexão por QR code.' };
  if (!apelido) return { erro: 'Dê um nome para este número (ex.: Prospecção 01).' };
  if (!(await apelidoLivre(apelido, null))) return { erro: 'Já existe um número chamado "' + apelido + '". Escolha outro nome.', status: 409 };
  const resp = await responsavelValido(b.responsavel_id, c);
  if (resp.erro) return resp;
  const e = await send.carregaEvo();
  if (!e.base || !e.key) return { erro: 'O servidor do WhatsApp ainda não está configurado (Ajustes → WhatsApp).' };
  const pedaco = semAcento(apelido).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'numero';
  const instancia = PREFIXO + pedaco + '-' + crypto.randomBytes(3).toString('hex');
  let w;
  try { w = await db.insert('pr_whatsapps', { apelido: apelido, tipo: 'conexao', instancia: instancia, estado: 'aguardando', estado_em: agora(), responsavel_id: resp.id, criado_por: autor.nome, created_at: agora(), updated_at: agora() }); }
  catch (x) { if (x.status === 409 || /duplicate|23505/i.test(x.message)) return { erro: 'Já existe um número com esse nome.', status: 409 }; throw x; }
  const r = await evo('/instance/create', { method: 'POST', body: { instanceName: instancia, qrcode: true, integration: 'WHATSAPP-BAILEYS' }, espera: 25000 });
  if (!r.ok) {
    // não nasceu no servidor: a linha sai, para a lista não mostrar um número que não existe
    try { await db.remove('pr_whatsapps', { id: 'eq.' + w.id }); } catch (x) { /* fica como "não existe no servidor" e dá para remover pela tela */ }
    return { erro: 'O servidor do WhatsApp não criou a conexão: ' + r.erro + '. Se você já tem muitas conexões, pode ser o limite do seu plano.', status: r.foraDoAr ? 502 : 400 };
  }
  await auditoria(autor, 'prospeccao_whatsapp_criado', apelido, {});
  const q = (r.data && r.data.qrcode) || {};
  return { ok: true, numero: paraTela(w), qr: b.sem_qr ? null : figura(q.base64), codigo: b.sem_qr ? null : (q.pairingCode || null) };
}

/* ---------------- QR code, estado, renomear, desconectar, remover ---------------- */
async function qr(body) {
  const w = await linha((body || {}).id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  if (!nossa(w)) return { erro: 'Este número não é uma conexão por QR code.' };
  const nome = encodeURIComponent(w.instancia);
  let r = await evo('/instance/connect/' + nome, { espera: 25000 });
  if (r.status === 404) {
    // a conexão sumiu do servidor (apagada por lá): cria de novo com o mesmo nome
    r = await evo('/instance/create', { method: 'POST', body: { instanceName: w.instancia, qrcode: true, integration: 'WHATSAPP-BAILEYS' }, espera: 25000 });
    if (r.ok) r.data = (r.data && r.data.qrcode) || {};
  }
  if (!r.ok) return { erro: 'Não consegui gerar o QR code: ' + r.erro + '.', status: r.foraDoAr ? 502 : 400 };
  const d = r.data || {};
  if (d.instance && d.instance.state === 'open') { const s = await estado({ id: w.id }); return Object.assign({ ja_conectado: true }, s); }
  await guardaEstado(w, 'aguardando', '');
  const base64 = figura(d.base64 || (d.qrcode && d.qrcode.base64));
  if (!base64) return { erro: 'O servidor do WhatsApp não devolveu o QR code. Tente de novo em alguns segundos.' };
  return { ok: true, qr: base64, codigo: d.pairingCode || (d.qrcode && d.qrcode.pairingCode) || null };
}
async function estado(params) {
  let w = await linha((params || {}).id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  if (!nossa(w)) return { ok: true, numero: paraTela(w) };
  const r = await evo('/instance/connectionState/' + encodeURIComponent(w.instancia), { espera: 10000 });
  if (r.status === 404) return { ok: true, numero: paraTela(await guardaEstado(w, 'ausente', '')) };
  if (!r.ok) return { ok: true, numero: paraTela(w), sem_resposta: true, aviso: r.erro };       // mostra o último estado conhecido, dizendo que é o último
  const cru = String((r.data && r.data.instance && (r.data.instance.state || r.data.instance.connectionStatus)) || '').toLowerCase();
  const novo = DO_SERVIDOR[cru] || 'desconectado';
  let numero = '', repetido = [];
  if (novo === 'conectado') {
    // o telefone só aparece na lista geral do servidor
    const serv = await doServidor();
    const eu = serv.lista.filter(function (i) { return i.nome === w.instancia; })[0];
    numero = (eu && eu.numero) || '';
    if (numero) repetido = serv.lista.filter(function (i) { return i.nome !== w.instancia && i.estado === 'open' && i.numero === numero; }).map(function (i) { return i.nome; });
  }
  w = await guardaEstado(w, novo, numero);
  const t = paraTela(w);
  if (repetido.length) {
    const nossos = await db.select('pr_whatsapps', { instancia: 'in.(' + repetido.join(',') + ')', excluido_em: 'is.null', select: 'instancia,apelido' });
    t.repetido_em = repetido.map(function (n) { const a = nossos.filter(function (x) { return x.instancia === n; })[0]; return a ? a.apelido : 'outra área do sistema'; });
  }
  return { ok: true, numero: t };
}
async function salvar(body, autor, c) {
  const b = body || {}, w = await linha(b.id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  const muda = { updated_at: agora() };
  if (b.apelido !== undefined) {
    const apelido = limpa(b.apelido, 60);
    if (!apelido) return { erro: 'O nome não pode ficar em branco.' };
    if (!(await apelidoLivre(apelido, w.id))) return { erro: 'Já existe um número chamado "' + apelido + '".', status: 409 };
    muda.apelido = apelido;
  }
  if (b.responsavel_id !== undefined) { const r = await responsavelValido(b.responsavel_id, c); if (r.erro) return r; muda.responsavel_id = r.id; }
  const nova = await db.update('pr_whatsapps', muda, { id: 'eq.' + w.id });
  return { ok: true, numero: paraTela(nova || Object.assign(w, muda)) };
}
async function desconectar(body, autor) {
  const w = await linha((body || {}).id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  if (!nossa(w)) return { erro: 'Este número não é uma conexão por QR code.' };
  const r = await evo('/instance/logout/' + encodeURIComponent(w.instancia), { method: 'DELETE' });
  if (!r.ok && r.status !== 404) {
    // a Evolution responde erro quando a conexão já estava fechada: confere o estado de verdade antes de reclamar
    const s = await evo('/instance/connectionState/' + encodeURIComponent(w.instancia), { espera: 10000 });
    const cru = String((s.data && s.data.instance && (s.data.instance.state || s.data.instance.connectionStatus)) || '').toLowerCase();
    if (!s.ok || cru === 'open') return { erro: 'Não consegui desconectar: ' + r.erro + '.', status: r.foraDoAr ? 502 : 400 };
  }
  const nova = await guardaEstado(w, r.status === 404 ? 'ausente' : 'desconectado', '');
  await auditoria(autor, 'prospeccao_whatsapp_desconectado', w.apelido, { numero: w.numero || null });
  return { ok: true, numero: paraTela(nova) };
}
async function remover(body, autor) {
  const w = await linha((body || {}).id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  if (nossa(w)) {
    await evo('/instance/logout/' + encodeURIComponent(w.instancia), { method: 'DELETE' });       // se já estava fechada, tudo bem
    const r = await evo('/instance/delete/' + encodeURIComponent(w.instancia), { method: 'DELETE' });
    // 404 = já não existia no servidor, que é o que queríamos
    if (!r.ok && r.status !== 404) return { erro: 'Não consegui apagar a conexão no servidor do WhatsApp: ' + r.erro + '. O número continua na lista.', status: r.foraDoAr ? 502 : 400 };
  }
  await db.update('pr_whatsapps', { excluido_em: agora(), updated_at: agora(), estado: 'desconectado', estado_em: agora() }, { id: 'eq.' + w.id });
  await auditoria(autor, 'prospeccao_whatsapp_removido', w.apelido, { numero: w.numero || null });
  return { ok: true };
}
// Uma mensagem de teste, para conferir que o número está mesmo enviando.
async function testar(body, autor) {
  const b = body || {}, w = await linha(b.id);
  if (!w) return { erro: 'Número não encontrado.', status: 404 };
  if (!nossa(w)) return { erro: 'Este número não é uma conexão por QR code.' };
  const para = u.normalizePhone(b.telefone);
  if (!para || para.length < 12) return { erro: 'Informe o telefone que vai receber o teste, com DDD.' };
  const s = await estado({ id: w.id });
  if (!s.numero || s.numero.estado !== 'conectado') return { erro: 'Este número não está conectado. Leia o QR code primeiro.' };
  const r = await send.sendWhatsApp({ instance: w.instancia, to: para, text: 'Teste do número "' + w.apelido + '" — Prospecção Start. Se você recebeu, está tudo certo.' });
  if (r.status !== 'enviado') return { erro: 'O teste não saiu: ' + (r.error || 'o servidor do WhatsApp recusou o envio') + '.', status: 502 };
  await auditoria(autor, 'prospeccao_whatsapp_teste', w.apelido, {});
  return { ok: true };
}

/* ---------------- as portas (chamadas pelo prospeccao.js) ---------------- */
const LEITURA = ['pr_wa_lista', 'pr_wa_estado'];
const ACOES = ['pr_wa_lista', 'pr_wa_estado', 'pr_wa_criar', 'pr_wa_qr', 'pr_wa_salvar', 'pr_wa_desconectar', 'pr_wa_remover', 'pr_wa_testar'];
async function rota(action, c) {
  const res = c.res, autor = c.autor;
  const diz = function (r) { if (r && r.erro) return u.fail(res, r.status || 400, r.erro); return u.ok(res, r || {}); };
  if (ACOES.indexOf(action) < 0) return u.fail(res, 404, 'Acao desconhecida: ' + action);
  if (LEITURA.indexOf(action) < 0 && c.req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
  const corpo = async function () { return (await u.readBody(c.req)) || {}; };
  if (action === 'pr_wa_lista') return diz(await lista(c));
  if (action === 'pr_wa_estado') return diz(await estado(c.params || {}));
  if (action === 'pr_wa_criar') return diz(await criar(await corpo(), autor, c));
  if (action === 'pr_wa_qr') return diz(await qr(await corpo()));
  if (action === 'pr_wa_salvar') return diz(await salvar(await corpo(), autor, c));
  if (action === 'pr_wa_desconectar') return diz(await desconectar(await corpo(), autor));
  if (action === 'pr_wa_remover') return diz(await remover(await corpo(), autor));
  return diz(await testar(await corpo(), autor));
}

// evo, doServidor e figura também servem aos números dos Agentes de IA (mesmo servidor, outro prefixo de nome)
module.exports = { rota, ACOES, PREFIXO, ESTADOS, evo, doServidor, figura };
