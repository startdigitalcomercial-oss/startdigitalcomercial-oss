/* ============================================================
   A ASSINATURA VISUAL — escolher a letra cursiva, desenhar a
   própria assinatura e a rubrica.

   Usada em dois lugares: na página do cliente (/assinar/…) e no
   painel (cada signatário da Start escolhe a sua, uma vez).

   O que sai daqui são duas figuras (assinatura e rubrica). Quem
   confere, guarda e põe no documento é o servidor. A assinatura
   que VALE continua sendo a eletrônica: isto é só o desenho dela.

   As letras cursivas são servidas pelo próprio sistema. Se por
   algum motivo não carregarem, entra a letra cursiva do aparelho.
   ============================================================ */
(function () {
  'use strict';
  var TINTA = '#101840';
  var ESTILOS = [null,
    { nome: 'Clássica', familia: 'AssinaUm', reserva: '"Snell Roundhand","Edwardian Script ITC","Brush Script MT",cursive' },
    { nome: 'Corrida', familia: 'AssinaDois', reserva: '"Segoe Script","Bradley Hand","Brush Script MT",cursive' },
    { nome: 'Leve', familia: 'AssinaTres', reserva: '"Apple Chancery","Lucida Handwriting","Brush Script MT",cursive' }];
  var CSS = '.av{margin-top:4px}.av-abas{display:inline-flex;gap:4px;padding:3px;border-radius:10px;background:var(--fill-1,rgba(127,127,127,.14));margin-bottom:12px}' +
    '.av-abas button{border:0;background:transparent;color:var(--label-2);font:inherit;font-size:13px;font-weight:500;padding:7px 12px;border-radius:8px;cursor:pointer}' +
    '.av-abas button.on{background:var(--accent);color:var(--accent-on,#fff)}' +
    '.av-ops{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr))}@media(max-width:640px){.av-ops{grid-template-columns:minmax(0,1fr)}}' +
    '.av-op{position:relative;display:block;cursor:pointer;margin:0}.av-op input{position:absolute;opacity:0;pointer-events:none}' +
    '.av-papel{display:flex;align-items:center;justify-content:center;height:84px;padding:0 12px;border-radius:12px;background:#fff;border:2px solid transparent;overflow:hidden;box-shadow:0 0 0 1px rgba(127,127,127,.28)}' +
    '.av-op input:checked+.av-papel{border-color:var(--accent);box-shadow:0 0 0 3px rgba(109,147,255,.25)}.av-op input:focus-visible+.av-papel{outline:2px solid var(--accent);outline-offset:2px}' +
    '.av-letra{color:' + TINTA + ';font-size:34px;line-height:1.15;white-space:nowrap}.av-op small{display:block;margin-top:5px;font-size:12px;color:var(--label-2);text-align:center}' +
    '.av-quadro{display:block;width:100%;max-width:600px;aspect-ratio:3/1;border-radius:12px;background:#fff;box-shadow:0 0 0 1px rgba(127,127,127,.28);touch-action:none;cursor:crosshair}' +
    '.av-quadro.rub{max-width:240px;aspect-ratio:3/2}.av-nota{font-size:12.5px;color:var(--label-2);margin:8px 0 0}' +
    '.av-rub{margin-top:16px;padding-top:14px;border-top:1px solid var(--hairline)}.av-rub-topo{font-size:13.5px}.av-rub-topo small{color:var(--label-2)}' +
    '.av-rub-linha{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:10px}.av-rub-papel{display:flex;align-items:center;justify-content:center;width:120px;height:72px;border-radius:12px;background:#fff;box-shadow:0 0 0 1px rgba(127,127,127,.28);overflow:hidden}' +
    '.av-rub-papel span{color:' + TINTA + ';font-size:38px;line-height:1}.av-botoes{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}';
  var carregando = null, conta = 0;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function familia(n) { return '"' + ESTILOS[n].familia + '",' + ESTILOS[n].reserva; }
  // Carrega as três letras (uma vez). Nunca trava a tela: depois de 5 segundos segue com a letra do aparelho.
  function fontes() {
    if (carregando) return carregando;
    var st = document.createElement('style');
    st.textContent = [1, 2, 3].map(function (n) { return '@font-face{font-family:"' + ESTILOS[n].familia + '";src:url("/api/comercial?action=ct_fonte&n=' + n + '") format("woff2");font-display:swap}'; }).join('') + CSS;
    document.head.appendChild(st);
    var espera = document.fonts && document.fonts.load
      ? Promise.all([1, 2, 3].map(function (n) { return document.fonts.load('40px "' + ESTILOS[n].familia + '"', 'Assinatura').catch(function () { return null; }); }))
      : Promise.resolve();
    carregando = Promise.race([espera, new Promise(function (ok) { setTimeout(ok, 5000); })]);
    return carregando;
  }
  function palavras(nome) { return String(nome || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
  // O que vai escrito: o nome inteiro se couber bem; senão, primeiro e último nome.
  function nomeDaAssinatura(nome) { var p = palavras(nome), todo = p.join(' '); return todo.length <= 24 || p.length < 3 ? todo : p[0] + ' ' + p[p.length - 1]; }
  function iniciais(nome) { var p = palavras(nome); return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  // Escreve o texto em letra cursiva numa figura transparente, do maior tamanho que couber.
  function escreve(texto, estilo, w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'), tam = Math.round(h * 0.6);
    x.fillStyle = TINTA; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    do { x.font = tam + 'px ' + familia(estilo); tam -= 3; } while (tam > 14 && x.measureText(texto).width > w * 0.9);
    x.fillText(texto, w / 2, Math.round(h * 0.64));
    return c.toDataURL('image/png');
  }
  // Um quadro para desenhar com o dedo, a caneta ou o mouse.
  function quadro(canvas) {
    var x = canvas.getContext('2d'), riscando = false, ultimo = null, comprimento = 0;
    x.strokeStyle = TINTA; x.fillStyle = TINTA; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = Math.max(3, canvas.width / 190);
    function ponto(ev) { var r = canvas.getBoundingClientRect(); return [(ev.clientX - r.left) * canvas.width / r.width, (ev.clientY - r.top) * canvas.height / r.height]; }
    canvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); riscando = true; ultimo = ponto(ev);
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* aparelho antigo */ }
      x.beginPath(); x.arc(ultimo[0], ultimo[1], x.lineWidth / 2, 0, 6.3); x.fill(); comprimento += 1;
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!riscando) return;
      ev.preventDefault();
      var p = ponto(ev); x.beginPath(); x.moveTo(ultimo[0], ultimo[1]); x.lineTo(p[0], p[1]); x.stroke();
      comprimento += Math.abs(p[0] - ultimo[0]) + Math.abs(p[1] - ultimo[1]); ultimo = p;
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { canvas.addEventListener(n, function () { riscando = false; }); });
    return {
      vazio: function () { return comprimento < canvas.width * 0.25; },          // um pontinho não é assinatura
      limpa: function () { x.clearRect(0, 0, canvas.width, canvas.height); comprimento = 0; },
      figura: function () { return canvas.toDataURL('image/png'); }
    };
  }

  /* monta(alvo, { nome }) → { valor(): Promise<{tipo, estilo, assinatura, rubrica}>, nome(novo) } */
  function monta(alvo, o) {
    o = o || {};
    var id = 'av' + (++conta), nome = String(o.nome || ''), aba = 'cursiva', rubDesenhada = false;
    fontes();
    alvo.innerHTML = '<div class="av">' +
      '<div class="av-abas" role="tablist"><button type="button" class="on" data-av="cursiva" role="tab" aria-selected="true">Assinatura sugerida</button><button type="button" data-av="desenho" role="tab" aria-selected="false">Desenhar a minha</button></div>' +
      '<div data-painel="cursiva"><div class="av-ops">' + [1, 2, 3].map(function (n) {
        return '<label class="av-op"><input type="radio" name="' + id + '" value="' + n + '"' + (n === 1 ? ' checked' : '') + '><span class="av-papel"><span class="av-letra" data-letra style="font-family:' + esc(familia(n)) + '"></span></span><small>' + esc(ESTILOS[n].nome) + '</small></label>';
      }).join('') + '</div><p class="av-nota">Escolha a letra que mais parece com a sua assinatura. Ela aparece no documento junto com o registro eletrônico.</p></div>' +
      '<div data-painel="desenho" hidden><canvas class="av-quadro" width="600" height="200" aria-label="Quadro para desenhar a assinatura"></canvas>' +
        '<div class="av-botoes"><button type="button" class="btn btn-sm btn-ghost" data-limpa="a">Limpar</button></div><p class="av-nota">Assine dentro do quadro branco, com o dedo ou com o mouse.</p></div>' +
      '<div class="av-rub"><div class="av-rub-topo"><b>Rubrica</b> <small>— a assinatura curta, que vai no pé das páginas</small></div>' +
        '<div data-rub="sugerida" class="av-rub-linha"><span class="av-rub-papel"><span data-rubrica></span></span><button type="button" class="btn btn-sm btn-ghost" data-rub-desenhar>Desenhar a rubrica</button></div>' +
        '<div data-rub="desenho" hidden style="margin-top:10px"><canvas class="av-quadro rub" width="240" height="160" aria-label="Quadro para desenhar a rubrica"></canvas>' +
          '<div class="av-botoes"><button type="button" class="btn btn-sm btn-ghost" data-limpa="r">Limpar</button><button type="button" class="btn btn-sm btn-ghost" data-rub-sugerida>Usar a rubrica sugerida</button></div></div></div></div>';
    var q = function (s) { return alvo.querySelector(s); }, todos = function (s) { return Array.prototype.slice.call(alvo.querySelectorAll(s)); };
    var telas = quadro(q('[data-painel="desenho"] canvas')), telaRub = quadro(q('[data-rub="desenho"] canvas'));
    function estilo() { var m = q('input[name="' + id + '"]:checked'); return m ? Number(m.value) : 1; }
    function pinta() {
      var txt = nomeDaAssinatura(nome) || 'Seu nome';
      todos('[data-letra]').forEach(function (el) { el.textContent = txt; el.style.fontSize = txt.length > 20 ? '24px' : (txt.length > 14 ? '29px' : '34px'); });
      var r = q('[data-rubrica]'); r.textContent = iniciais(nome) || 'AB'; r.style.fontFamily = familia(estilo());
    }
    todos('[data-av]').forEach(function (b) {
      b.addEventListener('click', function () {
        aba = b.dataset.av;
        todos('[data-av]').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); });
        todos('[data-painel]').forEach(function (p) { p.hidden = p.dataset.painel !== aba; });
      });
    });
    todos('input[name="' + id + '"]').forEach(function (r) { r.addEventListener('change', pinta); });
    q('[data-limpa="a"]').addEventListener('click', telas.limpa);
    q('[data-limpa="r"]').addEventListener('click', telaRub.limpa);
    function rub(desenhar) { rubDesenhada = desenhar; q('[data-rub="sugerida"]').hidden = desenhar; q('[data-rub="desenho"]').hidden = !desenhar; }
    q('[data-rub-desenhar]').addEventListener('click', function () { rub(true); });
    q('[data-rub-sugerida]').addEventListener('click', function () { telaRub.limpa(); rub(false); });
    pinta();
    return {
      nome: function (novo) { nome = String(novo || ''); pinta(); },
      valor: function () {
        return fontes().then(function () {
          if (aba === 'desenho' && telas.vazio()) throw new Error('Desenhe a sua assinatura no quadro branco — ou use a assinatura sugerida.');
          if (aba === 'cursiva' && palavras(nome).length < 1) throw new Error('Escreva o seu nome para gerar a assinatura.');
          var e = estilo();
          return {
            tipo: aba, estilo: aba === 'cursiva' ? e : 0,
            assinatura: aba === 'cursiva' ? escreve(nomeDaAssinatura(nome), e, 600, 200) : telas.figura(),
            rubrica: rubDesenhada && !telaRub.vazio() ? telaRub.figura() : escreve(iniciais(nome) || 'X', e, 240, 160)
          };
        });
      }
    };
  }

  window.AssinaturaVisual = { monta: monta, fontes: fontes, ESTILOS: ESTILOS };
})();
