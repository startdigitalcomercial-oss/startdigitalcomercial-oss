/* ============================================================
   OPERAÇÃO (Start Intelligence) — parte 1

   Aqui moram: o que é comum a todas as telas da Operação (cartões de
   indicador, filtros, gráficos, a ficha do cliente e os formulários)
   e três telas: Performance Operacional, Gestores de tráfego e
   Lideranças. As outras (Head, Capacidade, Renovações, Churn,
   Clientes em risco e Fechamento semanal) estão em
   admin-operacao-gestao.js.

   Nenhum número é digitado ou calculado na tela: tudo chega pronto de
   /api/operacao, que remonta os indicadores a partir do histórico.
   Quem pode ver o quê também é decidido lá — a tela só mostra o que
   recebeu.

   Sobre as cores: cor nunca carrega a informação sozinha. Toda
   situação tem o nome escrito ao lado e todo gráfico tem legenda,
   valor ao passar o mouse e uma versão em tabela.
   ============================================================ */

let OPB = null;                 // a base: quem sou eu, gestores, líderes, produtos, motivos
let OP = null;                  // o que a Performance Operacional recebeu
let OPF = { periodo: 'mes', de: '', ate: '', lider_id: '', gestor_id: '', produto: '', nicho: '', closer: '', sdr: '', serie: 'semana' };
let OPG = null, OPG_ABERTO = null, OPG_DET = null, OPG_BUSCA = '', OPG_ST = '', OPG_LIDER = '';
let OPL = null;

const OP_CORES = {
  azul: 'var(--g-azul)', laranja: 'var(--g-laranja)', verdeagua: 'var(--g-verdeagua)',
  amarelo: 'var(--g-amarelo)', magenta: 'var(--g-magenta)', verde: 'var(--g-verde)',
  violeta: 'var(--g-violeta)', outros: 'var(--g-outros)'
};

async function apiOp(action, opts) {
  opts = opts || {};
  const qs = new URLSearchParams(Object.assign({ action: action }, opts.params || {}));
  const res = await fetch('/api/operacao?' + qs.toString(), {
    method: opts.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  if (res.status === 401) { sair(); throw new Error('sessao expirada'); }
  if (!data.ok) throw new Error(data.error || 'erro');
  return data;
}
async function opBase(forcar) { if (!OPB || forcar) OPB = await apiOp('op_base'); return OPB; }

function opCor(nome) { return OP_CORES[nome] || OP_CORES.azul; }
function opChave(t) {
  return String(t || '').normalize('NFD').replace(new RegExp('[' + String.fromCharCode(768) + '-' + String.fromCharCode(879) + ']', 'g'), '').toLowerCase().trim();
}

/* ---------------- os números subindo (usado também pela Agenda e pelo Comercial) ---------------- */
function opConta(el, ate) {
  const alvo = Number(ate) || 0;
  if (!el) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = alvo; return; }
  if (alvo === 0) { el.textContent = '0'; return; }
  const t0 = performance.now(), dur = 620;
  (function passo(agora) {
    const t = Math.min(1, (agora - t0) / dur), e = 1 - Math.pow(1 - t, 4);
    el.textContent = Math.round(alvo * e);
    if (t < 1) requestAnimationFrame(passo); else el.textContent = alvo;
  })(performance.now());
}
function opAnima(painel) {
  const raiz = document.getElementById(painel || 'painel-opdash');
  if (!raiz) return;
  raiz.querySelectorAll('.op-kpi .num, .op-sobe').forEach(function (el) { opConta(el, el.dataset.ate); });
  requestAnimationFrame(function () {
    raiz.querySelectorAll('.op-fita').forEach(function (f) { f.style.width = Math.max(Number(f.dataset.pct) || 0, 0) + '%'; });
  });
}

/* ============================================================
   O QUE É COMUM
   ============================================================ */
(function () {
  if (document.getElementById('si-css')) return;
  const st = document.createElement('style');
  st.id = 'si-css';
  st.textContent = [
    '.si-kpis{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(186px,1fr));margin-bottom:22px}',
    '.si-kpi{background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-card);padding:14px 16px 13px;position:relative;cursor:pointer;transition:border-color .18s}',
    '.si-kpi:hover,.si-kpi:focus-visible{border-color:var(--hairline-strong);outline:none}',
    '.si-kpi.parado{cursor:default}',
    '.si-kpi .rot{font-size:12.5px;color:var(--label-2);font-weight:500;padding-right:24px;line-height:1.3}',
    '.si-kpi .num{font-size:27px;font-weight:700;letter-spacing:-.03em;margin-top:6px;font-variant-numeric:tabular-nums;line-height:1.12;color:var(--label)}',
    '.si-kpi .num.ind{font-size:14px;font-weight:500;color:var(--label-3);letter-spacing:0;line-height:1.35;margin-top:9px}',
    '.si-kpi .pe{font-size:11.5px;color:var(--label-3);margin-top:4px;line-height:1.4}',
    '.si-delta{font-size:11.5px;color:var(--label-2);margin-top:5px;display:block}',
    '.si-delta i{font-style:normal;margin-right:3px;color:var(--label-3)}.si-delta.bom i{color:var(--green)}.si-delta.ruim i{color:var(--red)}',
    '.si-i{position:absolute;top:10px;right:10px;width:20px;height:20px;border-radius:50%;border:1px solid var(--hairline-strong);background:transparent;color:var(--label-3);font:600 11px/18px inherit;cursor:help;padding:0}',
    '.si-i:hover::after,.si-i:focus::after{content:attr(data-dica);position:absolute;right:-4px;top:26px;width:250px;max-width:72vw;background:var(--label);color:var(--canvas);font-weight:400;font-size:12px;line-height:1.45;text-align:left;padding:10px 12px;border-radius:10px;z-index:6;box-shadow:var(--shadow-2)}',
    '.si-heros{display:grid;gap:14px;grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:14px}@media(max-width:1180px){.si-heros{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '.si-kpi.si-hero{padding:18px 20px 16px;border-color:var(--hairline-strong);box-shadow:inset 0 3px 0 var(--accent)}',
    '.si-kpi.si-hero .rot{font-size:13.5px;color:var(--label);font-weight:600}.si-kpi.si-hero .num{font-size:46px;margin-top:8px;line-height:1.05}.si-kpi.si-hero .num.ind{font-size:15px;line-height:1.4;margin-top:14px}',
    '.si-kpi.si-hero .vis{margin-top:14px}.si-kpi.si-hero .pe{margin-top:8px;font-size:12px}',
    '.si-med{position:relative;height:8px;border-radius:999px;background:var(--fill-2)}.si-med i{position:absolute;left:0;top:0;bottom:0;border-radius:999px;min-width:3px}.si-med b{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:var(--label);border-radius:1px}',
    '.si-medleg{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--label-3);margin-top:9px;gap:4px 10px}.si-medleg>span{white-space:nowrap}',
    '.si-kpis.menor{grid-template-columns:repeat(auto-fit,minmax(168px,1fr))}.si-kpis.menor .num{font-size:22px}',
    '.si-gbar{display:grid;grid-template-columns:minmax(96px,34%) minmax(0,1fr) auto;gap:12px;align-items:center;width:100%;background:transparent;border:0;border-radius:8px;padding:7px 6px;margin:0 -6px;font:inherit;color:inherit;text-align:left;cursor:pointer}',
    '.si-gbar:hover,.si-gbar:focus-visible{background:var(--fill-1);outline:none}.si-gbar .n{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.si-gbar .n .si-bola{margin-right:8px}',
    '.si-gbar .t{position:relative;height:12px;border-radius:4px;background:var(--fill-1)}.si-gbar .t i{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:0 4px 4px 0;transition:width .6s cubic-bezier(.22,1,.36,1)}.si-gbar .t b{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--label);border-radius:1px}',
    '.si-gbar .v{font-size:12.5px;color:var(--label-2);white-space:nowrap;font-variant-numeric:tabular-nums;width:30px;text-align:right}.si-gbar.g .v{width:134px;text-align:left}.si-gbar .v b{color:var(--label);font-size:13.5px;font-weight:600}',
    '.si-seg{display:flex;gap:2px;height:14px;border-radius:5px;overflow:hidden}.si-seg i{min-width:4px}',
    '.si-pino{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:500;white-space:nowrap;background:var(--fill-1);color:var(--label-2)}',
    '.si-pino::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;flex:0 0 auto}',
    '.si-pino.verde{background:var(--green-tint);color:var(--green)}.si-pino.laranja{background:var(--orange-tint);color:var(--orange)}.si-pino.vermelho{background:var(--red-tint);color:var(--red)}',
    '.si-pino.azul{background:var(--blue-tint);color:var(--blue)}.si-pino.roxo{background:var(--purple-tint);color:var(--purple)}',
    '.si-sec{margin-bottom:14px}.si-sec h3{margin:0 0 4px;font-size:15.5px;letter-spacing:-.015em}.si-sec .sub{font-size:12.5px;color:var(--label-3);margin-bottom:14px}',
    '.si-grade{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(min(100%,296px),1fr));margin-bottom:18px}',
    '.si-gcard{background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-card);padding:16px;cursor:pointer;transition:border-color .18s;position:relative}',
    '.si-gcard:hover,.si-gcard:focus-visible{border-color:var(--hairline-strong);outline:none}',
    '.si-gcard .topo{display:flex;align-items:center;gap:9px;margin-bottom:10px;padding-right:56px}.si-gcard .topo b{font-size:15px;font-weight:600}',
    '.si-bola{width:10px;height:10px;border-radius:3px;flex:0 0 auto;display:inline-block}',
    '.si-gnum{font-size:26px;font-weight:700;letter-spacing:-.03em;font-variant-numeric:tabular-nums}.si-gnum span{font-size:13px;font-weight:400;color:var(--label-3);letter-spacing:0;margin-left:5px}',
    '.si-ocup{margin:8px 0 12px}.si-ocup .leg{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--label-2);margin-top:5px}',
    '.si-mini{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;font-size:12.5px;color:var(--label-2);margin:0}.si-mini div{display:flex;justify-content:space-between;gap:8px}.si-mini b{color:var(--label);font-weight:600;font-variant-numeric:tabular-nums}',
    '.si-ponte{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch}',
    '.si-ponte .p{background:var(--fill-1);border:0;border-radius:12px;padding:10px 14px;min-width:104px;text-align:left;font:inherit;color:inherit;cursor:pointer}',
    '.si-ponte .p:hover{background:var(--fill-2)}.si-ponte .p b{display:block;font-size:21px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.si-ponte .p span{font-size:11.5px;color:var(--label-2)}',
    '.si-ponte .p.forte{background:var(--surface);border:1px solid var(--hairline-strong)}.si-ponte .op{align-self:center;color:var(--label-3);font-size:18px;font-weight:500}',
    '.si-rola{overflow-x:auto;-webkit-overflow-scrolling:touch}.si-rola table{min-width:560px}',
    '.si-clic{cursor:pointer}.si-clic:hover td{background:var(--fill-1)}',
    '.si-graf{position:relative}.si-graf svg{width:100%;height:auto;display:block}',
    '.si-graf text{font-size:11px;fill:var(--label-3);font-family:inherit}.si-graf text.forte{fill:var(--label);font-weight:600;font-size:12px}',
    '.si-graf .grade{stroke:var(--hairline);stroke-width:1}.si-graf .mira{stroke:var(--label-3);stroke-width:1;stroke-dasharray:3 3;visibility:hidden}',
    '.si-tip{position:absolute;top:0;pointer-events:none;background:var(--label);color:var(--canvas);padding:6px 10px;border-radius:8px;font-size:12px;white-space:nowrap;transform:translate(-50%,0);display:none;z-index:3}',
    '.si-legenda{display:flex;flex-wrap:wrap;gap:14px;font-size:12.5px;color:var(--label-2);margin-bottom:8px}.si-legenda span{display:inline-flex;align-items:center;gap:6px}',
    '.si-acoes{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}',
    '.si-caixa{background:var(--fill-1);border-radius:12px;padding:16px;margin:12px 0}',
    '.si-dl{display:grid;grid-template-columns:minmax(120px,auto) 1fr;gap:7px 16px;font-size:13.5px;margin:0}.si-dl dt{color:var(--label-3)}.si-dl dd{margin:0}',
    '.si-linha-tempo{list-style:none;margin:0;padding:0}.si-linha-tempo li{padding:10px 0 10px 16px;border-left:2px solid var(--hairline);position:relative;font-size:13.5px}',
    '.si-linha-tempo li::before{content:"";position:absolute;left:-5px;top:15px;width:8px;height:8px;border-radius:50%;background:var(--label-3)}',
    '.si-linha-tempo .q{font-size:12px;color:var(--label-3)}',
    '.si-marca{display:flex;flex-wrap:wrap;gap:6px 14px}.si-marca label{display:inline-flex;align-items:center;gap:6px;font-size:13.5px;font-weight:400;margin:0;cursor:pointer}.si-marca input{margin:0}',
    '.im-linha{cursor:pointer}.im-linha.fora{display:none}.im-linha.marcada td{background:var(--fill-1)}.im-linha td:first-child{width:44px}',
    '.si-tres{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}.si-tres div{background:var(--fill-1);border-radius:10px;padding:10px 10px 9px;min-width:0}.si-tres b{display:block;font-size:19px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--label)}.si-tres span{display:block;font-size:11.5px;line-height:1.3;color:var(--label-2);margin-top:2px}',
    '.si-gacoes{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.si-link{background:none;border:0;padding:0;font:inherit;color:var(--accent);cursor:pointer;text-decoration:underline}',
    '.si-aviso{background:var(--orange-tint);border-radius:12px;padding:12px 14px;font-size:13.5px;margin-bottom:14px}',
    '.si-vazio{text-align:center;padding:40px 20px;color:var(--label-3);font-size:14px}',
    '.si-dois{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);margin-bottom:14px}.si-dois>*{min-width:0}.si-dois>.card{margin:0}@media(min-width:960px){.si-dois{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}',
    '.si-form{display:grid;gap:12px;grid-template-columns:1fr}@media(min-width:560px){.si-form{grid-template-columns:1fr 1fr}}.si-form .field{margin:0}.si-form .toda{grid-column:1/-1}',
    '@media(max-width:520px){.si-kpis{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}.si-kpi{padding:12px 12px 11px}.si-kpi .num{font-size:20px}.si-heros{gap:8px}.si-gbar.g{grid-template-columns:minmax(0,1fr) auto;row-gap:6px}.si-gbar.g .t{grid-column:1/-1;grid-row:2}.si-gbar.g .v{width:auto;text-align:right}.si-kpi.si-hero{padding:14px 14px 12px}.si-kpi.si-hero .num{font-size:32px}.si-i:hover::after,.si-i:focus::after{position:fixed;left:16px;right:16px;top:auto;bottom:16px;width:auto;max-width:none}}',
    '@media(prefers-reduced-motion:reduce){.si-kpi,.si-gcard{transition:none}}'
  ].join('\n');
  document.head.appendChild(st);
})();

function siNum(v) { return v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR'); }
function siPct(v) { return v === null || v === undefined ? '—' : String(v).replace('.', ',') + '%'; }
function siBRL(c) { return c === null || c === undefined ? '—' : (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function siData(d) { return d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '—'; }
function siCurta(d) { return d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) : '—'; }
function siTempo(dias) { if (dias === null || dias === undefined) return '—'; return dias < 45 ? dias + (dias === 1 ? ' dia' : ' dias') : Math.round(dias / 30) + ' meses'; }
function siValor(v, formato) { return formato === 'brl' ? siBRL(v) : (formato === 'pct' ? siPct(v) : (formato === 'saldo' && v > 0 ? '+' + siNum(v) : siNum(v))); }
// "1.234,56" → 123456 centavos; vazio → null; texto que não é número → NaN
function siCentavos(texto) {
  const t = String(texto || '').replace(/[R$\s]/g, '');
  if (!t) return null;
  const n = Number(t.indexOf(',') >= 0 ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
function siPino(cor, texto) { return '<span class="si-pino ' + cor + '">' + esc(texto) + '</span>'; }
const SI_ST_COR = { ativo: 'verde', onboarding: 'azul', suspenso: 'laranja', cancelado: '' };
const SI_SAUDE_COR = { saudavel: 'verde', atencao: 'laranja', critico: 'vermelho', cancelamento: 'roxo' };
function siStatus(c) { return siPino(SI_ST_COR[c.status] || '', c.status_nome || c.status); }
function siSaude(c) { return siPino(SI_SAUDE_COR[c.saude] || '', c.saude_nome || ((OPB && OPB.saude_nome) || {})[c.saude] || c.saude); }
function siProd(ch) { const p = ((OPB && OPB.produtos) || []).filter(function (x) { return x.chave === ch; })[0]; return p ? p.nome : ch; }
function siProdutos(lista) { return (lista || []).length ? lista.map(siProd).join(', ') : '—'; }
function siOpcoes(lista, atual, vazio) {
  return (vazio === undefined ? '' : '<option value="">' + esc(vazio) + '</option>') + (lista || []).map(function (o) {
    const v = typeof o === 'string' ? o : (o.id || o.chave), n = typeof o === 'string' ? o : o.nome;
    return '<option value="' + esc(v) + '"' + (String(atual || '') === String(v) ? ' selected' : '') + '>' + esc(n) + '</option>';
  }).join('');
}
function siCampo(rotulo, html, classe) { return '<div class="field' + (classe ? ' ' + classe : '') + '"><label>' + esc(rotulo) + '</label>' + html + '</div>'; }
function siV(id) { const e = document.getElementById(id); return e ? e.value : ''; }
function siMarcados(nome) { return Array.prototype.map.call(document.querySelectorAll('input[name="' + nome + '"]:checked'), function (x) { return x.value; }); }

/* A barra de ocupação: o tamanho é a porcentagem, a cor é a faixa e o NOME da faixa vai escrito. */
const SI_FAIXA_COR = { sobrecarga: 'var(--red)', limite: 'var(--orange)', saudavel: 'var(--green)', ociosa: 'var(--blue)', sem: 'var(--label-3)' };
function siOcupacao(ocup, faixa, faixaNome, direita) {
  return '<div class="si-ocup"><div class="op-trilho"><div class="op-fita" data-pct="' + Math.min(100, Number(ocup) || 0) + '" style="height:100%;border-radius:999px;width:0;background:' + (SI_FAIXA_COR[faixa] || SI_FAIXA_COR.sem) + ';transition:width .6s cubic-bezier(.22,1,.36,1)"></div></div>' +
    '<div class="leg"><span>' + (ocup === null || ocup === undefined ? 'Sem capacidade configurada' : '<b style="color:var(--label)">' + siPct(ocup) + '</b> · ' + esc(faixaNome || '')) + '</span><span>' + (direita || '') + '</span></div></div>';
}
function siBarras(lista, valorDe, textoDe) {
  const max = lista.reduce(function (m, x) { return Math.max(m, valorDe(x)); }, 0);
  if (!lista.length) return '<div class="si-vazio" style="padding:18px">Nada para mostrar neste período.</div>';
  return lista.map(function (x) {
    return '<div class="op-barra"><div class="topo" style="display:flex;justify-content:space-between;gap:10px;font-size:13.5px;margin-bottom:5px"><b style="font-weight:500">' + esc(x.nome || x.motivo || '—') + '</b><span>' + textoDe(x) + '</span></div>' +
      '<div class="op-trilho"><div class="op-fita" data-pct="' + (max ? Math.round(valorDe(x) / max * 100) : 0) + '" style="height:100%;border-radius:999px;width:0;background:var(--accent);transition:width .6s cubic-bezier(.22,1,.36,1)"></div></div></div>';
  }).join('');
}

/* ---------------- a gaveta (a mesma do resto do painel) ---------------- */
function siGaveta(titulo, sub, html) {
  document.getElementById('g-nome').textContent = titulo;
  document.getElementById('g-sub').textContent = sub || '';
  document.getElementById('g-corpo').innerHTML = html;
  document.getElementById('fundo').style.display = 'block';
  document.getElementById('gaveta').style.display = 'flex';
  document.getElementById('g-corpo').scrollTop = 0;
}
function siFecha() { if (typeof fechaGaveta === 'function') fechaGaveta(); }
// depois de qualquer mudança, a tela da Operação que estiver aberta é recarregada
function opRecarregaAtual() {
  const mapa = { opdash: 'carregaOpDash', opgestores: 'carregaOpGestores', oplider: 'carregaOpLider', ophead: 'carregaOpHead', opcap: 'carregaOpCap', oprenov: 'carregaOpRenov', opchurn: 'carregaOpChurn', oprisco: 'carregaOpRisco', opfecha: 'carregaOpFecha' };
  Object.keys(mapa).forEach(function (k) {
    const s = document.querySelector('section[data-painel="' + k + '"]');
    if (s && s.style.display !== 'none' && typeof window[mapa[k]] === 'function') window[mapa[k]]();
  });
}
function opVaiPara(aba) { const b = document.querySelector('#abas button[data-aba="' + aba + '"]'); if (b) b.click(); }
async function siEnvia(botao, action, body, certo) {
  if (botao) botao.disabled = true;
  try { const r = await apiOp(action, { body: body }); if (certo) toast(certo); return r; }
  catch (e) { toast(e.message, true); return null; }
  finally { if (botao) botao.disabled = false; }
}

/* ---------------- os filtros (uma linha só, acima dos gráficos) ---------------- */
const SI_PERIODOS = [['hoje', 'Hoje'], ['semana', 'Semana atual'], ['semana_ant', 'Semana anterior'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['mes', 'Mês atual'], ['mes_ant', 'Mês anterior'], ['trimestre', 'Trimestre'], ['ano', 'Ano'], ['custom', 'Período personalizado']];
function siFiltros(quais, o) {
  o = o || {};
  const tem = function (k) { return quais.indexOf(k) >= 0; }, sel = function (id, rot, html) { return '<select data-sif="' + id + '" aria-label="' + rot + '">' + html + '</select>'; };
  const gestores = (o.gestores || []).filter(function (g) { return !OPF.lider_id || g.lider_id === OPF.lider_id; });
  let h = '<div class="op-filtros" style="margin-bottom:16px">';
  if (tem('periodo')) {
    h += sel('periodo', 'Período', SI_PERIODOS.map(function (p) { return '<option value="' + p[0] + '"' + (OPF.periodo === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join(''));
    if (OPF.periodo === 'custom') h += '<input type="date" data-sif="de" aria-label="De" value="' + esc(OPF.de) + '"><input type="date" data-sif="ate" aria-label="Até" value="' + esc(OPF.ate) + '">';
  }
  if (tem('lider') && (o.lideres || []).length) h += sel('lider_id', 'Líder', siOpcoes(o.lideres, OPF.lider_id, 'Todos os líderes'));
  if (tem('gestor') && (o.gestores || []).length > 1) h += sel('gestor_id', 'Gestor', siOpcoes(gestores, OPF.gestor_id, 'Todos os gestores'));
  if (tem('produto') && (o.produtos || []).length) h += sel('produto', 'Produto', siOpcoes(o.produtos, OPF.produto, 'Todos os produtos'));
  if (tem('nicho') && (o.nichos || []).length) h += sel('nicho', 'Nicho', siOpcoes(o.nichos, OPF.nicho, 'Todos os nichos'));
  if (tem('closer') && (o.closers || []).length) h += sel('closer', 'Closer', siOpcoes(o.closers, OPF.closer, 'Todos os closers'));
  if (tem('sdr') && (o.sdrs || []).length) h += sel('sdr', 'SDR', siOpcoes(o.sdrs, OPF.sdr, 'Todos os SDRs'));
  if (['lider_id', 'gestor_id', 'produto', 'nicho', 'closer', 'sdr'].some(function (k) { return OPF[k]; })) h += '<button type="button" class="btn btn-sm btn-ghost" data-sif="limpa">Limpar filtros</button>';
  return h + '</div>';
}
function siLigaFiltros(raiz, recarrega) {
  raiz.querySelectorAll('[data-sif]').forEach(function (el) {
    const k = el.dataset.sif;
    if (k === 'limpa') { el.addEventListener('click', function () { ['lider_id', 'gestor_id', 'produto', 'nicho', 'closer', 'sdr'].forEach(function (x) { OPF[x] = ''; }); recarrega(); }); return; }
    el.addEventListener('change', function () {
      OPF[k] = el.value;
      if (k === 'lider_id') OPF.gestor_id = '';
      if (k === 'periodo' && el.value === 'custom' && !(OPF.de && OPF.ate)) { const h = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); OPF.de = h.slice(0, 8) + '01'; OPF.ate = h; }
      if ((k === 'de' || k === 'ate') && !(OPF.de && OPF.ate && OPF.de <= OPF.ate)) return;
      recarrega();
    });
  });
}
function siParams(extra) {
  const p = Object.assign({}, OPF, extra || {});
  if (p.periodo !== 'custom') { delete p.de; delete p.ate; }
  Object.keys(p).forEach(function (k) { if (p[k] === '' || p[k] === null || p[k] === undefined) delete p[k]; });
  return p;
}

/* ---------------- o cartão de indicador ---------------- */
function siCard(c, clicavel) {
  const ind = c.valor === null || c.valor === undefined;
  let delta = '';
  if (!ind && c.anterior !== null && c.anterior !== undefined) {
    const d = Math.round((c.valor - c.anterior) * 10) / 10;
    if (d === 0) delta = '<span class="si-delta"><i>=</i>igual ao período anterior</span>';
    else {
      const bom = c.bom ? ((d > 0) === (c.bom === 'sobe')) : null, tam = Math.abs(d);
      delta = '<span class="si-delta ' + (bom === null ? '' : (bom ? 'bom' : 'ruim')) + '"><i>' + (d > 0 ? '▲' : '▼') + '</i>' +
        (c.formato === 'brl' ? siBRL(tam) : (c.formato === 'pct' ? String(tam).replace('.', ',') + ' p.p.' : siNum(tam))) + (d > 0 ? ' a mais' : ' a menos') + ' que no período anterior</span>';
    }
  }
  return '<div class="si-kpi' + (clicavel ? '' : ' parado') + '"' + (clicavel ? ' role="button" tabindex="0" data-ind="' + esc(c.chave) + '" data-nome="' + esc(c.nome) + '"' : '') + '>' +
    '<div class="rot">' + esc(c.nome) + '</div>' +
    (ind ? '<div class="num ind">' + esc(c.indisponivel || 'Sem dados') + '</div>' : '<div class="num">' + siValor(c.valor, c.formato) + '</div>') + delta +
    (c.meta !== undefined && c.meta !== null && !ind ? '<div class="pe">Meta: ' + siPct(c.meta) + '</div>' : '') + (c.nota ? '<div class="pe">' + esc(c.nota) + '</div>' : '') +
    (c.dica ? '<button type="button" class="si-i" data-dica="' + esc(c.dica) + '" aria-label="Como é calculado: ' + esc(c.dica) + '">i</button>' : '') + '</div>';
}
function siLigaCards(raiz, abre) {
  raiz.querySelectorAll('.si-kpi[data-ind]').forEach(function (el) {   // (os destaques também são .si-kpi)
    const vai = function (ev) { if (ev.target.closest('.si-i')) return; abre(el.dataset.ind, el.dataset.nome); };
    el.addEventListener('click', vai);
    el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); vai(ev); } });
  });
}

/* ---------------- gráficos (SVG feito à mão; um eixo só) ---------------- */
function siTeto(max) {
  if (max <= 4) return 4;
  if (max <= 10) return 10;
  const pot = Math.pow(10, Math.floor(Math.log10(max)));
  return [1, 2, 5, 10].map(function (m) { return m * pot; }).filter(function (v) { return v >= max; })[0];
}
function siGrafLinha(pontos, unidade) {
  const W = 640, H = 196, ml = 34, mr = 44, mt = 16, mb = 26, n = pontos.length, vals = pontos.map(function (p) { return p.base; });
  const teto = siTeto(Math.max.apply(null, vals.concat([1]))), x = function (i) { return ml + (W - ml - mr) * (n === 1 ? .5 : i / (n - 1)); }, y = function (v) { return mt + (H - mt - mb) * (1 - v / teto); };
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Evolução da base de clientes ativos">';
  [0, teto / 2, teto].forEach(function (v) { s += '<line class="grade" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (ml - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + siNum(v) + '</text>'; });
  pontos.forEach(function (p, i) { if ((n - 1 - i) % 2 === 0) s += '<text x="' + x(i) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(p.rotulo) + '</text>'; });
  s += '<line class="mira" y1="' + mt + '" y2="' + (H - mb) + '"/>';
  s += '<polyline fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' + pontos.map(function (p, i) { return x(i) + ',' + y(p.base); }).join(' ') + '"/>';
  s += '<circle cx="' + x(n - 1) + '" cy="' + y(vals[n - 1]) + '" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/><text class="forte" x="' + (x(n - 1) + 9) + '" y="' + (y(vals[n - 1]) + 4) + '">' + siNum(vals[n - 1]) + '</text>';
  pontos.forEach(function (p, i) {
    const a = i === 0 ? ml : (x(i - 1) + x(i)) / 2, b = i === n - 1 ? W - mr : (x(i) + x(i + 1)) / 2;
    s += '<rect x="' + a + '" y="' + mt + '" width="' + (b - a) + '" height="' + (H - mt - mb) + '" fill="transparent" data-x="' + x(i) + '" data-t="' + esc((p.de === p.ate ? siCurta(p.de) : siCurta(p.de) + ' a ' + siCurta(p.ate)) + ': ' + siNum(p.base) + ' ' + unidade) + '"/>';
  });
  return '<div class="si-graf">' + s + '</svg><div class="si-tip"></div></div>';
}
function siBarraPath(x, y0, w, h, cima) {
  const r = Math.min(4, w / 2, h);
  return cima ? 'M' + x + ',' + y0 + 'v' + (-(h - r)) + 'q0,' + (-r) + ' ' + r + ',' + (-r) + 'h' + (w - 2 * r) + 'q' + r + ',0 ' + r + ',' + r + 'v' + (h - r) + 'z'
    : 'M' + x + ',' + y0 + 'v' + (h - r) + 'q0,' + r + ' ' + r + ',' + r + 'h' + (w - 2 * r) + 'q' + r + ',0 ' + r + ',' + (-r) + 'v' + (-(h - r)) + 'z';
}
// entradas para cima, saídas para baixo: a direção já diz qual é qual, a cor só reforça
function siGrafFluxo(pontos) {
  const W = 640, H = 196, ml = 34, mr = 12, mt = 14, mb = 26, n = pontos.length;
  const max = pontos.reduce(function (m, p) { return Math.max(m, p.entradas, p.saidas); }, 0);
  if (!max) return '<div class="si-vazio" style="padding:30px 12px">Nenhuma entrada ou saída de cliente nesse intervalo.</div>';
  const teto = siTeto(max), meio = mt + (H - mt - mb) / 2, esc1 = (H - mt - mb) / 2 / teto, passo = (W - ml - mr) / n, larg = Math.min(20, passo * .5);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Entradas e saídas de clientes">';
  [[teto, '+' + teto], [0, '0'], [-teto, '−' + teto]].forEach(function (g) { const yy = meio - g[0] * esc1; s += '<line class="grade" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + yy + '" y2="' + yy + '"/><text x="' + (ml - 7) + '" y="' + (yy + 4) + '" text-anchor="end">' + g[1] + '</text>'; });
  pontos.forEach(function (p, i) {
    const cx = ml + passo * (i + .5), bx = cx - larg / 2;
    if (p.entradas) s += '<path d="' + siBarraPath(bx, meio - 1, larg, p.entradas * esc1 - 1, true) + '" fill="var(--g-azul)"/>';
    if (p.saidas) s += '<path d="' + siBarraPath(bx, meio + 1, larg, p.saidas * esc1 - 1, false) + '" fill="var(--g-laranja)"/>';
    if ((n - 1 - i) % 2 === 0) s += '<text x="' + cx + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(p.rotulo) + '</text>';
    s += '<rect x="' + (cx - passo / 2) + '" y="' + mt + '" width="' + passo + '" height="' + (H - mt - mb) + '" fill="transparent" data-x="' + cx + '" data-t="' + esc(siCurta(p.de) + ' a ' + siCurta(p.ate) + ': ' + p.entradas + (p.entradas === 1 ? ' entrou' : ' entraram') + ' · ' + p.saidas + (p.saidas === 1 ? ' saiu' : ' saíram')) + '"/>';
  });
  return '<div class="si-legenda"><span><i class="si-bola" style="background:var(--g-azul)"></i>Entraram na base (para cima)</span><span><i class="si-bola" style="background:var(--g-laranja)"></i>Cancelaram (para baixo)</span></div>' +
    '<div class="si-graf">' + s + '</svg><div class="si-tip"></div></div>';
}
function siLigaGraf(raiz) {
  raiz.querySelectorAll('.si-graf').forEach(function (g) {
    const tip = g.querySelector('.si-tip'), svg = g.querySelector('svg'), mira = g.querySelector('.mira');
    g.querySelectorAll('rect[data-t]').forEach(function (r) {
      const mostra = function () {
        const larg = svg.getBoundingClientRect().width, px = Number(r.dataset.x) / 640 * larg;
        tip.textContent = r.dataset.t; tip.style.display = 'block';
        tip.style.left = Math.max(tip.offsetWidth / 2, Math.min(larg - tip.offsetWidth / 2, px)) + 'px';
        if (mira) { mira.setAttribute('x1', r.dataset.x); mira.setAttribute('x2', r.dataset.x); mira.style.visibility = 'visible'; }
      };
      r.addEventListener('mouseenter', mostra); r.addEventListener('touchstart', mostra, { passive: true });
      r.addEventListener('mouseleave', function () { tip.style.display = 'none'; if (mira) mira.style.visibility = 'hidden'; });
    });
  });
}

/* ============================================================
   TELA — PERFORMANCE OPERACIONAL
   ============================================================ */
async function carregaOpDash() {
  const alvo = document.getElementById('painel-opdash');
  if (!alvo) return;
  if (!OP) alvo.innerHTML = '<div class="spinner"></div>';
  try {
    await opBase();
    OP = await apiOp('op_painel', { params: siParams() });
    desenhaOpDash();
  } catch (e) { alvo.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>'; }
}
/* ---- os QUATRO números que mandam na operação: maiores, com um desenho que dá a medida ---- */
// barrinhas das últimas 12 semanas (ou meses): a última, a de agora, vai mais forte
function siSpark(pontos) {
  const W = 220, H = 44, n = pontos.length, max = pontos.reduce(function (m, p) { return Math.max(m, p.base); }, 1), passo = W / n, larg = Math.max(4, passo - 4);
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:44px;display:block">' + pontos.map(function (p, i) {
    const h = Math.max(2, p.base / max * (H - 2));
    return '<rect x="' + (i * passo + (passo - larg) / 2) + '" y="' + (H - h) + '" width="' + larg + '" height="' + h + '" rx="2" fill="var(--accent)"' + (i === n - 1 ? '' : ' opacity=".38"') + '/>';
  }).join('') + '</svg>';
}
// duas partes de uma mesma fila: quem ainda está em implantação e quem já foi ativado no período
function siDupla(a, nomeA, b, nomeB) {
  if (!(a + b)) return '';
  return '<div class="si-seg" style="height:8px">' + (a ? '<i style="flex:' + a + ';background:var(--accent)"></i>' : '') + (b ? '<i style="flex:' + b + ';background:var(--green)"></i>' : '') + '</div>' +
    '<div class="si-medleg"><span><i class="si-bola" style="background:var(--accent);margin-right:6px"></i>' + nomeA + ' ' + siNum(a) + '</span><span><i class="si-bola" style="background:var(--green);margin-right:6px"></i>' + nomeB + ' ' + siNum(b) + '</span></div>';
}
// a régua de uma taxa: a barra é o valor, o risco é a meta, e o veredito vai ESCRITO (não é só cor)
function siRegua(valor, meta, maiorEhMelhor) {
  const teto = maiorEhMelhor ? 100 : Math.max(meta * 2, valor * 1.15, 5), bom = maiorEhMelhor ? valor >= meta : valor <= meta;
  const cor = bom ? 'var(--green)' : (maiorEhMelhor ? 'var(--orange)' : 'var(--red)');
  return '<div class="si-med"><i style="width:' + Math.min(100, valor / teto * 100) + '%;background:' + cor + '"></i><b style="left:' + Math.min(100, meta / teto * 100) + '%"></b></div>' +
    '<div class="si-medleg"><span>' + siPino(bom ? 'verde' : (maiorEhMelhor ? 'laranja' : 'vermelho'), maiorEhMelhor ? (bom ? 'Na meta' : 'Abaixo da meta') : (bom ? 'Dentro do teto' : 'Acima do teto')) + '</span><span>' + (maiorEhMelhor ? 'meta ' : 'teto ') + siPct(meta) + '</span></div>';
}
function siHero(c, desenho, pe) {
  const base = siCard(Object.assign({}, c, { meta: undefined, nota: '' }), true);
  // o mesmo cartão de indicador, só que em destaque e com o desenho por baixo
  return base.replace('class="si-kpi"', 'class="si-kpi si-hero"').replace(/<button type="button" class="si-i"/, (desenho ? '<div class="vis">' + desenho + '</div>' : '') + (pe ? '<div class="pe">' + pe + '</div>' : '') + '<button type="button" class="si-i"');
}
// barras deitadas: clientes ativos de cada gestor; o risco marca a capacidade dele
function siGrafGestores(lista) {
  if (!lista.length) return '<div class="si-vazio" style="padding:24px 12px">Nenhum gestor para mostrar.</div>';
  const max = lista.reduce(function (m, g) { return Math.max(m, g.capacidade || 0, g.ativos); }, 1);
  return '<div class="si-legenda"><span><i class="si-bola" style="background:var(--accent)"></i>Clientes ativos</span><span><i style="display:inline-block;width:2px;height:12px;background:var(--label)"></i>Capacidade do gestor</span></div>' +
    lista.map(function (g) {
      const estourou = g.faixa === 'sobrecarga';
      return '<button type="button" class="si-gbar g" data-g="' + esc(g.id) + '" title="' + esc(g.nome + ': ' + g.ativos + ' de ' + g.capacidade + ' clientes' + (g.ocupacao === null ? '' : ' (' + siPct(g.ocupacao) + ') · ' + g.faixa_nome)) + '">' +
        '<span class="n"><i class="si-bola" style="background:' + opCor(g.cor) + '"></i>' + esc(g.nome) + '</span>' +
        '<span class="t"><i class="op-fita" data-pct="' + (g.ativos / max * 100) + '" style="background:' + (estourou ? 'var(--red)' : 'var(--accent)') + '"></i>' + (g.capacidade ? '<b style="left:' + (g.capacidade / max * 100) + '%"></b>' : '') + '</span>' +
        '<span class="v"><b>' + siNum(g.ativos) + '</b> de ' + siNum(g.capacidade) + (estourou ? ' · sobrecarga' : '') + '</span></button>';
    }).join('');
}
// barras deitadas: o que entrou e o que saiu da base no período
function siGrafMovimento(ev, filtrado) {
  const itens = [['novos', 'Novos ativados', ev.novos, 1], ['reativados', 'Reativados', ev.reativados, 1], ['retomados', 'Retomados', ev.retomados, 1]]
    .concat(filtrado ? [['transf_in', 'Recebidos por transferência', ev.transf_in, 1]] : [], [['churn', 'Cancelados', ev.churn, 0], ['suspensos', 'Suspensos', ev.suspensos, 0]], filtrado ? [['transf_out', 'Transferidos', ev.transf_out, 0]] : []);
  const max = itens.reduce(function (m, x) { return Math.max(m, x[2]); }, 1);
  return '<div class="si-legenda"><span><i class="si-bola" style="background:var(--g-azul)"></i>Entrou na base</span><span><i class="si-bola" style="background:var(--g-laranja)"></i>Saiu da base</span></div>' +
    itens.map(function (x) {
      return '<button type="button" class="si-gbar" data-ind="' + x[0] + '" data-nome="' + esc(x[1]) + '"><span class="n">' + esc(x[1]) + '</span>' +
        '<span class="t"><i class="op-fita" data-pct="' + (x[2] / max * 100) + '" style="background:' + (x[3] ? 'var(--g-azul)' : 'var(--g-laranja)') + '"></i></span><span class="v"><b>' + siNum(x[2]) + '</b></span></button>';
    }).join('');
}
// uma barra só, repartida: como está a saúde da carteira hoje
function siGrafSaude(saude) {
  const ordem = [['saudavel', 'Saudáveis', 'var(--green)'], ['atencao', 'Em atenção', 'var(--orange)'], ['critico', 'Críticos', 'var(--red)'], ['cancelamento', 'Pediram cancelamento', 'var(--purple)']];
  const total = ordem.reduce(function (s, o) { return s + (saude[o[0]] || 0); }, 0);
  if (!total) return '<div class="small muted">Nenhum cliente na carteira ainda.</div>';
  return '<div class="si-seg" role="img" aria-label="Saúde da carteira">' + ordem.filter(function (o) { return saude[o[0]]; }).map(function (o) { return '<i style="flex:' + saude[o[0]] + ';background:' + o[2] + '" title="' + o[1] + ': ' + saude[o[0]] + '"></i>'; }).join('') + '</div>' +
    '<div class="si-legenda" style="margin:10px 0 0">' + ordem.map(function (o) { return '<span><i class="si-bola" style="background:' + o[2] + '"></i>' + o[1] + ' <b style="color:var(--label);font-weight:600">' + siNum(saude[o[0]] || 0) + '</b></span>'; }).join('') + '</div>';
}
function desenhaOpDash() {
  const alvo = document.getElementById('painel-opdash'), d = OP, ev = d.evolucao, pts = d.serie.pontos;
  const p = function (chave, nome, valor, forte) { return '<button type="button" class="p' + (forte ? ' forte' : '') + '" data-ind="' + chave + '" data-nome="' + esc(nome) + '"><b>' + siNum(valor) + '</b><span>' + esc(nome) + '</span></button>'; };
  const sinal = function (t) { return '<span class="op" aria-hidden="true">' + t + '</span>'; };
  const filtrado = !!(d.periodo && (OPF.gestor_id || OPF.lider_id));
  const cd = {}; d.cards.forEach(function (c) { cd[c.chave] = c; });
  const DESTAQUES = ['ativos', 'onboarding', 'taxa_renovacao', 'taxa_churn'], ren = cd.taxa_renovacao || {}, chu = cd.taxa_churn || {};
  const heros = (cd.ativos ? siHero(cd.ativos, siSpark(pts), 'Últimas 12 ' + (d.serie.passo === 'mes' ? 'meses' : 'semanas') + ' · ' + siValor(ev.crescimento, 'saldo') + ' no período') : '') +
    (cd.onboarding ? siHero(cd.onboarding, siDupla(cd.onboarding.valor || 0, 'em implantação', ev.novos, 'ativados no período'), 'Vendidos que ainda não contam na base ativa') : '') +
    (cd.taxa_renovacao ? siHero(ren, ren.valor === null || ren.valor === undefined ? '' : siRegua(ren.valor, ren.meta, true), ren.partes && ren.partes[1] ? ren.partes[0] + ' de ' + ren.partes[1] + (ren.partes[1] === 1 ? ' contrato renovado' : ' contratos renovados') : 'Para aparecer aqui, informe início e prazo do contrato na ficha dos clientes') : '') +
    (cd.taxa_churn ? siHero(chu, chu.valor === null || chu.valor === undefined ? '' : siRegua(chu.valor, chu.meta, false), chu.partes && chu.partes[1] ? chu.partes[0] + ' de ' + chu.partes[1] + ' da base inicial' + (chu.nota ? ' · ' + chu.nota : '') : '') : '');
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">Como a operação está agora e o que mudou no período. Clique em qualquer número ou barra para ver os clientes que o compõem.</div>' +
      '<div class="small" style="margin-top:4px"><b>' + esc(d.periodo.rotulo) + '</b> · ' + siData(d.periodo.de) + ' a ' + siData(d.periodo.ate) + (d.periodo.em_curso ? ' · em andamento (contas até hoje)' : '') + '</div></div></div>' +
    siFiltros(['periodo', 'lider', 'gestor', 'produto', 'nicho', 'closer', 'sdr'], d.filtros) +
    (d.aviso ? '<div class="si-aviso">' + esc(d.aviso) + (OPB.eu.nivel !== 'gestor' && OPB.eu.mexer ? ' <button type="button" class="btn btn-sm" id="si-trazer" style="margin-left:8px">Trazer clientes do Financeiro</button>' : '') + '</div>' : '') +
    '<div class="si-heros">' + heros + '</div>' +
    '<div class="si-dois">' +
      '<div class="card si-sec"><h3>Clientes ativos por gestor</h3><div class="sub">A barra é a carteira de hoje; o risco é a capacidade de cada um. Clique para abrir a carteira.</div>' + siGrafGestores(d.por_gestor || []) + '</div>' +
      '<div class="card si-sec"><h3>Movimento do período</h3><div class="sub">Quem entrou e quem saiu da base ativa.</div>' + siGrafMovimento(ev, filtrado) +
        '<h3 style="margin-top:22px">Saúde da carteira</h3><div class="sub">Como os clientes estão classificados hoje.</div><div id="si-saude" style="cursor:pointer">' + siGrafSaude(d.saude || {}) + '</div></div>' +
    '</div>' +
    '<div class="si-kpis menor">' + d.cards.filter(function (c) { return DESTAQUES.indexOf(c.chave) < 0; }).map(function (c) { return siCard(c, true); }).join('') + '</div>' +
    '<div class="card si-sec"><h3>Evolução da base ativa</h3><div class="sub">Base final = base inicial + novos + reativados + retomados − cancelados − suspensos. Renovação e upsell não mudam a quantidade de clientes' + (filtrado ? '; nesta visão filtrada, transferências entram e saem da carteira.' : '; transferência entre gestores também não.') + '</div>' +
      '<div class="si-ponte">' + p('base_ini', 'Base inicial', ev.base_ini, true) + sinal('+') + p('novos', 'Novos ativados', ev.novos) + sinal('+') + p('reativados', 'Reativados', ev.reativados) + sinal('+') + p('retomados', 'Retomados', ev.retomados) +
        (filtrado ? sinal('+') + p('transf_in', 'Recebidos por transferência', ev.transf_in) : '') + sinal('−') + p('churn', 'Cancelados', ev.churn) + sinal('−') + p('suspensos', 'Suspensos', ev.suspensos) +
        (filtrado ? sinal('−') + p('transf_out', 'Transferidos', ev.transf_out) : '') + sinal('=') + p('base_fim', 'Base final', ev.base_fim, true) + '</div>' +
      '<div class="small muted" style="margin-top:12px">Crescimento líquido: <b style="color:var(--label)">' + siValor(ev.crescimento, 'saldo') + '</b>' + (ev.crescimento_pct === null ? '' : ' (' + siPct(ev.crescimento_pct) + ' sobre a base inicial)') +
        (ev.ajuste ? ' · ' + siValor(ev.ajuste, 'saldo') + ' por mudança de gestor entre equipes no período' : '') + '</div></div>' +
    '<div class="si-dois">' +
      '<div class="card si-sec"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap"><div><h3>Clientes ativos ao longo do tempo</h3><div class="sub">Base no fim de cada ' + (d.serie.passo === 'mes' ? 'mês' : 'semana') + '.</div></div>' +
        '<div class="fd2-filtro" id="si-passo"><button type="button" data-v="semana"' + (d.serie.passo === 'semana' ? ' class="on"' : '') + '>12 semanas</button><button type="button" data-v="mes"' + (d.serie.passo === 'mes' ? ' class="on"' : '') + '>12 meses</button></div></div>' +
        siGrafLinha(pts, 'clientes ativos') + '</div>' +
      '<div class="card si-sec"><h3>Entradas e saídas</h3><div class="sub">Quantos clientes entraram na base e quantos cancelaram em cada ' + (d.serie.passo === 'mes' ? 'mês' : 'semana') + '.</div>' + siGrafFluxo(pts) + '</div>' +
    '</div>' +
    '<details class="card si-sec"><summary style="cursor:pointer;font-weight:500">Ver os gráficos em tabela</summary><div class="si-rola" style="margin-top:12px"><table class="tbl"><thead><tr><th>Período</th><th>Base ativa no fim</th><th>Entraram</th><th>Cancelaram</th></tr></thead><tbody>' +
      pts.map(function (x) { return '<tr><td>' + siCurta(x.de) + ' a ' + siCurta(x.ate) + '</td><td>' + siNum(x.base) + '</td><td>' + siNum(x.entradas) + '</td><td>' + siNum(x.saidas) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      ((d.por_gestor || []).length ? '<div class="si-rola" style="margin-top:16px"><table class="tbl"><thead><tr><th>Gestor</th><th>Clientes ativos</th><th>Capacidade</th><th>Ocupação</th></tr></thead><tbody>' +
        d.por_gestor.map(function (g) { return '<tr><td>' + esc(g.nome) + '</td><td>' + siNum(g.ativos) + '</td><td>' + siNum(g.capacidade) + '</td><td>' + (g.ocupacao === null ? '—' : siPct(g.ocupacao) + ' · ' + esc(g.faixa_nome)) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') + '</details>' +
    '</div>';
  siLigaFiltros(alvo, carregaOpDash);
  siLigaCards(alvo, opAbreDetalhe);
  alvo.querySelectorAll('.si-ponte .p, .si-gbar[data-ind]').forEach(function (b) { b.addEventListener('click', function () { opAbreDetalhe(b.dataset.ind, b.dataset.nome); }); });
  alvo.querySelectorAll('.si-gbar[data-g]').forEach(function (b) { b.addEventListener('click', function () { OPG_ABERTO = b.dataset.g; OPG_DET = null; opVaiPara('opgestores'); }); });
  const sd = document.getElementById('si-saude'); if (sd) sd.addEventListener('click', function () { opVaiPara('oprisco'); });
  alvo.querySelectorAll('#si-passo button').forEach(function (b) { b.addEventListener('click', function () { OPF.serie = b.dataset.v; carregaOpDash(); }); });
  const tz = document.getElementById('si-trazer'); if (tz) tz.addEventListener('click', function () { opVaiPara('opgestores'); setTimeout(opImportar, 350); });
  siLigaGraf(alvo);
  opAnima('painel-opdash');
}
// abrir um indicador: os registros que compõem o número
async function opAbreDetalhe(chave, nome) {
  siGaveta(nome, OP ? OP.periodo.rotulo : '', '<div class="spinner"></div>');
  try {
    const d = await apiOp('op_detalhe', { params: siParams({ indicador: chave }) });
    const temValor = d.linhas.some(function (l) { return l.valor_centavos !== undefined; });
    document.getElementById('g-corpo').innerHTML = !d.linhas.length ? '<div class="si-vazio">Nenhum registro compõe este número no período.</div>' :
      '<div class="small muted" style="margin-bottom:12px">' + d.total + (d.total === 1 ? ' registro' : ' registros') + (d.total > d.linhas.length ? ' (mostrando os ' + d.linhas.length + ' mais recentes)' : '') + '. Clique em um cliente para abrir a ficha.</div>' +
      '<div class="si-rola"><table class="tbl"><thead><tr><th>Cliente</th><th>Gestor</th><th>Data</th><th>O que aconteceu</th>' + (temValor ? '<th>Mensalidade</th>' : '') + '</tr></thead><tbody>' +
      d.linhas.map(function (l) {
        return '<tr' + (l.cliente_id ? ' class="si-clic" data-c="' + esc(l.cliente_id) + '"' : '') + '><td><b style="font-weight:500">' + esc(l.nome) + '</b></td><td>' + esc(l.gestor || '') + '</td><td>' + (l.dia ? siData(l.dia) : '') + '</td><td>' + esc(l.texto || '') + (l.obs ? '<div class="small muted">' + esc(l.obs) + '</div>' : '') + '</td>' +
          (temValor ? '<td>' + (l.valor_centavos === undefined ? '' : siBRL(l.valor_centavos)) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
    document.querySelectorAll('#g-corpo tr[data-c]').forEach(function (tr) { tr.addEventListener('click', function () { opFicha(tr.dataset.c); }); });
  } catch (e) { document.getElementById('g-corpo').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

/* ============================================================
   A FICHA DO CLIENTE (a visão dele na operação) E AS AÇÕES
   ============================================================ */
async function opFicha(id) {
  siGaveta('Cliente', '', '<div class="spinner"></div>');
  try {
    await opBase();
    const d = await apiOp('op_cliente', { params: { id: id } }), c = d.cliente, eu = OPB.eu, pode = eu.mexer;
    document.getElementById('g-nome').textContent = c.nome;
    document.getElementById('g-sub').textContent = 'Gestor: ' + c.gestor + ' · Líder: ' + c.lider;
    const bt = function (acao, texto, extra) { return '<button type="button" class="btn btn-sm btn-ghost" data-acao="' + acao + '"' + (extra || '') + '>' + texto + '</button>'; };
    let acoes = '';
    if (pode) {
      if (c.status === 'onboarding') acoes += bt('ativar', 'Ativar cliente');
      if (c.status === 'ativo') acoes += bt('suspender', 'Suspender');
      if (c.status === 'suspenso') acoes += bt('retomar', 'Retomar');
      if (c.status === 'cancelado') acoes += bt('reativar', 'Reativar');
      if (c.status !== 'cancelado') {
        if (eu.nivel !== 'gestor') acoes += bt('transferir', 'Transferir de gestor');
        acoes += bt('upsell', 'Registrar upsell') + bt('risco', 'Saúde / risco') + bt('cancelar', 'Solicitar cancelamento', ' style="color:var(--red)"');
      }
      acoes += bt('editar', 'Editar dados');
      if (eu.configurar) acoes += bt('excluir', 'Excluir cadastro');
    }
    const risco = c.risco || {};
    document.getElementById('g-corpo').innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:8px">' + siStatus(c) + siSaude(c) + (c.renovacao_auto ? siPino('', 'Renovação automática') : '') + '</div>' +
      (acoes ? '<div class="si-acoes">' + acoes + '</div>' : '') + '<div id="si-acao"></div>' +
      '<dl class="si-dl" style="margin-top:14px">' +
        '<dt>Produtos</dt><dd>' + esc(siProdutos(c.produtos)) + '</dd>' +
        '<dt>Nicho</dt><dd>' + esc(c.nicho || '—') + '</dd>' +
        '<dt>Origem / Closer / SDR</dt><dd>' + esc([c.origem || '—', c.closer || '—', c.sdr || '—'].join(' · ')) + '</dd>' +
        '<dt>Entrou em</dt><dd>' + siData(c.entrou_em) + (c.ativado_em && c.ativado_em !== c.entrou_em ? ' · ativado em ' + siData(c.ativado_em) : '') + '</dd>' +
        '<dt>Tempo de casa</dt><dd>' + siTempo(c.permanencia_dias) + '</dd>' +
        '<dt>Contrato</dt><dd>' + (c.contrato_inicio ? 'desde ' + siData(c.contrato_inicio) + (c.contrato_meses ? ' · ' + c.contrato_meses + ' meses' : '') : 'não informado') + '</dd>' +
        '<dt>Próxima renovação</dt><dd>' + (c.renovacao_em ? siData(c.renovacao_em) : 'não informada') + '</dd>' +
        (c.mensalidade_centavos !== undefined ? '<dt>Mensalidade</dt><dd>' + (c.mensalidade_centavos === null ? (c.customer_id ? 'sem cobrança recente no Financeiro' : 'cliente sem vínculo com o Financeiro') : siBRL(c.mensalidade_centavos) + ' <span class="small muted">(cobrança de ' + esc(String(c.financeiro_ref || '').split('-').reverse().join('/')) + ' · ' + esc(c.financeiro_status || '') + ')</span>') + '</dd>' : '') +
      '</dl>' +
      (c.saude !== 'saudavel' && (risco.motivos || []).length ? '<div class="si-caixa"><b>Por que está ' + esc((c.saude_nome || '').toLowerCase()) + '</b><div class="small" style="margin-top:6px">' + esc(risco.motivos.join(' · ')) + '</div>' +
        (risco.responsavel ? '<div class="small" style="margin-top:6px">Responsável: ' + esc(risco.responsavel) + (risco.prazo ? ' · prazo ' + siData(risco.prazo) : '') + '</div>' : '') + (risco.plano ? '<div class="small" style="margin-top:6px">Plano: ' + esc(risco.plano) + '</div>' : '') + '</div>' : '') +
      (d.renovacoes.length ? '<h3 style="font-size:14.5px;margin:22px 0 8px">Renovações</h3><div class="si-rola"><table class="tbl"><thead><tr><th>Vencimento</th><th>Situação</th><th>Responsável</th></tr></thead><tbody>' + d.renovacoes.map(function (r) { return '<tr><td>' + siData(r.vence_em) + '</td><td>' + esc(String(r.status).replace('_', ' ')) + '</td><td>' + esc(r.responsavel || '—') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      (d.cancelamentos.length ? '<h3 style="font-size:14.5px;margin:22px 0 8px">Cancelamentos</h3><div class="si-rola"><table class="tbl"><thead><tr><th>Pedido em</th><th>Tipo</th><th>Motivo</th><th>Situação</th></tr></thead><tbody>' + d.cancelamentos.map(function (k) { return '<tr><td>' + siData(k.solicitado_em) + '</td><td>' + (k.tipo === 'parcial' ? 'Parte dos serviços' : 'Total') + '</td><td>' + esc(k.motivo) + '</td><td>' + esc(k.status) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      (d.financeiro ? '<h3 style="font-size:14.5px;margin:22px 0 8px">Financeiro</h3>' + (d.financeiro.sem_vinculo ? '<div class="small muted">Este cliente não está ligado a um cadastro do Financeiro.</div>' :
        '<div class="small muted" style="margin-bottom:8px">Recebido nas últimas cobranças: <b style="color:var(--label)">' + siBRL(d.financeiro.recebido_centavos) + '</b></div><div class="si-rola"><table class="tbl"><thead><tr><th>Competência</th><th>Mensalidade</th><th>Situação</th></tr></thead><tbody>' +
        d.financeiro.cobrancas.map(function (f) { return '<tr><td>' + esc(f.ref.split('-').reverse().join('/')) + '</td><td>' + siBRL(f.valor_centavos) + '</td><td>' + esc(f.status) + '</td></tr>'; }).join('') + '</tbody></table></div>') : '') +
      '<h3 style="font-size:14.5px;margin:22px 0 8px">Histórico</h3><ul class="si-linha-tempo">' + d.historico.map(function (e) {
        return '<li><b style="font-weight:500">' + esc(e.titulo) + '</b>' + (e.detalhe ? ' — ' + esc(e.detalhe) : '') + (e.valor_centavos !== undefined ? ' · ' + siBRL(e.valor_centavos) : '') +
          (e.observacao ? '<div class="small">' + esc(e.observacao) + '</div>' : '') + '<div class="q">' + siData(e.dia) + (e.quem ? ' · ' + esc(e.quem) : '') + '</div></li>';
      }).join('') + '</ul>';
    document.querySelectorAll('#g-corpo [data-acao]').forEach(function (b) { b.addEventListener('click', function () { opAcao(b.dataset.acao, c); }); });
  } catch (e) { document.getElementById('g-corpo').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}
function opHoje() { return (OPB && OPB.hoje) || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
function siCaixaForm(titulo, campos, botao, aviso) {
  return '<div class="si-caixa"><b>' + esc(titulo) + '</b>' + (aviso ? '<div class="small muted" style="margin-top:4px">' + aviso + '</div>' : '') + '<div class="si-form" style="margin-top:12px">' + campos + '</div>' +
    '<div class="row row-wrap" style="gap:10px;margin-top:14px"><button type="button" class="btn btn-sm" id="si-ok">' + esc(botao) + '</button><button type="button" class="btn btn-sm btn-ghost" id="si-nao">Cancelar</button></div></div>';
}
function opAcao(acao, c) {
  const alvo = document.getElementById('si-acao'), eu = OPB.eu, hoje = opHoje();
  const fim = function (r, id) { if (r) { opFicha(id || c.id); opRecarregaAtual(); } };
  const monta = function (html, enviar) {
    alvo.innerHTML = html; alvo.scrollIntoView({ block: 'nearest' });
    document.getElementById('si-nao').addEventListener('click', function () { alvo.innerHTML = ''; });
    document.getElementById('si-ok').addEventListener('click', function () { enviar(this); });
  };
  const quando = siCampo('Data', '<input type="date" id="sa-quando" value="' + hoje + '" max="' + hoje + '">'), obs = siCampo('Observação', '<textarea id="sa-obs" rows="2"></textarea>', 'toda');
  if (acao === 'excluir') {
    if (!confirm('Excluir o cadastro de "' + c.nome + '" da operação? Use só para cadastro feito por engano — para cliente que saiu, registre o cancelamento.')) return;
    return siEnvia(null, 'op_cliente_excluir', { id: c.id }, 'Cadastro excluído').then(function (r) { if (r) { siFecha(); opRecarregaAtual(); } });
  }
  if (['ativar', 'suspender', 'retomar', 'reativar'].indexOf(acao) >= 0) {
    const t = { ativar: ['Ativar cliente', 'O cliente passa a contar na base ativa a partir desta data. O onboarding em aberto é dado como concluído.'], suspender: ['Suspender cliente', 'Cliente suspenso sai da base ativa, mas não é churn.'], retomar: ['Retomar cliente', 'O cliente volta para a base ativa.'], reativar: ['Reativar cliente', 'Conta como reativação — não como cliente novo.'] }[acao];
    return monta(siCaixaForm(t[0], quando + obs, 'Confirmar', t[1]), async function (b) { fim(await siEnvia(b, 'op_movimentar', { id: c.id, tipo: acao, quando: siV('sa-quando'), observacao: siV('sa-obs') }, 'Feito')); });
  }
  if (acao === 'transferir') {
    return monta(siCaixaForm('Transferir de gestor', siCampo('Novo gestor', '<select id="sa-gestor">' + siOpcoes(OPB.gestores.filter(function (g) { return g.ativo && g.id !== c.gestor_id; }), '', 'Escolha…') + '</select>') + quando + obs, 'Transferir',
      'A transferência fica no histórico e não muda a quantidade de clientes da empresa.'), async function (b) { fim(await siEnvia(b, 'op_movimentar', { id: c.id, tipo: 'transferir', gestor_id: siV('sa-gestor'), quando: siV('sa-quando'), observacao: siV('sa-obs') }, 'Cliente transferido')); });
  }
  if (acao === 'upsell') {
    const faltam = OPB.produtos.filter(function (p) { return (c.produtos || []).indexOf(p.chave) < 0; });
    if (!faltam.length) { alvo.innerHTML = '<div class="si-caixa">Este cliente já tem todos os produtos cadastrados.</div>'; return; }
    return monta(siCaixaForm('Registrar upsell', siCampo('Produtos adicionados', '<div class="si-marca">' + faltam.map(function (p) { return '<label><input type="checkbox" name="sa-prod" value="' + esc(p.chave) + '">' + esc(p.nome) + '</label>'; }).join('') + '</div>', 'toda') +
      (eu.financeiro ? siCampo('Mensalidade adicionada (R$)', '<input type="text" id="sa-valor" inputmode="decimal" placeholder="0,00">') : '') + siCampo('Responsável pela venda', '<input type="text" id="sa-resp">') + quando + obs, 'Registrar upsell',
      'Upsell não cria cliente novo: só acrescenta produtos a quem já é cliente.'), async function (b) {
      const v = eu.financeiro ? siCentavos(siV('sa-valor')) : undefined;
      if (Number.isNaN(v)) return toast('Valor inválido', true);
      fim(await siEnvia(b, 'op_upsell', { id: c.id, produtos: siMarcados('sa-prod'), valor_centavos: v === undefined ? undefined : v, responsavel: siV('sa-resp'), quando: siV('sa-quando'), observacao: siV('sa-obs') }, 'Upsell registrado'));
    });
  }
  if (acao === 'risco') return opFormRisco(c, alvo, function () { fim(true); });
  if (acao === 'cancelar') return opFormCancelamento(c, alvo, function () { fim(true); });
  if (acao === 'editar') {
    return monta(siCaixaForm('Editar dados', siCampo('Nome', '<input type="text" id="sa-nome" value="' + esc(c.nome) + '">', 'toda') +
      siCampo('Produtos contratados', '<div class="si-marca">' + OPB.produtos.map(function (p) { return '<label><input type="checkbox" name="sa-prod" value="' + esc(p.chave) + '"' + ((c.produtos || []).indexOf(p.chave) >= 0 ? ' checked' : '') + '>' + esc(p.nome) + '</label>'; }).join('') + '</div>', 'toda') +
      siCampo('Nicho', '<input type="text" id="sa-nicho" value="' + esc(c.nicho || '') + '">') + siCampo('Origem', '<input type="text" id="sa-origem" value="' + esc(c.origem || '') + '">') +
      siCampo('Closer', '<input type="text" id="sa-closer" value="' + esc(c.closer || '') + '">') + siCampo('SDR', '<input type="text" id="sa-sdr" value="' + esc(c.sdr || '') + '">') +
      siCampo('Início do contrato', '<input type="date" id="sa-ini" value="' + esc(c.contrato_inicio || '') + '">') + siCampo('Prazo (meses)', '<input type="number" id="sa-meses" min="1" max="120" value="' + esc(c.contrato_meses || '') + '">') +
      siCampo('Próxima renovação', '<input type="date" id="sa-renov" value="' + esc(c.renovacao_em || '') + '">') + siCampo('Renovação', '<select id="sa-auto"><option value="false">Precisa ser renovado</option><option value="true"' + (c.renovacao_auto ? ' selected' : '') + '>Renova sozinho (automática)</option></select>'),
      'Salvar', 'Deixe a próxima renovação em branco para o sistema calcular pelo início + prazo.'), async function (b) {
      fim(await siEnvia(b, 'op_cliente_salvar', { id: c.id, nome: siV('sa-nome'), produtos: siMarcados('sa-prod'), nicho: siV('sa-nicho'), origem: siV('sa-origem'), closer: siV('sa-closer'), sdr: siV('sa-sdr'),
        contrato_inicio: siV('sa-ini'), contrato_meses: siV('sa-meses'), renovacao_em: siV('sa-renov') === (c.renovacao_em || '') && (siV('sa-ini') !== (c.contrato_inicio || '') || String(siV('sa-meses')) !== String(c.contrato_meses || '')) ? '' : siV('sa-renov'), renovacao_auto: siV('sa-auto') === 'true' }, 'Dados salvos'));
    });
  }
}
// SAÚDE / RISCO — usado na ficha e no Radar de clientes em risco
function opFormRisco(c, alvo, depois) {
  const r = c.risco || {}, saudes = Object.keys(OPB.saude_nome).filter(function (s) { return s !== 'cancelamento' || c.saude === 'cancelamento'; });
  alvo.innerHTML = siCaixaForm('Saúde do cliente — ' + c.nome, siCampo('Classificação', '<select id="sr-saude">' + saudes.map(function (s) { return '<option value="' + s + '"' + (c.saude === s ? ' selected' : '') + '>' + esc(OPB.saude_nome[s]) + '</option>'; }).join('') + '</select>') +
    siCampo('Responsável pela retenção', '<input type="text" id="sr-resp" value="' + esc(r.responsavel || '') + '">') +
    siCampo('Motivos', '<div class="si-marca">' + OPB.motivos_risco.map(function (m) { return '<label><input type="checkbox" name="sr-mot" value="' + esc(m) + '"' + ((r.motivos || []).indexOf(m) >= 0 ? ' checked' : '') + '>' + esc(m) + '</label>'; }).join('') + '</div>', 'toda') +
    siCampo('Plano de ação', '<textarea id="sr-plano" rows="2">' + esc(r.plano || '') + '</textarea>', 'toda') +
    siCampo('Prazo', '<input type="date" id="sr-prazo" value="' + esc(r.prazo || '') + '">') + siCampo('Próximo contato', '<input type="date" id="sr-contato" value="' + esc(r.proximo_contato || '') + '">') +
    siCampo('Andamento da recuperação', '<input type="text" id="sr-and" value="' + esc(r.status_recuperacao || '') + '">', 'toda') + siCampo('Observações', '<textarea id="sr-obs" rows="2">' + esc(r.observacao || '') + '</textarea>', 'toda'),
    'Salvar', 'Em atenção ou crítico exige pelo menos um motivo. Crítico exige um responsável.');
  alvo.scrollIntoView({ block: 'nearest' });
  document.getElementById('si-nao').addEventListener('click', function () { alvo.innerHTML = ''; });
  document.getElementById('si-ok').addEventListener('click', async function () {
    const ok = await siEnvia(this, 'op_risco_salvar', { id: c.id, saude: siV('sr-saude'), motivos: siMarcados('sr-mot'), responsavel: siV('sr-resp'), plano: siV('sr-plano'), prazo: siV('sr-prazo'), proximo_contato: siV('sr-contato'), status_recuperacao: siV('sr-and'), observacao: siV('sr-obs') }, 'Saúde do cliente atualizada');
    if (ok) depois();
  });
}
// PEDIDO DE CANCELAMENTO — usado na ficha e na tela de Churn
function opFormCancelamento(c, alvo, depois) {
  const eu = OPB.eu, hoje = opHoje(), temVarios = (c.produtos || []).length > 1;
  alvo.innerHTML = siCaixaForm('Solicitar cancelamento — ' + c.nome,
    siCampo('O que está sendo cancelado', '<select id="sc-tipo"><option value="total">O cliente inteiro</option>' + (temVarios || eu.financeiro ? '<option value="parcial">Só parte dos serviços</option>' : '') + '</select>') +
    siCampo('Data da solicitação', '<input type="date" id="sc-sol" value="' + hoje + '" max="' + hoje + '">') +
    '<div class="field toda" id="sc-parcial" style="display:none"><label>Serviços que saem</label><div class="si-marca">' + (c.produtos || []).map(function (p) { return '<label><input type="checkbox" name="sc-prod" value="' + esc(p) + '">' + esc(siProd(p)) + '</label>'; }).join('') + '</div>' +
      (eu.financeiro ? '<label style="margin-top:10px">Redução da mensalidade (R$)</label><input type="text" id="sc-valor" inputmode="decimal" placeholder="0,00">' : '') + '</div>' +
    siCampo('Motivo principal', '<select id="sc-motivo">' + siOpcoes(OPB.motivos_churn, '', 'Escolha…') + '</select>') + siCampo('Motivo secundário', '<select id="sc-motivo2">' + siOpcoes(OPB.motivos_churn, '', 'Nenhum') + '</select>') +
    siCampo('Data prevista de encerramento', '<input type="date" id="sc-fim">') + siCampo('Dá para recuperar?', '<select id="sc-rec"><option value="">Não avaliado</option><option value="sim">Sim</option><option value="talvez">Talvez</option><option value="nao">Não</option></select>') +
    siCampo('O que já foi tentado para reter', '<textarea id="sc-ret" rows="2"></textarea>', 'toda') + siCampo('Observações', '<textarea id="sc-obs" rows="2"></textarea>', 'toda'),
    'Registrar pedido', 'O pedido NÃO tira o cliente da base: ele fica marcado como "solicitou cancelamento" e só sai quando o cancelamento for efetivado pela liderança.');
  alvo.scrollIntoView({ block: 'nearest' });
  document.getElementById('sc-tipo').addEventListener('change', function () { document.getElementById('sc-parcial').style.display = this.value === 'parcial' ? 'block' : 'none'; });
  document.getElementById('si-nao').addEventListener('click', function () { alvo.innerHTML = ''; });
  document.getElementById('si-ok').addEventListener('click', async function () {
    const parcial = siV('sc-tipo') === 'parcial', v = parcial && eu.financeiro ? siCentavos(siV('sc-valor')) : undefined;
    if (Number.isNaN(v)) return toast('Valor inválido', true);
    const ok = await siEnvia(this, 'op_cancelamento_salvar', { cliente_id: c.id, tipo: siV('sc-tipo'), solicitado_em: siV('sc-sol'), produtos: parcial ? siMarcados('sc-prod') : undefined, valor_centavos: v === undefined ? undefined : v,
      motivo: siV('sc-motivo'), motivo2: siV('sc-motivo2'), efetivo_em: siV('sc-fim'), recuperavel: siV('sc-rec'), retencao: siV('sc-ret'), observacao: siV('sc-obs') }, 'Pedido de cancelamento registrado');
    if (ok) depois();
  });
}

/* ============================================================
   TELA — GESTORES DE TRÁFEGO
   ============================================================ */
async function carregaOpGestores() {
  const alvo = document.getElementById('painel-opgestores');
  if (!alvo) return;
  if (!OPG) alvo.innerHTML = '<div class="spinner"></div>';
  try {
    await opBase();
    if (OPG_ABERTO) { OPG_DET = await apiOp('op_gestor', { params: { id: OPG_ABERTO } }); return desenhaOpGestor(); }
    OPG = await apiOp('op_gestores');
    desenhaOpGestores();
  } catch (e) { OPG_ABERTO = null; alvo.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>'; }
}
function desenhaOpGestores() {
  const alvo = document.getElementById('painel-opgestores'), d = OPG, eu = OPB.eu;
  const lista = d.gestores.filter(function (g) { return (!OPG_LIDER || g.lider_id === OPG_LIDER) && (!OPG_ST || g.faixa === OPG_ST) && (!OPG_BUSCA || opChave(g.nome).indexOf(opChave(OPG_BUSCA)) >= 0); });
  const mini = function (rot, n) { return '<div><b>' + siNum(n) + '</b><span>' + rot + '</span></div>'; };
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">A carteira de cada gestor: quantos clientes atende, quanto ainda cabe e o que aconteceu na semana.</div></div>' +
      '<div class="row row-wrap" style="gap:8px">' +
        (eu.mexer && eu.nivel !== 'gestor' ? '<button type="button" class="btn btn-sm" id="og-trazer">Trazer clientes do Financeiro</button><button type="button" class="btn btn-sm btn-ghost" id="og-cliente">+ Cliente</button>' : '') +
        (eu.configurar ? '<button type="button" class="btn btn-sm btn-ghost" id="og-novo">+ Gestor</button><button type="button" class="btn btn-sm btn-ghost" id="og-equipe">Líderes e Head</button>' : '') + '</div></div>' +
    (d.sem_gestor ? '<div class="si-aviso">' + d.sem_gestor + (d.sem_gestor === 1 ? ' cliente está' : ' clientes estão') + ' sem gestor responsável.</div>' : '') +
    (eu.nivel === 'tudo' && !d.lideres.length ? '<div class="si-aviso">' + (d.heads.length
      ? 'Há ' + d.heads.length + (d.heads.length === 1 ? ' pessoa cadastrada' : ' pessoas cadastradas') + ' como Head de Operações e nenhuma como líder de equipe. Para dar um líder a um gestor, abra "Líderes e Head" e escolha a pessoa ao lado do nome do gestor — quem estiver como Head passa a ser líder na hora.'
      : 'Ainda não há Head nem líderes cadastrados. Abra "Líderes e Head", cadastre as pessoas e escolha o líder de cada gestor — é isso que define quem enxerga o quê.') +
      (eu.configurar ? ' <button type="button" class="btn btn-sm" id="og-equipe2" style="margin-left:8px">Escolher os líderes</button>' : '') + '</div>' : '') +
    '<div class="op-filtros" style="margin-bottom:16px">' + buscaHtml('og-busca', 'Buscar gestor…', OPG_BUSCA) +
      (d.lideres.length && eu.nivel === 'tudo' ? '<select id="og-lider" aria-label="Líder">' + siOpcoes(d.lideres, OPG_LIDER, 'Todos os líderes') + '</select>' : '') +
      '<select id="og-st" aria-label="Ocupação">' + siOpcoes([{ id: 'sobrecarga', nome: 'Sobrecarga' }, { id: 'limite', nome: 'Ideal / no limite' }, { id: 'saudavel', nome: 'Ocupação saudável' }, { id: 'ociosa', nome: 'Com espaço' }], OPG_ST, 'Toda ocupação') + '</select></div>' +
    (lista.length ? '<div class="si-grade">' + lista.map(function (g) {
      return '<div class="si-gcard" role="button" tabindex="0" data-g="' + esc(g.id) + '"' + (g.ativo ? '' : ' style="opacity:.6"') + '>' +
        (eu.configurar ? '<button type="button" class="btn btn-sm btn-ghost" data-editar="' + esc(g.id) + '" style="position:absolute;top:10px;right:10px;height:28px;padding:0 10px">Editar</button>' : '') +
        '<div class="topo"><i class="si-bola" style="background:' + opCor(g.cor) + '"></i><div><b>' + esc(g.nome) + '</b><div class="small muted">' + (g.lider ? 'Líder: ' + esc(g.lider) : 'Sem líder definido' + (eu.configurar ? ' <button type="button" class="si-link" data-lider="' + esc(g.id) + '">escolher</button>' : '')) + (g.ativo ? '' : ' · inativo') + '</div></div></div>' +
        '<div class="si-gnum">' + siNum(g.ativos) + '<span>de ' + siNum(g.capacidade) + ' clientes ativos</span></div>' +
        siOcupacao(g.ocupacao, g.faixa, g.faixa_nome, g.disponibilidade === null ? '' : (g.disponibilidade + (g.disponibilidade === 1 ? ' vaga' : ' vagas'))) +
        '<div class="si-tres">' + mini('Em onboarding', g.onboarding) + mini('Churn no mês', g.churn_mes) + mini('Renovações a vencer', g.renovacoes_pendentes) + '</div>' +
        (eu.mexer && eu.nivel !== 'gestor' && g.ativo ? '<div class="si-gacoes"><button type="button" class="btn btn-sm btn-ghost" data-mais="' + esc(g.id) + '">+ Clientes</button></div>' : '') + '</div>';
    }).join('') + '</div>' : '<div class="card si-vazio">' + (d.gestores.length ? 'Nenhum gestor com esses filtros.' : 'Nenhum gestor cadastrado ainda.') + '</div>') + '</div>';
  alvo.querySelectorAll('.si-gcard').forEach(function (el) {
    const abre = function (ev) { if (ev.target.closest('[data-editar],[data-mais],[data-lider]')) return; OPG_ABERTO = el.dataset.g; OPG_DET = null; carregaOpGestores(); };
    el.addEventListener('click', abre); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') abre(ev); });
  });
  const oGestor = function (id) { return d.gestores.filter(function (g) { return g.id === id; })[0]; };
  alvo.querySelectorAll('[data-editar]').forEach(function (b) { b.addEventListener('click', function () { opFormGestor(oGestor(b.dataset.editar)); }); });
  alvo.querySelectorAll('[data-lider]').forEach(function (b) { b.addEventListener('click', function () { opFormGestor(oGestor(b.dataset.lider)); }); });
  alvo.querySelectorAll('[data-mais]').forEach(function (b) { b.addEventListener('click', function () { opImportar(b.dataset.mais); }); });
  const liga = function (id, fn, evento) { const e = document.getElementById(id); if (e) e.addEventListener(evento || 'click', fn); };
  liga('og-trazer', function () { opImportar(); }); liga('og-cliente', function () { opFormCliente(); }); liga('og-novo', function () { opFormGestor(null); }); liga('og-equipe', opEquipe); liga('og-equipe2', opEquipe);
  liga('og-busca', function () { OPG_BUSCA = this.value; desenhaOpGestores(); const b = document.getElementById('og-busca'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 'input');
  liga('og-lider', function () { OPG_LIDER = this.value; desenhaOpGestores(); }, 'change'); liga('og-st', function () { OPG_ST = this.value; desenhaOpGestores(); }, 'change');
  opAnima('painel-opgestores');
}
let OPG_CBUSCA = '', OPG_CST = '';
function desenhaOpGestor() {
  const alvo = document.getElementById('painel-opgestores'), d = OPG_DET, g = d.gestor, f = d.financeiro;
  const tile = function (nome, valor, nota) { return '<div class="si-kpi parado"><div class="rot">' + nome + '</div><div class="num">' + valor + '</div>' + (nota ? '<div class="pe">' + nota + '</div>' : '') + '</div>'; };
  const clientes = d.clientes.filter(function (c) { return (!OPG_CST || c.status === OPG_CST) && (!OPG_CBUSCA || opChave(c.nome).indexOf(opChave(OPG_CBUSCA)) >= 0); });
  const temValor = d.clientes.some(function (c) { return c.mensalidade_centavos !== undefined; });
  const podePor = OPB.eu.mexer && OPB.eu.nivel !== 'gestor';          // quem distribui clientes é o líder, a Head ou o Dono
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><button type="button" class="btn btn-sm btn-ghost" id="og-voltar">← Todos os gestores</button><h2 style="margin-top:12px"><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:8px"></i>' + esc(g.nome) + '</h2><div class="small muted">' + (g.lider ? 'Líder: ' + esc(g.lider) : 'Sem líder definido') + '</div></div>' +
      (podePor ? '<div class="row row-wrap" style="gap:8px"><button type="button" class="btn btn-sm" id="og-mais">Adicionar clientes a esta carteira</button><button type="button" class="btn btn-sm btn-ghost" id="og-cnovo">+ Cliente novo</button></div>' : '') + '</div>' +
    '<div class="si-kpis">' + tile('Clientes ativos', siNum(g.ativos), 'de ' + siNum(g.capacidade) + ' de capacidade') + tile('Ocupação', siPct(g.ocupacao)) +
      (f ? tile('Receita recorrente', siBRL(f.mrr_centavos), f.sem_valor ? f.sem_valor + ' sem cobrança recente' : '') + tile('Ticket médio', siBRL(f.ticket_centavos)) + tile('Receita em risco', siBRL(f.em_risco_centavos)) + tile('Receita perdida (30 dias)', siBRL(f.perdido_30d_centavos)) : '') + '</div>' +
    '<div class="card si-sec"><h3>Carteira</h3><div class="op-filtros" style="margin:10px 0 14px">' + buscaHtml('og-cbusca', 'Buscar cliente…', OPG_CBUSCA) +
      '<select id="og-cst" aria-label="Situação">' + siOpcoes(Object.keys(OPB.status_nome).map(function (k) { return { id: k, nome: OPB.status_nome[k] }; }), OPG_CST, 'Todas as situações') + '</select></div>' +
      (clientes.length ? '<div class="si-rola"><table class="tbl"><thead><tr><th>Cliente</th><th>Situação</th><th>Saúde</th><th>Tempo de casa</th><th>Renovação</th>' + (temValor ? '<th>Mensalidade</th>' : '') + '</tr></thead><tbody>' +
        clientes.map(function (c) { return '<tr class="si-clic" data-c="' + esc(c.id) + '"><td><b style="font-weight:500">' + esc(c.nome) + '</b><div class="small muted">' + esc(siProdutos(c.produtos)) + '</div></td><td>' + siStatus(c) + '</td><td>' + siSaude(c) + '</td><td>' + siTempo(c.permanencia_dias) + '</td><td>' + (c.renovacao_em ? siData(c.renovacao_em) : '—') + '</td>' + (temValor ? '<td>' + siBRL(c.mensalidade_centavos) + '</td>' : '') + '</tr>'; }).join('') +
        '</tbody></table></div>' : '<div class="si-vazio">' + (d.clientes.length ? 'Nenhum cliente com esses filtros.' : 'Carteira vazia.' + (podePor ? '<div style="margin-top:14px"><button type="button" class="btn" id="og-mais2">Adicionar clientes a esta carteira</button></div>' : '')) + '</div>') + '</div>' +
    '<div class="card si-sec"><h3>Últimas 8 semanas</h3><div class="sub">Base no início + entradas + recebidos − transferidos − churn = base no fim.</div><div class="si-rola"><table class="tbl"><thead><tr><th>Semana de</th><th>Início</th><th>Entraram</th><th>Recebidos</th><th>Transferidos</th><th>Churn</th><th>Fim</th></tr></thead><tbody>' +
      d.semanas.slice().reverse().map(function (s) { return '<tr><td>' + esc(s.rotulo) + '</td><td>' + s.base_ini + '</td><td>' + s.novos + '</td><td>' + s.recebidos + '</td><td>' + s.transferidos + '</td><td>' + s.churn + '</td><td><b>' + s.base_fim + '</b></td></tr>'; }).join('') + '</tbody></table></div></div>' +
    '<div class="card si-sec"><h3>Movimentações recentes</h3>' + (d.movimentos.length ? '<ul class="si-linha-tempo" style="margin-top:10px">' + d.movimentos.slice(0, 30).map(function (e) {
      return '<li><b style="font-weight:500">' + esc(e.cliente) + '</b> — ' + esc(e.titulo) + (e.detalhe ? ' (' + esc(e.detalhe) + ')' : '') + '<div class="q">' + siData(e.dia) + (e.quem ? ' · ' + esc(e.quem) : '') + '</div></li>'; }).join('') + '</ul>' : '<div class="si-vazio">Nenhuma movimentação ainda.</div>') + '</div></div>';
  document.getElementById('og-voltar').addEventListener('click', function () { OPG_ABERTO = null; OPG_CBUSCA = OPG_CST = ''; carregaOpGestores(); });
  ['og-mais', 'og-mais2'].forEach(function (id) { const e = document.getElementById(id); if (e) e.addEventListener('click', function () { opImportar(g.id); }); });
  const cn = document.getElementById('og-cnovo'); if (cn) cn.addEventListener('click', function () { opFormCliente(g.id); });
  document.getElementById('og-cbusca').addEventListener('input', function () { OPG_CBUSCA = this.value; desenhaOpGestor(); const b = document.getElementById('og-cbusca'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); });
  document.getElementById('og-cst').addEventListener('change', function () { OPG_CST = this.value; desenhaOpGestor(); });
  alvo.querySelectorAll('tr[data-c]').forEach(function (tr) { tr.addEventListener('click', function () { opFicha(tr.dataset.c); }); });
}
/* Quem pode liderar um gestor: os líderes, quem está no cadastro como Head (vira líder ao escolher) e,
   no formulário do gestor, um nome novo. Assim o campo "Líder" nunca aparece vazio. */
function opLiderOpcoes(d, atual, comNovo) {
  const lideres = (d.lideres || []).filter(function (l) { return l.ativo || l.id === atual; }), heads = (d.heads || []).filter(function (h) { return h.ativo; });
  return '<option value="">Sem líder</option>' + siOpcoes(lideres, atual) +
    (heads.length ? '<optgroup label="Hoje como Head (vira líder ao escolher)">' + heads.map(function (h) { return '<option value="head:' + esc(h.id) + '">' + esc(h.nome) + '</option>'; }).join('') + '</optgroup>' : '') +
    (comNovo ? '<option value="novo">+ Cadastrar um líder novo…</option>' : '');
}
// Devolve o id do líder escolhido ('' = sem líder; null = desistiu ou deu erro). Quem está como Head troca de função antes, com confirmação.
async function opResolveLider(valor, nomeNovo, d) {
  if (!valor) return '';
  const promove = async function (h) {
    if (!confirm(h.nome + ' está no cadastro como Head de Operações.\n\nPara liderar gestores, a função passa a ser "Líder de equipe": quem é líder vê e valida só a própria equipe (a Head vê a operação inteira).\n\nTrocar a função de ' + h.nome + ' para Líder de equipe?')) return null;
    const r = await siEnvia(null, 'op_equipe_salvar', { id: h.id, papel: 'lider', nome: h.nome, collaborator_id: h.collaborator_id, ativo: true });
    return r ? h.id : null;
  };
  if (valor === 'novo') {
    const nome = String(nomeNovo || '').trim();
    if (!nome) { toast('Escreva o nome do novo líder', true); return null; }
    const igual = function (p) { return opChave(p.nome) === opChave(nome); };
    const ja = (d.lideres || []).filter(igual)[0]; if (ja) return ja.id;
    const h = (d.heads || []).filter(igual)[0]; if (h) return promove(h);
    const r = await siEnvia(null, 'op_equipe_salvar', { papel: 'lider', nome: nome, ativo: true });
    return r && r.pessoa ? r.pessoa.id : null;
  }
  if (valor.indexOf('head:') === 0) { const h = (d.heads || []).filter(function (x) { return x.id === valor.slice(5); })[0]; return h ? promove(h) : null; }
  return valor;
}
function opFormGestor(g) {
  const d = OPG || {}, cores = d.cores || Object.keys(OP_CORES);
  siGaveta(g ? 'Editar gestor' : 'Novo gestor', '', '<div class="si-form">' +
    siCampo('Nome', '<input type="text" id="fg-nome" value="' + esc(g ? g.nome : '') + '">', 'toda') +
    siCampo('Líder', '<select id="fg-lider">' + opLiderOpcoes(d, g ? g.lider_id : '', true) + '</select><input type="text" id="fg-lider-novo" placeholder="Nome do novo líder" style="display:none;margin-top:8px"><div class="small muted" style="margin-top:6px">Abra a lista e escolha a pessoa. Se ela não estiver lá, escolha "+ Cadastrar um líder novo".</div>') +
    siCampo('Capacidade (clientes)', '<input type="number" id="fg-cap" min="1" max="300" value="' + (g ? g.capacidade : 20) + '">') +
    siCampo('Colaborador (liga ao login dele)', '<select id="fg-colab">' + siOpcoes((d.colaboradores || []).map(function (c) { return { id: c.id, nome: c.name + (c.role_title ? ' — ' + c.role_title : '') }; }), g ? g.collaborator_id : '', 'Nenhum') + '</select>') +
    siCampo('Cor nos gráficos', '<select id="fg-cor">' + cores.map(function (c) { return '<option value="' + c + '"' + (g && g.cor === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>') +
    siCampo('Situação', '<select id="fg-ativo"><option value="true">Ativo</option><option value="false"' + (g && !g.ativo ? ' selected' : '') + '>Inativo</option></select>') +
    '</div><div class="small muted" style="margin-top:12px">O colaborador vinculado, quando entrar no painel, vê só a própria carteira. Mudar o líder vale daqui para frente: o histórico continua na conta do líder anterior.</div>' +
    '<div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="fg-ok">Salvar</button></div>');
  document.getElementById('fg-lider').addEventListener('change', function () {
    const n = document.getElementById('fg-lider-novo'); n.style.display = this.value === 'novo' ? '' : 'none'; if (this.value === 'novo') n.focus();
  });
  document.getElementById('fg-ok').addEventListener('click', async function () {
    if (!siV('fg-nome').trim()) { toast('Escreva o nome do gestor', true); return; }
    const lider = await opResolveLider(siV('fg-lider'), siV('fg-lider-novo'), d);
    if (lider === null) return;
    const r = await siEnvia(this, 'op_gestor_salvar', { id: g ? g.id : undefined, nome: siV('fg-nome'), lider_id: lider, capacidade: siV('fg-cap'), collaborator_id: siV('fg-colab'), cor: siV('fg-cor'), ativo: siV('fg-ativo') === 'true' }, 'Gestor salvo');
    if (r) siFecha();
    await opBase(true); OPG = null; OPL = null; carregaOpGestores();          // recarrega mesmo se falhou: a função de alguém pode ter mudado
  });
}
/* A HIERARQUIA: qual líder cuida de cada gestor (primeiro, porque é o que mais se faz), quem é Head e quem é líder.
   A função de cada pessoa é um campo (dá para trocar de Head para Líder sem apagar nada). */
function opEquipe() {
  const d = OPG, pessoas = d.heads.map(function (p) { return Object.assign({ papel: 'head' }, p); }).concat(d.lideres.map(function (p) { return Object.assign({ papel: 'lider' }, p); }));
  const colabs = (d.colaboradores || []).map(function (c) { return { id: c.id, nome: c.name + (c.role_title ? ' — ' + c.role_title : '') }; });
  const FUNCOES = [{ id: 'lider', nome: 'Líder de equipe' }, { id: 'head', nome: 'Head de Operações' }], temGente = pessoas.some(function (p) { return p.ativo; });
  const campos = function (p, pre) {
    return siCampo('Nome', '<input type="text" data-k="nome" id="' + pre + 'nome" value="' + esc(p ? p.nome : '') + '" placeholder="Nome da pessoa">') +
      siCampo('Função', '<select data-k="papel">' + siOpcoes(FUNCOES, p ? p.papel : 'lider') + '</select>') +
      siCampo('Login dela no painel (opcional)', '<select data-k="colab">' + siOpcoes(colabs, p ? p.collaborator_id : '', 'Sem login vinculado') + '</select>') +
      (p ? siCampo('Situação', '<select data-k="ativo"><option value="true">Ativo</option><option value="false"' + (p.ativo ? '' : ' selected') + '>Inativo</option></select>') : '');
  };
  siGaveta('Líderes e Head de Operações', 'A hierarquia é cadastrada aqui — não está fixa no sistema.',
    '<h3 style="font-size:15px;margin:0 0 4px">Quem lidera cada gestor</h3>' +
    (d.gestores.length ? (temGente
      ? '<div class="small muted" style="margin-bottom:10px">Escolha o líder ao lado de cada gestor: salva na hora. Vale daqui para frente — o histórico continua na conta do líder anterior.</div>'
      : '<div class="small muted" style="margin-bottom:10px">Cadastre a primeira pessoa logo abaixo, em "Adicionar pessoa". Depois é só escolher o nome dela ao lado de cada gestor.</div>') +
      d.gestores.map(function (g) {
        return '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap"><span style="flex:1;min-width:140px"><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:8px"></i>' + esc(g.nome) + (g.ativo ? '' : ' <span class="small muted">(inativo)</span>') + '</span>' +
          '<select data-eq-gestor="' + esc(g.id) + '" aria-label="Líder de ' + esc(g.nome) + '" style="flex:1;min-width:180px;margin:0">' + opLiderOpcoes(d, g.lider_id) + '</select></div>';
      }).join('') : '<div class="small muted">Nenhum gestor cadastrado. Use o botão "+ Gestor" na tela de Gestores.</div>') +
    '<h3 style="font-size:15px;margin:22px 0 4px">Pessoas cadastradas <span class="small muted" style="font-weight:400">(' + pessoas.length + ')</span></h3>' +
    (pessoas.length ? '<div class="small muted" style="margin-bottom:10px">A <b>Head</b> vê a operação inteira; o <b>líder</b> vê e valida só os gestores da equipe dele. Trocar a função salva na hora.</div>' + pessoas.map(function (p) {
      const n = d.gestores.filter(function (g) { return g.lider_id === p.id; }).length;
      return '<div class="si-caixa" data-pessoa="' + esc(p.id) + '"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><b>' + esc(p.nome) + '</b><span>' + siPino(p.papel === 'head' ? 'roxo' : 'azul', p.papel === 'head' ? 'Head de Operações' : 'Líder de equipe') +
        (p.papel === 'lider' ? ' <span class="small muted">' + n + (n === 1 ? ' gestor' : ' gestores') + '</span>' : '') + (p.ativo ? '' : ' ' + siPino('', 'Inativo')) + '</span></div>' +
        '<div class="si-form" style="margin-top:12px">' + campos(p, 'eq-' + p.id + '-') + '</div>' +
        '<div class="row row-wrap" style="gap:8px;margin-top:14px"><button type="button" class="btn btn-sm" data-eq-salva>Salvar</button><button type="button" class="btn btn-sm btn-ghost" data-eq-remove style="color:var(--red)">Remover</button></div></div>';
    }).join('') : '<div class="small muted">Ninguém cadastrado ainda.</div>') +
    '<div class="si-caixa" id="eq-nova" style="margin-top:22px"><b>Adicionar pessoa</b><div class="small muted" style="margin-top:4px">Escolha a função: a <b>Head</b> vê a operação inteira; o <b>líder</b> vê e valida só os gestores da equipe dele.</div>' +
      '<div class="si-form" style="margin-top:12px">' + campos(null, 'eq-') + '</div><button type="button" class="btn btn-sm" id="eq-add" style="margin-top:14px">Adicionar</button></div>');
  const corpo = document.getElementById('g-corpo'), le = function (raiz, k) { const e = raiz.querySelector('[data-k="' + k + '"]'); return e ? e.value : ''; };
  const refaz = async function () { await opBase(true); OPG = await apiOp('op_gestores'); desenhaOpGestores(); OPL = null; opEquipe(); };
  document.getElementById('eq-add').addEventListener('click', async function () {
    const cx = document.getElementById('eq-nova');
    if (!le(cx, 'nome').trim()) { toast('Escreva o nome da pessoa', true); return; }
    const r = await siEnvia(this, 'op_equipe_salvar', { papel: le(cx, 'papel'), nome: le(cx, 'nome'), collaborator_id: le(cx, 'colab'), ativo: true }, le(cx, 'papel') === 'head' ? 'Head adicionada' : 'Líder adicionado');
    if (r) refaz();
  });
  corpo.querySelectorAll('[data-pessoa]').forEach(function (cx) {
    const id = cx.dataset.pessoa, salva = async function (botao, certo) {
      const r = await siEnvia(botao, 'op_equipe_salvar', { id: id, papel: le(cx, 'papel'), nome: le(cx, 'nome'), collaborator_id: le(cx, 'colab'), ativo: le(cx, 'ativo') === 'true' }, certo);
      refaz(); return r;                                                       // redesenha sempre: se o servidor recusou, a tela volta ao que está gravado
    };
    cx.querySelector('[data-eq-salva]').addEventListener('click', function () { salva(this, 'Salvo'); });
    cx.querySelector('[data-k="papel"]').addEventListener('change', function () { salva(null, this.value === 'head' ? 'Agora é Head de Operações' : 'Agora é Líder de equipe'); });
    cx.querySelector('[data-eq-remove]').addEventListener('click', async function () {
      if (!confirm('Remover "' + le(cx, 'nome') + '" da hierarquia?')) return;
      const r = await siEnvia(this, 'op_equipe_excluir', { id: id }, 'Removido');
      if (r) refaz();
    });
  });
  corpo.querySelectorAll('[data-eq-gestor]').forEach(function (s) {
    s.addEventListener('change', async function () {
      const g = d.gestores.filter(function (x) { return x.id === s.dataset.eqGestor; })[0];
      const lider = await opResolveLider(s.value, '', d);
      if (lider === null) { s.value = g.lider_id || ''; return; }
      await siEnvia(null, 'op_gestor_salvar', { id: g.id, nome: g.nome, cor: g.cor, ativo: g.ativo, collaborator_id: g.collaborator_id, capacidade: g.capacidade, lider_id: lider }, lider ? 'Líder definido' : 'Gestor ficou sem líder');
      refaz();
    });
  });
}
function opFormCliente(gestorId) {
  const hoje = opHoje();
  siGaveta('Novo cliente na operação', 'Para cliente que já está no Financeiro, prefira "Trazer clientes do Financeiro".', '<div class="si-form">' +
    siCampo('Nome do cliente', '<input type="text" id="fc-nome">', 'toda') +
    siCampo('Gestor responsável', '<select id="fc-gestor">' + siOpcoes(OPB.gestores.filter(function (g) { return g.ativo; }), gestorId || '', 'Escolha…') + '</select>') +
    siCampo('Situação', '<select id="fc-st"><option value="onboarding">Venda nova — em onboarding</option><option value="ativo">Já está ativo</option></select>') +
    siCampo('Data de entrada', '<input type="date" id="fc-data" value="' + hoje + '" max="' + hoje + '">') + siCampo('Nicho', '<input type="text" id="fc-nicho">') +
    siCampo('Produtos contratados', '<div class="si-marca">' + OPB.produtos.map(function (p) { return '<label><input type="checkbox" name="fc-prod" value="' + esc(p.chave) + '">' + esc(p.nome) + '</label>'; }).join('') + '</div>', 'toda') +
    siCampo('Origem', '<input type="text" id="fc-origem">') + siCampo('Closer', '<input type="text" id="fc-closer">') + siCampo('SDR', '<input type="text" id="fc-sdr">') +
    siCampo('Início do contrato', '<input type="date" id="fc-ini">') + siCampo('Prazo do contrato (meses)', '<input type="number" id="fc-meses" min="1" max="120">') +
    siCampo('Renovação', '<select id="fc-auto"><option value="false">Precisa ser renovado</option><option value="true">Renova sozinho (automática)</option></select>') +
    '</div><div class="small muted" style="margin-top:12px">Em onboarding, o cliente ganha um cartão no Kanban de Onboarding e só entra na base ativa quando o onboarding for concluído.</div>' +
    '<div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="fc-ok">Salvar</button></div>');
  document.getElementById('fc-ok').addEventListener('click', async function () {
    const r = await siEnvia(this, 'op_cliente_salvar', { nome: siV('fc-nome'), gestor_id: siV('fc-gestor'), status: siV('fc-st'), entrou_em: siV('fc-data'), nicho: siV('fc-nicho'), produtos: siMarcados('fc-prod'), origem: siV('fc-origem'), closer: siV('fc-closer'), sdr: siV('fc-sdr'),
      contrato_inicio: siV('fc-ini'), contrato_meses: siV('fc-meses'), renovacao_auto: siV('fc-auto') === 'true' }, 'Cliente cadastrado');
    if (r) { siFecha(); OPG = null; opRecarregaAtual(); }
  });
}
// Trazer do Financeiro os clientes que ainda não estão na operação (sem redigitar e sem duplicar).
// Com um gestor informado, a gaveta já abre para a carteira dele: é só clicar nos clientes e adicionar.
async function opImportar(gestorId) {
  gestorId = typeof gestorId === 'string' ? gestorId : '';
  siGaveta('Trazer clientes do Financeiro', '', '<div class="spinner"></div>');
  const corpo = document.getElementById('g-corpo');
  try {
    await opBase();
    const d = await apiOp('op_disponiveis'), lista = d.disponiveis, gestores = OPB.gestores.filter(function (g) { return g.ativo; });
    const alvo = gestores.filter(function (g) { return g.id === gestorId; })[0] || null;
    if (alvo) document.getElementById('g-nome').textContent = 'Adicionar clientes à carteira de ' + alvo.nome;
    if (!lista.length) { corpo.innerHTML = '<div class="si-vazio">Todos os clientes do Financeiro já estão na operação. Para um cliente que ainda não está no Financeiro, use o botão "+ Cliente".</div>'; return; }
    if (!gestores.length) { corpo.innerHTML = '<div class="si-vazio">Cadastre pelo menos um gestor antes de distribuir os clientes.</div>'; return; }
    const temValor = lista.some(function (x) { return x.mensalidade_centavos !== undefined; });
    document.getElementById('g-sub').textContent = lista.length + (lista.length === 1 ? ' cliente do Financeiro ainda não está' : ' clientes do Financeiro ainda não estão') + ' em nenhuma carteira';
    corpo.innerHTML =
      '<div class="small muted" style="margin-bottom:12px">' + (alvo ? 'Clique nos clientes que são de <b>' + esc(alvo.nome) + '</b> e depois no botão azul lá embaixo.' : '<b>1.</b> Escolha o gestor. <b>2.</b> Clique nos clientes dele. <b>3.</b> Clique em "Trazer os marcados". Depois repita para o próximo gestor.') +
        ' A data de entrada de quem já é cliente é o mês da primeira cobrança no Financeiro — assim a carteira antiga não aparece como "cliente novo". "Sem cobrança recente" costuma ser cliente que já saiu.</div>' +
      '<div class="si-caixa" style="margin-top:0"><div class="si-form">' + siCampo('Gestor que vai receber', '<select id="im-gestor">' + siOpcoes(gestores, alvo ? alvo.id : '', 'Escolha…') + '</select>') +
        siCampo('Situação', '<select id="im-st"><option value="ativo">Já são clientes ativos</option><option value="onboarding">Vendas novas — em onboarding</option></select>') + '</div>' +
        '<div style="margin-top:12px">' + buscaHtml('im-busca', 'Buscar cliente pelo nome…', '') + '</div>' +
        '<div class="row row-wrap" style="gap:8px;margin-top:12px"><button type="button" class="btn btn-sm btn-ghost" id="im-rec">Marcar os que têm cobrança recente</button><button type="button" class="btn btn-sm btn-ghost" id="im-todos">Marcar todos da lista</button><button type="button" class="btn btn-sm btn-ghost" id="im-nada">Desmarcar todos</button></div></div>' +
      '<div class="si-rola"><table class="tbl"><thead><tr><th></th><th>Cliente</th><th>Cliente desde</th>' + (temValor ? '<th>Mensalidade</th>' : '') + (alvo ? '' : '<th>Outro gestor</th>') + '</tr></thead><tbody>' +
      lista.map(function (x) {
        return '<tr class="im-linha" data-id="' + esc(x.id) + '" data-rec="' + (x.cobranca_recente ? '1' : '') + '" data-nome="' + esc(opChave(x.nome)) + '"><td><input type="checkbox" class="im-ck" aria-label="Trazer ' + esc(x.nome) + '"></td><td><b style="font-weight:500">' + esc(x.nome) + '</b>' + (x.cobranca_recente ? '' : '<div class="small muted">sem cobrança recente</div>') + '</td>' +
          '<td>' + (x.desde ? esc(x.desde.slice(5, 7) + '/' + x.desde.slice(0, 4)) : '—') + '</td>' + (temValor ? '<td>' + (x.mensalidade_centavos === undefined ? '—' : siBRL(x.mensalidade_centavos)) + '</td>' : '') +
          (alvo ? '' : '<td><select class="im-g" aria-label="Gestor de ' + esc(x.nome) + '">' + siOpcoes(gestores, '', 'o de cima') + '</select></td>') + '</tr>';
      }).join('') + '</tbody></table></div><div class="si-vazio" id="im-nenhum" style="display:none">Nenhum cliente com esse nome.</div>' +
      '<div id="im-saida"></div>' +
      '<div class="row" style="gap:12px;align-items:center;position:sticky;bottom:-48px;margin:18px -26px -48px;padding:14px 24px 20px;background:var(--canvas);border-top:1px solid var(--hairline);z-index:2"><button type="button" class="btn" id="im-ok">' + (alvo ? 'Adicionar à carteira de ' + esc(alvo.nome) : 'Trazer os marcados') + '</button><span class="small muted" id="im-conta"></span></div>';
    const linhas = Array.prototype.slice.call(corpo.querySelectorAll('tr.im-linha')), ck = function (tr) { return tr.querySelector('.im-ck'); };
    const conta = function () {
      let n = 0; linhas.forEach(function (tr) { const m = ck(tr).checked; if (m) n++; tr.classList.toggle('marcada', m); });
      document.getElementById('im-conta').textContent = n + (n === 1 ? ' marcado' : ' marcados');
    };
    linhas.forEach(function (tr) {
      // a linha inteira marca e desmarca (a caixinha continua funcionando sozinha)
      tr.addEventListener('click', function (ev) { if (ev.target.closest('select,input')) return; ck(tr).checked = !ck(tr).checked; conta(); });
      ck(tr).addEventListener('change', conta);
      const g = tr.querySelector('.im-g'); if (g) g.addEventListener('change', function () { if (this.value) { ck(tr).checked = true; conta(); } });
    });
    const visiveis = function () { return linhas.filter(function (tr) { return !tr.classList.contains('fora'); }); };
    ligaBusca('im-busca', function () {
      const q = opChave(siV('im-busca')); let n = 0;
      linhas.forEach(function (tr) { const some = !!q && tr.dataset.nome.indexOf(q) < 0; tr.classList.toggle('fora', some); if (!some) n++; });
      document.getElementById('im-nenhum').style.display = n ? 'none' : '';
    }, 0);
    document.getElementById('im-rec').addEventListener('click', function () { linhas.forEach(function (tr) { ck(tr).checked = !!tr.dataset.rec; }); conta(); });
    document.getElementById('im-todos').addEventListener('click', function () { visiveis().forEach(function (tr) { ck(tr).checked = true; }); conta(); });
    document.getElementById('im-nada').addEventListener('click', function () { linhas.forEach(function (tr) { ck(tr).checked = false; }); conta(); });
    conta();
    document.getElementById('im-ok').addEventListener('click', async function () {
      const marcados = linhas.filter(function (tr) { return ck(tr).checked; }), topo = siV('im-gestor'), botao = this;
      if (!marcados.length) return toast('Marque pelo menos um cliente (é só clicar no nome dele)', true);
      const itens = marcados.map(function (tr) { const g = tr.querySelector('.im-g'); return { customer_id: tr.dataset.id, gestor_id: (g && g.value) || topo, status: siV('im-st') }; });
      if (itens.some(function (i) { return !i.gestor_id; })) { document.getElementById('im-gestor').focus(); return toast('Escolha o gestor que vai receber os clientes', true); }
      // de 10 em 10, para a lista grande não estourar o tempo do servidor — e mostrando o andamento
      const feitos = [], pulados = []; let erro = '';
      botao.disabled = true;
      for (let i = 0; i < itens.length && !erro; i += 10) {
        if (itens.length > 10) document.getElementById('im-conta').textContent = 'Trazendo… ' + i + ' de ' + itens.length;
        try { const r = await apiOp('op_importar', { body: { itens: itens.slice(i, i + 10) } }); feitos.push.apply(feitos, r.importados || []); pulados.push.apply(pulados, r.pulados || []); }
        catch (e) { erro = e.message || 'erro'; }
      }
      botao.disabled = false;
      if (feitos.length) toast(feitos.length + (feitos.length === 1 ? ' cliente trazido' : ' clientes trazidos'));
      OPG = null; OP = null; opRecarregaAtual();
      if (!erro && !pulados.length) { if (alvo) siFecha(); else opImportar(); return; }
      await opImportar(gestorId);                                              // a lista volta só com quem ainda falta
      const saida = document.getElementById('im-saida');
      if (saida) saida.innerHTML = '<div class="si-aviso" style="margin-top:14px">' + (erro ? '<b>Parou no meio:</b> ' + esc(erro) + '. ' + feitos.length + (feitos.length === 1 ? ' cliente já entrou' : ' clientes já entraram') + ' e ' + (feitos.length === 1 ? 'está salvo' : 'estão salvos') + '; marque os que faltam e clique de novo.' : '') +
        (pulados.length ? (erro ? '<br>' : '') + '<b>' + pulados.length + (pulados.length === 1 ? ' não entrou:' : ' não entraram:') + '</b><br>' + pulados.map(function (p) { return esc((p.nome || 'cliente') + ' — ' + p.motivo); }).join('<br>') : '') + '</div>';
    });
  } catch (e) { corpo.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

/* ============================================================
   TELA — LIDERANÇAS
   ============================================================ */
async function carregaOpLider() {
  const alvo = document.getElementById('painel-oplider');
  if (!alvo) return;
  if (!OPL) alvo.innerHTML = '<div class="spinner"></div>';
  try {
    await opBase();
    OPL = await apiOp('op_lideres', { params: siParams({ lider_id: '', gestor_id: '', produto: '', nicho: '', closer: '', sdr: '' }) });
    desenhaOpLider();
  } catch (e) { alvo.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>'; }
}
function desenhaOpLider() {
  const alvo = document.getElementById('painel-oplider'), d = OPL, eu = OPB.eu;
  const mini = function (rot, v) { return '<div><span>' + rot + '</span><b>' + v + '</b></div>'; };
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">O resultado de cada equipe no período: base, capacidade, renovações, churn e o que falta fechar na semana.</div><div class="small" style="margin-top:4px"><b>' + esc(d.periodo.rotulo) + '</b> · ' + siData(d.periodo.de) + ' a ' + siData(d.periodo.ate) + '</div></div></div>' +
    siFiltros(['periodo']) +
    (d.sem_lider.length ? '<div class="si-aviso">' + d.sem_lider.length + (d.sem_lider.length === 1 ? ' gestor está' : ' gestores estão') + ' sem líder: ' + esc(d.sem_lider.map(function (g) { return g.nome; }).join(', ')) + '. Defina em Gestores de tráfego → Head e líderes.</div>' : '') +
    (d.lideres.length ? '<div class="si-dois">' + d.lideres.map(function (l) {
      const fx = l.ocupacao === null ? 'sem' : (l.ocupacao > 100 ? 'sobrecarga' : (l.ocupacao >= 85 ? 'limite' : (l.ocupacao >= 60 ? 'saudavel' : 'ociosa')));
      return '<div class="card si-sec" style="margin:0"><h3>' + esc(l.nome) + '</h3><div class="sub">' + l.gestores + (l.gestores === 1 ? ' gestor' : ' gestores') + ' de ' + d.lider_capacidade + ' que um líder comporta</div>' +
        '<div class="si-gnum">' + siNum(l.ativos) + '<span>de ' + siNum(l.capacidade) + ' clientes ativos</span></div>' +
        siOcupacao(l.ocupacao, fx, { sobrecarga: 'Sobrecarga', limite: 'Ideal / no limite', saudavel: 'Ocupação saudável', ociosa: 'Com espaço' }[fx], l.disponivel === null ? '' : l.disponivel + (l.disponivel === 1 ? ' vaga' : ' vagas')) +
        '<div class="si-mini">' + mini('Novos clientes', siNum(l.novos)) + mini('Crescimento líquido', siValor(l.crescimento, 'saldo')) + mini('Recebidos de outra equipe', siNum(l.recebidos)) + mini('Transferidos para outra', siNum(l.transferidos)) +
          mini('Renovações', l.renovacoes + ' de ' + l.elegiveis) + mini('Taxa de renovação', l.taxa_renovacao === null ? 'não se aplica' : siPct(l.taxa_renovacao)) + mini('Churn', siNum(l.churn)) + mini('Taxa de churn', l.taxa_churn === null ? '—' : siPct(l.taxa_churn)) +
          mini('Clientes em risco', siNum(l.em_risco)) + mini('Fechamentos pendentes', siNum(l.fechamentos_pendentes)) + '</div>' +
        '<h4 style="font-size:13px;margin:16px 0 8px;color:var(--label-2);font-weight:500">Gestores da equipe</h4>' + (l.gestores_nomes.length ? l.gestores_nomes.map(function (g) {
          const o = g.capacidade ? Math.round(g.ativos / g.capacidade * 1000) / 10 : null, f = o === null ? 'sem' : (o > 100 ? 'sobrecarga' : (o >= 85 ? 'limite' : (o >= 60 ? 'saudavel' : 'ociosa')));
          return '<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:4px"><span><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:7px"></i>' + esc(g.nome) + '</span><span class="small muted">' + g.ativos + ' de ' + g.capacidade + '</span></div>' +
            '<div class="op-trilho"><div class="op-fita" data-pct="' + Math.min(100, o || 0) + '" style="height:100%;border-radius:999px;width:0;background:' + SI_FAIXA_COR[f] + ';transition:width .6s cubic-bezier(.22,1,.36,1)"></div></div></div>';
        }).join('') : '<div class="small muted">Nenhum gestor nesta equipe.</div>') + '</div>';
    }).join('') + '</div>' : '<div class="card si-vazio">' + (eu.nivel === 'gestor' ? 'Essa visão é das lideranças.' : 'Nenhum líder cadastrado ainda. Cadastre em Gestores de tráfego → Head e líderes.') + '</div>') + '</div>';
  siLigaFiltros(alvo, carregaOpLider);
  opAnima('painel-oplider');
}
