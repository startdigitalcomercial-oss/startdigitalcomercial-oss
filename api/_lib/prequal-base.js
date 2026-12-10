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
  falar_de: 8, falar_ate: 20   // lembrete só sai dentro deste horário (Brasília)
};
async function config() {
  const l = await db.selectOne('settings', { key: 'eq.vagas_prequal', select: 'value' });
  const c = Object.assign({}, PADRAO, (l && l.value) || {});
  c.duracao = [15, 20, 30, 45, 60, 90].indexOf(Number(c.duracao)) >= 0 ? Number(c.duracao) : 30;
  return c;
}
function horaValida(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || '')); }
async function salvaConfig(body) {
  body = body || {};
  const atual = await config(), novo = {};
  if (body.disponibilidade !== undefined) {
    const d = {};
    for (let dia = 0; dia <= 6; dia++) {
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
  await db.upsert('settings', { key: 'vagas_prequal', value: Object.assign({}, atual, novo) }, 'key');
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
// Todos os horários LIVRES daqui para a frente (dentro da disponibilidade,
// sem bater em entrevista já marcada).
async function horariosLivres(cfg, opts) {
  opts = opts || {};
  const passo = cfg.duracao * 60000, inicio = Date.now() + cfg.antecedencia_horas * 3600000, fim = Date.now() + cfg.dias_a_frente * 86400000;
  const ocupadas = (await entrevistasEntre(Date.now() - 86400000, fim + 86400000)).filter(function (e) { return e.status === 'agendada' && e.id !== opts.ignorar; })
    .map(function (e) { const a = new Date(e.inicio).getTime(); return [a, a + (Number(e.duracao_min) || cfg.duracao) * 60000]; });
  const livres = [];
  for (let d = 0; d <= cfg.dias_a_frente; d++) {
    const dia = partesSP(Date.now() + d * 86400000);
    ((cfg.disponibilidade || {})[dia.dia] || []).forEach(function (f) {
      let t = new Date(dia.ymd + 'T' + f[0] + ':00-03:00').getTime();
      const limite = new Date(dia.ymd + 'T' + f[1] + ':00-03:00').getTime();
      for (; t + passo <= limite; t += passo) {
        if (t < inicio || t > fim) continue;
        if (ocupadas.some(function (o) { return t < o[1] && o[0] < t + passo; })) continue;
        livres.push(new Date(t).toISOString());
      }
    });
  }
  return livres;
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
  const t = ' ' + String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') + ' ';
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
  const cands = ids.length ? await db.select('candidates', { id: 'in.(' + ids.join(',') + ')', select: 'id,name,phone,email,role_applied,job_id' }) : [];
  const cfg = await config();
  return { eventos: evs.map(function (e) {
    const c = cands.filter(function (x) { return x.id === e.candidate_id; })[0] || {};
    return { id: e.id, candidate_id: e.candidate_id, candidato: c.name || '(candidato removido)', telefone: c.phone || '', email: c.email || '', vaga: c.role_applied || '', inicio: e.inicio,
      rotulo: rotuloDoHorario(e.inicio, true), duracao: e.duracao_min, status: e.status, nota: e.nota == null ? null : Number(e.nota), responsavel: e.responsavel_nome || '', observacoes: e.observacoes || '', origem: e.origem };
  }), livres: await horariosLivres(Object.assign({}, cfg, { antecedencia_horas: 0 })), duracao: cfg.duracao, local: cfg.local };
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
    const ini = new Date(patch.inicio || atual.inicio).getTime(), dur = (atual ? Number(atual.duracao_min) : cfg.duracao) * 60000;
    const bate = (await entrevistasEntre(ini - 86400000, ini + 86400000)).some(function (e) {
      if (e.status !== 'agendada' || (atual && e.id === atual.id)) return false;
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
    const nova = await db.insert('vg_entrevistas', Object.assign({ candidate_id: candidato.id, job_id: candidato.job_id || null, session_id: sessao ? sessao.id : null, duracao_min: cfg.duracao, status: 'agendada',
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
  partesSP, rotuloDoHorario, entrevistasEntre, horariosLivres, escolheOpcoes, textoDasOpcoes, escolhaSimples,
  agenda, salvaEntrevista, whatsRecrutamento, salvaWhatsRecrutamento
};
