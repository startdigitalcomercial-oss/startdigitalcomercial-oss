'use strict';
/* ============================================================
   PROSPECÇÃO — etapa 1
   ------------------------------------------------------------
   A central de inteligência comercial da Start. Esta etapa cuida
   da base: quem pode fazer o quê, os segmentos (nichos), as
   listas de empresas, a central de leads e a lista de bloqueio.
   Campanhas, atendimento com IA e agenda entram nas próximas.

   AS TRÊS REGRAS QUE MANDAM AQUI:

   1. UM CADASTRO POR EMPRESA. O mesmo CNPJ ou o mesmo telefone
      nunca viram dois contatos — não importa por qual lista
      chegaram. O banco recusa a repetição (índice único); o
      código só evita chegar lá.

   2. QUEM PEDIU PARA PARAR, PAROU. A lista de bloqueio vale para
      tudo e para sempre. Contato bloqueado não entra em lista
      nenhuma, nem por planilha, nem por reaproveitamento.

   3. TELEFONE NÃO É AUTORIZAÇÃO. Todo contato nasce com a
      autorização "não verificada". Achar um número numa base
      pública não quer dizer que a pessoa aceitou receber
      mensagem.

   Quem pode o quê é decidido AQUI, pedido por pedido (função
   `capacidades`). Esconder botão na tela é só gentileza.
   ============================================================ */
const db = require('./db');
const u = require('./util');

/* ---------------- o que dá para liberar para cada pessoa ---------------- */
const CAPACIDADES = [
  ['ver_leads', 'Visualizar leads', 'Enxerga os leads, as listas e a lista de bloqueio.'],
  ['atender', 'Trabalhar os leads', 'Edita o cadastro, muda de etapa, anota, define o responsável e bloqueia contato.'],
  ['gerar_listas', 'Gerar listas', 'Importa planilha, reaproveita a base, remove contatos e apaga listas.'],
  ['scripts', 'Alterar segmentos', 'Cria e edita os segmentos (nichos).'],
  ['exportar', 'Exportar dados', 'Baixa os contatos em planilha.'],
  ['whatsapps', 'Conectar WhatsApps', 'Cria, conecta pelo QR code, desconecta e remove os números de WhatsApp da Prospecção.'],
  ['agendar', 'Agendar reuniões', 'Agenda, remarca e cancela reuniões dos leads com os closers.']
];
const CAP_CHAVES = CAPACIDADES.map(function (c) { return c[0]; });

/* ---------------- o caminho do lead (pipeline) ---------------- */
const ETAPAS = [
  ['novo', 'Novo lead'], ['autorizado', 'Contato autorizado'], ['atendimento', 'Em atendimento'], ['respondeu', 'Respondeu'],
  ['interessado', 'Interessado'], ['qualificado', 'Qualificado'], ['agendada', 'Reunião agendada'], ['realizada', 'Reunião realizada'],
  ['negociacao', 'Em negociação'], ['fechado', 'Fechado'], ['no_show', 'No-show'], ['sem_interesse', 'Sem interesse'],
  ['contato_futuro', 'Contato futuro'], ['perdido', 'Perdido']
];
const ETAPA_NOME = {};
ETAPAS.forEach(function (e) { ETAPA_NOME[e[0]] = e[1]; });
const ORIGENS = { planilha: 'Planilha', reaproveitada: 'Base reaproveitada', manual: 'Cadastro manual', maps: 'Google Maps', gov: 'Base pública de CNPJ' };
const AUTORIZACOES = { nao_verificada: 'Não verificada', autorizado: 'Autorizado', nao_autorizado: 'Não autorizado' };
const CAMPOS_TEXTO = { nome_fantasia: 160, razao_social: 200, responsavel: 120, email: 160, site: 200, instagram: 120, cidade: 80, uf: 2, cnae: 12, cnae_descricao: 200, porte: 40, observacoes: 2000 };

function agora() { return new Date().toISOString(); }
function limpa(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
// Um id que veio de fora: se não tiver cara de id, vira um que não existe (a busca responde "não encontrado" em vez de erro do banco).
function idDe(v) { return eUuid(v) ? String(v) : '00000000-0000-0000-0000-000000000000'; }
function semAcento(v) { return String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); }

// CNPJ: 14 dígitos com os dois verificadores certos. Qualquer outra coisa vira vazio.
function cnpjLimpo(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return '';
  const conta = function (base) {
    let soma = 0, peso = base.length - 7;
    for (let i = 0; i < base.length; i++) { soma += Number(base[i]) * peso; peso = peso === 2 ? 9 : peso - 1; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = conta(d.slice(0, 12)), d2 = conta(d.slice(0, 12) + d1);
  return (d1 === Number(d[12]) && d2 === Number(d[13])) ? d : '';
}
// Telefone brasileiro com DDD: guarda só dígitos, com 55 na frente. Fora do formato vira vazio.
function telefoneLimpo(v) {
  let d = u.normalizePhone(v);
  if (!d) return '';
  if (d.indexOf('55') !== 0) return '';
  const resto = d.slice(2);
  if (resto.length !== 10 && resto.length !== 11) return '';
  if (Number(resto.slice(0, 2)) < 11) return '';
  if (/^(\d)\1+$/.test(resto.slice(2))) return '';
  return d;
}
function numero(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) && v >= 0 ? v : null;
  let s = String(v).replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56 (brasileiro)
  const n = Number(s);
  return isFinite(n) && n >= 0 ? n : null;
}
function simNao(v) {
  const t = semAcento(v).trim();
  if (['sim', 's', 'true', '1', 'autorizado', 'autorizou', 'yes', 'x'].indexOf(t) >= 0) return 'autorizado';
  if (['nao', 'n', 'false', '0', 'nao autorizado', 'no'].indexOf(t) >= 0) return 'nao_autorizado';
  return '';
}
// O texto por onde a pesquisa procura: tudo junto, minúsculo e sem acento.
function buscaDe(c) {
  return semAcento([c.nome_fantasia, c.razao_social, c.responsavel, c.cnpj, c.telefone, c.email, c.cidade, c.uf].filter(Boolean).join(' ')).slice(0, 600);
}
// Uma linha qualquer (da planilha ou do formulário) vira os campos do contato, já limpos.
function campos(bruto) {
  const b = bruto || {}, c = {};
  Object.keys(CAMPOS_TEXTO).forEach(function (k) { if (b[k] !== undefined) c[k] = limpa(b[k], CAMPOS_TEXTO[k]) || null; });
  if (c.uf) c.uf = c.uf.toUpperCase();
  if (c.email && !u.isEmail(c.email)) c.email = null;
  if (c.instagram) c.instagram = c.instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '') || null;
  if (b.cnpj !== undefined) c.cnpj = cnpjLimpo(b.cnpj) || null;
  if (b.telefone !== undefined) c.telefone = telefoneLimpo(b.telefone) || null;
  if (b.capital_social !== undefined) c.capital_social = numero(b.capital_social);
  return c;
}
function nomeDe(c) { return c.nome_fantasia || c.razao_social || c.responsavel || (c.telefone ? 'Contato ' + c.telefone.slice(-4) : 'Sem nome'); }
function paraTela(c) {
  return { id: c.id, nome: nomeDe(c), nome_fantasia: c.nome_fantasia || '', razao_social: c.razao_social || '', cnpj: c.cnpj || '', telefone: c.telefone || '', responsavel: c.responsavel || '',
    email: c.email || '', site: c.site || '', instagram: c.instagram || '', cidade: c.cidade || '', uf: c.uf || '', cnae: c.cnae || '', cnae_descricao: c.cnae_descricao || '',
    capital_social: c.capital_social == null ? null : Number(c.capital_social), porte: c.porte || '', origem: c.origem, origem_nome: ORIGENS[c.origem] || c.origem, segmento_id: c.segmento_id || null,
    etapa: c.etapa, etapa_nome: ETAPA_NOME[c.etapa] || c.etapa, etapa_em: c.etapa_em, responsavel_id: c.responsavel_id || null, autorizacao: c.autorizacao, autorizacao_nome: AUTORIZACOES[c.autorizacao] || c.autorizacao,
    autorizacao_obs: c.autorizacao_obs || '', whatsapp: c.whatsapp, cliente_start: !!c.cliente_start, observacoes: c.observacoes || '', ultimo_contato_em: c.ultimo_contato_em || null,
    criado_em: c.created_at, atualizado_em: c.updated_at, entrou_em: c.entrou_em || undefined };
}

/* ---------------- quem pode o quê ---------------- */
async function acessos() {
  try { const l = await db.selectOne('settings', { key: 'eq.prospeccao_acessos', select: 'value' }); return (l && l.value && typeof l.value === 'object') ? l.value : {}; }
  catch (e) { return {}; }
}
// O Dono pode tudo. Os demais só o que o Dono marcou para eles.
async function capacidades(c) {
  if (c.papel === 'dono') return { dono: true, lista: CAP_CHAVES.slice() };
  const uid = c.usuario && c.usuario.id;
  if (!uid) return { dono: false, lista: [] };
  const meus = (await acessos())[uid];
  return { dono: false, lista: Array.isArray(meus) ? CAP_CHAVES.filter(function (k) { return meus.indexOf(k) >= 0; }) : [] };
}
async function pessoas() {
  let us = [];
  try { us = await db.select('panel_users', { active: 'is.true', select: 'id,name,role,modulos', order: 'name.asc' }); } catch (e) { us = []; }
  const perms = require('./perms');
  return us.filter(function (x) { return x.role === 'dono' || perms.modulosLimpos(x.modulos) === null || perms.modulosLimpos(x.modulos).indexOf('prospeccao') >= 0; })
    .map(function (x) { return { id: x.id, nome: x.name, papel: x.role }; });
}
async function telaAcessos() {
  const mapa = await acessos();
  return { capacidades: CAPACIDADES.map(function (x) { return { chave: x[0], nome: x[1], explica: x[2] }; }),
    pessoas: (await pessoas()).map(function (p) { return Object.assign({}, p, { dono: p.papel === 'dono', lista: p.papel === 'dono' ? CAP_CHAVES.slice() : CAP_CHAVES.filter(function (k) { return (mapa[p.id] || []).indexOf(k) >= 0; }) }); }) };
}
async function salvaAcessos(body, autor) {
  const b = body || {};
  if (!eUuid(b.usuario_id)) return { erro: 'Escolha a pessoa.' };
  const alvo = await db.selectOne('panel_users', { id: 'eq.' + b.usuario_id, select: 'id,name,role' });
  if (!alvo) return { erro: 'Pessoa não encontrada.', status: 404 };
  if (alvo.role === 'dono') return { erro: 'O Dono já pode tudo: não há o que marcar.' };
  const lista = CAP_CHAVES.filter(function (k) { return Array.isArray(b.lista) && b.lista.indexOf(k) >= 0; });
  const mapa = await acessos();
  if (lista.length) mapa[alvo.id] = lista; else delete mapa[alvo.id];
  await db.upsert('settings', { key: 'prospeccao_acessos', value: mapa }, 'key');
  await auditoria(autor, 'prospeccao_acesso', alvo.name, { capacidades: lista });
  return { ok: true, lista: lista };
}
async function auditoria(autor, acao, alvo, detalhe) {
  try { await db.insert('audit_log', { user_id: autor.uid || null, user_name: autor.nome, user_email: autor.email || '', action: acao, target: alvo || null, detail: detalhe || {} }); }
  catch (e) { console.error('[prospeccao/auditoria]', e.message); }
}
async function historia(itens) {
  if (!itens.length) return;
  try { await db.insert('pr_historico', itens.map(function (i) { return Object.assign({ created_at: agora() }, i); })); }
  catch (e) { console.error('[prospeccao/historico]', e.message); }
}

/* ---------------- segmentos ---------------- */
async function segmentos() {
  const l = await db.select('pr_segmentos', { select: '*', order: 'nome.asc' });
  return l.map(function (s) { return { id: s.id, nome: s.nome, nicho: s.nicho || '', descricao: s.descricao || '', ativo: s.ativo !== false }; });
}
async function salvaSegmento(body, autor) {
  const b = body || {}, nome = limpa(b.nome, 80);
  if (!nome) return { erro: 'Escreva o nome do segmento.' };
  const todos = await db.select('pr_segmentos', { select: 'id,nome' });
  const igual = todos.filter(function (s) { return semAcento(s.nome) === semAcento(nome) && s.id !== b.id; })[0];
  if (igual) return { erro: 'Já existe um segmento chamado "' + igual.nome + '".', status: 409, id: igual.id };
  const dados = { nome: nome, nicho: limpa(b.nicho, 80) || null, descricao: limpa(b.descricao, 400) || null, ativo: b.ativo !== false, updated_at: agora() };
  let linha;
  if (eUuid(b.id)) { linha = await db.update('pr_segmentos', dados, { id: 'eq.' + b.id }); if (!linha) return { erro: 'Segmento não encontrado.', status: 404 }; }
  else linha = await db.insert('pr_segmentos', Object.assign({ criado_por: autor.nome, created_at: agora() }, dados));
  return { ok: true, segmento: { id: linha.id, nome: linha.nome, nicho: linha.nicho || '', descricao: linha.descricao || '', ativo: linha.ativo !== false } };
}
// "segmento_id" ou "novo_segmento" (o nome de um que ainda não existe): devolve o id.
async function resolveSegmento(b, autor, pode) {
  if (eUuid(b.segmento_id)) { const s = await db.selectOne('pr_segmentos', { id: 'eq.' + b.segmento_id, select: 'id' }); return s ? { id: s.id } : { erro: 'Segmento não encontrado.' }; }
  const novo = limpa(b.novo_segmento, 80);
  if (!novo) return { id: null };
  const igual = (await db.select('pr_segmentos', { select: 'id,nome' })).filter(function (x) { return semAcento(x.nome) === semAcento(novo); })[0];
  if (igual) return { id: igual.id };                                      // já existia com esse nome: usa ele
  if (!pode) return { erro: 'O seu acesso não permite criar segmento. Escolha um que já existe.', status: 403 };
  const r = await salvaSegmento({ nome: novo, nicho: b.nicho }, autor);
  if (r.erro) return r;
  return { id: r.segmento.id };
}

/* ---------------- a lista de bloqueio ---------------- */
async function bloqueados(telefones, cnpjs) {
  const fora = { tel: {}, cnpj: {} };
  for (let i = 0; i < telefones.length; i += 150) (await db.select('pr_supressao', { telefone: 'in.(' + telefones.slice(i, i + 150).join(',') + ')', select: 'telefone' })).forEach(function (s) { fora.tel[s.telefone] = true; });
  for (let i = 0; i < cnpjs.length; i += 150) (await db.select('pr_supressao', { cnpj: 'in.(' + cnpjs.slice(i, i + 150).join(',') + ')', select: 'cnpj' })).forEach(function (s) { fora.cnpj[s.cnpj] = true; });
  return fora;
}
async function listaBloqueio(params) {
  const pagina = Math.max(1, Number(params.pagina) || 1), por = 50, q = { select: '*', order: 'created_at.desc', limit: por, offset: (pagina - 1) * por };
  const termo = String(params.busca || '').replace(/\D/g, '');
  if (termo.length >= 4) q.telefone = 'like.*' + termo + '*';
  const filtro = {}; if (q.telefone) filtro.telefone = q.telefone;
  return { itens: (await db.select('pr_supressao', q)).map(function (s) { return { id: s.id, telefone: s.telefone || '', cnpj: s.cnpj || '', nome: s.nome || '', motivo: s.motivo || '', origem: s.origem, por: s.criado_por || '', em: s.created_at }; }),
    total: await db.count('pr_supressao', filtro), pagina: pagina, por: por };
}
// Bloqueia um contato (ou um telefone/CNPJ solto). Nunca apaga o cadastro: só impede novas mensagens.
async function bloquear(body, autor) {
  const b = body || {};
  let contato = null;
  if (eUuid(b.contato_id)) { contato = await db.selectOne('pr_contatos', { id: 'eq.' + b.contato_id, select: '*' }); if (!contato) return { erro: 'Contato não encontrado.', status: 404 }; }
  const tel = contato ? contato.telefone : telefoneLimpo(b.telefone), cnpj = contato ? contato.cnpj : cnpjLimpo(b.cnpj);
  if (!tel && !cnpj) return { erro: 'Informe um telefone com DDD ou um CNPJ válido.' };
  const motivo = limpa(b.motivo, 200) || 'Pediu para não receber mensagens';
  const ja = await bloqueados(tel ? [tel] : [], cnpj ? [cnpj] : []);
  const novos = [];
  const base = { nome: contato ? nomeDe(contato) : (limpa(b.nome, 120) || null), motivo: motivo, origem: contato ? 'pedido_do_contato' : 'manual', contato_id: contato ? contato.id : null, criado_por: autor.nome, created_at: agora() };
  // uma ficha para o telefone e outra para o CNPJ: assim o bloqueio pega a empresa mesmo se ela voltar com outro número
  if (tel && !ja.tel[tel]) novos.push(Object.assign({ telefone: tel, cnpj: null }, base));
  if (cnpj && !ja.cnpj[cnpj]) novos.push(Object.assign({ telefone: null, cnpj: cnpj }, base));
  for (const n of novos) { try { await db.insert('pr_supressao', n); } catch (e) { /* já estava bloqueado: é o que queríamos */ } }
  if (contato) {
    await db.update('pr_contatos', { autorizacao: 'nao_autorizado', autorizacao_obs: motivo, updated_at: agora() }, { id: 'eq.' + contato.id });
    await historia([{ contato_id: contato.id, tipo: 'bloqueio', texto: 'Entrou na lista de bloqueio: ' + motivo, autor: autor.nome }]);
  }
  return { ok: true, novos: novos.length };
}
async function desbloquear(body, autor) {
  const s = await db.selectOne('pr_supressao', { id: 'eq.' + idDe((body || {}).id), select: '*' });
  if (!s) return { erro: 'Registro não encontrado.', status: 404 };
  await db.remove('pr_supressao', { id: 'eq.' + s.id });
  if (s.contato_id) await historia([{ contato_id: s.contato_id, tipo: 'bloqueio', texto: 'Saiu da lista de bloqueio (' + (s.telefone || s.cnpj) + ')', autor: autor.nome }]);
  await auditoria(autor, 'prospeccao_desbloqueio', s.telefone || s.cnpj, { motivo_original: s.motivo });
  return { ok: true };
}

/* ---------------- leads: listar, quadro, ficha ---------------- */
function filtroDe(params) {
  const f = { excluido_em: 'is.null' };
  const cru = String(params.busca || '').trim(), digitos = cru.replace(/\D/g, '');
  const termo = semAcento(cru).replace(/[*,()%\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  // telefone ou CNPJ digitado com pontuação — "(13) 99701-0001", "11.222.333/0001-81": procura só pelos números
  if (digitos.length >= 6 && /^[\d\s().\/+-]+$/.test(cru)) f.busca = 'like.*' + digitos.replace(/^55(?=\d{10,11}$)/, '').slice(0, 20) + '*';
  else if (termo) f.busca = 'like.*' + termo.replace(/ /g, '*') + '*';
  if (ETAPA_NOME[params.etapa]) f.etapa = 'eq.' + params.etapa;
  if (eUuid(params.segmento)) f.segmento_id = 'eq.' + params.segmento;
  if (params.segmento === 'sem') f.segmento_id = 'is.null';
  if (eUuid(params.responsavel)) f.responsavel_id = 'eq.' + params.responsavel;
  if (params.responsavel === 'sem') f.responsavel_id = 'is.null';
  if (AUTORIZACOES[params.autorizacao]) f.autorizacao = 'eq.' + params.autorizacao;
  if (ORIGENS[params.origem]) f.origem = 'eq.' + params.origem;
  if (params.com_telefone === '1') f.telefone = 'not.is.null';
  return f;
}
const ORDENS = { recentes: 'created_at.desc', atualizados: 'updated_at.desc', nome: 'busca.asc', etapa: 'etapa_em.desc', antigos: 'created_at.asc' };
async function leads(params) {
  const por = Math.min(100, Math.max(10, Number(params.por) || 30)), pagina = Math.max(1, Number(params.pagina) || 1);
  const f = filtroDe(params), naLista = eUuid(params.lista);
  const tabela = naLista ? 'pr_lista_contatos_v' : 'pr_contatos';
  if (naLista) f.lista_id = 'eq.' + params.lista;
  const ordem = naLista && !ORDENS[params.ordem] ? 'entrou_em.desc' : (ORDENS[params.ordem] || ORDENS.recentes);
  const [itens, total] = await Promise.all([
    db.select(tabela, Object.assign({ select: '*', order: ordem, limit: por, offset: (pagina - 1) * por }, f)),
    db.count(tabela, f)
  ]);
  return { itens: itens.map(paraTela), total: total, pagina: pagina, por: por };
}
// O quadro (Kanban): quantos há em cada etapa e os mais recentes de cada uma.
async function quadro(params) {
  const f = filtroDe(Object.assign({}, params, { etapa: '' })), POR_COLUNA = 25;
  const contas = await u.emParalelo(ETAPAS, 7, function (e) { return db.count('pr_contatos', Object.assign({}, f, { etapa: 'eq.' + e[0] })); });
  const cartoes = await u.emParalelo(ETAPAS, 7, function (e, i) {
    if (!contas[i] || contas[i].falhou) return [];
    return db.select('pr_contatos', Object.assign({ select: '*', order: 'etapa_em.desc', limit: POR_COLUNA }, f, { etapa: 'eq.' + e[0] }));
  });
  return { colunas: ETAPAS.map(function (e, i) {
    const lista = Array.isArray(cartoes[i]) ? cartoes[i] : [];
    return { etapa: e[0], nome: e[1], total: (contas[i] && contas[i].falhou) ? lista.length : Number(contas[i]) || 0, itens: lista.map(paraTela) };
  }), por_coluna: POR_COLUNA };
}
async function ficha(params) {
  const c = await db.selectOne('pr_contatos', { id: 'eq.' + idDe(params.id), excluido_em: 'is.null', select: '*' });
  if (!c) return { erro: 'Contato não encontrado.', status: 404 };
  const [hist, elos, bloq] = await Promise.all([
    db.select('pr_historico', { contato_id: 'eq.' + c.id, select: '*', order: 'created_at.desc', limit: 80 }),
    db.select('pr_lista_contatos', { contato_id: 'eq.' + c.id, select: 'lista_id,created_at' }),
    bloqueados(c.telefone ? [c.telefone] : [], c.cnpj ? [c.cnpj] : [])
  ]);
  const ids = elos.map(function (e) { return e.lista_id; });
  const listas = ids.length ? await db.select('pr_listas', { id: 'in.(' + ids.join(',') + ')', select: 'id,nome,origem,excluido_em' }) : [];
  // o que veio junto do Google Maps (categoria, nota, endereço, link): só para mostrar na ficha
  const od = c.origem_detalhe && typeof c.origem_detalhe === 'object' ? c.origem_detalhe : {};
  const maps = c.origem === 'maps' ? { categoria: od.categoria || '', nota: od.nota == null ? null : Number(od.nota), avaliacoes: od.avaliacoes == null ? null : Number(od.avaliacoes), endereco: od.endereco || '', maps_url: od.maps_url || '' } : null;
  return { contato: Object.assign(paraTela(c), { bloqueado: !!(bloq.tel[c.telefone] || bloq.cnpj[c.cnpj]), maps: maps }),
    historico: hist.map(function (h) { return { id: h.id, tipo: h.tipo, texto: h.texto || '', autor: h.autor || '', em: h.created_at }; }),
    listas: listas.filter(function (l) { return !l.excluido_em; }).map(function (l) { return { id: l.id, nome: l.nome, origem: ORIGENS[l.origem] || l.origem }; }) };
}
// Já existe alguém com este CNPJ ou este telefone? (fora o próprio)
async function gemeo(cnpj, telefone, menosId) {
  if (cnpj) { const a = await db.selectOne('pr_contatos', { cnpj: 'eq.' + cnpj, excluido_em: 'is.null', select: 'id,nome_fantasia,razao_social,telefone,responsavel' }); if (a && a.id !== menosId) return a; }
  if (telefone) { const a = await db.selectOne('pr_contatos', { telefone: 'eq.' + telefone, excluido_em: 'is.null', select: 'id,nome_fantasia,razao_social,telefone,responsavel' }); if (a && a.id !== menosId) return a; }
  return null;
}
async function telefonesDeClientes() {
  const mapa = {};
  try { (await db.select('finance_customers', { ativo: 'is.true', select: 'telefone', limit: 1000 })).forEach(function (c) { const t = telefoneLimpo(c.telefone); if (t) mapa[t] = true; }); }
  catch (e) { /* sem a tabela de clientes, ninguém é marcado como cliente */ }
  return mapa;
}
async function salvaLead(body, autor) {
  const b = body || {}, id = eUuid(b.id) ? b.id : null;
  const atual = id ? await db.selectOne('pr_contatos', { id: 'eq.' + id, excluido_em: 'is.null', select: '*' }) : null;
  if (id && !atual) return { erro: 'Contato não encontrado.', status: 404 };
  const c = campos(b), notas = [];
  if (b.cnpj !== undefined && String(b.cnpj || '').replace(/\D/g, '') && !c.cnpj) return { erro: 'Esse CNPJ não é válido. Confira os números.' };
  if (b.telefone !== undefined && String(b.telefone || '').replace(/\D/g, '') && !c.telefone) return { erro: 'Telefone inválido. Informe com DDD.' };
  if (b.email !== undefined && limpa(b.email) && !c.email) return { erro: 'E-mail inválido.' };
  const depois = Object.assign({}, atual || {}, c);
  if (!depois.cnpj && !depois.telefone) return { erro: 'Informe pelo menos o telefone (com DDD) ou o CNPJ.' };
  if (!depois.nome_fantasia && !depois.razao_social && !depois.responsavel) return { erro: 'Escreva o nome da empresa ou do responsável.' };
  const igual = await gemeo(c.cnpj !== undefined ? c.cnpj : null, c.telefone !== undefined ? c.telefone : null, id);
  if (igual) return { erro: 'Já existe um contato com esse ' + (igual.telefone && igual.telefone === c.telefone ? 'telefone' : 'CNPJ') + ': ' + nomeDe(igual) + '.', status: 409, id: igual.id };
  if (b.segmento_id !== undefined) c.segmento_id = eUuid(b.segmento_id) ? b.segmento_id : null;
  if (b.responsavel_id !== undefined) {
    c.responsavel_id = eUuid(b.responsavel_id) ? b.responsavel_id : null;
    if (c.responsavel_id) { const p = (await pessoas()).filter(function (x) { return x.id === c.responsavel_id; })[0]; if (!p) return { erro: 'Essa pessoa não tem acesso à Prospecção.' }; if (!atual || atual.responsavel_id !== p.id) notas.push('Responsável: ' + p.nome); }
    else if (atual && atual.responsavel_id) notas.push('Ficou sem responsável');
  }
  if (b.autorizacao !== undefined) {
    if (!AUTORIZACOES[b.autorizacao]) return { erro: 'Autorização inválida.' };
    c.autorizacao = b.autorizacao; c.autorizacao_obs = limpa(b.autorizacao_obs, 200) || null;
    if (b.autorizacao === 'autorizado' && !c.autorizacao_obs) return { erro: 'Diga de onde veio a autorização (ex.: "pediu contato pelo site em 12/12").' };
    if (!atual || atual.autorizacao !== c.autorizacao) notas.push('Autorização: ' + AUTORIZACOES[c.autorizacao] + (c.autorizacao_obs ? ' — ' + c.autorizacao_obs : ''));
  }
  c.updated_at = agora();
  c.busca = buscaDe(depois);
  const clientes = await telefonesDeClientes();
  c.cliente_start = !!(depois.telefone && clientes[depois.telefone]);
  let linha;
  try {
    if (atual) linha = await db.update('pr_contatos', c, { id: 'eq.' + atual.id });
    else linha = await db.insert('pr_contatos', Object.assign({ origem: 'manual', etapa: 'novo', etapa_em: agora(), autorizacao: 'nao_verificada', whatsapp: 'nao_verificado', criado_por: autor.nome, created_at: agora() }, c));
  } catch (e) {
    if (e.status === 409 || /duplicate|23505/i.test(e.message)) return { erro: 'Já existe um contato com esse CNPJ ou telefone.', status: 409 };
    throw e;
  }
  if (!atual) notas.unshift('Cadastrado à mão');
  else if (!notas.length) notas.push('Cadastro atualizado');
  await historia(notas.map(function (t) { return { contato_id: linha.id, tipo: atual ? 'edicao' : 'criado', texto: t, autor: autor.nome }; }));
  return { ok: true, contato: paraTela(linha) };
}
async function moveLead(body, autor) {
  const b = body || {};
  if (!ETAPA_NOME[b.etapa]) return { erro: 'Etapa desconhecida.' };
  const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).filter(eUuid).slice(0, 200);
  if (!ids.length) return { erro: 'Escolha o lead.' };
  const antes = await db.select('pr_contatos', { id: 'in.(' + ids.join(',') + ')', excluido_em: 'is.null', select: 'id,etapa' });
  const mudam = antes.filter(function (c) { return c.etapa !== b.etapa; });
  if (!mudam.length) return { ok: true, movidos: 0 };
  await db.update('pr_contatos', { etapa: b.etapa, etapa_em: agora(), updated_at: agora() }, { id: 'in.(' + mudam.map(function (c) { return c.id; }).join(',') + ')' });
  await historia(mudam.map(function (c) { return { contato_id: c.id, tipo: 'etapa', texto: (ETAPA_NOME[c.etapa] || c.etapa) + ' → ' + ETAPA_NOME[b.etapa], autor: autor.nome, dados: { de: c.etapa, para: b.etapa } }; }));
  return { ok: true, movidos: mudam.length };
}
async function anotaLead(body, autor) {
  const b = body || {}, texto = String(b.texto == null ? '' : b.texto).trim().slice(0, 2000);
  if (!texto) return { erro: 'Escreva a anotação.' };
  const c = await db.selectOne('pr_contatos', { id: 'eq.' + idDe(b.id), excluido_em: 'is.null', select: 'id' });
  if (!c) return { erro: 'Contato não encontrado.', status: 404 };
  await historia([{ contato_id: c.id, tipo: 'nota', texto: texto, autor: autor.nome }]);
  await db.update('pr_contatos', { updated_at: agora() }, { id: 'eq.' + c.id });
  return { ok: true };
}

/* ---------------- listas ---------------- */
async function listas() {
  const ls = await db.select('pr_listas', { excluido_em: 'is.null', select: '*', order: 'created_at.desc', limit: 200 });
  const segs = await segmentos(), nomeSeg = {};
  segs.forEach(function (s) { nomeSeg[s.id] = s.nome; });
  // os números de cada lista saem do banco na hora (não de uma conta guardada que pode envelhecer)
  const numeros = await u.emParalelo(ls, 5, async function (l) {
    const base = { lista_id: 'eq.' + l.id };
    const [total, comTel, autorizados, trabalhados] = await Promise.all([db.count('pr_lista_contatos_v', base), db.count('pr_lista_contatos_v', Object.assign({ telefone: 'not.is.null' }, base)),
      db.count('pr_lista_contatos_v', Object.assign({ autorizacao: 'eq.autorizado' }, base)), db.count('pr_lista_contatos_v', Object.assign({ etapa: 'neq.novo' }, base))]);
    return { total: total, com_telefone: comTel, autorizados: autorizados, trabalhados: trabalhados };
  });
  return { listas: ls.map(function (l, i) {
    const n = numeros[i] && !numeros[i].falhou ? numeros[i] : { total: null, com_telefone: null, autorizados: null, trabalhados: null };
    return { id: l.id, nome: l.nome, nicho: l.nicho || '', origem: l.origem, origem_nome: ORIGENS[l.origem] || l.origem, segmento_id: l.segmento_id || null, segmento: l.segmento_id ? (nomeSeg[l.segmento_id] || '') : '',
      status: l.status, criado_por: l.criado_por || '', criado_em: l.created_at, resumo: l.resumo || null, total: n.total, com_telefone: n.com_telefone, autorizados: n.autorizados, trabalhados: n.trabalhados };
  }), segmentos: segs, origens: ORIGENS };
}
async function criaLista(body, autor, podeSegmento) {
  const b = body || {}, nome = limpa(b.nome, 120);
  if (!nome) return { erro: 'Dê um nome para a lista.' };
  const origem = ['reaproveitada', 'maps'].indexOf(b.origem) >= 0 ? b.origem : 'planilha';
  const seg = await resolveSegmento(b, autor, podeSegmento);
  if (seg.erro) return seg;
  const l = await db.insert('pr_listas', { nome: nome, nicho: limpa(b.nicho, 80) || null, origem: origem, segmento_id: seg.id, filtros: b.filtros && typeof b.filtros === 'object' ? b.filtros : null,
    status: 'gerando', criado_por: autor.nome, created_at: agora(), updated_at: agora() });
  return { ok: true, id: l.id, segmento_id: seg.id };
}
async function fechaLista(body) {
  const b = body || {}, l = await db.selectOne('pr_listas', { id: 'eq.' + idDe(b.id), excluido_em: 'is.null', select: 'id' });
  if (!l) return { erro: 'Lista não encontrada.', status: 404 };
  const r = b.resumo && typeof b.resumo === 'object' ? b.resumo : {}, resumo = {};
  ['total', 'validos', 'invalidos', 'duplicados', 'existentes', 'novos', 'bloqueados'].forEach(function (k) { resumo[k] = Math.max(0, Math.round(Number(r[k]) || 0)); });
  if (r.arquivo) resumo.arquivo = limpa(r.arquivo, 160);
  if (r.custo_usd !== undefined && r.custo_usd !== null && isFinite(Number(r.custo_usd))) resumo.custo_usd = Number(r.custo_usd);      // quanto o Apify cobrou pela pesquisa
  if (r.falha) resumo.falha = limpa(r.falha, 240);
  await db.update('pr_listas', { status: 'pronta', resumo: resumo, updated_at: agora() }, { id: 'eq.' + l.id });
  return { ok: true };
}
async function apagaLista(body, autor) {
  const l = await db.selectOne('pr_listas', { id: 'eq.' + idDe((body || {}).id), excluido_em: 'is.null', select: 'id,nome' });
  if (!l) return { erro: 'Lista não encontrada.', status: 404 };
  // a lista some; os contatos e o histórico deles continuam no sistema
  await db.update('pr_listas', { excluido_em: agora(), updated_at: agora() }, { id: 'eq.' + l.id });
  await auditoria(autor, 'prospeccao_lista_apagada', l.nome, {});
  return { ok: true };
}
async function tiraDaLista(body, autor) {
  const b = body || {}, ids = (Array.isArray(b.ids) ? b.ids : []).filter(eUuid).slice(0, 300);
  const l = await db.selectOne('pr_listas', { id: 'eq.' + idDe(b.lista_id), excluido_em: 'is.null', select: 'id,nome' });
  if (!l) return { erro: 'Lista não encontrada.', status: 404 };
  if (!ids.length) return { erro: 'Marque os contatos.' };
  const saiu = await db.remove('pr_lista_contatos', { lista_id: 'eq.' + l.id, contato_id: 'in.(' + ids.join(',') + ')' });
  const feitos = Array.isArray(saiu) ? saiu : [];
  await historia(feitos.map(function (e) { return { contato_id: e.contato_id, tipo: 'lista', texto: 'Saiu da lista "' + l.nome + '"', autor: autor.nome }; }));
  return { ok: true, removidos: feitos.length };
}

/* ---------------- importar: uma leva de linhas por vez ----------------
   A tela lê a planilha e manda as linhas em levas (até 300). Com
   simular=true nada é gravado: o servidor só diz o que faria com cada
   linha — é assim que a prévia ("válidos, inválidos, repetidos, já
   existentes, novos") mostra exatamente o que vai acontecer. */
async function importa(body, autor, opcoes) {
  // opcoes só existe quando quem chama é o próprio servidor (a lista do Google Maps): de onde vêm as linhas e o nome disso no histórico
  const b = body || {}, simular = b.simular === true, deFora = opcoes || {}, origem = deFora.origem === 'maps' ? 'maps' : 'planilha', rotulo = deFora.rotulo || 'planilha';
  const linhas = Array.isArray(b.linhas) ? b.linhas.slice(0, 300) : [];
  if (!linhas.length) return { erro: 'Nenhuma linha para importar.' };
  let lista = null;
  if (!simular) {
    lista = await db.selectOne('pr_listas', { id: 'eq.' + idDe(b.lista_id), excluido_em: 'is.null', select: 'id,nome,segmento_id' });
    if (!lista) return { erro: 'Lista não encontrada.', status: 404 };
  }
  // 1) limpa cada linha e decide a "chave" dela (CNPJ, ou telefone quando não há CNPJ)
  const prontas = linhas.map(function (bruta) {
    const c = campos(Object.assign({ cnpj: '', telefone: '' }, bruta || {}));
    const aut = bruta && bruta.autorizacao !== undefined ? simNao(bruta.autorizacao) : '';
    if (!c.cnpj && !c.telefone) return { st: 'invalido', motivo: String((bruta && (bruta.telefone || bruta.cnpj)) || '').trim() ? 'telefone ou CNPJ fora do formato' : 'sem telefone e sem CNPJ' };
    return { st: 'ok', c: c, aut: aut, chave: c.cnpj ? 'c' + c.cnpj : 't' + c.telefone, det: origem === 'maps' && bruta && bruta._detalhe && typeof bruta._detalhe === 'object' ? bruta._detalhe : null };
  });
  const validas = prontas.filter(function (p) { return p.st === 'ok'; });
  const tels = Array.from(new Set(validas.map(function (p) { return p.c.telefone; }).filter(Boolean)));
  const cnpjs = Array.from(new Set(validas.map(function (p) { return p.c.cnpj; }).filter(Boolean)));
  // 2) o que já existe no sistema e quem está bloqueado
  const porCnpj = {}, porTel = {};
  for (let i = 0; i < cnpjs.length; i += 150) (await db.select('pr_contatos', { cnpj: 'in.(' + cnpjs.slice(i, i + 150).join(',') + ')', excluido_em: 'is.null', select: '*' })).forEach(function (x) { porCnpj[x.cnpj] = x; });
  for (let i = 0; i < tels.length; i += 150) (await db.select('pr_contatos', { telefone: 'in.(' + tels.slice(i, i + 150).join(',') + ')', excluido_em: 'is.null', select: '*' })).forEach(function (x) { porTel[x.telefone] = x; });
  const fora = await bloqueados(tels, cnpjs), clientes = await telefonesDeClientes();
  // 3) decide linha por linha
  const vistos = {}, novos = [], elos = {}, completar = [];
  validas.forEach(function (p) {
    const c = p.c;
    if ((c.telefone && fora.tel[c.telefone]) || (c.cnpj && fora.cnpj[c.cnpj])) { p.st = 'bloqueado'; return; }
    const ja = (c.cnpj && porCnpj[c.cnpj]) || (c.telefone && porTel[c.telefone]) || null;
    // a mesma empresa duas vezes na planilha (mesmo CNPJ, ou mesmo telefone)
    if (vistos['c' + c.cnpj] || vistos['t' + c.telefone] || (ja && vistos['i' + ja.id])) { p.st = 'duplicado'; return; }
    if (ja) vistos['i' + ja.id] = true;                                       // a mesma empresa por dois caminhos: uma linha pelo CNPJ, outra pelo telefone
    if (c.cnpj) vistos['c' + c.cnpj] = true;
    if (c.telefone) vistos['t' + c.telefone] = true;
    if (ja) {
      p.st = 'existente'; p.id = ja.id; elos[ja.id] = true;
      // completa só o que estava em branco: o que já foi preenchido por alguém não é trocado
      const falta = {};
      Object.keys(c).forEach(function (k) { if (c[k] !== null && c[k] !== undefined && (ja[k] === null || ja[k] === undefined || ja[k] === '')) falta[k] = c[k]; });
      if (falta.telefone && porTel[falta.telefone]) delete falta.telefone;       // esse número já é de outro cadastro
      if (falta.cnpj && porCnpj[falta.cnpj]) delete falta.cnpj;
      if (Object.keys(falta).length) completar.push({ id: ja.id, falta: falta, depois: Object.assign({}, ja, falta) });
      return;
    }
    p.st = 'novo';
    novos.push(p);
  });
  const conta = function (st) { return prontas.filter(function (p) { return p.st === st; }).length; };
  const resumo = { total: linhas.length, novos: conta('novo'), existentes: conta('existente'), duplicados: conta('duplicado'), invalidos: conta('invalido'), bloqueados: conta('bloqueado') };
  resumo.validos = resumo.novos + resumo.existentes;
  // na simulação a tela recebe as chaves de cada linha (CNPJ e telefone) para achar repetidas entre uma leva e outra
  if (simular) return { ok: true, simulado: true, resumo: resumo, linhas: prontas.map(function (p) {
    return { st: p.st, chaves: p.c ? [p.c.cnpj ? 'c' + p.c.cnpj : null, p.c.telefone ? 't' + p.c.telefone : null, p.id ? 'i' + p.id : null].filter(Boolean) : [], motivo: p.motivo || undefined };
  }) };

  // 4) grava os novos (de uma vez; se o banco recusar por repetição, vai um por um)
  const momento = agora();
  const linhaNova = function (p) {
    const c = p.c;
    return Object.assign({ nome_fantasia: null, razao_social: null, responsavel: null, email: null, site: null, instagram: null, cidade: null, uf: null, cnae: null, cnae_descricao: null, capital_social: null, porte: null, observacoes: null, cnpj: null, telefone: null }, c, {
      origem: origem, origem_detalhe: Object.assign({ lista: lista.nome }, p.det || {}), segmento_id: lista.segmento_id || null, etapa: p.aut === 'autorizado' ? 'autorizado' : 'novo', etapa_em: momento,
      autorizacao: p.aut || 'nao_verificada', autorizacao_obs: p.aut ? 'Informado na planilha "' + lista.nome + '"' : null, whatsapp: 'nao_verificado',
      cliente_start: !!(c.telefone && clientes[c.telefone]), busca: buscaDe(c), criado_por: autor.nome, created_at: momento, updated_at: momento });
  };
  let criados = [];
  if (novos.length) {
    try { criados = await db.insert('pr_contatos', novos.map(linhaNova)); }
    catch (e) {
      criados = [];
      for (const p of novos) {
        try { criados.push(await db.insert('pr_contatos', linhaNova(p))); }
        catch (e2) {
          // alguém cadastrou a mesma empresa neste meio-tempo: vira "já existia" e entra na lista do mesmo jeito
          const g = await gemeo(p.c.cnpj, p.c.telefone, null);
          if (g) { p.st = 'existente'; p.id = g.id; elos[g.id] = true; resumo.novos--; resumo.existentes++; } else { p.st = 'invalido'; p.motivo = 'o banco recusou a linha'; resumo.novos--; resumo.validos--; resumo.invalidos++; }
        }
      }
    }
    criados.forEach(function (x) { elos[x.id] = true; });
  }
  for (const x of completar) { try { await db.update('pr_contatos', Object.assign({ updated_at: momento, busca: buscaDe(x.depois) }, x.falta), { id: 'eq.' + x.id }); } catch (e) { /* completar é um bônus: não trava a importação */ } }
  // 5) põe todo mundo na lista (quem já estava nela não entra de novo)
  const ids = Object.keys(elos);
  let jaNaLista = {};
  for (let i = 0; i < ids.length; i += 150) (await db.select('pr_lista_contatos', { lista_id: 'eq.' + lista.id, contato_id: 'in.(' + ids.slice(i, i + 150).join(',') + ')', select: 'contato_id' })).forEach(function (e) { jaNaLista[e.contato_id] = true; });
  const entram = ids.filter(function (id) { return !jaNaLista[id]; });
  if (entram.length) await db.upsert('pr_lista_contatos', entram.map(function (id) { return { lista_id: lista.id, contato_id: id, created_at: momento }; }), 'lista_id,contato_id');
  await historia(entram.map(function (id) { return { contato_id: id, tipo: 'lista', texto: 'Entrou na lista "' + lista.nome + '" (' + rotulo + ')', autor: autor.nome }; }));
  return { ok: true, resumo: resumo, na_lista: entram.length };
}

/* ---------------- reaproveitar a base ----------------
   Monta uma lista nova com quem já está no sistema, por filtro.
   Nunca traz quem está bloqueado ou não autorizou. */
const REAPROVEITAR_ETAPAS = ['respondeu', 'interessado', 'contato_futuro', 'no_show', 'realizada', 'sem_interesse', 'perdido', 'novo', 'autorizado', 'atendimento', 'qualificado', 'agendada', 'negociacao'];
function filtroReaproveitar(f) {
  f = f || {};
  const q = { excluido_em: 'is.null', autorizacao: 'neq.nao_autorizado' };
  const etapas = (Array.isArray(f.etapas) ? f.etapas : []).filter(function (e) { return REAPROVEITAR_ETAPAS.indexOf(e) >= 0; });
  if (etapas.length) q.etapa = 'in.(' + etapas.join(',') + ')';
  if (eUuid(f.segmento)) q.segmento_id = 'eq.' + f.segmento;
  if (f.autorizacao === 'autorizado') q.autorizacao = 'eq.autorizado';
  if (f.so_com_telefone) q.telefone = 'not.is.null';
  if (f.sem_clientes !== false) q.cliente_start = 'is.false';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.sem_contato_desde || ''))) q.updated_at = 'lt.' + new Date(f.sem_contato_desde + 'T00:00:00-03:00').toISOString();
  return q;
}
async function reaproveita(body, autor, podeSegmento) {
  const b = body || {}, f = b.filtros || {}, daLista = eUuid(f.lista) ? f.lista : null;
  const q = filtroReaproveitar(f), tabela = daLista ? 'pr_lista_contatos_v' : 'pr_contatos';
  if (daLista) q.lista_id = 'eq.' + daLista;
  const total = await db.count(tabela, q);
  if (b.simular === true) return { ok: true, simulado: true, encontrados: total };
  if (!total) return { erro: 'Nenhum contato combina com esses filtros.' };
  const limite = Math.min(5000, Math.max(1, Math.round(Number(b.quantidade) || total)));
  const criada = await criaLista({ nome: b.nome, nicho: b.nicho, origem: 'reaproveitada', segmento_id: b.segmento_id, novo_segmento: b.novo_segmento, filtros: f }, autor, podeSegmento);
  if (criada.erro) return criada;
  let entrou = 0, fora = 0;
  for (let pulo = 0; entrou < limite; pulo += 500) {
    const leva = await db.select(tabela, Object.assign({ select: 'id,telefone,cnpj', order: 'updated_at.asc', limit: 500, offset: pulo }, q));
    if (!leva.length) break;
    // confere a lista de bloqueio de novo, na hora (o bloqueio pode ter acontecido depois do cadastro)
    const bl = await bloqueados(leva.map(function (c) { return c.telefone; }).filter(Boolean), leva.map(function (c) { return c.cnpj; }).filter(Boolean));
    const boas = leva.filter(function (c) { const b2 = (c.telefone && bl.tel[c.telefone]) || (c.cnpj && bl.cnpj[c.cnpj]); if (b2) fora++; return !b2; }).slice(0, limite - entrou);
    if (boas.length) {
      await db.upsert('pr_lista_contatos', boas.map(function (c) { return { lista_id: criada.id, contato_id: c.id, created_at: agora() }; }), 'lista_id,contato_id');
      await historia(boas.map(function (c) { return { contato_id: c.id, tipo: 'lista', texto: 'Entrou na lista "' + limpa(b.nome, 120) + '" (base reaproveitada)', autor: autor.nome }; }));
      entrou += boas.length;
    }
    if (leva.length < 500) break;
  }
  await fechaLista({ id: criada.id, resumo: { total: entrou + fora, validos: entrou, existentes: entrou, bloqueados: fora } });
  return { ok: true, id: criada.id, na_lista: entrou, bloqueados: fora };
}

/* ---------------- exportar ---------------- */
async function exporta(params, autor) {
  const f = filtroDe(params), naLista = eUuid(params.lista), tabela = naLista ? 'pr_lista_contatos_v' : 'pr_contatos';
  if (naLista) f.lista_id = 'eq.' + params.lista;
  const pagina = Math.max(1, Number(params.pagina) || 1), por = 500;
  const itens = await db.select(tabela, Object.assign({ select: '*', order: 'created_at.asc', limit: por, offset: (pagina - 1) * por }, f));
  if (pagina === 1) await auditoria(autor, 'prospeccao_exportacao', naLista ? 'lista ' + params.lista : 'leads', { filtros: Object.keys(f) });
  return { itens: itens.map(paraTela), pagina: pagina, acabou: itens.length < por };
}

/* ---------------- as portas (chamadas pelo api/comercial.js) ---------------- */
const EXIGE = {
  pr_leads: 'ver_leads', pr_quadro: 'ver_leads', pr_lead: 'ver_leads', pr_listas: 'ver_leads', pr_bloqueio: 'ver_leads', pr_segmentos: 'ver_leads',
  pr_lead_salvar: 'atender', pr_lead_mover: 'atender', pr_lead_nota: 'atender', pr_bloquear: 'atender',
  pr_lista_criar: 'gerar_listas', pr_lista_fechar: 'gerar_listas', pr_importar: 'gerar_listas', pr_reaproveitar: 'gerar_listas', pr_lista_apagar: 'gerar_listas', pr_lista_tirar: 'gerar_listas',
  pr_segmento_salvar: 'scripts', pr_exportar: 'exportar'
};
// Meus WhatsApps (as regras moram em pr-whats.js): tudo ali pede a capacidade "whatsapps"
const whats = require('./pr-whats');
whats.ACOES.forEach(function (a) { EXIGE[a] = 'whatsapps'; });
// Lista pelo Google Maps, via Apify (as regras moram em pr-maps.js): é de quem gera listas
const maps = require('./pr-maps');
maps.ACOES.forEach(function (a) { EXIGE[a] = 'gerar_listas'; });
// Agenda inteligente (as regras moram em pr-agenda.js): cada ação diz a permissão que pede; três são só do Dono
const agenda = require('./pr-agenda');
Object.keys(agenda.CAPS).forEach(function (a) { EXIGE[a] = agenda.CAPS[a]; });
const SO_DONO = ['pr_acessos', 'pr_acessos_salvar', 'pr_desbloquear'].concat(agenda.SO_DONO);
const ACOES = ['pr_eu'].concat(Object.keys(EXIGE), SO_DONO);

async function rota(action, c) {
  const res = c.res, params = c.params || {};
  const diz = function (r) { if (r && r.erro) return u.fail(res, r.status || 400, r.erro, r.id ? { id: r.id } : undefined); return u.ok(res, r || {}); };
  const corpo = async function () { return (await u.readBody(c.req)) || {}; };
  const sessao = c.sessao || {};
  const autor = { uid: sessao.uid || null, nome: sessao.nome || 'Senha mestra', email: sessao.email || '' };
  const cap = await capacidades(c);
  const pode = function (k) { return cap.dono || cap.lista.indexOf(k) >= 0; };

  if (action === 'pr_eu') {
    return diz({ dono: cap.dono, capacidades: cap.lista, etapas: ETAPAS.map(function (e) { return { chave: e[0], nome: e[1] }; }), origens: ORIGENS, autorizacoes: AUTORIZACOES,
      eu: autor.uid, pessoas: cap.lista.length ? await pessoas() : [], segmentos: cap.lista.length ? await segmentos() : [] });
  }
  if (SO_DONO.indexOf(action) >= 0 && !cap.dono) return u.fail(res, 403, 'Só o Dono (administrador) faz isso na Prospecção.');
  if (EXIGE[action] && !pode(EXIGE[action])) {
    const nome = (CAPACIDADES.filter(function (x) { return x[0] === EXIGE[action]; })[0] || [])[1] || '';
    return u.fail(res, 403, 'O seu acesso à Prospecção não inclui "' + nome + '". Peça ao administrador.');
  }
  if (action.indexOf('pr_wa_') === 0) return whats.rota(action, { req: c.req, res: res, params: params, autor: autor, pessoas: pessoas });
  if (action.indexOf('pr_ag_') === 0) return agenda.rota(action, { req: c.req, res: res, params: params, autor: autor, usuario: c.usuario });
  if (action.indexOf('pr_maps_') === 0) return maps.rota(action, { req: c.req, res: res, params: params, autor: autor, podeSegmento: pode('scripts'), base: { criaLista: criaLista, importa: importa, fechaLista: fechaLista } });
  const escreve = ['pr_leads', 'pr_quadro', 'pr_lead', 'pr_listas', 'pr_bloqueio', 'pr_segmentos', 'pr_acessos', 'pr_exportar'].indexOf(action) < 0;
  if (escreve && c.req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');

  if (action === 'pr_leads') return diz(await leads(params));
  if (action === 'pr_quadro') return diz(await quadro(params));
  if (action === 'pr_lead') return diz(await ficha(params));
  if (action === 'pr_lead_salvar') return diz(await salvaLead(await corpo(), autor));
  if (action === 'pr_lead_mover') return diz(await moveLead(await corpo(), autor));
  if (action === 'pr_lead_nota') return diz(await anotaLead(await corpo(), autor));
  if (action === 'pr_bloqueio') return diz(await listaBloqueio(params));
  if (action === 'pr_bloquear') return diz(await bloquear(await corpo(), autor));
  if (action === 'pr_desbloquear') return diz(await desbloquear(await corpo(), autor));
  if (action === 'pr_segmentos') return diz({ segmentos: await segmentos() });
  if (action === 'pr_segmento_salvar') return diz(await salvaSegmento(await corpo(), autor));
  if (action === 'pr_listas') return diz(await listas());
  if (action === 'pr_lista_criar') return diz(await criaLista(await corpo(), autor, pode('scripts')));
  if (action === 'pr_lista_fechar') return diz(await fechaLista(await corpo()));
  if (action === 'pr_importar') return diz(await importa(await corpo(), autor));
  if (action === 'pr_reaproveitar') return diz(await reaproveita(await corpo(), autor, pode('scripts')));
  if (action === 'pr_lista_apagar') return diz(await apagaLista(await corpo(), autor));
  if (action === 'pr_lista_tirar') return diz(await tiraDaLista(await corpo(), autor));
  if (action === 'pr_exportar') return diz(await exporta(params, autor));
  if (action === 'pr_acessos') return diz(await telaAcessos());
  if (action === 'pr_acessos_salvar') return diz(await salvaAcessos(await corpo(), autor));
  return u.fail(res, 404, 'Acao desconhecida: ' + action);
}

module.exports = { rota, ACOES, CAPACIDADES, ETAPAS, cnpjLimpo, telefoneLimpo, campos, buscaDe, numero, capacidades };
