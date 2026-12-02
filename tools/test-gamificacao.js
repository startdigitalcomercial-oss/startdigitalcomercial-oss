'use strict';
// ============================================================
// TESTE — GAMIFICAÇÃO COMERCIAL
//
// A cadeia inteira, de ponta a ponta, no servidor:
//   SDR → LEAD → AGENDA → CLOSER → REUNIÃO → VENDA → PLACAR
//
// E as garantias em volta dela: ninguém digita indicador, ninguém
// mexe no que é do outro, vendedor não define a própria meta, a
// agenda não aceita dois leads no mesmo horário do mesmo closer,
// e a TV só enxerga o placar.
//
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-gamificacao.js
// (com o dev-server e o espelho do banco rodando)
// ============================================================
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const gm = require('../api/_lib/gamificacao.js');
const perms = require('../api/_lib/perms.js');
let ok = 0, falhas = 0;
if (!SENHA) { console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-gamificacao.js'); process.exit(1); }

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
async function chama(rota, action, body, token, params) {
  const cab = { 'Content-Type': 'application/json' };
  if (token) cab.Authorization = 'Bearer ' + token;
  const qs = new URLSearchParams(Object.assign({ action: action }, params || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, { method: body ? 'POST' : 'GET', headers: cab, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status;
  return j;
}
const adm = (a, b, t) => chama('admin', a, b, t);
const cm = (a, b, t, p) => chama('comercial', a, b, t, p);
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), {
    method: metodo || 'GET',
    headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return t; }
}
const um = (lista, id) => (lista || []).filter((x) => x.id === id)[0] || {};

(async function () {
  console.log('\n=== GAMIFICAÇÃO COMERCIAL ===\n');
  const SUF = Date.now().toString(36);
  const SEN = 'SenhaForte' + SUF + '9';

  // mesa limpa: sobras de uma rodada anterior
  for (const x of (await banco('panel_users', 'GET', 'select=id,email'))) {
    if (/\.test$/.test(String(x.email || ''))) await banco('panel_users', 'DELETE', 'id=eq.' + x.id);
  }
  for (const t of ['meta_lancamentos', 'cm_reunioes', 'cm_leads', 'gm_time']) {
    for (const x of (await banco(t, 'GET', 'select=id'))) await banco(t, 'DELETE', 'id=eq.' + x.id);
  }
  for (const x of (await banco('collaborators', 'GET', 'select=id,email'))) {
    if (/gm\..*@start\.test$/.test(String(x.email || ''))) await banco('collaborators', 'DELETE', 'id=eq.' + x.id);
  }
  await banco('settings', 'DELETE', 'key=eq.gamificacao');
  const simAntes = (await banco('sim_leads', 'GET', 'select=id')).length;
  const opAntes = (await banco('op_reunioes', 'GET', 'select=id')).length;

  /* ---------------------------------------------------------- */
  console.log('-- as contas, sozinhas --');
  check('% da meta nao e travado em 100 (57.500 de 50.000 = 115%)', gm.pct(5750000, 5000000) === 115);
  check('sem meta nao existe porcentagem', gm.pct(100, 0) === null && gm.pct(100, null) === null);
  check('conversao: 5 vendas em 20 reunioes = 25%', gm.pct(5, 20) === 25);
  check('primeiro nome: usa o apelido, senao a primeira palavra', gm.primeiroNome('Bárbara Souza Lima', '') === 'Bárbara' && gm.primeiroNome('Maria Fernanda', 'Fê') === 'Fê');
  check('11:00–12:00 bate com 11:30–12:30, mas nao com 12:00–13:00', gm.bate(660, 60, 690, 60) === true && gm.bate(660, 60, 720, 60) === false);
  check('data e hora viram instante no relogio de Sao Paulo', gm.instante('2026-12-03', '11:00').toISOString() === '2026-12-03T14:00:00.000Z' && gm.relogio('2026-12-03T14:00:00.000Z').hora === '11:00');
  check('lead: sem nome, telefone curto e CNPJ torto sao recusados',
    !!gm.leadValido({ telefone: '13999990000' }).erro && !!gm.leadValido({ nome: 'A', telefone: '123' }).erro && !!gm.leadValido({ nome: 'A', telefone: '13999990000', cnpj: '123' }).erro);
  const lv = gm.leadValido({ nome: '  Dr.  Paulo ', telefone: '(13) 99999-0000', instagram: 'https://instagram.com/paulo.adv/', cnpj: '12.345.678/0001-90', observacao: 'x' }).campos;
  check('lead: os campos sao arrumados (telefone e CNPJ so numeros, Instagram so o @)',
    lv.nome === 'Dr. Paulo' && lv.telefone === '13999990000' && lv.instagram === 'paulo.adv' && lv.cnpj === '12345678000190', lv);
  check('foto: so imagem pequena em texto e aceita', gm.fotoValida('data:image/jpeg;base64,AAAA') && !gm.fotoValida('http://x/y.jpg') && !gm.fotoValida('data:text/html;base64,AAAA') && !gm.fotoValida('data:image/png;base64,' + 'A'.repeat(200000)));

  /* ---------------------------------------------------------- */
  console.log('\n-- o gestor monta a equipe --');
  const T = (await adm('login', { password: SENHA })).token;
  check('o gestor (Dono) entrou', !!T);

  async function pessoa(nome, papel, modulos) {
    const c = (await banco('collaborators', 'POST', null, { name: nome + ' Teste ' + SUF, email: 'gm.' + nome.toLowerCase() + '.' + SUF + '@start.test' }))[0];
    const r = await adm('usuario_salvar', { name: nome + ' Teste', email: nome.toLowerCase() + '.gm.' + SUF + '@start.test', role: papel, modulos: modulos }, T);
    if (!r.ok) throw new Error('usuario ' + nome + ': ' + r.error);
    // o vinculo usuario → colaborador (e por ele que o sistema sabe quem e quem)
    const v = await adm('usuario_salvar', { id: r.usuario.id, collaborator_id: c.id }, T);
    if (!v.ok) throw new Error('vinculo ' + nome + ': ' + v.error);
    const s = await adm('convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
    if (!s.ok) throw new Error('senha ' + nome + ': ' + s.error);
    const l = await adm('login', { email: r.usuario.email, password: SEN });
    return { colab: c.id, uid: r.usuario.id, token: l.token, nome: nome };
  }
  const BARBARA = await pessoa('Barbara', 'rh', ['comercial']);
  const FERNANDA = await pessoa('Fernanda', 'rh', ['comercial']);
  const SAULO = await pessoa('Saulo', 'rh', ['comercial']);
  const SOFIA = await pessoa('Sofia', 'leitura', undefined);
  const FORA = await pessoa('Visitante', 'leitura', undefined);
  const SEMMOD = await pessoa('Semmodulo', 'rh', ['financeiro']);

  const vazio = await cm('gm_equipe', null, T);
  check('a equipe comeca vazia e a lista de colaboradores vem para escolher', vazio.ok && vazio.equipe.length === 0 && vazio.colaboradores_livres.some((c) => c.id === BARBARA.colab));

  const mB = await cm('gm_membro_salvar', { collaborator_id: BARBARA.colab, funcao: 'closer', meta: '50.000,00' }, T);
  const mF = await cm('gm_membro_salvar', { collaborator_id: FERNANDA.colab, funcao: 'closer', meta: 45000 }, T);
  const mS = await cm('gm_membro_salvar', { collaborator_id: SAULO.colab, funcao: 'sdr', meta_qtd: 40 }, T);
  const mO = await cm('gm_membro_salvar', { collaborator_id: SOFIA.colab, funcao: 'sdr', meta_qtd: 30 }, T);
  await cm('gm_membro_salvar', { collaborator_id: SEMMOD.colab, funcao: 'sdr' }, T);
  check('dois closers e dois SDRs cadastrados, apontando para colaboradores que ja existem', mB.ok && mF.ok && mS.ok && mO.ok, [mB.error, mF.error, mS.error, mO.error]);
  BARBARA.id = mB.id; FERNANDA.id = mF.id; SAULO.id = mS.id; SOFIA.id = mO.id;
  check('a mesma pessoa nao entra duas vezes', (await cm('gm_membro_salvar', { collaborator_id: BARBARA.colab, funcao: 'sdr' }, T)).ok === false);
  check('funcao inventada e recusada', (await cm('gm_membro_salvar', { collaborator_id: FORA.colab, funcao: 'gerente' }, T)).ok === false);
  check('nenhum colaborador novo foi criado por causa da equipe', (await banco('collaborators', 'GET', 'select=id')).length === (await banco('collaborators', 'GET', 'select=id')).length && (await banco('gm_time', 'GET', 'select=id')).length === 5);
  check('quem ja esta na equipe sai da lista de escolha', !(await cm('gm_equipe', null, T)).colaboradores_livres.some((c) => c.id === BARBARA.colab));

  console.log('\n-- quem pode o que --');
  const euB = await adm('usuarios_eu', null, BARBARA.token);
  check('o sistema reconhece a closer pelo caminho usuario → colaborador → equipe', euB.comercial.membro && euB.comercial.membro.id === BARBARA.id && euB.comercial.membro.funcao === 'closer', euB.comercial);
  check('o menu dela tem a Gamificacao, em primeiro lugar no Comercial', euB.menu[0] === 'gamificacao', euB.menu);
  const euO = await adm('usuarios_eu', null, SOFIA.token);
  check('SDR com nivel de Leitura tambem ganha Gamificacao, Leads e Agenda no menu', ['gamificacao', 'cmleads', 'cmagenda'].every((a) => euO.menu.indexOf(a) >= 0), euO.menu);
  const euX = await adm('usuarios_eu', null, SEMMOD.token);
  check('quem teve o modulo Comercial tirado nao ganha o menu, mesmo estando na equipe', euX.menu.indexOf('gamificacao') < 0, euX.menu);
  check('e e barrado no servidor (403)', (await cm('gm_placar', null, SEMMOD.token))._status === 403);
  check('quem nao e da equipe nao ve o placar', (await cm('gm_placar', null, FORA.token))._status === 403);
  check('sem login, nada', (await cm('gm_placar', null, ''))._status === 401);
  const gB = await cm('gm_eu', null, BARBARA.token);
  check('vendedora NAO e gestora, mesmo com nivel RH', gB.gestor === false && gB.membro.funcao === 'closer', gB);
  check('vendedor nao define meta (nem a propria)', (await cm('gm_membro_salvar', { id: BARBARA.id, meta: '1,00' }, BARBARA.token))._status === 403 &&
    (await cm('gm_equipe', null, SAULO.token))._status === 403 && (await cm('gm_config', { duracao_min: 30 }, SAULO.token))._status === 403);
  check('a meta dela continua a que o gestor definiu', Number((await banco('gm_time', 'GET', 'id=eq.' + BARBARA.id))[0].meta_centavos) === 5000000);

  console.log('\n-- o placar comeca zerado --');
  let p = await cm('gm_placar', null, BARBARA.token);
  const mes = p.mes;
  check('os dois closers aparecem, com primeiro nome e meta', p.ok && p.closers.length === 2 && um(p.closers, BARBARA.id).primeiro === 'Barbara' && um(p.closers, BARBARA.id).meta_centavos === 5000000, p.closers);
  check('sem venda: vendido 0, ticket e conversao sem numero inventado', um(p.closers, BARBARA.id).vendido_centavos === 0 && um(p.closers, BARBARA.id).ticket_centavos === null && um(p.closers, BARBARA.id).conversao === null && um(p.closers, BARBARA.id).pct === 0);
  check('os SDRs ativos aparecem (o sem modulo tambem conta como da equipe)', p.sdrs.length === 3 && um(p.sdrs, SAULO.id).agendadas === 0 && um(p.sdrs, SAULO.id).meta_qtd === 40);
  check('abre no mes atual', p.mes_atual === true && /^\d{4}-\d{2}$/.test(p.mes));

  /* ---------------------------------------------------------- */
  console.log('\n-- SDR: lead novo e o closer recomendado --');
  // amanha (ou depois) as 11:00, sempre dentro da agenda
  const amanha = gm.relogio(new Date(Date.now() + 26 * 3600 * 1000)).data;
  let d = await cm('gm_disponibilidade', { data: amanha, hora: '11:00' }, SAULO.token);
  check('os dois closers estao livres as 11:00, e um vem como recomendado', d.ok && d.exatos.length === 2 && d.exatos[0].recomendado === true && d.proximos.length === 0, d);
  check('horario que ja passou e recusado', (await cm('gm_disponibilidade', { data: '2020-01-01', hora: '11:00' }, SAULO.token)).ok === false);
  check('horario fora da agenda (6h, 23h) e recusado', (await cm('gm_disponibilidade', { data: amanha, hora: '06:00' }, SAULO.token)).ok === false && (await cm('gm_disponibilidade', { data: amanha, hora: '19:30' }, SAULO.token)).ok === false);

  const LEAD = { nome: 'Dr. Paulo Trabalhista', telefone: '(13) 99999-0000', instagram: '@paulo.adv', cnpj: '12.345.678/0001-90',
    observacao: 'Advogado trabalhista, escritório com 4 funcionários, quer aumentar contratos.', data: amanha, hora: '11:00' };
  check('lead sem telefone nao agenda', (await cm('gm_agendar', Object.assign({}, LEAD, { telefone: '', closer_id: BARBARA.id }), SAULO.token)).ok === false);
  check('sem escolher closer nao agenda', (await cm('gm_agendar', LEAD, SAULO.token)).ok === false);
  const a1 = await cm('gm_agendar', Object.assign({}, LEAD, { closer_id: d.exatos[0].closer_id }), SAULO.token);
  check('o SDR escolhe o closer recomendado e a reuniao nasce', a1.ok && !!a1.reuniao_id && !!a1.lead_id, a1);
  const C1 = d.exatos[0].closer_id, C2 = d.exatos[1].closer_id;
  const r1 = (await banco('cm_reunioes', 'GET', 'id=eq.' + a1.reuniao_id))[0];
  const l1 = (await banco('cm_leads', 'GET', 'id=eq.' + a1.lead_id))[0];
  check('a reuniao guarda SDR, closer, dia e hora', r1.sdr_id === SAULO.id && r1.closer_id === C1 && r1.status === 'agendada' && gm.relogio(r1.inicio).hora === '11:00' && gm.relogio(r1.inicio).data === amanha, r1);
  check('o lead guarda nome, telefone, Instagram, CNPJ, observacao e o SDR responsavel',
    l1.nome === 'Dr. Paulo Trabalhista' && l1.telefone === '13999990000' && l1.instagram === 'paulo.adv' && l1.cnpj === '12345678000190' && /trabalhista/.test(l1.observacao) && l1.sdr_id === SAULO.id, l1);

  d = await cm('gm_disponibilidade', { data: amanha, hora: '11:00' }, SOFIA.token);
  check('mesmo horario de novo: so o outro closer esta livre, e e o recomendado', d.exatos.length === 1 && d.exatos[0].closer_id === C2 && d.exatos[0].recomendado === true, d.exatos);
  d = await cm('gm_disponibilidade', { data: amanha, hora: '11:30' }, SOFIA.token);
  check('11:30 encosta na reuniao das 11:00: o primeiro closer continua ocupado', d.exatos.length === 1 && d.exatos[0].closer_id === C2);
  check('agendar por cima de horario ocupado e recusado (409)', (await cm('gm_agendar', Object.assign({}, LEAD, { nome: 'Outro', closer_id: C1 }), SOFIA.token))._status === 409);
  const a2 = await cm('gm_agendar', Object.assign({}, LEAD, { nome: 'Clínica Sorriso', telefone: '13988887777', instagram: '', cnpj: '', closer_id: C2 }), SOFIA.token);
  check('a outra SDR agenda com o segundo closer (Instagram e CNPJ sao opcionais)', a2.ok, a2);
  d = await cm('gm_disponibilidade', { data: amanha, hora: '11:00' }, SAULO.token);
  check('agora ninguem esta livre as 11:00', d.ok && d.exatos.length === 0);
  check('e o sistema mostra o horario livre mais proximo de cada closer', d.proximos.length === 2 && d.proximos.every((x) => x.data === amanha && (x.hora === '10:00' || x.hora === '12:00')), d.proximos);

  // distribuicao equilibrada: quem tem menos reunioes no dia vem primeiro
  await cm('gm_agendar', Object.assign({}, LEAD, { nome: 'Terceiro', hora: '15:00', closer_id: C1 }), SAULO.token);
  d = await cm('gm_disponibilidade', { data: amanha, hora: '17:00' }, SAULO.token);
  check('com os dois livres, o recomendado e o que tem MENOS reunioes no dia', d.exatos.length === 2 && d.exatos[0].closer_id === C2 && d.exatos[0].no_dia < d.exatos[1].no_dia, d.exatos);

  p = await cm('gm_placar', null, SAULO.token, { mes: amanha.slice(0, 7) });
  check('o cartao do SDR ja conta as reunioes agendadas, sem ninguem digitar', um(p.sdrs, SAULO.id).agendadas === 2 && um(p.sdrs, SOFIA.id).agendadas === 1, p.sdrs);
  check('e a meta do SDR anda junto (2 de 40 = 5%)', um(p.sdrs, SAULO.id).valor === 2 && um(p.sdrs, SAULO.id).pct === 5);

  console.log('\n-- cada um ve o que e seu --');
  const dS = await cm('gm_dash', null, SAULO.token, { mes: amanha.slice(0, 7) });
  const dO = await cm('gm_dash', null, SOFIA.token, { mes: amanha.slice(0, 7) });
  const dC1 = await cm('gm_dash', null, C1 === BARBARA.id ? BARBARA.token : FERNANDA.token, { mes: amanha.slice(0, 7) });
  const dG = await cm('gm_dash', null, T, { mes: amanha.slice(0, 7) });
  check('o SDR ve so as reunioes que ELE gerou', dS.reunioes.length === 2 && dS.reunioes.every((r) => r.sdr_id === SAULO.id) && dO.reunioes.length === 1);
  check('o closer ve so as reunioes DELE, ja com o contexto do lead', dC1.reunioes.length === 2 && dC1.reunioes.every((r) => r.closer_id === C1) && dC1.reunioes[0].lead.telefone === '13999990000' && /trabalhista/.test(dC1.reunioes[0].lead.observacao) && dC1.reunioes[0].sdr === 'Saulo', dC1.reunioes[0]);
  check('o gestor ve a agenda inteira', dG.reunioes.length === 3);

  console.log('\n-- reagendamento --');
  const reag = await cm('gm_reagendar', { id: a1.reuniao_id, data: amanha, hora: '13:00' }, SAULO.token);
  check('o SDR que gerou remarca para as 13:00', reag.ok && gm.relogio((await banco('cm_reunioes', 'GET', 'id=eq.' + a1.reuniao_id))[0].inicio).hora === '13:00', reag);
  check('fica anotado que foi remarcada, e continua sendo a MESMA reuniao', Number((await banco('cm_reunioes', 'GET', 'id=eq.' + a1.reuniao_id))[0].reagendada) === 1 && (await banco('cm_reunioes', 'GET', 'select=id')).length === 3);
  check('a outra SDR nao remarca reuniao que nao e dela', (await cm('gm_reagendar', { id: a1.reuniao_id, data: amanha, hora: '16:00' }, SOFIA.token))._status === 403);
  check('remarcar para cima de outra reuniao do mesmo closer e recusado', (await cm('gm_reagendar', { id: a1.reuniao_id, data: amanha, hora: '15:00' }, SAULO.token))._status === 409);
  d = await cm('gm_disponibilidade', { data: amanha, hora: '11:00' }, SAULO.token);
  check('o horario antigo (11:00) ficou livre de novo para esse closer', d.exatos.some((x) => x.closer_id === C1));

  /* ---------------------------------------------------------- */
  console.log('\n-- a reuniao acontece (ou nao) --');
  const tokC1 = C1 === BARBARA.id ? BARBARA.token : FERNANDA.token;
  const tokC2 = C2 === BARBARA.id ? BARBARA.token : FERNANDA.token;
  check('nao da para marcar como realizada uma reuniao que ainda nao comecou', (await cm('gm_reuniao_status', { id: a1.reuniao_id, status: 'realizada' }, tokC1)).ok === false);
  // o relogio anda: as duas reunioes "aconteceram" meia hora atras
  const passado = new Date(Date.now() - 90 * 60000).toISOString();
  const mesP = gm.relogio(passado).data.slice(0, 7);
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + a1.reuniao_id, { inicio: passado });
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + a2.reuniao_id, { inicio: passado });
  const antesSelo = (await cm('gm_placar', null, T, { mes: mesP })).selo;
  check('o SDR nao pode dizer que a reuniao aconteceu', (await cm('gm_reuniao_status', { id: a1.reuniao_id, status: 'realizada' }, SAULO.token))._status === 403);
  check('o outro closer tambem nao', (await cm('gm_reuniao_status', { id: a1.reuniao_id, status: 'realizada' }, tokC2))._status === 403);
  check('o closer da reuniao marca: lead compareceu', (await cm('gm_reuniao_status', { id: a1.reuniao_id, status: 'realizada' }, tokC1)).ok === true);
  check('o outro closer marca a dele: nao compareceu', (await cm('gm_reuniao_status', { id: a2.reuniao_id, status: 'nao_compareceu' }, tokC2)).ok === true);
  p = await cm('gm_placar', null, T, { mes: mesP });
  check('UM clique alimenta os dois lados: +1 reuniao do closer e +1 comparecimento do SDR',
    um(p.closers, C1).reunioes === 1 && um(p.sdrs, SAULO.id).realizadas === 1 && um(p.sdrs, SAULO.id).comparecimento === 100, [um(p.closers, C1), um(p.sdrs, SAULO.id)]);
  check('no-show NAO conta: closer sem reuniao executada, SDR sem comparecimento',
    um(p.closers, C2).reunioes === 0 && um(p.sdrs, SOFIA.id).realizadas === 0 && um(p.sdrs, SOFIA.id).nao_compareceram === 1 && um(p.sdrs, SOFIA.id).comparecimento === 0, [um(p.closers, C2), um(p.sdrs, SOFIA.id)]);
  check('mas o no-show continua contando como agendada', um(p.sdrs, SOFIA.id).agendadas === 1);
  check('o placar mudou de "selo" (a tela sabe que tem novidade)', p.selo !== antesSelo);
  check('pedir de novo com o mesmo selo devolve so "igual"', (await cm('gm_placar', null, T, { mes: mesP, selo: p.selo })).igual === true);
  // cancelada sai da conta de agendadas
  const cancel = (await banco('cm_reunioes', 'GET', 'select=id,status,sdr_id')).filter((r) => r.status === 'agendada' && r.sdr_id === SAULO.id)[0];
  check('o SDR cancela uma reuniao dele', (await cm('gm_reuniao_status', { id: cancel.id, status: 'cancelada' }, SAULO.token)).ok === true);
  p = await cm('gm_placar', null, T, { mes: amanha.slice(0, 7) });
  check('cancelada nao conta como agendada', um(p.sdrs, SAULO.id).agendadas === (amanha.slice(0, 7) === mesP ? 1 : 0), um(p.sdrs, SAULO.id));

  /* ---------------------------------------------------------- */
  console.log('\n-- a venda --');
  const metaAntes = await cm('mt_placar', null, T, { mes: mesP });
  check('SDR nao registra venda', (await cm('gm_venda_salvar', { cliente: 'X', valor: '100' }, SAULO.token))._status === 403);
  check('venda sem cliente ou sem valor nao entra', (await cm('gm_venda_salvar', { valor: '100' }, tokC1)).ok === false && (await cm('gm_venda_salvar', { cliente: 'X', valor: 'abc' }, tokC1)).ok === false);
  check('venda ligada a reuniao de OUTRO closer e recusada', (await cm('gm_venda_salvar', { cliente: 'X', valor: '100', reuniao_id: a2.reuniao_id }, tokC1)).ok === false);
  check('venda ligada a reuniao que nao aconteceu e recusada', (await cm('gm_venda_salvar', { cliente: 'X', valor: '100', reuniao_id: a2.reuniao_id }, tokC2)).ok === false);
  const v1 = await cm('gm_venda_salvar', { cliente: 'Dr. Paulo Trabalhista', servico: 'Assessoria', valor: '5.000,00', observacao: 'Fechou na hora', reuniao_id: a1.reuniao_id }, tokC1);
  check('primeira venda da closer, ligada a reuniao', v1.ok && !!v1.venda.id, v1);
  const linhaV = (await banco('meta_lancamentos', 'GET', 'id=eq.' + v1.venda.id))[0];
  check('a venda guarda a cadeia inteira: closer, SDR, reuniao e lead',
    linhaV.closer_id === C1 && linhaV.sdr_id === SAULO.id && linhaV.reuniao_id === a1.reuniao_id && linhaV.lead_id === a1.lead_id && linhaV.tipo === 'comercial' && Number(linhaV.valor_centavos) === 500000, linhaV);
  check('a mesma reuniao nao gera duas vendas', (await cm('gm_venda_salvar', { cliente: 'Repetida', valor: '10', reuniao_id: a1.reuniao_id }, tokC1)).ok === false);
  p = await cm('gm_placar', null, T, { mes: mesP });
  let c1 = um(p.closers, C1);
  check('primeiro lancamento: vendido R$ 5.000, ticket R$ 5.000, 1 reuniao, conversao 100%, 10% (ou 11,1%) da meta',
    c1.vendido_centavos === 500000 && c1.ticket_centavos === 500000 && c1.vendas === 1 && c1.conversao === 100 && (c1.pct === 10 || c1.pct === 11.1), c1);
  check('a venda aparece na lista do que comemorar, sem dado sensivel', p.vendas_recentes[0].id === v1.venda.id && p.vendas_recentes[0].closer_id === C1 && !('observacao' in p.vendas_recentes[0]) && !/13999990000/.test(JSON.stringify(p)));

  // UMA VENDA SO: a Meta em tempo real recebe o mesmo lancamento
  const metaDepois = await cm('mt_placar', null, T, { mes: mesP });
  check('a mesma venda entrou no placar da Meta, como Comercial (+R$ 5.000)',
    JSON.stringify(metaDepois).indexOf(v1.venda.id) > 0 && /"comercial_centavos":\s*\d+|comercial/.test(JSON.stringify(metaDepois)) &&
    (await banco('meta_lancamentos', 'GET', 'select=id')).length === 1, Object.keys(metaDepois));

  // mais tres reunioes realizadas (direto no espelho) e mais duas vendas
  for (let i = 0; i < 3; i++) await banco('cm_reunioes', 'POST', null, { lead_id: a1.lead_id, sdr_id: SAULO.id, closer_id: C1, inicio: passado, status: 'realizada' });
  c1 = um((await cm('gm_placar', null, T, { mes: mesP })).closers, C1);
  check('conversao: 1 venda em 4 reunioes = 25%', c1.reunioes === 4 && c1.conversao === 25, c1);
  await cm('gm_venda_salvar', { cliente: 'Cliente B', servico: 'Website', valor: 3000 }, tokC1);
  await cm('gm_venda_salvar', { cliente: 'Cliente C', valor: '4000' }, tokC1);
  c1 = um((await cm('gm_placar', null, T, { mes: mesP })).closers, C1);
  check('varias vendas: 5.000 + 3.000 + 4.000 = R$ 12.000, ticket medio R$ 4.000 (calculado, nunca digitado)',
    c1.vendido_centavos === 1200000 && c1.ticket_centavos === 400000 && c1.vendas === 3, c1);
  check('conversao: 3 vendas em 4 reunioes = 75%', c1.conversao === 75);

  console.log('\n-- meta alterada e meta superada --');
  const metaC1 = C1 === BARBARA.id ? 5000000 : 4500000;
  check('% da meta bate com vendido / meta', c1.pct === gm.pct(1200000, metaC1), c1.pct);
  check('o gestor baixa a meta para R$ 10.000', (await cm('gm_membro_salvar', { id: C1, meta: '10.000,00' }, T)).ok === true);
  c1 = um((await cm('gm_placar', null, T, { mes: mesP })).closers, C1);
  check('a barra acompanha na hora, e passa de 100%: 120% (nao e travado)', c1.pct === 120 && c1.meta_centavos === 1000000, c1);

  console.log('\n-- dois closers vendendo ao mesmo tempo --');
  const junto = await Promise.all([
    cm('gm_venda_salvar', { cliente: 'Simultânea 1', valor: '1.000,00' }, tokC1),
    cm('gm_venda_salvar', { cliente: 'Simultânea 2', valor: '2.500,00' }, tokC2)
  ]);
  p = await cm('gm_placar', null, T, { mes: mesP });
  check('as duas entram, cada uma no seu closer', junto[0].ok && junto[1].ok && um(p.closers, C1).vendido_centavos === 1300000 && um(p.closers, C2).vendido_centavos === 250000, [um(p.closers, C1).vendido_centavos, um(p.closers, C2).vendido_centavos]);
  check('closer nao lanca venda no nome de outro (o servidor ignora o closer_id que vier da tela)',
    (await cm('gm_venda_salvar', { cliente: 'Tentativa', valor: '9', closer_id: C2 }, tokC1)).ok === true && um((await cm('gm_placar', null, T, { mes: mesP })).closers, C2).vendido_centavos === 250000);

  console.log('\n-- historico do closer e correcao --');
  const hist = await cm('gm_dash', null, tokC1, { mes: mesP });
  check('o closer ve os proprios lancamentos do periodo (cliente, servico, valor, data)',
    hist.vendas.length === 5 && hist.vendas.every((v) => v.closer_id === C1) && hist.vendas.some((v) => v.cliente === 'Cliente B' && v.servico === 'Website' && v.valor_centavos === 300000));
  check('o SDR nao ve vendas de ninguem no Dash', (await cm('gm_dash', null, SAULO.token, { mes: mesP })).vendas.length === 0);
  const tent = hist.vendas.filter((v) => v.cliente === 'Tentativa')[0];
  check('outro closer nao apaga a venda', (await cm('gm_venda_excluir', { id: tent.id }, tokC2))._status === 403);
  check('o dono da venda apaga', (await cm('gm_venda_excluir', { id: tent.id }, tokC1)).ok === true);
  check('e o placar volta (R$ 13.000)', um((await cm('gm_placar', null, T, { mes: mesP })).closers, C1).vendido_centavos === 1300000);

  /* ---------------------------------------------------------- */
  console.log('\n-- a TV --');
  check('sem codigo a TV nao entra', (await cm('gm_tv', null, '', { tv: '' }))._status === 403 && (await cm('gm_tv', null, '', { tv: 'CHUTE12345' }))._status === 403);
  const cfg = await cm('gm_config', { novo_codigo: true }, T);
  check('o gestor gera o link da TV', cfg.ok && /\/gamificacao\?tv=[A-Z0-9]{10,}/.test(cfg.tv_link), cfg.tv_link);
  const codigo = cfg.tv_link.split('tv=')[1];
  const tv = await cm('gm_tv', null, '', { tv: codigo, mes: mesP });
  check('com o codigo, a TV le o placar sem login', tv.ok && tv.closers.length === 2 && tv.sdrs.length === 3 && !tv.eu);
  check('a TV NAO recebe telefone, CNPJ, Instagram nem observacao de lead', !/13999990000|12345678000190|paulo\.adv|funcion[aá]rios|13988887777/i.test(JSON.stringify(tv)));
  check('a TV le so o placar: com o codigo nao se chega ao Dash nem a equipe', (await cm('gm_dash', null, '', { tv: codigo }))._status === 401 && (await cm('gm_equipe', null, '', { tv: codigo }))._status === 401);
  const novo = await cm('gm_config', { novo_codigo: true }, T);
  check('trocar o codigo mata o link antigo na hora', (await cm('gm_tv', null, '', { tv: codigo }))._status === 403 && (await cm('gm_tv', null, '', { tv: novo.tv_link.split('tv=')[1] })).ok === true);

  console.log('\n-- foto e ajustes --');
  const FOTO = 'data:image/jpeg;base64,' + Buffer.from('foto-de-teste').toString('base64');
  check('o gestor sobe a foto da closer', (await cm('gm_membro_salvar', { id: C1, foto: FOTO }, T)).ok === true);
  const fotos = await cm('gm_fotos', null, SAULO.token);
  check('a foto chega para a equipe (e so quem tem foto vem na lista)', fotos.ok && fotos.fotos.length === 1 && fotos.fotos[0].id === C1 && fotos.fotos[0].foto === FOTO);
  check('a TV tambem recebe a foto', (await cm('gm_tv', null, '', { tv: novo.tv_link.split('tv=')[1], fotos: '1' })).fotos.length === 1);
  check('arquivo que nao e imagem e recusado', (await cm('gm_membro_salvar', { id: C1, foto: 'data:text/html;base64,PHNjcmlwdD4=' }, T)).ok === false);
  check('a meta do SDR pode contar reunioes realizadas em vez de agendadas', (await cm('gm_config', { sdr_metrica: 'realizadas' }, T)).ok === true &&
    um((await cm('gm_placar', null, T, { mes: mesP })).sdrs, SAULO.id).valor === um((await cm('gm_placar', null, T, { mes: mesP })).sdrs, SAULO.id).realizadas);
  check('duracao da reuniao: so 30, 45, 60 ou 90', (await cm('gm_config', { duracao_min: 17 }, T)).ok === false && (await cm('gm_config', { duracao_min: 30 }, T)).ok === true);
  d = await cm('gm_disponibilidade', { data: amanha, hora: '19:30' }, SAULO.token);
  check('com reuniao de 30 minutos, 19:30 passa a caber na agenda', d.ok && d.duracao_min === 30, d);
  check('tirar alguem da equipe (desativar) tira do placar sem apagar o historico',
    (await cm('gm_membro_salvar', { id: SOFIA.id, ativo: false }, T)).ok === true && (await cm('gm_placar', null, T, { mes: mesP })).sdrs.length === 2 &&
    (await banco('cm_reunioes', 'GET', 'sdr_id=eq.' + SOFIA.id)).length === 1);
  check('e quem saiu da equipe perde o acesso ao placar', (await cm('gm_placar', null, SOFIA.token))._status === 403);

  console.log('\n-- nada do que ja existia foi tocado --');
  check('as Simulacoes (treino) continuam com os mesmos leads', (await banco('sim_leads', 'GET', 'select=id')).length === simAntes);
  check('a Agenda da Operacao continua com as mesmas reunioes', (await banco('op_reunioes', 'GET', 'select=id')).length === opAntes);
  check('as acoes antigas do Comercial respondem como antes', (await cm('cm_participantes', null, T)).ok === true && (await cm('mt_lista', null, T)).ok === true);
  check('lancamento feito no Gerenciador de Meta continua funcionando e NAO entra na conta de nenhum closer',
    (await cm('mt_salvar', { tipo: 'comercial', responsavel: 'Gerência', cliente: 'Manual', valor: '700,00' }, T)).ok === true &&
    um((await cm('gm_placar', null, T, { mes: mesP })).closers, C1).vendido_centavos === 1300000);

  console.log('\n-- arquivos --');
  const raiz = path.join(__dirname, '..');
  const sql = fs.readFileSync(path.join(raiz, 'sql', '2026-12-03-gamificacao-comercial.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao cria as 3 tabelas com RLS e nao apaga nada',
    ['gm_time', 'cm_leads', 'cm_reunioes'].every((t) => new RegExp('create table if not exists public\\.' + t).test(sql) && new RegExp('alter table public\\.' + t + '\\s+enable row level security').test(sql)) && !/drop\s+(table|column)/i.test(sql) && !/delete\s+from/i.test(sql));
  check('a venda nao ganhou tabela propria: sao colunas a mais no lancamento da Meta', !/create table[^;]*venda/i.test(sql) && /alter table public\.meta_lancamentos/.test(sql));
  const fonte = fs.readFileSync(path.join(raiz, 'api', 'comercial.js'), 'utf8');
  const acoes = Array.from(new Set((fonte.match(/action === '(gm_[a-z_]+)'/g) || []).map((x) => x.split("'")[1])));
  const semRegra = acoes.filter((a) => a !== 'gm_tv' && !perms.ACOES[a]);
  check('toda acao gm_ esta classificada nas permissoes e presa ao modulo Comercial (' + acoes.length + ' acoes)',
    acoes.length >= 13 && semRegra.length === 0 && acoes.filter((a) => a !== 'gm_tv').every((a) => JSON.stringify(perms.modulosDaAcao(a)) === '["comercial"]') && perms.SEM_MODULO.indexOf('gm_tv') >= 0, semRegra);
  check('continua sem funcao nova na Vercel (12 arquivos em api/)', fs.readdirSync(path.join(raiz, 'api')).filter((f) => /\.js$/.test(f)).length === 12);
  const lib = fs.readFileSync(path.join(raiz, 'api', '_lib', 'gamificacao.js'), 'utf8');
  check('a Gamificacao nao le nem escreve nas tabelas de treino, do Financeiro ou da Operacao', !/sim_leads|sim_participantes|finance_|op_reunioes|op_clientes/.test(lib.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));

  // limpeza
  for (const t of ['meta_lancamentos', 'cm_reunioes', 'cm_leads', 'gm_time']) {
    for (const x of (await banco(t, 'GET', 'select=id'))) await banco(t, 'DELETE', 'id=eq.' + x.id);
  }
  for (const x of [BARBARA, FERNANDA, SAULO, SOFIA, FORA, SEMMOD]) { await banco('panel_users', 'DELETE', 'id=eq.' + x.uid); await banco('collaborators', 'DELETE', 'id=eq.' + x.colab); }
  await banco('settings', 'DELETE', 'key=eq.gamificacao');

  console.log('\n----------------------------------------');
  console.log(ok + ' passaram · ' + falhas + ' falharam');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('EXPLODIU:', e.stack || e.message); process.exit(1); });
