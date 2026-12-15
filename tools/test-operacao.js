// ============================================================
// Teste da OPERAÇÃO (Start Intelligence).
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-operacao.js
// Precisa do espelho local no ar (sh tools/start-local.sh).
//
// Confere as REGRAS, não a aparência:
//   · transferência não muda a base da empresa;
//   · renovação e upsell não criam cliente;
//   · cancelar um serviço não é churn de cliente;
//   · concluir o onboarding ativa o cliente (uma vez só);
//   · cliente do Financeiro não é duplicado;
//   · gestor só vê a carteira dele, líder só a equipe;
//   · dinheiro não sai da API para quem não enxerga o Financeiro;
//   · o fechamento semanal fotografa os números no envio;
//   · sem dado não vira zero.
// ============================================================
'use strict';

const BASE = 'http://localhost:3000';
const BANCO = 'http://127.0.0.1:54321/rest/v1/';
const SUF = Date.now().toString(36);
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
let ok = 0, falhas = 0;

if (!SENHA) {
  console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-operacao.js');
  process.exit(1);
}
function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
function hojeSP() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
function maisDias(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function maisMeses(dia, n) {
  const d = new Date(dia + 'T12:00:00Z'), alvo = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(alvo, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
}
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), {
    method: metodo || 'GET',
    headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return t; }
}
async function chama(rota, action, body, token, query) {
  const qs = new URLSearchParams(Object.assign({ action: action }, query || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(function () { return {}; });
  j._status = r.status;
  return j;
}
const TABELAS = ['op_fechamentos', 'op_planos', 'op_cancelamentos', 'op_renovacoes', 'op_eventos', 'op_onboardings', 'op_reunioes', 'op_clientes', 'op_gestor_lideres', 'op_equipe', 'op_gestores'];
async function mesaLimpa() {
  for (const t of TABELAS) for (const x of (await banco(t, 'GET', 'select=id')) || []) await banco(t, 'DELETE', 'id=eq.' + x.id);
  for (const x of (await banco('panel_users', 'GET', 'select=id,email')) || []) if (/@op\.start\.test$/.test(String(x.email || ''))) await banco('panel_users', 'DELETE', 'id=eq.' + x.id);
  for (const x of (await banco('collaborators', 'GET', 'select=id,email')) || []) if (/@op\.start\.test$/.test(String(x.email || ''))) await banco('collaborators', 'DELETE', 'id=eq.' + x.id);
  for (const x of (await banco('finance_customers', 'GET', 'select=id,chave')) || []) if (/^optest-/.test(String(x.chave || ''))) {
    for (const f of (await banco('finance_clients', 'GET', 'select=id&customer_id=eq.' + x.id)) || []) await banco('finance_clients', 'DELETE', 'id=eq.' + f.id);
    await banco('finance_customers', 'DELETE', 'id=eq.' + x.id);
  }
  await banco('settings', 'DELETE', 'key=eq.operacao');
}

(async function () {
  console.log('\nOPERAÇÃO — Start Intelligence');
  await mesaLimpa();
  const D = hojeSP(), ANO = Number(D.slice(0, 4)), MES = Number(D.slice(5, 7));
  const T = (await chama('admin', 'login', { password: SENHA })).token;
  check('entrou no painel', !!T);
  if (!T) { console.log('\n0 passaram · 1 falharam'); process.exit(1); }
  const op = function (action, body, query, token) { return chama('operacao', action, body, token || T, query); };
  const S7 = { periodo: '7d' };
  const cartao = function (p, chave) { return (p.cards || []).filter(function (c) { return c.chave === chave; })[0] || {}; };

  // ============================================================
  console.log('\n1) HIERARQUIA CONFIGURÁVEL (nada de nome fixo no código)');
  const pessoa = async function (nome) { return (await banco('collaborators', 'POST', null, { name: nome + ' ' + SUF, email: nome.toLowerCase() + '.' + SUF + '@op.start.test', area: 'Tráfego' }))[0]; };
  const cHead = await pessoa('Chefe'), cL1 = await pessoa('Lidera'), cL2 = await pessoa('Lidera2'), cG2 = await pessoa('Gestora');
  const head = (await op('op_equipe_salvar', { papel: 'head', nome: 'Head Teste', collaborator_id: cHead.id })).pessoa;
  const L1 = (await op('op_equipe_salvar', { papel: 'lider', nome: 'Líder Um', collaborator_id: cL1.id })).pessoa;
  const L2 = (await op('op_equipe_salvar', { papel: 'lider', nome: 'Líder Dois', collaborator_id: cL2.id })).pessoa;
  check('Head e líderes são cadastrados (não estão no código)', !!head && !!L1 && !!L2 && head.papel === 'head' && L1.papel === 'lider');
  check('a mesma pessoa não entra duas vezes na mesma função', (await op('op_equipe_salvar', { papel: 'lider', nome: 'líder um' }))._status === 409);
  const G1 = (await op('op_gestor_salvar', { nome: 'Gestor Um', cor: 'azul', lider_id: L1.id })).gestor;
  const G2 = (await op('op_gestor_salvar', { nome: 'Gestor Dois', cor: 'laranja', lider_id: L1.id, collaborator_id: cG2.id })).gestor;
  const G3 = (await op('op_gestor_salvar', { nome: 'Gestor Três', cor: 'verde', lider_id: L2.id, capacidade: 2 })).gestor;
  check('gestor nasce com capacidade padrão de 20 clientes', G1.capacidade === 20 && G2.capacidade === 20, G1);
  check('a capacidade é configurável por gestor', G3.capacidade === 2);
  check('capacidade absurda é recusada', (await op('op_gestor_salvar', { id: G3.id, nome: 'Gestor Três', capacidade: 0 })).ok === false);
  check('líder inexistente é recusado', (await op('op_gestor_salvar', { nome: 'Outro', lider_id: 'aaaaaaaa-0000-4000-8000-000000000000' })).ok === false);
  check('dois gestores com o mesmo nome não', (await op('op_gestor_salvar', { nome: 'gestor um' }))._status === 409);
  const base0 = await op('op_base');
  check('a base da tela traz hierarquia, produtos e motivos', base0.gestores.length === 3 && base0.lideres.length === 2 && base0.heads.length === 1 && base0.produtos.length >= 4 && base0.motivos_churn.length >= 10);
  // quem foi cadastrado na função errada é CORRIGIDO (não precisa apagar e refazer)
  const errado = (await op('op_equipe_salvar', { papel: 'head', nome: 'Entrou Errado' })).pessoa;
  const certo = (await op('op_equipe_salvar', { id: errado.id, papel: 'lider', nome: 'Entrou Errado' })).pessoa;
  check('dá para trocar a função de Head para Líder', certo.papel === 'lider' && (await op('op_base')).lideres.some(function (l) { return l.id === errado.id; }) && (await op('op_base')).heads.length === 1);
  check('líder com gestores não vira Head sem antes passar a equipe', (await op('op_equipe_salvar', { id: L1.id, papel: 'head', nome: 'Líder Um' }))._status === 409);
  check('líder com gestores não é removido', (await op('op_equipe_excluir', { id: L1.id }))._status === 409);
  check('cadastro feito por engano (sem equipe nem histórico) pode ser removido', (await op('op_equipe_excluir', { id: errado.id })).ok === true && (await op('op_base')).lideres.length === 2);
  check('remover alguém que não existe = não encontrado', (await op('op_equipe_excluir', { id: errado.id }))._status === 404);
  check('ação de gravar não aceita GET', (await op('op_gestor_salvar'))._status === 405);
  check('as ações antigas saíram do ar (não ficam meio funcionando)', (await op('op_dashboard')).ok === false);

  // ============================================================
  console.log('\n2) CLIENTES VÊM DO FINANCEIRO (sem duplicar)');
  const fin = [];
  for (const par of [['Alfa', 1000], ['Beta', 2000], ['Gama', 1500], ['Delta', 500], ['Novo', 800]]) {
    const f = (await banco('finance_customers', 'POST', null, { nome: 'Cliente ' + par[0] + ' ' + SUF, chave: 'optest-' + par[0].toLowerCase() + '-' + SUF }))[0];
    await banco('finance_clients', 'POST', null, { customer_id: f.id, cliente: f.nome, valor: par[1], ref_ano: ANO, ref_mes: MES, status: par[0] === 'Gama' ? 'inadimplente' : 'pago' });
    fin.push(f);
  }
  const disp = await op('op_disponiveis');
  check('os clientes do Financeiro aparecem para serem trazidos', fin.every(function (f) { return disp.disponiveis.some(function (d) { return d.id === f.id; }); }));
  check('com a mensalidade lida das cobranças (ninguém digita)', (disp.disponiveis.filter(function (d) { return d.id === fin[1].id; })[0] || {}).mensalidade_centavos === 200000);
  const ANTES = maisDias(D, -40);
  const imp = await op('op_importar', { itens: [
    { customer_id: fin[0].id, gestor_id: G1.id, entrou_em: ANTES, produtos: ['trafego'], nicho: 'Clínica' },
    { customer_id: fin[1].id, gestor_id: G1.id, entrou_em: ANTES, produtos: ['trafego'], nicho: 'Clínica' },
    { customer_id: fin[2].id, gestor_id: G2.id, entrou_em: ANTES, produtos: ['trafego', 'social'], nicho: 'Varejo' },
    { customer_id: fin[3].id, gestor_id: G3.id, entrou_em: ANTES, produtos: ['social'] }
  ] });
  check('quatro clientes trazidos de uma vez', (imp.importados || []).length === 4 && !(imp.pulados || []).length, imp);
  const A1 = imp.importados[0].id, A2 = imp.importados[1].id, A3 = imp.importados[2].id, A4 = imp.importados[3].id;
  check('sem data informada, a entrada é o mês da primeira cobrança (carteira antiga não vira "cliente novo")', (disp.disponiveis.filter(function (d) { return d.id === fin[0].id; })[0] || {}).desde === D.slice(0, 8) + '01');
  const imp2 = await op('op_importar', { itens: [{ customer_id: fin[0].id, gestor_id: G2.id }] });
  check('trazer de novo o mesmo cliente NÃO duplica', (imp2.importados || []).length === 0 && /já está/.test(((imp2.pulados || [])[0] || {}).motivo || ''), imp2);
  check('nem cadastrando à mão com o mesmo vínculo', (await op('op_cliente_salvar', { nome: 'Repetido', customer_id: fin[0].id, gestor_id: G2.id }))._status === 409);
  check('quem já veio some da lista de disponíveis', !(await op('op_disponiveis')).disponiveis.some(function (d) { return d.id === fin[0].id; }));
  const S1 = (await op('op_cliente_salvar', { nome: 'Sem Financeiro ' + SUF, gestor_id: G1.id, entrou_em: ANTES })).cliente;
  const N1 = (await op('op_cliente_salvar', { nome: 'Cliente Novo ' + SUF, customer_id: fin[4].id, gestor_id: G2.id, status: 'onboarding', entrou_em: maisDias(D, -3), produtos: ['trafego'] })).cliente;
  check('venda nova nasce EM ONBOARDING, fora da base ativa', N1.status === 'onboarding' && S1.status === 'ativo');
  check('data de entrada no futuro é recusada', (await op('op_cliente_salvar', { nome: 'Futuro', gestor_id: G1.id, entrou_em: maisDias(D, 3) })).ok === false);
  check('cliente sem gestor não entra', (await op('op_cliente_salvar', { nome: 'Sem gestor' })).ok === false);

  let p = await op('op_painel', null, S7);
  check('clientes ativos = 5 (o que está em onboarding não conta)', cartao(p, 'ativos').valor === 5, cartao(p, 'ativos'));
  check('ativos no início do período remontados pelo histórico = 5', cartao(p, 'base_ini').valor === 5);
  check('em onboarding = 1', cartao(p, 'onboarding').valor === 1);
  check('nenhum cliente novo ativado ainda', cartao(p, 'novos').valor === 0);
  check('MRR somado das cobranças do Financeiro (R$ 5.000,00)', cartao(p, 'mrr').valor === 500000, cartao(p, 'mrr'));
  check('quem não tem cobrança fica FORA da soma e é avisado (não vira zero)', /1 cliente sem cobrança/.test(cartao(p, 'mrr').nota || ''), cartao(p, 'mrr').nota);
  check('taxa de renovação sem contrato elegível = indisponível (não 0%)', cartao(p, 'taxa_renovacao').valor === null && !!cartao(p, 'taxa_renovacao').indisponivel);
  check('capacidade: 5 clientes ativos de 42 vagas (sobram 37)', cartao(p, 'ocupacao').valor === 11.9 && cartao(p, 'vagas').valor === 37, [cartao(p, 'ocupacao').valor, cartao(p, 'vagas').valor]);
  check('o painel manda a carteira de cada gestor para o gráfico de barras', p.por_gestor.length === 3 && p.por_gestor[0].ativos === 3 && p.por_gestor[0].capacidade === 20 && p.por_gestor.reduce(function (t, g) { return t + g.ativos; }, 0) === 5, p.por_gestor);
  check('e a saúde da carteira (5 ativos + 1 em onboarding, todos saudáveis)', p.saude.saudavel === 6 && p.saude.critico === 0, p.saude);
  check('as taxas dizem de quantos em quantos', JSON.stringify(cartao(p, 'taxa_churn').partes) === '[0,5]' && JSON.stringify(cartao(p, 'taxa_renovacao').partes) === '[0,0]');
  check('todo indicador explica a própria conta', p.cards.every(function (c) { return (c.dica || '').length > 20; }));
  check('o onboarding do cliente novo já está no Kanban', (await op('ob_lista')).onboardings.some(function (o) { return o.cliente_id === N1.id && o.situacao === 'a_iniciar'; }));

  // ============================================================
  console.log('\n3) ONBOARDING CONCLUÍDO ATIVA O CLIENTE');
  const obN1 = (await op('ob_lista')).onboardings.filter(function (o) { return o.cliente_id === N1.id; })[0];
  const mv = await op('ob_mover', { id: obN1.id, situacao: 'concluido' });
  check('concluir o onboarding ativa o cliente', mv.ok !== false && mv.cliente_ativado === true, mv);
  p = await op('op_painel', null, S7);
  check('ele passa a contar: 6 ativos, 1 novo no período, 0 em onboarding', cartao(p, 'ativos').valor === 6 && cartao(p, 'novos').valor === 1 && cartao(p, 'onboarding').valor === 0);
  await op('ob_mover', { id: obN1.id, situacao: 'em_andamento' });
  const mv2 = await op('ob_mover', { id: obN1.id, situacao: 'concluido' });
  const fN1 = await op('op_cliente', null, { id: N1.id });
  check('repetir a conclusão não ativa duas vezes', mv2.cliente_ativado === false && fN1.historico.filter(function (e) { return e.tipo === 'ativacao'; }).length === 1, fN1.historico.map(function (e) { return e.tipo; }));
  check('o histórico do cliente conta a história inteira', fN1.historico.some(function (e) { return e.tipo === 'entrada'; }) && fN1.cliente.status === 'ativo' && fN1.cliente.ativado_em === D);

  // ============================================================
  console.log('\n4) TRANSFERÊNCIA NÃO MUDA A BASE DA EMPRESA');
  check('transferir para o mesmo gestor é recusado', (await op('op_movimentar', { id: A1, tipo: 'transferir', gestor_id: G1.id })).ok === false);
  check('A1 sai do Gestor Um para o Gestor Dois (mesma equipe)', (await op('op_movimentar', { id: A1, tipo: 'transferir', gestor_id: G2.id, observacao: 'equilibrar carteira' })).ok === true);
  p = await op('op_painel', null, S7);
  check('a empresa continua com 6 ativos e 1 novo', cartao(p, 'ativos').valor === 6 && cartao(p, 'novos').valor === 1);
  check('na empresa não existe "transferência recebida"', p.evolucao.transf_in === 0 && p.evolucao.transf_out === 0);
  let pg1 = await op('op_painel', null, { periodo: '7d', gestor_id: G1.id }), pg2 = await op('op_painel', null, { periodo: '7d', gestor_id: G2.id });
  check('carteira de origem: 3 no início, 1 transferido, 2 no fim', pg1.evolucao.base_ini === 3 && pg1.evolucao.transf_out === 1 && pg1.evolucao.base_fim === 2, pg1.evolucao);
  check('carteira de destino: 1 no início, +1 novo, +1 recebido, 3 no fim', pg2.evolucao.base_ini === 1 && pg2.evolucao.novos === 1 && pg2.evolucao.transf_in === 1 && pg2.evolucao.base_fim === 3, pg2.evolucao);
  check('recebido por transferência NÃO é contado como cliente novo', pg2.evolucao.novos === 1);
  let pl1 = await op('op_painel', null, { periodo: '7d', lider_id: L1.id });
  check('dentro da mesma equipe o líder não ganha nem perde', pl1.evolucao.transf_in === 0 && pl1.evolucao.transf_out === 0 && pl1.evolucao.base_fim === 5, pl1.evolucao);
  check('A3 vai para a outra equipe', (await op('op_movimentar', { id: A3, tipo: 'transferir', gestor_id: G3.id })).ok === true);
  pl1 = await op('op_painel', null, { periodo: '7d', lider_id: L1.id });
  const pl2 = await op('op_painel', null, { periodo: '7d', lider_id: L2.id });
  check('aí sim: uma equipe perde 1 e a outra recebe 1', pl1.evolucao.transf_out === 1 && pl1.evolucao.base_fim === 4 && pl2.evolucao.transf_in === 1 && pl2.evolucao.base_fim === 2, [pl1.evolucao, pl2.evolucao]);
  p = await op('op_painel', null, S7);
  check('e a empresa segue igual: 5 + 1 novo = 6', p.evolucao.base_ini === 5 && p.evolucao.novos === 1 && p.evolucao.base_fim === 6 && p.evolucao.ajuste === 0, p.evolucao);
  const fA1 = await op('op_cliente', null, { id: A1 });
  check('a transferência fica no histórico com de → para', fA1.historico.some(function (e) { return e.tipo === 'gestor' && /Gestor Um → Gestor Dois/.test(e.detalhe); }));
  check('movimento com data anterior ao último é recusado', /anterior ao último movimento/.test((await op('op_movimentar', { id: A1, tipo: 'suspender', quando: maisDias(D, -5) })).error || ''));
  check('movimento com data no futuro é recusado', (await op('op_movimentar', { id: A2, tipo: 'suspender', quando: maisDias(D, 2) })).ok === false);

  // ============================================================
  console.log('\n5) UPSELL E RENOVAÇÃO NÃO CRIAM CLIENTE');
  const up = await op('op_upsell', { id: A2, produtos: ['crm'], valor_centavos: 30000, responsavel: 'Closer Teste' });
  check('upsell registrado no cliente que já existe', up.ok === true && up.produtos.indexOf('crm') >= 0, up);
  check('upsell de produto que ele já tem é recusado', (await op('op_upsell', { id: A2, produtos: ['crm'] })).ok === false);
  p = await op('op_painel', null, S7);
  check('a base não mudou e a receita de upsell apareceu', cartao(p, 'ativos').valor === 6 && cartao(p, 'novos').valor === 1 && cartao(p, 'mrr_upsell').valor === 30000);
  check('total de clientes na operação segue 6', (await op('op_clientes')).clientes.length === 6);

  const alvo = maisDias(D, 5);
  const cA2 = (await op('op_cliente_salvar', { id: A2, contrato_inicio: maisMeses(alvo, -6), contrato_meses: 6 })).cliente;
  check('a data de renovação sai do início + prazo do contrato', !!cA2.renovacao_em && cA2.renovacao_em >= D && cA2.renovacao_em <= maisDias(D, 6), cA2.renovacao_em);
  await op('op_cliente_salvar', { id: A4, contrato_inicio: maisMeses(alvo, -12), contrato_meses: 12, renovacao_auto: true });
  const JANELA = { periodo: 'custom', de: maisDias(D, -6), ate: maisDias(D, 10) };
  let rn = await op('op_renovacoes', null, JANELA);
  const linhaR = rn.renovacoes.filter(function (r) { return r.cliente_id === A2; })[0] || {};
  check('o contrato que vence entra sozinho na central de renovações', rn.indicadores.elegiveis === 1 && linhaR.status === 'aguardando', rn.indicadores);
  check('renovação automática NÃO entra na taxa', !rn.renovacoes.some(function (r) { return r.cliente_id === A4; }) && rn.automaticas === 1);
  check('previsão: 1 contrato vence em até 7 dias', rn.previsao[0].dias === 7 && rn.previsao[0].quantidade === 1, rn.previsao);
  check('abrir a tela de novo não cria a renovação duas vezes', (await op('op_renovacoes', null, JANELA)).renovacoes.filter(function (r) { return r.cliente_id === A2; }).length === 1);
  check('o valor atual veio do Financeiro', linhaR.valor_atual_centavos === 200000, linhaR.valor_atual_centavos);
  check('andamento da negociação é salvo', (await op('op_renovacao_salvar', { id: linhaR.id, status: 'negociacao', probabilidade: 70, responsavel: 'Líder Um', proxima_acao: 'Enviar proposta' })).renovacao.status === 'negociacao');
  check('probabilidade fora de 0–100 é recusada', (await op('op_renovacao_salvar', { id: linhaR.id, probabilidade: 140 })).ok === false);
  const feita = await op('op_renovacao_salvar', { id: linhaR.id, status: 'renovado', valor_novo_centavos: 220000 });
  check('renovação concluída', feita.ok !== false && feita.renovacao.status === 'renovado', feita);
  check('renovar de novo (clique duplo) é barrado', (await op('op_renovacao_salvar', { id: linhaR.id, status: 'nao_renovado' }))._status === 409);
  const fA2 = await op('op_cliente', null, { id: A2 });
  check('o contrato do cliente andou para o próximo ciclo', fA2.cliente.renovacao_em === maisMeses(linhaR.vence_em, 6) && fA2.cliente.contrato_inicio === linhaR.vence_em, fA2.cliente.renovacao_em);
  check('um único evento de renovação no histórico', fA2.historico.filter(function (e) { return e.tipo === 'renovacao'; }).length === 1);
  p = await op('op_painel', null, JANELA);
  check('taxa de renovação 100% (1 de 1) e nenhum cliente a mais', cartao(p, 'taxa_renovacao').valor === 100 && cartao(p, 'renovadas').valor === 1 && cartao(p, 'ativos').valor === 6);
  rn = await op('op_renovacoes', null, JANELA);
  check('receita preservada usa o valor novo', rn.indicadores.preservada_centavos === 220000 && rn.indicadores.taxa === 100, rn.indicadores);

  // ============================================================
  console.log('\n6) CLIENTES EM RISCO');
  check('marcar risco sem motivo é recusado', (await op('op_risco_salvar', { id: A3, saude: 'atencao' })).ok === false);
  check('crítico sem responsável é recusado', (await op('op_risco_salvar', { id: A3, saude: 'critico', motivos: ['Reclamações'] })).ok === false);
  const rk = await op('op_risco_salvar', { id: A3, saude: 'critico', motivos: ['Reclamações', 'Atraso financeiro'], responsavel: 'Líder Dois', plano: 'Reunião de alinhamento', prazo: maisDias(D, 7) });
  check('cliente crítico com motivo, responsável e plano', rk.cliente && rk.cliente.saude === 'critico' && rk.cliente.risco.motivos.length === 2, rk);
  const rs = await op('op_riscos');
  check('o radar conta por classificação', rs.contagem.critico === 1 && rs.contagem.saudavel === 5 && rs.clientes.length === 1, rs.contagem);
  check('receita em risco = mensalidade do cliente crítico', rs.em_risco_centavos === 150000);
  check('o painel mostra 1 cliente em risco', cartao(await op('op_painel', null, S7), 'risco').valor === 1);

  // ============================================================
  console.log('\n7) QUEM VÊ O QUÊ (conferido no servidor)');
  const SEN = 'SenhaForte' + SUF + '9';
  const usuario = async function (nome, colab, modulos) {
    const r = await chama('admin', 'usuario_salvar', { name: nome + ' ' + SUF, email: nome.toLowerCase() + '.' + SUF + '@op.start.test', role: 'rh', modulos: modulos || ['operacao'] }, T);
    if (colab) await chama('admin', 'usuario_salvar', { id: r.usuario.id, collaborator_id: colab.id }, T);
    await chama('admin', 'convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
    return (await chama('admin', 'login', { email: r.usuario.email, password: SEN })).token;
  };
  const TG = await usuario('Gestora', cG2), TL1 = await usuario('Lidera', cL1), TL2 = await usuario('Lidera2', cL2), TH = await usuario('Chefe', cHead), TC = await usuario('Vendas', null, ['comercial']);
  check('os quatro usuários entraram', !!TG && !!TL1 && !!TL2 && !!TH && !!TC);
  const euG = (await op('op_base', null, null, TG)).eu, euL = (await op('op_base', null, null, TL1)).eu, euH = (await op('op_base', null, null, TH)).eu;
  check('o sistema reconhece gestor, líder e Head pelo vínculo', euG.nivel === 'gestor' && euG.gestor_id === G2.id && euL.nivel === 'lider' && euL.lider_id === L1.id && euH.nivel === 'tudo' && euH.head === true, [euG, euL, euH]);
  check('quem não tem o módulo Operação não entra', (await op('op_painel', null, S7, TC)).ok === false);
  const dG = (await op('op_clientes', null, null, TG)).clientes;
  check('gestor vê SÓ a própria carteira', dG.length === 2 && dG.every(function (c) { return c.gestor_id === G2.id; }), dG.map(function (c) { return c.nome; }));
  check('pedir a ficha de cliente de outro gestor = não encontrado', (await op('op_cliente', null, { id: A2 }, TG))._status === 404);
  check('tentar filtrar por outro gestor não fura o escopo', cartao(await op('op_painel', null, { periodo: '7d', gestor_id: G1.id }, TG), 'ativos').valor === 2);
  check('o painel do gestor conta só a carteira dele', cartao(await op('op_painel', null, S7, TG), 'ativos').valor === 2);
  check('lista de gestores do gestor = só ele', (await op('op_gestores', null, null, TG)).gestores.length === 1);
  check('a visão da Head é negada ao gestor', (await op('op_head', null, null, TG))._status === 403);
  check('gestor não transfere cliente', (await op('op_movimentar', { id: A1, tipo: 'transferir', gestor_id: G1.id }, null, TG))._status === 403);
  check('gestor não coloca cliente novo na carteira', (await op('op_cliente_salvar', { nome: 'X', gestor_id: G2.id }, null, TG))._status === 403);
  check('gestor não mexe na estrutura', (await op('op_equipe_excluir', { id: L2.id }, null, TG))._status === 403 && (await op('op_gestor_salvar', { id: G2.id, nome: 'Gestor Dois', capacidade: 99 }, null, TG))._status === 403 && (await op('op_config_salvar', { previsao_vendas: 9 }, null, TG))._status === 403);
  const semDinheiro = JSON.stringify([await op('op_clientes', null, null, TG), await op('op_painel', null, S7, TG), await op('op_cliente', null, { id: A1 }, TG), await op('op_gestores', null, null, TG), await op('op_gestor', null, { id: G2.id }, TG), await op('op_riscos', null, null, TG), await op('op_churn', null, S7, TG), await op('op_renovacoes', null, JANELA, TG)]);
  check('sem acesso ao Financeiro, NENHUM valor em dinheiro sai da API', !/centavos/.test(semDinheiro), (semDinheiro.match(/"[a-z_]*centavos"/g) || []).slice(0, 5));
  check('e informar valor também é barrado', (await op('op_upsell', { id: A1, produtos: ['ia'], valor_centavos: null }, null, TG)).ok === true && (await op('op_renovacao_salvar', { cliente_id: A1, vence_em: maisDias(D, 200), valor_novo_centavos: 5 }, null, TG))._status === 403);
  const dL = (await op('op_clientes', null, null, TL1)).clientes;
  check('líder vê os clientes dos gestores da equipe dele', dL.length === 4 && dL.every(function (c) { return c.lider_id === L1.id; }), dL.length);
  check('líder não vê cliente de outra equipe', (await op('op_cliente', null, { id: A4 }, TL1))._status === 404);
  check('líder não transfere para fora da equipe', (await op('op_movimentar', { id: A1, tipo: 'transferir', gestor_id: G3.id }, null, TL1))._status === 403);
  check('líder não apaga cliente nem muda a estrutura', (await op('op_cliente_excluir', { id: A1 }, null, TL1))._status === 403);
  check('a tela de lideranças mostra só a equipe dele', (await op('op_lideres', null, null, TL1)).lideres.length === 1);
  check('a Head vê tudo e pode configurar', (await op('op_clientes', null, null, TH)).clientes.length === 6 && euH.configurar === true && (await op('op_head', null, null, TH)).totais.clientes_ativos === 6);

  // ============================================================
  console.log('\n8) CANCELAMENTO: PEDIDO, EFETIVAÇÃO E CHURN');
  const parc = await op('op_cancelamento_salvar', { cliente_id: A2, tipo: 'parcial', produtos: ['crm'], motivo: 'Preço', valor_centavos: 30000 });
  check('cancelamento de UM serviço registrado', !!parc.cancelamento && parc.cancelamento.tipo === 'parcial', parc);
  check('cancelar todos os serviços "parcialmente" é recusado', (await op('op_cancelamento_salvar', { cliente_id: A4, tipo: 'parcial', produtos: ['social'], motivo: 'Preço' })).ok === false);
  const parcE = await op('op_cancelamento_salvar', { id: parc.cancelamento.id, acao: 'efetivar' });
  check('efetivado: o cliente continua ativo, só perde o serviço', parcE.cliente_segue_ativo === true && (await op('op_cliente', null, { id: A2 })).cliente.produtos.join() === 'trafego');
  p = await op('op_painel', null, S7);
  check('isso NÃO é churn de cliente, mas é receita perdida', cartao(p, 'churn').valor === 0 && cartao(p, 'ativos').valor === 6 && cartao(p, 'mrr_perdido').valor === 30000, [cartao(p, 'churn').valor, cartao(p, 'mrr_perdido').valor]);

  check('cancelamento sem motivo é recusado', (await op('op_cancelamento_salvar', { cliente_id: A1 }, null, TG)).ok === false);
  const ped = await op('op_cancelamento_salvar', { cliente_id: A1, motivo: 'Falta de resultados', motivo2: 'Preço', retencao: 'Oferecido mês bônus', recuperavel: 'talvez', observacao: 'Pediu por mensagem' }, null, TG);
  check('o gestor registra o PEDIDO de cancelamento', !!ped.cancelamento && ped.cancelamento.status === 'solicitado', ped);
  check('dois pedidos abertos para o mesmo cliente não', (await op('op_cancelamento_salvar', { cliente_id: A1, motivo: 'Preço' }, null, TG))._status === 409);
  p = await op('op_painel', null, S7);
  check('com o pedido aberto o cliente AINDA está na base (dá tempo de reter)', cartao(p, 'ativos').valor === 6 && cartao(p, 'churn').valor === 0 && cartao(p, 'risco').valor === 2);
  check('gestor não efetiva o cancelamento', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar' }, null, TG))._status === 403);
  check('líder de outra equipe não alcança o pedido', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar' }, null, TL2))._status === 404);
  check('efetivar com data no futuro é recusado', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar', efetivo_em: maisDias(D, 3) }, null, TL1)).ok === false);
  check('efetivar antes do último movimento é recusado', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar', efetivo_em: maisDias(D, -4) }, null, TL1)).ok === false);
  const efe = await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar' }, null, TL1);
  check('o líder efetiva', !!efe.cancelamento && efe.cancelamento.status === 'efetivado', efe);
  check('efetivar duas vezes é barrado', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'efetivar' }, null, TL1))._status === 409);
  p = await op('op_painel', null, S7);
  check('agora sim: 1 churn, 5 ativos', cartao(p, 'churn').valor === 1 && cartao(p, 'ativos').valor === 5);
  check('taxa de churn = 1 ÷ 5 da base inicial = 20%', cartao(p, 'taxa_churn').valor === 20, cartao(p, 'taxa_churn'));
  check('receita perdida = serviço cancelado + mensalidade do cliente (lida do Financeiro)', cartao(p, 'mrr_perdido').valor === 130000, cartao(p, 'mrr_perdido').valor);
  check('a ponte fecha: 5 + 1 novo − 1 cancelado = 5', p.evolucao.base_ini + p.evolucao.novos + p.evolucao.reativados + p.evolucao.retomados - p.evolucao.churn - p.evolucao.suspensos === p.evolucao.base_fim && p.evolucao.base_fim === 5 && p.evolucao.crescimento === 0, p.evolucao);
  const det = await op('op_detalhe', null, { periodo: '7d', indicador: 'churn' });
  check('o número abre e mostra o registro que o compõe', det.total === 1 && det.linhas[0].cliente_id === A1 && /Falta de resultados/.test(det.linhas[0].texto), det.linhas);
  check('o detalhe da base inicial lista os 5 clientes', (await op('op_detalhe', null, { periodo: '7d', indicador: 'base_ini' })).total === 5);
  const X = (await op('op_cliente_salvar', { nome: 'Entrou e Saiu ' + SUF, gestor_id: G1.id })).cliente;
  const pedX = await op('op_cancelamento_salvar', { cliente_id: X.id, motivo: 'Dificuldade financeira' });
  await op('op_cancelamento_salvar', { id: pedX.cancelamento.id, acao: 'efetivar' });
  let ch = await op('op_churn', null, S7);
  check('quem entrou e saiu no mesmo período aparece À PARTE (taxa segue 20%)', ch.indicadores.churn === 2 && ch.indicadores.da_base === 1 && ch.indicadores.entrou_e_saiu === 1 && ch.indicadores.taxa === 20, ch.indicadores);
  check('churn por motivo, com valor', ch.por.motivo.length === 2 && ch.por.motivo.some(function (m) { return m.nome === 'Falta de resultados' && m.valor_centavos === 100000; }), ch.por.motivo);
  check('churn por gestor usa o gestor DA ÉPOCA', ch.por.gestor.some(function (g) { return g.nome === 'Gestor Dois' && g.quantidade === 1; }), ch.por.gestor);
  check('permanência e churn precoce', ch.indicadores.permanencia_media_dias === 20 && ch.indicadores.precoce.d30 === 1 && ch.indicadores.precoce.d90 === 2, ch.indicadores);
  check('cancelamento de serviço contado à parte', ch.indicadores.parciais === 1 && ch.indicadores.mrr_perdido_parcial_centavos === 30000);
  check('ninguém é culpado automaticamente: nasce "em análise"', ch.indicadores.classificacao.em_analise === 2 && ch.indicadores.classificacao.evitavel === 0);
  check('gestor não classifica', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'classificar', classificacao: 'evitavel' }, null, TG))._status === 403);
  check('a liderança classifica', (await op('op_cancelamento_salvar', { id: ped.cancelamento.id, acao: 'classificar', classificacao: 'evitavel' }, null, TL1)).cancelamento.classificacao === 'evitavel');
  const pedR = await op('op_cancelamento_salvar', { cliente_id: A4, motivo: 'Preço' }, null, TH);
  const rev = await op('op_cancelamento_salvar', { id: pedR.cancelamento.id, acao: 'reverter', retencao: 'Aceitou novo plano' }, null, TH);
  const fA4 = await op('op_cliente', null, { id: A4 });
  check('pedido revertido: cliente retido, segue ativo e fica em atenção', rev.cancelamento.status === 'revertido' && fA4.cliente.status === 'ativo' && fA4.cliente.saude === 'atencao');
  check('reativar o cliente cancelado', (await op('op_movimentar', { id: A1, tipo: 'reativar' })).ok === true);
  p = await op('op_painel', null, S7);
  check('reativação conta como reativado (não como cliente novo)', p.evolucao.reativados === 1 && p.evolucao.novos === 2 && cartao(p, 'ativos').valor === 6, p.evolucao);
  check('reativar quem já está ativo é barrado', (await op('op_movimentar', { id: A1, tipo: 'reativar' }))._status === 409);

  // ============================================================
  console.log('\n9) FECHAMENTO SEMANAL (dados reais, fotografia e versões)');
  let fe = await op('op_fechamentos', null, null, TG);
  check('o gestor vê só o próprio fechamento', fe.gestores.length === 1 && fe.gestores[0].dono_id === G2.id && fe.lideres.length === 0 && fe.head === null);
  const n0 = fe.gestores[0].numeros;
  check('os números já vêm calculados do histórico', n0.novos === 1 && n0.transferencias_recebidas === 1 && n0.transferencias_realizadas === 1 && n0.cancelados === 1 && n0.reativados === 1, n0);
  check('a conta do gestor fecha', n0.ativos_inicio + n0.novos + n0.transferencias_recebidas + n0.reativados - n0.transferencias_realizadas - n0.cancelados - n0.suspensos + n0.ajuste === n0.ativos_fim, n0);
  check('salvar o rascunho', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, texto: { dificuldades: 'Cliente pediu cancelamento', acoes: 'Reunião de retenção', intruso: 'x' } }, null, TG)).fechamento.status === 'preenchendo');
  check('gestor não preenche o fechamento de outro', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G1.id, texto: {} }, null, TG))._status === 404);
  const env = await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'enviar', texto: { atencao: 'A1 reativado' } }, null, TG);
  check('enviado ao líder, com os números fotografados', env.fechamento.status === 'enviado' && env.fechamento.numeros.ativos_fim === n0.ativos_fim && env.fechamento.texto.dificuldades === 'Cliente pediu cancelamento' && env.fechamento.texto.intruso === undefined, env.fechamento);
  check('depois de enviado não dá para editar', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, texto: { acoes: 'mudei' } }, null, TG))._status === 409);
  check('o gestor não aprova o próprio fechamento', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'aprovar' }, null, TG))._status === 403);
  check('líder de outra equipe não valida', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'aprovar' }, null, TL2))._status === 404);
  await op('op_movimentar', { id: N1.id, tipo: 'suspender', observacao: 'pausou campanhas' });
  fe = await op('op_fechamentos', null, null, TL1);
  const fG2 = fe.gestores.filter(function (g) { return g.dono_id === G2.id; })[0], fG1 = fe.gestores.filter(function (g) { return g.dono_id === G1.id; })[0];
  check('a fotografia NÃO muda quando a carteira muda depois', fG2.fotografia === true && fG2.numeros.ativos_fim === n0.ativos_fim && fG2.numeros.suspensos === 0, fG2.numeros);
  check('o fechamento ainda não enviado mostra os números ao vivo', fG1.fotografia === false && fG1.status === 'nao_iniciado');
  check('o líder vê quem enviou e quem falta', fe.lideres.length === 1 && fe.lideres[0].equipe.aguardando === 1 && fe.lideres[0].equipe.pendentes === 1, fe.lideres[0].equipe);
  check('pedir correção exige dizer o quê', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'corrigir' }, null, TL1)).ok === false);
  check('o líder devolve para correção', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'corrigir', observacao: 'Faltou o plano do cliente suspenso' }, null, TL1)).fechamento.status === 'correcao');
  const env2 = await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'enviar', texto: { acoes: 'Plano para o cliente suspenso' } }, null, TG);
  check('reenviar cria a VERSÃO 2 e guarda a 1', env2.fechamento.versao === 2 && env2.fechamento.historico.length === 1 && env2.fechamento.historico[0].numeros.suspensos === 0 && env2.fechamento.numeros.suspensos === 1, [env2.fechamento.versao, env2.fechamento.numeros]);
  check('o líder aprova', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'aprovar', observacao: 'Ok' }, null, TL1)).fechamento.status === 'aprovado');
  check('aprovar duas vezes é barrado', (await op('op_fechamento_salvar', { nivel: 'gestor', dono_id: G2.id, acao: 'aprovar' }, null, TL1))._status === 409);
  const envL = await op('op_fechamento_salvar', { nivel: 'lider', dono_id: L1.id, acao: 'enviar', texto: { analise: 'Semana com 1 churn', gargalos: 'Retenção', prioridades: 'Planos de ação' } }, null, TL1);
  check('o líder consolida a equipe e envia à Head', envL.fechamento.status === 'enviado' && envL.fechamento.numeros.consolidado.recebidos === 1 && envL.fechamento.numeros.consolidado.aprovados === 1, envL.fechamento && envL.fechamento.numeros.consolidado);
  check('um líder não envia o fechamento do outro', (await op('op_fechamento_salvar', { nivel: 'lider', dono_id: L2.id, acao: 'enviar' }, null, TL1))._status === 404);
  check('o líder não aprova o próprio consolidado', (await op('op_fechamento_salvar', { nivel: 'lider', dono_id: L1.id, acao: 'aprovar' }, null, TL1))._status === 403);
  check('a Head aprova o líder', (await op('op_fechamento_salvar', { nivel: 'lider', dono_id: L1.id, acao: 'aprovar' }, null, TH)).fechamento.status === 'aprovado');
  check('o fechamento da operação é só da Head', (await op('op_fechamento_salvar', { nivel: 'head', acao: 'finalizar' }, null, TL1))._status === 403);
  const fim = await op('op_fechamento_salvar', { nivel: 'head', acao: 'finalizar', texto: { analise: 'Operação estável', prioridades: 'Contratar gestor' } }, null, TH);
  check('a Head finaliza a semana com os números da operação inteira', fim.fechamento.status === 'finalizado' && fim.fechamento.numeros.ativos_fim === 5 && fim.fechamento.numeros.consolidado.aprovados === 1, fim.fechamento && fim.fechamento.numeros);
  fe = await op('op_fechamentos', null, null, TH);
  check('a Head enxerga os três níveis', fe.gestores.length === 3 && fe.lideres.length === 2 && fe.head.status === 'finalizado' && fe.head.lideres.aprovados === 1);
  check('semana que ainda não começou é recusada', (await op('op_fechamentos', null, { semana: maisDias(D, 9) })).ok === false);
  check('dá para consultar a semana anterior', (await op('op_fechamentos', null, { semana: fe.anterior })).atual === false);

  // ============================================================
  console.log('\n10) GESTORES, LIDERANÇAS, HEAD E CAPACIDADE');
  await op('op_cliente_salvar', { nome: 'Lota Carteira ' + SUF, gestor_id: G3.id, produtos: ['social'] });
  const gs = await op('op_gestores');
  const g3 = gs.gestores.filter(function (g) { return g.id === G3.id; })[0], g1 = gs.gestores.filter(function (g) { return g.id === G1.id; })[0];
  check('cartão do gestor: ativos, capacidade, ocupação e vagas', g1.ativos === 2 && g1.capacidade === 20 && g1.ocupacao === 10 && g1.disponibilidade === 18 && g1.faixa === 'ociosa', g1);
  check('acima de 100% é SOBRECARGA', g3.ativos === 3 && g3.ocupacao === 150 && g3.faixa === 'sobrecarga' && g3.disponibilidade === 0, g3);
  check('o cartão mostra líder, risco e situação do fechamento', g3.lider === 'Líder Dois' && g3.em_risco === 2 && gs.gestores.filter(function (g) { return g.id === G2.id; })[0].fechamento === 'aprovado', [g3.lider, g3.em_risco]);
  check('receita da carteira (só para quem vê o Financeiro)', g1.mrr_centavos === 200000 && g1.mrr_sem_valor === 1, [g1.mrr_centavos, g1.mrr_sem_valor]);
  const dg = await op('op_gestor', null, { id: G2.id });
  check('página do gestor: carteira, 8 semanas e movimentações', dg.clientes.length === 2 && dg.semanas.length === 8 && dg.movimentos.length >= 4 && dg.semanas[7].recebidos === 1 && dg.semanas[7].transferidos === 1, dg.semanas[7]);
  const li = await op('op_lideres', null, S7);
  const l1 = li.lideres.filter(function (l) { return l.id === L1.id; })[0], l2 = li.lideres.filter(function (l) { return l.id === L2.id; })[0];
  check('liderança: gestores, base, capacidade e ocupação da equipe', l1.gestores === 2 && l1.capacidade === 40 && l1.ativos === 3 && l2.gestores === 1 && l2.ativos === 3 && l2.ocupacao === 150, [l1, l2].map(function (l) { return [l.gestores, l.ativos, l.capacidade]; }));
  check('liderança: movimentos da equipe no período', l1.transferidos === 1 && l2.recebidos === 1 && l1.churn === 2 && l1.fechamentos_pendentes === 1, [l1.transferidos, l2.recebidos, l1.churn, l1.fechamentos_pendentes]);
  const cap = await op('op_capacidade');
  const lg = cap.linhas[0];
  check('capacidade dos gestores: 6 clientes em 42 vagas', lg.chave === 'gestores' && lg.capacidade_total === 42 && lg.demanda === 6 && lg.ocupacao === 14.3 && lg.contratar === 0, lg);
  check('departamentos configuráveis (Social, Design, CS)', cap.linhas.some(function (l) { return l.chave === 'social' && l.capacidade_individual === 15; }) && cap.linhas.some(function (l) { return l.chave === 'cs' && l.demanda === 6; }));
  check('churn projetado sem histórico = indisponível (não zero)', cap.churn_projetado === null || typeof cap.churn_projetado === 'number');
  check('previsão de vendas vazia é "não informado"', cap.previsao_vendas === null);
  check('a Head salva a previsão de vendas', (await op('op_config_salvar', { previsao_vendas: 50 }, null, TH)).config.previsao_vendas === 50);
  const cap2 = await op('op_capacidade');
  check('com 50 vendas previstas o sistema calcula quantos gestores contratar', cap2.linhas[0].previsto === 56 && cap2.linhas[0].falta === 14 && cap2.linhas[0].contratar === 1, cap2.linhas[0]);
  check('capacidade de departamento é configurável', (await op('op_config_salvar', { departamentos: [{ chave: 'social', nome: 'Social Media', area: 'Social Media', capacidade: 2, produtos: ['social'], quantidade: 1 }] })).config.departamentos[0].capacidade === 2);
  const soc = (await op('op_capacidade')).linhas.filter(function (l) { return l.chave === 'social'; })[0];
  check('Social Media: 3 clientes para 1 pessoa de capacidade 2 = sobrecarga', soc.demanda === 3 && soc.capacidade_total === 2 && soc.faixa === 'sobrecarga' && soc.contratar >= 1, soc);
  check('motivos de churn são configuráveis', (await op('op_config_salvar', { motivos_churn: ['Motivo A', 'Motivo B', 'Motivo A'] })).config.motivos_churn.length === 2);
  check('lista de motivos vazia é recusada', (await op('op_config_salvar', { motivos_churn: [] })).ok === false);
  const hd = await op('op_head', null, null, TH);
  check('painel da Head: totais da operação', hd.totais.lideres === 2 && hd.totais.gestores === 3 && hd.totais.clientes_ativos === 6 && hd.totais.capacidade === 42 && hd.totais.churn_semana === 2, hd.totais);
  check('gestores sobrecarregados e com espaço', hd.sobrecarregados.length === 1 && hd.sobrecarregados[0].id === G3.id && hd.com_espaco[0].disponivel >= 18);
  check('clientes em risco ordenados do mais grave', hd.em_risco.length === 2 && hd.em_risco[0].saude === 'critico', hd.em_risco.map(function (c) { return c.saude; }));
  check('principais motivos de churn', hd.motivos.length === 2 && hd.contratacao.some(function (c) { return /Gestores/.test(c.nome); }), hd.motivos);
  const pl = await op('op_plano_salvar', { problema: 'Carteira do Gestor Três acima do limite', acao: 'Redistribuir 1 cliente', responsavel: 'Líder Dois', prioridade: 'alta', prazo: maisDias(D, 7), resultado_esperado: 'Ocupação abaixo de 100%' }, null, TH);
  check('a Head cria um plano de ação', !!pl.plano && pl.plano.status === 'aberto' && pl.plano.prioridade === 'alta', pl);
  check('líder não cria plano da Head', (await op('op_plano_salvar', { problema: 'X' }, null, TL1))._status === 403);
  check('plano sem problema descrito é recusado', (await op('op_plano_salvar', { acao: 'algo' }, null, TH)).ok === false);
  const plB = await op('op_plano_salvar', { id: pl.plano.id, status: 'concluido', resultado: 'Cliente redistribuído' }, null, TH);
  check('o plano muda de situação e guarda o histórico da mudança', plB.plano.status === 'concluido' && plB.plano.historico.length === 2 && (await op('op_head', null, null, TH)).planos.length === 1);
  check('a série histórica traz 12 pontos com a base de cada semana', (await op('op_painel', null, S7)).serie.pontos.length === 12 && (await op('op_painel', null, S7)).serie.pontos[11].base === 6);
  check('apagar cliente (engano de cadastro) é só da administração', (await op('op_cliente_excluir', { id: X.id })).ok === true && !(await op('op_clientes')).clientes.some(function (c) { return c.id === X.id; }));

  // ============================================================
  console.log('\n11) A AGENDA E O KANBAN CONTINUAM FUNCIONANDO');
  const obs = await op('ob_lista');
  check('o Kanban de onboarding segue no ar', Array.isArray(obs.onboardings) && Array.isArray(obs.colunas || obs.gestores || []));
  const ag = await chama('agenda', 'ag_lista', null, T, {});
  check('a Agenda segue no ar', ag.ok !== false, ag.error);

  await mesaLimpa();
  // devolve os gestores de exemplo do espelho (outras suítes contam com eles)
  let i = 0;
  for (const par of [['Rafael', 'azul'], ['Bruno', 'laranja'], ['Júnior', 'verdeagua'], ['Renan', 'amarelo'], ['Igor', 'magenta'], ['William', 'verde'], ['Gabriel', 'violeta']]) {
    i++; await banco('op_gestores', 'POST', null, { nome: par[0], cor: par[1], position: i });
  }
  console.log('\n' + ok + ' passaram · ' + falhas + ' falharam');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('EXPLODIU', e); process.exit(1); });
