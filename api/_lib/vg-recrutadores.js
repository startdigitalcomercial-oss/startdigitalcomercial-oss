'use strict';
/* ============================================================
   VAGAS — RECRUTADORES, AGENDA DELES E A JORNADA DO CANDIDATO

   O que mora aqui:
     - quem entrevista na Start (recrutadores), de que setor e de
       quais vagas cada um cuida;
     - de quem é a agenda consultada para cada vaga (prioridade ou
       rodízio) e os horários livres DAQUELA pessoa — agenda interna
       e, se ela conectou, o Google Calendar;
     - o resumo objetivo do candidato para o recrutador;
     - a agenda que cada recrutador recebe pelo WhatsApp, o aviso de
       nova entrevista e os lembretes ao candidato;
     - os materiais e os textos da jornada depois do agendamento
       (confirmação, cultura, Instagram, Mídia Kit e orientações);
     - o "tique": o que o agendador chama de tempos em tempos. Nada
       aqui depende de alguém estar com o painel aberto.

   NADA SAI DUAS VEZES: cada mensagem automática tem uma ficha única
   (tabela vg_envios). A ficha é criada ANTES do envio; se ela já
   existe, não envia de novo.
   ============================================================ */

const crypto = require('crypto');
const db = require('./db');
const u = require('./util');
const send = require('./send');
const aurea = require('./aurea');
const base = require('./prequal-base');

const pq = function () { return require('./prequal'); };                 // sob demanda: os dois arquivos se conhecem
const google = function () { try { return require('./vg-google'); } catch (e) { return null; } };

const SOL = String.fromCodePoint(0x2600, 0xFE0F), RISCO = new Array(17).join(String.fromCodePoint(0x2501));
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const NAO = 'Não informado';

const PADRAO = {
  distribuicao: 'prioridade',
  setores: ['Comercial', 'Mídia', 'Tráfego', 'Administrativo'],
  instagram: '', kit: null, reagendar_automatico: false, convite_email: true, google_lembrete_min: 30,
  passos: {
    confirmacao: { ativo: true, texto: 'Perfeito, {{primeiro_nome}}!\n\nSua entrevista com a Start Digital está confirmada.\n\n📅 {{data_entrevista}}\n🕒 {{horario_entrevista}}\n📍 {{local_entrevista}}\n💼 Vaga: {{nome_vaga}}' },
    cultura: { ativo: true, texto: 'Antes da nossa entrevista, quero que você conheça um pouco mais sobre a Start, nossa cultura e nosso time. 💜' },
    instagram: { ativo: true, texto: 'Conheça um pouco dos nossos bastidores, nossa equipe e nossa cultura através do Instagram Sangue Roxo:\n\n{{link_instagram_sangue_roxo}}' },
    kit: { ativo: true, texto: 'Também estou enviando nosso material institucional para que você conheça melhor a empresa e nosso trabalho.' },
    orientacao: { ativo: true, texto: '*Uma informação importante:*\n\nReservamos esse horário exclusivamente para sua entrevista.\n\nPedimos pontualidade e comprometimento com o horário escolhido, pois não realizamos reagendamentos em nosso processo seletivo.\n\nEm caso de imprevisto, pedimos que nos avise com antecedência.\n\nAté breve! 💜' }
  },
  reagendamento: 'Entendo, {{primeiro_nome}}. Nosso processo seletivo não prevê reagendamento automático de entrevistas. Vou encaminhar sua situação ao responsável pelo recrutamento.',
  lembretes: {
    vespera: { ativo: true, hora: '17:00', texto: 'Olá, {{primeiro_nome}}!\n\nPassando para lembrar que sua entrevista com a Start está confirmada para amanhã, às {{horario}}.\n\nContamos com sua presença! 💜' },
    dia: { ativo: true, hora: '08:00', texto: 'Bom dia, {{primeiro_nome}}!\n\nSua entrevista com a Start acontece hoje, às {{horario}}.\n\nAté breve!' }
  }
};
const PASSOS = ['confirmacao', 'cultura', 'instagram', 'kit', 'orientacao'];
const PASSO_NOME = { confirmacao: 'Confirmação da entrevista', cultura: 'Apresentação da Start', instagram: 'Instagram Sangue Roxo', kit: 'Mídia Kit', orientacao: 'Orientações e pontualidade' };

function agora() { return new Date().toISOString(); }
function limpa(v, max) { return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max || 200); }
function eUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
function horaValida(h) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || '')); }
function ymdSP(iso) { return base.partesSP(new Date(iso)).ymd; }
function horaCurta(iso) { const hm = base.partesSP(new Date(iso)).hm; return hm.slice(0, 2) + 'h' + hm.slice(3); }
function dataBr(ymd) { return ymd.slice(8, 10) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4); }
function nota10(n) { return n === null || n === undefined || n === '' ? NAO : Number(n).toFixed(1).replace('.', ',') + '/10'; }
function relogio(hm) { const h = Number(String(hm).slice(0, 2)) % 12; return String.fromCodePoint(0x1F550 + (h === 0 ? 11 : h - 1)); }
function proximoDiaUtil(ymd) { let d = ymd; for (let i = 0; i < 10; i++) { d = base.maisDia(d, 1); const s = new Date(d + 'T12:00:00Z').getUTCDay(); if (s >= 1 && s <= 5) return d; } return d; }

/* ---------------- a configuração da jornada ---------------- */
function normaliza(v) {
  v = v && typeof v === 'object' ? v : {};
  const j = JSON.parse(JSON.stringify(PADRAO));
  if (v.distribuicao === 'rodizio') j.distribuicao = 'rodizio';
  if (Array.isArray(v.setores)) { const s = Array.from(new Set(v.setores.map(function (x) { return limpa(x, 40); }).filter(Boolean))).slice(0, 30); if (s.length) j.setores = s; }
  if (typeof v.instagram === 'string') j.instagram = /^https?:\/\/[^\s]{4,300}$/.test(v.instagram.trim()) ? v.instagram.trim() : '';
  if (v.kit && typeof v.kit === 'object' && /^midia-kit\/[a-z0-9-]+\.pdf$/.test(String(v.kit.caminho || ''))) j.kit = { caminho: v.kit.caminho, nome: limpa(v.kit.nome, 120) || 'midia-kit.pdf', tamanho: Number(v.kit.tamanho) || 0, enviado_em: v.kit.enviado_em || null, por: limpa(v.kit.por, 80) };
  j.reagendar_automatico = v.reagendar_automatico === true;
  if (v.convite_email === false) j.convite_email = false;
  const lm = Math.round(Number(v.google_lembrete_min)); if (lm >= 0 && lm <= 1440) j.google_lembrete_min = lm;
  PASSOS.forEach(function (k) {
    const p = v.passos && v.passos[k];
    if (!p || typeof p !== 'object') return;
    if (p.ativo === false) j.passos[k].ativo = false;
    if (typeof p.texto === 'string' && p.texto.trim()) j.passos[k].texto = limpa(p.texto, 1500);
  });
  if (typeof v.reagendamento === 'string' && v.reagendamento.trim()) j.reagendamento = limpa(v.reagendamento, 800);
  ['vespera', 'dia'].forEach(function (k) {
    const l = v.lembretes && v.lembretes[k];
    if (!l || typeof l !== 'object') return;
    if (l.ativo === false) j.lembretes[k].ativo = false;
    if (horaValida(l.hora)) j.lembretes[k].hora = l.hora;
    if (typeof l.texto === 'string' && l.texto.trim()) j.lembretes[k].texto = limpa(l.texto, 800);
  });
  return j;
}
async function jornada() {
  let v = null;
  try { const l = await db.selectOne('settings', { key: 'eq.vagas_jornada', select: 'value' }); v = l && l.value; } catch (e) { /* sem a linha: vale o padrão */ }
  return normaliza(v);
}
async function salvaJornada(body) {
  const atual = await jornada(), b = body && typeof body === 'object' ? body : {};
  const nova = normaliza(Object.assign({}, atual, b, { kit: atual.kit }));            // o arquivo só muda pelas portas do Mídia Kit
  if (typeof b.instagram === 'string' && b.instagram.trim() && !nova.instagram) return { erro: 'O endereço do Instagram precisa começar com http:// ou https://.' };
  await db.upsert('settings', { key: 'vagas_jornada', value: nova }, 'key');
  return { ok: true, jornada: paraTelaJornada(nova) };
}
function kitUrl(j) { return j.kit ? db.urlPublica('vagas', j.kit.caminho) : ''; }
function paraTelaJornada(j) { return Object.assign({}, j, { kit: j.kit ? Object.assign({}, j.kit, { url: kitUrl(j) }) : null, passos_nome: PASSO_NOME }); }

/* ---------------- o Mídia Kit (PDF) ---------------- */
function supa() { return { url: String(process.env.SUPABASE_URL || '').replace(/\/+$/, ''), chave: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '' }; }
function caminhoNovo() { return 'midia-kit/' + Date.now().toString(36) + '-' + crypto.randomBytes(6).toString('hex') + '.pdf'; }
async function guardaKit(caminho, nome, tamanho, autor) {
  const j = await jornada();
  j.kit = { caminho: caminho, nome: limpa(nome, 120).replace(/[\\/]/g, '-') || 'midia-kit.pdf', tamanho: Number(tamanho) || 0, enviado_em: agora(), por: limpa(autor, 80) };
  await db.upsert('settings', { key: 'vagas_jornada', value: j }, 'key');
  return { ok: true, kit: paraTelaJornada(j).kit };
}
// Arquivo pequeno (até 3 MB): sobe por aqui mesmo.
async function kitEnviar(body, autor) {
  const b = body || {}, m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.arquivo || ''));
  if (!m) return { erro: 'Envie um arquivo PDF.' };
  const bytes = Buffer.from(m[1], 'base64');
  if (bytes.length > 3 * 1024 * 1024) return { erro: 'Arquivo grande demais para este caminho. Atualize a tela e tente de novo.' };
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return { erro: 'Esse arquivo não é um PDF de verdade.' };
  const caminho = caminhoNovo();
  await db.subirArquivo('vagas', caminho, bytes, 'application/pdf');
  return guardaKit(caminho, b.nome, bytes.length, autor);
}
// Arquivo grande: o painel pede um endereço de envio e manda o PDF direto para o depósito de arquivos.
async function kitLink(body) {
  const s = supa(), caminho = caminhoNovo(), tamanho = Number((body || {}).tamanho) || 0;
  if (!/\.pdf$/i.test(String((body || {}).nome || ''))) return { erro: 'Envie um arquivo PDF.' };
  if (tamanho > 50 * 1024 * 1024) return { erro: 'O PDF pode ter até 50 MB.' };
  const r = await fetch(s.url + '/storage/v1/object/upload/sign/vagas/' + caminho, { method: 'POST', headers: { apikey: s.chave, Authorization: 'Bearer ' + s.chave, 'Content-Type': 'application/json' }, body: '{}' });
  const d = await r.json().catch(function () { return {}; });
  if (!r.ok || !d.url) return { erro: 'Não consegui preparar o envio do arquivo. Tente de novo.' };
  return { ok: true, caminho: caminho, enviar_para: s.url + '/storage/v1' + d.url };
}
async function kitConfirma(body, autor) {
  const b = body || {};
  if (!/^midia-kit\/[a-z0-9-]+\.pdf$/.test(String(b.caminho || ''))) return { erro: 'Arquivo não reconhecido.' };
  return guardaKit(b.caminho, b.nome, b.tamanho, autor);
}
async function kitRemover() {
  const j = await jornada(); j.kit = null;
  await db.upsert('settings', { key: 'vagas_jornada', value: j }, 'key');
  return { ok: true };
}

/* ---------------- recrutadores ---------------- */
function disponibilidadeLimpa(d) {
  if (!d || typeof d !== 'object') return null;
  const saida = {}; let tem = false;
  for (let dia = 1; dia <= 5; dia++) {
    const faixas = (Array.isArray(d[dia]) ? d[dia] : []).filter(function (f) { return Array.isArray(f) && horaValida(f[0]) && horaValida(f[1]) && f[0] < f[1]; }).slice(0, 4).map(function (f) { return [f[0], f[1]]; });
    saida[dia] = faixas; if (faixas.length) tem = true;
  }
  return tem ? saida : null;
}
function avisosDe(r) {
  const a = (r && r.avisos) || {};
  return { agenda: ['hoje', 'amanha', 'ambas', 'nao'].indexOf(a.agenda) >= 0 ? a.agenda : 'amanha', hora: horaValida(a.hora) ? a.hora : '08:00', vazia: a.vazia === true, nova: a.nova !== false };
}
function recParaTela(r, conta) {
  return { id: r.id, collaborator_id: r.collaborator_id || null, nome: r.nome, foto: r.foto || '', whatsapp: r.whatsapp || '', email: r.email || '', setor: r.setor || '', vagas: Array.isArray(r.vagas) ? r.vagas : [], todas: !!r.todas,
    disponibilidade: r.disponibilidade || null, duracao_min: r.duracao_min || null, prioridade: Number(r.prioridade) || 1, avisos: avisosDe(r), ativo: r.ativo !== false,
    google: conta ? { conectado: !!conta.renovacao, email: conta.email || '', erro: conta.erro || '', desde: conta.conectado_em } : { conectado: false } };
}
async function todos(soAtivos) {
  const q = { select: '*', order: 'prioridade.asc' };
  if (soAtivos) q.ativo = 'is.true';
  try { return (await db.select('vg_recrutadores', q)).sort(function (a, b) { return (a.prioridade - b.prioridade) || String(a.nome).localeCompare(String(b.nome)); }); }
  catch (e) { return []; }                                                 // tabela ainda não criada: segue como antes (sem recrutadores)
}
async function lista() {
  const recs = await todos(false);
  let contas = [];
  try { contas = recs.length ? await db.select('vg_google_contas', { select: 'recrutador_id,email,erro,conectado_em,renovacao' }) : []; } catch (e) { contas = []; }
  const g = google();
  // para o formulário: os colaboradores já cadastrados (ninguém é digitado duas vezes) e as vagas
  let colabs = [], vagas = [];
  try { colabs = await db.select('collaborators', { active: 'is.true', order: 'name.asc', select: 'id,name,role_title,area,email,phone' }); } catch (e) { colabs = []; }
  try { vagas = await db.select('jobs', { select: 'id,title,active', order: 'title.asc' }); } catch (e) { vagas = []; }
  return { recrutadores: recs.map(function (r) { return recParaTela(r, contas.filter(function (c) { return c.recrutador_id === r.id; })[0]); }),
    colaboradores: colabs.map(function (c) { return { id: c.id, nome: c.name, cargo: c.role_title || '', setor: c.area || '', email: c.email || '', whatsapp: String(c.phone || '').replace(/\D+/g, '') }; }),
    vagas: vagas.map(function (v) { return { id: v.id, titulo: v.title, ativa: v.active !== false }; }),
    google: { disponivel: !!g, configurado: !!(g && g.configurado()), retorno: g ? g.retorno() : '' }, jornada: paraTelaJornada(await jornada()) };
}
async function salva(body) {
  const b = body || {}, id = eUuid(b.id) ? b.id : null;
  const atual = id ? await db.selectOne('vg_recrutadores', { id: 'eq.' + id, select: '*' }) : null;
  if (id && !atual) return { erro: 'Recrutador não encontrado.', status: 404 };
  const campos = { updated_at: agora() };
  // aproveita o colaborador já cadastrado: nome, e-mail, WhatsApp e foto vêm de lá quando ficarem em branco
  let colab = null;
  if (b.collaborator_id !== undefined) {
    campos.collaborator_id = eUuid(b.collaborator_id) ? b.collaborator_id : null;
    if (campos.collaborator_id) {
      colab = await db.selectOne('collaborators', { id: 'eq.' + campos.collaborator_id, select: '*' });
      if (!colab) return { erro: 'Colaborador não encontrado.' };
      const outro = (await todos(false)).filter(function (r) { return r.collaborator_id === colab.id && r.id !== id; })[0];
      if (outro) return { erro: colab.name + ' já está cadastrado(a) como recrutador(a).', status: 409 };
    }
  }
  const de = function (k, max) { return b[k] !== undefined ? limpa(b[k], max) : undefined; };
  let nome = de('nome', 120), email = de('email', 160), zap = b.whatsapp !== undefined ? String(b.whatsapp || '').replace(/\D+/g, '').slice(0, 15) : undefined, foto = b.foto !== undefined ? String(b.foto || '').trim().slice(0, 60000) : undefined;   // a foto chega pequena (128 px) da tela
  if (colab) { nome = nome || colab.name; email = email || colab.email || ''; zap = zap || String(colab.phone || colab.whatsapp || '').replace(/\D+/g, ''); foto = foto || colab.photo_url || colab.foto || ''; }
  if (nome !== undefined) { if (!nome) return { erro: 'Escreva o nome do responsável.' }; campos.nome = nome; }
  if (!atual && !campos.nome) return { erro: 'Escreva o nome do responsável.' };
  if (email !== undefined) { if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'E-mail inválido.' }; campos.email = email || null; }
  if (zap !== undefined) { if (zap && zap.length < 10) return { erro: 'WhatsApp inválido. Informe com DDD.' }; campos.whatsapp = zap || null; }
  if (foto !== undefined) { if (foto && !/^(https?:\/\/[^\s"'<>]{4,600}|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)$/.test(foto)) return { erro: 'Foto inválida.' }; campos.foto = foto || null; }
  if (b.setor !== undefined) campos.setor = limpa(b.setor, 40) || null;
  if (b.vagas !== undefined) campos.vagas = Array.from(new Set((Array.isArray(b.vagas) ? b.vagas : []).filter(eUuid))).slice(0, 200);
  if (b.todas !== undefined) campos.todas = b.todas === true;
  if (b.disponibilidade !== undefined) campos.disponibilidade = disponibilidadeLimpa(b.disponibilidade);
  if (b.duracao_min !== undefined) { const d = Math.round(Number(b.duracao_min)); campos.duracao_min = [15, 30, 45, 60].indexOf(d) >= 0 ? d : null; }
  if (b.prioridade !== undefined) { const p = Math.round(Number(b.prioridade)); campos.prioridade = p >= 1 && p <= 99 ? p : 1; }
  if (b.avisos !== undefined) campos.avisos = avisosDe({ avisos: b.avisos });
  if (b.ativo !== undefined) campos.ativo = b.ativo !== false;
  const linha = atual ? await db.update('vg_recrutadores', campos, { id: 'eq.' + atual.id }) : await db.insert('vg_recrutadores', Object.assign({ created_at: agora() }, campos));
  return { ok: true, recrutador: recParaTela(linha, null) };
}
// Quem entrevista esta vaga, na ordem em que a agenda é consultada.
async function daVaga(jobId, j) {
  const ativos = await todos(true);
  let recs = jobId ? ativos.filter(function (r) { return (r.vagas || []).indexOf(jobId) >= 0; }) : [];
  if (!recs.length) recs = ativos.filter(function (r) { return r.todas; });
  if (recs.length > 1 && (j || await jornada()).distribuicao === 'rodizio') {
    // rodízio: primeiro quem tem MENOS entrevistas marcadas daqui para a frente
    const fut = await db.select('vg_entrevistas', { status: 'eq.agendada', inicio: 'gte.' + agora(), select: 'recrutador_id' });
    const conta = {}; fut.forEach(function (e) { if (e.recrutador_id) conta[e.recrutador_id] = (conta[e.recrutador_id] || 0) + 1; });
    recs = recs.slice().sort(function (a, b) { return ((conta[a.id] || 0) - (conta[b.id] || 0)) || (a.prioridade - b.prioridade); });
  }
  return recs;
}
function cfgDe(rec, cfg) {
  const c = Object.assign({}, cfg);
  if (rec && rec.disponibilidade && Object.keys(rec.disponibilidade).some(function (k) { return (rec.disponibilidade[k] || []).length; })) c.disponibilidade = rec.disponibilidade;
  if (rec && rec.duracao_min) c.duracao = Number(rec.duracao_min);
  return c;
}
// Os horários livres de UMA pessoa: expediente dela, entrevistas dela (e as sem dono) e o Google Calendar dela.
async function livresDo(rec, cfg, opts) {
  opts = opts || {};
  const c = cfgDe(rec, cfg), g = google();
  let ocupados = [];
  if (g) {
    const de = opts.agora || Date.now();
    const r = await g.ocupados(rec, de, de + 62 * 86400000);
    if (r.erro) return { erro: r.erro, cfg: c, livres: [] };
    ocupados = r.lista || [];
  }
  return { cfg: c, livres: await base.horariosLivres(c, Object.assign({}, opts, { ocupados: ocupados, de: function (e) { return !e.recrutador_id || e.recrutador_id === rec.id; } })) };
}
// De quem é a agenda desta vaga e quais horários ela tem. Sem recrutador cadastrado, vale a agenda geral (como sempre foi).
async function agendaPara(jobId, cfg, opts) {
  opts = opts || {};
  let recs = await daVaga(jobId);
  if (opts.recrutador_id) recs = (await todos(true)).filter(function (r) { return r.id === opts.recrutador_id; });
  if (!recs.length) return opts.recrutador_id ? { rec: null, cfg: cfg, livres: [], sumiu: true } : { rec: null, cfg: cfg, livres: await base.horariosLivres(cfg, opts) };
  let falha = '';
  for (const rec of recs) {
    const r = await livresDo(rec, cfg, opts);
    if (r.erro) { falha = r.erro; await base.registraLog('google_falhou', { id: opts.sessao_id || null }, { recrutador: rec.nome, erro: String(r.erro).slice(0, 200) }); continue; }
    if (r.livres.length) return { rec: rec, cfg: r.cfg, livres: r.livres };
  }
  return { rec: recs[0], cfg: cfgDe(recs[0], cfg), livres: [], falha: falha };
}

/* ---------------- o resumo do candidato (para o recrutador) ---------------- */
function simNao(v) { v = String(v || '').toLowerCase(); return v === 'sim' ? 'Sim' : (v === 'nao' || v === 'não' ? 'Não' : NAO); }
// ficha = o que a IA extraiu do currículo e das respostas. Nada é inventado: o que não veio vira "Não informado".
function resumoDe(sessao, candidato, avaliacao, ficha) {
  const ctx = (sessao && sessao.contexto) || {}, f = ficha && typeof ficha === 'object' ? ficha : {};
  const t = function (v, max) { const x = limpa(v, max || 160); return !x || /^n[aã]o (informad|mencionad|disse|consta)/i.test(x) ? NAO : x; };
  return {
    nome: (candidato && candidato.name) || '', vaga: ctx.vaga_titulo || (candidato && candidato.role_applied) || '',
    cidade: t(f.cidade || (candidato && (candidato.city || candidato.cidade)), 80), empregado: simNao(f.empregado),
    pretensao: t(f.pretensao_salarial, 80), experiencia: t(f.tempo_experiencia, 120),
    experiencias: (Array.isArray(f.principais_experiencias) ? f.principais_experiencias : []).map(function (x) { return limpa(x, 160); }).filter(Boolean).slice(0, 4),
    disponibilidade: t(f.disponibilidade_inicio, 80), nota: sessao && sessao.score != null ? Number(sessao.score) : null,
    pontos: ((avaliacao && avaliacao.pontos_aprofundar) || []).map(function (x) { return limpa(x, 160); }).filter(Boolean).slice(0, 4), em: agora()
  };
}
function resumoVazio(candidato, nota) {
  return { nome: (candidato && candidato.name) || '', vaga: (candidato && candidato.role_applied) || '', cidade: NAO, empregado: NAO, pretensao: NAO, experiencia: NAO, experiencias: [], disponibilidade: NAO, nota: nota == null ? null : Number(nota), pontos: [] };
}

/* ---------------- WhatsApp ---------------- */
async function instancia() { return aurea.instancia(await aurea.config()); }
async function zap(para, texto) {
  const r = await send.sendWhatsApp({ to: para, text: texto, instance: await instancia() });
  return r && r.status === 'enviado' ? { ok: true } : { ok: false, erro: (r && r.error) || 'não enviado' };
}
// Um PDF pelo WhatsApp (a Evolution baixa o arquivo pelo endereço e entrega como documento).
async function mandaDocumento(para, url, nome) {
  const evo = await send.carregaEvo(), inst = await instancia() || process.env.EVOLUTION_INSTANCE, numero = u.normalizePhone(para);
  if (!evo.base || !evo.key || !inst) return { ok: false, erro: 'Servidor do WhatsApp não configurado' };
  if (!numero || !url) return { ok: false, erro: 'Sem telefone ou sem arquivo' };
  const cab = { apikey: evo.key, 'Content-Type': 'application/json' }, onde = evo.base + '/message/sendMedia/' + encodeURIComponent(inst);
  const arq = { mediatype: 'document', mimetype: 'application/pdf', media: url, fileName: nome || 'midia-kit.pdf', caption: '' };
  try {
    let r = await fetch(onde, { method: 'POST', headers: cab, body: JSON.stringify(Object.assign({ number: numero }, arq)), signal: AbortSignal.timeout(25000) });
    // servidor na versão antiga: o arquivo vai dentro de "mediaMessage"
    if (r.status === 400) r = await fetch(onde, { method: 'POST', headers: cab, body: JSON.stringify({ number: numero, mediaMessage: arq }), signal: AbortSignal.timeout(25000) });
    if (!r.ok) return { ok: false, erro: 'WhatsApp recusou o arquivo (' + r.status + ')' };
    return { ok: true };
  } catch (e) { return { ok: false, erro: String(e.message).slice(0, 160) }; }
}

/* ---------------- nada sai duas vezes ---------------- */
async function umaVez(chave, tipo, extra, envia) {
  let ficha = null;
  try { ficha = await db.insert('vg_envios', Object.assign({ chave: chave, tipo: tipo, status: 'enviando', tentativas: 1, criado_em: agora(), atualizado_em: agora() }, extra || {})); }
  catch (e) {
    const ja = await db.selectOne('vg_envios', { chave: 'eq.' + chave, select: '*' });
    if (!ja) return { status: 'falhou', erro: String(e.message).slice(0, 160) };
    if (ja.status === 'enviado' || ja.status === 'pulado') return { status: ja.status, repetido: true };
    // falhou (ou ficou "enviando" porque o servidor caiu no meio): tenta de novo com calma, no máximo 3 vezes
    const parado = Date.now() - new Date(ja.atualizado_em).getTime();
    if ((Number(ja.tentativas) || 1) >= 3 || parado < (ja.status === 'enviando' ? 4 : 2) * 60000) return { status: 'falhou', repetido: true };
    ficha = await db.update('vg_envios', { status: 'enviando', tentativas: (Number(ja.tentativas) || 1) + 1, atualizado_em: agora() }, { id: 'eq.' + ja.id, tentativas: 'eq.' + ja.tentativas, status: 'eq.' + ja.status });
    if (!ficha) return { status: 'falhou', repetido: true };                // outra chamada pegou primeiro
  }
  let r;
  try { r = await envia(); } catch (e) { r = { ok: false, erro: String(e.message).slice(0, 200) }; }
  const deu = !!(r && r.ok);
  await db.update('vg_envios', { status: deu ? 'enviado' : 'falhou', erro: deu ? null : String((r && r.erro) || 'não enviado').slice(0, 200), atualizado_em: agora() }, { id: 'eq.' + ficha.id });
  return { status: deu ? 'enviado' : 'falhou', erro: deu ? null : (r && r.erro) };
}
// A marca de que a jornada desta entrevista foi iniciada por esta versão do sistema.
async function marcaJornada(entrevistaId) {
  try { await db.insert('vg_envios', { chave: 'jor:' + entrevistaId + ':inicio', tipo: 'jornada', status: 'pulado', tentativas: 1, entrevista_id: entrevistaId, criado_em: agora(), atualizado_em: agora() }); }
  catch (e) { /* já estava marcada */ }
}
async function jornadaComecou(entrevistaId) {
  try { return !!(await db.selectOne('vg_envios', { chave: 'eq.jor:' + entrevistaId + ':inicio', select: 'id' })); } catch (e) { return false; }
}
// O que este candidato já recebeu em entrevistas anteriores da MESMA conversa (para não repetir material ao remarcar).
async function materiaisJaEnviados(sessaoId, entrevistaId) {
  const saida = {};
  try {
    const outras = (await db.select('vg_entrevistas', { session_id: 'eq.' + sessaoId, select: 'id' })).map(function (e) { return e.id; }).filter(function (id) { return id !== entrevistaId; });
    if (!outras.length) return saida;
    (await db.select('vg_envios', { tipo: 'eq.jornada', status: 'eq.enviado', entrevista_id: 'in.(' + outras.join(',') + ')', select: 'chave' })).forEach(function (f) { saida[String(f.chave).split(':').pop()] = true; });
  } catch (e) { /* na dúvida, segue o roteiro normal */ }
  return saida;
}
async function jaSaiu(chave) {
  try { const f = await db.selectOne('vg_envios', { chave: 'eq.' + chave, select: 'status,tentativas' }); return !!f && (f.status === 'enviado' || f.status === 'pulado' || (Number(f.tentativas) || 1) >= 3); }
  catch (e) { return false; }
}

/* ---------------- os textos ---------------- */
// Troca {{variavel}} pelo valor. Linha cuja variável ficou vazia some (não sobra "📍" solto).
function preenche(modelo, vars) {
  return String(modelo || '').split('\n').map(function (ln) {
    let vazia = false;
    const t = ln.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, function (_, k) { const v = vars[k] == null ? '' : String(vars[k]); if (!v) vazia = true; return v; });
    return vazia ? null : t;
  }).filter(function (x) { return x !== null; }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function variaveis(entrevista, candidato, sessao, cfg, j) {
  const p = base.partesSP(new Date(entrevista.inicio)), ctx = (sessao && sessao.contexto) || {};
  return { primeiro_nome: u.firstName(candidato.name) || '', data_entrevista: DIAS[p.dia] + ', ' + dataBr(p.ymd), horario_entrevista: horaCurta(entrevista.inicio), horario: horaCurta(entrevista.inicio),
    local_entrevista: String((cfg && cfg.local) || '').replace(/[.\s]+$/, ''), nome_vaga: ctx.vaga_titulo || candidato.role_applied || '', link_instagram_sangue_roxo: j.instagram || '' };
}
// Os passos que vão de fato para este candidato: só os ligados e os que têm o material cadastrado.
function passosDaJornada(j, entrevista, candidato, sessao, cfg) {
  const vars = variaveis(entrevista, candidato, sessao, cfg, j);
  return PASSOS.filter(function (k) {
    if (!j.passos[k].ativo) return false;
    if (k === 'instagram' && !j.instagram) return false;
    if (k === 'kit' && !j.kit) return false;
    return true;
  }).map(function (k) { return { chave: k, texto: preenche(j.passos[k].texto, vars), arquivo: k === 'kit' ? { url: kitUrl(j), nome: j.kit.nome } : null }; }).filter(function (p) { return p.texto; });
}
function blocoDoCandidato(e, nome) {
  const r = e.resumo || resumoVazio({ name: nome }, e.nota), hm = base.partesSP(new Date(e.inicio)).hm;
  return relogio(hm) + ' *' + horaCurta(e.inicio) + ' — ' + (r.nome || nome || 'Candidato') + '*\n\n' +
    'Cargo: ' + (r.vaga || NAO) + '\nEmpregado atualmente: ' + r.empregado + '\nPretensão salarial: ' + r.pretensao + '\nExperiência: ' + r.experiencia + '\nPré-qualificação: ' + nota10(r.nota) +
    (r.pontos && r.pontos.length ? '\n\nPontos para analisar:\n' + r.pontos.map(function (x) { return x.replace(/[.\s]+$/, ''); }).join('; ') + '.' : '');
}
function mensagemAgenda(rec, alvo, evs, quando, hojeYmd) {
  const ehAmanha = alvo === base.maisDia(hojeYmd, 1), dow = new Date(alvo + 'T12:00:00Z').getUTCDay();
  const dia = quando === 'hoje' ? 'de hoje' : (ehAmanha ? 'de amanhã' : 'de ' + DIAS[dow]);
  const topo = 'Bom dia, ' + (u.firstName(rec.nome) || rec.nome) + '! ' + SOL + '\n\n';
  if (!evs.length) return topo + 'Você não tem entrevistas marcadas para ' + (quando === 'hoje' ? 'hoje' : (ehAmanha ? 'amanhã' : DIAS[dow])) + ' (' + dataBr(alvo) + ').';
  return topo + 'Segue sua agenda de entrevistas ' + dia + '.\n\n📅 ' + dataBr(alvo) + (rec.setor ? '\n🏢 Setor: ' + rec.setor : '') + '\n👥 Total: ' + evs.length + (evs.length === 1 ? ' entrevista' : ' entrevistas') +
    '\n\n' + RISCO + '\n\n' + evs.map(function (e) { return blocoDoCandidato(e, e._nome); }).join('\n\n' + RISCO + '\n\n') +
    '\n\nAcesse sua agenda completa:\n\n' + u.appUrl() + '/admin#vgagenda\n\nBom trabalho! 💜';
}
function mensagemNova(e, nome) {
  const r = e.resumo || resumoVazio({ name: nome }, e.nota), p = base.partesSP(new Date(e.inicio));
  return '📅 *Nova entrevista agendada*\n\nCandidato: ' + (r.nome || nome) + '\nVaga: ' + (r.vaga || NAO) + '\nData: ' + p.ymd.slice(8, 10) + '/' + p.ymd.slice(5, 7) + '\nHorário: ' + horaCurta(e.inicio) + '\nPré-qualificação: ' + nota10(r.nota) +
    '\n\nA entrevista já está disponível na sua agenda.';
}

/* ---------------- quando uma entrevista nasce ou muda ---------------- */
async function recrutadorDe(e) { if (!e.recrutador_id) return null; try { return await db.selectOne('vg_recrutadores', { id: 'eq.' + e.recrutador_id, select: '*' }); } catch (x) { return null; } }
// A entrevista JÁ está gravada na agenda interna. Daqui saem: o evento no Google do recrutador, o convite ao candidato e o aviso ao recrutador.
async function aposAgendar(entrevista, candidato) {
  const rec = await recrutadorDe(entrevista), j = await jornada(), saida = {};
  const g = google();
  if (g && rec) { try { saida.google = await g.criaEvento(rec, entrevista, candidato, j); } catch (e) { saida.google = { erro: e.message }; } }
  if (g && j.convite_email && candidato.email) {
    try { saida.convite = await umaVez('convite:' + entrevista.id + ':' + new Date(entrevista.inicio).getTime(), 'convite', { entrevista_id: entrevista.id }, function () { return g.conviteAoCandidato(entrevista, candidato, rec); }); }
    catch (e) { saida.convite = { erro: e.message }; }
  }
  if (rec && rec.whatsapp && avisosDe(rec).nova) {
    saida.aviso = await umaVez('nova:' + entrevista.id, 'nova', { entrevista_id: entrevista.id, recrutador_id: rec.id }, function () { return zap(rec.whatsapp, mensagemNova(entrevista, candidato.name)); });
  }
  return saida;
}
// Cancelou, mudou de horário ou deixou de estar agendada: o Google do recrutador acompanha.
async function aposMudar(antes, depois) {
  const g = google();
  if (!g || !antes) return {};
  try {
    const rec = await recrutadorDe(antes);
    if (!rec) return {};
    if (depois.status !== 'agendada') return await g.cancelaEvento(rec, depois);
    if (depois.inicio !== antes.inicio || depois.recrutador_id !== antes.recrutador_id) {
      if (depois.recrutador_id !== antes.recrutador_id) { await g.cancelaEvento(rec, antes); const novo = await recrutadorDe(depois); const c = await db.selectOne('candidates', { id: 'eq.' + depois.candidate_id, select: '*' }); return novo && c ? await g.criaEvento(novo, depois, c, await jornada()) : {}; }
      return await g.atualizaEvento(rec, depois);
    }
  } catch (e) { return { erro: e.message }; }
  return {};
}
// Agendar, alterar ou cancelar pelo painel (a regra de conflito mora na agenda; aqui entram o recrutador, o resumo e o Google).
async function salvaEntrevista(body, autor, quem) {
  const b = Object.assign({}, body || {}), id = limpa(b.id, 60);
  const antes = id ? await db.selectOne('vg_entrevistas', { id: 'eq.' + id, select: '*' }).catch(function () { return null; }) : null;
  if (quem && quem.papel !== 'dono' && quem.papel !== 'rh') {
    const meu = await recrutadorDoUsuario(quem, await todos(false));
    if (meu) {
      if (antes && antes.recrutador_id !== meu.id) return { erro: 'Esta entrevista é de outro responsável.', status: 403 };
      if (b.recrutador_id !== undefined && b.recrutador_id !== meu.id) return { erro: 'Você só agenda na sua própria agenda.', status: 403 };
      if (!antes) b.recrutador_id = meu.id;
    }
  }
  if (!antes && b.recrutador_id === undefined && b.candidate_id) {
    // entrevista nova sem recrutador escolhido: vai para quem cuida daquela vaga
    const c = await db.selectOne('candidates', { id: 'eq.' + limpa(b.candidate_id, 60), select: 'job_id' });
    const recs = c ? await daVaga(c.job_id) : [];
    if (recs.length) b.recrutador_id = recs[0].id;
  }
  const r = await base.salvaEntrevista(b, autor);
  if (r.erro) return r;
  const depois = await db.selectOne('vg_entrevistas', { id: 'eq.' + r.id, select: '*' });
  if (!antes) {
    const c = await db.selectOne('candidates', { id: 'eq.' + depois.candidate_id, select: '*' });
    if (!depois.resumo && depois.session_id) {
      const s = await db.selectOne('prequal_sessions', { id: 'eq.' + depois.session_id, select: 'resumo' }).catch(function () { return null; });
      if (s && s.resumo) { await db.update('vg_entrevistas', { resumo: s.resumo }, { id: 'eq.' + depois.id }); depois.resumo = s.resumo; }
    }
    if (c) await aposAgendar(depois, c);
  } else await aposMudar(antes, depois);
  return { id: r.id };
}

/* ---------------- a agenda na tela ---------------- */
// Quem está olhando é um recrutador? (pelo colaborador ligado ao usuário ou pelo e-mail)
async function recrutadorDoUsuario(quem, recs) {
  if (!quem || (!quem.uid && !quem.email)) return null;
  let colab = null;
  if (quem.uid) { try { const pu = await db.selectOne('panel_users', { id: 'eq.' + quem.uid, select: 'collaborator_id' }); colab = pu && pu.collaborator_id; } catch (e) { colab = null; } }
  const mail = String(quem.email || '').trim().toLowerCase();
  return recs.filter(function (r) { return (colab && r.collaborator_id === colab) || (mail && String(r.email || '').toLowerCase() === mail); })[0] || null;
}
// Quem não é Dono nem RH e é recrutador enxerga SÓ as próprias entrevistas.
function restrito(quem, meu) { return !!(meu && quem && quem.papel !== 'dono' && quem.papel !== 'rh'); }
async function agendaTela(params, quem) {
  params = Object.assign({}, params || {});
  const recs = await todos(false), nomes = {};
  recs.forEach(function (r) { nomes[r.id] = r; });
  const meu = await recrutadorDoUsuario(quem, recs), soMeu = restrito(quem, meu);
  // só os horários livres de UMA pessoa (o seletor de "Agendar entrevista")
  if (params.livres_de !== undefined) {
    const rec = eUuid(params.livres_de) ? nomes[params.livres_de] : null, cfg = await base.config();
    if (soMeu && (!rec || rec.id !== meu.id)) return { erro: 'Você só agenda na sua própria agenda.', status: 403 };
    if (!rec) return { livres: await base.horariosLivres(cfg), duracao: cfg.duracao };
    const r = await livresDo(rec, cfg, {});
    return { livres: r.livres, duracao: r.cfg.duracao, falha: r.erro ? 'Não consegui consultar o Google Calendar de ' + rec.nome + '. Por segurança, nenhum horário foi oferecido.' : '' };
  }
  const hoje = base.partesSP(new Date()), amanha = base.maisDia(hoje.ymd, 1), seg = base.maisDia(hoje.ymd, -((hoje.dia + 6) % 7)), dom = base.maisDia(seg, 6), mes = hoje.ymd.slice(0, 7);
  // sem pedido de período, traz desde o começo do mês (os números do mês ficam inteiros)
  if (!params.de) { const sete = base.maisDia(hoje.ymd, -7), ini = mes + '-01'; params.de = ini < sete ? ini : sete; }
  const d = await base.agenda(params);
  if (soMeu) d.eventos = d.eventos.filter(function (e) { return e.recrutador_id === meu.id; });
  const ind = { hoje: 0, amanha: 0, semana: 0, realizadas: 0, nao_compareceram: 0, canceladas: 0 };
  d.eventos.forEach(function (e) {
    const r = e.recrutador_id ? nomes[e.recrutador_id] : null, dia = ymdSP(e.inicio);
    e.recrutador = r ? r.nome : ''; e.setor = r ? (r.setor || '') : '';
    if (e.status === 'agendada') { if (dia === hoje.ymd) ind.hoje++; if (dia === amanha) ind.amanha++; if (dia >= seg && dia <= dom) ind.semana++; }
    if (dia.slice(0, 7) === mes) { if (e.status === 'realizada') ind.realizadas++; if (e.status === 'nao_compareceu') ind.nao_compareceram++; if (e.status === 'cancelada') ind.canceladas++; }
  });
  d.indicadores = ind;
  d.recrutadores = recs.filter(function (r) { return !soMeu || r.id === meu.id; }).map(function (r) { return { id: r.id, nome: r.nome, setor: r.setor || '', ativo: r.ativo !== false }; });
  d.setores = Array.from(new Set(d.recrutadores.map(function (r) { return r.setor; }).filter(Boolean))).sort();
  d.meu = meu ? meu.id : null; d.so_meu = soMeu; d.hoje = hoje.ymd;
  return d;
}

/* ---------------- o tique: o que o agendador chama ---------------- */
let ULTIMO = 0;
function maisHoras(hm, n) { const h = Math.min(23, Number(hm.slice(0, 2)) + n); return String(h).padStart(2, '0') + ':' + (h === 23 && Number(hm.slice(0, 2)) + n > 23 ? '59' : hm.slice(3)); }
// o: { agora (só em teste), forca }.  Devolve um resumo do que fez.
async function tique(o) {
  o = o || {};
  const saida = { rodou: false, agendas: 0, lembretes: 0, jornadas: 0 };
  if (!o.forca && !o.agora) {
    if (Date.now() - ULTIMO < 120000) return saida;
    ULTIMO = Date.now();
    try {
      const m = await db.selectOne('settings', { key: 'eq.vagas_tique', select: 'value' });
      if (m && m.value && Date.now() - new Date(m.value.em).getTime() < 120000) return saida;
      await db.upsert('settings', { key: 'vagas_tique', value: { em: agora() } }, 'key');
    } catch (e) { /* sem a marca: roda assim mesmo — cada envio já é protegido contra repetição */ }
  }
  saida.rodou = true;
  const agoraMs = o.agora ? new Date(o.agora).getTime() : Date.now(), p = base.partesSP(new Date(agoraMs)), j = await jornada();
  let evs = [];
  try { evs = (await db.select('vg_entrevistas', { status: 'eq.agendada', inicio: 'gte.' + new Date(agoraMs - 3600000).toISOString(), select: '*', order: 'inicio.asc', limit: 500 })); } catch (e) { return saida; }
  const ids = Array.from(new Set(evs.map(function (e) { return e.candidate_id; })));
  const cands = ids.length ? await db.select('candidates', { id: 'in.(' + ids.join(',') + ')', select: 'id,name,phone,email,role_applied' }) : [], cPor = {};
  cands.forEach(function (c) { cPor[c.id] = c; });

  // 1) A AGENDA DE CADA RECRUTADOR pelo WhatsApp (só em dia útil; "amanhã" na sexta é a segunda-feira)
  if (p.dia >= 1 && p.dia <= 5) {
    for (const rec of await todos(true)) {
      const av = avisosDe(rec);
      if (!rec.whatsapp || av.agenda === 'nao' || p.hm < av.hora || p.hm >= maisHoras(av.hora, 4)) continue;
      for (const quando of (av.agenda === 'ambas' ? ['hoje', 'amanha'] : [av.agenda])) {
        const alvo = quando === 'hoje' ? p.ymd : proximoDiaUtil(p.ymd);
        const dele = evs.filter(function (e) { return e.recrutador_id === rec.id && ymdSP(e.inicio) === alvo && new Date(e.inicio).getTime() > agoraMs; }).map(function (e) { return Object.assign({}, e, { _nome: (cPor[e.candidate_id] || {}).name || '' }); });
        if (!dele.length && !av.vazia) continue;
        const r = await umaVez('agenda:' + rec.id + ':' + p.ymd + ':' + quando, 'agenda', { recrutador_id: rec.id }, function () { return zap(rec.whatsapp, mensagemAgenda(rec, alvo, dele, quando, p.ymd)); });
        if (r.status === 'enviado' && !r.repetido) saida.agendas++;
      }
    }
  }
  // 2) LEMBRETES AO CANDIDATO: na véspera e no dia. Só de entrevista que continua agendada e ainda não aconteceu.
  const cfg = await base.config();
  for (const e of evs) {
    const c = cPor[e.candidate_id], ini = new Date(e.inicio).getTime(), dia = ymdSP(e.inicio), criadaHa = agoraMs - new Date(e.created_at || 0).getTime();
    if (!c || !c.phone || ini <= agoraMs) continue;
    for (const k of ['vespera', 'dia']) {
      const l = j.lembretes[k];
      if (!l.ativo || p.hm < l.hora) continue;
      if (k === 'vespera' && (dia !== base.maisDia(p.ymd, 1) || p.hm >= '21:00')) continue;
      if (k === 'dia' && (dia !== p.ymd || ini - agoraMs < 20 * 60000)) continue;
      if (criadaHa < 3 * 3600000) continue;                                  // acabou de marcar: a confirmação saiu agora há pouco
      const texto = preenche(l.texto, variaveis(e, c, null, cfg, j));
      const r = await umaVez('lembrete:' + e.id + ':' + k, 'lembrete', { entrevista_id: e.id }, function () { return pq().avisaCandidato(e.session_id, c, texto); });
      if (r.status === 'enviado' && !r.repetido) saida.lembretes++;
    }
  }
  // 3) JORNADA que ficou pela metade (o tempo do servidor acabou no meio): continua de onde parou
  for (const e of evs) {
    if (!e.session_id || agoraMs - new Date(e.created_at || 0).getTime() > 36 * 3600000) continue;
    if (!(await jornadaComecou(e.id))) continue;                              // marcada antes desta versão: já foi confirmada do jeito antigo
    try { const r = await pq().continuaJornada(e); if (r && r.enviadas) saida.jornadas += r.enviadas; } catch (x) { /* tenta no próximo tique */ }
  }
  return saida;
}
// O endereço e o segredo que o agendador do banco usa para chamar o tique. Ficam no banco (não em variável de ambiente).
async function agendador() {
  const raiz = u.appUrl(), local = /localhost|127\.0\.0\.1/.test(raiz);
  let v = {};
  try { const r = await db.selectOne('settings', { key: 'eq.vagas_cron', select: 'value' }); if (r && r.value) v = r.value; } catch (e) { return null; }
  if (v.k && (v.url === raiz || !raiz || local)) return v;
  const novo = { k: v.k || crypto.randomBytes(24).toString('hex'), url: raiz && !local ? raiz : (v.url || raiz) };
  try { await db.upsert('settings', { key: 'vagas_cron', value: novo }, 'key'); } catch (e) { /* tenta na próxima */ }
  return novo;
}
async function tiquePorChave(k, quando) {
  const v = await agendador();
  if (!v || !v.k || !u.safeEqual(String(k || ''), v.k)) return { erro: 'Chave inválida.', status: 403 };
  return tique({ agora: quando });
}
// "Enviar a agenda agora" (botão do painel): manda a agenda do dia pedido, sem esperar o horário. Não conta como o envio do dia.
async function enviaAgendaAgora(body) {
  const rec = await db.selectOne('vg_recrutadores', { id: 'eq.' + limpa((body || {}).id, 60), select: '*' });
  if (!rec) return { erro: 'Recrutador não encontrado.', status: 404 };
  if (!rec.whatsapp) return { erro: 'Cadastre o WhatsApp deste recrutador para ele receber a agenda.' };
  const p = base.partesSP(new Date()), quando = (body || {}).quando === 'hoje' ? 'hoje' : 'amanha', alvo = quando === 'hoje' ? p.ymd : proximoDiaUtil(p.ymd);
  const evs = (await db.select('vg_entrevistas', { status: 'eq.agendada', recrutador_id: 'eq.' + rec.id, inicio: 'gte.' + new Date(Date.now() - 86400000).toISOString(), select: '*', order: 'inicio.asc' })).filter(function (e) { return ymdSP(e.inicio) === alvo; });
  const ids = evs.map(function (e) { return e.candidate_id; });
  const cands = ids.length ? await db.select('candidates', { id: 'in.(' + ids.join(',') + ')', select: 'id,name' }) : [];
  evs.forEach(function (e) { e._nome = (cands.filter(function (c) { return c.id === e.candidate_id; })[0] || {}).name || ''; });
  const r = await zap(rec.whatsapp, mensagemAgenda(rec, alvo, evs, quando, p.ymd));
  return r.ok ? { ok: true, entrevistas: evs.length } : { erro: 'O WhatsApp não aceitou a mensagem: ' + r.erro };
}

/* ---------------- as portas do painel ---------------- */
const SO_DONO = ['pq_rec_salvar', 'pq_jornada_salvar', 'pq_kit_enviar', 'pq_kit_link', 'pq_kit_ok', 'pq_kit_remover', 'pq_google_link', 'pq_google_desligar', 'pq_rec_agenda'];
async function rota(action, c) {
  const u2 = c.u, res = c.res, autor = c.autor || 'senha mestra';
  const corpo = async function () { return (await u2.readBody(c.req)) || {}; };
  const diz = function (r) { if (r && r.erro) return u2.fail(res, r.status || 400, r.erro); return u2.ok(res, r || {}); };
  if (SO_DONO.indexOf(action) >= 0 && c.papel !== 'dono') return u2.fail(res, 403, 'Só o Dono (administrador) cadastra recrutadores e muda a jornada do candidato.');
  if (action === 'pq_rec_lista') { try { await agendador(); } catch (e) { /* o agendador nunca derruba a tela */ } return diz(Object.assign(await lista(), { pode_configurar: c.papel === 'dono' })); }
  // o painel da pré-qualificação, número por número (cada número abre a lista de quem está nele): só leitura
  if (action === 'pq_rec_dash') return diz(await require('./vg-dash').painel(c.params || {}));
  if (action === 'pq_rec_salvar') return diz(await salva(await corpo()));
  if (action === 'pq_rec_agenda') return diz(await enviaAgendaAgora(await corpo()));
  if (action === 'pq_jornada') return diz({ jornada: paraTelaJornada(await jornada()), pode_configurar: c.papel === 'dono' });
  if (action === 'pq_jornada_salvar') return diz(await salvaJornada(await corpo()));
  if (action === 'pq_kit_enviar') return diz(await kitEnviar(await corpo(), autor));
  if (action === 'pq_kit_link') return diz(await kitLink(await corpo()));
  if (action === 'pq_kit_ok') return diz(await kitConfirma(await corpo(), autor));
  if (action === 'pq_kit_remover') return diz(await kitRemover());
  if (action === 'pq_google_link' || action === 'pq_google_desligar') {
    const g = google();
    if (!g) return u2.fail(res, 400, 'A ligação com o Google Calendar ainda não está disponível.');
    const rec = await db.selectOne('vg_recrutadores', { id: 'eq.' + limpa((await corpo()).id, 60), select: '*' });
    if (!rec) return u2.fail(res, 404, 'Recrutador não encontrado.');
    return diz(action === 'pq_google_link' ? await g.linkDeConexao(rec) : await g.desliga(rec));
  }
  return null;                                                             // não é daqui: quem chamou segue procurando
}

module.exports = {
  marcaJornada, jornadaComecou, materiaisJaEnviados,
  PADRAO, PASSOS, NAO, jornada, salvaJornada, normaliza, lista, salva, daVaga, agendaPara, livresDo, cfgDe, resumoDe, resumoVazio, umaVez, jaSaiu, preenche, variaveis, passosDaJornada,
  mensagemAgenda, mensagemNova, mandaDocumento, zap, aposAgendar, aposMudar, salvaEntrevista, agendaTela, tique, tiquePorChave, agendador, rota, proximoDiaUtil, avisosDe, kitUrl, recrutadorDe
};
