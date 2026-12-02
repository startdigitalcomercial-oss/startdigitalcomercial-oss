/* ============================================================
   DESIGN — a escolha de aparencia de cada pessoa

   O painel tem duas "roupas": o design classico (o de sempre) e o
   novo design. As telas, os dados e as contas sao os mesmos — o
   que muda e so o visual, e isso mora no /novo.css.

   Este arquivo faz quatro coisas:
     1. liga e desliga o novo design (poe e tira o atributo
        data-design="novo" do <html> — e so isso que o novo.css
        precisa para valer);
     2. mostra o CONVITE na entrada, para quem nunca escolheu;
     3. monta o cabecalho do novo design (caminho da pagina e o
        menu do perfil, onde mora a opcao de Aparencia);
     4. conduz o TOUR de 4 passos.

   ONDE A ESCOLHA FICA GUARDADA
   No servidor, na linha da propria pessoa (acao aparencia_salvar).
   Por isso ela vale em qualquer computador e nunca afeta outro
   usuario. O navegador guarda so uma copia ("start_design") para
   a tela ja nascer pintada do jeito certo no F5 — essa copia e
   apagada ao sair.

   Quem entra pela senha mestra nao tem cadastro, entao a escolha
   dessa entrada fica no navegador ("start_design_mestra").
   ============================================================ */
(function () {
  'use strict';

  var LS_COPIA = 'start_design';
  var LS_MESTRA = 'start_design_mestra';
  var raiz = document.documentElement;

  // o retrato da aparencia desta pessoa (vem do servidor)
  var AP = { design: 'classico', convite: false, tour_visto: true, pode_trocar: true, guardado: 'conta' };
  var pronto = false;

  function $(id) { return document.getElementById(id); }
  function le(chave) { try { return JSON.parse(localStorage.getItem(chave) || 'null'); } catch (e) { return null; } }
  function grava(chave, v) { try { localStorage.setItem(chave, JSON.stringify(v)); } catch (e) { } }
  function apaga(chave) { try { localStorage.removeItem(chave); } catch (e) { } }
  function limpo(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function icone(d, t) {
    return '<svg class="ico" width="' + (t || 17) + '" height="' + (t || 17) + '" viewBox="0 0 24 24">' + d + '</svg>';
  }
  var I = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    seta: '<path d="m9 6 6 6-6 6"/>',
    baixo: '<path d="m6 9 6 6 6-6"/>',
    pincel: '<path d="M4 20c2.4 0 4-1.4 4-3.6 0-1.4 1.1-2.4 2.4-2.4s2.4 1 2.4 2.4"/><path d="m12.4 13.6 6.9-8.2a1.7 1.7 0 0 0-2.5-2.3l-7.4 7.7"/>',
    brilho: '<path d="M12 3.4 13.9 9l5.7 1.9-5.7 1.9L12 18.5l-1.9-5.7L4.4 10.9 10.1 9z"/>',
    sair: '<path d="M13.8 4.4h4A1.7 1.7 0 0 1 19.5 6.1v11.8a1.7 1.7 0 0 1-1.7 1.7h-4"/><path d="M9.8 8.2 6 12l3.8 3.8M6 12h9.5"/>'
  };

  /* ----------------------------------------------------------
     1. LIGAR E DESLIGAR
     ---------------------------------------------------------- */
  function pinta(design) {
    if (design === 'novo') {
      raiz.setAttribute('data-design', 'novo');
      // o novo design e sempre escuro: o "claro" e do classico
      raiz.removeAttribute('data-tema');
    } else {
      raiz.removeAttribute('data-design');
      raiz.classList.remove('nv-menu-aberto');
      var claro = false;
      try { claro = localStorage.getItem('tema') === 'claro'; } catch (e) { }
      if (claro) raiz.setAttribute('data-tema', 'claro');
    }
    grava(LS_COPIA, { design: design === 'novo' ? 'novo' : 'classico' });
  }

  async function guarda(remendo) {
    if (AP.guardado === 'navegador') {
      var m = le(LS_MESTRA) || {};
      if (remendo.design) m.design = remendo.design;
      if (remendo.tour === true) m.tour = true;
      grava(LS_MESTRA, m);
      return true;
    }
    try {
      var r = await api('aparencia_salvar', { body: remendo });
      if (r && r.aparencia) {
        AP.tour_visto = r.aparencia.tour_visto;
        AP.convite = r.aparencia.convite;
      }
      return true;
    } catch (e) {
      if (e.message !== 'sessao expirada' && typeof toast === 'function') {
        toast('Não consegui guardar a sua escolha. Ela vale só até você sair.', true);
      }
      return false;
    }
  }

  function escolhe(design) {
    if (design !== 'novo' && design !== 'classico') return;
    if (!AP.pode_trocar && design !== 'novo') return;
    var mudou = AP.design !== design;
    AP.design = design;
    AP.convite = false;
    pinta(design);
    atualizaTrilha();
    marcaOpcoes();
    guarda({ design: design });
    if (design === 'novo' && !AP.tour_visto) agendaTour(mudou ? 650 : 350);
    if (design !== 'novo') fechaTour(false);
  }

  /* ----------------------------------------------------------
     3. O CABECALHO DO NOVO DESIGN
     Existe no HTML o tempo todo; o novo.css so o mostra quando
     data-design="novo".
     ---------------------------------------------------------- */
  function montaTopo() {
    if ($('nv-topo')) return;
    var conteudo = document.querySelector('.conteudo');
    if (!conteudo) return;

    var topo = document.createElement('div');
    topo.className = 'nv-topo';
    topo.id = 'nv-topo';
    topo.innerHTML =
      '<button type="button" class="nv-botao-menu" id="nv-botao-menu" aria-label="Abrir o menu" aria-controls="abas" aria-expanded="false">' +
        icone(I.menu, 20) + '</button>' +
      '<nav class="nv-trilha" id="nv-trilha" aria-label="Onde você está"></nav>' +
      '<span class="nv-espaco"></span>' +
      '<div class="nv-perfil-caixa">' +
        '<button type="button" class="nv-perfil" id="nv-perfil" aria-haspopup="menu" aria-expanded="false" aria-controls="nv-menu-perfil">' +
          '<span class="nv-av" id="nv-av"></span>' +
          '<span class="nv-quem"><b id="nv-nome"></b><small id="nv-papel"></small></span>' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + I.baixo + '</svg>' +
        '</button>' +
        '<div class="nv-menu-perfil" id="nv-menu-perfil" role="menu" aria-label="Menu do perfil">' +
          '<div class="nv-menu-cab"><b id="nv-menu-nome"></b><span id="nv-menu-email"></span></div>' +
          '<button type="button" role="menuitem" id="nv-ir-aparencia">' + icone(I.pincel) + '<span>Aparência</span></button>' +
          '<button type="button" role="menuitem" id="nv-ir-tour">' + icone(I.brilho) + '<span>Ver novidades novamente</span></button>' +
          '<hr>' +
          '<button type="button" role="menuitem" class="sair" id="nv-ir-sair">' + icone(I.sair) + '<span>Sair</span></button>' +
        '</div>' +
      '</div>';
    conteudo.insertBefore(topo, conteudo.firstChild);

    var veu = document.createElement('div');
    veu.className = 'nv-veu';
    veu.id = 'nv-veu';
    document.body.appendChild(veu);

    // --- menu do perfil ---
    var botao = $('nv-perfil'), menu = $('nv-menu-perfil');
    function fechaMenu() { menu.classList.remove('on'); botao.setAttribute('aria-expanded', 'false'); }
    botao.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var abre = !menu.classList.contains('on');
      menu.classList.toggle('on', abre);
      botao.setAttribute('aria-expanded', abre ? 'true' : 'false');
    });
    document.addEventListener('click', function (ev) {
      if (!menu.contains(ev.target) && ev.target !== botao) fechaMenu();
    });
    $('nv-ir-aparencia').addEventListener('click', function () { fechaMenu(); abreAparencia(); });
    $('nv-ir-tour').addEventListener('click', function () { fechaMenu(); iniciaTour(); });
    $('nv-ir-sair').addEventListener('click', function () { fechaMenu(); if (typeof sair === 'function') sair(); });

    // --- o menu lateral em tela pequena ---
    var bm = $('nv-botao-menu');
    function menuLateral(abre) {
      raiz.classList.toggle('nv-menu-aberto', abre);
      bm.setAttribute('aria-expanded', abre ? 'true' : 'false');
    }
    bm.addEventListener('click', function () { menuLateral(!raiz.classList.contains('nv-menu-aberto')); });
    veu.addEventListener('click', function () { menuLateral(false); });
    var abas = $('abas');
    if (abas) abas.addEventListener('click', function (ev) {
      if (ev.target.closest('button[data-aba]')) { menuLateral(false); }
      // o admin-core ja trocou o titulo; a trilha acompanha
      setTimeout(atualizaTrilha, 0);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      fechaMenu();
      menuLateral(false);
    });
  }

  function iniciais(nome) {
    var p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return 'SD';
    return (p[0].charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }

  function preenchePerfil() {
    var eu = (typeof EU !== 'undefined' && EU) ? EU : {};
    var nome = eu.nome || 'Painel';
    if ($('nv-av')) $('nv-av').textContent = iniciais(nome);
    if ($('nv-nome')) $('nv-nome').textContent = nome;
    if ($('nv-papel')) $('nv-papel').textContent = eu.papel_nome || '';
    if ($('nv-menu-nome')) $('nv-menu-nome').textContent = nome;
    if ($('nv-menu-email')) $('nv-menu-email').textContent = eu.email || eu.papel_nome || '';
  }

  // "Financeiro > Cobranças": o grupo do menu e a pagina aberta
  function atualizaTrilha() {
    var trilha = $('nv-trilha');
    if (!trilha) return;
    var ativa = document.querySelector('#abas button[data-aba].on');
    var titulo = ($('titulo-pagina') || {}).textContent || '';
    var grupo = '';
    if (ativa) {
      var cab = ativa.closest('.nav-grupo');
      cab = cab && cab.querySelector('.nav-cab');
      if (cab) grupo = (cab.firstChild && cab.firstChild.nodeType === 3 ? cab.firstChild.textContent : cab.textContent).trim();
    }
    var pagina = ativa ? (ativa.querySelector('span') || ativa).textContent.trim() : titulo;
    // "Colaboradores > Colaboradores" nao ajuda ninguem: grupo e pagina
    // com o mesmo nome viram um nome so
    if (grupo.toLowerCase() === String(pagina).toLowerCase()) grupo = '';
    trilha.innerHTML = (grupo ? '<span>' + limpo(grupo) + '</span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + I.seta + '</svg>' : '') +
      '<b>' + limpo(pagina || titulo) + '</b>';
  }

  /* ----------------------------------------------------------
     as janelinhas (convite e Aparencia) usam a mesma moldura
     ---------------------------------------------------------- */
  var janela = null;
  function fechaJanela() {
    if (!janela) return;
    var j = janela; janela = null;
    document.removeEventListener('keydown', j._tecla, true);
    j.classList.remove('on');
    setTimeout(function () { if (j.parentNode) j.parentNode.removeChild(j); }, 220);
    if (j._voltaFoco && j._voltaFoco.focus) { try { j._voltaFoco.focus(); } catch (e) { } }
  }
  function abreJanela(html, classe, aoEsc) {
    fechaJanela();
    var f = document.createElement('div');
    f.className = 'ap-fundo';
    f.innerHTML = '<div class="ap-cartao ' + (classe || '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    f._voltaFoco = document.activeElement;
    f._tecla = function (ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); (aoEsc || fechaJanela)(); return; }
      if (ev.key !== 'Tab') return;
      // o foco fica preso dentro da janela enquanto ela estiver aberta
      var itens = f.querySelectorAll('button:not(:disabled), [href], input, select, textarea');
      if (!itens.length) return;
      var pri = itens[0], ult = itens[itens.length - 1];
      if (ev.shiftKey && document.activeElement === pri) { ev.preventDefault(); ult.focus(); }
      else if (!ev.shiftKey && document.activeElement === ult) { ev.preventDefault(); pri.focus(); }
    };
    document.addEventListener('keydown', f._tecla, true);
    document.body.appendChild(f);
    janela = f;
    void f.offsetWidth;
    f.classList.add('on');
    return f;
  }

  function mini(qual) {
    return '<span class="ap-mini ap-mini-' + qual + '" aria-hidden="true">' +
      '<i class="lado"></i><i class="it1"></i><i class="it2"></i><i class="it3"></i><i class="it4"></i>' +
      (qual === 'novo' ? '<i class="topo"></i><i class="eu"></i>' : '') +
      '<i class="k1"></i><i class="k2"></i><i class="k3"></i><i class="tab"></i></span>';
  }

  /* ----------------------------------------------------------
     2. O CONVITE
     Aparece uma vez, para quem nunca escolheu. Qualquer resposta
     fica guardada — inclusive "continuar como esta" — entao ele
     nao volta a cada F5.
     ---------------------------------------------------------- */
  function convite() {
    if (!AP.convite || janela || tour) return;
    var f = abreJanela(
      mini('novo') +
      '<span class="ap-selo"><i></i>Novidade</span>' +
      '<h2 id="ap-convite-titulo">Conheça a nova experiência Start</h2>' +
      '<p>Atualizamos a interface para deixar seu dia a dia mais rápido, organizado e agradável.</p>' +
      '<div class="ap-acoes">' +
        '<button type="button" class="btn" id="ap-experimentar">Experimentar novo design</button>' +
        '<button type="button" class="btn btn-ghost" id="ap-continuar">Continuar como está</button>' +
      '</div>' +
      '<p class="ap-nota">Nada muda nos seus dados. Você pode trocar quando quiser em <b>Aparência</b>.</p>',
      'ap-convite',
      function () { fechaJanela(); escolhe('classico'); });
    f.firstChild.setAttribute('aria-labelledby', 'ap-convite-titulo');
    $('ap-experimentar').addEventListener('click', function () { fechaJanela(); escolhe('novo'); });
    $('ap-continuar').addEventListener('click', function () { fechaJanela(); escolhe('classico'); });
    $('ap-experimentar').focus();
  }

  /* ----------------------------------------------------------
     A JANELA DE APARENCIA — trocar depois, quando quiser
     ---------------------------------------------------------- */
  function marcaOpcoes() {
    if (!janela) return;
    janela.querySelectorAll('.ap-opcao').forEach(function (b) {
      b.setAttribute('aria-checked', b.dataset.design === AP.design ? 'true' : 'false');
    });
    var t = $('ap-rever-tour');
    if (t) {
      t.disabled = AP.design !== 'novo';
      var d = $('ap-rever-dica');
      if (d) d.textContent = AP.design === 'novo'
        ? 'Um passeio de 4 passos pelo que mudou.'
        : 'O tour faz parte do novo design. Escolha-o acima para ver.';
    }
  }

  function abreAparencia() {
    if (tour) fechaTour(false);
    function opcao(design, nome, texto) {
      return '<button type="button" class="ap-opcao" role="radio" data-design="' + design + '" aria-checked="false"' +
        (!AP.pode_trocar && design !== 'novo' ? ' disabled' : '') + '>' +
        mini(design) +
        '<span class="ap-opcao-nome"><i class="bola"></i>' + nome + '</span>' +
        '<small>' + texto + '</small></button>';
    }
    abreJanela(
      '<div class="ap-cab"><div><h2 id="ap-titulo">Aparência</h2>' +
        '<p>Escolha como o painel aparece para você. Os dados e as funções são os mesmos nos dois.</p></div>' +
        '<button type="button" class="ap-x" id="ap-fechar" aria-label="Fechar">✕</button></div>' +
      '<div class="ap-opcoes" role="radiogroup" aria-labelledby="ap-titulo">' +
        opcao('novo', 'Novo design', 'Navegação e leitura renovadas.') +
        opcao('classico', 'Design clássico', 'O visual de sempre.') +
      '</div>' +
      (!AP.pode_trocar ? '<p class="ap-nota">O novo design está definido para todos pelo administrador.</p>' : '') +
      '<div class="ap-linha"><div><b>Ver novidades novamente</b><span id="ap-rever-dica"></span></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="ap-rever-tour">Rever tour</button></div>',
      'ap-aparencia', fecha);
    // fechar (pelo X, pelo Esc ou clicando fora) e sempre o mesmo gesto:
    // se a pessoa escolheu o novo aqui e ainda nao viu o tour, e agora
    function fecha() {
      fechaJanela();
      if (AP.design === 'novo' && !AP.tour_visto) agendaTour(350);
    }
    janela.firstChild.setAttribute('aria-labelledby', 'ap-titulo');
    janela.addEventListener('click', function (ev) {
      if (ev.target === janela) { fecha(); return; }
      var op = ev.target.closest('.ap-opcao');
      if (op && !op.disabled) escolheSemTour(op.dataset.design);
    });
    $('ap-fechar').addEventListener('click', fecha);
    $('ap-rever-tour').addEventListener('click', function () { fechaJanela(); iniciaTour(); });
    marcaOpcoes();
    $('ap-fechar').focus();
  }

  // dentro da janela de Aparencia a troca acontece na hora, mas o
  // tour espera a janela fechar (senao um nasce em cima do outro)
  function escolheSemTour(design) {
    if (!AP.pode_trocar && design !== 'novo') return;
    AP.design = design;
    AP.convite = false;
    pinta(design);
    atualizaTrilha();
    marcaOpcoes();
    guarda({ design: design });
  }

  /* ----------------------------------------------------------
     4. O TOUR — quatro passos, e da para pular em qualquer um
     ---------------------------------------------------------- */
  var PASSOS = [
    { titulo: 'Navegação mais simples',
      texto: 'Organizamos os menus para você encontrar as principais áreas do sistema com mais rapidez.',
      alvo: function () {
        // em tela pequena o menu fica guardado: o holofote vai no botao que o abre
        var lado = document.querySelector('.sidebar');
        if (lado && window.innerWidth >= 1024) return lado;
        return $('nv-botao-menu');
      } },
    { titulo: 'Informações mais claras',
      texto: 'Indicadores, números e informações importantes agora possuem uma hierarquia visual melhor para facilitar a leitura.',
      alvo: function () {
        return visivelNaPagina(['.kpis', '.op-kpis', '.fd2-grade', '.fd-grade', '.kpi', '.stat', '.card']);
      } },
    { titulo: 'Encontre tudo mais rápido',
      texto: 'Buscas e filtros foram reorganizados para facilitar a localização de clientes, informações e registros.',
      alvo: function () {
        return visivelNaPagina(['.busca', '.op-filtros', '.fin-filtros', '.fd2-filtro', '.ag-barra', '.segmented', '.sub-abas', 'select']);
      } },
    { titulo: 'Mais rápido e agradável de usar',
      texto: 'Melhoramos espaçamentos, interações e organização para tornar o trabalho diário mais fluido.',
      extra: 'Para voltar ao design clássico ou rever este tour, use o menu do seu perfil.',
      alvo: function () { return $('nv-perfil'); } }
  ];

  // o primeiro pedaco da lista que existe E esta a vista na pagina aberta
  function visivelNaPagina(seletores) {
    var secao = null;
    document.querySelectorAll('section[data-painel]').forEach(function (s) {
      if (!secao && s.style.display !== 'none' && s.offsetParent !== null) secao = s;
    });
    if (!secao) return null;
    for (var i = 0; i < seletores.length; i++) {
      var lista = secao.querySelectorAll(seletores[i]);
      for (var j = 0; j < lista.length; j++) {
        var r = lista[j].getBoundingClientRect();
        if (r.width > 40 && r.height > 20 && r.top < window.innerHeight - 80 && r.bottom > 70) return lista[j];
      }
    }
    return null;
  }

  var tour = null;        // { passo, furo, cartao, trava }
  var relogioTour = null;

  function agendaTour(ms) {
    clearTimeout(relogioTour);
    relogioTour = setTimeout(function () {
      // so comeca com a tela livre e ainda no novo design
      if (janela) { agendaTour(600); return; }
      if (AP.design === 'novo' && !AP.tour_visto) iniciaTour();
    }, ms || 900);
  }

  function iniciaTour() {
    if (AP.design !== 'novo' || tour) return;
    fechaJanela();
    raiz.classList.remove('nv-menu-aberto');
    var trava = document.createElement('div'); trava.className = 'ap-tour-trava';
    var furo = document.createElement('div'); furo.className = 'ap-tour-furo sem-alvo';
    var cartao = document.createElement('div'); cartao.className = 'ap-tour-cartao'; cartao.id = 'ap-tour';
    cartao.setAttribute('role', 'dialog'); cartao.setAttribute('aria-modal', 'true');
    cartao.setAttribute('aria-labelledby', 'ap-tour-titulo');
    document.body.appendChild(trava); document.body.appendChild(furo); document.body.appendChild(cartao);
    tour = { passo: 0, furo: furo, cartao: cartao, trava: trava };
    tour.tecla = function (ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); fechaTour(true); }
      else if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); proximoPasso(); }
    };
    tour.reposiciona = function () { if (tour) posiciona(); };
    document.addEventListener('keydown', tour.tecla, true);
    window.addEventListener('resize', tour.reposiciona);
    window.addEventListener('scroll', tour.reposiciona, true);
    mostraPasso();
    setTimeout(function () { if (tour) cartao.classList.add('on'); }, 30);
  }

  function mostraPasso() {
    var p = PASSOS[tour.passo], ultimo = tour.passo === PASSOS.length - 1;
    var bolinhas = PASSOS.map(function (_, i) { return '<i' + (i === tour.passo ? ' class="on"' : '') + '></i>'; }).join('');
    tour.cartao.innerHTML =
      '<div class="ap-tour-passo">Passo ' + (tour.passo + 1) + ' de ' + PASSOS.length + '</div>' +
      '<h3 id="ap-tour-titulo">' + p.titulo + '</h3>' +
      '<p>' + p.texto + '</p>' +
      (p.extra ? '<p class="ap-tour-extra">' + p.extra + '</p>' : '') +
      '<div class="ap-tour-pe">' +
        '<span class="ap-tour-bolinhas" aria-hidden="true">' + bolinhas + '</span>' +
        (ultimo ? '' : '<button type="button" class="ap-tour-pular" id="ap-tour-pular">Pular tour</button>') +
        '<button type="button" class="btn btn-sm" id="ap-tour-proximo">' + (ultimo ? 'Começar a usar' : 'Próximo') + '</button>' +
      '</div>';
    $('ap-tour-proximo').addEventListener('click', proximoPasso);
    if ($('ap-tour-pular')) $('ap-tour-pular').addEventListener('click', function () { fechaTour(true); });
    tour.alvo = null;
    try { tour.alvo = p.alvo(); } catch (e) { tour.alvo = null; }
    posiciona();
    try { $('ap-tour-proximo').focus({ preventScroll: true }); } catch (e) { }
  }

  function proximoPasso() {
    if (!tour) return;
    if (tour.passo >= PASSOS.length - 1) { fechaTour(true); return; }
    tour.passo++;
    mostraPasso();
  }

  // poe o holofote no alvo e o cartao do lado onde couber
  function posiciona() {
    var c = tour.cartao, f = tour.furo, a = tour.alvo;
    var L = window.innerWidth, A = window.innerHeight, folga = 12;
    var cw = c.offsetWidth, ch = c.offsetHeight;
    if (!a || !a.getBoundingClientRect) {
      f.classList.add('sem-alvo');
      f.style.top = (A / 2) + 'px'; f.style.left = (L / 2) + 'px';
      c.style.left = Math.max(folga, (L - cw) / 2) + 'px';
      c.style.top = Math.max(folga, (A - ch) / 2) + 'px';
      return;
    }
    var r = a.getBoundingClientRect(), m = 6;
    var topo = Math.max(4, r.top - m), esq = Math.max(4, r.left - m);
    var larg = Math.min(L - esq - 4, r.width + m * 2), alt = Math.min(A - topo - 4, r.height + m * 2);
    f.classList.remove('sem-alvo');
    f.style.top = topo + 'px'; f.style.left = esq + 'px';
    f.style.width = larg + 'px'; f.style.height = alt + 'px';

    var x, y;
    if (esq + larg + folga + cw <= L - folga) {              // cabe a direita
      x = esq + larg + folga; y = Math.min(Math.max(folga, topo), A - ch - folga);
    } else if (topo + alt + folga + ch <= A - folga) {        // cabe embaixo
      y = topo + alt + folga; x = Math.min(Math.max(folga, esq + larg - cw), L - cw - folga);
    } else if (topo - folga - ch >= folga) {                  // cabe em cima
      y = topo - folga - ch; x = Math.min(Math.max(folga, esq), L - cw - folga);
    } else if (esq - folga - cw >= folga) {                   // cabe a esquerda
      x = esq - folga - cw; y = Math.min(Math.max(folga, topo), A - ch - folga);
    } else {                                                  // nao cabe: por cima, no pe
      x = Math.max(folga, (L - cw) / 2); y = A - ch - folga;
    }
    c.style.left = Math.round(x) + 'px'; c.style.top = Math.round(y) + 'px';
  }

  function fechaTour(marcaVisto) {
    clearTimeout(relogioTour);
    if (!tour) return;
    var t = tour; tour = null;
    document.removeEventListener('keydown', t.tecla, true);
    window.removeEventListener('resize', t.reposiciona);
    window.removeEventListener('scroll', t.reposiciona, true);
    [t.furo, t.cartao, t.trava].forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    // terminou ou pulou: fica anotado, e ele nao volta sozinho
    if (marcaVisto && !AP.tour_visto) { AP.tour_visto = true; guarda({ tour: true }); }
  }

  /* ----------------------------------------------------------
     ligacoes com o resto do painel
     ---------------------------------------------------------- */

  // logo depois do login: a tela ja nasce com o design certo
  window.designAoEntrar = function (aparencia) {
    var design = aparencia && aparencia.design;
    if (!design) {
      var m = le(LS_MESTRA) || {};
      design = m.design === 'novo' ? 'novo' : 'classico';
    }
    pinta(design);
  };

  // chamado pelo admin-inicio assim que o servidor diz quem entrou
  window.designInicia = function (resposta) {
    montaTopo();
    preenchePerfil();
    atualizaTrilha();
    if (!resposta || !resposta.aparencia) return;
    var a = resposta.aparencia;
    AP = {
      design: a.design === 'novo' ? 'novo' : 'classico',
      convite: a.convite === true,
      tour_visto: a.tour_visto === true,
      pode_trocar: a.pode_trocar !== false,
      guardado: a.guardado === 'navegador' ? 'navegador' : 'conta'
    };
    if (AP.guardado === 'navegador') {
      var m = le(LS_MESTRA) || {};
      if (AP.pode_trocar && (m.design === 'novo' || m.design === 'classico')) { AP.design = m.design; AP.convite = false; }
      AP.tour_visto = m.tour === true;
    }
    pinta(AP.design);
    pronto = true;
    if (AP.convite) setTimeout(convite, 700);
    else if (AP.design === 'novo' && !AP.tour_visto) agendaTour(1100);
  };

  // ao sair: a copia do navegador some, para o proximo que entrar
  // neste computador nao herdar o design de quem saiu
  window.designEsquece = function () { apaga(LS_COPIA); };

  window.abreAparencia = function () { if (pronto) abreAparencia(); };

  var ba = $('btn-aparencia');
  if (ba) ba.addEventListener('click', function () { if (pronto) abreAparencia(); });
})();
