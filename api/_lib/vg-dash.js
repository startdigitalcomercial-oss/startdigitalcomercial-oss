'use strict';
/* ============================================================
   VAGAS — O PAINEL DA PRÉ-QUALIFICAÇÃO, NÚMERO POR NÚMERO
   ------------------------------------------------------------
   Cada número do painel (em triagem, iniciadas, aguardando
   resposta, pré-qualificados, entrevistas agendadas…) precisa
   poder ser ABERTO para mostrar quais candidatos estão dentro
   dele. Para o número e a lista nunca discordarem, os dois saem
   DAQUI, da mesma conta:

     1. monta uma linha por candidato (a conversa mais recente
        dele, a entrevista, a vaga e quem é o responsável);
     2. aplica os filtros do painel (período, vaga, setor e
        recrutador);
     3. diz em quais grupos cada linha entra;
     4. o número de cada grupo é só a contagem dessas linhas.

   A tela recebe as linhas já marcadas com os grupos — a lista
   que ela mostra ao clicar é, por construção, o mesmo conjunto
   que foi contado.

   Nada aqui grava no banco: é só leitura.
   ============================================================ */
const crypto = require('crypto');
const db = require('./db');
const base = require('./prequal-base');

// a ordem em que os números aparecem na tela e o nome de cada um
const GRUPOS = [
  ['triagem', 'candidatos em triagem', 'Candidatos em triagem'],
  ['iniciadas', 'pré-qualificações iniciadas', 'Pré-qualificações iniciadas'],
  ['aguardando', 'aguardando resposta', 'Aguardando resposta do candidato'],
  ['andamento', 'em andamento', 'Pré-qualificação em andamento'],
  ['pre_qualificados', 'pré-qualificados', 'Pré-qualificados'],
  ['revisao', 'aguardando revisão', 'Aguardando revisão do recrutador'],
  ['agendadas', 'entrevistas agendadas', 'Entrevistas agendadas'],
  ['sem_resposta', 'sem resposta', 'Sem resposta'],
  ['desistiu', 'não interessados', 'Não interessados'],
  ['atencao', 'precisam de atenção', 'Precisam de atenção']
];
const PERIODOS = ['tudo', 'hoje', '7d', '30d', 'mes', 'datas'];

function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
function eData(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
function pq() { return require('./prequal'); }                              // só na hora de usar (os dois arquivos se conhecem)

// O período escolhido vira duas datas (de/até), sempre no horário de Brasília.
function periodoDe(params) {
  const p = PERIODOS.indexOf(params.periodo) >= 0 ? params.periodo : 'tudo', hoje = base.partesSP(new Date()).ymd;
  let de = '', ate = '';
  if (p === 'hoje') { de = hoje; ate = hoje; }
  if (p === '7d') { de = base.maisDia(hoje, -6); ate = hoje; }
  if (p === '30d') { de = base.maisDia(hoje, -29); ate = hoje; }
  if (p === 'mes') { de = hoje.slice(0, 7) + '-01'; ate = hoje; }
  if (p === 'datas') { de = eData(params.de) ? params.de : ''; ate = eData(params.ate) ? params.ate : ''; if (de && ate && de > ate) { const t = de; de = ate; ate = t; } }
  return { periodo: p, de: de, ate: ate,
    deMs: de ? new Date(de + 'T00:00:00-03:00').getTime() : null, ateMs: ate ? new Date(ate + 'T23:59:59.999-03:00').getTime() : null };
}

async function candidatosPorId(ids) {
  const saida = [];
  for (let i = 0; i < ids.length; i += 120) {
    const parte = await db.select('candidates', { id: 'in.(' + ids.slice(i, i + 120).join(',') + ')', select: 'id,name,phone,role_applied,job_id,stage_key,curriculo_url,created_at,archived' });
    parte.forEach(function (c) { saida.push(c); });
  }
  return saida;
}

async function painel(params) {
  params = params || {};
  const situacao = pq().situacao;
  // as mesmas buscas (e os mesmos tetos) que alimentam os selos da Triagem
  const sessoes = await db.select('prequal_sessions', { origem: 'eq.triagem', select: 'id,candidate_id,job_id,status,fase,modo,score,resultado,last_message_at,started_at,error,aguardando_desde', order: 'started_at.desc', limit: 1000 });
  const eventos = await db.select('vg_entrevistas', { select: '*', order: 'inicio.desc', limit: 1000 });
  const emTriagem = await db.select('candidates', { stage_key: 'eq.triagem', archived: 'is.false', select: 'id,name,phone,role_applied,job_id,stage_key,curriculo_url,created_at,archived', order: 'created_at.desc', limit: 1000 });
  let recs = [], vagas = [];
  try { recs = (await db.select('vg_recrutadores', { select: 'id,nome,setor,vagas,todas,prioridade,ativo' })).sort(function (a, b) { return (a.prioridade - b.prioridade) || String(a.nome).localeCompare(String(b.nome)); }); } catch (e) { recs = []; }
  try { vagas = await db.select('jobs', { select: 'id,title' }); } catch (e) { vagas = []; }
  const recPor = {}, vagaPor = {};
  recs.forEach(function (r) { recPor[r.id] = r; });
  vagas.forEach(function (v) { vagaPor[v.id] = v.title; });
  // quem responde por uma vaga quando ainda não há entrevista marcada: o mesmo critério da IA (vaga específica; senão, quem atende "as demais")
  const ativos = recs.filter(function (r) { return r.ativo !== false; });
  const responsavel = function (jobId) {
    return (jobId && ativos.filter(function (r) { return (r.vagas || []).indexOf(jobId) >= 0; })[0]) || ativos.filter(function (r) { return r.todas; })[0] || null;
  };

  // a conversa mais recente de cada candidato vence
  const sessaoDe = {};
  sessoes.forEach(function (s) { if (!sessaoDe[s.candidate_id]) sessaoDe[s.candidate_id] = s; });
  // entrevista marcada pela mão (sem conversa): entra se ainda está agendada e não passou há mais de um dia
  const manualDe = {};
  eventos.forEach(function (e) {
    if (e.status !== 'agendada' || new Date(e.inicio).getTime() < Date.now() - 86400000) return;
    if (!manualDe[e.candidate_id] || new Date(e.inicio).getTime() < new Date(manualDe[e.candidate_id].inicio).getTime()) manualDe[e.candidate_id] = e;
  });

  const cand = {};
  emTriagem.forEach(function (c) { cand[c.id] = c; });
  const faltam = Array.from(new Set(Object.keys(sessaoDe).concat(Object.keys(manualDe)))).filter(function (id) { return !cand[id] && eUuid(id); });
  (await candidatosPorId(faltam)).forEach(function (c) { cand[c.id] = c; });

  const f = periodoDe(params), fVaga = eUuid(params.vaga) ? params.vaga : '', fRec = eUuid(params.recrutador) ? params.recrutador : '', fSetor = String(params.setor || '').trim().slice(0, 40);
  const todas = [];
  Object.keys(cand).forEach(function (id) {
    const c = cand[id], s = sessaoDe[id] || null;
    const evSessao = s ? (eventos.filter(function (e) { return e.session_id === s.id && e.status === 'agendada'; })[0] || null) : null;
    const ev = evSessao || manualDe[id] || null;
    let sit;
    if (s) sit = situacao(s, evSessao);
    else if (ev) sit = ['agendada', 'Entrevista agendada'];
    else sit = ['triagem', 'Em triagem'];
    const jobId = (s && s.job_id) || c.job_id || (ev && ev.job_id) || null;
    const rec = (ev && ev.recrutador_id && recPor[ev.recrutador_id]) || responsavel(jobId);
    const grupos = [];
    if (c.stage_key === 'triagem' && !c.archived) grupos.push('triagem');
    if (s) grupos.push('iniciadas');
    if (s && (sit[0] === 'andamento' || sit[0] === 'agendando') && s.aguardando_desde && s.modo !== 'manual') grupos.push('aguardando');
    if (sit[0] === 'andamento' || sit[0] === 'agendando' || sit[0] === 'fila') grupos.push('andamento');
    if (s && s.resultado === 'recomendado') grupos.push('pre_qualificados');
    if (sit[0] === 'revisao') grupos.push('revisao');
    if (sit[0] === 'agendada') grupos.push('agendadas');
    if (sit[0] === 'sem_resposta') grupos.push('sem_resposta');
    if (sit[0] === 'desistiu') grupos.push('desistiu');
    if (s && (s.status === 'erro' || s.error)) grupos.push('atencao');
    if (!grupos.length) return;                                            // já saiu da triagem e nunca conversou: não pertence a este painel
    todas.push({
      id: c.id, sessao: s ? s.id : null, nome: c.name || '(sem nome)', vaga: (jobId && vagaPor[jobId]) || c.role_applied || '', vaga_id: jobId, telefone: c.phone || '',
      situacao: sit[0], rotulo: sit[1], modo: s ? (s.modo || 'ia') : null, nota: s && s.score != null ? Number(s.score) : null,
      ultima: s ? (s.last_message_at || s.started_at) : c.created_at, entrou: s ? s.started_at : c.created_at,
      entrevista: ev ? ev.inicio : null, recrutador: rec ? rec.nome : ((ev && ev.responsavel_nome) || ''), recrutador_id: rec ? rec.id : null, setor: rec ? (rec.setor || '') : '',
      curriculo: !!c.curriculo_url, etapa: c.stage_key || '', atencao: !!(s && s.error), grupos: grupos
    });
  });

  // OS FILTROS DO PAINEL — valem para os números e para as listas, juntos
  const linhas = todas.filter(function (l) {
    if (fVaga && l.vaga_id !== fVaga) return false;
    if (fRec && l.recrutador_id !== fRec) return false;
    if (fSetor && l.setor !== fSetor) return false;
    const t = new Date(l.entrou).getTime();
    if (f.deMs !== null && !(t >= f.deMs)) return false;
    if (f.ateMs !== null && !(t <= f.ateMs)) return false;
    return true;
  }).sort(function (a, b) { return new Date(b.ultima).getTime() - new Date(a.ultima).getTime(); });
  linhas.forEach(function (l) { delete l.entrou; });

  const indicadores = {};
  GRUPOS.forEach(function (g) { indicadores[g[0]] = linhas.filter(function (l) { return l.grupos.indexOf(g[0]) >= 0; }).length; });

  // as opções dos filtros saem do conjunto INTEIRO (não somem ao filtrar)
  const vistas = {};
  todas.forEach(function (l) { if (l.vaga_id) vistas[l.vaga_id] = l.vaga; });
  const opcoes = {
    vagas: Object.keys(vistas).map(function (id) { return { id: id, titulo: vistas[id] }; }).sort(function (a, b) { return String(a.titulo).localeCompare(String(b.titulo)); }),
    setores: Array.from(new Set(recs.map(function (r) { return r.setor; }).filter(Boolean))).sort(),
    recrutadores: recs.map(function (r) { return { id: r.id, nome: r.nome, ativo: r.ativo !== false }; })
  };
  const filtros = { periodo: f.periodo, de: f.de, ate: f.ate, vaga: fVaga, setor: fSetor, recrutador: fRec };
  const selo = crypto.createHash('sha256').update(JSON.stringify([linhas, indicadores, opcoes, filtros])).digest('hex').slice(0, 16);
  if (params.selo && params.selo === selo) return { igual: true, selo: selo };
  // o banco entrega no máximo 1000 linhas por busca: se bateu no teto, a tela avisa (em vez de mostrar um número menor como se fosse o total)
  const cortado = emTriagem.length >= 1000 || sessoes.length >= 1000 || eventos.length >= 1000;
  return { selo: selo, grupos: GRUPOS.map(function (g) { return { chave: g[0], rotulo: g[1], titulo: g[2] }; }), indicadores: indicadores, linhas: linhas, opcoes: opcoes, filtros: filtros, total: todas.length, cortado: cortado };
}

module.exports = { painel, GRUPOS, periodoDe };
