/* ============================================================
   GAMIFICACAO COMERCIAL — a aba do painel

   Tres vistas dentro da aba:
     Placar          os cartoes da equipe (o mesmo motor da TV)
     Dash            a area de trabalho de cada um: o closer registra
                     venda, o SDR cadastra lead e agenda reuniao
     Equipe e metas  so o gestor: quem e Closer/SDR, meta, foto, TV

   E mais duas abas do menu Comercial que antes estavam vazias e
   agora leem a MESMA agenda: Leads e Agenda.

   Ninguem escolhe o proprio nome em lugar nenhum: o servidor sabe
   quem esta logado (usuario → colaborador → equipe) e ja devolve
   so o que e daquela pessoa.
   ============================================================ */
let GM_VIVO = null;                       // o placar que esta rodando (para poder parar)
const GM = { vista: 'placar', eu: null, mes: '', dash: null, escolha: null, livres: null };

function gmHoje() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);       // relogio de Sao Paulo
  return d.toISOString().slice(0, 10);
}
function gmDataBr(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
function gmDinheiro(centavos) {
  return (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function gmFoto(m, fotos) {
  const f = fotos && fotos[m.id];
  return '<span class="gm-foto">' + (f ? '<img src="' + f + '" alt="">' : esc(GmPlacar.iniciais(m.nome || m.primeiro))) + '</span>';
}
function gmTagStatus(r) {
  if (r.atrasada) return '<span class="tag tag-ambar">Aguardando resultado</span>';
  const cor = { agendada: 'tag-azul', realizada: 'tag-verde', nao_compareceu: 'tag-vermelho', cancelada: '' }[r.status] || '';
  return '<span class="tag ' + cor + '">' + esc(r.status_nome) + '</span>';
}
function gmSelMes(id) {
  const mes = GM.mes || gmHoje().slice(0, 7);
  const ano = Number(mes.slice(0, 4));
  let h = '<div class="gm-comp" id="' + id + '"><select data-m aria-label="Mês">';
  GmPlacar.MESES.forEach(function (n, i) {
    const v = String(i + 1).padStart(2, '0');
    h += '<option value="' + v + '"' + (v === mes.slice(5, 7) ? ' selected' : '') + '>' + n + '</option>';
  });
  h += '</select><select data-a aria-label="Ano">';
  for (let a = ano - 2; a <= ano + 1; a++) h += '<option' + (a === ano ? ' selected' : '') + '>' + a + '</option>';
  return h + '</select></div>';
}
function gmLigaSelMes(id, aoTrocar) {
  const box = document.getElementById(id);
  if (!box) return;
  box.querySelectorAll('select').forEach(function (s) {
    s.addEventListener('change', function () {
      GM.mes = box.querySelector('[data-a]').value + '-' + box.querySelector('[data-m]').value;
      aoTrocar();
    });
  });
}

/* ---------------- o menu: quem e da equipe enxerga a Gamificacao ---------------- */
// Chamado pelo admin-inicio logo depois de o servidor dizer quem entrou.
// O servidor ja mandou o menu certo (r.menu); aqui a tela so obedece.
function gmAjustaMenu(r) {
  if (!r || !r.comercial) return;
  const membro = r.comercial.membro;
  const menu = Array.isArray(r.menu) ? r.menu : [];
  const mostra = function (aba, sim) {
    const b = document.querySelector('#abas button[data-aba="' + aba + '"]');
    if (b) b.style.display = sim ? '' : 'none';
  };
  if (membro && menu.indexOf('gamificacao') >= 0) {
    const grupo = document.querySelector('#abas .nav-grupo[data-grupo="comercial"]');
    if (grupo) grupo.style.display = '';
    ['gamificacao', 'cmleads', 'cmagenda'].forEach(function (a) { mostra(a, true); });
    return;
  }
  // Nao e da equipe nem gestor do Comercial (ex.: so participa das
  // Simulacoes de treino): a Gamificacao nao e para ela.
  if (!r.comercial.gerente) mostra('gamificacao', false);
}

/* ---------------- a aba ---------------- */
async function carregaGamificacao() {
  const painel = document.getElementById('painel-gamificacao');
  if (GM_VIVO) { GM_VIVO.para(); GM_VIVO = null; }
  painel.innerHTML = '<div class="loading-page">Carregando…</div>';
  try { GM.eu = await apiCm('gm_eu'); }
  catch (e) { painel.innerHTML = '<div class="card"><div class="alert alert-info" style="margin:0">' + esc(e.message) + '</div></div>'; return; }
  if (!GM.eu.gestor && !GM.eu.membro) {
    painel.innerHTML = '<div class="card"><div class="alert alert-info" style="margin:0"><strong>A Gamificação é da equipe comercial.</strong> ' +
      'Peça ao gestor para incluir você em Equipe e metas.</div></div>';
    return;
  }
  if (GM.vista === 'equipe' && !GM.eu.gestor) GM.vista = 'placar';
  painel.innerHTML =
    '<div class="segmented gm-abas" role="tablist" aria-label="Vistas da Gamificação">' +
      '<button type="button" role="tab" data-gm-vista="placar">Placar</button>' +
      '<button type="button" role="tab" data-gm-vista="dash">Dash</button>' +
      (GM.eu.gestor ? '<button type="button" role="tab" data-gm-vista="equipe">Equipe e metas</button>' : '') +
    '</div><div id="gm-corpo"></div>';
  painel.querySelectorAll('[data-gm-vista]').forEach(function (b) {
    b.addEventListener('click', function () { GM.vista = b.dataset.gmVista; gmMostraVista(); });
  });
  gmMostraVista();
}

function gmMostraVista() {
  document.querySelectorAll('#painel-gamificacao [data-gm-vista]').forEach(function (b) {
    b.classList.toggle('on', b.dataset.gmVista === GM.vista);
    b.setAttribute('aria-selected', b.dataset.gmVista === GM.vista ? 'true' : 'false');
  });
  if (GM_VIVO) { GM_VIVO.para(); GM_VIVO = null; }
  const corpo = document.getElementById('gm-corpo');
  if (GM.vista === 'dash') return gmDash();
  if (GM.vista === 'equipe') return gmEquipe();
  corpo.innerHTML = '<div id="gm-placar"></div>';
  GM_VIVO = GmPlacar.monta(document.getElementById('gm-placar'), {
    mes: GM.mes,
    buscar: function (p) { return apiCm('gm_placar', { params: p }); },
    fotos: function () { return apiCm('gm_fotos'); },
    aoReceber: function (d) { GM.mes = d.mes; }
  });
}

// saiu da aba: o placar para de escutar (nada fica rodando escondido)
document.getElementById('abas').addEventListener('click', function (ev) {
  const b = ev.target.closest('button[data-aba]');
  if (b && b.dataset.aba !== 'gamificacao' && GM_VIVO) { GM_VIVO.para(); GM_VIVO = null; }
});

/* ============================================================
   O DASH
   ============================================================ */
async function gmDash() {
  const corpo = document.getElementById('gm-corpo');
  corpo.innerHTML = '<div class="loading-page">Carregando…</div>';
  let d;
  try { d = await apiCm('gm_dash', { params: GM.mes ? { mes: GM.mes } : {} }); }
  catch (e) { corpo.innerHTML = '<div class="card"><div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div></div>'; return; }
  GM.dash = d; GM.mes = d.mes; GM.escolha = null; GM.livres = null;
  const eu = d.eu, m = eu.membro;
  const closer = m && m.funcao === 'closer', sdr = m && m.funcao === 'sdr';
  const meuNome = m ? ((d.equipe.filter(function (x) { return x.id === m.id; })[0] || {}).primeiro || '') : '';

  let h = '<div class="gm-cab"><div><strong style="font-size:16px">' +
    (m ? 'Olá, ' + esc(meuNome) + ' — ' + (closer ? 'Closer' : 'SDR') : 'Visão do gestor') + '</strong>' +
    '<div class="small muted">' + (m ? 'Aqui só aparece o que é seu.' : 'Você vê e corrige os lançamentos de toda a equipe.') + '</div></div>' +
    '<span class="gm-espaco"></span>' + gmSelMes('gm-dash-mes') + '</div><div class="gm-duas">';

  if (sdr || eu.gestor) h += gmFormLead(d, eu);
  if (closer || eu.gestor) h += gmFormVenda(d, eu);
  h += '</div>';

  h += '<div class="card" style="margin-top:16px"><h2>' + (eu.gestor ? 'Reuniões da equipe' : 'Minhas reuniões') + '</h2>' +
    '<p class="sub">' + esc(d.mes_nome) + '. ' + (closer ? 'Depois do horário, diga se o lead compareceu — é isso que alimenta o placar.' :
      (sdr ? 'Quem diz se o lead compareceu é o closer que atendeu.' : 'O closer marca o resultado; você pode corrigir.')) + '</p>' +
    '<div id="gm-reunioes">' + gmListaReunioes(d.reunioes, eu) + '</div></div>';

  if (closer || eu.gestor) {
    h += '<div class="card" style="margin-top:16px"><h2>' + (eu.gestor ? 'Vendas da equipe' : 'Meus lançamentos') + '</h2>' +
      '<p class="sub">' + esc(d.mes_nome) + '. Cada linha entra sozinha no placar da equipe e no placar da Meta.</p>' + gmTabelaVendas(d, eu) + '</div>';
  }
  corpo.innerHTML = h;
  gmLigaSelMes('gm-dash-mes', gmDash);
  gmLigaDash(d, eu);
}

function gmFormVenda(d, eu) {
  const closers = d.equipe.filter(function (x) { return x.funcao === 'closer'; });
  // reunioes realizadas e ainda sem venda: a venda pode nascer ligada a uma delas
  const origem = d.reunioes.filter(function (r) { return r.status === 'realizada' && !r.venda; });
  return '<div class="card"><h2>Nova venda</h2><p class="sub">Informe só o valor desta venda. Ticket médio, conversão e % da meta o sistema calcula.</p>' +
    '<form class="gm-form" id="gm-form-venda">' +
    (eu.gestor ? '<div class="field"><label for="gv-closer">Closer</label><select id="gv-closer">' +
      closers.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="grid grid-2"><div class="field"><label for="gv-cliente">Cliente <span class="req">*</span></label><input type="text" id="gv-cliente" maxlength="120" placeholder="Nome do cliente"></div>' +
    '<div class="field"><label for="gv-servico">Serviço</label><input type="text" id="gv-servico" maxlength="120" placeholder="Assessoria, Website…"></div></div>' +
    '<div class="grid grid-2"><div class="field"><label for="gv-valor">Valor vendido <span class="req">*</span></label><input type="text" id="gv-valor" inputmode="decimal" placeholder="3.500,00"></div>' +
    '<div class="field"><label for="gv-reuniao">Veio de qual reunião?</label><select id="gv-reuniao"><option value="">Não veio de reunião da agenda</option>' +
      origem.map(function (r) { return '<option value="' + r.id + '" data-nome="' + esc(r.lead.nome) + '" data-closer="' + r.closer_id + '">' + gmDataBr(r.data) + ' · ' + esc(r.lead.nome) + (r.sdr ? ' (SDR ' + esc(r.sdr) + ')' : '') + '</option>'; }).join('') +
    '</select></div></div>' +
    '<div class="field"><label for="gv-obs">Observação</label><input type="text" id="gv-obs" maxlength="300" placeholder="Opcional"></div>' +
    '<div class="row"><button class="btn" id="gv-salvar">Registrar venda</button></div></form></div>';
}

function gmFormLead(d, eu) {
  const sdrs = d.equipe.filter(function (x) { return x.funcao === 'sdr'; });
  const agora = new Date(Date.now() - 3 * 3600 * 1000);
  const hora = String(Math.min(19, Math.max(8, agora.getUTCHours() + 1))).padStart(2, '0') + ':00';
  return '<div class="card"><h2>Novo lead</h2><p class="sub">Cadastre o lead, diga quando ele pode, e o sistema mostra qual closer está livre.</p>' +
    '<form class="gm-form" id="gm-form-lead">' +
    (eu.gestor ? '<div class="field"><label for="gl-sdr">SDR responsável</label><select id="gl-sdr"><option value="">Sem SDR (lançado pelo gestor)</option>' +
      sdrs.map(function (s) { return '<option value="' + s.id + '">' + esc(s.nome) + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="grid grid-2"><div class="field"><label for="gl-nome">Nome do lead <span class="req">*</span></label><input type="text" id="gl-nome" maxlength="120"></div>' +
    '<div class="field"><label for="gl-fone">Telefone <span class="req">*</span></label><input type="tel" id="gl-fone" placeholder="(13) 99999-0000"></div></div>' +
    '<div class="grid grid-2"><div class="field"><label for="gl-insta">Instagram</label><input type="text" id="gl-insta" placeholder="@perfil"></div>' +
    '<div class="field"><label for="gl-cnpj">CNPJ</label><input type="text" id="gl-cnpj" inputmode="numeric" placeholder="00.000.000/0000-00"></div></div>' +
    '<div class="field"><label for="gl-obs">Observação breve</label><textarea id="gl-obs" maxlength="400" style="min-height:70px" placeholder="Ex.: advogado trabalhista, escritório com 4 funcionários, quer aumentar contratos."></textarea></div>' +
    '<div class="grid grid-2"><div class="field"><label for="gl-data">Data que o lead quer <span class="req">*</span></label><input type="date" id="gl-data" value="' + gmHoje() + '" min="' + gmHoje() + '"></div>' +
    '<div class="field"><label for="gl-hora">Horário <span class="req">*</span></label><input type="time" id="gl-hora" value="' + hora + '" step="1800"></div></div>' +
    '<div class="row"><button type="button" class="btn btn-ghost" id="gl-ver">Ver closers disponíveis</button></div>' +
    '<div id="gl-livres"></div>' +
    '<div class="row"><button class="btn" id="gl-agendar" disabled>Agendar reunião</button><span class="small muted" id="gl-resumo"></span></div>' +
    '</form></div>';
}

function gmListaReunioes(lista, eu) {
  if (!lista.length) return '<p class="muted small" style="margin:0">Nenhuma reunião neste mês ainda.</p>';
  const m = eu.membro;
  return lista.map(function (r) {
    const meuAtendimento = eu.gestor || (m && m.id === r.closer_id);
    const minha = eu.gestor || (m && (m.id === r.closer_id || m.id === r.sdr_id));
    const comecou = new Date(r.inicio).getTime() <= Date.now() + 10 * 60000;
    let acoes = '';
    if (meuAtendimento && comecou && r.status !== 'cancelada') {
      if (r.status !== 'realizada') acoes += '<button class="btn btn-sm" data-gm-st="realizada" data-id="' + r.id + '">Compareceu</button>';
      if (r.status !== 'nao_compareceu') acoes += '<button class="btn btn-sm btn-ghost" data-gm-st="nao_compareceu" data-id="' + r.id + '">Não compareceu</button>';
    }
    if (minha && r.status !== 'realizada') {
      acoes += '<button class="btn btn-sm btn-ghost" data-gm-remarcar="' + r.id + '">Remarcar</button>';
      if (r.status !== 'cancelada') acoes += '<button class="btn btn-sm btn-danger" data-gm-st="cancelada" data-id="' + r.id + '">Cancelar</button>';
    }
    const l = r.lead;
    return '<div class="gm-linha-reuniao" data-reuniao="' + r.id + '">' +
      '<div class="gm-quando"><b>' + gmDataBr(r.data) + '</b><span>' + esc(r.hora) + '</span></div>' +
      '<div class="gm-lead"><b>' + esc(l.nome) + '</b> ' + gmTagStatus(r) +
        (r.reagendada ? ' <span class="tag">remarcada</span>' : '') + (r.venda ? ' <span class="tag tag-verde">venda ' + gmDinheiro(r.venda.valor_centavos) + '</span>' : '') +
        '<p>' + [l.telefone ? 'Tel. ' + esc(l.telefone) : '', l.instagram ? '@' + esc(l.instagram) : '', l.cnpj ? 'CNPJ ' + esc(l.cnpj) : ''].filter(Boolean).join(' · ') + '</p>' +
        (l.observacao ? '<p>' + esc(l.observacao) + '</p>' : '') +
        '<p>Closer <b>' + esc(r.closer) + '</b>' + (r.sdr ? ' · SDR <b>' + esc(r.sdr) + '</b>' : '') + '</p>' +
        '<div data-gm-remarca-form="' + r.id + '"></div></div>' +
      '<div class="gm-acoes">' + acoes + '</div></div>';
  }).join('');
}

function gmTabelaVendas(d, eu) {
  if (!d.vendas.length) return '<p class="muted small" style="margin:0">Nenhuma venda registrada neste mês.</p>';
  const nomes = {}; d.equipe.forEach(function (x) { nomes[x.id] = x.primeiro; });
  let total = 0;
  const linhas = d.vendas.map(function (v) {
    total += v.valor_centavos;
    return '<tr><td><b>' + esc(v.cliente) + '</b></td><td>' + esc(v.servico || '—') + '</td>' +
      (eu.gestor ? '<td>' + esc(nomes[v.closer_id] || '—') + '</td>' : '') +
      '<td style="text-align:right;font-variant-numeric:tabular-nums">' + gmDinheiro(v.valor_centavos) + '</td>' +
      '<td>' + new Date(v.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }) + '</td>' +
      '<td style="text-align:right"><button class="btn btn-sm btn-ghost" data-gm-apaga-venda="' + v.id + '" data-cliente="' + esc(v.cliente) + '">Apagar</button></td></tr>';
  }).join('');
  return '<div class="gm-rolagem"><table class="tbl"><thead><tr><th>Cliente</th><th>Serviço</th>' + (eu.gestor ? '<th>Closer</th>' : '') +
    '<th style="text-align:right">Valor</th><th>Data</th><th></th></tr></thead><tbody>' + linhas + '</tbody>' +
    '<tfoot><tr><td colspan="' + (eu.gestor ? 3 : 2) + '"><b>' + d.vendas.length + ' venda(s)</b></td><td style="text-align:right"><b>' + gmDinheiro(total) + '</b></td><td colspan="2" class="muted small">ticket médio ' + gmDinheiro(Math.round(total / d.vendas.length)) + '</td></tr></tfoot></table></div>';
}

function gmLigaDash(d, eu) {
  const $ = function (id) { return document.getElementById(id); };

  /* ---- nova venda ---- */
  const fv = $('gm-form-venda');
  if (fv) {
    const selR = $('gv-reuniao');
    selR.addEventListener('change', function () {
      const o = selR.options[selR.selectedIndex];
      if (o && o.dataset.nome && !$('gv-cliente').value) $('gv-cliente').value = o.dataset.nome;
      if (o && o.dataset.closer && $('gv-closer')) $('gv-closer').value = o.dataset.closer;
    });
    fv.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      const b = $('gv-salvar'); b.disabled = true;
      try {
        await apiCm('gm_venda_salvar', { body: {
          cliente: $('gv-cliente').value, servico: $('gv-servico').value, valor: $('gv-valor').value,
          observacao: $('gv-obs').value, reuniao_id: selR.value, closer_id: $('gv-closer') ? $('gv-closer').value : undefined } });
        toast('Venda registrada. Já está no placar.');
        gmDash();
      } catch (e) { toast(e.message, true); b.disabled = false; }
    });
  }

  /* ---- novo lead ---- */
  const fl = $('gm-form-lead');
  if (fl) {
    const desenhaLivres = function () {
      const r = GM.livres, box = $('gl-livres');
      if (!r) { box.innerHTML = ''; return; }
      const lista = r.exatos.length ? r.exatos : r.proximos;
      let h = r.exatos.length
        ? '<p class="small" style="margin:6px 0"><b>' + (r.exatos.length === 1 ? 'Disponível' : 'Disponíveis') + ' às ' + esc(r.hora) + '</b> de ' + gmDataBr(r.data) + ' — clique para escolher</p>'
        : '<div class="alert alert-aviso" style="margin:6px 0 8px"><strong>Nenhum closer disponível às ' + esc(r.hora) + '.</strong> ' + (lista.length ? 'Próximas opções:' : 'A agenda dos próximos dias está cheia.') + '</div>';
      h += '<div class="gm-livres">' + lista.map(function (x, i) {
        const on = GM.escolha && GM.escolha.closer_id === x.closer_id && GM.escolha.hora === x.hora && GM.escolha.data === x.data;
        return '<button type="button" class="gm-livre' + (on ? ' on' : '') + '" data-i="' + i + '">' + gmFoto({ id: x.closer_id, nome: x.nome }, GM.fotos) +
          '<span><b>' + esc(x.nome) + '</b><small>' + (r.exatos.length ? 'Disponível às ' + esc(x.hora) + ' · ' + x.no_dia + ' reunião(ões) no dia'
            : gmDataBr(x.data) + ' às ' + esc(x.hora)) + '</small></span>' +
          (x.recomendado ? '<span class="tag tag-verde">Recomendado</span>' : '') + '</button>';
      }).join('') + '</div>';
      box.innerHTML = h;
      box.querySelectorAll('.gm-livre').forEach(function (b) {
        b.addEventListener('click', function () {
          GM.escolha = lista[Number(b.dataset.i)];
          $('gl-agendar').disabled = false;
          $('gl-resumo').textContent = GM.escolha.nome + ' · ' + gmDataBr(GM.escolha.data) + ' às ' + GM.escolha.hora;
          desenhaLivres();
        });
      });
    };
    const esquece = function () { GM.livres = null; GM.escolha = null; $('gl-agendar').disabled = true; $('gl-resumo').textContent = ''; desenhaLivres(); };
    $('gl-data').addEventListener('change', esquece); $('gl-hora').addEventListener('change', esquece);
    $('gl-ver').addEventListener('click', async function () {
      const b = $('gl-ver'); b.disabled = true;
      try {
        GM.livres = await apiCm('gm_disponibilidade', { body: { data: $('gl-data').value, hora: $('gl-hora').value } });
        // o recomendado ja vem escolhido: o SDR so confirma (ou troca)
        GM.escolha = GM.livres.exatos.length ? GM.livres.exatos[0] : null;
        $('gl-agendar').disabled = !GM.escolha;
        $('gl-resumo').textContent = GM.escolha ? GM.escolha.nome + ' · ' + gmDataBr(GM.escolha.data) + ' às ' + GM.escolha.hora : '';
        desenhaLivres();
      } catch (e) { toast(e.message, true); }
      b.disabled = false;
    });
    fl.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      if (!GM.escolha) return;
      const b = $('gl-agendar'); b.disabled = true;
      try {
        await apiCm('gm_agendar', { body: {
          nome: $('gl-nome').value, telefone: $('gl-fone').value, instagram: $('gl-insta').value, cnpj: $('gl-cnpj').value,
          observacao: $('gl-obs').value, data: GM.escolha.data, hora: GM.escolha.hora, closer_id: GM.escolha.closer_id,
          sdr_id: $('gl-sdr') ? $('gl-sdr').value : undefined } });
        toast('Reunião agendada com ' + GM.escolha.nome + '.');
        gmDash();
      } catch (e) { toast(e.message, true); b.disabled = false; }
    });
  }

  gmLigaReunioes(document.getElementById('gm-corpo'), gmDash);

  document.querySelectorAll('[data-gm-apaga-venda]').forEach(function (b) {
    b.addEventListener('click', async function () {
      if (!confirm('Apagar a venda de "' + b.dataset.cliente + '"? Ela sai do placar da equipe e do placar da Meta.')) return;
      try { await apiCm('gm_venda_excluir', { body: { id: b.dataset.gmApagaVenda } }); toast('Venda apagada.'); gmDash(); }
      catch (e) { toast(e.message, true); }
    });
  });
}

// Os botoes de uma lista de reunioes (usado no Dash e na aba Agenda).
function gmLigaReunioes(raiz, recarrega) {
  raiz.querySelectorAll('[data-gm-st]').forEach(function (b) {
    b.addEventListener('click', async function () {
      if (b.dataset.gmSt === 'cancelada' && !confirm('Cancelar esta reunião?')) return;
      b.disabled = true;
      try { await apiCm('gm_reuniao_status', { body: { id: b.dataset.id, status: b.dataset.gmSt } }); recarrega(); }
      catch (e) { toast(e.message, true); b.disabled = false; }
    });
  });
  raiz.querySelectorAll('[data-gm-remarcar]').forEach(function (b) {
    b.addEventListener('click', function () {
      const id = b.dataset.gmRemarcar;
      const box = raiz.querySelector('[data-gm-remarca-form="' + id + '"]');
      if (box.innerHTML) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="row row-wrap" style="margin-top:8px"><input type="date" style="width:auto;height:36px" value="' + gmHoje() + '" min="' + gmHoje() + '" aria-label="Nova data">' +
        '<input type="time" style="width:auto;height:36px" value="10:00" step="1800" aria-label="Novo horário">' +
        '<button type="button" class="btn btn-sm">Confirmar novo horário</button></div>';
      box.querySelector('button').addEventListener('click', async function () {
        try {
          await apiCm('gm_reagendar', { body: { id: id, data: box.querySelector('[type=date]').value, hora: box.querySelector('[type=time]').value } });
          toast('Reunião remarcada.'); recarrega();
        } catch (e) { toast(e.message, true); }
      });
    });
  });
}

/* ============================================================
   EQUIPE E METAS (so o gestor)
   ============================================================ */
async function gmEquipe() {
  const corpo = document.getElementById('gm-corpo');
  corpo.innerHTML = '<div class="loading-page">Carregando…</div>';
  let d, fotos = {};
  try {
    d = await apiCm('gm_equipe');
    ((await apiCm('gm_fotos')).fotos || []).forEach(function (f) { fotos[f.id] = f.foto; });
  } catch (e) { corpo.innerHTML = '<div class="card"><div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div></div>'; return; }
  GM.fotos = fotos;

  const linha = function (m) {
    const closer = m.funcao === 'closer';
    return '<div class="gm-membro' + (m.ativo ? '' : ' off') + '" data-membro="' + m.id + '">' + gmFoto(m, fotos) +
      '<div class="nome"><b>' + esc(m.nome) + '</b><span>' + (closer ? 'Closer' : 'SDR') + (m.ativo ? '' : ' · fora da equipe') + '</span></div>' +
      '<div class="field" style="margin:0"><label for="gm-meta-' + m.id + '" class="small">' + (closer ? 'Meta do mês (R$)' : 'Meta do mês (quantidade)') + '</label>' +
        '<input type="text" id="gm-meta-' + m.id + '" inputmode="decimal" value="' + (closer
          ? (m.meta_centavos == null ? '' : (m.meta_centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
          : (m.meta_qtd == null ? '' : m.meta_qtd)) + '" placeholder="' + (closer ? '50.000,00' : '40') + '"></div>' +
      '<button class="btn btn-sm" data-gm-meta="' + m.id + '" data-funcao="' + m.funcao + '">Salvar meta</button>' +
      '<label class="btn btn-sm btn-ghost" style="cursor:pointer">Foto<input type="file" accept="image/*" data-gm-foto="' + m.id + '" hidden></label>' +
      (fotos[m.id] ? '<button class="btn btn-sm btn-ghost" data-gm-sem-foto="' + m.id + '">Tirar foto</button>' : '') +
      '<button class="btn btn-sm ' + (m.ativo ? 'btn-danger' : 'btn-ghost') + '" data-gm-ativo="' + m.id + '" data-para="' + (m.ativo ? '0' : '1') + '">' + (m.ativo ? 'Tirar da equipe' : 'Voltar para a equipe') + '</button>' +
    '</div>';
  };
  const closers = d.equipe.filter(function (m) { return m.funcao === 'closer'; });
  const sdrs = d.equipe.filter(function (m) { return m.funcao === 'sdr'; });

  corpo.innerHTML =
    '<div class="card" style="margin-top:14px"><h2>Incluir alguém na equipe</h2>' +
      '<p class="sub">Escolha na lista de Colaboradores — não é criado cadastro novo. Para a pessoa usar o Dash, o usuário dela precisa estar vinculado a esse colaborador (menu RH → Usuários) e ter o módulo Comercial.</p>' +
      (d.colaboradores_livres.length
        ? '<form class="row row-wrap" id="gm-form-membro"><select id="gm-novo-colab" style="flex:1 1 220px;width:auto" aria-label="Colaborador">' +
            d.colaboradores_livres.map(function (c) { return '<option value="' + c.id + '">' + esc(c.nome) + (c.funcao ? ' — ' + esc(c.funcao) : '') + '</option>'; }).join('') + '</select>' +
          '<select id="gm-novo-funcao" style="width:auto" aria-label="Função"><option value="closer">Closer</option><option value="sdr">SDR</option></select>' +
          '<button class="btn">Incluir na equipe</button></form>'
        : '<p class="muted small" style="margin:0">Todos os colaboradores ativos já estão na equipe.</p>') + '</div>' +
    '<div class="card"><h2>Closers</h2><p class="sub">A meta é o valor a vender no mês. O vendedor não altera a própria meta.</p>' +
      (closers.length ? closers.map(linha).join('') : '<p class="muted small" style="margin:0">Nenhum closer ainda.</p>') + '</div>' +
    '<div class="card"><h2>SDRs</h2><p class="sub">A meta é uma quantidade de <b>' + (d.config.sdr_metrica === 'realizadas' ? 'reuniões realizadas' : 'reuniões agendadas') + '</b> no mês.</p>' +
      (sdrs.length ? sdrs.map(linha).join('') : '<p class="muted small" style="margin:0">Nenhum SDR ainda.</p>') + '</div>' +
    '<div class="card"><h2>Ajustes da agenda e da TV</h2>' +
      '<div class="grid grid-2" style="margin-top:14px"><div class="field"><label for="gm-dur">Duração de cada reunião</label><select id="gm-dur">' +
        [30, 45, 60, 90].map(function (n) { return '<option value="' + n + '"' + (d.config.duracao_min === n ? ' selected' : '') + '>' + n + ' minutos</option>'; }).join('') + '</select>' +
        '<span class="hint" style="margin-top:6px">É por ela que o sistema sabe se o closer está livre. A agenda vai das 8h às 20h.</span></div>' +
      '<div class="field"><label for="gm-metrica">O que conta para a meta do SDR</label><select id="gm-metrica">' +
        '<option value="agendadas"' + (d.config.sdr_metrica === 'agendadas' ? ' selected' : '') + '>Reuniões agendadas</option>' +
        '<option value="realizadas"' + (d.config.sdr_metrica === 'realizadas' ? ' selected' : '') + '>Reuniões realizadas (lead compareceu)</option></select></div></div>' +
      '<hr class="sep"><h2 style="font-size:16px">Colocar na televisão</h2>' +
      '<p class="sub">Este link abre só o placar, em tela cheia, sem login e sem acesso ao resto do painel. Pode ficar aberto o dia inteiro.</p>' +
      (d.tv_link ? '<div class="gm-link" id="gm-tv-link">' + esc(d.tv_link) + '</div>' : '<div class="alert alert-info" style="margin-bottom:12px">Nenhum link da TV foi criado ainda.</div>') +
      '<div class="row row-wrap" style="margin-top:12px">' + (d.tv_link ? '<button class="btn btn-sm" id="gm-tv-copiar">Copiar link</button><a class="btn btn-sm btn-ghost" href="' + esc(d.tv_link) + '" target="_blank" rel="noopener">Abrir</a>' : '') +
        '<button class="btn btn-sm btn-ghost" id="gm-tv-gerar">' + (d.tv_link ? 'Trocar o link (o antigo para de funcionar)' : 'Gerar link da TV') + '</button></div></div>';

  const salva = async function (corpoReq, recado) {
    try { await apiCm('gm_membro_salvar', { body: corpoReq }); if (recado) toast(recado); gmEquipe(); }
    catch (e) { toast(e.message, true); }
  };
  const fm = document.getElementById('gm-form-membro');
  if (fm) fm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    salva({ collaborator_id: document.getElementById('gm-novo-colab').value, funcao: document.getElementById('gm-novo-funcao').value }, 'Incluído na equipe. Agora defina a meta.');
  });
  corpo.querySelectorAll('[data-gm-meta]').forEach(function (b) {
    b.addEventListener('click', function () {
      const v = document.getElementById('gm-meta-' + b.dataset.gmMeta).value;
      salva(b.dataset.funcao === 'closer' ? { id: b.dataset.gmMeta, meta: v } : { id: b.dataset.gmMeta, meta_qtd: v }, 'Meta salva. O placar já acompanha.');
    });
  });
  corpo.querySelectorAll('[data-gm-ativo]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.para === '0' && !confirm('Tirar esta pessoa da equipe? Ela sai do placar, mas o histórico dela continua guardado.')) return;
      salva({ id: b.dataset.gmAtivo, ativo: b.dataset.para === '1' });
    });
  });
  corpo.querySelectorAll('[data-gm-sem-foto]').forEach(function (b) {
    b.addEventListener('click', function () { salva({ id: b.dataset.gmSemFoto, foto: '' }, 'Foto removida.'); });
  });
  // A foto e reduzida AQUI, antes de subir: um quadrado de 256px pesa
  // uns 20 KB e carrega na hora na TV.
  corpo.querySelectorAll('[data-gm-foto]').forEach(function (inp) {
    inp.addEventListener('change', function () {
      const arq = inp.files && inp.files[0];
      if (!arq) return;
      const leitor = new FileReader();
      leitor.onload = function () {
        const img = new Image();
        img.onload = function () {
          const T = 256, c = document.createElement('canvas'); c.width = T; c.height = T;
          const lado = Math.min(img.width, img.height);
          c.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, T, T);
          salva({ id: inp.dataset.gmFoto, foto: c.toDataURL('image/jpeg', .84) }, 'Foto salva.');
        };
        img.onerror = function () { toast('Não consegui abrir essa imagem. Tente um JPG ou PNG.', true); };
        img.src = leitor.result;
      };
      leitor.readAsDataURL(arq);
    });
  });
  const cfg = async function (corpoReq, recado) {
    try { await apiCm('gm_config', { body: corpoReq }); toast(recado); gmEquipe(); } catch (e) { toast(e.message, true); }
  };
  document.getElementById('gm-dur').addEventListener('change', function (ev) { cfg({ duracao_min: Number(ev.target.value) }, 'Duração salva.'); });
  document.getElementById('gm-metrica').addEventListener('change', function (ev) { cfg({ sdr_metrica: ev.target.value }, 'Salvo. O placar dos SDRs já usa a nova conta.'); });
  document.getElementById('gm-tv-gerar').addEventListener('click', function () {
    if (d.tv_link && !confirm('Trocar o link? A TV que estiver aberta com o link antigo para de atualizar.')) return;
    cfg({ novo_codigo: true }, 'Link da TV criado.');
  });
  const copiar = document.getElementById('gm-tv-copiar');
  if (copiar) copiar.addEventListener('click', function () {
    navigator.clipboard.writeText(d.tv_link).then(function () { toast('Link copiado.'); }, function () { toast('Copie o link manualmente.', true); });
  });
}

/* ============================================================
   COMERCIAL → AGENDA e COMERCIAL → LEADS
   As duas abas leem a mesma agenda do Dash. Nao existe copia.
   ============================================================ */
async function gmBuscaAgenda(painel) {
  painel.innerHTML = '<div class="loading-page">Carregando…</div>';
  try { return await apiCm('gm_dash', { params: GM.mes ? { mes: GM.mes } : {} }); }
  catch (e) {
    painel.innerHTML = '<div class="card"><div class="alert alert-info" style="margin:0">' + esc(e.message) + '</div></div>';
    return null;
  }
}

async function carregaGmAgenda() {
  const painel = document.getElementById('painel-cmagenda');
  const d = await gmBuscaAgenda(painel);
  if (!d) return;
  GM.mes = d.mes;
  const dias = {}; d.reunioes.forEach(function (r) { (dias[r.data] = dias[r.data] || []).push(r); });
  const conta = function (s) { return d.reunioes.filter(function (r) { return r.status === s; }).length; };
  let h = '<div class="gm-cab"><div class="small muted">Reuniões de prospecção — ' + (d.eu.gestor ? 'da equipe inteira' : 'as suas') + '. É a mesma agenda que o sistema consulta para achar o closer livre.</div><span class="gm-espaco"></span>' + gmSelMes('gm-ag-mes') + '</div>' +
    '<div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:16px">' +
    [['Agendadas', conta('agendada')], ['Realizadas', conta('realizada')], ['Não compareceram', conta('nao_compareceu')], ['Canceladas', conta('cancelada')]]
      .map(function (k) { return '<div class="kpi"><div class="kpi-rot">' + k[0] + '</div><div class="kpi-num">' + k[1] + '</div></div>'; }).join('') + '</div>';
  const datas = Object.keys(dias).sort();
  if (!datas.length) h += '<div class="card"><p class="muted" style="margin:0">Nenhuma reunião em ' + esc(d.mes_nome) + '. As reuniões nascem em <b>Gamificação Comercial → Dash</b>, quando o SDR cadastra um lead.</p></div>';
  datas.forEach(function (dia) {
    const nome = new Date(dia + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
    h += '<div class="card"><h2 style="text-transform:capitalize">' + esc(nome) + '</h2><div style="margin-top:12px">' + gmListaReunioes(dias[dia], d.eu) + '</div></div>';
  });
  painel.innerHTML = h;
  gmLigaSelMes('gm-ag-mes', carregaGmAgenda);
  gmLigaReunioes(painel, carregaGmAgenda);
}

async function carregaGmLeads() {
  const painel = document.getElementById('painel-cmleads');
  const d = await gmBuscaAgenda(painel);
  if (!d) return;
  GM.mes = d.mes;
  let h = '<div class="gm-cab"><div class="small muted">Leads de verdade, cadastrados pelos SDRs — ' + (d.eu.gestor ? 'da equipe inteira' : 'os seus') + '. Os leads das Simulações são de treino e não entram aqui.</div><span class="gm-espaco"></span>' + gmSelMes('gm-ld-mes') + '</div>';
  if (!d.reunioes.length) h += '<div class="card"><p class="muted" style="margin:0">Nenhum lead com reunião em ' + esc(d.mes_nome) + '. Para cadastrar, vá em <b>Gamificação Comercial → Dash</b>.</p></div>';
  else {
    h += '<div class="card"><div class="gm-rolagem"><table class="tbl"><thead><tr><th>Lead</th><th>Telefone</th><th>Instagram</th><th>CNPJ</th><th>SDR</th><th>Closer</th><th>Reunião</th><th>Situação</th></tr></thead><tbody>' +
      d.reunioes.map(function (r) {
        const l = r.lead;
        return '<tr><td><b>' + esc(l.nome) + '</b>' + (l.observacao ? '<div class="small muted" style="max-width:320px">' + esc(l.observacao) + '</div>' : '') + '</td>' +
          '<td>' + esc(l.telefone || '—') + '</td><td>' + (l.instagram ? '@' + esc(l.instagram) : '—') + '</td><td>' + esc(l.cnpj || '—') + '</td>' +
          '<td>' + esc(r.sdr || '—') + '</td><td>' + esc(r.closer) + '</td><td style="white-space:nowrap">' + gmDataBr(r.data) + ' ' + esc(r.hora) + '</td>' +
          '<td>' + gmTagStatus(r) + (r.venda ? ' <span class="tag tag-verde">vendeu</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  painel.innerHTML = h;
  gmLigaSelMes('gm-ld-mes', carregaGmLeads);
}
