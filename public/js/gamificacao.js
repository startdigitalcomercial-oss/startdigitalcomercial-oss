/* ============================================================
   GAMIFICACAO — o motor do placar

   Um arquivo so, usado em dois lugares: dentro do painel (aba
   Gamificacao Comercial) e na pagina da TV. Quem chama diz COMO
   buscar os dados; o resto e igual.

     GmPlacar.monta(elemento, {
       buscar(params)  → Promise com o placar do servidor
       fotos()         → Promise com as fotos da equipe
       tv: true/false  → na TV as abas trocam sozinhas
     })

   TRES CUIDADOS QUE MANDAM AQUI
   1. A tela fica aberta o dia inteiro. Entao ela nao pergunta
      sem parar: ela ESCUTA um canal (o mesmo da Meta) e so busca
      quando alguem avisa. A pergunta de seguranca e a cada 25s, e
      o servidor responde "igual" quando nada mudou.
   2. So o cartao que mudou e redesenhado — a pagina nunca pisca.
   3. A comemoracao e so para venda NOVA: as vendas que ja estavam
      la quando a tela abriu (ou reconectou) nunca tocam de novo.
   ============================================================ */
window.GmPlacar = (function () {
  'use strict';

  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var ICO_CLOSER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.6 14.4 9l5.8.6-4.4 3.9 1.3 5.7L12 16.2l-5.1 3 1.3-5.7L3.8 9.6 9.6 9z"/></svg>';
  var ICO_SDR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="5.4" width="16.8" height="14.2" rx="2"/><path d="M3.6 9.8h16.8M8.4 3.4v3.4M15.6 3.4v3.4"/><path d="m9.4 14.4 1.8 1.8 3.6-3.8"/></svg>';

  function limpo(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  // R$ 38.500 — no placar o centavo so atrapalha a leitura de longe
  function reais(centavos) {
    return 'R$ ' + Math.round((Number(centavos) || 0) / 100).toLocaleString('pt-BR');
  }
  function porcento(n) {
    if (n === null || n === undefined) return '—';
    return (Math.round(n * 10) / 10).toLocaleString('pt-BR', { maximumFractionDigits: n >= 100 ? 0 : 1 }) + '%';
  }
  function iniciais(nome) {
    var p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p[0].charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }

  function monta(el, opts) {
    opts = opts || {};
    var estado = {
      aba: opts.aba || 'closers', mes: opts.mes || '', dados: null, selo: '',
      fotos: {}, fotosV: '', conhecidas: null, parado: false, perguntando: false, denovo: false,
      relogio: null, roda: null, cartoes: {}, vivo: false
    };
    var canal = { ws: null, ref: 0, batida: null, religar: null, espera: 2000 };

    el.classList.add('gm');
    el.innerHTML =
      (opts.tv ? '<div class="gm-titulo"><h1>Gamificação Comercial</h1><small id="gm-mes-tv"></small></div>' : '') +
      '<div class="gm-cab">' +
        '<div class="segmented" role="tablist" aria-label="Categoria">' +
          '<button type="button" role="tab" data-gm-aba="closers">' + ICO_CLOSER + 'Closers</button>' +
          '<button type="button" role="tab" data-gm-aba="sdrs">' + ICO_SDR + 'SDRs</button>' +
        '</div>' +
        '<span class="gm-vivo" data-gm-vivo><i></i><span>Ao vivo</span></span>' +
        '<span class="gm-espaco"></span>' +
        (opts.tv ? '' : '<div class="gm-comp"><select data-gm-mes aria-label="Mês"></select><select data-gm-ano aria-label="Ano"></select></div>') +
      '</div>' +
      '<div class="gm-grade" data-gm-grade aria-live="polite"><div class="gm-vazio">Abrindo o placar…</div></div>';

    var grade = el.querySelector('[data-gm-grade]');
    var selMes = el.querySelector('[data-gm-mes]'), selAno = el.querySelector('[data-gm-ano]');

    // a comemoracao mora no <body>, uma vez so, para ficar por cima de tudo
    var confete = document.getElementById('gm-confete'), pop = document.getElementById('gm-pop');
    if (!confete) {
      confete = document.createElement('canvas'); confete.id = 'gm-confete'; confete.className = 'gm-confete'; confete.setAttribute('aria-hidden', 'true');
      pop = document.createElement('div'); pop.id = 'gm-pop'; pop.className = 'gm-pop'; pop.setAttribute('role', 'status'); pop.setAttribute('aria-live', 'polite');
      document.body.appendChild(confete); document.body.appendChild(pop);
    }

    function marcaAba() {
      el.querySelectorAll('[data-gm-aba]').forEach(function (b) {
        var on = b.dataset.gmAba === estado.aba;
        b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    el.querySelectorAll('[data-gm-aba]').forEach(function (b) {
      b.addEventListener('click', function () {
        estado.aba = b.dataset.gmAba; marcaAba(); estado.cartoes = {}; desenha(true);
        if (opts.tv) giraAbas();             // clicou: a troca automatica recomeca a contar
      });
    });
    marcaAba();

    if (selMes) {
      var hoje = new Date();
      MESES.forEach(function (m, i) { selMes.insertAdjacentHTML('beforeend', '<option value="' + String(i + 1).padStart(2, '0') + '">' + m + '</option>'); });
      for (var a = hoje.getFullYear() - 2; a <= hoje.getFullYear() + 1; a++) selAno.insertAdjacentHTML('beforeend', '<option value="' + a + '">' + a + '</option>');
      var trocaMes = function () {
        estado.mes = selAno.value + '-' + selMes.value; estado.selo = ''; estado.conhecidas = null; estado.cartoes = {};
        grade.innerHTML = '<div class="gm-vazio">Carregando…</div>';
        pergunta(true);
      };
      selMes.addEventListener('change', trocaMes); selAno.addEventListener('change', trocaMes);
    }

    /* ---------- desenho ---------- */
    function fotoHtml(m) {
      var f = estado.fotos[m.id];
      return '<span class="gm-foto">' + (f ? '<img src="' + f + '" alt="">' : limpo(iniciais(m.nome || m.primeiro))) + '</span>';
    }
    function cartaoCloser(c) {
      var p = c.pct, superou = p !== null && p >= 100;
      return { classe: superou ? ' superou' : '', html:
        '<div class="gm-topo">' + fotoHtml(c) +
          '<div class="gm-quem"><h3>' + limpo(c.primeiro) + '</h3><span>Closer</span></div>' +
          (p !== null ? '<span class="gm-pct">' + porcento(p) + '</span>' : '') + '</div>' +
        '<div class="gm-valor"><b>' + reais(c.vendido_centavos) + '</b>' +
          (c.meta_centavos ? '<span>/ ' + reais(c.meta_centavos) + '</span>' : '<span>vendido no mês</span>') + '</div>' +
        '<div class="gm-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(p || 0)) + '"><i data-w="' + Math.min(100, p || 0) + '"></i></div>' +
        '<div class="gm-leg">' + (p === null ? 'Meta do mês ainda não definida' : (superou ? 'Meta superada · ' + porcento(p) : porcento(p) + ' da meta')) + '</div>' +
        '<div class="gm-metricas">' +
          '<div><span>Ticket médio</span><b>' + (c.ticket_centavos === null ? '—' : reais(c.ticket_centavos)) + '</b></div>' +
          '<div><span>Reuniões</span><b>' + c.reunioes + '</b></div>' +
          '<div><span>Conversão</span><b>' + porcento(c.conversao) + '</b></div>' +
        '</div>' };
    }
    function cartaoSdr(s, d) {
      var p = s.pct, superou = p !== null && p >= 100;
      return { classe: superou ? ' superou' : '', html:
        '<div class="gm-topo">' + fotoHtml(s) +
          '<div class="gm-quem"><h3>' + limpo(s.primeiro) + '</h3><span>SDR</span></div>' +
          (p !== null ? '<span class="gm-pct">' + porcento(p) + '</span>' : '') + '</div>' +
        '<div class="gm-valor"><b>' + s.valor + '</b>' +
          '<span>' + (s.meta_qtd ? '/ ' + s.meta_qtd + ' ' : '') + limpo(d.sdr_metrica_nome || 'reuniões') + '</span></div>' +
        '<div class="gm-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(p || 0)) + '"><i data-w="' + Math.min(100, p || 0) + '"></i></div>' +
        '<div class="gm-leg">' + (p === null ? 'Meta do mês ainda não definida' : (superou ? 'Meta superada · ' + porcento(p) : porcento(p) + ' da meta')) + '</div>' +
        '<div class="gm-metricas">' +
          '<div><span>Agendadas</span><b>' + s.agendadas + '</b></div>' +
          '<div><span>Realizadas</span><b>' + s.realizadas + '</b></div>' +
          '<div><span>Comparecimento</span><b>' + porcento(s.comparecimento) + '</b></div>' +
        '</div>' };
    }

    // Redesenha SO o que mudou. `tudo` = trocou de aba ou de mes.
    function desenha(tudo) {
      var d = estado.dados;
      if (!d) return;
      var lista = estado.aba === 'sdrs' ? d.sdrs : d.closers;
      if (!lista.length) {
        estado.cartoes = {};
        grade.innerHTML = '<div class="gm-vazio"><b>' + (estado.aba === 'sdrs' ? 'Nenhum SDR na equipe ainda' : 'Nenhum closer na equipe ainda') + '</b>' +
          (opts.tv ? 'Monte a equipe no painel, em Gamificação → Equipe e metas.' : 'O gestor monta a equipe em <b style="display:inline;font-size:inherit">Equipe e metas</b>.') + '</div>';
        return;
      }
      var ids = lista.map(function (m) { return m.id; }).join(',');
      if (tudo || grade.dataset.ids !== ids) { grade.innerHTML = ''; grade.dataset.ids = ids; estado.cartoes = {}; }
      lista.forEach(function (m) {
        var c = estado.aba === 'sdrs' ? cartaoSdr(m, d) : cartaoCloser(m);
        var marca = c.html + c.classe;
        var atual = estado.cartoes[m.id];
        if (atual && atual.marca === marca) return;                 // este nao mudou: nao toca
        var art = atual ? atual.el : document.createElement('article');
        var larguraAntes = atual ? (art.querySelector('.gm-barra i') || {}).style.width : '0%';
        art.className = 'gm-card' + c.classe; art.dataset.id = m.id;
        art.innerHTML = c.html;
        var barra = art.querySelector('.gm-barra i');
        barra.style.width = larguraAntes || '0%';
        if (!atual) grade.appendChild(art);
        // a barra anda do valor antigo para o novo (e nao pula)
        requestAnimationFrame(function () { requestAnimationFrame(function () { barra.style.width = barra.dataset.w + '%'; }); });
        estado.cartoes[m.id] = { el: art, marca: marca };
      });
      encaixa();
    }

    // NA TV, TODO MUNDO CABE NA TELA. Ninguem rola a pagina numa
    // televisao, entao a grade escolhe quantas colunas usar conforme o
    // tamanho da equipe (2, 3, 4, 6, 8 pessoas...) e encolhe — ou cresce
    // um pouco — ate caber inteira na altura que sobra.
    function encaixa() {
      if (!opts.tv) return;
      var n = grade.querySelectorAll('.gm-card').length;
      grade.style.zoom = '';
      if (!n) { grade.style.gridTemplateColumns = ''; return; }
      var linhas = n <= 3 ? 1 : (n <= 8 ? 2 : 3);
      grade.style.gridTemplateColumns = 'repeat(' + Math.ceil(n / linhas) + ', minmax(0, 1fr))';
      var folga = Math.max(18, window.innerWidth * .02);
      var livre = window.innerHeight - grade.getBoundingClientRect().top - folga;
      var z = Math.max(.4, Math.min(1.3, livre / grade.scrollHeight));
      // so o zoom: a largura o navegador ja acerta sozinho (a grade continua
      // ocupando a tela de ponta a ponta, com tudo proporcionalmente menor)
      if (Math.abs(z - 1) > .02) grade.style.zoom = z;
    }
    if (opts.tv) window.addEventListener('resize', encaixa);

    /* ---------- fotos: buscadas uma vez, e de novo so se alguma mudar ---------- */
    function confereFotos(d) {
      var v = d.closers.concat(d.sdrs).map(function (m) { return m.id + ':' + m.foto_v; }).join(',');
      if (v === estado.fotosV || !opts.fotos) return;
      var temAlguma = d.closers.concat(d.sdrs).some(function (m) { return m.foto_v > 0; });
      estado.fotosV = v;
      if (!temAlguma) { estado.fotos = {}; return; }
      opts.fotos().then(function (r) {
        var novo = {};
        ((r && r.fotos) || []).forEach(function (f) { novo[f.id] = f.foto; });
        estado.fotos = novo; estado.cartoes = {}; desenha(true);
      }).catch(function () { estado.fotosV = ''; });
    }

    /* ---------- a comemoracao ---------- */
    function comemora(v) {
      var d = estado.dados;
      var c = (d.closers.filter(function (x) { return x.id === v.closer_id; })[0]) || { primeiro: 'Nova venda', nome: '' };
      pop.innerHTML = '<div class="gm-pop-cartao">' +
        '<div class="gm-pop-titulo">🎉 Nova venda!</div>' + fotoHtml(c) +
        '<div class="gm-pop-nome">' + limpo(c.primeiro) + '</div>' +
        '<div class="gm-pop-valor">+ ' + reais(v.valor_centavos) + '</div>' +
        '<div class="gm-pop-cliente">' + limpo(v.cliente || '') + '</div></div>';
      pop.classList.add('on');
      clearTimeout(pop._some);
      pop._some = setTimeout(function () { pop.classList.remove('on'); }, 5200);
      var cartao = estado.cartoes[v.closer_id];
      if (cartao) { cartao.el.classList.add('pisca'); setTimeout(function () { cartao.el.classList.remove('pisca'); }, 5200); }
      soltaConfete();
    }

    // Confete: uns 4 segundos, e acabou. A conta e pelo relogio (e nao
    // por quadro), entao dura o mesmo tempo numa TV lenta.
    var festa = null;
    function soltaConfete() {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var ctx = confete.getContext('2d');
      var L = confete.width = window.innerWidth, A = confete.height = window.innerHeight;
      var cores = ['#6E7BFF', '#9B7BFF', '#34D399', '#FBBF24', '#FB7185', '#38BDF8'];
      var VIDA = 4200, pecas = [];
      for (var i = 0; i < 130; i++) {
        pecas.push({ x: L / 2 + (Math.random() - .5) * L * .5, y: A * .32, vx: (Math.random() - .5) * L * .9, vy: -(A * .55 + Math.random() * A * .5),
          g: A * 1.5, t: 6 + Math.random() * 8, cor: cores[i % cores.length], giro: Math.random() * 6, vg: (Math.random() - .5) * 10, nasce: Math.random() * 350 });
      }
      var inicio = performance.now();
      if (festa) cancelAnimationFrame(festa);
      (function quadro(agora) {
        var passou = agora - inicio;
        ctx.clearRect(0, 0, L, A);
        if (passou > VIDA) { festa = null; return; }
        pecas.forEach(function (p) {
          var t = (passou - p.nasce) / 1000; if (t < 0) return;
          var x = p.x + p.vx * t, y = p.y + p.vy * t + .5 * p.g * t * t;
          ctx.save(); ctx.globalAlpha = Math.max(0, 1 - passou / VIDA) * .95;
          ctx.translate(x, y); ctx.rotate(p.giro + p.vg * t); ctx.fillStyle = p.cor;
          ctx.fillRect(-p.t / 2, -p.t / 3, p.t, p.t * .62); ctx.restore();
        });
        festa = requestAnimationFrame(quadro);
      })(inicio);
    }

    /* ---------- buscar ---------- */
    function recebe(d) {
      if (!d || d.igual) return;
      var primeira = estado.conhecidas === null;
      estado.dados = d; estado.selo = d.selo || '';
      if (!estado.mes) estado.mes = d.mes;
      if (selMes && d.mes) { selAno.value = d.mes.slice(0, 4); selMes.value = d.mes.slice(5, 7); }
      var tvMes = document.getElementById('gm-mes-tv');
      if (tvMes && d.mes) tvMes.textContent = MESES[Number(d.mes.slice(5, 7)) - 1] + ' / ' + d.mes.slice(0, 4);
      confereFotos(d);
      desenha(false);

      // O QUE COMEMORAR: so venda que NAO estava aqui na ultima vez.
      // Na primeira carga (abrir, F5, reconectar com a tela zerada)
      // tudo o que ja existe entra como "conhecido", sem festa.
      var novas = [];
      var agora = {};
      (d.vendas_recentes || []).forEach(function (v) {
        agora[v.id] = true;
        if (!primeira && !estado.conhecidas[v.id]) novas.push(v);
      });
      if (primeira) estado.conhecidas = agora;
      else Object.keys(agora).forEach(function (k) { estado.conhecidas[k] = true; });
      if (novas.length && d.mes_atual !== false) {
        // duas ao mesmo tempo: uma depois da outra, sem atropelar
        novas.reverse().forEach(function (v, i) { setTimeout(function () { if (!estado.parado) comemora(v); }, i * 5600); });
      }
      if (d.canal) ligaCanal(d.canal);
      if (typeof opts.aoReceber === 'function') opts.aoReceber(d);
    }

    function pergunta(forca) {
      if (estado.parado) return;
      if (estado.perguntando) { estado.denovo = true; return; }
      estado.perguntando = true;
      var p = { selo: forca ? '' : estado.selo };
      if (estado.mes) p.mes = estado.mes;
      opts.buscar(p).then(function (d) {
        marcaVivo(true);
        if (d && d.ok === false) { if (typeof opts.aoErro === 'function') opts.aoErro(d); return; }
        recebe(d);
      }).catch(function () { marcaVivo(false); })
        .then(function () {
          estado.perguntando = false;
          if (estado.denovo) { estado.denovo = false; pergunta(false); }
        });
    }

    function marcaVivo(on) {
      var v = el.querySelector('[data-gm-vivo]');
      if (!v) return;
      v.classList.toggle('on', on);
      v.lastChild.textContent = on ? 'Ao vivo' : 'Sem conexão';
    }

    /* ---------- o canal: a tela escuta em vez de perguntar ---------- */
    function desligaCanal() {
      clearInterval(canal.batida); canal.batida = null;
      clearTimeout(canal.religar); canal.religar = null;
      if (canal.ws) { try { canal.ws.onclose = null; canal.ws.close(); } catch (e) { } canal.ws = null; }
    }
    function religaDepois() {
      clearInterval(canal.batida); canal.batida = null; canal.ws = null;
      if (estado.parado || canal.religar) return;
      canal.religar = setTimeout(function () { canal.religar = null; ligaCanal(canal.info); }, canal.espera);
      canal.espera = Math.min(30000, canal.espera * 2);          // 2s, 4s, 8s... ate 30s
    }
    function ligaCanal(info) {
      if (estado.parado || !info || !info.url || !info.canal || typeof WebSocket === 'undefined') return;
      canal.info = info;
      if (canal.ws || canal.religar) return;
      var ws;
      try { ws = new WebSocket(info.url + '?apikey=' + encodeURIComponent(info.chave || '') + '&vsn=1.0.0'); }
      catch (e) { return religaDepois(); }
      canal.ws = ws;
      var manda = function (o) { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (e) { } };
      ws.onopen = function () {
        canal.espera = 2000;
        manda({ topic: 'realtime:' + info.canal, event: 'phx_join',
          payload: { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } },
          ref: String(++canal.ref), join_ref: '1' });
        canal.semResposta = false;
        canal.batida = setInterval(function () {
          canal.semResposta = true;
          manda({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++canal.ref) });
          setTimeout(function () { if (canal.ws === ws && canal.semResposta) { try { ws.close(); } catch (e) { } } }, 5000);
        }, 15000);
        pergunta(false);       // reconectou: confere o que perdeu (sem festa de venda antiga)
      };
      ws.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.event === 'phx_reply') { canal.semResposta = false; return; }
        if (m.event === 'broadcast') pergunta(false);
      };
      ws.onclose = function () { if (canal.ws === ws) religaDepois(); };
      ws.onerror = function () { try { ws.close(); } catch (e) { } };
    }

    // na TV ninguem clica: as abas se alternam sozinhas
    function giraAbas() {
      clearInterval(estado.roda);
      if (!opts.tv || opts.fixa) return;
      estado.roda = setInterval(function () {
        if (pop.classList.contains('on')) return;            // nao troca no meio da festa
        var d = estado.dados;
        if (!d || !d.sdrs.length || !d.closers.length) return;
        estado.aba = estado.aba === 'closers' ? 'sdrs' : 'closers';
        marcaAba(); desenha(true);
      }, 20000);
    }

    var aoVoltar = function () { if (!document.hidden) pergunta(false); };
    var aoLigar = function () { canal.espera = 2000; ligaCanal(canal.info); pergunta(false); };
    var aoCair = function () { marcaVivo(false); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('online', aoLigar);
    window.addEventListener('offline', aoCair);

    pergunta(true);
    estado.relogio = setInterval(function () { if (!document.hidden) pergunta(false); }, 25000);
    giraAbas();

    return {
      atualiza: function () { pergunta(false); },
      dados: function () { return estado.dados; },
      // desmontar de verdade: nada fica rodando quando a pessoa sai da aba
      para: function () {
        estado.parado = true;
        clearInterval(estado.relogio); clearInterval(estado.roda);
        desligaCanal();
        document.removeEventListener('visibilitychange', aoVoltar);
        window.removeEventListener('online', aoLigar);
        window.removeEventListener('offline', aoCair);
        window.removeEventListener('resize', encaixa);
      }
    };
  }

  return { monta: monta, reais: reais, porcento: porcento, iniciais: iniciais, MESES: MESES };
})();
