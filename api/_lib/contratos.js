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
const docx = require('./docx');
const regua = require('./ct-regua');
const visual = require('./ct-visual');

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
const CAMPOS = ['cliente_nome', 'razao_social', 'documento', 'cnpj', 'cpf', 'endereco', 'responsavel', 'email', 'whatsapp',
  'servico', 'valor', 'setup', 'mensalidade', 'vencimento', 'condicoes', 'bonus', 'data_inicio', 'closer', 'observacoes', 'codigo', 'data_hoje'];
// O desenho atual do PDF. Contrato concluido guarda com qual desenho
// foi fechado, para continuar saindo igual ao que o cliente recebeu.
const PDF_LAYOUT = 4;                           // 4: assinaturas visuais (cursiva/desenho) e rubricas dentro do documento
const BASE_LEGAL = 'Art. 4º, II da Lei 14.063/2020 e Regulamento 910/2014/EC';
const SEM_BONUS = 'Não há bônus adicionais neste contrato.';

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
// CPF e so numero. CNPJ pode ter letras (o formato novo da Receita):
// 12 posicoes de letra ou numero + 2 digitos verificadores.
function docLimpo(v) {
  const t = String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, '');
  return /[A-Z]/.test(t) && !/^[0-9A-Z]{12}\d{2}$/.test(t) ? t.replace(/[A-Z]/g, '') : t;
}
function cnpjValido(v) {
  const c = docLimpo(v);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const dv = function (base) {
    let soma = 0, peso = 2;
    for (let i = base.length - 1; i >= 0; i--) { soma += (base.charCodeAt(i) - 48) * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = soma % 11; return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12)), d2 = dv(c.slice(0, 12) + d1);
  return c.slice(12) === String(d1) + String(d2);
}
function docFormatado(d) {
  d = docLimpo(d);
  if (d.length === 14) return d.replace(/^(.{2})(.{3})(.{3})(.{4})(\d{2})$/, '$1.$2.$3/$4-$5');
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
  return { auto_personalizado: v.auto_personalizado === true, validade_dias: dias >= 1 && dias <= 90 ? Math.round(dias) : 15, automacao: regua.normaliza(v.automacao) };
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

/* ---------------- bônus ---------------- */
// O catálogo de bônus (ex.: "Posicione"). O gestor cadastra; a closer
// só marca quais entram naquele contrato.
async function bonus(soAtivos) {
  const q = { select: '*', order: 'nome.asc' };
  if (soAtivos) q.ativo = 'is.true';
  return (await db.select('ct_bonus', q)).map(function (b) {
    return { id: b.id, nome: b.nome, descricao: b.descricao || '', ativo: b.ativo !== false };
  });
}
async function salvaBonus(body) {
  body = body || {};
  const id = limpa(body.id, 60);
  const patch = { updated_at: agoraIso() };
  if (!id || body.nome !== undefined) {
    patch.nome = limpa(body.nome, 120);
    if (!patch.nome) return { erro: 'Dê um nome ao bônus.' };
  }
  if (!id || body.descricao !== undefined) patch.descricao = String(body.descricao == null ? '' : body.descricao).replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, 3000);
  if (body.ativo !== undefined) patch.ativo = body.ativo !== false;
  const linha = id ? await db.update('ct_bonus', patch, { id: 'eq.' + id }) : await db.insert('ct_bonus', patch);
  if (!linha) return { erro: 'Bônus não encontrado.', status: 404 };
  return { id: linha.id };
}
// Como os bônus entram no texto do contrato.
function textoDosBonus(lista) {
  return (lista || []).map(function (b) { return '• ' + b.nome + (b.descricao ? '\n' + b.descricao : ''); }).join('\n\n');
}

/* ---------------- busca do CNPJ ---------------- */
// Consulta os dados públicos da empresa (os mesmos do cartão CNPJ da
// Receita) para a closer não digitar tudo. Dois serviços públicos e
// gratuitos, um de reserva do outro. Se nenhum responder, a tela só
// avisa e a pessoa preenche à mão — a busca nunca trava o contrato.
async function buscaJson(url) {
  const corta = new AbortController();
  const t = setTimeout(function () { corta.abort(); }, 7000);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'StartDigital-CRM' }, signal: corta.signal });
    if (r.status === 404 || r.status === 400) return { nao: true };
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; } finally { clearTimeout(t); }
}
function titulo(t) {
  return String(t || '').toLowerCase().replace(/(^|[\s\-\/(])([a-zà-ú])/g, function (_, a, b) { return a + b.toUpperCase(); })
    .replace(/\b(D[aeo]s?|E)\b/g, function (x) { return x.toLowerCase(); }).trim();
}
function montaEndereco(p) {
  const rua = [titulo([p.tipo, p.logradouro].filter(Boolean).join(' ')), p.numero].filter(Boolean).join(', ');
  const cep = soNumeros(p.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2');
  return [rua, titulo(p.complemento), titulo(p.bairro), [titulo(p.cidade), String(p.uf || '').toUpperCase()].filter(Boolean).join('/'), cep ? 'CEP ' + cep : '']
    .filter(Boolean).join(', ');
}
async function consultaCnpj(doc) {
  const cnpj = docLimpo(doc);
  if (cnpj.length !== 14) return { erro: 'O CNPJ tem 14 posições.' };
  if (!cnpjValido(cnpj)) return { erro: 'Esse CNPJ não confere. Veja se algum número ficou trocado.' };
  const base1 = (process.env.CNPJ_API_URL || 'https://brasilapi.com.br/api/cnpj/v1').replace(/\/+$/, '');
  const base2 = (process.env.CNPJ_API_URL_2 || 'https://publica.cnpj.ws/cnpj').replace(/\/+$/, '');
  let d = await buscaJson(base1 + '/' + cnpj), saida = null;
  if (d && !d.nao && d.razao_social) {
    saida = { razao_social: d.razao_social, fantasia: d.nome_fantasia, situacao: d.descricao_situacao_cadastral,
      endereco: montaEndereco({ tipo: d.descricao_tipo_de_logradouro, logradouro: d.logradouro, numero: d.numero, complemento: d.complemento, bairro: d.bairro, cidade: d.municipio, uf: d.uf, cep: d.cep }),
      email: d.email, telefone: d.ddd_telefone_1, socios: (d.qsa || []).map(function (x) { return x.nome_socio; }) };
  } else {
    const nao1 = !!(d && d.nao);
    d = await buscaJson(base2 + '/' + cnpj);
    const e = (d && d.estabelecimento) || null;
    if (d && !d.nao && d.razao_social && e) {
      saida = { razao_social: d.razao_social, fantasia: e.nome_fantasia, situacao: e.situacao_cadastral,
        endereco: montaEndereco({ tipo: e.tipo_logradouro, logradouro: e.logradouro, numero: e.numero, complemento: e.complemento, bairro: e.bairro, cidade: (e.cidade || {}).nome, uf: (e.estado || {}).sigla, cep: e.cep }),
        email: e.email, telefone: String(e.ddd1 || '') + String(e.telefone1 || ''), socios: (d.socios || []).map(function (x) { return x.nome; }) };
    } else if (nao1 || (d && d.nao)) return { erro: 'Não achei esse CNPJ na Receita. Confira o número ou preencha à mão.', status: 404 };
    else return { erro: 'A consulta do CNPJ não respondeu agora. Preencha à mão ou tente de novo em instantes.', status: 503 };
  }
  const fone = soNumeros(saida.telefone);
  return {
    cnpj: docFormatado(cnpj), razao_social: limpa(saida.razao_social, 200), fantasia: limpa(titulo(saida.fantasia), 160),
    situacao: limpa(titulo(saida.situacao), 40), ativa: /^ativa$/i.test(String(saida.situacao || '').trim()),
    endereco: limpa(saida.endereco, 300), email: u.isEmail(String(saida.email || '').toLowerCase()) ? String(saida.email).toLowerCase() : '',
    telefone: fone.length >= 10 && fone.length <= 11 ? fone : '',
    socios: (saida.socios || []).filter(Boolean).slice(0, 8).map(function (n) { return limpa(titulo(n), 160); })
  };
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
  return { signatario: !!s, cargo: s ? (s.cargo || '') : '', termo: TERMO, nome: usuario.name || '', visual: visual.paraTela(await visual.doUsuario(usuario.id)),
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
// O LINK DO CLIENTE. O token não é guardado: no banco fica só o hash
// dele e uma "semente" sorteada. O token é calculado da semente + um
// segredo que só o servidor tem — por isso dá para COPIAR DE NOVO o
// mesmo link sem criar outro, e quem ler o banco não abre contrato.
function tokenDe(contratoId, semente) {
  return crypto.createHmac('sha256', process.env.APP_SECRET || process.env.ADMIN_SECRET || 'start-rh-dev-secret')
    .update('ct-link|' + contratoId + '|' + semente).digest('base64url');
}
async function novoLink(contratoId, dias) {
  const semente = crypto.randomBytes(16).toString('hex');
  const token = tokenDe(contratoId, semente);
  const expira = new Date(Date.now() + dias * 86400000).toISOString();
  await db.update('ct_contratos', { token_hash: sha256(token), token_semente: semente, expira_em: expira, updated_at: agoraIso() }, { id: 'eq.' + contratoId });
  return { token: token, url: u.appUrl() + '/assinar/' + token, expira_em: expira };
}
// O link que JÁ existe (o mesmo que foi enviado), se ainda dá para reconstruir.
function linkAtual(c) {
  if (!c || !c.token_semente || !c.token_hash) return null;
  const token = tokenDe(c.id, c.token_semente);
  return sha256(token) === c.token_hash ? u.appUrl() + '/assinar/' + token : null;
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
// O QUE A CLOSER CONFERE antes de enviar (a "conferência final"). O servidor
// monta o resumo com os dados REAIS do pedido; a tela mostra, a closer marca
// item por item e devolve o MESMO resumo. Se qualquer dado mudar no caminho,
// os dois deixam de bater e a conferência anterior não vale mais.
function resumoConferencia(d) {
  return { setup: d.setup ? dinheiro(d.setup) : 'Sem setup', mensalidade: d.mensalidade ? dinheiro(d.mensalidade) : 'Sem mensalidade',
    vencimento: d.vencimento ? 'Dia ' + d.vencimento : 'Sem dia de vencimento', signatario: d.signatario };
}
const ITENS_CONFERENCIA = ['setup', 'mensalidade', 'vencimento', 'signatario'];

/* ============================================================
   GERAR E ENVIAR
   autor = { gestor, membro (closer da equipe), sessao, usuario, nome }
   ============================================================ */
// Confere um texto alterado à mão: só campos conhecidos e nenhuma chave quebrada.
function confereTextoEditado(t) {
  if (t.length < 40) return 'O contrato ficou vazio. Restaure o modelo original ou escreva o texto.';
  if (t.length > 120000) return 'O texto do contrato ficou grande demais.';
  const estranhos = (t.match(/\{\{\s*([a-z_]+)\s*\}\}/g) || []).map(function (x) { return x.replace(/[{}\s]/g, ''); })
    .filter(function (c) { return CAMPOS.indexOf(c) < 0; });
  if (estranhos.length) return 'Campo desconhecido no texto: {{' + estranhos[0] + '}}. Use só os campos da lista.';
  if (/\{\{|\}\}/.test(t.replace(/\{\{\s*[a-z_]+\s*\}\}/g, ''))) return 'Um campo entre chaves ficou quebrado (ex.: {{valor}} sem uma das chaves). Corrija ou restaure a cláusula.';
  return '';
}

// opts.previa = true → faz TUDO igual, mas não grava nada: devolve o
// texto exatamente como vai sair. É a "Visualizar prévia".
async function gerar(body, autor, req, opts) {
  body = body || {};
  const previa = !!(opts && opts.previa);
  if (!autor.gestor && !(autor.membro && autor.membro.funcao === 'closer')) return { erro: 'Só closer (ou o gestor) gera contrato.', status: 403 };

  // DUPLO CLIQUE: a tela manda uma etiqueta única por formulário. Se
  // o mesmo pedido chegar duas vezes, o segundo devolve o primeiro.
  const idem = limpa(body.idem, 80);
  if (!previa) {
    if (!/^[A-Za-z0-9-]{16,80}$/.test(idem)) return { erro: 'Pedido sem identificação. Recarregue a tela e tente de novo.' };
    const ja = await db.selectOne('ct_contratos', { idem: 'eq.' + idem, select: 'id,codigo,envio' });
    if (ja) return { id: ja.id, codigo: ja.codigo, envio: ja.envio || {}, repetido: true };
  }

  const modelo = await db.selectOne('ct_modelos', { id: 'eq.' + limpa(body.modelo_id, 60), ativo: 'is.true', select: '*' });
  if (!modelo) return { erro: 'Escolha um modelo de contrato.' };

  // ALTERAR CONTRATO: a closer pode mandar o texto do modelo já ajustado
  // (ainda com os {{campos}}). Vale SÓ para este contrato — o modelo
  // mestre não é tocado em lugar nenhum deste caminho.
  const limpaTexto = function (t) { return String(t == null ? '' : t).replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); };
  let base = modelo.corpo, editado = null;
  if (body.corpo_personalizado != null && String(body.corpo_personalizado).trim()) {
    const t = limpaTexto(body.corpo_personalizado);
    if (t !== limpaTexto(modelo.corpo)) {
      const problema = confereTextoEditado(t);
      if (problema) return { erro: problema };
      editado = t; base = t;
    }
  }

  const dados = {
    cliente_nome: limpa(body.cliente_nome, 160), razao_social: limpa(body.razao_social, 200), documento: docLimpo(body.documento),
    endereco: limpa(body.endereco, 300),
    responsavel: limpa(body.responsavel, 160), email: limpa(body.email, 200).toLowerCase(), whatsapp: soNumeros(body.whatsapp),
    servico: limpa(body.servico, 200), condicoes: String(body.condicoes == null ? '' : body.condicoes).trim().slice(0, 2000),
    data_inicio: /^\d{4}-\d{2}-\d{2}$/.test(String(body.data_inicio || '')) ? body.data_inicio : null,
    observacoes: String(body.observacoes == null ? '' : body.observacoes).trim().slice(0, 1000)
  };
  if (!dados.cliente_nome) return { erro: 'Diga o nome do cliente.' };
  if (!dados.responsavel) return { erro: 'Diga quem assina pelo cliente.' };
  if (dados.documento && dados.documento.length !== 11 && dados.documento.length !== 14) return { erro: 'Confira o CPF ou CNPJ.' };
  if (dados.documento.length === 11 && /[A-Z]/.test(dados.documento)) return { erro: 'Confira o CPF.' };

  // BÔNUS: o contrato guarda uma CÓPIA do que foi escolhido agora.
  const pedidos = Array.isArray(body.bonus_ids) ? body.bonus_ids.map(function (x) { return limpa(x, 60); }).filter(Boolean).slice(0, 20) : [];
  const escolhidos = pedidos.length ? (await bonus(true)).filter(function (b) { return pedidos.indexOf(b.id) >= 0; })
    .map(function (b) { return { id: b.id, nome: b.nome, descricao: b.descricao }; }) : [];
  if (escolhidos.length !== pedidos.filter(function (x, i) { return pedidos.indexOf(x) === i; }).length) return { erro: 'Um dos bônus escolhidos não existe mais. Recarregue a tela.' };
  if (dados.email && !u.isEmail(dados.email)) return { erro: 'Confira o e-mail do cliente.' };
  if (dados.whatsapp && (dados.whatsapp.length < 10 || dados.whatsapp.length > 13)) return { erro: 'Confira o WhatsApp do cliente (com DDD).' };
  // sem nenhum contato não há como mandar o link nem o código de verificação
  if (!dados.email && !dados.whatsapp) return { erro: 'Informe o e-mail ou o WhatsApp do cliente: é por ali que ele recebe o link e o código.' };
  if (!dados.servico) return { erro: 'Diga qual é o serviço contratado.' };
  // SETUP, MENSALIDADE e VENCIMENTO: cada um pode não existir (aí o contrato diz isso com todas as letras)
  const vazio = function (v) { return v == null || String(v).trim() === ''; };
  const setup = vazio(body.setup) ? null : meta.centavosDe(body.setup), mensalidade = vazio(body.mensalidade) ? null : meta.centavosDe(body.mensalidade);
  if (!vazio(body.setup) && (setup === null || setup < 0)) return { erro: 'Não entendi o valor do setup. Escreva assim: 1.500,00' };
  if (!vazio(body.mensalidade) && (mensalidade === null || mensalidade < 0)) return { erro: 'Não entendi o valor da mensalidade. Escreva assim: 1.250,00' };
  const vencimento = vazio(body.vencimento) ? null : Number(String(body.vencimento).replace(/\D+/g, ''));
  if (vencimento !== null && !(Number.isInteger(vencimento) && vencimento >= 1 && vencimento <= 31)) return { erro: 'O dia de vencimento vai de 1 a 31.' };
  // o "valor" do contrato: o que foi escrito; em branco, vale a mensalidade (ou o setup)
  const centavos = vazio(body.valor) ? (mensalidade || setup || null) : meta.centavosDe(body.valor);
  if (centavos === null || centavos <= 0) return { erro: vazio(body.valor) ? 'Informe a mensalidade, o setup ou o valor do contrato.' : 'Não entendi o valor. Escreva assim: 3.500,00' };
  const resumo = resumoConferencia({ setup: setup, mensalidade: mensalidade, vencimento: vencimento, signatario: dados.responsavel });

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

  let codigo = previa ? 'CTR-' + meta.hojeSP().slice(0, 4) + '-XXXXXX' : '';
  for (let i = 0; i < 6 && !codigo; i++) {
    const c = 'CTR-' + meta.hojeSP().slice(0, 4) + '-' + sorteia(6);
    if (!(await db.selectOne('ct_contratos', { codigo: 'eq.' + c, select: 'id' }))) codigo = c;
  }

  // O TEXTO DEFINITIVO. A partir daqui ele não muda mais.
  // Bônus: entram onde o modelo tiver {{bonus}}. Se o modelo não tiver
  // esse campo e a closer marcou bônus, eles vão num bloco ao final.
  const temCampoBonus = /\{\{\s*bonus\s*\}\}/.test(base);
  const corpoModelo = base + (escolhidos.length && !temCampoBonus ? '\n\nBÔNUS INCLUÍDOS NESTE CONTRATO\n\n{{bonus}}' : '');
  const r = preenche(corpoModelo, Object.assign({}, dados, {
    bonus: escolhidos.length ? textoDosBonus(escolhidos) : SEM_BONUS,
    documento: docFormatado(dados.documento), cnpj: docFormatado(dados.documento), cpf: docFormatado(dados.documento),
    razao_social: dados.razao_social || dados.cliente_nome, whatsapp: dados.whatsapp,
    valor: dinheiro(centavos), setup: setup ? dinheiro(setup) : 'não há', mensalidade: mensalidade ? dinheiro(mensalidade) : 'não há', vencimento: vencimento ? 'dia ' + vencimento : 'não se aplica',
    data_inicio: dataBr(dados.data_inicio), closer: closerNome, codigo: codigo, data_hoje: dataBr(meta.hojeSP())
  }));
  const obrigatorios = r.faltando.filter(function (c) { return ['condicoes', 'observacoes'].indexOf(c) < 0; });
  if (obrigatorios.length) return { erro: 'O modelo pede um dado que ficou em branco: ' + obrigatorios.join(', ').replace(/_/g, ' ') + '.' };

  const cfg = await config();
  // mexeu numa cláusula = contrato personalizado (mesmo que o modelo seja padrão)
  const tipo = modelo.padrao !== false && !editado ? 'padrao' : 'personalizado';
  // ONDE CADA UM ASSINA: o desenho das páginas do contrato (o mesmo do PDF) e as posições padrão do modelo
  const internosP = await signatarios(true);
  const desenho = desenhoDoTexto(r.texto, codigo, versao);
  const doModelo = modelo.campos && Number(modelo.campos.paginas) === desenho.paginas.length ? camposDeQuem(modelo.campos.itens, internosP, desenho.paginas.length) : [];
  if (previa) {
    const podeAutoP = tipo === 'padrao' || cfg.auto_personalizado;
    return { texto: r.texto, modelo_id: modelo.id, desenho: desenho, campos_padrao: doModelo, campos_padrao_fora: !!(modelo.campos && (modelo.campos.itens || []).length && !doModelo.length), pode_padrao: !!autor.gestor, tipo: tipo, personalizado: !!editado, modelo_nome: modelo.nome, versao: versao, codigo: codigo,
      // o que a closer vai conferir antes de enviar — os dados reais DESTE pedido
      conferencia: resumo, cliente_nome: dados.cliente_nome, contatos: { whatsapp: dados.whatsapp, email: dados.email },
      valor: dinheiro(centavos), bonus: escolhidos.map(function (b) { return b.nome; }),
      signatarios: internosP.map(function (s) { return { quem: 'u:' + s.user_id, nome: s.nome, papel: s.cargo || 'Start Digital', automatica: !!(podeAutoP && s.autorizado) }; })
        .concat([{ quem: 'cliente', nome: dados.responsavel, papel: 'Contratante', automatica: false, cliente: true }]),
      rodape: ['Assinatura eletrônica, conforme ' + BASE_LEGAL + '.', 'Hash do documento original (SHA-256): calculado no envio', 'Validação: ' + u.appUrl() + '/verificar/' + codigo] };
  }
  // CONFERÊNCIA FINAL: sem os quatro itens marcados, ou com dados diferentes dos conferidos, nada é enviado
  const conf = body.conferencia && typeof body.conferencia === 'object' ? body.conferencia : {}, marcados = conf.marcados || {}, vistos = conf.dados || {};
  if (!ITENS_CONFERENCIA.every(function (k) { return marcados[k] === true; })) return { erro: 'Confira e marque as quatro informações antes de enviar: setup, mensalidade, vencimento e nome do signatário.', status: 409 };
  if (!ITENS_CONFERENCIA.every(function (k) { return vistos[k] === resumo[k]; })) return { erro: 'Os dados do contrato mudaram depois da conferência. Confira de novo antes de enviar.', status: 409 };
  // as posições das assinaturas: as que a closer marcou na conferência; se ela não mexeu, as do modelo.
  // Campo em página que não existe (o texto mudou de tamanho) não passa: é preciso posicionar de novo.
  const marcou = Array.isArray(conf.campos);
  if (marcou && camposValidos(conf.campos).some(function (cp) { return cp.pagina >= desenho.paginas.length; })) return { erro: 'O documento mudou de tamanho depois que as assinaturas foram posicionadas. Abra "Posicionar assinaturas" e confira de novo.', status: 409 };
  const campos = marcou ? camposDeQuem(conf.campos, internosP, desenho.paginas.length) : doModelo;
  const q = quem(req);
  const uid = (autor.sessao && autor.sessao.uid) || null;
  const venda = limpa(body.venda_id, 60) || null, lead = limpa(body.lead_id, 60) || null;
  const c = await db.insert('ct_contratos', Object.assign({}, dados, {
    codigo: codigo, versao: versao, substitui_id: anterior ? anterior.id : null, status: 'aguardando', tipo: tipo,
    modelo_id: modelo.id, modelo_nome: modelo.nome, valor_centavos: centavos, setup_centavos: setup || null, mensalidade_centavos: mensalidade || null, vencimento_dia: vencimento,
    conferencia: { por: autor.nome || 'senha mestra', em: agoraIso(), versao: versao, dados: Object.assign({}, resumo, { whatsapp: dados.whatsapp, email: dados.email }) },
    corpo: r.texto, hash: sha256(r.texto), bonus: escolhidos, closer_id: closerId, closer_nome: closerNome, campos: campos.length ? campos : null,
    // de qual "versão" do modelo nasceu; e, se a closer alterou cláusulas, o
    // original e o alterado ficam guardados (para um dia comparar lado a lado)
    modelo_atualizado_em: modelo.updated_at || null,
    personalizacao: editado ? { original: limpaTexto(modelo.corpo), editado: editado, por: autor.nome || 'senha mestra', em: agoraIso() } : null,
    criado_por: uid, criado_por_nome: autor.nome || 'senha mestra', venda_id: venda, lead_id: lead, idem: idem, envio: {}
  }));
  await evento(c.id, 'criado', 'Contrato ' + codigo + ' (versão ' + versao + ') gerado por ' + (autor.nome || 'senha mestra') + ' — modelo "' + modelo.nome + '"' +
    (escolhidos.length ? ' — bônus: ' + escolhidos.map(function (b) { return b.nome; }).join(', ') : '') +
    (editado ? ' — com cláusulas alteradas só neste contrato (personalizado)' : ''), autor.nome, q.ip);
  await evento(c.id, 'conferido', 'Conferência final feita por ' + (autor.nome || 'senha mestra') + ' — setup: ' + resumo.setup + '; mensalidade: ' + resumo.mensalidade + '; vencimento: ' + resumo.vencimento.toLowerCase() + '; signatário: ' + resumo.signatario, autor.nome, q.ip);
  if (campos.length) await evento(c.id, 'posicoes', 'Assinaturas posicionadas no documento: ' + campos.length + (campos.length === 1 ? ' campo' : ' campos') + (marcou ? ' definidos por ' + (autor.nome || 'senha mestra') : ' (posições padrão do modelo)'), autor.nome, q.ip);
  if (anterior && anterior.status !== 'cancelado') {
    await regua.encerra(anterior.id, 'substituido', autor.nome);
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
    const linha = {
      contrato_id: c.id, tipo: 'interno', user_id: s.user_id, nome: s.nome, papel: s.cargo || 'Start Digital', ordem: s.ordem,
      status: auto ? 'assinado' : 'pendente', metodo: auto ? 'Autorização eletrônica interna registrada' : null,
      autorizacao_id: auto ? s.autorizacao_id : null, assinado_em: auto ? agoraIso() : null, hash_documento: auto ? c.hash : null
    };
    // a figura da assinatura (cursiva/rubrica) que a pessoa escolheu vai COPIADA para este contrato:
    // se ela trocar de assinatura depois, este documento continua como foi assinado
    const fig = auto ? await visual.doUsuario(s.user_id) : null;
    if (fig) linha.visual = fig;
    await db.insert('ct_assinaturas', linha);
    if (auto) aplicadas++;
  }
  if (internos.length) {
    await evento(c.id, 'internas', 'Assinaturas internas processadas: ' + aplicadas + ' de ' + internos.length + ' aplicadas mediante autorização registrada' +
      (aplicadas < internos.length ? ' (' + (internos.length - aplicadas) + ' aguardando assinatura manual)' : ''), 'sistema');
  }
  await db.insert('ct_assinaturas', { contrato_id: c.id, tipo: 'cliente', nome: dados.responsavel, papel: 'Contratante', ordem: 100, status: 'pendente' });

  // ENVIO AUTOMÁTICO pelos dois canais + início do acompanhamento (a closer não clica em mais nada)
  const link = await novoLink(c.id, cfg.validade_dias);
  const envio = await regua.envioInicial(c, link.url, autor.nome);
  await meta.avisa('ct');
  return { id: c.id, codigo: codigo, envio: envio };
}

/* ---------------- leitura no painel ---------------- */
function podeVer(c, autor) { return autor.gestor || (autor.membro && autor.membro.id === c.closer_id) || !!autor.signatario; }

async function lista(params, autor) {
  params = params || {};
  // rede de segurança do agendador: quem está com a tela aberta também faz a régua andar (com freio)
  try { await regua.agendador(); await regua.tique(); } catch (e) { console.error('[contratos/tique]', e.message); }
  const q = { select: 'id,codigo,versao,status,tipo,cliente_nome,servico,valor_centavos,closer_id,closer_nome,expira_em,envio,created_at,updated_at,concluido_em,personalizacao,regua', order: 'created_at.desc' };
  if (!autor.gestor && !autor.signatario) q.closer_id = 'eq.' + ((autor.membro && autor.membro.id) || '00000000-0000-0000-0000-000000000000');
  const contratos = await db.select('ct_contratos', q);
  const ids = contratos.map(function (c) { return c.id; });
  const ass = ids.length ? await db.select('ct_assinaturas', { contrato_id: 'in.(' + ids.join(',') + ')', select: 'contrato_id,tipo,nome,status,ordem', order: 'ordem.asc' }) : [];
  const selo = sha256(JSON.stringify([contratos.map(function (c) { return [c.id, c.status, c.updated_at, c.regua && c.regua.manual]; }), ass.map(function (a) { return [a.contrato_id, a.nome, a.status]; })])).slice(0, 16);
  if (params.selo && params.selo === selo) return { igual: true, selo: selo };
  const linhas = contratos.map(function (c) {
    const meus = ass.filter(function (a) { return a.contrato_id === c.id; });
    const st = statusDe(c, meus);
    return { id: c.id, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st], tipo: c.tipo, alterado: !!c.personalizacao,
      cliente_nome: c.cliente_nome, servico: c.servico, valor_centavos: Number(c.valor_centavos) || 0, closer_id: c.closer_id, closer_nome: c.closer_nome || '',
      created_at: c.created_at, envio: c.envio || {},
      // 7 lembretes sem assinatura: a closer precisa acompanhar na mão
      manual: !!(c.regua && c.regua.manual && (st === 'aguardando' || st === 'parcial' || st === 'expirado')),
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
  const [ass, evs, envios, cfg] = await Promise.all([
    db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: '*', order: 'ordem.asc' }),
    db.select('ct_eventos', { contrato_id: 'eq.' + c.id, select: 'tipo,texto,autor,created_at', order: 'created_at.asc' }),
    db.select('ct_envios', { contrato_id: 'eq.' + c.id, select: '*' }).catch(function () { return []; }),
    config()
  ]);
  const st = statusDe(c, ass);
  return {
    // o acompanhamento automático da assinatura (régua de lembretes)
    acompanhamento: regua.acompanhamento(c, ass, envios, cfg.automacao),
    mexe: !!(autor.gestor || (autor.membro && autor.membro.id === c.closer_id)),
    contrato: { id: c.id, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st], tipo: c.tipo, modelo_nome: c.modelo_nome,
      cliente_nome: c.cliente_nome, razao_social: c.razao_social || '', documento: docFormatado(c.documento), responsavel: c.responsavel,
      endereco: c.endereco || '', bonus: Array.isArray(c.bonus) ? c.bonus : [],
      modelo_id: c.modelo_id || null, alterado: !!c.personalizacao,
      // para a "nova versão" continuar de onde a closer parou (só para quem gera contrato)
      texto_editado: c.personalizacao && (autor.gestor || (autor.membro && autor.membro.id === c.closer_id)) ? c.personalizacao.editado : null,
      link_vencido: !!(c.expira_em && new Date(c.expira_em).getTime() < Date.now()),
      email: c.email || '', whatsapp: c.whatsapp || '', servico: c.servico, valor_centavos: Number(c.valor_centavos) || 0, condicoes: c.condicoes || '',
      setup_centavos: c.setup_centavos == null ? null : Number(c.setup_centavos), mensalidade_centavos: c.mensalidade_centavos == null ? null : Number(c.mensalidade_centavos), vencimento_dia: c.vencimento_dia || null,
      conferido_por: c.conferencia ? c.conferencia.por : '', conferido_em: c.conferencia ? c.conferencia.em : null,
      data_inicio: c.data_inicio, observacoes: c.observacoes || '', closer_id: c.closer_id, closer_nome: c.closer_nome || '', criado_por_nome: c.criado_por_nome || '',
      created_at: c.created_at, concluido_em: c.concluido_em, expira_em: c.expira_em, envio: c.envio || {}, corpo: c.corpo,
      // o hash completo é coisa de auditoria: na tela vai só o começo
      hash_curto: String(c.hash).slice(0, 12) + '…', integro: sha256(c.corpo) === c.hash, substitui_id: c.substitui_id, verificar: u.appUrl() + '/verificar/' + c.codigo },
    assinaturas: ass.map(function (a) {
      return { id: a.id, tipo: a.tipo, nome: a.nome, papel: a.papel || '', status: a.status, metodo: a.metodo || '', assinado_em: a.assinado_em,
        automatica: !!a.autorizacao_id, minha: !!(autor.usuario && a.user_id === autor.usuario.id), visual: visual.paraTela(a.visual),
        nome_digitado: a.nome_digitado || '', ip: autor.gestor ? (a.ip || '') : '' };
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
  const envio = await regua.reenvio(c, link.url, canais, autor.nome);
  await meta.avisa('ct');
  return { envio: envio };
}

// COPIAR LINK DE ASSINATURA — um por signatário.
//   cliente → o MESMO link já enviado (não nasce link novo a cada clique).
//             Se venceu, ou é um link antigo que não dá para reconstruir,
//             a tela oferece "Gerar novo link" (aí o anterior deixa de valer).
//   interno → o atalho para o contrato dentro do painel: a pessoa entra
//             com o PRÓPRIO login e assina com a senha, como sempre.
// O link de uma pessoa nunca assina por outra: o do cliente só mexe na
// assinatura do cliente; o interno exige o login daquele signatário.
async function linkDoSignatario(body, autor) {
  body = body || {};
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(body.id, 60), select: '*' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!autor.gestor && !(autor.membro && autor.membro.id === c.closer_id)) return { erro: 'Esse contrato não é seu.', status: 403 };
  const a = await db.selectOne('ct_assinaturas', { id: 'eq.' + limpa(body.assinatura_id, 60), contrato_id: 'eq.' + c.id, select: 'id,tipo,nome,status' });
  if (!a) return { erro: 'Signatário não encontrado neste contrato.', status: 404 };
  if (a.status === 'assinado') return { erro: a.nome + ' já assinou este contrato.', status: 409 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: 'tipo,status' });
  const st = statusDe(c, ass);
  if (st !== 'aguardando' && st !== 'parcial' && st !== 'expirado') return { erro: 'Este contrato não está aberto para assinatura.', status: 409 };
  const quemFez = autor.nome || 'senha mestra';
  // anota no histórico — mas uma vez só a cada meia hora por pessoa, para não encher
  const anota = async function (tipo, texto) {
    const ult = await db.select('ct_eventos', { contrato_id: 'eq.' + c.id, tipo: 'eq.' + tipo, autor: 'eq.' + quemFez, select: 'created_at,texto', order: 'created_at.desc' });
    if (tipo === 'link_copiado' && ult.length && ult[0].texto === texto && Date.now() - new Date(ult[0].created_at).getTime() < 30 * 60000) return;
    await evento(c.id, tipo, texto, quemFez);
  };
  if (a.tipo === 'interno') {
    await anota('link_copiado', 'Link de assinatura de ' + a.nome + ' copiado por ' + quemFez);
    return { url: u.appUrl() + '/admin#contrato=' + c.id, interno: true, nome: a.nome };
  }
  const vencido = st === 'expirado';
  let url = vencido ? null : linkAtual(c);
  if (!url) {
    if (body.novo !== true) return { precisa_novo: true, motivo: vencido ? 'vencido' : 'antigo', nome: a.nome };
    url = (await novoLink(c.id, (await config()).validade_dias)).url;
    await anota('link_novo', 'Novo link de assinatura de ' + a.nome + ' gerado por ' + quemFez + ' (o anterior deixou de valer)');
    await meta.avisa('ct');
    return { url: url, novo: true, nome: a.nome };
  }
  await anota('link_copiado', 'Link de assinatura de ' + a.nome + ' copiado por ' + quemFez);
  return { url: url, nome: a.nome };
}

// O texto de um modelo, para a closer ajustar UMA CÓPIA dele (Alterar contrato).
async function textoDoModelo(id) {
  const m = await db.selectOne('ct_modelos', { id: 'eq.' + limpa(id, 60), ativo: 'is.true', select: 'id,nome,corpo,updated_at' });
  if (!m) return { erro: 'Modelo não encontrado.', status: 404 };
  return { id: m.id, nome: m.nome, corpo: m.corpo, atualizado_em: m.updated_at, campos: CAMPOS };
}

async function cancelar(id, autor) {
  const c = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: 'id,status,closer_id' });
  if (!c) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!autor.gestor && !(autor.membro && autor.membro.id === c.closer_id)) return { erro: 'Esse contrato não é seu.', status: 403 };
  if (c.status === 'concluido') return { erro: 'Contrato concluído não é cancelado: ele já foi assinado por todos. Se precisar trocar, gere uma nova versão.' };
  if (c.status === 'cancelado' || c.status === 'substituido') return { ok: true };
  await regua.encerra(c.id, 'cancelado', autor.nome);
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
  const patch = { status: 'assinado', metodo: 'Login no painel + confirmação de senha', assinado_em: agoraIso(), ip: q.ip, user_agent: q.user_agent,
    hash_documento: c.hash, consentimento_versao: CONSENTIMENTO.versao, consentimento_texto: CONSENTIMENTO.texto };
  const fig = visual.limpa(body.visual) || await visual.doUsuario(usuario.id);
  if (fig) patch.visual = fig;
  await db.update('ct_assinaturas', patch, { id: 'eq.' + a.id });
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
    // onde a assinatura e a rubrica do cliente vão aparecer (quando a closer posicionou)
    locais: camposValidos(c.campos).filter(function (cp) { return cp.quem === 'cliente'; }).map(function (cp) { return { tipo: cp.tipo, pagina: cp.pagina + 1 }; }),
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
  const patch = {
    status: 'assinado', metodo: 'Código de verificação (' + (a.otp_canal === 'email' ? 'e-mail' : 'WhatsApp') + ') + aceite eletrônico',
    assinado_em: agoraIso(), ip: q.ip, user_agent: q.user_agent, hash_documento: c.hash, nome_digitado: nome,
    consentimento_versao: CONSENTIMENTO.versao, consentimento_texto: CONSENTIMENTO.texto, sessao: sha256(String(token)).slice(0, 16)
  };
  // a figura da assinatura (cursiva ou desenhada) e a rubrica. Se não vier ou não servir, a assinatura
  // eletrônica vale do mesmo jeito — só não aparece o desenho no documento.
  const fig = visual.limpa(body.visual);
  if (fig) patch.visual = fig;
  await db.update('ct_assinaturas', patch, { id: 'eq.' + a.id });
  await evento(c.id, 'aceite', 'Cliente aceitou os termos (consentimento versão ' + CONSENTIMENTO.versao + ')', nome, q.ip);
  await evento(c.id, 'assinado_cliente', nome + ' assinou o contrato' + (fig ? ' (assinatura ' + (fig.tipo === 'desenho' ? 'desenhada' : 'cursiva') + (fig.r ? ' e rubrica' : '') + ')' : ''), nome, q.ip);
  const fim = await fechaSeCompleto(c.id);
  // ainda falta alguém da Start: o cliente recebe a confirmação de que a assinatura dele chegou
  if (!fim.concluido) { try { await regua.assinaturaRecebida(c, a); } catch (e) { console.error('[contratos/recebida]', e.message); } }
  await meta.avisa('ct');
  return { ok: true, concluido: fim.concluido, link: fim.url || null };
}

/* ---------------- onde cada um assina (campos posicionados) ---------------- */
// Um campo: { quem, assinatura_id, tipo: 'assinatura'|'rubrica', pagina, x, y, w, h } — medidas em fração da folha (0 a 1).
// "quem" identifica a pessoa sem depender do contrato: 'cliente' ou 'u:<id do usuário>' (serve para o modelo também).
function quemDoCampo(a) { return a.tipo === 'cliente' ? 'cliente' : (a.user_id ? 'u:' + a.user_id : ''); }
function camposValidos(lista) {
  const fr = function (v, min, max) { const n = Number(v); return n >= min && n <= max ? Math.round(n * 10000) / 10000 : null; };
  return (Array.isArray(lista) ? lista : []).slice(0, 200).map(function (cp) {
    if (!cp || typeof cp !== 'object') return null;
    const o = { quem: /^(cliente|u:[0-9a-f-]{36})$/.test(String(cp.quem || '')) ? cp.quem : '', assinatura_id: /^[0-9a-f-]{36}$/.test(String(cp.assinatura_id || '')) ? cp.assinatura_id : null,
      tipo: cp.tipo === 'rubrica' ? 'rubrica' : 'assinatura', pagina: Math.round(Number(cp.pagina)), x: fr(cp.x, 0, 0.98), y: fr(cp.y, 0, 0.98), w: fr(cp.w, 0.03, 0.8), h: fr(cp.h, 0.015, 0.4) };
    if (!(o.pagina >= 0 && o.pagina < 400) || o.x === null || o.y === null || o.w === null || o.h === null || (!o.quem && !o.assinatura_id)) return null;
    if (o.x + o.w > 1) o.w = Math.round((1 - o.x) * 10000) / 10000;
    if (o.y + o.h > 1) o.h = Math.round((1 - o.y) * 10000) / 10000;
    return o;
  }).filter(Boolean);
}

// O desenho das páginas do contrato (as linhas de texto e onde caem), igual ao do PDF: é sobre ele que a closer posiciona as assinaturas.
function desenhoDoTexto(texto, codigo, versao) {
  const blocos = [{ t: 'h1', x: 'Contrato ' + codigo + (versao > 1 ? ' — versão ' + versao : '') }].concat(blocosDoTexto(texto));
  const m = pdf.gera(blocos, { mapa: true });
  return { largura: m.largura, altura: m.altura, paginas: m.paginas };
}
// Só valem campos de quem realmente assina este contrato (o cliente e os signatários ativos) e em página que existe.
function camposDeQuem(lista, internos, paginas) {
  const valem = { cliente: true };
  (internos || []).forEach(function (s) { valem['u:' + s.user_id] = true; });
  return camposValidos(lista).filter(function (cp) { return cp.quem && valem[cp.quem] && cp.pagina < paginas; }).map(function (cp) { return { quem: cp.quem, tipo: cp.tipo, pagina: cp.pagina, x: cp.x, y: cp.y, w: cp.w, h: cp.h }; });
}
// As posições padrão de um modelo (quem cuida dos modelos é o gestor).
async function salvaDesenho(body) {
  body = body || {};
  const m = await db.selectOne('ct_modelos', { id: 'eq.' + limpa(body.modelo_id, 60), select: 'id,nome' });
  if (!m) return { erro: 'Modelo não encontrado.', status: 404 };
  const paginas = Math.round(Number(body.paginas));
  if (!(paginas >= 1 && paginas <= 400)) return { erro: 'Faltou dizer quantas páginas o documento tinha.' };
  const itens = camposValidos(body.campos).filter(function (cp) { return cp.quem && cp.pagina < paginas; }).map(function (cp) { return { quem: cp.quem, tipo: cp.tipo, pagina: cp.pagina, x: cp.x, y: cp.y, w: cp.w, h: cp.h }; });
  // não mexe em updated_at: ele marca a versão do TEXTO do modelo, e o texto não mudou
  await db.update('ct_modelos', { campos: itens.length ? { paginas: paginas, itens: itens, em: agoraIso() } : null }, { id: 'eq.' + m.id });
  return { ok: true, campos: itens.length };
}

/* ---------------- conclusão, PDF e verificação ---------------- */
// O PDF oficial sai daqui, do servidor, a partir do texto congelado e
// dos registros de assinatura. Mesmo conteúdo = mesmo arquivo.
// A formatação simples do contrato, escrita no próprio texto:
//   "# Título"      no começo do parágrafo → título
//   "- item"        no começo da linha     → item de lista
//   "**negrito**"   no meio do texto       → negrito
// Vale para o PDF do desenho 3 em diante e para o DOCX.
function blocosDoTexto(corpo) {
  const blocos = [];
  String(corpo).split(/\n{2,}/).forEach(function (par) {
    par = par.trim();
    if (!par) return;
    if (/^#\s+/.test(par) && par.indexOf('\n') < 0) { blocos.push({ t: 'h2', x: par.replace(/^#\s+/, '').replace(/\*\*/g, '') }); return; }
    let corrente = [];
    const solta = function () { if (corrente.length) { blocos.push({ t: 'rico', x: corrente.join('\n') }); corrente = []; } };
    par.split('\n').forEach(function (ln) {
      if (/^\s*-\s+/.test(ln)) { solta(); blocos.push({ t: 'li', x: ln.replace(/^\s*-\s+/, '') }); }
      else corrente.push(ln);
    });
    solta();
  });
  return blocos;
}
function blocosDoContrato(c, ass, layout) {
  let blocos = [{ t: 'h1', x: 'Contrato ' + c.codigo + (c.versao > 1 ? ' — versão ' + c.versao : '') }];
  if (layout >= 3) blocos = blocos.concat(blocosDoTexto(c.corpo));
  else String(c.corpo).split(/\n{2,}/).forEach(function (par) { if (par.trim()) blocos.push({ t: 'p', x: par.trim() }); });
  blocos.push({ t: 'pagina' }, { t: 'h1', x: 'Registro de Assinaturas e Evidências' },
    { t: 'p', x: 'Documento: ' + c.codigo + ' (versão ' + c.versao + ')\nGerado em: ' + dataHoraBr(c.created_at) + '\nModelo: ' + (c.modelo_nome || '') +
      // "padrão/personalizado" é informação interna: do desenho 3 em diante não vai no documento do cliente
      (layout >= 3 ? '' : ' (' + (c.tipo === 'padrao' ? 'contrato padrão' : 'contrato personalizado') + ')') + '\nSHA-256 do conteúdo: ' + c.hash },
    { t: 'pq', x: 'Assinatura eletrônica realizada no sistema da Start Digital' + (layout >= 2 ? ', conforme ' + BASE_LEGAL : '') + '. Não se trata de assinatura digital com certificado ICP-Brasil.' }, { t: 'linha' });
  ass.forEach(function (a) {
    blocos.push({ t: 'h2', x: a.nome + (a.papel ? ' — ' + a.papel : '') });
    blocos.push({ t: 'p', x: a.status === 'assinado'
      ? 'Método: ' + (a.metodo || '') + '\nData: ' + dataHoraBr(a.assinado_em) + (a.nome_digitado ? '\nNome informado no ato: ' + a.nome_digitado : '') +
        (a.tipo === 'cliente' ? '\nIP: registrado conforme política de segurança' : '') + '\nDocumento assinado (SHA-256): ' + (a.hash_documento || '')
      : 'Assinatura pendente.' });
  });
  blocos.push({ t: 'linha' }, { t: 'pq', x: 'Para conferir se este documento corresponde ao registro: ' + u.appUrl() + '/verificar/' + c.codigo });
  return blocos;
}
function linhasDoPe(c, ass) {
  const todos = ass.length > 0 && ass.every(function (a) { return a.status === 'assinado'; });
  return [
    todos ? 'Assinado com assinatura eletrônica, conforme ' + BASE_LEGAL + '.'
      : 'Documento aguardando assinaturas (' + ass.filter(function (a) { return a.status === 'assinado'; }).length + ' de ' + ass.length + '). Assinatura eletrônica, conforme ' + BASE_LEGAL + '.',
    'Hash do documento original (SHA-256): ' + c.hash,
    'Validação: ' + u.appUrl() + '/verificar/' + c.codigo
  ];
}
// DESENHO 4: as assinaturas aparecem DENTRO do documento. Sem posições escolhidas, vão num quadro
// "Assinaturas" logo depois do texto, e a rubrica de cada um no pé de cada página do contrato.
// Com posições escolhidas (campos), cada figura vai exatamente onde a closer colocou.
function comAssinaturas(c, ass, blocos, opts) {
  const figs = ass.map(function (a) { return a.status === 'assinado' ? visual.paraPdf(a.visual) : null; });
  if (!figs.some(Boolean)) return blocos;
  const fim = blocos.findIndex(function (b) { return b.t === 'pagina'; });
  const campos = camposValidos(c.campos);
  if (campos.length) {
    const comLugar = {};
    opts.campos = campos.map(function (cp) {
      const k = ass.findIndex(function (a) { return a.id === cp.assinatura_id || (cp.quem && quemDoCampo(a) === cp.quem); }), f = k >= 0 ? figs[k] : null;
      if (k >= 0 && cp.tipo !== 'rubrica') comLugar[k] = true;
      const img = f ? (cp.tipo === 'rubrica' ? f.rubrica : f.assinatura) : null;
      return img ? { pagina: cp.pagina, x: cp.x, y: cp.y, w: cp.w, h: cp.h, img: img } : null;
    }).filter(Boolean);
    // quem assinou e não ganhou um lugar marcado não some do documento: vai num quadro ao final
    const semLugar = ass.map(function (a, k) { return a.status === 'assinado' && !comLugar[k] ? k : -1; }).filter(function (k) { return k >= 0; });
    if (!semLugar.length) return blocos;
    return blocos.slice(0, fim).concat([{ t: 'h2', x: 'Assinaturas' }, { t: 'assina', itens: semLugar.map(function (k) {
      return { img: figs[k] ? figs[k].assinatura : null, sem: figs[k] ? '' : 'Assinado eletronicamente', nome: ass[k].nome, papel: ass[k].papel || '', nota: 'Assinado eletronicamente em ' + dataHoraBr(ass[k].assinado_em) };
    }) }], blocos.slice(fim));
  }
  const quadro = [{ t: 'h2', x: 'Assinaturas' }, { t: 'assina', itens: ass.map(function (a, k) {
    const ok = a.status === 'assinado';
    return { img: figs[k] ? figs[k].assinatura : null, sem: figs[k] ? '' : (ok ? 'Assinado eletronicamente' : 'Assinatura pendente'), nome: a.nome, papel: a.papel || '',
      nota: ok ? 'Assinado eletronicamente em ' + dataHoraBr(a.assinado_em) : '' };
  }) }, { t: 'fimrubricas' }];
  opts.rubricas = figs.map(function (f) { return f ? f.rubrica : null; }).filter(Boolean);
  return blocos.slice(0, fim).concat(quadro, blocos.slice(fim));
}
function montaPdf(c, ass) {
  // contrato já concluído sai com o desenho com que foi fechado; os demais, com o atual
  const layout = c.concluido_em ? (Number(c.pdf_layout) || 1) : PDF_LAYOUT;
  let blocos = blocosDoContrato(c, ass, layout);
  if (layout < 2) return pdf.gera(blocos, { rodape: c.codigo + ' · ' + u.appUrl().replace(/^https?:\/\//, '') + '/verificar/' + c.codigo });
  const opts = { pe: { marca: 'StartDigital', linhas: linhasDoPe(c, ass) } };
  if (layout >= 4) blocos = comAssinaturas(c, ass, blocos, opts);
  return pdf.gera(blocos, opts);
}
// DOCX: a cópia EDITÁVEL, para uso interno, tirada do MESMO texto congelado
// daquele contrato (nunca do modelo atual). Baixar não grava nada: o PDF
// continua sendo a versão oficial e imutável.
function montaDocx(c, ass) {
  let blocos = blocosDoContrato(c, ass, PDF_LAYOUT);
  // sem nenhuma assinatura ainda, o registro de assinaturas não entra
  if (!ass.some(function (a) { return a.status === 'assinado'; })) blocos = blocos.slice(0, blocos.findIndex(function (b) { return b.t === 'pagina'; }));
  return docx.gera(blocos, { titulo: 'Contrato ' + c.codigo,
    rodape: linhasDoPe(c, ass).concat(['Cópia editável para uso interno. A versão oficial e imutável deste contrato é o PDF.']) });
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
  const arquivo = montaPdf(Object.assign({}, c, { concluido_em: agora, status: 'concluido', pdf_layout: PDF_LAYOUT }), ass);
  await db.update('ct_contratos', { status: 'concluido', concluido_em: agora, pdf_layout: PDF_LAYOUT, pdf_hash: crypto.createHash('sha256').update(arquivo).digest('hex'), updated_at: agora }, { id: 'eq.' + c.id });
  await evento(c.id, 'concluido', 'Contrato concluído: todas as assinaturas registradas. PDF final gerado.', 'sistema');
  // a cópia final vai por um link NOVO (o link de assinatura deixa de valer)
  const link = await novoLink(c.id, 30);
  // e-mail com o PDF em anexo + WhatsApp com o link seguro; a régua de lembretes é encerrada aqui
  await regua.entregaFinal(c, link.url, arquivo);
  return { concluido: true, url: link.url };
}

async function pdfInterno(id, autor) {
  const d = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: '*' });
  if (!d) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!podeVer(d, autor)) return { erro: 'Você não tem acesso a esse contrato.', status: 403 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + d.id, select: '*', order: 'ordem.asc' });
  return { arquivo: montaPdf(d, ass), nome: d.codigo + '.pdf' };
}
async function docxInterno(id, autor) {
  const d = await db.selectOne('ct_contratos', { id: 'eq.' + limpa(id, 60), select: '*' });
  if (!d) return { erro: 'Contrato não encontrado.', status: 404 };
  if (!podeVer(d, autor)) return { erro: 'Você não tem acesso a esse contrato.', status: 403 };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + d.id, select: '*', order: 'ordem.asc' });
  return { arquivo: montaDocx(d, ass), nome: d.codigo + '.docx', tipo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
}
async function pdfPublico(token) {
  const x = await contextoPublico(token);
  if (x.erro) return x;
  if (x.st !== 'concluido') return { erro: 'O PDF final fica disponível quando todas as partes assinarem.', status: 409 };
  return { arquivo: montaPdf(x.c, x.ass), nome: x.c.codigo + '.pdf' };
}

// Página pública de verificação: quem tem o código do contrato confere
// se ele existe, se está íntegro e quem já assinou. Mostra nomes e
// datas (o que também está no PDF). NÃO mostra o texto do contrato,
// valor, e-mail, telefone, documento nem IP.
async function verificar(codigo) {
  codigo = String(codigo || '').toUpperCase().trim();
  if (!/^CTR-\d{4}-[A-Z0-9]{6}$/.test(codigo)) return { existe: false };
  const c = await db.selectOne('ct_contratos', { codigo: 'eq.' + codigo, select: 'id,codigo,versao,status,cliente_nome,corpo,hash,expira_em,created_at,concluido_em' });
  if (!c) return { existe: false };
  const ass = await db.select('ct_assinaturas', { contrato_id: 'eq.' + c.id, select: 'tipo,nome,papel,status,assinado_em,hash_documento,ordem', order: 'ordem.asc' });
  const st = statusDe(c, ass);
  return { existe: true, codigo: c.codigo, versao: c.versao, status: st, status_nome: STATUS_NOME[st],
    titulo: 'Contrato ' + c.cliente_nome, gerado_em: c.created_at, concluido_em: c.concluido_em, hash: c.hash, integro: sha256(c.corpo) === c.hash,
    base_legal: BASE_LEGAL,
    assinaturas: ass.filter(function (a) { return a.status === 'assinado'; }).length, total: ass.length,
    signatarios: ass.map(function (a) { return { nome: a.nome, papel: a.papel || '', ok: a.status === 'assinado', em: a.assinado_em }; }) };
}

module.exports = {
  CONSENTIMENTO, TERMO, STATUS_NOME, CAMPOS, PDF_LAYOUT, BASE_LEGAL, SEM_BONUS, sha256, preenche, statusDe, docFormatado, docLimpo, cnpjValido, mascaraEmail, mascaraFone,
  bonus, salvaBonus, textoDosBonus, consultaCnpj,
  config, salvaConfig, modelos, salvaModelo, signatarios, salvaSignatario, minhaAssinatura, autorizar, revogar,
  gerar, lista, detalhe, reenviar, cancelar, assinarInterno, abrir, pedirCodigo, validarCodigo, assinarCliente,
  pdfInterno, pdfPublico, docxInterno, verificar, montaPdf, montaDocx, blocosDoTexto, linkDoSignatario, textoDoModelo, linkAtual,
  evento, novoLink, porToken, resumoConferencia, salvaDesenho, desenhoDoTexto
};
