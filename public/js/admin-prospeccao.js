/* ============================================================
   PROSPECÇÃO — a base do módulo e a central de LEADS
   ------------------------------------------------------------
   Este arquivo cuida de:
     1. mostrar o menu "Prospecção" só para quem tem acesso;
     2. a página Leads: lista e quadro (Kanban) com as 14 etapas,
        pesquisa, filtros, páginas e mudança de etapa;
     3. a ficha lateral do lead: dados, responsável, autorização
        de contato, listas, anotações, histórico e bloqueio.
   As listas, segmentos, lista de bloqueio e permissões ficam no
   admin-prospeccao-listas.js. As regras moram no servidor
   (api/_lib/prospeccao.js): aqui é só a tela.
   ============================================================ */
const PR = { eu: null, modo: 'lista', f: { busca: '', etapa: '', segmento: '', responsavel: '', autorizacao: '' }, ordem: 'recentes', pagina: 1, por: 30,
  dados: null, quadro: null, sel: {}, selo: '', relogio: null, seq: 0, ficha: null, aoMudar: null };
const PR_COR = { novo: 'pr-neutra', autorizado: 'tag-azul', atendimento: 'tag-azul', respondeu: 'tag-azul', interessado: 'tag-roxo', qualificado: 'tag-roxo', agendada: 'tag-verde', realizada: 'tag-verde',
  negociacao: 'tag-ambar', fechado: 'tag-verde', no_show: 'tag-vermelho', sem_interesse: 'pr-neutra', contato_futuro: 'tag-ambar', perdido: 'pr-neutra' };
const PR_AUT_COR = { nao_verificada: 'pr-neutra', autorizado: 'tag-verde', nao_autorizado: 'tag-vermelho' };

(function prEstilo() {
  if (document.getElementById('pr-estilo')) return;
  const e = document.createElement('style'); e.id = 'pr-estilo';
  e.textContent =
    '.tag.pr-neutra{background:var(--fill-2);color:var(--label-2)}' +
    '.pr-topo{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:18px 0 12px}.pr-topo .pr-vago{flex:1}' +
    '.pr-filtros{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}' +
    '.pr-filtros select,.pr-filtros input[type=search],.pr-filtros input[type=date]{height:34px;padding:0 10px;font-size:13px;width:auto;max-width:220px;min-width:0}.pr-filtros select{padding-right:30px;text-overflow:ellipsis}.pr-barra[hidden]{display:none}' +
    '.pr-filtros input[type=search]{flex:1 1 220px;max-width:340px}.pr-filtros [hidden],.pr-topo [hidden],.pr-gv [hidden],.pr-modal [hidden]{display:none!important}' +
    '.pr-mini{height:30px;padding:0 11px;border-radius:8px;border:1px solid var(--hairline);background:transparent;color:var(--label);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap;transition:border-color .15s ease,background-color .15s ease}' +
    '.pr-mini:hover{border-color:var(--hairline-strong)}.pr-mini:disabled{opacity:.5;cursor:default}.pr-mini.perigo{color:var(--red,#e5484d)}' +
    // tabela
    '.pr-tab{border:1px solid var(--hairline);border-radius:14px;background:var(--surface);overflow:hidden}' +
    '.pr-cab,.pr-lin{display:grid;gap:10px;align-items:center;padding:0 14px}' +
    '.pr-leads .pr-cab,.pr-leads .pr-lin{grid-template-columns:26px minmax(170px,1.7fr) 128px 150px minmax(90px,1fr) minmax(90px,1fr) 118px 84px}' +
    '.pr-cab{height:38px;font-size:11.5px;font-weight:600;letter-spacing:.02em;color:var(--label-3);border-bottom:1px solid var(--hairline)}' +
    '.pr-cab button{appearance:none;background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:left}.pr-cab button:hover,.pr-cab button.on{color:var(--label)}' +
    '.pr-lin{min-height:54px;padding-top:8px;padding-bottom:8px;border-bottom:1px solid var(--hairline);font-size:13.5px;cursor:pointer;transition:background-color .12s ease}.pr-lin:last-child{border-bottom:0}' +
    '.pr-lin:hover{background:var(--fill-1)}.pr-lin>div{min-width:0;overflow-wrap:anywhere}.pr-lin .n{font-weight:600;font-size:14px}.pr-lin .s{font-size:12.5px;color:var(--label-2);margin-top:1px}' +
    '.pr-lin input[type=checkbox],.pr-cab input[type=checkbox]{width:15px;height:15px;margin:0;accent-color:var(--accent);cursor:pointer}' +
    '.pr-fraco{color:var(--label-3)}.pr-num{font-variant-numeric:tabular-nums}.pr-rot{display:none;font-size:11px;color:var(--label-3)}' +
    '.pr-vazio{padding:38px 16px;text-align:center;color:var(--label-2);font-size:14px}' +
    '.pr-pe{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:12px 2px 40px;font-size:13px;color:var(--label-2)}.pr-pe span.p{display:flex;gap:6px;align-items:center}' +
    '.pr-barra{position:sticky;bottom:14px;z-index:5;display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0 0;padding:10px 14px;border-radius:14px;background:var(--surface);border:1px solid var(--hairline-strong);box-shadow:var(--shadow-3);font-size:13.5px}' +
    '.pr-barra select{height:32px;padding:0 8px;font-size:13px;width:auto}' +
    // quadro
    '.pr-board{display:flex;gap:12px;overflow-x:auto;padding:4px 0 34px;align-items:flex-start}' +
    '.pr-col{flex:none;width:268px;background:var(--fill-1);border-radius:14px;padding:9px;transition:background-color .15s ease,box-shadow .15s ease}.pr-col.alvo{background:var(--accent-tint);box-shadow:inset 0 0 0 1.5px var(--accent)}' +
    '.pr-col h3{display:flex;gap:8px;align-items:center;margin:0;padding:5px 7px 10px;font-size:13px;font-weight:600}.pr-col h3 span{flex:1}.pr-col h3 b{font-size:12px;font-weight:500;color:var(--label-3);font-variant-numeric:tabular-nums}' +
    '.pr-card{background:var(--surface);border-radius:11px;padding:11px 12px;margin-bottom:7px;box-shadow:var(--shadow-1);cursor:pointer;transition:box-shadow .15s ease,transform .1s ease}.pr-card:hover{box-shadow:var(--shadow-2)}' +
    '.pr-card.arrasta{opacity:.5}.pr-card .n{font-size:14px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}.pr-card .s{font-size:12.5px;color:var(--label-2);margin-top:3px;overflow-wrap:anywhere}' +
    '.pr-card .t{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px}.pr-col .mais{display:block;width:100%;margin-top:2px}' +
    // ficha lateral
    '.pr-fundo{position:fixed;inset:0;z-index:57;background:rgba(0,0,0,.34);opacity:0;transition:opacity .22s ease}.pr-fundo.aberto{opacity:1}' +
    '.pr-gv{position:fixed;top:0;right:0;bottom:0;z-index:58;width:min(620px,100%);display:flex;flex-direction:column;background:var(--canvas);border-left:1px solid var(--hairline);box-shadow:var(--shadow-3);transform:translateX(28px);opacity:0;transition:transform .24s cubic-bezier(.3,0,.2,1),opacity .2s ease}' +
    '.pr-gv.aberto{transform:none;opacity:1}.pr-gv-cab{display:flex;gap:12px;align-items:flex-start;padding:18px 22px 14px;border-bottom:1px solid var(--hairline)}.pr-gv-cab>div{flex:1;min-width:0}' +
    '.pr-gv-cab h2{margin:0;font-size:19px;font-weight:650;letter-spacing:-.02em;overflow-wrap:anywhere}.pr-gv-cab .t{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px}' +
    '.pr-x{flex:none;width:34px;height:34px;border-radius:10px;border:1px solid var(--hairline);background:transparent;color:var(--label);cursor:pointer;font-size:16px;line-height:1}.pr-x:hover{border-color:var(--hairline-strong)}' +
    '.pr-gv-corpo{flex:1;overflow-y:auto;padding:16px 22px 40px}.pr-sec{margin:20px 0 8px;font-size:12.5px;font-weight:600;color:var(--label-2)}.pr-sec:first-child{margin-top:0}' +
    '.pr-duas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}.pr-duas .field{margin:0}.pr-duas .larga{grid-column:1/-1}' +
    '.pr-hist{display:grid;gap:10px}.pr-hist div{font-size:13.5px;line-height:1.45;padding-left:12px;border-left:2px solid var(--hairline);white-space:pre-wrap;overflow-wrap:anywhere}.pr-hist small{display:block;font-size:11.5px;color:var(--label-3);margin-top:2px}' +
    '.pr-nota{display:flex;gap:8px;align-items:flex-end;margin-bottom:14px}.pr-nota textarea{flex:1;min-height:42px;max-height:140px;resize:vertical}' +
    '.pr-chips{display:flex;gap:6px;flex-wrap:wrap}' +
    // janela (modal) simples
    '.pr-mfundo{position:fixed;inset:0;z-index:82;background:rgba(0,0,0,.5);display:grid;place-items:center;padding:16px}' +
    '.pr-modal{width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);border:1px solid var(--hairline);border-radius:18px;padding:20px 22px;box-shadow:var(--shadow-3)}.pr-modal.larga{width:min(820px,100%)}' +
    '.pr-modal h3{margin:0 0 4px;font-size:18px;font-weight:650;letter-spacing:-.015em}.pr-modal .sub{margin:0 0 14px}.pr-modal .pe{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}' +
    '@media (max-width:860px){.pr-leads .pr-cab{display:none}.pr-leads .pr-lin{grid-template-columns:26px repeat(2,minmax(0,1fr));align-items:start}.pr-leads .pr-lin>div:first-child{grid-row:1/span 5}.pr-leads .pr-lin>div:nth-child(2){grid-column:2/-1}.pr-rot{display:block}' +
    '.pr-leads .pr-lin>div:nth-child(n+3){grid-column:span 1}.pr-leads .pr-lin>div:nth-child(3){grid-column:2}.pr-duas{grid-template-columns:1fr}.pr-gv-cab,.pr-gv-corpo{padding-left:16px;padding-right:16px}}' +
    '@media (prefers-reduced-motion:reduce){.pr-gv,.pr-fundo,.pr-card,.pr-col,.pr-lin{transition:none}}';
  document.head.appendChild(e);
})();

/* ---------------- ajudantes ---------------- */
function prPode(k) { return !!(PR.eu && (PR.eu.dono || PR.eu.capacidades.indexOf(k) >= 0)); }
function prFone(n) {
  n = String(n || '').replace(/\D+/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return n.length === 11 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7) : (n.length === 10 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6) : n);
}
function prCnpj(d) { d = String(d || '').replace(/\D+/g, ''); return d.length === 14 ? d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5, 8) + '/' + d.slice(8, 12) + '-' + d.slice(12) : d; }
function prData(iso) { return iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit' }) : ''; }
function prDataHora(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
function prNomeDe(lista, id) { return ((lista || []).filter(function (x) { return x.id === id; })[0] || {}).nome || ''; }
function prVisivel(aba) { const s = document.querySelector('section[data-painel="' + aba + '"]'); return !!s && s.style.display !== 'none'; }
function prOpcoes(itens, atual, vazio) {
  return (vazio !== undefined ? '<option value="">' + esc(vazio) + '</option>' : '') + itens.map(function (i) { return '<option value="' + esc(i[0]) + '"' + (String(i[0]) === String(atual || '') ? ' selected' : '') + '>' + esc(i[1]) + '</option>'; }).join('');
}
// janela simples no meio da tela (fecha no X, no fundo e no Esc)
function prModal(html, larga) {
  prFechaModal();
  const f = document.createElement('div');
  f.className = 'pr-mfundo'; f.id = 'pr-mfundo';
  f.innerHTML = '<div class="pr-modal' + (larga ? ' larga' : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
  f.addEventListener('mousedown', function (ev) { if (ev.target === f && !f.dataset.trava) prFechaModal(); });
  document.body.appendChild(f);
  f.querySelectorAll('[data-fechar]').forEach(function (b) { b.addEventListener('click', prFechaModal); });
  const foco = f.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button');
  if (foco) foco.focus();
  return f;
}
function prFechaModal() { const f = document.getElementById('pr-mfundo'); if (f) f.remove(); }
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape') return;
  const m = document.getElementById('pr-mfundo');
  if (m) { if (!m.dataset.trava) prFechaModal(); return; }
  if (document.getElementById('pr-gv')) prFechaLead();
});

/* ---------------- o menu só aparece para quem tem acesso ---------------- */
async function prEu(forca) {
  if (PR.eu && !forca) return PR.eu;
  PR.eu = await apiCm('pr_eu');
  return PR.eu;
}
async function prAjustaMenu() {
  const g = document.querySelector('#abas .nav-grupo[data-grupo="prospeccao"]');
  if (!g) return;
  try {
    const eu = await prEu(true), entra = eu.dono || eu.capacidades.length > 0;
    g.style.display = entra ? '' : 'none';
    if (entra) g.querySelectorAll('button[data-aba]').forEach(function (b) { b.style.display = ''; });
  } catch (e) { g.style.display = 'none'; }                                  // sem o módulo: o grupo continua escondido
}
function prSemAcesso(el) {
  el.innerHTML = '<div class="card" style="margin-top:18px"><h2>Prospecção</h2><p class="sub" style="margin:0">O seu acesso ainda não inclui esta área. Peça ao administrador para liberar em Prospecção → Disparos → Permissões.</p></div>';
}

/* ============================================================
   LEADS
   ============================================================ */
async function carregaPrLeads() {
  const el = document.getElementById('pr-leads');
  if (!el) return;
  try { await prEu(); } catch (e) { el.innerHTML = '<div class="alert alert-erro" style="margin-top:18px">' + esc(e.message) + '</div>'; return; }
  if (!prPode('ver_leads')) return prSemAcesso(el);
  const eu = PR.eu, f = PR.f;
  el.innerHTML = '<div class="pr-topo"><div class="segmented" id="pr-modo"><button data-m="lista">Lista</button><button data-m="quadro">Quadro</button></div><span class="pr-vago"></span>' +
    (prPode('exportar') ? '<button class="btn btn-sm btn-ghost" id="pr-exp">Exportar</button>' : '') + (prPode('atender') ? '<button class="btn btn-sm" id="pr-novo">+ Novo lead</button>' : '') + '</div>' +
    '<div class="pr-filtros"><input type="search" id="pr-busca" placeholder="Buscar por empresa, CNPJ, telefone, cidade…" value="' + esc(f.busca) + '" autocomplete="off" aria-label="Buscar leads">' +
    '<select id="pr-f-etapa" aria-label="Etapa">' + prOpcoes(eu.etapas.map(function (e) { return [e.chave, e.nome]; }), f.etapa, 'Todas as etapas') + '</select>' +
    '<select id="pr-f-seg" aria-label="Segmento">' + prOpcoes(eu.segmentos.map(function (s) { return [s.id, s.nome]; }).concat([['sem', 'Sem segmento']]), f.segmento, 'Todos os segmentos') + '</select>' +
    '<select id="pr-f-resp" aria-label="Responsável">' + prOpcoes(eu.pessoas.map(function (p) { return [p.id, p.nome]; }).concat([['sem', 'Sem responsável']]), f.responsavel, 'Todos os responsáveis') + '</select>' +
    '<select id="pr-f-aut" aria-label="Autorização de contato">' + prOpcoes(Object.keys(eu.autorizacoes).map(function (k) { return [k, 'Autorização: ' + eu.autorizacoes[k].toLowerCase()]; }), f.autorizacao, 'Qualquer autorização') + '</select>' +
    '<button class="pr-mini" id="pr-limpa" hidden>Limpar filtros</button></div>' +
    '<div id="pr-corpo"><div class="loading-page">Carregando…</div></div>';
  el.querySelectorAll('#pr-modo button').forEach(function (b) { b.addEventListener('click', function () { PR.modo = b.dataset.m; PR.pagina = 1; PR.sel = {}; prLeadsBusca(true); }); });
  let espera = null;
  document.getElementById('pr-busca').addEventListener('input', function () { const v = this.value; clearTimeout(espera); espera = setTimeout(function () { f.busca = v; PR.pagina = 1; prLeadsBusca(true); }, 260); });
  const liga = function (id, chave) { document.getElementById(id).addEventListener('change', function () { f[chave] = this.value; PR.pagina = 1; PR.sel = {}; prLeadsBusca(true); }); };
  liga('pr-f-etapa', 'etapa'); liga('pr-f-seg', 'segmento'); liga('pr-f-resp', 'responsavel'); liga('pr-f-aut', 'autorizacao');
  document.getElementById('pr-limpa').addEventListener('click', function () { f.busca = f.etapa = f.segmento = f.responsavel = f.autorizacao = ''; PR.pagina = 1; carregaPrLeads(); });
  const novo = document.getElementById('pr-novo'); if (novo) novo.addEventListener('click', function () { prNovoLead(); });
  const exp = document.getElementById('pr-exp'); if (exp) exp.addEventListener('click', function () { prExporta(prParams(), 'leads'); });
  PR.aoMudar = function () { prLeadsBusca(false); };
  prLigaRelogio();
  await prLeadsBusca(true);
}
function prParams() {
  const f = PR.f, p = {};
  if (f.busca.trim()) p.busca = f.busca.trim();
  ['etapa', 'segmento', 'responsavel', 'autorizacao'].forEach(function (k) { if (f[k]) p[k] = f[k]; });
  return p;
}
async function prLeadsBusca(forca) {
  const corpo = document.getElementById('pr-corpo');
  if (!corpo) return;
  const pedido = ++PR.seq, f = PR.f;
  document.querySelectorAll('#pr-modo button').forEach(function (b) { b.classList.toggle('on', b.dataset.m === PR.modo); });
  const etapaSel = document.getElementById('pr-f-etapa'); if (etapaSel) etapaSel.hidden = PR.modo === 'quadro';
  const limpa = document.getElementById('pr-limpa'); if (limpa) limpa.hidden = !(f.busca || f.etapa || f.segmento || f.responsavel || f.autorizacao);
  let r;
  try {
    if (PR.modo === 'quadro') r = await apiCm('pr_quadro', { params: prParams() });
    else r = await apiCm('pr_leads', { params: Object.assign({ pagina: PR.pagina, por: PR.por, ordem: PR.ordem }, prParams()) });
  } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PR.seq) return;
  const selo = PR.modo + JSON.stringify(r);
  if (!forca && selo === PR.selo) return;                                    // nada mudou: não redesenha (ninguém perde o lugar)
  PR.selo = selo;
  if (PR.modo === 'quadro') { PR.quadro = r; prQuadroDesenha(); } else { PR.dados = r; prListaDesenha(); }
}
function prLigaRelogio() {
  if (PR.relogio) return;
  PR.relogio = setInterval(function () {
    if (document.hidden || document.getElementById('pr-mfundo') || document.querySelector('.pr-card.arrasta')) return;
    if (prVisivel('prleads') && document.getElementById('pr-corpo')) prLeadsBusca(false);
    else if (prVisivel('prdisparos') && typeof prDisparosAtualiza === 'function') prDisparosAtualiza();
    else if (prVisivel('pragenda') && typeof prAgendaAtualiza === 'function') prAgendaAtualiza();
  }, 15000);
}
function prLinhaLead(x) {
  const eu = PR.eu;
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  return '<div class="pr-lin" data-lead="' + x.id + '">' +
    '<div>' + (prPode('atender') ? '<input type="checkbox" data-sel="' + x.id + '"' + (PR.sel[x.id] ? ' checked' : '') + ' aria-label="Marcar ' + esc(x.nome) + '">' : '') + '</div>' +
    '<div><div class="n">' + esc(x.nome) + (x.cliente_start ? ' <span class="tag tag-verde" title="O telefone é de um cliente ativo da Start">Cliente</span>' : '') + '</div><div class="s">' + esc([x.cidade, x.uf].filter(Boolean).join(' / ') || (x.cnpj ? prCnpj(x.cnpj) : '—')) + '</div></div>' +
    cel('Telefone', x.telefone ? '<span class="pr-num">' + esc(prFone(x.telefone)) + '</span>' : '<span class="pr-fraco">—</span>') +
    cel('Etapa', '<span class="tag ' + (PR_COR[x.etapa] || 'pr-neutra') + '">' + esc(x.etapa_nome) + '</span>') +
    cel('Segmento', esc(prNomeDe(eu.segmentos, x.segmento_id)) || '<span class="pr-fraco">—</span>') +
    cel('Responsável', esc(prNomeDe(eu.pessoas, x.responsavel_id)) || '<span class="pr-fraco">—</span>') +
    cel('Autorização', '<span class="tag ' + (PR_AUT_COR[x.autorizacao] || 'pr-neutra') + '">' + esc(x.autorizacao_nome) + '</span>') +
    cel('Atualizado', '<span class="pr-num pr-fraco">' + esc(prData(x.atualizado_em)) + '</span>') + '</div>';
}
function prListaDesenha() {
  const corpo = document.getElementById('pr-corpo'), d = PR.dados;
  if (!corpo || !d) return;
  const paginas = Math.max(1, Math.ceil(d.total / d.por)), ini = (d.pagina - 1) * d.por;
  const col = function (c, t) { return '<button type="button" data-ord="' + c + '"' + (PR.ordem === c ? ' class="on"' : '') + '>' + t + (PR.ordem === c ? ' ↓' : '') + '</button>'; };
  let h = '<div class="pr-tab pr-leads"><div class="pr-cab"><div>' + (prPode('atender') && d.itens.length ? '<input type="checkbox" id="pr-sel-todos" aria-label="Marcar todos desta página">' : '') + '</div>' +
    '<div>' + col('nome', 'Empresa') + '</div><div>Telefone</div><div>' + col('etapa', 'Etapa') + '</div><div>Segmento</div><div>Responsável</div><div>Autorização</div><div>' + col('atualizados', 'Atualizado') + '</div></div>';
  if (!d.itens.length) {
    const filtrando = Object.keys(prParams()).length > 0;
    h += '<div class="pr-vazio">' + (filtrando ? 'Nenhum lead com estes filtros.' : 'Ainda não há leads. Eles chegam pelas listas: abra Prospecção → Disparos → Listas e clique em "Gerar lista".') + '</div>';
  }
  h += d.itens.map(prLinhaLead).join('') + '</div>';
  h += '<div class="pr-barra" id="pr-barra" hidden></div>';
  h += '<div class="pr-pe"><span>' + (d.total ? (ini + 1) + '–' + (ini + d.itens.length) + ' de ' + d.total + (d.total === 1 ? ' lead' : ' leads') : '') + '</span>' +
    (paginas > 1 ? '<span class="p"><button class="pr-mini" data-pag="-1"' + (d.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>Página ' + d.pagina + ' de ' + paginas + '</span><button class="pr-mini" data-pag="1"' + (d.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '') + '</div>';
  corpo.innerHTML = h;
  corpo.querySelectorAll('[data-lead]').forEach(function (l) { l.addEventListener('click', function (ev) { if (ev.target.closest('input')) return; prAbreLead(l.dataset.lead); }); });
  corpo.querySelectorAll('[data-ord]').forEach(function (b) { b.addEventListener('click', function () { PR.ordem = b.dataset.ord === PR.ordem ? 'recentes' : b.dataset.ord; PR.pagina = 1; prLeadsBusca(true); }); });
  corpo.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { PR.pagina += Number(b.dataset.pag); PR.sel = {}; prLeadsBusca(true); window.scrollTo({ top: 0 }); }); });
  corpo.querySelectorAll('[data-sel]').forEach(function (c) { c.addEventListener('change', function () { if (c.checked) PR.sel[c.dataset.sel] = true; else delete PR.sel[c.dataset.sel]; prBarraDesenha(); }); });
  const todos = document.getElementById('pr-sel-todos');
  if (todos) todos.addEventListener('change', function () { corpo.querySelectorAll('[data-sel]').forEach(function (c) { c.checked = todos.checked; if (todos.checked) PR.sel[c.dataset.sel] = true; else delete PR.sel[c.dataset.sel]; }); prBarraDesenha(); });
  prBarraDesenha();
}
// a barrinha que aparece quando há leads marcados: mudar a etapa de vários de uma vez
function prBarraDesenha() {
  const b = document.getElementById('pr-barra'), ids = Object.keys(PR.sel);
  if (!b) return;
  b.hidden = !ids.length;
  if (!ids.length) return;
  b.innerHTML = '<strong>' + ids.length + (ids.length === 1 ? ' marcado' : ' marcados') + '</strong><span class="pr-vago" style="flex:1"></span><select id="pr-barra-etapa" aria-label="Mover para a etapa">' +
    prOpcoes(PR.eu.etapas.map(function (e) { return [e.chave, e.nome]; }), '', 'Mover para…') + '</select><button class="btn btn-sm" id="pr-barra-ok">Mover</button><button class="pr-mini" id="pr-barra-x">Desmarcar</button>';
  document.getElementById('pr-barra-x').addEventListener('click', function () { PR.sel = {}; prListaDesenha(); });
  document.getElementById('pr-barra-ok').addEventListener('click', async function () {
    const etapa = document.getElementById('pr-barra-etapa').value;
    if (!etapa) return toast('Escolha a etapa.', true);
    this.disabled = true;
    try { const r = await apiCm('pr_lead_mover', { body: { ids: ids, etapa: etapa } }); toast(r.movidos + (r.movidos === 1 ? ' lead movido' : ' leads movidos')); PR.sel = {}; await prLeadsBusca(true); }
    catch (e) { toast(e.message, true); this.disabled = false; }
  });
}
function prQuadroDesenha() {
  const corpo = document.getElementById('pr-corpo'), q = PR.quadro;
  if (!corpo || !q) return;
  const eu = PR.eu, arrasta = prPode('atender'), rolagem = (corpo.querySelector('.pr-board') || {}).scrollLeft || 0;
  corpo.innerHTML = '<div class="pr-board">' + q.colunas.map(function (c) {
    return '<div class="pr-col" data-col="' + c.etapa + '"><h3><span>' + esc(c.nome) + '</span><b>' + c.total + '</b></h3>' + c.itens.map(function (x) {
      return '<div class="pr-card" data-lead="' + x.id + '"' + (arrasta ? ' draggable="true"' : '') + '><div class="n">' + esc(x.nome) + '</div><div class="s">' + esc([x.cidade, x.uf].filter(Boolean).join(' / ') || prFone(x.telefone) || '—') + '</div>' +
        '<div class="t">' + (prNomeDe(eu.segmentos, x.segmento_id) ? '<span class="tag pr-neutra">' + esc(prNomeDe(eu.segmentos, x.segmento_id)) + '</span>' : '') +
        (x.autorizacao !== 'nao_verificada' ? '<span class="tag ' + PR_AUT_COR[x.autorizacao] + '">' + esc(x.autorizacao_nome) + '</span>' : '') +
        (prNomeDe(eu.pessoas, x.responsavel_id) ? '<span class="tag pr-neutra">' + esc(prNomeDe(eu.pessoas, x.responsavel_id).split(' ')[0]) + '</span>' : '') + '</div></div>';
    }).join('') + (c.total > c.itens.length ? '<button class="pr-mini mais" data-ver="' + c.etapa + '">Ver os ' + c.total + ' na lista</button>' : '') + '</div>';
  }).join('') + '</div>';
  const board = corpo.querySelector('.pr-board');
  board.scrollLeft = rolagem;
  board.querySelectorAll('[data-lead]').forEach(function (cd) {
    cd.addEventListener('click', function () { prAbreLead(cd.dataset.lead); });
    cd.addEventListener('dragstart', function (ev) { cd.classList.add('arrasta'); ev.dataTransfer.setData('text/plain', cd.dataset.lead); ev.dataTransfer.effectAllowed = 'move'; });
    cd.addEventListener('dragend', function () { cd.classList.remove('arrasta'); board.querySelectorAll('.pr-col.alvo').forEach(function (c) { c.classList.remove('alvo'); }); });
  });
  board.querySelectorAll('[data-ver]').forEach(function (b) { b.addEventListener('click', function () { PR.f.etapa = b.dataset.ver; PR.modo = 'lista'; PR.pagina = 1; carregaPrLeads(); }); });
  if (!arrasta) return;
  board.querySelectorAll('.pr-col').forEach(function (col) {
    col.addEventListener('dragover', function (ev) { ev.preventDefault(); col.classList.add('alvo'); });
    col.addEventListener('dragleave', function (ev) { if (!col.contains(ev.relatedTarget)) col.classList.remove('alvo'); });
    col.addEventListener('drop', function (ev) { ev.preventDefault(); col.classList.remove('alvo'); const id = ev.dataTransfer.getData('text/plain'); if (id) prMove(id, col.dataset.col); });
  });
}
async function prMove(id, etapa) {
  try { const r = await apiCm('pr_lead_mover', { body: { id: id, etapa: etapa } }); if (r.movidos) toast('Lead movido'); }
  catch (e) { toast(e.message, true); }
  if (PR.aoMudar) PR.aoMudar();
}

/* ---------------- a ficha lateral ---------------- */
async function prAbreLead(id) {
  let d;
  try { await prEu(); d = await apiCm('pr_lead', { params: { id: id } }); } catch (e) { return toast(e.message, true); }
  PR.ficha = d;
  let fundo = document.getElementById('pr-gfundo'), gv = document.getElementById('pr-gv');
  if (!gv) {
    fundo = document.createElement('div'); fundo.id = 'pr-gfundo'; fundo.className = 'pr-fundo';
    gv = document.createElement('aside'); gv.id = 'pr-gv'; gv.className = 'pr-gv'; gv.setAttribute('role', 'dialog'); gv.setAttribute('aria-modal', 'true');
    document.body.appendChild(fundo); document.body.appendChild(gv);
    fundo.addEventListener('click', prFechaLead);
    requestAnimationFrame(function () { fundo.classList.add('aberto'); gv.classList.add('aberto'); });
  }
  prFichaDesenha();
}
function prFechaLead() {
  const fundo = document.getElementById('pr-gfundo'), gv = document.getElementById('pr-gv');
  PR.ficha = null;
  if (!gv) return;
  gv.classList.remove('aberto'); fundo.classList.remove('aberto');
  setTimeout(function () { if (!PR.ficha) { gv.remove(); fundo.remove(); } }, 240);
}
function prCampo(id, rotulo, valor, extra) { return '<div class="field' + (extra && extra.larga ? ' larga' : '') + '"><label for="' + id + '">' + rotulo + '</label><input type="' + ((extra && extra.tipo) || 'text') + '" id="' + id + '" value="' + esc(valor) + '" maxlength="' + ((extra && extra.max) || 160) + '"' + (prPode('atender') ? '' : ' disabled') + '></div>'; }
function prFichaDesenha() {
  const gv = document.getElementById('pr-gv'), d = PR.ficha;
  if (!gv || !d) return;
  const c = d.contato, eu = PR.eu, pode = prPode('atender'), tr = pode ? '' : ' disabled';
  gv.innerHTML = '<div class="pr-gv-cab"><div><h2>' + esc(c.nome) + '</h2><div class="t"><span class="tag ' + (PR_COR[c.etapa] || 'pr-neutra') + '">' + esc(c.etapa_nome) + '</span>' +
    '<span class="tag ' + PR_AUT_COR[c.autorizacao] + '">Autorização: ' + esc(c.autorizacao_nome.toLowerCase()) + '</span>' + (c.bloqueado ? '<span class="tag tag-vermelho">Na lista de bloqueio</span>' : '') +
    (c.cliente_start ? '<span class="tag tag-verde">Cliente da Start</span>' : '') + '<span class="tag pr-neutra">' + esc(c.origem_nome) + '</span></div></div><button type="button" class="pr-x" id="pr-gv-x" aria-label="Fechar a ficha">✕</button></div>' +
    '<div class="pr-gv-corpo">' +
    (c.bloqueado ? '<div class="alert alert-aviso" style="margin-bottom:14px">Este contato pediu para não receber mensagens. Ele não entra em nenhuma lista nem campanha.</div>' : '') +
    '<div class="pr-sec">Andamento</div><div class="pr-duas"><div class="field"><label for="pr-g-etapa">Etapa</label><select id="pr-g-etapa"' + tr + '>' + prOpcoes(eu.etapas.map(function (e) { return [e.chave, e.nome]; }), c.etapa) + '</select></div>' +
    '<div class="field"><label for="pr-g-resp">Responsável</label><select id="pr-g-resp"' + tr + '>' + prOpcoes(eu.pessoas.map(function (p) { return [p.id, p.nome]; }), c.responsavel_id, 'Sem responsável') + '</select></div>' +
    '<div class="field"><label for="pr-g-seg">Segmento</label><select id="pr-g-seg"' + tr + '>' + prOpcoes(eu.segmentos.map(function (s) { return [s.id, s.nome]; }), c.segmento_id, 'Sem segmento') + '</select></div>' +
    '<div class="field"><label for="pr-g-aut">Autorização de contato</label><select id="pr-g-aut"' + tr + '>' + prOpcoes(Object.keys(eu.autorizacoes).map(function (k) { return [k, eu.autorizacoes[k]]; }), c.autorizacao) + '</select></div>' +
    '<div class="field larga" id="pr-g-autobs-c"' + (c.autorizacao === 'autorizado' ? '' : ' hidden') + '><label for="pr-g-autobs">De onde veio a autorização</label><input type="text" id="pr-g-autobs" maxlength="200" value="' + esc(c.autorizacao_obs) + '" placeholder="Ex.: pediu contato pelo site em 12/12"' + tr + '></div></div>' +
    '<div class="pr-sec">Empresa</div><div class="pr-duas">' + prCampo('pr-g-fantasia', 'Nome fantasia', c.nome_fantasia) + prCampo('pr-g-razao', 'Razão social', c.razao_social, { max: 200 }) +
    prCampo('pr-g-cnpj', 'CNPJ', prCnpj(c.cnpj), { max: 20 }) + prCampo('pr-g-tel', 'Telefone (com DDD)', prFone(c.telefone), { max: 22, tipo: 'tel' }) +
    prCampo('pr-g-respnome', 'Responsável comercial', c.responsavel, { max: 120 }) + prCampo('pr-g-email', 'E-mail', c.email, { tipo: 'email' }) +
    prCampo('pr-g-site', 'Site', c.site, { max: 200 }) + prCampo('pr-g-insta', 'Instagram', c.instagram, { max: 120 }) + prCampo('pr-g-cidade', 'Cidade', c.cidade, { max: 80 }) + prCampo('pr-g-uf', 'Estado (UF)', c.uf, { max: 2 }) + '</div>' +
    (c.maps ? '<p class="small muted" style="margin:10px 0 0"><strong>Google Maps:</strong> ' + esc([c.maps.categoria, c.maps.nota !== null ? 'nota ' + String(c.maps.nota).replace('.', ',') + (c.maps.avaliacoes !== null ? ' (' + c.maps.avaliacoes + (c.maps.avaliacoes === 1 ? ' avaliação)' : ' avaliações)') : '') : '', c.maps.endereco].filter(Boolean).join(' · ')) +
      (c.maps.maps_url ? ' · <a href="' + esc(c.maps.maps_url) + '" target="_blank" rel="noopener noreferrer">abrir no Maps</a>' : '') + '</p>' : '') +
    (c.cnae || c.porte || c.capital_social !== null ? '<p class="small muted" style="margin:10px 0 0">' + esc([c.cnae ? 'CNAE ' + c.cnae + (c.cnae_descricao ? ' — ' + c.cnae_descricao : '') : '', c.porte ? 'Porte: ' + c.porte : '',
      c.capital_social !== null ? 'Capital social: ' + Number(c.capital_social).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''].filter(Boolean).join(' · ')) + '</p>' : '') +
    '<div class="field" style="margin-top:12px"><label for="pr-g-obs">Observações</label><textarea id="pr-g-obs" rows="3" maxlength="2000"' + tr + '>' + esc(c.observacoes) + '</textarea></div>' +
    (pode ? '<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between"><button class="pr-mini perigo" id="pr-g-bloq"' + (c.bloqueado ? ' hidden' : '') + '>Não enviar mais mensagens</button><span></span>' + (prPode('agendar') && typeof praAgendar === 'function' && c.telefone ? '<button class="btn btn-sm btn-ghost" id="pr-g-agendar">Agendar reunião</button>' : '') + '<button class="btn btn-sm" id="pr-g-salvar">Salvar alterações</button></div>' : '') +
    '<div class="pr-sec">Listas em que está</div>' + (d.listas.length ? '<div class="pr-chips">' + d.listas.map(function (l) { return '<span class="tag pr-neutra">' + esc(l.nome) + '</span>'; }).join('') + '</div>' : '<p class="small muted" style="margin:0">Nenhuma lista.</p>') +
    '<div class="pr-sec">Anotações e histórico</div>' +
    (pode ? '<div class="pr-nota"><textarea id="pr-g-nota" placeholder="Escreva uma anotação interna…" maxlength="2000" aria-label="Nova anotação"></textarea><button class="btn btn-sm" id="pr-g-nota-ok">Anotar</button></div>' : '') +
    (d.historico.length ? '<div class="pr-hist">' + d.historico.map(function (h) { return '<div>' + esc(h.texto) + '<small>' + esc(prDataHora(h.em)) + (h.autor ? ' · ' + esc(h.autor) : '') + '</small></div>'; }).join('') + '</div>' : '<p class="small muted" style="margin:0">Sem registros ainda.</p>') +
    '</div>';
  gv.querySelector('#pr-gv-x').addEventListener('click', prFechaLead);
  if (!pode) return;
  const q = function (s) { return gv.querySelector(s); };
  q('#pr-g-aut').addEventListener('change', function () { q('#pr-g-autobs-c').hidden = this.value !== 'autorizado'; });
  if (q('#pr-g-agendar')) q('#pr-g-agendar').addEventListener('click', function () { praAgendar({ id: c.id, nome: c.nome, telefone: c.telefone }); });
  const recarrega = async function () { await prAbreLead(c.id); if (PR.aoMudar) PR.aoMudar(); };
  q('#pr-g-salvar').addEventListener('click', async function () {
    const botao = this, corpo = { id: c.id, nome_fantasia: q('#pr-g-fantasia').value, razao_social: q('#pr-g-razao').value, cnpj: q('#pr-g-cnpj').value, telefone: q('#pr-g-tel').value, responsavel: q('#pr-g-respnome').value,
      email: q('#pr-g-email').value, site: q('#pr-g-site').value, instagram: q('#pr-g-insta').value, cidade: q('#pr-g-cidade').value, uf: q('#pr-g-uf').value, observacoes: q('#pr-g-obs').value,
      segmento_id: q('#pr-g-seg').value || null, responsavel_id: q('#pr-g-resp').value || null };
    if (q('#pr-g-aut').value !== c.autorizacao || q('#pr-g-autobs').value.trim() !== (c.autorizacao_obs || '')) { corpo.autorizacao = q('#pr-g-aut').value; corpo.autorizacao_obs = q('#pr-g-autobs').value; }
    botao.disabled = true;
    try {
      await apiCm('pr_lead_salvar', { body: corpo });
      if (q('#pr-g-etapa').value !== c.etapa) await apiCm('pr_lead_mover', { body: { id: c.id, etapa: q('#pr-g-etapa').value } });
      toast('Lead atualizado'); await recarrega();
    } catch (e) { toast(e.message, true); botao.disabled = false; }
  });
  q('#pr-g-nota-ok').addEventListener('click', async function () {
    const t = q('#pr-g-nota').value.trim();
    if (!t) return toast('Escreva a anotação.', true);
    this.disabled = true;
    try { await apiCm('pr_lead_nota', { body: { id: c.id, texto: t } }); toast('Anotação guardada'); await recarrega(); } catch (e) { toast(e.message, true); this.disabled = false; }
  });
  q('#pr-g-bloq').addEventListener('click', function () {
    const m = prModal('<h3>Não enviar mais mensagens para ' + esc(c.nome) + '?</h3><p class="sub">O telefone' + (c.cnpj ? ' e o CNPJ' : '') + ' entram na lista de bloqueio. Vale para todas as listas e campanhas, de todos os números. O cadastro e o histórico continuam guardados.</p>' +
      '<div class="field"><label for="pr-bl-motivo">Motivo</label><input type="text" id="pr-bl-motivo" maxlength="200" value="Pediu para não receber mensagens"></div>' +
      '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Voltar</button><button class="btn btn-sm btn-danger" id="pr-bl-ok">Bloquear</button></div>');
    m.querySelector('#pr-bl-ok').addEventListener('click', async function () {
      this.disabled = true;
      try { await apiCm('pr_bloquear', { body: { contato_id: c.id, motivo: m.querySelector('#pr-bl-motivo').value } }); prFechaModal(); toast('Contato bloqueado'); await recarrega(); }
      catch (e) { toast(e.message, true); this.disabled = false; }
    });
  });
}
function prNovoLead() {
  const eu = PR.eu;
  const m = prModal('<h3>Novo lead</h3><p class="sub">Para um contato só. Para muitos de uma vez, use Disparos → Listas → Gerar lista.</p><div class="pr-duas">' +
    '<div class="field"><label for="pr-n-fantasia">Empresa (nome fantasia)</label><input type="text" id="pr-n-fantasia" maxlength="160"></div>' +
    '<div class="field"><label for="pr-n-resp">Responsável comercial</label><input type="text" id="pr-n-resp" maxlength="120"></div>' +
    '<div class="field"><label for="pr-n-tel">Telefone (com DDD)</label><input type="tel" id="pr-n-tel" maxlength="22" placeholder="(13) 99999-0000"></div>' +
    '<div class="field"><label for="pr-n-cnpj">CNPJ (opcional)</label><input type="text" id="pr-n-cnpj" maxlength="20"></div>' +
    '<div class="field"><label for="pr-n-cidade">Cidade</label><input type="text" id="pr-n-cidade" maxlength="80"></div>' +
    '<div class="field"><label for="pr-n-seg">Segmento</label><select id="pr-n-seg">' + prOpcoes(eu.segmentos.map(function (s) { return [s.id, s.nome]; }), '', 'Sem segmento') + '</select></div></div>' +
    '<p class="small muted" style="margin:12px 0 0">O lead nasce com a autorização de contato "não verificada". Ter o telefone não é o mesmo que ter autorização.</p>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="pr-n-ok">Cadastrar</button></div>');
  m.querySelector('#pr-n-ok').addEventListener('click', async function () {
    const v = function (id) { return m.querySelector(id).value; };
    this.disabled = true;
    try {
      const r = await apiCm('pr_lead_salvar', { body: { nome_fantasia: v('#pr-n-fantasia'), responsavel: v('#pr-n-resp'), telefone: v('#pr-n-tel'), cnpj: v('#pr-n-cnpj'), cidade: v('#pr-n-cidade'), segmento_id: v('#pr-n-seg') || null } });
      prFechaModal(); toast('Lead cadastrado'); if (PR.aoMudar) PR.aoMudar(); prAbreLead(r.contato.id);
    } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}

/* ---------------- exportar em planilha (CSV que o Excel abre) ---------------- */
async function prExporta(params, nome) {
  if (!confirm('Baixar estes contatos em planilha?\n\nO arquivo terá dados de empresas e pessoas: guarde com cuidado e não repasse. O download fica registrado no seu nome.')) return;
  const colunas = [['nome_fantasia', 'Nome fantasia'], ['razao_social', 'Razão social'], ['cnpj', 'CNPJ'], ['responsavel', 'Responsável'], ['telefone', 'Telefone'], ['email', 'E-mail'], ['site', 'Site'], ['instagram', 'Instagram'],
    ['cidade', 'Cidade'], ['uf', 'UF'], ['cnae', 'CNAE'], ['capital_social', 'Capital social'], ['porte', 'Porte'], ['origem_nome', 'Origem'], ['etapa_nome', 'Etapa'], ['autorizacao_nome', 'Autorização de contato']];
  const linhas = [];
  toast('Preparando a planilha…');
  try {
    for (let p = 1; p <= 60; p++) {
      const r = await apiCm('pr_exportar', { params: Object.assign({ pagina: p }, params) });
      r.itens.forEach(function (x) { linhas.push(x); });
      if (r.acabou) break;
    }
  } catch (e) { return toast(e.message, true); }
  // texto que começa com = + - @ é escrito com um apóstrofo na frente: o Excel não executa como fórmula
  const cel = function (v) { let t = v === null || v === undefined ? '' : String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const csv = [colunas.map(function (c) { return cel(c[1]); }).join(';')].concat(linhas.map(function (x) { return colunas.map(function (c) { return cel(c[0] === 'cnpj' ? prCnpj(x.cnpj) : (c[0] === 'telefone' ? prFone(x.telefone) : x[c[0]])); }).join(';'); })).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([String.fromCharCode(0xFEFF) + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'prospeccao-' + String(nome || 'leads').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  toast(linhas.length + (linhas.length === 1 ? ' contato exportado' : ' contatos exportados'));
}
