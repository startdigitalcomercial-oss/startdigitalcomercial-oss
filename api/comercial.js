// ============================================================
// COMERCIAL — SIMULAÇÕES
//
// Um campo de treino para o time comercial. SDRs cadastram leads
// de mentira, marcam reunião, anotam se a pessoa apareceu e se o
// lead presta. No fim, um painel mostra quem agendou quanto.
//
// DUAS REGRAS QUE MANDAM NESTE ARQUIVO:
//
// 1. ISTO É TREINO, NÃO É O CRM.
//    As duas tabelas se chamam sim_participantes e sim_leads, e
//    este arquivo não lê nem escreve em finance_customers,
//    op_clientes ou candidates. Nenhuma simulação muda a carteira
//    de verdade — nem por acidente, porque o caminho não existe.
//
// 2. QUEM DECIDE O QUE A PESSOA VÊ É O DONO DO REGISTRO.
//    O papel (dono, rh, leitura...) não resolve sozinho: dois
//    usuários com o papel "leitura" podem ser SDRs diferentes,
//    cada um com a sua carteira. Então toda ação passa por
//    `cracha()`, que responde duas coisas: esta pessoa gerencia a
//    simulação inteira, ou ela é um participante? E, se for
//    participante, mexe só no que é dela.
//    Esconder botão na tela é gentileza. A tranca é aqui.
// ============================================================
'use strict';

const db = require('./_lib/db');
const u = require('./_lib/util');
const porta = require('./_lib/porta');
const perms = require('./_lib/perms');
const meta = require('./_lib/meta');
const gm = require('./_lib/gamificacao');
const ct = require('./_lib/contratos');
const ctRegua = require('./_lib/ct-regua');

const FUNCOES = ['sdr', 'closer'];
const FUNCOES_NOME = { sdr: 'SDR', closer: 'Closer' };

const COMPARECIMENTO = ['aguardando', 'compareceu', 'nao_compareceu'];
const COMPARECIMENTO_NOME = {
  aguardando: 'Aguardando reunião',
  compareceu: 'Compareceu',
  nao_compareceu: 'Não compareceu'
};

const QUALIFICACAO = ['pendente', 'sim', 'nao'];
const QUALIFICACAO_NOME = {
  pendente: 'Pendente de avaliação',
  sim: 'Qualificado',
  nao: 'Não qualificado'
};

/* ---------------- ajudantes ---------------- */

function limpa(v, max) {
  const t = String(v == null ? '' : v).trim().replace(/[ \t]+/g, ' ');
  return t ? t.slice(0, max || 160) : '';
}
function limpaTexto(v, max) {           // preserva quebra de linha
  const t = String(v == null ? '' : v).trim();
  return t ? t.slice(0, max || 4000) : '';
}
function umDe(v, lista, padrao) {
  const x = String(v == null ? '' : v).trim().toLowerCase();
  return lista.indexOf(x) >= 0 ? x : padrao;
}
function eSim(v) { return v === true || v === 'true' || v === 1 || v === '1' || v === 'sim'; }

// hoje em São Paulo — o servidor roda em UTC
function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}
function eData(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
function eHora(v) { return /^\d{2}:\d{2}$/.test(String(v || '')); }

/* O CNPJ: guarda só os números, mas confere o dígito antes.
   Campo opcional — em branco passa. Preenchido errado, não: um CNPJ
   inventado no treino vira um CNPJ inventado no sistema de verdade
   quando a pessoa levar o hábito para o trabalho. */
function soNumeros(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }

function cnpjVale(num) {
  if (num.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(num)) return false;        // 00000000000000 e companhia
  const digito = function (ate) {
    const pesos = ate === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
                             : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(num[i]) * pesos[i];
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return digito(12) === Number(num[12]) && digito(13) === Number(num[13]);
}

/* ------------------------------------------------------------
   O PERÍODO

   Um filtro de período precisa de uma regra clara sobre QUAL data
   ele olha, senão os números não fecham com nada.

   A regra aqui: sempre a data de CADASTRO do lead. É a única data
   que todo lead tem — "agendados" e "compareceram" são recortes
   dos mesmos leads, e filtrar cada indicador por uma data
   diferente faria "agendados" ser maior que "total de leads" em
   certos períodos, o que é absurdo na tela.
   ------------------------------------------------------------ */
function periodoDe(params) {
  const hoje = hojeSP();
  const dia = function (base, passo) {
    const d = new Date(base + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + passo);
    return d.toISOString().slice(0, 10);
  };

  const faixa = String(params.faixa || '').toLowerCase();

  if (faixa === 'hoje') {
    return { tipo: 'hoje', de: hoje, ate: hoje, rotulo: 'Hoje' };
  }
  if (faixa === 'semana') {
    const base = new Date(hoje + 'T12:00:00Z');
    const diaSemana = (base.getUTCDay() + 6) % 7;          // segunda = 0
    const de = dia(hoje, -diaSemana);
    return { tipo: 'semana', de: de, ate: dia(de, 6), rotulo: 'Esta semana' };
  }
  if (faixa === 'mes') {
    const de = hoje.slice(0, 8) + '01';
    const ultimo = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)).getUTCDate();
    return { tipo: 'mes', de: de, ate: hoje.slice(0, 8) + String(ultimo).padStart(2, '0'), rotulo: 'Este mês' };
  }
  if (eData(params.de) && eData(params.ate)) {
    const de = params.de <= params.ate ? params.de : params.ate;
    const ate = params.de <= params.ate ? params.ate : params.de;
    return { tipo: 'personalizado', de: de, ate: ate, rotulo: brCurta(de) + ' a ' + brCurta(ate) };
  }
  return { tipo: 'tudo', de: null, ate: null, rotulo: 'Desde o início' };
}

function brCurta(iso) {
  const p = String(iso || '').slice(0, 10).split('-');
  return p.length === 3 ? p[2] + '/' + p[1] : iso;
}

/* O lead cai no período? Compara só a parte da DATA, em São Paulo —
   comparar o timestamp cru deixaria um lead das 22h de terça contando
   como quarta-feira, porque o banco guarda em UTC. */
function diaSP(iso) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(iso));
  } catch (e) { return String(iso).slice(0, 10); }
}

function noPeriodo(lead, periodo) {
  if (!periodo.de || !periodo.ate) return true;
  const d = diaSP(lead.created_at);
  return !!d && d >= periodo.de && d <= periodo.ate;
}

/* ------------------------------------------------------------
   O CRACHÁ

   Responde, para a pessoa que está batendo na porta:
     gerente  — manda na simulação inteira (Dono ou RH)
     eu       — o participante que ela é, se for algum
   ------------------------------------------------------------ */
async function cracha(aberta) {
  const gerente = perms.permite(aberta.papel, 'cm_participante_salvar');
  const uid = aberta.session && aberta.session.uid;

  let eu = null;
  if (uid) {
    eu = await db.selectOne('sim_participantes', {
      user_id: 'eq.' + uid, ativo: 'is.true', select: '*'
    });
  }
  return { gerente: gerente, eu: eu, uid: uid || null };
}

// Pode olhar a carteira deste participante?
function podeVer(c, participanteId) {
  if (c.gerente) return true;
  return !!(c.eu && c.eu.id === participanteId);
}

/* ---------------- leitura ---------------- */

async function participantes() {
  return db.select('sim_participantes', { ativo: 'is.true', order: 'nome.asc', select: '*' });
}

async function leadsDe(participanteIds) {
  if (!participanteIds.length) return [];
  return db.select('sim_leads', {
    participante_id: 'in.(' + participanteIds.join(',') + ')',
    excluido_em: 'is.null',
    order: 'created_at.desc',
    select: '*'
  });
}

function leadParaTela(l, dono) {
  return {
    id: l.id,
    participante_id: l.participante_id,
    sdr: dono ? dono.nome : '—',
    sdr_funcao: dono ? dono.funcao : null,
    nome: l.nome,
    contato: l.contato || '',
    cidade: l.cidade || '',
    cnpj: l.cnpj || '',
    cnpj_bonito: cnpjBonito(l.cnpj),
    nicho: l.nicho || '',
    agendado: l.agendado === true,
    agendado_em: l.agendado_em || null,
    comparecimento: l.comparecimento || 'aguardando',
    comparecimento_nome: COMPARECIMENTO_NOME[l.comparecimento] || l.comparecimento,
    observacoes: l.observacoes || '',
    qualificacao: l.qualificacao || 'pendente',
    qualificacao_nome: QUALIFICACAO_NOME[l.qualificacao] || l.qualificacao,
    criado_em: l.created_at
  };
}

function cnpjBonito(v) {
  const n = soNumeros(v);
  if (n.length !== 14) return v || '';
  return n.slice(0, 2) + '.' + n.slice(2, 5) + '.' + n.slice(5, 8) + '/' + n.slice(8, 12) + '-' + n.slice(12);
}

/* Os cinco números. Cada lead conta UMA vez em cada indicador.
   "Aguardando" não é falta: só entra em não_compareceu quem foi
   marcado como não compareceu de verdade. */
function conta(leads) {
  const n = { leads: 0, agendados: 0, compareceram: 0, nao_compareceram: 0, qualificados: 0 };
  leads.forEach(function (l) {
    n.leads++;
    if (l.agendado === true) n.agendados++;
    if (l.comparecimento === 'compareceu') n.compareceram++;
    if (l.comparecimento === 'nao_compareceu') n.nao_compareceram++;
    if (l.qualificacao === 'sim') n.qualificados++;
  });
  return n;
}

/* ============================================================
   as rotas
   ============================================================ */
// Contratos: o freio das portas públicas (por endereço) e a resposta em PDF.
const FREIO = {};
function mandaPdf(res, r) {
  res.statusCode = 200;
  res.setHeader('Content-Type', r.tipo || 'application/pdf');
  res.setHeader('Content-Disposition', (r.tipo ? 'attachment' : 'inline') + '; filename="' + r.nome + '"');
  res.setHeader('Cache-Control', 'no-store');
  res.end(r.arquivo);
}

module.exports = async function handler(req, res) {
  u.setBaseFromReq(req);
  const url = new URL(req.url, 'http://x');
  const action = url.searchParams.get('action') || '';
  const params = Object.fromEntries(url.searchParams.entries());

  try {
    // ---------------------------------------------- A TELEVISÃO
    // Esta é a ÚNICA porta deste arquivo que não pede login, e é de
    // propósito: a TV da sala não tem teclado nem pessoa para digitar
    // senha. Ela entra com um código secreto e longo, sorteado no
    // Gerenciador, e só consegue LER o placar.
    //
    // Fica aqui, antes de tudo, para deixar claro que é uma exceção
    // consciente — e logo abaixo o código é conferido antes de
    // qualquer acesso ao banco.
    if (action === 'mt_tv') {
      const codigo = String(params.tv || '');
      const cfg = await meta.config();
      if (!cfg.tv_codigo || !codigo || !u.safeEqual(codigo, cfg.tv_codigo)) {
        return u.fail(res, 403, 'Esse link da TV não vale mais. Gere um novo no Gerenciador de Meta.');
      }
      const dados = await meta.placar(params, { selo: params.selo || '' });
      return u.ok(res, dados);
    }

    // ---------------------------------------------- CONTRATOS: PORTAS PÚBLICAS
    // O cliente não tem login. Ele entra com o link secreto que recebeu
    // (256 bits sorteados; no banco fica só o hash) e, para assinar,
    // ainda precisa do código enviado ao WhatsApp ou e-mail dele.
    // A página de verificação só diz se o documento existe e confere.
    // O AGENDADOR: quem chama é o relógio do banco, de tempos em tempos, com uma
    // chave que só existe no banco. É ele que faz a régua de lembretes andar
    // sem ninguém com o painel aberto. Repetir a chamada não repete mensagem.
    if (action === 'ct_tique') {
      const r = await ctRegua.tiquePorChave(params.k, params.agora);
      return r.erro ? u.fail(res, r.status || 400, r.erro) : u.ok(res, r);
    }
    // as letras cursivas da assinatura (arquivo público e sempre igual: não passa pelo freio)
    if (action === 'ct_fonte') {
      const r = await require('./_lib/ct-visual').fonte(params.n);
      if (r.erro) return u.fail(res, r.status || 400, r.erro);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'font/woff2');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.end(r.arquivo);
    }
    if (['ct_abrir', 'ct_codigo', 'ct_validar', 'ct_assinar', 'ct_pdf_publico', 'ct_verificar', 'ct_parar'].indexOf(action) >= 0) {
      // freio simples contra robô: no máximo 40 pedidos por minuto por endereço
      const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '?').split(',')[0].trim();
      const agora = Date.now();
      const usos = (FREIO[ip] || []).filter(function (t) { return agora - t < 60000; });
      usos.push(agora); FREIO[ip] = usos;
      if (usos.length > 40) return u.fail(res, 429, 'Muitos pedidos em pouco tempo. Aguarde um minuto.');

      const dizer = function (r) { return r && r.erro ? u.fail(res, r.status || 400, r.erro) : u.ok(res, r || {}); };
      if (action === 'ct_verificar') return u.ok(res, await ct.verificar(params.codigo));
      if (action === 'ct_abrir') return dizer(await ct.abrir(params.t, req));
      if (action === 'ct_pdf_publico') {
        const r = await ct.pdfPublico(params.t);
        if (r.erro) return u.fail(res, r.status || 400, r.erro);
        return mandaPdf(res, r);
      }
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const b = await u.readBody(req);
      if (action === 'ct_parar') return dizer(await ctRegua.parar(b.t));
      if (action === 'ct_codigo') return dizer(await ct.pedirCodigo(b.t, b.canal));
      if (action === 'ct_validar') return dizer(await ct.validarCodigo(b.t, b.codigo, req));
      return dizer(await ct.assinarCliente(b.t, b, req));
    }

    // ---------------------------------------------- A TV DA GAMIFICAÇÃO
    // Mesma ideia da TV da Meta: sem login, com um código longo e
    // sorteado, e só LÊ o placar da equipe. Nada de lead, telefone,
    // agenda ou Dash passa por aqui.
    if (action === 'gm_tv') {
      const codigo = String(params.tv || '');
      const cfg = await gm.config();
      if (!cfg.tv_codigo || !codigo || !u.safeEqual(codigo, cfg.tv_codigo)) {
        return u.fail(res, 403, 'Esse link da TV não vale mais. Gere um novo em Gamificação → Equipe e metas.');
      }
      if (params.fotos === '1') return u.ok(res, { fotos: await gm.fotos() });
      return u.ok(res, await gm.placar(params, { selo: params.selo || '' }));
    }

    const aberta = await porta.abrir(req, res, action);
    if (!aberta) return;

    // ---------------------------------------------- PROSPECÇÃO
    // Listas, leads e lista de bloqueio. As regras (e quem pode o quê)
    // moram em _lib/prospeccao.js; aqui é só a porta.
    if (action.indexOf('pr_') === 0) {
      return await require('./_lib/prospeccao').rota(action, { req: req, res: res, params: params, papel: aberta.papel, usuario: aberta.usuario, sessao: aberta.session });
    }

    // ---------------------------------------------- AGENTES DE IA
    // O time de agentes, o cérebro de cada um e os clientes atendidos.
    // As regras moram em _lib/ia-agentes.js; aqui é só a porta.
    if (action.indexOf('ia_') === 0) {
      return await require('./_lib/ia-agentes').rota(action, { req: req, res: res, params: params, papel: aberta.papel, sessao: aberta.session });
    }

    // ---------------------------------------------- CONTRATOS (PAINEL)
    // closer     = gera e acompanha os contratos DELA
    // gestor     = vê todos, cuida de modelos e signatários
    // signatário = pessoa da Start que assina; vê o que assina e
    //              configura a própria autorização
    if (action.indexOf('ct_') === 0) {
      const membro = await gm.membroDoUsuario(aberta.usuario);
      const gestor = aberta.papel === 'dono' || (perms.permite(aberta.papel, 'cm_participante_salvar') && !membro);
      let signatario = false;
      if (aberta.usuario) {
        try { signatario = !!(await db.selectOne('ct_signatarios', { user_id: 'eq.' + aberta.usuario.id, ativo: 'is.true', select: 'id' })); } catch (e) { }
      }
      const closer = !!(membro && membro.funcao === 'closer');
      const autor = { gestor: gestor, membro: membro, signatario: signatario, sessao: aberta.session, usuario: aberta.usuario,
        nome: (aberta.session && aberta.session.mestra) ? '' : ((aberta.session && aberta.session.nome) || '') };
      const dizer = function (r) { return r && r.erro ? u.fail(res, r.status || 400, r.erro) : u.ok(res, r || {}); };
      const entra = gestor || closer || signatario;
      const FORA_CT = 'Contratos é da equipe comercial: closers geram, o gestor acompanha.';

      if (action === 'ct_eu') return u.ok(res, { gestor: gestor, closer: closer, signatario: signatario, entra: entra, mestra: !aberta.usuario });
      if (action === 'ct_minha_assinatura') return u.ok(res, await ct.minhaAssinatura(aberta.usuario));
      if (action === 'ct_autorizar') return dizer(await ct.autorizar(aberta.usuario, await u.readBody(req), req));
      if (action === 'ct_revogar') return dizer(await ct.revogar(aberta.usuario));
      // a figura da minha assinatura (cursiva ou desenhada) e a rubrica: cada um escolhe a SUA, uma vez
      if (action === 'ct_minha_visual') {
        if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
        return dizer(await require('./_lib/ct-visual').salvaDoUsuario(aberta.usuario, await u.readBody(req)));
      }
      if (!entra) return u.fail(res, 403, FORA_CT);

      if (action === 'ct_lista') return dizer(await ct.lista(params, autor));
      if (action === 'ct_detalhe') return dizer(await ct.detalhe(params.id, autor));
      if (action === 'ct_pdf') {
        const r = await ct.pdfInterno(params.id, autor);
        if (r.erro) return u.fail(res, r.status || 400, r.erro);
        return mandaPdf(res, r);
      }
      // DOCX: a cópia editável (uso interno). Sai do mesmo texto congelado do contrato.
      if (action === 'ct_docx') {
        const r = await ct.docxInterno(params.id, autor);
        if (r.erro) return u.fail(res, r.status || 400, r.erro);
        return mandaPdf(res, r);
      }
      if (action === 'ct_assinar_interno') return dizer(await ct.assinarInterno(await u.readBody(req), autor, req));
      // Copiar o link de assinatura de UM signatário (quem confere a posse do contrato é a biblioteca).
      if (action === 'ct_link') return dizer(await ct.linkDoSignatario(await u.readBody(req), autor));
      if (action === 'ct_formulario') {
        if (!gestor && !closer) return u.fail(res, 403, FORA_CT);
        // O que o CRM já sabe: as vendas recentes (com o lead de onde vieram).
        const hoje = meta.hojeSP().slice(0, 7);
        const quemVende = gestor ? null : membro.id;
        const vendas = (await gm.vendasDoCloser(quemVende, { mes: hoje })).concat(await gm.vendasDoCloser(quemVende, { mes: meta.mesAnterior(hoje) }));
        // de qual lead veio cada venda (para já trazer telefone e CNPJ)
        const vIds = vendas.map(function (v) { return v.id; });
        const elos = vIds.length ? await db.select('meta_lancamentos', { id: 'in.(' + vIds.join(',') + ')', select: 'id,lead_id' }) : [];
        const leadDe = {}; elos.forEach(function (e) { leadDe[e.id] = e.lead_id; });
        vendas.forEach(function (v) { v.lead_id = leadDe[v.id] || null; });
        const leadIds = vendas.map(function (v) { return v.lead_id; }).filter(Boolean);
        const leads = leadIds.length ? await db.select('cm_leads', { id: 'in.(' + leadIds.join(',') + ')', select: 'id,nome,telefone,cnpj' }) : [];
        const porLead = {}; leads.forEach(function (l) { porLead[l.id] = l; });
        const time = await gm.equipe();
        return u.ok(res, {
          modelos: (await ct.modelos(true)).map(function (m) { return { id: m.id, nome: m.nome, padrao: m.padrao }; }),
          bonus: await ct.bonus(true),
          closers: gestor ? time.filter(function (m) { return m.funcao === 'closer'; }).map(function (m) { return { id: m.id, nome: m.nome }; }) : [],
          vendas: vendas.map(function (v) {
            const l = porLead[v.lead_id] || {};
            return { id: v.id, cliente: v.cliente, servico: v.servico, valor_centavos: v.valor_centavos, closer_id: v.closer_id, lead_id: v.lead_id || null,
              telefone: l.telefone || '', cnpj: l.cnpj || '', created_at: v.created_at };
          })
        });
      }
      // Busca os dados da empresa pelo CNPJ (só quem gera contrato usa).
      if (action === 'ct_cnpj') {
        if (!gestor && !closer) return u.fail(res, 403, FORA_CT);
        return dizer(await ct.consultaCnpj(params.cnpj));
      }
      if (action === 'ct_gerar') return dizer(await ct.gerar(await u.readBody(req), autor, req));
      // Prévia: o mesmo caminho do "gerar", sem gravar nada.
      if (action === 'ct_previa') return dizer(await ct.gerar(await u.readBody(req), autor, req, { previa: true }));
      // O texto do modelo, para a closer ajustar uma CÓPIA (o modelo mestre só muda em ct_modelo_salvar, do gestor).
      if (action === 'ct_modelo_texto') {
        if (!gestor && !closer) return u.fail(res, 403, FORA_CT);
        return dizer(await ct.textoDoModelo(params.id));
      }
      if (action === 'ct_reenviar') { const b = await u.readBody(req); return dizer(await ct.reenviar(b.id, b.canais, autor)); }
      if (action === 'ct_cancelar') { const b = await u.readBody(req); return dizer(await ct.cancelar(b.id, autor)); }
      // pausar ou retomar o acompanhamento automático de UM contrato (a dona do contrato ou o gestor)
      if (action === 'ct_regua') { const b = await u.readBody(req); return dizer(await ctRegua.comando(b.id, b.acao, autor)); }

      // ---- só o gestor ----
      if (!gestor) return u.fail(res, 403, 'Só o gestor cuida de modelos, signatários e ajustes dos contratos.');
      if (action === 'ct_admin') {
        const [mods, sigs, cfg, bns, users] = await Promise.all([ct.modelos(false), ct.signatarios(false), ct.config(), ct.bonus(false),
          db.select('panel_users', { active: 'is.true', select: 'id,name,email', order: 'name.asc' })]);
        const dentro = {}; sigs.forEach(function (x) { dentro[x.user_id] = true; });
        return u.ok(res, { modelos: mods, signatarios: sigs, config: cfg, bonus: bns, campos: ct.CAMPOS,
          usuarios_livres: users.filter(function (x) { return !dentro[x.id]; }).map(function (x) { return { id: x.id, nome: x.name }; }) });
      }
      if (action === 'ct_modelo_salvar') return dizer(await ct.salvaModelo(await u.readBody(req)));
      // as posições padrão das assinaturas de um modelo (mesma porta de quem cuida dos modelos)
      if (action === 'ct_desenho') return dizer(await ct.salvaDesenho(await u.readBody(req)));
      if (action === 'ct_bonus_salvar') return dizer(await ct.salvaBonus(await u.readBody(req)));
      if (action === 'ct_signatario_salvar') return dizer(await ct.salvaSignatario(await u.readBody(req)));
      if (action === 'ct_config') {
        const b = await u.readBody(req);
        const patch = {};
        if (b.auto_personalizado !== undefined) patch.auto_personalizado = b.auto_personalizado === true;
        if (b.validade_dias !== undefined) {
          const n = Number(b.validade_dias);
          if (!(n >= 1 && n <= 90)) return u.fail(res, 400, 'A validade do link vai de 1 a 90 dias.');
          patch.validade_dias = Math.round(n);
        }
        // AUTOMAÇÃO DE ASSINATURAS: régua de lembretes, horário, canais, textos e feriados
        if (b.automacao !== undefined) {
          const c = ctRegua.confere((await ct.config()).automacao, b.automacao);
          if (c.erro) return u.fail(res, 400, c.erro);
          patch.automacao = c.valor;
        }
        return u.ok(res, { config: await ct.salvaConfig(patch) });
      }
      return u.fail(res, 400, 'acao desconhecida: ' + action);
    }

    // ---------------------------------------------- GAMIFICAÇÃO COMERCIAL
    // QUEM É QUEM aqui dentro:
    //   membro = a pessoa logada é Closer ou SDR da equipe
    //            (usuário → colaborador vinculado → gm_time)
    //   gestor = pode montar a equipe e definir metas. É o Dono, ou
    //            quem gerencia o Comercial E NÃO é vendedor da equipe:
    //            ninguém define a própria meta.
    // Esconder botão na tela é gentileza. A tranca é aqui.
    if (action.indexOf('gm_') === 0) {
      const membro = await gm.membroDoUsuario(aberta.usuario);
      const gestor = aberta.papel === 'dono' ||
        (perms.permite(aberta.papel, 'cm_participante_salvar') && !membro);
      const autor = { gestor: gestor, membro: membro, sessao: aberta.session };
      const daEquipe = gestor || !!membro;
      const responde = function (r) {
        if (r && r.erro) return u.fail(res, r.status || 400, r.erro);
        return u.ok(res, r || {});
      };
      const so = function (cond, recado) { if (!cond) { u.fail(res, 403, recado); return false; } return true; };
      const FORA = 'A Gamificação é da equipe comercial. Peça ao gestor para incluir você em Equipe e metas.';

      if (action === 'gm_eu') {
        return u.ok(res, { gestor: gestor, membro: membro });
      }
      if (action === 'gm_placar') {
        if (!so(daEquipe, FORA)) return;
        const dados = await gm.placar(params, { selo: params.selo || '' });
        return u.ok(res, Object.assign(dados, { eu: { gestor: gestor, membro: membro } }));
      }
      if (action === 'gm_fotos') {
        if (!so(daEquipe, FORA)) return;
        return u.ok(res, { fotos: await gm.fotos() });
      }
      // O DASH: cada um vê o que é seu. O closer vê as reuniões e as
      // vendas dele; o SDR vê os leads e as reuniões que ele gerou; o
      // gestor vê tudo. O filtro é montado AQUI, não vem da tela.
      if (action === 'gm_dash') {
        if (!so(daEquipe, FORA)) return;
        const filtro = gestor ? {} : (membro.funcao === 'closer' ? { closer_id: membro.id } : { sdr_id: membro.id });
        const [ag, time, cfg] = await Promise.all([gm.agenda(params, filtro), gm.equipe(), gm.config()]);
        const vendas = gestor ? await gm.vendasDoCloser(null, params)
          : (membro.funcao === 'closer' ? await gm.vendasDoCloser(membro.id, params) : []);
        return u.ok(res, {
          eu: { gestor: gestor, membro: membro }, mes: ag.mes, mes_nome: ag.mes_nome,
          reunioes: ag.reunioes, vendas: vendas,
          equipe: time.map(function (m) { return { id: m.id, funcao: m.funcao, primeiro: m.primeiro, nome: m.nome, foto_v: m.foto_v }; }),
          duracao_min: cfg.duracao_min
        });
      }
      if (action === 'gm_disponibilidade') {
        if (!so(daEquipe, FORA)) return;
        return responde(await gm.disponibilidade(await u.readBody(req)));
      }
      if (action === 'gm_agendar') return responde(await gm.agendar(await u.readBody(req), autor));
      if (action === 'gm_reagendar') return responde(await gm.reagendar(await u.readBody(req), autor));
      if (action === 'gm_reuniao_status') return responde(await gm.mudaStatus(await u.readBody(req), autor));
      if (action === 'gm_venda_salvar') return responde(await gm.registraVenda(await u.readBody(req), autor));
      if (action === 'gm_venda_excluir') {
        const b = await u.readBody(req);
        return responde(await gm.excluiVenda(b.id, autor));
      }

      // ---- daqui para baixo, só o gestor ----
      const SO_GESTOR = 'Só o gestor monta a equipe e define as metas.';
      if (action === 'gm_equipe') {
        if (!so(gestor, SO_GESTOR)) return;
        const [time, cfg, todos] = await Promise.all([
          gm.equipe({ inativos: true }), gm.config(),
          db.select('collaborators', { active: 'is.true', select: 'id,name,nickname,role_title', order: 'name.asc' })
        ]);
        const dentro = {}; time.forEach(function (m) { dentro[m.collaborator_id] = true; });
        return u.ok(res, {
          equipe: time, config: cfg,
          tv_link: cfg.tv_codigo ? u.appUrl() + '/gamificacao?tv=' + cfg.tv_codigo : '',
          colaboradores_livres: todos.filter(function (c) { return !dentro[c.id]; })
            .map(function (c) { return { id: c.id, nome: c.name, funcao: c.role_title || '' }; })
        });
      }
      if (action === 'gm_membro_salvar') {
        if (!so(gestor, SO_GESTOR)) return;
        return responde(await gm.salvaMembro(await u.readBody(req)));
      }
      if (action === 'gm_config') {
        if (!so(gestor, SO_GESTOR)) return;
        const b = await u.readBody(req);
        const patch = {};
        if (b.duracao_min !== undefined) {
          if ([30, 45, 60, 90].indexOf(Number(b.duracao_min)) < 0) return u.fail(res, 400, 'A reunião pode durar 30, 45, 60 ou 90 minutos.');
          patch.duracao_min = Number(b.duracao_min);
        }
        if (b.sdr_metrica !== undefined) {
          if (gm.SDR_METRICAS.indexOf(b.sdr_metrica) < 0) return u.fail(res, 400, 'Escolha o que conta para a meta do SDR.');
          patch.sdr_metrica = b.sdr_metrica;
        }
        if (b.novo_codigo === true) patch.tv_codigo = meta.sorteiaCodigo();
        const cfg = await gm.salvaConfig(patch);
        return u.ok(res, { config: cfg, tv_link: cfg.tv_codigo ? u.appUrl() + '/gamificacao?tv=' + cfg.tv_codigo : '' });
      }
      return u.fail(res, 400, 'acao desconhecida: ' + action);
    }

    // ---------------------------------------------- META EM TEMPO REAL
    // A Meta vem antes do crachá da simulação porque não tem nada a
    // ver com ela: quem lança valor no placar é Dono ou RH, e não
    // precisa estar cadastrado como SDR para isso. Quem pode o quê já
    // foi decidido na porta, pelo perms.js.
    if (action.indexOf('mt_') === 0) {
      // Quem entrou pela senha mestra nao e uma PESSOA, e um modo de
      // emergencia. Sugerir "Senha mestra" como responsavel pela venda
      // poria isso no historico e na televisao — entao, nesse caso, o
      // campo nasce vazio e quem lanca escreve o nome de quem vendeu.
      const euNome = (aberta.session && aberta.session.mestra)
        ? '' : ((aberta.session && aberta.session.nome) || '');

      if (action === 'mt_placar') {
        const dados = await meta.placar(params, { selo: params.selo || '' });
        const cfg = await meta.config();
        return u.ok(res, Object.assign(dados, {
          tv_codigo: cfg.tv_codigo || '',
          pode_lancar: perms.permite(aberta.papel, 'mt_salvar'),
          eu_nome: euNome
        }));
      }

      if (action === 'mt_lista') {
        const dados = await meta.historico(params);
        const cfg = await meta.config();
        return u.ok(res, Object.assign(dados, {
          alvo_centavos: cfg.alvo_centavos,
          tv_codigo: cfg.tv_codigo || '',
          tv_criado_em: cfg.tv_criado_em || null,
          pode_lancar: perms.permite(aberta.papel, 'mt_salvar'),
          eu_nome: euNome,
          tipos: meta.TIPOS, tipos_nome: meta.TIPOS_NOME,
          som: cfg.som, sons: meta.SONS
        }));
      }

      if (action === 'mt_salvar') {
        if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
        const body = await u.readBody(req);
        const r = body.id ? await meta.edita(body, aberta.session)
                          : await meta.cria(body, aberta.session);
        if (r.erro) return u.fail(res, r.status || 400, r.erro);
        // Devolve o placar já somado: quem lançou vê o número novo na
        // hora, sem esperar a próxima pergunta ao servidor.
        const dados = await meta.placar({ mes: String(r.lancamento.created_at).slice(0, 7) }, {});
        return u.ok(res, { lancamento: r.lancamento, placar: dados });
      }

      if (action === 'mt_excluir') {
        if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
        const body = await u.readBody(req);
        const r = await meta.exclui(body.id, aberta.session);
        if (r.erro) return u.fail(res, r.status || 400, r.erro);
        return u.ok(res, { placar: await meta.placar(params, {}) });
      }

      if (action === 'mt_config') {
        if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
        const body = await u.readBody(req);
        const patch = {};

        if (body.alvo !== undefined) {
          const c = meta.centavosDe(body.alvo);
          if (c === null || c < 0) return u.fail(res, 400, 'Não entendi o alvo da meta. Escreva assim: 200.000,00');
          if (c > meta.TETO_CENTAVOS) return u.fail(res, 400, 'Esse alvo passa de R$ 10 milhões. Confira os zeros.');
          patch.alvo_centavos = c;
        }
        if (body.som !== undefined) {
          const qual = String(body.som || '');
          if (!meta.SONS[qual]) return u.fail(res, 400, 'Esse som não existe.');
          patch.som = qual;
        }
        // Gerar código novo mata o link antigo na hora: é assim que se
        // "tira o acesso da TV" sem precisar de tabela de sessões.
        if (body.novo_codigo === true) {
          patch.tv_codigo = meta.sorteiaCodigo();
          patch.tv_criado_em = new Date().toISOString();
        }
        if (!Object.keys(patch).length) return u.fail(res, 400, 'Nada para mudar.');

        const cfg = await meta.salvaConfig(patch);
        return u.ok(res, {
          alvo_centavos: cfg.alvo_centavos,
          tv_codigo: cfg.tv_codigo || '',
          tv_criado_em: cfg.tv_criado_em || null,
          som: cfg.som
        });
      }

      return u.fail(res, 404, 'Acao desconhecida: ' + action);
    }

    const c = await cracha(aberta);

    // Quem não gerencia e não é participante não tem o que fazer aqui.
    // A tela já esconde o menu; isto é a tranca de verdade.
    if (!c.gerente && !c.eu) {
      return u.fail(res, 403, 'Você ainda não foi cadastrado como participante da simulação.');
    }

    // ---------------------------------------------- quem participa
    if (action === 'cm_participantes') {
      const todos = await participantes();
      const visiveis = c.gerente ? todos : todos.filter(function (p) { return p.id === c.eu.id; });
      const leads = await leadsDe(visiveis.map(function (p) { return p.id; }));
      const periodo = periodoDe(params);

      const porPart = {};
      leads.forEach(function (l) {
        if (!noPeriodo(l, periodo)) return;
        (porPart[l.participante_id] || (porPart[l.participante_id] = [])).push(l);
      });

      return u.ok(res, {
        participantes: visiveis.map(function (p) {
          return {
            id: p.id, nome: p.nome, funcao: p.funcao,
            funcao_nome: FUNCOES_NOME[p.funcao] || p.funcao,
            user_id: p.user_id || null,
            observacao: p.observacao || '',
            numeros: conta(porPart[p.id] || [])
          };
        }),
        eu: c.eu ? { id: c.eu.id, nome: c.eu.nome, funcao: c.eu.funcao } : null,
        gerente: c.gerente,
        funcoes: FUNCOES, funcoes_nome: FUNCOES_NOME,
        periodo: periodo
      });
    }

    // ---------------------------------------------- o painel de um SDR
    if (action === 'cm_painel') {
      const id = String(params.id || (c.eu && c.eu.id) || '');
      if (!id) return u.fail(res, 400, 'Diga de qual participante é o painel.');
      if (!podeVer(c, id)) {
        return u.fail(res, 403, 'Este painel é de outro participante.');
      }
      const p = await db.selectOne('sim_participantes', { id: 'eq.' + id, select: '*' });
      if (!p) return u.fail(res, 404, 'Participante não encontrado.');

      const leads = await leadsDe([p.id]);
      const periodo = periodoDe(params);
      const doPeriodo = leads.filter(function (l) { return noPeriodo(l, periodo); });

      return u.ok(res, {
        participante: {
          id: p.id, nome: p.nome, funcao: p.funcao,
          funcao_nome: FUNCOES_NOME[p.funcao] || p.funcao
        },
        // quem abriu pode MEXER nesta carteira? (gerente, ou o próprio dono)
        posso_mexer: c.gerente || (!!c.eu && c.eu.id === p.id),
        numeros: conta(doPeriodo),
        leads: doPeriodo.map(function (l) { return leadParaTela(l, p); }),
        periodo: periodo,
        comparecimento: COMPARECIMENTO, comparecimento_nome: COMPARECIMENTO_NOME,
        qualificacao: QUALIFICACAO, qualificacao_nome: QUALIFICACAO_NOME
      });
    }

    // ---------------------------------------------- o dashboard
    if (action === 'cm_dashboard') {
      const todos = await participantes();
      const visiveis = c.gerente ? todos : todos.filter(function (p) { return p.id === c.eu.id; });

      // O dashboard é dos SDRs. Closer tem perfil e acesso, mas não
      // entra nesta conta: misturar as duas funções faria a média de
      // agendamento mentir sobre as duas.
      const sdrs = visiveis.filter(function (p) { return p.funcao === 'sdr'; });

      const filtro = String(params.participante_id || '');
      const alvos = filtro ? sdrs.filter(function (p) { return p.id === filtro; }) : sdrs;

      const leads = await leadsDe(alvos.map(function (p) { return p.id; }));
      const periodo = periodoDe(params);
      const doPeriodo = leads.filter(function (l) { return noPeriodo(l, periodo); });

      const porPart = {};
      doPeriodo.forEach(function (l) {
        (porPart[l.participante_id] || (porPart[l.participante_id] = [])).push(l);
      });

      return u.ok(res, {
        total: conta(doPeriodo),
        por_sdr: alvos.map(function (p) {
          return Object.assign(
            { id: p.id, nome: p.nome, funcao: p.funcao },
            conta(porPart[p.id] || [])
          );
        }).sort(function (a, b) { return b.leads - a.leads || a.nome.localeCompare(b.nome); }),
        sdrs: sdrs.map(function (p) { return { id: p.id, nome: p.nome }; }),
        closers: visiveis.filter(function (p) { return p.funcao === 'closer'; })
          .map(function (p) { return { id: p.id, nome: p.nome }; }),
        gerente: c.gerente,
        periodo: periodo,
        hoje: hojeSP()
      });
    }

    // ---------------------------------------------- contas que podem virar participante
    if (action === 'cm_usuarios') {
      const usuarios = await db.select('panel_users', {
        active: 'is.true', order: 'name.asc', select: 'id,name,email,role'
      });
      const jaSao = await participantes();
      const ocupados = {};
      jaSao.forEach(function (p) { if (p.user_id) ocupados[p.user_id] = p.nome; });
      return u.ok(res, {
        usuarios: usuarios.map(function (x) {
          return {
            id: x.id, nome: x.name, email: x.email, papel: x.role,
            papel_nome: perms.NOMES[x.role] || x.role,
            ja_participa: ocupados[x.id] || null
          };
        })
      });
    }

    // ---------------------------------------------- cadastrar participante
    if (action === 'cm_participante_salvar') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);

      const nome = limpa(body.nome, 80);
      if (!nome) return u.fail(res, 400, 'Escreva o nome do participante.');

      const campos = {
        nome: nome,
        funcao: umDe(body.funcao, FUNCOES, 'sdr'),
        user_id: body.user_id ? String(body.user_id) : null,
        observacao: limpaTexto(body.observacao, 500) || null,
        updated_at: new Date().toISOString()
      };

      // A conta precisa existir e estar ativa. Não se cria acesso por
      // aqui: quem cria usuário é a tela de Usuários, com a permissão
      // dela. Este módulo só aponta para uma conta que já existe.
      if (campos.user_id) {
        const conta = await db.selectOne('panel_users', {
          id: 'eq.' + campos.user_id, select: 'id,active'
        });
        if (!conta) return u.fail(res, 400, 'Essa conta de acesso não existe.');
        if (conta.active === false) return u.fail(res, 400, 'Essa conta está desativada.');
      }

      try {
        if (body.id) {
          const antes = await db.selectOne('sim_participantes', { id: 'eq.' + String(body.id), select: '*' });
          if (!antes) return u.fail(res, 404, 'Participante não encontrado.');
          const row = await db.update('sim_participantes', campos, { id: 'eq.' + antes.id });
          return u.ok(res, { participante: row });
        }
        const row = await db.insert('sim_participantes', campos);
        return u.ok(res, { participante: row });
      } catch (e) {
        return u.fail(res, 409, 'Essa conta já está vinculada a outro participante.');
      }
    }

    // ---------------------------------------------- desativar participante
    if (action === 'cm_participante_excluir') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);
      const p = await db.selectOne('sim_participantes', { id: 'eq.' + String(body.id || ''), select: '*' });
      if (!p) return u.fail(res, 404, 'Participante não encontrado.');
      // Desativa, não apaga: os leads que ele cadastrou continuam
      // contando a história da simulação.
      await db.update('sim_participantes',
        { ativo: false, user_id: null, updated_at: new Date().toISOString() },
        { id: 'eq.' + p.id });
      return u.ok(res, {});
    }

    // ---------------------------------------------- criar/editar lead
    if (action === 'cm_lead_salvar') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);

      // DE QUEM É O LEAD. Esta é a linha mais importante do arquivo.
      // A origem NÃO vem do que o navegador mandou quando quem está
      // salvando é um participante: vem do crachá. Assim ninguém
      // atribui lead à carteira de outro SDR, nem por engano nem de
      // propósito. Só o gerente escolhe o dono.
      let participanteId = c.eu ? c.eu.id : null;
      if (c.gerente && body.participante_id) participanteId = String(body.participante_id);
      if (!participanteId) return u.fail(res, 400, 'Diga de qual SDR é este lead.');

      const dono = await db.selectOne('sim_participantes', {
        id: 'eq.' + participanteId, ativo: 'is.true', select: '*'
      });
      if (!dono) return u.fail(res, 404, 'Participante não encontrado.');
      if (!podeVer(c, dono.id)) {
        return u.fail(res, 403, 'Você só pode cadastrar leads na sua própria simulação.');
      }

      const nome = limpa(body.nome, 160);
      if (!nome) return u.fail(res, 400, 'Escreva o nome do lead.');

      const cnpj = soNumeros(body.cnpj);
      if (cnpj && !cnpjVale(cnpj)) {
        return u.fail(res, 400, 'Esse CNPJ não é válido. Confira os números (ou deixe em branco).');
      }

      const agendado = eSim(body.agendado);
      let agendadoEm = null;
      if (agendado) {
        const data = String(body.agendado_data || '');
        const hora = String(body.agendado_hora || '');
        if (!eData(data)) return u.fail(res, 400, 'Escolha a data da reunião.');
        if (!eHora(hora)) return u.fail(res, 400, 'Escolha o horário da reunião.');
        // -03:00 é o fuso de São Paulo. Guardar sem fuso faria a
        // reunião das 9h aparecer às 6h para quem lesse em UTC.
        agendadoEm = data + 'T' + hora + ':00-03:00';
      }

      // Comparecimento só faz sentido com reunião marcada. Sem
      // agendamento ele volta para "aguardando" — e não fica um
      // "compareceu" órfão inflando o indicador.
      let comparecimento = umDe(body.comparecimento, COMPARECIMENTO, 'aguardando');
      if (!agendado) comparecimento = 'aguardando';

      const campos = {
        participante_id: dono.id,
        nome: nome,
        contato: limpa(body.contato, 40) || null,
        cidade: limpa(body.cidade, 80) || null,
        cnpj: cnpj || null,
        nicho: limpa(body.nicho, 80) || null,
        agendado: agendado,
        agendado_em: agendadoEm,
        comparecimento: comparecimento,
        observacoes: limpaTexto(body.observacoes, 4000) || null,
        qualificacao: umDe(body.qualificacao, QUALIFICACAO, 'pendente'),
        updated_at: new Date().toISOString()
      };

      if (body.id) {
        const antes = await db.selectOne('sim_leads', { id: 'eq.' + String(body.id), select: '*' });
        if (!antes || antes.excluido_em) return u.fail(res, 404, 'Lead não encontrado.');
        if (!podeVer(c, antes.participante_id)) {
          return u.fail(res, 403, 'Esse lead é de outro participante.');
        }
        // Participante não muda o dono do lead nem editando.
        if (!c.gerente) campos.participante_id = antes.participante_id;
        const row = await db.update('sim_leads', campos, { id: 'eq.' + antes.id });
        return u.ok(res, { lead: leadParaTela(row, dono) });
      }

      const row = await db.insert('sim_leads', campos);
      return u.ok(res, { lead: leadParaTela(row, dono) });
    }

    // ---------------------------------------------- mudar UM campo do lead
    // A listagem muda comparecimento e qualificação direto na linha.
    // Mandar a ficha inteira só para trocar uma palavra seria pedir
    // para sobrescrever o que outra pessoa acabou de editar.
    if (action === 'cm_lead_campo') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);
      const lead = await db.selectOne('sim_leads', { id: 'eq.' + String(body.id || ''), select: '*' });
      if (!lead || lead.excluido_em) return u.fail(res, 404, 'Lead não encontrado.');
      if (!podeVer(c, lead.participante_id)) {
        return u.fail(res, 403, 'Esse lead é de outro participante.');
      }

      const campos = { updated_at: new Date().toISOString() };
      if (body.comparecimento !== undefined) {
        if (!lead.agendado) {
          return u.fail(res, 400, 'Marque a reunião antes de registrar o comparecimento.');
        }
        campos.comparecimento = umDe(body.comparecimento, COMPARECIMENTO, 'aguardando');
      }
      if (body.qualificacao !== undefined) {
        campos.qualificacao = umDe(body.qualificacao, QUALIFICACAO, 'pendente');
      }
      if (Object.keys(campos).length === 1) return u.fail(res, 400, 'Nada para mudar.');

      const row = await db.update('sim_leads', campos, { id: 'eq.' + lead.id });
      const dono = await db.selectOne('sim_participantes', { id: 'eq.' + lead.participante_id, select: '*' });
      return u.ok(res, { lead: leadParaTela(row, dono) });
    }

    // ---------------------------------------------- apagar lead
    if (action === 'cm_lead_excluir') {
      if (req.method !== 'POST') return u.fail(res, 405, 'Metodo nao permitido');
      const body = await u.readBody(req);
      const lead = await db.selectOne('sim_leads', { id: 'eq.' + String(body.id || ''), select: '*' });
      if (!lead || lead.excluido_em) return u.fail(res, 404, 'Lead não encontrado.');
      if (!podeVer(c, lead.participante_id)) {
        return u.fail(res, 403, 'Esse lead é de outro participante.');
      }
      await db.update('sim_leads',
        { excluido_em: new Date().toISOString(), updated_at: new Date().toISOString() },
        { id: 'eq.' + lead.id });
      return u.ok(res, {});
    }

    return u.fail(res, 404, 'Acao desconhecida: ' + action);
  } catch (e) {
    console.error('[comercial]', action, e);
    return u.fail(res, 500, e.message || 'Erro interno');
  }
};

module.exports.FUNCOES = FUNCOES;
module.exports.COMPARECIMENTO = COMPARECIMENTO;
module.exports.QUALIFICACAO = QUALIFICACAO;
module.exports.cnpjVale = cnpjVale;
module.exports.periodoDe = periodoDe;
