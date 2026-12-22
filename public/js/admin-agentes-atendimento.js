/* ============================================================
   AGENTES DE IA — etapa 2: a tela de ATENDIMENTO
   ------------------------------------------------------------
   O que o time está atendendo nos grupos:
     * o interruptor geral (só o Dono) e a situação de cada cliente
       (ligado, pausado, o que o agente vai fazer e quando);
     * os pedidos, com situação e responsável;
     * dentro de cada pedido, a CONVERSA INTERNA dos agentes — em
       formato de celular — e a conversa do grupo com o cliente.
   A tela só mostra e manda ligar/pausar/encerrar. Quem responde o
   cliente é o servidor (api/_lib/ia-atendimento.js), na hora marcada.
   Usa os ajudantes de admin-agentes.js (IA, iaGaveta, iaAvatar…).
   ============================================================ */
const IAA = { d: null, selo: '', filtro: 'abertos', relogio: null, seq: 0, aberto: null };

(function iaaEstilo() {
  if (document.getElementById('iaa-estilo')) return;
  const e = document.createElement('style');
  e.id = 'iaa-estilo';
  e.textContent =
    '.iaa-geral{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:16px 0 18px;padding:14px 16px;border-radius:16px;background:var(--surface);border:1px solid var(--hairline)}' +
    '.iaa-geral .l{flex:1;min-width:220px}.iaa-geral .l b{display:block;font-size:16px;font-weight:650;letter-spacing:-.01em}.iaa-geral .l span{font-size:13px;color:var(--label-2)}' +
    '.iaa-luz{flex:none;width:12px;height:12px;border-radius:50%;background:var(--label-3)}.iaa-luz.on{background:var(--green);box-shadow:0 0 0 4px var(--green-tint)}' +
    '.iaa-sec{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:22px 0 10px}.iaa-sec h2{margin:0;font-size:17px;font-weight:650;letter-spacing:-.015em;flex:1}' +
    '.iaa-cli{display:grid;gap:8px}.iaa-c{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,2fr) auto;gap:12px;align-items:center;padding:12px 14px;border:1px solid var(--hairline);border-radius:14px;background:var(--surface)}' +
    '.iaa-c .n{font-size:14.5px;font-weight:600;overflow-wrap:anywhere}.iaa-c .s{font-size:12.5px;color:var(--label-2);margin-top:2px;overflow-wrap:anywhere}.iaa-c .t{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}' +
    '.iaa-c .p{font-size:13px;color:var(--label-2);overflow-wrap:anywhere}.iaa-c .p b{color:var(--label);font-weight:600}.iaa-c .f{font-size:12.5px;color:var(--red-soft);margin-top:4px;overflow-wrap:anywhere}' +
    '.iaa-c .a{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}' +
    '.iaa-ped{display:grid;gap:8px;margin-bottom:44px}.iaa-p{appearance:none;font:inherit;color:inherit;text-align:left;display:grid;grid-template-columns:54px minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 14px;border:1px solid var(--hairline);border-radius:14px;background:var(--surface);cursor:pointer;transition:border-color .15s ease,box-shadow .15s ease}' +
    '.iaa-p:hover{border-color:var(--hairline-strong);box-shadow:var(--shadow-2)}.iaa-p:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    '.iaa-p .no{font-size:15px;font-weight:650;color:var(--label-2);font-variant-numeric:tabular-nums}.iaa-p .n{font-size:14.5px;font-weight:600;overflow-wrap:anywhere}.iaa-p .s{font-size:12.5px;color:var(--label-2);margin-top:2px;overflow-wrap:anywhere}' +
    '.iaa-p .t{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end}' +
    // o celular com a conversa interna
    '.iaa-cel{width:min(360px,100%);margin:4px auto 0;border-radius:34px;padding:10px;background:#0b0d14;border:1px solid var(--hairline-strong);box-shadow:var(--shadow-3)}' +
    '.iaa-tela{border-radius:26px;overflow:hidden;background:#0f1a17;display:flex;flex-direction:column;height:min(560px,64vh)}' +
    '.iaa-barra{display:flex;gap:10px;align-items:center;padding:12px 14px;background:#17241f;color:#e8f1ec}.iaa-barra b{display:block;font-size:14px;font-weight:600}.iaa-barra small{display:block;font-size:11.5px;opacity:.7}' +
    '.iaa-barra .g{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#25d366;color:#06240f;font-weight:700;font-size:13px}' +
    '.iaa-chat{flex:1;overflow-y:auto;padding:12px 10px;display:flex;flex-direction:column;gap:8px}' +
    '.iaa-b{max-width:84%;padding:7px 10px 6px;border-radius:12px;font-size:13.5px;line-height:1.4;color:#e8f1ec;background:#1f2c27;align-self:flex-start;border-top-left-radius:4px;overflow-wrap:anywhere;white-space:pre-wrap}' +
    '.iaa-b.dir{align-self:flex-end;background:#0b5c45;border-top-left-radius:12px;border-top-right-radius:4px}.iaa-b.meio{align-self:center;background:#2a2f3a;font-size:12.5px;text-align:center;border-radius:10px}' +
    '.iaa-b .q{display:block;font-size:11.5px;font-weight:650;margin-bottom:2px;color:#7fd1b0}.iaa-b.dir .q{color:#b6f0d6}.iaa-b .q i{font-style:normal;font-weight:500;opacity:.75}.iaa-b .h{display:block;font-size:10.5px;opacity:.6;text-align:right;margin-top:2px}' +
    '.iaa-vz{margin:auto;color:#8fa39a;font-size:13px;text-align:center;padding:0 18px}' +
    '.iaa-det{display:grid;gap:8px}.iaa-det div{display:flex;gap:12px;justify-content:space-between;padding:9px 12px;border:1px solid var(--hairline);border-radius:10px;font-size:13.5px}.iaa-det div span:first-child{color:var(--label-2);flex:none}.iaa-det div span:last-child{text-align:right;overflow-wrap:anywhere}' +
    '@media (max-width:860px){.iaa-c{grid-template-columns:1fr}.iaa-c .a{justify-content:flex-start}.iaa-p{grid-template-columns:40px minmax(0,1fr)}.iaa-p .t{grid-column:1/-1;justify-content:flex-start}}' +
    '@media (prefers-reduced-motion:reduce){.iaa-p{transition:none}}';
  document.head.appendChild(e);
})();

function iaaHora(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : ''; }
function iaaQuando(iso) {
  if (!iso) return '';
  const d = new Date(iso), hoje = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }), dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return (dia === hoje ? 'hoje' : dia.slice(0, 5)) + ' às ' + iaaHora(iso);
}
function iaaHa(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'agora há pouco' : (m < 60 ? 'há ' + m + ' min' : (m < 1440 ? 'há ' + Math.round(m / 60) + ' h' : 'há ' + Math.round(m / 1440) + ' d'));
}
const IAA_COR = { com_head: 'tag-azul', em_producao: 'tag-roxo', aguardando_cliente: 'tag-ambar', escalada: 'tag-vermelho', encerrada: '' };

async function carregaIaAtendimento() {
  const el = document.getElementById('ia-atendimento');
  if (!el) return;
  el.innerHTML = '<div class="loading-page">Carregando…</div>';
  IAA.selo = '';
  if (!IAA.relogio) IAA.relogio = setInterval(function () {
    if (document.hidden || !iaVisivel('iaatendimento') || document.getElementById('ia-mfundo')) return;
    if (document.getElementById('ia-gv')) { if (IAA.aberto) IAA.aberto(false); return; }      // com a ficha aberta, atualiza a conversa dela
    iaaPainel(false);
  }, 10000);
  await iaaPainel(true);
}
async function iaaPainel(forca) {
  const el = document.getElementById('ia-atendimento');
  if (!el) return;
  const pedido = ++IAA.seq;
  let d;
  try { d = await apiCm('ia_atd_painel'); } catch (e) { if (forca) iaErro(el, e); return; }
  if (pedido !== IAA.seq) return;
  const selo = JSON.stringify([d.ligado, d.aberto_agora, d.clientes, d.pedidos, d.avisar, IAA.filtro]);
  if (!forca && selo === IAA.selo) return;
  IAA.selo = selo; IAA.d = d;
  const pode = d.pode_mexer, abertos = d.pedidos.filter(function (p) { return p.status !== 'encerrada'; }), lista = IAA.filtro === 'abertos' ? abertos : d.pedidos.filter(function (p) { return p.status === 'encerrada'; });
  const sub = d.ligado ? (d.aberto_agora ? 'O time está lendo os grupos ligados e respondendo.' : 'Fora do horário de atendimento. Abre ' + iaaQuando(d.abre_em) + '.') : 'Desligado: nenhum agente responde, em nenhum grupo.';
  el.innerHTML = '<div class="iaa-geral"><span class="iaa-luz' + (d.ligado ? ' on' : '') + '" aria-hidden="true"></span><div class="l"><b id="iaa-estado">Atendimento automático ' + (d.ligado ? 'ligado' : 'desligado') + '</b><span>' + esc(sub) + '</span></div>' +
    (d.dono ? '<button class="btn btn-sm' + (d.ligado ? ' btn-ghost' : '') + '" id="iaa-liga">' + (d.ligado ? 'Desligar tudo' : 'Ligar o atendimento') + '</button>' : '') + '</div>' +
    (d.ia ? '' : '<div class="alert alert-aviso" style="margin-bottom:12px">A inteligência artificial ainda não está configurada (ANTHROPIC_API_KEY na Vercel). Sem ela o time não responde.</div>') +
    (d.avisar.tem ? '' : '<div class="alert alert-aviso" style="margin-bottom:12px">Ninguém está cadastrado para ser avisado nos assuntos delicados e nos pedidos de criação. Preencha em Agentes de IA → Regras.</div>') +
    '<p class="ia-nota" style="margin-bottom:0">Nesta fase o time conversa, registra os pedidos e os distribui. <strong>Ainda não cria arte nem vídeo sozinho</strong>: pedido de criação fica “Em produção” e ' + (d.avisar.tem ? esc(d.avisar.nome || 'a pessoa cadastrada') + ' é avisado(a)' : 'ninguém é avisado, por enquanto') + '.</p>' +
    '<div class="iaa-sec"><h2>Clientes</h2></div><div class="iaa-cli">' + (d.clientes.length ? d.clientes.map(function (c) {
      const estado = !c.pronto ? ['Falta preparar', 'tag-ambar'] : (c.pausado ? ['Pausado', 'tag-vermelho'] : (c.atendimento ? ['Ligado', 'tag-verde'] : ['Desligado', '']));
      const prox = c.proxima ? (c.proxima.agora ? '<b>' + esc(c.proxima.quem ? c.proxima.quem.nome : 'O time') + '</b> está trabalhando agora' : '<b>' + esc(c.proxima.quem ? c.proxima.quem.nome : 'O time') + '</b> vai ' + esc(c.proxima.tarefa) + ' ' + iaaQuando(c.proxima.quando))
        : (c.atendimento && !c.pausado ? (d.ligado ? 'Nada na fila: o time responde quando o cliente escrever.' : 'Esperando o atendimento geral ser ligado.') : (c.pausado ? 'Pausado por ' + esc(c.pausado_por || 'alguém da Start') + ': o time não responde.' : ''));
      return '<div class="iaa-c" data-cli="' + c.id + '"><div><div class="n">' + esc(c.nome) + '</div><div class="s">' + (c.grupo_nome ? esc(c.grupo_nome) : 'Sem grupo') + '</div><div class="t"><span class="tag ' + estado[1] + '">' + estado[0] + '</span>' +
        (c.nao_lidas ? '<span class="tag tag-azul">' + c.nao_lidas + (c.nao_lidas === 1 ? ' mensagem sem resposta' : ' mensagens sem resposta') + '</span>' : '') + '</div></div>' +
        '<div><div class="p">' + prox + '</div>' + c.falhas.map(function (f) { return '<div class="f">Não consegui ' + esc(f.tarefa) + ': ' + esc(f.erro) + '</div>'; }).join('') + '</div>' +
        '<div class="a">' + (c.grupo_nome ? '<button class="ia-mini" data-a="grupo">Ver o grupo</button>' : '') +
        (pode && c.pronto ? (c.atendimento ? '<button class="ia-mini" data-a="' + (c.pausado ? 'retoma' : 'pausa') + '">' + (c.pausado ? 'Retomar' : 'Pausar') + '</button><button class="ia-mini perigo" data-a="desliga">Desligar</button>' : '<button class="ia-mini" data-a="liga">Ligar</button>') : '') + '</div></div>';
    }).join('') : '<div class="ia-vazio">Nenhum cliente ainda. Cadastre em Agentes de IA → Clientes.</div>') + '</div>' +
    '<div class="iaa-sec"><h2>Pedidos</h2><div class="segmented" id="iaa-filtro"><button data-f="abertos"' + (IAA.filtro === 'abertos' ? ' class="on"' : '') + '>Abertos (' + abertos.length + ')</button><button data-f="encerrados"' + (IAA.filtro === 'encerrados' ? ' class="on"' : '') + '>Encerrados</button></div></div>' +
    (d.cortado ? '<div class="alert alert-aviso" style="margin-bottom:10px">Há mais pedidos abertos do que a tela mostra de uma vez (300).</div>' : '') +
    '<div class="iaa-ped">' + (lista.length ? lista.map(function (p) {
      return '<button class="iaa-p" data-ped="' + p.id + '"><span class="no">nº ' + p.numero + '</span><span><span class="n">' + esc(p.titulo) + '</span><span class="s" style="display:block">' + esc(p.cliente_nome) + ' · ' + (p.status === 'encerrada' ? 'encerrado ' + iaaHa(p.encerrado_em || p.atualizado_em) + (p.encerrado_por ? ' por ' + esc(p.encerrado_por) : '') : 'atualizado ' + iaaHa(p.atualizado_em)) + (p.responsavel_nome ? ' · com ' + esc(p.responsavel_nome) : '') + '</span></span>' +
        '<span class="t">' + (p.delicado ? '<span class="tag tag-vermelho">Delicado</span>' : '') + '<span class="tag">' + esc(p.tipo_nome) + '</span><span class="tag ' + (IAA_COR[p.status] || '') + '">' + esc(p.status_nome) + '</span></span></button>';
    }).join('') : '<div class="ia-vazio">' + (IAA.filtro === 'abertos' ? 'Nenhum pedido em aberto.' : 'Nenhum pedido encerrado nos últimos 7 dias.') + '</div>') + '</div>';
  await iaCarregaFotos(d.agentes);
  el.querySelectorAll('#iaa-filtro button').forEach(function (b) { b.addEventListener('click', function () { IAA.filtro = b.dataset.f; iaaPainel(true); }); });
  el.querySelectorAll('[data-ped]').forEach(function (b) { b.addEventListener('click', function () { iaaAbrePedido(b.dataset.ped); }); });
  const liga = document.getElementById('iaa-liga');
  if (liga) liga.addEventListener('click', async function () {
    if (d.ligado ? !confirm('Desligar o atendimento automático em todos os grupos? Ninguém do time responde até você ligar de novo.') : !confirm('Ligar o atendimento automático? Os agentes passam a responder de verdade nos grupos que estiverem ligados.')) return;
    liga.disabled = true;
    try {
      const r = await apiCm('ia_atd_ligar', { body: { ligado: !d.ligado } }), falhou = (r.avisos || []).filter(function (a) { return !a.ok; });
      toast(r.ligado ? (falhou.length ? 'Ligado, mas ' + falhou.map(function (a) { return a.agente; }).join(', ') + ' não confirmou o aviso de mensagens' : 'Atendimento ligado') : 'Atendimento desligado', falhou.length > 0);
    } catch (e) { toast(e.message, true); }
    iaaPainel(true);
  });
  el.querySelectorAll('.iaa-c [data-a]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const c = d.clientes.filter(function (x) { return x.id === b.closest('[data-cli]').dataset.cli; })[0], a = b.dataset.a;
      if (a === 'grupo') return iaaAbreGrupo(c.id);
      try {
        if (a === 'liga') { await apiCm('ia_atd_cliente', { body: { id: c.id, atendimento: true } }); toast('O time passa a atender ' + c.nome); }
        if (a === 'desliga') { if (!confirm('Desligar o atendimento de ' + c.nome + '? O time para de responder neste grupo.')) return; await apiCm('ia_atd_cliente', { body: { id: c.id, atendimento: false } }); toast('Atendimento de ' + c.nome + ' desligado'); }
        if (a === 'pausa') { await apiCm('ia_atd_pausar', { body: { id: c.id, pausado: true } }); toast('Pausado: agora quem fala neste grupo é você'); }
        if (a === 'retoma') { await apiCm('ia_atd_pausar', { body: { id: c.id, pausado: false } }); toast('Retomado: o time volta a responder'); }
      } catch (e) { toast(e.message, true); }
      iaaPainel(true);
    });
  });
}
function iaaBolhasGrupo(grupo) {
  return grupo.length ? grupo.map(function (m) {
    return '<div class="iaa-b' + (m.autor === 'agente' ? ' dir' : '') + '"><span class="q">' + esc(m.nome) + (m.autor === 'equipe' ? ' <i>· Start</i>' : (m.autor === 'cliente' ? ' <i>· cliente</i>' : '')) + '</span>' + esc(m.texto) + '<span class="h">' + iaaHora(m.quando) + '</span></div>';
  }).join('') : '<div class="iaa-vz">Nenhuma mensagem registrada neste grupo ainda.</div>';
}
function iaaCelular(titulo, subtitulo, bolhas) {
  return '<div class="iaa-cel"><div class="iaa-tela"><div class="iaa-barra"><span class="g" aria-hidden="true">SD</span><div><b>' + esc(titulo) + '</b><small>' + esc(subtitulo) + '</small></div></div><div class="iaa-chat" id="iaa-chat">' + bolhas + '</div></div></div>';
}
function iaaDesce() { const c = document.getElementById('iaa-chat'); if (c) c.scrollTop = c.scrollHeight; }
async function iaaAbrePedido(id) {
  let f, visto = '';
  const busca = async function () { f = await apiCm('ia_atd_pedido', { params: { id: id } }); };
  try { await busca(); } catch (e) { toast(e.message, true); return; }
  const head = (IAA.d ? IAA.d.agentes : []).filter(function (a) { return a.funcao === 'head'; })[0];
  const interna = function () {
    return f.interna.length ? f.interna.map(function (m) {
      return '<div class="iaa-b' + (head && m.de_id === head.id ? ' dir' : '') + '"><span class="q">' + esc(m.de_nome) + ' <i>· ' + esc(m.de_funcao) + (m.para_nome ? ' → ' + esc(m.para_nome) : '') + '</i></span>' + esc(m.texto) + '<span class="h">' + iaaHora(m.quando) + '</span></div>';
    }).join('') + (f.fila.filter(function (x) { return x.status !== 'falhou'; }).map(function (x) { return '<div class="iaa-b meio">O Head vai ' + esc(x.tarefa) + ' ' + iaaQuando(x.quando) + '</div>'; }).join(''))
      : '<div class="iaa-vz">Ainda não há conversa interna neste pedido.</div>';
  };
  const cab = function () { return '<div class="c"><h2>Pedido nº ' + f.pedido.numero + '</h2><div class="s">' + esc(f.pedido.cliente_nome) + ' · ' + esc(f.pedido.status_nome) + '</div></div>'; };
  const desenha = function (a, corpo) {
    if (a === 'interna') { corpo.innerHTML = '<p class="ia-nota" style="margin-bottom:10px">O que os agentes conversaram entre si sobre este pedido. O cliente não vê esta conversa.</p>' + iaaCelular('Time Start · interno', 'Pedido nº ' + f.pedido.numero + ' — ' + f.pedido.cliente_nome, interna()); iaaDesce(); return; }
    if (a === 'grupo') { corpo.innerHTML = '<p class="ia-nota" style="margin-bottom:10px">O que foi dito no grupo do cliente desde um pouco antes deste pedido.</p>' + iaaCelular(f.cliente ? (f.cliente.grupo_nome || f.cliente.nome) : 'Grupo', 'Grupo do cliente', iaaBolhasGrupo(f.grupo)); iaaDesce(); return; }
    const p = f.pedido, falhas = f.fila.filter(function (x) { return x.status === 'falhou'; });
    corpo.innerHTML = '<div class="ia-sec">' + esc(p.titulo) + '</div><p style="margin:0 0 14px;font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere">' + esc(p.resumo || 'Sem resumo.') + '</p>' +
      '<div class="iaa-det"><div><span>Situação</span><span><span class="tag ' + (IAA_COR[p.status] || '') + '">' + esc(p.status_nome) + '</span></span></div><div><span>Tipo</span><span>' + esc(p.tipo_nome) + (p.delicado ? ' · assunto delicado' : '') + '</span></div>' +
      '<div><span>Responsável</span><span>' + (p.responsavel_nome ? esc(p.responsavel_nome) : '—') + '</span></div><div><span>Aberto</span><span>' + esc(iaaQuando(p.aberto_em)) + '</span></div>' +
      '<div><span>Falas internas</span><span class="ia-num">' + p.falas_internas + '</span></div>' + (p.status === 'encerrada' ? '<div><span>Encerrado</span><span>' + esc(iaaQuando(p.encerrado_em)) + (p.encerrado_por ? ' por ' + esc(p.encerrado_por) : '') + '</span></div>' : '') + '</div>' +
      falhas.map(function (x) { return '<div class="alert alert-erro" style="margin-top:12px">Não consegui ' + esc(x.tarefa) + ': ' + esc(x.erro) + '</div>'; }).join('') +
      (p.status === 'em_producao' ? '<div class="alert alert-info" style="margin-top:12px">O time ainda não produz sozinho. Quando alguém da Start entregar ao cliente, encerre o pedido aqui.</div>' : '') +
      (IAA.d && IAA.d.pode_mexer && p.status !== 'encerrada' ? '<div class="ia-pe"><button class="btn btn-sm" id="iaa-enc">Encerrar o pedido</button></div>' : '');
    const enc = document.getElementById('iaa-enc');
    if (enc) enc.addEventListener('click', async function () {
      if (!confirm('Encerrar o pedido nº ' + p.numero + '? O time para de trabalhar nele.')) return;
      try { await apiCm('ia_atd_encerrar', { body: { id: p.id } }); toast('Pedido encerrado'); iaFechaGaveta(); } catch (e) { toast(e.message, true); }
    });
  };
  visto = JSON.stringify([f.interna.length, f.grupo.length, f.pedido.status, f.fila]);
  iaGaveta(cab(), [['interna', 'Conversa interna'], ['grupo', 'Grupo do cliente'], ['detalhes', 'Detalhes']], 'interna', desenha, function () { IAA.aberto = null; iaaPainel(true); });
  // enquanto a ficha está aberta, a conversa se atualiza sozinha (sem perder a aba em que a pessoa está)
  IAA.aberto = async function () {
    try { await busca(); } catch (e) { return; }
    const novo = JSON.stringify([f.interna.length, f.grupo.length, f.pedido.status, f.fila]);
    if (novo === visto || !IA.gaveta) return;
    visto = novo;
    const c = document.getElementById('ia-gv-cab'), x = c && c.querySelector('#ia-gv-x'); if (c) { c.innerHTML = cab(); c.appendChild(x); }
    desenha(IA.gaveta.aba, document.getElementById('ia-gv-corpo'));
  };
}
async function iaaAbreGrupo(id) {
  let f, visto = 0;
  const busca = async function () { f = await apiCm('ia_atd_grupo', { params: { id: id } }); };
  try { await busca(); } catch (e) { toast(e.message, true); return; }
  const desenha = function (a, corpo) { corpo.innerHTML = (f.cliente.pausado ? '<div class="alert alert-aviso" style="margin-bottom:12px">Atendimento pausado: o time não responde neste grupo.</div>' : '') + iaaCelular(f.cliente.grupo_nome || f.cliente.nome, 'Grupo do cliente', iaaBolhasGrupo(f.grupo)); iaaDesce(); };
  visto = f.grupo.length;
  iaGaveta('<div class="c"><h2>' + esc(f.cliente.nome) + '</h2><div class="s">' + esc(f.cliente.grupo_nome || '') + '</div></div>', [['grupo', 'Conversa do grupo']], 'grupo', desenha, function () { IAA.aberto = null; });
  IAA.aberto = async function () { try { await busca(); } catch (e) { return; } if (f.grupo.length === visto || !IA.gaveta) return; visto = f.grupo.length; desenha('grupo', document.getElementById('ia-gv-corpo')); };
}
