'use strict';
/* ============================================================
   OPERAÇÃO (Start Intelligence) — os INDICADORES

   Performance Operacional, Gestores de tráfego, Lideranças, Head de
   Operações e Capacidade. Nenhum número aqui é digitado: todos saem
   do histórico (op_eventos), das renovações, dos cancelamentos e das
   cobranças do Financeiro. Cada indicador pode ser aberto para ver os
   registros que o compõem (ação op_detalhe).

   Regras que valem em todo lugar:
   · base ativa = clientes ÚNICOS com situação "ativo" na data;
   · transferência entre gestores não muda a base da empresa;
   · renovação e upsell não criam cliente;
   · churn % = quem estava na base no início e cancelou ÷ base inicial
     (quem entrou e saiu no mesmo período aparece à parte);
   · sem dado não é zero: vem como indisponível.
   ============================================================ */
const db = require('./db');
const B = require('./op-base');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const br = function (dia) { return dia ? dia.slice(8, 10) + '/' + dia.slice(5, 7) : ''; };
const pct = function (parte, todo) { return todo > 0 ? Math.round(parte / todo * 1000) / 10 : null; };
const fimDoMes = function (dia) { return B.maisDias(B.maisMeses(dia.slice(0, 8) + '01', 1), -1); };

/* ---------------- o período pedido (e o anterior, para comparar) ---------------- */
function periodo(params) {
  const hoje = B.hojeSP(), tipo = String((params && params.periodo) || 'semana');
  let de, ate, rot, ant;
  if (tipo === 'hoje') { de = ate = hoje; rot = 'Hoje'; }
  else if (tipo === 'semana_ant') { de = B.maisDias(B.segundaDe(hoje), -7); ate = B.maisDias(de, 6); rot = 'Semana anterior'; }
  else if (tipo === '7d') { ate = hoje; de = B.maisDias(hoje, -6); rot = 'Últimos 7 dias'; }
  else if (tipo === '30d') { ate = hoje; de = B.maisDias(hoje, -29); rot = 'Últimos 30 dias'; }
  else if (tipo === 'mes') { de = hoje.slice(0, 8) + '01'; ate = fimDoMes(de); rot = 'Mês atual'; ant = { de: B.maisMeses(de, -1) }; ant.ate = fimDoMes(ant.de); }
  else if (tipo === 'mes_ant') { de = B.maisMeses(hoje.slice(0, 8) + '01', -1); ate = fimDoMes(de); rot = 'Mês anterior'; ant = { de: B.maisMeses(de, -1) }; ant.ate = fimDoMes(ant.de); }
  else if (tipo === 'trimestre') { const m = Number(hoje.slice(5, 7)), ini = Math.floor((m - 1) / 3) * 3 + 1; de = hoje.slice(0, 5) + String(ini).padStart(2, '0') + '-01'; ate = fimDoMes(B.maisMeses(de, 2)); rot = 'Trimestre'; ant = { de: B.maisMeses(de, -3) }; ant.ate = fimDoMes(B.maisMeses(ant.de, 2)); }
  else if (tipo === 'ano') { de = hoje.slice(0, 4) + '-01-01'; ate = hoje.slice(0, 4) + '-12-31'; rot = 'Ano'; ant = { de: (Number(hoje.slice(0, 4)) - 1) + '-01-01', ate: (Number(hoje.slice(0, 4)) - 1) + '-12-31' }; }
  else if (tipo === 'custom' && B.eData(params.de) && B.eData(params.ate) && params.de <= params.ate) { de = params.de; ate = params.ate; rot = br(de) + ' a ' + br(ate); }
  else { de = B.segundaDe(hoje); ate = B.maisDias(de, 6); rot = 'Esta semana'; }
  if (!ant) { const n = B.diasEntre(de, ate) + 1; ant = { de: B.maisDias(de, -n), ate: B.maisDias(de, -1) }; }
  // o futuro ainda não aconteceu: as contas param em hoje
  return { tipo: tipo, de: de, ate: ate, ate_conta: ate > hoje ? hoje : ate, rotulo: rot, ant: ant, em_curso: ate >= hoje };
}

/* ---------------- os filtros (e o que esta pessoa pode ver) ---------------- */
function filtra(ctx, eu, params) {
  params = params || {};
  const igual = function (a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); };
  let liderId = eu.nivel === 'lider' ? eu.lider_id : null, gestorId = eu.nivel === 'gestor' ? eu.gestor_id : null;
  if (params.gestor_id && eu.gestores[params.gestor_id]) gestorId = params.gestor_id;
  if (params.lider_id && eu.nivel === 'tudo' && ctx.ePor[params.lider_id]) liderId = params.lider_id;
  const escopo = gestorId ? function (g) { return g === gestorId; } : (liderId ? function (g, ts) { return !!g && B.liderEm(ctx, g, ts) === liderId; } : B.TODOS);
  const clientes = ctx.clientes.filter(function (c) {
    if (params.produto && (c.produtos || []).indexOf(params.produto) < 0) return false;
    if (params.nicho && !igual(c.nicho || c.categoria, params.nicho)) return false;
    if (params.closer && !igual(c.closer, params.closer)) return false;
    if (params.sdr && !igual(c.sdr, params.sdr)) return false;
    return true;
  });
  const gestores = ctx.gestores.filter(function (g) { return g.ativo !== false && eu.gestores[g.id] && (!gestorId || g.id === gestorId) && (!liderId || g.lider_id === liderId); });
  return { clientes: clientes, escopo: escopo, gestores: gestores, gestor_id: gestorId, lider_id: liderId, agora: function (c) { return escopo(c.gestor_id, B.agora()); } };
}
const noStatus = function (c, st) { return (c.status === 'flopado' ? 'cancelado' : c.status) === st; };

/* ---------------- renovações de um período ---------------- */
const REN_ABERTAS = ['aguardando', 'contatado', 'negociacao', 'proposta', 'assinatura', 'pagamento'];
function renovacoesEm(renovs, f, ctx, de, ate) {
  const ids = {}; f.clientes.forEach(function (c) { ids[c.id] = true; });
  const l = renovs.filter(function (r) { return ids[r.cliente_id] && r.vence_em >= de && r.vence_em <= ate && f.escopo(r.gestor_id || (ctx.cPor[r.cliente_id] || {}).gestor_id, r.vence_em + 'T12:00:00Z'); });
  return { elegiveis: l, renovadas: l.filter(function (r) { return r.status === 'renovado'; }), nao: l.filter(function (r) { return r.status === 'nao_renovado'; }),
    negociando: l.filter(function (r) { return ['contatado', 'negociacao', 'proposta', 'assinatura', 'pagamento'].indexOf(r.status) >= 0; }), aguardando: l.filter(function (r) { return r.status === 'aguardando'; }) };
}
function eventosDoTipo(ctx, f, tipo, de, ate) {
  const l = [];
  f.clientes.forEach(function (c) {
    (ctx.evPor[c.id] || []).forEach(function (e) { const d = B.diaSP(e.quando); if (e.tipo === tipo && d >= de && d <= ate && f.escopo(e.gestor_id || c.gestor_id, e.quando)) l.push({ cliente: c, ev: e, dia: d }); });
  });
  return l;
}

/* ---------------- o cálculo central de um período ---------------- */
// ate = até onde os MOVIMENTOS já aconteceram (no máximo hoje); ateRen = o fim do período inteiro:
// um contrato que vence no fim do mês já é "elegível do mês" mesmo antes de a data chegar.
async function calcula(ctx, eu, f, de, ate, comDinheiro, renovs, ateRen) {
  const m = B.movimentos(ctx, f.clientes, de, ate, f.escopo);
  const r = renovacoesEm(renovs, f, ctx, de, ateRen || ate);
  const churnBase = m.churn.filter(function (x) { return x.da_base; }), churnNovo = m.churn.filter(function (x) { return !x.da_base; });
  const ups = eventosDoTipo(ctx, f, 'upsell', de, ate), red = eventosDoTipo(ctx, f, 'reducao', de, ate);
  const c = { m: m, r: r, churnBase: churnBase, churnNovo: churnNovo, ups: ups, red: red,
    crescimento: m.base_fim.length - m.base_ini.length, taxa_churn: pct(churnBase.length, m.base_ini.length), taxa_renovacao: pct(r.renovadas.length, r.elegiveis.length) };
  if (comDinheiro) {
    const soma = function (l) { return l.reduce(function (s, x) { return s + (Number(x.ev.valor_centavos) || 0); }, 0); };
    c.mrr_perdido = soma(m.churn) + soma(red); c.mrr_upsell = soma(ups);
    c.sem_valor_churn = m.churn.filter(function (x) { return x.ev.valor_centavos == null; }).length;
  }
  return c;
}

/* ---------------- PERFORMANCE OPERACIONAL ---------------- */
async function painel(params, eu, ctx) {
  const p = periodo(params), f = filtra(ctx, eu, params);
  const renovs = await B.tudo('op_renovacoes', { order: 'vence_em.asc' });
  const a = await calcula(ctx, eu, f, p.de, p.ate_conta, eu.financeiro, renovs, p.ate);
  const b = await calcula(ctx, eu, f, p.ant.de, p.ant.ate, eu.financeiro, renovs);
  const ativosHoje = f.clientes.filter(function (c) { return noStatus(c, 'ativo') && f.agora(c); });
  const onbHoje = f.clientes.filter(function (c) { return noStatus(c, 'onboarding') && f.agora(c); });
  const risco = f.clientes.filter(function (c) { return !noStatus(c, 'cancelado') && (c.saude || 'saudavel') !== 'saudavel' && f.agora(c); });
  const capacidade = f.gestores.reduce(function (s, g) { return s + (Number(g.capacidade) || 0); }, 0);
  const semGestor = f.gestor_id || f.lider_id ? [] : ativosHoje.filter(function (c) { return !c.gestor_id; });
  const dica = {
    ativos: 'Clientes únicos com situação "ativo" hoje. Quem está em onboarding, suspenso ou cancelado não entra.',
    base_ini: 'Clientes ativos no fim do dia anterior ao início do período, remontados pelo histórico.',
    novos: 'Clientes que passaram a contar na base ativa no período (ativação). Transferência, renovação e upsell não entram aqui.',
    onboarding: 'Clientes vendidos que ainda estão em implantação. Não contam na base ativa.',
    renovadas: 'Renovações de contrato concluídas entre as que venciam no período. Pagar a mensalidade não é renovar.',
    elegiveis: 'Contratos com vencimento dentro do período (renovação automática não entra).',
    taxa_renovacao: 'Renovadas ÷ elegíveis do período. Sem contrato elegível, não se aplica.',
    churn: 'Clientes que saíram da base ativa por cancelamento efetivado no período.',
    taxa_churn: 'Clientes que estavam na base no início do período e cancelaram ÷ base inicial × 100. Quem entrou e cancelou no mesmo período é mostrado à parte.',
    crescimento: 'Base final − base inicial = ativados + reativados + retomados − cancelados − suspensos.',
    risco: 'Clientes que hoje estão em atenção, críticos ou com cancelamento solicitado.',
    ocupacao: 'Clientes ativos ÷ soma da capacidade configurada dos gestores.',
    vagas: 'Capacidade configurada − clientes ativos, somando só os gestores com espaço.',
    mrr: 'Soma da mensalidade mais recente lançada no Financeiro para os clientes ativos. Setup e serviços pontuais não entram.',
    mrr_perdido: 'Mensalidade dos clientes que cancelaram (total ou parte dos serviços) no período, registrada no momento do cancelamento.',
    mrr_upsell: 'Mensalidade adicionada por upsells registrados no período.'
  };
  const cards = [], card = function (chave, nome, valor, anterior, formato, bom, extra) { cards.push(Object.assign({ chave: chave, nome: nome, valor: valor, anterior: anterior, formato: formato || 'n', bom: bom || null, dica: dica[chave] || '' }, extra || {})); };
  card('ativos', 'Clientes ativos', ativosHoje.length, b.m.base_fim.length, 'n', 'sobe');
  card('base_ini', 'Ativos no início do período', a.m.base_ini.length, b.m.base_ini.length, 'n', 'sobe');
  card('novos', 'Novos clientes ativados', a.m.novos.length, b.m.novos.length, 'n', 'sobe');
  card('onboarding', 'Em onboarding', onbHoje.length, b.m.onboarding_fim.length, 'n', null);
  card('renovadas', 'Renovações realizadas', a.r.renovadas.length, b.r.renovadas.length, 'n', 'sobe');
  card('elegiveis', 'Elegíveis para renovação', a.r.elegiveis.length, b.r.elegiveis.length, 'n', null);
  card('taxa_renovacao', 'Taxa de renovação', a.taxa_renovacao, b.taxa_renovacao, 'pct', 'sobe', a.taxa_renovacao === null ? { indisponivel: 'Nenhum contrato elegível no período' } : { meta: ctx.cfg.metas.renovacao });
  card('churn', 'Churn (clientes)', a.m.churn.length, b.m.churn.length, 'n', 'desce');
  card('taxa_churn', 'Taxa de churn', a.taxa_churn, b.taxa_churn, 'pct', 'desce', a.taxa_churn === null ? { indisponivel: 'Sem clientes na base inicial' } : { meta: ctx.cfg.metas.churn, nota: a.churnNovo.length ? a.churnNovo.length + ' entrou e cancelou no mesmo período (fora da taxa)' : '' });
  card('crescimento', 'Crescimento líquido', a.crescimento, b.crescimento, 'saldo', 'sobe');
  card('risco', 'Clientes em risco', risco.length, null, 'n', 'desce');
  card('ocupacao', 'Capacidade operacional', capacidade ? pct(ativosHoje.length - semGestor.length, capacidade) : null, null, 'pct', null, capacidade ? { nota: (ativosHoje.length - semGestor.length) + ' de ' + capacidade + ' clientes' } : { indisponivel: 'Nenhum gestor com capacidade configurada' });
  card('vagas', 'Vagas nas carteiras', capacidade ? f.gestores.reduce(function (s, g) { return s + Math.max(0, (Number(g.capacidade) || 0) - ativosHoje.filter(function (c) { return c.gestor_id === g.id; }).length); }, 0) : null, null, 'n', null, capacidade ? {} : { indisponivel: 'Nenhum gestor com capacidade configurada' });
  if (eu.financeiro) {
    const mens = await B.mensalidades(), mrr = B.somaMrr(ativosHoje, mens);
    const mesAnt = await B.mensalidadesDoMes(p.ant.ate), mrrAnt = B.somaMrr(b.m.base_fim, mesAnt);
    card('mrr', 'Receita recorrente mensal', mrr.centavos, mrrAnt.centavos, 'brl', 'sobe', { nota: mrr.sem_valor ? mrr.sem_valor + ' cliente' + (mrr.sem_valor === 1 ? '' : 's') + ' sem cobrança recente no Financeiro (fora da soma)' : '' });
    card('mrr_perdido', 'Receita recorrente perdida', a.mrr_perdido, b.mrr_perdido, 'brl', 'desce', { nota: a.sem_valor_churn ? a.sem_valor_churn + ' cancelamento' + (a.sem_valor_churn === 1 ? '' : 's') + ' sem valor registrado' : '' });
    card('mrr_upsell', 'Receita adicionada por upsell', a.mrr_upsell, b.mrr_upsell, 'brl', 'sobe');
  }
  // de quantos em quantos saiu cada taxa (para o destaque mostrar "1 de 14")
  cards.forEach(function (c) {
    if (c.chave === 'taxa_renovacao') c.partes = [a.r.renovadas.length, a.r.elegiveis.length];
    if (c.chave === 'taxa_churn') c.partes = [a.churnBase.length, a.m.base_ini.length];
  });
  // para os gráficos de barras: a carteira de cada gestor e a saúde da base, hoje
  const porGestor = f.gestores.map(function (g) {
    const n = ativosHoje.filter(function (c) { return c.gestor_id === g.id; }).length, o = g.capacidade ? pct(n, g.capacidade) : null, fx = faixaDeOcupacao(ctx, o);
    return { id: g.id, nome: g.nome, cor: g.cor, ativos: n, onboarding: onbHoje.filter(function (c) { return c.gestor_id === g.id; }).length, capacidade: g.capacidade, ocupacao: o, faixa: fx[0], faixa_nome: fx[1] };
  }).sort(function (x, y) { return y.ativos - x.ativos || x.nome.localeCompare(y.nome, 'pt-BR'); });
  // A CAPACIDADE DA CARTEIRA, em destaque no topo: quantos clientes cabem (soma da capacidade dos gestores
  // ativos), quantas vagas estão ocupadas e QUANTOS AINDA CABEM. "Cabem" soma só os gestores com espaço:
  // a vaga livre de um não compensa a sobrecarga de outro. Onboarding não ocupa vaga ainda (vai ocupar ao ativar).
  const ocupadas = porGestor.reduce(function (s, g) { return s + g.ativos; }, 0), acima = porGestor.filter(function (g) { return g.ativos > (Number(g.capacidade) || 0); });
  const ocupTotal = capacidade ? pct(ocupadas, capacidade) : null, fxTotal = faixaDeOcupacao(ctx, ocupTotal);
  const carteira = !f.gestores.length ? null : {
    total: capacidade, ocupadas: ocupadas, ocupacao: ocupTotal, faixa: fxTotal[0], faixa_nome: fxTotal[1],
    livres: porGestor.reduce(function (s, g) { return s + Math.max(0, (Number(g.capacidade) || 0) - g.ativos); }, 0),
    onboarding: porGestor.reduce(function (s, g) { return s + g.onboarding; }, 0),
    gestores: porGestor.length, com_espaco: porGestor.filter(function (g) { return g.ativos < (Number(g.capacidade) || 0); }).length,
    acima: acima.reduce(function (s, g) { return s + g.ativos - (Number(g.capacidade) || 0); }, 0), gestores_acima: acima.length,
    // ativos que não estão com nenhum gestor ativo desta visão (sem gestor, ou com gestor inativo): não ocupam vaga de ninguém
    fora: Math.max(0, ativosHoje.length - ocupadas),
    escopo: f.gestor_id ? 'gestor' : (f.lider_id ? 'equipe' : 'tudo')
  };
  const vivos = f.clientes.filter(function (c) { return !noStatus(c, 'cancelado') && f.agora(c); }), saude = {};
  B.SAUDE.forEach(function (s) { saude[s] = vivos.filter(function (c) { return (c.saude || 'saudavel') === s; }).length; });
  const evolucao = { base_ini: a.m.base_ini.length, novos: a.m.novos.length, reativados: a.m.reativados.length, retomados: a.m.retomados.length, transf_in: a.m.transf_in.length,
    churn: a.m.churn.length, suspensos: a.m.suspensos.length, transf_out: a.m.transf_out.length, ajuste: a.m.ajuste, base_fim: a.m.base_fim.length, crescimento: a.crescimento, crescimento_pct: pct(a.crescimento, a.m.base_ini.length) };
  return { periodo: p, cards: cards, capacidade: carteira, evolucao: evolucao, por_gestor: porGestor, saude: saude, serie: serie(ctx, f, params.serie === 'mes' ? 'mes' : 'semana', p.ate_conta), filtros: opcoesDeFiltro(ctx, eu),
    aviso: ctx.clientes.length ? '' : 'Ainda não há clientes na operação. Traga os clientes do Financeiro em Gestores de tráfego → Trazer clientes.' };
}
// 12 semanas (ou 12 meses) terminando no fim do período: base final, entradas e saídas de cada uma
function serie(ctx, f, passo, ate) {
  const pontos = [];
  for (let i = 11; i >= 0; i--) {
    let de, fim;
    if (passo === 'mes') { de = B.maisMeses(ate.slice(0, 8) + '01', -i); fim = fimDoMes(de); }
    else { de = B.maisDias(B.segundaDe(ate), -7 * i); fim = B.maisDias(de, 6); }
    if (fim > ctx.hoje) fim = ctx.hoje;
    const m = B.movimentos(ctx, f.clientes, de, fim, f.escopo);
    pontos.push({ de: de, ate: fim, rotulo: passo === 'mes' ? MESES[Number(de.slice(5, 7)) - 1].slice(0, 3) + '/' + de.slice(2, 4) : br(de), base: m.base_fim.length,
      entradas: m.novos.length + m.reativados.length + m.retomados.length, saidas: m.churn.length });
  }
  return { passo: passo, pontos: pontos };
}
function opcoesDeFiltro(ctx, eu) {
  const unicos = function (campo) { return Array.from(new Set(ctx.clientes.map(function (c) { return String(c[campo] || (campo === 'nicho' ? c.categoria || '' : '')).trim(); }).filter(Boolean))).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); }); };
  return { lideres: eu.nivel === 'tudo' ? ctx.lideres.filter(function (l) { return l.ativo !== false; }).map(function (l) { return { id: l.id, nome: l.nome }; }) : [],
    gestores: ctx.gestores.filter(function (g) { return eu.gestores[g.id] && g.ativo !== false; }).map(function (g) { return { id: g.id, nome: g.nome, lider_id: g.lider_id || null }; }),
    produtos: ctx.cfg.produtos, nichos: unicos('nicho'), closers: unicos('closer'), sdrs: unicos('sdr') };
}

/* ---------------- abrir um indicador: os registros que compõem o número ---------------- */
async function detalhe(params, eu, ctx) {
  const p = periodo(params), f = filtra(ctx, eu, params), chave = String(params.indicador || '');
  const renovs = await B.tudo('op_renovacoes', { order: 'vence_em.asc' });
  const a = await calcula(ctx, eu, f, p.de, p.ate_conta, eu.financeiro, renovs, p.ate);
  const mens = eu.financeiro ? await B.mensalidades() : null;
  const nomeG = function (id) { return (ctx.gPor[id] || {}).nome || '—'; };
  const doCliente = function (c, extra) { return Object.assign({ cliente_id: c.id, nome: c.nome, gestor: nomeG(c.gestor_id) }, extra || {}); };
  const doMov = function (x, texto) { const o = doCliente(x.cliente, { dia: x.dia, texto: texto || (B.EVENTO_NOME[x.ev.tipo] || x.ev.tipo), obs: x.ev.observacao || '', gestor: nomeG(x.ev.gestor_id || x.cliente.gestor_id) }); if (eu.financeiro && x.ev.valor_centavos != null) o.valor_centavos = Number(x.ev.valor_centavos); return o; };
  const doRen = function (r) { const c = ctx.cPor[r.cliente_id] || { id: r.cliente_id, nome: '(cliente removido)' }; return doCliente(c, { dia: r.vence_em, texto: 'Vence em ' + br(r.vence_em) + ' — ' + r.status.replace('_', ' ') }); };
  const hoje = function (st) { return f.clientes.filter(function (c) { return noStatus(c, st) && f.agora(c); }).map(function (c) { const o = doCliente(c, { dia: c.ativado_em || c.entrou_em, texto: B.STATUS_NOME[st] }); if (mens) { const v = c.customer_id && mens[c.customer_id]; o.valor_centavos = v ? v.centavos : null; } return o; }); };
  const mapa = {
    ativos: function () { return hoje('ativo'); }, mrr: function () { return hoje('ativo'); }, ocupacao: function () { return hoje('ativo'); },
    onboarding: function () { return hoje('onboarding'); },
    base_ini: function () { return a.m.base_ini.map(function (c) { return doCliente(c, { dia: c.ativado_em || c.entrou_em, texto: 'Ativo no início do período' }); }); },
    base_fim: function () { return a.m.base_fim.map(function (c) { return doCliente(c, { dia: c.ativado_em || c.entrou_em, texto: 'Ativo no fim do período' }); }); },
    novos: function () { return a.m.novos.map(function (x) { return doMov(x, 'Ativado'); }); },
    reativados: function () { return a.m.reativados.map(function (x) { return doMov(x); }); },
    retomados: function () { return a.m.retomados.map(function (x) { return doMov(x); }); },
    transf_in: function () { return a.m.transf_in.map(function (x) { return doMov(x, 'Recebido de ' + nomeG(x.ev.de)); }); },
    transf_out: function () { return a.m.transf_out.map(function (x) { return doMov(x, 'Transferido para ' + nomeG(x.ev.para)); }); },
    suspensos: function () { return a.m.suspensos.map(function (x) { return doMov(x); }); },
    churn: function () { return a.m.churn.map(function (x) { return doMov(x, (x.ev.dados && x.ev.dados.motivo ? x.ev.dados.motivo : 'Cancelamento') + (x.da_base ? '' : ' (entrou e saiu no período)')); }); },
    taxa_churn: function () { return a.churnBase.map(function (x) { return doMov(x, x.ev.dados && x.ev.dados.motivo ? x.ev.dados.motivo : 'Cancelamento'); }); },
    mrr_perdido: function () { return a.m.churn.concat(a.red).map(function (x) { return doMov(x); }); },
    mrr_upsell: function () { return a.ups.map(function (x) { return doMov(x); }); },
    elegiveis: function () { return a.r.elegiveis.map(doRen); }, taxa_renovacao: function () { return a.r.elegiveis.map(doRen); },
    renovadas: function () { return a.r.renovadas.map(doRen); },
    risco: function () { return f.clientes.filter(function (c) { return !noStatus(c, 'cancelado') && (c.saude || 'saudavel') !== 'saudavel' && f.agora(c); }).map(function (c) { return doCliente(c, { texto: B.SAUDE_NOME[c.saude], obs: ((c.risco || {}).motivos || []).join(', ') }); }); },
    vagas: function () { return f.gestores.map(function (g) { const n = ctx.clientes.filter(function (c) { return c.gestor_id === g.id && noStatus(c, 'ativo'); }).length; return { nome: g.nome, gestor: '', texto: n + ' de ' + g.capacidade + ' — ' + Math.max(0, g.capacidade - n) + ' vaga' + (g.capacidade - n === 1 ? '' : 's') }; }); }
  };
  mapa.crescimento = function () { return mapa.novos().concat(mapa.reativados(), mapa.retomados(), mapa.churn(), mapa.suspensos()); };
  if (!mapa[chave]) return { erro: 'Indicador desconhecido.' };
  const linhas = mapa[chave]().sort(function (x, y) { return String(y.dia || '') < String(x.dia || '') ? -1 : 1; });
  return { periodo: p, indicador: chave, total: linhas.length, linhas: linhas.slice(0, 500) };
}

/* ---------------- GESTORES DE TRÁFEGO ---------------- */
function faixaDeOcupacao(ctx, ocup) {
  if (ocup === null) return ['sem', 'Sem capacidade configurada'];
  if (ocup > 100) return ['sobrecarga', 'Sobrecarga'];
  if (ocup >= ctx.cfg.metas.ocupacao_min) return ['limite', ocup > ctx.cfg.metas.ocupacao_max ? 'No limite' : 'Ocupação ideal'];
  if (ocup >= 60) return ['saudavel', 'Ocupação saudável'];
  return ['ociosa', 'Com espaço'];
}
const FECH_NOME = { nao_iniciado: 'Não iniciado', preenchendo: 'Em preenchimento', enviado: 'Aguardando líder', correcao: 'Correção solicitada', aprovado: 'Aprovado pelo líder', finalizado: 'Finalizado' };
async function gestores(eu, ctx) {
  const hoje = ctx.hoje, seg = B.segundaDe(hoje), mesDe = hoje.slice(0, 8) + '01';
  const r = await Promise.all([
    db.select('collaborators', { active: 'is.true', order: 'name.asc', select: 'id,name,role_title,area' }),
    B.tudo('op_renovacoes', { order: 'vence_em.asc' }),
    db.select('op_fechamentos', { semana: 'eq.' + seg, nivel: 'eq.gestor', select: 'dono_id,status' }),
    eu.financeiro ? B.mensalidades() : null
  ]);
  const colabs = r[0], renovs = r[1], fech = {}, mens = r[3];
  r[2].forEach(function (x) { fech[x.dono_id] = x.status; });
  const lista = ctx.gestores.filter(function (g) { return eu.gestores[g.id]; }).map(function (g) {
    const meus = ctx.clientes.filter(function (c) { return c.gestor_id === g.id; }), so = function (st) { return meus.filter(function (c) { return noStatus(c, st); }); };
    const esc = function (x) { return x === g.id; }, sem = B.movimentos(ctx, ctx.clientes, seg, hoje, esc), mes = B.movimentos(ctx, ctx.clientes, mesDe, hoje, esc);
    const ativos = so('ativo'), ocup = g.capacidade ? pct(ativos.length, g.capacidade) : null, fx = faixaDeOcupacao(ctx, ocup);
    const rMes = renovs.filter(function (x) { return (ctx.cPor[x.cliente_id] || {}).gestor_id === g.id; });
    const col = colabs.filter(function (x) { return x.id === g.collaborator_id; })[0], lider = ctx.ePor[g.lider_id];
    const o = { id: g.id, nome: g.nome, cor: g.cor, ativo: g.ativo !== false, position: g.position, collaborator_id: g.collaborator_id || null, colaborador: col ? col.name : null, cargo: col ? (col.role_title || '') : '',
      lider_id: g.lider_id || null, lider: lider ? lider.nome : null, capacidade: g.capacidade, ocupacao: ocup, faixa: fx[0], faixa_nome: fx[1], disponibilidade: g.capacidade ? Math.max(0, g.capacidade - ativos.length) : null,
      clientes: meus.filter(function (c) { return !noStatus(c, 'cancelado'); }).length, ativos: ativos.length, onboarding: so('onboarding').length, suspensos: so('suspenso').length, cancelados: so('cancelado').length, flopados: 0,
      novos_semana: sem.novos.length + sem.reativados.length + sem.transf_in.length, churn_semana: sem.churn.length, churn_mes: mes.churn.length,
      renovacoes_mes: rMes.filter(function (x) { return x.status === 'renovado' && x.concluida_em && x.concluida_em >= mesDe; }).length,
      renovacoes_pendentes: rMes.filter(function (x) { return REN_ABERTAS.indexOf(x.status) >= 0 && x.vence_em <= B.maisDias(hoje, 30); }).length,
      em_risco: meus.filter(function (c) { return !noStatus(c, 'cancelado') && (c.saude || 'saudavel') !== 'saudavel'; }).length,
      fechamento: fech[g.id] || 'nao_iniciado', fechamento_nome: FECH_NOME[fech[g.id] || 'nao_iniciado'] };
    if (mens) { const s = B.somaMrr(ativos, mens); o.mrr_centavos = s.centavos; o.mrr_sem_valor = s.sem_valor; }
    return o;
  });
  return { gestores: lista, colaboradores: eu.configurar ? colabs : [], cores: B.CORES, semana: seg,
    lideres: ctx.lideres.map(function (l) { return { id: l.id, nome: l.nome, ativo: l.ativo !== false, collaborator_id: l.collaborator_id || null }; }),
    heads: ctx.heads.map(function (l) { return { id: l.id, nome: l.nome, ativo: l.ativo !== false, collaborator_id: l.collaborator_id || null }; }),
    sem_gestor: eu.nivel === 'tudo' ? ctx.clientes.filter(function (c) { return !c.gestor_id && !noStatus(c, 'cancelado'); }).length : 0 };
}
async function gestor(params, eu, ctx) {
  const g = ctx.gPor[params.id];
  if (!g || !eu.gestores[g.id]) return { erro: 'Gestor não encontrado.', status: 404 };
  const mens = eu.financeiro ? await B.mensalidades() : null, esc = function (x) { return x === g.id; };
  const meus = ctx.clientes.filter(function (c) { return c.gestor_id === g.id; });
  const semanas = [];
  for (let i = 7; i >= 0; i--) {
    const de = B.maisDias(B.segundaDe(ctx.hoje), -7 * i), ate = B.maisDias(de, 6) > ctx.hoje ? ctx.hoje : B.maisDias(de, 6), m = B.movimentos(ctx, ctx.clientes, de, ate, esc);
    semanas.push({ semana: de, rotulo: br(de), base_ini: m.base_ini.length, novos: m.novos.length + m.reativados.length + m.retomados.length, recebidos: m.transf_in.length, transferidos: m.transf_out.length, churn: m.churn.length, base_fim: m.base_fim.length });
  }
  const movs = [];
  ctx.clientes.forEach(function (c) { (ctx.evPor[c.id] || []).forEach(function (e) { if (e.gestor_id === g.id || (e.tipo === 'gestor' && e.de === g.id)) movs.push(Object.assign(B.eventoParaTela(ctx, e, eu), { cliente_id: c.id, cliente: c.nome })); }); });
  movs.sort(function (a, b) { return a.quando < b.quando ? 1 : -1; });
  const lider = ctx.ePor[g.lider_id], ativos = meus.filter(function (c) { return noStatus(c, 'ativo'); });
  const saida = { gestor: { id: g.id, nome: g.nome, cor: g.cor, capacidade: g.capacidade, lider: lider ? lider.nome : null, lider_id: g.lider_id || null, ativos: ativos.length, ocupacao: g.capacidade ? pct(ativos.length, g.capacidade) : null },
    clientes: meus.map(function (c) { return B.paraTela(ctx, c, mens, eu); }), semanas: semanas, movimentos: movs.slice(0, 80) };
  if (mens) {
    const s = B.somaMrr(ativos, mens), emRisco = ativos.filter(function (c) { return (c.saude || 'saudavel') !== 'saudavel'; }), m30 = B.movimentos(ctx, ctx.clientes, B.maisDias(ctx.hoje, -29), ctx.hoje, esc);
    saida.financeiro = { mrr_centavos: s.centavos, sem_valor: s.sem_valor, ticket_centavos: s.com_valor ? Math.round(s.centavos / s.com_valor) : null, em_risco_centavos: B.somaMrr(emRisco, mens).centavos,
      perdido_30d_centavos: m30.churn.reduce(function (t, x) { return t + (Number(x.ev.valor_centavos) || 0); }, 0) };
  }
  return saida;
}

/* ---------------- LIDERANÇAS ---------------- */
async function lideres(params, eu, ctx) {
  const p = periodo(Object.assign({ periodo: 'mes' }, params));
  const renovs = await B.tudo('op_renovacoes', { order: 'vence_em.asc' });
  const seg = B.segundaDe(ctx.hoje), fech = await db.select('op_fechamentos', { semana: 'eq.' + seg, nivel: 'eq.gestor', select: 'dono_id,status' });
  const visiveis = ctx.lideres.filter(function (l) { return l.ativo !== false && (eu.nivel === 'tudo' || (eu.nivel === 'lider' && l.id === eu.lider_id)); });
  const lista = [];
  for (const l of visiveis) {
    const f = filtra(ctx, Object.assign({}, eu, { nivel: 'tudo' }), { lider_id: l.id });
    const a = await calcula(ctx, eu, f, p.de, p.ate_conta, false, renovs, p.ate);
    const ativos = ctx.clientes.filter(function (c) { return noStatus(c, 'ativo') && f.agora(c); }), cap = f.gestores.reduce(function (s, g) { return s + (Number(g.capacidade) || 0); }, 0);
    lista.push({ id: l.id, nome: l.nome, gestores: f.gestores.length, gestores_nomes: f.gestores.map(function (g) { return { id: g.id, nome: g.nome, cor: g.cor, ativos: ativos.filter(function (c) { return c.gestor_id === g.id; }).length, capacidade: g.capacidade }; }),
      ativos: ativos.length, capacidade: cap, ocupacao: cap ? pct(ativos.length, cap) : null, disponivel: cap ? Math.max(0, cap - ativos.length) : null,
      novos: a.m.novos.length + a.m.reativados.length, recebidos: a.m.transf_in.length, transferidos: a.m.transf_out.length, renovacoes: a.r.renovadas.length, elegiveis: a.r.elegiveis.length, taxa_renovacao: a.taxa_renovacao,
      churn: a.m.churn.length, taxa_churn: a.taxa_churn, crescimento: a.crescimento,
      em_risco: ctx.clientes.filter(function (c) { return !noStatus(c, 'cancelado') && (c.saude || 'saudavel') !== 'saudavel' && f.agora(c); }).length,
      fechamentos_pendentes: f.gestores.filter(function (g) { const s = (fech.filter(function (x) { return x.dono_id === g.id; })[0] || {}).status; return !s || s === 'preenchendo' || s === 'correcao'; }).length });
  }
  const semLider = eu.nivel === 'tudo' ? ctx.gestores.filter(function (g) { return g.ativo !== false && !g.lider_id; }).map(function (g) { return { id: g.id, nome: g.nome }; }) : [];
  return { periodo: p, lideres: lista, sem_lider: semLider, lider_capacidade: ctx.cfg.lider_capacidade };
}

/* ---------------- CAPACIDADE OPERACIONAL ---------------- */
async function capacidade(eu, ctx) {
  const colabs = await db.select('collaborators', { active: 'is.true', select: 'id,area' });
  const ativos = ctx.clientes.filter(function (c) { return noStatus(c, 'ativo'); }), onb = ctx.clientes.filter(function (c) { return noStatus(c, 'onboarding'); });
  const gs = ctx.gestores.filter(function (g) { return g.ativo !== false; });
  const capG = gs.reduce(function (s, g) { return s + (Number(g.capacidade) || 0); }, 0), comGestor = ativos.filter(function (c) { return c.gestor_id; }).length;
  // churn projetado: a média mensal de cancelamentos dos últimos 3 meses FECHADOS (sem histórico, fica indisponível)
  let somaChurn = 0, mesesComBase = 0;
  for (let i = 1; i <= 3; i++) {
    const de = B.maisMeses(ctx.hoje.slice(0, 8) + '01', -i), m = B.movimentos(ctx, ctx.clientes, de, fimDoMes(de), B.TODOS);
    if (m.base_ini.length || m.churn.length) { mesesComBase++; somaChurn += m.churn.length; }
  }
  const churnProj = mesesComBase ? Math.round(somaChurn / mesesComBase * 10) / 10 : null, vendas = ctx.cfg.previsao_vendas;
  const linha = function (chave, nome, quantidade, capUnit, demanda, entrando, unidade) {
    const total = quantidade * capUnit, ocup = total ? pct(demanda, total) : null, fx = faixaDeOcupacao(ctx, ocup);
    const previsto = demanda + entrando, falta = total ? previsto - total : null;
    return { chave: chave, nome: nome, quantidade: quantidade, capacidade_individual: capUnit, capacidade_total: total, demanda: demanda, ocupacao: ocup, faixa: fx[0], faixa_nome: fx[1], disponivel: total ? Math.max(0, total - demanda) : null,
      entrando: entrando, previsto: previsto, falta: falta !== null && falta > 0 ? falta : 0, contratar: falta !== null && falta > 0 && capUnit ? Math.ceil(falta / capUnit) : 0, unidade: unidade || 'clientes' };
  };
  const entrando = onb.length + (vendas || 0);
  const linhas = [Object.assign(linha('gestores', 'Gestores de tráfego', gs.length, gs.length ? Math.round(capG / gs.length) : 20, comGestor, entrando), { capacidade_total: capG, capacidade_individual: null,
    ocupacao: capG ? pct(comGestor, capG) : null, disponivel: capG ? Math.max(0, capG - comGestor) : null, falta: Math.max(0, comGestor + entrando - capG), contratar: capG && comGestor + entrando > capG ? Math.ceil((comGestor + entrando - capG) / 20) : 0 })];
  linhas[0].faixa = faixaDeOcupacao(ctx, linhas[0].ocupacao)[0]; linhas[0].faixa_nome = faixaDeOcupacao(ctx, linhas[0].ocupacao)[1];
  const lids = ctx.lideres.filter(function (l) { return l.ativo !== false; });
  linhas.push(linha('lideres', 'Líderes', lids.length, ctx.cfg.lider_capacidade, gs.length, 0, 'gestores'));
  ctx.cfg.departamentos.forEach(function (d) {
    const usa = function (c) { return !d.produtos.length || (c.produtos || []).some(function (p) { return d.produtos.indexOf(p) >= 0; }); };
    const q = d.quantidade === null || d.quantidade === undefined ? colabs.filter(function (c) { return d.area && c.area === d.area; }).length : d.quantidade;
    linhas.push(Object.assign(linha(d.chave, d.nome, q, d.capacidade, ativos.filter(usa).length, onb.filter(usa).length + (d.produtos.length ? 0 : (vendas || 0))), { produtos: d.produtos, quantidade_automatica: d.quantidade === null || d.quantidade === undefined, area: d.area }));
  });
  return { linhas: linhas, ativos: ativos.length, onboarding: onb.length, sem_gestor: ativos.length - comGestor, previsao_vendas: vendas, churn_projetado: churnProj,
    gestores: gs.filter(function (g) { return eu.gestores[g.id]; }).map(function (g) { const n = ativos.filter(function (c) { return c.gestor_id === g.id; }).length, o = g.capacidade ? pct(n, g.capacidade) : null, fx = faixaDeOcupacao(ctx, o);
      return { id: g.id, nome: g.nome, cor: g.cor, ativos: n, onboarding: onb.filter(function (c) { return c.gestor_id === g.id; }).length, capacidade: g.capacidade, ocupacao: o, faixa: fx[0], faixa_nome: fx[1], disponivel: Math.max(0, (g.capacidade || 0) - n) }; }),
    config: eu.configurar ? ctx.cfg : null, metas: ctx.cfg.metas };
}

/* ---------------- HEAD DE OPERAÇÕES ---------------- */
async function head(eu, ctx) {
  if (eu.nivel !== 'tudo') return { erro: 'Essa visão é da Head de Operações e da diretoria.', status: 403 };
  const hoje = ctx.hoje, seg = B.segundaDe(hoje), mesDe = hoje.slice(0, 8) + '01';
  const r = await Promise.all([
    B.tudo('op_renovacoes', { order: 'vence_em.asc' }),
    db.select('op_onboardings', { situacao: 'in.(a_iniciar,em_andamento)', select: 'id,cliente_id,gestor_id,situacao,prazo' }),
    B.tudo('op_cancelamentos', { order: 'created_at.desc' }),
    db.select('op_planos', { order: 'created_at.desc', select: '*', limit: 300 }),
    db.select('op_fechamentos', { semana: 'eq.' + seg, select: 'nivel,dono_id,dono_nome,status' }),
    capacidade(eu, ctx)
  ]);
  const ativos = ctx.clientes.filter(function (c) { return noStatus(c, 'ativo'); }), cap = r[5];
  const sem = B.movimentos(ctx, ctx.clientes, seg, hoje, B.TODOS), mes = B.movimentos(ctx, ctx.clientes, mesDe, hoje, B.TODOS);
  const nomeC = function (id) { return (ctx.cPor[id] || {}).nome || '(cliente removido)'; }, nomeG = function (id) { return (ctx.gPor[id] || {}).nome || '—'; };
  const motivos = {};
  r[2].filter(function (x) { return x.tipo === 'total' && x.status === 'efetivado' && x.efetivo_em && x.efetivo_em >= B.maisDias(hoje, -90); }).forEach(function (x) { motivos[x.motivo] = (motivos[x.motivo] || 0) + 1; });
  const risco = ctx.clientes.filter(function (c) { return !noStatus(c, 'cancelado') && (c.saude || 'saudavel') !== 'saudavel'; });
  const fechG = {}; r[4].filter(function (x) { return x.nivel === 'gestor'; }).forEach(function (x) { fechG[x.dono_id] = x.status; });
  const gs = ctx.gestores.filter(function (g) { return g.ativo !== false; });
  return {
    totais: { lideres: ctx.lideres.filter(function (l) { return l.ativo !== false; }).length, gestores: gs.length, clientes_ativos: ativos.length, onboarding: ctx.clientes.filter(function (c) { return noStatus(c, 'onboarding'); }).length,
      capacidade: cap.linhas[0].capacidade_total, ocupacao: cap.linhas[0].ocupacao, churn_semana: sem.churn.length, churn_mes: mes.churn.length, em_risco: risco.length },
    sobrecarregados: cap.gestores.filter(function (g) { return g.faixa === 'sobrecarga'; }), com_espaco: cap.gestores.filter(function (g) { return g.disponivel > 0; }).sort(function (a, b) { return b.disponivel - a.disponivel; }),
    onboarding_atrasado: r[1].filter(function (o) { return o.prazo && o.prazo < hoje; }).map(function (o) { return { cliente_id: o.cliente_id, nome: nomeC(o.cliente_id), gestor: nomeG(o.gestor_id), prazo: o.prazo, dias: B.diasEntre(o.prazo, hoje) }; }),
    renovacoes_pendentes: r[0].filter(function (x) { return REN_ABERTAS.indexOf(x.status) >= 0 && x.vence_em <= B.maisDias(hoje, 30) && ctx.cPor[x.cliente_id]; }).map(function (x) { return { id: x.id, cliente_id: x.cliente_id, nome: nomeC(x.cliente_id), gestor: nomeG((ctx.cPor[x.cliente_id] || {}).gestor_id), vence_em: x.vence_em, status: x.status, responsavel: x.responsavel || '', atrasada: x.vence_em < hoje }; }),
    em_risco: risco.map(function (c) { return { cliente_id: c.id, nome: c.nome, gestor: nomeG(c.gestor_id), saude: c.saude, saude_nome: B.SAUDE_NOME[c.saude], motivos: (c.risco || {}).motivos || [], tem_plano: !!((c.risco || {}).plano), responsavel: (c.risco || {}).responsavel || '' }; })
      .sort(function (a, b) { return B.SAUDE.indexOf(b.saude) - B.SAUDE.indexOf(a.saude); }),
    motivos: Object.keys(motivos).map(function (k) { return { motivo: k, quantidade: motivos[k] }; }).sort(function (a, b) { return b.quantidade - a.quantidade; }),
    planos: r[3], fechamento: { semana: seg, pendentes: gs.filter(function (g) { return !fechG[g.id] || fechG[g.id] === 'preenchendo' || fechG[g.id] === 'correcao'; }).map(function (g) { return { id: g.id, nome: g.nome, status: fechG[g.id] || 'nao_iniciado' }; }),
      lideres: r[4].filter(function (x) { return x.nivel === 'lider'; }), head: r[4].filter(function (x) { return x.nivel === 'head'; })[0] || null },
    contratacao: cap.linhas.filter(function (l) { return l.contratar > 0; }).map(function (l) { return { nome: l.nome, contratar: l.contratar, falta: l.falta, unidade: l.unidade }; }), churn_projetado: cap.churn_projetado, previsao_vendas: cap.previsao_vendas
  };
}

module.exports = { periodo, filtra, calcula, renovacoesEm, painel, detalhe, gestores, gestor, lideres, capacidade, head, faixaDeOcupacao, FECH_NOME, REN_ABERTAS, noStatus, pct, br };
