'use strict';
/* ============================================================
   CONTRATOS — geração, envio e ASSINATURA ELETRÔNICA própria

   Não existe provedor externo: o próprio sistema gera o contrato,
   manda o link, confere quem está assinando e guarda as provas.

   O QUE É UMA ASSINATURA AQUI
   Não é um desenho colado no papel. É um REGISTRO que liga:
     pessoa + consentimento + documento + versão + hash + data/hora
     + como ela provou quem é + trilha de auditoria.
   É "assinatura eletrônica". NÃO é assinatura digital ICP-Brasil,
   e o sistema nunca a chama assim.

   AS PEÇAS
     ct_modelos       o texto aprovado, com {{campos}}
     ct_contratos     o contrato: dados + o TEXTO CONGELADO + o hash
     ct_assinaturas   uma linha por pessoa que assina cada contrato
     ct_autorizacoes  o "pode assinar por mim" dos signatários internos
     ct_signatarios   quem são os signatários internos (configurável)
     ct_eventos       a trilha de auditoria

   TRÊS REGRAS QUE MANDAM
   1. O texto é congelado quando o contrato é gerado, e o SHA-256
      dele fica guardado. Nada edita esse texto depois: mudou
      alguma coisa, é uma NOVA VERSÃO, com assinaturas novas.
   2. Assinatura interna automática só acontece com autorização
      registrada (com data, IP, texto do termo) e só em contrato
      PADRÃO. Cada contrato ganha o seu próprio registro.
   3. O cliente só assina depois de provar que recebeu um código
      (OTP) no WhatsApp ou e-mail dele e de dar o aceite expresso.
   ============================================================ */

const crypto = require('crypto');
const db = require('./db');
const u = require('./util');
const send = require('./send');
const meta = require('./meta');
const pdf = require('./pdf');

const CONSENTIMENTO = {
  versao: '2026-12-01',
  texto: 'Declaro que li o documento apresentado, concordo com seus termos e manifesto minha intenção de assiná-lo eletronicamente.'
};
const TERMO = {
  versao: '2026-12-01',
  texto: 'Autorizo a utilização da minha assinatura eletrônica nos contratos PADRÃO gerados pelo CRM da Start a partir dos modelos de contrato previamente aprovados. ' +
    'Estou ciente de que cada contrato terá um registro individual desta manifestação, com data, hora e o código de integridade (hash) do documento, ' +
    'e de que posso revogar esta autorização a qualquer momento, sem efeito sobre os contratos já assinados.'
};
const STATUS_NOME = {
  aguardando: 'Aguardando assinatura', parcial: 'Parcialmente assinado', concluido: 'Concluído',
  cancelado: 'Cancelado', expirado: 'Expirado', substituido: 'Substituído'
};
const CAMPOS = ['cliente_nome', 'razao_social', 'documento', 'cnpj', 'cpf', 'responsavel', 'email', 'whatsapp',
  'servico', 'valor', 'condicoes', 'data_inicio', 'closer', 'observacoes', 'codigo', 'data_hoje'];

const OTP_MINUTOS = 10, OTP_TENTATIVAS = 5, OTP_ENVIOS = 5, OTP_INTERVALO_S = 45, ACEITE_MINUTOS = 20;
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function limpa(v, max) {
  const t = String(v == null ? '' : v).trim().replace(/[ \t]+/g, ' ');
  return t ? t.slice(0, max || 200) : '';
}
function soNumeros(v) { return String(v == null ? '' : v).replace(/\D+/g, ''); }
function sha256(txt) { return crypto.createHash('sha256').update(String(txt), 'utf8').digest('hex'); }
function agoraIso() { return new Date().toISOString(); }
function quem(req) {
  const h = (req && req.headers) || {};
  return {
    ip: String(h['x-forwarded-for'] || h['x-real-ip'] || (req && req.socket && req.socket.remoteAddress) || '').split(',')[0].trim().slice(0, 60) || null,
    user_agent: String(h['user-agent'] || '').slice(0, 300) || null
  };
}
function dataHoraBr(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function dataBr(ymd) { return /^\d{4}-\d{2}-\d{2}/.test(String(ymd || '')) ? ymd.slice(8, 10) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ''; }
function dinheiro(centavos) { return (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function docFormatado(d) {
  d = soNumeros(d);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return d;
}
// para a tela pública: o suficiente para a pessoa se reconhecer, e só
function mascaraEmail(e) { const p = String(e || '').split('@'); return p.length === 2 ? p[0].slice(0, 2) + '***@' + p[1] : ''; }
function mascaraFone(f) { f = soNumeros(f); return f.length >= 8 ? '(' + f.slice(-11, -9) + ') *****-' + f.slice(-4) : ''; }
function sorteia(n) { let s = ''; const b = crypto.randomBytes(n); for (let i = 0; i < n; i++) s += ALFABETO[b[i] % ALFABETO.length]; return s; }

/* ---------------- trilha de auditoria ---------------- */
async function evento(contratoId, tipo, texto, autor, ip) {
  try { await db.insert('ct_eventos', { contrato_id: contratoId, tipo: tipo, texto: String(texto).slice(0, 300), autor: autor || null, ip: ip || null }); }
  catch (e) { console.error('[contratos/evento]', e.message); }
}

/* ---------------- ajustes ---------------- */
async function config() {
  let v = {};
  try { const r = await db.selectOne('settings', { key: 'eq.contratos', select: 'value' }); if (r && r.value && typeof r.value === 'object') v = r.value; } catch (e) { }
  const dias = Number(v.validade_dias);
  return { auto_personalizado: v.auto_personalizado === true, validade_dias: dias >= 1 && dias <= 90 ? Math.round(dias) : 15 };
}
async function salvaConfig(patch) {
  const novo = Object.assign({}, await config(), patch || {});
  await db.upsert('settings', { key: 'contratos', value: novo }, 'key');
  return novo;
}

/* ---------------- modelos ---------------- */
async function modelos(soAtivos) {
  const q = { select: '*', order: 'nome.asc' };
  if (soAtivos) q.ativo = 'is.true';
  return (await db.select('ct_modelos', q)).map(function (m) {
    return { id: m.id, nome: m.nome, corpo: m.corpo, padrao: m.padrao !== false, ativo: m.ativo !== false, updated_at: m.updated_at };
  });
}
async function salvaModelo(body) {
  body = body || {};
  const nome = limpa(body.nome, 120), corpo = String(body.corpo == null ? '' : body.corpo).replace(/\r\n/g, '\n').trim();
  const id = limpa(body.id, 60);
  if (!id || body.nome !== undefined) { if (!nome) return { erro: 'Dê um nome ao modelo.' }; }
  if (!id || body.corpo !== undefined) {
    if (corpo.length < 40) return { erro: 'Cole o texto aprovado do contrato.' };
    if (corpo.length > 120000) return { erro: 'O texto do modelo ficou grande demais.' };
    const estranhos = (corpo.match(/\{\{\s*([a-z_]+)\s*\}\}/g) || []).map(function (x) { return x.replace(/[{}\s]/g, ''); })
      .filter(function (c) { return CAMPOS.indexOf(c) < 0; });
    if (estranhos.length) return { erro: 'Campo desconhecido no modelo: {{' + estranhos[0] + '}}. Use só os campos da lista.' };
  }
  const patch = { updated_at: agoraIso() };
  if (!id || body.nome !== undefined) patch.nome = nome;
  if (!id || body.corpo !== undefined) patch.corpo = corpo;
  if (body.padrao !== undefined) patch.padrao = body.padrao !== false;
  if (body.ativo !== undefined) patch.ativo = body.ativo !== false;
  const linha = id ? await db.update('ct_modelos', patch, { id: 'eq.' + id }) : await db.insert('ct_modelos', patch);
  if (!linha) return { erro: 'Modelo não encontrado.', status: 404 };
  return { id: linha.id };
}

// Troca os {{campos}} pelos valores. Devolve também o que ficou sem valor.
function preenche(corpo, valores) {
  const faltando = [];
  const texto = String(corpo).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, function (_, campo) {
    const v = valores[campo];
    if (v === undefined || v === null || String(v).trim() === '') { if (faltando.indexOf(campo) < 0) faltando.push(campo); return ''; }
    return String(v);
  });
  return { texto: texto, faltando: faltando };
}

/* ---------------- signatários internos e autorizações ---------------- */
async function autorizacaoAtiva(userId) {
  const l = await db.select('ct_autorizacoes', { user_id: 'eq.' + userId, revogado_em: 'is.null', select: '*', order: 'criado_em.desc' });
  return l[0] || null;
}
async function signatarios(soAtivos) {
  const q = { select: '*', order: 'ordem.asc' };
  if (soAtivos) q.ativo = 'is.true';
  const linhas = await db.select('ct_signatarios', q);
  if (!linhas.length) return [];
  const users = await db.select('panel_users', { id: 'in.(' + linhas.map(function (s) { return s.user_id; }).join(',') + ')', select: 'id,name,email,active,collaborator_id' });
  const por = {}; users.forEach(function (x) { por[x.id] = x; });
  const saida = [];
  for (const s of linhas) {
    const p = por[s.user_id];
    if (!p) continue;
    const a = await autorizacaoAtiva(s.user_id);
    saida.push({ id: s.id, user_id: s.user_id, nome: p.name, cargo: s.cargo || '', ordem: s.ordem || 0, ativo: s.ativo !== false && p.active !== false,
      autorizado: !!a, autorizacao_id: a ? a.id : null, autorizado_em: a ? a.criado_em : null, collaborator_id: p.collaborator_id || null });
  }
  return saida;
}
async function salvaSignatario(body) {
  body = body || {};
  const id = limpa(body.id, 60);
  const patch = {};
  if (!id) {
    const uid = limpa(body.user_id, 60);
    const p = uid ? await db.selectOne('panel_users', { id: 'eq.' + uid, select: 'id,active' }) : null;
    if (!p) return { erro: 'Escolha um usuário do painel.' };
    if (await db.selectOne('ct_signatarios', { user_id: 'eq.' + uid, select: 'id' })) return { erro: 'Essa pessoa já é signatária.' };
    patch.user_id = uid;
  }
  if (body.cargo !== undefined) patch.cargo = limpa(body.cargo, 80) || null;
  if (body.ordem !== undefined) patch.ordem = Math.max(0, Math.min(99, Number(body.ordem) || 0));
  if (body.ativo !== undefined) patch.ativo = body.ativo !== false;
  const linha = id ? await db.update('ct_signatarios', patch, { id: 'eq.' + id }) : await db.insert('ct_signatarios', patch);
  if (!linha) return { erro: 'Signatário não encontrado.', status: 404 };
  return { id: linha.id };
}

async function minhaAssinatura(usuario) {
  if (!usuario) return { signatario: false, mestra: true, termo: TERMO };
  const s = await db.selectOne('ct_signatarios', { user_id: 'eq.' + usuario.id, ativo: 'is.true', select: 'id,cargo' });
  const a = await autorizacaoAtiva(usuario.id);
  return { signatario: !!s, cargo: s ? (s.cargo || '') : '', termo: TERMO,
    autorizacao: a ? { ativa: true, desde: a.criado_em, versao: a.termo_versao, nome: a.nome_assinatura || '' } : { ativa: false } };
}

// A autorização é dada UMA vez, por quem está logado, confirmando a
// própria senha. Não basta um "sim": fica o texto exato do termo, a
// versão, a data, o IP e o navegador.
async function autorizar(usuario, body, req) {
  if (!usuario) return { erro: 'Entre com o seu próprio usuário para autorizar. A senha mestra não representa uma pessoa.', status: 403 };
  const s = await db.selectOne('ct_signatarios', { user_id: 'eq.' + usuario.id, ativo: 'is.true', select: 'id' });
  if (!s) return { erro: 'Você não está na lista de signatários internos.', status: 403 };
  if (!usuario.password_hash || !u.checkPassword(String((body || {}).senha || ''), usuario.password_hash, usuario.password_salt)) {
    return { erro: 'Senha incorreta. Confirme a sua senha do painel para autorizar.', status: 403 };
  }
  if ((body || {}).aceite !== true) return { erro: 'Marque que você leu e autoriza.' };
  if (await autorizacaoAtiva(usuario.id)) return { erro: 'Você já tem uma autorização ativa.' };
  const q = quem(req);
  const linha = await db.insert('ct_autorizacoes', {
    user_id: usuario.id, collaborator_id: usuario.collaborator_id || null,
    termo_versao: TERMO.versao, termo_texto: TERMO.texto, metodo: 'login + confirmação de senha',
    nome_assinatura: limpa(body.nome, 120) || usuario.name, ip: q.ip, user_agent: q.user_agent, criado_em: agoraIso()
  });
  return { id: linha.id };
}
async function revogar(usuario) {
  if (!usuario) return { erro: 'Entre com o seu próprio usuário.', status: 403 };
  const a = await autorizacaoAtiva(usuario.id);
  if (!a) return { erro: 'Não há autorização ativa para revogar.' };
  await db.update('ct_autorizacoes', { revogado_em: agoraIso() }, { id: 'eq.' + a.id });
  return { ok: true };
}

/* ---------------- o link seguro ---------------- */
async function novoLink(contratoId, dias) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + dias * 86400000).toISOString();
  await db.update('ct_contratos', { token_hash: sha256(token), expira_em: expira, updated_at: agoraIso() }, { id: 'eq.' + contratoId });
  return { token: token, url: u.appUrl() + '/assinar/' + token, expira_em: expira };
}
async function porToken(token) {
  token = String(token || '');
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  return db.selectOne('ct_contratos', { token_hash: 'eq.' + sha256(token), select: '*' });
}

function statusDe(c, assinaturas) {
  if (c.status === 'cancelado' || c.status === 'substituido' || c.status === 'concluido') return c.status;
  if (c.expira_em && new Date(c.expira_em).getTime() < Date.now()) return 'expirado';
  const feitas = assinaturas.filter(function (a) { return a.status === 'assinado'; }).length;
  const cliente = assinaturas.filter(function (a) { return a.tipo === 'cliente'; })[0];
  const internosOk = assinaturas.filter(function (a) { return a.tipo === 'interno'; }).every(function (a) { return a.status === 'assinado'; });
  // só falta o cliente = "aguardando"; falta alguém de dentro (ou o cliente já assinou e falta alguém) = "parcial"
  if (internosOk && cliente && cliente.status !== 'assinado') return 'aguardando';
  return feitas ? 'parcial' : 'aguardando';
}

/* ---------------- enviar (WhatsApp + e-mail) ---------------- */
async function instanciaZap() {
  try {
    const w = await db.selectOne('settings', { key: 'eq.whatsapp', select: 'value' });
    return (w && w.value && w.value.instance) || process.env.EVOLUTION_INSTANCE || '';
  } catch (e) { return process.env.EVOLUTION_INSTANCE || ''; }
}
async function manda(c, canal, assunto, texto) {
  try {
    if (canal === 'email') {
      if (!c.email) return { status: 'sem_destino' };
      const r = await send.sendEmail({ to: c.email, subject: assunto, text: texto });
      return { status: r.status === 'enviado' ? 'enviado' : 'falhou', erro: r.error || null };
    }
    if (!c.whatsapp) return { status: 'sem_destino' };
    const r = await send.sendWhatsApp({ to: c.whatsapp, text: texto, instance: await instanciaZap() });
    return { status: r.status === 'enviado' ? 'enviado' : 'falhou', erro: r.error || null };
  } catch (e) { return { status: 'falhou', erro: e.message }; }
}
// Um canal falhar NÃO invalida o contrato: cada um tem o seu resultado.
async function enviaConvite(c, url, canais, autor) {
  const nome = u.firstName(c.responsavel || c.cliente_nome);
  const envio = Object.assign({}, c.envio || {});
  for (const canal of canais) {
    const r = canal === 'email'
      ? await manda(c, 'email', 'Seu contrato com a Start está pronto',
          'Olá, ' + nome + '.\n\nSeu contrato está disponível para revisão e assinatura.\n\nRevisar e assinar:\n' + url +
          '\n\nApós a conclusão você receberá uma cópia final.\n\nStart Digital')
      : await manda(c, 'whatsapp', '',
          'Olá, ' + nome + '! 👋\n\nSeu contrato com a Start está pronto para assinatura.\n\nRevise e assine pelo link:\n' + url + '\n\nO processo leva poucos minutos.');
    envio[canal] = { status: r.status, em: agoraIso() };
    await evento(c.id, 'envio_' + canal, (canal === 'email' ? 'E-mail' : 'WhatsApp') + (r.status === 'enviado' ? ' enviado' : (r.status === 'sem_destino' ? ' não enviado (sem contato)' : ' NÃO enviado (falha no envio)')), autor);
  }
  await db.update('ct_contratos', { envio: envio, updated_at: agoraIso() }, { id: 'eq.' + c.id });
  return envio;
}

/* ============================================================
   GERAR E ENVIAR
   autor = { gestor, membro (closer da equipe), sessao, usuario, nome }
   ============================================================ */
async function gerar(body, autor, req) {
  body = body || {};
  if (!autor.gestor && !(autor.membro && autor.membro.funcao === 'closer')) return { erro: 'Só closer (ou o gestor) gera contrato.', status: 403 };

  // DUPLO CLIQUE: a tela manda uma etiqueta única por formulário. Se
  // o mesmo pedido chegar duas vezes, o segundo devolve o primeiro.
  const idem = limpa(body.idem, 80);
  if (!/^[A-Za-z0-9-]{16,80}$/.test(idem)) return { erro: 'Pedido sem identificação. Recarregue a tela e tente de novo.' };
  const ja = await db.selectOne('ct_contratos', { idem: 'eq.' + idem, select: 'id,codigo,envio' });
  if (ja) return { id: ja.id, codigo: ja.codigo, envio: ja.envio || {}, repetido: true };

  const modelo = await db.selectOne('ct_modelos', { id: 'eq.' + limpa(body.modelo_id, 60), ativo: 'is.true', select: '*' });
  if (!modelo) return { erro: 'Escolha um modelo de contrato.' };

  const dados = {
    cliente_nome: limpa(body.cliente_nome, 160), razao_social: limpa(body.razao_social, 200), documento: soNumeros(body.documento),
    responsavel: limpa(body.responsavel, 160), email: limpa(body.email, 200).toLowerCase(), whatsapp: soNumeros(body.whatsapp),
    servico: limpa(body.servico, 200), condicoes: String(body.condicoes == null ? '' : body.condicoes).trim().slice(0, 2000),
    data_inicio: /^\d{4}-\d{2}-\d{2}$/.test(String(body.data_inicio || '')) ? body.data_inicio : null,
    observacoes: String(body.observacoes == null ? '' : body.observacoes).trim().slice(0, 1000)
  };
  if (!dados.cliente_nome) return { erro: 'Diga o nome do cliente.' };
  if (!dados.responsavel) return { erro: 'Diga quem assina pelo cliente.' };
  if (dados.documento && dados.documento.length !== 11 && dados.documento.length !== 14) return { erro: 'Confira o CPF ou CNPJ.' };
  if (dados.email && !u.isEmail(dados.email)) return { erro: 'Confira o e-mail do cliente.' };
  if (dados.whatsapp && (dados.whatsapp.length < 10 || dados.whatsapp.length > 13)) return { erro: 'Confira o WhatsApp do cliente (com DDD).' };
  // sem nenhum contato não há como mandar o link nem o código de verificação
  if (!dados.email && !dados.whatsapp) return { erro: 'Informe o e-mail ou o WhatsApp do cliente: é por ali que ele recebe o link e o código.' };
  if (!dados.servico) return { erro: 'Diga qual é o serviço contratado.' };
  const centavos = meta.centavosDe(body.valor);
  if (centavos === null || centavos <= 0) return { erro: 'Não entendi o valor. Escreva assim: 3.500,00' };

  // de QUEM é o contrato: da closer logada; o gestor pode escolher
  let closerId = autor.membro && autor.membro.funcao === 'closer' ? autor.membro.id : (limpa(body.closer_id, 60) || null);
  let closerNome = '';
  if (closerId) {
    const m = await db.selectOne('gm_time', { id: 'eq.' + closerId, select: 'id,collaborator_id' });
    const p = m ? await db.selectOne('collaborators', { id: 'eq.' + m.collaborator_id, select: 'name' }) : null;
    if (!p) closerId = null; else closerNome = p.name;
  }
  if (!closerNome) closerNome = autor.nome || '';

  // nova versão de um contrato anterior?
  let versao = 1, anterior = null;
  const subs = limpa(body.substitui_id, 60);
  if (subs) {
    anterior = await db.selectOne('ct_contratos', { id: 'eq.' + subs, select: 'id,versao,closer_id,status,codigo' });
    if (!anterior) return { erro: 'Contrato anterior não encontrado.', status: 404 };
    if (!autor.gestor && anterior.closer_id !== (autor.membro && autor.membro.id)) return { erro: 'Esse contrato não é seu.', status: 403 };
    versao = (Number(anterior.versao) || 1) + 1;
  }

  let codigo = '';
  for (let i = 0; i < 6 && !codigo; i++) {
    const c = 'CTR-' + meta.hojeSP().slice(0, 4) + '-' + sorteia(6);
    if (!(await db.selectOne('ct_contratos', { codigo: 'eq.' + c, select: 'id' }))) codigo = c;
  }

  // O TEXTO DEFINITIVO. A partir daqui ele não muda mais.
  const r = preenche(modelo.corpo, Object.assign({}, dados, {
    documento: docFormatado(dados.documento), cnpj: docFormatado(dados.documento), cpf: docFormatado(dados.documento),
    razao_social: dados.razao_social || dados.cliente_nome, whatsapp: dados.whatsapp,
    valor: dinheiro(centavos), data_inicio: dataBr(dados.data_inicio), closer: closerNome, codigo: codigo, data_hoje: dataBr(meta.hojeSP())
  }));
  const obrigatorios = r.faltando.filter(function (c) { return ['condicoes', 'observacoes'].indexOf(c) < 0; });
  if (obrigatorios.length) return { erro: 'O modelo pede um dado que ficou em branco: ' + obrigatorios.join(', ').replace(/_/g, ' ') + '.' };

  const cfg = await config();
  const tipo = modelo.padrao !== false ? 'padrao' : 'personalizado';
  const q = quem(req);
  const uid = (autor.sessao && autor.sessao.uid) || null;
  const venda = limpa(body.venda_id, 60) || null, lead = limpa(body.lead_id, 60) || null;
  const c = await db.insert('ct_contratos', Object.assign({}, dados, {
    codigo: codigo, versao: versao, substitui_id: anterior ? anterior.id : null, status: 'aguardando', tipo: tipo,
    modelo_id: modelo.id, modelo_nome: modelo.nome, valor_centavos: centavos,
    corpo: r.texto, hash: sha256(r.texto), closer_id: closerId, closer_nome: closerNome,
    criado_por: uid, criado_por_nome: autor.nome || 'senha mestra', venda_id: venda, lead_id: lead, idem: idem, envio: {}
  }));
  await evento(c.id, 'criado', 'Contrato ' + codigo + ' (versão ' + versao + ') gerado por ' + (autor.nome || 'senha mestra') + ' — modelo "' + modelo.nome + '"', autor.nome, q.ip);
  if (anterior && anterior.status !== 'cancelado') {
    await db.update('ct_contratos', { status: 'substituido', updated_at: agoraIso() }, { id: 'eq.' + anterior.id });
    await evento(anterior.id, 'substituido', 'Substituído pela versão ' + versao + ' (' + codigo + ')', autor.nome, q.ip);
  }

  // ASSINATURAS INTERNAS. Cada contrato ganha a SUA linha por pessoa.
  // Automática só com autorização ativa — e só em contrato padrão
  // (ou se o ajuste liberar o personalizado).
  const podeAuto = tipo === 'padrao' || cfg.auto_personalizado;
  const internos = await signatarios(true);
  let aplicadas = 0;
  for (const s of internos) {
    const auto = podeAuto && s.autorizado;
    await db.insert('ct_assinaturas', {
      contrato_id: c.id, tipo: 'interno', user_id: s.user_id, nome: s.nome, papel: s.cargo || 'Start Digital', ordem: s.ordem,
      status: auto ? 'assinado' : 'pendente', metodo: auto ? 'Autorização eletrônica interna registrada' : null,
      autorizacao_id: auto ? s.autorizacao_id : null, assinado_em: auto ? agoraIso() : null, hash_documento: auto ? c.hash : null
    });
    if (auto) aplicadas++;
  }
  if (internos.length) {
    await evento(c.id, 'internas', 'Assinaturas internas processadas: ' + aplicadas + ' de ' + internos.length + ' aplicadas mediante autorização registrada' +
      (aplicadas < internos.length ? ' (' + (internos.length - aplicadas) + ' aguardando assinatura manual)' : ''), 'sistema');
  }
  await db.insert('ct_assinaturas', { contrato_id: c.id, tipo: 'cliente', nome: dados.responsavel, papel: 'Contratante', ordem: 100, status: 'pendente' });

  const link = await novoLink(c.id, cfg.validade_dias);
  const envio = await enviaConvite(c, link.url, ['email', 'whatsapp'], autor.nome);
  await meta.avisa('ct');
  return { id: c.id, codigo: codigo, envio: envio };
}

/* ---------------- leitura no painel ---------------- */
function podeVer(c, autor) { return autor.gestor || (autor.membro && autor.membro.id === c.closer_id) || !!autor.signatario; }

async function lista(params, autor) {
  params = params || {};
  const q = { select: 'id,codigo,versao,status,tipo,cliente_nome,servico,valor_centavos,closer_id,closer_nome,expira_em,envio,created_at,updated_at,concluido_em', order: 'created_at.desc' };
  if (!autor.gestor && !autor.signatario) q.closer_id = 'eq.' + ((autor.membro && autor.membro.id) || '00000000-0000-0000-0000-000000000000');
  const contratos = await db.select('ct_contratos', q);
  const ids = contratos.map(function (c) { return c.id; });
  const ass = ids.length ? await db.select('ct_assinaturas', { contrato_id: 'in.(' + ids.join(',') + ')', select: 'contrato_id,tipo,nome,status,ordem', order: 'ordem.asc' }) : [];
  const selo = sha256(JSON.stringify([contratos.map(function (c) { return [c.id, c.status, c.updated_at]; }), ass.map(function (a) { return [a.contrato_id, a.nome, a.status]; })])).slice(0, 16);
  if (params.selo && params.selo === selo) return { igual: true, selo: selo };
  const linhas = contratos.map(function (c) {
    const meus = ass.filter(function (a) { return a.contrato_id === c.id; });
    const st = statusDe(c, meus);
    return { id: c.id, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st], tipo: c.tipo,
      cliente_nome: c.cliente_nome, servico: c.servico, valor_centavos: Number(c.valor_centavos) || 0, closer_id: c.closer_id, closer_nome: c.closer_nome || '',
      created_at: c.created_at, envio: c.envio || {},
      assinadas: meus.filter(function (a) { return a.status === 'assinado'; }).length, total: meus.length,
      partes: meus.map(function (a) { return { nome: a.nome, tipo: a.tipo, ok: a.status === 'assinado' }; }) };
  });
  const conta = function (s) { return linhas.filter(function (l) { return l.status === s; }).length; };
  return { contratos: linhas, selo: selo,
    indicadores: { gerados: linhas.length, aguardando: conta('aguardando') + conta('parcial'), concluidos: conta('concluido'), pendentes: conta('expirado') + linhas.filter(function (l) { return (l.status === 'aguardando' || l.status === 'parcial') && (l.envio.email || {}).status !== 'enviado' && (l.envio.whatsapp || {}).status !== 'enviado'; }).length } };
}

async function detalhe(id, autor) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: '*' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!podeVer(c, autor)) return { erro: 'Você não tem acesso a esse contrato.', status: 403 };
  const [ass, evs] = await Promise.all([
    db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: '*', order: 'ordem.asc' }),
    db.select('ct_eventos', { contrato_id: 'eq.' + c.id, select: 'tipo,texto,autor,created_at', order: 'created_at.asc' })
  ]);
  const st = statusDe(c, ass);
  return {
    contrato: { id: c.id, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st], tipo: c.tipo, modelo_nome: c.modelo_nome,
      cliente_nome: c.cliente_nome, razao_social: c.razao_social || '', documento: docFormatado(c.documento), responsavel: c.responsavel,
      email: c.email || '', whatsapp: c.whatsapp || '', servico: c.servico, valor_centavos: Number(c.valor_centavos) || 0, condicoes: c.condicoes || '',
      data_inicio: c.data_inicio, observacoes: c.observacoes || '', closer_id: c.closer_id, closer_nome: c.closer_nome || '', criado_por_nome: c.criado_por_nome || '',
      created_at: c.created_at, concluido_em: c.concluido_em, expira_em: c.expira_em, envio: c.envio || {}, corpo: c.corpo,
      // o hash completo é coisa de auditoria: na tela vai só o começo
      hash_curto: String(c.hash).slice(0, 12) + '…', integro: sha256(c.corpo) === c.hash, substitui_id: c.substitui_id, verificar: u.appUrl() + '/verificar/' + c.codigo },
    assinaturas: ass.map(function (a) {
      return { id: a.id, tipo: a.tipo, nome: a.nome, papel: a.papel || '', status: a.status, metodo: a.metodo || '', assinado_em: a.assinado_em,
        automatica: !!a.autorizacao_id, minha: !!(autor.usuario && a.user_id === autor.usuario.id) };
    }),
    eventos: evs
  };
}

async function reenviar(id, canais, autor) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: '*' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!autor.gestor && !(autor.membro && autor.membro.id === c.closer_id)) return { erro: 'Esse contrato não é seu.', status: 403 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: 'tipo,status' });
  const st = statusDe(c, ass);
  if (st !== 'aguardando' && st !== 'parcial' && st !== 'expirado') return { erro: 'Só dá para reenviar um contrato que ainda espera assinatura.' };
  canais = (Array.isArray(canais) ? canais : []).filter(function (x) { return x === 'email' || x === 'whatsapp'; });
  if (!canais.length) canais = ['email', 'whatsapp'];
  // O link antigo morre e nasce um novo (com validade nova).
  const link = await novoLink(c.id, (await config()).validade_dias);
  await evento(c.id, 'reenvio', 'Solicitação reenviada por ' + (autor.nome || 'senha mestra') + ' (link anterior invalidado)', autor.nome);
  const envio = await enviaConvite(c, link.url, canais, autor.nome);
  await meta.avisa('ct');
  return { envio: envio };
}

async function cancelar(id, autor) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: 'id,status,closer_id' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!autor.gestor && !(autor.membro && autor.membro.id === c.closer_id)) return { erro: 'Esse contrato não é seu.', status: 403 };
  if (c.status === 'concluido') return { erro: 'Contrato concluído não é cancelado: ele já foi assinado por todos. Se precisar trocar, gere uma nova versão.' };
  if (c.status === 'cancelado' || c.status === 'substituido') return { ok: true };
  await db.update('ct_contratos', { status: 'cancelado', token_hash: null, updated_at: agoraIso() }, { id: 'eq.' + c.id });
  await evento(c.id, 'cancelado', 'Contrato cancelado por ' + (autor.nome || 'senha mestra') + ' (link de assinatura invalidado)', autor.nome);
  await meta.avisa('ct');
  return { ok: true };
}

// Signatário interno SEM autorização (ou contrato personalizado): assina
// este contrato na mão, confirmando a própria senha.
async function assinarInterno(body, autor, req) {
  const usuario = autor.usuario;
  if (!usuario) return { erro: 'Entre com o seu próprio usuário para assinar.', status: 403 };
  const a = await db.selectOne('ct_assinaturas', { id: 'eq.' + limpa((body || {}).id, 60), select: '*' });
  if (!a || a.tipo !== 'interno' || a.user_id !== usuario.id) return { erro: 'Essa assinatura não é sua.', status: 403 };
  if (a.status === 'assinado') return { ok: true };
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + a.contrato_id, select: '*' });
  if (!c || c.status !== 'aguardando') return { erro: 'Esse contrato não está mais aberto para assinatura.' };
  if (!usuario.password_hash || !u.checkPassword(String(body.senha || ''), usuario.password_hash, usuario.password_salt)) return { erro: 'Senha incorreta.', status: 403 };
  if (sha256(c.corpo) !== c.hash) return { erro: 'O documento não confere com o registro. Assinatura bloqueada.', status: 409 };
  const q = quem(req);
  await db.update('ct_assinaturas', { status: 'assinado', metodo: 'Login no painel + confirmação de senha', assinado_em: agoraIso(), ip: q.ip, user_agent: q.user_agent,
    hash_documento: c.hash, consentimento_versao: CONSENTIMENTO.versao, consentimento_texto: CONSENTIMENTO.texto }, { id: 'eq.' + a.id });
  await evento(c.id, 'assinado_interno', a.nome + ' assinou (login + senha)', a.nome, q.ip);
  await fechaSeCompleto(c.id);
  await meta.avisa('ct');
  return { ok: true };
}

/* ============================================================
   A TELA PÚBLICA DO CLIENTE  (/assinar/<token>)
   ============================================================ */
async function contextoPublico(token) {
  const c = await porToken(token);
  if (!c) return { erro: 'Este link não vale mais. Peça um novo a quem enviou o contrato.', status: 404 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: '*', order: 'ordem.asc' });
  return { c: c, ass: ass, st: statusDe(c, ass), cliente: ass.filter(function (a) { return a.tipo === 'cliente'; })[0] };
}

async function abrir(token, req) {
  const x = await contextoPublico(token);
  if (x.erro) return x;
  const c = x.c;
  if (x.st === 'cancelado' || x.st === 'substituido') return { erro: 'Este contrato foi ' + (x.st === 'cancelado' ? 'cancelado' : 'substituído por uma nova versão') + '.', status: 410 };
  if (x.st === 'expirado') return { erro: 'O prazo deste link acabou. Peça um novo a quem enviou o contrato.', status: 410 };
  // anota a abertura (uma por meia hora, para não encher a trilha)
  const ult = await db.select('ct_eventos', { contrato_id: 'eq.' + c.id, tipo: 'eq.aberto', select: 'created_at', order: 'created_at.desc' });
  if (x.st !== 'concluido' && (!ult.length || Date.now() - new Date(ult[0].created_at).getTime() > 30 * 60000)) {
    await evento(c.id, 'aberto', 'Cliente abriu o contrato', c.responsavel, quem(req).ip);
    await meta.avisa('ct');
  }
  return {
    codigo: c.codigo, versao: c.versao, status: x.st, status_nome: STATUS_NOME[x.st], corpo: c.corpo, hash: c.hash,
    cliente_nome: c.cliente_nome, responsavel: c.responsavel, servico: c.servico, valor: dinheiro(c.valor_centavos),
    partes: x.ass.map(function (a) { return { nome: a.nome, papel: a.papel || '', ok: a.status === 'assinado', em: a.assinado_em }; }),
    assinou: !!(x.cliente && x.cliente.status === 'assinado'),
    verificado: !!(x.cliente && x.cliente.otp_validado_em && Date.now() - new Date(x.cliente.otp_validado_em).getTime() < ACEITE_MINUTOS * 60000),
    canais: { whatsapp: mascaraFone(c.whatsapp), email: mascaraEmail(c.email) },
    consentimento: CONSENTIMENTO, verificar: u.appUrl() + '/verificar/' + c.codigo
  };
}

function hashOtp(codigo, assinaturaId) {
  return sha256(codigo + ':' + assinaturaId + ':' + (process.env.APP_SECRET || process.env.ADMIN_SECRET || 'start-rh-dev-secret'));
}

// O código de 6 dígitos. Guardado só como hash, vale 10 minutos, e
// nunca aparece em log nem na trilha.
async function pedirCodigo(token, canal) {
  const x = await contextoPublico(token);
  if (x.erro) return x;
  if (x.st !== 'aguardando' && x.st !== 'parcial') return { erro: 'Este contrato não está aberto para assinatura.', status: 410 };
  const a = x.cliente;
  if (!a || a.status === 'assinado') return { erro: 'Este contrato já foi assinado por você.', status: 409 };
  canal = canal === 'email' ? 'email' : 'whatsapp';
  if (canal === 'whatsapp' && !x.c.whatsapp) canal = 'email';
  if (canal === 'email' && !x.c.email) canal = 'whatsapp';
  if ((Number(a.otp_envios) || 0) >= OTP_ENVIOS) return { erro: 'Muitos códigos pedidos. Fale com quem enviou o contrato para receber um novo link.', status: 429 };
  if (a.otp_ultimo && Date.now() - new Date(a.otp_ultimo).getTime() < OTP_INTERVALO_S * 1000) {
    return { erro: 'Aguarde um instante antes de pedir outro código.', status: 429 };
  }
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.update('ct_assinaturas', { otp_hash: hashOtp(codigo, a.id), otp_expira: new Date(Date.now() + OTP_MINUTOS * 60000).toISOString(),
    otp_tentativas: 0, otp_envios: (Number(a.otp_envios) || 0) + 1, otp_ultimo: agoraIso(), otp_canal: canal, otp_validado_em: null }, { id: 'eq.' + a.id });
  const texto = 'Seu código para assinar o contrato com a Start: ' + codigo + '\n\nEle vale por ' + OTP_MINUTOS + ' minutos. Não compartilhe com ninguém.';
  const r = await manda(x.c, canal, 'Seu código de assinatura — Start', texto);
  await evento(x.c.id, 'otp_enviado', 'Código de verificação enviado por ' + (canal === 'email' ? 'e-mail' : 'WhatsApp') + (r.status === 'enviado' ? '' : ' (falha no envio)'), 'sistema');
  if (r.status !== 'enviado') return { erro: 'Não consegui enviar o código por ' + (canal === 'email' ? 'e-mail' : 'WhatsApp') + '. Tente o outro canal.', status: 502 };
  return { canal: canal, destino: canal === 'email' ? mascaraEmail(x.c.email) : mascaraFone(x.c.whatsapp), minutos: OTP_MINUTOS };
}

async function validarCodigo(token, codigo, req) {
  const x = await contextoPublico(token);
  if (x.erro) return x;
  const a = x.cliente;
  if (!a || a.status === 'assinado') return { erro: 'Este contrato já foi assinado por você.', status: 409 };
  if (x.st !== 'aguardando' && x.st !== 'parcial') return { erro: 'Este contrato não está aberto para assinatura.', status: 410 };
  if (!a.otp_hash) return { erro: 'Peça um código primeiro.' };
  if ((Number(a.otp_tentativas) || 0) >= OTP_TENTATIVAS) return { erro: 'Muitas tentativas erradas. Peça um novo código.', status: 429 };
  if (new Date(a.otp_expira).getTime() < Date.now()) return { erro: 'Esse código venceu. Peça um novo.', status: 410 };
  codigo = soNumeros(codigo);
  if (!u.safeEqual(hashOtp(codigo, a.id), a.otp_hash)) {
    await db.update('ct_assinaturas', { otp_tentativas: (Number(a.otp_tentativas) || 0) + 1 }, { id: 'eq.' + a.id });
    await evento(x.c.id, 'otp_errado', 'Código de verificação incorreto', x.c.responsavel, quem(req).ip);
    return { erro: 'Código incorreto. Confira e tente de novo.', status: 403 };
  }
  // acertou: o código é queimado na hora (não serve duas vezes)
  await db.update('ct_assinaturas', { otp_hash: null, otp_validado_em: agoraIso() }, { id: 'eq.' + a.id });
  await evento(x.c.id, 'otp_validado', 'Código de verificação validado (' + (a.otp_canal === 'email' ? 'e-mail' : 'WhatsApp') + ')', x.c.responsavel, quem(req).ip);
  return { ok: true };
}

async function assinarCliente(token, body, req) {
  body = body || {};
  const x = await contextoPublico(token);
  if (x.erro) return x;
  const a = x.cliente, c = x.c;
  if (!a) return { erro: 'Contrato sem signatário cliente.', status: 409 };
  if (a.status === 'assinado') return { erro: 'Este contrato já foi assinado por você. Não é possível assinar duas vezes.', status: 409 };
  if (x.st !== 'aguardando' && x.st !== 'parcial') return { erro: 'Este contrato não está aberto para assinatura.', status: 410 };
  if (!a.otp_validado_em || Date.now() - new Date(a.otp_validado_em).getTime() > ACEITE_MINUTOS * 60000) return { erro: 'Confirme o código de verificação antes de assinar.', status: 403 };
  if (body.li !== true || body.aceite !== true) return { erro: 'Marque que você leu e que está de acordo.' };
  const nome = limpa(body.nome, 160);
  if (nome.split(' ').length < 2) return { erro: 'Digite o seu nome completo.' };
  // o documento ainda é o MESMO que foi gerado?
  if (sha256(c.corpo) !== c.hash || (body.hash && body.hash !== c.hash)) return { erro: 'O documento não confere com o registro. Assinatura bloqueada.', status: 409 };
  const q = quem(req);
  await db.update('ct_assinaturas', {
    status: 'assinado', metodo: 'Código de verificação (' + (a.otp_canal === 'email' ? 'e-mail' : 'WhatsApp') + ') + aceite eletrônico',
    assinado_em: agoraIso(), ip: q.ip, user_agent: q.user_agent, hash_documento: c.hash, nome_digitado: nome,
    consentimento_versao: CONSENTIMENTO.versao, consentimento_texto: CONSENTIMENTO.texto, sessao: sha256(String(token)).slice(0, 16)
  }, { id: 'eq.' + a.id });
  await evento(c.id, 'aceite', 'Cliente aceitou os termos (consentimento versão ' + CONSENTIMENTO.versao + ')', nome, q.ip);
  await evento(c.id, 'assinado_cliente', nome + ' assinou o contrato', nome, q.ip);
  const fim = await fechaSeCompleto(c.id);
  await meta.avisa('ct');
  return { ok: true, concluido: fim.concluido, link: fim.url || null };
}

/* ---------------- conclusão, PDF e verificação ---------------- */
// O PDF oficial sai daqui, do servidor, a partir do texto congelado e
// dos registros de assinatura. Mesmo conteúdo = mesmo arquivo.
function montaPdf(c, ass) {
  const blocos = [{ t: 'h1', x: 'Contrato ' + c.codigo + (c.versao > 1 ? ' — versão ' + c.versao : '') }];
  String(c.corpo).split(/\n{2,}/).forEach(function (par) { if (par.trim()) blocos.push({ t: 'p', x: par.trim() }); });
  blocos.push({ t: 'pagina' }, { t: 'h1', x: 'Registro de Assinaturas e Evidências' },
    { t: 'p', x: 'Documento: ' + c.codigo + ' (versão ' + c.versao + ')\nGerado em: ' + dataHoraBr(c.created_at) + '\nModelo: ' + (c.modelo_nome || '') +
      ' (' + (c.tipo === 'padrao' ? 'contrato padrão' : 'contrato personalizado') + ')\nSHA-256 do conteúdo: ' + c.hash },
    { t: 'pq', x: 'Assinatura eletrônica realizada no sistema da Start Digital. Não se trata de assinatura digital com certificado ICP-Brasil.' }, { t: 'linha' });
  ass.forEach(function (a) {
    blocos.push({ t: 'h2', x: a.nome + (a.papel ? ' — ' + a.papel : '') });
    blocos.push({ t: 'p', x: a.status === 'assinado'
      ? 'Método: ' + (a.metodo || '') + '\nData: ' + dataHoraBr(a.assinado_em) + (a.nome_digitado ? '\nNome informado no ato: ' + a.nome_digitado : '') +
        (a.tipo === 'cliente' ? '\nIP: registrado conforme política de segurança' : '') + '\nDocumento assinado (SHA-256): ' + (a.hash_documento || '')
      : 'Assinatura pendente.' });
  });
  blocos.push({ t: 'linha' }, { t: 'pq', x: 'Para conferir se este documento corresponde ao registro: ' + u.appUrl() + '/verificar/' + c.codigo });
  return pdf.gera(blocos, { rodape: c.codigo + ' · ' + u.appUrl().replace(/^https?:\/\//, '') + '/verificar/' + c.codigo });
}

async function fechaSeCompleto(contratoId) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + contratoId, select: '*' });
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + contratoId, select: '*', order: 'ordem.asc' });
  if (!c || c.status !== 'aguardando' || !ass.length || !ass.every(function (a) { return a.status === 'assinado'; })) return { concluido: false };
  // confere a integridade de novo antes de fechar
  if (sha256(c.corpo) !== c.hash || !ass.every(function (a) { return a.hash_documento === c.hash; })) {
    await evento(c.id, 'integridade', 'ATENÇÃO: o conteúdo não confere com o hash registrado. Contrato NÃO concluído.', 'sistema');
    return { concluido: false };
  }
  const agora = agoraIso();
  const arquivo = montaPdf(Object.assign({}, c, { concluido_em: agora }), ass);
  await db.update('ct_contratos', { status: 'concluido', concluido_em: agora, pdf_hash: crypto.createHash('sha256').update(arquivo).digest('hex'), updated_at: agora }, { id: 'eq.' + c.id });
  await evento(c.id, 'concluido', 'Contrato concluído: todas as assinaturas registradas. PDF final gerado.', 'sistema');
  // a cópia final vai por um link NOVO (o link de assinatura deixa de valer)
  const link = await novoLink(c.id, 30);
  const nome = u.firstName(c.responsavel || c.cliente_nome);
  const r1 = await manda(c, 'email', 'Seu contrato com a Start foi concluído', 'Olá, ' + nome + '.\n\nSeu contrato com a Start foi concluído, com a assinatura de todas as partes.\n\nAcesse a sua cópia final (PDF):\n' + link.url + '\n\nStart Digital');
  const r2 = await manda(c, 'whatsapp', '', 'Seu contrato com a Start foi concluído ✅\n\nVocê pode acessar sua cópia aqui:\n' + link.url);
  await evento(c.id, 'copia_final', 'Cópia final enviada ao cliente — e-mail: ' + (r1.status === 'enviado' ? 'enviado' : 'não enviado') + '; WhatsApp: ' + (r2.status === 'enviado' ? 'enviado' : 'não enviado'), 'sistema');
  return { concluido: true, url: link.url };
}

async function pdfInterno(id, autor) {
  const d = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: '*' });
  if (!d) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!podeVer(d, autor)) return { erro: 'Você não tem acesso a esse contrato.', status: 403 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + d.id, select: '*', order: 'ordem.asc' });
  return { arquivo: montaPdf(d, ass), nome: d.codigo + '.pdf' };
}
async function pdfPublico(token) {
  const x = await contextoPublico(token);
  if (x.erro) return x;
  if (x.st !== 'concluido') return { erro: 'O PDF final fica disponível quando todas as partes assinarem.', status: 409 };
  return { arquivo: montaPdf(x.c, x.ass), nome: x.c.codigo + '.pdf' };
}

// Página pública de verificação: diz se o documento existe e está
// íntegro. NÃO mostra o contrato, nem nomes, nem valores.
async function verificar(codigo) {
  codigo = String(codigo || '').toUpperCase().trim();
  if (!/^CTR-\d{4}-[A-Z0-9]{6}$/.test(codigo)) return { existe: false };
  const c = await db.selectOne('ct_contratos', { codigo: 'eq.' + codigo, select: 'id,codigo,versao,status,corpo,hash,expira_em,created_at,concluido_em' });
  if (!c) return { existe: false };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: 'tipo,status,hash_documento' });
  const st = statusDe(c, ass);
  return { existe: true, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st],
    gerado_em: c.created_at, concluido_em: c.concluido_em, hash: c.hash, integro: sha256(c.corpo) === c.hash,
    assinaturas: ass.filter(function (a) { return a.status === 'assinado'; }).length, total: ass.length };
}

module.exports = {
  CONSENTIMENTO, TERMO, STATUS_NOME, CAMPOS, sha256, preenche, statusDe, docFormatado, mascaraEmail, mascaraFone,
  config, salvaConfig, modelos, salvaModelo, signatarios, salvaSignatario, minhaAssinatura, autorizar, revogar,
  gerar, lista, detalhe, reenviar, cancelar, assinarInterno, abrir, pedirCodigo, validarCodigo, assinarCliente,
  pdfInterno, pdfPublico, verificar, montaPdf
};
