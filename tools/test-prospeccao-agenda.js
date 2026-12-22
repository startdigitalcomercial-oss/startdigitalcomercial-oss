'use strict';
// ============================================================
// TESTE — PROSPECÇÃO: AGENDA INTELIGENTE
//
// Confere, contra os espelhos locais (banco, Google e WhatsApp de mentira):
//   1. o ranking sai dos registros do Comercial (reuniões e vendas);
//   2. o sorteio com pesos (50/20/15/10/5), a redistribuição quando
//      alguém está ocupado, os modos e a regra dos novatos;
//   3. nunca em horário ocupado: Agenda Comercial, trava de
//      concorrência (dois ao mesmo tempo) e Google Calendar;
//   4. Google que não responde NÃO vira "livre";
//   5. a reunião nasce na Agenda Comercial, o lead muda de etapa,
//      fica o histórico e o porquê da escolha;
//   6. remarcar, cancelar e acompanhar o que o Comercial registra
//      (realizada, não compareceu, venda);
//   7. confirmação e lembretes: uma vez só, e nunca para bloqueado;
//   8. o caminho da SDR IA.
//
// Uso:  node tools/test-prospeccao-agenda.js   (com a variável ADMIN_PASSWORD no terminal; veja o CLAUDE.md, parte 7)
// ============================================================
const fs = require('fs'), path = require('path');
// o teste também chama as regras direto (sorteio, caminho da IA, relógio): precisa do mesmo ambiente local do servidor
try { fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach(function (l) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]; }); } catch (e) { /* sem .env: valem as variáveis do terminal */ }
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const ESPELHO = 'http://127.0.0.1:54322';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const SUF = Date.now().toString(36), N = String(Date.now()).slice(-7);
let ok = 0, falhas = 0, T = '';
if (!SENHA) { console.error('Falta a senha de teste. Defina a variável ADMIN_PASSWORD no terminal e rode:  node tools/test-prospeccao-agenda.js'); process.exit(1); }
const agenda = require('../api/_lib/pr-agenda.js');

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 600) : '')); }
}
async function chama(rota, action, body, params, token) {
  const qs = new URLSearchParams(Object.assign({ action: action }, params || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token === undefined ? T : token) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const pr = function (action, body, params, token) { return chama('comercial', action, body, params, token); };
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const esp = async function (caminho, corpo) { const r = await fetch(ESPELHO + caminho, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : undefined); return r.json().catch(function () { return {}; }); };
const fone = function (i) { return '5513' + '9' + N.slice(1) + String(i).padStart(2, '0'); };
// um dia útil daqui a pelo menos n dias, no relógio de São Paulo
function diaUtil(n) { const d = new Date(Date.now() - 3 * 3600000 + n * 86400000); while ([0, 6].indexOf(d.getUTCDay()) >= 0) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
const inst = function (data, hora) { return new Date(data + 'T' + hora + ':00-03:00'); };
const haDias = function (n) { return new Date(Date.now() - n * 86400000).toISOString(); };

(async function () {
  T = (await chama('admin', 'login', { password: SENHA }, null, '')).token;
  if (!T) { console.error('Não consegui entrar com a senha mestra.'); process.exit(1); }

  // ---------------------------------------------------------------
  console.log('\n-- o sorteio com pesos (a regra pura) --');
  const cfg0 = agenda.arruma({});
  const cinco = [1, 2, 3, 4, 5].map(function (i) { return { id: 'c' + i, nome: 'C' + i, posicao: i, peso_config: cfg0.pesos[i - 1], livre: true, conversao: 60 - i * 10 }; });
  const conta = {}, TIROS = 40000;
  for (let i = 0; i < TIROS; i++) { const r = agenda.sorteia(cinco, cfg0); conta[r.escolhido] = (conta[r.escolhido] || 0) + 1; }
  const prop = ['c1', 'c2', 'c3', 'c4', 'c5'].map(function (k) { return Math.round(conta[k] / TIROS * 1000) / 10; });
  check('em 40 mil sorteios, as proporções ficam em 50 / 20 / 15 / 10 / 5 (± 1,5)', [50, 20, 15, 10, 5].every(function (p, i) { return Math.abs(prop[i] - p) <= 1.5; }), prop);
  const sem1 = cinco.map(function (c, i) { return Object.assign({}, c, i === 0 ? { livre: false, motivo: 'ocupado' } : {}); });
  const r1 = agenda.sorteia(sem1, cfg0, 0.39);
  check('o 1º ocupado: os pesos dos outros se redistribuem na mesma proporção (40 / 30 / 20 / 10)', JSON.stringify(r1.candidatos.map(function (c) { return c.peso_usado; })) === '[0,40,30,20,10]' && r1.escolhido === 'c2', r1.candidatos);
  check('...e o ocupado nunca é sorteado (nem com o número 0)', agenda.sorteia(sem1, cfg0, 0).escolhido === 'c2' && agenda.sorteia(sem1, cfg0, 0.999999).escolhido === 'c5');
  const so1 = cinco.map(function (c, i) { return Object.assign({}, c, { livre: i === 3 }); });
  check('só um livre: vai para ele, com 100%', agenda.sorteia(so1, cfg0).escolhido === 'c4' && agenda.sorteia(so1, cfg0).candidatos[3].peso_usado === 100);
  const nenhum = agenda.sorteia(cinco.map(function (c) { return Object.assign({}, c, { livre: false }); }), cfg0);
  check('ninguém livre: não escolhe ninguém', !!nenhum.erro && nenhum.sem_closer === true && !nenhum.escolhido, nenhum);
  check('forma igualitária: 20% para cada', agenda.sorteia(cinco, agenda.arruma({ modo: 'igualitaria' }), 0.5).candidatos.every(function (c) { return c.peso_usado === 20; }));
  check('distribuição inteligente desligada: o sorteio passa a ser por igual', agenda.sorteia(cinco, agenda.arruma({ ativa: false }), 0.5).modo === 'igualitaria');
  check('forma manual: o sistema não escolhe por conta própria', /modo manual/.test(agenda.sorteia(cinco, agenda.arruma({ modo: 'manual' })).erro));
  const zeros = cinco.map(function (c, i) { return Object.assign({}, c, { livre: i >= 3, peso_config: 0 }); });
  check('os livres têm peso zero: divide por igual entre eles (não trava)', JSON.stringify(agenda.sorteia(zeros, cfg0, 0.2).candidatos.map(function (c) { return c.peso_usado; })) === '[0,0,0,50,50]');
  check('quem não tem posição no ranking não entra no sorteio', agenda.sorteia(cinco.map(function (c, i) { return Object.assign({}, c, i === 0 ? { posicao: null } : {}); }), cfg0, 0).escolhido === 'c2');
  const rq = agenda.ranqueia([{ nome: 'A', executadas: 10, vendas: 2, conversao: 20 }, { nome: 'B', executadas: 1, vendas: 1, conversao: 100 }, { nome: 'C', executadas: 8, vendas: 4, conversao: 50 }, { nome: 'P', executadas: 9, vendas: 9, conversao: 100, pausado: true }], cfg0);
  check('quem fez 1 reunião e vendeu 1 (100%) NÃO vira o melhor: fica atrás de quem tem o mínimo', JSON.stringify(rq.map(function (c) { return [c.nome, c.posicao]; })) === '[["A",2],["B",3],["C",1],["P",null]]', rq.map(function (c) { return [c.nome, c.posicao]; }));
  const rqm = agenda.ranqueia([{ nome: 'A', executadas: 10, vendas: 2, conversao: 20 }, { nome: 'B', executadas: 1, vendas: 1, conversao: 100 }, { nome: 'C', executadas: 10, vendas: 6, conversao: 60 }], agenda.arruma({ novatos: 'media' }));
  check('novato "com a taxa média do time" entra no meio (média 40%: C, B, A)', JSON.stringify(rqm.map(function (c) { return c.posicao; })) === '[3,2,1]', rqm.map(function (c) { return [c.nome, c.posicao]; }));
  check('novato "fora" não recebe posição', agenda.ranqueia([{ nome: 'A', executadas: 10, vendas: 2, conversao: 20 }, { nome: 'B', executadas: 1, vendas: 1, conversao: 100 }], agenda.arruma({ novatos: 'fora' }))[1].posicao === null);
  check('configuração torta volta ao padrão (pesos negativos, horário invertido)', JSON.stringify(agenda.arruma({ pesos: [-5, 200], expediente: { dias: [1], de: '18:00', ate: '09:00' }, minimo: -1 }).pesos) === '[50,20,15,10,5]' && agenda.arruma({ expediente: { dias: [1], de: '18:00', ate: '09:00' } }).expediente.de === '08:00');

  // ---------------------------------------------------------------
  console.log('\n-- preparo: 5 closers, com história no Comercial --');
  await esp('/__google?limpar=1'); await esp('/__zaps?limpar=1'); await esp('/__wa-inst?limpar=1');
  for (const t of ['pr_agenda_envios', 'pr_google_contas']) await banco(t, 'DELETE', t === 'pr_agenda_envios' ? 'chave=not.is.null' : 'closer_id=not.is.null');
  await banco('pr_agenda_travas', 'DELETE', 'closer_id=not.is.null'); await banco('pr_agendamentos', 'DELETE', 'id=not.is.null');
  await banco('settings', 'DELETE', 'key=eq.prospeccao_agenda'); await banco('settings', 'DELETE', 'key=eq.gamificacao');
  await banco('pr_whatsapps', 'PATCH', 'excluido_em=is.null', { excluido_em: new Date().toISOString() });
  await banco('gm_time', 'PATCH', 'funcao=eq.closer', { ativo: false });                          // closers de outras suítes saem de cena
  const waAntes = (await banco('settings', 'GET', 'key=eq.whatsapp'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); await banco('settings', 'POST', '', { key: 'whatsapp', value: { instance: 'start-rh' } });
  const nomes = ['Ana Alfa', 'Bia Beta', 'Caio Gama', 'Davi Delta', 'Eva Epsilon'], C = [];
  for (let i = 0; i < 5; i++) {
    const col = (await banco('collaborators', 'POST', '', { name: nomes[i] + ' ' + SUF, email: 'closer' + i + '.' + SUF + '@start.test', phone: '13 97777-' + String(1000 + i) }))[0];
    C.push((await banco('gm_time', 'POST', '', { collaborator_id: col.id, funcao: 'closer' }))[0].id);
  }
  // história dos últimos dias: A 10 reuniões / 6 vendas, B 10/4, C 10/3, D 10/2, E 2/2 (100%, mas só 2 reuniões)
  const hist = [[10, 6], [10, 4], [10, 3], [10, 2], [2, 2]];
  const lAnt = (await banco('cm_leads', 'POST', '', { nome: 'Cliente antigo ' + SUF, telefone: '13999990000' }))[0];
  for (let i = 0; i < 5; i++) {
    for (let k = 0; k < hist[i][0]; k++) {
      const r = (await banco('cm_reunioes', 'POST', '', { lead_id: lAnt.id, closer_id: C[i], inicio: haDias(2 + k), status: 'realizada', duracao_min: 60 }))[0];
      if (k < hist[i][1]) await banco('meta_lancamentos', 'POST', '', { cliente: 'Venda ' + i + '-' + k, valor_centavos: 200000 + i * 50000, closer_id: C[i], reuniao_id: r.id, created_at: haDias(1 + k) });
    }
  }
  const lead = async function (i, extra) { const r = await pr('pr_lead_salvar', Object.assign({ nome_fantasia: 'Empresa ' + i + ' ' + SUF, telefone: fone(i), cidade: 'Santos', uf: 'SP' }, extra || {})); return r.contato.id; };
  const L = []; for (let i = 0; i < 14; i++) L.push(await lead(i));
  const wa = await pr('pr_wa_criar', { apelido: 'Agenda ' + SUF, sem_qr: true });
  const waInst = (await banco('pr_whatsapps', 'GET', 'id=eq.' + wa.numero.id))[0].instancia;
  await esp('/__wa-inst?nome=' + waInst + '&estado=open&numero=5513997030001'); await pr('pr_wa_estado', null, { id: wa.numero.id });
  const D1 = diaUtil(3), D2 = diaUtil(Math.ceil((inst(D1, '00:00') - Date.now()) / 86400000) + 2);
  check('o preparo criou 5 closers, 14 leads e um número de WhatsApp conectado', C.length === 5 && L.length === 14 && D1 < D2, [D1, D2]);

  // ---------------------------------------------------------------
  console.log('\n-- permissões --');
  check('"Agendar reuniões" é uma permissão própria (agora são 7)', (await pr('pr_eu')).capacidades.length === 7 && (await pr('pr_acessos')).capacidades.some(function (c) { return c.chave === 'agendar'; }));
  const conta1 = await chama('admin', 'usuario_salvar', { name: 'SDR Agenda ' + SUF, email: 'sdr.ag.' + SUF + '@teste.local', role: 'leitura' });
  await chama('admin', 'convite_senha', { t: decodeURIComponent(String(conta1.convite.link).match(/[?&]t=([^&]+)/)[1]), password: 'agenda-' + SUF }, null, '');
  const T1 = (await chama('admin', 'login', { email: 'sdr.ag.' + SUF + '@teste.local', password: 'agenda-' + SUF }, null, '')).token, U1 = conta1.usuario.id;
  await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads'] });
  check('quem só visualiza vê a agenda e o desempenho...', (await pr('pr_ag_lista', null, null, T1)).ok === true && (await pr('pr_ag_painel', null, null, T1)).ok === true);
  check('...mas não agenda, não remarca, não cancela e não mexe na distribuição', (await pr('pr_ag_agendar', { contato_id: L[0], data: D1, hora: '10:00', closer_id: C[0] }, null, T1))._status === 403 && (await pr('pr_ag_closers', null, { data: D1, hora: '10:00' }, T1))._status === 403 &&
    (await pr('pr_ag_cancelar', { id: 'x' }, null, T1))._status === 403 && (await pr('pr_ag_config_salvar', { minimo: 1 }, null, T1))._status === 403 && (await pr('pr_ag_google_link', { closer_id: C[0] }, null, T1))._status === 403);
  await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads', 'agendar'] });
  check('com "Agendar reuniões" consulta os closers, mas a distribuição continua só do Dono', (await pr('pr_ag_closers', null, { data: D1, hora: '10:00' }, T1)).ok === true && (await pr('pr_ag_config_salvar', { minimo: 1 }, null, T1))._status === 403);

  // ---------------------------------------------------------------
  console.log('\n-- o ranking e o painel --');
  const p0 = await pr('pr_ag_painel');
  const de = function (p, i) { return p.closers.filter(function (c) { return c.id === C[i]; })[0]; };
  check('o ranking sai das reuniões e vendas do Comercial: Ana 60%, Bia 40%, Caio 30%, Davi 20%', [60, 40, 30, 20].every(function (v, i) { return de(p0, i).conversao === v && de(p0, i).posicao === i + 1 && de(p0, i).executadas === 10 && de(p0, i).recebidas === 10; }), p0.closers.map(function (c) { return [c.primeiro, c.posicao, c.conversao]; }));
  check('Eva tem 100% com 2 reuniões: fica em 5º (não tem o mínimo de 5)', de(p0, 4).conversao === 100 && de(p0, 4).posicao === 5 && de(p0, 4).qualificado === false);
  check('cada posição com o seu peso (50 / 20 / 15 / 10 / 5)', [50, 20, 15, 10, 5].every(function (v, i) { return de(p0, i).peso_config === v; }));
  check('ticket médio, vendas e % recebido vêm prontos', de(p0, 0).vendas === 6 && de(p0, 0).ticket_centavos === 200000 && de(p0, 1).ticket_centavos === 250000 && Math.abs(p0.closers.reduce(function (s, c) { return s + c.recebido_pct; }, 0) - 100) < 0.5 && p0.periodo.chave === '30d');
  check('período de 7 dias muda a conta (menos reuniões entram)', de(await pr('pr_ag_painel', null, { periodo: '7d' }), 0).executadas < 10);
  check('período personalizado sem datas é recusado', (await pr('pr_ag_painel', null, { periodo: 'personalizado' })).ok === false);
  const dv = await pr('pr_ag_detalhe', null, { closer: C[0], tipo: 'vendas' }), dx = await pr('pr_ag_detalhe', null, { closer: C[0], tipo: 'executadas' });
  check('cada número abre o que há por trás: 6 vendas (com valor) e 10 reuniões executadas', dv.itens.length === 6 && dv.itens[0].valor_centavos === 200000 && dx.itens.length === 10 && dx.itens[0].situacao === 'realizada', [dv.itens.length, dx.itens.length]);
  check('as fotos dos closers têm porta própria (não depende do módulo Comercial)', Array.isArray((await pr('pr_ag_fotos', null, null, T1)).fotos));

  console.log('\n-- o gerenciador de distribuição --');
  check('pesos que não somam 100% são recusados, dizendo quanto deu', /somam 90%/.test((await pr('pr_ag_config_salvar', { pesos: [50, 20, 10, 5, 5] })).error));
  check('forma desconhecida, período personalizado sem datas e horário invertido são recusados', (await pr('pr_ag_config_salvar', { modo: 'sorte' })).ok === false && (await pr('pr_ag_config_salvar', { periodo: 'personalizado' })).ok === false && (await pr('pr_ag_config_salvar', { expediente: { dias: [1], de: '18:00', ate: '09:00' } })).ok === false);
  const sv = await pr('pr_ag_config_salvar', { minimo: 2 });
  check('baixando o mínimo para 2, Eva (100%) sobe para 1º', sv.ok === true && de(await pr('pr_ag_painel'), 4).posicao === 1);
  await pr('pr_ag_config_salvar', { minimo: 5, novatos: 'fora' });
  check('novatos "fora": Eva fica sem posição', de(await pr('pr_ag_painel'), 4).posicao === null);
  await pr('pr_ag_config_salvar', { novatos: 'fim' });
  check('a mudança fica registrada', (await banco('audit_log', 'GET', 'action=eq.prospeccao_agenda_config&order=id.desc&limit=1')).length === 1);

  // ---------------------------------------------------------------
  console.log('\n-- a fileira de closers de um horário --');
  const f0 = await pr('pr_ag_closers', null, { data: D1, hora: '10:00' });
  check('todos livres, com conversão e a chance de cada um no sorteio', f0.horario_ok === true && f0.closers.length === 5 && f0.closers.every(function (c) { return c.livre; }) && [50, 20, 15, 10, 5].every(function (v, i) { return f0.closers.filter(function (c) { return c.id === C[i]; })[0].chance === v; }) && f0.algum_livre && f0.sugestoes.length === 0, f0.closers.map(function (c) { return [c.primeiro, c.livre, c.chance]; }));
  check('sem Google conectado, o closer aparece como "conferido só pela agenda interna"', f0.closers.every(function (c) { return c.google === 'sem'; }));
  const fForaH = await pr('pr_ag_closers', null, { data: D1, hora: '22:00' });
  check('fora do horário de atendimento: avisa e sugere os próximos horários livres', fForaH.horario_ok === false && /Fora do horário/.test(fForaH.aviso) && fForaH.sugestoes.length >= 3 && fForaH.sugestoes[0].livres === 5, fForaH);
  const sab = (function () { const d = new Date(D1 + 'T12:00:00Z'); while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  check('sábado (fora dos dias de atendimento) e horário quebrado são recusados', /dia da semana/.test((await pr('pr_ag_closers', null, { data: sab, hora: '10:00' })).aviso) && /30 em 30/.test((await pr('pr_ag_closers', null, { data: D1, hora: '10:10' })).aviso));
  check('horário que já passou é recusado', /já passou/.test((await pr('pr_ag_closers', null, { data: '2020-01-06', hora: '10:00' })).aviso));

  // ---------------------------------------------------------------
  console.log('\n-- SDR humano escolhe o closer --');
  const reuAntes = (await banco('cm_reunioes', 'GET', 'status=eq.agendada')).length;
  const a1 = await pr('pr_ag_agendar', { contato_id: L[0], data: D1, hora: '10:00', closer_id: C[1], whatsapp_id: wa.numero.id, enviar_confirmacao: true }, null, T1);
  check('agenda com a Bia', a1.ok === true && a1.agendamento.closer.id === C[1] && a1.agendamento.escolha === 'manual' && a1.agendamento.hora === '10:00', a1);
  const ag1 = (await banco('pr_agendamentos', 'GET', 'id=eq.' + a1.agendamento.id))[0], reu1 = (await banco('cm_reunioes', 'GET', 'id=eq.' + ag1.reuniao_id))[0];
  check('a reunião nasceu na Agenda Comercial de sempre (mesma tabela), com a Bia e 60 minutos', reu1 && reu1.closer_id === C[1] && reu1.status === 'agendada' && new Date(reu1.inicio).getTime() === inst(D1, '10:00').getTime() && reu1.duracao_min === 60 && (await banco('cm_reunioes', 'GET', 'status=eq.agendada')).length === reuAntes + 1);
  check('fica registrado quem agendou e que foi SDR humano', ag1.origem === 'sdr_humano' && ag1.agendado_por === U1 && /SDR Agenda/.test(ag1.agendado_por_nome) && ag1.distribuicao === null);
  const c0 = (await pr('pr_lead', null, { id: L[0] }));
  check('o lead foi para a etapa "Reunião agendada" e o histórico conta com quem e por quem', c0.contato.etapa === 'agendada' && c0.historico.some(function (h) { return /Reunião agendada para .* às 10:00, com Bia Beta .* por SDR Agenda .*escolhido à mão/.test(h.texto); }), c0.historico.map(function (h) { return h.texto; }));
  const zaps = await esp('/__zaps');
  const zLead = zaps.filter(function (z) { return String(z.number).slice(-8) === fone(0).slice(-8); })[0], zCloser = zaps.filter(function (z) { return /97777/.test(String(z.number)); })[0];
  check('o lead recebe a confirmação pelo número da Prospecção escolhido', !!zLead && zLead.instancia === waInst && /confirmada para .*, às 10:00, com Bia/.test(zLead.text) && a1.agendamento.confirmacao.lead.enviado === true, zLead);
  check('o closer é avisado pelo WhatsApp de avisos do sistema (não pelo número da Prospecção)', !!zCloser && zCloser.instancia === 'start-rh' && /Nova reunião da Prospecção: Empresa 0/.test(zCloser.text) && a1.agendamento.confirmacao.closer.enviado === true, zCloser);
  const pDep = await pr('pr_ag_painel'), dBia = await pr('pr_ag_detalhe', null, { closer: C[1], tipo: 'recebidas' });
  check('a reunião marcada para a frente já conta em "recebidas" da Bia (a divisão aparece na hora), sem mexer em executadas', de(pDep, 1).recebidas === de(p0, 1).recebidas + 1 && de(pDep, 1).executadas === de(p0, 1).executadas && dBia.itens.some(function (i) { return i.da_prospeccao && i.situacao === 'agendada'; }), [de(p0, 1).recebidas, de(pDep, 1).recebidas]);
  check('o mesmo lead não ganha duas reuniões', (await pr('pr_ag_agendar', { contato_id: L[0], data: D1, hora: '15:00', closer_id: C[0] }))._status === 409);
  const ocup = await pr('pr_ag_agendar', { contato_id: L[1], data: D1, hora: '10:00', closer_id: C[1] });
  check('NUNCA EM HORÁRIO OCUPADO: outro lead, mesma Bia, mesmo horário → recusado, dizendo quem está livre', ocup.ok === false && ocup._status === 409 && /Bia não pode neste horário/.test(ocup.error) && ocup.outros.length === 4 && ocup.outros.indexOf(C[1]) < 0, ocup);
  check('...nem meia hora depois (a reunião dura 60 minutos)', (await pr('pr_ag_agendar', { contato_id: L[1], data: D1, hora: '10:30', closer_id: C[1] }))._status === 409);
  const f1 = await pr('pr_ag_closers', null, { data: D1, hora: '10:00' });
  check('a fileira mostra a Bia ocupada e redistribui a chance dos outros (62,5 / 18,75 / 12,5 / 6,25)', f1.closers.filter(function (c) { return c.id === C[1]; })[0].motivo === 'ocupado' && JSON.stringify([0, 2, 3, 4].map(function (i) { return f1.closers.filter(function (c) { return c.id === C[i]; })[0].chance; })) === '[62.5,18.75,12.5,6.25]', f1.closers.map(function (c) { return [c.primeiro, c.motivo, c.chance]; }));
  const semFone = (await banco('pr_contatos', 'POST', '', { nome_fantasia: 'Sem telefone ' + SUF, origem: 'manual' }))[0];
  check('lead sem telefone não pode ser agendado', /não tem telefone/.test((await pr('pr_ag_agendar', { contato_id: semFone.id, data: D1, hora: '11:00', closer_id: C[0] })).error || ''));

  // ---------------------------------------------------------------
  console.log('\n-- dois ao mesmo tempo --');
  const juntos = await Promise.all([pr('pr_ag_agendar', { contato_id: L[2], data: D1, hora: '14:00', closer_id: C[2], enviar_confirmacao: false }), pr('pr_ag_agendar', { contato_id: L[3], data: D1, hora: '14:00', closer_id: C[2], enviar_confirmacao: false })]);
  check('dois SDRs clicam no mesmo closer e horário ao mesmo tempo: UM agenda, o outro é recusado', juntos.filter(function (x) { return x.ok === true; }).length === 1 && juntos.filter(function (x) { return x._status === 409; }).length === 1, juntos.map(function (x) { return [x.ok, x._status, x.error]; }));
  check('...e só existe uma reunião do Caio nesse horário', (await banco('cm_reunioes', 'GET', 'closer_id=eq.' + C[2] + '&status=eq.agendada')).filter(function (r) { return new Date(r.inicio).getTime() === inst(D1, '14:00').getTime(); }).length === 1);
  const seis = await Promise.all([4, 5, 6, 7, 8, 9].map(function (i) { return pr('pr_ag_agendar', { contato_id: L[i], data: D1, hora: '16:00', closer_id: 'auto', enviar_confirmacao: false }); }));
  const okSeis = seis.filter(function (x) { return x.ok === true; });
  const do16 = (await banco('cm_reunioes', 'GET', 'status=eq.agendada')).filter(function (r) { return new Date(r.inicio).getTime() === inst(D1, '16:00').getTime(); });
  check('seis pedidos automáticos no mesmo horário, com 5 closers: 5 agendam (um para cada) e 1 fica sem closer', okSeis.length === 5 && new Set(do16.map(function (r) { return r.closer_id; })).size === 5 && do16.length === 5, seis.map(function (x) { return [x.ok, x._status, x.agendamento && x.agendamento.closer.primeiro]; }));
  const semVaga = seis.filter(function (x) { return x.ok === false; })[0];
  check('quem ficou de fora recebe os próximos horários livres', semVaga && semVaga._status === 409 && semVaga.sem_closer === true && semVaga.sugestoes.length >= 1 && semVaga.sugestoes[0].hora !== '16:00', semVaga);
  const dist = okSeis[0].agendamento.distribuicao;
  check('cada escolha automática guarda o porquê: forma, período, número sorteado, quem concorria e com que chance', dist.modo === 'ponderada' && typeof dist.sorteio === 'number' && dist.candidatos.length === 5 && Math.abs(dist.candidatos.reduce(function (s, c) { return s + c.peso_usado; }, 0) - 100) < 0.1 && !!dist.escolhido && dist.periodo.chave === '30d', dist);
  check('o histórico do lead diz que o sistema escolheu', (await pr('pr_lead', null, { id: okSeis[0].agendamento && L[4 + seis.indexOf(okSeis[0])] })).historico.some(function (h) { return /closer escolhido pelo sistema: ponderada pela performance/.test(h.texto); }));

  // ---------------------------------------------------------------
  console.log('\n-- limite do dia, pausa e forma manual --');
  await pr('pr_ag_config_salvar', { max_dia: 2 });
  const fLim = await pr('pr_ag_closers', null, { data: D1, hora: '12:00' });
  const comDuas = fLim.closers.filter(function (c) { return c.motivo === 'limite'; }).map(function (c) { return c.id; });
  check('com limite de 2 por dia, quem já tem 2 reuniões no dia (Bia e Caio) aparece como "limite do dia"', JSON.stringify(comDuas.slice().sort()) === JSON.stringify([C[1], C[2]].sort()), fLim.closers.map(function (c) { return [c.primeiro, c.motivo]; }));
  await pr('pr_ag_config_salvar', { max_dia: 0, pausados: [C[0]] });
  const fPausa = await pr('pr_ag_closers', null, { data: D2, hora: '10:00' });
  check('closer pausado não recebe: aparece como pausado, sem chance, e os pesos sobem para os demais', fPausa.closers.filter(function (c) { return c.id === C[0]; })[0].motivo === 'pausado' && fPausa.closers.filter(function (c) { return c.id === C[0]; })[0].chance === 0 && fPausa.closers.filter(function (c) { return c.id === C[1]; })[0].chance === 52.63 && fPausa.closers.filter(function (c) { return c.id === C[1]; })[0].posicao === 1, fPausa.closers.map(function (c) { return [c.primeiro, c.motivo, c.posicao, c.chance]; }));
  check('...e não pode ser escolhido nem à mão', (await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '10:00', closer_id: C[0] }))._status === 409);
  await pr('pr_ag_config_salvar', { pausados: [], modo: 'manual' });
  check('na forma manual, o pedido automático é recusado (alguém precisa escolher)', /modo manual/.test((await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '10:00', closer_id: 'auto' })).error));
  await pr('pr_ag_config_salvar', { modo: 'ponderada' });

  // ---------------------------------------------------------------
  console.log('\n-- Google Calendar de cada closer --');
  const lk = await pr('pr_ag_google_link', { closer_id: C[0] });
  check('o Dono gera o link para o closer conectar a conta dele', lk.ok === true && /accounts\.google\.com/.test(lk.link) && /state=pr\./.test(decodeURIComponent(lk.link)));
  const state = new URL(lk.link).searchParams.get('state');
  const volta = await (await fetch(BASE + '/api/agenda?action=google_callback&state=' + encodeURIComponent(state) + '&code=conta-ANA')).text();
  check('a volta do Google conecta a conta', /Google Calendar conectado/.test(volta), volta.slice(0, 200));
  check('volta com o "state" mexido é recusada', /Link expirado/.test(await (await fetch(BASE + '/api/agenda?action=google_callback&state=' + encodeURIComponent(state.slice(0, -2) + 'zz') + '&code=conta-ANA')).text()));
  const pG = await pr('pr_ag_painel');
  check('o painel mostra a Ana conectada (com o e-mail) e nunca as chaves', de(pG, 0).google.conectado === true && /conta-ANA@/.test(de(pG, 0).google.email) && JSON.stringify(pG).indexOf('acesso-') < 0 && JSON.stringify(pG).indexOf('renovacao') < 0);
  const guardada = (await banco('pr_google_contas', 'GET', 'closer_id=eq.' + C[0]))[0];
  check('as chaves do Google ficam cifradas no banco', guardada && guardada.renovacao.indexOf('renovacao-conta-ANA') < 0 && guardada.acesso.indexOf('acesso-') < 0);
  await esp('/__google', { busy_por: { 'conta-ANA': [{ start: inst(D2, '10:00').toISOString(), end: inst(D2, '11:30').toISOString() }] } });
  const fG = await pr('pr_ag_closers', null, { data: D2, hora: '11:00' });
  check('compromisso marcado direto no Google da Ana ocupa o horário aqui', fG.closers.filter(function (c) { return c.id === C[0]; })[0].motivo === 'ocupado_google' && fG.closers.filter(function (c) { return c.id === C[1]; })[0].livre === true, fG.closers.map(function (c) { return [c.primeiro, c.motivo, c.google]; }));
  check('...e a Ana não pode ser escolhida nesse horário', (await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '11:00', closer_id: C[0] }))._status === 409);
  await esp('/__google', { falha: 'api:conta-ANA' });
  const fFalha = await pr('pr_ag_closers', null, { data: D2, hora: '14:00' });
  check('GOOGLE QUE NÃO RESPONDE NÃO É "LIVRE": a Ana fica indisponível, com o motivo', fFalha.closers.filter(function (c) { return c.id === C[0]; })[0].livre === false && fFalha.closers.filter(function (c) { return c.id === C[0]; })[0].motivo === 'google_falhou' && fFalha.closers.filter(function (c) { return c.id === C[0]; })[0].chance === 0, fFalha.closers.map(function (c) { return [c.primeiro, c.motivo, c.chance]; }));
  let pegouAna = false;
  for (let i = 0; i < 12; i++) { if (agenda.sorteia(fFalha.closers.map(function (c) { return Object.assign({ peso_config: [50, 20, 15, 10, 5][c.posicao - 1] }, c); }), cfg0).escolhido === C[0]) pegouAna = true; }
  check('...e o sorteio nunca cai nela enquanto não der para conferir', pegouAna === false && (await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '14:00', closer_id: C[0] }))._status === 409);
  await esp('/__google', { falha: '' });
  const aG = await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '14:00', closer_id: C[0], enviar_confirmacao: true, whatsapp_id: wa.numero.id });
  const evs = (await esp('/__google')).eventos, evId = 'pr' + aG.agendamento.id.replace(/-/g, '');
  check('agendando com a Ana: o compromisso vai para o Google DELA, no horário certo, com link do Meet', aG.ok === true && !!evs[evId] && evs[evId]._conta === 'conta-ANA' && new Date(evs[evId].start.dateTime).getTime() === inst(D2, '14:00').getTime() && /^https:\/\/meet\.google\.com\//.test(aG.agendamento.meet_link) && /Reunião — Empresa 10/.test(evs[evId].summary), [aG.agendamento, evs[evId]]);
  check('a confirmação ao lead leva o link do Meet', /Link da reunião: https:\/\/meet\.google\.com\//.test((await esp('/__zaps')).filter(function (z) { return String(z.number).slice(-8) === fone(10).slice(-8); })[0].text));
  await pr('pr_ag_config_salvar', { exigir_google: true });
  const fEx = await pr('pr_ag_closers', null, { data: D2, hora: '16:00' });
  check('"só para quem tem Google conectado": os outros ficam de fora, com o motivo', fEx.closers.filter(function (c) { return c.livre; }).length === 1 && fEx.closers.filter(function (c) { return c.id === C[1]; })[0].motivo === 'sem_google', fEx.closers.map(function (c) { return [c.primeiro, c.motivo]; }));
  await pr('pr_ag_config_salvar', { exigir_google: false });

  // ---------------------------------------------------------------
  console.log('\n-- remarcar e cancelar --');
  const rOcup = await pr('pr_ag_remarcar', { id: aG.agendamento.id, data: D2, hora: '10:30' });
  check('remarcar para um horário ocupado (no Google da Ana) é recusado', rOcup.ok === false && rOcup._status === 409, rOcup);
  const rOk = await pr('pr_ag_remarcar', { id: aG.agendamento.id, data: D2, hora: '15:00' }, null, T1);
  const agG = (await banco('pr_agendamentos', 'GET', 'id=eq.' + aG.agendamento.id))[0], reuG = (await banco('cm_reunioes', 'GET', 'id=eq.' + agG.reuniao_id))[0];
  check('remarca: a Agenda Comercial, o agendamento e o Google mudam juntos', rOk.ok === true && rOk.hora === '15:00' && new Date(reuG.inicio).getTime() === inst(D2, '15:00').getTime() && reuG.reagendada === 1 && new Date((await esp('/__google')).eventos[evId].start.dateTime).getTime() === inst(D2, '15:00').getTime(), [rOk, reuG.inicio]);
  const anaEm = async function (hora) { return (await pr('pr_ag_closers', null, { data: D2, hora: hora })).closers.filter(function (c) { return c.id === C[0]; })[0].livre; };
  check('o horário antigo fica livre de novo e o novo fica ocupado', (await anaEm('14:00')) === true && (await anaEm('15:00')) === false && (await anaEm('15:30')) === false);
  check('o lead recebe o aviso do novo horário', (await esp('/__zaps')).some(function (z) { return String(z.number).slice(-8) === fone(10).slice(-8) && /remarcada para .*, às 15:00/.test(z.text); }));
  const rTroca = await pr('pr_ag_remarcar', { id: aG.agendamento.id, data: D2, hora: '15:00', closer_id: C[3] });
  const evDepois = (await esp('/__google')).eventos;
  check('trocar de closer ao remarcar: sai do Google da Ana (o Davi não tem Google conectado)', rTroca.ok === true && !evDepois[evId] && (await banco('cm_reunioes', 'GET', 'id=eq.' + agG.reuniao_id))[0].closer_id === C[3], [rTroca, Object.keys(evDepois)]);
  const canc = await pr('pr_ag_cancelar', { id: aG.agendamento.id }, null, T1);
  check('cancela: a reunião fica cancelada na Agenda Comercial e o lead volta para "Qualificado"', canc.ok === true && (await banco('cm_reunioes', 'GET', 'id=eq.' + agG.reuniao_id))[0].status === 'cancelada' && (await pr('pr_lead', null, { id: L[10] })).contato.etapa === 'qualificado');
  check('...o horário do Davi fica livre de novo e a trava some', (await pr('pr_ag_closers', null, { data: D2, hora: '15:00' })).closers.filter(function (c) { return c.id === C[3]; })[0].livre === true && (await banco('pr_agenda_travas', 'GET', 'agendamento_id=eq.' + aG.agendamento.id)).length === 0);
  check('cancelar de novo não faz nada; a lista de canceladas mostra quem cancelou', (await pr('pr_ag_cancelar', { id: aG.agendamento.id })).ja_estava === true && (await pr('pr_ag_lista', null, { filtro: 'canceladas' })).itens.some(function (x) { return x.id === aG.agendamento.id && /SDR Agenda/.test(x.cancelado_por); }));
  const leadsCm = (await banco('cm_leads', 'GET', 'telefone=eq.' + fone(10))).length;
  const aDeNovo = await pr('pr_ag_agendar', { contato_id: L[10], data: D2, hora: '09:00', closer_id: C[3], enviar_confirmacao: false });
  check('reagendar o mesmo lead depois não cria outro lead igual no Comercial', aDeNovo.ok === true && (await banco('cm_leads', 'GET', 'telefone=eq.' + fone(10))).length === leadsCm && leadsCm === 1);

  // ---------------------------------------------------------------
  console.log('\n-- o que o Comercial registra aparece aqui --');
  const lista0 = await pr('pr_ag_lista');
  check('a lista de próximas reuniões traz lead, closer, quem agendou e a situação', lista0.total >= 7 && lista0.itens.every(function (x) { return x.lead.nome && x.closer.primeiro && x.situacao === 'agendada' && x.dia && x.hora; }) && lista0.itens[0].inicio <= lista0.itens[lista0.itens.length - 1].inicio, lista0.itens.slice(0, 2));
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + ag1.reuniao_id, { status: 'realizada', status_em: new Date().toISOString() });
  await pr('pr_ag_lista');
  check('o closer marcou "realizada" na Agenda Comercial: o lead vai para "Reunião realizada"', (await pr('pr_lead', null, { id: L[0] })).contato.etapa === 'realizada' && (await banco('pr_agendamentos', 'GET', 'id=eq.' + ag1.id))[0].desfecho === 'realizada');
  await banco('meta_lancamentos', 'POST', '', { cliente: 'Empresa 0', valor_centavos: 350000, closer_id: C[1], reuniao_id: ag1.reuniao_id });
  const lv = await pr('pr_ag_lista');
  check('o closer registrou a venda: o lead vai para "Fechado" e a reunião aparece como venda', (await pr('pr_lead', null, { id: L[0] })).contato.etapa === 'fechado' && lv.itens.filter(function (x) { return x.id === ag1.id; })[0].situacao === 'vendida');
  const agC = (await banco('pr_agendamentos', 'GET', 'id=eq.' + aDeNovo.agendamento.id))[0];
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + agC.reuniao_id, { status: 'nao_compareceu' }); await pr('pr_ag_lista');
  check('"não compareceu" no Comercial: o lead vai para "No-show"', (await pr('pr_lead', null, { id: L[10] })).contato.etapa === 'no_show');
  const outra = okSeis[1].agendamento, agO = (await banco('pr_agendamentos', 'GET', 'id=eq.' + outra.id))[0];
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + agO.reuniao_id, { status: 'cancelada' }); await pr('pr_ag_lista');
  check('cancelada lá no Comercial: aqui também fica cancelada e a trava é solta', (await banco('pr_agendamentos', 'GET', 'id=eq.' + outra.id))[0].status === 'cancelada' && (await banco('pr_agenda_travas', 'GET', 'agendamento_id=eq.' + outra.id)).length === 0);
  const mov = okSeis[2].agendamento, agM = (await banco('pr_agendamentos', 'GET', 'id=eq.' + mov.id))[0];
  await banco('cm_reunioes', 'PATCH', 'id=eq.' + agM.reuniao_id, { inicio: inst(D2, '17:00').toISOString(), reagendada: 1 }); await pr('pr_ag_lista');
  check('remarcada lá no Comercial: o agendamento e a trava acompanham', new Date((await banco('pr_agendamentos', 'GET', 'id=eq.' + mov.id))[0].inicio).getTime() === inst(D2, '17:00').getTime() && (await pr('pr_ag_closers', null, { data: D2, hora: '17:00' })).closers.filter(function (c) { return c.id === agM.closer_id; })[0].livre === false);

  // ---------------------------------------------------------------
  console.log('\n-- o caminho da SDR IA --');
  const ia = await agenda.agendarPelaIA(L[11], D2, '11:00', { instancia: waInst });
  const agIA = ia.ok ? (await banco('pr_agendamentos', 'GET', 'id=eq.' + ia.agendamento.id))[0] : null;
  check('a IA agenda sem escolher closer: o sistema sorteia e identifica como SDR IA', ia.ok === true && agIA.origem === 'sdr_ia' && agIA.escolha === 'automatica' && agIA.agendado_por_nome === 'SDR IA' && agIA.distribuicao.candidatos.length === 5 && agIA.closer_id !== C[0], ia);
  check('...a Ana estava ocupada no Google nesse horário: não foi ela', agIA.distribuicao.candidatos.filter(function (c) { return c.closer_id === C[0]; })[0].motivo === 'ocupado_google');
  check('...e o histórico do lead diz "pela SDR IA"', (await pr('pr_lead', null, { id: L[11] })).historico.some(function (h) { return /pela SDR IA/.test(h.texto); }));
  check('a IA não consegue agendar em horário inválido nem lead que não existe', !!(await agenda.agendarPelaIA(L[12], D2, '23:00')).erro && (await agenda.agendarPelaIA('00000000-0000-4000-8000-00000000abcd', D2, '11:00')).status === 404);

  // ---------------------------------------------------------------
  console.log('\n-- confirmação e lembretes --');
  await pr('pr_bloquear', { contato_id: L[12], motivo: 'Pediu para sair' });
  const aB = await pr('pr_ag_agendar', { contato_id: L[12], data: D2, hora: '13:00', closer_id: C[4], enviar_confirmacao: true, whatsapp_id: wa.numero.id });
  check('lead bloqueado: a reunião pode ser marcada por uma pessoa, mas NENHUMA mensagem é enviada', aB.ok === true && aB.agendamento.confirmacao.lead.enviado === false && /bloqueado ou não autorizou/.test(aB.agendamento.confirmacao.lead.motivo) && !(await esp('/__zaps')).some(function (z) { return String(z.number).slice(-8) === fone(12).slice(-8); }), aB.agendamento && aB.agendamento.confirmacao);
  const semEnvio = await pr('pr_ag_agendar', { contato_id: L[13], data: D2, hora: '13:00', closer_id: C[2], enviar_confirmacao: false });
  check('com o envio desmarcado, nada sai (e não haverá lembrete)', semEnvio.ok === true && semEnvio.agendamento.confirmacao.lead.enviado === false && !semEnvio.agendamento.confirmacao.lead.instancia);
  await esp('/__zaps?limpar=1');
  const tIA = inst(D2, '11:00').getTime(), lembr = async function (horasAntes) { return agenda.tique({ agora: new Date(tIA - horasAntes * 3600000).toISOString() }); };
  // deixa só a reunião da IA "valendo" para a conta dos lembretes (as outras do D2 têm confirmação sem número, bloqueio ou desfecho)
  const t1 = await lembr(25);
  check('25 horas antes: ainda não é hora de lembrar', t1.lembretes === 0, t1);
  const t2 = await lembr(23.5), zl = (await esp('/__zaps')).filter(function (z) { return String(z.number).slice(-8) === fone(11).slice(-8); });
  check('24 horas antes: sai UM lembrete, pelo mesmo número da confirmação', t2.lembretes === 1 && zl.length === 1 && zl[0].instancia === waInst && /Lembrete: sua reunião .* às 11:00/.test(zl[0].text), [t2, zl]);
  check('o relógio roda de novo: não repete', (await lembr(23.4)).lembretes === 0 && (await esp('/__zaps')).filter(function (z) { return String(z.number).slice(-8) === fone(11).slice(-8); }).length === 1);
  const t3 = await lembr(0.9);
  check('1 hora antes: sai o segundo lembrete (e só ele)', t3.lembretes === 1 && (await esp('/__zaps')).filter(function (z) { return String(z.number).slice(-8) === fone(11).slice(-8); }).length === 2, t3);
  check('bloqueado e "sem envio" nunca recebem lembrete', !(await esp('/__zaps')).some(function (z) { return [fone(12), fone(13)].some(function (f) { return String(z.number).slice(-8) === f.slice(-8); }); }));
  await pr('pr_ag_config_salvar', { lembretes: { ativo: false, horas: [24, 1] } });
  check('com os lembretes desligados, o relógio só confere as reuniões', (await agenda.tique({ agora: new Date(tIA - 600000).toISOString() })).lembretes === 0);
  await pr('pr_ag_config_salvar', { lembretes: { ativo: true, horas: [24, 1] } });

  // ---------------------------------------------------------------
  console.log('\n-- desligar o Google e o resto do sistema --');
  const desl = await pr('pr_ag_google_desligar', { closer_id: C[0] });
  check('o Dono desliga o Google do closer: a conta some e ele volta a ser conferido só pela agenda interna', desl.ok === true && (await banco('pr_google_contas', 'GET', 'closer_id=eq.' + C[0])).length === 0 && de(await pr('pr_ag_painel'), 0).google.conectado === false);
  check('ação de escrita por GET é recusada; ação que não existe também', (await pr('pr_ag_agendar', null, { contato_id: L[0] }))._status === 405 && (await pr('pr_ag_nada')).ok === false);
  check('a Agenda Comercial continua respondendo como antes', (await chama('comercial', 'cm_participantes')).ok === true);

  // deixa os espelhos como estavam para as outras suítes
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); if (waAntes) await banco('settings', 'POST', '', waAntes);
  await banco('settings', 'DELETE', 'key=eq.prospeccao_agenda');
  await banco('gm_time', 'PATCH', 'id=in.(' + C.join(',') + ')', { ativo: false });
  await pr('pr_wa_remover', { id: wa.numero.id }); await esp('/__wa-inst?limpar=1'); await esp('/__google?limpar=1');
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
