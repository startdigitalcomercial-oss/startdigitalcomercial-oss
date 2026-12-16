'use strict';
/* ============================================================
   PRÉ-QUALIFICAÇÃO INTELIGENTE — a BASE (sem IA)

   Aqui ficam as partes "paradas" do módulo, que não conversam com
   ninguém:
     · a configuração geral (disponibilidade, duração, lembretes);
     · a pré-qualificação de cada vaga (perguntas, pesos, nota de
       corte, instruções);
     · a AGENDA DE VAGAS (horários livres, entrevistas, e como
       entender "quarta às 14h" sem precisar de IA);
     · o WhatsApp de Recrutamento.

   A conversa em si (a Áurea falando com o candidato) mora em
   api/_lib/prequal.js, que usa estas peças.
   ============================================================ */
const db = require('./db');
const send = require('./send');
const aurea = require('./aurea');
const vagas = require('./vagas');

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const NUMEROS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
const PROTEGIDAS = 'raça, cor, etnia, religião, orientação sexual, identidade de gênero, estado de saúde, deficiência, opinião política, gravidez, estado civil, filhos, idade ou qualquer outra característica pessoal';
const ABERTAS = ['em_andamento', 'na_fila'];

const agora = function () { return new Date().toISOString(); };
const limpa = function (v, max) { const t = String(v == null ? '' : v).trim(); return t ? t.slice(0, max || 300) : ''; };
const um = function (n) { return Math.round(Number(n) * 10) / 10; };
// peso da pergunta na nota: 0 (não conta) a 10. Vazio = 1.
const ehDuplicado = function (e) { return !!e && (e.status === 409 || (e.details && e.details.code === '23505') || /23505|duplicate|already exists/i.test(String(e.message))); };
const pesoDe = function (v) { const n = Number(v); return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 1 : Math.min(10, Math.max(0, Math.round(n))); };

// Registro no histórico do candidato (a linha do tempo que já existia).
async function anota(candidato, nota) {
  try { await db.insert('stage_history', { candidate_id: candidato.id, from_stage: candidato.stage_key, to_stage: candidato.stage_key, note: nota }); } catch (e) { /* o registro não derruba a conversa */ }
}

/* ---------------- configuração geral (agenda, follow-up) ---------------- */
const PADRAO = {
  // 0 = domingo … 6 = sábado. Cada dia: lista de [início, fim]
  disponibilidade: { 1: [['09:00', '12:00'], ['14:00', '17:00']], 2: [['09:00', '12:00'], ['14:00', '17:00']], 3: [['09:00', '12:00'], ['14:00', '17:00']],
    4: [['09:00', '12:00'], ['14:00', '17:00']], 5: [['09:00', '12:00'], ['14:00', '17:00']] },
  duracao: 30,                 // minutos
  antecedencia_horas: 3,       // não oferece horário "para daqui a pouco"
  dias_a_frente: 10,
  opcoes: 3,                   // quantos horários a IA mostra por vez
  local: '',                   // onde/como é a entrevista (entra na confirmação)
  followup_horas: 24,          // sem resposta por tanto tempo → 1 lembrete
  followups: 1,
  sem_resposta_horas: 24,      // depois do lembrete, mais tanto tempo → "Sem resposta"
  falar_de: 8, falar_ate: 20,  // lembrete só sai dentro deste horário (Brasília)
  // ---- AGENDAMENTO: a IA nunca marca para o mesmo dia, nem sábado, domingo ou data bloqueada ----
  antecedencia_dias_uteis: 1,  // o primeiro dia possível é daqui a tantos dias ÚTEIS (1 a 5)
  intervalo_min: 0,            // respiro entre uma entrevista e a seguinte, em minutos
  datas_bloqueadas: [],        // [{ data: 'AAAA-MM-DD', motivo }] — feriados, recessos, reuniões internas
  agendamento_automatico: true,
  exigir_obrigatorias: true,   // sem todas as etapas obrigatórias respondidas, ninguém é agendado sozinho
  // ---- COMPORTAMENTO DA IA (tempos em segundos) ----
  espera_texto: 8,             // depois que o candidato escreve: quanto esperar antes de aparecer "digitando…"
  digitacao_texto: 7,          // por quanto tempo fica "digitando…" antes de a mensagem sair (8 + 7 = 15 s)
  espera_audio: 15,            // a mesma coisa depois de um áudio (dá tempo de transcrever)
  digitacao_audio: 7,
  fragmento_de: 4, fragmento_ate: 8,   // pausa entre as mensagens de uma mesma resposta
  fragmentar: true, max_fragmentos: 3,
  audio: true,                 // ouvir (transcrever) os áudios do candidato
  anti_duplicadas: true        // nunca enviar duas vezes a mesma mensagem por falha de processamento
};
const DIAS_UTEIS = [1, 2, 3, 4, 5];
const entre = function (v, min, max, padrao) { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao; };
async function config() {
  const l = await db.selectOne('settings', { key: 'eq.vagas_prequal', select: 'value' });
  const c = Object.assign({}, PADRAO, (l && l.value) || {});
  c.duracao = [15, 20, 30, 45, 60, 90].indexOf(Number(c.duracao)) >= 0 ? Number(c.duracao) : 30;
  // sábado e domingo ficam SEMPRE fechados para a IA, mesmo que um ajuste antigo diga outra coisa
  const disp = {};
  DIAS_UTEIS.forEach(function (d) { if (Array.isArray((c.disponibilidade || {})[d]) && c.disponibilidade[d].length) disp[d] = c.disponibilidade[d]; });
  c.disponibilidade = disp;
  c.antecedencia_dias_uteis = Math.round(entre(c.antecedencia_dias_uteis, 1, 5, 1));
  c.intervalo_min = Math.round(entre(c.intervalo_min, 0, 120, 0));
  c.datas_bloqueadas = (Array.isArray(c.datas_bloqueadas) ? c.datas_bloqueadas : []).filter(function (b) { return b && /^\d{4}-\d{2}-\d{2}$/.test(String(b.data)); });
  // (ajuste antigo, ainda aceito: ritmo_resposta / ritmo_fragmento como [de, até] em segundos)
  if (Array.isArray(c.ritmo_resposta) && c.ritmo_resposta.length === 2 && !Number(c.ritmo_resposta[1])) c.espera_texto = c.digitacao_texto = c.espera_audio = c.digitacao_audio = 0;
  if (Array.isArray(c.ritmo_fragmento) && c.ritmo_fragmento.length === 2) { c.fragmento_de = c.ritmo_fragmento[0]; c.fragmento_ate = c.ritmo_fragmento[1]; }
  ['espera_texto', 'digitacao_texto', 'espera_audio', 'digitacao_audio', 'fragmento_de', 'fragmento_ate'].forEach(function (k) { c[k] = entre(c[k], 0, 60, PADRAO[k]); });
  if (c.fragmento_ate < c.fragmento_de) c.fragmento_ate = c.fragmento_de;
  c.max_fragmentos = Math.round(entre(c.max_fragmentos, 1, 3, 3));
  ['fragmentar', 'audio', 'anti_duplicadas', 'agendamento_automatico', 'exigir_obrigatorias'].forEach(function (k) { c[k] = c[k] !== false; });
  return c;
}
function horaValida(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || '')); }
async function salvaConfig(body) {
  body = body || {};
  const atual = await config(), novo = {};
  if (body.disponibilidade !== undefined) {
    const d = {};
    for (const dia of DIAS_UTEIS) {                        // sábado e domingo não entram: a IA não agenda no fim de semana
      const faixas = (body.disponibilidade || {})[dia] || [];
      const boas = [];
      for (const f of (Array.isArray(faixas) ? faixas : [])) {
        if (!Array.isArray(f) || !horaValida(f[0]) || !horaValida(f[1])) return { erro: 'Horário inválido em ' + DIAS[dia] + '. Use o formato 09:00.' };
        if (f[0] >= f[1]) return { erro: DIAS[dia] + ': o fim precisa ser depois do início.' };
        boas.push([f[0], f[1]]);
      }
      if (boas.length) d[dia] = boas.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    }
    novo.disponibilidade = d;
  }
  if (body.duracao !== undefined) { if ([15, 20, 30, 45, 60, 90].indexOf(Number(body.duracao)) < 0) return { erro: 'Duração inválida.' }; novo.duracao = Number(body.duracao); }
  const inteiro = function (campo, min, max) {
    if (body[campo] === undefined) return '';
    const n = Number(body[campo]);
    if (!Number.isFinite(n) || n < min || n > max) return 'Valor inválido em ' + campo.replace(/_/g, ' ') + '.';
    novo[campo] = Math.round(n); return '';
  };
  const e = inteiro('antecedencia_horas', 0, 72) || inteiro('dias_a_frente', 1, 45) || inteiro('opcoes', 2, 5) || inteiro('followup_horas', 1, 168) || inteiro('followups', 0, 2) || inteiro('sem_resposta_horas', 1, 336) ||
    inteiro('falar_de', 0, 23) || inteiro('falar_ate', 1, 24);
  if (e) return { erro: e };
  if (body.local !== undefined) novo.local = limpa(body.local, 300);
  const e2 = inteiro('antecedencia_dias_uteis', 1, 5) || inteiro('intervalo_min', 0, 120) || inteiro('max_fragmentos', 1, 3) ||
    inteiro('espera_texto', 0, 60) || inteiro('digitacao_texto', 0, 30) || inteiro('espera_audio', 0, 60) || inteiro('digitacao_audio', 0, 30) || inteiro('fragmento_de', 0, 30) || inteiro('fragmento_ate', 0, 30);
  if (e2) return { erro: e2 };
  if ((novo.fragmento_de === undefined ? atual.fragmento_de : novo.fragmento_de) > (novo.fragmento_ate === undefined ? atual.fragmento_ate : novo.fragmento_ate)) return { erro: 'Na pausa entre mensagens, o "até" precisa ser maior ou igual ao "de".' };
  for (const k of ['fragmentar', 'audio', 'anti_duplicadas', 'agendamento_automatico', 'exigir_obrigatorias']) if (body[k] !== undefined) novo[k] = body[k] === true || body[k] === 'true';
  if (body.datas_bloqueadas !== undefined) {
    const vistas = {}, lista = [];
    for (const b of (Array.isArray(body.datas_bloqueadas) ? body.datas_bloqueadas : [])) {
      const data = String((b && b.data) || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || isNaN(new Date(data + 'T12:00:00Z').getTime())) return { erro: 'Data bloqueada inválida.' };
      if (vistas[data]) continue;
      vistas[data] = true; lista.push({ data: data, motivo: limpa(b.motivo, 80) });
    }
    if (lista.length > 200) return { erro: 'São datas bloqueadas demais (máximo 200).' };
    novo.datas_bloqueadas = lista.sort(function (a, b) { return a.data < b.data ? -1 : 1; });
  }
  // os ajustes antigos de ritmo deixam de valer quando alguém salva os novos
  const guardado = Object.assign({}, atual, novo);
  if (['espera_texto', 'digitacao_texto', 'espera_audio', 'digitacao_audio', 'fragmento_de', 'fragmento_ate'].some(function (k) { return novo[k] !== undefined; })) { delete guardado.ritmo_resposta; delete guardado.ritmo_fragmento; }
  await db.upsert('settings', { key: 'vagas_prequal', value: guardado }, 'key');
  return { config: await config() };
}

/* ---------------- a pré-qualificação de CADA vaga ---------------- */
// O roteiro próprio da vaga (prequal_groups com job_id). Se a vaga ainda
// não tem o seu, vale o roteiro ligado a ela ou o padrão do sistema.
async function roteiroDaVaga(vaga) {
  let grupo = vaga ? await db.selectOne('prequal_groups', { job_id: 'eq.' + vaga.id, select: '*', order: 'created_at.desc' }) : null;
  let proprio = !!grupo;
  if (!grupo) {
    const p = await aurea.grupoDaVaga(vaga);
    grupo = p ? p.grupo : null;
  }
  if (!grupo) return null;
  const perguntas = await db.select('prequal_questions', { group_id: 'eq.' + grupo.id, order: 'position.asc', select: '*' });
  return { grupo: grupo, perguntas: perguntas, proprio: proprio };
}
function fotoDoRoteiro(r) {
  return {
    grupo_id: r.grupo.id, proprio: r.proprio, nome: r.grupo.name,
    nota_minima: Number(r.grupo.nota_minima == null ? 7 : r.grupo.nota_minima),
    instrucoes: r.grupo.instrucoes || '',
    // a primeira mensagem dos roteiros antigos foi escrita para o funil antigo ("vou te fazer 5 perguntinhas"): só vale a que foi escrita para ESTA vaga
    abertura: r.proprio ? (r.grupo.opening_message || '') : '', ativa: r.proprio ? r.grupo.active !== false : true,
    perguntas: r.perguntas.map(function (q) {
      return { id: q.id, pergunta: q.question, criterio: q.objective || '', peso: pesoDe(q.weight), obrigatoria: q.required !== false, ativa: q.active !== false };
    })
  };
}
async function listaVagas() {
  const todas = await vagas.todas();
  const grupos = await db.select('prequal_groups', { select: 'id,job_id,nota_minima,active' });
  const perguntas = await db.select('prequal_questions', { select: 'group_id,active' });
  return todas.map(function (v) {
    const g = grupos.filter(function (x) { return x.job_id === v.id; })[0];
    return { id: v.id, titulo: v.title, ativa: v.active !== false, configurada: !!g,
      perguntas: g ? perguntas.filter(function (p) { return p.group_id === g.id && p.active !== false; }).length : 0,
      nota_minima: g ? Number(g.nota_minima == null ? 7 : g.nota_minima) : null };
  });
}
async function vagaConfig(jobId) {
  const vaga = await vagas.porId(limpa(jobId, 60));
  if (!vaga) return { erro: 'Vaga não encontrada.', status: 404 };
  const r = await roteiroDaVaga(vaga);
  return { vaga: { id: vaga.id, titulo: vaga.title }, roteiro: r ? fotoDoRoteiro(r) : { proprio: false, nota_minima: 7, instrucoes: '', abertura: '', ativa: true, perguntas: [] } };
}
// Salva a pré-qualificação da vaga. Se a vaga usava um roteiro emprestado
// (o padrão), nasce um roteiro SÓ dela — o emprestado não é alterado.
async function salvaVaga(body) {
  body = body || {};
  const vaga = await vagas.porId(limpa(body.job_id, 60));
  if (!vaga) return { erro: 'Vaga não encontrada.', status: 404 };
  const nota = Number(String(body.nota_minima == null ? 7 : body.nota_minima).replace(',', '.'));
  if (!Number.isFinite(nota) || nota < 0 || nota > 10) return { erro: 'A nota mínima vai de 0 a 10.' };
  const lista = (Array.isArray(body.perguntas) ? body.perguntas : []).map(function (p) {
    return { id: limpa(p.id, 60), question: limpa(p.pergunta, 500), objective: limpa(p.criterio, 500) || null,
      weight: pesoDe(p.peso), required: p.obrigatoria !== false, active: p.ativa !== false };
  }).filter(function (p) { return p.question; });
  if (!lista.length) return { erro: 'Cadastre pelo menos uma pergunta.' };
  if (lista.length > 15) return { erro: 'No máximo 15 perguntas: a ideia é uma conversa rápida, não a entrevista inteira.' };
  if (!lista.some(function (p) { return p.active; })) return { erro: 'Deixe pelo menos uma pergunta ativa.' };
  const patch = { name: 'Pré-qualificação — ' + vaga.title, nota_minima: um(nota), instrucoes: limpa(body.instrucoes, 3000) || null,
    opening_message: limpa(body.abertura, 800) || null, active: body.ativa !== false, role_target: vaga.title };
  let grupo = await db.selectOne('prequal_groups', { job_id: 'eq.' + vaga.id, select: '*', order: 'created_at.desc' });
  grupo = grupo ? await db.update('prequal_groups', patch, { id: 'eq.' + grupo.id })
    : await db.insert('prequal_groups', Object.assign({ job_id: vaga.id, is_default: false, auto_on_apply: false }, patch));
  const antigas = await db.select('prequal_questions', { group_id: 'eq.' + grupo.id, select: 'id' });
  const manter = {};
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i], linha = { group_id: grupo.id, position: i + 1, question: p.question, objective: p.objective, weight: p.weight, required: p.required, active: p.active };
    if (p.id && antigas.some(function (a) { return a.id === p.id; })) { await db.update('prequal_questions', linha, { id: 'eq.' + p.id }); manter[p.id] = true; }
    else { const nova = await db.insert('prequal_questions', linha); manter[nova.id] = true; }
  }
  for (const a of antigas) if (!manter[a.id]) await db.remove('prequal_questions', { id: 'eq.' + a.id });
  return vagaConfig(vaga.id);
}

/* ---------------- agenda de vagas ---------------- */
// Brasil sem horário de verão: Brasília é sempre UTC-3.
function partesSP(data) {
  const d = new Date(new Date(data).getTime() - 3 * 3600000);
  return { ymd: d.toISOString().slice(0, 10), hm: d.toISOString().slice(11, 16), dia: d.getUTCDay() };
}
function rotuloDoHorario(iso, completo) {
  const p = partesSP(iso), h = p.hm.slice(3) === '00' ? Number(p.hm.slice(0, 2)) + 'h' : Number(p.hm.slice(0, 2)) + 'h' + p.hm.slice(3);
  const data = p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7);
  return completo ? DIAS[p.dia] + (p.dia >= 1 && p.dia <= 5 ? '-feira' : '') + ', ' + data + ' às ' + h : DIAS[p.dia] + ' (' + data + ') às ' + h;
}
async function entrevistasEntre(de, ate) {
  return db.select('vg_entrevistas', { inicio: 'gte.' + new Date(de).toISOString(), select: '*', order: 'inicio.asc', limit: 1000 })
    .then(function (l) { return l.filter(function (e) { return new Date(e.inicio).getTime() <= new Date(ate).getTime(); }); });
}
/* ---- AS REGRAS DA AGENDA DA IA (valem no servidor, não só no texto da IA) ----
   · nunca no mesmo dia da conversa;
   · só de segunda a sexta, dentro do expediente configurado;
   · nunca em data bloqueada (feriado, recesso, reunião interna);
   · só a partir de N dias ÚTEIS (1 a 5) contados de amanhã;
   · sem bater em entrevista já marcada, respeitando o intervalo entre elas. */
function maisDia(ymd, n) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function diaDaSemana(ymd) { return new Date(ymd + 'T12:00:00Z').getUTCDay(); }
function bloqueada(cfg, ymd) { return (cfg.datas_bloqueadas || []).some(function (b) { return b && b.data === ymd; }); }
function diaUtil(cfg, ymd) { const d = diaDaSemana(ymd); return d >= 1 && d <= 5 && !bloqueada(cfg, ymd); }
// O primeiro dia em que a IA pode marcar. Sexta + 1 dia útil = segunda; sexta + 2 = terça.
function primeiroDia(cfg, agoraMs) {
  const n = Math.round(entre(cfg.antecedencia_dias_uteis, 1, 5, 1));
  let ymd = partesSP(agoraMs || Date.now()).ymd, uteis = 0;
  for (let i = 0; i < 90 && uteis < n; i++) { ymd = maisDia(ymd, 1); if (diaUtil(cfg, ymd)) uteis++; }
  return ymd;
}
// Todos os horários LIVRES que a IA pode oferecer. opts.agora (teste) = "que horas são";
// opts.todos = olhar 60 dias (para conferir um horário já oferecido).
async function horariosLivres(cfg, opts) {
  opts = opts || {};
  const agoraMs = opts.agora || Date.now(), dur = cfg.duracao * 60000, folga = (Number(cfg.intervalo_min) || 0) * 60000;
  const primeiro = primeiroDia(cfg, agoraMs);
  // opts.de: de quem é a agenda (cada recrutador tem a sua). opts.ocupados: outros compromissos dele (Google Calendar), em [início, fim].
  const ocupadas = (await entrevistasEntre(agoraMs - 86400000, agoraMs + 90 * 86400000)).filter(function (e) { return e.status === 'agendada' && e.id !== opts.ignorar && (!opts.de || opts.de(e)); })
    .map(function (e) { const a = new Date(e.inicio).getTime(); return [a - folga, a + (Number(e.duracao_min) || cfg.duracao) * 60000 + folga]; })
    .concat((opts.ocupados || []).map(function (o) { return [Number(o[0]) - folga, Number(o[1]) + folga]; }));
  const procura = function (dias) {
    const livres = [];
    for (let d = 0; d < dias; d++) {
      const ymd = maisDia(primeiro, d);
      if (!diaUtil(cfg, ymd)) continue;
      ((cfg.disponibilidade || {})[diaDaSemana(ymd)] || []).forEach(function (f) {
        let t = new Date(ymd + 'T' + f[0] + ':00-03:00').getTime();
        const limite = new Date(ymd + 'T' + f[1] + ':00-03:00').getTime();
        for (; t + dur <= limite; t += dur + folga) {
          if (ocupadas.some(function (o) { return t < o[1] && o[0] < t + dur; })) continue;
          livres.push(new Date(t).toISOString());
        }
      });
    }
    return livres;
  };
  if (opts.todos) return procura(60);
  const perto = procura(Math.max(1, Number(cfg.dias_a_frente) || 10));
  return perto.length ? perto : procura(45);              // nada por perto: procura mais adiante, pelas mesmas regras
}
/* ---------------- diário técnico (para achar gargalo sem abrir conversa por conversa) ---------------- */
const LOG_NOME = { duplicada_bloqueada: 'Mensagem duplicada barrada', resposta_cancelada: 'Resposta cancelada (o candidato escreveu de novo)', audio_recebido: 'Áudio recebido', transcricao_ok: 'Transcrição concluída',
  transcricao_erro: 'Erro de transcrição', etapas_pendentes: 'Encerrada com etapa obrigatória pendente', agendamento_bloqueado: 'Agendamento automático não liberado', agendamento_tentativa: 'Tentativa de agendamento',
  agendamento_conflito: 'Conflito de horário', entrevista_confirmada: 'Entrevista confirmada', google_falhou: 'Google Calendar não respondeu', reagendamento_pedido: 'Candidato pediu para reagendar', envio_falhou: 'Falha de envio pelo WhatsApp', resposta_sem_evidencia: 'Resposta não aceita (sem evidência na conversa)' };
async function registraLog(tipo, sessao, detalhe) {
  try { await db.insert('pq_log', { tipo: tipo, session_id: (sessao && sessao.id) || null, candidate_id: (sessao && sessao.candidate_id) || null, detalhe: detalhe || null }); }
  catch (e) { /* o diário nunca derruba a conversa (nem se a tabela ainda não existir) */ }
}
async function monitor() {
  let linhas;
  try { linhas = await db.select('pq_log', { em: 'gte.' + new Date(Date.now() - 7 * 86400000).toISOString(), select: '*', order: 'em.desc', limit: 1000 }); }
  catch (e) { return { indisponivel: true, contagem: [], recentes: [] }; }
  const conta = {};
  linhas.forEach(function (l) { conta[l.tipo] = (conta[l.tipo] || 0) + 1; });
  const ids = Array.from(new Set(linhas.slice(0, 80).map(function (l) { return l.candidate_id; }).filter(Boolean)));
  const cands = ids.length ? await db.select('candidates', { id: 'in.(' + ids.join(',') + ')', select: 'id,name' }) : [];
  return { dias: 7, contagem: Object.keys(LOG_NOME).map(function (k) { return { tipo: k, nome: LOG_NOME[k], quantidade: conta[k] || 0 }; }),
    recentes: linhas.slice(0, 80).map(function (l) { return { em: l.em, tipo: l.tipo, nome: LOG_NOME[l.tipo] || l.tipo, candidato: (cands.filter(function (c) { return c.id === l.candidate_id; })[0] || {}).name || '', detalhe: l.detalhe || null }; }) };
}
// Poucas opções e espalhadas: no máximo duas por dia (manhã e tarde).
function escolheOpcoes(livres, quantas, jaOferecidos) {
  const novas = livres.filter(function (h) { return (jaOferecidos || []).indexOf(h) < 0; });
  const porDia = {}, saida = [];
  novas.forEach(function (h) { const p = partesSP(h); (porDia[p.ymd] = porDia[p.ymd] || []).push(h); });
  Object.keys(porDia).sort().forEach(function (dia) {
    if (saida.length >= quantas) return;
    const manha = porDia[dia].filter(function (h) { return partesSP(h).hm < '12:00'; }), tarde = porDia[dia].filter(function (h) { return partesSP(h).hm >= '12:00'; });
    const doDia = [];
    if (manha.length) doDia.push(manha[Math.min(1, manha.length - 1)]);
    if (tarde.length) doDia.push(tarde[Math.min(1, tarde.length - 1)]);
    doDia.forEach(function (h) { if (saida.length < quantas) saida.push(h); });
  });
  return saida.sort();
}
function textoDasOpcoes(opcoes) {
  return opcoes.map(function (h, i) { return NUMEROS[i] + ' ' + rotuloDoHorario(h); }).join('\n');
}
// O que a pessoa respondeu bate com UMA das opções? (sem precisar de IA)
function escolhaSimples(texto, opcoes) {
  const t = ' ' + String(texto || '').toLowerCase().normalize('NFD').replace(new RegExp('[' + String.fromCharCode(768) + '-' + String.fromCharCode(879) + ']', 'g'), '') + ' ';
  let m = t.match(/^\s*(?:opcao|op|numero|n)?\s*([1-5])\s*[.)!]?\s*$/) || t.match(/\bopcao\s*([1-5])\b/) || t.match(/\b(?:a|o)\s+([1-5])\b\s*$/);
  if (m && opcoes[Number(m[1]) - 1]) return Number(m[1]) - 1;
  // "a primeira", "o segundo"… Cuidado com "segunda": se algum horário cai
  // numa segunda-feira, a palavra é o DIA, não a posição na lista.
  const temSegundaFeira = opcoes.some(function (h) { return partesSP(h).dia === 1; });
  const ordem = [/\bprimeir[ao]\b/, temSegundaFeira ? /\bsegundo\b/ : /\bsegund[ao]\b/, /\bterceir[ao]\b/];
  for (let i = 0; i < ordem.length; i++) if (ordem[i].test(t) && !/feira/.test(t) && opcoes[i]) return i;
  const dias = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
  const bate = opcoes.map(function (h) {
    const p = partesSP(h), hora = Number(p.hm.slice(0, 2)), min = p.hm.slice(3);
    const temDia = t.indexOf(dias[p.dia]) >= 0 || t.indexOf(p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7)) >= 0;
    const reHora = new RegExp('(?:^|[^0-9/])' + hora + '\\s*(?:h|hs|horas|:' + min + '|h' + min + ')(?![0-9])|\\bas\\s+' + hora + '(?![0-9/:])');
    return { dia: temDia, hora: reHora.test(t) };
  });
  const comOsDois = bate.map(function (b, i) { return b.dia && b.hora ? i : -1; }).filter(function (i) { return i >= 0; });
  if (comOsDois.length === 1) return comOsDois[0];
  const algumDia = bate.some(function (b) { return b.dia; }), algumaHora = bate.some(function (b) { return b.hora; });
  const soHora = bate.map(function (b, i) { return b.hora ? i : -1; }).filter(function (i) { return i >= 0; });
  if (!algumDia && soHora.length === 1) return soHora[0];
  const soDia = bate.map(function (b, i) { return b.dia ? i : -1; }).filter(function (i) { return i >= 0; });
  if (!algumaHora && soDia.length === 1) return soDia[0];
  return -1;
}

/* ---------------- agenda (tela) ---------------- */
async function agenda(params) {
  const de = params.de && /^\d{4}-\d{2}-\d{2}$/.test(params.de) ? new Date(params.de + 'T00:00:00-03:00') : new Date(Date.now() - 7 * 86400000);
  const ate = params.ate && /^\d{4}-\d{2}-\d{2}$/.test(params.ate) ? new Date(params.ate + 'T23:59:59-03:00') : new Date(Date.now() + 45 * 86400000);
  const evs = await entrevistasEntre(de, ate);
  const ids = Array.from(new Set(evs.map(function (e) { return e.candidate_id; })));
  const cands = ids.length ? await db.select('candidates', { id: 'in.(' + ids.join(',') + ')', select: 'id,name,phone,email,role_applied,job_id,curriculo_url' }) : [];
  const cfg = await config();
  return { eventos: evs.map(function (e) {
    const c = cands.filter(function (x) { return x.id === e.candidate_id; })[0] || {};
    return { id: e.id, candidate_id: e.candidate_id, candidato: c.name || '(candidato removido)', telefone: c.phone || '', email: c.email || '', vaga: c.role_applied || '', inicio: e.inicio,
      rotulo: rotuloDoHorario(e.inicio, true), duracao: e.duracao_min, status: e.status, nota: e.nota == null ? null : Number(e.nota), responsavel: e.responsavel_nome || '', observacoes: e.observacoes || '', origem: e.origem,
      recrutador_id: e.recrutador_id || null, session_id: e.session_id || null, job_id: e.job_id || c.job_id || null, resumo: e.resumo || null, compareceu: !!e.compareceu_em, pediu_reagendar: !!e.pedido_reagendar_em,
      google: e.google ? { ok: !!e.google.id && !e.google.erro, erro: e.google.erro || '' } : null, tem_curriculo: !!c.curriculo_url };
  }), livres: await horariosLivres(cfg), duracao: cfg.duracao, local: cfg.local, primeiro_dia: primeiroDia(cfg), bloqueadas: cfg.datas_bloqueadas };
}
const STATUS_EV = ['agendada', 'realizada', 'nao_compareceu', 'cancelada', 'remarcada'];
async function salvaEntrevista(body, autor) {
  body = body || {};
  const cfg = await config(), id = limpa(body.id, 60);
  const atual = id ? await db.selectOne('vg_entrevistas', { id: 'eq.' + id, select: '*' }) : null;
  if (id && !atual) return { erro: 'Entrevista não encontrada.', status: 404 };
  const patch = { updated_at: agora() };
  if (body.observacoes !== undefined) patch.observacoes = limpa(body.observacoes, 1500) || null;
  if (body.responsavel !== undefined) patch.responsavel_nome = limpa(body.responsavel, 120) || null;
  if (body.status !== undefined) { if (STATUS_EV.indexOf(body.status) < 0) return { erro: 'Status inválido.' }; patch.status = body.status; }
  if (body.compareceu !== undefined) patch.compareceu_em = body.compareceu ? agora() : null;
  if (body.resolver_reagendamento === true) patch.pedido_reagendar_em = null;
  let rec = null;
  if (body.recrutador_id !== undefined) {
    const rid = limpa(body.recrutador_id, 60);
    if (rid) { rec = await db.selectOne('vg_recrutadores', { id: 'eq.' + rid, select: 'id,nome,duracao_min' }); if (!rec) return { erro: 'Recrutador não encontrado.' }; }
    patch.recrutador_id = rec ? rec.id : null;
    if (rec) patch.responsavel_nome = rec.nome;
  }
  if (body.inicio !== undefined) {
    const t = new Date(body.inicio);
    if (isNaN(t.getTime())) return { erro: 'Data ou horário inválido.' };
    patch.inicio = t.toISOString();
  }
  let candidato = null;
  if (!atual) {
    candidato = await db.selectOne('candidates', { id: 'eq.' + limpa(body.candidate_id, 60), select: '*' });
    if (!candidato) return { erro: 'Escolha o candidato.' };
    if (!patch.inicio) return { erro: 'Informe a data e o horário.' };
  }
  // não deixa dois candidatos no mesmo horário (nem pela mão)
  const vaiFicarAgendada = (patch.status || (atual ? atual.status : 'agendada')) === 'agendada';
  if (vaiFicarAgendada && (patch.inicio || (atual && patch.status === 'agendada' && atual.status !== 'agendada'))) {
    const ini = new Date(patch.inicio || atual.inicio).getTime(), dur = (atual ? Number(atual.duracao_min) : ((rec && Number(rec.duracao_min)) || cfg.duracao)) * 60000;
    // o conflito é por recrutador: duas pessoas diferentes podem entrevistar na mesma hora
    const dono = patch.recrutador_id !== undefined ? patch.recrutador_id : (atual ? atual.recrutador_id || null : null);
    const bate = (await entrevistasEntre(ini - 86400000, ini + 86400000)).some(function (e) {
      if (e.status !== 'agendada' || (atual && e.id === atual.id)) return false;
      if (dono && e.recrutador_id && e.recrutador_id !== dono) return false;
      const a = new Date(e.inicio).getTime(); return ini < a + (Number(e.duracao_min) || cfg.duracao) * 60000 && a < ini + dur;
    });
    if (bate) return { erro: 'Já existe uma entrevista nesse horário.', status: 409 };
  }
  try {
    if (atual) {
      const linha = await db.update('vg_entrevistas', patch, { id: 'eq.' + atual.id });
      candidato = await db.selectOne('candidates', { id: 'eq.' + atual.candidate_id, select: '*' });
      if (candidato && (patch.status || patch.inicio)) await anota(candidato, 'Entrevista ' + (patch.status && patch.status !== atual.status ? 'marcada como "' + patch.status.replace('_', ' ') + '"' : 'alterada') + ' por ' + autor + (patch.inicio ? ' — ' + rotuloDoHorario(patch.inicio, true) : ''));
      return { id: linha.id };
    }
    const sessao = (await db.select('prequal_sessions', { candidate_id: 'eq.' + candidato.id, select: 'id,score,origem', order: 'started_at.desc' })).filter(function (x) { return x.origem === 'triagem'; })[0];
    const nova = await db.insert('vg_entrevistas', Object.assign({ candidate_id: candidato.id, job_id: candidato.job_id || null, session_id: sessao ? sessao.id : null, duracao_min: (rec && Number(rec.duracao_min)) || cfg.duracao, status: 'agendada',
      nota: sessao ? sessao.score : null, origem: 'manual', criado_por: autor, responsavel_nome: autor }, patch));
    if (candidato.stage_key === 'triagem' && await db.selectOne('stages', { key: 'eq.entrevista', select: 'key' })) {
      await db.update('candidates', { stage_key: 'entrevista', updated_at: agora() }, { id: 'eq.' + candidato.id });
      await db.insert('stage_history', { candidate_id: candidato.id, from_stage: 'triagem', to_stage: 'entrevista', note: 'Entrevista agendada por ' + autor + ' para ' + rotuloDoHorario(nova.inicio, true) });
    } else await anota(candidato, 'Entrevista agendada por ' + autor + ' para ' + rotuloDoHorario(nova.inicio, true));
    return { id: nova.id };
  } catch (e) {
    if (ehDuplicado(e)) return { erro: 'Já existe uma entrevista nesse horário.', status: 409 };
    throw e;
  }
}

/* ---------------- WhatsApp de Recrutamento ---------------- */
// É a "instância da Áurea" que já existia na configuração: um número só
// para vagas. Vazio = usa o WhatsApp principal do sistema.
async function whatsRecrutamento() {
  const cfgA = await aurea.config();
  const nome = cfgA.instancia_whatsapp || '';
  const estado = nome ? await send.waEstado(nome).catch(function () { return null; }) : null;
  return { instancia: nome, em_uso: await aurea.instancia(cfgA), propria: !!nome, estado: estado ? { conectada: !!estado.conectada, estado: estado.estado || null } : null };
}
async function salvaWhatsRecrutamento(nome) {
  nome = limpa(nome, 40);
  if (nome && !/^[a-zA-Z0-9_-]{3,40}$/.test(nome)) return { erro: 'Use só letras, números, hífen e underline no nome (3 a 40 caracteres).' };
  const l = await db.selectOne('settings', { key: 'eq.aurea', select: 'value' });
  await db.upsert('settings', { key: 'aurea', value: Object.assign({}, (l && l.value) || {}, { instancia_whatsapp: nome }) }, 'key');
  return whatsRecrutamento();
}

module.exports = {
  DIAS, NUMEROS, PROTEGIDAS, ABERTAS, agora, limpa, um, pesoDe, ehDuplicado, anota,
  PADRAO, config, salvaConfig, roteiroDaVaga, fotoDoRoteiro, listaVagas, vagaConfig, salvaVaga,
  partesSP, rotuloDoHorario, entrevistasEntre, horariosLivres, primeiroDia, diaUtil, maisDia, registraLog, monitor, LOG_NOME, escolheOpcoes, textoDasOpcoes, escolhaSimples,
  agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento
};
