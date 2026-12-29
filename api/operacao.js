// ============================================================
// OPERAÇÃO — a porta das ações op_ (nova Operação) e ob_ (Kanban de
// onboarding).
//
// A Operação inteira é contada a partir do HISTÓRICO (op_eventos):
// cada mudança de um cliente vira um evento com data, e os números
// de qualquer período são remontados andando por esses eventos. As
// regras estão em:
//   _lib/op-base.js      clientes, hierarquia, movimentos, histórico
//   _lib/op-painel.js    indicadores, gestores, lideranças, Head, capacidade
//   _lib/op-retencao.js  renovações, churn, risco, planos, fechamento semanal
//
// O Kanban de onboarding (ob_*) continua aqui, como sempre foi. A
// única novidade: concluir um onboarding ATIVA o cliente na carteira.
// ============================================================
'use strict';

const db = require('./_lib/db');
const u = require('./_lib/util');
const porta = require('./_lib/porta');
const B = require('./_lib/op-base');
const P = require('./_lib/op-painel');
const R = require('./_lib/op-retencao');

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function limpaTexto(v, max) {
  const t = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, max || 160) : '';
}
// hoje em São Paulo — o servidor roda em UTC
function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function eData(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }

// ------------------------------------------------------------
// O PERÍODO
// semana / mes / periodo personalizado — tudo vira {de, ate}.
// ------------------------------------------------------------
function periodoDe(params) {
  const hoje = hojeSP();

  if (params.de && params.ate && eData(params.de) && eData(params.ate)) {
    const de = params.de <= params.ate ? params.de : params.ate;
    const ate = params.de <= params.ate ? params.ate : params.de;
    return { tipo: 'personalizado', de: de, ate: ate, rotulo: brCurta(de) + ' a ' + brCurta(ate) };
  }

  if (params.semana) {
    // 0 = esta semana, 1 = a anterior, e assim por diante.
    const atras = Math.max(0, Math.min(Number(params.semana_atras) || 0, 520));
    const base = new Date(hoje + 'T12:00:00Z');
    base.setUTCDate(base.getUTCDate() - atras * 7);
    // segunda a domingo
    const diaSemana = (base.getUTCDay() + 6) % 7;
    const seg = new Date(base); seg.setUTCDate(seg.getUTCDate() - diaSemana);
    const dom = new Date(seg); dom.setUTCDate(dom.getUTCDate() + 6);
    const de = seg.toISOString().slice(0, 10);
    const ate = dom.toISOString().slice(0, 10);
    return {
      tipo: 'semana', de: de, ate: ate, semana_atras: atras,
      rotulo: atras === 0 ? 'Esta semana' : (atras === 1 ? 'Semana passada' : brCurta(de) + ' a ' + brCurta(ate))
    };
  }

  const ano = Number(params.ano) || Number(hoje.slice(0, 4));
  const mes = Math.min(Math.max(Number(params.mes) || Number(hoje.slice(5, 7)), 1), 12);
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return {
    tipo: 'mes', mes: mes, ano: ano,
    de: ano + '-' + String(mes).padStart(2, '0') + '-01',
    ate: ano + '-' + String(mes).padStart(2, '0') + '-' + String(ultimo).padStart(2, '0'),
    rotulo: MESES[mes - 1] + ' ' + ano
  };
}

function brCurta(iso) {
  const p = String(iso).split('-');
  return p.length === 3 ? p[2] + '/' + p[1] : iso;
}

async function carregaGestores() {
  const lista = await db.select('op_gestores', { order: 'position.asc', select: '*' });
  return lista.sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });
}

async function carteiraViva() {
  return await db.select('op_clientes', { excluido_em: 'is.null', order: 'nome.asc', select: '*' });
}

// ============================================================
// AS AÇÕES DA NOVA OPERAÇÃO
//
// Três conferências, nesta ordem, e todas no servidor:
//   1. o nível e o módulo (feitos pela porta, antes de chegar aqui);
//   2. a HIERARQUIA: gestor só a própria carteira, líder só a equipe;
//   3. o dinheiro: valores só saem para quem enxerga o Financeiro.
// ============================================================
const SO_CONFIG = ['op_gestor_salvar', 'op_gestor_excluir', 'op_equipe_salvar', 'op_equipe_excluir', 'op_config_salvar', 'op_cliente_excluir'];
const ESCREVE = ['op_cliente_salvar', 'op_importar', 'op_movimentar', 'op_upsell', 'op_renovacao_salvar', 'op_cancelamento_salvar', 'op_risco_salvar', 'op_plano_salvar', 'op_fechamento_salvar'].concat(SO_CONFIG);
async function rotaOp(action, c) {
  const res = c.res, params = c.params;
  const diz = function (r) { if (r && r.erro) return u.fail(res, r.status || 400, r.erro); return u.ok(res, r || {}); };
  const escreve = ESCREVE.indexOf(action) >= 0;
  if (escreve && c.req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
  const ctx = await B.carrega(), eu = B.quemSou(c.aberta, ctx);
  if (SO_CONFIG.indexOf(action) >= 0 && !eu.configurar) return u.fail(res, 403, 'Só a administração (Dono, Head ou quem cuida dos Ajustes) pode mudar a estrutura da operação.');
  const body = escreve ? ((await u.readBody(c.req)) || {}) : null;

  if (action === 'op_base') {
    return u.ok(res, { eu: { nome: eu.nome, nivel: eu.nivel, head: eu.head, gestor_id: eu.gestor_id, lider_id: eu.lider_id, financeiro: eu.financeiro, mexer: eu.mexer, configurar: eu.configurar },
      gestores: ctx.gestores.filter(function (g) { return eu.gestores[g.id]; }).map(function (g) { return { id: g.id, nome: g.nome, cor: g.cor, ativo: g.ativo !== false, lider_id: g.lider_id || null, capacidade: g.capacidade }; }),
      lideres: ctx.lideres.map(function (l) { return { id: l.id, nome: l.nome, ativo: l.ativo !== false }; }), heads: ctx.heads.map(function (l) { return { id: l.id, nome: l.nome, ativo: l.ativo !== false }; }),
      produtos: ctx.cfg.produtos, motivos_churn: ctx.cfg.motivos_churn, motivos_risco: ctx.cfg.motivos_risco, metas: ctx.cfg.metas, status_nome: B.STATUS_NOME, saude_nome: B.SAUDE_NOME, hoje: ctx.hoje });
  }
  if (action === 'op_painel') return diz(await P.painel(params, eu, ctx));
  if (action === 'op_detalhe') return diz(await P.detalhe(params, eu, ctx));
  if (action === 'op_gestores') return diz(await P.gestores(eu, ctx));
  if (action === 'op_gestor') return diz(await P.gestor(params, eu, ctx));
  if (action === 'op_lideres') return diz(await P.lideres(params, eu, ctx));
  if (action === 'op_capacidade') return diz(await P.capacidade(eu, ctx));
  if (action === 'op_head') return diz(await P.head(eu, ctx));
  if (action === 'op_cliente') return diz(await B.ficha(params.id, eu, ctx));
  if (action === 'op_clientes') {
    const mens = eu.financeiro ? await B.mensalidades() : null;
    return u.ok(res, { clientes: ctx.clientes.filter(function (x) { return eu.ve(x); }).map(function (x) { return B.paraTela(ctx, x, mens, eu); }) });
  }
  // os clientes do Financeiro que ainda não estão na operação (é daqui que se traz a carteira, sem redigitar)
  if (action === 'op_disponiveis') {
    if (eu.nivel === 'gestor') return u.fail(res, 403, 'Quem distribui clientes é o líder ou a Head.');
    const fin = await B.tudo('finance_customers', { order: 'nome.asc', select: 'id,nome,ativo' }), mens = await B.mensalidades(), desde = await B.primeiraCobranca(), ja = {};
    ctx.clientes.forEach(function (x) { if (x.customer_id) ja[x.customer_id] = true; });
    return u.ok(res, { disponiveis: fin.filter(function (f) { return !ja[f.id]; }).map(function (f) {
      const v = mens[f.id], o = { id: f.id, nome: f.nome, cobranca_recente: !!v, ref: v ? v.ref : null, desde: desde[f.id] || null };
      if (eu.financeiro && v) o.mensalidade_centavos = v.centavos;
      return o;
    }) });
  }
  if (action === 'op_renovacoes') return diz(await R.renovacoes(params, eu, ctx));
  if (action === 'op_churn') return diz(await R.churn(params, eu, ctx));
  if (action === 'op_riscos') return diz(await R.riscos(eu, ctx));
  if (action === 'op_fechamentos') return diz(await R.fechamentos(params, eu, ctx));

  if (!escreve) return u.fail(res, 404, 'Acao desconhecida: ' + action);
  if (!eu.mexer) return u.fail(res, 403, 'O seu acesso é só de consulta.');
  if (action === 'op_gestor_salvar') return diz(await B.salvaGestor(body, eu, ctx));
  if (action === 'op_equipe_salvar') return diz(await B.salvaEquipe(body, eu, ctx));
  if (action === 'op_gestor_excluir') return diz(await B.excluiGestor(body, eu, ctx));
  if (action === 'op_equipe_excluir') return diz(await B.excluiEquipe(body, eu, ctx));
  if (action === 'op_config_salvar') return diz(await B.salvaConfig(body));
  if (action === 'op_cliente_excluir') return diz(await B.excluiCliente(body, eu, ctx));
  if (action === 'op_cliente_salvar') {
    if (!body.id && eu.nivel === 'gestor') return u.fail(res, 403, 'Quem coloca cliente na carteira é o líder ou a Head.');
    return diz(await B.salvaCliente(body, eu, ctx));
  }
  if (action === 'op_importar') {
    if (eu.nivel === 'gestor') return u.fail(res, 403, 'Quem distribui clientes é o líder ou a Head.');
    return diz(await B.importa(body, eu, ctx));
  }
  if (action === 'op_movimentar') return diz(await B.movimenta(body, eu, ctx));
  if (action === 'op_upsell') return diz(await B.upsell(body, eu, ctx));
  if (action === 'op_renovacao_salvar') return diz(await R.salvaRenovacao(body, eu, ctx));
  if (action === 'op_cancelamento_salvar') return diz(await R.salvaCancelamento(body, eu, ctx));
  if (action === 'op_risco_salvar') return diz(await R.salvaRisco(body, eu, ctx));
  if (action === 'op_plano_salvar') return diz(await R.salvaPlano(body, eu, ctx));
  if (action === 'op_fechamento_salvar') return diz(await R.salvaFechamento(body, eu, ctx));
  return u.fail(res, 404, 'Acao desconhecida: ' + action);
}

// ============================================================
module.exports = async function handler(req, res) {
  u.setBaseFromReq(req);
  const url = new URL(req.url, 'http://x');
  const action = url.searchParams.get('action') || '';
  const params = Object.fromEntries(url.searchParams.entries());

  try {
    const aberta = await porta.abrir(req, res, action);
    if (!aberta) return;
    const quem = (aberta.session && aberta.session.nome) || aberta.papel;

    // ---------------------------------------------- a nova Operação
    // Performance, gestores, lideranças, Head, capacidade, renovações,
    // churn, clientes em risco e fechamento semanal. As regras moram em
    // _lib/op-base.js, _lib/op-painel.js e _lib/op-retencao.js; aqui é
    // só a porta (e a conferência de quem pode o quê).
    if (action.indexOf('op_') === 0) return await rotaOp(action, { req: req, res: res, params: params, aberta: aberta });

    // ============================================================
    // ONBOARDING
    //
    // A SITUACAO e o que a equipe decide: a iniciar, em andamento,
    // concluido. As colunas de PRAZO (atrasado, a vencer, em dia)
    // nao sao status: sao contas feitas com a data de hoje. Guardar
    // "atrasado" no banco daria errado no dia seguinte.
    //
    // Como as colunas se sobrepoem, cada card cai em UMA so, nesta
    // ordem de prioridade:
    //   1 concluido no mes · 2 a iniciar · 3 atrasado
    //   4 a vencer em 7 dias · 5 em dia · 6 em andamento (sem prazo)
    // ============================================================
    if (action === 'ob_lista') {
      const gestores = await carregaGestores();
      const porG = {};
      gestores.forEach(function (g) { porG[g.id] = g; });

      const clientes = await carteiraViva();
      const porC = {};
      clientes.forEach(function (c) { porC[c.id] = c; });

      const linhas = await db.select('op_onboardings', { order: 'created_at.desc', select: '*' });

      // o mes de referencia das "concluidas no mes"
      const ref = periodoDe(params);
      const hoje = hojeSP();
      const em7 = new Date(hoje + 'T12:00:00Z');
      em7.setUTCDate(em7.getUTCDate() + 7);
      const limite7 = em7.toISOString().slice(0, 10);

      const lista = linhas.map(function (o) {
        const c = porC[o.cliente_id];
        const g = porG[o.gestor_id];
        const atrasado = o.situacao === 'em_andamento' && !!o.prazo && o.prazo < hoje;

        let coluna;
        if (o.situacao === 'concluido') {
          coluna = (o.concluido_em && o.concluido_em >= ref.de && o.concluido_em <= ref.ate)
            ? 'concluidos_mes' : 'fora_do_mes';
        } else if (o.situacao === 'cancelado') {
          coluna = 'fora_do_mes';
        } else if (o.situacao === 'a_iniciar') {
          coluna = 'a_iniciar';
        } else if (atrasado) {
          coluna = 'atrasados';
        } else if (o.prazo && o.prazo <= limite7) {
          coluna = 'a_vencer';
        } else if (o.prazo) {
          coluna = 'em_dia';
        } else {
          coluna = 'em_andamento';
        }

        return {
          id: o.id,
          cliente_id: o.cliente_id,
          cliente: c ? c.nome : '(cliente removido)',
          categoria: c ? (c.categoria || '') : '',
          gestor_id: o.gestor_id, gestor: g ? g.nome : '—', cor: g ? g.cor : 'azul',
          situacao: o.situacao,
          situacao_nome: { a_iniciar: 'A iniciar', em_andamento: 'Em andamento',
            concluido: 'Concluído', cancelado: 'Cancelado' }[o.situacao] || o.situacao,
          inicio_previsto: o.inicio_previsto, iniciado_em: o.iniciado_em,
          prazo: o.prazo, concluido_em: o.concluido_em,
          observacao: o.observacao || '',
          criado_em: o.created_at,
          atrasado: atrasado,
          dias_para_o_prazo: o.prazo
            ? Math.round((new Date(o.prazo + 'T12:00:00Z') - new Date(hoje + 'T12:00:00Z')) / 86400000)
            : null,
          coluna: coluna
        };
      });

      // Clientes que ainda nao tem onboarding aberto — e dessa lista
      // que sai o seletor do botao "Iniciar Onboarding", para nao
      // cadastrar o mesmo cliente duas vezes.
      const ocupados = {};
      linhas.forEach(function (o) {
        if (o.situacao === 'a_iniciar' || o.situacao === 'em_andamento') ocupados[o.cliente_id] = true;
      });

      return u.ok(res, {
        onboardings: lista,
        colunas: [
          { chave: 'em_andamento', nome: 'Em andamento' },
          { chave: 'atrasados', nome: 'Atrasados' },
          { chave: 'concluidos_mes', nome: 'Concluídos no mês' },
          { chave: 'em_dia', nome: 'Em dia' },
          { chave: 'a_vencer', nome: 'A vencer em 7 dias' },
          { chave: 'a_iniciar', nome: 'A iniciar' }
        ],
        // gestor excluído não aparece para escolher; o nome dele continua nos cartões antigos (porG)
        gestores: gestores.filter(function (g) { return !g.excluido_em; }).map(function (g) { return { id: g.id, nome: g.nome, cor: g.cor }; }),
        disponiveis: clientes.filter(function (c) { return !ocupados[c.id]; })
          .map(function (c) { return { id: c.id, nome: c.nome, gestor_id: c.gestor_id }; }),
        periodo: ref, hoje: hoje
      });
    }

    if (action === 'ob_salvar') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);
      if (!body.cliente_id) return u.fail(res, 400, 'Escolha o cliente.');
      if (!body.gestor_id) return u.fail(res, 400, 'Escolha o gestor responsável.');
      // gestor excluído não recebe onboarding novo (o que já era dele continua editável)
      let gAlvo = null;
      try { gAlvo = await db.selectOne('op_gestores', { id: 'eq.' + body.gestor_id, select: 'id,excluido_em' }); } catch (e) { gAlvo = null; }
      if (!gAlvo) return u.fail(res, 400, 'Escolha o gestor responsável.');

      const campos = {
        cliente_id: body.cliente_id,
        gestor_id: body.gestor_id,
        inicio_previsto: eData(body.inicio_previsto) ? body.inicio_previsto : null,
        prazo: eData(body.prazo) ? body.prazo : null,
        observacao: limpaTexto(body.observacao, 400) || null,
        updated_at: new Date().toISOString()
      };

      if (body.id) {
        const antes = await db.selectOne('op_onboardings', { id: 'eq.' + body.id, select: '*' });
        if (!antes) return u.fail(res, 404, 'Onboarding não encontrado.');
        if (gAlvo.excluido_em && antes.gestor_id !== body.gestor_id) return u.fail(res, 400, 'Esse gestor foi excluído. Escolha outro responsável.');
        const row = await db.update('op_onboardings', campos, { id: 'eq.' + body.id });
        return u.ok(res, { onboarding: row });
      }

      if (gAlvo.excluido_em) return u.fail(res, 400, 'Esse gestor foi excluído. Escolha outro responsável.');

      // Comecar agora ou deixar guardado para comecar depois.
      const jaComeca = body.iniciar === true || body.iniciar === 'true';
      campos.situacao = jaComeca ? 'em_andamento' : 'a_iniciar';
      if (jaComeca) campos.iniciado_em = hojeSP();
      campos.created_at = new Date().toISOString();

      try {
        const novo = await db.insert('op_onboardings', campos);
        return u.ok(res, { onboarding: novo });
      } catch (e) {
        return u.fail(res, 409, 'Esse cliente já tem um onboarding em aberto.');
      }
    }

    // Mudar a SITUACAO. As colunas de prazo nao entram aqui: elas sao
    // calculadas, e arrastar um card nao pode "desatrasar" nada.
    if (action === 'ob_mover') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);
      const para = String(body.situacao || '').toLowerCase();
      if (['a_iniciar', 'em_andamento', 'concluido', 'cancelado'].indexOf(para) < 0) {
        return u.fail(res, 400, 'Situação desconhecida.');
      }
      const antes = await db.selectOne('op_onboardings', { id: 'eq.' + String(body.id || ''), select: '*' });
      if (!antes) return u.fail(res, 404, 'Onboarding não encontrado.');

      const campos = { situacao: para, updated_at: new Date().toISOString() };
      const hoje = hojeSP();
      if (para === 'em_andamento' && !antes.iniciado_em) campos.iniciado_em = hoje;
      if (para === 'concluido') campos.concluido_em = eData(body.quando) ? body.quando : hoje;
      if (para !== 'concluido') campos.concluido_em = null;
      if (para === 'a_iniciar') campos.iniciado_em = null;

      let row;
      try {
        row = await db.update('op_onboardings', campos, { id: 'eq.' + antes.id });
      } catch (e) {
        return u.fail(res, 409, 'Esse cliente já tem outro onboarding em aberto.');
      }
      // Onboarding concluído = o cliente entra de verdade em operação e
      // passa a contar na carteira do gestor. Só vale para quem estava
      // "em onboarding"; repetir a ação não ativa duas vezes.
      let ativou = false;
      if (para === 'concluido') {
        try { ativou = await B.ativaPeloOnboarding(antes.cliente_id, campos.concluido_em, quem); }
        catch (e) { console.error('[operacao] nao ativou pelo onboarding:', e.message); }
      }
      return u.ok(res, { onboarding: row, cliente_ativado: ativou });
    }

    return u.fail(res, 404, 'Acao desconhecida: ' + action);
  } catch (e) {
    console.error('[operacao]', action, e);
    return u.fail(res, 500, e.message || 'Erro interno');
  }
};

module.exports.periodoDe = periodoDe;
