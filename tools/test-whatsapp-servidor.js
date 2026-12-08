'use strict';
// ============================================================
// TESTE — SERVIDOR DO WHATSAPP INFORMADO PELO PAINEL
//
// O endereço e a chave da Evolution API podem ser salvos em
// Ajustes → WhatsApp (sem mexer na Vercel). Aqui se confere que:
// só o Dono mexe, a chave nunca volta para a tela, nada é salvo
// se o servidor não responder ou recusar a chave, e dá para
// voltar a usar as variáveis da Vercel.
//
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-whatsapp-servidor.js
// ============================================================
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const ESPELHO = 'http://127.0.0.1:54322';
let ok = 0, falhas = 0;
if (!SENHA) { console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-whatsapp-servidor.js'); process.exit(1); }
function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 400) : '')); }
}
async function adm(action, body, token) {
  const cab = { 'Content-Type': 'application/json' };
  if (token) cab.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api/admin?action=' + action, { method: body ? 'POST' : 'GET', headers: cab, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const guardado = async () => ((await banco('settings', 'GET', 'select=value&key=eq.whatsapp_servidor'))[0] || {}).value || null;

(async function () {
  console.log('\n=== SERVIDOR DO WHATSAPP PELO PAINEL ===\n');
  await banco('settings', 'DELETE', 'key=eq.whatsapp_servidor');
  const SUF = Date.now().toString(36), SEN = 'SenhaForte' + SUF + '9';
  const T = (await adm('login', { password: SENHA })).token;
  const r = await adm('usuario_salvar', { name: 'Leitor Teste', email: 'leitor.wa.' + SUF + '@start.test', role: 'leitura' }, T);
  await adm('convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
  const LEITOR = (await adm('login', { email: r.usuario.email, password: SEN })).token;
  const zapAntes = JSON.stringify((await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null);

  console.log('-- quem pode --');
  check('quem nao cuida dos Ajustes nao ve nem troca o servidor', (await adm('wa_servidor', null, LEITOR))._status === 403 && (await adm('wa_servidor_salvar', { api_url: ESPELHO, api_key: 'chave-qualquer-1' }, LEITOR))._status === 403);
  check('sem login, nada', (await adm('wa_servidor', null, ''))._status === 401);

  console.log('\n-- antes de salvar: vale o que esta nas variaveis --');
  const s0 = await adm('wa_servidor', null, T);
  check('mostra o endereco em uso e de onde ele vem (variaveis)', s0.ok && s0.origem === 'vercel' && s0.api_url === ESPELHO && s0.tem_chave === true, s0);
  check('a chave NAO vem para a tela (so "tem chave")', !/api_key|"key"|chave-/.test(JSON.stringify(s0)));

  console.log('\n-- so salva se o servidor responder e aceitar a chave --');
  const e1 = await adm('wa_servidor_salvar', { api_url: '', api_key: 'chave-qualquer-1' }, T);
  const e2 = await adm('wa_servidor_salvar', { api_url: 'https://usuario:senha@exemplo.test', api_key: 'chave-qualquer-1' }, T);
  check('endereco vazio ou com usuario/senha dentro e recusado', e1.ok === false && e2.ok === false);
  check('chave em branco (sem nenhuma salva antes) ou com espaco e recusada', (await adm('wa_servidor_salvar', { api_url: ESPELHO, api_key: '' }, T)).ok === false && (await adm('wa_servidor_salvar', { api_url: ESPELHO, api_key: 'chave com espaco' }, T)).ok === false);
  const e3 = await adm('wa_servidor_salvar', { api_url: 'http://127.0.0.1:59999', api_key: 'chave-qualquer-1' }, T);
  check('servidor que nao responde: avisa em portugues e NAO salva', e3.ok === false && e3._status === 502 && /Não consegui falar com esse servidor/.test(e3.error) && (await guardado()) === null, e3);
  const e4 = await adm('wa_servidor_salvar', { api_url: ESPELHO, api_key: 'chave-recusada-teste' }, T);
  check('servidor responde mas recusa a chave: avisa e NAO salva', e4.ok === false && /recusou a chave/.test(e4.error) && (await guardado()) === null, e4);
  const e5 = await adm('wa_servidor_salvar', { api_url: ESPELHO + '/__ultimo-email', api_key: 'chave-qualquer-1' }, T);
  check('endereco que responde mas nao e uma Evolution: NAO salva', e5.ok === false && (await guardado()) === null, e5);
  check('depois de tudo isso, continua valendo o servidor antigo', (await adm('wa_servidor', null, T)).origem === 'vercel');

  console.log('\n-- salvar de verdade --');
  const bom = await adm('wa_servidor_salvar', { api_url: ESPELHO + '/', api_key: 'chave-nova-do-painel-123' }, T);
  check('testa, salva e conta as instancias que achou', bom.ok && bom.origem === 'painel' && bom.api_url === ESPELHO && bom.instancias === 2 && bom.tem_chave === true, bom);
  check('a resposta do salvar tambem nao devolve a chave', JSON.stringify(bom).indexOf('chave-nova-do-painel-123') < 0);
  const g = await guardado();
  check('fica guardado so no banco do servidor (settings: whatsapp_servidor)', !!g && g.api_url === ESPELHO && g.api_key === 'chave-nova-do-painel-123' && !!g.salvo_em);
  const s1 = await adm('wa_servidor', null, T);
  check('a tela passa a mostrar "informado no painel", ainda sem a chave', s1.origem === 'painel' && s1.api_url === ESPELHO && JSON.stringify(s1).indexOf('chave-nova') < 0);
  const tela = await adm('settings', null, T);
  check('a tela de Ajustes (que carrega varias configuracoes) nao traz a chave junto', tela.ok && JSON.stringify(tela).indexOf('chave-nova-do-painel-123') < 0 && JSON.stringify(tela).indexOf('whatsapp_servidor') < 0);
  const st = await adm('wa_status', null, T);
  check('o WhatsApp do painel funciona com o servidor salvo (vale na hora, sem Redeploy)', st.ok && st.configurada === true, { configurada: st.configurada, erro: st.error });
  check('a instancia escolhida (settings: whatsapp) nao foi tocada', JSON.stringify((await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null) === zapAntes);
  const manter = await adm('wa_servidor_salvar', { api_url: ESPELHO, api_key: '' }, T);
  check('salvar de novo com a chave em branco mantem a chave que ja estava', manter.ok && (await guardado()).api_key === 'chave-nova-do-painel-123');
  const ruim = await adm('wa_servidor_salvar', { api_url: 'http://127.0.0.1:59999', api_key: '' }, T);
  check('um endereco errado depois NAO derruba o que estava funcionando', ruim.ok === false && (await guardado()).api_url === ESPELHO);

  console.log('\n-- voltar para as variaveis --');
  const volta = await adm('wa_servidor_salvar', { limpar: true }, T);
  check('"Voltar a usar o da Vercel" apaga o do painel', volta.ok && volta.origem === 'vercel' && volta.api_url === ESPELHO && !((await guardado()) || {}).api_key);
  check('e o WhatsApp segue funcionando', (await adm('wa_status', null, T)).configurada === true);

  await banco('settings', 'DELETE', 'key=eq.whatsapp_servidor');
  for (const x of (await banco('panel_users', 'GET', 'select=id,email')) || []) if (/leitor\.wa\..*@start\.test$/.test(String(x.email || ''))) await banco('panel_users', 'DELETE', 'id=eq.' + x.id);
  console.log('\n----------------------------------------\n' + ok + ' passaram · ' + falhas + ' falharam');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('EXPLODIU:', e); process.exit(1); });
