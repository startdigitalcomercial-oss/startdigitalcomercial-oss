'use strict';
/* ============================================================
   PROSPECÇÃO — GOOGLE CALENDAR DE CADA CLOSER
   ------------------------------------------------------------
   Cada closer conecta a PRÓPRIA conta Google (ele mesmo autoriza
   na tela do Google, pelo link que o administrador gera). Daí:
     - o sistema só considera livre o horário que está livre na
       Agenda Comercial E no Google Calendar dele;
     - cada reunião confirmada vira um compromisso na agenda dele
       (com link do Google Meet, quando ligado);
     - remarcou ou cancelou aqui, o Google acompanha.

   É a mesma credencial do Google que as Vagas já usam
   (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET) e o mesmo endereço de
   volta; só o começo do "state" muda ("pr."), para a porta saber
   de quem é a volta. As chaves de cada conta ficam CIFRADAS no
   banco, com as funções que as Vagas já usam.

   Se o Google não responde, este arquivo devolve { erro }: quem
   chama NÃO pode tratar isso como "está livre".
   ============================================================ */
const crypto = require('crypto');
const db = require('./db');
const vg = require('./vg-google');

const FUSO = 'America/Sao_Paulo';
function onde(k) {
  const troca = String(process.env.GOOGLE_API_URL || '').replace(/\/+$/, '');                 // só os testes trocam o endereço
  if (k === 'token') return troca ? troca + '/token' : 'https://oauth2.googleapis.com/token';
  if (k === 'quem') return troca ? troca + '/userinfo' : 'https://www.googleapis.com/oauth2/v2/userinfo';
  if (k === 'revoga') return troca ? troca + '/revoke' : 'https://oauth2.googleapis.com/revoke';
  return troca ? troca + '/calendar/v3' : 'https://www.googleapis.com/calendar/v3';
}
function agora() { return new Date().toISOString(); }
function cred() {
  const teste = process.env.VG_GOOGLE_TESTE === '1' && !!process.env.GOOGLE_API_URL;
  return { id: String(process.env.GOOGLE_CLIENT_ID || (teste ? 'teste' : '')).trim(), segredo: String(process.env.GOOGLE_CLIENT_SECRET || (teste ? 'teste' : '')).trim() };
}
function configurado() { return vg.configurado(); }

/* ---------------- conectar e desligar ---------------- */
function assina(txt) { return crypto.createHmac('sha256', crypto.createHash('sha256').update('prospeccao-google|' + (process.env.APP_SECRET || process.env.ADMIN_SECRET || 'start-rh-dev-secret')).digest()).update(txt).digest('hex').slice(0, 32); }
function estadoDe(closerId) { const corpo = 'pr.' + closerId + '.' + (Date.now() + 30 * 60000); return corpo + '.' + assina(corpo); }
function leEstado(state) {
  const p = String(state || '').split('.');
  if (p.length !== 4 || p[0] !== 'pr') return null;
  const corpo = p.slice(0, 3).join('.');
  if (assina(corpo) !== p[3] || Number(p[2]) < Date.now()) return null;
  return p[1];
}
function linkDeConexao(closerId) {
  if (!configurado()) return { erro: 'O Google Calendar ainda não está configurado no servidor (faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel).' };
  const q = new URLSearchParams({ client_id: cred().id, redirect_uri: vg.retorno(), response_type: 'code', scope: vg.ESCOPO, access_type: 'offline', prompt: 'consent', state: estadoDe(closerId) });
  return { ok: true, link: 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString() };
}
async function pedeToken(campos) {
  const r = await fetch(onde('token'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.assign({ client_id: cred().id, client_secret: cred().segredo }, campos)).toString(), signal: AbortSignal.timeout(12000) });
  const d = await r.json().catch(function () { return {}; });
  if (!r.ok || !d.access_token) throw new Error(d.error_description || d.error || 'o Google recusou a autorização');
  return d;
}
// A volta do Google (a porta /api/agenda?action=google_callback manda para cá quando o state começa com "pr.")
async function volta(params) {
  const closerId = leEstado(params.state);
  if (!closerId) return { titulo: 'Link expirado', texto: 'Peça um novo link de conexão no painel (Prospecção → Agenda → Distribuição inteligente).', erro: true };
  if (params.error) return { titulo: 'Autorização cancelada', texto: 'O Google não liberou o acesso à agenda.', erro: true };
  if (!params.code) return { titulo: 'Faltou o código', texto: 'O Google não devolveu a autorização. Tente de novo.', erro: true };
  const closer = await db.selectOne('gm_time', { id: 'eq.' + closerId, select: 'id' });
  if (!closer) return { titulo: 'Closer não encontrado', texto: 'Esse cadastro não existe mais na equipe.', erro: true };
  try {
    const tk = await pedeToken({ grant_type: 'authorization_code', code: params.code, redirect_uri: vg.retorno() });
    let email = '';
    try { email = ((await (await fetch(onde('quem'), { headers: { Authorization: 'Bearer ' + tk.access_token }, signal: AbortSignal.timeout(8000) })).json()) || {}).email || ''; } catch (e) { /* o e-mail é só para mostrar na tela */ }
    const antes = await db.selectOne('pr_google_contas', { closer_id: 'eq.' + closer.id, select: '*' });
    // a chave de renovação só vem na PRIMEIRA autorização: se não veio, fica a que já estava guardada
    const campos = { email: email, acesso: vg.cifra(tk.access_token), renovacao: tk.refresh_token ? vg.cifra(tk.refresh_token) : (antes && antes.renovacao) || null,
      expira_em: new Date(Date.now() + (Number(tk.expires_in || 3600) - 60) * 1000).toISOString(), escopo: tk.scope || vg.ESCOPO, erro: null, updated_at: agora() };
    if (!campos.renovacao) return { titulo: 'Faltou uma permissão', texto: 'O Google não entregou a chave de renovação. Remova o acesso do sistema em myaccount.google.com/permissions e conecte de novo.', erro: true };
    if (antes) await db.update('pr_google_contas', campos, { closer_id: 'eq.' + closer.id });
    else await db.insert('pr_google_contas', Object.assign({ closer_id: closer.id, conectado_em: agora() }, campos));
    return { titulo: 'Google Calendar conectado', texto: (email ? 'Conta ' + email : 'A conta') + ' ligada à agenda de reuniões da Prospecção.' };
  } catch (e) { return { titulo: 'Não foi possível conectar', texto: String(e.message).slice(0, 200), erro: true }; }
}
async function desliga(closerId) {
  const conta = await db.selectOne('pr_google_contas', { closer_id: 'eq.' + closerId, select: '*' });
  if (!conta) return { ok: true };
  const chave = vg.decifra(conta.renovacao) || vg.decifra(conta.acesso);
  if (chave) { try { await fetch(onde('revoga'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(chave), signal: AbortSignal.timeout(8000) }); } catch (e) { /* mesmo sem avisar o Google, a conta sai daqui */ } }
  await db.remove('pr_google_contas', { closer_id: 'eq.' + closerId });
  return { ok: true };
}
// Quem está conectado (sem as chaves): closer_id → { email, erro }
async function contas() {
  if (!configurado()) return {};
  const mapa = {};
  try { (await db.select('pr_google_contas', { select: 'closer_id,email,erro,conectado_em,renovacao' })).forEach(function (c) { if (c.renovacao) mapa[c.closer_id] = { email: c.email || '', erro: c.erro || '', conectado_em: c.conectado_em }; }); }
  catch (e) { /* sem a tabela, ninguém está conectado */ }
  return mapa;
}

/* ---------------- falar com o Google ---------------- */
async function marcaErro(closerId, erro) { try { await db.update('pr_google_contas', { erro: erro ? String(erro).slice(0, 200) : null, updated_at: agora() }, { closer_id: 'eq.' + closerId }); } catch (e) { /* o aviso é só para a tela */ } }
async function chaveDe(closerId) {
  if (!configurado()) return { desligado: true };
  let conta = null;
  try { conta = await db.selectOne('pr_google_contas', { closer_id: 'eq.' + closerId, select: '*' }); } catch (e) { return { desligado: true }; }
  if (!conta || !conta.renovacao) return { desligado: true };
  if (conta.acesso && conta.expira_em && new Date(conta.expira_em).getTime() > Date.now() + 30000) { const t = vg.decifra(conta.acesso); if (t) return { token: t }; }
  try {
    const tk = await pedeToken({ grant_type: 'refresh_token', refresh_token: vg.decifra(conta.renovacao) });
    await db.update('pr_google_contas', { acesso: vg.cifra(tk.access_token), expira_em: new Date(Date.now() + (Number(tk.expires_in || 3600) - 60) * 1000).toISOString(), erro: null, updated_at: agora() }, { closer_id: 'eq.' + closerId });
    return { token: tk.access_token };
  } catch (e) { await marcaErro(closerId, 'A autorização do Google venceu ou foi retirada: conecte de novo. (' + e.message + ')'); return { erro: String(e.message).slice(0, 160) }; }
}
async function chama(closerId, metodo, caminho, corpo) {
  const k = await chaveDe(closerId);
  if (k.desligado) return { desligado: true };
  if (k.erro) return { erro: k.erro };
  try {
    const r = await fetch(onde('api') + caminho, { method: metodo, headers: { Authorization: 'Bearer ' + k.token, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(12000) });
    const d = r.status === 204 ? {} : await r.json().catch(function () { return {}; });
    return { status: r.status, ok: r.ok, dados: d };
  } catch (e) { return { erro: String(e.message).slice(0, 160) }; }
}
// Os compromissos do closer no Google, em [início, fim] (milissegundos).
//   { conectado: false }            → ele não ligou a conta (vale só a agenda interna)
//   { conectado: true, lista }      → conferido no Google
//   { conectado: true, erro }       → NÃO deu para conferir: não é "livre"
async function ocupados(closerId, de, ate) {
  const r = await chama(closerId, 'POST', '/freeBusy', { timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString(), timeZone: FUSO, items: [{ id: 'primary' }] });
  if (r.desligado) return { conectado: false, lista: [] };
  if (r.erro || !r.ok) { const erro = r.erro || ('o Google respondeu ' + r.status); await marcaErro(closerId, 'Não foi possível consultar a agenda: ' + erro); return { conectado: true, erro: erro }; }
  const lista = (((r.dados.calendars || {}).primary || {}).busy || []).map(function (b) { return [new Date(b.start).getTime(), new Date(b.end).getTime()]; }).filter(function (b) { return b[0] && b[1] && b[1] > b[0]; });
  return { conectado: true, lista: lista };
}

/* ---------------- o compromisso da reunião ---------------- */
// Número fixo do compromisso, tirado do número do agendamento: pedir duas vezes NÃO cria dois compromissos.
function numeroDoEvento(agId) { return 'pr' + String(agId).replace(/-/g, '').toLowerCase(); }
function corpoDoEvento(ag, lead) {
  const fim = new Date(new Date(ag.inicio).getTime() + (Number(ag.duracao_min) || 60) * 60000).toISOString();
  const linhas = ['Empresa: ' + lead.nome, 'Telefone: ' + (lead.telefone || 'Não informado'), lead.cidade ? 'Cidade: ' + lead.cidade : '', lead.site ? 'Site: ' + lead.site : '', lead.observacoes ? 'Observações: ' + lead.observacoes : '',
    '', 'Agendado por: ' + (ag.agendado_por_nome || 'Não informado') + (ag.origem === 'sdr_ia' ? ' (SDR IA)' : ''), 'Reunião da Prospecção — Start Digital'].filter(function (l, i, a) { return l !== '' || (i > 0 && a[i - 1] !== ''); });
  return { summary: 'Reunião — ' + lead.nome, description: linhas.join('\n'), start: { dateTime: new Date(ag.inicio).toISOString(), timeZone: FUSO }, end: { dateTime: fim, timeZone: FUSO }, reminders: { useDefault: true } };
}
// Cria (ou, se já existir com esse número, atualiza) o compromisso. Devolve { ok, evento, meet } | { desligado } | { erro }.
async function criaEvento(closerId, ag, lead, comMeet) {
  const id = numeroDoEvento(ag.id), corpo = Object.assign({ id: id }, corpoDoEvento(ag, lead));
  if (comMeet) corpo.conferenceData = { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  let r = await chama(closerId, 'POST', '/calendars/primary/events' + (comMeet ? '?conferenceDataVersion=1' : ''), corpo);
  if (r.desligado) return { desligado: true };
  if (r.status === 409) r = await chama(closerId, 'PATCH', '/calendars/primary/events/' + id, corpoDoEvento(ag, lead));          // já existia: só acerta os dados
  if (r.erro || !r.ok) { const erro = r.erro || ('o Google respondeu ' + r.status); await marcaErro(closerId, 'Não foi possível criar o compromisso: ' + erro); return { erro: erro }; }
  return { ok: true, evento: id, meet: (r.dados && r.dados.hangoutLink) || '' };
}
async function atualizaEvento(closerId, ag, lead) {
  const r = await chama(closerId, 'PATCH', '/calendars/primary/events/' + numeroDoEvento(ag.id), corpoDoEvento(ag, lead));
  if (r.desligado) return { desligado: true };
  if (r.status === 404 || r.status === 410) return criaEvento(closerId, ag, lead, false);                                      // apagaram no Google: cria de novo
  if (r.erro || !r.ok) return { erro: r.erro || ('o Google respondeu ' + r.status) };
  return { ok: true, evento: numeroDoEvento(ag.id), meet: (r.dados && r.dados.hangoutLink) || '' };
}
async function cancelaEvento(closerId, agId) {
  const r = await chama(closerId, 'DELETE', '/calendars/primary/events/' + numeroDoEvento(agId));
  if (r.desligado) return { desligado: true };
  if (r.erro || (!r.ok && r.status !== 404 && r.status !== 410)) return { erro: r.erro || ('o Google respondeu ' + r.status) };
  return { ok: true };
}

module.exports = { configurado, linkDeConexao, volta, desliga, contas, ocupados, criaEvento, atualizaEvento, cancelaEvento, numeroDoEvento, leEstado, estadoDe };
