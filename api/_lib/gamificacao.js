'use strict';
/* ============================================================
   GAMIFICACAO COMERCIAL — as regras

   A IDEIA EM UMA FRASE
   O placar nao guarda numero: ele CONTA o que aconteceu de verdade.
   Ninguem digita "ticket medio" nem "conversao" — o SDR agenda, o
   closer marca que a reuniao aconteceu e registra a venda, e todas
   as contas saem disso.

   O CAMINHO
     SDR  →  LEAD  →  REUNIAO (Agenda Comercial)  →  CLOSER  →  VENDA
     cm_leads    cm_reunioes                        meta_lancamentos

   A venda e o MESMO lancamento da Meta (tipo comercial): uma venda
   so, que aparece nos dois placares. Por isso este arquivo chama o
   meta.cria() em vez de ter uma tabela propria de vendas.

   QUEM E QUEM
   gm_time diz quem e Closer e quem e SDR. Cada linha aponta para um
   colaborador que ja existe (nome vem de la). O caminho para saber
   "quem esta logado" e:  usuario → colaborador vinculado → gm_time.

   AS CONTAS (todas por competencia: mes + ano)
     vendido      = soma das vendas do closer no mes
     ticket medio = vendido / quantidade de vendas
     reunioes     = reunioes do closer marcadas como REALIZADA
     conversao    = vendas / reunioes realizadas x 100
     % da meta    = vendido / meta   (pode passar de 100)

   "REALIZADA" E "COMPARECEU" SAO O MESMO FATO
   Nesta agenda a reuniao so tem um desfecho bom: aconteceu, e o
   lead estava la. Entao o SDR nao ganha dois numeros iguais com
   nomes diferentes — ganha Agendadas, Realizadas e a TAXA de
   comparecimento (realizadas / (realizadas + nao compareceu)).
   ============================================================ */

const crypto = require('crypto');
const db = require('./db');
const meta = require('./meta');

const FUNCOES = ['closer', 'sdr'];
const FUNCOES_NOME = { closer: 'Closer', sdr: 'SDR' };
const STATUS = ['agendada', 'realizada', 'nao_compareceu', 'cancelada'];
const STATUS_NOME = {
  agendada: 'Agendada', realizada: 'Realizada',
  nao_compareceu: 'Não compareceu', cancelada: 'Cancelada'
};
// o que conta para a meta do SDR (o gestor escolhe uma das duas)
const SDR_METRICAS = ['agendadas', 'realizadas'];
const SDR_METRICAS_NOME = { agendadas: 'reuniões agendadas', realizadas: 'reuniões realizadas' };

// A agenda trabalha das 8h as 20h, de meia em meia hora.
const DIA_INICIO = 8 * 60, DIA_FIM = 20 * 60, PASSO = 30;
const DURACAO_PADRAO = 60;
const FOTO_MAX = 140000;          // ~100 KB de imagem, ja em texto
const FUSO = '-03:00';            // Sao Paulo (sem horario de verao desde 2019)

function limpa(v, max) {
  const t = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, max || 160) : '';
}
function soNumeros(v) { return String(v == null ? '' : v).replace(/\D+/g, ''); }
function primeiroNome(nome, apelido) {
  const a = limpa(apelido, 40);
  if (a) return a.split(' ')[0];
  return (limpa(nome, 80).split(' ')[0]) || 'Sem nome';
}
function pct(parte, todo) {
  if (!todo || todo <= 0) return null;
  return Math.round((parte / todo) * 1000) / 10;      // uma casa
}

/* ---------------- datas (sempre no relogio de Sao Paulo) ---------------- */

// "2026-12-03" + "11:00" → instante de verdade
function instante(data, hora) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data || '')) || !/^\d{2}:\d{2}$/.test(String(hora || ''))) return null;
  const d = new Date(data + 'T' + hora + ':00' + FUSO);
  return isNaN(d.getTime()) ? null : d;
}
// instante → { data: "2026-12-03", hora: "11:00", minutos: 660 } em SP
function relogio(quando) {
  const d = new Date(new Date(quando).getTime() - 3 * 3600 * 1000);
  const iso = d.toISOString();
  return { data: iso.slice(0, 10), hora: iso.slice(11, 16), minutos: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
function horaDe(minutos) {
  return String(Math.floor(minutos / 60)).padStart(2, '0') + ':' + String(minutos % 60).padStart(2, '0');
}
function somaDias(data, n) {
  const d = new Date(data + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------------- configuracao ---------------- */

async function config() {
  let v = {};
  try {
    const row = await db.selectOne('settings', { key: 'eq.gamificacao', select: 'value' });
    if (row && row.value && typeof row.value === 'object') v = row.value;
  } catch (e) { /* sem ajuste salvo: valem os padroes */ }
  const dur = Number(v.duracao_min);
  return {
    tv_codigo: typeof v.tv_codigo === 'string' ? v.tv_codigo : '',
    duracao_min: [30, 45, 60, 90].indexOf(dur) >= 0 ? dur : DURACAO_PADRAO,
    sdr_metrica: SDR_METRICAS.indexOf(v.sdr_metrica) >= 0 ? v.sdr_metrica : 'agendadas'
  };
}
async function salvaConfig(patch) {
  const novo = Object.assign({}, await config(), patch || {});
  await db.upsert('settings', { key: 'gamificacao', value: novo }, 'key');
  await meta.avisa('gm_config');
  return novo;
}

/* ---------------- a equipe ---------------- */

const COLUNAS_TIME = 'id,collaborator_id,funcao,ativo,meta_centavos,meta_qtd,foto_v,updated_at';

// A equipe com o nome de cada um (o nome mora no colaborador).
async function equipe(opts) {
  opts = opts || {};
  const q = { select: COLUNAS_TIME, order: 'created_at.asc' };
  if (!opts.inativos) q.ativo = 'is.true';
  const linhas = await db.select('gm_time', q);
  if (!linhas.length) return [];
  const ids = linhas.map(function (m) { return m.collaborator_id; });
  const pessoas = await db.select('collaborators', { id: 'in.(' + ids.join(',') + ')', select: 'id,name,nickname,active' });
  const por = {}; pessoas.forEach(function (p) { por[p.id] = p; });
  return linhas.map(function (m) {
    const p = por[m.collaborator_id] || {};
    return {
      id: m.id, collaborator_id: m.collaborator_id, funcao: m.funcao, ativo: m.ativo !== false,
      nome: p.name || 'Sem nome', primeiro: primeiroNome(p.name, p.nickname),
      meta_centavos: m.meta_centavos == null ? null : Number(m.meta_centavos),
      meta_qtd: m.meta_qtd == null ? null : Number(m.meta_qtd),
      foto_v: Number(m.foto_v) || 0, updated_at: m.updated_at
    };
  }).sort(function (a, b) { return a.primeiro.localeCompare(b.primeiro, 'pt-BR'); });
}

// usuario logado → colaborador vinculado → lugar dele na equipe
async function membroDoUsuario(usuario) {
  if (!usuario || !usuario.collaborator_id) return null;
  try {
    const m = await db.selectOne('gm_time', {
      collaborator_id: 'eq.' + usuario.collaborator_id, ativo: 'is.true', select: COLUNAS_TIME
    });
    return m ? { id: m.id, funcao: m.funcao, collaborator_id: m.collaborator_id } : null;
  } catch (e) { return null; }      // tabela ainda nao migrada: ninguem e membro
}

async function fotos() {
  const linhas = await db.select('gm_time', { ativo: 'is.true', foto: 'not.is.null', select: 'id,foto,foto_v' });
  return linhas.map(function (m) { return { id: m.id, foto: m.foto, foto_v: Number(m.foto_v) || 0 }; });
}

function fotoValida(f) {
  if (typeof f !== 'string' || !f) return false;
  if (f.length > FOTO_MAX) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f);
}

async function salvaMembro(body) {
  body = body || {};
  const id = limpa(body.id, 60);
  const atual = id ? await db.selectOne('gm_time', { id: 'eq.' + id, select: COLUNAS_TIME }) : null;
  if (id && !atual) return { erro: 'Pessoa da equipe não encontrada.', status: 404 };

  const patch = { updated_at: new Date().toISOString() };

  if (!atual) {
    const colab = limpa(body.collaborator_id, 60);
    if (!colab) return { erro: 'Escolha a pessoa na lista de colaboradores.' };
    const pessoa = await db.selectOne('collaborators', { id: 'eq.' + colab, select: 'id,name,active' });
    if (!pessoa) return { erro: 'Colaborador não encontrado.', status: 404 };
    const ja = await db.selectOne('gm_time', { collaborator_id: 'eq.' + colab, select: 'id,ativo' });
    if (ja) return { erro: 'Essa pessoa já está na equipe' + (ja.ativo === false ? ' (desativada — reative em vez de criar outra).' : '.') };
    patch.collaborator_id = colab;
  }

  if (!atual || body.funcao !== undefined) {
    const f = String(body.funcao || '').toLowerCase();
    if (FUNCOES.indexOf(f) < 0) return { erro: 'Escolha se a pessoa é Closer ou SDR.' };
    patch.funcao = f;
  }
  if (body.ativo !== undefined) patch.ativo = body.ativo !== false;

  // Meta do closer e dinheiro; meta do SDR e quantidade. Vazio = sem meta.
  if (body.meta !== undefined) {
    if (body.meta === null || String(body.meta).trim() === '') patch.meta_centavos = null;
    else {
      const c = meta.centavosDe(body.meta);
      if (c === null || c < 0) return { erro: 'Não entendi a meta. Escreva assim: 50.000,00' };
      if (c > meta.TETO_CENTAVOS) return { erro: 'Essa meta passa de R$ 10 milhões. Confira se não sobrou um zero.' };
      patch.meta_centavos = c;
    }
  }
  if (body.meta_qtd !== undefined) {
    if (body.meta_qtd === null || String(body.meta_qtd).trim() === '') patch.meta_qtd = null;
    else {
      const n = Number(String(body.meta_qtd).trim());
      if (!Number.isInteger(n) || n < 0 || n > 100000) return { erro: 'A meta do SDR é um número inteiro (ex.: 40).' };
      patch.meta_qtd = n;
    }
  }
  if (body.foto !== undefined) {
    if (body.foto === null || body.foto === '') patch.foto = null;
    else if (!fotoValida(body.foto)) return { erro: 'Não consegui usar essa foto. Tente outra imagem (JPG ou PNG).' };
    else patch.foto = body.foto;
    patch.foto_v = Date.now();
  }

  const linha = atual
    ? await db.update('gm_time', patch, { id: 'eq.' + atual.id })
    : await db.insert('gm_time', patch);
  await meta.avisa('gm_equipe');
  return { id: (linha && linha.id) || (atual && atual.id) };
}

/* ---------------- leituras do mes ---------------- */

async function vendasDoMes(mes) {
  const fim = meta.inicioDoProximo(mes);
  const linhas = await db.select('meta_lancamentos', {
    excluido_em: 'is.null', closer_id: 'not.is.null', created_at: 'gte.' + meta.inicioDoMes(mes),
    select: 'id,closer_id,sdr_id,reuniao_id,lead_id,cliente,servico,valor_centavos,observacao,created_at,updated_at',
    order: 'created_at.desc'
  });
  const limite = new Date(fim).getTime();
  return linhas.filter(function (v) { return new Date(v.created_at).getTime() < limite; });
}

async function reunioesEntre(inicioIso, fimIso, extra) {
  const q = Object.assign({ inicio: 'gte.' + inicioIso, select: '*', order: 'inicio.asc' }, extra || {});
  const linhas = await db.select('cm_reunioes', q);
  const fim = new Date(fimIso).getTime();
  return linhas.filter(function (r) { return new Date(r.inicio).getTime() < fim; });
}

/* ---------------- O PLACAR ---------------- */

async function placar(params, opts) {
  opts = opts || {};
  const mes = meta.mesDe(params);
  const [cfg, time, vendas, reunioes] = await Promise.all([
    config(), equipe(), vendasDoMes(mes),
    reunioesEntre(meta.inicioDoMes(mes), meta.inicioDoProximo(mes))
  ]);

  // O SELO: um resumo curtinho de tudo que entra na conta. Se a tela
  // ja tem o mesmo selo, o servidor responde "igual" e nao manda nada.
  const selo = crypto.createHash('sha1').update(JSON.stringify([
    mes, cfg.sdr_metrica,
    time.map(function (m) { return [m.id, m.funcao, m.primeiro, m.meta_centavos, m.meta_qtd, m.foto_v]; }),
    vendas.map(function (v) { return [v.id, v.closer_id, v.valor_centavos]; }),
    reunioes.map(function (r) { return [r.id, r.closer_id, r.sdr_id, r.status]; })
  ])).digest('hex').slice(0, 16);
  if (opts.selo && opts.selo === selo) return { igual: true, selo: selo };

  const closers = time.filter(function (m) { return m.funcao === 'closer'; }).map(function (m) {
    const minhas = vendas.filter(function (v) { return v.closer_id === m.id; });
    const vendido = minhas.reduce(function (s, v) { return s + (Number(v.valor_centavos) || 0); }, 0);
    const feitas = reunioes.filter(function (r) { return r.closer_id === m.id && r.status === 'realizada'; }).length;
    return {
      id: m.id, nome: m.nome, primeiro: m.primeiro, foto_v: m.foto_v,
      meta_centavos: m.meta_centavos, vendido_centavos: vendido, vendas: minhas.length,
      ticket_centavos: minhas.length ? Math.round(vendido / minhas.length) : null,
      reunioes: feitas,
      conversao: pct(minhas.length, feitas),
      pct: m.meta_centavos ? pct(vendido, m.meta_centavos) : null
    };
  });

  const sdrs = time.filter(function (m) { return m.funcao === 'sdr'; }).map(function (m) {
    const minhas = reunioes.filter(function (r) { return r.sdr_id === m.id; });
    const agendadas = minhas.filter(function (r) { return r.status !== 'cancelada'; }).length;
    const realizadas = minhas.filter(function (r) { return r.status === 'realizada'; }).length;
    const faltas = minhas.filter(function (r) { return r.status === 'nao_compareceu'; }).length;
    const valor = cfg.sdr_metrica === 'realizadas' ? realizadas : agendadas;
    return {
      id: m.id, nome: m.nome, primeiro: m.primeiro, foto_v: m.foto_v,
      meta_qtd: m.meta_qtd, valor: valor,
      agendadas: agendadas, realizadas: realizadas, nao_compareceram: faltas,
      comparecimento: pct(realizadas, realizadas + faltas),
      pct: m.meta_qtd ? pct(valor, m.meta_qtd) : null
    };
  });

  return {
    mes: mes, mes_nome: meta.nomeDoMes(mes), mes_atual: mes === meta.hojeSP().slice(0, 7),
    closers: closers, sdrs: sdrs,
    sdr_metrica: cfg.sdr_metrica, sdr_metrica_nome: SDR_METRICAS_NOME[cfg.sdr_metrica],
    // as vendas mais recentes: e por elas que a tela sabe o que comemorar
    vendas_recentes: vendas.slice(0, 25).map(function (v) {
      return { id: v.id, closer_id: v.closer_id, valor_centavos: Number(v.valor_centavos) || 0, cliente: v.cliente, created_at: v.created_at };
    }),
    selo: selo, canal: meta.canalInfo()
  };
}

/* ---------------- A AGENDA COMERCIAL ---------------- */

// Reunioes de um mes, ja com o lead e os nomes. `filtro` limita a
// quem pode ver: { closer_id } ou { sdr_id } ou nada (gestor).
async function agenda(params, filtro) {
  const mes = meta.mesDe(params);
  filtro = filtro || {};
  const extra = {};
  if (filtro.closer_id) extra.closer_id = 'eq.' + filtro.closer_id;
  if (filtro.sdr_id) extra.sdr_id = 'eq.' + filtro.sdr_id;
  const [time, reunioes] = await Promise.all([
    equipe({ inativos: true }),
    reunioesEntre(meta.inicioDoMes(mes), meta.inicioDoProximo(mes), extra)
  ]);
  const nomes = {}; time.forEach(function (m) { nomes[m.id] = m.primeiro; });

  const leadIds = reunioes.map(function (r) { return r.lead_id; });
  const leads = leadIds.length
    ? await db.select('cm_leads', { id: 'in.(' + leadIds.join(',') + ')', select: '*' }) : [];
  const leadPor = {}; leads.forEach(function (l) { leadPor[l.id] = l; });

  const ids = reunioes.map(function (r) { return r.id; });
  const vendas = ids.length ? await db.select('meta_lancamentos', {
    reuniao_id: 'in.(' + ids.join(',') + ')', excluido_em: 'is.null', select: 'id,reuniao_id,valor_centavos'
  }) : [];
  const vendaPor = {}; vendas.forEach(function (v) { vendaPor[v.reuniao_id] = v; });

  const agora = Date.now();
  return {
    mes: mes, mes_nome: meta.nomeDoMes(mes),
    reunioes: reunioes.map(function (r) {
      const l = leadPor[r.lead_id] || {};
      const quando = relogio(r.inicio);
      const v = vendaPor[r.id];
      return {
        id: r.id, inicio: r.inicio, data: quando.data, hora: quando.hora, duracao_min: r.duracao_min,
        status: r.status, status_nome: STATUS_NOME[r.status] || r.status,
        // "atrasada" nao e status: e a hora que passou sem ninguem dizer o que houve
        atrasada: r.status === 'agendada' && new Date(r.inicio).getTime() + r.duracao_min * 60000 < agora,
        reagendada: Number(r.reagendada) || 0,
        closer_id: r.closer_id, closer: nomes[r.closer_id] || '—',
        sdr_id: r.sdr_id, sdr: r.sdr_id ? (nomes[r.sdr_id] || '—') : '',
        lead: { id: l.id, nome: l.nome || '—', telefone: l.telefone || '', instagram: l.instagram || '', cnpj: l.cnpj || '', observacao: l.observacao || '' },
        venda: v ? { id: v.id, valor_centavos: Number(v.valor_centavos) || 0 } : null
      };
    })
  };
}

// Dois intervalos se encostam? [a, a+da) e [b, b+db), em minutos do dia.
function bate(aIni, aDur, bIni, bDur) { return aIni < bIni + bDur && bIni < aIni + aDur; }

/* ------------------------------------------------------------
   QUEM ESTA LIVRE?
   Olha a MESMA agenda (cm_reunioes) — nao existe agenda paralela.
   Ocupa o horario toda reuniao agendada ou realizada do closer.

   A recomendacao: entre os livres, vem primeiro quem tem MENOS
   reunioes no dia; no empate, quem tem menos no mes. Assim os
   leads se espalham, em vez de irem sempre para a mesma pessoa.

   Ninguem livre? Para cada closer, o horario livre mais perto do
   pedido (no mesmo dia e, se o dia lotou, nos seguintes).
   ------------------------------------------------------------ */
async function disponibilidade(body) {
  body = body || {};
  const quando = instante(body.data, body.hora);
  if (!quando) return { erro: 'Diga a data e o horário que o lead quer (ex.: 03/12 às 11:00).' };
  if (quando.getTime() < Date.now() - 60000) return { erro: 'Esse horário já passou. Escolha um horário daqui para frente.' };

  const cfg = await config();
  const dur = cfg.duracao_min;
  const pedido = relogio(quando);
  if (pedido.minutos < DIA_INICIO || pedido.minutos + dur > DIA_FIM) {
    return { erro: 'A agenda comercial funciona das ' + horaDe(DIA_INICIO) + ' às ' + horaDe(DIA_FIM) + '. Escolha um horário dentro desse período.' };
  }

  const closers = (await equipe()).filter(function (m) { return m.funcao === 'closer'; });
  if (!closers.length) return { erro: 'Ainda não há closer ativo na equipe. Peça ao gestor para cadastrar em Equipe e metas.' };

  // a agenda do dia pedido e dos 7 seguintes, de uma vez
  const de = instante(pedido.data, '00:00');
  const ate = new Date(de.getTime() + 8 * 86400000);
  const ocupadas = (await reunioesEntre(de.toISOString(), ate.toISOString()))
    .filter(function (r) { return (r.status === 'agendada' || r.status === 'realizada') && r.id !== body.ignorar; })
    .map(function (r) { const t = relogio(r.inicio); return { closer_id: r.closer_id, data: t.data, ini: t.minutos, dur: r.duracao_min }; });
  // a carga do mes, para o desempate
  const mes = pedido.data.slice(0, 7);
  const doMes = (await reunioesEntre(meta.inicioDoMes(mes), meta.inicioDoProximo(mes)))
    .filter(function (r) { return r.status !== 'cancelada'; });

  function livre(closerId, data, ini) {
    return !ocupadas.some(function (o) { return o.closer_id === closerId && o.data === data && bate(ini, dur, o.ini, o.dur); });
  }
  function carga(closerId, data) {
    return {
      dia: ocupadas.filter(function (o) { return o.closer_id === closerId && o.data === data; }).length,
      mes: doMes.filter(function (r) { return r.closer_id === closerId; }).length
    };
  }

  const exatos = closers.filter(function (c) { return livre(c.id, pedido.data, pedido.minutos); })
    .map(function (c) {
      const k = carga(c.id, pedido.data);
      return { closer_id: c.id, nome: c.primeiro, foto_v: c.foto_v, data: pedido.data, hora: pedido.hora, no_dia: k.dia, no_mes: k.mes };
    })
    .sort(function (a, b) { return a.no_dia - b.no_dia || a.no_mes - b.no_mes || a.nome.localeCompare(b.nome, 'pt-BR'); });
  if (exatos.length) exatos[0].recomendado = true;

  let proximos = [];
  if (!exatos.length) {
    const agoraSP = relogio(new Date());
    proximos = closers.map(function (c) {
      for (let d = 0; d < 8; d++) {
        const data = somaDias(pedido.data, d);
        // no dia pedido: do mais perto para o mais longe. Nos outros: do comeco do dia.
        const horarios = [];
        for (let m = DIA_INICIO; m + dur <= DIA_FIM; m += PASSO) horarios.push(m);
        if (d === 0) horarios.sort(function (a, b) { return Math.abs(a - pedido.minutos) - Math.abs(b - pedido.minutos) || a - b; });
        for (let i = 0; i < horarios.length; i++) {
          const m = horarios[i];
          if (data === agoraSP.data && m <= agoraSP.minutos) continue;       // ja passou
          if (data < agoraSP.data) continue;
          if (livre(c.id, data, m)) {
            return { closer_id: c.id, nome: c.primeiro, foto_v: c.foto_v, data: data, hora: horaDe(m),
              distancia: d * 1440 + Math.abs(m - pedido.minutos) };
          }
        }
      }
      return null;
    }).filter(Boolean).sort(function (a, b) { return a.distancia - b.distancia || a.nome.localeCompare(b.nome, 'pt-BR'); });
  }

  return { data: pedido.data, hora: pedido.hora, duracao_min: dur, exatos: exatos, proximos: proximos };
}

function leadValido(body) {
  const nome = limpa(body.nome, 120);
  if (!nome) return { erro: 'Diga o nome do lead.' };
  const fone = soNumeros(body.telefone);
  if (fone.length < 10 || fone.length > 13) return { erro: 'Confira o telefone do lead (com DDD).' };
  const cnpj = soNumeros(body.cnpj);
  if (cnpj && cnpj.length !== 14) return { erro: 'O CNPJ tem 14 números. Confira, ou deixe em branco.' };
  let insta = limpa(body.instagram, 60).replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@+/, '').replace(/\/.*$/, '');
  if (insta && !/^[A-Za-z0-9._]{1,30}$/.test(insta)) return { erro: 'Confira o Instagram do lead (só o @ dele).' };
  return {
    campos: {
      nome: nome, telefone: fone, instagram: insta || null, cnpj: cnpj || null,
      observacao: String(body.observacao == null ? '' : body.observacao).trim().slice(0, 400) || null
    }
  };
}

// Confere, NA HORA DE GRAVAR, se o closer continua livre. A tela ja
// mostrou os livres, mas entre mostrar e clicar outro SDR pode ter
// agendado o mesmo horario.
async function closerLivre(closerId, quando, ignorarId) {
  const r = await disponibilidade({ data: relogio(quando).data, hora: relogio(quando).hora, ignorar: ignorarId });
  if (r.erro) return r;
  const ok = r.exatos.some(function (x) { return x.closer_id === closerId; });
  return ok ? { ok: true, duracao_min: r.duracao_min }
    : { erro: 'Esse horário acabou de ser ocupado na agenda desse closer. Veja os horários livres de novo.', status: 409 };
}

/* SDR escolheu closer + horario: nasce o lead e a reuniao.
   `autor` = { gestor, membro, sessao } */
async function agendar(body, autor) {
  body = body || {};
  const v = leadValido(body);
  if (v.erro) return { erro: v.erro };

  const quando = instante(body.data, body.hora);
  if (!quando) return { erro: 'Diga a data e o horário da reunião.' };

  // QUEM e o SDR: o proprio usuario, se ele for SDR. O gestor pode
  // agendar em nome de um SDR (ou sem SDR nenhum).
  let sdrId = null;
  if (autor.membro && autor.membro.funcao === 'sdr') sdrId = autor.membro.id;
  else if (autor.gestor) {
    sdrId = limpa(body.sdr_id, 60) || null;
    if (sdrId) {
      const s = await db.selectOne('gm_time', { id: 'eq.' + sdrId, ativo: 'is.true', select: 'id,funcao' });
      if (!s || s.funcao !== 'sdr') return { erro: 'SDR não encontrado na equipe.' };
    }
  } else return { erro: 'Só SDR (ou o gestor) cadastra lead e agenda reunião.', status: 403 };

  const closerId = limpa(body.closer_id, 60);
  const closer = closerId ? await db.selectOne('gm_time', { id: 'eq.' + closerId, ativo: 'is.true', select: 'id,funcao' }) : null;
  if (!closer || closer.funcao !== 'closer') return { erro: 'Escolha o closer que vai atender.' };

  const livre = await closerLivre(closerId, quando, null);
  if (livre.erro) return livre;

  const uid = (autor.sessao && autor.sessao.uid) || null;
  const lead = await db.insert('cm_leads', Object.assign({}, v.campos, { sdr_id: sdrId, criado_por: uid }));
  const reuniao = await db.insert('cm_reunioes', {
    lead_id: lead.id, sdr_id: sdrId, closer_id: closerId,
    inicio: quando.toISOString(), duracao_min: livre.duracao_min, status: 'agendada', criado_por: uid
  });
  await meta.avisa('gm_reuniao');
  return { lead_id: lead.id, reuniao_id: reuniao.id };
}

function podeMexerNaReuniao(r, autor, como) {
  if (autor.gestor) return true;
  const m = autor.membro;
  if (!m) return false;
  if (como === 'desfecho') return m.id === r.closer_id;            // so o closer diz se aconteceu
  return m.id === r.sdr_id || m.id === r.closer_id;                // remarcar/cancelar: os dois lados
}

async function reagendar(body, autor) {
  body = body || {};
  const r = await db.selectOne('cm_reunioes', { id: 'eq.' + limpa(body.id, 60), select: '*' });
  if (!r) return { erro: 'Reunião não encontrada.', status: 404 };
  if (!podeMexerNaReuniao(r, autor, 'remarcar')) return { erro: 'Essa reunião não é sua.', status: 403 };
  if (r.status === 'realizada') return { erro: 'Essa reunião já aconteceu. Para um novo encontro, agende outra.' };

  const quando = instante(body.data, body.hora);
  if (!quando) return { erro: 'Diga a nova data e o novo horário.' };
  const closerId = limpa(body.closer_id, 60) || r.closer_id;
  if (closerId !== r.closer_id) {
    const c = await db.selectOne('gm_time', { id: 'eq.' + closerId, ativo: 'is.true', select: 'id,funcao' });
    if (!c || c.funcao !== 'closer') return { erro: 'Closer não encontrado na equipe.' };
  }
  const livre = await closerLivre(closerId, quando, r.id);
  if (livre.erro) return livre;

  const agora = new Date().toISOString();
  await db.update('cm_reunioes', {
    inicio: quando.toISOString(), closer_id: closerId, duracao_min: livre.duracao_min,
    status: 'agendada', status_em: agora, reagendada: (Number(r.reagendada) || 0) + 1, updated_at: agora
  }, { id: 'eq.' + r.id });
  await meta.avisa('gm_reuniao');
  return { ok: true };
}

/* O QUE ACONTECEU COM A REUNIAO
   E este clique do closer que alimenta os dois lados ao mesmo tempo:
   "realizada" vira +1 reuniao do closer E +1 comparecimento do SDR —
   e o mesmo registro, ninguem lanca duas vezes. */
async function mudaStatus(body, autor) {
  body = body || {};
  const status = String(body.status || '');
  if (STATUS.indexOf(status) < 0) return { erro: 'Situação desconhecida.' };
  const r = await db.selectOne('cm_reunioes', { id: 'eq.' + limpa(body.id, 60), select: '*' });
  if (!r) return { erro: 'Reunião não encontrada.', status: 404 };

  const desfecho = status === 'realizada' || status === 'nao_compareceu';
  if (!podeMexerNaReuniao(r, autor, desfecho ? 'desfecho' : 'remarcar')) {
    return { erro: desfecho ? 'Só o closer da reunião (ou o gestor) diz se ela aconteceu.' : 'Essa reunião não é sua.', status: 403 };
  }
  // Nao da para "realizar" o que ainda nao comecou: o placar conta fato.
  if (desfecho && new Date(r.inicio).getTime() > Date.now() + 10 * 60000) {
    return { erro: 'Essa reunião ainda não começou. Marque o resultado depois do horário.' };
  }
  if (status === r.status) return { ok: true };

  const agora = new Date().toISOString();
  await db.update('cm_reunioes', { status: status, status_em: agora, updated_at: agora }, { id: 'eq.' + r.id });
  await meta.avisa('gm_reuniao');
  return { ok: true };
}

/* ---------------- A VENDA ---------------- */

async function registraVenda(body, autor) {
  body = body || {};
  // DE QUEM e a venda: do proprio closer logado. O gestor pode lancar
  // em nome de um closer (para corrigir um esquecimento).
  let closerId = null;
  if (autor.membro && autor.membro.funcao === 'closer') closerId = autor.membro.id;
  else if (autor.gestor) closerId = limpa(body.closer_id, 60) || null;
  if (!closerId) return { erro: autor.gestor ? 'Escolha de qual closer é a venda.' : 'Só closer registra venda.', status: autor.gestor ? 400 : 403 };

  const time = await equipe();
  const closer = time.filter(function (m) { return m.id === closerId && m.funcao === 'closer'; })[0];
  if (!closer) return { erro: 'Closer não encontrado na equipe.' };

  // Veio de uma reuniao? Entao a venda ja nasce sabendo o SDR e o lead.
  const vinculos = { closer_id: closerId, sdr_id: null, reuniao_id: null, lead_id: null };
  const reuniaoId = limpa(body.reuniao_id, 60);
  if (reuniaoId) {
    const r = await db.selectOne('cm_reunioes', { id: 'eq.' + reuniaoId, select: 'id,closer_id,sdr_id,lead_id,status' });
    if (!r || r.closer_id !== closerId) return { erro: 'Essa reunião não é desse closer.' };
    if (r.status !== 'realizada') return { erro: 'Marque a reunião como realizada antes de ligar a venda a ela.' };
    const ja = await db.selectOne('meta_lancamentos', { reuniao_id: 'eq.' + r.id, excluido_em: 'is.null', select: 'id' });
    if (ja) return { erro: 'Essa reunião já tem uma venda registrada.' };
    vinculos.reuniao_id = r.id; vinculos.sdr_id = r.sdr_id || null; vinculos.lead_id = r.lead_id || null;
  }

  // O ticket medio NAO vem daqui: o closer informa so o valor desta venda.
  const r = await meta.cria({
    tipo: 'comercial', responsavel: closer.primeiro, cliente: body.cliente,
    servico: body.servico, valor: body.valor, observacao: body.observacao
  }, autor.sessao, vinculos);
  if (r.erro) return r;
  return { venda: r.lancamento };
}

async function excluiVenda(id, autor) {
  const v = await db.selectOne('meta_lancamentos', { id: 'eq.' + limpa(id, 60), select: 'id,closer_id,excluido_em' });
  if (!v || v.excluido_em || !v.closer_id) return { erro: 'Venda não encontrada.', status: 404 };
  const minha = autor.membro && autor.membro.id === v.closer_id;
  if (!autor.gestor && !minha) return { erro: 'Essa venda não é sua.', status: 403 };
  return meta.exclui(v.id, autor.sessao);
}

// As vendas de um closer no mes (o historico do Dash).
async function vendasDoCloser(closerId, params) {
  const mes = meta.mesDe(params);
  return (await vendasDoMes(mes)).filter(function (v) { return !closerId || v.closer_id === closerId; })
    .map(function (v) {
      return { id: v.id, closer_id: v.closer_id, cliente: v.cliente, servico: v.servico || '', observacao: v.observacao || '',
        valor_centavos: Number(v.valor_centavos) || 0, created_at: v.created_at, reuniao_id: v.reuniao_id || null };
    });
}

module.exports = {
  FUNCOES, FUNCOES_NOME, STATUS, STATUS_NOME, SDR_METRICAS, SDR_METRICAS_NOME,
  DIA_INICIO, DIA_FIM, PASSO, primeiroNome, pct, instante, relogio, horaDe, bate, fotoValida, leadValido,
  config, salvaConfig, equipe, membroDoUsuario, fotos, salvaMembro,
  placar, agenda, disponibilidade, agendar, reagendar, mudaStatus,
  registraVenda, excluiVenda, vendasDoCloser
};
