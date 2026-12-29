/* ============================================================
   OPERAÇÃO — capacidade da carteira e exclusão de gestor

   Duas coisas, e só elas:
     1. o DESTAQUE no topo da Performance Operacional: quantos
        clientes cabem na carteira inteira, quantas vagas estão
        ocupadas e quantos ainda cabem;
     2. o botão EXCLUIR GESTOR na gaveta "Editar gestor".

   Fica num arquivo à parte para não engordar admin-operacao.js
   (que já passa de 100 KB). Ele encosta nas duas telas por fora:
   deixa a tela original se desenhar e acrescenta a parte dele.
   É carregado por admin-operacao-gestao.js.
   ============================================================ */
(function () {
  const st = document.createElement('style');
  st.textContent = [
    // é a primeira coisa do painel, por isso é largo e o número é o maior da tela
    '.card.si-cap{margin:0 0 14px;padding:20px 22px 18px;border-color:var(--hairline-strong);box-shadow:inset 0 3px 0 var(--accent)}',
    '.si-cap .topo{display:flex;justify-content:space-between;align-items:flex-start;gap:14px 20px;flex-wrap:wrap}',
    '.si-cap .rot{font-size:13.5px;font-weight:600;color:var(--label)}',
    '.si-cap .grande{display:flex;align-items:flex-end;gap:14px;margin-top:8px;flex-wrap:wrap}',
    '.si-cap .grande .num{font-size:64px;font-weight:700;letter-spacing:-.04em;line-height:.95;color:var(--label);font-variant-numeric:tabular-nums}',
    '.si-cap .grande span{font-size:19px;font-weight:600;color:var(--label);line-height:1.25;padding-bottom:5px}.si-cap .grande small{display:block;font-size:13px;font-weight:400;color:var(--label-2)}',
    '.si-cap .frase{font-size:15px;color:var(--label-2);margin-top:10px}',
    '.si-cap .lado{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
    '.si-cap .trilho{display:flex;gap:2px;height:16px;border-radius:999px;overflow:hidden;background:var(--fill-2);margin-top:18px}',
    '.si-cap .trilho i{display:block;height:100%;width:0;transition:width .6s cubic-bezier(.22,1,.36,1)}',
    '.si-cap .trilho i.on{background:repeating-linear-gradient(135deg,var(--label-3) 0 4px,transparent 4px 8px)}',
    '.si-cap .leg{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12.5px;color:var(--label-2);margin-top:10px}.si-cap .leg b{color:var(--label);font-weight:600}',
    '.si-cap .leg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}',
    '.si-cap .leg i.on{background:repeating-linear-gradient(135deg,var(--label-3) 0 3px,transparent 3px 6px)}.si-cap .leg i.li{background:var(--fill-2);box-shadow:inset 0 0 0 1px var(--hairline-strong)}',
    '.si-cap .tres{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:16px;padding-top:14px;border-top:1px solid var(--hairline)}',
    '.si-cap .tres b{display:block;font-size:24px;font-weight:700;letter-spacing:-.02em;color:var(--label);font-variant-numeric:tabular-nums}',
    '.si-cap .tres span{display:block;font-size:12.5px;color:var(--label);font-weight:500}.si-cap .tres small{display:block;font-size:11.5px;color:var(--label-3);margin-top:2px;line-height:1.35}',
    '.si-cap .notas{margin-top:12px;font-size:12.5px;color:var(--label-2);line-height:1.5}.si-cap .notas div+div{margin-top:3px}',
    '@media(max-width:520px){.card.si-cap{padding:16px 14px 14px}.si-cap .grande .num{font-size:48px}.si-cap .grande span{font-size:16px}.si-cap .tres{gap:8px}.si-cap .tres b{font-size:19px}}',
    '@media(prefers-reduced-motion:reduce){.si-cap .trilho i{transition:none}}'
  ].join('\n');
  document.head.appendChild(st);

  // Responde de cara "ainda cabe cliente? quantos?". O veredito vai escrito (pino) e os três
  // números ficam visíveis: cor e barra são só reforço.
  function siCapacidade(c) {
    if (!c) return '';
    const onde = c.escopo === 'gestor' ? 'deste gestor' : (c.escopo === 'equipe' ? 'desta equipe' : 'da carteira inteira');
    const rot = '<div class="rot">Capacidade operacional ' + onde + '</div>';
    if (!c.total) return '<div class="card si-cap">' + rot + '<div class="frase">Nenhum gestor com capacidade configurada. Informe a capacidade de cada um em Gestores de tráfego.</div></div>';
    const pOc = Math.min(100, c.ocupadas / c.total * 100), pOn = Math.max(0, Math.min(100 - pOc, c.onboarding / c.total * 100));
    const pino = { sobrecarga: 'vermelho', limite: 'laranja', saudavel: 'verde', ociosa: 'azul' }[c.faixa] || '', plural = function (n, um, varios) { return siNum(n) + ' ' + (n === 1 ? um : varios); };
    const q = function (nome, valor, pe) { return '<div><b>' + siNum(valor) + '</b><span>' + nome + '</span><small>' + pe + '</small></div>'; };
    const notas = [];
    if (c.onboarding && c.livres) notas.push('Depois que ' + (c.onboarding === 1 ? 'o cliente em onboarding ativar' : 'os ' + siNum(c.onboarding) + ' em onboarding ativarem') + ', ' + (c.livres - c.onboarding > 0 ? 'sobram <b style="color:var(--label)">' + plural(c.livres - c.onboarding, 'vaga', 'vagas') + '</b>.' : 'não sobra vaga.'));
    if (c.gestores_acima) notas.push(plural(c.gestores_acima, 'gestor está', 'gestores estão') + ' acima da capacidade (' + plural(c.acima, 'cliente', 'clientes') + ' a mais). A vaga livre de um gestor não cobre a sobrecarga de outro.');
    if (c.fora) notas.push(plural(c.fora, 'cliente ativo está', 'clientes ativos estão') + ' sem gestor ativo e não ' + (c.fora === 1 ? 'entra' : 'entram') + ' nesta conta.');
    return '<div class="card si-cap">' +
      '<div class="topo"><div>' + rot +
        '<div class="grande"><b class="num">' + siNum(c.livres) + '</b><span>' + (c.livres === 1 ? 'vaga livre' : 'vagas livres') + '<small>' + (c.livres ? 'É quantos clientes novos ainda cabem' : 'Não cabe cliente novo sem aumentar a capacidade') + '</small></span></div></div>' +
        '<div class="lado">' + siPino(pino, c.faixa_nome) + (c.livres ? '<button type="button" class="btn btn-sm" id="si-cap-ver">Ver onde cabe</button>' : '') + '</div></div>' +
      '<div class="trilho" role="img" aria-label="' + esc(siNum(c.ocupadas) + ' de ' + siNum(c.total) + ' vagas ocupadas') + '"><i class="op-fita" data-pct="' + pOc + '" style="background:' + (SI_FAIXA_COR[c.faixa] || SI_FAIXA_COR.sem) + '"></i>' + (pOn ? '<i class="op-fita on" data-pct="' + pOn + '"></i>' : '') + '</div>' +
      '<div class="leg"><span><i style="background:' + (SI_FAIXA_COR[c.faixa] || SI_FAIXA_COR.sem) + '"></i>Ocupadas <b>' + siNum(c.ocupadas) + '</b></span>' + (c.onboarding ? '<span><i class="on"></i>Em onboarding <b>' + siNum(c.onboarding) + '</b></span>' : '') + '<span><i class="li"></i>Livres <b>' + siNum(c.livres) + '</b></span></div>' +
      '<div class="tres">' + q('Capacidade total', c.total, 'clientes, somando ' + plural(c.gestores, 'gestor', 'gestores')) + q('Vagas ocupadas', c.ocupadas, siPct(c.ocupacao) + ' da capacidade') + q('Gestores com espaço', c.com_espaco, 'de ' + plural(c.gestores, 'gestor ativo', 'gestores ativos')) + '</div>' +
      (notas.length ? '<div class="notas">' + notas.map(function (n) { return '<div>' + n + '</div>'; }).join('') + '</div>' : '') + '</div>';
  }

  /* ---------- 1. o destaque no topo da Performance ---------- */
  function poeCapacidade() {
    const alvo = document.getElementById('painel-opdash');
    if (!alvo || !OP) return;
    const heros = alvo.querySelector('.si-heros');
    if (!heros) return;
    const velho = alvo.querySelector('.si-cap');
    if (velho) velho.remove();
    heros.insertAdjacentHTML('beforebegin', siCapacidade(OP.capacidade));
    const ver = document.getElementById('si-cap-ver');
    if (ver) ver.addEventListener('click', function () { opAbreDetalhe('vagas', 'Vagas nas carteiras'); });
    requestAnimationFrame(function () {
      alvo.querySelectorAll('.si-cap .op-fita').forEach(function (f) { f.style.width = Math.max(Number(f.dataset.pct) || 0, 0) + '%'; });
    });
  }
  const desenhaDashAntes = desenhaOpDash;
  desenhaOpDash = function () {
    desenhaDashAntes.apply(this, arguments);
    try { poeCapacidade(); } catch (e) { console.error('[capacidade]', e); }      // se o destaque falhar, o painel continua inteiro
  };

  /* ---------- 2. excluir gestor, na gaveta "Editar gestor" ---------- */
  const formGestorAntes = opFormGestor;
  opFormGestor = function (g) {
    formGestorAntes.apply(this, arguments);
    const corpo = document.getElementById('g-corpo');
    if (!g || !corpo || !OPB || !OPB.eu || !OPB.eu.configurar) return;
    // Excluir fica separado do Salvar e explica o que acontece: é o tipo de botão que não se aperta sem ler.
    corpo.insertAdjacentHTML('beforeend', '<div style="margin-top:26px;padding-top:16px;border-top:1px solid var(--hairline)"><b style="font-size:14px">Excluir este gestor</b>' +
      '<div class="small muted" style="margin-top:4px;line-height:1.5">Ele some das telas, das listas de escolha e da conta de capacidade. O histórico (clientes que atendeu, cancelamentos, fechamentos) continua guardado com o nome dele. Só dá para excluir quem não tem mais cliente na carteira. Para tirar alguém só por um tempo, use Situação: Inativo.</div>' +
      '<div id="fg-exc-erro" class="si-aviso" style="display:none;margin:12px 0 0"></div>' +
      '<button type="button" class="btn btn-sm btn-ghost" id="fg-excluir" style="color:var(--red);margin-top:12px">Excluir gestor</button></div>');
    const exc = document.getElementById('fg-excluir'), aviso = document.getElementById('fg-exc-erro');
    exc.addEventListener('click', async function () {
      if (!confirm('Excluir o gestor "' + g.nome + '"?\n\nEle some das telas e da conta de capacidade. O histórico continua guardado.')) return;
      aviso.style.display = 'none'; exc.disabled = true;
      try {
        await apiOp('op_gestor_excluir', { body: { id: g.id } });
        toast('Gestor excluído'); siFecha();
        OPG_ABERTO = null; OPG_DET = null; await opBase(true); OPG = null; OPL = null; OP = null; carregaOpGestores();
      } catch (e) {
        // o motivo fica escrito na gaveta (e não só num aviso que some): é ele que diz o que fazer antes
        aviso.textContent = e.message; aviso.style.display = ''; exc.disabled = false;
      }
    });
  };

  // este arquivo chega depois da primeira pintura: se o painel já está na tela, completa agora
  try { poeCapacidade(); } catch (e) { console.error('[capacidade]', e); }
})();
