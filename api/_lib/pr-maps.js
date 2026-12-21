'use strict';
/* ============================================================
   PROSPECÇÃO — LISTA PELO GOOGLE MAPS (via Apify)
   ------------------------------------------------------------
   A pessoa diz o que procurar ("dentista") e onde ("Santos, SP").
   O sistema pede a pesquisa ao Apify (serviço pago, contratado
   pelo dono), espera terminar e traz os locais para uma lista.

   COMO FUNCIONA, EM TRÊS TEMPOS (a pesquisa leva minutos e uma
   chamada do site dura segundos, então nada fica "esperando"):
     1. iniciar  → pede a pesquisa ao Apify e cria a lista vazia;
     2. estado   → a tela pergunta de tempos em tempos; enquanto o
                   Apify trabalha, só responde "pesquisando";
     3. estado   → quando o Apify termina, cada pergunta traz mais
                   uma página de locais para a lista, até acabar.
   Fechou o navegador no meio? Nada se perde: é só abrir a lista
   e continuar.

   CUIDADOS:
   • O token do Apify fica só na variável APIFY_TOKEN do servidor.
     Nunca vai para a tela, nem para o banco, nem para o endereço
     das chamadas (vai no cabeçalho).
   • Toda pesquisa tem limite de locais e um teto de gasto, para
     um engano não consumir o crédito do mês.
   • Os locais entram pelas MESMAS regras da planilha: um cadastro
     por empresa, bloqueados ficam de fora, e a autorização de
     contato nasce "não verificada" — estar no Google Maps não é
     autorização para receber mensagem.
   • Sem o token, a tela mostra "ainda não configurado".
   ============================================================ */
const db = require('./db');
const u = require('./util');

const MAX_POR_BUSCA = 500, PADRAO = 50, PAGINA = 200;
// Preços de referência do robô oficial (US$ por local), só para a ESTIMATIVA mostrada antes
// e para o teto de gasto. O valor cobrado de verdade vem do Apify quando a pesquisa termina.
const REF_LOCAL = 0.004, REF_CONTATOS = 0.002, REF_INICIO = 0.007;
const EM_ANDAMENTO = ['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'];
const UFS = { acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT',
  'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS',
  rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO' };

function agora() { return new Date().toISOString(); }
function limpa(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
function semAcento(v) { return String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); }
function dinheiro(n) { return Math.round(Number(n) * 10000) / 10000; }

function configurado() { return !!String(process.env.APIFY_TOKEN || '').trim(); }
function ator() { return String(process.env.APIFY_ACTOR || 'compass~crawler-google-places').trim().replace('/', '~'); }
function estimativa(quantidade, comEmail) { return dinheiro(REF_INICIO + quantidade * (REF_LOCAL + (comEmail ? REF_CONTATOS : 0))); }

/* ---------------- a conversa com o Apify ---------------- */
function erroDoApify(data, status) {
  const e = data && data.error;
  const texto = limpa((e && (e.message || e.type)) || (typeof data === 'string' ? data : ''), 240);
  if (status === 401) return 'o Apify recusou o token (confira a variável APIFY_TOKEN na Vercel e faça o Redeploy)';
  if (status === 402 || /usage|limit|credit|payment/i.test(texto)) return 'o Apify recusou por limite de uso ou de crédito' + (texto ? ' (' + texto + ')' : '');
  return texto || ('HTTP ' + status);
}
async function apify(caminho, opts) {
  opts = opts || {};
  const base = String(process.env.APIFY_API_URL || 'https://api.apify.com').replace(/\/+$/, '');
  const corta = new AbortController(), t = setTimeout(function () { corta.abort(); }, opts.espera || 20000);
  try {
    const r = await fetch(base + caminho, { method: opts.method || 'GET', signal: corta.signal,
      headers: { Authorization: 'Bearer ' + String(process.env.APIFY_TOKEN || '').trim(), 'Content-Type': 'application/json' }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const texto = await r.text();
    let data = null;
    if (texto) { try { data = JSON.parse(texto); } catch (e) { data = texto.slice(0, 300); } }
    return { ok: r.ok, status: r.status, data: data, total: Number(r.headers.get('x-apify-pagination-total')), erro: r.ok ? '' : erroDoApify(data, r.status) };
  } catch (e) {
    return { ok: false, status: 0, erro: e.name === 'AbortError' ? 'o Apify demorou demais para responder' : 'não consegui falar com o Apify' };
  } finally { clearTimeout(t); }
}

/* ---------------- o que a tela precisa saber antes de pesquisar ---------------- */
async function info() {
  const base = { configurado: configurado(), max_por_busca: MAX_POR_BUSCA, padrao: PADRAO, referencia: { inicio: REF_INICIO, local: REF_LOCAL, contatos: REF_CONTATOS } };
  if (!base.configurado) return base;
  const r = await apify('/v2/users/me/limits', { espera: 10000 });
  if (!r.ok) return Object.assign(base, { conta: null, aviso: 'Não consegui consultar a conta do Apify agora: ' + r.erro + '.' });
  const d = (r.data && r.data.data) || {};
  const gasto = Number(d.current && d.current.monthlyUsageUsd), limite = Number(d.limits && d.limits.maxMonthlyUsageUsd);
  return Object.assign(base, { conta: { gasto_usd: isFinite(gasto) ? dinheiro(gasto) : null, limite_usd: isFinite(limite) ? dinheiro(limite) : null, ciclo_ate: (d.monthlyUsageCycle && d.monthlyUsageCycle.endAt) || null } });
}

/* ---------------- 1. iniciar ---------------- */
async function iniciar(body, autor, c) {
  if (!configurado()) return { erro: 'A pesquisa no Google Maps ainda não está configurada (falta a chave do Apify no servidor).' };
  const b = body || {}, termo = limpa(b.termo, 80), onde = limpa(b.onde, 80), nome = limpa(b.nome, 120);
  const quantidade = Math.round(Number(b.quantidade) || PADRAO), comEmail = b.com_email === true;
  if (termo.length < 2) return { erro: 'Escreva o que procurar (ex.: dentista).' };
  if (onde.length < 2) return { erro: 'Escreva a cidade (ex.: Santos, SP).' };
  if (!(quantidade >= 1 && quantidade <= MAX_POR_BUSCA)) return { erro: 'Escolha de 1 a ' + MAX_POR_BUSCA + ' locais por pesquisa.' };
  if (!nome) return { erro: 'Dê um nome para a lista.' };
  // a lista nasce primeiro: se algo falhar depois, ela aparece como "incompleta" em vez de sumir com o gasto
  const criada = await c.base.criaLista({ nome: nome, nicho: b.nicho || termo, origem: 'maps', segmento_id: b.segmento_id, novo_segmento: b.novo_segmento,
    filtros: { termo: termo, onde: onde, quantidade: quantidade, com_email: comEmail, fase: 'iniciando' } }, autor, c.podeSegmento);
  if (criada.erro) return criada;
  const entrada = { searchStringsArray: [termo], locationQuery: /bra[sz]il/i.test(onde) ? onde : onde + ', Brasil', maxCrawledPlacesPerSearch: quantidade, language: 'pt-BR', skipClosedPlaces: true, scrapeContacts: comEmail };
  const est = estimativa(quantidade, comEmail), teto = dinheiro(est * 2 + 0.05);
  const caminho = '/v2/actors/' + encodeURIComponent(ator()) + '/runs?maxTotalChargeUsd=' + teto;
  let r = await apify(caminho, { method: 'POST', body: entrada, espera: 25000 });
  if (!r.ok && r.status === 400 && /language/i.test(JSON.stringify(r.data || ''))) {
    // o robô não aceitou o idioma pedido: tenta de novo com o idioma padrão dele
    delete entrada.language;
    r = await apify(caminho, { method: 'POST', body: entrada, espera: 25000 });
  }
  const run = r.ok && r.data && r.data.data;
  if (!run || !run.id || !run.defaultDatasetId) {
    // a pesquisa não começou: a lista vazia sai (nada foi gasto)
    try { await db.update('pr_listas', { excluido_em: agora(), updated_at: agora() }, { id: 'eq.' + criada.id }); } catch (e) { /* fica como incompleta e dá para apagar pela tela */ }
    return { erro: 'O Apify não começou a pesquisa: ' + (r.erro || 'resposta inesperada') + '.', status: r.status === 0 ? 502 : 400 };
  }
  await db.update('pr_listas', { filtros: { termo: termo, onde: onde, quantidade: quantidade, com_email: comEmail, run_id: run.id, dataset_id: run.defaultDatasetId, fase: 'pesquisando', importados: 0, teto_usd: teto,
    resumo: { total: 0, novos: 0, existentes: 0, duplicados: 0, invalidos: 0, bloqueados: 0 } }, updated_at: agora() }, { id: 'eq.' + criada.id });
  try { await db.insert('audit_log', { user_id: autor.uid || null, user_name: autor.nome, user_email: autor.email || '', action: 'prospeccao_maps_pesquisa', target: nome, detail: { termo: termo, onde: onde, quantidade: quantidade, com_email: comEmail, teto_usd: teto } }); }
  catch (e) { console.error('[prospeccao/maps]', e.message); }
  return { ok: true, id: criada.id, estimativa_usd: est, teto_usd: teto };
}

/* ---------------- um local do Google Maps → uma linha de contato ---------------- */
function ufDe(estado) {
  const t = semAcento(estado).replace(/^(state of|estado de|estado do|estado da)\s+/, '').trim();
  if (/^[a-z]{2}$/.test(t)) return t.toUpperCase();
  return UFS[t] || '';
}
function primeiro(v) {
  if (Array.isArray(v)) { for (const x of v) { const t = primeiro(x); if (t) return t; } return ''; }
  if (v && typeof v === 'object') return primeiro(v.value || v.email || v.url || '');
  return typeof v === 'string' ? v.trim() : '';
}
function linhaDe(it) {
  it = it || {};
  const detalhe = {};
  if (it.categoryName) detalhe.categoria = limpa(it.categoryName, 80);
  if (isFinite(Number(it.totalScore)) && it.totalScore !== null && it.totalScore !== '') detalhe.nota = Number(it.totalScore);
  if (isFinite(Number(it.reviewsCount)) && it.reviewsCount !== null && it.reviewsCount !== '') detalhe.avaliacoes = Number(it.reviewsCount);
  if (it.address) detalhe.endereco = limpa(it.address, 200);
  if (/^https:\/\/(www\.)?google\.[a-z.]+\/maps\//i.test(String(it.url || ''))) detalhe.maps_url = String(it.url).slice(0, 400);
  if (it.placeId) detalhe.place_id = limpa(it.placeId, 80);
  // o e-mail só vem com o extra "contatos" e o nome do campo muda conforme a versão do robô
  const email = primeiro(it.emails) || primeiro(it.email) || primeiro(it.impressum && it.impressum.emails);
  return { nome_fantasia: it.title, telefone: it.phoneUnformatted || it.phone || '', site: it.website || '', cidade: it.city || '', uf: ufDe(it.state), email: email, instagram: primeiro(it.instagrams), _detalhe: detalhe };
}

/* ---------------- 2 e 3. estado: acompanha a pesquisa e importa uma página por vez ---------------- */
function paraTela(l, extra) {
  const f = l.filtros || {};
  return Object.assign({ ok: true, id: l.id, fase: l.status === 'pronta' ? 'pronta' : (f.fase || 'pesquisando'), importados: f.importados || 0, total: f.total == null ? null : f.total, resumo: l.resumo || f.resumo || null,
    custo_usd: f.custo_usd == null ? null : f.custo_usd, falha: f.falha || '' }, extra || {});
}
async function estado(body, autor, c) {
  if (!configurado()) return { erro: 'A pesquisa no Google Maps ainda não está configurada.' };
  const id = (body || {}).lista_id;
  let l = eUuid(id) ? await db.selectOne('pr_listas', { id: 'eq.' + id, excluido_em: 'is.null', select: '*' }) : null;
  if (!l || l.origem !== 'maps') return { erro: 'Lista não encontrada.', status: 404 };
  const f = l.filtros || {};
  if (l.status === 'pronta' || !f.run_id) return paraTela(l);
  const run = await apify('/v2/actor-runs/' + encodeURIComponent(f.run_id), { espera: 12000 });
  if (!run.ok) return paraTela(l, { aviso: 'Sem resposta do Apify agora (' + run.erro + '). Tentando de novo…' });
  const r = (run.data && run.data.data) || {};
  if (EM_ANDAMENTO.indexOf(r.status) >= 0) return paraTela(l, { fase: 'pesquisando' });
  // A pesquisa acabou (bem ou mal): traz o que ela achou, uma página por pergunta.
  // Trava simples para duas telas não importarem a mesma página ao mesmo tempo: só segue quem conseguir carimbar a lista.
  const carimbo = agora();
  const minha = await db.update('pr_listas', { updated_at: carimbo }, { id: 'eq.' + l.id, updated_at: 'eq.' + l.updated_at });
  if (!minha) { l = await db.selectOne('pr_listas', { id: 'eq.' + l.id, select: '*' }); return paraTela(l, { fase: l.status === 'pronta' ? 'pronta' : 'importando' }); }
  const feito = Number(f.importados) || 0;
  const pag = await apify('/v2/datasets/' + encodeURIComponent(f.dataset_id) + '/items?clean=true&format=json&offset=' + feito + '&limit=' + PAGINA, { espera: 25000 });
  if (!pag.ok) return paraTela(l, { fase: 'importando', aviso: 'Não consegui buscar os locais agora (' + pag.erro + '). Tentando de novo…' });
  const itens = Array.isArray(pag.data) ? pag.data : [];
  const soma = Object.assign({ total: 0, novos: 0, existentes: 0, duplicados: 0, invalidos: 0, bloqueados: 0 }, f.resumo || {});
  if (itens.length) {
    const imp = await c.base.importa({ lista_id: l.id, linhas: itens.map(linhaDe) }, autor, { origem: 'maps', rotulo: 'Google Maps' });
    if (imp.erro) return imp;
    ['total', 'novos', 'existentes', 'duplicados', 'invalidos', 'bloqueados'].forEach(function (k) { soma[k] += Number(imp.resumo[k]) || 0; });
  }
  const importados = feito + itens.length, total = isFinite(pag.total) && pag.total >= importados ? pag.total : importados;
  const acabou = itens.length < PAGINA || importados >= total;
  const novo = Object.assign({}, f, { importados: importados, total: total, resumo: soma, fase: acabou ? 'pronta' : 'importando' });
  if (acabou) {
    if (isFinite(Number(r.usageTotalUsd)) && r.usageTotalUsd !== null) novo.custo_usd = dinheiro(r.usageTotalUsd);
    if (r.status !== 'SUCCEEDED') novo.falha = 'A pesquisa no Apify não terminou normalmente (' + ({ FAILED: 'falhou', ABORTED: 'foi interrompida', 'TIMED-OUT': 'passou do tempo' }[r.status] || r.status) + '). Entrou só o que ela já tinha encontrado.';
  }
  await db.update('pr_listas', { filtros: novo, updated_at: agora() }, { id: 'eq.' + l.id });
  if (acabou) await c.base.fechaLista({ id: l.id, resumo: Object.assign({ validos: soma.novos + soma.existentes, custo_usd: novo.custo_usd, falha: novo.falha }, soma) });
  l = await db.selectOne('pr_listas', { id: 'eq.' + l.id, select: '*' });
  return paraTela(l);
}
// Para a pesquisa no meio do caminho (o que já foi achado ainda entra na lista, na próxima pergunta de estado).
async function cancelar(body) {
  if (!configurado()) return { erro: 'A pesquisa no Google Maps ainda não está configurada.' };
  const id = (body || {}).lista_id;
  const l = eUuid(id) ? await db.selectOne('pr_listas', { id: 'eq.' + id, excluido_em: 'is.null', select: '*' }) : null;
  if (!l || l.origem !== 'maps' || !(l.filtros && l.filtros.run_id)) return { erro: 'Lista não encontrada.', status: 404 };
  if (l.status === 'pronta') return { ok: true, ja_terminou: true };
  const r = await apify('/v2/actor-runs/' + encodeURIComponent(l.filtros.run_id) + '/abort', { method: 'POST' });
  if (!r.ok) return { erro: 'Não consegui parar a pesquisa no Apify: ' + r.erro + '.', status: 502 };
  return { ok: true };
}

/* ---------------- as portas (chamadas pelo prospeccao.js) ---------------- */
const ACOES = ['pr_maps_info', 'pr_maps_iniciar', 'pr_maps_estado', 'pr_maps_cancelar'];
async function rota(action, c) {
  const res = c.res;
  const diz = function (r) { if (r && r.erro) return u.fail(res, r.status || 400, r.erro); return u.ok(res, r || {}); };
  if (ACOES.indexOf(action) < 0) return u.fail(res, 404, 'Acao desconhecida: ' + action);
  if (action === 'pr_maps_info') return diz(await info());
  if (c.req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
  const corpo = (await u.readBody(c.req)) || {};
  if (action === 'pr_maps_iniciar') return diz(await iniciar(corpo, c.autor, c));
  if (action === 'pr_maps_estado') return diz(await estado(corpo, c.autor, c));
  return diz(await cancelar(corpo));
}

module.exports = { rota, ACOES, configurado, estimativa, linhaDe, ufDe, MAX_POR_BUSCA };
