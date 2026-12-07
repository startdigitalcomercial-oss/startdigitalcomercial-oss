/* ============================================================
   CONTRATOS — a aba do painel (Comercial → Contratos)

   Quatro vistas na mesma aba:
     lista    indicadores, busca, filtros e a tabela
     novo     o formulário da closer (já preenchido com o que o CRM sabe)
     detalhe  quem assinou, quem falta, envio, histórico e o documento
     ajustes  só o gestor: modelos, signatários internos e regras

   A tela NÃO decide nada sobre assinatura: ela só mostra o que o
   servidor registrou. E não fica parada: a cada poucos segundos
   pergunta se algo mudou (o servidor responde "igual" quando não).
   ============================================================ */
const CT = { eu: null, vista: 'lista', lista: null, selo: '', filtro: { q: '', status: '', closer: '' }, id: null, marca: '', relogio: null };

function ctDinheiro(c) { return (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function ctData(iso, hora) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', Object.assign({ timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }, hora ? { hour: '2-digit', minute: '2-digit' } : {}));
}
function ctTag(st, nome) {
  const cor = { concluido: 'tag-verde', aguardando: 'tag-ambar', parcial: 'tag-azul', cancelado: 'tag-vermelho', expirado: 'tag-vermelho', substituido: '' }[st] || '';
  return '<span class="tag ' + cor + '">' + esc(nome) + '</span>';
}
function ctEnvio(e) {
  const um = function (rot, x) {
    if (!x) return '';
    return '<span class="tag ' + (x.status === 'enviado' ? 'tag-verde' : 'tag-ambar') + '">' + (x.status === 'enviado' ? '✅ ' : '⚠️ ') + rot + (x.status === 'enviado' ? ' enviado' : (x.status === 'sem_destino' ? ' sem contato' : ' não enviado')) + '</span>';
  };
  return um('E-mail', e.email) + ' ' + um('WhatsApp', e.whatsapp);
}
const ctPainel = function () { return document.getElementById('painel-contratos'); };
// "30 de nov. de 2026 14:57" — do jeito que aparece nos cartões
function ctDataCurta(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
}
const CT_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const CT_ESPERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2"/><path d="M12 7.6V12l2.8 1.8"/></svg>';
// O estilo dos cartões mora aqui (um arquivo só para a tela inteira).
(function ctEstilo() {
  if (document.getElementById('ct-estilo')) return;
  const e = document.createElement('style'); e.id = 'ct-estilo';
  e.textContent =
    '.ct-titulo{font-size:17px;font-weight:700;letter-spacing:-.01em;margin:4px 0 12px}' +
    '.ct-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(212px,1fr));gap:12px}' +
    '.ct-card{display:flex;flex-direction:column;min-width:0;min-height:176px;padding:12px 0 10px;border-radius:12px;background:var(--surface);border:1px solid var(--hairline);cursor:pointer;text-align:left;transition:border-color .15s,transform .15s,box-shadow .15s}' +
    '.ct-card:hover{border-color:var(--hairline-strong);transform:translateY(-1px);box-shadow:var(--shadow-1)}' +
    '.ct-card:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    '.ct-card>span{display:block;padding:0 13px}' +
    '.ct-card-nome{font-weight:700;font-size:14.5px;line-height:1.25;color:var(--label);overflow:hidden;display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}' +
    '.ct-card-data{font-size:12px;color:var(--label-2);margin-top:3px}' +
    '.ct-faixa{margin:8px 0 8px;padding:5px 13px!important;font-size:12.5px;font-weight:600;background:var(--fill-2);color:var(--label)}' +
    '.ct-faixa-concluido{background:var(--blue-tint,rgba(10,132,255,.16));color:var(--blue-soft,var(--label))}' +
    '.ct-faixa-cancelado,.ct-faixa-expirado{background:var(--red-tint,rgba(255,69,58,.16));color:var(--red-soft,var(--label))}' +
    '.ct-partes{flex:1}' +
    '.ct-parte{display:flex;align-items:center;gap:6px;font-size:13px;line-height:1.2;padding:3px 0;color:var(--label);min-width:0}' +
    '.ct-parte svg{flex:none;width:14px;height:14px;fill:none;stroke:var(--label-3);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}' +
    '.ct-parte.ok svg{stroke:var(--accent);stroke-width:2.2}' +
    '.ct-parte span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ct-card-pe{margin-top:8px;font-size:12px;color:var(--label-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ct-bonus{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}' +
    '.ct-bonus label{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;border-radius:12px;border:1px solid var(--hairline);background:var(--surface-2);cursor:pointer}' +
    '.ct-bonus small{display:block;color:var(--label-2);white-space:pre-line;margin-top:2px;font-size:12.5px;line-height:1.4}' +
    '.ct-cnpj-aviso{font-size:13px;margin-top:6px;min-height:18px;color:var(--label-2)}';
  document.head.appendChild(e);
})();

// Signatário interno pode não ter o módulo Comercial: o menu aparece
// para ele mesmo assim, só com o que é dele. (Quem tranca é o servidor.)
async function ctAjustaMenu() {
  try {
    const eu = await apiCm('ct_eu');
    const b = document.querySelector('#abas button[data-aba="contratos"]');
    if (!b) return;
    if (!eu.entra) { b.style.display = 'none'; return; }
    // Se o grupo Comercial inteiro estava escondido para esta pessoa
    // (ex.: um diretor que so assina), ele volta SO com este item.
    const g = b.closest('.nav-grupo');
    if (g && g.style.display === 'none') {
      g.querySelectorAll('button[data-aba]').forEach(function (x) { if (x !== b) x.style.display = 'none'; });
      g.style.display = '';
    }
    b.style.display = '';
  } catch (e) { /* sem resposta: o menu fica como o servidor mandou */ }
}

async function carregaContratos() {
  clearInterval(CT.relogio);
  ctPainel().innerHTML = '<div class="loading-page">Carregando…</div>';
  try { CT.eu = await apiCm('ct_eu'); }
  catch (e) { ctPainel().innerHTML = '<div class="card"><div class="alert alert-info" style="margin:0">' + esc(e.message) + '</div></div>'; return; }
  if (!CT.eu.entra) {
    ctPainel().innerHTML = '<div class="card"><div class="alert alert-info" style="margin:0"><strong>Contratos é da equipe comercial.</strong> Closers geram, o gestor acompanha.</div></div>';
    return;
  }
  CT.vista = 'lista'; CT.selo = '';
  ctLista(true);
  // sem F5: pergunta de tempos em tempos; o servidor diz "igual" se nada mudou
  CT.relogio = setInterval(function () {
    if (document.hidden || !ctPainel().offsetParent) return;
    if (CT.vista === 'lista') ctLista(false);
    if (CT.vista === 'detalhe') ctDetalhe(CT.id, false);
  }, 7000);
}
document.getElementById('abas').addEventListener('click', function (ev) {
  const b = ev.target.closest('button[data-aba]');
  if (b && b.dataset.aba !== 'contratos') clearInterval(CT.relogio);
});

/* ---------------- LISTA ---------------- */
async function ctLista(forca) {
  let d;
  try { d = await apiCm('ct_lista', { params: { selo: forca ? '' : CT.selo } }); } catch (e) { if (forca) toast(e.message, true); return; }
  if (CT.vista !== 'lista') return;
  if (d.igual) return;
  CT.lista = d; CT.selo = d.selo;
  ctDesenhaLista();
}

function ctDesenhaLista() {
  const d = CT.lista, f = CT.filtro, i = d.indicadores;
  const closers = Array.from(new Set(d.contratos.map(function (c) { return c.closer_nome; }).filter(Boolean))).sort();
  const q = f.q.trim().toLowerCase();
  const linhas = d.contratos.filter(function (c) {
    if (q && (c.cliente_nome + ' ' + c.servico + ' ' + c.codigo).toLowerCase().indexOf(q) < 0) return false;
    if (f.status && c.status !== f.status) return false;
    if (f.closer && c.closer_nome !== f.closer) return false;
    return true;
  });
  const foco = document.activeElement && document.activeElement.id === 'ct-q';
  ctPainel().innerHTML =
    '<div id="ct-minha"></div>' +
    '<div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:14px 0 16px">' +
      [['Contratos gerados', i.gerados], ['Aguardando assinatura', i.aguardando], ['Concluídos', i.concluidos], ['Pendentes', i.pendentes]]
        .map(function (k) { return '<div class="kpi"><div class="kpi-rot">' + k[0] + '</div><div class="kpi-num">' + k[1] + '</div></div>'; }).join('') + '</div>' +
    '<div class="row row-wrap" style="margin-bottom:14px">' +
      '<div class="busca' + (f.q ? ' tem-texto' : '') + '"><svg class="busca-lupa" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>' +
        '<input type="search" id="ct-q" placeholder="Buscar cliente, serviço ou código…" value="' + esc(f.q) + '"></div>' +
      '<select id="ct-st" style="width:auto;height:44px" aria-label="Status"><option value="">Todos os status</option>' +
        [['aguardando', 'Aguardando assinatura'], ['parcial', 'Parcialmente assinado'], ['concluido', 'Concluído'], ['cancelado', 'Cancelado'], ['expirado', 'Expirado'], ['substituido', 'Substituído']]
          .map(function (s) { return '<option value="' + s[0] + '"' + (f.status === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select>' +
      (closers.length > 1 ? '<select id="ct-cl" style="width:auto;height:44px" aria-label="Closer"><option value="">Todas as closers</option>' +
        closers.map(function (n) { return '<option' + (f.closer === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select>' : '') +
      '<span style="flex:1"></span>' +
      (CT.eu.gestor ? '<button class="btn btn-ghost" id="ct-bonus">Bônus</button><button class="btn btn-ghost" id="ct-ajustes">Modelos e signatários</button>' : '') +
      (CT.eu.gestor || CT.eu.closer ? '<button class="btn" id="ct-novo">+ Novo contrato</button>' : '') + '</div>' +
    '<h2 class="ct-titulo">Documentos da Start</h2>' +
    (linhas.length ? '<div class="ct-grade">' + linhas.map(function (c) {
      const aberto = c.status === 'aguardando' || c.status === 'parcial';
      const faixa = c.status === 'concluido' ? 'Assinado' : (aberto ? 'Aguardando (' + c.assinadas + ' de ' + c.total + ')' : c.status_nome);
      return '<div class="ct-card" role="button" tabindex="0" data-ct-abre="' + c.id + '" title="' + esc(c.codigo + (c.closer_nome ? ' · ' + c.closer_nome : '')) + '">' +
        '<span class="ct-card-nome">' + esc(c.cliente_nome) + (c.versao > 1 ? ' (v' + c.versao + ')' : '') + '</span>' +
        '<span class="ct-card-data">' + ctDataCurta(c.created_at) + '</span>' +
        '<span class="ct-faixa ct-faixa-' + c.status + '">' + esc(faixa) + '</span>' +
        '<span class="ct-partes">' + c.partes.map(function (p) { return '<span class="ct-parte' + (p.ok ? ' ok' : '') + '">' + (p.ok ? CT_OK : CT_ESPERA) + '<span>' + esc(p.nome) + '</span></span>'; }).join('') + '</span>' +
        '<span class="ct-card-pe">' + esc(c.servico) + ' · ' + ctDinheiro(c.valor_centavos) + '</span></div>';
    }).join('') + '</div>'
    : '<div class="card"><p class="muted" style="margin:0">' + (d.contratos.length ? 'Nenhum contrato com esses filtros.' : 'Nenhum contrato ainda. Clique em <b>+ Novo contrato</b> para gerar o primeiro.') + '</p></div>');
  const $ = function (id) { return document.getElementById(id); };
  $('ct-q').addEventListener('input', function () { f.q = $('ct-q').value; ctDesenhaLista(); });
  if (foco) { $('ct-q').focus(); $('ct-q').setSelectionRange(f.q.length, f.q.length); }
  $('ct-st').addEventListener('change', function () { f.status = $('ct-st').value; ctDesenhaLista(); });
  if ($('ct-cl')) $('ct-cl').addEventListener('change', function () { f.closer = $('ct-cl').value; ctDesenhaLista(); });
  if ($('ct-novo')) $('ct-novo').addEventListener('click', function () { ctNovo(null); });
  if ($('ct-ajustes')) $('ct-ajustes').addEventListener('click', function () { ctAjustes(); });
  if ($('ct-bonus')) $('ct-bonus').addEventListener('click', function () { ctAjustes('bonus'); });
  ctPainel().querySelectorAll('[data-ct-abre]').forEach(function (b) {
    b.addEventListener('click', function () { ctDetalhe(b.dataset.ctAbre, true); });
    b.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ctDetalhe(b.dataset.ctAbre, true); } });
  });
  ctMinhaAssinatura();
}

/* ---------------- MINHA ASSINATURA (signatário interno) ---------------- */
async function ctMinhaAssinatura() {
  const box = document.getElementById('ct-minha');
  if (!box || !CT.eu.signatario) return;
  let m; try { m = await apiCm('ct_minha_assinatura'); } catch (e) { return; }
  if (!document.getElementById('ct-minha')) return;
  const ativa = m.autorizacao && m.autorizacao.ativa;
  box.innerHTML = '<div class="card" style="margin-top:14px"><h2>Configurar assinatura</h2>' +
    (ativa
      ? '<p class="sub">Você autorizou a assinatura automática em ' + ctData(m.autorizacao.desde, true) + ' (termo versão ' + esc(m.autorizacao.versao) + '). Os contratos padrão recebem a sua assinatura sem você precisar entrar em cada um.</p>' +
        '<button class="btn btn-sm btn-danger" id="ct-revogar">Revogar autorização</button>'
      : '<p class="sub">Você é signatário interno. Autorize uma vez e os contratos <b>padrão</b> passam a receber a sua assinatura eletrônica automaticamente — cada um com o seu próprio registro.</p>' +
        '<div class="alert alert-info" style="margin-bottom:12px">' + esc(m.termo.texto) + '</div>' +
        '<label class="row" style="align-items:flex-start;gap:9px;cursor:pointer"><input type="checkbox" id="ct-aut-ok"><span>Li o termo acima e autorizo.</span></label>' +
        '<div class="row row-wrap" style="margin-top:12px"><input type="password" id="ct-aut-senha" placeholder="Confirme a sua senha do painel" autocomplete="current-password" style="max-width:280px">' +
        '<button class="btn" id="ct-autorizar">Autorizar assinatura automática</button></div>') + '</div>';
  const r = document.getElementById('ct-revogar'), a = document.getElementById('ct-autorizar');
  if (r) r.addEventListener('click', async function () {
    if (!confirm('Revogar a autorização? Os contratos novos passam a esperar a sua assinatura manual. Os já assinados não mudam.')) return;
    try { await apiCm('ct_revogar', { body: {} }); toast('Autorização revogada.'); ctMinhaAssinatura(); } catch (e) { toast(e.message, true); }
  });
  if (a) a.addEventListener('click', async function () {
    try {
      await apiCm('ct_autorizar', { body: { senha: document.getElementById('ct-aut-senha').value, aceite: document.getElementById('ct-aut-ok').checked } });
      toast('Autorização registrada.'); ctMinhaAssinatura();
    } catch (e) { toast(e.message, true); }
  });
}

/* ---------------- NOVO CONTRATO ---------------- */
async function ctNovo(base) {
  CT.vista = 'novo';
  ctPainel().innerHTML = '<div class="loading-page">Carregando…</div>';
  let f; try { f = await apiCm('ct_formulario'); } catch (e) { toast(e.message, true); CT.vista = 'lista'; return ctLista(true); }
  base = base || {};
  // a etiqueta deste formulário: se o clique sair duas vezes, o servidor cria um contrato só
  const idem = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'f' + Date.now() + '-' + Math.random().toString(36).slice(2) + '-0000';
  const campo = function (id, rot, valor, extra) { return '<div class="field"><label for="' + id + '">' + rot + '</label><input type="text" id="' + id + '" value="' + esc(valor || '') + '" ' + (extra || '') + '></div>'; };
  if (!f.modelos.length) {
    ctPainel().innerHTML = '<div class="card" style="margin-top:14px"><div class="alert alert-aviso" style="margin:0"><strong>Ainda não há modelo de contrato.</strong> ' +
      (CT.eu.gestor ? 'Cadastre o texto aprovado em Modelos e signatários.' : 'Peça ao gestor para cadastrar o modelo aprovado.') + '</div>' +
      '<div class="row" style="margin-top:14px"><button class="btn btn-ghost" id="ct-voltar">← Voltar</button></div></div>';
    document.getElementById('ct-voltar').addEventListener('click', carregaContratos); return;
  }
  ctPainel().innerHTML = '<div class="card" style="margin-top:14px"><div class="row"><button class="btn btn-sm btn-ghost" id="ct-voltar">← Voltar</button><h2 style="margin-left:6px">' + (base.substitui_id ? 'Nova versão do contrato' : 'Novo contrato') + '</h2></div>' +
    '<p class="sub">Confira os dados e clique em Gerar e enviar. O texto vem do modelo aprovado — aqui você só preenche os dados.</p>' +
    '<form id="ct-form" style="display:grid;gap:14px">' +
    (f.vendas.length && !base.substitui_id ? '<div class="field"><label for="cn-venda">Puxar os dados de uma venda</label><select id="cn-venda"><option value="">Preencher à mão</option>' +
      f.vendas.map(function (v, n) { return '<option value="' + n + '">' + ctData(v.created_at) + ' · ' + esc(v.cliente) + ' · ' + ctDinheiro(v.valor_centavos) + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="grid grid-2"><div class="field"><label for="cn-modelo">Modelo de contrato <span class="req">*</span></label><select id="cn-modelo">' +
      f.modelos.map(function (m) { return '<option value="' + m.id + '">' + esc(m.nome) + (m.padrao ? '' : ' (personalizado)') + '</option>'; }).join('') + '</select></div>' +
      (f.closers.length ? '<div class="field"><label for="cn-closer">Closer responsável</label><select id="cn-closer"><option value="">—</option>' +
        f.closers.map(function (c) { return '<option value="' + c.id + '"' + (base.closer_id === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('') + '</select></div>' : '<div></div>') + '</div>' +
    '<div class="grid grid-2"><div class="field"><label for="cn-doc">CPF ou CNPJ</label><input type="text" id="cn-doc" value="' + esc(base.documento || '') + '" maxlength="20" autocomplete="off" placeholder="Digite o CNPJ e os dados da empresa vêm sozinhos">' +
      '<div class="ct-cnpj-aviso" id="cn-doc-aviso" role="status"></div></div>' +
      campo('cn-resp', 'Quem assina pelo cliente <span class="req">*</span>', base.responsavel, 'maxlength="160"') + '</div>' +
    '<div class="grid grid-2">' + campo('cn-cliente', 'Cliente <span class="req">*</span>', base.cliente_nome, 'maxlength="160"') + campo('cn-razao', 'Razão social', base.razao_social, 'maxlength="200"') + '</div>' +
    campo('cn-end', 'Endereço', base.endereco, 'maxlength="300" placeholder="Rua, número, bairro, cidade/UF, CEP"') +
    '<div class="grid grid-2">' + campo('cn-email', 'E-mail', base.email, 'inputmode="email"') + campo('cn-zap', 'WhatsApp', base.whatsapp, 'inputmode="tel" placeholder="(13) 99999-0000"') + '</div>' +
    '<div class="grid grid-3">' + campo('cn-servico', 'Serviço contratado <span class="req">*</span>', base.servico, 'maxlength="200"') +
      campo('cn-valor', 'Valor <span class="req">*</span>', base.valor_centavos ? (base.valor_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', 'inputmode="decimal" placeholder="3.500,00"') +
      '<div class="field"><label for="cn-inicio">Data de início</label><input type="date" id="cn-inicio" value="' + esc(base.data_inicio || '') + '"></div></div>' +
    '<div class="field"><label for="cn-cond">Condições comerciais</label><textarea id="cn-cond" maxlength="2000" style="min-height:70px">' + esc(base.condicoes || '') + '</textarea></div>' +
    '<div class="field"><label for="cn-obs">Observações</label><input type="text" id="cn-obs" maxlength="1000" value="' + esc(base.observacoes || '') + '"></div>' +
    ((f.bonus || []).length ? '<div class="field"><label>Bônus deste contrato</label><div class="ct-bonus">' +
      f.bonus.map(function (b) {
        const marcado = (base.bonus || []).some(function (x) { return x.id === b.id; });
        return '<label><input type="checkbox" data-cn-bonus="' + b.id + '"' + (marcado ? ' checked' : '') + '><span><b>' + esc(b.nome) + '</b>' + (b.descricao ? '<small>' + esc(b.descricao) + '</small>' : '') + '</span></label>';
      }).join('') + '</div><div class="small muted" style="margin-top:6px">Os bônus marcados entram no texto do contrato.</div></div>'
      : (CT.eu.gestor ? '<div class="small muted">Nenhum bônus cadastrado ainda. Cadastre em Contratos → Bônus para oferecer aqui.</div>' : '')) +
    '<div class="row"><button class="btn btn-lg" id="cn-gerar">Gerar e enviar contrato</button><span class="small muted">O cliente recebe o link por WhatsApp e e-mail.</span></div>' +
    '<div id="cn-saida"></div></form></div>';
  const $ = function (id) { return document.getElementById(id); };
  let venda = null;
  $('ct-voltar').addEventListener('click', carregaContratos);

  // CNPJ: com as 14 posições digitadas, busca os dados públicos da empresa.
  // Só preenche campo vazio (ou que a própria busca tinha preenchido antes):
  // o que a closer digitou à mão nunca é apagado. CPF não tem busca.
  const auto = {};
  let ultimoCnpj = '';
  const poe = function (id, valor) {
    const el = $(id); if (!el || !valor) return;
    if (el.value.trim() && el.value !== auto[id]) return;
    el.value = valor; auto[id] = valor;
  };
  const buscaCnpj = async function () {
    const limpo = $('cn-doc').value.toUpperCase().replace(/[^0-9A-Z]/g, ''), aviso = $('cn-doc-aviso');
    if (limpo.length !== 14) { if (limpo.length < 14) { ultimoCnpj = ''; aviso.textContent = limpo.length === 11 ? 'CPF: preencha os dados à mão.' : ''; } return; }
    if (limpo === ultimoCnpj) return;
    ultimoCnpj = limpo; aviso.textContent = 'Buscando os dados da empresa…';
    try {
      const r = await apiCm('ct_cnpj', { params: { cnpj: limpo } });
      if (ultimoCnpj !== limpo || !$('cn-doc')) return;
      $('cn-doc').value = r.cnpj;
      poe('cn-razao', r.razao_social); poe('cn-cliente', r.fantasia || r.razao_social); poe('cn-end', r.endereco);
      // contato: o e-mail do cadastro entra só como sugestão; telefone só se for celular
      // (o fixo da Receita não recebe WhatsApp). É por esses dois que o cliente
      // recebe o link e o código — por isso o aviso pede para conferir.
      poe('cn-email', r.email); if (/^\d{2}9\d{8}$/.test(r.telefone)) poe('cn-zap', r.telefone);
      if (r.socios.length === 1) poe('cn-resp', r.socios[0]);
      aviso.textContent = (r.ativa ? '✅ ' : '⚠️ ') + r.razao_social + ' — situação: ' + (r.situacao || 'não informada') + (r.ativa ? '.' : '. Atenção: a empresa não está ativa na Receita.') + (r.email || r.telefone ? ' Confira se o e-mail e o telefone são do cliente mesmo (no cadastro da Receita às vezes são do contador).' : ' Confira os dados antes de gerar.');
    } catch (e) { if (ultimoCnpj === limpo && $('cn-doc-aviso')) $('cn-doc-aviso').textContent = '⚠️ ' + e.message; }
  };
  $('cn-doc').addEventListener('input', buscaCnpj);
  $('cn-doc').addEventListener('blur', buscaCnpj);
  if ($('cn-venda')) $('cn-venda').addEventListener('change', function () {
    venda = f.vendas[Number($('cn-venda').value)] || null;
    if (!venda) return;
    $('cn-cliente').value = venda.cliente; $('cn-servico').value = venda.servico || '';
    $('cn-valor').value = (venda.valor_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    if (venda.telefone) $('cn-zap').value = venda.telefone;
    if (venda.cnpj) { $('cn-doc').value = venda.cnpj; buscaCnpj(); }
    if ($('cn-closer') && venda.closer_id) $('cn-closer').value = venda.closer_id;
  });
  $('ct-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    const b = $('cn-gerar'); b.disabled = true; b.innerHTML = '<span class="spinner"></span> Gerando…';
    try {
      const r = await apiCm('ct_gerar', { body: {
        idem: idem, modelo_id: $('cn-modelo').value, closer_id: $('cn-closer') ? $('cn-closer').value : undefined,
        cliente_nome: $('cn-cliente').value, razao_social: $('cn-razao').value, documento: $('cn-doc').value, responsavel: $('cn-resp').value,
        endereco: $('cn-end').value,
        bonus_ids: Array.prototype.map.call(ctPainel().querySelectorAll('[data-cn-bonus]:checked'), function (x) { return x.dataset.cnBonus; }),
        email: $('cn-email').value, whatsapp: $('cn-zap').value, servico: $('cn-servico').value, valor: $('cn-valor').value,
        data_inicio: $('cn-inicio').value, condicoes: $('cn-cond').value, observacoes: $('cn-obs').value,
        venda_id: venda ? venda.id : (base.venda_id || undefined), lead_id: venda ? venda.lead_id : (base.lead_id || undefined), substitui_id: base.substitui_id || undefined } });
      toast('Contrato ' + r.codigo + ' gerado.');
      ctDetalhe(r.id, true);
    } catch (e) {
      $('cn-saida').innerHTML = '<div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div>';
      b.disabled = false; b.textContent = 'Gerar e enviar contrato';
    }
  });
}

/* ---------------- DETALHE ---------------- */
async function ctDetalhe(id, forca) {
  if (forca) { CT.vista = 'detalhe'; CT.id = id; CT.marca = ''; ctPainel().innerHTML = '<div class="loading-page">Carregando…</div>'; }
  let d; try { d = await apiCm('ct_detalhe', { params: { id: id } }); } catch (e) { if (forca) { toast(e.message, true); carregaContratos(); } return; }
  if (CT.vista !== 'detalhe' || CT.id !== id) return;
  const marca = JSON.stringify([d.contrato.status, d.contrato.envio, d.assinaturas, d.eventos.length]);
  if (marca === CT.marca) return;                       // nada mudou: não redesenha (nem perde o que a pessoa digitava)
  CT.marca = marca;
  const c = d.contrato, aberto = c.status === 'aguardando' || c.status === 'parcial' || c.status === 'expirado';
  const meu = CT.eu.gestor || CT.eu.closer;
  const feitas = d.assinaturas.filter(function (a) { return a.status === 'assinado'; }).length;
  ctPainel().innerHTML =
    '<div class="row row-wrap" style="margin:14px 0"><button class="btn btn-sm btn-ghost" id="ct-voltar">← Contratos</button>' +
      '<strong style="font-size:18px">' + esc(c.cliente_nome) + '</strong>' + ctTag(c.status, c.status_nome) +
      '<span class="small muted">' + esc(c.codigo) + ' · versão ' + c.versao + ' · ' + (c.tipo === 'padrao' ? 'contrato padrão' : 'contrato personalizado') + '</span></div>' +
    '<div class="grid grid-2" style="align-items:start">' +
    '<div class="card"><h2>' + feitas + ' de ' + d.assinaturas.length + ' assinaturas concluídas</h2><div style="margin-top:10px">' +
      d.assinaturas.map(function (a) {
        const ok = a.status === 'assinado';
        return '<div style="display:flex;gap:12px;padding:11px 0;border-top:1px solid var(--hairline)"><span style="font-size:18px">' + (ok ? '✅' : '⏳') + '</span><div style="flex:1;min-width:0">' +
          '<b>' + esc(a.nome) + '</b> <span class="small muted">' + esc(a.papel) + '</span>' +
          '<div class="small muted">' + (ok ? (a.automatica ? 'Assinatura aplicada mediante autorização registrada' : esc(a.metodo)) + ' · ' + ctData(a.assinado_em, true) : (a.tipo === 'cliente' ? 'Aguardando assinatura do cliente' : 'Aguardando assinatura manual')) + '</div>' +
          (!ok && a.minha && (c.status === 'aguardando' || c.status === 'parcial') ? '<div class="row row-wrap" style="margin-top:8px"><input type="password" placeholder="Sua senha do painel" autocomplete="current-password" style="max-width:220px;height:36px" data-ct-senha="' + a.id + '"><button class="btn btn-sm" data-ct-assina="' + a.id + '">Assinar este contrato</button></div>' : '') +
          '</div></div>';
      }).join('') + '</div>' +
      '<hr class="sep"><div class="row row-wrap">' + ctEnvio(c.envio) + '</div>' +
      (meu && aberto ? '<div class="row row-wrap" style="margin-top:12px"><button class="btn btn-sm btn-ghost" data-ct-re="whatsapp">Reenviar por WhatsApp</button><button class="btn btn-sm btn-ghost" data-ct-re="email">Reenviar por e-mail</button><button class="btn btn-sm btn-ghost" data-ct-re="email,whatsapp">Reenviar pelos dois</button></div>' +
        '<p class="small muted" style="margin:8px 0 0">Reenviar cria um link novo; o anterior deixa de valer.</p>' : '') +
      '<hr class="sep"><div class="row row-wrap"><button class="btn btn-sm" id="ct-pdf">' + (c.status === 'concluido' ? 'Baixar PDF assinado' : 'Baixar PDF') + '</button>' +
        '<a class="btn btn-sm btn-ghost" href="' + esc(c.verificar) + '" target="_blank" rel="noopener">Página de verificação</a>' +
        (meu ? '<button class="btn btn-sm btn-ghost" id="ct-versao">Gerar nova versão</button>' : '') +
        (meu && c.status !== 'concluido' && c.status !== 'cancelado' && c.status !== 'substituido' ? '<button class="btn btn-sm btn-danger" id="ct-cancelar">Cancelar contrato</button>' : '') + '</div>' +
      (c.integro ? '' : '<div class="alert alert-erro" style="margin:12px 0 0"><strong>Atenção:</strong> o texto guardado não confere com o código de integridade registrado.</div>') + '</div>' +
    '<div class="card"><h2>Dados</h2><dl class="kv" style="margin:12px 0 0">' +
      [['Serviço', c.servico], ['Valor', ctDinheiro(c.valor_centavos)], ['Closer', c.closer_nome || '—'], ['Quem assina', c.responsavel], ['Razão social', c.razao_social || '—'], ['CPF/CNPJ', c.documento || '—'], ['Endereço', c.endereco || '—'],
        ['Bônus', (c.bonus || []).length ? c.bonus.map(function (b) { return b.nome; }).join(', ') : '—'],
        ['E-mail', c.email || '—'], ['WhatsApp', c.whatsapp || '—'], ['Início', c.data_inicio ? c.data_inicio.slice(8, 10) + '/' + c.data_inicio.slice(5, 7) + '/' + c.data_inicio.slice(0, 4) : '—'],
        ['Modelo', c.modelo_nome], ['Criado', ctData(c.created_at, true) + ' por ' + (c.criado_por_nome || '—')], ['Integridade', 'SHA-256 ' + c.hash_curto + (c.integro ? ' ✅' : ' ⚠️')]]
        .map(function (k) { return '<dt>' + k[0] + '</dt><dd>' + esc(k[1]) + '</dd>'; }).join('') + '</dl></div></div>' +
    '<div class="card"><h2>Histórico de auditoria</h2><div style="margin-top:10px">' +
      d.eventos.map(function (e) { return '<div style="display:flex;gap:14px;padding:8px 0;border-top:1px solid var(--hairline);font-size:14px"><span class="muted" style="flex:none;width:138px;white-space:nowrap;font-variant-numeric:tabular-nums">' + ctData(e.created_at, true) + '</span><span>' + esc(e.texto) + '</span></div>'; }).join('') + '</div></div>' +
    '<div class="card"><h2>Documento</h2><p class="sub">Texto congelado na geração. Não pode ser editado: mudou algo, gere uma nova versão.</p>' +
      '<div style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.6;max-height:420px;overflow:auto;padding:16px;border-radius:12px;background:var(--surface-2);border:1px solid var(--hairline)">' + esc(c.corpo) + '</div></div>';
  const $ = function (x) { return document.getElementById(x); };
  $('ct-voltar').addEventListener('click', carregaContratos);
  $('ct-pdf').addEventListener('click', async function () {
    try {
      const r = await fetch('/api/comercial?action=ct_pdf&id=' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + TOKEN } });
      if (!r.ok) throw new Error(((await r.json().catch(function () { return {}; })).error) || 'Não consegui gerar o PDF.');
      // baixa pelo proprio navegador (abrir em janela nova e barrado em alguns celulares)
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = c.codigo + '.pdf'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (e) { toast(e.message, true); }
  });
  ctPainel().querySelectorAll('[data-ct-re]').forEach(function (b) {
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await apiCm('ct_reenviar', { body: { id: id, canais: b.dataset.ctRe.split(',') } }); toast('Solicitação reenviada.'); ctDetalhe(id, false); }
      catch (e) { toast(e.message, true); }
      b.disabled = false;
    });
  });
  ctPainel().querySelectorAll('[data-ct-assina]').forEach(function (b) {
    b.addEventListener('click', async function () {
      try { await apiCm('ct_assinar_interno', { body: { id: b.dataset.ctAssina, senha: ctPainel().querySelector('[data-ct-senha="' + b.dataset.ctAssina + '"]').value } }); toast('Assinatura registrada.'); ctDetalhe(id, false); }
      catch (e) { toast(e.message, true); }
    });
  });
  if ($('ct-cancelar')) $('ct-cancelar').addEventListener('click', async function () {
    if (!confirm('Cancelar este contrato? O link de assinatura deixa de funcionar.')) return;
    try { await apiCm('ct_cancelar', { body: { id: id } }); toast('Contrato cancelado.'); ctDetalhe(id, false); } catch (e) { toast(e.message, true); }
  });
  if ($('ct-versao')) $('ct-versao').addEventListener('click', function () {
    if (!confirm('Gerar uma nova versão? Este contrato fica como "Substituído" e a nova versão precisa ser assinada de novo por todos.')) return;
    ctNovo(Object.assign({}, c, { substitui_id: c.id, documento: c.documento }));
  });
}

/* ---------------- AJUSTES (só o gestor) ---------------- */
async function ctAjustes(foco) {
  CT.vista = 'ajustes';
  ctPainel().innerHTML = '<div class="loading-page">Carregando…</div>';
  let d; try { d = await apiCm('ct_admin'); } catch (e) { toast(e.message, true); return carregaContratos(); }
  const salva = async function (acao, corpo, recado, volta) { try { await apiCm(acao, { body: corpo }); toast(recado); ctAjustes(volta); } catch (e) { toast(e.message, true); } };
  ctPainel().innerHTML = '<div class="row" style="margin:14px 0"><button class="btn btn-sm btn-ghost" id="ct-voltar">← Contratos</button><strong style="font-size:18px">Modelos, bônus e signatários</strong></div>' +
    '<div class="card"><h2>Modelos de contrato</h2><p class="sub">Cole aqui o texto <b>aprovado</b>. O sistema só troca os campos entre chaves — não altera cláusula nenhuma. Campos: ' +
      d.campos.map(function (c) { return '<code>{{' + c + '}}</code>'; }).join(' ') + '</p>' +
      d.modelos.map(function (m) {
        return '<details style="border-top:1px solid var(--hairline);padding:12px 0"><summary style="cursor:pointer"><b>' + esc(m.nome) + '</b> ' +
          '<span class="tag ' + (m.padrao ? 'tag-verde' : 'tag-roxo') + '">' + (m.padrao ? 'padrão' : 'personalizado') + '</span>' + (m.ativo ? '' : ' <span class="tag">desativado</span>') + '</summary>' + ctFormModelo(m) + '</details>';
      }).join('') +
      '<details style="border-top:1px solid var(--hairline);padding:12px 0"' + (d.modelos.length ? '' : ' open') + '><summary style="cursor:pointer"><b>+ Novo modelo</b></summary>' + ctFormModelo({ id: '', nome: '', corpo: '', padrao: true, ativo: true }) + '</details></div>' +
    '<div class="card" id="ct-cartao-bonus"><h2>Bônus</h2><p class="sub">O que pode ser oferecido junto com o contrato (ex.: uma campanha). Na hora de gerar, a closer marca quais entram. ' +
      'Para escolher <b>onde</b> eles aparecem no texto, escreva <code>{{bonus}}</code> no modelo; sem esse campo, entram num bloco ao final do contrato. Mudar um bônus aqui não muda contrato já gerado.</p>' +
      (d.bonus || []).map(function (b) {
        return '<details style="border-top:1px solid var(--hairline);padding:12px 0"><summary style="cursor:pointer"><b>' + esc(b.nome) + '</b>' + (b.ativo ? '' : ' <span class="tag">desativado</span>') + '</summary>' + ctFormBonus(b) + '</details>';
      }).join('') +
      '<details style="border-top:1px solid var(--hairline);padding:12px 0"' + ((d.bonus || []).length && foco !== 'bonus' ? '' : ' open') + '><summary style="cursor:pointer"><b>+ Novo bônus</b></summary>' + ctFormBonus({ id: '', nome: '', descricao: '', ativo: true }) + '</details></div>' +
    '<div class="card"><h2>Signatários internos</h2><p class="sub">Quem assina pela Start em todo contrato. Cada pessoa autoriza a assinatura automática uma única vez, no próprio login (Contratos → Configurar assinatura).</p>' +
      d.signatarios.map(function (s) {
        return '<div class="row row-wrap" style="border-top:1px solid var(--hairline);padding:11px 0"><div style="flex:1 1 180px"><b>' + esc(s.nome) + '</b><div class="small muted">' + esc(s.cargo || 'sem cargo informado') + '</div></div>' +
          '<span class="tag ' + (s.autorizado ? 'tag-verde' : 'tag-ambar') + '">' + (s.autorizado ? 'autorização ativa desde ' + ctData(s.autorizado_em) : 'ainda não autorizou') + '</span>' +
          '<button class="btn btn-sm ' + (s.ativo ? 'btn-danger' : 'btn-ghost') + '" data-ct-sig="' + s.id + '" data-para="' + (s.ativo ? '0' : '1') + '">' + (s.ativo ? 'Tirar' : 'Reativar') + '</button></div>';
      }).join('') +
      (d.usuarios_livres.length ? '<form class="row row-wrap" id="ct-form-sig" style="border-top:1px solid var(--hairline);padding-top:12px"><select id="cs-user" style="flex:1 1 200px;width:auto" aria-label="Usuário">' +
        d.usuarios_livres.map(function (x) { return '<option value="' + x.id + '">' + esc(x.nome) + '</option>'; }).join('') + '</select>' +
        '<input type="text" id="cs-cargo" placeholder="Cargo (ex.: Diretor)" style="flex:1 1 160px;width:auto" maxlength="80"><button class="btn">Incluir signatário</button></form>' : '') + '</div>' +
    '<div class="card"><h2>Regras</h2>' +
      '<label class="row" style="align-items:flex-start;gap:9px;cursor:pointer;margin-top:12px"><input type="checkbox" id="cc-auto"' + (d.config.auto_personalizado ? ' checked' : '') + '><span>Aplicar a assinatura interna automática também em contratos <b>personalizados</b><br><span class="small muted">Desligado (recomendado): contrato fora do padrão espera a assinatura manual de cada signatário.</span></span></label>' +
      '<div class="field" style="margin-top:14px;max-width:260px"><label for="cc-dias">Validade do link do cliente (dias)</label><input type="number" id="cc-dias" min="1" max="90" value="' + d.config.validade_dias + '"></div></div>';
  const $ = function (x) { return document.getElementById(x); };
  $('ct-voltar').addEventListener('click', carregaContratos);
  ctPainel().querySelectorAll('form[data-ct-modelo]').forEach(function (fm) {
    fm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      salva('ct_modelo_salvar', { id: fm.dataset.ctModelo || undefined, nome: fm.querySelector('[name=nome]').value, corpo: fm.querySelector('[name=corpo]').value,
        padrao: fm.querySelector('[name=padrao]').checked, ativo: fm.querySelector('[name=ativo]').checked }, 'Modelo salvo. Os contratos já gerados não mudam.');
    });
  });
  ctPainel().querySelectorAll('form[data-ct-bonus]').forEach(function (fm) {
    fm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      salva('ct_bonus_salvar', { id: fm.dataset.ctBonus || undefined, nome: fm.querySelector('[name=nome]').value, descricao: fm.querySelector('[name=descricao]').value,
        ativo: fm.querySelector('[name=ativo]').checked }, 'Bônus salvo.', 'bonus');
    });
  });
  if (foco === 'bonus' && $('ct-cartao-bonus')) $('ct-cartao-bonus').scrollIntoView({ block: 'start' });
  ctPainel().querySelectorAll('[data-ct-sig]').forEach(function (b) { b.addEventListener('click', function () { salva('ct_signatario_salvar', { id: b.dataset.ctSig, ativo: b.dataset.para === '1' }, 'Salvo.'); }); });
  if ($('ct-form-sig')) $('ct-form-sig').addEventListener('submit', function (ev) { ev.preventDefault(); salva('ct_signatario_salvar', { user_id: $('cs-user').value, cargo: $('cs-cargo').value, ordem: d.signatarios.length + 1 }, 'Signatário incluído. Agora a pessoa precisa autorizar no login dela.'); });
  $('cc-auto').addEventListener('change', function () { salva('ct_config', { auto_personalizado: $('cc-auto').checked }, 'Regra salva.'); });
  $('cc-dias').addEventListener('change', function () { salva('ct_config', { validade_dias: Number($('cc-dias').value) }, 'Validade salva.'); });
}
function ctFormBonus(b) {
  return '<form data-ct-bonus="' + esc(b.id) + '" style="display:grid;gap:12px;margin-top:12px">' +
    '<div class="field"><label>Nome do bônus</label><input type="text" name="nome" maxlength="120" value="' + esc(b.nome) + '" placeholder="Posicione"></div>' +
    '<div class="field"><label>O que o cliente recebe</label><textarea name="descricao" maxlength="3000" style="min-height:90px" placeholder="Uma linha para cada item do bônus">' + esc(b.descricao) + '</textarea></div>' +
    '<div class="row row-wrap"><label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" name="ativo"' + (b.ativo ? ' checked' : '') + '> Ativo (aparece para as closers)</label><span style="flex:1"></span><button class="btn btn-sm">Salvar bônus</button></div></form>';
}
function ctFormModelo(m) {
  return '<form data-ct-modelo="' + esc(m.id) + '" style="display:grid;gap:12px;margin-top:12px">' +
    '<div class="field"><label>Nome do modelo</label><input type="text" name="nome" maxlength="120" value="' + esc(m.nome) + '" placeholder="Assessoria de Marketing"></div>' +
    '<div class="field"><label>Texto aprovado do contrato</label><textarea name="corpo" style="min-height:240px;font-size:13.5px">' + esc(m.corpo) + '</textarea></div>' +
    '<div class="row row-wrap"><label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" name="padrao"' + (m.padrao ? ' checked' : '') + '> Contrato padrão (pode receber a assinatura interna automática)</label>' +
    '<label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" name="ativo"' + (m.ativo ? ' checked' : '') + '> Ativo</label><span style="flex:1"></span><button class="btn btn-sm">Salvar modelo</button></div></form>';
}
