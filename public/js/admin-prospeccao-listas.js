/* ============================================================
   PROSPECÇÃO — DISPAROS: listas, segmentos, bloqueio e permissões
   ------------------------------------------------------------
   Página Prospecção → Disparos, com as abas que já funcionam:
     • Listas            gerar (planilha CSV/XLSX ou base reaproveitada),
                         abrir, pesquisar, tirar contatos, exportar
     • Segmentos         os nichos que a Start prospecta
     • Lista de bloqueio quem pediu para não receber mensagens
     • Permissões        o que cada pessoa pode fazer (só o Dono)
   A planilha é lida no próprio navegador (sem biblioteca) e enviada
   ao servidor em levas; quem decide o que é válido, repetido ou
   bloqueado é sempre o servidor (api/_lib/prospeccao.js).
   Usa o que está no admin-prospeccao.js (PR, prModal, prAbreLead…).
   ============================================================ */
const PRD = { aba: 'listas', listas: null, lista: null, lf: { busca: '', pagina: 1 }, lsel: {}, ldados: null, selo: '', seq: 0, bloq: { busca: '', pagina: 1 } };
const PRD_ABAS = [['listas', 'Listas'], ['segmentos', 'Segmentos'], ['bloqueio', 'Lista de bloqueio'], ['whats', 'Meus WhatsApps'], ['acessos', 'Permissões']];
// o que cada coluna da planilha pode ser, e como reconhecer pelo título
const PRD_CAMPOS = [
  ['nome_fantasia', 'Nome fantasia', /fantasia|^nome$|empresa|estabelecimento|^name$|title|titulo/],
  ['razao_social', 'Razão social', /raz[aã]o|social/],
  ['cnpj', 'CNPJ', /cnpj/],
  ['telefone', 'Telefone', /telefone|celular|whats|fone|phone|contato|tel\b|ddd/],
  ['responsavel', 'Responsável comercial', /respons|s[oó]cio|propriet|dono|decisor|nome do contato/],
  ['email', 'E-mail', /e-?mail/],
  ['site', 'Site', /site|website|url|dom[ií]nio/],
  ['instagram', 'Instagram', /insta/],
  ['cidade', 'Cidade', /cidade|munic|city/],
  ['uf', 'Estado (UF)', /^uf$|estado|state/],
  ['cnae', 'CNAE', /^cnae|atividade/],
  ['capital_social', 'Capital social', /capital/],
  ['porte', 'Porte', /porte/],
  ['observacoes', 'Observações', /obs|nota|coment/],
  ['autorizacao', 'Autorizou contato (sim/não)', /autoriz|opt.?in|consent/]
];

(function prdEstilo() {
  if (document.getElementById('prd-estilo')) return;
  const e = document.createElement('style'); e.id = 'prd-estilo';
  e.textContent =
    '.prd-listas .pr-cab,.prd-listas .pr-lin{grid-template-columns:minmax(180px,1.8fr) 150px minmax(90px,1fr) 92px 78px 78px 78px 84px}' +
    '.prd-contatos .pr-cab,.prd-contatos .pr-lin{grid-template-columns:26px minmax(170px,1.6fr) 150px 128px minmax(110px,1fr) 150px 118px}' +
    '.prd-bloq .pr-cab,.prd-bloq .pr-lin{grid-template-columns:138px 150px minmax(120px,1fr) minmax(140px,1.4fr) 118px 96px}.prd-bloq .pr-lin,.prd-seg .pr-lin,.prd-ace .pr-lin{cursor:default}' +
    '.prd-seg .pr-cab,.prd-seg .pr-lin{grid-template-columns:minmax(150px,1fr) minmax(120px,1fr) minmax(160px,2fr) 84px 84px}' +
    '.prd-nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:10px;margin:14px 0}.prd-nums div{background:var(--surface);border:1px solid var(--hairline);border-radius:12px;padding:11px 13px}' +
    '.prd-nums b{display:block;font-size:22px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.prd-nums span{font-size:12.5px;color:var(--label-2)}.prd-nums .bom b{color:var(--green-soft,inherit)}' +
    '.prd-fontes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}' +
    'button.prd-fonte{appearance:none;text-align:left;font:inherit;color:inherit;background:var(--fill-1);border:1px solid var(--hairline);border-radius:14px;padding:14px 15px;cursor:pointer;transition:border-color .15s ease,transform .15s ease}' +
    'button.prd-fonte:hover:not(:disabled){border-color:var(--accent);transform:translateY(-1px)}button.prd-fonte:disabled{cursor:default;opacity:.62}' +
    '.prd-fonte b{display:block;font-size:14.5px;font-weight:600;margin-bottom:3px}.prd-fonte span{font-size:12.5px;color:var(--label-2);line-height:1.4;display:block}.prd-fonte span.tag{display:inline-block;margin-top:8px}' +
    '#prd-abas{display:inline-flex;max-width:100%;overflow-x:auto}#prd-abas button{flex:0 0 auto;white-space:nowrap}' +
    '.prd-mapa{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.2fr);gap:8px 12px;align-items:center;font-size:13.5px}.prd-mapa .h{font-size:11.5px;font-weight:600;color:var(--label-3)}' +
    '.prd-mapa select{height:34px;padding:0 28px 0 8px;font-size:13px}.prd-mapa .ex{color:var(--label-2);font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.prd-prog{height:8px;border-radius:999px;background:var(--fill-1);overflow:hidden;margin:12px 0 6px}.prd-prog i{display:block;height:100%;border-radius:999px;background:var(--accent);transition:width .3s ease}' +
    '.prd-chips{display:flex;gap:6px 14px;flex-wrap:wrap;font-size:13.5px}.prd-chips label{display:inline-flex;gap:7px;align-items:center;cursor:pointer}.prd-chips input,.prd-ace input{width:15px;height:15px;margin:0;accent-color:var(--accent);flex:none}' +
    '.prd-ace{display:grid;gap:0}.prd-ace .pes{padding:14px 0;border-top:1px solid var(--hairline)}.prd-ace .pes:first-child{border-top:0}.prd-ace .caps{display:flex;gap:8px 18px;flex-wrap:wrap;margin-top:8px;font-size:13.5px}' +
    '.prd-ace .caps label{display:inline-flex;gap:7px;align-items:center;cursor:pointer}.prd-volta{background:none;border:0;padding:0;font:inherit;font-size:13px;color:var(--label-2);cursor:pointer}.prd-volta:hover{color:var(--label)}' +
    '@media (max-width:860px){.prd-listas .pr-cab,.prd-contatos .pr-cab,.prd-bloq .pr-cab,.prd-seg .pr-cab{display:none}.prd-listas .pr-lin,.prd-bloq .pr-lin,.prd-seg .pr-lin{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}' +
    '.prd-listas .pr-lin>div:first-child,.prd-bloq .pr-lin>div:nth-child(4),.prd-seg .pr-lin>div:nth-child(3){grid-column:1/-1}.prd-contatos .pr-lin{grid-template-columns:26px repeat(2,minmax(0,1fr));align-items:start}' +
    '.prd-contatos .pr-lin>div:first-child{grid-row:1/span 5}.prd-contatos .pr-lin>div:nth-child(2){grid-column:2/-1}.prd-fontes,.prd-mapa{grid-template-columns:1fr}.prd-mapa .h{display:none}}';
  document.head.appendChild(e);
})();

/* ============================================================
   A PÁGINA E AS ABAS
   ============================================================ */
async function carregaPrDisparos() {
  const el = document.getElementById('pr-disparos');
  if (!el) return;
  try { await prEu(); } catch (e) { el.innerHTML = '<div class="alert alert-erro" style="margin-top:18px">' + esc(e.message) + '</div>'; return; }
  // cada aba pede a sua permissão: Permissões é só do Dono, Meus WhatsApps é de quem conecta números, o resto é de quem vê os leads
  const abas = PRD_ABAS.filter(function (a) { return a[0] === 'acessos' ? PR.eu.dono : (a[0] === 'whats' ? prPode('whatsapps') : prPode('ver_leads')); });
  if (!abas.length) return prSemAcesso(el);
  if (!abas.some(function (a) { return a[0] === PRD.aba; })) PRD.aba = abas[0][0];
  el.innerHTML = '<div class="segmented" id="prd-abas" style="margin:18px 0 4px">' + abas.map(function (a) { return '<button data-a="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div><div id="prd-corpo"><div class="loading-page">Carregando…</div></div>';
  el.querySelectorAll('#prd-abas button').forEach(function (b) { b.addEventListener('click', function () { PRD.aba = b.dataset.a; PRD.lista = null; prdDesenha(); }); });
  PR.aoMudar = function () { prDisparosAtualiza(); };
  prLigaRelogio();
  prdDesenha();
}
function prdDesenha() {
  document.querySelectorAll('#prd-abas button').forEach(function (b) { b.classList.toggle('on', b.dataset.a === PRD.aba); });
  PRD.selo = '';
  if (PRD.aba === 'segmentos') return prdSegmentos();
  if (PRD.aba === 'bloqueio') return prdBloqueio();
  if (PRD.aba === 'acessos') return prdAcessos();
  if (PRD.aba === 'whats') return prdWhats();
  return PRD.lista ? prdListaAbre(PRD.lista, true) : prdListas(true);
}
// Meus WhatsApps mora em outro arquivo, que só é baixado quando alguém abre a aba.
function prdWhats() {
  const corpo = document.getElementById('prd-corpo');
  if (typeof prwAbre === 'function') return prwAbre();
  corpo.innerHTML = '<div class="loading-page">Carregando…</div>';
  if (document.getElementById('prw-js')) return;                               // já está vindo
  const s = document.createElement('script'); s.id = 'prw-js'; s.src = '/js/admin-prospeccao-whats.js';
  s.onload = function () { if (PRD.aba === 'whats' && typeof prwAbre === 'function') prwAbre(); };
  s.onerror = function () { s.remove(); if (PRD.aba === 'whats') corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">Não consegui abrir esta parte da tela. Atualize a página e tente de novo.</div>'; };
  document.head.appendChild(s);
}
// chamado pelo relógio (a cada 15 s) e depois de cada mudança feita na ficha de um lead
function prDisparosAtualiza() {
  if (!document.getElementById('prd-corpo') || document.getElementById('pr-mfundo')) return;
  if (PRD.aba === 'whats') return typeof prwAtualiza === 'function' ? prwAtualiza() : undefined;
  if (PRD.aba === 'listas') return PRD.lista ? prdListaAbre(PRD.lista, false) : prdListas(false);
}

/* ============================================================
   LISTAS
   ============================================================ */
async function prdListas(forca) {
  const corpo = document.getElementById('prd-corpo');
  if (!corpo) return;
  const pedido = ++PRD.seq;
  let d;
  try { d = await apiCm('pr_listas'); } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PRD.seq || PRD.aba !== 'listas' || PRD.lista) return;
  const selo = JSON.stringify(d.listas);
  if (!forca && selo === PRD.selo) return;
  PRD.selo = selo; PRD.listas = d; PR.eu.segmentos = d.segmentos;
  const n = function (v) { return v === null || v === undefined ? '—' : v; };
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  corpo.innerHTML = '<div class="pr-topo"><p class="sub" style="margin:0;max-width:640px">Cada lista é um conjunto de empresas para prospectar. A mesma empresa nunca vira dois cadastros, mesmo que apareça em várias listas.</p><span class="pr-vago"></span>' +
    (prPode('gerar_listas') ? '<button class="btn btn-sm" id="prd-gerar">Gerar lista</button>' : '') + '</div>' +
    '<div class="pr-tab prd-listas"><div class="pr-cab"><div>Lista</div><div>Origem</div><div>Segmento</div><div>Criada em</div><div>Contatos</div><div>Com telefone</div><div>Autorizados</div><div>Trabalhados</div></div>' +
    (d.listas.length ? d.listas.map(function (l) {
      return '<div class="pr-lin" data-lista="' + l.id + '"><div><div class="n">' + esc(l.nome) + (l.status === 'gerando' ? ' <span class="tag tag-ambar" title="A importação não foi concluída. Abra a lista para ver o que já entrou.">Incompleta</span>' : '') + '</div><div class="s">' + esc(l.nicho || 'sem nicho') + (l.criado_por ? ' · por ' + esc(l.criado_por) : '') + '</div></div>' +
        cel('Origem', esc(l.origem_nome)) + cel('Segmento', esc(l.segmento) || '<span class="pr-fraco">—</span>') + cel('Criada em', '<span class="pr-num">' + esc(prData(l.criado_em)) + '</span>') +
        cel('Contatos', '<span class="pr-num"><strong>' + n(l.total) + '</strong></span>') + cel('Com telefone', '<span class="pr-num">' + n(l.com_telefone) + '</span>') + cel('Autorizados', '<span class="pr-num">' + n(l.autorizados) + '</span>') + cel('Trabalhados', '<span class="pr-num">' + n(l.trabalhados) + '</span>') + '</div>';
    }).join('') : '<div class="pr-vazio">Nenhuma lista ainda.' + (prPode('gerar_listas') ? ' Clique em "Gerar lista" para importar uma planilha.' : '') + '</div>') + '</div><div style="height:40px"></div>';
  corpo.querySelectorAll('[data-lista]').forEach(function (l) { l.addEventListener('click', function () { PRD.lf = { busca: '', pagina: 1 }; PRD.lsel = {}; prdListaAbre(l.dataset.lista, true); }); });
  const g = document.getElementById('prd-gerar'); if (g) g.addEventListener('click', prdGerar);
}

/* ---- uma lista aberta: os contatos dela ---- */
async function prdListaAbre(id, forca) {
  const corpo = document.getElementById('prd-corpo');
  if (!corpo) return;
  PRD.lista = id;
  const pedido = ++PRD.seq, f = PRD.lf;
  let l = ((PRD.listas && PRD.listas.listas) || []).filter(function (x) { return x.id === id; })[0], d;
  try {
    if (!l || forca) { PRD.listas = await apiCm('pr_listas'); l = PRD.listas.listas.filter(function (x) { return x.id === id; })[0]; }
    if (!l) { PRD.lista = null; return prdListas(true); }
    d = await apiCm('pr_leads', { params: Object.assign({ lista: id, pagina: f.pagina, por: 30 }, f.busca.trim() ? { busca: f.busca.trim() } : {}) });
  } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PRD.seq || PRD.lista !== id) return;
  const selo = JSON.stringify([l, d]);
  if (!forca && selo === PRD.selo) return;
  PRD.selo = selo; PRD.ldados = d;
  const gera = prPode('gerar_listas'), paginas = Math.max(1, Math.ceil(d.total / d.por)), ini = (d.pagina - 1) * d.por, r = l.resumo;
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  const estavaNaBusca = document.activeElement && document.activeElement.id === 'prd-l-busca', cursor = estavaNaBusca ? document.activeElement.selectionStart : null;
  corpo.innerHTML = '<div class="pr-topo"><div><button class="prd-volta" id="prd-volta">‹ Todas as listas</button><h2 style="margin:6px 0 2px;font-size:20px;font-weight:650;letter-spacing:-.02em">' + esc(l.nome) + '</h2>' +
    '<div class="small muted">' + esc(l.origem_nome) + (l.segmento ? ' · ' + esc(l.segmento) : '') + ' · criada em ' + esc(prData(l.criado_em)) + (l.criado_por ? ' por ' + esc(l.criado_por) : '') + '</div></div><span class="pr-vago"></span>' +
    (prPode('exportar') ? '<button class="btn btn-sm btn-ghost" id="prd-l-exp">Exportar</button>' : '') + (gera ? '<button class="pr-mini perigo" id="prd-l-apagar">Apagar lista</button>' : '') + '</div>' +
    '<div class="prd-nums"><div><b>' + (l.total === null ? '—' : l.total) + '</b><span>contatos</span></div><div><b>' + (l.com_telefone === null ? '—' : l.com_telefone) + '</b><span>com telefone</span></div><div><b>' + (l.autorizados === null ? '—' : l.autorizados) + '</b><span>autorizados para contato</span></div>' +
    '<div><b>' + (l.trabalhados === null ? '—' : l.trabalhados) + '</b><span>já trabalhados</span></div>' + (r ? '<div><b>' + (r.duplicados || 0) + '</b><span>repetidos na origem</span></div><div><b>' + (r.invalidos || 0) + '</b><span>' + (l.origem === 'maps' ? 'sem telefone (ficaram de fora)' : 'inválidos descartados') + '</span></div>' : '') +
    (r && r.custo_usd !== undefined ? '<div><b>US$ ' + Number(r.custo_usd).toFixed(2).replace('.', ',') + '</b><span>cobrado pelo Apify nesta pesquisa</span></div>' : '') + '</div>' +
    (l.origem === 'maps' && l.status === 'gerando' ? '<div class="alert alert-aviso" style="margin:0 0 12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span style="flex:1 1 260px">A pesquisa no Google Maps desta lista ainda não terminou de entrar.</span>' +
      (gera ? '<button class="btn btn-sm" id="prd-l-maps">Acompanhar a pesquisa</button>' : '') + '</div>' : '') +
    (r && r.falha ? '<div class="alert alert-aviso" style="margin:0 0 12px">' + esc(r.falha) + '</div>' : '') +
    '<div class="pr-filtros"><input type="search" id="prd-l-busca" placeholder="Buscar nesta lista…" value="' + esc(f.busca) + '" autocomplete="off" aria-label="Buscar nesta lista"></div>' +
    '<div class="pr-tab prd-contatos"><div class="pr-cab"><div>' + (gera && d.itens.length ? '<input type="checkbox" id="prd-l-todos" aria-label="Marcar todos desta página">' : '') + '</div><div>Empresa</div><div>CNPJ</div><div>Telefone</div><div>Cidade</div><div>Etapa</div><div>Autorização</div></div>' +
    (d.itens.length ? d.itens.map(function (x) {
      return '<div class="pr-lin" data-lead="' + x.id + '"><div>' + (gera ? '<input type="checkbox" data-sel="' + x.id + '"' + (PRD.lsel[x.id] ? ' checked' : '') + ' aria-label="Marcar ' + esc(x.nome) + '">' : '') + '</div>' +
        '<div><div class="n">' + esc(x.nome) + (x.cliente_start ? ' <span class="tag tag-verde">Cliente</span>' : '') + '</div><div class="s">' + esc(x.razao_social && x.razao_social !== x.nome ? x.razao_social : (x.email || x.responsavel || '')) + '</div></div>' +
        cel('CNPJ', x.cnpj ? '<span class="pr-num">' + esc(prCnpj(x.cnpj)) + '</span>' : '<span class="pr-fraco">—</span>') + cel('Telefone', x.telefone ? '<span class="pr-num">' + esc(prFone(x.telefone)) + '</span>' : '<span class="pr-fraco">—</span>') +
        cel('Cidade', esc([x.cidade, x.uf].filter(Boolean).join(' / ')) || '<span class="pr-fraco">—</span>') + cel('Etapa', '<span class="tag ' + (PR_COR[x.etapa] || 'pr-neutra') + '">' + esc(x.etapa_nome) + '</span>') +
        cel('Autorização', '<span class="tag ' + (PR_AUT_COR[x.autorizacao] || 'pr-neutra') + '">' + esc(x.autorizacao_nome) + '</span>') + '</div>';
    }).join('') : '<div class="pr-vazio">' + (f.busca.trim() ? 'Nenhum contato encontrado com esta busca.' : 'Esta lista está vazia.') + '</div>') + '</div>' +
    '<div class="pr-barra" id="prd-l-barra" hidden></div>' +
    '<div class="pr-pe"><span>' + (d.total ? (ini + 1) + '–' + (ini + d.itens.length) + ' de ' + d.total : '') + '</span>' + (paginas > 1 ? '<span class="p"><button class="pr-mini" data-pag="-1"' + (d.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>Página ' + d.pagina + ' de ' + paginas + '</span>' +
      '<button class="pr-mini" data-pag="1"' + (d.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '') + '</div>';
  const busca = document.getElementById('prd-l-busca');
  if (estavaNaBusca) { busca.focus(); try { busca.setSelectionRange(cursor, cursor); } catch (e) { /* alguns navegadores não deixam em campo de busca */ } }
  let espera = null;
  busca.addEventListener('input', function () { const v = this.value; clearTimeout(espera); espera = setTimeout(function () { f.busca = v; f.pagina = 1; prdListaAbre(id, true); }, 260); });
  document.getElementById('prd-volta').addEventListener('click', function () { PRD.lista = null; prdListas(true); });
  corpo.querySelectorAll('[data-lead]').forEach(function (ln) { ln.addEventListener('click', function (ev) { if (ev.target.closest('input')) return; prAbreLead(ln.dataset.lead); }); });
  corpo.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { f.pagina += Number(b.dataset.pag); PRD.lsel = {}; prdListaAbre(id, true); window.scrollTo({ top: 0 }); }); });
  const barra = function () {
    const el = document.getElementById('prd-l-barra'), ids = Object.keys(PRD.lsel);
    el.hidden = !ids.length;
    if (!ids.length) return;
    el.innerHTML = '<strong>' + ids.length + (ids.length === 1 ? ' marcado' : ' marcados') + '</strong><span style="flex:1"></span><button class="pr-mini perigo" id="prd-l-tirar">Tirar da lista</button><button class="pr-mini" id="prd-l-desm">Desmarcar</button>';
    document.getElementById('prd-l-desm').addEventListener('click', function () { PRD.lsel = {}; prdListaAbre(id, true); });
    document.getElementById('prd-l-tirar').addEventListener('click', async function () {
      if (!confirm('Tirar ' + ids.length + (ids.length === 1 ? ' contato' : ' contatos') + ' desta lista?\n\nO cadastro e o histórico deles continuam no sistema.')) return;
      this.disabled = true;
      try { const x = await apiCm('pr_lista_tirar', { body: { lista_id: id, ids: ids } }); toast(x.removidos + (x.removidos === 1 ? ' contato saiu da lista' : ' contatos saíram da lista')); PRD.lsel = {}; prdListaAbre(id, true); }
      catch (e) { toast(e.message, true); this.disabled = false; }
    });
  };
  corpo.querySelectorAll('[data-sel]').forEach(function (c) { c.addEventListener('change', function () { if (c.checked) PRD.lsel[c.dataset.sel] = true; else delete PRD.lsel[c.dataset.sel]; barra(); }); });
  const todos = document.getElementById('prd-l-todos');
  if (todos) todos.addEventListener('change', function () { corpo.querySelectorAll('[data-sel]').forEach(function (c) { c.checked = todos.checked; if (todos.checked) PRD.lsel[c.dataset.sel] = true; else delete PRD.lsel[c.dataset.sel]; }); barra(); });
  barra();
  const exp = document.getElementById('prd-l-exp'); if (exp) exp.addEventListener('click', function () { prExporta({ lista: id }, l.nome); });
  const acomp = document.getElementById('prd-l-maps'); if (acomp) acomp.addEventListener('click', function () { acomp.disabled = true; prdCarrega('prm-js', '/js/admin-prospeccao-maps.js', function () { prmAcompanha(id, l.nome); }, function () { acomp.disabled = false; }); });
  const ap = document.getElementById('prd-l-apagar');
  if (ap) ap.addEventListener('click', async function () {
    if (!confirm('Apagar a lista "' + l.nome + '"?\n\nSó a lista some. Os ' + (l.total || 0) + ' contatos e o histórico deles continuam no sistema.')) return;
    try { await apiCm('pr_lista_apagar', { body: { id: id } }); toast('Lista apagada'); PRD.lista = null; prdListas(true); } catch (e) { toast(e.message, true); }
  });
}

/* ---- gerar lista: de onde vêm os contatos ---- */
function prdGerar() {
  const m = prModal('<h3>Gerar lista</h3><p class="sub">De onde vêm as empresas desta lista?</p><div class="prd-fontes">' +
    '<button class="prd-fonte" data-f="planilha"><b>Importar planilha</b><span>Arquivo XLSX ou CSV. Você escolhe qual coluna é o quê e vê a prévia antes de gravar.</span></button>' +
    '<button class="prd-fonte" data-f="base"><b>Reaproveitar a base</b><span>Monta uma lista nova com contatos que já estão no sistema, por filtro.</span></button>' +
    '<button class="prd-fonte" data-f="maps" disabled><b>Google Maps</b><span>Pesquisa de empresas por nicho e cidade, feita pelo Apify (serviço pago por uso, contratado pelo administrador).</span><span class="tag pr-neutra" id="prd-maps-tag">Verificando…</span></button>' +
    '<button class="prd-fonte" disabled><b>GOV — base pública de CNPJ</b><span>Pesquisa por CNAE, cidade e porte. A base da Receita é grande demais para o banco atual: depende de um fornecedor ou de um banco maior.</span><span class="tag tag-ambar">Ainda não configurado</span></button>' +
    '</div><div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>', true);
  m.querySelector('[data-f="planilha"]').addEventListener('click', prdPlanilha);
  m.querySelector('[data-f="base"]').addEventListener('click', prdReaproveitar);
  // Google Maps: só clica se a chave do Apify estiver no servidor; senão fica "ainda não configurado"
  const maps = m.querySelector('[data-f="maps"]'), tag = m.querySelector('#prd-maps-tag');
  apiCm('pr_maps_info').then(function (info) {
    if (!document.body.contains(m)) return;
    if (!info.configurado) { tag.className = 'tag tag-ambar'; tag.textContent = 'Ainda não configurado'; return; }
    tag.remove(); maps.disabled = false;
    maps.addEventListener('click', function () { maps.disabled = true; prdCarrega('prm-js', '/js/admin-prospeccao-maps.js', function () { prmAbre(info); }, function () { maps.disabled = false; }); });
  }).catch(function (e) { if (document.body.contains(m)) { tag.className = 'tag tag-ambar'; tag.textContent = 'Indisponível agora'; maps.title = e.message; } });
}
// Baixa um pedaço da tela só quando ele é usado (uma vez) e então chama a função.
function prdCarrega(id, src, depois, seFalhar) {
  if (document.getElementById(id) && document.getElementById(id).dataset.pronto) return depois();
  if (document.getElementById(id)) document.getElementById(id).remove();
  const s = document.createElement('script'); s.id = id; s.src = src;
  s.onload = function () { s.dataset.pronto = '1'; depois(); };
  s.onerror = function () { s.remove(); toast('Não consegui abrir esta parte da tela. Atualize a página e tente de novo.', true); if (seFalhar) seFalhar(); };
  document.head.appendChild(s);
}
function prdSegmentoHtml(prefixo) {
  return '<div class="field"><label for="' + prefixo + '-seg">Segmento</label><select id="' + prefixo + '-seg">' + prOpcoes(PR.eu.segmentos.filter(function (s) { return s.ativo; }).map(function (s) { return [s.id, s.nome]; }), '', 'Sem segmento') +
    (prPode('scripts') ? '<option value="__novo">+ Criar novo segmento…</option>' : '') + '</select></div><div class="field" id="' + prefixo + '-novo-c" hidden><label for="' + prefixo + '-novo">Nome do novo segmento</label><input type="text" id="' + prefixo + '-novo" maxlength="80" placeholder="Ex.: Advogados trabalhistas"></div>';
}
function prdSegmentoLiga(m, prefixo) { m.querySelector('#' + prefixo + '-seg').addEventListener('change', function () { m.querySelector('#' + prefixo + '-novo-c').hidden = this.value !== '__novo'; }); }
function prdSegmentoLe(m, prefixo) {
  const v = m.querySelector('#' + prefixo + '-seg').value;
  if (v === '__novo') { const n = m.querySelector('#' + prefixo + '-novo').value.trim(); return n ? { novo_segmento: n } : { erro: 'Escreva o nome do novo segmento.' }; }
  return v ? { segmento_id: v } : {};
}

/* ============================================================
   PLANILHA: ler o arquivo aqui mesmo, no navegador
   ============================================================ */
// CSV: acha o separador (; , ou tab), respeita aspas e quebras de linha dentro delas
function prdLeCsv(texto) {
  if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);   // marca invisível que o Excel põe no começo
  const primeira = texto.slice(0, texto.indexOf('\n') < 0 ? texto.length : texto.indexOf('\n'));
  const conta = function (c) { return primeira.split(c).length - 1; };
  const sep = conta(';') >= conta(',') && conta(';') >= conta('\t') ? ';' : (conta('\t') > conta(',') ? '\t' : ',');
  const linhas = []; let linha = [], campo = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; continue; }
    if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; linha.push(campo); campo = ''; linhas.push(linha); linha = []; }
    else campo += ch;
  }
  if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}
// XLSX é um arquivo ZIP com XML dentro. Aqui: acha os arquivos, descompacta e lê a primeira aba.
async function prdLeXlsx(buf) {
  const dv = new DataView(buf), bytes = new Uint8Array(buf), u16 = function (o) { return dv.getUint16(o, true); }, u32 = function (o) { return dv.getUint32(o, true); };
  let fim = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) { if (u32(i) === 0x06054b50) { fim = i; break; } }
  if (fim < 0) throw new Error('Este arquivo não parece ser uma planilha XLSX.');
  const total = u16(fim + 10), arquivos = {}; let pos = u32(fim + 16);
  const dec = new TextDecoder('utf-8');
  for (let n = 0; n < total; n++) {
    if (u32(pos) !== 0x02014b50) break;
    const metodo = u16(pos + 10), tamC = u32(pos + 20), nomeLen = u16(pos + 28), extraLen = u16(pos + 30), comLen = u16(pos + 32), local = u32(pos + 42);
    arquivos[dec.decode(bytes.subarray(pos + 46, pos + 46 + nomeLen))] = { metodo: metodo, tam: tamC, local: local };
    pos += 46 + nomeLen + extraLen + comLen;
  }
  const abre = async function (nome) {
    const a = arquivos[nome];
    if (!a) return null;
    const ini = a.local + 30 + u16(a.local + 26) + u16(a.local + 28), dados = bytes.subarray(ini, ini + a.tam);
    if (a.metodo === 0) return dec.decode(dados);
    if (a.metodo !== 8 || typeof DecompressionStream === 'undefined') throw new Error('Não consegui abrir esta planilha neste navegador. Salve como CSV e tente de novo.');
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(fluxo).text();
  };
  const xml = function (t) { return new DOMParser().parseFromString(t, 'application/xml'); };
  const textos = [];
  const ss = await abre('xl/sharedStrings.xml');
  if (ss) Array.prototype.forEach.call(xml(ss).getElementsByTagName('si'), function (si) {
    let t = '';
    Array.prototype.forEach.call(si.getElementsByTagName('t'), function (el) { if (el.parentNode.nodeName !== 'rPh') t += el.textContent; });
    textos.push(t);
  });
  const nomeAba = Object.keys(arquivos).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort(function (a, b) { return Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]); })[0];
  if (!nomeAba) throw new Error('A planilha não tem nenhuma aba com dados.');
  const linhas = [];
  Array.prototype.forEach.call(xml(await abre(nomeAba)).getElementsByTagName('row'), function (row) {
    const linha = [];
    Array.prototype.forEach.call(row.getElementsByTagName('c'), function (c) {
      const ref = c.getAttribute('r') || '', letras = ref.replace(/\d+/g, ''); let col = 0;
      for (let i = 0; i < letras.length; i++) col = col * 26 + (letras.charCodeAt(i) - 64);
      const tipo = c.getAttribute('t'), v = c.getElementsByTagName('v')[0];
      let valor = '';
      if (tipo === 's') valor = textos[Number(v ? v.textContent : -1)] || '';
      else if (tipo === 'inlineStr') valor = (c.getElementsByTagName('t')[0] || {}).textContent || '';
      else if (v) { valor = v.textContent; if (/^-?\d+(\.\d+)?E[+-]?\d+$/i.test(valor)) valor = Number(valor).toFixed(0); }   // número grande em notação científica (CNPJ, telefone)
      linha[(col || linha.length + 1) - 1] = valor;
    });
    for (let i = 0; i < linha.length; i++) if (linha[i] === undefined) linha[i] = '';
    linhas.push(linha);
  });
  return linhas;
}
async function prdLeArquivo(arq) {
  const buf = await arq.arrayBuffer();
  if (/\.xlsx$/i.test(arq.name)) return prdLeXlsx(buf);
  let texto;
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { texto = new TextDecoder('windows-1252').decode(buf); }   // planilha salva pelo Excel antigo
  return prdLeCsv(texto);
}

function prdPlanilha() {
  const m = prModal('<h3>Importar planilha</h3><p class="sub">Arquivo XLSX ou CSV, com uma empresa por linha e os títulos das colunas na primeira linha. Até 20.000 linhas.</p>' +
    '<div class="field"><label for="prd-arq">Arquivo</label><input type="file" id="prd-arq" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>' +
    '<div id="prd-passo"></div><div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>', true);
  m.querySelector('#prd-arq').addEventListener('change', async function () {
    const arq = this.files && this.files[0], passo = m.querySelector('#prd-passo');
    if (!arq) return;
    if (!/\.(xlsx|csv)$/i.test(arq.name)) { passo.innerHTML = '<div class="alert alert-erro">Use um arquivo .xlsx ou .csv. (Planilha .xls antiga: abra e salve como .xlsx.)</div>'; return; }
    if (arq.size > 15 * 1024 * 1024) { passo.innerHTML = '<div class="alert alert-erro">O arquivo passou de 15 MB. Divida em partes menores.</div>'; return; }
    passo.innerHTML = '<p class="small muted">Lendo o arquivo…</p>';
    let linhas;
    try { linhas = await prdLeArquivo(arq); } catch (e) { passo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
    linhas = linhas.filter(function (l) { return l.some(function (c) { return String(c == null ? '' : c).trim() !== ''; }); });
    if (linhas.length < 2) { passo.innerHTML = '<div class="alert alert-erro">A planilha precisa ter a linha de títulos e pelo menos uma linha de dados.</div>'; return; }
    if (linhas.length > 20001) { passo.innerHTML = '<div class="alert alert-erro">A planilha tem ' + (linhas.length - 1) + ' linhas. O limite é 20.000 por importação: divida o arquivo.</div>'; return; }
    prdMapear(m, arq.name, linhas);
  });
}
// Passo 2: qual coluna é o quê
function prdMapear(m, nomeArquivo, linhas) {
  const titulos = linhas[0].map(function (t) { return String(t == null ? '' : t).trim(); }), dados = linhas.slice(1), passo = m.querySelector('#prd-passo');
  const usados = {};
  const palpite = titulos.map(function (t) {
    const baixo = t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const c = PRD_CAMPOS.filter(function (x) { return !usados[x[0]] && x[2].test(baixo); })[0];
    if (c) usados[c[0]] = true;
    return c ? c[0] : '';
  });
  const exemplo = function (i) { return (dados.filter(function (l) { return String(l[i] == null ? '' : l[i]).trim(); })[0] || [])[i] || ''; };
  passo.innerHTML = '<div class="alert alert-info" style="margin-bottom:14px"><strong>' + dados.length + '</strong> ' + (dados.length === 1 ? 'linha encontrada' : 'linhas encontradas') + ' em ' + esc(nomeArquivo) + '. Confira qual coluna é o quê:</div>' +
    '<div class="prd-mapa"><div class="h">Coluna da planilha</div><div class="h">Vira este campo</div><div class="h">Exemplo</div>' + titulos.map(function (t, i) {
      return '<div><strong>' + esc(t || 'Coluna ' + (i + 1)) + '</strong></div><div><select data-col="' + i + '" aria-label="Campo da coluna ' + esc(t) + '">' + prOpcoes(PRD_CAMPOS.map(function (c) { return [c[0], c[1]]; }), palpite[i], 'Não importar') + '</select></div><div class="ex">' + esc(String(exemplo(i)).slice(0, 60)) + '</div>';
    }).join('') + '</div>' +
    '<div class="pr-duas" style="margin-top:16px"><div class="field"><label for="prd-p-nome">Nome da lista</label><input type="text" id="prd-p-nome" maxlength="120" value="' + esc(nomeArquivo.replace(/\.(xlsx|csv)$/i, '')) + '"></div>' +
    '<div class="field"><label for="prd-p-nicho">Nicho (opcional)</label><input type="text" id="prd-p-nicho" maxlength="80" placeholder="Ex.: Advogados"></div>' + prdSegmentoHtml('prd-p') + '</div>' +
    '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn btn-sm" id="prd-p-previa">Ver a prévia</button></div><div id="prd-previa"></div>';
  prdSegmentoLiga(m, 'prd-p');
  m.querySelector('#prd-p-previa').addEventListener('click', async function () {
    const mapa = {};
    let repetido = '';
    m.querySelectorAll('[data-col]').forEach(function (s) { if (!s.value) return; if (mapa[s.value] !== undefined) repetido = s.value; mapa[s.value] = Number(s.dataset.col); });
    if (repetido) return toast('Duas colunas estão apontando para "' + (PRD_CAMPOS.filter(function (c) { return c[0] === repetido; })[0] || [])[1] + '". Deixe só uma.', true);
    if (mapa.telefone === undefined && mapa.cnpj === undefined) return toast('Indique pelo menos a coluna do telefone ou a do CNPJ.', true);
    // monta as linhas já com os nomes dos campos (CNPJ que o Excel guardou como número perde os zeros da frente: repõe)
    const prontas = dados.map(function (l) {
      const o = {};
      Object.keys(mapa).forEach(function (k) { o[k] = String(l[mapa[k]] == null ? '' : l[mapa[k]]).trim(); });
      if (o.cnpj) { const d = o.cnpj.replace(/\D/g, ''); if (d.length >= 12 && d.length < 14) o.cnpj = ('00' + d).slice(-14); }
      return o;
    });
    this.disabled = true;
    try { await prdPrevia(m, prontas, nomeArquivo); } catch (e) { toast(e.message, true); }
    this.disabled = false;
  });
}
// Passo 3: a prévia. O servidor diz o que faria com cada linha, sem gravar nada.
async function prdPrevia(m, prontas, nomeArquivo) {
  const alvo = m.querySelector('#prd-previa'), LEVA = 250, vistos = {}, st = new Array(prontas.length);
  const r = { total: prontas.length, novos: 0, existentes: 0, duplicados: 0, invalidos: 0, bloqueados: 0 }, motivos = [];
  alvo.innerHTML = '<div class="prd-prog"><i style="width:0%"></i></div><p class="small muted" id="prd-pv-txt">Conferindo a planilha…</p>';
  for (let i = 0; i < prontas.length; i += LEVA) {
    const x = await apiCm('pr_importar', { body: { simular: true, linhas: prontas.slice(i, i + LEVA) } });
    x.linhas.forEach(function (ln, k) {
      let s = ln.st;
      // repetida em outra leva da mesma planilha (o servidor só enxerga uma leva por vez)
      if ((s === 'novo' || s === 'existente') && ln.chaves.some(function (c) { return vistos[c]; })) s = 'duplicado';
      if (s === 'novo' || s === 'existente') ln.chaves.forEach(function (c) { vistos[c] = true; });
      st[i + k] = s;
      r[{ novo: 'novos', existente: 'existentes', duplicado: 'duplicados', invalido: 'invalidos', bloqueado: 'bloqueados' }[s]]++;
      if (s === 'invalido' && motivos.length < 5) motivos.push('Linha ' + (i + k + 2) + ': ' + (ln.motivo || 'inválida'));
    });
    alvo.querySelector('.prd-prog i').style.width = Math.round(Math.min(prontas.length, i + LEVA) / prontas.length * 100) + '%';
    alvo.querySelector('#prd-pv-txt').textContent = 'Conferindo a planilha… ' + Math.min(prontas.length, i + LEVA) + ' de ' + prontas.length;
  }
  r.validos = r.novos + r.existentes;
  const n = function (v, rot, bom) { return '<div' + (bom ? ' class="bom"' : '') + '><b>' + v + '</b><span>' + rot + '</span></div>'; };
  alvo.innerHTML = '<div class="prd-nums">' + n(r.total, 'linhas na planilha') + n(r.validos, 'contatos válidos', true) + n(r.novos, 'novos no sistema') + n(r.existentes, 'já existiam') + n(r.duplicados, 'repetidos na planilha') + n(r.invalidos, 'inválidos') +
    (r.bloqueados ? n(r.bloqueados, 'na lista de bloqueio') : '') + '</div>' +
    (motivos.length ? '<p class="small muted" style="margin:0 0 10px">Exemplos de inválidos — ' + esc(motivos.join(' · ')) + (r.invalidos > motivos.length ? ' …' : '') + '</p>' : '') +
    '<p class="small muted" style="margin:0">Quem já existia entra na lista sem virar cadastro novo. Repetidos, inválidos e bloqueados ficam de fora. Todos nascem com a autorização de contato "não verificada", a não ser que a planilha diga o contrário.</p>' +
    (r.validos ? '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn btn-sm" id="prd-importar">Importar ' + r.validos + (r.validos === 1 ? ' contato' : ' contatos') + '</button></div>' : '<div class="alert alert-aviso" style="margin-top:12px">Nenhuma linha válida para importar. Confira as colunas escolhidas.</div>');
  alvo.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const botao = alvo.querySelector('#prd-importar');
  if (!botao) return;
  botao.addEventListener('click', async function () {
    const nome = m.querySelector('#prd-p-nome').value.trim(), seg = prdSegmentoLe(m, 'prd-p');
    if (!nome) return toast('Dê um nome para a lista.', true);
    if (seg.erro) return toast(seg.erro, true);
    botao.disabled = true;
    const fundo = document.getElementById('pr-mfundo'); if (fundo) fundo.dataset.trava = '1';        // não fecha no meio da gravação
    try {
      const criada = await apiCm('pr_lista_criar', { body: Object.assign({ nome: nome, nicho: m.querySelector('#prd-p-nicho').value, origem: 'planilha' }, seg) });
      const enviar = prontas.filter(function (_, i) { return st[i] === 'novo' || st[i] === 'existente'; });
      alvo.innerHTML = '<div class="prd-prog"><i style="width:0%"></i></div><p class="small muted" id="prd-pv-txt">Gravando… não feche esta janela.</p>';
      let naLista = 0;
      for (let i = 0; i < enviar.length; i += LEVA) {
        const x = await apiCm('pr_importar', { body: { lista_id: criada.id, linhas: enviar.slice(i, i + LEVA) } });
        naLista += x.na_lista || 0;
        alvo.querySelector('.prd-prog i').style.width = Math.round(Math.min(enviar.length, i + LEVA) / enviar.length * 100) + '%';
        alvo.querySelector('#prd-pv-txt').textContent = 'Gravando… ' + Math.min(enviar.length, i + LEVA) + ' de ' + enviar.length + '. Não feche esta janela.';
      }
      await apiCm('pr_lista_fechar', { body: { id: criada.id, resumo: Object.assign({ arquivo: nomeArquivo }, r) } });
      prFechaModal(); toast('Lista criada com ' + naLista + (naLista === 1 ? ' contato' : ' contatos'));
      await prEu(true);
      PRD.aba = 'listas'; PRD.lf = { busca: '', pagina: 1 }; PRD.lsel = {}; prdListaAbre(criada.id, true);
    } catch (e) {
      if (fundo) delete fundo.dataset.trava;
      alvo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + ' — o que já foi gravado está na lista (marcada como "Incompleta"). Você pode importar a mesma planilha de novo: quem já entrou não se repete.</div>';
    }
  });
}

/* ============================================================
   REAPROVEITAR A BASE
   ============================================================ */
function prdReaproveitar() {
  const eu = PR.eu, etapas = [['respondeu', 'Responderam'], ['interessado', 'Demonstraram interesse'], ['contato_futuro', 'Pediram contato depois'], ['qualificado', 'Qualificados que não agendaram'], ['no_show', 'Não compareceram'],
    ['realizada', 'Fizeram reunião e não fecharam'], ['sem_interesse', 'Sem interesse'], ['perdido', 'Perdidos'], ['novo', 'Novos, ainda não trabalhados']];
  const m = prModal('<h3>Reaproveitar a base</h3><p class="sub">Uma lista nova com quem já está no sistema. Quem está na lista de bloqueio ou não autorizou contato nunca entra.</p>' +
    '<div class="pr-sec" style="margin-top:0">Em que etapa estão</div><div class="prd-chips">' + etapas.map(function (e) { return '<label><input type="checkbox" data-et="' + e[0] + '"> ' + e[1] + '</label>'; }).join('') + '</div>' +
    '<div class="pr-duas" style="margin-top:14px"><div class="field"><label for="prd-r-lista">Lista anterior</label><select id="prd-r-lista">' + prOpcoes(((PRD.listas && PRD.listas.listas) || []).map(function (l) { return [l.id, l.nome]; }), '', 'Qualquer lista') + '</select></div>' +
    '<div class="field"><label for="prd-r-seg">Segmento dos contatos</label><select id="prd-r-seg">' + prOpcoes(eu.segmentos.map(function (s) { return [s.id, s.nome]; }), '', 'Qualquer segmento') + '</select></div>' +
    '<div class="field"><label for="prd-r-data">Sem movimentação desde</label><input type="date" id="prd-r-data"><div class="hint">Só quem não teve nenhuma atualização depois deste dia.</div></div>' +
    '<div class="field"><label for="prd-r-aut">Autorização de contato</label><select id="prd-r-aut"><option value="">Autorizados e não verificados</option><option value="autorizado">Somente autorizados</option></select></div></div>' +
    '<div class="prd-chips" style="margin-top:12px"><label><input type="checkbox" id="prd-r-tel" checked> Só quem tem telefone</label><label><input type="checkbox" id="prd-r-cli" checked> Deixar de fora quem já é cliente da Start</label></div>' +
    '<div style="display:flex;gap:10px;align-items:center;margin-top:14px;flex-wrap:wrap"><button class="btn btn-sm btn-ghost" id="prd-r-contar">Ver quantos contatos foram encontrados</button><strong id="prd-r-qtd"></strong></div>' +
    '<div class="pr-duas" style="margin-top:16px"><div class="field"><label for="prd-r-nome">Nome da nova lista</label><input type="text" id="prd-r-nome" maxlength="120"></div>' +
    '<div class="field"><label for="prd-r-max">Quantidade máxima (opcional)</label><input type="number" id="prd-r-max" min="1" max="5000" placeholder="Todos os encontrados"></div>' + prdSegmentoHtml('prd-r2') + '</div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prd-r-ok">Criar a lista</button></div>', true);
  prdSegmentoLiga(m, 'prd-r2');
  const filtros = function () {
    return { etapas: Array.prototype.map.call(m.querySelectorAll('[data-et]:checked'), function (c) { return c.dataset.et; }), lista: m.querySelector('#prd-r-lista').value, segmento: m.querySelector('#prd-r-seg').value,
      sem_contato_desde: m.querySelector('#prd-r-data').value, autorizacao: m.querySelector('#prd-r-aut').value, so_com_telefone: m.querySelector('#prd-r-tel').checked, sem_clientes: m.querySelector('#prd-r-cli').checked };
  };
  m.querySelector('#prd-r-contar').addEventListener('click', async function () {
    this.disabled = true;
    try { const x = await apiCm('pr_reaproveitar', { body: { simular: true, filtros: filtros() } }); m.querySelector('#prd-r-qtd').textContent = x.encontrados + (x.encontrados === 1 ? ' contato encontrado' : ' contatos encontrados'); }
    catch (e) { toast(e.message, true); }
    this.disabled = false;
  });
  m.querySelector('#prd-r-ok').addEventListener('click', async function () {
    const nome = m.querySelector('#prd-r-nome').value.trim(), seg = prdSegmentoLe(m, 'prd-r2');
    if (!nome) return toast('Dê um nome para a nova lista.', true);
    if (seg.erro) return toast(seg.erro, true);
    this.disabled = true;
    try {
      const x = await apiCm('pr_reaproveitar', { body: Object.assign({ nome: nome, filtros: filtros(), quantidade: m.querySelector('#prd-r-max').value || undefined }, seg) });
      prFechaModal(); toast('Lista criada com ' + x.na_lista + (x.na_lista === 1 ? ' contato' : ' contatos') + (x.bloqueados ? ' (' + x.bloqueados + ' bloqueados ficaram de fora)' : ''));
      await prEu(true);
      PRD.lf = { busca: '', pagina: 1 }; PRD.lsel = {}; prdListaAbre(x.id, true);
    } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}

/* ============================================================
   SEGMENTOS
   ============================================================ */
async function prdSegmentos() {
  const corpo = document.getElementById('prd-corpo');
  let d;
  try { d = await apiCm('pr_segmentos'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  PR.eu.segmentos = d.segmentos;
  const pode = prPode('scripts');
  corpo.innerHTML = '<div class="pr-topo"><p class="sub" style="margin:0;max-width:640px">Os nichos que a Start prospecta. Cada lista e cada lead pode ter um segmento; é por ele que os roteiros e os resultados serão separados.</p><span class="pr-vago"></span>' +
    (pode ? '<button class="btn btn-sm" id="prd-s-novo">+ Novo segmento</button>' : '') + '</div>' +
    '<div class="pr-tab prd-seg"><div class="pr-cab"><div>Segmento</div><div>Nicho</div><div>Descrição</div><div>Situação</div><div></div></div>' +
    (d.segmentos.length ? d.segmentos.map(function (s) {
      return '<div class="pr-lin"><div><div class="n">' + esc(s.nome) + '</div></div><div>' + (esc(s.nicho) || '<span class="pr-fraco">—</span>') + '</div><div class="pr-fraco">' + (esc(s.descricao) || '—') + '</div>' +
        '<div><span class="tag ' + (s.ativo ? 'tag-verde' : 'pr-neutra') + '">' + (s.ativo ? 'Ativo' : 'Inativo') + '</span></div><div>' + (pode ? '<button class="pr-mini" data-seg="' + s.id + '">Editar</button>' : '') + '</div></div>';
    }).join('') : '<div class="pr-vazio">Nenhum segmento ainda.' + (pode ? ' Crie o primeiro, por exemplo "Advogados".' : '') + '</div>') + '</div><div style="height:40px"></div>';
  const abre = function (s) {
    s = s || { nome: '', nicho: '', descricao: '', ativo: true };
    const m = prModal('<h3>' + (s.id ? 'Editar segmento' : 'Novo segmento') + '</h3><div class="field"><label for="prd-s-nome">Nome</label><input type="text" id="prd-s-nome" maxlength="80" value="' + esc(s.nome) + '" placeholder="Ex.: Advogados trabalhistas"></div>' +
      '<div class="field"><label for="prd-s-nicho">Nicho</label><input type="text" id="prd-s-nicho" maxlength="80" value="' + esc(s.nicho) + '" placeholder="Ex.: Advocacia"></div>' +
      '<div class="field"><label for="prd-s-desc">Descrição (opcional)</label><textarea id="prd-s-desc" rows="2" maxlength="400">' + esc(s.descricao) + '</textarea></div>' +
      '<div class="prd-chips"><label><input type="checkbox" id="prd-s-ativo"' + (s.ativo ? ' checked' : '') + '> Segmento ativo</label></div>' +
      '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prd-s-ok">Salvar</button></div>');
    m.querySelector('#prd-s-ok').addEventListener('click', async function () {
      this.disabled = true;
      try { await apiCm('pr_segmento_salvar', { body: { id: s.id, nome: m.querySelector('#prd-s-nome').value, nicho: m.querySelector('#prd-s-nicho').value, descricao: m.querySelector('#prd-s-desc').value, ativo: m.querySelector('#prd-s-ativo').checked } });
        prFechaModal(); toast('Segmento salvo'); prdSegmentos(); }
      catch (e) { toast(e.message, true); this.disabled = false; }
    });
  };
  const novo = document.getElementById('prd-s-novo'); if (novo) novo.addEventListener('click', function () { abre(null); });
  corpo.querySelectorAll('[data-seg]').forEach(function (b) { b.addEventListener('click', function () { abre(d.segmentos.filter(function (s) { return s.id === b.dataset.seg; })[0]); }); });
}

/* ============================================================
   LISTA DE BLOQUEIO
   ============================================================ */
async function prdBloqueio() {
  const corpo = document.getElementById('prd-corpo'), f = PRD.bloq;
  let d;
  try { d = await apiCm('pr_bloqueio', { params: Object.assign({ pagina: f.pagina }, f.busca ? { busca: f.busca } : {}) }); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (PRD.aba !== 'bloqueio') return;
  const paginas = Math.max(1, Math.ceil(d.total / d.por));
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  corpo.innerHTML = '<div class="pr-topo"><p class="sub" style="margin:0;max-width:640px">Quem pediu para não receber mensagens. Vale para todas as listas, campanhas e números. Contato bloqueado não entra em lista nenhuma.</p><span class="pr-vago"></span>' +
    (prPode('atender') ? '<button class="btn btn-sm" id="prd-b-novo">+ Bloquear telefone ou CNPJ</button>' : '') + '</div>' +
    '<div class="pr-filtros"><input type="search" id="prd-b-busca" placeholder="Buscar por telefone…" value="' + esc(f.busca) + '" autocomplete="off" aria-label="Buscar na lista de bloqueio"></div>' +
    '<div class="pr-tab prd-bloq"><div class="pr-cab"><div>Telefone</div><div>CNPJ</div><div>Nome</div><div>Motivo</div><div>Quando</div><div></div></div>' +
    (d.itens.length ? d.itens.map(function (s) {
      return '<div class="pr-lin">' + cel('Telefone', s.telefone ? '<span class="pr-num">' + esc(prFone(s.telefone)) + '</span>' : '<span class="pr-fraco">—</span>') + cel('CNPJ', s.cnpj ? '<span class="pr-num">' + esc(prCnpj(s.cnpj)) + '</span>' : '<span class="pr-fraco">—</span>') +
        cel('Nome', esc(s.nome) || '<span class="pr-fraco">—</span>') + cel('Motivo', esc(s.motivo)) + cel('Quando', '<span class="pr-num">' + esc(prData(s.em)) + '</span>' + (s.por ? '<div class="s">' + esc(s.por) + '</div>' : '')) +
        '<div>' + (PR.eu.dono ? '<button class="pr-mini" data-desb="' + s.id + '">Retirar</button>' : '') + '</div></div>';
    }).join('') : '<div class="pr-vazio">' + (f.busca ? 'Nenhum telefone encontrado.' : 'Ninguém na lista de bloqueio.') + '</div>') + '</div>' +
    '<div class="pr-pe"><span>' + (d.total ? d.total + (d.total === 1 ? ' registro' : ' registros') : '') + '</span>' + (paginas > 1 ? '<span class="p"><button class="pr-mini" data-pag="-1"' + (d.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>Página ' + d.pagina + ' de ' + paginas + '</span>' +
      '<button class="pr-mini" data-pag="1"' + (d.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '') + '</div>';
  let espera = null;
  document.getElementById('prd-b-busca').addEventListener('input', function () { const v = this.value; clearTimeout(espera); espera = setTimeout(async function () { f.busca = v; f.pagina = 1; await prdBloqueio(); const b = document.getElementById('prd-b-busca'); if (b) { b.focus(); try { b.setSelectionRange(v.length, v.length); } catch (e) { /* segue */ } } }, 300); });
  corpo.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { f.pagina += Number(b.dataset.pag); prdBloqueio(); }); });
  corpo.querySelectorAll('[data-desb]').forEach(function (b) {
    b.addEventListener('click', async function () {
      if (!confirm('Retirar este registro da lista de bloqueio?\n\nA pessoa volta a poder entrar em listas. Só faça isso se ela autorizou de novo.')) return;
      try { await apiCm('pr_desbloquear', { body: { id: b.dataset.desb } }); toast('Retirado da lista de bloqueio'); prdBloqueio(); } catch (e) { toast(e.message, true); }
    });
  });
  const novo = document.getElementById('prd-b-novo');
  if (novo) novo.addEventListener('click', function () {
    const m = prModal('<h3>Bloquear telefone ou CNPJ</h3><p class="sub">Use quando alguém pedir para não ser contatado, mesmo que ainda não esteja em nenhuma lista.</p><div class="pr-duas">' +
      '<div class="field"><label for="prd-b-tel">Telefone (com DDD)</label><input type="tel" id="prd-b-tel" maxlength="22"></div><div class="field"><label for="prd-b-cnpj">CNPJ</label><input type="text" id="prd-b-cnpj" maxlength="20"></div>' +
      '<div class="field"><label for="prd-b-nome">Nome (opcional)</label><input type="text" id="prd-b-nome" maxlength="120"></div><div class="field"><label for="prd-b-motivo">Motivo</label><input type="text" id="prd-b-motivo" maxlength="200" value="Pediu para não receber mensagens"></div></div>' +
      '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm btn-danger" id="prd-b-ok">Bloquear</button></div>');
    m.querySelector('#prd-b-ok').addEventListener('click', async function () {
      this.disabled = true;
      try { await apiCm('pr_bloquear', { body: { telefone: m.querySelector('#prd-b-tel').value, cnpj: m.querySelector('#prd-b-cnpj').value, nome: m.querySelector('#prd-b-nome').value, motivo: m.querySelector('#prd-b-motivo').value } });
        prFechaModal(); toast('Bloqueado'); prdBloqueio(); }
      catch (e) { toast(e.message, true); this.disabled = false; }
    });
  });
}

/* ============================================================
   PERMISSÕES (só o Dono)
   ============================================================ */
async function prdAcessos() {
  const corpo = document.getElementById('prd-corpo');
  let d;
  try { d = await apiCm('pr_acessos'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  corpo.innerHTML = '<div class="pr-topo"><p class="sub" style="margin:0;max-width:680px">O que cada pessoa pode fazer na Prospecção. Aparecem aqui os usuários do painel que têm o módulo Prospecção liberado (em RH → Usuários). ' +
    'Quem não tem nada marcado não enxerga o menu. Cada mudança é salva na hora.</p></div>' +
    '<div class="card" style="padding-top:6px;padding-bottom:6px"><div class="prd-ace">' + d.pessoas.map(function (p) {
      return '<div class="pes" data-pes="' + p.id + '"><strong>' + esc(p.nome) + '</strong>' + (p.dono ? ' <span class="tag tag-roxo">Dono — pode tudo</span>' : '') + '<div class="caps">' + d.capacidades.map(function (c) {
        return '<label title="' + esc(c.explica) + '"><input type="checkbox" data-cap="' + c.chave + '"' + (p.lista.indexOf(c.chave) >= 0 ? ' checked' : '') + (p.dono ? ' disabled' : '') + '> ' + esc(c.nome) + '</label>';
      }).join('') + '</div></div>';
    }).join('') + '</div></div>' +
    '<p class="small muted" style="margin:0 2px 40px">' + d.capacidades.map(function (c) { return '<strong>' + esc(c.nome) + ':</strong> ' + esc(c.explica); }).join(' ') + '</p>';
  corpo.querySelectorAll('[data-pes]').forEach(function (bloco) {
    bloco.querySelectorAll('[data-cap]').forEach(function (cx) {
      cx.addEventListener('change', async function () {
        const lista = Array.prototype.map.call(bloco.querySelectorAll('[data-cap]:checked'), function (x) { return x.dataset.cap; });
        try { await apiCm('pr_acessos_salvar', { body: { usuario_id: bloco.dataset.pes, lista: lista } }); toast('Permissão salva'); }
        catch (e) { toast(e.message, true); cx.checked = !cx.checked; }
      });
    });
  });
}
