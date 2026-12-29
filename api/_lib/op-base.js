'use strict';
/* ============================================================
   OPERAÇÃO (Start Intelligence) — a BASE

   Tudo o que as telas da Operação mostram sai de três coisas:

     op_clientes  quem é o cliente e como ele está HOJE
     op_eventos   o que aconteceu com ele, e QUANDO (o histórico)
     op_gestores / op_equipe   quem cuida de quem (a hierarquia)

   O histórico é o coração. "Quantos clientes ativos tínhamos no
   começo da semana?" não se responde olhando o status de hoje: a
   resposta é REMONTADA andando pelos eventos até aquela data. É por
   isso que transferência não muda a base da empresa, renovação não
   cria cliente e o número de qualquer indicador pode ser aberto para
   ver os registros que o compõem.

   Cada evento guarda o gestor e o líder DAQUELE DIA. Trocar um gestor
   de líder depois não reescreve o passado.

   A identidade do cliente vem do Financeiro (finance_customers): o
   mesmo cliente não é cadastrado duas vezes, e a mensalidade é lida
   das cobranças que o Financeiro já lança — ninguém digita de novo.
   ============================================================ */
const db = require('./db');
const perms = require('./perms');

const ZERO = '00000000-0000-0000-0000-000000000000';
const STATUS = ['onboarding', 'ativo', 'suspenso', 'cancelado'];
const STATUS_NOME = { onboarding: 'Em onboarding', ativo: 'Ativo', suspenso: 'Suspenso', cancelado: 'Cancelado' };
const SAUDE = ['saudavel', 'atencao', 'critico', 'cancelamento'];
const SAUDE_NOME = { saudavel: 'Saudável', atencao: 'Em atenção', critico: 'Crítico', cancelamento: 'Solicitou cancelamento' };
const CORES = ['azul', 'laranja', 'verdeagua', 'amarelo', 'magenta', 'verde', 'violeta'];

// Tudo aqui é ponto de partida e pode ser trocado em Operação → Capacidade → Configurações.
const PADRAO = {
  produtos: [
    { chave: 'trafego', nome: 'Gestão de tráfego', recorrente: true },
    { chave: 'social', nome: 'Social Media', recorrente: true },
    { chave: 'crm', nome: 'CRM', recorrente: true },
    { chave: 'ia', nome: 'IA de pré-atendimento', recorrente: true },
    { chave: 'landing', nome: 'Landing Page', recorrente: false },
    { chave: 'site', nome: 'Website', recorrente: false }
  ],
  motivos_churn: ['Falta de resultados', 'Insatisfação com atendimento', 'Insatisfação com comunicação', 'Expectativa comercial desalinhada', 'Dificuldade financeira', 'Preço',
    'Problemas no onboarding', 'Falta de acompanhamento', 'Falta de investimento em anúncios', 'Cliente sem estrutura comercial', 'Migração para concorrente', 'Encerramento das atividades', 'Decisão interna', 'Outros'],
  motivos_risco: ['Insatisfação com resultados', 'Reclamações', 'Dificuldade de comunicação', 'Baixo retorno comercial', 'Campanhas interrompidas', 'Atraso financeiro',
    'Pendências de onboarding', 'Próximo da renovação', 'Falta de interação', 'Intenção de cancelar'],
  // produtos: [] = atende TODOS os clientes ativos. quantidade vazia = conta os colaboradores ativos daquela área.
  departamentos: [
    { chave: 'social', nome: 'Social Media', area: 'Social Media', capacidade: 15, produtos: ['social'], quantidade: null },
    { chave: 'design', nome: 'Designer', area: 'Design', capacidade: 30, produtos: ['social', 'landing', 'site'], quantidade: null },
    { chave: 'cs', nome: 'Customer Success', area: 'Atendimento / CS', capacidade: 50, produtos: [], quantidade: null }
  ],
  lider_capacidade: 10,                 // gestores por líder
  previsao_vendas: null,                // novas vendas previstas para os próximos 30 dias (informado; vazio = não informado)
  metas: { ocupacao_min: 85, ocupacao_max: 95, renovacao: 70, churn: 10 },
  fechamento_dia: 5                     // 1 = segunda … 5 = sexta
};

const agora = function () { return new Date().toISOString(); };
const limpa = function (v, max) { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return t ? t.slice(0, max || 200) : ''; };
const eData = function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(new Date(v + 'T12:00:00Z').getTime()); };
const eUuid = function (v) { return /^[0-9a-f-]{8,40}$/i.test(String(v || '')); };
// Brasil sem horário de verão: Brasília é sempre UTC-3.
function diaSP(ts) { return new Date(new Date(ts).getTime() - 3 * 3600000).toISOString().slice(0, 10); }
function hojeSP() { return diaSP(Date.now()); }
function maisDias(dia, n) { const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function maisMeses(dia, n) {
  const d = new Date(dia + 'T12:00:00Z'), alvo = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(alvo, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
}
function diasEntre(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function segundaDe(dia) { const d = new Date(dia + 'T12:00:00Z'); return maisDias(dia, -((d.getUTCDay() + 6) % 7)); }
// a data escolhida vira carimbo: hoje = agora; dia passado = meio-dia daquele dia (cai no dia certo em Brasília)
function carimbo(dia) { return !eData(dia) || dia >= hojeSP() ? agora() : dia + 'T12:00:00.000Z'; }
const centavos = function (v) { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) : null; };

// O banco devolve no máximo 1000 linhas por pedido: busca em páginas até acabar.
async function tudo(tabela, query) {
  const saida = [];
  for (let pagina = 0; pagina < 60; pagina++) {
    const lote = await db.select(tabela, Object.assign({ select: '*' }, query, { limit: 1000, offset: pagina * 1000 }));
    saida.push.apply(saida, lote);
    if (lote.length < 1000) break;
  }
  return saida;
}

/* ---------------- configuração ---------------- */
async function config() {
  const l = await db.selectOne('settings', { key: 'eq.operacao', select: 'value' });
  const v = (l && l.value) || {};
  const c = Object.assign({}, PADRAO, v);
  c.metas = Object.assign({}, PADRAO.metas, v.metas || {});
  return c;
}
async function salvaConfig(body) {
  body = body || {};
  const atual = await config(), novo = {};
  if (body.produtos !== undefined) {
    const lista = (Array.isArray(body.produtos) ? body.produtos : []).map(function (p) {
      const nome = limpa(p.nome, 60);
      const chave = limpa(p.chave, 30).toLowerCase().replace(/[^a-z0-9_]/g, '') || nome.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
      return { chave: chave, nome: nome, recorrente: p.recorrente !== false };
    }).filter(function (p) { return p.nome && p.chave; });
    if (!lista.length) return { erro: 'Cadastre pelo menos um produto.' };
    if (new Set(lista.map(function (p) { return p.chave; })).size !== lista.length) return { erro: 'Há dois produtos com o mesmo nome.' };
    novo.produtos = lista;
  }
  for (const campo of ['motivos_churn', 'motivos_risco']) {
    if (body[campo] === undefined) continue;
    const lista = (Array.isArray(body[campo]) ? body[campo] : String(body[campo]).split('\n')).map(function (x) { return limpa(x, 80); }).filter(Boolean);
    if (!lista.length) return { erro: 'A lista de motivos não pode ficar vazia.' };
    novo[campo] = Array.from(new Set(lista));
  }
  if (body.departamentos !== undefined) {
    const chavesProd = (novo.produtos || atual.produtos).map(function (p) { return p.chave; });
    const lista = [];
    for (const d of (Array.isArray(body.departamentos) ? body.departamentos : [])) {
      const nome = limpa(d.nome, 60), cap = Math.round(Number(d.capacidade));
      if (!nome) continue;
      if (!(cap >= 1 && cap <= 1000)) return { erro: 'Capacidade inválida em ' + nome + '.' };
      const q = d.quantidade === null || d.quantidade === '' || d.quantidade === undefined ? null : Math.round(Number(d.quantidade));
      if (q !== null && !(q >= 0 && q <= 500)) return { erro: 'Quantidade inválida em ' + nome + '.' };
      lista.push({ chave: limpa(d.chave, 30) || nome.toLowerCase().replace(/[^a-z0-9]+/g, '_'), nome: nome, area: limpa(d.area, 60), capacidade: cap, quantidade: q,
        produtos: (Array.isArray(d.produtos) ? d.produtos : []).filter(function (p) { return chavesProd.indexOf(p) >= 0; }) });
    }
    novo.departamentos = lista;
  }
  if (body.lider_capacidade !== undefined) { const n = Math.round(Number(body.lider_capacidade)); if (!(n >= 1 && n <= 100)) return { erro: 'Capacidade do líder inválida.' }; novo.lider_capacidade = n; }
  if (body.previsao_vendas !== undefined) {
    const vazio = body.previsao_vendas === null || body.previsao_vendas === '';
    const n = Math.round(Number(body.previsao_vendas));
    if (!vazio && !(n >= 0 && n <= 1000)) return { erro: 'Previsão de vendas inválida.' };
    novo.previsao_vendas = vazio ? null : n;
  }
  if (body.fechamento_dia !== undefined) { const n = Math.round(Number(body.fechamento_dia)); if (!(n >= 1 && n <= 7)) return { erro: 'Dia do fechamento inválido.' }; novo.fechamento_dia = n; }
  if (body.metas !== undefined) {
    const m = Object.assign({}, atual.metas);
    for (const k of ['ocupacao_min', 'ocupacao_max', 'renovacao', 'churn']) {
      if (body.metas[k] === undefined) continue;
      const n = Number(body.metas[k]);
      if (!(n >= 0 && n <= 200)) return { erro: 'Meta inválida.' };
      m[k] = n;
    }
    novo.metas = m;
  }
  const l = await db.selectOne('settings', { key: 'eq.operacao', select: 'value' });
  await db.upsert('settings', { key: 'operacao', value: Object.assign({}, (l && l.value) || {}, novo) }, 'key');
  return { config: await config() };
}

/* ---------------- carregar o retrato da operação ---------------- */
async function carrega() {
  const r = await Promise.all([
    db.select('op_gestores', { order: 'position.asc', select: '*' }),
    db.select('op_equipe', { order: 'position.asc', select: '*' }),
    tudo('op_clientes', { excluido_em: 'is.null', order: 'nome.asc' }),
    tudo('op_eventos', { order: 'quando.asc' }),
    db.select('op_gestor_lideres', { order: 'desde.asc', select: '*' }),
    config()
  ]);
  // Gestor EXCLUÍDO sai de ctx.gestores (telas, listas de escolha, capacidade), mas continua em ctx.gPor:
  // é por ali que o histórico (cancelamentos, fechamentos, eventos antigos) ainda mostra o nome dele.
  const ctx = { gestores: r[0].filter(function (g) { return !g.excluido_em; }), equipe: r[1], clientes: r[2], historicoLider: r[4], cfg: r[5], gPor: {}, ePor: {}, cPor: {}, evPor: {}, hoje: hojeSP() };
  ctx.gestores.sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });
  r[0].forEach(function (g) { ctx.gPor[g.id] = g; });
  ctx.equipe.forEach(function (e) { ctx.ePor[e.id] = e; });
  ctx.clientes.forEach(function (c) { ctx.cPor[c.id] = c; ctx.evPor[c.id] = []; });
  r[3].forEach(function (e) { if (ctx.evPor[e.cliente_id]) ctx.evPor[e.cliente_id].push(e); });
  // ordem do tempo; dois eventos com o mesmo carimbo ficam na ordem em que foram gravados
  Object.keys(ctx.evPor).forEach(function (id) {
    ctx.evPor[id].sort(function (a, b) {
      if (a.quando !== b.quando) return a.quando < b.quando ? -1 : 1;
      return String(a.criado_em || '') < String(b.criado_em || '') ? -1 : (String(a.criado_em || '') > String(b.criado_em || '') ? 1 : 0);
    });
  });
  ctx.lideres = ctx.equipe.filter(function (e) { return e.papel === 'lider'; });
  ctx.heads = ctx.equipe.filter(function (e) { return e.papel === 'head'; });
  return ctx;
}
// Quem liderava este gestor naquele momento? (sem histórico = o líder de hoje)
function liderEm(ctx, gestorId, ts) {
  if (!gestorId) return null;
  let achou, tem = false;
  for (const h of ctx.historicoLider) {
    if (h.gestor_id !== gestorId) continue;
    if (!tem) { tem = true; achou = h.lider_id || null; }          // antes do primeiro registro vale o primeiro
    if (String(h.desde) <= String(ts)) achou = h.lider_id || null;
  }
  return tem ? achou : ((ctx.gPor[gestorId] || {}).lider_id || null);
}

/* ---------------- quem está olhando (hierarquia) ----------------
   Dono e Head veem tudo. Líder vê a própria equipe. Gestor vê a
   própria carteira. Quem tem o módulo Operação mas não está na
   hierarquia (um administrador, por exemplo) continua vendo tudo,
   como sempre foi. A ligação é pelo colaborador vinculado ao usuário. */
function quemSou(aberta, ctx) {
  const usuario = aberta.usuario || null, papel = aberta.papel, colab = usuario && usuario.collaborator_id;
  const eu = { nome: (aberta.session && aberta.session.nome) || 'Senha mestra', papel: papel, nivel: 'tudo', head: false, lider_id: null, gestor_id: null };
  if (papel !== 'dono' && colab) {
    const head = ctx.heads.filter(function (e) { return e.ativo !== false && e.collaborator_id === colab; })[0];
    const lider = ctx.lideres.filter(function (e) { return e.ativo !== false && e.collaborator_id === colab; })[0];
    const gestor = ctx.gestores.filter(function (g) { return g.ativo !== false && g.collaborator_id === colab; })[0];
    if (head) eu.head = true;
    else if (lider) { eu.nivel = 'lider'; eu.lider_id = lider.id; }
    else if (gestor) { eu.nivel = 'gestor'; eu.gestor_id = gestor.id; }
  }
  eu.financeiro = perms.permite(papel, 'fin_lista') && (!usuario || perms.moduloPermite(papel, usuario.modulos, 'fin_lista'));
  eu.mexer = perms.permite(papel, 'op_cliente_salvar');
  // a estrutura (gestores, líderes, capacidades, motivos) é mexida pelo Dono, pela Head e por quem cuida dos Ajustes
  eu.configurar = eu.nivel === 'tudo' && (papel === 'dono' || eu.head || perms.permite(papel, 'settings_save'));
  eu.gestores = {};
  ctx.gestores.forEach(function (g) {
    if (eu.nivel === 'tudo' || (eu.nivel === 'lider' && g.lider_id === eu.lider_id) || (eu.nivel === 'gestor' && g.id === eu.gestor_id)) eu.gestores[g.id] = true;
  });
  eu.ve = function (cliente) { return eu.nivel === 'tudo' || (!!cliente.gestor_id && !!eu.gestores[cliente.gestor_id]); };
  return eu;
}

/* ---------------- remontar a situação numa data ---------------- */
function statusDoEvento(e) {
  const p = String(e.para || '');
  if (e.tipo === 'entrada' || e.tipo === 'status') return p === 'flopado' ? 'cancelado' : (STATUS.indexOf(p) >= 0 ? p : (e.tipo === 'entrada' ? 'ativo' : null));
  if (e.tipo === 'ativacao' || e.tipo === 'reativacao' || e.tipo === 'retomada') return 'ativo';
  if (e.tipo === 'suspensao') return 'suspenso';
  if (e.tipo === 'cancelamento') return 'cancelado';
  return null;
}
// Com quem o cliente COMEÇOU: o gestor carimbado no primeiro evento; em registro antigo
// (sem carimbo), o "de" da primeira transferência; sem nada disso, o gestor de hoje.
function gestorInicial(ctx, cliente) {
  const evs = ctx.evPor[cliente.id] || [];
  for (const e of evs) {
    if (e.tipo === 'gestor') return e.de || cliente.gestor_id || null;
    if (e.gestor_id) return e.gestor_id;
  }
  return cliente.gestor_id || null;
}
// Como o cliente estava no FIM daquele dia. null = ainda não existia para a operação.
function estadoEm(ctx, cliente, dia) {
  let st = null, gestor = gestorInicial(ctx, cliente), achou = false;
  for (const e of (ctx.evPor[cliente.id] || [])) {
    if (diaSP(e.quando) > dia) break;
    achou = true;
    const s = statusDoEvento(e);
    if (s) st = s;
    if (e.tipo === 'gestor') gestor = e.para || gestor;
  }
  if (!achou) {
    // cliente antigo sem histórico: vale o cadastro, a partir da data de entrada
    if ((ctx.evPor[cliente.id] || []).length || String(cliente.entrou_em || '') > dia) return null;
    return { status: cliente.status === 'flopado' ? 'cancelado' : cliente.status, gestor_id: cliente.gestor_id || null };
  }
  return { status: st || 'ativo', gestor_id: gestor || cliente.gestor_id || null };
}
/* Os MOVIMENTOS da base ativa num período, para um conjunto de carteiras.
   escopo(gestorId, carimbo) diz se aquele gestor, naquele momento, faz parte
   do conjunto. Para a empresa inteira é sempre verdade — por isso
   transferência não entra nem sai de lugar nenhum.                          */
function movimentos(ctx, clientes, de, ate, escopo) {
  const m = { base_ini: [], base_fim: [], novos: [], reativados: [], retomados: [], transf_in: [], churn: [], suspensos: [], transf_out: [], onboarding_fim: [] };
  const antes = maisDias(de, -1), dentro = function (st, ts) { return !!st && st.status === 'ativo' && escopo(st.gestor_id, ts); };
  clientes.forEach(function (c) {
    const ini = estadoEm(ctx, c, antes), fim = estadoEm(ctx, c, ate);
    const estavaNoInicio = dentro(ini, antes + 'T23:59:59Z');
    if (estavaNoInicio) m.base_ini.push(c);
    if (dentro(fim, ate + 'T23:59:59Z')) m.base_fim.push(c);
    if (fim && fim.status === 'onboarding' && escopo(fim.gestor_id, ate + 'T23:59:59Z')) m.onboarding_fim.push(c);
    let st = ini ? { status: ini.status, gestor_id: ini.gestor_id } : null, esta = estavaNoInicio;
    for (const e of (ctx.evPor[c.id] || [])) {
      const dia = diaSP(e.quando);
      if (dia < de) continue;
      if (dia > ate) break;
      const novo = st ? { status: st.status, gestor_id: st.gestor_id } : { status: null, gestor_id: gestorInicial(ctx, c) };
      const s = statusDoEvento(e);
      if (s) novo.status = s;
      if (e.tipo === 'gestor') novo.gestor_id = e.para || novo.gestor_id;
      const fica = dentro(novo, e.quando);
      if (fica !== esta) {
        const reg = { cliente: c, ev: e, dia: dia, da_base: estavaNoInicio };
        if (fica) (e.tipo === 'gestor' ? m.transf_in : (e.tipo === 'reativacao' ? m.reativados : (e.tipo === 'retomada' ? m.retomados : m.novos))).push(reg);
        else (e.tipo === 'gestor' ? m.transf_out : (e.tipo === 'suspensao' ? m.suspensos : m.churn)).push(reg);
      }
      st = novo; esta = fica;
    }
  });
  // se um gestor trocou de líder no meio do período, a carteira inteira dele muda de equipe sem nenhum evento de cliente
  m.ajuste = m.base_fim.length - (m.base_ini.length + m.novos.length + m.reativados.length + m.retomados.length + m.transf_in.length - m.churn.length - m.suspensos.length - m.transf_out.length);
  return m;
}
const TODOS = function () { return true; };

/* ---------------- a mensalidade vem do Financeiro ---------------- */
function mesesAtras(n) { const h = hojeSP(), l = []; for (let i = 0; i < n; i++) { const d = maisMeses(h.slice(0, 8) + '01', -i); l.push([Number(d.slice(0, 4)), Number(d.slice(5, 7))]); } return l; }
async function cobrancasDoMes(ano, mes) {
  return tudo('finance_clients', { ref_ano: 'eq.' + ano, ref_mes: 'eq.' + mes, excluida_em: 'is.null', select: 'customer_id,valor,status,ref_ano,ref_mes,vencimento_dia' });
}
// A cobrança mais recente de cada cliente (últimos 3 meses). Quem não tem cobrança recente fica SEM valor — não vira zero.
async function mensalidades() {
  const meses = mesesAtras(3), lotes = await Promise.all(meses.map(function (m) { return cobrancasDoMes(m[0], m[1]); }));
  const mapa = {};
  lotes.forEach(function (lote) {                      // do mês mais novo para o mais velho: o primeiro que aparecer vence
    lote.forEach(function (c) {
      if (!c.customer_id || mapa[c.customer_id]) return;
      mapa[c.customer_id] = { centavos: centavos(c.valor) || 0, status: c.status, ref: c.ref_ano + '-' + String(c.ref_mes).padStart(2, '0'), vencimento_dia: c.vencimento_dia || null };
    });
  });
  return mapa;
}
async function mensalidadesDoMes(dia) {
  const lote = await cobrancasDoMes(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)));
  if (!lote.length) return null;                        // mês sem cobranças lançadas: MRR indisponível (não zero)
  const mapa = {};
  lote.forEach(function (c) { if (c.customer_id) mapa[c.customer_id] = (mapa[c.customer_id] || 0) + (centavos(c.valor) || 0); });
  return mapa;
}
// Desde quando cada cliente é cliente, segundo o Financeiro: o mês da PRIMEIRA cobrança lançada.
// É o que vale como data de entrada ao trazer a carteira (senão todo mundo pareceria "cliente novo" hoje).
async function primeiraCobranca() {
  const lote = await tudo('finance_clients', { excluida_em: 'is.null', select: 'customer_id,ref_ano,ref_mes' }), mapa = {};
  lote.forEach(function (c) {
    if (!c.customer_id || !c.ref_ano || !c.ref_mes) return;
    const d = c.ref_ano + '-' + String(c.ref_mes).padStart(2, '0') + '-01';
    if (!mapa[c.customer_id] || d < mapa[c.customer_id]) mapa[c.customer_id] = d;
  });
  return mapa;
}
// soma a mensalidade de uma lista de clientes; conta à parte quem não tem valor
function somaMrr(clientes, mapa) {
  if (!mapa) return { centavos: null, sem_valor: clientes.length, com_valor: 0 };
  let soma = 0, sem = 0;
  clientes.forEach(function (c) { const v = c.customer_id && mapa[c.customer_id]; const n = v && typeof v === 'object' ? v.centavos : v; if (typeof n === 'number') soma += n; else sem++; });
  return { centavos: soma, sem_valor: sem, com_valor: clientes.length - sem };
}

/* ---------------- anotar um evento ---------------- */
async function anota(ctx, cliente, tipo, o) {
  o = o || {};
  const quando = o.quando || agora(), gestor = o.gestor_id === undefined ? (cliente.gestor_id || null) : o.gestor_id;
  const ev = await db.insert('op_eventos', { cliente_id: cliente.id, tipo: tipo, de: o.de == null ? null : String(o.de), para: o.para == null ? null : String(o.para), quem: o.quem || null,
    observacao: limpa(o.obs, 600) || null, quando: quando, gestor_id: gestor, lider_id: liderEm(ctx, gestor, quando), valor_centavos: o.valor == null ? null : Math.round(Number(o.valor)), dados: o.dados || null });
  if (ctx.evPor[cliente.id]) ctx.evPor[cliente.id].push(ev);
  return ev;
}
// uma data retroativa não pode cair ANTES do último movimento do cliente (bagunçaria a linha do tempo)
function dataPossivel(ctx, cliente, dia) {
  if (!dia) return '';
  if (!eData(dia)) return 'Data inválida.';
  if (dia > hojeSP()) return 'A data não pode ser no futuro.';
  const evs = (ctx.evPor[cliente.id] || []).filter(function (e) { return statusDoEvento(e) || e.tipo === 'gestor'; });
  const ult = evs.length ? diaSP(evs[evs.length - 1].quando) : null;
  if (ult && dia < ult) return 'A data não pode ser anterior ao último movimento deste cliente (' + ult.split('-').reverse().join('/') + ').';
  return '';
}

/* ---------------- hierarquia: gestores, líderes e Head ---------------- */
async function salvaGestor(body, eu, ctx) {
  const nome = limpa(body.nome, 60);
  if (!nome) return { erro: 'Escreva o nome do gestor.' };
  const campos = { nome: nome, collaborator_id: eUuid(body.collaborator_id) ? body.collaborator_id : null, cor: CORES.indexOf(body.cor) >= 0 ? body.cor : 'azul',
    ativo: body.ativo !== false && body.ativo !== 'false', updated_at: agora() };
  if (body.capacidade !== undefined) { const cap = Math.round(Number(body.capacidade)); if (!(cap >= 1 && cap <= 300)) return { erro: 'A capacidade vai de 1 a 300 clientes.' }; campos.capacidade = cap; }
  if (body.lider_id !== undefined) {
    if (body.lider_id && !ctx.lideres.some(function (l) { return l.id === body.lider_id; })) return { erro: 'Líder não encontrado.' };
    campos.lider_id = body.lider_id || null;
  }
  try {
    let row, antes = null;
    if (body.id) {
      antes = ctx.gPor[body.id];
      if (!antes || antes.excluido_em) return { erro: 'Gestor não encontrado.', status: 404 };
      row = await db.update('op_gestores', campos, { id: 'eq.' + body.id });
    } else {
      campos.position = ctx.gestores.length + 1;
      row = await db.insert('op_gestores', campos);
    }
    // mudou de líder: guarda DESDE QUANDO. O que aconteceu antes continua na conta do líder antigo.
    if (campos.lider_id !== undefined && (!antes || (antes.lider_id || null) !== campos.lider_id)) {
      if (antes && !ctx.historicoLider.some(function (h) { return h.gestor_id === antes.id; })) {
        await db.insert('op_gestor_lideres', { gestor_id: antes.id, lider_id: antes.lider_id || null, desde: antes.created_at || '2000-01-01T00:00:00Z', quem: 'registro inicial' });
      }
      await db.insert('op_gestor_lideres', { gestor_id: row.id, lider_id: campos.lider_id, desde: agora(), quem: eu.nome });
    }
    return { gestor: row };
  } catch (e) {
    const igual = function (g) { return String(g.nome || '').trim().toLowerCase() === nome.toLowerCase() && g.id !== body.id; };
    const excluido = Object.keys(ctx.gPor).some(function (id) { return !!ctx.gPor[id].excluido_em && igual(ctx.gPor[id]); });
    return { erro: excluido ? 'Já existiu um gestor com esse nome, que foi excluído. O nome dele fica guardado no histórico: escreva este com o sobrenome para diferenciar.' : 'Já existe um gestor com esse nome.', status: 409 };
  }
}
// Excluir um gestor de tráfego. A linha NÃO é apagada: ele ganha a data de exclusão e some das telas, das
// listas de escolha e da conta de capacidade. O que ele atendeu no passado continua com o nome dele.
// Só sai quem não tem mais cliente nem onboarding em aberto — cliente nunca fica sem dono por causa de uma exclusão.
async function excluiGestor(body, eu, ctx) {
  const g = ctx.gPor[body.id];
  if (!g || g.excluido_em) return { erro: 'Gestor não encontrado.', status: 404 };
  const st = function (c) { return c.status === 'flopado' ? 'cancelado' : c.status; };
  const dele = ctx.clientes.filter(function (c) { return c.gestor_id === g.id && st(c) !== 'cancelado'; });
  if (dele.length) {
    const conta = function (s) { return dele.filter(function (c) { return st(c) === s; }).length; };
    const partes = [[conta('ativo'), 'ativo', 'ativos'], [conta('onboarding'), 'em onboarding', 'em onboarding'], [conta('suspenso'), 'suspenso', 'suspensos']]
      .filter(function (p) { return p[0]; }).map(function (p) { return p[0] + ' ' + (p[0] === 1 ? p[1] : p[2]); });
    return { erro: g.nome + ' ainda cuida de ' + dele.length + (dele.length === 1 ? ' cliente' : ' clientes') + ' (' + partes.join(', ') + '). Passe a carteira para outro gestor antes de excluir.', status: 409, clientes: dele.length };
  }
  const abertos = await db.select('op_onboardings', { gestor_id: 'eq.' + g.id, situacao: 'in.(a_iniciar,em_andamento)', select: 'id', limit: 1000 });
  if (abertos.length) return { erro: g.nome + ' ainda é o responsável por ' + abertos.length + (abertos.length === 1 ? ' onboarding em aberto' : ' onboardings em aberto') + '. Troque o responsável em Operação → Onboarding antes de excluir.', status: 409 };
  await db.update('op_gestores', { excluido_em: agora(), excluido_por: limpa(eu.nome, 80) || null, ativo: false, updated_at: agora() }, { id: 'eq.' + g.id });
  return { ok: true, nome: g.nome };
}
async function salvaEquipe(body, eu, ctx) {
  const nome = limpa(body.nome, 60), papel = body.papel === 'head' ? 'head' : 'lider';
  if (!nome) return { erro: 'Escreva o nome.' };
  const campos = { papel: papel, nome: nome, collaborator_id: eUuid(body.collaborator_id) ? body.collaborator_id : null, ativo: body.ativo !== false && body.ativo !== 'false', updated_at: agora() };
  try {
    if (body.id) {
      const antes = ctx.ePor[body.id];
      if (!antes) return { erro: 'Pessoa não encontrada.', status: 404 };
      // líder que vira Head deixaria os gestores dele sem ninguém: primeiro passe os gestores para outro líder
      const dela = ctx.gestores.filter(function (g) { return g.lider_id === antes.id; });
      if (antes.papel === 'lider' && papel === 'head' && dela.length) return { erro: 'Essa pessoa lidera ' + dela.length + (dela.length === 1 ? ' gestor' : ' gestores') + ' (' + dela.map(function (g) { return g.nome; }).join(', ') + '). Passe a equipe para outro líder antes de mudar a função.', status: 409 };
      return { pessoa: await db.update('op_equipe', campos, { id: 'eq.' + body.id }) };
    }
    campos.position = ctx.equipe.length + 1;
    return { pessoa: await db.insert('op_equipe', campos) };
  } catch (e) { return { erro: 'Já existe alguém com esse nome nessa função.', status: 409 }; }
}
// Remover alguém da hierarquia. Só para cadastro feito por engano: quem já tem equipe ou histórico é INATIVADO, não apagado.
async function excluiEquipe(body, eu, ctx) {
  const p = ctx.ePor[body.id];
  if (!p) return { erro: 'Pessoa não encontrada.', status: 404 };
  const dela = ctx.gestores.filter(function (g) { return g.lider_id === p.id; });
  if (dela.length) return { erro: 'Essa pessoa lidera ' + dela.length + (dela.length === 1 ? ' gestor' : ' gestores') + '. Passe a equipe para outro líder antes de remover.', status: 409 };
  const usos = await Promise.all([
    db.select('op_gestor_lideres', { lider_id: 'eq.' + p.id, select: 'id', limit: 1 }),
    db.select('op_fechamentos', { dono_id: 'eq.' + p.id, select: 'id', limit: 1 }),
    db.select('op_fechamentos', { lider_id: 'eq.' + p.id, select: 'id', limit: 1 }),
    db.select('op_eventos', { lider_id: 'eq.' + p.id, select: 'id', limit: 1 })
  ]);
  if (usos.some(function (u) { return u.length; })) return { erro: 'Essa pessoa já aparece no histórico da operação. Para ela sair das telas, mude a situação para "Inativo" — o histórico fica guardado.', status: 409 };
  await db.remove('op_equipe', { id: 'eq.' + p.id });
  return { ok: true };
}

/* ---------------- o cliente na operação ---------------- */
function produtosValidos(ctx, lista) {
  const chaves = ctx.cfg.produtos.map(function (p) { return p.chave; });
  return Array.from(new Set((Array.isArray(lista) ? lista : []).map(String).filter(function (p) { return chaves.indexOf(p) >= 0; })));
}
function paraTela(ctx, c, mens, eu) {
  const g = ctx.gPor[c.gestor_id], lider = g && ctx.ePor[g.lider_id], status = c.status === 'flopado' ? 'cancelado' : c.status;
  const base = c.ativado_em || c.entrou_em, fim = status === 'cancelado' && c.cancelado_em ? c.cancelado_em : ctx.hoje;
  const t = { id: c.id, nome: c.nome, customer_id: c.customer_id || null, gestor_id: c.gestor_id || null, gestor: g ? g.nome : '—', cor: g ? g.cor : 'azul', lider_id: g ? g.lider_id || null : null, lider: lider ? lider.nome : '—',
    status: status, status_nome: STATUS_NOME[status] || status, saude: c.saude || 'saudavel', saude_nome: SAUDE_NOME[c.saude || 'saudavel'], risco: c.risco || null,
    produtos: Array.isArray(c.produtos) ? c.produtos : [], nicho: c.nicho || c.categoria || '', origem: c.origem || '', closer: c.closer || '', sdr: c.sdr || '',
    entrou_em: c.entrou_em, ativado_em: c.ativado_em || null, cancelado_em: c.cancelado_em || null, permanencia_dias: base ? Math.max(0, diasEntre(base, fim)) : null,
    contrato_inicio: c.contrato_inicio || null, contrato_meses: c.contrato_meses || null, renovacao_em: c.renovacao_em || null, renovacao_auto: !!c.renovacao_auto,
    satisfacao: c.satisfacao || null, atualizado_em: c.updated_at };
  // dinheiro só para quem enxerga o Financeiro — e a conferência é AQUI, não na tela
  if (eu && eu.financeiro && mens) {
    const v = c.customer_id ? mens[c.customer_id] : null;
    t.mensalidade_centavos = v ? v.centavos : null; t.financeiro_status = v ? v.status : null; t.financeiro_ref = v ? v.ref : null;
  }
  return t;
}
async function salvaCliente(body, eu, ctx) {
  body = body || {};
  const antes = body.id ? ctx.cPor[body.id] : null;
  if (body.id && (!antes || !eu.ve(antes))) return { erro: 'Cliente não encontrado.', status: 404 };
  const campos = { updated_at: agora() };
  if (!antes || body.nome !== undefined) { campos.nome = limpa(body.nome, 160); if (!campos.nome) return { erro: 'Escolha ou escreva o nome do cliente.' }; }
  if (body.produtos !== undefined) campos.produtos = produtosValidos(ctx, body.produtos);
  for (const k of ['nicho', 'origem', 'closer', 'sdr']) if (body[k] !== undefined) campos[k] = limpa(body[k], 80) || null;
  if (body.categoria !== undefined && body.nicho === undefined) campos.nicho = limpa(body.categoria, 80) || null;
  if (campos.nicho !== undefined) campos.categoria = campos.nicho;                    // o Kanban de onboarding mostra a "categoria"
  if (body.satisfacao !== undefined) campos.satisfacao = ['satisfeito', 'neutro', 'insatisfeito'].indexOf(String(body.satisfacao || '').toLowerCase()) >= 0 ? String(body.satisfacao).toLowerCase() : null;
  for (const k of ['contrato_inicio', 'renovacao_em']) {
    if (body[k] === undefined) continue;
    if (body[k] && !eData(body[k])) return { erro: 'Data inválida.' };
    campos[k] = body[k] || null;
  }
  if (body.contrato_meses !== undefined) {
    const n = body.contrato_meses === '' || body.contrato_meses === null ? null : Math.round(Number(body.contrato_meses));
    if (n !== null && !(n >= 1 && n <= 120)) return { erro: 'O prazo do contrato vai de 1 a 120 meses.' };
    campos.contrato_meses = n;
  }
  if (body.renovacao_auto !== undefined) campos.renovacao_auto = body.renovacao_auto === true || body.renovacao_auto === 'true';
  // sem data de renovação informada, ela sai do início + prazo do contrato
  const ini = campos.contrato_inicio !== undefined ? campos.contrato_inicio : (antes && antes.contrato_inicio), meses = campos.contrato_meses !== undefined ? campos.contrato_meses : (antes && antes.contrato_meses);
  if (!body.renovacao_em && ini && meses && (campos.contrato_inicio !== undefined || campos.contrato_meses !== undefined)) {
    let prox = maisMeses(ini, meses);
    for (let i = 0; i < 240 && prox < ctx.hoje; i++) prox = maisMeses(prox, meses);          // contrato antigo: vale a próxima que ainda vem
    campos.renovacao_em = prox;
  }

  if (antes) {
    // trocar de gestor por aqui é uma TRANSFERÊNCIA (fica no histórico)
    if (body.gestor_id && body.gestor_id !== antes.gestor_id) {
      const r = await movimenta({ id: antes.id, tipo: 'transferir', gestor_id: body.gestor_id }, eu, ctx);
      if (r.erro) return r;
    }
    if (body.customer_id !== undefined && !antes.customer_id) campos.customer_id = eUuid(body.customer_id) ? body.customer_id : null;
    try { return { cliente: await db.update('op_clientes', campos, { id: 'eq.' + antes.id }) }; }
    catch (e) { return { erro: 'Esse cliente do Financeiro já está na operação.', status: 409 }; }
  }

  // ---- novo na operação ----
  if (!body.gestor_id || !ctx.gPor[body.gestor_id]) return { erro: 'Escolha o gestor responsável.' };
  if (!eu.gestores[body.gestor_id]) return { erro: 'Você só pode colocar clientes nas carteiras da sua equipe.', status: 403 };
  const status = body.status === 'onboarding' ? 'onboarding' : 'ativo';
  if (body.entrou_em && (!eData(body.entrou_em) || body.entrou_em > ctx.hoje)) return { erro: 'Data de entrada inválida.' };
  const entrou = body.entrou_em || ctx.hoje;
  Object.assign(campos, { customer_id: eUuid(body.customer_id) ? body.customer_id : null, gestor_id: body.gestor_id, status: status, fase: status === 'onboarding' ? 'onboarding' : 'consolidacao',
    entrou_em: entrou, ativado_em: status === 'ativo' ? entrou : null, created_at: agora() });
  if (campos.produtos === undefined) campos.produtos = [];
  let novo;
  try { novo = await db.insert('op_clientes', campos); }
  catch (e) { return { erro: 'Esse cliente já está na carteira de algum gestor.', status: 409 }; }
  ctx.cPor[novo.id] = novo; ctx.evPor[novo.id] = []; ctx.clientes.push(novo);
  await anota(ctx, novo, 'entrada', { para: status, quem: eu.nome, quando: carimbo(entrou) });
  // vendido e ainda em implantação: já nasce com o cartão no Kanban de onboarding
  if (status === 'onboarding') { try { await db.insert('op_onboardings', { cliente_id: novo.id, gestor_id: novo.gestor_id, situacao: 'a_iniciar', created_at: agora(), updated_at: agora() }); } catch (e) { /* já tinha um aberto */ } }
  return { cliente: novo };
}
// Trazer do Financeiro vários clientes de uma vez (cada um para a carteira escolhida). Quem já está na operação é pulado.
async function importa(body, eu, ctx) {
  const itens = Array.isArray(body.itens) ? body.itens.slice(0, 300) : [];
  if (!itens.length) return { erro: 'Escolha pelo menos um cliente.' };
  const fin = await tudo('finance_customers', { select: 'id,nome' }), porId = {};
  fin.forEach(function (f) { porId[f.id] = f; });
  const ja = {}; ctx.clientes.forEach(function (c) { if (c.customer_id) ja[c.customer_id] = true; });
  const feitos = [], pulados = [], desde = await primeiraCobranca();
  for (const it of itens) {
    const f = porId[it.customer_id];
    if (!f) { pulados.push({ customer_id: it.customer_id, motivo: 'cliente não encontrado no Financeiro' }); continue; }
    if (ja[f.id]) { pulados.push({ nome: f.nome, motivo: 'já está na operação' }); continue; }
    const r = await salvaCliente({ nome: f.nome, customer_id: f.id, gestor_id: it.gestor_id, status: it.status,
      // sem data informada: cliente que já era cliente entra com a data da primeira cobrança; venda nova (onboarding) entra hoje
      entrou_em: it.entrou_em || (it.status === 'onboarding' ? '' : (desde[f.id] && desde[f.id] <= ctx.hoje ? desde[f.id] : '')), produtos: it.produtos, nicho: it.nicho }, eu, ctx);
    if (r.erro) pulados.push({ nome: f.nome, motivo: r.erro }); else { feitos.push({ id: r.cliente.id, nome: f.nome }); ja[f.id] = true; }
  }
  return { importados: feitos, pulados: pulados };
}
async function excluiCliente(body, eu, ctx) {
  const c = ctx.cPor[body.id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  await db.update('op_clientes', { excluido_em: agora(), updated_at: agora() }, { id: 'eq.' + c.id });
  return { ok: true };
}

/* ---------------- movimentos: ativar, transferir, suspender, retomar, reativar ---------------- */
async function movimenta(body, eu, ctx) {
  const c = ctx.cPor[body.id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  const tipo = String(body.tipo || ''), status = c.status === 'flopado' ? 'cancelado' : c.status;
  const erroData = dataPossivel(ctx, c, body.quando);
  if (erroData) return { erro: erroData };
  const dia = body.quando || ctx.hoje, quando = carimbo(dia), obs = body.observacao;
  if (tipo === 'transferir') {
    const g = ctx.gPor[body.gestor_id];
    if (!g || g.ativo === false) return { erro: 'Escolha o gestor que vai receber o cliente.' };
    if (g.id === c.gestor_id) return { erro: 'O cliente já está com esse gestor.' };
    if (eu.nivel === 'gestor') return { erro: 'Quem transfere cliente é o líder ou a Head.', status: 403 };
    if (eu.nivel === 'lider' && !eu.gestores[g.id]) return { erro: 'Você só transfere entre gestores da sua equipe. Para outra equipe, peça à Head.', status: 403 };
    await anota(ctx, c, 'gestor', { de: c.gestor_id, para: g.id, quem: eu.nome, obs: obs, quando: quando, gestor_id: g.id });
    c.gestor_id = g.id;
    await db.update('op_clientes', { gestor_id: g.id, updated_at: agora() }, { id: 'eq.' + c.id });
    // o onboarding em aberto acompanha o cliente
    try { await db.update('op_onboardings', { gestor_id: g.id, updated_at: agora() }, { cliente_id: 'eq.' + c.id, situacao: 'in.(a_iniciar,em_andamento)' }); } catch (e) { /* sem onboarding aberto */ }
    return { ok: true, gestor_id: g.id };
  }
  const regras = { ativar: ['onboarding', 'ativacao', 'ativo'], suspender: ['ativo', 'suspensao', 'suspenso'], retomar: ['suspenso', 'retomada', 'ativo'], reativar: ['cancelado', 'reativacao', 'ativo'] }[tipo];
  if (!regras) return { erro: 'Movimento desconhecido.' };
  if (status !== regras[0]) return { erro: 'Esse movimento só vale para cliente ' + STATUS_NOME[regras[0]].toLowerCase() + ' (ele está ' + (STATUS_NOME[status] || status).toLowerCase() + ').', status: 409 };
  // troca atômica: dois cliques (ou duas pessoas) não geram dois eventos
  const meu = await db.update('op_clientes', Object.assign({ status: regras[2], updated_at: agora() }, tipo === 'ativar' ? { ativado_em: dia, fase: 'consolidacao' } : {},
    tipo === 'reativar' ? { cancelado_em: null, saude: 'saudavel', risco: null } : {}), { id: 'eq.' + c.id, status: 'eq.' + c.status });
  if (!meu) return { erro: 'Esse cliente acabou de ser alterado por outra pessoa. Atualize a tela.', status: 409 };
  await anota(ctx, c, regras[1], { de: status, para: regras[2], quem: eu.nome, obs: obs, quando: quando });
  c.status = regras[2];
  if (tipo === 'ativar') {                                              // entrou em operação: o onboarding aberto é dado como concluído
    try { await db.update('op_onboardings', { situacao: 'concluido', concluido_em: dia, updated_at: agora() }, { cliente_id: 'eq.' + c.id, situacao: 'in.(a_iniciar,em_andamento)' }); } catch (e) { /* sem onboarding aberto */ }
  }
  return { ok: true, status: regras[2] };
}
// Chamado pelo Kanban quando um onboarding é concluído: o cliente passa a contar na base ativa. Repetir não duplica.
async function ativaPeloOnboarding(clienteId, dia, quem) {
  const c = await db.selectOne('op_clientes', { id: 'eq.' + clienteId, excluido_em: 'is.null', select: '*' });
  if (!c || c.status !== 'onboarding') return false;
  const meu = await db.update('op_clientes', { status: 'ativo', ativado_em: dia, fase: 'consolidacao', updated_at: agora() }, { id: 'eq.' + c.id, status: 'eq.onboarding' });
  if (!meu) return false;
  const ctx = await carrega();
  await anota(ctx, ctx.cPor[c.id] || c, 'ativacao', { de: 'onboarding', para: 'ativo', quem: quem, obs: 'Onboarding concluído', quando: carimbo(dia) });
  return true;
}
// UPSELL: mais um produto para um cliente que JÁ existe. Não cria cliente novo.
async function upsell(body, eu, ctx) {
  const c = ctx.cPor[body.id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  if (c.status === 'cancelado' || c.status === 'flopado') return { erro: 'Esse cliente está cancelado. Reative antes de registrar um upsell.' };
  const novos = produtosValidos(ctx, body.produtos).filter(function (p) { return (c.produtos || []).indexOf(p) < 0; });
  if (!novos.length) return { erro: 'Escolha pelo menos um produto que o cliente ainda não tem.' };
  const valor = body.valor_centavos === '' || body.valor_centavos == null ? null : Math.round(Number(body.valor_centavos));
  if (valor !== null && !(valor >= 0 && valor <= 100000000)) return { erro: 'Valor inválido.' };
  const erroData = dataPossivel(ctx, c, body.quando);
  if (erroData) return { erro: erroData };
  const produtos = (c.produtos || []).concat(novos);
  await db.update('op_clientes', { produtos: produtos, updated_at: agora() }, { id: 'eq.' + c.id });
  await anota(ctx, c, 'upsell', { quem: eu.nome, obs: body.observacao, quando: carimbo(body.quando || ctx.hoje), valor: valor, dados: { produtos: novos, responsavel: limpa(body.responsavel, 80) || eu.nome } });
  c.produtos = produtos;
  return { ok: true, produtos: produtos };
}

/* ---------------- a ficha do cliente (visão 360 da operação) ---------------- */
const EVENTO_NOME = { entrada: 'Entrou na operação', ativacao: 'Cliente ativado', gestor: 'Transferido de gestor', suspensao: 'Suspenso', retomada: 'Retomado', cancelamento: 'Cancelamento efetivado',
  cancelamento_pedido: 'Cancelamento solicitado', cancelamento_revertido: 'Cancelamento revertido (cliente retido)', reativacao: 'Cliente reativado', renovacao: 'Renovação concluída', nao_renovacao: 'Não renovou',
  upsell: 'Upsell', reducao: 'Cancelou parte dos serviços', saude: 'Saúde do cliente', status: 'Situação alterada', fase: 'Fase alterada', satisfacao: 'Satisfação' };
function eventoParaTela(ctx, e, eu) {
  const nomeG = function (id) { return (ctx.gPor[id] || {}).nome || '—'; };
  let detalhe = '';
  if (e.tipo === 'gestor') detalhe = nomeG(e.de) + ' → ' + nomeG(e.para);
  else if (e.tipo === 'saude') detalhe = (SAUDE_NOME[e.de] || e.de || '—') + ' → ' + (SAUDE_NOME[e.para] || e.para);
  else if (e.tipo === 'entrada') detalhe = STATUS_NOME[statusDoEvento(e)] || '';
  else if (e.tipo === 'upsell' || e.tipo === 'reducao') detalhe = ((e.dados && e.dados.produtos) || []).map(function (p) { return (ctx.cfg.produtos.filter(function (x) { return x.chave === p; })[0] || { nome: p }).nome; }).join(', ');
  else if (e.dados && e.dados.motivo) detalhe = e.dados.motivo;
  const t = { id: e.id, tipo: e.tipo, titulo: EVENTO_NOME[e.tipo] || e.tipo, detalhe: detalhe, de: e.de, para: e.para, quem: e.quem || '', observacao: e.observacao || '', quando: e.quando, dia: diaSP(e.quando),
    gestor: e.gestor_id ? nomeG(e.gestor_id) : '', lider: e.lider_id ? ((ctx.ePor[e.lider_id] || {}).nome || '') : '' };
  if (eu.financeiro && e.valor_centavos != null) t.valor_centavos = Number(e.valor_centavos);
  return t;
}
async function ficha(id, eu, ctx) {
  const c = ctx.cPor[id];
  if (!c || !eu.ve(c)) return { erro: 'Cliente não encontrado.', status: 404 };
  const r = await Promise.all([
    db.select('op_renovacoes', { cliente_id: 'eq.' + c.id, order: 'vence_em.desc', select: '*' }),
    db.select('op_cancelamentos', { cliente_id: 'eq.' + c.id, order: 'created_at.desc', select: '*' }),
    db.select('op_planos', { cliente_id: 'eq.' + c.id, order: 'created_at.desc', select: '*' }),
    eu.financeiro ? mensalidades() : null,
    eu.financeiro && c.customer_id ? db.select('finance_clients', { customer_id: 'eq.' + c.customer_id, excluida_em: 'is.null', order: 'ref_ano.desc,ref_mes.desc', limit: 12, select: 'ref_ano,ref_mes,valor,setup,status,pago_em,vencimento_dia' }) : null
  ]);
  const saida = { cliente: paraTela(ctx, c, r[3], eu), historico: (ctx.evPor[c.id] || []).slice().reverse().map(function (e) { return eventoParaTela(ctx, e, eu); }),
    renovacoes: r[0].map(function (x) { return eu.financeiro ? x : Object.assign({}, x, { valor_atual_centavos: undefined, valor_novo_centavos: undefined }); }),
    cancelamentos: r[1].map(function (x) { return eu.financeiro ? x : Object.assign({}, x, { valor_centavos: undefined }); }), planos: r[2] };
  if (eu.financeiro) {
    saida.financeiro = r[4] ? { cobrancas: r[4].map(function (f) { return { ref: f.ref_ano + '-' + String(f.ref_mes).padStart(2, '0'), valor_centavos: centavos(f.valor), setup_centavos: centavos(f.setup), status: f.status, pago_em: f.pago_em }; }),
      recebido_centavos: r[4].filter(function (f) { return f.status === 'pago'; }).reduce(function (s, f) { return s + (centavos(f.valor) || 0) + (centavos(f.setup) || 0); }, 0) } : { cobrancas: [], sem_vinculo: true };
  }
  return saida;
}

module.exports = {
  ZERO, STATUS, STATUS_NOME, SAUDE, SAUDE_NOME, CORES, PADRAO, EVENTO_NOME,
  agora, limpa, eData, eUuid, diaSP, hojeSP, maisDias, maisMeses, diasEntre, segundaDe, carimbo, centavos, tudo,
  config, salvaConfig, carrega, liderEm, quemSou, statusDoEvento, gestorInicial, estadoEm, movimentos, TODOS,
  mensalidades, mensalidadesDoMes, primeiraCobranca, somaMrr, anota, dataPossivel,
  salvaGestor, excluiGestor, salvaEquipe, excluiEquipe, produtosValidos, paraTela, salvaCliente, importa, excluiCliente, movimenta, ativaPeloOnboarding, upsell, eventoParaTela, ficha
};
