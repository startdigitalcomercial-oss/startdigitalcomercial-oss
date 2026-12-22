'use strict';
/* ============================================================
   PROSPECÇÃO — AGENDA INTELIGENTE
   ------------------------------------------------------------
   Agenda a reunião de um lead da Prospecção com um closer e
   decide, quando pedem, QUAL closer recebe a oportunidade.

   O QUE É REAPROVEITADO (nada disso é copiado nem recadastrado):
     • os closers são os da equipe do Comercial (gm_time);
     • a reunião nasce na MESMA Agenda Comercial (cm_reunioes) —
       aparece lá, conta na Gamificação, e é lá que o closer diz
       se aconteceu e registra a venda;
     • a performance (reuniões executadas, vendas, ticket) é lida
       desses mesmos registros. Ninguém digita número aqui.

   AS REGRAS QUE NÃO SE QUEBRAM:
   1. NUNCA EM HORÁRIO OCUPADO. Vale a Agenda Comercial, a trava
      de concorrência (o banco recusa dois donos para o mesmo
      pedaço de agenda) e o Google Calendar de quem conectou.
   2. GOOGLE QUE NÃO RESPONDE NÃO É "LIVRE". Se o closer conectou
      o Google e a consulta falhou, ele não recebe reunião até dar
      para conferir.
   3. A ESCOLHA AUTOMÁTICA É UM SORTEIO COM PESOS, pelo ranking de
      conversão, só entre quem está livre. Fica guardado quem
      concorria, com que peso e o número sorteado — dá para
      auditar cada reunião.
   4. MENSAGEM SÓ PARA QUEM PODE RECEBER: contato bloqueado ou
      "não autorizado" não recebe confirmação nem lembrete.

   A IA de prospecção, quando existir, chama agendarPelaIA() —
   é o mesmo caminho do SDR humano, com a escolha automática.
   ============================================================ */
const crypto = require('crypto');
const db = require('./db');
const u = require('./util');
const gm = require('./gamificacao');
const meta = require('./meta');
const google = require('./pr-google');
const send = require('./send');

const BLOCO = 15 * 60000, HORA = 3600000, DIA = 24 * HORA;
const PERIODOS = { '7d': 'Últimos 7 dias', '15d': 'Últimos 15 dias', '30d': 'Últimos 30 dias', '60d': 'Últimos 60 dias', mes: 'Mês atual', personalizado: 'Período personalizado' };
const MODOS = { ponderada: 'Ponderada pela performance', igualitaria: 'Igualitária', manual: 'Manual (o SDR sempre escolhe)' };
const NOVATOS = { fim: 'Ficam no fim do ranking', media: 'Entram com a taxa média do time', fora: 'Não recebem reunião automática até atingir o mínimo' };
const MOTIVOS = { pausado: 'Recebimento pausado', ocupado: 'Horário ocupado', ocupado_google: 'Ocupado no Google Calendar', limite: 'Limite de reuniões do dia', google_falhou: 'Não deu para conferir o Google Calendar', sem_google: 'Google Calendar não conectado', sem_ranking: 'Ainda sem histórico mínimo' };
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const PADRAO = { ativa: true, modo: 'ponderada', pesos: [50, 20, 15, 10, 5], periodo: '30d', de: '', ate: '', minimo: 5, max_dia: 0, novatos: 'fim', pausados: [], exigir_google: false, meet: true,
  expediente: { dias: [1, 2, 3, 4, 5], de: '08:00', ate: '20:00' }, confirmar_lead: true, lembretes: { ativo: true, horas: [24, 1] },
  msg_confirmacao: 'Olá! Sua reunião com a Start Digital está confirmada para {dia}, às {hora}, com {closer}.{meet}',
  msg_lembrete: 'Lembrete: sua reunião com a Start Digital é {dia}, às {hora}, com {closer}.{meet}' };

function agora() { return new Date().toISOString(); }
function limpa(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
function idDe(v) { return eUuid(v) ? String(v) : '00000000-0000-0000-0000-000000000000'; }
function minutosDe(hhmm) { const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function diaDaSemana(data) { return new Date(data + 'T12:00:00Z').getUTCDay(); }
function porExtenso(quando) { const r = gm.relogio(quando); return { dia: SEMANA[diaDaSemana(r.data)] + ', ' + r.data.slice(8, 10) + '/' + r.data.slice(5, 7), hora: r.hora, data: r.data }; }

/* ---------------- a configuração (o "gerenciador de distribuição") ---------------- */
function arruma(v) {
  v = v && typeof v === 'object' ? v : {};
  const c = JSON.parse(JSON.stringify(PADRAO));
  if (typeof v.ativa === 'boolean') c.ativa = v.ativa;
  if (MODOS[v.modo]) c.modo = v.modo;
  if (Array.isArray(v.pesos) && v.pesos.length >= 1 && v.pesos.length <= 30 && v.pesos.every(function (p) { return Number.isFinite(Number(p)) && Number(p) >= 0 && Number(p) <= 100; })) c.pesos = v.pesos.map(function (p) { return Math.round(Number(p) * 100) / 100; });
  if (PERIODOS[v.periodo]) c.periodo = v.periodo;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v.de || ''))) c.de = v.de;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v.ate || ''))) c.ate = v.ate;
  if (Number.isInteger(Number(v.minimo)) && Number(v.minimo) >= 0 && Number(v.minimo) <= 500) c.minimo = Number(v.minimo);
  if (Number.isInteger(Number(v.max_dia)) && Number(v.max_dia) >= 0 && Number(v.max_dia) <= 50) c.max_dia = Number(v.max_dia);
  if (NOVATOS[v.novatos]) c.novatos = v.novatos;
  if (Array.isArray(v.pausados)) c.pausados = v.pausados.filter(eUuid).slice(0, 100);
  ['exigir_google', 'meet', 'confirmar_lead'].forEach(function (k) { if (typeof v[k] === 'boolean') c[k] = v[k]; });
  const e = v.expediente || {};
  if (Array.isArray(e.dias) && e.dias.length && e.dias.every(function (d) { return Number.isInteger(d) && d >= 0 && d <= 6; })) c.expediente.dias = Array.from(new Set(e.dias)).sort();
  if (minutosDe(e.de) !== null && minutosDe(e.ate) !== null && minutosDe(e.de) < minutosDe(e.ate)) { c.expediente.de = e.de; c.expediente.ate = e.ate; }
  const l = v.lembretes || {};
  if (typeof l.ativo === 'boolean') c.lembretes.ativo = l.ativo;
  if (Array.isArray(l.horas) && l.horas.length <= 4 && l.horas.every(function (h) { return Number.isFinite(Number(h)) && Number(h) >= 0.25 && Number(h) <= 168; })) c.lembretes.horas = l.horas.map(Number).sort(function (a, b) { return b - a; });
  ['msg_confirmacao', 'msg_lembrete'].forEach(function (k) { const t = String(v[k] == null ? '' : v[k]).trim().slice(0, 600); if (t) c[k] = t; });
  return c;
}
async function config() {
  try { const l = await db.selectOne('settings', { key: 'eq.prospeccao_agenda', select: 'value' }); return arruma(l && l.value); } catch (e) { return arruma(null); }
}
async function salvaConfig(body, autor) {
  const b = body || {}, atual = await config();
  if (b.pesos !== undefined) {
    if (!Array.isArray(b.pesos) || !b.pesos.length || b.pesos.some(function (p) { return !Number.isFinite(Number(p)) || Number(p) < 0; })) return { erro: 'Informe o peso de cada posição do ranking (números de 0 a 100).' };
    const soma = Math.round(b.pesos.reduce(function (s, p) { return s + Number(p); }, 0) * 100) / 100;
    if (soma !== 100) return { erro: 'Os pesos precisam somar 100%. Hoje somam ' + String(soma).replace('.', ',') + '%.' };
  }
  if (b.modo !== undefined && !MODOS[b.modo]) return { erro: 'Forma de distribuição desconhecida.' };
  if (b.periodo === 'personalizado' || (b.periodo === undefined && atual.periodo === 'personalizado' && (b.de !== undefined || b.ate !== undefined))) {
    const de = b.de || atual.de, ate = b.ate || atual.ate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(de)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(ate)) || de > ate) return { erro: 'No período personalizado, informe a data inicial e a final (a inicial antes da final).' };
  }
  if (b.expediente !== undefined) { const e = b.expediente || {}; if (minutosDe(e.de) === null || minutosDe(e.ate) === null || minutosDe(e.de) >= minutosDe(e.ate) || !Array.isArray(e.dias) || !e.dias.length) return { erro: 'Confira o horário de atendimento: escolha os dias e um horário de início antes do fim.' }; }
  const novo = arruma(Object.assign({}, atual, b));
  await db.upsert('settings', { key: 'prospeccao_agenda', value: novo }, 'key');
  await auditoria(autor, 'prospeccao_agenda_config', 'Distribuição inteligente', { mudou: Object.keys(b) });
  return { ok: true, config: novo };
}
async function auditoria(autor, acao, alvo, detalhe) {
  try { await db.insert('audit_log', { user_id: autor.uid || null, user_name: autor.nome, user_email: autor.email || '', action: acao, target: alvo || null, detail: detalhe || {} }); }
  catch (e) { console.error('[prospeccao/agenda]', e.message); }
}
async function historia(contatoId, texto, autor, tipo) {
  try { await db.insert('pr_historico', { contato_id: contatoId, tipo: tipo || 'agenda', texto: texto, autor: (autor && autor.nome) || 'Sistema', created_at: agora() }); } catch (e) { console.error('[prospeccao/agenda]', e.message); }
}

/* ---------------- a performance, lida do que o Comercial já registra ---------------- */
function periodoDe(cfg, quando) {
  const fim = quando ? new Date(quando).getTime() : Date.now(), hoje = gm.relogio(new Date(fim)).data;
  // ate_marcadas: até onde contam as reuniões RECEBIDAS. Nos períodos "até hoje" entram também as que já estão
  // marcadas para os próximos dias — senão a divisão só apareceria na tela depois de a reunião acontecer.
  if (cfg.periodo === 'mes') return { chave: 'mes', de: gm.instante(hoje.slice(0, 8) + '01', '00:00').getTime(), ate: fim, ate_marcadas: Infinity };
  if (cfg.periodo === 'personalizado' && cfg.de && cfg.ate) { const ate = gm.instante(cfg.ate, '00:00').getTime() + DIA; return { chave: 'personalizado', de: gm.instante(cfg.de, '00:00').getTime(), ate: ate, ate_marcadas: ate }; }
  const chave = ['7d', '15d', '30d', '60d'].indexOf(cfg.periodo) >= 0 ? cfg.periodo : '30d';
  return { chave: chave, de: fim - parseInt(chave, 10) * DIA, ate: fim, ate_marcadas: Infinity };
}
// Ordena os closers pela taxa de conversão. Quem tem poucas reuniões não vira "o melhor" por sorte: entra a regra dos novatos.
function ranqueia(lista, cfg) {
  const ativos = lista.filter(function (c) { return !c.pausado; });
  const qual = ativos.filter(function (c) { return c.executadas >= cfg.minimo && c.executadas > 0; });
  const novos = ativos.filter(function (c) { return qual.indexOf(c) < 0; });
  const tv = qual.reduce(function (s, c) { return s + c.vendas; }, 0), te = qual.reduce(function (s, c) { return s + c.executadas; }, 0), media = te ? tv / te * 100 : 0;
  qual.forEach(function (c) { c.qualificado = true; c.taxa_rank = c.conversao; });
  novos.forEach(function (c) { c.qualificado = false; c.taxa_rank = cfg.novatos === 'media' ? media : -1; });
  const ordem = function (a, b) { return b.taxa_rank - a.taxa_rank || b.vendas - a.vendas || b.executadas - a.executadas || a.nome.localeCompare(b.nome, 'pt-BR'); };
  const fila = cfg.novatos === 'fora' ? qual.slice().sort(ordem) : (cfg.novatos === 'media' ? qual.concat(novos).sort(ordem) : qual.slice().sort(ordem).concat(novos.sort(ordem)));
  lista.forEach(function (c) { c.posicao = null; c.peso_config = 0; if (c.pausado) c.qualificado = false; });
  fila.forEach(function (c, i) { c.posicao = i + 1; c.peso_config = cfg.pesos[i] === undefined ? 0 : cfg.pesos[i]; });
  return lista;
}
async function desempenho(cfg, quando) {
  const per = periodoDe(cfg, quando);
  const closers = (await gm.equipe()).filter(function (m) { return m.funcao === 'closer'; });
  const deIso = new Date(per.de).toISOString();
  const [reunioes, vendas, contas] = await Promise.all([
    db.select('cm_reunioes', { inicio: 'gte.' + deIso, select: 'id,closer_id,lead_id,inicio,status', order: 'inicio.asc', limit: 1000 }),
    db.select('meta_lancamentos', { excluido_em: 'is.null', closer_id: 'not.is.null', created_at: 'gte.' + deIso, select: 'id,closer_id,reuniao_id,cliente,valor_centavos,created_at', order: 'created_at.asc', limit: 1000 }),
    google.contas()
  ]);
  const rs = reunioes.filter(function (r) { return new Date(r.inicio).getTime() < per.ate_marcadas && r.status !== 'cancelada'; });
  const vs = vendas.filter(function (v) { return new Date(v.created_at).getTime() < per.ate; });
  const total = rs.filter(function (r) { return closers.some(function (c) { return c.id === r.closer_id; }); }).length;
  const lista = closers.map(function (c) {
    const meus = rs.filter(function (r) { return r.closer_id === c.id; }), exec = meus.filter(function (r) { return r.status === 'realizada'; }).length;
    const mv = vs.filter(function (v) { return v.closer_id === c.id; }), valor = mv.reduce(function (s, v) { return s + (Number(v.valor_centavos) || 0); }, 0);
    return { id: c.id, nome: c.nome, primeiro: c.primeiro, foto_v: c.foto_v, collaborator_id: c.collaborator_id, pausado: cfg.pausados.indexOf(c.id) >= 0, recebidas: meus.length, executadas: exec, vendas: mv.length,
      conversao: exec ? Math.round(mv.length / exec * 1000) / 10 : null, ticket_centavos: mv.length ? Math.round(valor / mv.length) : null, valor_centavos: valor,
      recebido_pct: total ? Math.round(meus.length / total * 1000) / 10 : null, google: contas[c.id] ? { conectado: true, email: contas[c.id].email, erro: contas[c.id].erro } : { conectado: false } };
  });
  ranqueia(lista, cfg);
  lista.forEach(function (c) { delete c.taxa_rank; });
  // se o banco cortou a leitura em 1.000 linhas, a tela avisa em vez de mostrar conta menor como se fosse certa
  return { periodo: { chave: per.chave, de: new Date(per.de).toISOString(), ate: new Date(per.ate).toISOString(), nome: PERIODOS[per.chave] }, closers: lista, total_recebidas: total, cortado: reunioes.length >= 1000 || vendas.length >= 1000,
    google_configurado: google.configurado() };
}

/* ---------------- o sorteio com pesos ---------------- */
function modoEfetivo(cfg) { return cfg.modo === 'manual' ? 'manual' : (cfg.ativa ? cfg.modo : 'igualitaria'); }
// candidatos: [{ id, nome, posicao, peso_config, livre, motivo }]. Devolve quem levou e TUDO o que entrou na conta.
function sorteia(candidatos, cfg, numero) {
  const modo = modoEfetivo(cfg);
  const dentro = candidatos.filter(function (c) { return c.livre && c.posicao !== null; });
  const detalhe = candidatos.map(function (c) { return { closer_id: c.id, nome: c.nome, posicao: c.posicao, conversao: c.conversao, peso_config: c.peso_config, peso_usado: 0, livre: !!c.livre, motivo: c.livre ? (c.posicao === null ? 'sem_ranking' : '') : (c.motivo || 'ocupado') }; });
  if (modo === 'manual') return { erro: 'A distribuição está no modo manual: escolha o closer.', modo: modo, candidatos: detalhe };
  if (!dentro.length) return { erro: 'Nenhum closer livre neste horário.', modo: modo, candidatos: detalhe, sem_closer: true };
  let pesos = dentro.map(function (c) { return modo === 'ponderada' ? Number(c.peso_config) || 0 : 1; });
  if (pesos.reduce(function (s, p) { return s + p; }, 0) <= 0) pesos = dentro.map(function () { return 1; });       // todos os livres têm peso zero: divide por igual
  const soma = pesos.reduce(function (s, p) { return s + p; }, 0);
  const r = numero === undefined ? crypto.randomInt(0, 1000000) / 1000000 : numero;
  let acumulado = 0, escolhido = dentro[dentro.length - 1];
  for (let i = 0; i < dentro.length; i++) { acumulado += pesos[i] / soma; if (r < acumulado) { escolhido = dentro[i]; break; } }
  dentro.forEach(function (c, i) { detalhe.filter(function (d) { return d.closer_id === c.id; })[0].peso_usado = Math.round(pesos[i] / soma * 10000) / 100; });
  return { escolhido: escolhido.id, modo: modo, sorteio: Math.round(r * 1000000) / 1000000, candidatos: detalhe };
}

/* ---------------- quem está livre ---------------- */
// Tudo o que ocupa a agenda dos closers entre dois instantes: reuniões da Agenda Comercial, travas e o Google de quem conectou.
async function carrega(de, ate, closers) {
  const [reunioes, travas] = await Promise.all([
    db.select('cm_reunioes', { inicio: 'gte.' + new Date(de - 4 * HORA).toISOString(), status: 'in.(agendada,realizada)', select: 'id,closer_id,inicio,duracao_min', order: 'inicio.asc', limit: 1000 }),
    db.select('pr_agenda_travas', { bloco: 'gte.' + new Date(de - 4 * HORA).toISOString(), select: 'closer_id,bloco,agendamento_id', limit: 5000 })
  ]);
  const g = {};
  await u.emParalelo(closers.filter(function (c) { return c.google && c.google.conectado; }), 4, async function (c) { g[c.id] = await google.ocupados(c.id, de, ate); });
  return { reunioes: reunioes.filter(function (r) { return new Date(r.inicio).getTime() < ate; }), travas: travas.filter(function (t) { return new Date(t.bloco).getTime() < ate; }), google: g };
}
function blocosDe(ini, dur) { const l = []; for (let t = ini; t < ini + dur * 60000; t += BLOCO) l.push(t); return l; }
function situacao(c, ini, dur, dados, cfg, ignora) {
  ignora = ignora || {};
  if (c.pausado) return 'pausado';
  const fim = ini + dur * 60000, meus = dados.reunioes.filter(function (r) { return r.closer_id === c.id && r.id !== ignora.reuniao; });
  if (meus.some(function (r) { const a = new Date(r.inicio).getTime(); return a < fim && ini < a + (Number(r.duracao_min) || 60) * 60000; })) return 'ocupado';
  const blocos = blocosDe(ini, dur);
  if (dados.travas.some(function (t) { return t.closer_id === c.id && t.agendamento_id !== ignora.agendamento && blocos.indexOf(new Date(t.bloco).getTime()) >= 0; })) return 'ocupado';
  const dia = gm.relogio(new Date(ini)).data;
  if (cfg.max_dia > 0 && meus.filter(function (r) { return gm.relogio(r.inicio).data === dia; }).length >= cfg.max_dia) return 'limite';
  const gg = dados.google[c.id];
  if (gg && gg.erro) return 'google_falhou';
  if (gg && gg.lista.some(function (b) { return b[0] < fim && ini < b[1]; })) return 'ocupado_google';
  if (cfg.exigir_google && !(gg && gg.conectado)) return 'sem_google';
  return '';
}
function horarioValido(quando, dur, cfg, ref) {
  if (!quando) return 'Diga a data e o horário da reunião.';
  const r = gm.relogio(quando);
  if (quando.getTime() < (ref || Date.now())) return 'Esse horário já passou.';
  if (r.minutos % gm.PASSO !== 0) return 'Os horários vão de ' + gm.PASSO + ' em ' + gm.PASSO + ' minutos.';
  if (cfg.expediente.dias.indexOf(diaDaSemana(r.data)) < 0) return 'Nesse dia da semana não há atendimento de reuniões.';
  if (r.minutos < minutosDe(cfg.expediente.de) || r.minutos + dur > minutosDe(cfg.expediente.ate)) return 'Fora do horário de atendimento (' + cfg.expediente.de + ' às ' + cfg.expediente.ate + ').';
  return '';
}
// Os próximos horários em que pelo menos um closer está livre (olha até 10 dias à frente)
async function proximosLivres(apartir, dur, cfg, closers, quantos) {
  const ini = Math.max(apartir, Date.now()), fimJanela = ini + 10 * DIA, dados = await carrega(ini, fimJanela, closers), achados = [];
  let t = Math.ceil(ini / (gm.PASSO * 60000)) * gm.PASSO * 60000;
  for (; t < fimJanela && achados.length < (quantos || 5); t += gm.PASSO * 60000) {
    if (horarioValido(new Date(t), dur, cfg)) continue;
    const livres = closers.filter(function (c) { return !situacao(c, t, dur, dados, cfg); });
    if (livres.length) { const r = gm.relogio(new Date(t)), e = porExtenso(new Date(t)); achados.push({ data: r.data, hora: r.hora, dia: e.dia, livres: livres.length }); }
  }
  return achados;
}
// A fileira de closers para um dia e hora: quem está livre, por que não está, a conversão e a chance de cada um no sorteio.
async function closersNoHorario(params) {
  const cfg = await config(), dur = (await gm.config()).duracao_min, quando = gm.instante(params.data, params.hora);
  const des = await desempenho(cfg), invalido = horarioValido(quando, dur, cfg);
  const base = { duracao_min: dur, modo: modoEfetivo(cfg), modo_nome: MODOS[modoEfetivo(cfg)], expediente: cfg.expediente, passo: gm.PASSO };
  if (invalido) return Object.assign(base, { ok: true, horario_ok: false, aviso: invalido, closers: [], algum_livre: false, sugestoes: quando ? await proximosLivres(quando.getTime(), dur, cfg, des.closers) : [] });
  const ini = quando.getTime(), diaIni = gm.instante(gm.relogio(quando).data, '00:00').getTime(), dados = await carrega(diaIni, diaIni + DIA, des.closers);
  // ao remarcar, a própria reunião não conta como "ocupado"
  const proprio = eUuid(params.ignorar_agendamento) ? await db.selectOne('pr_agendamentos', { id: 'eq.' + params.ignorar_agendamento, select: 'id,reuniao_id' }) : null;
  const lista = des.closers.map(function (c) { const m = situacao(c, ini, dur, dados, cfg, proprio ? { reuniao: proprio.reuniao_id, agendamento: proprio.id } : {}); return Object.assign({}, c, { livre: !m, motivo: m }); });
  const s = sorteia(lista, cfg, 0);
  const closers = lista.map(function (c) {
    const d = s.candidatos.filter(function (x) { return x.closer_id === c.id; })[0];
    return { id: c.id, nome: c.nome, primeiro: c.primeiro, foto_v: c.foto_v, conversao: c.conversao, executadas: c.executadas, posicao: c.posicao, livre: c.livre, motivo: c.motivo, motivo_nome: MOTIVOS[c.motivo] || '', chance: d ? d.peso_usado : 0,
      google: c.google.conectado ? (c.google.erro || (dados.google[c.id] && dados.google[c.id].erro) ? 'erro' : 'conferido') : 'sem' };
  });
  const algum = closers.some(function (c) { return c.livre; });
  return Object.assign(base, { ok: true, horario_ok: true, closers: closers, algum_livre: algum, sugestoes: algum ? [] : await proximosLivres(ini + gm.PASSO * 60000, dur, cfg, des.closers) });
}

/* ---------------- travar, agendar, remarcar, cancelar ---------------- */
async function trava(closerId, ini, dur, agId, jaMeus) {
  const novos = blocosDe(ini, dur).filter(function (b) { return !(jaMeus || []).some(function (m) { return m === closerId + '|' + b; }); });
  if (!novos.length) return true;
  try { await db.insert('pr_agenda_travas', novos.map(function (b) { return { closer_id: closerId, bloco: new Date(b).toISOString(), agendamento_id: agId, created_at: agora() }; })); return true; }
  catch (e) { if (e.status === 409 || /duplicate|23505|already exists/i.test(e.message)) return false; throw e; }
}
async function destrava(agId) { try { await db.remove('pr_agenda_travas', { agendamento_id: 'eq.' + agId }); } catch (e) { console.error('[prospeccao/agenda] trava', e.message); } }
async function bloqueado(contato) {
  if (contato.autorizacao === 'nao_autorizado') return true;
  try {
    if (contato.telefone && (await db.select('pr_supressao', { telefone: 'eq.' + contato.telefone, select: 'id', limit: 1 })).length) return true;
    if (contato.cnpj && (await db.select('pr_supressao', { cnpj: 'eq.' + contato.cnpj, select: 'id', limit: 1 })).length) return true;
  } catch (e) { return true; }                                             // na dúvida, não envia
  return false;
}
function nomeDoLead(c) { return c.nome_fantasia || c.razao_social || c.responsavel || 'Lead'; }
function textoDe(modelo, ag, closer, lead) {
  const e = porExtenso(ag.inicio);
  return String(modelo).replace(/\{dia\}/g, e.dia).replace(/\{hora\}/g, e.hora).replace(/\{closer\}/g, closer.primeiro || closer.nome || 'nosso especialista').replace(/\{empresa\}/g, nomeDoLead(lead))
    .replace(/\{meet\}/g, ag.meet_link ? ' Link da reunião: ' + ag.meet_link : '').trim();
}
// Por qual número a mensagem ao lead sai: o escolhido na tela, ou o número de que quem agenda é responsável. Só número da Prospecção conectado.
async function numeroDeEnvio(id, uid) {
  try {
    const q = { excluido_em: 'is.null', tipo: 'eq.conexao', estado: 'eq.conectado', select: 'id,apelido,instancia,responsavel_id', order: 'created_at.asc', limit: 100 };
    const todos = (await db.select('pr_whatsapps', q)).filter(function (w) { return String(w.instancia || '').indexOf('prosp-') === 0; });
    return (eUuid(id) ? todos.filter(function (w) { return w.id === id; })[0] : (uid ? todos.filter(function (w) { return w.responsavel_id === uid; })[0] : null)) || null;
  } catch (e) { return null; }
}
async function avisaLead(modelo, ag, closer, lead, instancia) {
  if (!lead.telefone) return { enviado: false, motivo: 'o lead não tem telefone' };
  if (await bloqueado(lead)) return { enviado: false, motivo: 'o contato está bloqueado ou não autorizou mensagens' };
  if (!instancia) return { enviado: false, motivo: 'nenhum número de WhatsApp da Prospecção foi escolhido' };
  const r = await send.sendWhatsApp({ instance: instancia, to: lead.telefone, text: textoDe(modelo, ag, closer, lead) });
  return r.status === 'enviado' ? { enviado: true, instancia: instancia, em: agora() } : { enviado: false, instancia: instancia, motivo: limpa(r.error || 'o WhatsApp recusou o envio', 160) };
}
async function avisaCloser(ag, closer, lead) {
  try {
    const p = await db.selectOne('collaborators', { id: 'eq.' + closer.collaborator_id, select: 'phone' });
    if (!p || !p.phone) return { enviado: false, motivo: 'o closer não tem telefone no cadastro de colaboradores' };
    const w = await db.selectOne('settings', { key: 'eq.whatsapp', select: 'value' }), inst = (w && w.value && w.value.instance) || process.env.EVOLUTION_INSTANCE || '';
    if (!inst) return { enviado: false, motivo: 'o WhatsApp de avisos do sistema não está escolhido (Ajustes → WhatsApp)' };
    const e = porExtenso(ag.inicio);
    const r = await send.sendWhatsApp({ instance: inst, to: p.phone, text: 'Nova reunião da Prospecção: ' + nomeDoLead(lead) + ', ' + e.dia + ', às ' + e.hora + '.' + (ag.meet_link ? ' Meet: ' + ag.meet_link : '') + ' Agendada por ' + ag.agendado_por_nome + '.' });
    return r.status === 'enviado' ? { enviado: true } : { enviado: false, motivo: limpa(r.error || 'o WhatsApp recusou o envio', 160) };
  } catch (e) { return { enviado: false, motivo: 'falhou ao avisar' }; }
}
function leadDoGoogle(c) { return { nome: nomeDoLead(c), telefone: c.telefone, cidade: [c.cidade, c.uf].filter(Boolean).join(' / '), site: c.site, observacoes: c.observacoes }; }

/* body: { contato_id, data, hora, closer_id | 'auto', whatsapp_id, enviar_confirmacao }
   quem:  { uid, nome, email, usuario, origem: 'sdr_humano' | 'sdr_ia', instancia } */
async function agendar(body, quem) {
  const b = body || {}, cfg = await config(), dur = (await gm.config()).duracao_min;
  const contato = await db.selectOne('pr_contatos', { id: 'eq.' + idDe(b.contato_id), excluido_em: 'is.null', select: '*' });
  if (!contato) return { erro: 'Lead não encontrado.', status: 404 };
  if (!contato.telefone) return { erro: 'Este lead não tem telefone. Complete o cadastro antes de agendar.' };
  const quando = gm.instante(b.data, b.hora), invalido = horarioValido(quando, dur, cfg);
  if (invalido) return { erro: invalido };
  const ja = (await db.select('pr_agendamentos', { contato_id: 'eq.' + contato.id, status: 'eq.agendada', inicio: 'gte.' + agora(), select: 'id,inicio', limit: 1 }))[0];
  if (ja) { const e = porExtenso(ja.inicio); return { erro: 'Este lead já tem reunião marcada para ' + e.dia + ', às ' + e.hora + '. Remarque ou cancele aquela.', status: 409, agendamento_id: ja.id }; }
  const automatica = b.closer_id === 'auto', ini = quando.getTime(), agId = crypto.randomUUID();
  if (!automatica && !eUuid(b.closer_id)) return { erro: 'Escolha o closer que vai atender.' };
  const des = await desempenho(cfg), diaIni = gm.instante(gm.relogio(quando).data, '00:00').getTime();
  let escolhido = null, dist = null;
  const fora = {};                                                                              // closers que perderam a corrida pela trava nesta tentativa
  for (let volta = 0; volta < 6 && !escolhido; volta++) {
    const dados = await carrega(diaIni, diaIni + DIA, des.closers);                           // consulta de novo a cada volta: é a conferência "na hora de gravar"
    const lista = des.closers.map(function (c) { const m = fora[c.id] ? 'ocupado' : situacao(c, ini, dur, dados, cfg); return Object.assign({}, c, { livre: !m, motivo: m }); });
    let alvo;
    if (automatica) {
      dist = sorteia(lista, cfg);
      if (dist.erro) return { erro: dist.erro, status: dist.sem_closer ? 409 : 400, sem_closer: !!dist.sem_closer, sugestoes: dist.sem_closer ? await proximosLivres(ini + gm.PASSO * 60000, dur, cfg, des.closers) : [] };
      alvo = lista.filter(function (c) { return c.id === dist.escolhido; })[0];
    } else {
      alvo = lista.filter(function (c) { return c.id === b.closer_id; })[0];
      if (!alvo) return { erro: 'Closer não encontrado na equipe.', status: 404 };
      if (!alvo.livre) return { erro: alvo.primeiro + ' não pode neste horário: ' + (MOTIVOS[alvo.motivo] || 'ocupado').toLowerCase() + '.', status: 409, outros: lista.filter(function (c) { return c.livre; }).map(function (c) { return c.id; }) };
    }
    if (await trava(alvo.id, ini, dur, agId)) escolhido = alvo;
    else if (!automatica) return { erro: 'Esse horário acabou de ser ocupado na agenda de ' + alvo.primeiro + '. Veja quem está livre de novo.', status: 409 };
    else fora[alvo.id] = true;                                                                  // outro agendamento levou este closer agora: sorteia entre os demais
  }
  if (!escolhido) return { erro: 'Não consegui reservar o horário. Tente de novo.', status: 409 };
  let reuniao, ag;
  try {
    const membro = quem.origem === 'sdr_ia' ? null : await gm.membroDoUsuario(quem.usuario), sdrId = membro && membro.funcao === 'sdr' ? membro.id : null;
    // o lead na Agenda Comercial: usa o que já existe com esse telefone, em vez de criar outro igual
    const fones = [contato.telefone, contato.telefone.replace(/^55/, '')];
    let lead = (await db.select('cm_leads', { telefone: 'in.(' + fones.join(',') + ')', excluido_em: 'is.null', select: 'id', order: 'created_at.desc', limit: 1 }))[0];
    if (!lead) lead = await db.insert('cm_leads', { nome: limpa(nomeDoLead(contato), 120), telefone: contato.telefone, instagram: contato.instagram || null, cnpj: contato.cnpj || null, observacao: 'Veio da Prospecção', sdr_id: sdrId, criado_por: quem.uid || null });
    reuniao = await db.insert('cm_reunioes', { lead_id: lead.id, sdr_id: sdrId, closer_id: escolhido.id, inicio: quando.toISOString(), duracao_min: dur, status: 'agendada', criado_por: quem.uid || null });
    ag = await db.insert('pr_agendamentos', { id: agId, contato_id: contato.id, reuniao_id: reuniao.id, closer_id: escolhido.id, sdr_id: sdrId, inicio: quando.toISOString(), duracao_min: dur, status: 'agendada', origem: quem.origem === 'sdr_ia' ? 'sdr_ia' : 'sdr_humano',
      escolha: automatica ? 'automatica' : 'manual', distribuicao: automatica ? Object.assign({ periodo: des.periodo, minimo: cfg.minimo }, dist) : null, agendado_por: quem.uid || null, agendado_por_nome: quem.nome, created_at: agora(), updated_at: agora() });
  } catch (e) {
    // algo falhou depois da reserva: desfaz o que foi feito, para não sobrar horário preso
    await destrava(agId);
    if (reuniao) { try { await db.update('cm_reunioes', { status: 'cancelada', status_em: agora(), updated_at: agora() }, { id: 'eq.' + reuniao.id }); } catch (x) { /* fica para conferir à mão */ } }
    throw e;
  }
  // daqui para baixo a reunião JÁ EXISTE: o que falhar vira aviso, não desfaz o agendamento
  const extra = { confirmacao: {} };
  const ev = await google.criaEvento(escolhido.id, ag, leadDoGoogle(contato), cfg.meet);
  if (ev.ok) { extra.google_evento = ev.evento; extra.meet_link = ev.meet || null; ag.meet_link = ev.meet || null; } else if (ev.erro) extra.google_erro = limpa(ev.erro, 200);
  const numero = quem.instancia ? { instancia: quem.instancia } : await numeroDeEnvio(b.whatsapp_id, quem.uid);
  extra.confirmacao.lead = cfg.confirmar_lead && b.enviar_confirmacao !== false ? await avisaLead(cfg.msg_confirmacao, ag, escolhido, contato, numero && numero.instancia) : { enviado: false, motivo: 'envio desligado' };
  if (cfg.confirmar_lead && b.enviar_confirmacao !== false && numero && numero.instancia && !extra.confirmacao.lead.instancia) extra.confirmacao.lead.instancia = numero.instancia;      // o número fica guardado para os lembretes
  extra.confirmacao.closer = await avisaCloser(ag, escolhido, contato);
  extra.updated_at = agora();
  try { ag = (await db.update('pr_agendamentos', extra, { id: 'eq.' + ag.id })) || Object.assign(ag, extra); } catch (e) { Object.assign(ag, extra); }
  const e = porExtenso(ag.inicio);
  try { if (['fechado'].indexOf(contato.etapa) < 0) await db.update('pr_contatos', { etapa: 'agendada', etapa_em: agora(), updated_at: agora() }, { id: 'eq.' + contato.id }); } catch (x) { console.error('[prospeccao/agenda] etapa', x.message); }
  await historia(contato.id, 'Reunião agendada para ' + e.dia + ', às ' + e.hora + ', com ' + escolhido.nome + ' — ' + (quem.origem === 'sdr_ia' ? 'pela SDR IA' : 'por ' + quem.nome) +
    (automatica ? ' (closer escolhido pelo sistema: ' + MODOS[dist.modo].toLowerCase() + ')' : ' (closer escolhido à mão)'), quem);
  await auditoria(quem, 'prospeccao_reuniao_agendada', nomeDoLead(contato), { closer: escolhido.nome, inicio: ag.inicio, escolha: ag.escolha, origem: ag.origem });
  try { await meta.avisa('gm_reuniao'); } catch (x) { /* o placar se atualiza na próxima leitura */ }
  return { ok: true, agendamento: { id: ag.id, inicio: ag.inicio, dia: e.dia, hora: e.hora, closer: { id: escolhido.id, nome: escolhido.nome, primeiro: escolhido.primeiro }, escolha: ag.escolha, meet_link: ag.meet_link || '', google_erro: ag.google_erro || '',
    confirmacao: ag.confirmacao, distribuicao: ag.distribuicao } };
}
// O caminho da IA de prospecção: a mesma função, sempre com escolha automática e identificada como SDR IA.
function agendarPelaIA(contatoId, data, hora, opcoes) {
  return agendar({ contato_id: contatoId, data: data, hora: hora, closer_id: 'auto' }, { uid: null, nome: 'SDR IA', email: '', usuario: null, origem: 'sdr_ia', instancia: (opcoes || {}).instancia || '' });
}
async function closerDe(id) { return (await gm.equipe({ inativos: true })).filter(function (m) { return m.id === id; })[0] || { id: id, nome: 'Closer', primeiro: 'Closer' }; }
async function cancelaInterno(ag, quem, motivo, mexeNaReuniao) {
  if (mexeNaReuniao && ag.reuniao_id) await db.update('cm_reunioes', { status: 'cancelada', status_em: agora(), updated_at: agora() }, { id: 'eq.' + ag.reuniao_id, status: 'eq.agendada' });
  await destrava(ag.id);
  const g = ag.google_evento ? await google.cancelaEvento(ag.closer_id, ag.id) : { ok: true };
  await db.update('pr_agendamentos', { status: 'cancelada', cancelado_em: agora(), cancelado_por: quem.nome, google_erro: g.erro ? limpa('Não consegui apagar o compromisso no Google: ' + g.erro, 200) : null, updated_at: agora() }, { id: 'eq.' + ag.id });
  try { await db.update('pr_contatos', { etapa: 'qualificado', etapa_em: agora(), updated_at: agora() }, { id: 'eq.' + ag.contato_id, etapa: 'eq.agendada' }); } catch (e) { /* a etapa é um bônus */ }
  await historia(ag.contato_id, 'Reunião de ' + porExtenso(ag.inicio).dia + ' cancelada' + (motivo ? ' (' + motivo + ')' : '') + '.', quem);
  try { await meta.avisa('gm_reuniao'); } catch (e) { /* segue */ }
}
async function cancelar(body, quem) {
  const ag = await db.selectOne('pr_agendamentos', { id: 'eq.' + idDe((body || {}).id), select: '*' });
  if (!ag) return { erro: 'Agendamento não encontrado.', status: 404 };
  if (ag.status === 'cancelada') return { ok: true, ja_estava: true };
  const r = ag.reuniao_id ? await db.selectOne('cm_reunioes', { id: 'eq.' + ag.reuniao_id, select: 'status' }) : null;
  if (r && r.status === 'realizada') return { erro: 'Essa reunião já aconteceu: não dá para cancelar.' };
  await cancelaInterno(ag, quem, limpa((body || {}).motivo, 120), true);
  await auditoria(quem, 'prospeccao_reuniao_cancelada', ag.id, {});
  return { ok: true };
}
async function remarcar(body, quem) {
  const b = body || {}, cfg = await config();
  let ag = await db.selectOne('pr_agendamentos', { id: 'eq.' + idDe(b.id), select: '*' });
  if (!ag || ag.status !== 'agendada') return { erro: 'Agendamento não encontrado.', status: 404 };
  const r = await db.selectOne('cm_reunioes', { id: 'eq.' + idDe(ag.reuniao_id), select: '*' });
  if (!r || r.status === 'realizada' || r.status === 'cancelada') return { erro: 'Essa reunião já foi encerrada. Agende outra.' };
  const dur = Number(ag.duracao_min) || 60, quando = gm.instante(b.data, b.hora), invalido = horarioValido(quando, dur, cfg);
  if (invalido) return { erro: invalido };
  const closerId = eUuid(b.closer_id) ? b.closer_id : ag.closer_id, ini = quando.getTime(), des = await desempenho(cfg), diaIni = gm.instante(gm.relogio(quando).data, '00:00').getTime();
  const alvo = des.closers.filter(function (c) { return c.id === closerId; })[0];
  if (!alvo) return { erro: 'Closer não encontrado na equipe.', status: 404 };
  const dados = await carrega(diaIni, diaIni + DIA, des.closers), m = situacao(alvo, ini, dur, dados, cfg, { reuniao: r.id, agendamento: ag.id });
  if (m) return { erro: alvo.primeiro + ' não pode neste horário: ' + (MOTIVOS[m] || 'ocupado').toLowerCase() + '.', status: 409 };
  const meus = (await db.select('pr_agenda_travas', { agendamento_id: 'eq.' + ag.id, select: 'closer_id,bloco' })).map(function (t) { return t.closer_id + '|' + new Date(t.bloco).getTime(); });
  if (!(await trava(closerId, ini, dur, ag.id, meus))) return { erro: 'Esse horário acabou de ser ocupado. Veja quem está livre de novo.', status: 409 };
  // solta os pedaços antigos que não fazem parte do horário novo
  const ficam = blocosDe(ini, dur).map(function (x) { return closerId + '|' + x; });
  for (const t of meus.filter(function (x) { return ficam.indexOf(x) < 0; })) { try { await db.remove('pr_agenda_travas', { closer_id: 'eq.' + t.split('|')[0], bloco: 'eq.' + new Date(Number(t.split('|')[1])).toISOString() }); } catch (e) { /* segue */ } }
  await db.update('cm_reunioes', { inicio: quando.toISOString(), closer_id: closerId, status: 'agendada', status_em: agora(), reagendada: (Number(r.reagendada) || 0) + 1, updated_at: agora() }, { id: 'eq.' + r.id });
  const contato = await db.selectOne('pr_contatos', { id: 'eq.' + ag.contato_id, select: '*' }), antigo = ag.closer_id, muda = { inicio: quando.toISOString(), closer_id: closerId, updated_at: agora(), google_erro: null };
  if (closerId !== antigo && b.closer_id) muda.escolha = 'manual';
  Object.assign(ag, muda);
  let ev;
  if (closerId !== antigo) { if (ag.google_evento) await google.cancelaEvento(antigo, ag.id); ev = await google.criaEvento(closerId, ag, leadDoGoogle(contato), cfg.meet); muda.google_evento = ev.ok ? ev.evento : null; muda.meet_link = ev.ok ? (ev.meet || null) : null; }
  else ev = ag.google_evento ? await google.atualizaEvento(closerId, ag, leadDoGoogle(contato)) : await google.criaEvento(closerId, ag, leadDoGoogle(contato), cfg.meet);
  if (ev.ok && !muda.google_evento) { muda.google_evento = ev.evento; if (ev.meet) muda.meet_link = ev.meet; }
  if (ev.erro) muda.google_erro = limpa(ev.erro, 200);
  Object.assign(ag, muda);
  const conf = ag.confirmacao || {};
  if (conf.lead && conf.lead.enviado && conf.lead.instancia) { conf.remarcacao = await avisaLead('Sua reunião com a Start Digital foi remarcada para {dia}, às {hora}, com {closer}.{meet}', ag, alvo, contato, conf.lead.instancia); muda.confirmacao = conf; }
  await db.update('pr_agendamentos', muda, { id: 'eq.' + ag.id });
  const e = porExtenso(ag.inicio);
  await historia(ag.contato_id, 'Reunião remarcada para ' + e.dia + ', às ' + e.hora + ', com ' + alvo.nome + '.', quem);
  await auditoria(quem, 'prospeccao_reuniao_remarcada', ag.id, { inicio: ag.inicio, closer: alvo.nome });
  try { await meta.avisa('gm_reuniao'); } catch (x) { /* segue */ }
  return { ok: true, dia: e.dia, hora: e.hora, google_erro: muda.google_erro || '' };
}

/* ---------------- manter igual ao que a Agenda Comercial diz ---------------- */
// A reunião pode ser remarcada, cancelada ou encerrada lá no Comercial. Aqui o agendamento, a trava, o Google e a etapa do lead acompanham.
async function acerta(ag, r, vendida) {
  const sis = { nome: 'Agenda Comercial' };
  if (!r) return ag;
  if (ag.status === 'agendada' && r.status === 'cancelada') { await cancelaInterno(ag, sis, 'cancelada na Agenda Comercial', false); ag.status = 'cancelada'; return ag; }
  if (ag.status === 'agendada' && r.status === 'agendada' && (new Date(r.inicio).getTime() !== new Date(ag.inicio).getTime() || r.closer_id !== ag.closer_id)) {
    const antigo = ag.closer_id, contato = await db.selectOne('pr_contatos', { id: 'eq.' + ag.contato_id, select: '*' });
    await destrava(ag.id); await trava(r.closer_id, new Date(r.inicio).getTime(), Number(r.duracao_min) || 60, ag.id);
    Object.assign(ag, { inicio: r.inicio, closer_id: r.closer_id, duracao_min: Number(r.duracao_min) || ag.duracao_min });
    let ev = { ok: false };
    if (contato) { if (antigo !== r.closer_id) { if (ag.google_evento) await google.cancelaEvento(antigo, ag.id); ev = await google.criaEvento(r.closer_id, ag, leadDoGoogle(contato), false); } else if (ag.google_evento) ev = await google.atualizaEvento(r.closer_id, ag, leadDoGoogle(contato)); }
    await db.update('pr_agendamentos', { inicio: ag.inicio, closer_id: ag.closer_id, duracao_min: ag.duracao_min, google_evento: ev.ok ? ev.evento : (antigo !== r.closer_id ? null : ag.google_evento), google_erro: ev.erro ? limpa(ev.erro, 200) : null, updated_at: agora() }, { id: 'eq.' + ag.id });
    await historia(ag.contato_id, 'Reunião remarcada na Agenda Comercial para ' + porExtenso(ag.inicio).dia + ', às ' + porExtenso(ag.inicio).hora + '.', sis);
  }
  const novo = vendida ? 'vendida' : (r.status === 'realizada' ? 'realizada' : (r.status === 'nao_compareceu' ? 'nao_compareceu' : null));
  if (novo && novo !== ag.desfecho && !(ag.desfecho === 'vendida')) {
    const etapa = { vendida: 'fechado', realizada: 'realizada', nao_compareceu: 'no_show' }[novo], de = novo === 'vendida' ? 'in.(agendada,realizada,negociacao)' : 'eq.agendada';
    await db.update('pr_agendamentos', { desfecho: novo, updated_at: agora() }, { id: 'eq.' + ag.id });
    try { await db.update('pr_contatos', { etapa: etapa, etapa_em: agora(), updated_at: agora() }, { id: 'eq.' + ag.contato_id, etapa: de }); } catch (e) { /* a etapa é um bônus */ }
    await historia(ag.contato_id, { vendida: 'Venda registrada pelo closer.', realizada: 'Reunião realizada.', nao_compareceu: 'O lead não compareceu à reunião.' }[novo], sis);
    await destrava(ag.id);
    ag.desfecho = novo;
  }
  return ag;
}
async function acertaVarios(ags) {
  const ids = ags.map(function (a) { return a.reuniao_id; }).filter(Boolean);
  if (!ids.length) return { reunioes: {} };
  const [rs, vs] = await Promise.all([db.select('cm_reunioes', { id: 'in.(' + ids.join(',') + ')', select: '*' }), db.select('meta_lancamentos', { reuniao_id: 'in.(' + ids.join(',') + ')', excluido_em: 'is.null', select: 'reuniao_id' })]);
  const por = {}, vend = {};
  rs.forEach(function (r) { por[r.id] = r; }); vs.forEach(function (v) { vend[v.reuniao_id] = true; });
  for (const a of ags) { try { await acerta(a, por[a.reuniao_id], !!vend[a.reuniao_id]); } catch (e) { console.error('[prospeccao/agenda] acerta', e.message); } }
  return { reunioes: por };
}

/* ---------------- a lista de reuniões ---------------- */
async function lista(params) {
  const filtro = ['proximas', 'passadas', 'canceladas'].indexOf(params.filtro) >= 0 ? params.filtro : 'proximas', pagina = Math.max(1, Number(params.pagina) || 1), por = 30, corte = new Date(Date.now() - 2 * HORA).toISOString();
  const q = { select: '*', limit: por, offset: (pagina - 1) * por }, f = {};
  if (filtro === 'proximas') { f.status = 'eq.agendada'; f.inicio = 'gte.' + corte; q.order = 'inicio.asc'; }
  else if (filtro === 'passadas') { f.status = 'eq.agendada'; f.inicio = 'lt.' + corte; q.order = 'inicio.desc'; }
  else { f.status = 'eq.cancelada'; q.order = 'inicio.desc'; }
  if (eUuid(params.contato)) f.contato_id = 'eq.' + params.contato;
  if (eUuid(params.closer)) f.closer_id = 'eq.' + params.closer;
  let ags = await db.select('pr_agendamentos', Object.assign(q, f));
  const total = await db.count('pr_agendamentos', f), ac = await acertaVarios(ags);
  ags = ags.filter(function (a) { return filtro === 'canceladas' ? a.status === 'cancelada' : a.status === 'agendada'; });
  const cids = Array.from(new Set(ags.map(function (a) { return a.contato_id; })));
  const contatos = cids.length ? await db.select('pr_contatos', { id: 'in.(' + cids.join(',') + ')', select: 'id,nome_fantasia,razao_social,responsavel,telefone,cidade,uf' }) : [], pc = {};
  contatos.forEach(function (c) { pc[c.id] = c; });
  const time = await gm.equipe({ inativos: true }), pt = {};
  time.forEach(function (m) { pt[m.id] = m; });
  return { filtro: filtro, pagina: pagina, por: por, total: total, itens: ags.map(function (a) {
    const r = ac.reunioes[a.reuniao_id], e = porExtenso(a.inicio), c = pc[a.contato_id] || {}, cl = pt[a.closer_id] || {}, st = a.status === 'cancelada' ? 'cancelada' : ((r && r.status) || 'agendada');
    return { id: a.id, inicio: a.inicio, data: e.data, dia: e.dia, hora: e.hora, duracao_min: a.duracao_min, situacao: a.desfecho === 'vendida' ? 'vendida' : st, situacao_nome: a.desfecho === 'vendida' ? 'Venda fechada' : (gm.STATUS_NOME[st] || st),
      lead: { id: a.contato_id, nome: nomeDoLead(c), telefone: c.telefone || '', cidade: [c.cidade, c.uf].filter(Boolean).join(' / ') }, closer: { id: a.closer_id, nome: cl.nome || 'Closer', primeiro: cl.primeiro || 'Closer', foto_v: cl.foto_v || 0 },
      sdr: a.sdr_id && pt[a.sdr_id] ? pt[a.sdr_id].primeiro : '', origem: a.origem, escolha: a.escolha, agendado_por: a.agendado_por_nome || '', meet_link: a.meet_link || '', google: a.google_evento ? 'criado' : (a.google_erro ? 'erro' : 'sem'), google_erro: a.google_erro || '',
      confirmacao: a.confirmacao || null, distribuicao: a.distribuicao || null, cancelado_por: a.cancelado_por || '' };
  }) };
}

/* ---------------- o painel e o que há por trás de cada número ---------------- */
async function painel(params) {
  const cfg = await config(), olha = arruma(Object.assign({}, cfg, PERIODOS[params.periodo] ? { periodo: params.periodo, de: params.de || cfg.de, ate: params.ate || cfg.ate } : {}));
  if (olha.periodo === 'personalizado' && !(olha.de && olha.ate && olha.de <= olha.ate)) return { erro: 'Informe a data inicial e a final do período.' };
  const d = await desempenho(olha), dur = (await gm.config()).duracao_min;
  return Object.assign(d, { periodos: PERIODOS, modos: MODOS, novatos: NOVATOS, modo: modoEfetivo(cfg), modo_nome: MODOS[modoEfetivo(cfg)], minimo: cfg.minimo, duracao_min: dur, config: cfg, periodo_da_distribuicao: cfg.periodo });
}
async function detalhe(params) {
  const cfg = await config(), olha = arruma(Object.assign({}, cfg, PERIODOS[params.periodo] ? { periodo: params.periodo, de: params.de || cfg.de, ate: params.ate || cfg.ate } : {})), per = periodoDe(olha);
  if (!eUuid(params.closer)) return { erro: 'Closer não encontrado.', status: 404 };
  const deIso = new Date(per.de).toISOString();
  if (params.tipo === 'vendas') {
    const vs = (await db.select('meta_lancamentos', { excluido_em: 'is.null', closer_id: 'eq.' + params.closer, created_at: 'gte.' + deIso, select: 'id,cliente,servico,valor_centavos,reuniao_id,created_at', order: 'created_at.desc', limit: 500 })).filter(function (v) { return new Date(v.created_at).getTime() < per.ate; });
    return { tipo: 'vendas', itens: vs.map(function (v) { return { id: v.id, titulo: v.cliente || 'Venda', detalhe: v.servico || '', valor_centavos: Number(v.valor_centavos) || 0, quando: v.created_at, de_reuniao: !!v.reuniao_id }; }) };
  }
  let rs = (await db.select('cm_reunioes', { closer_id: 'eq.' + params.closer, inicio: 'gte.' + deIso, select: 'id,lead_id,inicio,status', order: 'inicio.desc', limit: 500 })).filter(function (r) { return new Date(r.inicio).getTime() < per.ate_marcadas && r.status !== 'cancelada'; });
  if (params.tipo === 'executadas') rs = rs.filter(function (r) { return r.status === 'realizada'; });
  const lids = Array.from(new Set(rs.map(function (r) { return r.lead_id; }))), rids = rs.map(function (r) { return r.id; });
  const [leads, ags] = await Promise.all([lids.length ? db.select('cm_leads', { id: 'in.(' + lids.join(',') + ')', select: 'id,nome' }) : [], rids.length ? db.select('pr_agendamentos', { reuniao_id: 'in.(' + rids.join(',') + ')', select: 'reuniao_id,contato_id,origem,escolha' }) : []]);
  const pl = {}, pa = {};
  leads.forEach(function (l) { pl[l.id] = l.nome; }); ags.forEach(function (a) { pa[a.reuniao_id] = a; });
  return { tipo: params.tipo === 'executadas' ? 'executadas' : 'recebidas', itens: rs.map(function (r) { const a = pa[r.id]; return { id: r.id, titulo: pl[r.lead_id] || 'Lead', quando: r.inicio, situacao: r.status, situacao_nome: gm.STATUS_NOME[r.status] || r.status,
    da_prospeccao: !!a, contato_id: a ? a.contato_id : null, escolha: a ? a.escolha : '', origem: a ? a.origem : '' }; }) };
}

/* ---------------- o relógio: acerta com o Comercial e manda os lembretes ---------------- */
async function tique(opcoes) {
  const ref = opcoes && opcoes.agora ? new Date(opcoes.agora).getTime() : Date.now(), cfg = await config(), feito = { conferidos: 0, lembretes: 0 };
  const ags = await db.select('pr_agendamentos', { status: 'eq.agendada', inicio: 'gte.' + new Date(ref - 3 * DIA).toISOString(), select: '*', order: 'inicio.asc', limit: 300 });
  const perto = ags.filter(function (a) { return new Date(a.inicio).getTime() < ref + 8 * DIA && a.desfecho !== 'vendida'; });
  await acertaVarios(perto); feito.conferidos = perto.length;
  if (!cfg.lembretes.ativo) return feito;
  const time = await gm.equipe({ inativos: true });
  for (const a of perto) {
    const ini = new Date(a.inicio).getTime(), inst = a.confirmacao && a.confirmacao.lead && a.confirmacao.lead.instancia;
    if (a.status !== 'agendada' || a.desfecho || ini <= ref || !inst) continue;
    // venceu = já chegou a hora daquele lembrete E a reunião foi marcada antes dessa hora (lembrar logo depois de marcar não faz sentido)
    const vencidos = cfg.lembretes.horas.filter(function (h) { const momento = ini - h * HORA; return ref >= momento && new Date(a.created_at).getTime() <= momento; });
    let meu = false;
    // a ficha com chave única vem ANTES do envio: se dois relógios rodarem juntos, o banco aceita um só.
    // Se dois lembretes venceram juntos (o relógio atrasou), os dois são dados como feitos e sai UMA mensagem.
    for (const h of vencidos) { try { await db.insert('pr_agenda_envios', { chave: 'lemb:' + a.id + ':' + h + ':' + ini, agendamento_id: a.id, created_at: agora() }); meu = true; } catch (e) { /* já foi enviado */ } }
    if (!meu) continue;
    const contato = await db.selectOne('pr_contatos', { id: 'eq.' + a.contato_id, select: '*' }), closer = time.filter(function (m) { return m.id === a.closer_id; })[0] || { nome: 'nosso especialista' };
    if (!contato) continue;
    const r = await avisaLead(cfg.msg_lembrete, a, closer, contato, inst);
    if (r.enviado) feito.lembretes++;
  }
  return feito;
}

/* ---------------- as portas (chamadas pelo prospeccao.js) ---------------- */
const CAPS = { pr_ag_lista: 'ver_leads', pr_ag_painel: 'ver_leads', pr_ag_detalhe: 'ver_leads', pr_ag_fotos: 'ver_leads', pr_ag_closers: 'agendar', pr_ag_numeros: 'agendar', pr_ag_agendar: 'agendar', pr_ag_remarcar: 'agendar', pr_ag_cancelar: 'agendar' };
const SO_DONO = ['pr_ag_config_salvar', 'pr_ag_google_link', 'pr_ag_google_desligar'];
const ACOES = Object.keys(CAPS).concat(SO_DONO);
const LEITURA = ['pr_ag_lista', 'pr_ag_painel', 'pr_ag_detalhe', 'pr_ag_fotos', 'pr_ag_closers', 'pr_ag_numeros'];
async function rota(action, c) {
  const res = c.res, p = c.params || {}, quem = Object.assign({}, c.autor, { usuario: c.usuario, origem: 'sdr_humano' });
  const diz = function (r) { if (r && r.erro) { const extra = {}; ['sugestoes', 'outros', 'sem_closer', 'agendamento_id'].forEach(function (k) { if (r[k] !== undefined) extra[k] = r[k]; }); return u.fail(res, r.status || 400, r.erro, extra); } return u.ok(res, r || {}); };
  if (ACOES.indexOf(action) < 0) return u.fail(res, 404, 'Acao desconhecida: ' + action);
  if (LEITURA.indexOf(action) < 0 && c.req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
  const corpo = async function () { return (await u.readBody(c.req)) || {}; };
  if (action === 'pr_ag_lista') return diz(await lista(p));
  if (action === 'pr_ag_painel') return diz(await painel(p));
  if (action === 'pr_ag_detalhe') return diz(await detalhe(p));
  if (action === 'pr_ag_closers') return diz(await closersNoHorario(p));
  if (action === 'pr_ag_fotos') { const ids = (await gm.equipe({ inativos: true })).filter(function (m) { return m.funcao === 'closer'; }).map(function (m) { return m.id; }); return diz({ fotos: (await gm.fotos()).filter(function (f) { return ids.indexOf(f.id) >= 0; }) }); }
  if (action === 'pr_ag_numeros') { const meu = await numeroDeEnvio(null, quem.uid), todos = await db.select('pr_whatsapps', { excluido_em: 'is.null', tipo: 'eq.conexao', estado: 'eq.conectado', select: 'id,apelido', order: 'created_at.asc', limit: 100 }); return diz({ numeros: todos, sugerido: meu ? meu.id : null }); }
  if (action === 'pr_ag_agendar') return diz(await agendar(await corpo(), quem));
  if (action === 'pr_ag_remarcar') return diz(await remarcar(await corpo(), quem));
  if (action === 'pr_ag_cancelar') return diz(await cancelar(await corpo(), quem));
  if (action === 'pr_ag_config_salvar') return diz(await salvaConfig(await corpo(), quem));
  const b = await corpo(), closer = eUuid(b.closer_id) ? await db.selectOne('gm_time', { id: 'eq.' + b.closer_id, select: 'id,funcao' }) : null;
  if (!closer || closer.funcao !== 'closer') return u.fail(res, 404, 'Closer não encontrado na equipe.');
  if (action === 'pr_ag_google_link') return diz(google.linkDeConexao(closer.id));
  await auditoria(quem, 'prospeccao_google_desligado', closer.id, {});
  return diz(await google.desliga(closer.id));
}

module.exports = { rota, ACOES, CAPS, SO_DONO, PADRAO, arruma, config, ranqueia, sorteia, modoEfetivo, periodoDe, desempenho, closersNoHorario, agendar, agendarPelaIA, remarcar, cancelar, tique, closerDe };
