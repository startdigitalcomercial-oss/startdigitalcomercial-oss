/* ============================================================
   PRÉ-QUALIFICAÇÃO INTELIGENTE — as telas (módulo Vagas)

   1. Na TRIAGEM: caixinha de seleção em cada cartão, o botão
      "Iniciar Pré-Qualificação", e o selo com nota/situação.
   2. Na GAVETA do candidato: a aba "Pré-qualificação" (nota,
      critérios, resumo, a conversa em sanfona, assumir a conversa).
   3. A página PRÉ-QUALIFICAÇÕES (perguntas por vaga + configurações).
   4. A página AGENDA (entrevistas com candidatos).

   Tudo se atualiza sozinho: a tela pergunta ao servidor a cada
   poucos segundos e só redesenha quando algo mudou.
   ============================================================ */
const PQ = { mapa: {}, ind: null, selo: '', sel: {}, parado: false, enviando: false, aba: 'perguntas', vagaId: '', agFiltro: 'proximas', gvTimer: null, gvMarca: '' };
const PQ_FUSO = 'America/Sao_Paulo';
const PQ_DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function pqPode() { const p = EU && EU.papel; return { operar: p === 'dono' || p === 'rh', configurar: p === 'dono' }; }
function pqNota(n) { return n === null || n === undefined ? '—' : Number(n).toFixed(1).replace('.', ','); }
function pqHora(iso) { return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: PQ_FUSO, hour: '2-digit', minute: '2-digit' }); }
function pqDia(iso) { return new Date(iso).toLocaleDateString('pt-BR', { timeZone: PQ_FUSO, day: '2-digit', month: '2-digit' }); }
function pqYmd(iso) { return new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10); }
function pqDiaLongo(iso) {
  const t = new Date(iso).toLocaleDateString('pt-BR', { timeZone: PQ_FUSO, weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

(function pqEstilo() {
  if (document.getElementById('pq-estilo')) return;
  const e = document.createElement('style'); e.id = 'pq-estilo';
  e.textContent =
    // cartão da Triagem
    '.pq-caixa{flex:none;display:grid;place-items:center;width:22px;height:22px;margin:-1px 4px 0 -3px;cursor:pointer}' +
    '.pq-caixa input{width:16px;height:16px;margin:0;cursor:pointer;accent-color:var(--accent)}' +
    '.pq-linha{display:flex;gap:4px;flex-wrap:wrap;margin-top:8px}.pq-linha:empty{display:none}' +
    '.pq-linha .tag svg{width:11px;height:11px;margin-right:3px;vertical-align:-1px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.tag.pq-neutra{background:var(--fill-2);color:var(--label-2)}' +
    '.pq-todos{border:0;background:transparent;color:var(--label-2);font:inherit;font-size:11.5px;cursor:pointer;padding:2px 4px;border-radius:6px}.pq-todos:hover{color:var(--label);background:var(--fill-2)}' +
    // barra de seleção
    '.pq-barra{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:55;display:flex;align-items:center;gap:12px;padding:10px 12px 10px 18px;border-radius:16px;background:var(--surface);border:1px solid var(--hairline-strong);box-shadow:var(--shadow-3);max-width:calc(100vw - 24px)}' +
    '.pq-barra b{font-size:14px;font-weight:600;white-space:nowrap}.pq-barra[hidden]{display:none}' +
    // modal
    '.pq-fundo{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.5);display:grid;place-items:center;padding:16px}' +
    '.pq-modal{width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);border:1px solid var(--hairline);border-radius:18px;padding:20px 22px;box-shadow:var(--shadow-3)}' +
    '.pq-modal h3{margin:0 0 4px;font-size:18px;font-weight:650;letter-spacing:-.015em}.pq-modal .sub{margin:0 0 14px}' +
    '.pq-modal .pe{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}' +
    // indicadores
    '.pq-inds{display:grid;grid-template-columns:repeat(auto-fit,minmax(138px,1fr));gap:10px;margin:18px 0 16px}' +
    '.pq-ind{background:var(--surface);border:1px solid var(--hairline);border-radius:14px;padding:13px 15px;min-width:0}' +
    '.pq-ind b{display:block;font-size:25px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--label)}.pq-ind span{font-size:12.5px;color:var(--label-2)}' +
    // perguntas
    '.pq-perg{display:grid;grid-template-columns:34px 1fr;gap:10px;padding:14px 0;border-top:1px solid var(--hairline)}.pq-perg:first-child{border-top:0}' +
    '.pq-perg.off{opacity:.55}.pq-ordem{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;color:var(--label-3);font-variant-numeric:tabular-nums}' +
    '.pq-ordem button,.pq-x{width:26px;height:24px;border-radius:7px;border:1px solid var(--hairline);background:transparent;color:var(--label-2);cursor:pointer;font-size:12px;line-height:1}' +
    '.pq-ordem button:hover,.pq-x:hover{border-color:var(--hairline-strong);color:var(--label)}.pq-ordem button:disabled{opacity:.3;cursor:default}' +
    '.pq-perg textarea,.pq-perg input[type=text]{width:100%}.pq-perg textarea{min-height:52px;resize:vertical}' +
    '.pq-opc{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:8px;font-size:13px;color:var(--label-2)}' +
    '.pq-opc label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}.pq-opc input[type=number]{width:62px;height:32px;padding:0 8px}' +
    '.pq-opc input[type=checkbox]{accent-color:var(--accent);width:15px;height:15px}' +
    // disponibilidade
    '.pq-disp{display:grid;grid-template-columns:118px 1fr;gap:8px 12px;align-items:center;font-size:14px}' +
    '.pq-disp .faixas{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}.pq-disp input[type=time]{width:112px;height:34px;padding:0 8px}' +
    '.pq-disp label{display:inline-flex;align-items:center;gap:8px;cursor:pointer}.pq-disp input[type=checkbox]{accent-color:var(--accent);width:15px;height:15px}' +
    '.pq-grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}' +
    '.pq-qr{display:block;width:230px;max-width:100%;margin:10px auto;border-radius:12px;background:#fff;padding:8px}' +
    // gaveta
    '.pq-topo{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.pq-nota{font-size:40px;font-weight:700;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums;color:var(--label)}' +
    '.pq-nota small{font-size:15px;font-weight:500;color:var(--label-3);letter-spacing:0}' +
    '.pq-crit{padding:11px 0;border-top:1px solid var(--hairline)}.pq-crit:first-child{border-top:0}' +
    '.pq-prog{height:8px;border-radius:999px;background:var(--fill-1);overflow:hidden;margin:10px 0 4px}.pq-prog i{display:block;height:100%;border-radius:999px;background:var(--accent);transition:width .4s}' +
    '.pq-etapa{display:flex;gap:10px;align-items:flex-start;justify-content:space-between;padding:9px 0;border-top:1px solid var(--hairline);font-size:13.5px}.pq-etapa:first-of-type{border-top:0}.pq-etapa .t{min-width:0}.pq-etapa .t small{display:block;color:var(--label-3);font-size:12px;margin-top:2px}.pq-etapa .tag{flex:0 0 auto}' +
    '.pq-liga{display:grid;gap:10px;font-size:14px}.pq-liga label{display:flex;gap:10px;align-items:flex-start;cursor:pointer}.pq-liga input{accent-color:var(--accent);width:16px;height:16px;margin-top:2px;flex:0 0 auto}.pq-liga small{display:block;color:var(--label-3);font-size:12.5px}' +
    '.pq-bloq{display:grid;grid-template-columns:150px 1fr auto;gap:8px;align-items:center;margin-bottom:8px}@media(max-width:560px){.pq-bloq{grid-template-columns:1fr auto}.pq-bloq input[type=text]{grid-column:1/-1}}' +
    '.pq-mon{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}.pq-mon div{background:var(--fill-1);border-radius:10px;padding:10px 12px;font-size:12.5px;color:var(--label-2)}.pq-mon b{display:block;font-size:20px;color:var(--label);font-variant-numeric:tabular-nums}' +
    '.pq-crit-cab{display:flex;gap:10px;align-items:baseline}.pq-crit-cab b{flex:1;font-size:14px;font-weight:600;line-height:1.35}' +
    '.pq-crit-nota{flex:none;font-weight:650;font-variant-numeric:tabular-nums;font-size:14px}.pq-crit p{margin:4px 0 0;font-size:13px;line-height:1.45;color:var(--label-2)}' +
    '.pq-lista{margin:6px 0 0;padding-left:18px;font-size:14px;line-height:1.5}' +
    '.pq-conv{margin-top:16px;border:1px solid var(--hairline);border-radius:14px;background:var(--surface)}' +
    '.pq-conv>summary{cursor:pointer;padding:13px 16px;font-weight:600;font-size:14px;list-style:none;display:flex;align-items:center;gap:8px}.pq-conv>summary::-webkit-details-marker{display:none}' +
    '.pq-conv>summary::before{content:"";width:7px;height:7px;border-right:2px solid var(--label-3);border-bottom:2px solid var(--label-3);transform:rotate(-45deg);transition:transform .15s}.pq-conv[open]>summary::before{transform:rotate(45deg)}' +
    '.pq-msgs{display:flex;flex-direction:column;gap:8px;padding:4px 14px 14px;max-height:420px;overflow-y:auto}' +
    '.pq-msg{max-width:84%;padding:8px 11px;border-radius:13px;font-size:13.5px;line-height:1.42;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--fill-2);color:var(--label);align-self:flex-start}' +
    '.pq-msg.nossa{align-self:flex-end;background:var(--accent-tint);}.pq-msg small{display:block;margin-top:3px;font-size:10.5px;color:var(--label-3)}' +
    '.pq-escreve{display:flex;gap:8px;padding:0 14px 14px;align-items:flex-end}.pq-escreve textarea{flex:1;min-height:42px;max-height:140px;resize:vertical}' +
    '.pq-acoes{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}' +
    // agenda
    '.pq-ag-dia{margin:20px 0 8px;font-size:13px;font-weight:600;color:var(--label-2)}' +
    '.pq-ev{display:grid;grid-template-columns:64px 1fr auto;gap:12px;align-items:center;padding:12px 14px;border:1px solid var(--hairline);border-radius:14px;background:var(--surface);margin-bottom:8px}' +
    '.pq-ev-h{font-size:17px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.01em}.pq-ev-h small{display:block;font-size:11.5px;font-weight:400;color:var(--label-3)}' +
    '.pq-ev-n{font-weight:600;font-size:14.5px;background:none;border:0;padding:0;color:var(--label);cursor:pointer;text-align:left;font-family:inherit}.pq-ev-n:hover{text-decoration:underline}' +
    '.pq-ev-s{font-size:12.5px;color:var(--label-2);margin-top:2px;overflow-wrap:anywhere}.pq-ev-b{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;align-items:center}' +
    '.pq-mini{height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--hairline);background:transparent;color:var(--label);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;white-space:nowrap}' +
    '.pq-mini:hover{border-color:var(--hairline-strong)}.pq-mini:disabled{opacity:.5;cursor:default}' +
    '.pq-barra[hidden],.pq-modal [hidden]{display:none!important}' +
    '@media (max-width:640px){.pq-ev{grid-template-columns:54px 1fr}.pq-ev-b{grid-column:1/-1;justify-content:flex-start}.pq-disp{grid-template-columns:1fr}.pq-msg{max-width:92%}.pq-barra{left:12px;right:12px;transform:none;justify-content:space-between}}';
  document.head.appendChild(e);
})();

/* ---------------- modal simples ---------------- */
function pqModal(html) {
  pqFechaModal();
  const f = document.createElement('div');
  f.className = 'pq-fundo'; f.id = 'pq-fundo';
  f.innerHTML = '<div class="pq-modal" role="dialog" aria-modal="true">' + html + '</div>';
  f.addEventListener('mousedown', function (ev) { if (ev.target === f) pqFechaModal(); });
  document.body.appendChild(f);
  f.querySelectorAll('[data-fechar]').forEach(function (b) { b.addEventListener('click', pqFechaModal); });
  const foco = f.querySelector('input,select,textarea,button');
  if (foco) foco.focus();
  return f;
}
function pqFechaModal() { const f = document.getElementById('pq-fundo'); if (f) f.remove(); }
document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') pqFechaModal(); });

/* ============================================================
   1. TRIAGEM — selo no cartão, seleção e início
   ============================================================ */
const PQ_RELOGIO = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.6V12l2.8 1.8"/></svg>';
const PQ_AVISO = '<svg viewBox="0 0 24 24"><path d="M12 4.4 3.2 18.8h17.6z"/><path d="M12 10.2v3.6M12 16.6v.2"/></svg>';
const PQ_COR = { andamento: 'tag-azul', agendando: 'tag-azul', agendada: 'tag-verde', pre_qualificado: 'tag-verde', revisao: 'tag-ambar', erro: 'tag-vermelho' };

function pqSelos(m) {
  if (!m) return '';
  const t = [];
  if (m.nota !== null && m.nota !== undefined) t.push('<span class="tag ' + (m.resultado === 'recomendado' ? 'tag-verde' : 'tag-ambar') + '" title="Nota da pré-qualificação">Nota ' + pqNota(m.nota) + '</span>');
  const texto = m.situacao === 'agendada' && m.entrevista ? 'Entrevista ' + pqDia(m.entrevista) + ' ' + pqHora(m.entrevista) : m.rotulo;
  t.push('<span class="tag ' + (PQ_COR[m.situacao] || 'pq-neutra') + '">' + (m.situacao === 'agendada' ? PQ_RELOGIO : '') + esc(texto) + '</span>');
  if (m.modo === 'manual' && m.id) t.push('<span class="tag tag-roxo">Atendimento manual</span>');
  if (m.atencao) t.push('<span class="tag tag-ambar" title="Essa conversa precisa de um olhar">' + PQ_AVISO + 'Atenção</span>');
  return t.join('');
}
// pode marcar para iniciar? (só quem está na etapa Triagem e sem conversa aberta)
function pqPodeMarcar(c) {
  if (!pqPode().operar || c.stage_key !== 'triagem') return false;
  const m = PQ.mapa[c.id];
  return !m || ['sem_resposta', 'erro', 'fim', 'desistiu'].indexOf(m.situacao) >= 0;
}
// chamado pelo cartao() do quadro
function pqCartao(c) {
  const marca = pqPodeMarcar(c);
  if (!marca && PQ.sel[c.id]) delete PQ.sel[c.id];
  return {
    caixa: marca ? '<label class="pq-caixa" title="Selecionar para a pré-qualificação"><input type="checkbox" data-pq-sel="' + c.id + '"' + (PQ.sel[c.id] ? ' checked' : '') + ' aria-label="Selecionar ' + esc(c.name) + '"></label>' : '',
    linha: '<div class="pq-linha" data-pq="' + c.id + '">' + pqSelos(PQ.mapa[c.id]) + '</div>'
  };
}
// chamado depois que o quadro é desenhado
function pqLigaQuadro() {
  document.querySelectorAll('#board input[data-pq-sel]').forEach(function (cx) {
    cx.addEventListener('change', function () {
      if (cx.checked) PQ.sel[cx.dataset.pqSel] = 1; else delete PQ.sel[cx.dataset.pqSel];
      pqBarra();
    });
  });
  const cab = document.querySelector('#board .coluna[data-stage="triagem"] .coluna-cab');
  if (cab && document.querySelector('#board .coluna[data-stage="triagem"] input[data-pq-sel]')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pq-todos'; b.textContent = 'Selecionar';
    b.title = 'Seleciona os candidatos desta lista (até 30 por vez)';
    b.addEventListener('click', function () {
      const caixas = Array.prototype.slice.call(document.querySelectorAll('#board .coluna[data-stage="triagem"] input[data-pq-sel]'));
      const todosMarcados = caixas.slice(0, 30).every(function (c) { return c.checked; });
      caixas.forEach(function (c, i) {
        c.checked = !todosMarcados && i < 30;
        if (c.checked) PQ.sel[c.dataset.pqSel] = 1; else delete PQ.sel[c.dataset.pqSel];
      });
      pqBarra();
    });
    cab.insertBefore(b, cab.querySelector('.qtd'));
  }
  pqBarra();
  pqLigaRelogio();
}
function pqSelecionados() {
  return Object.keys(PQ.sel).filter(function (id) { return (BOARD.candidates || []).some(function (c) { return c.id === id; }); });
}
function pqBarra() {
  let b = document.getElementById('pq-barra');
  if (!b) {
    b = document.createElement('div'); b.id = 'pq-barra'; b.className = 'pq-barra'; b.hidden = true;
    b.innerHTML = '<b id="pq-barra-n"></b><button class="btn btn-sm" id="pq-barra-ir">Iniciar Pré-Qualificação</button><button class="btn btn-sm btn-ghost" id="pq-barra-x">Limpar</button>';
    document.body.appendChild(b);
    b.querySelector('#pq-barra-ir').addEventListener('click', function () { pqIniciar(pqSelecionados()); });
    b.querySelector('#pq-barra-x').addEventListener('click', function () {
      PQ.sel = {};
      document.querySelectorAll('#board input[data-pq-sel]').forEach(function (c) { c.checked = false; });
      pqBarra();
    });
  }
  const n = pqSelecionados().length;
  b.hidden = !PQ.enviando && !(n > 0 && pqVisivel('triagem'));
  if (!PQ.enviando) b.querySelector('#pq-barra-n').textContent = n + (n === 1 ? ' selecionado' : ' selecionados');
}
// Inicia a conversa com um ou vários candidatos — uma conversa para cada um.
async function pqIniciar(ids) {
  if (!ids.length || PQ.enviando) return;
  if (ids.length > 30) return toast('Para proteger o número do WhatsApp, inicie até 30 candidatos por vez.', true);
  const nomes = ids.map(function (id) { return ((BOARD.candidates || []).find(function (c) { return c.id === id; }) || {}).name || 'candidato'; });
  if (!confirm(ids.length === 1 ? 'Iniciar a pré-qualificação com ' + nomes[0] + '?\n\nA Áurea vai chamar no WhatsApp agora.'
    : 'Iniciar a pré-qualificação com ' + ids.length + ' candidatos?\n\nA Áurea vai chamar cada um no WhatsApp, em conversas separadas.')) return;
  PQ.enviando = true;
  const barra = document.getElementById('pq-barra');
  const rotulo = barra ? barra.querySelector('#pq-barra-n') : null, botoes = barra ? barra.querySelectorAll('button') : [];
  botoes.forEach(function (b) { b.disabled = true; });
  const ok = [], fila = [], falhas = [];
  for (let i = 0; i < ids.length; i++) {
    if (rotulo) rotulo.textContent = 'Enviando ' + (i + 1) + ' de ' + ids.length + '…';
    try {
      const r = await api('pq_iniciar', { body: { candidate_id: ids[i] } });
      if (r.na_fila) fila.push(nomes[i]);
      else if (r.enviado === false) falhas.push(nomes[i] + ' — o WhatsApp não enviou (' + (r.erro_envio || 'falha') + ')');
      else ok.push(nomes[i]);
    } catch (e) { falhas.push(nomes[i] + ' — ' + e.message); }
    // um respiro entre um e outro: dezenas de mensagens no mesmo segundo é o que derruba número de WhatsApp
    if (i < ids.length - 1) await new Promise(function (r) { setTimeout(r, 2500); });
  }
  PQ.enviando = false; PQ.sel = {};
  botoes.forEach(function (b) { b.disabled = false; });
  await pqAtualiza(true);
  if (document.getElementById('board')) desenhaBoard();
  if (!falhas.length && !fila.length) return toast(ok.length === 1 ? 'Conversa iniciada com ' + ok[0].split(' ')[0] : ok.length + ' conversas iniciadas');
  pqModal('<h3>Pré-qualificação iniciada</h3><p class="sub">' + ok.length + ' conversa' + (ok.length === 1 ? '' : 's') + ' iniciada' + (ok.length === 1 ? '' : 's') + '.</p>' +
    (fila.length ? '<div class="alert alert-info" style="margin-bottom:10px"><strong>Na fila (' + fila.length + '):</strong> ' + esc(fila.join(', ')) + '. A pessoa já está em outra conversa; esta começa sozinha quando a outra terminar.</div>' : '') +
    (falhas.length ? '<div class="alert alert-erro"><strong>Não foi (' + falhas.length + '):</strong><br>' + falhas.map(esc).join('<br>') + '</div>' : '') +
    '<div class="pe"><button class="btn btn-sm" data-fechar>Fechar</button></div>');
}

// trocou de página: a barra de seleção só aparece na Triagem
(function () {
  const abas = document.getElementById('abas');
  if (abas) abas.addEventListener('click', function () { setTimeout(function () { if (document.getElementById('pq-barra')) pqBarra(); }, 0); });
})();

/* ---------------- tempo real (sem F5) ---------------- */
function pqVisivel(aba) { const s = document.querySelector('section[data-painel="' + aba + '"]'); return !!s && s.style.display !== 'none'; }
async function pqAtualiza(forca) {
  if (!TOKEN || PQ.parado) return;
  let r;
  try {
    const res = await fetch('/api/admin?action=pq_painel' + (PQ.selo && !forca ? '&selo=' + PQ.selo : ''), { headers: { Authorization: 'Bearer ' + TOKEN } });
    if (res.status === 401 || res.status === 403) { PQ.parado = true; return; }       // sem acesso: para de perguntar, em silêncio
    r = await res.json();
  } catch (e) { return; }
  if (!r || !r.ok || r.igual) return;
  const antes = PQ.mapa;
  PQ.mapa = r.mapa || {}; PQ.ind = r.indicadores || null; PQ.selo = r.selo || '';
  // pinta só o que mudou, sem redesenhar o quadro (ninguém perde o arrasto nem a rolagem)
  let precisaQuadro = false;
  document.querySelectorAll('#board .pq-linha[data-pq]').forEach(function (el) {
    const id = el.dataset.pq, novo = pqSelos(PQ.mapa[id]);
    if (el.innerHTML !== novo) el.innerHTML = novo;
    const c = (BOARD.candidates || []).find(function (x) { return x.id === id; });
    const tinhaCaixa = !!el.closest('.cartao').querySelector('.pq-caixa');
    if (c && pqPodeMarcar(c) !== tinhaCaixa) precisaQuadro = true;
    // a IA agendou: o candidato mudou de etapa lá no servidor
    if (c && c.stage_key === 'triagem' && PQ.mapa[id] && PQ.mapa[id].situacao === 'agendada' && !(antes[id] && antes[id].situacao === 'agendada')) precisaQuadro = 'servidor';
  });
  if (precisaQuadro && pqVisivel('triagem') && !document.querySelector('.cartao.arrastando')) {
    if (precisaQuadro === 'servidor') carregaBoard().catch(function () { }); else desenhaBoard();
  }
  pqPintaInds();
  if (pqVisivel('vgagenda') && !document.getElementById('pq-fundo')) pqAgCarrega(true);
}
function pqLigaRelogio() {
  if (PQ.relogio) return;
  PQ.relogio = setInterval(function () {
    if (document.hidden || PQ.enviando) return;
    if (pqVisivel('triagem') || pqVisivel('vgprequal') || pqVisivel('vgagenda') || document.getElementById('pq-gv')) pqAtualiza(false);
  }, 10000);
  pqAtualiza(true);
}

/* ============================================================
   2. GAVETA — aba "Pré-qualificação"
   ============================================================ */
function pqGavetaHtml() { return '<div id="pq-gv"><div class="loading-page">Carregando…</div></div>'; }
function pqGavetaLiga() {
  PQ.gvMarca = '';
  pqGvCarrega(true);
  clearInterval(PQ.gvTimer);
  PQ.gvTimer = setInterval(function () {
    if (!document.getElementById('pq-gv')) return clearInterval(PQ.gvTimer);
    if (!document.hidden) pqGvCarrega(false);
  }, 5000);
}
async function pqGvCarrega(primeira) {
  const alvo = document.getElementById('pq-gv');
  if (!alvo || !atualCand) return;
  const id = atualCand.candidate.id;
  let d;
  try { d = await api('pq_sessao', { params: { candidate_id: id } }); }
  catch (e) { if (primeira) alvo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  if (!document.getElementById('pq-gv') || !atualCand || atualCand.candidate.id !== id) return;
  d.mensagens = d.mensagens || [];
  const marca = JSON.stringify([d.sessao, d.mensagens.length]);
  if (marca === PQ.gvMarca) return;
  PQ.gvMarca = marca;
  // guarda o que a pessoa estava fazendo (texto digitado, sanfona aberta)
  const txt = alvo.querySelector('#pq-texto'), conv = alvo.querySelector('.pq-conv');
  const guardado = { texto: txt ? txt.value : '', foco: txt && document.activeElement === txt, aberta: conv ? conv.open : null };
  alvo.innerHTML = pqGvHtml(d);
  pqGvLiga(d, guardado);
}
function pqGvHtml(d) {
  const s = d.sessao, pode = pqPode();
  if (!s) {
    return '<div class="card"><h2>Pré-qualificação com IA</h2><p class="sub">Este candidato ainda não passou pela pré-qualificação. Ao iniciar, a Áurea chama no WhatsApp, conversa sobre a vaga e devolve uma nota de 0 a 10 explicada.</p>' +
      (pode.operar ? '<button class="btn btn-sm" id="pq-gv-iniciar">Iniciar Pré-Qualificação</button>' : '') + '</div>';
  }
  const a = s.avaliacao, aberta = ['andamento', 'agendando', 'fila'].indexOf(s.situacao) >= 0;
  let h = '<div class="card"><div class="pq-topo">';
  if (s.nota !== null) h += '<div class="pq-nota">' + pqNota(s.nota) + '<small> / 10</small></div>';
  h += '<div style="flex:1;min-width:180px"><div class="row row-wrap" style="gap:6px">' +
    '<span class="tag ' + (PQ_COR[s.situacao] || 'pq-neutra') + '">' + esc(s.rotulo) + '</span>' +
    (aberta || s.modo === 'manual' ? '<span class="tag ' + (s.modo === 'manual' ? 'tag-roxo' : 'pq-neutra') + '">' + (s.modo === 'manual' ? 'Atendimento manual' : 'IA ativa') + '</span>' : '') + '</div>' +
    '<div class="small muted" style="margin-top:6px">' + esc(s.vaga) + ' · nota mínima ' + pqNota(s.nota_minima) +
    (s.nota === null && s.perguntas ? ' · ' + s.respondidas + ' de ' + s.perguntas + ' perguntas respondidas' : '') + '</div>' +
    (s.entrevista ? '<div style="margin-top:6px;font-size:14px"><strong>Entrevista:</strong> ' + esc(s.entrevista.rotulo) + '</div>' : '') +
    (s.modo === 'manual' && s.assumida_por ? '<div class="small muted" style="margin-top:4px">Assumida por ' + esc(s.assumida_por) + '</div>' : '') +
    '</div></div>';
  if (s.nota !== null && a && (a.bloqueios || []).length && !a.impeditivo) h += '<p class="small muted" style="margin:10px 0 0">' + (s.resultado === 'recomendado' ? 'Recomendado para entrevista. ' : 'Encaminhado para a sua análise: ') + esc(a.bloqueios.join(' ')) + ' Nenhuma reprovação foi enviada.</p>';
  else if (s.nota !== null) h += '<p class="small muted" style="margin:10px 0 0">' + (s.resultado === 'recomendado' ? 'Recomendado para entrevista.' : (a && a.impeditivo ? 'Encaminhado para a sua análise por um ponto de atenção: ' + esc(a.impeditivo) + ' Nenhuma reprovação foi enviada.' : 'Abaixo da nota mínima: a decisão é do recrutador. Nenhuma reprovação foi enviada.')) + '</p>';
  if (s.erro) h += '<div class="alert alert-aviso" style="margin-top:12px">' + esc(s.erro) + '</div>';
  if (pode.operar) {
    h += '<div class="pq-acoes">';
    if (s.pode_reenviar || (s.erro && /^IA/.test(s.erro))) h += '<button class="btn btn-sm" data-pq-acao="reenviar">Tentar de novo</button>';
    if (s.pode_revisar) h += '<button class="btn btn-sm" data-pq-acao="agendar">Convidar para entrevista</button><button class="btn btn-sm btn-ghost" data-pq-acao="arquivar">Encerrar sem convite</button>';
    if (s.situacao !== 'fila' && s.situacao !== 'erro') h += s.modo === 'manual'
      ? '<button class="btn btn-sm btn-ghost" data-pq-acao="devolver">Devolver para a IA</button>'
      : '<button class="btn btn-sm btn-ghost" data-pq-acao="assumir">Assumir conversa</button>';
    if (aberta) h += '<button class="btn btn-sm btn-ghost" data-pq-acao="encerrar">Encerrar conversa</button>';
    if (!aberta) h += '<button class="btn btn-sm btn-ghost" id="pq-gv-iniciar">Iniciar nova pré-qualificação</button>';
    h += '</div>';
  }
  h += '</div>';
  h += pqEtapasHtml(s);
  if (a && (a.resumo || (a.criterios || []).length)) {
    h += '<div class="card"><h2>Resumo da IA</h2>' + (a.resumo ? '<p style="margin:0;font-size:14px;line-height:1.55">' + esc(a.resumo) + '</p>' : '');
    if ((a.pontos_fortes || []).length) h += '<h2 style="margin-top:16px">Pontos fortes</h2><ul class="pq-lista">' + a.pontos_fortes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if ((a.pontos_aprofundar || []).length) h += '<h2 style="margin-top:16px">Pontos para aprofundar na entrevista</h2><ul class="pq-lista">' + a.pontos_aprofundar.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    h += '</div><div class="card"><h2>Como a nota foi calculada</h2><p class="sub">Média das notas de cada pergunta, pelo peso. Só entram critérios profissionais da vaga.</p>' +
      (a.criterios || []).map(function (c) {
        return '<div class="pq-crit"><div class="pq-crit-cab"><b>' + esc(c.pergunta) + '</b><span class="pq-crit-nota">' + (c.conta === false || !c.peso ? '—' : pqNota(c.nota)) + '</span></div>' +
          '<p>' + (c.resposta ? '<strong>Resposta:</strong> ' + esc(c.resposta) + '<br>' : '') + esc(c.observacao || '') +
          ' <span style="color:var(--label-3)">· peso ' + c.peso + (c.peso ? '' : ' (não conta na nota)') + '</span></p></div>';
      }).join('') + '</div>';
  }
  h += '<details class="pq-conv"' + (s.modo === 'manual' ? ' open' : '') + '><summary>Conversa completa (' + d.mensagens.length + ' mensagen' + (d.mensagens.length === 1 ? 'm' : 's') + ')</summary><div class="pq-msgs" id="pq-msgs">' +
    (d.mensagens.length ? d.mensagens.map(function (m) {
      const quem = m.quem === 'candidato' ? 'Candidato' : (m.quem === 'humano' ? 'Recrutador' : 'Áurea (IA)');
      const au = m.tipo === 'audio' && m.audio ? m.audio : null, dur = au && au.segundos ? ' de ' + Math.floor(au.segundos / 60) + ':' + String(au.segundos % 60).padStart(2, '0') : '';
      const rot = au ? (au.estado === 'ok' ? 'Áudio' + dur + ' — transcrição' : (au.estado === 'transcrevendo' ? 'Áudio' + dur + ' — transcrevendo…' : 'Áudio' + dur + ' — não foi possível transcrever' + (au.erro ? ' (' + au.erro + ')' : ''))) : '';
      return '<div class="pq-msg' + (m.quem === 'candidato' ? '' : ' nossa') + '">' + (au ? '<small style="margin:0 0 4px">' + esc(rot) + '</small>' : '') + esc(m.texto) + '<small>' + quem + ' · ' + pqDia(m.em) + ' ' + pqHora(m.em) + '</small></div>';
    }).join('') : '<p class="small muted" style="margin:6px 2px">Nenhuma mensagem ainda.</p>') + '</div>' +
    (s.modo === 'manual' && pode.operar ? '<div class="pq-escreve"><textarea id="pq-texto" placeholder="Escreva para o candidato… (sai pelo WhatsApp de recrutamento)" maxlength="1500"></textarea><button class="btn btn-sm" id="pq-enviar">Enviar</button></div>' : '') +
    '</details>' +
    '<p class="small muted" style="margin:10px 2px 0">Iniciada por ' + esc(s.iniciada_por || '—') + ' em ' + dataBr(s.iniciada_em) + '.</p>';
  return h;
}
function pqGvLiga(d, guardado) {
  const alvo = document.getElementById('pq-gv'), s = d.sessao;
  const conv = alvo.querySelector('.pq-conv'), txt = alvo.querySelector('#pq-texto'), msgs = alvo.querySelector('#pq-msgs');
  if (conv && guardado && guardado.aberta !== null) conv.open = guardado.aberta || (s && s.modo === 'manual');
  if (txt && guardado) { txt.value = guardado.texto || ''; if (guardado.foco) txt.focus(); }
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
  if (conv) conv.addEventListener('toggle', function () { if (conv.open && msgs) msgs.scrollTop = msgs.scrollHeight; });
  const ini = alvo.querySelector('#pq-gv-iniciar');
  if (ini) ini.addEventListener('click', async function () { await pqIniciar([atualCand.candidate.id]); PQ.gvMarca = ''; pqGvCarrega(false); });
  const fazer = async function (acao, corpo, pergunta, botao) {
    if (pergunta && !confirm(pergunta)) return;
    if (botao) botao.disabled = true;
    try { await api(acao, { body: corpo }); } catch (e) { toast(e.message, true); }
    PQ.gvMarca = ''; await pqGvCarrega(false); pqAtualiza(true);
  };
  alvo.querySelectorAll('[data-pq-acao]').forEach(function (b) {
    b.addEventListener('click', function () {
      const a = b.dataset.pqAcao;
      if (a === 'assumir') fazer('pq_assumir', { id: s.id }, 'Assumir a conversa?\n\nA IA para de responder a este candidato até você devolver.', b);
      if (a === 'devolver') fazer('pq_assumir', { id: s.id, devolver: true }, 'Devolver a conversa para a IA?\n\nEla volta a responder a partir da próxima mensagem do candidato.', b);
      if (a === 'reenviar') fazer('pq_reenviar', { id: s.id }, '', b);
      if (a === 'agendar') fazer('pq_revisar', { id: s.id, decisao: 'agendar' }, 'Convidar para a entrevista?\n\nA Áurea vai oferecer os horários livres pelo WhatsApp.', b);
      if (a === 'arquivar') fazer('pq_revisar', { id: s.id, decisao: 'encerrar' }, 'Encerrar sem convite?\n\nNenhuma mensagem é enviada ao candidato.', b);
      if (a === 'encerrar') fazer('pq_encerrar', { id: s.id }, 'Encerrar esta conversa?\n\nA IA não envia mais nada para este candidato.', b);
    });
  });
  const env = alvo.querySelector('#pq-enviar');
  if (env && txt) {
    const manda = async function () {
      const texto = txt.value.trim();
      if (!texto) return;
      env.disabled = true;
      try { await api('pq_enviar', { body: { id: s.id, texto: texto } }); txt.value = ''; }
      catch (e) { toast(e.message, true); }
      env.disabled = false; PQ.gvMarca = ''; await pqGvCarrega(false); const t2 = document.getElementById('pq-texto'); if (t2) t2.focus();
    };
    env.addEventListener('click', manda);
    txt.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) manda(); });
  }
}

/* ============================================================
   3. PÁGINA PRÉ-QUALIFICAÇÕES
   ============================================================ */
function pqPintaInds() {
  const el = document.getElementById('pq-inds');
  if (!el) return;
  const i = PQ.ind || {};
  const t = function (n, l) { return '<div class="pq-ind"><b>' + (n === undefined ? '—' : n) + '</b><span>' + l + '</span></div>'; };
  el.innerHTML = t(i.iniciadas, 'iniciadas') + t(i.andamento, 'em andamento') + t(i.pre_qualificados, 'pré-qualificados') + t(i.agendadas, 'entrevistas agendadas') + t(i.revisao, 'em revisão do recrutador') + t(i.sem_resposta, 'sem resposta');
}
async function carregaVgPrequal() {
  const el = document.getElementById('pq-pagina');
  if (!el) return;
  el.innerHTML = '<div class="pq-inds" id="pq-inds"></div>' +
    '<div class="segmented" style="margin-bottom:16px" id="pq-abas"><button data-pq-aba="perguntas">Perguntas por vaga</button><button data-pq-aba="config">Configurações</button></div>' +
    '<div id="pq-corpo"><div class="loading-page">Carregando…</div></div>';
  pqPintaInds(); pqLigaRelogio(); pqAtualiza(true);
  el.querySelectorAll('[data-pq-aba]').forEach(function (b) { b.addEventListener('click', function () { PQ.aba = b.dataset.pqAba; pqAbaDesenha(); }); });
  pqAbaDesenha();
}
function pqAbaDesenha() {
  document.querySelectorAll('#pq-abas button').forEach(function (b) { b.classList.toggle('on', b.dataset.pqAba === PQ.aba); });
  if (PQ.aba === 'config') pqConfig(); else pqPerguntas();
}
const pqSoDono = '<div class="alert alert-info" style="margin-bottom:14px">Você pode consultar. Só o Dono (administrador) altera estas configurações.</div>';

/* ---- perguntas por vaga ---- */
async function pqPerguntas() {
  const corpo = document.getElementById('pq-corpo');
  let vagas;
  try { vagas = (await api('pq_vagas')).vagas; } catch (e) { corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  if (!vagas.length) { corpo.innerHTML = '<div class="card"><p class="sub" style="margin:0">Cadastre uma vaga primeiro (menu Vagas).</p></div>'; return; }
  if (!vagas.some(function (v) { return v.id === PQ.vagaId; })) PQ.vagaId = (vagas.filter(function (v) { return v.ativa; })[0] || vagas[0]).id;
  corpo.innerHTML = '<div class="card"><div class="field" style="max-width:520px;margin:0"><label for="pq-vaga">Vaga</label><select id="pq-vaga">' +
    vagas.map(function (v) {
      return '<option value="' + v.id + '"' + (v.id === PQ.vagaId ? ' selected' : '') + '>' + esc(v.titulo) + (v.ativa ? '' : ' (fechada)') + ' — ' +
        (v.configurada ? v.perguntas + ' pergunta' + (v.perguntas === 1 ? '' : 's') + ' · nota mínima ' + pqNota(v.nota_minima) : 'usando o roteiro padrão') + '</option>';
    }).join('') + '</select></div></div><div id="pq-roteiro"><div class="loading-page">Carregando…</div></div>';
  document.getElementById('pq-vaga').addEventListener('change', function () { PQ.vagaId = this.value; pqRoteiro(); });
  pqRoteiro();
}
async function pqRoteiro() {
  const alvo = document.getElementById('pq-roteiro');
  let d;
  try { d = await api('pq_vaga', { params: { job_id: PQ.vagaId } }); } catch (e) { alvo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  const r = d.roteiro, pode = pqPode().configurar, tr = pode ? '' : ' disabled';
  PQ.perguntas = r.perguntas.map(function (p) { return Object.assign({}, p); });
  alvo.innerHTML = '<div class="card">' + (pode ? '' : pqSoDono) +
    (r.proprio ? '' : '<div class="alert alert-aviso" style="margin-bottom:14px">Esta vaga ainda não tem perguntas próprias: está usando o <strong>roteiro padrão</strong>' + (r.nome ? ' (' + esc(r.nome) + ')' : '') + '. Ao salvar, ela ganha um roteiro só dela — o padrão não é alterado.</div>') +
    '<div class="pq-grade"><div class="field" style="margin:0"><label for="pq-corte">Nota mínima para entrevista</label><input type="text" inputmode="decimal" id="pq-corte" value="' + pqNota(r.nota_minima) + '"' + tr + '>' +
    '<div class="hint">De 0 a 10. Abaixo disso o candidato fica em “Revisão do recrutador”.</div></div>' +
    '<div class="field" style="margin:0"><label>Situação</label><label style="display:flex;align-items:center;gap:8px;height:44px;font-weight:400;cursor:pointer"><input type="checkbox" id="pq-ativa"' + (r.ativa ? ' checked' : '') + tr + ' style="width:16px;height:16px;accent-color:var(--accent)"> Pré-qualificação ligada para esta vaga</label></div></div>' +
    '<div class="field" style="margin-top:14px"><label for="pq-instr">Instruções para a IA <span style="font-weight:400;color:var(--label-3)">(opcional)</span></label><textarea id="pq-instr" rows="3" maxlength="3000" placeholder="Ex.: valorize experiência em agência; a vaga é presencial em Praia Grande."' + tr + '>' + esc(r.instrucoes) + '</textarea></div>' +
    '<div class="field" style="margin-bottom:0"><label for="pq-abert">Primeira mensagem <span style="font-weight:400;color:var(--label-3)">(opcional)</span></label><textarea id="pq-abert" rows="3" maxlength="800" placeholder="Em branco, a Áurea abre com duas mensagens curtas: “Olá, {{primeiro_nome}}! Aqui é a Áurea, da Start Digital. Vi sua candidatura para a vaga de {{vaga}}.” e “A oportunidade ainda faz sentido para você?”"' + tr + '>' + esc(r.abertura) + '</textarea>' +
    '<div class="hint">Pode usar {{primeiro_nome}}, {{vaga}} e {{saudacao}} (bom dia/boa tarde/boa noite).</div></div></div>' +
    '<div class="card"><h2>Perguntas</h2><p class="sub">A IA faz uma pergunta curta por vez, na ordem, e só pede um complemento quando a resposta vem vaga. O ideal é de 3 a 5 perguntas obrigatórias: assim que elas são respondidas, ela para e avalia.</p>' +
    '<div id="pq-lista"></div>' + (pode ? '<div class="row row-wrap" style="margin-top:14px;justify-content:space-between"><button class="btn btn-sm btn-ghost" id="pq-add">+ Adicionar pergunta</button><button class="btn btn-sm" id="pq-salvar">Salvar</button></div>' : '') + '</div>';
  pqListaDesenha();
  if (!pode) return;
  document.getElementById('pq-add').addEventListener('click', function () {
    pqListaLe();
    if (PQ.perguntas.length >= 15) return toast('No máximo 15 perguntas.', true);
    PQ.perguntas.push({ id: '', pergunta: '', criterio: '', peso: 1, obrigatoria: true, ativa: true });
    pqListaDesenha();
    const ult = document.querySelectorAll('#pq-lista textarea'); if (ult.length) ult[ult.length - 1].focus();
  });
  document.getElementById('pq-salvar').addEventListener('click', async function () {
    pqListaLe();
    this.disabled = true;
    try {
      await api('pq_vaga_salvar', { body: { job_id: PQ.vagaId, nota_minima: document.getElementById('pq-corte').value, instrucoes: document.getElementById('pq-instr').value,
        abertura: document.getElementById('pq-abert').value, ativa: document.getElementById('pq-ativa').checked, perguntas: PQ.perguntas } });
      toast('Pré-qualificação da vaga salva');
      pqPerguntas();
    } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}
function pqListaDesenha() {
  const pode = pqPode().configurar, tr = pode ? '' : ' disabled', n = PQ.perguntas.length;
  document.getElementById('pq-lista').innerHTML = n ? PQ.perguntas.map(function (p, i) {
    return '<div class="pq-perg' + (p.ativa ? '' : ' off') + '" data-i="' + i + '"><div class="pq-ordem">' +
      (pode ? '<button type="button" data-sobe title="Subir" aria-label="Subir"' + (i === 0 ? ' disabled' : '') + '>↑</button>' : '') + '<span>' + (i + 1) + '</span>' +
      (pode ? '<button type="button" data-desce title="Descer" aria-label="Descer"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' : '') + '</div><div>' +
      '<textarea data-c="pergunta" maxlength="500" placeholder="A pergunta, do jeito que você faria"' + tr + '>' + esc(p.pergunta) + '</textarea>' +
      '<input type="text" data-c="criterio" maxlength="500" style="margin-top:6px" placeholder="O que avaliar na resposta (critério da nota)" value="' + esc(p.criterio) + '"' + tr + '>' +
      '<div class="pq-opc"><label>Peso <input type="number" data-c="peso" min="0" max="10" step="1" value="' + p.peso + '"' + tr + ' title="0 = não conta na nota"></label>' +
      '<label><input type="checkbox" data-c="obrigatoria"' + (p.obrigatoria ? ' checked' : '') + tr + '> Obrigatória</label>' +
      '<label><input type="checkbox" data-c="ativa"' + (p.ativa ? ' checked' : '') + tr + '> Ativa</label>' +
      (pode ? '<button type="button" class="pq-x" data-tira title="Excluir pergunta" aria-label="Excluir pergunta" style="margin-left:auto">✕</button>' : '') + '</div></div></div>';
  }).join('') : '<p class="sub" style="margin:0">Nenhuma pergunta ainda.</p>';
  if (!pode) return;
  document.querySelectorAll('#pq-lista .pq-perg').forEach(function (linha) {
    const i = Number(linha.dataset.i);
    const troca = function (j) { pqListaLe(); const x = PQ.perguntas[i]; PQ.perguntas[i] = PQ.perguntas[j]; PQ.perguntas[j] = x; pqListaDesenha(); };
    const s = linha.querySelector('[data-sobe]'), d = linha.querySelector('[data-desce]');
    if (s) s.addEventListener('click', function () { troca(i - 1); });
    if (d) d.addEventListener('click', function () { troca(i + 1); });
    linha.querySelector('[data-tira]').addEventListener('click', function () {
      pqListaLe();
      if (PQ.perguntas[i].pergunta && !confirm('Excluir esta pergunta?')) return;
      PQ.perguntas.splice(i, 1); pqListaDesenha();
    });
    linha.querySelector('[data-c="ativa"]').addEventListener('change', function () { linha.classList.toggle('off', !this.checked); });
  });
}
function pqListaLe() {
  document.querySelectorAll('#pq-lista .pq-perg').forEach(function (linha) {
    const p = PQ.perguntas[Number(linha.dataset.i)];
    if (!p) return;
    p.pergunta = linha.querySelector('[data-c="pergunta"]').value.trim();
    p.criterio = linha.querySelector('[data-c="criterio"]').value.trim();
    p.peso = Math.max(0, Math.min(10, Math.round(Number(linha.querySelector('[data-c="peso"]').value) || 0)));
    p.obrigatoria = linha.querySelector('[data-c="obrigatoria"]').checked;
    p.ativa = linha.querySelector('[data-c="ativa"]').checked;
  });
}

/* ---- configurações ---- */
// O PROGRESSO da pré-qualificação: em que etapa o candidato está (atualiza sozinho, junto com a ficha).
const PQ_ETAPA = { concluida: ['Concluída', 'tag-verde'], respondida: ['Respondida', 'tag-azul'], aguardando: ['Aguardando resposta', 'tag-ambar'], esclarecer: ['Precisa esclarecer', 'tag-ambar'], pendente: ['Pendente', 'pq-neutra'] };
function pqEtapasHtml(s) {
  if (!s.etapas || !s.progresso) return '';
  const g = s.progresso, pct = g.total ? Math.round(g.feitas / g.total * 100) : 0;
  return '<div class="card" id="pq-etapas"><h2>Pré-qualificação: ' + g.feitas + ' de ' + g.total + ' etapas concluídas</h2>' +
    '<div class="pq-prog" role="img" aria-label="' + pct + '% das etapas concluídas"><i style="width:' + pct + '%"></i></div>' +
    (g.obrigatorias_pendentes ? '<p class="small muted" style="margin:0 0 6px">' + g.obrigatorias_pendentes + (g.obrigatorias_pendentes === 1 ? ' pergunta obrigatória ainda sem resposta' : ' perguntas obrigatórias ainda sem resposta') + '. A entrevista só é agendada sozinha com todas respondidas.</p>' : '') +
    s.etapas.map(function (e) {
      const st = e.dispensada ? ['Não foi preciso', 'pq-neutra'] : (PQ_ETAPA[e.status] || PQ_ETAPA.pendente);
      return '<div class="pq-etapa"><div class="t">' + esc(e.titulo) + (e.obrigatoria ? '' : ' <span style="color:var(--label-3)">(opcional)</span>') +
        (e.resposta ? '<small>' + esc(e.resposta) + (e.nota !== null && e.nota !== undefined ? ' · nota ' + pqNota(e.nota) : '') + '</small>' : '') + '</div><span class="tag ' + st[1] + '">' + st[0] + '</span></div>';
    }).join('') + '</div>';
}
async function pqConfig() {
  const corpo = document.getElementById('pq-corpo');
  let d;
  try { d = await api('pq_config'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  const c = d.config, w = d.whatsapp, pode = d.pode_configurar, tr = pode ? '' : ' disabled';
  const num = function (id, rotulo, valor, min, max, dica) {
    return '<div class="field" style="margin:0"><label for="' + id + '">' + rotulo + '</label><input type="number" id="' + id + '" min="' + min + '" max="' + max + '" value="' + valor + '"' + tr + '>' + (dica ? '<div class="hint">' + dica + '</div>' : '') + '</div>';
  };
  corpo.innerHTML = (pode ? '' : pqSoDono) + (d.ia ? '' : '<div class="alert alert-erro" style="margin-bottom:14px">A inteligência artificial não está configurada neste servidor (falta a chave da Anthropic). Sem ela a pré-qualificação não inicia.</div>') +
    '<div class="card"><h2>WhatsApp de Recrutamento</h2><p class="sub">O número que conversa com os candidatos. Pode ser um número só de vagas, separado do WhatsApp principal do sistema.</p>' +
    '<div class="alert ' + (w.propria ? (w.estado && w.estado.conectada ? 'alert-ok' : 'alert-aviso') : 'alert-info') + '">' +
    (w.propria ? 'Número próprio de recrutamento: <strong>' + esc(w.instancia) + '</strong> — ' + (w.estado && w.estado.conectada ? 'conectado.' : 'ainda não conectado (leia o QR Code abaixo).')
      : (w.em_uso ? 'Usando o WhatsApp principal do sistema (<strong>' + esc(w.em_uso) + '</strong>). Nenhum número exclusivo de vagas foi conectado ainda.' : 'Nenhum WhatsApp conectado. Conecte um número abaixo, ou o principal em Ajustes → WhatsApp.')) + '</div>' +
    (pode ? '<div class="row row-wrap" style="margin-top:12px;align-items:flex-end"><div class="field" style="margin:0;flex:1;min-width:200px"><label for="pq-inst">Nome da conexão</label><input type="text" id="pq-inst" maxlength="40" value="' + esc(w.instancia || 'start-vagas') + '" placeholder="start-vagas"></div>' +
      '<button class="btn btn-sm" id="pq-conectar">' + (w.propria ? 'Gerar QR Code de novo' : 'Conectar número de recrutamento') + '</button>' +
      (w.propria ? '<button class="btn btn-sm btn-ghost" id="pq-principal">Voltar a usar o principal</button>' : '') + '</div>' : '') + '</div>' +
    '<div class="card" id="pq-agendamento"><h2>Agendamento</h2><p class="sub">A IA só oferece horários dentro destes períodos, que estejam livres na Agenda e que respeitem as regras abaixo. Ela <strong>nunca</strong> marca para o mesmo dia, nem para sábado, domingo ou data bloqueada. Horário de Brasília.</p><div class="pq-disp">' +
    [1, 2, 3, 4, 5].map(function (dia) {
      const f = (c.disponibilidade || {})[dia] || [], on = f.length > 0, f1 = f[0] || ['09:00', '12:00'], f2 = f[1] || ['', ''];
      return '<label><input type="checkbox" data-dia="' + dia + '"' + (on ? ' checked' : '') + tr + '> ' + PQ_DIAS[dia] + '</label><div class="faixas" data-faixas="' + dia + '">' +
        '<span><input type="time" data-f="0a" value="' + f1[0] + '"' + tr + ' aria-label="Início"> até <input type="time" data-f="0b" value="' + f1[1] + '"' + tr + ' aria-label="Fim"></span>' +
        '<span>e <input type="time" data-f="1a" value="' + f2[0] + '"' + tr + ' aria-label="Início do segundo período"> até <input type="time" data-f="1b" value="' + f2[1] + '"' + tr + ' aria-label="Fim do segundo período"></span></div>';
    }).join('') + '</div>' +
    '<div class="pq-grade" style="margin-top:18px"><div class="field" style="margin:0"><label for="pq-dur">Duração da entrevista</label><select id="pq-dur"' + tr + '>' +
    [15, 30, 45, 60].concat([15, 30, 45, 60].indexOf(c.duracao) < 0 ? [c.duracao] : []).map(function (m) { return '<option value="' + m + '"' + (m === c.duracao ? ' selected' : '') + '>' + m + ' minutos</option>'; }).join('') + '</select></div>' +
    '<div class="field" style="margin:0"><label for="pq-antec">Antecedência mínima</label><select id="pq-antec"' + tr + '>' + [1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (n === c.antecedencia_dias_uteis ? ' selected' : '') + '>A partir de ' + n + (n === 1 ? ' dia útil' : ' dias úteis') + '</option>'; }).join('') + '</select><div class="hint">Mesmo dia não existe: sexta + 1 dia útil = segunda.</div></div>' +
    '<div class="field" style="margin:0"><label for="pq-folga">Intervalo entre entrevistas</label><select id="pq-folga"' + tr + '>' + [0, 5, 10, 15, 20, 30, 45, 60].concat([0, 5, 10, 15, 20, 30, 45, 60].indexOf(c.intervalo_min) < 0 ? [c.intervalo_min] : []).map(function (n) { return '<option value="' + n + '"' + (n === c.intervalo_min ? ' selected' : '') + '>' + (n ? n + ' minutos' : 'Sem intervalo') + '</option>'; }).join('') + '</select></div>' +
    num('pq-opcoes', 'Horários oferecidos por vez', c.opcoes, 2, 5) + num('pq-dias', 'Agendar até quantos dias à frente', c.dias_a_frente, 1, 45) + '</div>' +
    '<h2 style="margin-top:20px">Datas bloqueadas</h2><p class="sub">Feriados, recessos, confraternizações, reuniões internas. Nesses dias a IA não oferece horário — e eles não contam como dia útil.</p>' +
    '<div id="pq-bloqs">' + (c.datas_bloqueadas || []).map(function (b) { return pqBloqHtml(b, tr); }).join('') + '</div>' +
    (pode ? '<button type="button" class="btn btn-sm btn-ghost" id="pq-bloq-mais">+ Bloquear uma data</button>' : ((c.datas_bloqueadas || []).length ? '' : '<p class="small muted" style="margin:0">Nenhuma data bloqueada.</p>')) +
    '<div class="field" style="margin:14px 0 0"><label for="pq-local">Onde é a entrevista <span style="font-weight:400;color:var(--label-3)">(vai na mensagem de confirmação)</span></label><input type="text" id="pq-local" maxlength="300" value="' + esc(c.local) + '" placeholder="Ex.: presencial, na Start Digital — Av. Exemplo, 100, Praia Grande"' + tr + '></div></div>' +
    '<div class="card"><h2>Quando o candidato não responde</h2><p class="sub">A IA manda um lembrete e, se o silêncio continuar, marca “Sem resposta”. Ela nunca fica insistindo.</p><div class="pq-grade">' +
    num('pq-fup', 'Lembrete depois de (horas)', c.followup_horas, 1, 168) + num('pq-fupn', 'Quantos lembretes', c.followups, 0, 2, '0 = nenhum') + num('pq-sem', '“Sem resposta” depois de mais (horas)', c.sem_resposta_horas, 1, 336) +
    num('pq-de', 'Lembretes a partir das (hora)', c.falar_de, 0, 23) + num('pq-ate', 'Lembretes até as (hora)', c.falar_ate, 1, 24) + '</div>' +
    '</div>' +
    '<div class="card" id="pq-comportamento"><h2>Comportamento da IA</h2><p class="sub">Quem controla o tempo e as travas é o sistema, não o texto da IA. Depois que o candidato escreve, ela espera em silêncio, mostra “digitando…” e só então responde.</p><div class="pq-grade">' +
    num('pq-et', 'Texto: espera antes de digitar (s)', c.espera_texto, 0, 60) + num('pq-dt', 'Texto: tempo “digitando…” (s)', c.digitacao_texto, 0, 30, 'A resposta sai aos <strong id="pq-soma-t">' + (c.espera_texto + c.digitacao_texto) + '</strong> segundos.') +
    num('pq-ea', 'Áudio: espera antes de digitar (s)', c.espera_audio, 0, 60) + num('pq-da', 'Áudio: tempo “digitando…” (s)', c.digitacao_audio, 0, 30, 'A resposta sai perto dos <strong id="pq-soma-a">' + (c.espera_audio + c.digitacao_audio) + '</strong> segundos.') +
    num('pq-fd', 'Entre mensagens: de (s)', c.fragmento_de, 0, 30) + num('pq-fa', 'Entre mensagens: até (s)', c.fragmento_ate, 0, 30, 'Sorteado a cada mensagem.') +
    '<div class="field" style="margin:0"><label for="pq-frag">Mensagens por resposta</label><select id="pq-frag"' + tr + '>' + [[1, 'Sempre uma só (sem fragmentar)'], [2, 'Até 2 mensagens curtas'], [3, 'Até 3 mensagens curtas']].map(function (o) { const at = c.fragmentar === false ? 1 : c.max_fragmentos; return '<option value="' + o[0] + '"' + (o[0] === at ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select><div class="hint">A IA decide quando vale a pena dividir.</div></div></div>' +
    '<div class="pq-liga" style="margin-top:18px">' +
      pqLiga('pq-l-audio', c.audio, tr, 'Interpretar áudios', d.transcricao && d.transcricao.pronta ? 'A IA ouve o áudio (transcrição por ' + esc(d.transcricao.servico === 'personalizado' ? 'serviço próprio' : d.transcricao.servico) + ') e responde ao conteúdo. O arquivo de áudio não é guardado: só a transcrição.' : '<span style="color:var(--red)">Falta configurar a chave do serviço de transcrição (variável TRANSCRICAO_API_KEY na Vercel).</span> Enquanto isso, a IA pede que o candidato escreva.') +
      pqLiga('pq-l-dup', c.anti_duplicadas, tr, 'Proteção contra mensagens duplicadas', 'A mesma mensagem recebida duas vezes é processada uma só, e a mesma frase não é enviada de novo por falha.') +
      pqLiga('pq-l-auto', c.agendamento_automatico, tr, 'Agendamento automático', 'Com todas as etapas obrigatórias respondidas, interesse confirmado e nota no mínimo, a IA oferece os horários. Desligado, quem combina é o recrutador.') +
      pqLiga('pq-l-obr', c.exigir_obrigatorias, tr, 'Exigir todas as etapas obrigatórias', 'Sem todas respondidas, ninguém é agendado sozinho: vai para a revisão do recrutador.') +
      '<label style="cursor:default"><input type="checkbox" checked disabled><span>Agendamento no mesmo dia: bloqueado<small>Regra fixa do sistema.</small></span></label>' +
      '<label style="cursor:default"><input type="checkbox" checked disabled><span>Agendamento em sábado e domingo: bloqueado<small>Regra fixa do sistema.</small></span></label>' +
    '</div>' +
    (pode ? '<div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn btn-sm" id="pq-cfg-salvar">Salvar configurações</button></div>' : '') + '</div>' +
    '<div class="card" id="pq-monitor"><div class="row row-wrap" style="justify-content:space-between;align-items:center;gap:10px"><h2 style="margin:0">Monitoramento</h2><button type="button" class="btn btn-sm btn-ghost" id="pq-mon-atualiza">Atualizar</button></div><p class="sub">O que aconteceu nos últimos 7 dias, para achar gargalo sem abrir conversa por conversa.</p><div id="pq-mon-corpo"><div class="loading-page">Carregando…</div></div></div>';
  pqMonitor();
  document.getElementById('pq-mon-atualiza').addEventListener('click', pqMonitor);
  if (!pode) return;
  const soma = function () { const v = function (id) { return Number(document.getElementById(id).value) || 0; }; document.getElementById('pq-soma-t').textContent = v('pq-et') + v('pq-dt'); document.getElementById('pq-soma-a').textContent = v('pq-ea') + v('pq-da'); };
  ['pq-et', 'pq-dt', 'pq-ea', 'pq-da'].forEach(function (id) { document.getElementById(id).addEventListener('input', soma); });
  const ligaBloq = function () { document.querySelectorAll('#pq-bloqs [data-bloq-x]').forEach(function (b) { b.onclick = function () { b.closest('.pq-bloq').remove(); }; }); };
  ligaBloq();
  document.getElementById('pq-bloq-mais').addEventListener('click', function () { document.getElementById('pq-bloqs').insertAdjacentHTML('beforeend', pqBloqHtml({ data: '', motivo: '' }, '')); ligaBloq(); });
  document.getElementById('pq-cfg-salvar').addEventListener('click', async function () {
    const disp = {};
    document.querySelectorAll('.pq-disp input[data-dia]').forEach(function (cx) {
      if (!cx.checked) return;
      const cx2 = document.querySelector('.pq-disp [data-faixas="' + cx.dataset.dia + '"]'), v = function (k) { return cx2.querySelector('[data-f="' + k + '"]').value; };
      const f = [];
      if (v('0a') && v('0b')) f.push([v('0a'), v('0b')]);
      if (v('1a') && v('1b')) f.push([v('1a'), v('1b')]);
      if (f.length) disp[cx.dataset.dia] = f;
    });
    const n = function (id) { return Number(document.getElementById(id).value); };
    this.disabled = true;
    try {
      const ligado = function (id) { return document.getElementById(id).checked; }, frag = n('pq-frag');
      const bloqs = Array.prototype.map.call(document.querySelectorAll('#pq-bloqs .pq-bloq'), function (l) { return { data: l.querySelector('input[type=date]').value, motivo: l.querySelector('input[type=text]').value }; }).filter(function (b) { return b.data; });
      await api('pq_config_salvar', { body: { disponibilidade: disp, duracao: n('pq-dur'), opcoes: n('pq-opcoes'), antecedencia_dias_uteis: n('pq-antec'), intervalo_min: n('pq-folga'), datas_bloqueadas: bloqs, dias_a_frente: n('pq-dias'), local: document.getElementById('pq-local').value,
        followup_horas: n('pq-fup'), followups: n('pq-fupn'), sem_resposta_horas: n('pq-sem'), falar_de: n('pq-de'), falar_ate: n('pq-ate'),
        espera_texto: n('pq-et'), digitacao_texto: n('pq-dt'), espera_audio: n('pq-ea'), digitacao_audio: n('pq-da'), fragmento_de: n('pq-fd'), fragmento_ate: n('pq-fa'), fragmentar: frag > 1, max_fragmentos: Math.max(1, frag),
        audio: ligado('pq-l-audio'), anti_duplicadas: ligado('pq-l-dup'), agendamento_automatico: ligado('pq-l-auto'), exigir_obrigatorias: ligado('pq-l-obr') } });
      toast('Configurações salvas');
    } catch (e) { toast(e.message, true); }
    this.disabled = false;
  });
  document.getElementById('pq-conectar').addEventListener('click', async function () {
    const nome = document.getElementById('pq-inst').value.trim();
    this.disabled = true;
    try {
      const r = await api('pq_whats_conectar', { body: { instancia: nome, recriar: w.propria && w.instancia === nome } });
      pqModal('<h3>Conectar o WhatsApp de Recrutamento</h3><p class="sub">No celular do número de vagas: WhatsApp → Aparelhos conectados → Conectar um aparelho, e aponte para o código.</p>' +
        (r.ja_conectada ? '<div class="alert alert-ok">Este número já está conectado.</div>' : (r.base64 ? '<img class="pq-qr" alt="QR Code para conectar o WhatsApp" src="' + esc(String(r.base64).indexOf('data:') === 0 ? r.base64 : 'data:image/png;base64,' + r.base64) + '">' : '<div class="alert alert-aviso">O servidor não devolveu o QR Code. Tente de novo em alguns segundos.</div>')) +
        (r.pairingCode ? '<p class="small muted" style="text-align:center;margin:0">Código de pareamento: <strong>' + esc(r.pairingCode) + '</strong></p>' : '') +
        (r.webhook_ok ? '' : '<div class="alert alert-aviso" style="margin-top:10px">Conectou, mas o aviso de mensagens recebidas não foi ligado' + (r.webhook_erro ? ' (' + esc(r.webhook_erro) + ')' : '') + '. Sem ele a IA não “ouve” as respostas.</div>') +
        '<div class="pe"><button class="btn btn-sm" data-fechar>Pronto</button></div>');
      document.querySelector('#pq-fundo [data-fechar]').addEventListener('click', pqConfig);
    } catch (e) { toast(e.message, true); }
    this.disabled = false;
  });
  const pr = document.getElementById('pq-principal');
  if (pr) pr.addEventListener('click', async function () {
    if (!confirm('Voltar a usar o WhatsApp principal do sistema para falar com os candidatos?')) return;
    try { await api('pq_whats_salvar', { body: { instancia: '' } }); toast('Usando o WhatsApp principal'); pqConfig(); } catch (e) { toast(e.message, true); }
  });
}

function pqLiga(id, ligado, tr, titulo, texto) { return '<label><input type="checkbox" id="' + id + '"' + (ligado ? ' checked' : '') + tr + '><span>' + titulo + '<small>' + texto + '</small></span></label>'; }
function pqBloqHtml(b, tr) {
  return '<div class="pq-bloq"><input type="date" value="' + esc(b.data || '') + '" aria-label="Data bloqueada"' + tr + '><input type="text" maxlength="80" value="' + esc(b.motivo || '') + '" placeholder="Motivo (feriado, recesso, reunião interna…)" aria-label="Motivo"' + tr + '>' +
    (tr ? '' : '<button type="button" class="btn btn-sm btn-ghost" data-bloq-x aria-label="Remover esta data">Remover</button>') + '</div>';
}
// O diário técnico: quantas vezes cada coisa aconteceu e as ocorrências mais recentes.
async function pqMonitor() {
  const alvo = document.getElementById('pq-mon-corpo');
  if (!alvo) return;
  let d;
  try { d = await api('pq_monitor'); } catch (e) { alvo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  if (!document.getElementById('pq-mon-corpo')) return;
  if (d.indisponivel) { alvo.innerHTML = '<p class="small muted" style="margin:0">O diário técnico ainda não está disponível neste servidor.</p>'; return; }
  const det = function (x) { const o = x.detalhe || {}; return Object.keys(o).filter(function (k) { return o[k] !== null && o[k] !== '' && typeof o[k] !== 'object'; }).map(function (k) { return k.replace(/_/g, ' ') + ': ' + o[k]; }).concat(Array.isArray(o.motivos) ? o.motivos : []).join(' · '); };
  alvo.innerHTML = '<div class="pq-mon">' + d.contagem.map(function (c) { return '<div><b>' + c.quantidade + '</b>' + esc(c.nome) + '</div>'; }).join('') + '</div>' +
    (d.recentes.length ? '<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:500;font-size:14px">Ver as ' + d.recentes.length + ' ocorrências mais recentes</summary><div style="overflow-x:auto;margin-top:10px"><table class="tbl" style="min-width:520px"><thead><tr><th>Quando</th><th>O quê</th><th>Candidato</th><th>Detalhe</th></tr></thead><tbody>' +
      d.recentes.map(function (x) { return '<tr><td style="white-space:nowrap">' + pqDia(x.em) + ' ' + pqHora(x.em) + '</td><td>' + esc(x.nome) + '</td><td>' + esc(x.candidato || '—') + '</td><td class="small muted">' + esc(det(x)) + '</td></tr>'; }).join('') + '</tbody></table></div></details>'
      : '<p class="small muted" style="margin:12px 0 0">Nenhuma ocorrência registrada nos últimos 7 dias.</p>');
}

/* ============================================================
   4. PÁGINA AGENDA (entrevistas)
   ============================================================ */
const PQ_ST = { agendada: ['Agendada', 'tag-verde'], realizada: ['Realizada', 'tag-azul'], nao_compareceu: ['Não compareceu', 'tag-vermelho'], cancelada: ['Cancelada', 'pq-neutra'], remarcada: ['Remarcada', 'pq-neutra'] };
async function carregaVgAgenda() {
  const el = document.getElementById('pq-agenda');
  if (!el) return;
  el.innerHTML = '<div class="row row-wrap" style="padding:18px 0 0;justify-content:space-between"><div class="segmented" id="pq-ag-f">' +
    '<button data-f="proximas">Próximas</button><button data-f="passadas">Anteriores</button><button data-f="todas">Todas</button></div>' +
    (pqPode().operar ? '<button class="btn btn-sm" id="pq-ag-novo">+ Agendar entrevista</button>' : '') + '</div>' +
    '<div id="pq-ag-lista"><div class="loading-page">Carregando…</div></div>' +
    '<p class="small muted" style="margin:18px 2px 40px">Esta é a agenda de entrevistas de candidatos. Ela já guarda o necessário para, no futuro, sincronizar com o Google Calendar — sem criar uma segunda agenda.</p>';
  el.querySelectorAll('#pq-ag-f button').forEach(function (b) { b.addEventListener('click', function () { PQ.agFiltro = b.dataset.f; pqAgDesenha(); }); });
  const novo = document.getElementById('pq-ag-novo');
  if (novo) novo.addEventListener('click', function () { pqAgModal(null); });
  pqLigaRelogio();
  await pqAgCarrega(false);
}
async function pqAgCarrega(quieto) {
  if (!document.getElementById('pq-ag-lista')) return;
  try { PQ.agenda = await api('pq_agenda'); }
  catch (e) { if (!quieto) document.getElementById('pq-ag-lista').innerHTML = '<div class="alert alert-erro" style="margin-top:16px">' + esc(e.message) + '</div>'; return; }
  pqAgDesenha();
}
function pqAgDesenha() {
  const alvo = document.getElementById('pq-ag-lista');
  if (!alvo || !PQ.agenda) return;
  document.querySelectorAll('#pq-ag-f button').forEach(function (b) { b.classList.toggle('on', b.dataset.f === PQ.agFiltro); });
  const agora = Date.now() - 3600000, pode = pqPode().operar;
  let evs = PQ.agenda.eventos.slice();
  if (PQ.agFiltro === 'proximas') evs = evs.filter(function (e) { return new Date(e.inicio).getTime() >= agora && e.status === 'agendada'; });
  if (PQ.agFiltro === 'passadas') evs = evs.filter(function (e) { return new Date(e.inicio).getTime() < agora || e.status !== 'agendada'; }).reverse();
  if (!evs.length) {
    alvo.innerHTML = '<div class="card" style="margin-top:16px"><p class="sub" style="margin:0">' + (PQ.agFiltro === 'proximas' ? 'Nenhuma entrevista marcada. Quando um candidato passa na pré-qualificação, a IA agenda aqui sozinha.' : 'Nada por aqui.') + '</p></div>';
    return;
  }
  let dia = '', h = '';
  evs.forEach(function (e) {
    const d = pqYmd(e.inicio);
    if (d !== dia) { dia = d; h += '<div class="pq-ag-dia">' + esc(pqDiaLongo(e.inicio)) + '</div>'; }
    const st = PQ_ST[e.status] || [e.status, 'pq-neutra'], passou = new Date(e.inicio).getTime() < Date.now();
    h += '<div class="pq-ev"><div class="pq-ev-h">' + pqHora(e.inicio) + '<small>' + e.duracao + ' min</small></div><div style="min-width:0">' +
      '<button class="pq-ev-n" data-cand="' + e.candidate_id + '">' + esc(e.candidato) + '</button>' +
      '<div class="pq-ev-s">' + esc(e.vaga || 'sem vaga') + (e.telefone ? ' · ' + esc(e.telefone) : '') + (e.responsavel ? ' · com ' + esc(e.responsavel) : '') + (e.origem === 'ia' ? ' · agendada pela IA' : '') + '</div>' +
      (e.observacoes ? '<div class="pq-ev-s">' + esc(e.observacoes) + '</div>' : '') + '</div><div class="pq-ev-b">' +
      (e.nota !== null ? '<span class="tag pq-neutra" title="Nota da pré-qualificação">Nota ' + pqNota(e.nota) + '</span>' : '') + '<span class="tag ' + st[1] + '">' + st[0] + '</span>' +
      (pode && e.status === 'agendada' ? (passou ? '<button class="pq-mini" data-ev="' + e.id + '" data-st="realizada">Realizada</button><button class="pq-mini" data-ev="' + e.id + '" data-st="nao_compareceu">Não compareceu</button>' : '') +
        '<button class="pq-mini" data-ev="' + e.id + '" data-editar>Alterar</button>' : '') + '</div></div>';
  });
  alvo.innerHTML = h;
  alvo.querySelectorAll('[data-cand]').forEach(function (b) { b.addEventListener('click', function () { abreCandidato(b.dataset.cand); }); });
  alvo.querySelectorAll('[data-st]').forEach(function (b) {
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await api('pq_entrevista_salvar', { body: { id: b.dataset.ev, status: b.dataset.st } }); toast('Entrevista atualizada'); } catch (e) { toast(e.message, true); }
      pqAgCarrega(true); pqAtualiza(true);
    });
  });
  alvo.querySelectorAll('[data-editar]').forEach(function (b) {
    b.addEventListener('click', function () { pqAgModal(PQ.agenda.eventos.find(function (e) { return e.id === b.dataset.ev; })); });
  });
}
// horários livres agrupados por dia, para o seletor
function pqHorariosHtml(livres, atual) {
  const dias = {};
  livres.forEach(function (h) { (dias[pqYmd(h)] = dias[pqYmd(h)] || []).push(h); });
  return '<option value="">' + (atual ? 'Manter ' + pqDia(atual) + ' às ' + pqHora(atual) : 'Escolha um horário livre…') + '</option>' + Object.keys(dias).sort().map(function (d) {
    return '<optgroup label="' + esc(pqDiaLongo(dias[d][0])) + '">' + dias[d].map(function (h) { return '<option value="' + h + '">' + pqHora(h) + '</option>'; }).join('') + '</optgroup>';
  }).join('');
}
async function pqAgModal(ev) {
  const livres = (PQ.agenda && PQ.agenda.livres) || [];
  let candidatos = '';
  if (!ev) {
    if (!(BOARD.candidates || []).length) { try { BOARD = await api('board'); } catch (e) { return toast(e.message, true); } }
    candidatos = '<div class="field"><label for="pq-ev-cand">Candidato</label><select id="pq-ev-cand"><option value="">Escolha…</option>' +
      BOARD.candidates.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + (c.role_applied ? ' — ' + esc(c.role_applied) : '') + '</option>';
      }).join('') + '</select></div>';
  }
  const f = pqModal('<h3>' + (ev ? 'Alterar entrevista' : 'Agendar entrevista') + '</h3><p class="sub">' + (ev ? esc(ev.candidato) + ' · ' + esc(ev.rotulo) : 'A duração é de ' + ((PQ.agenda && PQ.agenda.duracao) || 30) + ' minutos.') + '</p>' + candidatos +
    '<div class="field"><label for="pq-ev-h">' + (ev ? 'Novo horário' : 'Horário') + '</label><select id="pq-ev-h">' + pqHorariosHtml(livres, ev && ev.inicio) + '</select>' +
    (livres.length ? '' : '<div class="hint">Sem horário livre. Confira a disponibilidade em Pré-Qualificações → Configurações.</div>') + '</div>' +
    '<div class="field"><label for="pq-ev-obs">Observações</label><textarea id="pq-ev-obs" rows="2" maxlength="1500">' + esc(ev ? ev.observacoes : '') + '</textarea></div>' +
    (ev ? '<div class="alert alert-info">Ao mudar o horário por aqui, avise o candidato: o sistema não manda mensagem automática nesta alteração.</div>' : '') +
    '<div class="pe">' + (ev ? '<button class="btn btn-sm btn-danger" id="pq-ev-cancelar" style="margin-right:auto">Cancelar entrevista</button>' : '') +
    '<button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="pq-ev-ok">Salvar</button></div>');
  const salva = async function (corpo, botao) {
    botao.disabled = true;
    try { await api('pq_entrevista_salvar', { body: corpo }); pqFechaModal(); toast('Agenda atualizada'); await pqAgCarrega(true); pqAtualiza(true); }
    catch (e) { toast(e.message, true); botao.disabled = false; }
  };
  f.querySelector('#pq-ev-ok').addEventListener('click', function () {
    const h = f.querySelector('#pq-ev-h').value, obs = f.querySelector('#pq-ev-obs').value;
    if (ev) return salva(Object.assign({ id: ev.id, observacoes: obs }, h ? { inicio: h } : {}), this);
    const cand = f.querySelector('#pq-ev-cand').value;
    if (!cand) return toast('Escolha o candidato.', true);
    if (!h) return toast('Escolha o horário.', true);
    salva({ candidate_id: cand, inicio: h, observacoes: obs }, this);
  });
  const canc = f.querySelector('#pq-ev-cancelar');
  if (canc) canc.addEventListener('click', function () {
    if (confirm('Cancelar esta entrevista?\n\nO horário volta a ficar livre. Avise o candidato.')) salva({ id: ev.id, status: 'cancelada' }, this);
  });
}
