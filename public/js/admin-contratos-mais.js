/* ============================================================
   CONTRATOS — parte 2 (carregada pela admin-contratos.js)

   O que mora aqui:
     - a CONFERÊNCIA FINAL (o "double check" antes de enviar);
     - o cartão "Acompanhamento de assinatura" (a régua de lembretes);
     - a área "Automação de assinaturas" das configurações.

   Como no resto do módulo, a tela não decide nada: quem confere a
   conferência, manda mensagem e conta os dias úteis é o servidor.
   ============================================================ */
(function ctMaisEstilo() {
  if (document.getElementById('ct-estilo-mais')) return;
  const e = document.createElement('style'); e.id = 'ct-estilo-mais';
  e.textContent =
    // o resumo compacto no alto do contrato: rótulo pequeno em cima, valor embaixo, tudo numa faixa
    '.ct-topo{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:12px 16px}' +
    '.ct-topo div{min-width:0}.ct-topo span{display:block;font-size:11.5px;color:var(--label-3);letter-spacing:.02em}.ct-topo b{display:block;font-size:14px;font-weight:600;color:var(--label);margin-top:2px;overflow-wrap:anywhere}' +
    '.ct-mais{margin-top:12px;border-top:1px solid var(--hairline);padding-top:10px}.ct-mais summary{cursor:pointer;font-size:12.5px;color:var(--label-2);width:max-content;list-style:none}.ct-mais summary::-webkit-details-marker{display:none}' +
    '.ct-mais summary::after{content:" ▾"}.ct-mais[open] summary::after{content:" ▴"}.ct-mais .ct-topo{margin-top:12px}' +
    // os signatários lado a lado
    '.ct-sigs{display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:10px;margin-top:12px}.ct-sigs.poucos{grid-template-columns:repeat(auto-fit,minmax(178px,264px))}' +
    '.ct-sg{min-width:0;border:1px solid var(--hairline);border-radius:12px;padding:12px;background:var(--surface-2);display:flex;flex-direction:column;gap:8px}' +
    '.ct-sg-topo{display:flex;align-items:center;gap:9px;min-width:0}' +
    '.ct-ava{position:relative;flex:none;width:34px;height:34px;border-radius:50%;background:var(--fill-2);color:var(--label);display:grid;place-items:center;font-size:12.5px;font-weight:700}' +
    '.ct-ava i{position:absolute;right:-3px;bottom:-3px;width:15px;height:15px;border-radius:50%;border:2px solid var(--surface-2);background:var(--orange);display:grid;place-items:center}' +
    '.ct-sg.ok .ct-ava i{background:var(--green)}.ct-ava i svg{width:9px;height:9px;fill:none;stroke:#04130c;stroke-width:3.4;stroke-linecap:round;stroke-linejoin:round}' +
    '.ct-sg-nome{font-size:13.5px;font-weight:600;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ct-sg-papel{font-size:12px;color:var(--label-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ct-sg-ass{height:46px;border-bottom:1px solid var(--hairline-strong);display:flex;align-items:flex-end;justify-content:center;overflow:hidden;padding-bottom:3px}' +
    '.ct-sg-ass.papel{background:#fff;border-radius:8px;border-bottom-color:transparent;align-items:center;padding:3px 8px}.ct-sg-ass img{max-height:40px;max-width:100%}.ct-sg-ass span{font-family:"Snell Roundhand","Segoe Script","Brush Script MT","Apple Chancery",cursive;font-size:22px;line-height:1.1;color:var(--label);white-space:nowrap}' +
    '.ct-sg-ass em{font-style:normal;font-size:11.5px;color:var(--label-3)}' +
    '.ct-sg-st{font-size:12px;color:var(--label-2);display:flex;align-items:center;gap:6px}.ct-sg-st::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--orange)}.ct-sg.ok .ct-sg-st::before{background:var(--green)}' +
    '.ct-sg .ct-acao{align-self:flex-start}.ct-sg .ct-ver{margin:0}' +
    // acompanhamento
    '.ct-ac{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px 18px;margin-top:12px}' +
    '.ct-pino{display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 10px;border-radius:999px;font-size:12.5px;font-weight:600;background:var(--fill-2);color:var(--label)}.ct-pino::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--label-3)}' +
    '.ct-pino.ativa{background:var(--green-tint);color:var(--green-soft)}.ct-pino.ativa::before{background:var(--green)}.ct-pino.pausada,.ct-pino.manual{background:var(--orange-tint);color:var(--orange-soft)}.ct-pino.pausada::before,.ct-pino.manual::before{background:var(--orange)}' +
    '.ct-hist{margin-top:10px;font-size:13px}.ct-hist div{display:flex;gap:12px;padding:6px 0;border-top:1px solid var(--hairline)}.ct-hist span:first-child{flex:none;width:128px;color:var(--label-3);font-variant-numeric:tabular-nums}' +
    // a conferência final
    '.ct-modal-fundo{position:fixed;inset:0;z-index:80;background:rgba(4,6,12,.66);display:grid;place-items:center;padding:16px;overflow:auto;animation:ct-some .16s ease-out}' +
    '.ct-modal{width:min(560px,100%);background:var(--surface);border:1px solid var(--hairline-strong);border-radius:18px;padding:22px;box-shadow:var(--shadow-3);animation:ct-sobe .2s cubic-bezier(.3,0,.2,1)}' +
    '@keyframes ct-some{from{opacity:0}}@keyframes ct-sobe{from{opacity:0;transform:translateY(10px)}}@media(prefers-reduced-motion:reduce){.ct-modal-fundo,.ct-modal,.ct-cf-barra i{animation:none;transition:none}}' +
    '.ct-modal h2{font-size:19px;font-weight:700;letter-spacing:-.015em;margin:0}.ct-modal .sub{margin:4px 0 16px}' +
    '.ct-cf-quem{font-size:16px;font-weight:700}.ct-cf-modelo{font-size:13px;color:var(--label-2);margin:2px 0 12px}' +
    '.ct-cf-item{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--hairline);border-radius:12px;margin-bottom:8px;cursor:pointer;transition:border-color .14s,background .14s}' +
    '.ct-cf-item:hover{border-color:var(--hairline-strong)}.ct-cf-item.ok{border-color:var(--green);background:var(--green-tint)}' +
    '.ct-cf-item input{flex:none;width:24px;height:24px;border-radius:50%}.ct-cf-item input:checked{background:var(--green);border-color:var(--green)}' +
    '.ct-cf-item span{display:block;font-size:12.5px;color:var(--label-2)}.ct-cf-item b{display:block;font-size:16px;font-weight:700;color:var(--label);overflow-wrap:anywhere}' +
    '.ct-cf-conta{display:flex;justify-content:space-between;gap:10px;font-size:13px;color:var(--label-2);margin-top:12px}.ct-cf-conta b{font-weight:600;color:var(--green-soft)}' +
    '.ct-cf-barra{height:5px;border-radius:999px;background:var(--fill-2);margin:8px 0 14px;overflow:hidden}.ct-cf-barra i{display:block;height:100%;width:0;background:var(--green);border-radius:999px;transition:width .22s ease}' +
    '.ct-cf-canais{background:var(--fill-1);border-radius:12px;padding:10px 14px;font-size:13.5px}.ct-cf-canais div{display:flex;align-items:center;gap:10px;padding:5px 0}.ct-cf-canais svg{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;color:var(--green)}' +
    '.ct-cf-canais .falta svg{color:var(--orange)}.ct-cf-canais span{flex:1;min-width:0;overflow-wrap:anywhere}.ct-cf-canais small{color:var(--label-2);font-size:12.5px}' +
    '.ct-cf-botoes{display:flex;flex-wrap:wrap-reverse;gap:10px;margin-top:16px}.ct-cf-botoes .btn{flex:1 1 180px;height:48px;justify-content:center}' +
    '.ct-modal button.ct-cf-enviar{background:var(--green);background-image:none;border-color:var(--green);color:#04130c;font-weight:700;box-shadow:none}.ct-modal button.ct-cf-enviar:disabled{background:var(--fill-2);border-color:transparent;color:var(--label-3);cursor:not-allowed;opacity:1}' +
    // automação (configurações)
    '.ct-au-linha{display:flex;gap:8px;align-items:center;margin-bottom:6px}.ct-au-linha input[type=date]{width:auto;flex:none}.ct-au-linha input[type=text]{flex:1;min-width:0}' +
    '.ct-au textarea{min-height:84px;font-size:13.5px;line-height:1.5}.ct-au details{border-top:1px solid var(--hairline);padding:12px 0}.ct-au summary{cursor:pointer;font-weight:600}';
  document.head.appendChild(e);
})();

const CT_ZAP_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.3-4A8 8 0 1 1 8.4 19z"/></svg>';
const CT_MAIL_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2.2"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/></svg>';
function ctFone(n) { n = String(n || '').replace(/\D+/g, ''); return n.length >= 10 ? '(' + n.slice(-11, -9) + ') ' + n.slice(-9, -4) + '-' + n.slice(-4) : n; }
function ctIniciais(nome) { const p = String(nome || '').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }

/* ---------------- CONFERÊNCIA FINAL ---------------- */
// previa = a resposta do servidor (dados REAIS do contrato que será enviado).
// Devolve uma promessa: { dados, marcados } quando a closer confirma; null se ela volta para corrigir.
function ctConferencia(previa) {
  return new Promise(function (resolve) {
    const c = previa.conferencia, itens = [['setup', 'Setup', c.setup], ['mensalidade', 'Mensalidade', c.mensalidade], ['vencimento', 'Vencimento', c.vencimento], ['signatario', 'Nome do signatário', c.signatario]];
    const zap = previa.contatos.whatsapp, mail = previa.contatos.email, antes = document.activeElement;
    const fundo = document.createElement('div');
    fundo.className = 'ct-modal-fundo'; fundo.id = 'ct-conferencia';
    fundo.innerHTML = '<div class="ct-modal" role="dialog" aria-modal="true" aria-labelledby="ct-cf-titulo"><h2 id="ct-cf-titulo">Conferência final do contrato</h2>' +
      '<p class="sub">Confira as informações antes do envio. Marque cada uma depois de conferir.</p>' +
      '<div class="ct-cf-quem">' + esc(previa.cliente_nome) + '</div><div class="ct-cf-modelo">Modelo: ' + esc(previa.modelo_nome) + (previa.versao > 1 ? ' · versão ' + previa.versao : '') + '</div>' +
      itens.map(function (i) { return '<label class="ct-cf-item"><input type="checkbox" data-cf="' + i[0] + '"><div style="min-width:0"><span>' + i[1] + '</span><b>' + esc(i[2]) + '</b></div></label>'; }).join('') +
      '<div class="ct-cf-conta"><span id="ct-cf-n">0 de 4 informações conferidas</span><b id="ct-cf-fim" hidden>Conferência concluída</b></div><div class="ct-cf-barra"><i id="ct-cf-barra"></i></div>' +
      '<div class="ct-cf-canais"><div' + (zap ? '' : ' class="falta"') + '>' + CT_ZAP_ICO + '<span>WhatsApp: <b>' + (zap ? esc(ctFone(zap)) : 'não informado') + '</b><br><small>' + (zap ? 'Envio automático' : 'Não será enviado por WhatsApp') + '</small></span></div>' +
        '<div' + (mail ? '' : ' class="falta"') + '>' + CT_MAIL_ICO + '<span>E-mail: <b>' + (mail ? esc(mail) : 'não informado') + '</b><br><small>' + (mail ? 'Envio automático' : 'Não será enviado por e-mail') + '</small></span></div></div>' +
      // onde as assinaturas aparecem no documento: quadro ao final (padrão), posições do modelo ou as que a closer marcar agora
      (previa.desenho ? '<div class="ct-cf-pos" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;font-size:13px"><span id="ct-cf-pos-txt"></span><button type="button" class="btn btn-sm btn-ghost" id="ct-cf-pos">Posicionar assinaturas</button></div>' : '') +
      '<div class="ct-cf-botoes"><button type="button" class="btn btn-ghost" id="ct-cf-voltar">Voltar e corrigir</button><button type="button" class="btn ct-cf-enviar" id="ct-cf-ok" disabled>Tudo certo — Enviar contrato</button></div></div>';
    document.body.appendChild(fundo);
    const caixas = Array.prototype.slice.call(fundo.querySelectorAll('[data-cf]')), ok = fundo.querySelector('#ct-cf-ok');
    const fecha = function (resposta) { document.removeEventListener('keydown', tecla); fundo.remove(); if (antes && antes.focus) antes.focus(); resolve(resposta); };
    const conta = function () {
      const n = caixas.filter(function (x) { return x.checked; }).length;
      caixas.forEach(function (x) { x.closest('.ct-cf-item').classList.toggle('ok', x.checked); });
      fundo.querySelector('#ct-cf-n').textContent = n + ' de 4 informações conferidas';
      fundo.querySelector('#ct-cf-fim').hidden = n < 4;
      fundo.querySelector('#ct-cf-barra').style.width = (n * 25) + '%';
      ok.disabled = n < 4;                                  // o envio só é liberado com TUDO conferido
    };
    // as posições: undefined = a closer não mexeu (o servidor usa as do modelo, se houver)
    let campos;
    const posTxt = function () {
      const e = fundo.querySelector('#ct-cf-pos-txt'); if (!e) return;
      const padrao = (previa.campos_padrao || []).length;
      e.textContent = campos ? (campos.length ? 'Assinaturas: ' + campos.length + (campos.length === 1 ? ' campo posicionado' : ' campos posicionados') + ' por você' : 'Assinaturas: no quadro ao final do contrato')
        : (padrao ? 'Assinaturas: nas posições do modelo (' + padrao + (padrao === 1 ? ' campo' : ' campos') + ')' : 'Assinaturas: no quadro ao final do contrato');
    };
    const botaoPos = fundo.querySelector('#ct-cf-pos');
    if (botaoPos) botaoPos.addEventListener('click', async function () {
      botaoPos.disabled = true;
      try {
        await ctCarregaScript('/js/admin-contratos-posicoes.js');
        const r = await window.ctPosicionar(previa, campos || previa.campos_padrao || []);
        if (r) { campos = r; posTxt(); }
      } catch (e) { toast(e.message, true); }
      botaoPos.disabled = false; botaoPos.focus();
    });
    posTxt();
    const tecla = function (ev) {
      if (document.getElementById('ct-posicoes')) return;      // a tela de posicionar está aberta por cima: ela cuida do teclado
      if (ev.key === 'Escape') { fecha(null); return; }
      if (ev.key !== 'Tab') return;                           // o foco não sai da janela
      const f = Array.prototype.filter.call(fundo.querySelectorAll('input,button'), function (x) { return !x.disabled; });
      if (ev.shiftKey && document.activeElement === f[0]) { ev.preventDefault(); f[f.length - 1].focus(); }
      else if (!ev.shiftKey && document.activeElement === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
    };
    caixas.forEach(function (x) { x.addEventListener('change', conta); });
    document.addEventListener('keydown', tecla);
    fundo.querySelector('#ct-cf-voltar').addEventListener('click', function () { fecha(null); });
    ok.addEventListener('click', function () {
      const marcados = {}; caixas.forEach(function (x) { marcados[x.dataset.cf] = x.checked; });
      fecha(campos ? { dados: c, marcados: marcados, campos: campos } : { dados: c, marcados: marcados });
    });
    conta(); caixas[0].focus();
  });
}

/* ---------------- OS SIGNATÁRIOS LADO A LADO ---------------- */
function ctSignatariosHtml(d, meu, aberto) {
  const c = d.contrato;
  return '<div class="ct-sigs' + (d.assinaturas.length < 4 ? ' poucos' : '') + '">' + d.assinaturas.map(function (a) {
    const ok = a.status === 'assinado';
    return '<div class="ct-sg ct-sig' + (ok ? ' ok' : '') + '"><div class="ct-sg-topo"><span class="ct-ava" aria-hidden="true">' + esc(ctIniciais(a.nome)) + '<i>' + (ok ? '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : '') + '</i></span>' +
      '<div style="min-width:0"><div class="ct-sg-nome ct-sig-nome" title="' + esc(a.nome) + '">' + esc(a.nome) + '</div><div class="ct-sg-papel">' + esc(a.papel) + '</div></div></div>' +
      '<div class="ct-sg-ass' + (ok && a.visual && a.visual.assinatura ? ' papel' : '') + '">' + (ok ? (a.visual && a.visual.assinatura ? '<img src="' + esc(a.visual.assinatura) + '" alt="Assinatura de ' + esc(a.nome) + '">' : '<span>' + esc(a.nome_digitado || a.nome) + '</span>') : '<em>aguardando assinatura</em>') + '</div>' +
      '<div class="ct-sg-st ct-sig-st">' + (ok ? 'Assinado · ' + ctData(a.assinado_em, true) : (a.tipo === 'cliente' ? 'Pendente — cliente' : 'Pendente — assinatura manual')) + '</div>' +
      (!ok && meu && aberto ? '<button type="button" class="ct-acao" data-ct-link="' + a.id + '" data-novo="' + (a.tipo === 'cliente' && c.status === 'expirado' ? '1' : '') + '" title="Copia o link de assinatura desta pessoa">' +
        (a.tipo === 'cliente' && c.status === 'expirado' ? 'Gerar novo link' : 'Copiar link') + '</button>' : '') +
      (ok ? '<details class="ct-ver"><summary>Ver assinatura</summary><div class="small muted" style="margin-top:6px;line-height:1.6">' +
          'Método: ' + esc(a.automatica ? 'Assinatura aplicada mediante autorização registrada' : a.metodo) + '<br>Data: ' + ctData(a.assinado_em, true) +
          (a.nome_digitado ? '<br>Nome informado no ato: ' + esc(a.nome_digitado) : '') + (a.ip ? '<br>IP: ' + esc(a.ip) : '') +
          '<br>Documento assinado: SHA-256 ' + esc(c.hash_curto) + '</div></details>' : '') +
      '<div data-ct-link-saida="' + a.id + '"></div>' +
      (!ok && a.minha && (c.status === 'aguardando' || c.status === 'parcial') ? '<div style="display:grid;gap:6px"><input type="password" placeholder="Sua senha do painel" autocomplete="current-password" style="height:32px;font-size:13px" data-ct-senha="' + a.id + '"><button class="btn btn-sm" data-ct-assina="' + a.id + '">Assinar este contrato</button></div>' : '') +
      '</div>';
  }).join('') + '</div>';
}

/* ---------------- ACOMPANHAMENTO DE ASSINATURA ---------------- */
function ctQuando(p) {
  if (!p) return '—';
  const dia = p.hoje ? 'hoje' : (p.amanha ? 'amanhã' : p.dia.slice(8, 10) + '/' + p.dia.slice(5, 7));
  return dia + ', às ' + p.hora + 'h';
}
function ctCanal(x) { return !x ? 'ainda não enviado' : (x.status === 'enviado' ? 'enviado em ' + ctData(x.em, true) : (x.status === 'sem_destino' ? 'sem contato cadastrado' : 'não enviado (falha)')); }
function ctAcompanhamentoHtml(d, meu, aberto) {
  const a = d.acompanhamento || { status: 'sem', historico: [], canais: {} }, c = d.contrato;
  const MOTIVO = { assinado: 'Assinaturas concluídas', limite: 'Limite de lembretes atingido', cancelado: 'Contrato cancelado', substituido: 'Substituído por nova versão', pedido: 'O cliente pediu para não receber lembretes', desligado: 'Automação desligada' };
  const pino = a.status === 'ativa' ? (a.desligada ? ['pausada', 'Follow-up desligado nas configurações'] : ['ativa', 'Follow-up ativo']) : (a.status === 'pausada' ? ['pausada', 'Follow-up pausado' + (a.pausada_por ? ' por ' + a.pausada_por : '')] :
    (a.status === 'encerrada' ? [a.manual ? 'manual' : '', a.manual ? 'Acompanhamento manual' : 'Follow-up encerrado'] : ['', 'Sem follow-up automático']));
  const ETAPA = function (e) { return e === 0 ? 'Envio inicial' : (e >= 100 ? 'Reenvio manual' : (e === 90 ? 'Contrato concluído' : (e === 80 ? 'Assinatura recebida' : 'Lembrete ' + e))); };
  const cel = function (rot, v) { return '<div><span>' + rot + '</span><b>' + v + '</b></div>'; };
  return '<div class="card" id="ct-acompanha"><div class="row row-wrap" style="align-items:center"><h2 style="flex:1">Acompanhamento de assinatura</h2><span class="ct-pino ' + pino[0] + '">' + esc(pino[1]) + '</span></div>' +
    (a.status === 'encerrada' && a.motivo ? '<p class="sub" style="margin:6px 0 0">' + esc(MOTIVO[a.motivo] || a.motivo) + (a.manual ? ': os lembretes automáticos terminaram sem assinatura. Agora é com a closer — o contrato continua aberto.' : '.') + '</p>' : '') +
    (a.status === 'sem' && aberto ? '<p class="sub" style="margin:6px 0 0">Este contrato não tem lembretes automáticos. Use "Ligar follow-up" para o sistema cobrar a assinatura a cada dia útil.</p>' : '') +
    '<div class="ct-topo ct-ac">' + cel('Lembretes enviados', (a.enviados || 0) + ' de ' + (a.maximo || 7)) + cel('Último envio', a.ultimo_em ? ctData(a.ultimo_em, true) : '—') +
      cel('Próximo lembrete', a.status === 'ativa' && !a.desligada ? ctQuando(a.proximo) : '—') + cel('WhatsApp', esc(ctCanal((a.canais || {}).whatsapp))) + cel('E-mail', esc(ctCanal((a.canais || {}).email))) + '</div>' +
    (meu && aberto ? '<div class="row row-wrap" style="margin-top:12px;gap:6px">' +
      (a.status === 'ativa' ? '<button class="ct-acao" data-ct-regua="pausar">Pausar follow-up</button>' : '') +
      (a.status === 'pausada' ? '<button class="ct-acao" data-ct-regua="retomar">Retomar follow-up</button>' : '') +
      ((a.status === 'sem' || (a.status === 'encerrada' && !a.manual)) && c.status === 'aguardando' ? '<button class="ct-acao" data-ct-regua="retomar">Ligar follow-up</button>' : '') +
      '<span class="ct-sig-st" style="margin:0 2px 0 8px">Reenviar link por</span>' +
      '<button class="ct-acao" data-ct-re="whatsapp" title="Cria um link novo e envia; o anterior deixa de valer">WhatsApp</button>' +
      '<button class="ct-acao" data-ct-re="email" title="Cria um link novo e envia; o anterior deixa de valer">E-mail</button>' +
      '<button class="ct-acao" data-ct-re="email,whatsapp" title="Cria um link novo e envia; o anterior deixa de valer">Os dois</button></div>' : '') +
    '<details class="ct-mais" id="ct-ac-hist"' + (CT.aberto.envios ? ' open' : '') + '><summary>Visualizar histórico (' + (a.historico || []).length + ')</summary><div class="ct-hist">' +
      ((a.historico || []).length ? a.historico.map(function (h) {
        return '<div><span>' + ctData(h.em, true) + '</span><span>' + ETAPA(h.etapa) + ' · ' + (h.canal === 'email' ? 'e-mail' : 'WhatsApp') + (h.quem ? ' · ' + esc(h.quem) : '') + ' — ' +
          (h.status === 'enviado' ? 'enviado' : (h.status === 'sem_destino' ? 'sem contato' : 'falhou')) + (h.tentativas > 1 ? ' (' + h.tentativas + ' tentativas)' : '') + '</span></div>';
      }).join('') : '<div><span></span><span class="muted">Nenhum envio registrado.</span></div>') + '</div></details></div>';
}
function ctAcompanhamentoLiga(id) {
  const h = document.getElementById('ct-ac-hist');
  if (h) h.addEventListener('toggle', function () { CT.aberto.envios = h.open; });
  ctPainel().querySelectorAll('[data-ct-regua]').forEach(function (b) {
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await apiCm('ct_regua', { body: { id: id, acao: b.dataset.ctRegua } }); toast(b.dataset.ctRegua === 'pausar' ? 'Follow-up pausado.' : 'Follow-up ligado.'); ctDetalhe(id, false); }
      catch (e) { toast(e.message, true); b.disabled = false; }
    });
  });
}

/* ---------------- AUTOMAÇÃO DE ASSINATURAS (configurações) ---------------- */
function ctAutomacaoHtml(a) {
  const liga = function (id, rot, sub, on) { return '<label class="row" style="align-items:flex-start;gap:9px;cursor:pointer;margin-top:12px"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + rot + (sub ? '<br><span class="small muted">' + sub + '</span>' : '') + '</span></label>'; };
  const num = function (id, rot, v, min, max) { return '<div class="field"><label for="' + id + '">' + rot + '</label><input type="number" id="' + id + '" min="' + min + '" max="' + max + '" value="' + v + '"></div>'; };
  const area = function (id, rot, v) { return '<div class="field"><label for="' + id + '">' + rot + '</label><textarea id="' + id + '" maxlength="1500">' + esc(v) + '</textarea></div>'; };
  const mail = function (pre, nome, e) {
    return '<details><summary>' + nome + '</summary><div style="display:grid;gap:10px;margin-top:10px"><div class="field"><label for="' + pre + '-as">Assunto</label><input type="text" id="' + pre + '-as" maxlength="160" value="' + esc(e.assunto) + '"></div>' +
      area(pre + '-co', 'Texto antes do botão', e.corpo) + '<div class="field"><label for="' + pre + '-bo">Texto do botão</label><input type="text" id="' + pre + '-bo" maxlength="60" value="' + esc(e.botao) + '"></div>' + area(pre + '-de', 'Texto depois do botão', e.depois) + '</div></details>';
  };
  return '<div class="card ct-au" id="ct-automacao"><h2>Automação de assinaturas</h2><p class="sub">Depois que o contrato é enviado, o sistema cobra a assinatura sozinho: um lembrete por dia útil, por WhatsApp e e-mail, só enquanto a assinatura estiver pendente. Ninguém precisa ficar com o painel aberto.</p>' +
    liga('au-ativo', '<b>Follow-up automático</b>', 'Desligado: os contratos novos saem sem régua de lembretes (o envio inicial continua).', a.ativo) +
    '<div class="grid grid-3" style="margin-top:14px">' + num('au-intervalo', 'Intervalo (dias úteis)', a.intervalo, 1, 5) + num('au-maximo', 'Quantidade máxima de lembretes', a.maximo, 1, 10) + num('au-hora', 'Horário de envio (hora cheia)', a.hora, 7, 19) + '</div>' +
    '<div class="row row-wrap" style="gap:18px">' + liga('au-zap', 'Enviar por WhatsApp', '', a.whatsapp) + liga('au-email', 'Enviar por e-mail', '', a.email) + '</div>' +
    '<div class="small muted" style="margin:14px 0 4px">Nos textos, use <code>{{cliente_primeiro_nome}}</code>, <code>{{link_assinatura}}</code> e, no contrato concluído, <code>{{link_documento_final}}</code>. Sábado, domingo e feriado nunca recebem lembrete. Horário de Brasília.</div>' +
    '<details><summary>Mensagens de WhatsApp</summary><div style="display:grid;gap:10px;margin-top:10px">' + area('au-msg-inicial', 'Mensagem inicial (envio do contrato)', a.msg_inicial) +
      a.lembretes.map(function (t, i) { return area('au-lemb-' + i, (i === a.lembretes.length - 1 ? 'Último lembrete' : (i + 1) + 'º lembrete'), t); }).join('') +
      area('au-msg-recebida', 'Assinatura recebida (quando ainda falta alguém da Start)', a.msg_recebida) + area('au-msg-final', 'Contrato concluído', a.msg_final) + '</div></details>' +
    mail('au-ei', 'E-mail inicial', a.email_inicial) + mail('au-el', 'E-mail de lembrete', a.email_lembrete) + mail('au-ef', 'E-mail do contrato concluído', a.email_final) +
    '<details><summary>Feriados e datas bloqueadas (' + a.feriados.length + ')</summary><div style="margin-top:10px"><div id="au-feriados">' + a.feriados.map(ctFeriadoHtml).join('') + '</div>' +
      '<button type="button" class="btn btn-sm btn-ghost" id="au-feriado-mais">+ Data</button><div class="small muted" style="margin-top:8px">Marque "todo ano" para as datas fixas (ex.: Natal). Os feriados que mudam de data (Carnaval, Páscoa) entram um por um.</div></div></details>' +
    '<div class="row" style="margin-top:14px"><button type="button" class="btn" id="au-salvar">Salvar automação</button></div></div>';
}
function ctFeriadoHtml(f) {
  return '<div class="ct-au-linha" data-feriado><input type="date" value="' + esc(f.data || '') + '" aria-label="Data"><input type="text" maxlength="80" placeholder="Motivo (opcional)" value="' + esc(f.motivo || '') + '" aria-label="Motivo">' +
    '<label class="row" style="gap:6px;white-space:nowrap;cursor:pointer;font-size:13px"><input type="checkbox"' + (f.todo_ano ? ' checked' : '') + '> todo ano</label><button type="button" class="ct-mini" data-feriado-x aria-label="Remover data">×</button></div>';
}
function ctAutomacaoLiga(salva) {
  const $ = function (x) { return document.getElementById(x); };
  if (!$('ct-automacao')) return;
  const ligaX = function (raiz) { raiz.querySelectorAll('[data-feriado-x]').forEach(function (b) { b.onclick = function () { b.closest('[data-feriado]').remove(); }; }); };
  ligaX($('au-feriados'));
  $('au-feriado-mais').addEventListener('click', function () { $('au-feriados').insertAdjacentHTML('beforeend', ctFeriadoHtml({})); ligaX($('au-feriados')); });
  const mail = function (pre) { return { assunto: $(pre + '-as').value, corpo: $(pre + '-co').value, botao: $(pre + '-bo').value, depois: $(pre + '-de').value }; };
  $('au-salvar').addEventListener('click', function () {
    const lembretes = []; for (let i = 0; $('au-lemb-' + i); i++) lembretes.push($('au-lemb-' + i).value);
    salva('ct_config', { automacao: {
      ativo: $('au-ativo').checked, intervalo: Number($('au-intervalo').value), maximo: Number($('au-maximo').value), hora: Number($('au-hora').value), whatsapp: $('au-zap').checked, email: $('au-email').checked,
      msg_inicial: $('au-msg-inicial').value, lembretes: lembretes, msg_recebida: $('au-msg-recebida').value, msg_final: $('au-msg-final').value,
      email_inicial: mail('au-ei'), email_lembrete: mail('au-el'), email_final: mail('au-ef'),
      feriados: Array.prototype.map.call($('au-feriados').querySelectorAll('[data-feriado]'), function (l) { return { data: l.querySelector('input[type=date]').value, motivo: l.querySelector('input[type=text]').value, todo_ano: l.querySelector('input[type=checkbox]').checked }; }).filter(function (f) { return f.data; })
    } }, 'Automação salva.', 'automacao');
  });
}

/* ---------------- A MINHA ASSINATURA NO DOCUMENTO (signatário interno) ----------------
   Cada signatário da Start escolhe UMA vez a letra cursiva (ou desenha) e a rubrica.
   É essa figura que aparece nos contratos que ele assinar dali em diante. */
function ctCarregaScript(src) {
  return new Promise(function (ok, falha) {
    if (document.querySelector('script[data-src="' + src + '"]')) return ok();
    const s = document.createElement('script'); s.src = src; s.dataset.src = src; s.onload = function () { ok(); }; s.onerror = function () { s.remove(); falha(new Error('Não deu para carregar a tela da assinatura.')); };
    document.head.appendChild(s);
  });
}
function ctMinhaVisual(card, m) {
  if (!card || document.getElementById('ct-mv')) return;
  const d = document.createElement('div');
  d.id = 'ct-mv'; d.style.cssText = 'margin-top:18px;padding-top:16px;border-top:1px solid var(--hairline)';
  const papel = 'display:inline-flex;align-items:center;justify-content:center;background:#fff;border-radius:10px;padding:6px 12px;height:64px;box-shadow:0 0 0 1px rgba(127,127,127,.28)';
  d.innerHTML = '<h3 style="font-size:15px;margin:0 0 4px">Como a sua assinatura aparece no documento</h3>' +
    (m.visual
      ? '<p class="sub" style="margin-bottom:10px">É esta a assinatura (e a rubrica) que vai nos próximos contratos. Os contratos já assinados não mudam.</p>' +
        '<div class="row row-wrap" style="gap:10px;margin-bottom:12px"><span style="' + papel + '"><img id="ct-mv-ass" src="' + esc(m.visual.assinatura) + '" alt="Sua assinatura" style="max-height:52px;max-width:230px"></span>' +
        (m.visual.rubrica ? '<span style="' + papel + '"><img src="' + esc(m.visual.rubrica) + '" alt="Sua rubrica" style="max-height:52px;max-width:90px"></span>' : '') + '</div>' +
        '<button type="button" class="btn btn-sm btn-ghost" id="ct-mv-trocar">Trocar a assinatura</button>'
      : '<p class="sub" style="margin-bottom:10px">Escolha a sua assinatura e a sua rubrica — uma vez só. Elas passam a aparecer dentro dos contratos que você assinar.</p>') +
    '<div id="ct-mv-escolha"' + (m.visual ? ' hidden' : '') + '><div id="ct-mv-av"></div><div class="row" style="margin-top:14px"><button type="button" class="btn" id="ct-mv-salvar">Salvar a minha assinatura</button></div></div>';
  card.appendChild(d);
  let av = null;
  const abre = function () {
    document.getElementById('ct-mv-escolha').hidden = false;
    if (av) return;
    ctCarregaScript('/js/assinatura-visual.js').then(function () { if (document.getElementById('ct-mv-av')) av = window.AssinaturaVisual.monta(document.getElementById('ct-mv-av'), { nome: m.nome || '' }); })
      .catch(function (e) { toast(e.message, true); });
  };
  const trocar = document.getElementById('ct-mv-trocar');
  if (trocar) trocar.addEventListener('click', function () { trocar.hidden = true; abre(); }); else abre();
  document.getElementById('ct-mv-salvar').addEventListener('click', async function () {
    if (!av) return;
    const b = this; b.disabled = true;
    try {
      await apiCm('ct_minha_visual', { body: await av.valor() });
      toast('Assinatura salva. Ela vale para os próximos contratos.');
      CT.minhaAberta = true; ctMinhaAssinatura();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  });
}
