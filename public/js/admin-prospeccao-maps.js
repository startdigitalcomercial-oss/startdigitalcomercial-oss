/* ============================================================
   PROSPECÇÃO — GERAR LISTA PELO GOOGLE MAPS (via Apify)
   ------------------------------------------------------------
   A janela onde a pessoa diz o que procurar e onde, vê quanto do
   crédito do Apify já foi usado no mês e uma estimativa do custo,
   e acompanha a pesquisa até os locais entrarem na lista.
   A pesquisa leva minutos e continua no Apify mesmo que a janela
   seja fechada: a lista fica como "Incompleta" e dá para retomar
   pelo botão "Acompanhar a pesquisa", dentro dela.
   Este arquivo é baixado só quando a opção é usada (veja prdGerar
   em admin-prospeccao-listas.js). A chave do Apify nunca passa
   por aqui: quem fala com o Apify é o servidor.
   ============================================================ */
const PRM = { vigia: null };

(function prmEstilo() {
  if (document.getElementById('prm-estilo')) return;
  const e = document.createElement('style'); e.id = 'prm-estilo';
  e.textContent =
    '.prm-conta{display:flex;gap:8px 18px;flex-wrap:wrap;align-items:baseline;padding:11px 14px;border:1px solid var(--hairline);border-radius:12px;background:var(--fill-1);font-size:13.5px;margin-bottom:14px}.prm-conta b{font-variant-numeric:tabular-nums}' +
    '.prm-est{font-size:13.5px;color:var(--label-2);margin:10px 0 0}.prm-est b{color:var(--label);font-variant-numeric:tabular-nums}' +
    '.prm-and{display:grid;gap:6px;padding:8px 0 2px}.prm-and .t{font-size:15px;font-weight:600}.prm-and .s{font-size:13.5px;color:var(--label-2);line-height:1.5}';
  document.head.appendChild(e);
})();

function prmUsd(n) { return 'US$ ' + Number(n).toFixed(2).replace('.', ','); }
function prmPara() { if (PRM.vigia) { clearTimeout(PRM.vigia); PRM.vigia = null; } }

/* ---------------- o pedido ---------------- */
function prmAbre(info) {
  prmPara();
  const c = info.conta, sobra = c && c.gasto_usd !== null && c.limite_usd !== null ? Math.max(0, c.limite_usd - c.gasto_usd) : null;
  const m = prModal('<h3>Lista pelo Google Maps</h3><p class="sub">O sistema pede a pesquisa ao Apify e traz os locais para uma lista. Só entra quem tem telefone; repetidos e bloqueados ficam de fora.</p>' +
    (c ? '<div class="prm-conta"><span>Apify neste mês: <b>' + (c.gasto_usd === null ? '—' : prmUsd(c.gasto_usd)) + '</b> usados' + (c.limite_usd === null ? '' : ' de <b>' + prmUsd(c.limite_usd) + '</b>') + '</span>' +
      (sobra === null ? '' : '<span>Restam <b>' + prmUsd(sobra) + '</b></span>') + '</div>'
      : '<div class="alert alert-aviso" style="margin-bottom:14px">' + esc(info.aviso || 'Não consegui consultar o uso da conta do Apify agora.') + '</div>') +
    '<div class="pr-duas"><div class="field"><label for="prm-termo">O que procurar</label><input type="text" id="prm-termo" maxlength="80" placeholder="Ex.: dentista"></div>' +
    '<div class="field"><label for="prm-onde">Onde (cidade e estado)</label><input type="text" id="prm-onde" maxlength="80" placeholder="Ex.: Santos, SP"></div>' +
    '<div class="field"><label for="prm-qtd">Quantos locais, no máximo</label><input type="number" id="prm-qtd" min="1" max="' + info.max_por_busca + '" value="' + info.padrao + '"><div class="hint">Até ' + info.max_por_busca + ' por pesquisa. O Apify cobra por local encontrado.</div></div>' +
    '<div class="field"><label for="prm-nome">Nome da lista</label><input type="text" id="prm-nome" maxlength="120"></div>' + prdSegmentoHtml('prm') + '</div>' +
    '<div class="prd-chips" style="margin-top:12px"><label><input type="checkbox" id="prm-email"> Buscar também e-mail e Instagram no site da empresa (o Apify cobra a mais por local)</label></div>' +
    '<p class="prm-est" id="prm-est"></p>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prm-ok">Pesquisar</button></div>', true);
  prdSegmentoLiga(m, 'prm');
  const q = function (s) { return m.querySelector(s); };
  let nomeMexido = false;
  const estima = function () {
    const n = Math.round(Number(q('#prm-qtd').value)), el = q('#prm-est');
    if (!(n >= 1 && n <= info.max_por_busca)) { el.textContent = ''; return; }
    const v = info.referencia.inicio + n * (info.referencia.local + (q('#prm-email').checked ? info.referencia.contatos : 0));
    el.innerHTML = 'Estimativa desta pesquisa: até cerca de <b>' + prmUsd(v) + '</b>. É uma referência; o valor cobrado de verdade aparece na lista quando terminar.' +
      (sobra !== null && v > sobra ? ' <strong style="color:var(--red,#e5484d)">Passa do que resta no mês (' + prmUsd(sobra) + '): o Apify pode parar no meio.</strong>' : '');
  };
  const sugere = function () { if (nomeMexido) return; const t = q('#prm-termo').value.trim(), o = q('#prm-onde').value.trim(); q('#prm-nome').value = t ? (t.charAt(0).toUpperCase() + t.slice(1) + (o ? ' — ' + o : '')) : ''; };
  q('#prm-nome').addEventListener('input', function () { nomeMexido = true; });
  ['#prm-termo', '#prm-onde'].forEach(function (s) { q(s).addEventListener('input', sugere); });
  q('#prm-qtd').addEventListener('input', estima); q('#prm-email').addEventListener('change', estima);
  estima();
  q('#prm-ok').addEventListener('click', async function () {
    const termo = q('#prm-termo').value.trim(), onde = q('#prm-onde').value.trim(), qtd = Math.round(Number(q('#prm-qtd').value)), nome = q('#prm-nome').value.trim(), seg = prdSegmentoLe(m, 'prm');
    if (termo.length < 2) return toast('Escreva o que procurar (ex.: dentista).', true);
    if (onde.length < 2) return toast('Escreva a cidade (ex.: Santos, SP).', true);
    if (!(qtd >= 1 && qtd <= info.max_por_busca)) return toast('Escolha de 1 a ' + info.max_por_busca + ' locais.', true);
    if (!nome) return toast('Dê um nome para a lista.', true);
    if (seg.erro) return toast(seg.erro, true);
    this.disabled = true; this.textContent = 'Pedindo ao Apify…';
    try {
      const r = await apiCm('pr_maps_iniciar', { body: Object.assign({ termo: termo, onde: onde, quantidade: qtd, com_email: q('#prm-email').checked, nome: nome }, seg) });
      await prEu(true);
      prmAcompanha(r.id, nome);
    } catch (e) { toast(e.message, true); this.disabled = false; this.textContent = 'Pesquisar'; }
  });
}

/* ---------------- o acompanhamento ---------------- */
function prmAcompanha(id, nome) {
  prmPara();
  const m = prModal('<h3>' + esc(nome) + '</h3><div class="prm-and"><div class="prd-prog"><i id="prm-barra" style="width:6%"></i></div><div class="t" id="prm-t">Pesquisando no Google Maps…</div>' +
    '<div class="s" id="prm-s">Costuma levar de 1 a 5 minutos. Pode fechar esta janela: a pesquisa continua e a lista fica como "Incompleta" até você voltar nela.</div></div>' +
    '<div class="pe"><button class="pr-mini perigo" id="prm-parar">Parar a pesquisa</button><span style="flex:1"></span><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>');
  const q = function (s) { return m.querySelector(s); };
  let voltas = 0;
  const termina = function (e) {
    prmPara();
    prFechaModal();
    const r = e.resumo || {};
    toast(e.falha ? 'A pesquisa terminou com aviso. Veja na lista.' : 'Lista pronta: ' + ((r.novos || 0) + (r.existentes || 0)) + ' contatos com telefone.', !!e.falha);
    PRD.aba = 'listas'; PRD.lf = { busca: '', pagina: 1 }; PRD.lsel = {};
    prdListaAbre(id, true);
  };
  const pergunta = async function () {
    PRM.vigia = null;
    if (!document.body.contains(m)) { if (PRD.aba === 'listas') prDisparosAtualiza(); return; }          // a janela foi fechada: a pesquisa segue no Apify
    let e;
    try { e = await apiCm('pr_maps_estado', { body: { lista_id: id } }); }
    catch (x) { if (document.body.contains(m)) { q('#prm-s').textContent = x.message; PRM.vigia = setTimeout(pergunta, 6000); } return; }
    if (!document.body.contains(m)) return;
    voltas++;
    if (e.fase === 'pronta') return termina(e);
    if (e.fase === 'importando') {
      q('#prm-parar').hidden = true;
      q('#prm-t').textContent = 'Trazendo os locais para a lista…';
      q('#prm-s').textContent = e.importados + (e.total ? ' de ' + e.total : '') + ' locais conferidos.' + (e.aviso ? ' ' + e.aviso : '');
      q('#prm-barra').style.width = (e.total ? Math.max(8, Math.round(e.importados / e.total * 100)) : 50) + '%';
      PRM.vigia = setTimeout(pergunta, 600);                                    // cada pergunta traz mais uma página
      return;
    }
    q('#prm-barra').style.width = Math.min(60, 6 + voltas * 3) + '%';
    if (e.aviso) q('#prm-s').textContent = e.aviso;
    PRM.vigia = setTimeout(pergunta, 4000);
  };
  q('#prm-parar').addEventListener('click', async function () {
    if (!confirm('Parar a pesquisa?\n\nO que o Apify já encontrou entra na lista (e é cobrado). O restante não é pesquisado.')) return;
    this.disabled = true;
    try { await apiCm('pr_maps_cancelar', { body: { lista_id: id } }); q('#prm-t').textContent = 'Parando a pesquisa…'; }
    catch (e) { toast(e.message, true); this.disabled = false; }
  });
  PRM.vigia = setTimeout(pergunta, 1500);
}
