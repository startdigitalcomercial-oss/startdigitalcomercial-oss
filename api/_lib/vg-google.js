'use strict';
/* ============================================================
   VAGAS — GOOGLE CALENDAR DE CADA RECRUTADOR

   Cada recrutador conecta a PRÓPRIA conta Google (ele mesmo
   autoriza na tela do Google). A partir daí:
     - a IA só oferece horário que está livre na agenda interna
       E no Google Calendar dele;
     - cada entrevista confirmada vira um compromisso na agenda
       dele, com o resumo do candidato;
     - cancelou ou mudou o horário aqui, o Google acompanha.

   CUIDADOS
     - As chaves do Google são guardadas CIFRADAS (AES-256-GCM, com
       um segredo que só o servidor tem). Quem ler o banco não usa.
     - O compromisso tem um número fixo, tirado do número da
       entrevista: pedir duas vezes NÃO cria dois compromissos.
     - O compromisso do recrutador leva dados internos (nota, pontos
       para analisar). Por isso o candidato NÃO entra como convidado
       dele: o convite do candidato é outro, por e-mail, só com dia,
       hora, local e vaga.
     - Sem as credenciais do Google (GOOGLE_CLIENT_ID e
       GOOGLE_CLIENT_SECRET), nada aqui roda: a agenda interna
       continua funcionando sozinha.
   ============================================================ */

const crypto = require('crypto');
const db = require('./db');
const u = require('./util');
const base = require('./prequal-base');

const AUTORIZA = 'https://accounts.google.com/o/oauth2/v2/auth';
const ESCOPO = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/userinfo.email';
const FUSO = 'America/Sao_Paulo';
function onde(k) {
  const troca = String(process.env.GOOGLE_API_URL || '').replace(/\/+$/, '');                 // só os testes trocam o endereço
  if (k === 'token') return troca ? troca + '/token' : 'https://oauth2.googleapis.com/token';
  if (k === 'quem') return troca ? troca + '/userinfo' : 'https://www.googleapis.com/oauth2/v2/userinfo';
  if (k === 'revoga') return troca ? troca + '/revoke' : 'https://oauth2.googleapis.com/revoke';
  return troca ? troca + '/calendar/v3' : 'https://www.googleapis.com/calendar/v3';
}
function agora() { return new Date().toISOString(); }
// As credenciais do Google. (Nos testes, com o Google de mentira ligado, valem credenciais de mentira.)
function cred() {
  const teste = process.env.VG_GOOGLE_TESTE === '1' && !!process.env.GOOGLE_API_URL;
  return { id: String(process.env.GOOGLE_CLIENT_ID || (teste ? 'teste' : '')).trim(), segredo: String(process.env.GOOGLE_CLIENT_SECRET || (teste ? 'teste' : '')).trim() };
}
function configurado() { const c = cred(); return !!(c.id && c.segredo); }
function retorno() { return u.appUrl() + '/api/agenda?action=google_callback'; }

/* ---------------- guardar as chaves com segurança ---------------- */
function segredo() { return crypto.createHash('sha256').update('vagas-google|' + (process.env.APP_SECRET || process.env.ADMIN_SECRET || 'start-rh-dev-secret')).digest(); }
function cifra(txt) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', segredo(), iv);
  const dados = Buffer.concat([c.update(String(txt), 'utf8'), c.final()]);
  return 'v1.' + iv.toString('base64') + '.' + c.getAuthTag().toString('base64') + '.' + dados.toString('base64');
}
function decifra(v) {
  try {
    const p = String(v || '').split('.');
    if (p.length !== 4 || p[0] !== 'v1') return '';
    const d = crypto.createDecipheriv('aes-256-gcm', segredo(), Buffer.from(p[1], 'base64'));
    d.setAuthTag(Buffer.from(p[2], 'base64'));
    return Buffer.concat([d.update(Buffer.from(p[3], 'base64')), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}
// O "state" da ida ao Google: diz de qual recrutador é a autorização, vale 30 minutos e é assinado (ninguém troca o recrutador no caminho).
function assina(txt) { return crypto.createHmac('sha256', segredo()).update(txt).digest('hex').slice(0, 32); }
function estadoDe(recId) { const corpo = 'vg.' + recId + '.' + (Date.now() + 30 * 60000); return corpo + '.' + assina(corpo); }
function leEstado(state) {
  const p = String(state || '').split('.');
  if (p.length !== 4 || p[0] !== 'vg' || !u.safeEqual(assina(p.slice(0, 3).join('.')), p[3]) || Number(p[2]) < Date.now()) return null;
  return p[1];
}

/* ---------------- conectar e desconectar ---------------- */
async function linkDeConexao(rec) {
  if (!configurado()) return { erro: 'Falta ligar o sistema ao Google: cadastre GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel e faça o Redeploy.' };
  const q = new URLSearchParams({ client_id: cred().id, redirect_uri: retorno(), response_type: 'code', scope: ESCOPO, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: estadoDe(rec.id) });
  return { ok: true, url: AUTORIZA + '?' + q.toString(), vale_minutos: 30 };
}
async function pedeToken(campos) {
  const r = await fetch(onde('token'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.assign({ client_id: cred().id, client_secret: cred().segredo }, campos)).toString(), signal: AbortSignal.timeout(12000) });
  const d = await r.json().catch(function () { return {}; });
  if (!r.ok || !d.access_token) throw new Error(d.error_description || d.error || 'o Google recusou a autorização');
  return d;
}
// A volta do Google (chamada pela porta /api/agenda?action=google_callback). Devolve o que mostrar na tela.
async function volta(params) {
  const recId = leEstado(params.state);
  if (!recId) return { titulo: 'Link expirado', texto: 'Peça um novo link de conexão no painel (Vagas → Recrutadores).', erro: true };
  if (params.error) return { titulo: 'Autorização cancelada', texto: 'O Google não liberou o acesso à agenda.', erro: true };
  if (!params.code) return { titulo: 'Faltou o código', texto: 'O Google não devolveu a autorização. Tente de novo.', erro: true };
  const rec = await db.selectOne('vg_recrutadores', { id: 'eq.' + recId, select: 'id,nome' });
  if (!rec) return { titulo: 'Recrutador não encontrado', texto: 'Esse cadastro não existe mais.', erro: true };
  try {
    const tk = await pedeToken({ grant_type: 'authorization_code', code: params.code, redirect_uri: retorno() });
    let email = '';
    try { email = ((await (await fetch(onde('quem'), { headers: { Authorization: 'Bearer ' + tk.access_token }, signal: AbortSignal.timeout(8000) })).json()) || {}).email || ''; } catch (e) { /* o e-mail é só para mostrar na tela */ }
    const antes = await db.selectOne('vg_google_contas', { recrutador_id: 'eq.' + rec.id, select: '*' });
    // a chave de renovação só vem na PRIMEIRA autorização: se não veio, fica a que já estava guardada
    const campos = { email: email, acesso: cifra(tk.access_token), renovacao: tk.refresh_token ? cifra(tk.refresh_token) : (antes && antes.renovacao) || null,
      expira_em: new Date(Date.now() + (Number(tk.expires_in || 3600) - 60) * 1000).toISOString(), escopo: tk.scope || ESCOPO, erro: null, updated_at: agora() };
    if (!campos.renovacao) return { titulo: 'Faltou uma permissão', texto: 'O Google não entregou a chave de renovação. Remova o acesso do sistema em myaccount.google.com/permissions e conecte de novo.', erro: true };
    if (antes) await db.update('vg_google_contas', campos, { recrutador_id: 'eq.' + rec.id });
    else await db.insert('vg_google_contas', Object.assign({ recrutador_id: rec.id, conectado_em: agora() }, campos));
    return { titulo: 'Google Calendar conectado', texto: (email ? 'Conta ' + email : 'A conta') + ' ligada à agenda de entrevistas de ' + rec.nome + '.' };
  } catch (e) { return { titulo: 'Não foi possível conectar', texto: String(e.message).slice(0, 200), erro: true }; }
}
async function desliga(rec) {
  const conta = await db.selectOne('vg_google_contas', { recrutador_id: 'eq.' + rec.id, select: '*' });
  if (!conta) return { ok: true };
  const chave = decifra(conta.renovacao) || decifra(conta.acesso);
  if (chave) { try { await fetch(onde('revoga'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(chave), signal: AbortSignal.timeout(8000) }); } catch (e) { /* mesmo sem avisar o Google, a chave some daqui */ } }
  await db.remove('vg_google_contas', { recrutador_id: 'eq.' + rec.id });
  return { ok: true };
}

/* ---------------- falar com o Google ---------------- */
async function marcaErro(rec, erro) { try { await db.update('vg_google_contas', { erro: erro ? String(erro).slice(0, 200) : null, updated_at: agora() }, { recrutador_id: 'eq.' + rec.id }); } catch (e) { /* o aviso é só para a tela */ } }
// Devolve { token } pronto para usar, { desligado: true } se o recrutador não conectou, ou { erro }.
async function chaveDe(rec) {
  if (!rec || !configurado()) return { desligado: true };
  let conta = null;
  try { conta = await db.selectOne('vg_google_contas', { recrutador_id: 'eq.' + rec.id, select: '*' }); } catch (e) { return { desligado: true }; }
  if (!conta || !conta.renovacao) return { desligado: true };
  if (conta.acesso && conta.expira_em && new Date(conta.expira_em).getTime() > Date.now() + 30000) { const t = decifra(conta.acesso); if (t) return { token: t }; }
  try {
    const tk = await pedeToken({ grant_type: 'refresh_token', refresh_token: decifra(conta.renovacao) });
    await db.update('vg_google_contas', { acesso: cifra(tk.access_token), expira_em: new Date(Date.now() + (Number(tk.expires_in || 3600) - 60) * 1000).toISOString(), erro: null, updated_at: agora() }, { recrutador_id: 'eq.' + rec.id });
    return { token: tk.access_token };
  } catch (e) { await marcaErro(rec, 'A autorização do Google venceu ou foi retirada: conecte de novo. (' + e.message + ')'); return { erro: String(e.message).slice(0, 160) }; }
}
async function chama(rec, metodo, caminho, corpo) {
  const k = await chaveDe(rec);
  if (k.desligado) return { desligado: true };
  if (k.erro) return { erro: k.erro };
  try {
    const r = await fetch(onde('api') + caminho, { method: metodo, headers: { Authorization: 'Bearer ' + k.token, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(12000) });
    const d = r.status === 204 ? {} : await r.json().catch(function () { return {}; });
    return { status: r.status, ok: r.ok, dados: d };
  } catch (e) { return { erro: String(e.message).slice(0, 160) }; }
}
// Os compromissos do recrutador no Google, em [início, fim] (milissegundos). Sem conta conectada: lista vazia.
async function ocupados(rec, de, ate) {
  const r = await chama(rec, 'POST', '/freeBusy', { timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString(), timeZone: FUSO, items: [{ id: 'primary' }] });
  if (r.desligado) return { lista: [], conectado: false };
  if (r.erro || !r.ok) { const erro = r.erro || ('o Google respondeu ' + r.status); await marcaErro(rec, 'Não foi possível consultar a agenda: ' + erro); return { erro: erro }; }
  const ocup = (((r.dados.calendars || {}).primary || {}).busy || []).map(function (b) { return [new Date(b.start).getTime(), new Date(b.end).getTime()]; }).filter(function (b) { return b[0] && b[1] && b[1] > b[0]; });
  return { lista: ocup, conectado: true };
}

/* ---------------- o compromisso da entrevista ---------------- */
// Número fixo do compromisso: sai do número da entrevista. É isso que impede dois compromissos para a mesma entrevista.
function numeroDoEvento(entrevista) { return 'st' + String(entrevista.id).replace(/-/g, '').toLowerCase(); }
function fimDe(e) { return new Date(new Date(e.inicio).getTime() + (Number(e.duracao_min) || 30) * 60000).toISOString(); }
function corpoDoEvento(entrevista, candidato, j) {
  const r = entrevista.resumo || {}, vaga = r.vaga || candidato.role_applied || 'Vaga', nota = r.nota == null ? (entrevista.nota == null ? 'Não informado' : Number(entrevista.nota).toFixed(1).replace('.', ',') + '/10') : Number(r.nota).toFixed(1).replace('.', ',') + '/10';
  const linhas = ['Candidato: ' + candidato.name, 'Vaga: ' + vaga, 'Telefone: ' + (candidato.phone || 'Não informado'), 'Situação profissional: ' + (r.empregado ? (r.empregado === 'Sim' ? 'empregado atualmente' : (r.empregado === 'Não' ? 'não está empregado' : 'Não informado')) : 'Não informado'),
    'Pretensão salarial: ' + (r.pretensao || 'Não informado'), 'Experiência: ' + (r.experiencia || 'Não informado'), 'Nota da pré-qualificação: ' + nota];
  if (r.pontos && r.pontos.length) linhas.push('', 'Pontos para analisar:', r.pontos.map(function (x) { return '- ' + x; }).join('\n'));
  linhas.push('', 'Ficha no CRM: ' + u.appUrl() + '/admin#candidato=' + candidato.id, '', 'Informações internas — não encaminhe ao candidato.');
  const lembrete = Number(j && j.google_lembrete_min);
  return { summary: 'Entrevista | ' + vaga + ' | ' + candidato.name, description: linhas.join('\n'), start: { dateTime: new Date(entrevista.inicio).toISOString(), timeZone: FUSO }, end: { dateTime: fimDe(entrevista), timeZone: FUSO },
    reminders: lembrete > 0 ? { useDefault: false, overrides: [{ method: 'popup', minutes: lembrete }] } : { useDefault: true }, guestsCanSeeOtherGuests: false, visibility: 'private' };
}
async function anotaNaEntrevista(entrevista, dados) {
  const g = Object.assign({}, entrevista.google || {}, dados, { em: agora() });
  try { await db.update('vg_entrevistas', Object.assign({ google: g }, dados.id ? { google_event_id: dados.id } : {}), { id: 'eq.' + entrevista.id }); } catch (e) { /* a coluna ainda não existe: segue sem o registro */ }
  return g;
}
async function criaEvento(rec, entrevista, candidato, j) {
  const id = numeroDoEvento(entrevista), corpo = Object.assign({ id: id }, corpoDoEvento(entrevista, candidato, j));
  let r = await chama(rec, 'POST', '/calendars/primary/events?sendUpdates=none', corpo);
  if (r.desligado) return { desligado: true };
  // 409 = esse compromisso já existe (o pedido chegou duas vezes): atualiza o que está lá, não cria outro
  if (!r.erro && r.status === 409) r = await chama(rec, 'PATCH', '/calendars/primary/events/' + id + '?sendUpdates=none', Object.assign({ status: 'confirmed' }, corpoDoEvento(entrevista, candidato, j)));
  if (r.erro || !r.ok) {
    const erro = r.erro || ('o Google respondeu ' + r.status);
    await anotaNaEntrevista(entrevista, { erro: erro }); await marcaErro(rec, 'Não foi possível criar um compromisso: ' + erro);
    await base.registraLog('google_falhou', { id: entrevista.session_id || null, candidate_id: entrevista.candidate_id }, { onde: 'criar compromisso', erro: erro });
    return { erro: erro };
  }
  await anotaNaEntrevista(entrevista, { id: id, erro: null, recrutador_id: rec.id });
  return { ok: true, id: id };
}
async function atualizaEvento(rec, entrevista) {
  const r = await chama(rec, 'PATCH', '/calendars/primary/events/' + numeroDoEvento(entrevista) + '?sendUpdates=none', { start: { dateTime: new Date(entrevista.inicio).toISOString(), timeZone: FUSO }, end: { dateTime: fimDe(entrevista), timeZone: FUSO } });
  if (r.desligado) return { desligado: true };
  if (r.erro || (!r.ok && r.status !== 404)) { const erro = r.erro || ('o Google respondeu ' + r.status); await anotaNaEntrevista(entrevista, { erro: erro }); return { erro: erro }; }
  await anotaNaEntrevista(entrevista, { id: numeroDoEvento(entrevista), erro: null });
  return { ok: true };
}
async function cancelaEvento(rec, entrevista) {
  const r = await chama(rec, 'DELETE', '/calendars/primary/events/' + numeroDoEvento(entrevista) + '?sendUpdates=none');
  if (r.desligado) return { desligado: true };
  // 404 e 410 = já não existia: está resolvido do mesmo jeito
  if (r.erro || (!r.ok && r.status !== 404 && r.status !== 410)) { const erro = r.erro || ('o Google respondeu ' + r.status); await anotaNaEntrevista(entrevista, { erro: erro }); return { erro: erro }; }
  await anotaNaEntrevista(entrevista, { erro: null, cancelado_em: agora() });
  return { ok: true };
}

/* ---------------- o convite do candidato (por e-mail, sem nada interno) ---------------- */
function dataIcs(iso) { return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z'); }
function textoIcs(t) { return String(t || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
function convite(entrevista, candidato, cfg) {
  const vaga = (entrevista.resumo && entrevista.resumo.vaga) || candidato.role_applied || '', local = String((cfg && cfg.local) || '').replace(/[.\s]+$/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StartDigital//Entrevistas//PT-BR', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:' + numeroDoEvento(entrevista) + '@startdigital', 'DTSTAMP:' + dataIcs(agora()),
    'DTSTART:' + dataIcs(entrevista.inicio), 'DTEND:' + dataIcs(fimDe(entrevista)), 'SUMMARY:' + textoIcs('Entrevista na Start Digital' + (vaga ? ' — ' + vaga : '')), local ? 'LOCATION:' + textoIcs(local) : '',
    'DESCRIPTION:' + textoIcs('Sua entrevista com a Start Digital' + (vaga ? ' para a vaga ' + vaga : '') + '. Pedimos pontualidade.'), 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
}
async function conviteAoCandidato(entrevista, candidato) {
  const chave = process.env.RESEND_API_KEY;
  if (!chave || !candidato.email) return { ok: false, erro: 'sem e-mail' };
  const cfg = await base.config(), quando = base.rotuloDoHorario(entrevista.inicio, true), vaga = (entrevista.resumo && entrevista.resumo.vaga) || candidato.role_applied || '';
  const local = String(cfg.local || '').replace(/[.\s]+$/, ''), nome = u.firstName(candidato.name) || '';
  const texto = 'Olá, ' + nome + '!\n\nSua entrevista com a Start Digital está confirmada.\n\nQuando: ' + quando + (local ? '\nOnde: ' + local : '') + (vaga ? '\nVaga: ' + vaga : '') +
    '\n\nO convite vai em anexo: abra o arquivo para guardar na sua agenda.\n\nPedimos pontualidade. Até breve!\nEquipe Start Digital';
  const corpo = { from: process.env.MAIL_FROM || 'StartDigital <onboarding@resend.dev>', to: [candidato.email], subject: 'Sua entrevista na Start Digital — ' + quando, text: texto,
    attachments: [{ filename: 'entrevista-start.ics', content: Buffer.from(convite(entrevista, candidato, cfg), 'utf8').toString('base64') }] };
  try {
    const r = await fetch((process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '') + '/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(12000) });
    return r.ok ? { ok: true } : { ok: false, erro: 'o serviço de e-mail respondeu ' + r.status };
  } catch (e) { return { ok: false, erro: String(e.message).slice(0, 160) }; }
}

module.exports = { ESCOPO, configurado, retorno, cifra, decifra, linkDeConexao, volta, desliga, ocupados, criaEvento, atualizaEvento, cancelaEvento, conviteAoCandidato, convite, corpoDoEvento, numeroDoEvento, leEstado, estadoDe };
