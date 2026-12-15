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
const CT = { eu: null, vista: 'lista', lista: null, selo: '', filtro: { q: '', status: '', closer: '' }, aberto: { historico: false, documento: false }, atalho: null, id: null, marca: '', relogio: null };

// A parte 2 deste módulo (conferência final, acompanhamento de assinatura e automação)
// mora em outro arquivo. Ele é carregado aqui; se chegar depois de um contrato já
// estar aberto, a tela é redesenhada com as peças novas.
(function ctCarregaMais() {
  if (document.getElementById('ct-mais-js')) return;
  const s = document.createElement('script'); s.id = 'ct-mais-js'; s.src = '/js/admin-contratos-mais.js'; s.async = false;
  s.onload = function () { if (CT.vista === 'detalhe' && CT.id) { CT.marca = ''; ctDetalhe(CT.id, false); } };
  document.head.appendChild(s);
})();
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
    const ok = x.status === 'enviado';
    return '<span><i' + (ok ? ' class="ok"' : '') + '></i>' + rot + (ok ? ' enviado' : (x.status === 'sem_destino' ? ' sem contato' : ' não enviado')) + '</span>';
  };
  return '<div class="ct-envio">' + um('E-mail', e.email) + um('WhatsApp', e.whatsapp) + '</div>';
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
    '.ct-cnpj-aviso{font-size:13px;margin-top:6px;min-height:18px;color:var(--label-2)}' +
    '.ct-card-selo{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:var(--purple-tint,rgba(189,113,223,.18));color:var(--purple-soft,var(--label))}' +
    '.ct-sig{display:flex;gap:10px;padding:10px 0;border-top:1px solid var(--hairline)}' +
    '.ct-sig-ico{flex:none;width:16px;height:16px;margin-top:2px}.ct-sig-ico svg{width:16px;height:16px;fill:none;stroke:var(--label-3);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}.ct-sig.ok .ct-sig-ico svg{stroke:var(--accent);stroke-width:2.3}' +
    '.ct-sig-nome{font-size:14px;font-weight:600}.ct-sig-papel{font-size:12.5px;font-weight:400;color:var(--label-2)}.ct-sig-st{font-size:12.5px;color:var(--label-2)}' +
    // botões pequenos e discretos do detalhe
    '.ct-acao{height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--hairline);background:transparent;color:var(--label);font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap}' +
    '.ct-acao:hover{border-color:var(--hairline-strong)}.ct-acao:disabled{opacity:.5;cursor:default}.ct-acao:focus-visible{outline:2px solid var(--accent);outline-offset:1px}' +
    '.ct-envio{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12.5px;color:var(--label-2)}.ct-envio i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;background:var(--orange,#f5a524)}.ct-envio i.ok{background:var(--green,#34d399)}' +
    '.ct-ver{margin-top:2px}.ct-ver summary{cursor:pointer;font-size:12.5px;color:var(--label-2);width:max-content;list-style:none;text-decoration:underline;text-underline-offset:3px}.ct-ver summary::-webkit-details-marker{display:none}' +
    '.ct-sanfona>summary{display:flex;align-items:center;gap:10px;cursor:pointer;list-style:none}.ct-sanfona>summary::-webkit-details-marker{display:none}' +
    '.ct-sanfona>summary h2{margin:0;flex:1}.ct-seta{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;transition:transform .18s}.ct-sanfona[open] .ct-seta{transform:rotate(180deg)}' +
    '.ct-sanfona>summary:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:6px}' +
    // o "papel" do contrato: branco, como o documento que o cliente vê
    '.ct-doc{margin-top:14px;background:#fff;color:#16181d;border-radius:12px;padding:26px 28px;font-size:14px;line-height:1.62;max-height:520px;overflow:auto;overflow-wrap:anywhere}' +
    '.ct-doc h4{margin:16px 0 6px;font-size:14.5px;font-weight:700;color:#16181d}.ct-doc h4:first-child{margin-top:0}.ct-doc p{margin:0 0 10px}.ct-doc ul{margin:0 0 10px;padding-left:20px}.ct-doc li{margin:2px 0}.ct-doc b{font-weight:700}' +
    '.ct-doc-pe{margin-top:18px;padding-top:10px;border-top:1px solid #d9dde5;font-size:11.5px;color:#5b6272;line-height:1.5}' +
    '.ct-bloco{border:1px solid var(--hairline);border-radius:12px;padding:10px 12px;background:var(--surface-2)}.ct-bloco.alterado{border-color:var(--accent)}' +
    '.ct-bloco-topo{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;min-height:28px}' +
    '.ct-bloco [hidden],.ct-doc[hidden],#cn-editor[hidden],#ct-minha-btn[hidden]{display:none!important}' +
    '.ct-bloco textarea{min-height:44px;font-size:14px;line-height:1.55;resize:vertical}' +
    '.ct-mini{height:28px;padding:0 9px;border-radius:8px;border:1px solid var(--hairline);background:transparent;color:var(--label);font-size:12.5px;cursor:pointer}.ct-mini:hover{border-color:var(--hairline-strong)}' +
    '.ct-campos{display:flex;flex-wrap:wrap;gap:6px}.ct-campos button{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}';
  document.head.appendChild(e);
})();

// Signatário interno pode não ter o módulo Comercial: o menu aparece
// para ele mesmo assim, só com o que é dele. (Quem tranca é o servidor.)
async function ctAjustaMenu() {
  try {
    const eu = await apiCm('ct_eu');
    const b = document.querySelector('#abas button[data-aba="contratos"]');
    if (!b) return;
    // Contratos tem menu próprio. O grupo nasce escondido e só aparece
    // para quem gera, acompanha ou assina contratos.
    const g = b.closest('.nav-grupo');
    b.style.display = eu.entra ? '' : 'none';
    if (g && g.dataset.grupo === 'contratos') g.style.display = eu.entra ? '' : 'none';
    else if (g && eu.entra && g.style.display === 'none') {
      // página antiga ainda na memória do navegador (Contratos dentro de outro
      // grupo): o grupo volta só com este item, sem mexer nos outros
      g.querySelectorAll('button[data-aba]').forEach(function (x) { if (x !== b) x.style.display = 'none'; });
      g.style.display = '';
    }
    if (!eu.entra) return;
    // O link de assinatura de um signatário interno traz a pessoa direto
    // para o contrato (#contrato=ID) — depois de entrar com o próprio login.
    const m = /[#&]contrato=([0-9a-f-]{36})\b/i.exec(location.hash);
    if (m) {
      CT.atalho = m[1];
      try { history.replaceState(null, '', location.pathname + location.search); } catch (x) { /* sem history: segue */ }
      b.click();
    }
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
  CT.vista = 'lista'; CT.selo = ''; CT.minhaAberta = false;
  if (CT.atalho) { const alvo = CT.atalho; CT.atalho = null; ctDetalhe(alvo, true); }
  else ctLista(true);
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
  // o menu Contratos tem um item só: clicar no título já abre a página
  const cab = ev.target.closest('.nav-grupo[data-grupo="contratos"] .nav-cab');
  const item = cab && document.querySelector('#abas button[data-aba="contratos"]');
  if (item && !item.classList.contains('on') && cab.closest('.nav-grupo').classList.contains('on')) item.click();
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
      (CT.eu.signatario ? '<button class="btn btn-ghost" id="ct-minha-btn" hidden>Minha assinatura</button>' : '') +
      (CT.eu.gestor ? '<button class="btn btn-ghost" id="ct-bonus">Bônus</button><button class="btn btn-ghost" id="ct-ajustes">Configurações</button>' : '') +
      (CT.eu.gestor || CT.eu.closer ? '<button class="btn" id="ct-novo">+ Novo contrato</button>' : '') + '</div>' +
    '<h2 class="ct-titulo">Documentos da Start</h2>' +
    (linhas.length ? '<div class="ct-grade">' + linhas.map(function (c) {
      const aberto = c.status === 'aguardando' || c.status === 'parcial';
      const faixa = c.status === 'concluido' ? 'Assinado' : (aberto ? 'Aguardando (' + c.assinadas + ' de ' + c.total + ')' : c.status_nome);
      return '<div class="ct-card" role="button" tabindex="0" data-ct-abre="' + c.id + '" title="' + esc(c.codigo + (c.closer_nome ? ' · ' + c.closer_nome : '')) + '">' +
        '<span class="ct-card-nome">' + esc(c.cliente_nome) + (c.versao > 1 ? ' (v' + c.versao + ')' : '') + (c.tipo === 'personalizado' ? '<i class="ct-card-selo" style="font-style:normal">Personalizado</i>' : '') +
          (c.manual ? '<i class="ct-card-selo" style="font-style:normal;background:var(--orange-tint);color:var(--orange-soft)" title="Os lembretes automáticos terminaram sem assinatura">Acompanhar</i>' : '') + '</span>' +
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
  // Já autorizou: o cartão não fica ocupando a tela. Ele só abre pelo
  // botão "Minha assinatura" (é ali que se revoga). Quem ainda NÃO
  // autorizou continua vendo, porque é um passo que falta fazer.
  const botao = document.getElementById('ct-minha-btn');
  if (botao) {
    botao.hidden = !ativa;
    botao.onclick = function () { CT.minhaAberta = !CT.minhaAberta; ctMinhaAssinatura(); };
  }
  if (ativa && !CT.minhaAberta) {
    // falta só escolher a figura da assinatura (cursiva e rubrica): um aviso de uma linha, sem ocupar a tela
    box.innerHTML = m.visual ? '' : '<div class="card" id="ct-mv-aviso" style="margin-top:14px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><span>Falta um passo: escolher como a sua assinatura aparece dentro dos contratos.</span><button type="button" class="btn btn-sm" id="ct-mv-abrir">Escolher a minha assinatura</button></div>';
    const ab = document.getElementById('ct-mv-abrir');
    if (ab) ab.addEventListener('click', function () { CT.minhaAberta = true; ctMinhaAssinatura(); });
    return;
  }
  box.innerHTML = '<div class="card" style="margin-top:14px"><h2>Configurar assinatura</h2>' +
    (ativa
      ? '<p class="sub">Você autorizou a assinatura automática em ' + ctData(m.autorizacao.desde, true) + ' (termo versão ' + esc(m.autorizacao.versao) + '). Os contratos padrão recebem a sua assinatura sem você precisar entrar em cada um.</p>' +
        '<button class="btn btn-sm btn-danger" id="ct-revogar">Revogar autorização</button>'
      : '<p class="sub">Você é signatário interno. Autorize uma vez e os contratos <b>padrão</b> passam a receber a sua assinatura eletrônica automaticamente — cada um com o seu próprio registro.</p>' +
        '<div class="alert alert-info" style="margin-bottom:12px">' + esc(m.termo.texto) + '</div>' +
        '<label class="row" style="align-items:flex-start;gap:9px;cursor:pointer"><input type="checkbox" id="ct-aut-ok"><span>Li o termo acima e autorizo.</span></label>' +
        '<div class="row row-wrap" style="margin-top:12px"><input type="password" id="ct-aut-senha" placeholder="Confirme a sua senha do painel" autocomplete="current-password" style="max-width:280px">' +
        '<button class="btn" id="ct-autorizar">Autorizar assinatura automática</button></div>') + '</div>';
  if (typeof ctMinhaVisual === 'function') ctMinhaVisual(box.querySelector('.card'), m);
  const r = document.getElementById('ct-revogar'), a = document.getElementById('ct-autorizar');
  if (r) r.addEventListener('click', async function () {
    if (!confirm('Revogar a autorização? Os contratos novos passam a esperar a sua assinatura manual. Os já assinados não mudam.')) return;
    try { await apiCm('ct_revogar', { body: {} }); toast('Autorização revogada.'); CT.minhaAberta = false; ctMinhaAssinatura(); } catch (e) { toast(e.message, true); }
  });
  if (a) a.addEventListener('click', async function () {
    try {
      await apiCm('ct_autorizar', { body: { senha: document.getElementById('ct-aut-senha').value, aceite: document.getElementById('ct-aut-ok').checked } });
      toast('Autorização registrada.'); CT.minhaAberta = false; ctMinhaAssinatura();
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
  const reais = function (centavos) { return centavos ? (centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''; };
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
      f.modelos.map(function (m) { return '<option value="' + m.id + '"' + (base.modelo_id === m.id ? ' selected' : '') + '>' + esc(m.nome) + (m.padrao ? '' : ' (personalizado)') + '</option>'; }).join('') + '</select></div>' +
      (f.closers.length ? '<div class="field"><label for="cn-closer">Closer responsável</label><select id="cn-closer"><option value="">—</option>' +
        f.closers.map(function (c) { return '<option value="' + c.id + '"' + (base.closer_id === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('') + '</select></div>' : '<div></div>') + '</div>' +
    '<div class="grid grid-2"><div class="field"><label for="cn-doc">CPF ou CNPJ</label><input type="text" id="cn-doc" value="' + esc(base.documento || '') + '" maxlength="20" autocomplete="off" placeholder="Digite o CNPJ e os dados da empresa vêm sozinhos">' +
      '<div class="ct-cnpj-aviso" id="cn-doc-aviso" role="status"></div></div>' +
      campo('cn-resp', 'Quem assina pelo cliente <span class="req">*</span>', base.responsavel, 'maxlength="160"') + '</div>' +
    '<div class="grid grid-2">' + campo('cn-cliente', 'Cliente <span class="req">*</span>', base.cliente_nome, 'maxlength="160"') + campo('cn-razao', 'Razão social', base.razao_social, 'maxlength="200"') + '</div>' +
    campo('cn-end', 'Endereço', base.endereco, 'maxlength="300" placeholder="Rua, número, bairro, cidade/UF, CEP"') +
    '<div class="grid grid-2">' + campo('cn-email', 'E-mail', base.email, 'inputmode="email"') + campo('cn-zap', 'WhatsApp', base.whatsapp, 'inputmode="tel" placeholder="(13) 99999-0000"') + '</div>' +
    '<div class="grid grid-3">' + campo('cn-servico', 'Serviço contratado <span class="req">*</span>', base.servico, 'maxlength="200"') +
      campo('cn-valor', 'Valor do contrato', base.valor_centavos ? (base.valor_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', 'inputmode="decimal" placeholder="Em branco, vale a mensalidade"') +
      '<div class="field"><label for="cn-inicio">Data de início</label><input type="date" id="cn-inicio" value="' + esc(base.data_inicio || '') + '"></div></div>' +
    '<div class="grid grid-3">' + campo('cn-setup', 'Setup', reais(base.setup_centavos), 'inputmode="decimal" placeholder="1.500,00 (em branco = sem setup)"') +
      campo('cn-mensal', 'Mensalidade', reais(base.mensalidade_centavos), 'inputmode="decimal" placeholder="1.250,00 (em branco = sem mensalidade)"') +
      '<div class="field"><label for="cn-venc">Dia do vencimento</label><input type="number" id="cn-venc" min="1" max="31" inputmode="numeric" placeholder="10" value="' + esc(base.vencimento_dia || '') + '"></div></div>' +
    '<div class="field"><label for="cn-cond">Condições comerciais</label><textarea id="cn-cond" maxlength="2000" style="min-height:70px">' + esc(base.condicoes || '') + '</textarea></div>' +
    '<div class="field"><label for="cn-obs">Observações</label><input type="text" id="cn-obs" maxlength="1000" value="' + esc(base.observacoes || '') + '"></div>' +
    ((f.bonus || []).length ? '<div class="field"><label>Bônus deste contrato</label><div class="ct-bonus">' +
      f.bonus.map(function (b) {
        const marcado = (base.bonus || []).some(function (x) { return x.id === b.id; });
        return '<label><input type="checkbox" data-cn-bonus="' + b.id + '"' + (marcado ? ' checked' : '') + '><span><b>' + esc(b.nome) + '</b>' + (b.descricao ? '<small>' + esc(b.descricao) + '</small>' : '') + '</span></label>';
      }).join('') + '</div><div class="small muted" style="margin-top:6px">Os bônus marcados entram no texto do contrato.</div></div>'
      : (CT.eu.gestor ? '<div class="small muted">Nenhum bônus cadastrado ainda. Cadastre em Contratos → Bônus para oferecer aqui.</div>' : '')) +
    '<div id="cn-editor" hidden></div>' +
    '<div id="cn-previa"></div>' +
    '<div class="row row-wrap"><button type="button" class="btn btn-ghost" id="cn-alterar">Alterar contrato</button><button type="button" class="btn btn-ghost" id="cn-ver-previa">Visualizar prévia</button>' +
      '<button class="btn btn-lg" id="cn-gerar">Gerar e enviar contrato</button><span class="small muted">Antes de enviar, você confere os dados. Depois o cliente recebe o link por WhatsApp e e-mail, e o sistema cobra a assinatura sozinho.</span></div>' +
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
  // O pedido que vai ao servidor — o MESMO para a prévia e para o envio,
  // assim a prévia mostra exatamente o que será enviado.
  const pedido = function () {
    const p = {
      idem: idem, modelo_id: $('cn-modelo').value, closer_id: $('cn-closer') ? $('cn-closer').value : undefined,
      cliente_nome: $('cn-cliente').value, razao_social: $('cn-razao').value, documento: $('cn-doc').value, responsavel: $('cn-resp').value,
      endereco: $('cn-end').value,
      bonus_ids: Array.prototype.map.call(ctPainel().querySelectorAll('[data-cn-bonus]:checked'), function (x) { return x.dataset.cnBonus; }),
      email: $('cn-email').value, whatsapp: $('cn-zap').value, servico: $('cn-servico').value, valor: $('cn-valor').value,
      setup: $('cn-setup').value, mensalidade: $('cn-mensal').value, vencimento: $('cn-venc').value,
      data_inicio: $('cn-inicio').value, condicoes: $('cn-cond').value, observacoes: $('cn-obs').value,
      venda_id: venda ? venda.id : (base.venda_id || undefined), lead_id: venda ? venda.lead_id : (base.lead_id || undefined), substitui_id: base.substitui_id || undefined };
    if (ed.pronto && edAlterados() > 0) p.corpo_personalizado = edTexto();
    return p;
  };

  /* ---------- ALTERAR CONTRATO: uma CÓPIA do modelo, só deste contrato ---------- */
  // ed.blocos: cada cláusula/parágrafo do modelo. orig = como veio do modelo
  // (null se a closer acrescentou); texto = como está agora ('' = removida).
  const ed = { pronto: false, modeloId: '', campos: [], blocos: [], original: '', foco: null };
  const limpaT = function (t) { return String(t == null ? '' : t).replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); };
  const parte = function (t) { return limpaT(t).split(/\n{2,}/).filter(function (x) { return x.trim(); }); };
  const edTexto = function () { return ed.blocos.map(function (b) { return limpaT(b.texto); }).filter(Boolean).join('\n\n'); };
  const edAlterados = function () { return edTexto() === ed.original ? 0 : (ed.blocos.filter(function (b) { return b.orig === null ? limpaT(b.texto) : limpaT(b.texto) !== b.orig; }).length || 1); };
  const edCarrega = async function (preset) {
    const m = await apiCm('ct_modelo_texto', { params: { id: $('cn-modelo').value } });
    ed.modeloId = m.id; ed.campos = m.campos; ed.original = limpaT(m.corpo);
    const orig = parte(m.corpo);
    if (preset) {                       // nova versão: continua do texto alterado da versão anterior
      const atual = parte(preset);
      ed.blocos = atual.map(function (t, i) { return { orig: atual.length === orig.length ? orig[i] : null, texto: t }; });
    } else ed.blocos = orig.map(function (t) { return { orig: t, texto: t }; });
    ed.pronto = true;
  };
  const edResumo = function () {
    const n = ed.pronto ? edAlterados() : 0;
    if ($('cn-ed-resumo')) $('cn-ed-resumo').textContent = n ? n + (n === 1 ? ' trecho alterado' : ' trechos alterados') + ' — este contrato sai como personalizado' : 'Nenhuma alteração: igual ao modelo';
    $('cn-alterar').textContent = n ? 'Alterar contrato (' + n + ')' : 'Alterar contrato';
    $('cn-previa').innerHTML = '';     // mudou algo: a prévia antiga não vale mais
  };
  const edDesenha = function () {
    const caixa = $('cn-editor');
    caixa.hidden = false;
    caixa.innerHTML = '<div class="alert alert-info" style="margin:0 0 12px">As alterações realizadas aqui serão aplicadas somente a este contrato e não modificarão o modelo original.</div>' +
      '<div class="row row-wrap" style="margin-bottom:10px"><span class="small muted" id="cn-ed-resumo" style="flex:1 1 200px"></span>' +
        '<button type="button" class="btn btn-sm btn-ghost" id="cn-ed-restaurar">Restaurar modelo original</button><button type="button" class="btn btn-sm btn-ghost" id="cn-ed-fechar">Fechar edição</button></div>' +
      '<div class="small muted" style="margin-bottom:6px">Campos que o sistema preenche sozinho (clique para inserir onde o cursor está). Não apague as chaves: <code>{{valor}}</code> vira o valor do contrato.</div>' +
      '<div class="ct-campos" style="margin-bottom:12px">' + ed.campos.map(function (c) { return '<button type="button" class="ct-mini" data-ed-campo="' + c + '">{{' + c + '}}</button>'; }).join('') + '</div>' +
      '<div style="display:grid;gap:10px">' + ed.blocos.map(function (b, i) {
        const mudou = b.orig === null || limpaT(b.texto) !== b.orig, removida = b.orig !== null && !limpaT(b.texto);
        return '<div class="ct-bloco' + (mudou ? ' alterado' : '') + '" data-ed-bloco="' + i + '"><div class="ct-bloco-topo">' +
          '<span class="tag ' + (b.orig === null ? 'tag-azul' : 'tag-roxo') + '" data-ed-selo' + (mudou ? '' : ' hidden') + '>' + (b.orig === null ? 'Acrescentada' : (removida ? 'Removida' : 'Alterada')) + '</span><span style="flex:1"></span>' +
          '<button type="button" class="ct-mini" data-ed-acao="titulo" title="Transforma este parágrafo em título">Título</button>' +
          '<button type="button" class="ct-mini" data-ed-acao="negrito" title="Negrito no trecho selecionado"><b>N</b></button>' +
          '<button type="button" class="ct-mini" data-ed-acao="lista" title="Transforma as linhas em itens de lista">• Lista</button>' +
          '<button type="button" class="ct-mini" data-ed-acao="abaixo" title="Acrescenta um parágrafo depois deste">+ Parágrafo</button>' +
          (b.orig === null ? '<button type="button" class="ct-mini" data-ed-acao="excluir">Excluir</button>'
            : '<button type="button" class="ct-mini" data-ed-acao="remover"' + (removida ? ' hidden' : '') + '>Remover</button><button type="button" class="ct-mini" data-ed-acao="restaurar"' + (mudou ? '' : ' hidden') + '>Restaurar original</button>') +
          '</div><textarea aria-label="Texto do trecho ' + (i + 1) + '" placeholder="' + (b.orig !== null ? 'Cláusula removida deste contrato. Use Restaurar original para trazer de volta.' : 'Escreva o novo parágrafo') + '">' + esc(b.texto) + '</textarea></div>';
      }).join('') + '</div>';
    const ajusta = function (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 4, 420) + 'px'; };
    caixa.querySelectorAll('[data-ed-bloco]').forEach(function (el) {
      const i = Number(el.dataset.edBloco), b = ed.blocos[i], ta = el.querySelector('textarea');
      ajusta(ta);
      const marca = function () {
        const mudou = b.orig === null || limpaT(b.texto) !== b.orig, removida = b.orig !== null && !limpaT(b.texto);
        el.classList.toggle('alterado', mudou);
        const selo = el.querySelector('[data-ed-selo]'); selo.hidden = !mudou; if (b.orig !== null) selo.textContent = removida ? 'Removida' : 'Alterada';
        const r = el.querySelector('[data-ed-acao="restaurar"]'); if (r) r.hidden = !mudou;
        const x = el.querySelector('[data-ed-acao="remover"]'); if (x) x.hidden = removida;
        edResumo();
      };
      ta.addEventListener('input', function () { b.texto = ta.value; ajusta(ta); marca(); });
      ta.addEventListener('focus', function () { ed.foco = ta; });
      el.querySelectorAll('[data-ed-acao]').forEach(function (bt) {
        bt.addEventListener('click', function () {
          const acao = bt.dataset.edAcao;
          if (acao === 'restaurar') { b.texto = b.orig; ta.value = b.orig; }
          else if (acao === 'remover') { b.texto = ''; ta.value = ''; }
          else if (acao === 'excluir') { ed.blocos.splice(i, 1); edDesenha(); return; }
          else if (acao === 'abaixo') { ed.blocos.splice(i + 1, 0, { orig: null, texto: '' }); edDesenha(); const n = $('cn-editor').querySelector('[data-ed-bloco="' + (i + 1) + '"] textarea'); if (n) n.focus(); return; }
          else if (acao === 'titulo') { ta.value = /^#\s+/.test(ta.value) ? ta.value.replace(/^#\s+/, '') : '# ' + ta.value.replace(/\n+/g, ' '); b.texto = ta.value; }
          else if (acao === 'lista') {
            const linhas = ta.value.split('\n'), todas = linhas.filter(function (l) { return l.trim(); }).every(function (l) { return /^\s*-\s+/.test(l); });
            ta.value = linhas.map(function (l) { return !l.trim() ? l : (todas ? l.replace(/^\s*-\s+/, '') : (/^\s*-\s+/.test(l) ? l : '- ' + l)); }).join('\n'); b.texto = ta.value;
          } else if (acao === 'negrito') {
            const a = ta.selectionStart, z = ta.selectionEnd;
            if (a === z) { toast('Selecione o trecho que deve ficar em negrito.', true); return; }
            const meio = ta.value.slice(a, z);
            ta.value = ta.value.slice(0, a) + (/^\*\*[\s\S]*\*\*$/.test(meio) ? meio.slice(2, -2) : '**' + meio + '**') + ta.value.slice(z); b.texto = ta.value;
          }
          ajusta(ta); marca();
        });
      });
    });
    caixa.querySelectorAll('[data-ed-campo]').forEach(function (bt) {
      bt.addEventListener('click', function () {
        const ta = ed.foco && document.body.contains(ed.foco) ? ed.foco : null;
        if (!ta) { toast('Clique primeiro no texto onde o campo deve entrar.', true); return; }
        const a = ta.selectionStart, campo = '{{' + bt.dataset.edCampo + '}}';
        ta.value = ta.value.slice(0, a) + campo + ta.value.slice(ta.selectionEnd);
        ta.focus(); ta.setSelectionRange(a + campo.length, a + campo.length);
        ta.dispatchEvent(new Event('input'));
      });
    });
    $('cn-ed-fechar').addEventListener('click', function () { caixa.hidden = true; });
    $('cn-ed-restaurar').addEventListener('click', function () {
      if (!confirm('Restaurar o modelo original? Todas as alterações feitas neste contrato serão desfeitas. O modelo não muda.')) return;
      ed.blocos = parte(ed.original).map(function (t) { return { orig: t, texto: t }; });
      edDesenha();
    });
    edResumo();
  };
  const edAbre = async function (preset) {
    const b = $('cn-alterar'); b.disabled = true;
    try {
      if (!ed.pronto || ed.modeloId !== $('cn-modelo').value) await edCarrega(preset);
      edDesenha();
      if (!preset) $('cn-editor').scrollIntoView({ block: 'nearest' });
    } catch (e) { toast(e.message, true); }
    b.disabled = false;
  };
  $('cn-alterar').addEventListener('click', function () { if (!$('cn-editor').hidden) { $('cn-editor').hidden = true; return; } edAbre(); });
  // trocar de modelo joga fora a cópia alterada (com aviso)
  let modeloAtual = $('cn-modelo').value;
  $('cn-modelo').addEventListener('change', function () {
    if (ed.pronto && edAlterados() > 0 && !confirm('Trocar de modelo descarta as alterações feitas neste contrato. Continuar?')) { $('cn-modelo').value = modeloAtual; return; }
    modeloAtual = $('cn-modelo').value; ed.pronto = false; $('cn-editor').hidden = true; $('cn-editor').innerHTML = ''; $('cn-previa').innerHTML = '';
    $('cn-alterar').textContent = 'Alterar contrato';
  });
  // qualquer dado mudado depois da prévia: ela some (para ninguém confiar numa prévia velha)
  $('ct-form').addEventListener('input', function (ev) { if (!ev.target.closest('#cn-editor')) $('cn-previa').innerHTML = ''; });
  if (base.texto_editado) edAbre(base.texto_editado);

  /* ---------- VISUALIZAR PRÉVIA ---------- */
  $('cn-ver-previa').addEventListener('click', async function () {
    const b = $('cn-ver-previa'); b.disabled = true; $('cn-saida').innerHTML = '';
    try {
      const r = await apiCm('ct_previa', { body: pedido() });
      $('cn-previa').innerHTML = '<div class="row row-wrap" style="margin:4px 0 0"><strong>Prévia — é exatamente isto que será enviado</strong>' +
        (r.tipo === 'personalizado' ? '<span class="tag tag-roxo">Personalizado</span>' : '') + '<span class="small muted">' + esc(r.modelo_nome) + (r.versao > 1 ? ' · versão ' + r.versao : '') + '</span></div>' +
        '<div class="ct-doc" id="cn-previa-doc">' + ctTexto(r.texto) + '<div class="ct-doc-pe"><b>StartDigital</b> · ' + r.rodape.map(esc).join('<br>') + '</div></div>' +
        '<div class="small muted" style="margin-top:10px"><b>Quem assina:</b> ' + r.signatarios.map(function (s) {
          return esc(s.nome) + ' (' + esc(s.papel) + (s.cliente ? ' — recebe o link' : (s.automatica ? ' — assinatura automática autorizada' : ' — assina à mão, com a senha')) + ')';
        }).join(' · ') + '</div>' +
        (r.tipo === 'personalizado' && r.signatarios.some(function (s) { return !s.cliente && !s.automatica; }) ? '<div class="alert alert-info" style="margin:10px 0 0">Contrato personalizado: as assinaturas internas não são automáticas. Cada signatário da Start assina este contrato com a própria senha — depois de gerar, use <b>Copiar link de assinatura</b> para avisá-los.</div>' : '') +
        '<div class="small muted" style="margin-top:8px">O código do contrato e o hash só existem depois do envio; na prévia aparece ' + esc(r.codigo) + '.</div>';
      $('cn-previa').scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) { $('cn-saida').innerHTML = '<div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div>'; }
    b.disabled = false;
  });

  $('ct-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    const b = $('cn-gerar'), volta = function () { b.disabled = false; b.textContent = 'Gerar e enviar contrato'; };
    if (b.disabled) return;                                      // clique duplo: o primeiro pedido já está andando
    b.disabled = true; b.innerHTML = '<span class="spinner"></span> Conferindo…'; $('cn-saida').innerHTML = '';
    try {
      // CONFERÊNCIA FINAL: o servidor devolve os dados reais deste contrato; a closer marca um por um.
      // Nada é enviado sem isso — e se algo mudar depois, o servidor recusa e pede nova conferência.
      const corpo = pedido(), previa = await apiCm('ct_previa', { body: corpo });
      if (typeof ctConferencia !== 'function') throw new Error('A tela ainda está carregando. Tente de novo em um instante.');
      const conferido = await ctConferencia(previa);
      if (!conferido) { volta(); return; }                       // "Voltar e corrigir"
      b.innerHTML = '<span class="spinner"></span> Enviando…';
      const r = await apiCm('ct_gerar', { body: Object.assign({}, corpo, { conferencia: conferido }) });
      toast('Contrato ' + r.codigo + ' enviado.');
      ctDetalhe(r.id, true);
    } catch (e) {
      $('cn-saida').innerHTML = '<div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div>';
      volta();
    }
  });
}

/* ---------------- DETALHE ---------------- */
// O texto do contrato com a formatação simples: "# Título", "- item" e **negrito**.
function ctTexto(corpo) {
  const forte = function (t) { return esc(t).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>'); };
  return String(corpo || '').split(/\n{2,}/).map(function (par) {
    par = par.trim();
    if (!par) return '';
    if (/^#\s+/.test(par) && par.indexOf('\n') < 0) return '<h4>' + esc(par.replace(/^#\s+/, '').replace(/\*\*/g, '')) + '</h4>';
    let html = '', linhas = [], itens = [];
    const soltaP = function () { if (linhas.length) { html += '<p>' + linhas.join('<br>') + '</p>'; linhas = []; } };
    const soltaL = function () { if (itens.length) { html += '<ul>' + itens.join('') + '</ul>'; itens = []; } };
    par.split('\n').forEach(function (ln) {
      if (/^\s*-\s+/.test(ln)) { soltaP(); itens.push('<li>' + forte(ln.replace(/^\s*-\s+/, '')) + '</li>'); }
      else { soltaL(); linhas.push(forte(ln)); }
    });
    soltaP(); soltaL();
    return html;
  }).join('');
}
// Baixa um arquivo do servidor (PDF ou DOCX) pelo próprio navegador.
async function ctBaixa(acao, id, nome) {
  try {
    const r = await fetch('/api/comercial?action=' + acao + '&id=' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + TOKEN } });
    if (!r.ok) throw new Error(((await r.json().catch(function () { return {}; })).error) || 'Não consegui gerar o arquivo.');
    const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
    a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  } catch (e) { toast(e.message, true); }
}
// Copia sem abrir janela. Se o navegador não deixar copiar sozinho, o
// link aparece ali mesmo, selecionado, com um botão "Copiar".
async function ctCopia(texto, onde) {
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('sem');
    await navigator.clipboard.writeText(texto);
    toast('Link copiado');
  } catch (e) {
    onde.innerHTML = '<div class="row" style="margin-top:8px;gap:6px"><input type="text" readonly value="' + esc(texto) + '" style="height:36px;font-size:12.5px" aria-label="Link de assinatura"><button type="button" class="btn btn-sm">Copiar</button></div>';
    const campo = onde.querySelector('input');
    campo.focus(); campo.select();
    onde.querySelector('button').addEventListener('click', function () {
      campo.select();
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto); else document.execCommand('copy'); toast('Link copiado'); } catch (x) { toast('Selecione o link e copie.', true); }
    });
  }
}

async function ctDetalhe(id, forca) {
  if (forca) { CT.vista = 'detalhe'; CT.id = id; CT.marca = ''; CT.aberto = { historico: false, documento: false, envios: false, dados: false }; ctPainel().innerHTML = '<div class="loading-page">Carregando…</div>'; }
  let d; try { d = await apiCm('ct_detalhe', { params: { id: id } }); } catch (e) { if (forca) { toast(e.message, true); carregaContratos(); } return; }
  if (CT.vista !== 'detalhe' || CT.id !== id) return;
  const marca = JSON.stringify([d.contrato.status, d.contrato.envio, d.assinaturas.map(function (a) { return [a.id, a.status, a.assinado_em]; }), d.eventos.length, d.acompanhamento, typeof ctSignatariosHtml]);
  if (marca === CT.marca) return;                       // nada mudou: não redesenha (nem perde o que a pessoa digitava)
  CT.marca = marca;
  const c = d.contrato, aberto = c.status === 'aguardando' || c.status === 'parcial' || c.status === 'expirado';
  const meu = CT.eu.gestor || CT.eu.closer;
  const feitas = d.assinaturas.filter(function (a) { return a.status === 'assinado'; }).length;
  ctPainel().innerHTML =
    '<div class="row row-wrap" style="margin:14px 0"><button class="btn btn-sm btn-ghost" id="ct-voltar">← Contratos</button>' +
      '<strong style="font-size:18px">Contrato — ' + esc(c.cliente_nome) + '</strong>' + ctTag(c.status, c.status_nome) +
      (c.tipo === 'personalizado' ? '<span class="tag tag-roxo" title="' + (c.alterado ? 'Cláusulas alteradas só neste contrato' : 'Modelo fora do padrão') + '">Personalizado</span>' : '') +
      '<span class="small muted">' + esc(c.codigo) + ' · versão ' + c.versao + '</span></div>' +
    // RESUMO COMPACTO: o essencial numa faixa só; o resto fica recolhido em "Mais dados"
    '<div class="card" id="ct-resumo"><div class="ct-topo">' +
      [['Cliente', c.cliente_nome], ['Modelo', c.modelo_nome], ['Setup', c.setup_centavos ? ctDinheiro(c.setup_centavos) : 'Sem setup'], ['Mensalidade', c.mensalidade_centavos ? ctDinheiro(c.mensalidade_centavos) : 'Sem mensalidade'],
        ['Vencimento', c.vencimento_dia ? 'Dia ' + c.vencimento_dia : '—'], ['Closer', c.closer_nome || '—'], ['Criado em', ctData(c.created_at, true)], ['Status', c.status_nome]]
        .map(function (k) { return '<div><span>' + k[0] + '</span><b>' + esc(k[1]) + '</b></div>'; }).join('') + '</div>' +
      '<details class="ct-mais" id="ct-mais-dados"' + (CT.aberto.dados ? ' open' : '') + '><summary>Mais dados</summary><div class="ct-topo">' +
      [['Serviço', c.servico], ['Valor', ctDinheiro(c.valor_centavos)], ['Quem assina', c.responsavel], ['Razão social', c.razao_social || '—'], ['CPF/CNPJ', c.documento || '—'], ['Endereço', c.endereco || '—'],
        ['Bônus', (c.bonus || []).length ? c.bonus.map(function (b) { return b.nome; }).join(', ') : '—'],
        ['E-mail', c.email || '—'], ['WhatsApp', c.whatsapp || '—'], ['Início', c.data_inicio ? c.data_inicio.slice(8, 10) + '/' + c.data_inicio.slice(5, 7) + '/' + c.data_inicio.slice(0, 4) : '—'],
        ['Alterações', c.alterado ? 'Cláusulas alteradas só neste contrato' : 'Igual ao modelo'], ['Criado por', c.criado_por_nome || '—'],
        ['Conferido por', c.conferido_por ? c.conferido_por + ' · ' + ctData(c.conferido_em, true) : '—'], ['Integridade', 'SHA-256 ' + c.hash_curto + (c.integro ? ' · confere' : ' · NÃO confere')]]
        .map(function (k) { return '<div><span>' + k[0] + '</span><b>' + esc(k[1]) + '</b></div>'; }).join('') + '</div></details>' +
      (c.integro ? '' : '<div class="alert alert-erro" style="margin:12px 0 0"><strong>Atenção:</strong> o texto guardado não confere com o código de integridade registrado.</div>') + '</div>' +
    // SIGNATÁRIOS LADO A LADO
    '<div class="card"><div class="row" style="align-items:baseline"><h2 style="flex:1">Signatários</h2><span class="small muted">' + feitas + ' de ' + d.assinaturas.length + ' assinaturas concluídas</span></div>' +
      (typeof ctSignatariosHtml === 'function' ? ctSignatariosHtml(d, meu, aberto) : '<div class="loading-page">Carregando…</div>') + '</div>' +
    (typeof ctAcompanhamentoHtml === 'function' ? ctAcompanhamentoHtml(d, meu, aberto) : '') +
    '<div class="card"><h2>Documento</h2><p class="sub">' + (c.status === 'concluido' ? 'O <b>PDF</b> é a versão oficial e final, com as assinaturas. ' : 'O <b>PDF</b> mostra o contrato como está agora; a versão final sai quando todos assinarem. ') +
      'O <b>DOCX</b> é uma cópia editável para uso interno — mexer nele não muda o contrato guardado aqui.</p>' +
      '<div class="row row-wrap"><button class="btn btn-sm btn-ghost" id="ct-ver-doc" aria-expanded="' + (CT.aberto.documento ? 'true' : 'false') + '">' + (CT.aberto.documento ? 'Ocultar documento' : 'Visualizar') + '</button>' +
        '<button class="btn btn-sm" id="ct-pdf">Baixar PDF</button><button class="btn btn-sm btn-ghost" id="ct-docx">Baixar DOCX</button>' +
        '<a class="btn btn-sm btn-ghost" href="' + esc(c.verificar) + '" target="_blank" rel="noopener">Página de verificação</a></div>' +
      '<div class="ct-doc" id="ct-doc"' + (CT.aberto.documento ? '' : ' hidden') + '>' + ctTexto(c.corpo) + '</div>' +
      (meu ? '<hr class="sep"><div class="row row-wrap"><span class="small muted" style="flex:1 1 240px">Depois de enviado, o contrato não pode ser alterado. Precisa mudar algo? Gere uma nova versão: esta fica guardada como "Substituído".</span>' +
        '<button class="btn btn-sm btn-ghost" id="ct-versao">Gerar nova versão</button>' +
        (c.status !== 'concluido' && c.status !== 'cancelado' && c.status !== 'substituido' ? '<button class="btn btn-sm btn-danger" id="ct-cancelar">Cancelar contrato</button>' : '') + '</div>' : '') + '</div>' +
    '<details class="card ct-sanfona" id="ct-historico"' + (CT.aberto.historico ? ' open' : '') + '><summary><h2>Histórico de Auditoria</h2><span class="small muted">' + d.eventos.length + ' registros</span>' +
      '<svg class="ct-seta" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></summary><div style="margin-top:10px">' +
      d.eventos.map(function (e) { return '<div style="display:flex;gap:14px;padding:8px 0;border-top:1px solid var(--hairline);font-size:14px"><span class="muted" style="flex:none;width:138px;white-space:nowrap;font-variant-numeric:tabular-nums">' + ctData(e.created_at, true) + '</span><span>' + esc(e.texto) + '</span></div>'; }).join('') + '</div></details>';
  const $ = function (x) { return document.getElementById(x); };
  $('ct-voltar').addEventListener('click', carregaContratos);
  $('ct-pdf').addEventListener('click', function () { ctBaixa('ct_pdf', id, c.codigo + '.pdf'); });
  $('ct-docx').addEventListener('click', function () { ctBaixa('ct_docx', id, c.codigo + '.docx'); });
  $('ct-ver-doc').addEventListener('click', function () {
    CT.aberto.documento = !CT.aberto.documento;
    $('ct-doc').hidden = !CT.aberto.documento;
    $('ct-ver-doc').textContent = CT.aberto.documento ? 'Ocultar documento' : 'Visualizar';
    $('ct-ver-doc').setAttribute('aria-expanded', CT.aberto.documento ? 'true' : 'false');
  });
  // a sanfona lembra se estava aberta (a tela se atualiza sozinha de tempos em tempos)
  $('ct-historico').addEventListener('toggle', function () { CT.aberto.historico = $('ct-historico').open; });
  $('ct-mais-dados').addEventListener('toggle', function () { CT.aberto.dados = $('ct-mais-dados').open; });
  if (typeof ctAcompanhamentoLiga === 'function') ctAcompanhamentoLiga(id);
  ctPainel().querySelectorAll('[data-ct-link]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const saida = ctPainel().querySelector('[data-ct-link-saida="' + b.dataset.ctLink + '"]');
      let novo = b.dataset.novo === '1';
      if (novo && !confirm('O link deste contrato venceu. Gerar um novo link de assinatura? O anterior deixa de valer.')) return;
      b.disabled = true;
      try {
        let r = await apiCm('ct_link', { body: { id: id, assinatura_id: b.dataset.ctLink, novo: novo } });
        if (r.precisa_novo) {
          if (!confirm(r.motivo === 'vencido' ? 'O link de ' + r.nome + ' venceu. Gerar um novo? O anterior deixa de valer.'
            : 'O link de ' + r.nome + ' foi criado antes desta atualização e não dá para copiá-lo de novo. Gerar um novo link? O que foi enviado antes deixa de valer.')) { b.disabled = false; return; }
          r = await apiCm('ct_link', { body: { id: id, assinatura_id: b.dataset.ctLink, novo: true } });
        }
        await ctCopia(r.url, saida);
        if (r.novo) ctDetalhe(id, false);
      } catch (e) { toast(e.message, true); }
      b.disabled = false;
    });
  });
  ctPainel().querySelectorAll('[data-ct-re]').forEach(function (b) {
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await apiCm('ct_reenviar', { body: { id: id, canais: b.dataset.ctRe.split(',') } }); toast('Link reenviado.'); ctDetalhe(id, false); }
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
  ctPainel().innerHTML = '<div class="row" style="margin:14px 0"><button class="btn btn-sm btn-ghost" id="ct-voltar">← Contratos</button><strong style="font-size:18px">Configurações dos contratos</strong></div>' +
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
      '<div class="field" style="margin-top:14px;max-width:260px"><label for="cc-dias">Validade do link do cliente (dias)</label><input type="number" id="cc-dias" min="1" max="90" value="' + d.config.validade_dias + '"></div></div>' +
    (typeof ctAutomacaoHtml === 'function' ? ctAutomacaoHtml(d.config.automacao) : '');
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
  if (foco === 'automacao' && $('ct-automacao')) $('ct-automacao').scrollIntoView({ block: 'start' });
  if (typeof ctAutomacaoLiga === 'function') ctAutomacaoLiga(salva);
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
