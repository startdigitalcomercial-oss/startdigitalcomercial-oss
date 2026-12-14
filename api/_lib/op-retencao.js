'use strict';
/* ============================================================
   OPERAÇÃO (Start Intelligence) — RETENÇÃO E PRESTAÇÃO DE CONTAS

   Renovações, cancelamentos (churn), clientes em risco, planos de
   ação e o fechamento semanal.

   · Renovação NÃO é pagar a mensalidade: é o contrato com prazo que
     venceu e foi renovado. Contrato de renovação automática não entra
     na taxa.
   · Cancelar tem dois passos: o PEDIDO (o cliente continua na base e
     dá tempo de reter) e a EFETIVAÇÃO (aí sim sai da base e a receita
     é dada como perdida). Cancelar só um serviço não é churn de
     cliente.
   · Ninguém é "culpado" automaticamente por um cancelamento: a
     classificação (evitável ou não) é da liderança.
   · O fechamento semanal guarda uma FOTOGRAFIA dos números no envio.
     Corrigir depois cria uma versão nova; a antiga fica no histórico.
   ============================================================ */
const db = require('./db');
const B = require('./op-base');
const P = require('./op-painel');

const REN_STATUS = ['aguardando', 'contatado', 'negociacao', 'proposta', 'assinatura', 'pagamento', 'renovado', 'nao_renovado'];
const REN_NOME = { aguardando: 'Aguardando abordagem', contatado: 'Cliente contatado', negociacao: 'Em negociação', proposta: 'Proposta enviada', assinatura: 'Aguardando assinatura', pagamento: 'Aguardando pagamento', renovado: 'Renovado', nao_renovado: 'Não renovado' };
const dinheiro = function (v) { if (v === '' || v === null || v === undefined) return null; const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 1000000000 ? n : NaN; };

/* ---------------- RENOVAÇÕES ---------------- */
// Todo contrato com vencimento nos próximos 90 dias (ou já vencido) ganha a sua linha na central — uma só por vencimento.
async function garanteRenovacoes(ctx, renovs, mens) {
  const tem = {}, limite = B.maisDias(ctx.hoje, 90);
  renovs.forEach(function (r) { tem[r.cliente_id + '|' + r.vence_em] = true; });
  for (const c of ctx.clientes) {
    const st = c.status === 'flopado' ? 'cancelado' : c.status;
    if (st === 'cancelado' || !c.renovacao_em) continue;
    if (c.renovacao_auto) {
      // renovação automática: quando a data passa, o contrato simplesmente segue para o próximo ciclo
      if (c.renovacao_em < ctx.hoje && c.contrato_meses) {
        let prox = c.renovacao_em; for (let i = 0; i < 240 && prox < ctx.hoje; i++) prox = B.maisMeses(prox, c.contrato_meses);
        await db.update('op_clientes', { renovacao_em: prox, updated_at: B.agora() }, { id: 'eq.' + c.id, renovacao_em: 'eq.' + c.renovacao_em });
        c.renovacao_em = prox;
      }
      continue;
    }
    if (c.renovacao_em > limite || tem[c.id + '|' + c.renovacao_em]) continue;
    const v = mens && c.customer_id ? mens[c.customer_id] : null;
    try {
      const nova = await db.insert('op_renovacoes', { cliente_id: c.id, vence_em: c.renovacao_em, status: 'aguardando', valor_atual_centavos: v ? v.centavos : null, meses: c.contrato_meses || null,
        gestor_id: c.gestor_id || null, lider_id: B.liderEm(ctx, c.gestor_id, B.agora()) });
      renovs.push(nova); tem[c.id + '|' + c.renovacao_em] = true;
    } catch (e) { /* outra pessoa abriu a tela no mesmo instante: a linha já existe */ }
  }
  return renovs;
}
function renParaTela(ctx, r, eu) {
  const c = ctx.cPor[r.cliente_id] || {}, g = ctx.gPor[c.gestor_id] || {}, l = ctx.ePor[g.lider_id] || {}, base = c.ativado_em || c.entrou_em;
  const t = { id: r.id, cliente_id: r.cliente_id, cliente: c.nome || '(cliente removido)', gestor_id: c.gestor_id || null, gestor: g.nome || '—', lider: l.nome || '—', produtos: c.produtos || [],
    vence_em: r.vence_em, dias: B.diasEntre(ctx.hoje, r.vence_em), status: r.status, status_nome: REN_NOME[r.status], aberta: P.REN_ABERTAS.indexOf(r.status) >= 0, meses: r.meses || c.contrato_meses || null,
    probabilidade: r.probabilidade, responsavel: r.responsavel || '', proxima_acao: r.proxima_acao || '', observacoes: r.observacoes || '', concluida_em: r.concluida_em || null,
    permanencia_dias: base ? Math.max(0, B.diasEntre(base, ctx.hoje)) : null, saude: c.saude || 'saudavel' };
  if (eu.financeiro) { t.valor_atual_centavos = r.valor_atual_centavos == null ? null : Number(r.valor_atual_centavos); t.valor_novo_centavos = r.valor_novo_centavos == null ? null : Number(r.valor_novo_centavos); }
  return t;
}
async function renovacoes(params, eu, ctx) {
  const mens = eu.financeiro ? await B.mensalidades() : null;
  const todas = await garanteRenovacoes(ctx, await B.tudo('op_renovacoes', { order: 'vence_em.asc' }), mens);
  const p = P.periodo(Object.assign({ periodo: 'mes' }, params)), f = P.filtra(ctx, eu, params);
  const visiveis = todas.filter(function (r) { const c = ctx.cPor[r.cliente_id]; return c && eu.ve(c) && (!f.gestor_id || c.gestor_id === f.gestor_id) && (!f.lider_id || (ctx.gPor[c.gestor_id] || {}).lider_id === f.lider_id); });
  const r = P.renovacoesEm(visiveis, Object.assign({}, f, { escopo: B.TODOS }), ctx, p.de, p.ate);
  const abertas = visiveis.filter(function (x) { return P.REN_ABERTAS.indexOf(x.status) >= 0; });
  const ind = { elegiveis: r.elegiveis.length, renovadas: r.renovadas.length, negociando: r.negociando.length, pendentes: r.aguardando.length, nao_renovadas: r.nao.length, taxa: P.pct(r.renovadas.length, r.elegiveis.length) };
  if (eu.financeiro) {
    const soma = function (l, campo) { return l.reduce(function (s, x) { return s + (Number(x[campo] == null ? x.valor_atual_centavos : x[campo]) || 0); }, 0); };
    ind.preservada_centavos = soma(r.renovadas, 'valor_novo_centavos'); ind.em_risco_centavos = soma(r.negociando.concat(r.aguardando), 'valor_atual_centavos');
  }
  const previsao = [7, 15, 30, 60, 90].map(function (d) { const ate = B.maisDias(ctx.hoje, d); return { dias: d, quantidade: abertas.filter(function (x) { return x.vence_em >= ctx.hoje && x.vence_em <= ate; }).length }; });
  const automaticas = ctx.clientes.filter(function (c) { return c.renovacao_auto && c.renovacao_em && eu.ve(c) && c.status !== 'cancelado'; }).length;
  const semData = ctx.clientes.filter(function (c) { return !c.renovacao_em && c.status === 'ativo' && eu.ve(c); }).map(function (c) { return { id: c.id, nome: c.nome, gestor: (ctx.gPor[c.gestor_id] || {}).nome || '—' }; });
  return { periodo: p, indicadores: ind, previsao: previsao, vencidas: abertas.filter(function (x) { return x.vence_em < ctx.hoje; }).length,
    renovacoes: visiveis.filter(function (x) { return P.REN_ABERTAS.indexOf(x.status) >= 0 || (x.vence_em >= p.de && x.vence_em <= p.ate) || (x.concluida_em && x.concluida_em >= p.de); }).map(function (x) { return renParaTela(ctx, x, eu); }),
    status: REN_STATUS.map(function (s) { return { chave: s, nome: REN_NOME[s] }; }), automaticas: automaticas, sem_data: semData };
}
async function salvaRenovacao(body, eu, ctx) {
  body = body || {};
  let r = body.id ? await db.selectOne('op_renovacoes', { id: 'eq.' + B.limpa(body.id, 60), select: '*' }) : null;
  if (body.id && !r) return { erro: 'Renovação não encontrada.', status: 404 };
  const c = ctx.cPor[r ? r.cliente_id : body.cliente_id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  if (!r) {
    // abrir à mão: o cliente não tinha data de renovação cadastrada
    if (!B.eData(body.vence_em)) return { erro: 'Informe a data de vencimento do contrato.' };
    try { r = await db.insert('op_renovacoes', { cliente_id: c.id, vence_em: body.vence_em, status: 'aguardando', gestor_id: c.gestor_id || null, lider_id: B.liderEm(ctx, c.gestor_id, B.agora()), meses: c.contrato_meses || null, atualizado_por: eu.nome }); }
    catch (e) { return { erro: 'Já existe uma renovação desse cliente para essa data.', status: 409 }; }
    if (!c.renovacao_em) await db.update('op_clientes', { renovacao_em: body.vence_em, updated_at: B.agora() }, { id: 'eq.' + c.id });
  }
  const fechada = r.status === 'renovado' || r.status === 'nao_renovado';
  const patch = { updated_at: B.agora(), atualizado_por: eu.nome };
  for (const k of ['responsavel', 'proxima_acao']) if (body[k] !== undefined) patch[k] = B.limpa(body[k], 200) || null;
  if (body.observacoes !== undefined) patch.observacoes = B.limpa(body.observacoes, 1500) || null;
  if (body.probabilidade !== undefined) { const n = body.probabilidade === '' || body.probabilidade === null ? null : Math.round(Number(body.probabilidade)); if (n !== null && !(n >= 0 && n <= 100)) return { erro: 'A probabilidade vai de 0 a 100.' }; patch.probabilidade = n; }
  if (body.meses !== undefined) { const n = body.meses === '' || body.meses === null ? null : Math.round(Number(body.meses)); if (n !== null && !(n >= 1 && n <= 120)) return { erro: 'O novo prazo vai de 1 a 120 meses.' }; patch.meses = n; }
  for (const k of ['valor_atual_centavos', 'valor_novo_centavos']) {
    if (body[k] === undefined) continue;
    if (!eu.financeiro) return { erro: 'O seu acesso não permite informar valores.', status: 403 };
    const v = dinheiro(body[k]); if (Number.isNaN(v)) return { erro: 'Valor inválido.' };
    patch[k] = v;
  }
  const novo = body.status === undefined ? r.status : String(body.status);
  if (REN_STATUS.indexOf(novo) < 0) return { erro: 'Situação desconhecida.' };
  if (fechada && novo !== r.status) return { erro: 'Essa renovação já foi encerrada como "' + REN_NOME[r.status] + '". O histórico não é reescrito.', status: 409 };
  if (novo !== r.status) {
    patch.status = novo;
    if (novo === 'renovado' || novo === 'nao_renovado') {
      const dia = B.eData(body.concluida_em) && body.concluida_em <= ctx.hoje ? body.concluida_em : ctx.hoje;
      patch.concluida_em = dia;
      // troca atômica: só quem conseguir tirar a renovação de "aberta" gera o evento (dois cliques não renovam duas vezes)
      const meu = await db.update('op_renovacoes', patch, { id: 'eq.' + r.id, status: 'eq.' + r.status });
      if (!meu) return { erro: 'Essa renovação acabou de ser alterada por outra pessoa. Atualize a tela.', status: 409 };
      if (novo === 'renovado') {
        const meses = patch.meses !== undefined ? patch.meses : (r.meses || c.contrato_meses);
        if (!meses) { await db.update('op_renovacoes', { status: r.status, concluida_em: null }, { id: 'eq.' + r.id }); return { erro: 'Informe por quantos meses o contrato foi renovado.' }; }
        const valorNovo = patch.valor_novo_centavos !== undefined ? patch.valor_novo_centavos : (r.valor_novo_centavos == null ? r.valor_atual_centavos : r.valor_novo_centavos);
        await db.update('op_clientes', { contrato_inicio: r.vence_em, contrato_meses: meses, renovacao_em: B.maisMeses(r.vence_em, meses), updated_at: B.agora(), saude: c.saude === 'cancelamento' ? 'atencao' : c.saude }, { id: 'eq.' + c.id });
        await B.anota(ctx, c, 'renovacao', { quem: eu.nome, obs: body.observacoes, quando: B.carimbo(dia), valor: valorNovo, dados: { renovacao_id: r.id, vencia_em: r.vence_em, meses: meses, proxima: B.maisMeses(r.vence_em, meses) } });
      } else {
        await B.anota(ctx, c, 'nao_renovacao', { quem: eu.nome, obs: body.observacoes, quando: B.carimbo(dia), valor: r.valor_atual_centavos, dados: { renovacao_id: r.id, vencia_em: r.vence_em } });
      }
      return { renovacao: meu, cliente_segue_ativo: novo === 'nao_renovado' && c.status === 'ativo' };
    }
  }
  return { renovacao: await db.update('op_renovacoes', patch, { id: 'eq.' + r.id }) };
}

/* ---------------- CANCELAMENTOS ---------------- */
async function salvaCancelamento(body, eu, ctx) {
  body = body || {};
  const acao = String(body.acao || 'solicitar');
  if (acao === 'solicitar') {
    const c = ctx.cPor[body.cliente_id];
    if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
    const st = c.status === 'flopado' ? 'cancelado' : c.status;
    if (st === 'cancelado') return { erro: 'Esse cliente já está cancelado.', status: 409 };
    const tipo = body.tipo === 'parcial' ? 'parcial' : 'total';
    const motivo = B.limpa(body.motivo, 80);
    if (!motivo) return { erro: 'Escolha o motivo principal do cancelamento.' };
    const sol = body.solicitado_em || ctx.hoje;
    if (!B.eData(sol) || sol > ctx.hoje) return { erro: 'Data da solicitação inválida.' };
    if (body.efetivo_em && !B.eData(body.efetivo_em)) return { erro: 'Data de encerramento inválida.' };
    const produtos = tipo === 'parcial' ? B.produtosValidos(ctx, body.produtos).filter(function (p) { return (c.produtos || []).indexOf(p) >= 0; }) : (c.produtos || []);
    let valor = dinheiro(body.valor_centavos);
    if (Number.isNaN(valor)) return { erro: 'Valor inválido.' };
    if (tipo === 'parcial' && !produtos.length && valor === null) return { erro: 'Diga quais serviços saem ou de quanto é a redução da mensalidade.' };
    if (tipo === 'parcial' && produtos.length === (c.produtos || []).length && produtos.length) return { erro: 'Se todos os serviços saem, registre como cancelamento total.' };
    // cancelamento total: a mensalidade perdida é a que o Financeiro tem (ninguém digita de novo)
    if (tipo === 'total' && valor === null && c.customer_id) { const v = (await B.mensalidades())[c.customer_id]; valor = v ? v.centavos : null; }
    const base = c.ativado_em || c.entrou_em;
    let linha;
    try {
      linha = await db.insert('op_cancelamentos', { cliente_id: c.id, tipo: tipo, status: 'solicitado', solicitado_em: sol, efetivo_em: body.efetivo_em || null, motivo: motivo, motivo2: B.limpa(body.motivo2, 80) || null,
        retencao: B.limpa(body.retencao, 800) || null, recuperavel: ['sim', 'talvez', 'nao'].indexOf(body.recuperavel) >= 0 ? body.recuperavel : null, produtos: produtos, valor_centavos: valor,
        permanencia_dias: base ? Math.max(0, B.diasEntre(base, sol)) : null, gestor_id: c.gestor_id || null, lider_id: B.liderEm(ctx, c.gestor_id, B.agora()), closer: c.closer || null, sdr: c.sdr || null,
        observacao: B.limpa(body.observacao, 2000) || null, criado_por: eu.nome });
    } catch (e) { return { erro: 'Já existe um pedido de cancelamento em aberto para esse cliente.', status: 409 }; }
    await B.anota(ctx, c, 'cancelamento_pedido', { quem: eu.nome, obs: body.observacao, quando: B.carimbo(sol), valor: valor, dados: { cancelamento_id: linha.id, tipo: tipo, motivo: motivo, produtos: produtos } });
    if (tipo === 'total' && c.saude !== 'cancelamento') {
      await db.update('op_clientes', { saude: 'cancelamento', updated_at: B.agora() }, { id: 'eq.' + c.id });
      await B.anota(ctx, c, 'saude', { de: c.saude || 'saudavel', para: 'cancelamento', quem: eu.nome, dados: { motivo: 'Solicitou cancelamento' } });
      c.saude = 'cancelamento';
    }
    return { cancelamento: linha };
  }

  const k = await db.selectOne('op_cancelamentos', { id: 'eq.' + B.limpa(body.id, 60), select: '*' });
  if (!k) return { erro: 'Cancelamento não encontrado.', status: 404 };
  const c = ctx.cPor[k.cliente_id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  if (eu.nivel === 'gestor') return { erro: 'Efetivar, reverter e classificar cancelamento é com o líder ou a Head.', status: 403 };

  if (acao === 'classificar') {
    if (['evitavel', 'nao_evitavel', 'em_analise'].indexOf(body.classificacao) < 0) return { erro: 'Classificação desconhecida.' };
    return { cancelamento: await db.update('op_cancelamentos', { classificacao: body.classificacao, classificado_por: eu.nome, updated_at: B.agora() }, { id: 'eq.' + k.id }) };
  }
  if (k.status !== 'solicitado') return { erro: 'Esse pedido já foi ' + (k.status === 'efetivado' ? 'efetivado' : 'revertido') + '.', status: 409 };
  if (acao === 'reverter') {
    const meu = await db.update('op_cancelamentos', { status: 'revertido', retencao: B.limpa(body.retencao, 800) || k.retencao, updated_at: B.agora() }, { id: 'eq.' + k.id, status: 'eq.solicitado' });
    if (!meu) return { erro: 'Esse pedido acabou de ser alterado. Atualize a tela.', status: 409 };
    await B.anota(ctx, c, 'cancelamento_revertido', { quem: eu.nome, obs: body.retencao, dados: { cancelamento_id: k.id } });
    if (c.saude === 'cancelamento') { await db.update('op_clientes', { saude: 'atencao', updated_at: B.agora() }, { id: 'eq.' + c.id }); await B.anota(ctx, c, 'saude', { de: 'cancelamento', para: 'atencao', quem: eu.nome, dados: { motivo: 'Cliente retido' } }); }
    return { cancelamento: meu };
  }
  if (acao !== 'efetivar') return { erro: 'Ação desconhecida.' };
  const dia = body.efetivo_em || k.efetivo_em || ctx.hoje;
  if (!B.eData(dia) || dia > ctx.hoje) return { erro: 'A data de encerramento não pode ser no futuro. Efetive quando o contrato realmente encerrar.' };
  if (k.tipo === 'total') { const e = B.dataPossivel(ctx, c, dia); if (e) return { erro: e }; }
  // troca atômica: o pedido só é efetivado uma vez
  const meu = await db.update('op_cancelamentos', { status: 'efetivado', efetivo_em: dia, updated_at: B.agora() }, { id: 'eq.' + k.id, status: 'eq.solicitado' });
  if (!meu) return { erro: 'Esse pedido acabou de ser alterado. Atualize a tela.', status: 409 };
  if (k.tipo === 'parcial') {
    const fica = (c.produtos || []).filter(function (p) { return (k.produtos || []).indexOf(p) < 0; });
    await db.update('op_clientes', { produtos: fica, updated_at: B.agora() }, { id: 'eq.' + c.id });
    await B.anota(ctx, c, 'reducao', { quem: eu.nome, obs: k.observacao, quando: B.carimbo(dia), valor: k.valor_centavos, dados: { cancelamento_id: k.id, motivo: k.motivo, produtos: k.produtos || [] } });
    return { cancelamento: meu, cliente_segue_ativo: true };
  }
  const de = c.status;
  await db.update('op_clientes', { status: 'cancelado', cancelado_em: dia, updated_at: B.agora() }, { id: 'eq.' + c.id });
  await B.anota(ctx, c, 'cancelamento', { de: de, para: 'cancelado', quem: eu.nome, obs: k.observacao, quando: B.carimbo(dia), valor: k.valor_centavos, dados: { cancelamento_id: k.id, motivo: k.motivo } });
  c.status = 'cancelado';
  // o que estava em aberto para esse cliente se encerra junto
  try { await db.update('op_renovacoes', { status: 'nao_renovado', concluida_em: dia, updated_at: B.agora(), atualizado_por: 'cancelamento' }, { cliente_id: 'eq.' + c.id, status: 'in.(' + P.REN_ABERTAS.join(',') + ')' }); } catch (e) { /* sem renovação aberta */ }
  try { await db.update('op_onboardings', { situacao: 'cancelado', updated_at: B.agora() }, { cliente_id: 'eq.' + c.id, situacao: 'in.(a_iniciar,em_andamento)' }); } catch (e) { /* sem onboarding aberto */ }
  return { cancelamento: meu };
}

/* ---------------- ANÁLISE DE CHURN ---------------- */
async function churn(params, eu, ctx) {
  const p = P.periodo(Object.assign({ periodo: 'mes' }, params)), f = P.filtra(ctx, eu, params);
  const m = B.movimentos(ctx, f.clientes, p.de, p.ate_conta, f.escopo);
  const todos = await B.tudo('op_cancelamentos', { order: 'created_at.desc' });
  const porId = {}; todos.forEach(function (k) { porId[k.id] = k; });
  const meus = todos.filter(function (k) { const c = ctx.cPor[k.cliente_id]; return c && eu.ve(c) && (!f.gestor_id || (k.gestor_id || c.gestor_id) === f.gestor_id) && (!f.lider_id || k.lider_id === f.lider_id || (ctx.gPor[c.gestor_id] || {}).lider_id === f.lider_id); });
  const noPeriodo = function (k) { return k.status === 'efetivado' && k.efetivo_em >= p.de && k.efetivo_em <= p.ate; };
  const totais = meus.filter(function (k) { return k.tipo === 'total' && noPeriodo(k); }), parciais = meus.filter(function (k) { return k.tipo === 'parcial' && noPeriodo(k); });
  const hoje = ctx.hoje, conta = function (de) { return B.movimentos(ctx, f.clientes, de, hoje, f.escopo).churn.length; };
  const churnBase = m.churn.filter(function (x) { return x.da_base; });
  const ind = { churn: m.churn.length, da_base: churnBase.length, entrou_e_saiu: m.churn.length - churnBase.length, base_ini: m.base_ini.length, taxa: P.pct(churnBase.length, m.base_ini.length), meta: ctx.cfg.metas.churn,
    semana: conta(B.segundaDe(hoje)), mes: conta(hoje.slice(0, 8) + '01'), ano: conta(hoje.slice(0, 4) + '-01-01'), parciais: parciais.length, pedidos_abertos: meus.filter(function (k) { return k.status === 'solicitado'; }).length,
    permanencia_media_dias: totais.length ? Math.round(totais.reduce(function (s, k) { return s + (Number(k.permanencia_dias) || 0); }, 0) / totais.length) : null,
    precoce: { d30: totais.filter(function (k) { return k.permanencia_dias != null && k.permanencia_dias <= 30; }).length, d60: totais.filter(function (k) { return k.permanencia_dias != null && k.permanencia_dias <= 60; }).length, d90: totais.filter(function (k) { return k.permanencia_dias != null && k.permanencia_dias <= 90; }).length },
    classificacao: { evitavel: totais.filter(function (k) { return k.classificacao === 'evitavel'; }).length, nao_evitavel: totais.filter(function (k) { return k.classificacao === 'nao_evitavel'; }).length, em_analise: totais.filter(function (k) { return k.classificacao === 'em_analise'; }).length } };
  if (eu.financeiro) {
    const soma = function (l) { return l.reduce(function (s, k) { return s + (Number(k.valor_centavos) || 0); }, 0); }, comValor = totais.filter(function (k) { return k.valor_centavos != null; });
    ind.mrr_perdido_centavos = soma(totais) + soma(parciais); ind.mrr_perdido_parcial_centavos = soma(parciais); ind.ticket_perdido_centavos = comValor.length ? Math.round(soma(comValor) / comValor.length) : null; ind.sem_valor = totais.length - comValor.length;
    const mesIni = await B.mensalidadesDoMes(B.maisDias(p.de, -1)), mrrIni = B.somaMrr(m.base_ini, mesIni);
    ind.taxa_receita = mrrIni.centavos ? P.pct(soma(totais.filter(function (k) { return churnBase.some(function (x) { return x.cliente.id === k.cliente_id; }); })), mrrIni.centavos) : null;
  }
  const agrupa = function (lista, chave) {
    const g = {};
    lista.forEach(function (k) { [].concat(chave(k)).forEach(function (n) { n = n || '(não informado)'; g[n] = g[n] || { nome: n, quantidade: 0, valor_centavos: 0 }; g[n].quantidade++; g[n].valor_centavos += Number(k.valor_centavos) || 0; }); });
    return Object.keys(g).map(function (n) { return eu.financeiro ? g[n] : { nome: g[n].nome, quantidade: g[n].quantidade }; }).sort(function (a, b) { return b.quantidade - a.quantidade; });
  };
  const nomeProd = function (p2) { return (ctx.cfg.produtos.filter(function (x) { return x.chave === p2; })[0] || { nome: p2 }).nome; };
  const cli = function (k) { return ctx.cPor[k.cliente_id] || {}; };
  const paraTela = function (k) {
    const c = cli(k), t = { id: k.id, cliente_id: k.cliente_id, cliente: c.nome || '(cliente removido)', tipo: k.tipo, status: k.status, solicitado_em: k.solicitado_em, efetivo_em: k.efetivo_em, motivo: k.motivo, motivo2: k.motivo2 || '',
      retencao: k.retencao || '', recuperavel: k.recuperavel, classificacao: k.classificacao, classificado_por: k.classificado_por || '', produtos: (k.produtos || []).map(nomeProd), permanencia_dias: k.permanencia_dias,
      gestor: (ctx.gPor[k.gestor_id] || {}).nome || '—', lider: (ctx.ePor[k.lider_id] || {}).nome || '—', closer: k.closer || '', sdr: k.sdr || '', observacao: k.observacao || '', criado_por: k.criado_por || '' };
    if (eu.financeiro) t.valor_centavos = k.valor_centavos == null ? null : Number(k.valor_centavos);
    return t;
  };
  return { periodo: p, indicadores: ind,
    por: { motivo: agrupa(totais, function (k) { return k.motivo; }), gestor: agrupa(totais, function (k) { return (ctx.gPor[k.gestor_id] || {}).nome; }), lider: agrupa(totais, function (k) { return (ctx.ePor[k.lider_id] || {}).nome; }),
      produto: agrupa(totais.concat(parciais), function (k) { return (k.produtos || []).length ? k.produtos.map(nomeProd) : ['(sem produto informado)']; }), nicho: agrupa(totais, function (k) { return cli(k).nicho || cli(k).categoria; }),
      closer: agrupa(totais, function (k) { return k.closer; }), sdr: agrupa(totais, function (k) { return k.sdr; }), origem: agrupa(totais, function (k) { return cli(k).origem; }) },
    pedidos: meus.filter(function (k) { return k.status === 'solicitado'; }).map(paraTela), cancelamentos: meus.filter(function (k) { return k.status !== 'solicitado' && (noPeriodo(k) || (k.status === 'revertido' && k.solicitado_em >= p.de)); }).map(paraTela),
    motivos: ctx.cfg.motivos_churn, pode_decidir: eu.nivel !== 'gestor' && eu.mexer };
}

/* ---------------- CLIENTES EM RISCO ---------------- */
async function riscos(eu, ctx) {
  const mens = eu.financeiro ? await B.mensalidades() : null;
  const vivos = ctx.clientes.filter(function (c) { return eu.ve(c) && c.status !== 'cancelado' && c.status !== 'flopado'; });
  const emRisco = vivos.filter(function (c) { return (c.saude || 'saudavel') !== 'saudavel'; });
  const conta = {}; B.SAUDE.forEach(function (s) { conta[s] = vivos.filter(function (c) { return (c.saude || 'saudavel') === s; }).length; });
  const saida = { contagem: conta, total: vivos.length, criticos_sem_plano: emRisco.filter(function (c) { return (c.saude === 'critico' || c.saude === 'cancelamento') && !((c.risco || {}).plano); }).length,
    clientes: emRisco.map(function (c) { return B.paraTela(ctx, c, mens, eu); }).sort(function (a, b) { return B.SAUDE.indexOf(b.saude) - B.SAUDE.indexOf(a.saude); }),
    todos: vivos.map(function (c) { return { id: c.id, nome: c.nome, gestor: (ctx.gPor[c.gestor_id] || {}).nome || '—', saude: c.saude || 'saudavel' }; }), motivos: ctx.cfg.motivos_risco, saudes: B.SAUDE.map(function (s) { return { chave: s, nome: B.SAUDE_NOME[s] }; }) };
  if (mens) {
    saida.em_risco_centavos = B.somaMrr(emRisco, mens).centavos;
    // o Financeiro já sabe quem está em atraso: vira sinal de atenção, sem ninguém digitar
    saida.em_atraso = vivos.filter(function (c) { const v = c.customer_id && mens[c.customer_id]; return v && v.status === 'inadimplente' && (c.saude || 'saudavel') === 'saudavel'; }).map(function (c) { return { id: c.id, nome: c.nome, gestor: (ctx.gPor[c.gestor_id] || {}).nome || '—' }; });
  }
  return saida;
}
async function salvaRisco(body, eu, ctx) {
  const c = ctx.cPor[body.id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  if (c.status === 'cancelado' || c.status === 'flopado') return { erro: 'Esse cliente está cancelado.' };
  const saude = body.saude === undefined ? (c.saude || 'saudavel') : String(body.saude);
  if (B.SAUDE.indexOf(saude) < 0) return { erro: 'Classificação de saúde desconhecida.' };
  const antes = c.risco || {}, r = Object.assign({}, antes);
  if (body.motivos !== undefined) r.motivos = (Array.isArray(body.motivos) ? body.motivos : []).map(function (m) { return B.limpa(m, 80); }).filter(Boolean).slice(0, 10);
  for (const k of ['responsavel', 'status_recuperacao']) if (body[k] !== undefined) r[k] = B.limpa(body[k], 120);
  for (const k of ['plano', 'observacao']) if (body[k] !== undefined) r[k] = B.limpa(body[k], 1500);
  for (const k of ['prazo', 'proximo_contato', 'ultima_interacao']) { if (body[k] === undefined) continue; if (body[k] && !B.eData(body[k])) return { erro: 'Data inválida.' }; r[k] = body[k] || null; }
  if (saude !== 'saudavel' && !(r.motivos || []).length) return { erro: 'Marque pelo menos um motivo do risco.' };
  if ((saude === 'critico') && !r.responsavel) return { erro: 'Cliente crítico precisa de um responsável pela retenção.' };
  r.atualizado_em = B.agora(); r.atualizado_por = eu.nome;
  const row = await db.update('op_clientes', { saude: saude, risco: saude === 'saudavel' ? null : r, updated_at: B.agora() }, { id: 'eq.' + c.id });
  if (saude !== (c.saude || 'saudavel')) await B.anota(ctx, c, 'saude', { de: c.saude || 'saudavel', para: saude, quem: eu.nome, obs: r.observacao, dados: { motivo: (r.motivos || []).join(', '), motivos: r.motivos || [] } });
  return { cliente: { id: row.id, saude: row.saude, risco: row.risco } };
}

/* ---------------- PLANOS DE AÇÃO ---------------- */
async function salvaPlano(body, eu, ctx) {
  body = body || {};
  const antes = body.id ? await db.selectOne('op_planos', { id: 'eq.' + B.limpa(body.id, 60), select: '*' }) : null;
  if (body.id && !antes) return { erro: 'Plano não encontrado.', status: 404 };
  if ((antes ? antes.origem : (body.origem || 'head')) === 'head' && eu.nivel !== 'tudo') return { erro: 'Os planos de ação da Head são criados pela Head ou pela diretoria.', status: 403 };
  const campos = { updated_at: B.agora() };
  if (!antes || body.problema !== undefined) { campos.problema = B.limpa(body.problema, 400); if (!campos.problema) return { erro: 'Descreva o problema identificado.' }; }
  for (const k of ['acao', 'resultado_esperado', 'resultado']) if (body[k] !== undefined) campos[k] = B.limpa(body[k], 1500) || null;
  if (body.responsavel !== undefined) campos.responsavel = B.limpa(body.responsavel, 120) || null;
  if (body.prioridade !== undefined) { if (['alta', 'media', 'baixa'].indexOf(body.prioridade) < 0) return { erro: 'Prioridade desconhecida.' }; campos.prioridade = body.prioridade; }
  if (body.prazo !== undefined) { if (body.prazo && !B.eData(body.prazo)) return { erro: 'Prazo inválido.' }; campos.prazo = body.prazo || null; }
  if (body.status !== undefined) { if (['aberto', 'andamento', 'concluido', 'cancelado'].indexOf(body.status) < 0) return { erro: 'Situação desconhecida.' }; campos.status = body.status; }
  if (antes) {
    const mudou = Object.keys(campos).filter(function (k) { return k !== 'updated_at' && String(antes[k] == null ? '' : antes[k]) !== String(campos[k] == null ? '' : campos[k]); });
    if (mudou.length) campos.historico = (antes.historico || []).concat([{ em: B.agora(), quem: eu.nome, mudou: mudou.map(function (k) { return { campo: k, de: antes[k], para: campos[k] }; }) }]).slice(-60);
    return { plano: await db.update('op_planos', campos, { id: 'eq.' + antes.id }) };
  }
  if (body.cliente_id) { const c = ctx.cPor[body.cliente_id]; if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 }; campos.cliente_id = c.id; }
  campos.origem = ['head', 'risco', 'fechamento'].indexOf(body.origem) >= 0 ? body.origem : 'head';
  campos.criado_por = eu.nome; campos.historico = [{ em: B.agora(), quem: eu.nome, mudou: [{ campo: 'criado' }] }];
  return { plano: await db.insert('op_planos', campos) };
}

/* ---------------- FECHAMENTO SEMANAL ---------------- */
// Os números da semana de um conjunto de carteiras — os MESMOS que aparecem no painel, tirados do histórico.
function numerosDaSemana(ctx, renovs, escopo, semana) {
  const fim = B.maisDias(semana, 6), ate = fim > ctx.hoje ? ctx.hoje : fim, m = B.movimentos(ctx, ctx.clientes, semana, ate, escopo);
  const f = { clientes: ctx.clientes, escopo: escopo }, r = P.renovacoesEm(renovs, f, ctx, semana, fim), prox = P.renovacoesEm(renovs, f, ctx, B.maisDias(semana, 7), B.maisDias(semana, 13));
  const nomes = function (l) { return l.map(function (x) { return (x.cliente || x).nome; }); };
  const risco = ctx.clientes.filter(function (c) { return c.status !== 'cancelado' && c.status !== 'flopado' && (c.saude || 'saudavel') !== 'saudavel' && escopo(c.gestor_id, B.agora()); });
  return { ativos_inicio: m.base_ini.length, novos: m.novos.length, transferencias_recebidas: m.transf_in.length, transferencias_realizadas: m.transf_out.length, elegiveis_renovacao: r.elegiveis.length, renovados: r.renovadas.length,
    cancelados: m.churn.length, suspensos: m.suspensos.length, reativados: m.reativados.length + m.retomados.length, ativos_fim: m.base_fim.length, ajuste: m.ajuste, em_risco: risco.length, renovacoes_proxima_semana: prox.elegiveis.length,
    nomes: { novos: nomes(m.novos), recebidos: nomes(m.transf_in), transferidos: nomes(m.transf_out), cancelados: nomes(m.churn), reativados: nomes(m.reativados.concat(m.retomados)), em_risco: nomes(risco),
      renovados: r.renovadas.map(function (x) { return (ctx.cPor[x.cliente_id] || {}).nome; }), a_renovar: prox.elegiveis.map(function (x) { return (ctx.cPor[x.cliente_id] || {}).nome; }) },
    calculado_em: B.agora(), ate: ate };
}
const TEXTO_GESTOR = ['dificuldades', 'atencao', 'problemas', 'acoes', 'pendencias', 'estrategia', 'solicitacoes'];
const TEXTO_LIDER = ['analise', 'gargalos', 'prioridades'];
function limpaTexto(body, campos) { const t = {}; campos.forEach(function (k) { if (body && body[k] !== undefined) t[k] = String(body[k] == null ? '' : body[k]).trim().slice(0, 3000); }); return t; }

async function fechamentos(params, eu, ctx) {
  const atual = B.segundaDe(ctx.hoje), semana = B.eData(params.semana) ? B.segundaDe(params.semana) : atual;
  if (semana > atual) return { erro: 'Essa semana ainda não começou.' };
  const r = await Promise.all([B.tudo('op_renovacoes', { order: 'vence_em.asc' }), db.select('op_fechamentos', { semana: 'eq.' + semana, select: '*' })]);
  const linhas = r[1], renovs = r[0], fimTs = B.maisDias(semana, 6) + 'T23:59:59Z';
  const acha = function (nivel, dono) { return linhas.filter(function (x) { return x.nivel === nivel && x.dono_id === dono; })[0] || null; };
  const monta = function (linha, nivel, dono, nome, escopo, liderId) {
    const enviada = linha && linha.status !== 'preenchendo' && linha.status !== 'correcao';
    return { id: linha ? linha.id : null, nivel: nivel, dono_id: dono, nome: nome, lider_id: liderId || null, status: linha ? linha.status : 'nao_iniciado',
      status_nome: nivel === 'gestor' ? P.FECH_NOME[linha ? linha.status : 'nao_iniciado'] : ({ preenchendo: 'Em preenchimento', enviado: 'Aguardando Head', correcao: 'Correção solicitada', aprovado: 'Aprovado pela Head', finalizado: 'Finalizado' }[linha ? linha.status : ''] || 'Não iniciado'),
      // enviado = a fotografia guardada; ainda aberto = os números ao vivo
      numeros: enviada && linha.numeros ? linha.numeros : numerosDaSemana(ctx, renovs, escopo, semana), fotografia: !!(enviada && linha.numeros), texto: linha ? linha.texto || {} : {}, parecer: linha ? linha.parecer || {} : {},
      versao: linha ? linha.versao : 0, versoes_anteriores: linha ? (linha.historico || []).length : 0, enviado_em: linha ? linha.enviado_em : null, enviado_por: linha ? linha.enviado_por : null, validado_em: linha ? linha.validado_em : null, validado_por: linha ? linha.validado_por : null };
  };
  const gs = ctx.gestores.filter(function (g) { return g.ativo !== false && eu.gestores[g.id]; });
  const deGestores = gs.map(function (g) { const l = acha('gestor', g.id); return monta(l, 'gestor', g.id, g.nome, function (x) { return x === g.id; }, l ? l.lider_id : B.liderEm(ctx, g.id, fimTs)); });
  const lids = ctx.lideres.filter(function (l) { return l.ativo !== false && (eu.nivel === 'tudo' || l.id === eu.lider_id); });
  const deLideres = eu.nivel === 'gestor' ? [] : lids.map(function (l) {
    const linha = monta(acha('lider', l.id), 'lider', l.id, l.nome, function (g, ts) { return !!g && B.liderEm(ctx, g, ts) === l.id; });
    const time = deGestores.filter(function (x) { return x.lider_id === l.id; });
    linha.equipe = { gestores: time.length, aprovados: time.filter(function (x) { return x.status === 'aprovado'; }).length, aguardando: time.filter(function (x) { return x.status === 'enviado'; }).length, pendentes: time.filter(function (x) { return ['nao_iniciado', 'preenchendo', 'correcao'].indexOf(x.status) >= 0; }).length };
    return linha;
  });
  const daHead = eu.nivel === 'tudo' ? monta(acha('head', B.ZERO), 'head', B.ZERO, 'Operação inteira', B.TODOS) : null;
  if (daHead) daHead.lideres = { total: deLideres.length, aprovados: deLideres.filter(function (x) { return x.status === 'aprovado'; }).length, aguardando: deLideres.filter(function (x) { return x.status === 'enviado'; }).length };
  return { semana: semana, semana_fim: B.maisDias(semana, 6), atual: semana === atual, anterior: B.maisDias(semana, -7), proxima: semana < atual ? B.maisDias(semana, 7) : null, dia_do_fechamento: ctx.cfg.fechamento_dia,
    gestores: deGestores, lideres: deLideres, head: daHead, eu: { nivel: eu.nivel, gestor_id: eu.gestor_id, lider_id: eu.lider_id, head: eu.head || eu.nivel === 'tudo', mexer: eu.mexer } };
}
async function salvaFechamento(body, eu, ctx) {
  body = body || {};
  const acao = String(body.acao || 'salvar'), nivel = ['gestor', 'lider', 'head'].indexOf(body.nivel) >= 0 ? body.nivel : 'gestor';
  const semana = B.eData(body.semana) ? B.segundaDe(body.semana) : B.segundaDe(ctx.hoje);
  if (semana > B.segundaDe(ctx.hoje)) return { erro: 'Essa semana ainda não começou.' };
  const dono = nivel === 'head' ? B.ZERO : String(body.dono_id || '');
  let nome, escopo, liderId = null, podePreencher, podeValidar;
  const fimTs = B.maisDias(semana, 6) + 'T23:59:59Z';
  if (nivel === 'gestor') {
    const g = ctx.gPor[dono];
    if (!g || !eu.gestores[g.id]) return { erro: 'Gestor não encontrado.', status: 404 };
    nome = g.nome; escopo = function (x) { return x === g.id; }; liderId = B.liderEm(ctx, g.id, fimTs);
    podePreencher = true;                                                   // o próprio gestor, o líder dele ou a Head (em nome dele)
    podeValidar = eu.nivel === 'tudo' || (eu.nivel === 'lider' && eu.lider_id === (g.lider_id || null));
  } else if (nivel === 'lider') {
    const l = ctx.ePor[dono];
    if (!l || l.papel !== 'lider' || (eu.nivel !== 'tudo' && eu.lider_id !== l.id)) return { erro: 'Líder não encontrado.', status: 404 };
    nome = l.nome; escopo = function (g, ts) { return !!g && B.liderEm(ctx, g, ts) === l.id; };
    podePreencher = eu.nivel === 'tudo' || eu.lider_id === l.id; podeValidar = eu.nivel === 'tudo';
  } else {
    if (eu.nivel !== 'tudo') return { erro: 'O fechamento da operação é da Head.', status: 403 };
    nome = 'Operação inteira'; escopo = B.TODOS; podePreencher = podeValidar = true;
  }
  let linha = await db.selectOne('op_fechamentos', { semana: 'eq.' + semana, nivel: 'eq.' + nivel, dono_id: 'eq.' + dono, select: '*' });
  const campos = nivel === 'gestor' ? TEXTO_GESTOR : TEXTO_LIDER;
  const cria = async function (extra) {
    try { return await db.insert('op_fechamentos', Object.assign({ semana: semana, nivel: nivel, dono_id: dono, dono_nome: nome, lider_id: liderId, status: 'preenchendo', texto: {}, parecer: {} }, extra)); }
    catch (e) { return await db.selectOne('op_fechamentos', { semana: 'eq.' + semana, nivel: 'eq.' + nivel, dono_id: 'eq.' + dono, select: '*' }); }   // duas pessoas abriram juntas
  };

  if (acao === 'salvar' || acao === 'enviar' || acao === 'finalizar') {
    if (!podePreencher) return { erro: 'Você não pode preencher esse fechamento.', status: 403 };
    if (linha && ['enviado', 'aprovado', 'finalizado'].indexOf(linha.status) >= 0) return { erro: 'Esse fechamento já foi enviado. Para mudar, quem valida precisa pedir correção.', status: 409 };
    const texto = Object.assign({}, linha ? linha.texto || {} : {}, limpaTexto(body.texto, campos));
    if (!linha) linha = await cria({ texto: texto });
    if (acao === 'salvar') return { fechamento: await db.update('op_fechamentos', { texto: texto, updated_at: B.agora() }, { id: 'eq.' + linha.id }) };
    if (acao === 'finalizar' && nivel !== 'head') return { erro: 'Só o fechamento da operação é finalizado.' };
    if (acao === 'enviar' && nivel === 'head') return { erro: 'O fechamento da operação é finalizado, não enviado.' };
    // ENVIO: os números são fotografados agora, do histórico. Ninguém digita número.
    const renovs = await B.tudo('op_renovacoes', { order: 'vence_em.asc' }), numeros = numerosDaSemana(ctx, renovs, escopo, semana);
    if (nivel !== 'gestor') {
      const filhos = await db.select('op_fechamentos', { semana: 'eq.' + semana, nivel: 'eq.' + (nivel === 'lider' ? 'gestor' : 'lider'), select: 'dono_id,dono_nome,status,lider_id' });
      const meus = nivel === 'lider' ? filhos.filter(function (x) { return x.lider_id === dono; }) : filhos;
      numeros.consolidado = { recebidos: meus.length, aprovados: meus.filter(function (x) { return x.status === 'aprovado'; }).length, pendentes: meus.filter(function (x) { return x.status !== 'aprovado'; }).map(function (x) { return x.dono_nome; }) };
    }
    const patch = { texto: texto, numeros: numeros, status: nivel === 'head' ? 'finalizado' : 'enviado', enviado_em: B.agora(), enviado_por: eu.nome, updated_at: B.agora() };
    if (nivel === 'head') { patch.validado_em = B.agora(); patch.validado_por = eu.nome; }
    // reenviado depois de uma correção: é uma versão NOVA; a anterior fica guardada
    if (linha.numeros) { patch.versao = (Number(linha.versao) || 1) + 1; patch.historico = (linha.historico || []).concat([{ versao: linha.versao, numeros: linha.numeros, texto: linha.texto, parecer: linha.parecer, enviado_em: linha.enviado_em, enviado_por: linha.enviado_por, guardado_em: B.agora() }]).slice(-20); }
    const meu = await db.update('op_fechamentos', patch, { id: 'eq.' + linha.id, status: 'eq.' + linha.status });
    if (!meu) return { erro: 'Esse fechamento acabou de ser alterado por outra pessoa. Atualize a tela.', status: 409 };
    return { fechamento: meu };
  }
  if (acao === 'aprovar' || acao === 'corrigir' || acao === 'reabrir') {
    if (!podeValidar || nivel === 'head' && acao !== 'reabrir') return { erro: nivel === 'gestor' ? 'Quem valida o fechamento do gestor é o líder dele (ou a Head).' : 'Quem valida o fechamento do líder é a Head.', status: 403 };
    if (!linha) return { erro: 'Esse fechamento ainda não foi enviado.', status: 409 };
    const obs = B.limpa(body.observacao, 2000);
    if (acao !== 'aprovar' && !obs) return { erro: 'Escreva o que precisa ser corrigido.' };
    const esperado = acao === 'reabrir' ? ['aprovado', 'finalizado'] : ['enviado'];
    if (esperado.indexOf(linha.status) < 0) return { erro: acao === 'reabrir' ? 'Só dá para reabrir um fechamento aprovado ou finalizado.' : 'Esse fechamento não está aguardando validação.', status: 409 };
    const parecer = Object.assign({}, linha.parecer || {}, { observacao: obs || (linha.parecer || {}).observacao || '', por: eu.nome, em: B.agora(), acao: acao });
    const meu = await db.update('op_fechamentos', { status: acao === 'aprovar' ? 'aprovado' : 'correcao', parecer: parecer, validado_em: B.agora(), validado_por: eu.nome, updated_at: B.agora() }, { id: 'eq.' + linha.id, status: 'eq.' + linha.status });
    if (!meu) return { erro: 'Esse fechamento acabou de ser alterado por outra pessoa. Atualize a tela.', status: 409 };
    return { fechamento: meu };
  }
  return { erro: 'Ação desconhecida.' };
}

module.exports = { REN_STATUS, REN_NOME, garanteRenovacoes, renovacoes, salvaRenovacao, salvaCancelamento, churn, riscos, salvaRisco, salvaPlano, numerosDaSemana, fechamentos, salvaFechamento };
