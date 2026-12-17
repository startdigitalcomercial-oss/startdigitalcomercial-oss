/* ============================================================
   VAGAS — PAINEL DA PRÉ-QUALIFICAÇÃO: TODO NÚMERO ABRE A SUA LISTA
   ------------------------------------------------------------
   Fica no topo de Vagas → Pré-Qualificações.
     1. Os números (em triagem, iniciadas, aguardando resposta,
        pré-qualificados, entrevistas agendadas…) são botões.
     2. Clicar abre um painel lateral com EXATAMENTE os candidatos
        que formam aquele número — com busca, filtro, ordenação e
        páginas — sem sair da tela.
     3. Dali: ficha, currículo, conversa, pré-qualificação e o
        atendimento pelo WhatsApp de recrutamento.
     4. Os filtros do topo (período, vaga, setor, recrutador) valem
        para os números E para as listas, juntos.
     5. Tudo se atualiza sozinho a cada 10 segundos, sem F5.
   O número e a lista saem da mesma conta, feita no servidor
   (api/_lib/vg-dash.js): por isso nunca discordam.
   Usa o que já existe no painel (api, esc, toast, abreCandidato…).
   ============================================================ */
const VD = { f: { periodo: 'tudo', de: '', ate: '', vaga: '', setor: '', rec: '' }, d: null, selo: '', seq: 0, parado: false, relogio: null,
  aberto: '', origem: null, l: { busca: '', st: '', ordem: 'ultima', dir: 'desc', pagina: 1 }, opcoesSelo: '' };
const VD_POR_PAGINA = 20;
const VD_PERIODOS = [['tudo', 'Todo o período'], ['hoje', 'Hoje'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['mes', 'Este mês'], ['datas', 'Escolher datas…']];
const VD_PADRAO = [['triagem', 'candidatos em triagem'], ['iniciadas', 'pré-qualificações iniciadas'], ['aguardando', 'aguardando resposta'], ['andamento', 'em andamento'], ['pre_qualificados', 'pré-qualificados'],
  ['revisao', 'aguardando revisão'], ['agendadas', 'entrevistas agendadas'], ['sem_resposta', 'sem resposta'], ['desistiu', 'não interessados'], ['atencao', 'precisam de atenção']];
const VD_ORDENS = [['ultima', 'Última interação'], ['nome', 'Nome'], ['vaga', 'Vaga'], ['nota', 'Nota'], ['entrevista', 'Entrevista'], ['rotulo', 'Status'], ['recrutador', 'Recrutador']];
const VD_SETA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M9.5 8H16v6.5"/></svg>';

(function vdEstilo() {
  if (document.getElementById('vd-estilo')) return;
  const e = document.createElement('style'); e.id = 'vd-estilo';
  e.textContent =
    // filtros do topo
    '.vd-filtros{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:18px 0 0}.vd-filtros+.pq-inds{margin-top:12px}' +
    '.vd-filtros select,.vd-filtros input[type=date]{height:34px;padding:0 10px;font-size:13px;width:auto;max-width:220px;min-width:0}.vd-filtros [hidden]{display:none!important}' +
    // os números viram botões
    '.pq-inds.vd-inds{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}@media (min-width:1180px){.pq-inds.vd-inds{grid-template-columns:repeat(5,minmax(0,1fr))}}' +
    'button.vd-tile{appearance:none;-webkit-appearance:none;display:block;width:100%;height:auto;text-align:left;font:inherit;color:inherit;cursor:pointer;position:relative;padding:13px 34px 13px 15px;margin:0;' +
    'transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease,background-color .16s ease}' +
    'button.vd-tile:hover{border-color:var(--accent);transform:translateY(-1px);box-shadow:0 6px 18px rgba(0,0,0,.12)}' +
    'button.vd-tile:active{transform:none}button.vd-tile:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    'button.vd-tile.on{border-color:var(--accent);background:var(--accent-tint)}' +
    '.vd-tile .vd-seta{position:absolute;top:11px;right:11px;width:16px;height:16px;color:var(--label-3);opacity:.55;transition:opacity .16s ease,transform .16s ease,color .16s ease}' +
    '.vd-tile .vd-seta svg{width:16px;height:16px;display:block;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.vd-tile:hover .vd-seta,.vd-tile.on .vd-seta{opacity:1;color:var(--accent);transform:translate(1px,-1px)}' +
    '.vd-tile b{transition:opacity .2s ease}.vd-tile.vd-muda b{opacity:.35}' +
    // painel lateral
    '.vd-fundo{position:fixed;inset:0;z-index:57;background:rgba(0,0,0,.34);opacity:0;transition:opacity .22s ease}.vd-fundo.aberto{opacity:1}' +
    '.vd-painel{position:fixed;top:0;right:0;bottom:0;z-index:58;width:min(1060px,100%);display:flex;flex-direction:column;background:var(--canvas);border-left:1px solid var(--hairline);box-shadow:var(--shadow-3);' +
    'transform:translateX(28px);opacity:0;transition:transform .24s cubic-bezier(.3,0,.2,1),opacity .2s ease}.vd-painel.aberto{transform:none;opacity:1}' +
    '.vd-cab{display:flex;gap:14px;align-items:flex-start;padding:18px 22px 14px;border-bottom:1px solid var(--hairline)}.vd-cab>div{flex:1;min-width:0}' +
    '.vd-cab h2{margin:0;font-size:20px;font-weight:650;letter-spacing:-.02em}.vd-cab p{margin:4px 0 0;font-size:13px;color:var(--label-2);overflow-wrap:anywhere}' +
    '.vd-x{flex:none;width:34px;height:34px;border-radius:10px;border:1px solid var(--hairline);background:transparent;color:var(--label);cursor:pointer;font-size:17px;line-height:1}.vd-x:hover{border-color:var(--hairline-strong)}' +
    '.vd-barra{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px 22px;border-bottom:1px solid var(--hairline)}' +
    '.vd-barra input[type=search]{flex:1 1 220px;min-width:0;height:36px;padding:0 12px;font-size:14px}.vd-barra select{height:36px;padding:0 10px;font-size:13px;width:auto;max-width:210px}' +
    '.vd-barra [hidden]{display:none!important}' +
    '.vd-corpo{flex:1;overflow-y:auto;overflow-x:hidden;padding:0 22px 16px}' +
    '.vd-linha .tag{max-width:100%;white-space:normal;text-align:left;height:auto;line-height:1.3;padding-top:3px;padding-bottom:3px}' +
    '.vd-colunas,.vd-linha .vd-dados{display:grid;grid-template-columns:minmax(170px,1.6fr) 124px 204px 52px 112px 112px minmax(96px,1fr);gap:10px;align-items:center}' +
    '.vd-colunas{position:sticky;top:0;z-index:1;background:var(--canvas);padding:10px 0 8px;border-bottom:1px solid var(--hairline)}' +
    '.vd-colunas button{appearance:none;background:none;border:0;padding:0;margin:0;font:inherit;font-size:11.5px;font-weight:600;letter-spacing:.02em;color:var(--label-3);text-align:left;cursor:pointer;white-space:nowrap}' +
    '.vd-colunas button:hover{color:var(--label)}.vd-colunas button.on{color:var(--label)}' +
    '.vd-linha{padding:12px 0;border-bottom:1px solid var(--hairline)}.vd-linha .vd-dados{font-size:13.5px;min-width:0}.vd-linha .vd-dados>div{min-width:0;overflow-wrap:anywhere}' +
    '.vd-nome{font-weight:600;font-size:14.5px;background:none;border:0;padding:0;margin:0;color:var(--label);cursor:pointer;text-align:left;font-family:inherit;overflow-wrap:anywhere}.vd-nome:hover{text-decoration:underline}' +
    '.vd-vaga{font-size:12.5px;color:var(--label-2);margin-top:2px}.vd-fraco{color:var(--label-3)}.vd-num{font-variant-numeric:tabular-nums}' +
    '.vd-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}' +
    '.vd-rot{display:none;font-size:11px;color:var(--label-3);margin-bottom:1px}' +
    '.vd-vazio{padding:34px 0;text-align:center;color:var(--label-2);font-size:14px}' +
    '.vd-pe{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 22px;border-top:1px solid var(--hairline);font-size:13px;color:var(--label-2)}' +
    '.vd-pe .vd-pag{display:flex;gap:6px;align-items:center}' +
    '@media (max-width:900px){.vd-colunas{display:none}.vd-linha .vd-dados{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px;align-items:start}.vd-linha .vd-dados>div:first-child{grid-column:1/-1}.vd-rot{display:block}' +
    '.vd-cab,.vd-barra,.vd-pe{padding-left:16px;padding-right:16px}.vd-corpo{padding:0 16px 12px}}' +
    '@media (prefers-reduced-motion:reduce){button.vd-tile,.vd-tile .vd-seta,.vd-painel,.vd-fundo{transition:none}button.vd-tile:hover{transform:none}}';
  document.head.appendChild(e);
})();

/* ---------------- pequenos ajudantes ---------------- */
function vdFone(n) {
  n = String(n || '').replace(/\D+/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return n.length === 11 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7) : (n.length === 10 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6) : n);
}
function vdDataHora(iso) { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function vdCurta(iso) { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ''); }
function vdHa(iso) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return 'há ' + min + ' min';
  if (min < 1440) return 'há ' + Math.floor(min / 60) + ' h';
  if (min < 10080) return 'há ' + Math.floor(min / 1440) + (Math.floor(min / 1440) === 1 ? ' dia' : ' dias');
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: '2-digit' });
}
function vdCor(l) {
  const mapa = { andamento: 'tag-azul', agendando: 'tag-azul', fila: 'tag-azul', agendada: 'tag-verde', pre_qualificado: 'tag-verde', revisao: 'tag-ambar', erro: 'tag-vermelho' };
  return mapa[l.situacao] || 'pq-neutra';
}
function vdNota(n) { return n === null || n === undefined ? '—' : Number(n).toFixed(1).replace('.', ','); }
function vdVisivel() { const s = document.querySelector('section[data-painel="vgprequal"]'); return !!s && s.style.display !== 'none' && !!document.getElementById('pq-inds'); }
function vdGrupos() { return (VD.d && VD.d.grupos) || VD_PADRAO.map(function (g) { return { chave: g[0], rotulo: g[1], titulo: g[1].charAt(0).toUpperCase() + g[1].slice(1) }; }); }
function vdGrupo(chave) { return vdGrupos().filter(function (g) { return g.chave === chave; })[0] || null; }
function vdParams() {
  const f = VD.f, p = { periodo: f.periodo };
  if (f.periodo === 'datas') { if (f.de) p.de = f.de; if (f.ate) p.ate = f.ate; }
  if (f.vaga) p.vaga = f.vaga;
  if (f.setor) p.setor = f.setor;
  if (f.rec) p.recrutador = f.rec;
  return p;
}
function vdTemFiltro() { const f = VD.f; return f.periodo !== 'tudo' || !!f.vaga || !!f.setor || !!f.rec; }

/* ============================================================
   1. OS NÚMEROS E OS FILTROS DO TOPO
   ============================================================ */
function vdMonta() {
  const inds = document.getElementById('pq-inds');
  if (!inds) return;
  if (!document.getElementById('vd-filtros')) { inds.insertAdjacentHTML('beforebegin', '<div class="vd-filtros" id="vd-filtros"></div>'); VD.opcoesSelo = ''; }
  inds.classList.add('vd-inds');
  vdPinta();
  vdLigaRelogio();
  vdCarrega(true);
}
function vdPinta() {
  const inds = document.getElementById('pq-inds');
  if (!inds) return;
  const grupos = vdGrupos(), i = (VD.d && VD.d.indicadores) || null;
  // os botões são criados uma vez; depois só o número muda (quem está com o mouse em cima não perde o lugar)
  if (inds.querySelectorAll('button.vd-tile').length !== grupos.length) {
    inds.innerHTML = grupos.map(function (g) {
      return '<button type="button" class="pq-ind vd-tile" data-vd="' + g.chave + '"><b>—</b><span>' + esc(g.rotulo) + '</span><i class="vd-seta">' + VD_SETA + '</i></button>';
    }).join('');
    inds.querySelectorAll('button.vd-tile').forEach(function (b) { b.addEventListener('click', function () { vdAbre(b.dataset.vd, b); }); });
  }
  inds.querySelectorAll('button.vd-tile').forEach(function (b) {
    const g = vdGrupo(b.dataset.vd), n = i ? i[b.dataset.vd] : undefined, txt = n === undefined ? '—' : String(n);
    const num = b.querySelector('b');
    if (num.textContent !== txt) num.textContent = txt;
    b.classList.toggle('on', VD.aberto === b.dataset.vd);
    b.classList.remove('vd-muda');
    b.title = 'Ver os candidatos';
    b.setAttribute('aria-label', (n === undefined ? '' : n + ' ') + (g ? g.rotulo : '') + ': ver os candidatos');
  });
  vdFiltrosPinta();
  // muitos registros: avisa que os números consideram os 1.000 mais recentes de cada tipo
  let aviso = document.getElementById('vd-teto');
  if (VD.d && VD.d.cortado && !aviso) { inds.insertAdjacentHTML('afterend', '<p class="small muted" id="vd-teto" style="margin:-6px 2px 14px">Há mais de 1.000 registros: os números e as listas consideram os 1.000 mais recentes.</p>'); }
  else if (aviso && !(VD.d && VD.d.cortado)) aviso.remove();
}
// Os filtros só são redesenhados quando as OPÇÕES mudam (para não tirar o foco de quem está escolhendo).
function vdFiltrosPinta() {
  const el = document.getElementById('vd-filtros');
  if (!el) return;
  const o = (VD.d && VD.d.opcoes) || { vagas: [], setores: [], recrutadores: [] }, f = VD.f;
  const selo = JSON.stringify(o);
  if (selo === VD.opcoesSelo && el.firstChild) { const lp = document.getElementById('vd-f-limpa'); if (lp) lp.hidden = !vdTemFiltro(); return; }
  VD.opcoesSelo = selo;
  // uma opção escolhida que deixou de existir (vaga apagada, recrutador removido) volta para "todas"
  if (f.vaga && !o.vagas.some(function (v) { return v.id === f.vaga; })) f.vaga = '';
  if (f.rec && !o.recrutadores.some(function (r) { return r.id === f.rec; })) f.rec = '';
  if (f.setor && o.setores.indexOf(f.setor) < 0) f.setor = '';
  const sel = function (id, rotulo, itens, atual) {
    return '<select id="' + id + '" aria-label="' + rotulo + '"><option value="">' + rotulo + '</option>' + itens.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === atual ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('') + '</select>';
  };
  el.innerHTML = '<select id="vd-f-per" aria-label="Período">' + VD_PERIODOS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === f.periodo ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select>' +
    '<input type="date" id="vd-f-de" value="' + esc(f.de) + '" aria-label="De"' + (f.periodo === 'datas' ? '' : ' hidden') + '><input type="date" id="vd-f-ate" value="' + esc(f.ate) + '" aria-label="Até"' + (f.periodo === 'datas' ? '' : ' hidden') + '>' +
    (o.vagas.length > 1 || f.vaga ? sel('vd-f-vaga', 'Todas as vagas', o.vagas.map(function (v) { return [v.id, v.titulo]; }), f.vaga) : '') +
    (o.setores.length ? sel('vd-f-setor', 'Todos os setores', o.setores.map(function (s) { return [s, s]; }), f.setor) : '') +
    (o.recrutadores.length ? sel('vd-f-rec', 'Todos os recrutadores', o.recrutadores.map(function (r) { return [r.id, r.nome + (r.ativo ? '' : ' (inativo)')]; }), f.rec) : '') +
    '<button type="button" class="pq-mini" id="vd-f-limpa"' + (vdTemFiltro() ? '' : ' hidden') + '>Limpar filtros</button>';
  const muda = function () {
    // enquanto a resposta não chega, os números ficam esmaecidos (não mostram o valor do filtro anterior como se fosse o novo)
    document.querySelectorAll('#pq-inds button.vd-tile').forEach(function (b) { b.classList.add('vd-muda'); });
    VD.selo = ''; VD.l.pagina = 1;
    const lp = document.getElementById('vd-f-limpa'); if (lp) lp.hidden = !vdTemFiltro();
    vdCarrega(true);
  };
  const liga = function (id, chave) { const s = document.getElementById(id); if (s) s.addEventListener('change', function () { f[chave] = s.value; muda(); }); };
  liga('vd-f-vaga', 'vaga'); liga('vd-f-setor', 'setor'); liga('vd-f-rec', 'rec'); liga('vd-f-de', 'de'); liga('vd-f-ate', 'ate');
  document.getElementById('vd-f-per').addEventListener('change', function () {
    f.periodo = this.value;
    document.getElementById('vd-f-de').hidden = document.getElementById('vd-f-ate').hidden = f.periodo !== 'datas';
    muda();
  });
  document.getElementById('vd-f-limpa').addEventListener('click', function () {
    f.periodo = 'tudo'; f.de = f.ate = f.vaga = f.setor = f.rec = ''; VD.opcoesSelo = ''; vdFiltrosPinta(); muda();
  });
}

/* ---------------- buscar os dados (e continuar buscando) ---------------- */
async function vdCarrega(forca) {
  if (typeof TOKEN === 'undefined' || !TOKEN || VD.parado) return;
  const pedido = ++VD.seq;
  let r;
  try {
    const qs = new URLSearchParams(Object.assign({ action: 'pq_rec_dash' }, vdParams(), VD.selo && !forca ? { selo: VD.selo } : {}));
    const res = await fetch('/api/admin?' + qs.toString(), { headers: { Authorization: 'Bearer ' + TOKEN } });
    if (res.status === 401 || res.status === 403) { VD.parado = true; return; }                // sem acesso: para de perguntar, em silêncio
    r = await res.json();
  } catch (e) { return; }
  if (pedido !== VD.seq) return;                                            // o filtro mudou enquanto a resposta vinha: esta já não vale
  if (!r || !r.ok) return;
  if (r.igual) { document.querySelectorAll('#pq-inds button.vd-tile.vd-muda').forEach(function (b) { b.classList.remove('vd-muda'); }); return; }
  VD.d = r; VD.selo = r.selo || '';
  vdPinta();
  if (VD.aberto) vdLista();
}
function vdLigaRelogio() {
  if (VD.relogio) return;
  VD.relogio = setInterval(function () {
    if (document.hidden || !vdVisivel()) return;
    vdCarrega(false);
    if (VD.aberto) vdTempos();                                              // o "há 5 min" anda mesmo sem novidade
  }, 10000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && vdVisivel()) vdCarrega(false); });
}

/* ============================================================
   2. O PAINEL LATERAL COM OS CANDIDATOS DE UM NÚMERO
   ============================================================ */
function vdAbre(chave, origem) {
  if (!vdGrupo(chave)) return;
  VD.aberto = chave; VD.origem = origem || null;
  VD.l = { busca: '', st: '', ordem: chave === 'agendadas' ? 'entrevista' : 'ultima', dir: chave === 'agendadas' ? 'asc' : 'desc', pagina: 1 };
  let fundo = document.getElementById('vd-fundo'), painel = document.getElementById('vd-painel');
  if (!painel) {
    fundo = document.createElement('div'); fundo.id = 'vd-fundo'; fundo.className = 'vd-fundo';
    painel = document.createElement('aside'); painel.id = 'vd-painel'; painel.className = 'vd-painel';
    painel.setAttribute('role', 'dialog'); painel.setAttribute('aria-modal', 'true'); painel.setAttribute('aria-labelledby', 'vd-titulo');
    painel.innerHTML = '<div class="vd-cab"><div><h2 id="vd-titulo"></h2><p id="vd-sub"></p></div><button type="button" class="vd-x" id="vd-fechar" aria-label="Fechar a lista">✕</button></div>' +
      '<div class="vd-barra"><input type="search" id="vd-busca" placeholder="Buscar por nome, vaga, telefone ou recrutador…" aria-label="Buscar na lista" autocomplete="off">' +
      '<select id="vd-st" aria-label="Filtrar por status"></select>' +
      '<select id="vd-ordem" aria-label="Ordenar por">' + VD_ORDENS.map(function (o) { return '<option value="' + o[0] + '">Ordenar: ' + o[1] + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="pq-mini" id="vd-dir" style="height:36px"></button></div>' +
      '<div class="vd-corpo" id="vd-corpo"></div><div class="vd-pe" id="vd-pe"></div>';
    document.body.appendChild(fundo); document.body.appendChild(painel);
    fundo.addEventListener('click', vdFecha);
    painel.querySelector('#vd-fechar').addEventListener('click', vdFecha);
    painel.querySelector('#vd-busca').addEventListener('input', function () { VD.l.busca = this.value; VD.l.pagina = 1; vdLista(); });
    painel.querySelector('#vd-st').addEventListener('change', function () { VD.l.st = this.value; VD.l.pagina = 1; vdLista(); });
    painel.querySelector('#vd-ordem').addEventListener('change', function () { VD.l.ordem = this.value; VD.l.dir = (this.value === 'ultima' || this.value === 'nota') ? 'desc' : 'asc'; VD.l.pagina = 1; vdLista(); });
    painel.querySelector('#vd-dir').addEventListener('click', function () { VD.l.dir = VD.l.dir === 'asc' ? 'desc' : 'asc'; VD.l.pagina = 1; vdLista(); });
    // cliques dentro da lista (um ouvinte só: as linhas são redesenhadas a cada atualização)
    painel.addEventListener('click', function (ev) {
      const a = ev.target.closest('[data-vd-acao]'), col = ev.target.closest('[data-vd-col]'), pag = ev.target.closest('[data-vd-pag]');
      if (a) return vdAcao(a.dataset.vdAcao, a.dataset.id, a);
      if (col) { if (VD.l.ordem === col.dataset.vdCol) VD.l.dir = VD.l.dir === 'asc' ? 'desc' : 'asc'; else { VD.l.ordem = col.dataset.vdCol; VD.l.dir = (VD.l.ordem === 'ultima' || VD.l.ordem === 'nota') ? 'desc' : 'asc'; } VD.l.pagina = 1; return vdLista(); }
      if (pag && !pag.disabled) { VD.l.pagina += Number(pag.dataset.vdPag); vdLista(); document.getElementById('vd-corpo').scrollTop = 0; }
    });
  }
  painel.querySelector('#vd-busca').value = '';
  document.getElementById('vd-corpo').scrollTop = 0;
  vdLista();
  vdPinta();
  // abre com transição (no quadro seguinte, para o navegador ver o estado inicial)
  requestAnimationFrame(function () { fundo.classList.add('aberto'); painel.classList.add('aberto'); });
  setTimeout(function () { const x = document.getElementById('vd-fechar'); if (x && VD.aberto) x.focus(); }, 60);
}
function vdFecha() {
  const fundo = document.getElementById('vd-fundo'), painel = document.getElementById('vd-painel'), origem = VD.origem;
  VD.aberto = ''; VD.origem = null;
  if (painel) { painel.classList.remove('aberto'); fundo.classList.remove('aberto'); setTimeout(function () { if (!VD.aberto) { painel.remove(); fundo.remove(); } }, 240); }
  vdPinta();
  // a tela de trás não mudou de lugar; o foco volta para o número que foi clicado
  if (origem && document.body.contains(origem)) { try { origem.focus({ preventScroll: true }); } catch (e) { origem.focus(); } }
}
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape' || !VD.aberto) return;
  const gaveta = document.getElementById('gaveta');
  if (document.getElementById('pq-fundo') || (gaveta && gaveta.style.display !== 'none' && gaveta.style.display !== '')) return;   // tem algo aberto por cima
  vdFecha();
});

// A lista do número aberto: os candidatos que o servidor marcou naquele grupo, com a busca, o filtro e a ordem da vez.
function vdSelecao() {
  const l = VD.l, todas = ((VD.d && VD.d.linhas) || []).filter(function (x) { return x.grupos.indexOf(VD.aberto) >= 0; });
  const termo = l.busca.trim().toLowerCase(), digitos = termo.replace(/\D+/g, '');
  let vis = todas.filter(function (x) {
    if (l.st && x.rotulo !== l.st) return false;
    if (!termo) return true;
    return (x.nome + ' ' + x.vaga + ' ' + x.recrutador).toLowerCase().indexOf(termo) >= 0 || (digitos.length >= 3 && String(x.telefone).replace(/\D+/g, '').indexOf(digitos) >= 0);
  });
  const sinal = l.dir === 'asc' ? 1 : -1;
  const chave = function (x) {
    if (l.ordem === 'ultima') return new Date(x.ultima).getTime();
    if (l.ordem === 'entrevista') return x.entrevista ? new Date(x.entrevista).getTime() : null;
    if (l.ordem === 'nota') return x.nota;
    return String(x[l.ordem] || '').toLowerCase() || null;
  };
  vis = vis.map(function (x, i) { return [x, i]; }).sort(function (a, b) {
    const ka = chave(a[0]), kb = chave(b[0]);
    if (ka === null && kb === null) return a[1] - b[1];
    if (ka === null) return 1;                                              // sem valor (sem nota, sem entrevista) vai sempre para o fim
    if (kb === null) return -1;
    if (typeof ka === 'string') return (ka.localeCompare(kb) * sinal) || (a[1] - b[1]);
    return ((ka - kb) * sinal) || (a[1] - b[1]);
  }).map(function (p) { return p[0]; });
  return { todas: todas, visiveis: vis };
}
function vdResumoFiltros() {
  const f = VD.f, o = (VD.d && VD.d.opcoes) || { vagas: [], recrutadores: [] }, partes = [];
  if (f.periodo === 'datas') { if (f.de || f.ate) partes.push((f.de ? 'de ' + f.de.split('-').reverse().join('/') : '') + (f.ate ? ' até ' + f.ate.split('-').reverse().join('/') : '')); }
  else if (f.periodo !== 'tudo') partes.push((VD_PERIODOS.filter(function (p) { return p[0] === f.periodo; })[0] || [])[1]);
  if (f.vaga) partes.push('vaga ' + ((o.vagas.filter(function (v) { return v.id === f.vaga; })[0] || {}).titulo || ''));
  if (f.setor) partes.push('setor ' + f.setor);
  if (f.rec) partes.push('com ' + ((o.recrutadores.filter(function (r) { return r.id === f.rec; })[0] || {}).nome || ''));
  return partes.map(function (p) { return String(p).trim(); }).filter(Boolean).join(' · ');
}
function vdLista() {
  const corpo = document.getElementById('vd-corpo');
  if (!corpo || !VD.aberto) return;
  const g = vdGrupo(VD.aberto), l = VD.l, s = vdSelecao(), total = s.todas.length, n = s.visiveis.length, pode = typeof pqPode === 'function' ? pqPode().operar : false;
  const paginas = Math.max(1, Math.ceil(n / VD_POR_PAGINA));
  if (l.pagina > paginas) l.pagina = paginas;
  if (l.pagina < 1) l.pagina = 1;
  const ini = (l.pagina - 1) * VD_POR_PAGINA, pagina = s.visiveis.slice(ini, ini + VD_POR_PAGINA), filtros = vdResumoFiltros();
  document.getElementById('vd-titulo').textContent = g.titulo;
  document.getElementById('vd-sub').textContent = (VD.d ? total + (total === 1 ? ' candidato' : ' candidatos') : 'Carregando…') + (filtros ? ' · ' + filtros : '') + ' · atualiza sozinho';
  // status: só aparece quando a lista mistura mais de um
  const stSel = document.getElementById('vd-st'), rotulos = Array.from(new Set(s.todas.map(function (x) { return x.rotulo; }))).sort();
  if (l.st && rotulos.indexOf(l.st) < 0) { l.st = ''; return vdLista(); }
  const stHtml = '<option value="">Todos os status</option>' + rotulos.map(function (r) { return '<option' + (r === l.st ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('');
  if (stSel.dataset.html !== stHtml && document.activeElement !== stSel) { stSel.innerHTML = stHtml; stSel.dataset.html = stHtml; }
  stSel.hidden = rotulos.length < 2;
  document.getElementById('vd-ordem').value = l.ordem;
  const dir = document.getElementById('vd-dir');
  dir.textContent = l.dir === 'asc' ? '↑ Crescente' : '↓ Decrescente';
  dir.setAttribute('aria-label', 'Inverter a ordem (agora ' + (l.dir === 'asc' ? 'crescente' : 'decrescente') + ')');

  const seta = function (c) { return l.ordem === c ? (l.dir === 'asc' ? ' ↑' : ' ↓') : ''; };
  const col = function (c, t) { return '<button type="button" data-vd-col="' + c + '"' + (l.ordem === c ? ' class="on"' : '') + '>' + t + seta(c) + '</button>'; };
  let h = '<div class="vd-colunas">' + col('nome', 'Candidato') + '<button type="button" tabindex="-1" style="cursor:default" disabled>Telefone</button>' + col('rotulo', 'Status') + col('nota', 'Nota') + col('ultima', 'Última interação') + col('entrevista', 'Entrevista') + col('recrutador', 'Recrutador') + '</div>';
  if (!VD.d) h += '<div class="vd-vazio">Carregando…</div>';
  else if (!total) h += '<div class="vd-vazio">Nenhum candidato neste número agora.</div>';
  else if (!n) h += '<div class="vd-vazio">Nenhum candidato encontrado com esta busca.</div>';
  pagina.forEach(function (x) {
    const cel = function (rot, html) { return '<div><span class="vd-rot">' + rot + '</span>' + html + '</div>'; };
    h += '<div class="vd-linha" data-cand="' + x.id + '"><div class="vd-dados">' +
      '<div><button type="button" class="vd-nome" data-vd-acao="ficha" data-id="' + x.id + '">' + esc(x.nome) + '</button><div class="vd-vaga">' + esc(x.vaga || 'sem vaga') + '</div></div>' +
      cel('Telefone', x.telefone ? '<span class="vd-num">' + esc(vdFone(x.telefone)) + '</span>' : '<span class="vd-fraco">—</span>') +
      cel('Status', '<span class="tag ' + vdCor(x) + '">' + esc(x.rotulo) + '</span>' + (x.modo === 'manual' && x.sessao ? ' <span class="tag tag-roxo" title="Uma pessoa assumiu esta conversa">Manual</span>' : '') +
        (x.atencao ? ' <span class="tag tag-ambar" title="Esta conversa tem um aviso: abra a pré-qualificação para ver">Atenção</span>' : '')) +
      cel('Nota', '<span class="vd-num' + (x.nota === null ? ' vd-fraco' : '') + '">' + vdNota(x.nota) + '</span>') +
      cel('Última interação', '<span data-vd-ha="' + esc(x.ultima) + '" title="' + esc(vdDataHora(x.ultima)) + '">' + esc(vdHa(x.ultima)) + '</span>') +
      cel('Entrevista', x.entrevista ? '<span class="vd-num">' + esc(vdCurta(x.entrevista)) + '</span>' : '<span class="vd-fraco">—</span>') +
      cel('Recrutador', x.recrutador ? esc(x.recrutador) : '<span class="vd-fraco">—</span>') + '</div>' +
      '<div class="vd-acoes"><button type="button" class="pq-mini" data-vd-acao="ficha" data-id="' + x.id + '">Abrir ficha</button>' +
      (x.curriculo ? '<button type="button" class="pq-mini" data-vd-acao="curriculo" data-id="' + x.id + '">Currículo</button>' : '') +
      (x.sessao ? '<button type="button" class="pq-mini" data-vd-acao="conversa" data-id="' + x.id + '">Conversa</button>' : '') +
      '<button type="button" class="pq-mini" data-vd-acao="pq" data-id="' + x.id + '">' + (x.sessao ? 'Pré-qualificação' : (pode ? 'Iniciar pré-qualificação' : 'Pré-qualificação')) + '</button>' +
      (x.sessao && x.telefone ? '<button type="button" class="pq-mini" data-vd-acao="zap" data-id="' + x.id + '">Atender no WhatsApp</button>' : '') + '</div></div>';
  });
  // redesenha sem perder a rolagem de quem está lendo
  const rolagem = corpo.scrollTop;
  corpo.innerHTML = h;
  corpo.scrollTop = rolagem;
  document.getElementById('vd-pe').innerHTML = '<span>' + (n ? (ini + 1) + '–' + (ini + pagina.length) + ' de ' + n + (n !== total ? ' (de ' + total + ' no total)' : '') : (total ? '0 de ' + total : '')) + '</span>' +
    (paginas > 1 ? '<span class="vd-pag"><button type="button" class="pq-mini" data-vd-pag="-1"' + (l.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>Página ' + l.pagina + ' de ' + paginas + '</span>' +
      '<button type="button" class="pq-mini" data-vd-pag="1"' + (l.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '');
}
function vdTempos() { document.querySelectorAll('#vd-corpo [data-vd-ha]').forEach(function (el) { const t = vdHa(el.dataset.vdHa); if (el.textContent !== t) el.textContent = t; }); }

/* ============================================================
   3. DA LISTA PARA A FICHA (e as ações de cada candidato)
   ============================================================ */
async function vdFicha(id, aba) {
  if (!(BOARD.stages || []).length) { try { BOARD = await api('board'); } catch (e) { toast(e.message, true); return false; } }
  await abreCandidato(id);
  if (!atualCand || !atualCand.candidate || atualCand.candidate.id !== id) return false;
  if (aba && typeof desenhaGaveta === 'function') desenhaGaveta(aba);
  return true;
}
function vdEspera(seletor, ms) {
  return new Promise(function (ok) {
    const fim = Date.now() + (ms || 5000);
    (function olha() { const el = document.querySelector(seletor); if (el) return ok(el); if (Date.now() > fim) return ok(null); setTimeout(olha, 120); })();
  });
}
async function vdAcao(acao, id, botao) {
  if (acao === 'ficha') return vdFicha(id);
  if (acao === 'pq') return vdFicha(id, 'pq');
  if (acao === 'curriculo') {
    botao.disabled = true;
    try { const x = await api('curriculo_link', { params: { id: id } }); window.open(x.link || x.url, '_blank', 'noopener'); } catch (e) { toast(e.message, true); }
    botao.disabled = false; return;
  }
  // conversa e atendimento: a ficha abre na aba da pré-qualificação, já com a conversa aberta
  if (!(await vdFicha(id, 'pq'))) return;
  const conv = await vdEspera('#pq-gv .pq-conv');
  if (!conv) return;
  conv.open = true;
  const msgs = document.getElementById('pq-msgs');
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
  if (acao === 'conversa') { conv.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  // atender: se alguém já assumiu, o campo de escrever está pronto; senão, o caminho é "Assumir conversa"
  const texto = document.getElementById('pq-texto'), assumir = document.querySelector('#pq-gv [data-pq-acao="assumir"]');
  if (texto) { texto.scrollIntoView({ block: 'center', behavior: 'smooth' }); texto.focus({ preventScroll: true }); }
  else if (assumir) { assumir.scrollIntoView({ block: 'center', behavior: 'smooth' }); assumir.focus({ preventScroll: true }); toast('Para responder você mesmo, clique em "Assumir conversa": a IA para de falar com este candidato enquanto você atende.'); }
  else conv.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// O arquivo pode chegar depois de a página já estar na tela: nesse caso, monta agora.
if (document.getElementById('pq-inds')) vdMonta();
