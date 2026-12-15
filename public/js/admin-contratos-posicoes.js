/* ============================================================
   CONTRATOS — POSICIONAR ASSINATURAS

   A closer vê o contrato página por página (o mesmo desenho do
   PDF) e, ao lado, quem assina. Escolhe a pessoa, escolhe
   "Assinatura" ou "Rubrica" e clica no lugar do documento.
   Dá para arrastar, mudar o tamanho e apagar cada campo.

   As cores só servem para saber de quem é cada campo: NÃO vão
   para o PDF. As medidas são guardadas em fração da folha (0 a 1),
   por isso valem em qualquer tela e no PDF final.

   ctPosicionar(previa, campos) → promessa: a lista de campos, ou
   null se a pessoa cancelar.
   ============================================================ */
(function () {
  const CORES = ['#6D93FF', '#34D399', '#FBBF24', '#FB7185', '#BD71DF', '#38BDF8', '#F97316', '#A3E635'];
  const TAM = { assinatura: [0.3, 0.06], rubrica: [0.1, 0.038] };
  const estilo = document.createElement('style');
  estilo.textContent =
    '.cp-fundo{position:fixed;inset:0;z-index:130;background:var(--canvas);display:flex;flex-direction:column}' +
    '.cp-topo{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 18px;border-bottom:1px solid var(--hairline)}.cp-topo h2{font-size:17px;margin:0}' +
    '.cp-topo .row{gap:8px;flex-wrap:wrap}.cp-corpo{flex:1;min-height:0;display:flex}' +
    '.cp-lado{width:300px;flex:none;border-left:1px solid var(--hairline);padding:16px;overflow-y:auto}.cp-lado h3{font-size:14px;margin:0 0 4px}' +
    '.cp-folhas{flex:1;min-width:0;overflow:auto;padding:18px;background:var(--fill-1)}' +
    '.cp-pg{position:relative;margin:0 auto 6px;background:#fff;color:#16181d;box-shadow:0 2px 14px rgba(0,0,0,.35);overflow:hidden;cursor:default;touch-action:pan-y}.cp-pg.mira{cursor:copy}' +
    '.cp-pg span{position:absolute;white-space:pre;line-height:1;font-family:Helvetica,Arial,sans-serif;pointer-events:none}.cp-pg hr{position:absolute;left:9.4%;right:9.4%;height:0;border:0;border-top:1px solid #c8c8c8;margin:0;pointer-events:none}' +
    '.cp-pe{position:absolute;left:0;right:0;bottom:0;height:8.2%;background:repeating-linear-gradient(135deg,#f3f4f7,#f3f4f7 8px,#eceef3 8px,#eceef3 16px);display:flex;align-items:center;justify-content:center;font:11px Helvetica,Arial,sans-serif;color:#8a90a0;pointer-events:none}' +
    '.cp-num{margin:0 auto 18px;text-align:center;font-size:12px;color:var(--label-3)}' +
    '.cp-campo{position:absolute;border:2px solid var(--cp-cor);background:color-mix(in srgb,var(--cp-cor) 22%,transparent);border-radius:6px;cursor:move;touch-action:none;display:flex;align-items:center;justify-content:center;font:600 11px Helvetica,Arial,sans-serif;color:#16181d;text-align:center;overflow:hidden;user-select:none}' +
    '.cp-campo b{pointer-events:none;padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cp-campo .x{position:absolute;top:-1px;right:-1px;width:18px;height:18px;border:0;border-radius:0 4px 0 6px;background:var(--cp-cor);color:#111;font:700 12px/18px Helvetica,Arial,sans-serif;padding:0;cursor:pointer}' +
    '.cp-campo .alca{position:absolute;right:-1px;bottom:-1px;width:14px;height:14px;background:var(--cp-cor);border-radius:6px 0 4px 0;cursor:nwse-resize;touch-action:none}' +
    '.cp-quem{border:1px solid var(--hairline);border-radius:12px;padding:10px 12px;margin-top:10px}.cp-quem.on{border-color:var(--cp-cor);box-shadow:0 0 0 2px color-mix(in srgb,var(--cp-cor) 35%,transparent)}' +
    '.cp-quem .n{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600}.cp-quem .n i{flex:none;width:12px;height:12px;border-radius:3px;background:var(--cp-cor)}.cp-quem small{display:block;color:var(--label-2);font-size:12px;margin:2px 0 8px 20px}' +
    '.cp-quem .row{gap:6px;flex-wrap:wrap}.cp-quem button.on{background:var(--cp-cor);color:#111;border-color:transparent}.cp-dica{font-size:12.5px;color:var(--label-2);margin:0 0 6px}.cp-aviso{background:var(--orange-tint);border-radius:10px;padding:9px 12px;font-size:12.5px;margin-top:12px}' +
    '@media(max-width:820px){.cp-corpo{flex-direction:column-reverse}.cp-lado{width:auto;border-left:0;border-bottom:1px solid var(--hairline);max-height:38vh}.cp-folhas{padding:10px}}';
  document.head.appendChild(estilo);

  function limite(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function arred(v) { return Math.round(v * 10000) / 10000; }

  window.ctPosicionar = function (previa, iniciais) {
    return new Promise(function (resolve) {
      const d = previa.desenho, quem = previa.signatarios || [], corDe = {};
      quem.forEach(function (s, i) { corDe[s.quem] = CORES[i % CORES.length]; });
      let campos = (iniciais || []).filter(function (c) { return corDe[c.quem] && c.pagina < d.paginas.length; }).map(function (c) { return Object.assign({}, c); });
      let mira = null;                                             // { quem, tipo }: o próximo clique no documento coloca este campo
      const fundo = document.createElement('div');
      fundo.className = 'cp-fundo'; fundo.id = 'ct-posicoes'; fundo.setAttribute('role', 'dialog'); fundo.setAttribute('aria-modal', 'true'); fundo.setAttribute('aria-label', 'Posicionar assinaturas');
      fundo.innerHTML = '<div class="cp-topo"><h2>Posicionar assinaturas</h2><div class="row">' +
          (previa.campos_padrao && previa.campos_padrao.length ? '<button type="button" class="btn btn-sm btn-ghost" id="cp-padrao">Usar as posições do modelo</button>' : '') +
          '<button type="button" class="btn btn-sm btn-ghost" id="cp-limpar">Limpar tudo</button>' +
          (previa.pode_padrao ? '<button type="button" class="btn btn-sm btn-ghost" id="cp-salvar-modelo">Salvar como padrão do modelo</button>' : '') +
          '<button type="button" class="btn btn-sm btn-ghost" id="cp-cancelar">Cancelar</button><button type="button" class="btn btn-sm" id="cp-ok">Concluir</button></div></div>' +
        '<div class="cp-corpo"><div class="cp-folhas" id="cp-folhas"></div><div class="cp-lado"><h3>Signatários</h3>' +
          '<p class="cp-dica" id="cp-dica">Escolha a pessoa, clique em <b>Assinatura</b> ou <b>Rubrica</b> e depois clique no lugar do documento.</p>' +
          quem.map(function (s) {
            return '<div class="cp-quem" data-quem="' + esc(s.quem) + '" style="--cp-cor:' + corDe[s.quem] + '"><div class="n"><i></i>' + esc(s.nome) + '</div><small>' + esc(s.papel || '') + ' · <span data-conta></span></small>' +
              '<div class="row"><button type="button" class="btn btn-sm btn-ghost" data-poe="assinatura">+ Assinatura</button><button type="button" class="btn btn-sm btn-ghost" data-poe="rubrica">+ Rubrica</button></div></div>';
          }).join('') +
          '<div class="cp-aviso">As cores são só para saber de quem é cada campo: elas <b>não aparecem</b> no PDF. Quem ficar sem campo de assinatura aparece num quadro ao final do contrato.</div>' +
          (previa.campos_padrao_fora ? '<div class="cp-aviso">As posições guardadas no modelo eram para um documento com outro número de páginas (bônus ou cláusulas mudaram o tamanho). Posicione de novo neste contrato.</div>' : '') +
        '</div></div>';
      document.body.appendChild(fundo);
      const folhas = fundo.querySelector('#cp-folhas');
      const larg = Math.min(760, Math.max(280, folhas.clientWidth - 36)), esc_ = larg / d.largura, alt = d.altura * esc_;
      // as páginas: o mesmo texto, nas mesmas linhas do PDF
      d.paginas.forEach(function (itens, i) {
        const pg = document.createElement('div');
        pg.className = 'cp-pg'; pg.dataset.pg = i; pg.style.width = larg + 'px'; pg.style.height = alt + 'px';
        pg.innerHTML = itens.map(function (it) {
          if (it.linha !== undefined) return '<hr style="bottom:' + (it.linha * esc_) + 'px">';
          const base = 'left:' + (it.x * esc_) + 'px;bottom:' + ((it.y - it.tam * 0.22) * esc_) + 'px;font-size:' + (it.tam * esc_) + 'px';
          if (it.runs) return '<span style="' + base + '">' + it.runs.map(function (r) { return r.negrito ? '<b>' + esc(r.txt) + '</b>' : esc(r.txt); }).join('') + '</span>';
          return '<span style="' + base + (it.negrito ? ';font-weight:700' : '') + '">' + esc(it.txt) + '</span>';
        }).join('') + '<div class="cp-pe">rodapé do contrato (logo, hash e link de validação)</div>';
        folhas.appendChild(pg);
        const n = document.createElement('div'); n.className = 'cp-num'; n.textContent = 'página ' + (i + 1) + ' de ' + d.paginas.length; folhas.appendChild(n);
        pg.addEventListener('click', function (ev) {
          if (!mira || ev.target.closest('.cp-campo')) return;
          const r = pg.getBoundingClientRect(), t = TAM[mira.tipo];
          campos.push({ quem: mira.quem, tipo: mira.tipo, pagina: i, x: arred(limite((ev.clientX - r.left) / r.width - t[0] / 2, 0, 1 - t[0])), y: arred(limite((ev.clientY - r.top) / r.height - t[1] / 2, 0, 1 - t[1])), w: t[0], h: t[1] });
          if (mira.tipo === 'assinatura') arma(null);              // assinatura: uma por clique; rubrica: segue armada para pôr em várias páginas
          pinta();
        });
      });
      const nomeDe = function (q) { const s = quem.filter(function (x) { return x.quem === q; })[0]; return s ? s.nome : ''; };
      function arma(m) {
        mira = m;
        Array.prototype.forEach.call(fundo.querySelectorAll('.cp-quem'), function (cx) {
          cx.classList.toggle('on', !!m && cx.dataset.quem === m.quem);
          Array.prototype.forEach.call(cx.querySelectorAll('[data-poe]'), function (b) { b.classList.toggle('on', !!m && cx.dataset.quem === m.quem && b.dataset.poe === m.tipo); });
        });
        Array.prototype.forEach.call(fundo.querySelectorAll('.cp-pg'), function (pg) { pg.classList.toggle('mira', !!m); });
        fundo.querySelector('#cp-dica').innerHTML = m ? 'Agora clique no documento, no lugar da <b>' + (m.tipo === 'rubrica' ? 'rubrica' : 'assinatura') + '</b> de <b>' + esc(nomeDe(m.quem)) + '</b>.' + (m.tipo === 'rubrica' ? ' Pode clicar em várias páginas.' : '')
          : 'Escolha a pessoa, clique em <b>Assinatura</b> ou <b>Rubrica</b> e depois clique no lugar do documento.';
      }
      function pinta() {
        Array.prototype.forEach.call(fundo.querySelectorAll('.cp-campo'), function (e) { e.remove(); });
        campos.forEach(function (c, k) {
          const pg = fundo.querySelector('.cp-pg[data-pg="' + c.pagina + '"]');
          if (!pg) return;
          const el = document.createElement('div');
          el.className = 'cp-campo'; el.dataset.k = k; el.style.setProperty('--cp-cor', corDe[c.quem]);
          el.style.left = (c.x * 100) + '%'; el.style.top = (c.y * 100) + '%'; el.style.width = (c.w * 100) + '%'; el.style.height = (c.h * 100) + '%';
          el.title = (c.tipo === 'rubrica' ? 'Rubrica' : 'Assinatura') + ' de ' + nomeDe(c.quem);
          el.innerHTML = '<b>' + (c.tipo === 'rubrica' ? 'Rubrica' : 'Assinatura · ' + esc(nomeDe(c.quem).split(' ')[0])) + '</b><button type="button" class="x" aria-label="Apagar este campo">×</button><i class="alca" aria-hidden="true"></i>';
          pg.appendChild(el);
          el.querySelector('.x').addEventListener('click', function (ev) { ev.stopPropagation(); campos.splice(k, 1); pinta(); });
          // arrastar (o campo todo) e mudar o tamanho (a alça do canto)
          const pega = function (ev, redimensiona) {
            ev.preventDefault(); ev.stopPropagation();
            const r = pg.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY, ini = { x: c.x, y: c.y, w: c.w, h: c.h };
            const move = function (e2) {
              const dx = (e2.clientX - x0) / r.width, dy = (e2.clientY - y0) / r.height;
              if (redimensiona) { c.w = arred(limite(ini.w + dx, 0.04, 1 - c.x)); c.h = arred(limite(ini.h + dy, 0.018, 1 - c.y)); }
              else { c.x = arred(limite(ini.x + dx, 0, 1 - c.w)); c.y = arred(limite(ini.y + dy, 0, 1 - c.h)); }
              el.style.left = (c.x * 100) + '%'; el.style.top = (c.y * 100) + '%'; el.style.width = (c.w * 100) + '%'; el.style.height = (c.h * 100) + '%';
            };
            const solta = function () { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', solta); document.removeEventListener('pointercancel', solta); };
            document.addEventListener('pointermove', move); document.addEventListener('pointerup', solta); document.addEventListener('pointercancel', solta);
          };
          el.addEventListener('pointerdown', function (ev) { if (ev.target.closest('.x')) return; pega(ev, !!ev.target.closest('.alca')); });
          el.addEventListener('click', function (ev) { ev.stopPropagation(); });
        });
        Array.prototype.forEach.call(fundo.querySelectorAll('.cp-quem'), function (cx) {
          const a = campos.filter(function (c) { return c.quem === cx.dataset.quem && c.tipo === 'assinatura'; }).length, r = campos.filter(function (c) { return c.quem === cx.dataset.quem && c.tipo === 'rubrica'; }).length;
          cx.querySelector('[data-conta]').textContent = a || r ? a + (a === 1 ? ' assinatura' : ' assinaturas') + ', ' + r + (r === 1 ? ' rubrica' : ' rubricas') : 'sem campo (vai no quadro ao final)';
        });
      }
      const fecha = function (resposta) { document.removeEventListener('keydown', tecla, true); fundo.remove(); resolve(resposta); };
      const tecla = function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); if (mira) arma(null); else fecha(null); } };
      document.addEventListener('keydown', tecla, true);
      Array.prototype.forEach.call(fundo.querySelectorAll('[data-poe]'), function (b) {
        b.addEventListener('click', function () { const q = b.closest('.cp-quem').dataset.quem; arma(mira && mira.quem === q && mira.tipo === b.dataset.poe ? null : { quem: q, tipo: b.dataset.poe }); });
      });
      const liga = function (id, fn) { const e = fundo.querySelector(id); if (e) e.addEventListener('click', fn); };
      liga('#cp-cancelar', function () { fecha(null); });
      liga('#cp-limpar', function () { campos = []; arma(null); pinta(); });
      liga('#cp-padrao', function () { campos = previa.campos_padrao.map(function (c) { return Object.assign({}, c); }); arma(null); pinta(); });
      liga('#cp-ok', function () { fecha(campos.map(function (c) { return { quem: c.quem, tipo: c.tipo, pagina: c.pagina, x: c.x, y: c.y, w: c.w, h: c.h }; })); });
      liga('#cp-salvar-modelo', async function () {
        if (!campos.length && !confirm('Não há nenhum campo. Apagar as posições padrão deste modelo?')) return;
        try {
          await apiCm('ct_desenho', { body: { modelo_id: previa.modelo_id, paginas: d.paginas.length, campos: campos } });
          toast(campos.length ? 'Posições salvas no modelo "' + previa.modelo_nome + '". Os próximos contratos já nascem com elas.' : 'Posições padrão do modelo apagadas.');
        } catch (e) { toast(e.message, true); }
      });
      pinta();
    });
  };
})();
