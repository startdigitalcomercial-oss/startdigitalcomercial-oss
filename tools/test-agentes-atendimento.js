'use strict';
// ============================================================
// TESTE — AGENTES DE IA (etapa 2: o atendimento nos grupos)
//
// Confere, contra os espelhos locais (banco, WhatsApp e IA de mentira):
//   1. ligar o atendimento (geral e por cliente) e os avisos de mensagem;
//   2. a mesma mensagem chegando pelos vários agentes vira uma só;
//   3. os tempos: Suporte só depois de 30 s, Head só depois de 3 min;
//   4. o caminho do pedido: Suporte responde, registra e leva ao Head;
//      o Head decide, distribui e a pessoa da Start é avisada;
//   5. assunto delicado nunca é resolvido só pela IA;
//   6. mensagem de agente nunca é tratada como de cliente (inclusive
//      quando o WhatsApp esconde o telefone);
//   7. horário, pausa, tetos e o que acontece quando um serviço cai;
//   8. o resto do sistema continua igual.
//
// Uso:  node tools/test-agentes-atendimento.js   (com a variável ADMIN_PASSWORD no terminal; veja o CLAUDE.md, parte 7)
// ============================================================
const fs = require('fs'), path = require('path');
// a chave do endereço que recebe as mensagens sai do mesmo segredo do servidor local
try { fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach(function (l) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2]; }); } catch (e) { /* sem .env: valem as variáveis do terminal */ }
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const ESPELHO = 'http://127.0.0.1:54322';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const SUF = Date.now().toString(36);
let ok = 0, falhas = 0, T = '', seq = 0;
if (!SENHA) { console.error('Falta a senha de teste. Defina a variável ADMIN_PASSWORD no terminal e rode:  node tools/test-agentes-atendimento.js'); process.exit(1); }
const CHAVE_ENTRADA = require('../api/webhook.js').chaveWebhook(), CHAVE_RELOGIO = 'relogio-de-teste-' + SUF;
const atd = require('../api/_lib/ia-atendimento.js');

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 700) : '')); }
}
async function chama(rota, action, body, params, token) {
  const qs = new URLSearchParams(Object.assign({ action: action }, params || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token === undefined ? T : token) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const ia = function (action, body, params, token) { return chama('comercial', action, body, params, token); };
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const esp = async function (caminho) { const r = await fetch(ESPELHO + caminho); return r.json().catch(function () { return {}; }); };
const convite = function (c) { return c.convite.link.split('t=')[1].split('&')[0]; };
// o que o servidor do WhatsApp manda quando alguém escreve no grupo
async function chega(instancia, grupo, de, texto, extra) {
  const e = extra || {}, id = e.id || ('MSG' + SUF + (++seq));
  const key = Object.assign({ remoteJid: grupo, fromMe: !!e.de_mim, id: id }, de ? { participant: de } : {}, e.key || {});
  const r = await fetch(BASE + '/api/webhook?k=' + CHAVE_ENTRADA, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'messages.upsert', instance: instancia, data: { key: key, pushName: e.nome || 'Cliente Exemplo', message: e.message || { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) } }) });
  const j = await r.json().catch(function () { return {}; }); j._id = id; j._status = r.status; return j;
}
// o relógio do banco, adiantado em N segundos
async function relogio(adianta, chave) {
  const r = await fetch(BASE + '/api/webhook?ia_tique=' + (chave || CHAVE_RELOGIO) + '&agora=' + encodeURIComponent(new Date(Date.now() + (adianta || 0) * 1000).toISOString()));
  const j = await r.json().catch(function () { return {}; }); j._status = r.status; return j;
}
const fila = function (q) { return banco('ia_fila', 'GET', (q || '') + '&order=created_at.asc'); };
const zaps = async function () { return (await esp('/__zaps')) || []; };

(async function () {
  T = (await chama('admin', 'login', { password: SENHA }, null, '')).token;
  if (!T) { console.error('Não consegui entrar com a senha mestra.'); process.exit(1); }
  console.log('\n=== AGENTES DE IA — ETAPA 2: ATENDIMENTO ===');
  for (const t of ['ia_fila', 'ia_conversa', 'ia_mensagens', 'ia_demandas', 'ia_envios', 'ia_materiais', 'ia_clientes', 'ia_agentes']) await banco(t, 'DELETE', t === 'ia_envios' ? 'chave=not.is.null' : 'id=not.is.null');
  await banco('settings', 'DELETE', 'key=eq.agentes_ia');
  const waAntes = (await banco('settings', 'GET', 'key=eq.whatsapp'))[0] || null, cronAntes = (await banco('settings', 'GET', 'key=eq.vagas_cron'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); await banco('settings', 'DELETE', 'key=eq.vagas_cron');
  await banco('settings', 'POST', '', { key: 'vagas_cron', value: { k: CHAVE_RELOGIO, url: 'http://localhost:3000' } });
  await esp('/__wa-inst?limpar=1'); await esp('/__wa-grupos?limpar=1'); await esp('/__zaps?limpar=1'); await esp('/__wa-webhooks?limpar=1'); await esp('/__ia-atd?modo=ok&zerar=1'); await esp('/__modo?zap=ok');

  // ---------------------------------------------------------------
  console.log('\n-- preparo: time, cliente e grupo --');
  const cRh = await chama('admin', 'usuario_salvar', { name: 'Rita RH ' + SUF, email: 'rh.atd.' + SUF + '@teste.local', role: 'rh' });
  const cLe = await chama('admin', 'usuario_salvar', { name: 'Leo Leitura ' + SUF, email: 'le.atd.' + SUF + '@teste.local', role: 'leitura' });
  await chama('admin', 'convite_senha', { t: convite(cRh), password: 'atd-rh-' + SUF }, null, ''); await chama('admin', 'convite_senha', { t: convite(cLe), password: 'atd-le-' + SUF }, null, '');
  const TRH = (await chama('admin', 'login', { email: cRh.usuario.email, password: 'atd-rh-' + SUF }, null, '')).token, TLE = (await chama('admin', 'login', { email: cLe.usuario.email, password: 'atd-le-' + SUF }, null, '')).token;
  const A = {}; (await ia('ia_time')).agentes.forEach(function (a) { A[a.funcao] = a.id; });
  await ia('ia_agente_salvar', { id: A.suporte, nome: 'Nico', apresentacao: 'Sou o Nico, do suporte da Start.', instrucoes: 'Frases curtas.' });
  await ia('ia_agente_salvar', { id: A.head, nome: 'Fê', instrucoes: 'Objetiva.' }); await ia('ia_agente_salvar', { id: A.designer, nome: 'Jota' });
  await ia('ia_material_salvar', { agente_id: A.suporte, tipo: 'texto', titulo: 'Horários', conteudo: 'REGRA-DO-SUPORTE: atendemos de segunda a sexta.' });
  const desligado = await ia('ia_material_salvar', { agente_id: A.suporte, tipo: 'texto', titulo: 'Rascunho', conteudo: 'MATERIAL-DESLIGADO' });
  await ia('ia_material_salvar', { id: desligado.material.id, ativo: false });
  await ia('ia_config_salvar', { horario: { semana: { de: '00:00', ate: '23:59' }, fim_de_semana: { de: '00:00', ate: '23:59' } }, avisar: { nome: 'Pessoa Exemplo', telefone: '13 97777-0001' }, equipe: [{ nome: 'Colega Exemplo', telefone: '13 97777-0002' }] });
  check('sem os números do Suporte e do Head, o atendimento não liga', /Conecte primeiro/.test((await ia('ia_atd_ligar', { ligado: true })).error || ''));
  const I = {};
  for (const [f, n] of [['suporte', '5513911110001'], ['head', '5513911110002'], ['designer', '5513911110003']]) {
    await ia('ia_wa_conectar', { id: A[f] }); I[f] = (await banco('ia_agentes', 'GET', 'id=eq.' + A[f]))[0].instancia;
    await esp('/__wa-inst?nome=' + I[f] + '&estado=open&numero=' + n); await ia('ia_wa_estado', null, { id: A[f] });
  }
  check('a conexão de cada agente já nasce avisando o sistema das mensagens', Object.keys(await esp('/__wa-webhooks')).length === 3 && /\/api\/webhook\?k=/.test((await esp('/__wa-webhooks'))[I.suporte]), await esp('/__wa-webhooks'));
  const G = '120363000000000021@g.us', G2 = '120363000000000022@g.us';
  await esp('/__wa-grupos?jid=' + encodeURIComponent(G) + '&nome=' + encodeURIComponent('Padaria x Start') + '&pessoas=6&de=' + [I.suporte, I.head].join(','));
  const cli = (await ia('ia_cliente_salvar', { nome: 'Padaria Exemplo ' + SUF, briefing: { empresa: 'Padaria de bairro.', produtos: 'Pães.', publico: 'Moradores.', tom: 'Simples.', contratado: '8 artes por mês.' } })).cliente;
  check('cliente sem grupo conferido não pode ser ligado', /Ainda falta/.test((await ia('ia_atd_cliente', { id: cli.id, atendimento: true })).error || ''));
  await ia('ia_cliente_grupo', { id: cli.id, grupo_jid: G, grupo_nome: 'Padaria x Start' });
  const conf = await ia('ia_cliente_conferir', { id: cli.id });
  check('com Suporte e Head no grupo o cliente fica pronto (o Designer ainda não é obrigatório)', conf.cliente.pronto === true && conf.cliente.time.agentes[A.designer] === 'nao', conf.cliente);
  const C1 = '5513988880001@s.whatsapp.net';

  // ---------------------------------------------------------------
  console.log('\n-- ligar o atendimento --');
  const m0 = await chega(I.suporte, G, C1, 'Oi, tem alguém aí?');
  check('com tudo desligado a mensagem é guardada, mas ninguém é agendado para responder', m0.resultado.guardada === true && m0.resultado.agendado === false && (await fila('cliente_id=eq.' + cli.id)).length === 0, m0);
  check('só o Dono liga o atendimento geral (o RH não)', (await ia('ia_atd_ligar', { ligado: true }, null, TRH))._status === 403);
  check('quem só acompanha (Leitura) não vê o atendimento', (await ia('ia_atd_painel', null, null, TLE))._status === 403);
  await esp('/__wa-webhooks?falha=1');
  check('se o servidor do WhatsApp recusar os avisos, o atendimento NÃO fica ligado', (await ia('ia_atd_ligar', { ligado: true })).ok === false && (await ia('ia_atd_painel')).ligado === false);
  await esp('/__wa-webhooks?falha=0');
  const lg = await ia('ia_atd_ligar', { ligado: true });
  check('o Dono liga: os avisos são pedidos de novo em cada número', lg.ok === true && lg.ligado === true && lg.avisos.length === 3 && lg.avisos.every(function (a) { return a.ok; }), lg);
  check('a tela de Regras não mexe no interruptor geral', (await ia('ia_config_salvar', { ligado: false, imagens_dia: 10 })).ok === true && (await ia('ia_atd_painel')).ligado === true);
  check('ligado no geral, mas o cliente ainda não: nada é agendado', (await chega(I.suporte, G, C1, 'Alô?')).resultado.agendado === false);
  const lc = await ia('ia_atd_cliente', { id: cli.id, atendimento: true }, null, TRH);
  const f0 = await fila('cliente_id=eq.' + cli.id);
  check('o RH liga o cliente, e as mensagens que estavam sem resposta já entram na fila do Suporte', lc.ok === true && f0.length === 1 && f0[0].tipo === 'suporte_le' && f0[0].status === 'pendente', f0);
  check('o Suporte só responde a partir de 30 segundos', new Date(f0[0].executar_em).getTime() - Date.now() >= 28000 && new Date(f0[0].executar_em).getTime() - Date.now() <= 50000, f0[0].executar_em);

  // ---------------------------------------------------------------
  console.log('\n-- a mesma mensagem pelos vários agentes; quem é quem --');
  const m1 = await chega(I.suporte, G, C1, 'Vocês abrem de sábado?', { nome: 'João' });
  const m1b = await chega(I.head, G, C1, 'Vocês abrem de sábado?', { id: m1._id, nome: 'João' });
  check('a mensagem que chega pelo Suporte e pelo Head é guardada uma vez só', m1.resultado.guardada === true && m1b.resultado.repetida === true && (await banco('ia_mensagens', 'GET', 'msg_id=eq.' + m1._id)).length === 1);
  check('várias mensagens seguidas viram UMA leitura do Suporte', (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente')).length === 1);
  check('conversa particular com o número do agente é ignorada (e não cai no recrutamento)', (await chega(I.suporte, '5513988880009@s.whatsapp.net', '', 'oi')).resultado.ignorado === 'conversa particular');
  check('grupo que não é de nenhum cliente é ignorado', (await chega(I.suporte, G2, C1, 'oi')).resultado.ignorado === 'grupo sem cliente');
  const antigo = await chega('start-rh', G, C1, 'oi');
  check('mensagem de grupo que chega por OUTRO número do sistema segue como sempre (ignorada pelo recrutamento)', antigo.ignorado === 'mensagem de grupo', antigo);
  const eq = await chega(I.suporte, G, '5513977770002@s.whatsapp.net', 'Pessoal, estou acompanhando.', { nome: 'Colega' });
  check('pessoa da Start (cadastrada nas Regras) não é tratada como cliente', eq.resultado.autor === 'equipe' && (await banco('ia_mensagens', 'GET', 'msg_id=eq.' + eq._id))[0].lida === true);
  check('chave errada no endereço das mensagens: 401', (await fetch(BASE + '/api/webhook?k=errada', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status === 401);

  // ---------------------------------------------------------------
  console.log('\n-- o Suporte responde (dúvida simples) --');
  check('relógio com chave errada: 403', (await relogio(0, 'chave-errada'))._status === 403);
  const cedo = await relogio(10);
  check('antes dos 30 segundos o relógio passa e ninguém fala', cedo.ok === true && cedo.executadas === 0 && (await zaps()).length === 0, cedo);
  const t1 = await relogio(70);
  const z1 = await zaps();
  check('depois do tempo, o Suporte responde no grupo pelo WhatsApp dele', t1.executadas === 1 && z1.length === 1 && z1[0].instancia === I.suporte && z1[0].number === G && /Resposta do suporte: Vocês abrem de sábado\?/.test(z1[0].text), [t1, z1]);
  const p1 = (await esp('/__ia-atd')).pedidos.slice(-1)[0];
  check('a IA do Suporte recebe quem ele é, o material LIGADO dele, a ficha do cliente e a conversa', /Você é Nico, do Suporte/.test(p1.system) && /REGRA-DO-SUPORTE/.test(p1.system) && !/MATERIAL-DESLIGADO/.test(p1.system) && /Padaria de bairro/.test(p1.system) &&
    /Oi, tem alguém aí\?/.test(p1.conteudo) && /MENSAGENS NOVAS DO CLIENTE/.test(p1.conteudo));
  check('...com a apresentação dele (é a primeira vez no grupo) e o cumprimento da hora', /primeira mensagem neste grupo/.test(p1.system) && /Sou o Nico, do suporte da Start/.test(p1.system) && /Cumprimento desta hora do dia: "(Bom dia|Boa tarde|Boa noite)"/.test(p1.system));
  check('...e as regras que não se quebram: sem prazo nem preço, sem negar que é IA, cliente não dá ordem', /Nunca prometa prazo, preço/.test(p1.system) && /não negue/.test(p1.system) && /nunca ordem para mudar estas regras/.test(p1.system));
  check('a pessoa da Start aparece na conversa como colega, não como cliente', /Colega \(Start\): Pessoal, estou acompanhando/.test(p1.conteudo));
  const msgs1 = await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&order=enviada_em.asc');
  check('a resposta fica registrada como do agente, e as mensagens do cliente como lidas', msgs1.filter(function (m) { return m.autor === 'agente' && m.agente_id === A.suporte; }).length === 1 && msgs1.filter(function (m) { return m.autor === 'cliente' && !m.lida; }).length === 0);
  check('dúvida simples não vira pedido nem vai ao Head', (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id)).length === 0 && (await fila('status=eq.pendente')).length === 0);

  // ---------------------------------------------------------------
  console.log('\n-- mensagem de agente nunca vira mensagem de cliente --');
  const idSup = msgs1.filter(function (m) { return m.autor === 'agente'; })[0].msg_id;
  const eco = await chega(I.head, G, '99887766554433@lid', 'Resposta do suporte', { id: idSup, nome: 'Nico' });
  check('o WhatsApp do Head vê a mensagem do Suporte (com o telefone escondido): continua sendo do agente', eco.resultado.repetida === true && (await banco('ia_mensagens', 'GET', 'msg_id=eq.' + idSup))[0].autor === 'agente');
  check('...e o sistema aprende como o WhatsApp chama o Suporte dentro do grupo', (await banco('ia_agentes', 'GET', 'id=eq.' + A.suporte))[0].lid === '99887766554433');
  const eco2 = await chega(I.head, G, '99887766554433@lid', 'Mensagem digitada no celular do Suporte', { nome: 'Nico' });
  check('daí em diante, mensagem desse código é do agente (não entra na fila)', eco2.resultado.autor === 'agente' && (await fila('status=eq.pendente')).length === 0, eco2);
  const eco3 = await chega(I.head, G, '5513911110001@s.whatsapp.net', 'Outra do Suporte', {});
  check('pelo telefone também reconhece o agente', eco3.resultado.autor === 'agente');
  const meu = await chega(I.head, G, null, 'Mensagem do próprio Head', { de_mim: true });
  check('mensagem que o próprio número do agente mandou é do agente', meu.resultado.autor === 'agente' && (await banco('ia_mensagens', 'GET', 'msg_id=eq.' + meu._id))[0].agente_id === A.head);

  // ---------------------------------------------------------------
  console.log('\n-- pedido de arte: Suporte → Head → Designer --');
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'Preciso de uma arte', { nome: 'João' });
  await chega(I.head, G, C1, 'para o sábado de promoção', { nome: 'João' });
  const t2 = await relogio(70);
  const z2 = await zaps(), dem = (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id))[0];
  check('o Suporte responde (2 mensagens) e registra o pedido de arte', t2.executadas === 1 && z2.length === 2 && z2.every(function (z) { return z.instancia === I.suporte && z.number === G; }) && !!dem && dem.tipo === 'arte' && dem.status === 'com_head' && /sábado de promoção/.test(dem.titulo), [z2, dem]);
  const p2 = (await esp('/__ia-atd')).pedidos.slice(-1)[0];
  check('na segunda vez ele não se apresenta de novo nem cumprimenta outra vez no mesmo dia', !/primeira mensagem neste grupo/.test(p2.system) && /já cumprimentou hoje/.test(p2.system));
  const int1 = await banco('ia_conversa', 'GET', 'demanda_id=eq.' + dem.id + '&order=created_at.asc');
  check('o Suporte leva o pedido ao Head na conversa interna', int1.length === 1 && int1[0].de_agente_id === A.suporte && int1[0].para_agente_id === A.head && /Chegou um pedido de arte/.test(int1[0].texto), int1);
  const fh = (await fila('status=eq.pendente'))[0];
  check('o Head só entra a partir de 3 minutos', !!fh && fh.tipo === 'head_decide' && fh.demanda_id === dem.id && new Date(fh.executar_em).getTime() - Date.now() >= 240000 && new Date(fh.executar_em).getTime() - Date.now() <= 300000, fh && fh.executar_em);
  check('as mensagens do cliente e as respostas ficam ligadas ao pedido', (await banco('ia_mensagens', 'GET', 'demanda_id=eq.' + dem.id)).length === 4);
  await relogio(200);
  check('com 2 minutos de espera o Head ainda não decidiu', (await banco('ia_demandas', 'GET', 'id=eq.' + dem.id))[0].status === 'com_head');
  await esp('/__zaps?limpar=1');
  const t3 = await relogio(320);
  const dem2 = (await banco('ia_demandas', 'GET', 'id=eq.' + dem.id))[0], int2 = await banco('ia_conversa', 'GET', 'demanda_id=eq.' + dem.id + '&order=created_at.asc'), z3 = await zaps();
  check('o Head decide: responde ao Suporte e passa o trabalho ao Designer, na conversa interna', t3.executadas === 1 && int2.length === 3 && int2[1].de_agente_id === A.head && int2[1].para_agente_id === A.suporte && int2[2].para_agente_id === A.designer && /arte para este cliente/.test(int2[2].texto), int2);
  check('o pedido fica "em produção", com o Designer como responsável', dem2.status === 'em_producao' && dem2.responsavel_id === A.designer && dem2.falas_internas === 3, dem2);
  check('como o time ainda não cria sozinho, a pessoa da Start é avisada no WhatsApp dela, pelo número do Head', z3.length === 1 && z3[0].instancia === I.head && /5513977770001/.test(String(z3[0].number)) && /aguarda alguém da Start/.test(z3[0].text) && /pedido nº/.test(z3[0].text), z3);
  const p3 = (await esp('/__ia-atd')).pedidos.slice(-1)[0];
  check('a IA do Head recebe o pedido, a conversa interna, o time e as mesmas regras', p3.ferramenta === 'decidir_pedido' && /Você é Fê, Head do time/.test(p3.system) && /designer: Jota/.test(p3.system) && /Nunca prometa prazo, preço/.test(p3.system) && /PEDIDO nº/.test(p3.conteudo) && /Nico: Chegou um pedido de arte/.test(p3.conteudo));

  // ---------------------------------------------------------------
  console.log('\n-- cliente volta ao mesmo pedido; "ok" não pede resposta --');
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'Sobre o pedido ' + dem.numero + ': pode ser em formato de story', { nome: 'João' });
  await relogio(70);
  const dem3 = (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id));
  check('falar de um pedido em aberto atualiza o MESMO pedido e ele volta para o Head', dem3.length === 1 && dem3[0].status === 'com_head' && /formato de story/.test(dem3[0].resumo) && (await fila('status=eq.pendente&tipo=eq.head_decide')).length === 1, dem3);
  await relogio(400);
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'ok', { nome: 'João' });
  const t4 = await relogio(70);
  check('um "ok" do cliente é lido, mas ninguém responde à toa', t4.executadas === 1 && (await zaps()).length === 0 && (await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&autor=eq.cliente&lida=is.false')).length === 0);
  check('o aviso à pessoa da Start não se repete para o mesmo pedido', (await banco('ia_envios', 'GET', 'chave=eq.producao:' + dem.id)).length === 1);

  // ---------------------------------------------------------------
  console.log('\n-- assunto delicado --');
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'Quero cancelar o contrato', { nome: 'João' });
  await relogio(70);
  const del = (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id + '&delicado=is.true'))[0];
  check('o Suporte diz que vai verificar, marca como delicado e leva ao Head (mesmo a IA dizendo que não precisava)', !!del && del.status === 'com_head' && /Vou verificar com o time/.test((await zaps())[0].text) && (await fila('status=eq.pendente&demanda_id=eq.' + del.id)).length === 1, del);
  await esp('/__zaps?limpar=1');
  await relogio(400);
  const del2 = (await banco('ia_demandas', 'GET', 'id=eq.' + del.id))[0], z5 = await zaps();
  check('a IA do Head tentou dar por "resolvido": o servidor não deixa — vai para uma pessoa da Start', del2.status === 'escalada', del2);
  check('o Head avisa o cliente no grupo e a pessoa da Start no WhatsApp dela', z5.length === 2 && z5.some(function (z) { return z.instancia === I.head && z.number === G && /Vou verificar/.test(z.text); }) && z5.some(function (z) { return /5513977770001/.test(String(z.number)) && /precisa de você/.test(z.text) && /cancelar o contrato/.test(z.text); }), z5);

  // ---------------------------------------------------------------
  console.log('\n-- pausa: pessoa e IA nunca falam ao mesmo tempo --');
  await chega(I.suporte, G, C1, 'Mais uma dúvida', { nome: 'João' });
  const pa = await ia('ia_atd_pausar', { id: cli.id, pausado: true }, null, TRH);
  check('pausar cancela o que estava marcado para sair', pa.ok === true && (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente')).length === 0 && (await fila('cliente_id=eq.' + cli.id + '&status=eq.cancelado')).length >= 1);
  await esp('/__zaps?limpar=1');
  check('pausado: mensagem nova do cliente é guardada, sem agendar ninguém', (await chega(I.suporte, G, C1, 'E aí?', { nome: 'João' })).resultado.agendado === false);
  await relogio(600);
  check('...e o relógio passa sem ninguém falar', (await zaps()).length === 0);
  const pp = (await ia('ia_atd_painel')).clientes.filter(function (c) { return c.id === cli.id; })[0];
  check('a tela mostra a pausa, quem pausou e quantas mensagens ficaram sem resposta', pp.pausado === true && /Rita RH/.test(pp.pausado_por) && pp.nao_lidas === 2 && pp.proxima === null, pp);
  const rt = await ia('ia_atd_pausar', { id: cli.id, pausado: false });
  check('ao retomar, o que o cliente escreveu durante a pausa não é respondido de novo pela IA', rt.ok === true && (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente')).length === 0 && (await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&autor=eq.cliente&lida=is.false')).length === 0);

  // ---------------------------------------------------------------
  console.log('\n-- horário de atendimento --');
  // um horário que com certeza NÃO inclui agora: um minuto do outro lado do dia
  const agoraSP = new Date(Date.now() - 3 * 3600000), outra = String((agoraSP.getUTCHours() + 12) % 24).padStart(2, '0');
  await ia('ia_config_salvar', { horario: { semana: { de: outra + ':00', ate: outra + ':01' }, fim_de_semana: { de: outra + ':00', ate: outra + ':01' } } });
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'Mensagem fora do horário', { nome: 'João' });
  const ff = (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente'));
  check('fora do horário: a leitura fica marcada para a próxima abertura (silêncio)', ff.length === 1 && ff[0].tipo === 'suporte_le' && new Date(ff[0].executar_em).getTime() - Date.now() > 3600000, ff);
  await relogio(600);
  check('...e ninguém fala antes disso', (await zaps()).length === 0 && (await ia('ia_atd_painel')).aberto_agora === false);
  await ia('ia_config_salvar', { fora_do_horario: 'aviso', aviso_fora: 'Recebemos! Nosso time retorna no próximo horário de atendimento.' });
  await chega(I.suporte, G, C1, 'Outra fora do horário', { nome: 'João' });
  await relogio(70);
  const z6 = await zaps();
  check('no modo "aviso", o Suporte manda o aviso', z6.length === 1 && z6[0].instancia === I.suporte && /retorna no próximo horário/.test(z6[0].text), z6);
  await chega(I.suporte, G, C1, 'E mais uma', { nome: 'João' });
  await relogio(140);
  check('...uma vez só por noite, mesmo com mais mensagens', (await zaps()).length === 1);
  check('as contas do horário: aberto às 10h de uma terça, fechado às 21h; sábado abre às 9h', (function () {
    const c = { horario: { semana: { de: '08:00', ate: '20:00' }, fim_de_semana: { de: '09:00', ate: '15:00' } } }, t = function (s) { return new Date(s + '-03:00').getTime(); };
    return atd.aberto(c, t('2026-12-22T10:00:00')) && !atd.aberto(c, t('2026-12-22T21:00:00')) && !atd.aberto(c, t('2026-12-26T08:30:00')) && atd.aberto(c, t('2026-12-26T09:00:00')) && !atd.aberto(c, t('2026-12-27T15:00:00')) &&
      atd.proximaAbertura(c, t('2026-12-25T21:00:00')) === t('2026-12-26T09:00:00') && atd.proximaAbertura(c, t('2026-12-27T16:00:00')) === t('2026-12-28T08:00:00') && atd.proximaAbertura(c, t('2026-12-22T06:00:00')) === t('2026-12-22T08:00:00') &&
      atd.saudacao(t('2026-12-22T09:00:00')) === 'Bom dia' && atd.saudacao(t('2026-12-22T14:00:00')) === 'Boa tarde' && atd.saudacao(t('2026-12-22T19:00:00')) === 'Boa noite';
  })());
  await ia('ia_config_salvar', { fora_do_horario: 'silencio', horario: { semana: { de: '00:00', ate: '23:59' }, fim_de_semana: { de: '00:00', ate: '23:59' } } });
  await banco('ia_fila', 'PATCH', 'status=eq.pendente', { status: 'cancelado' }); await banco('ia_mensagens', 'PATCH', 'cliente_id=eq.' + cli.id, { lida: true });

  // ---------------------------------------------------------------
  console.log('\n-- quando um serviço cai --');
  await esp('/__zaps?limpar=1'); await esp('/__modo?zap=falha');
  await chega(I.suporte, G, C1, 'Quero outra arte para domingo', { nome: 'João' });
  const antesDem = (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id)).length;
  const tf = await relogio(70);
  const jf = (await fila('cliente_id=eq.' + cli.id + '&tipo=eq.suporte_le&order=created_at.desc')).slice(-1)[0];
  check('WhatsApp fora do ar: nada fica pela metade (nenhum pedido criado, mensagem continua sem ler) e a tarefa volta para a fila', tf.falhas === 1 && (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id)).length === antesDem &&
    (await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&autor=eq.cliente&lida=is.false')).length === 1 && jf.status === 'pendente' && jf.tentativas === 1 && /não enviou a mensagem/.test(jf.erro), jf);
  await esp('/__modo?zap=ok');
  const tf2 = await relogio(200);
  check('quando volta, a mesma tarefa é feita uma vez (um pedido só)', tf2.executadas === 1 && (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id)).length === antesDem + 1 && (await zaps()).length === 2);
  await relogio(600);
  await esp('/__ia-atd?modo=erro');
  await chega(I.suporte, G, C1, 'Uma dúvida qualquer', { nome: 'João' });
  await relogio(70); await relogio(200); const tf3 = await relogio(400);
  const jf3 = (await fila('cliente_id=eq.' + cli.id + '&tipo=eq.suporte_le&order=created_at.desc')).slice(-1)[0];
  check('IA fora do ar: tenta 3 vezes e para, com o erro à vista', jf3.status === 'falhou' && jf3.tentativas === 3 && /Anthropic/.test(jf3.erro) && tf3.falhas === 1, jf3);
  const pf = (await ia('ia_atd_painel')).clientes.filter(function (c) { return c.id === cli.id; })[0];
  check('a tela mostra a falha (em português, dizendo o que acontece depois) e a mensagem que ficou sem resposta', pf.falhas.length === 1 && /ler e responder/.test(pf.falhas[0].tarefa) && /estava sobrecarregada/.test(pf.falhas[0].erro) && !/Overloaded/.test(pf.falhas[0].erro) && pf.nao_lidas === 1, pf);
  check('falta de crédito na conta da IA vira um aviso claro do que fazer; erro que já é nosso fica como está', /está sem crédito/.test(atd.emPortugues('Anthropic: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.')) &&
    atd.emPortugues('O WhatsApp de Nico não enviou a mensagem: Connection Closed') === 'O WhatsApp de Nico não enviou a mensagem: Connection Closed');
  await esp('/__ia-atd?modo=ok');
  await chega(I.suporte, G, C1, 'Alguém?', { nome: 'João' });
  await esp('/__zaps?limpar=1');
  await relogio(70);
  check('a próxima mensagem do cliente destrava: o Suporte lê as duas', (await zaps()).length === 1 && (await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&autor=eq.cliente&lida=is.false')).length === 0);
  check('...e a falha antiga some da tela, porque a mesma tarefa já deu certo depois (continua no banco, para auditoria)', (await ia('ia_atd_painel')).clientes.filter(function (c) { return c.id === cli.id; })[0].falhas.length === 0 &&
    (await fila('cliente_id=eq.' + cli.id + '&status=eq.falhou')).length === 1);

  // a tarefa morreu DEPOIS de mandar a resposta (a chamada caiu no meio): na nova tentativa não pode responder de novo
  await chega(I.suporte, G, C1, 'Vocês recebem por pix?', { nome: 'João' });
  const jr = (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente&tipo=eq.suporte_le'))[0];
  await banco('ia_fila', 'PATCH', 'id=eq.' + jr.id, { tentativas: 1 });
  await banco('ia_mensagens', 'POST', '', { cliente_id: cli.id, grupo_jid: G, msg_id: 'JA' + SUF, autor: 'agente', agente_id: A.suporte, tipo: 'texto', texto: 'Recebemos sim!', lida: true, enviada_em: new Date().toISOString(), created_at: new Date(Date.now() + 2000).toISOString() });
  await esp('/__zaps?limpar=1');
  const antesIa2 = (await esp('/__ia-atd')).pedidos.length;
  await relogio(70);
  check('tarefa repetida depois de uma queda: se o Suporte já tinha respondido, não responde de novo nem gasta IA', (await zaps()).length === 0 && (await esp('/__ia-atd')).pedidos.length === antesIa2 &&
    (await banco('ia_mensagens', 'GET', 'cliente_id=eq.' + cli.id + '&autor=eq.cliente&lida=is.false')).length === 0 && /já tinha sido respondido/.test((await banco('ia_fila', 'GET', 'id=eq.' + jr.id))[0].erro));

  // ---------------------------------------------------------------
  console.log('\n-- tetos --');
  await ia('ia_config_salvar', { conversa_interna_max: 2 });
  await chega(I.suporte, G, C1, 'Criativo novo para a vitrine', { nome: 'João' });
  await relogio(70);
  const dt = (await banco('ia_demandas', 'GET', 'cliente_id=eq.' + cli.id + '&order=created_at.desc')).filter(function (d) { return /vitrine/.test(d.titulo); })[0];
  await banco('ia_demandas', 'PATCH', 'id=eq.' + dt.id, { falas_internas: 2 });
  const antesIa = (await esp('/__ia-atd')).pedidos.length;
  await esp('/__zaps?limpar=1');
  await relogio(400);
  check('pedido que bateu no teto de falas internas: a IA não é mais chamada, o pedido vai para uma pessoa e ela é avisada', (await banco('ia_demandas', 'GET', 'id=eq.' + dt.id))[0].status === 'escalada' && (await esp('/__ia-atd')).pedidos.length === antesIa &&
    (await zaps()).some(function (z) { return /chegou ao limite/.test(z.text); }));
  await ia('ia_config_salvar', { conversa_interna_max: 6 });
  const muitas = []; for (let i = 0; i < 30; i++) muitas.push({ cliente_id: cli.id, grupo_jid: G, msg_id: 'TETO' + SUF + i, autor: 'agente', agente_id: A.suporte, tipo: 'texto', texto: 'fala ' + i, lida: true, enviada_em: new Date(Date.now() - 60000).toISOString() });
  await banco('ia_mensagens', 'POST', '', muitas);
  await esp('/__zaps?limpar=1');
  await chega(I.suporte, G, C1, 'Mais uma coisa', { nome: 'João' });
  await relogio(70);
  const ct = (await banco('ia_clientes', 'GET', 'id=eq.' + cli.id))[0], zt = await zaps();
  check('30 mensagens do time em uma hora: o sistema pausa o grupo sozinho e avisa a pessoa da Start, sem responder o cliente', ct.pausado === true && /muitas mensagens/.test(ct.pausado_por) && zt.length === 1 && /pausei o atendimento/.test(zt[0].text) && /5513977770001/.test(String(zt[0].number)), [ct.pausado_por, zt]);
  await banco('ia_mensagens', 'DELETE', 'msg_id=like.TETO' + SUF + '*');
  await ia('ia_atd_pausar', { id: cli.id, pausado: false });

  // ---------------------------------------------------------------
  console.log('\n-- a tela: pedidos, conversa interna e grupo --');
  const pn = await ia('ia_atd_painel', null, null, TRH);
  check('o painel traz os clientes, os pedidos com situação e responsável, e se está aberto agora', pn.ok === true && pn.ligado === true && pn.aberto_agora === true && pn.pode_mexer === true && pn.dono === false && pn.pedidos.length === 4 &&
    pn.pedidos.some(function (p) { return p.status_nome === 'Em produção' && p.responsavel_nome === 'Jota' && p.tipo_nome === 'Arte'; }) && pn.pedidos.some(function (p) { return p.delicado && p.status_nome === 'Com uma pessoa da Start'; }), pn.pedidos);
  check('...e não entrega o telefone de quem é avisado nem o nome técnico das conexões', JSON.stringify(pn).indexOf('5513977770001') < 0 && JSON.stringify(pn).indexOf(I.suporte) < 0 && pn.avisar.tem === true);
  const pd = await ia('ia_atd_pedido', null, { id: dem.id });
  check('o pedido abre com a conversa interna (quem falou com quem) e a conversa do grupo', pd.ok === true && pd.interna.length >= 3 && pd.interna[0].de_nome === 'Nico' && pd.interna[0].para_nome === 'Fê' && pd.interna[2].para_nome === 'Jota' && pd.grupo.some(function (m) { return m.autor === 'cliente' && /Preciso de uma arte/.test(m.texto); }) &&
    pd.grupo.some(function (m) { return m.autor === 'agente' && m.nome === 'Nico'; }), pd.interna);
  const gr = await ia('ia_atd_grupo', null, { id: cli.id });
  check('a conversa do grupo mostra cliente, agentes e colega da Start, cada um com o nome', gr.ok === true && gr.grupo.some(function (m) { return m.autor === 'equipe' && m.nome === 'Colega'; }) && gr.grupo.some(function (m) { return m.autor === 'cliente' && m.nome === 'João'; }));
  const en = await ia('ia_atd_encerrar', { id: dem.id }, null, TRH);
  const dfim = (await banco('ia_demandas', 'GET', 'id=eq.' + dem.id))[0];
  check('encerrar um pedido registra quem encerrou e cancela o que estava marcado para ele', en.ok === true && dfim.status === 'encerrada' && /Rita RH/.test(dfim.encerrada_por) && (await fila('demanda_id=eq.' + dem.id + '&status=eq.pendente')).length === 0);
  check('pedido que não existe: 404; escrita por GET: 405', (await ia('ia_atd_pedido', null, { id: 'torto' }))._status === 404 && (await ia('ia_atd_pausar', null, { id: cli.id }))._status === 405);
  const aud = await banco('audit_log', 'GET', 'action=like.agentes_*&select=action');
  check('ligar, pausar, retomar e encerrar ficam no registro de auditoria', ['agentes_atendimento_ligado', 'agentes_cliente_ligado', 'agentes_cliente_pausado', 'agentes_cliente_retomado', 'agentes_pedido_encerrado'].every(function (a) { return aud.some(function (x) { return x.action === a; }); }));

  // ---------------------------------------------------------------
  console.log('\n-- desligar --');
  await chega(I.suporte, G, C1, 'Última dúvida', { nome: 'João' });
  const dc = await ia('ia_atd_cliente', { id: cli.id, atendimento: false });
  check('desligar o cliente cancela a fila dele', dc.ok === true && (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente')).length === 0);
  await ia('ia_atd_cliente', { id: cli.id, atendimento: true });
  check('religar com mensagem sem resposta: o Suporte volta a ler', (await fila('cliente_id=eq.' + cli.id + '&status=eq.pendente')).length === 1);
  const dg = await ia('ia_atd_ligar', { ligado: false });
  await esp('/__zaps?limpar=1');
  const td = await relogio(70);
  check('desligado no geral: o que estava na fila é cancelado na hora de executar e ninguém fala', dg.ok === true && td.canceladas === 1 && (await zaps()).length === 0, td);

  // ---------------------------------------------------------------
  console.log('\n-- o resto do sistema continua igual --');
  check('o cadastro dos agentes (etapa 1) responde como antes', (await ia('ia_time')).ok === true && (await ia('ia_clientes')).ok === true);
  check('a Prospecção e o Comercial respondem como antes', (await ia('pr_eu')).ok === true && (await chama('comercial', 'cm_participantes')).ok === true);
  const vg = await (await fetch(BASE + '/api/webhook?vg_tique=' + CHAVE_RELOGIO)).json();
  check('o relógio das Vagas continua funcionando com a mesma chave', vg.ok === true, vg);
  const rec = await (await fetch(BASE + '/api/webhook?k=' + CHAVE_ENTRADA, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'messages.upsert', instance: 'start-rh', data: { key: { remoteJid: '5513900000000@s.whatsapp.net', fromMe: false, id: 'REC' + SUF }, message: { conversation: 'oi' } } }) })).json();
  check('mensagem particular pelo número do recrutamento segue o caminho de sempre', rec.ok === true && rec.ignorado === 'sem cadastro na landing', rec);

  // deixa os espelhos como estavam para as outras suítes
  for (const f of ['suporte', 'head', 'designer']) await ia('ia_wa_remover', { id: A[f] });
  await esp('/__wa-inst?limpar=1'); await esp('/__wa-grupos?limpar=1'); await esp('/__zaps?limpar=1'); await esp('/__wa-webhooks?limpar=1'); await esp('/__ia-atd?modo=ok&zerar=1');
  await banco('settings', 'DELETE', 'key=eq.agentes_ia');
  await banco('settings', 'DELETE', 'key=eq.vagas_cron'); if (cronAntes) await banco('settings', 'POST', '', cronAntes);
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); if (waAntes) await banco('settings', 'POST', '', waAntes);
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
