/* ============================================================
   AGENTES DE IA — etapa 3: a SALA
   ------------------------------------------------------------
   O time trabalhando, desenhado. Nada aqui é enfeite solto: cada
   coisa que se mexe vem do que aconteceu de verdade —
     * quem tem tarefa marcada aparece com o aviso do que vai fazer;
     * quando um agente fala com outro (conversa interna), o boneco
       anda até a mesa do colega e o balão mostra o que foi dito;
     * quando alguém responde no grupo do cliente, o balão aparece
       na própria mesa;
     * o painel da parede mostra os pedidos e os números reais.
   A tela só lê (ia_atd_sala). Usa os ajudantes de admin-agentes.js
   e o "celular" de admin-agentes-atendimento.js.
   ============================================================ */
const IAS = { d: null, vistos: null, filaAnim: [], animando: false, relogio: null, seq: 0, selo: '' };
// onde fica a mesa de cada função (em % da sala): a do Head é a mesa central
const IAS_POS = { suporte: [16, 66], designer: [33, 66], head: [50, 62], editor_video: [67, 66], gestor_trafego: [84, 66], cs: [30, 93], analista: [70, 93] };
// o jeito de cada boneco quando o agente ainda não tem foto: pele, cabelo e corte
const IAS_CARA = { suporte: ['#f1c7a0', '#3a2616', 'curto'], head: ['#eebd93', '#2a1a12', 'longo'], designer: ['#c98f65', '#16121c', 'curto'], editor_video: ['#f3d2b0', '#c9912f', 'curto'],
  gestor_trafego: ['#e8b98f', '#4a2e1a', 'barba'], cs: ['#f0c39c', '#1f1410', 'coque'], analista: ['#f4cfae', '#7a4526', 'longo'] };

(function iasEstilo() {
  if (document.getElementById('ias-estilo')) return;
  const e = document.createElement('style');
  e.id = 'ias-estilo';
  e.textContent =
    '.ias-wrap{margin:16px 0 44px}.ias-rolo{overflow-x:auto;border-radius:20px;border:1px solid var(--hairline);background:#0d0b16;box-shadow:var(--shadow-2)}' +
    '.ias-sala{position:relative;min-width:880px;aspect-ratio:16/9.4;container-type:inline-size;overflow:hidden;color:#efeaff;user-select:none}' +
    // parede
    '.ias-parede{position:absolute;inset:0 0 60% 0;background:radial-gradient(ellipse 22% 70% at 50% 0,rgba(255,236,200,.16),transparent 70%),radial-gradient(ellipse 14% 60% at 17% 0,rgba(196,181,253,.14),transparent 70%),linear-gradient(180deg,#15121f,#221b36)}' +
    '.ias-rodape{position:absolute;left:0;right:0;top:40%;height:.5cqw;background:#8b5cf6;box-shadow:0 0 2.6cqw .7cqw rgba(139,92,246,.5);z-index:1}' +
    '.ias-marca{position:absolute;left:44%;top:22%;transform:translateX(-50%);text-align:center;white-space:nowrap}.ias-marca b{display:block;font-size:4.1cqw;font-weight:780;letter-spacing:-.035em;font-style:italic;line-height:1}' +
    '.ias-marca b i{display:inline-block;color:#fbbf24;font-style:normal;margin-right:.4cqw;transform:skewX(-8deg)}.ias-marca span{display:block;font-size:1.02cqw;letter-spacing:.36em;opacity:.78;margin-top:.7cqw}' +
    '.ias-lema{position:absolute;left:3%;top:16%;font-size:1.55cqw;font-weight:650;line-height:1.45;color:#ddd6fe;text-shadow:0 0 1.4cqw rgba(139,92,246,.95);transform:rotate(-5deg)}.ias-lema::after{content:"";display:block;width:2.6cqw;height:.28cqw;margin-top:.5cqw;background:#fbbf24;border-radius:1cqw}' +
    '.ias-estante{position:absolute;left:19%;top:10%;width:11%;height:72%;border-left:.25cqw solid #3a2c1e;border-right:.25cqw solid #3a2c1e;background:repeating-linear-gradient(180deg,transparent 0 31%,#7a5230 31% 34%)}' +
    '.ias-estante::before{content:"";position:absolute;left:14%;top:6%;width:34%;height:24%;border-radius:50% 50% 40% 40%;background:radial-gradient(circle at 35% 30%,#4ade80,#166534)}.ias-estante::after{content:"";position:absolute;right:16%;top:44%;width:26%;height:20%;background:linear-gradient(90deg,#fbbf24 0 30%,#8b5cf6 30% 62%,#f59e0b 62%);border-radius:.2cqw}' +
    '.ias-quadro{position:absolute;right:1.6%;top:6%;width:37%;display:grid;grid-template-columns:minmax(0,1fr) 9.4cqw;gap:.7cqw;z-index:2}' +
    '.ias-ped{background:rgba(16,12,30,.94);border:1px solid rgba(139,92,246,.6);border-radius:1.1cqw;padding:.9cqw 1cqw;min-height:15cqw;box-shadow:0 0 2cqw rgba(139,92,246,.25)}.ias-ped h3{margin:0 0 .5cqw;font-size:max(11px,1.3cqw);font-weight:650}' +
    '.ias-ped div{display:flex;gap:.6cqw;align-items:center;justify-content:space-between;padding:.4cqw 0;border-top:1px solid rgba(255,255,255,.09);font-size:max(9.5px,.98cqw)}.ias-ped div span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.ias-ped em{flex:none;font-style:normal;font-size:max(8.5px,.84cqw);font-weight:650;padding:.14cqw .55cqw;border-radius:.5cqw;background:#2563eb;color:#fff}.ias-ped em.em_producao{background:#7c3aed}.ias-ped em.aguardando_cliente{background:#b45309}.ias-ped em.escalada{background:#b91c1c}' +
    '.ias-ped p{margin:.5cqw 0 0;font-size:max(9.5px,.98cqw);opacity:.7}' +
    '.ias-nums{display:grid;gap:.6cqw}.ias-nums div{background:rgba(16,12,30,.94);border:1px solid rgba(139,92,246,.6);border-radius:1cqw;padding:.55cqw .75cqw}.ias-nums small{display:block;font-size:max(8.5px,.84cqw);opacity:.78}.ias-nums b{font-size:max(15px,1.9cqw);font-weight:700;font-variant-numeric:tabular-nums}' +
    // chão
    '.ias-chao{position:absolute;inset:40% 0 0 0;background:repeating-linear-gradient(90deg,rgba(0,0,0,0) 0 8.2cqw,rgba(60,32,10,.35) 8.2cqw 8.35cqw),linear-gradient(180deg,#b9895c,#c79a6c 45%,#b98556)}' +
    '.ias-tapete{position:absolute;left:5%;right:5%;top:53%;height:20%;border-radius:1.4cqw;background:linear-gradient(180deg,#4b4660,#3d3852);box-shadow:inset 0 0 0 .3cqw rgba(255,255,255,.05)}' +
    '.ias-planta{position:absolute;width:4cqw;height:6.4cqw;transform:translate(-50%,-100%)}.ias-planta::before{content:"";position:absolute;left:4%;right:4%;top:0;height:64%;border-radius:50% 50% 44% 44%;background:radial-gradient(circle at 32% 28%,#6ee7a0,#15803d 70%)}' +
    '.ias-planta::after{content:"";position:absolute;left:24%;right:24%;bottom:0;height:40%;border-radius:.3cqw .3cqw .8cqw .8cqw;background:linear-gradient(180deg,#efe9dc,#cfc6b4)}' +
    '.ias-redonda{position:absolute;left:50%;top:100%;width:17cqw;height:5.6cqw;transform:translate(-50%,-70%);border-radius:50%;background:radial-gradient(ellipse at 50% 30%,#a8703f,#7a4d28);box-shadow:0 .7cqw 0 #54341a}' +
    // mesas
    '.ias-mesa{position:absolute;width:14.5cqw;height:6cqw;transform:translate(-50%,-52%);pointer-events:none}.ias-mesa.central{width:17cqw}' +
    '.ias-mesa .tampo{position:absolute;inset:46% 0 20% 0;border-radius:.45cqw;background:linear-gradient(180deg,#b17a48,#8f5e33);box-shadow:0 .65cqw 0 #5a3a1f,0 1.4cqw 1.6cqw rgba(0,0,0,.25)}' +
    '.ias-mesa .pe{position:absolute;bottom:0;width:.5cqw;height:20%;background:#2a2233}.ias-mesa .pe.a{left:7%}.ias-mesa .pe.b{right:7%}' +
    '.ias-mesa .tela{position:absolute;left:50%;bottom:50%;width:6.2cqw;height:3.8cqw;transform:translateX(-50%);border-radius:.45cqw;background:linear-gradient(160deg,#1b1630,#0f0c1c);border:.26cqw solid #2e2748;display:grid;place-items:center;color:#fbbf24;font-size:1.8cqw;font-weight:800;transition:box-shadow .3s ease,border-color .3s ease}' +
    '.ias-mesa .tela::after{content:"";position:absolute;left:40%;right:40%;top:100%;height:.7cqw;background:#2e2748}.ias-mesa.viva .tela{box-shadow:0 0 2cqw rgba(167,139,250,.85);border-color:#a78bfa}' +
    '.ias-mesa .coisa{position:absolute;right:9%;bottom:52%;width:1.1cqw;height:1.7cqw;border-radius:.25cqw .25cqw .4cqw .4cqw;background:#7c3aed}.ias-mesa:nth-of-type(odd) .coisa{right:auto;left:9%;background:#22c55e;border-radius:50% 50% .3cqw .3cqw}' +
    // bonecos
    '.ias-p{position:absolute;transform:translate(-50%,-100%);transition:left 1.5s cubic-bezier(.45,0,.3,1),top 1.5s cubic-bezier(.45,0,.3,1);display:flex;flex-direction:column;align-items:center;cursor:default}' +
    '.ias-p.fora .ias-fig{opacity:.5;filter:grayscale(.75)}.ias-p.fora .ias-tag{opacity:.7}' +
    '.ias-tag{display:flex;gap:.6cqw;align-items:center;padding:.38cqw .85cqw .42cqw;border-radius:.9cqw;background:rgba(22,16,40,.95);border:1px solid rgba(139,92,246,.65);white-space:nowrap;margin-bottom:.5cqw;box-shadow:0 .3cqw 1.2cqw rgba(0,0,0,.4)}' +
    '.ias-tag b{font-size:max(10px,1.08cqw);font-weight:650;display:block;line-height:1.2}.ias-tag span{display:flex;gap:.38cqw;align-items:center;font-size:max(9px,.94cqw);opacity:.92;line-height:1.25}.ias-tag i{width:.62cqw;height:.62cqw;min-width:5px;min-height:5px;border-radius:50%;background:#6b7280;flex:none}.ias-tag i.on{background:#4ade80;box-shadow:0 0 .6cqw #4ade80}' +
    '.ias-faz{font-size:max(9px,.9cqw);padding:.18cqw .65cqw;border-radius:.6cqw;background:#fbbf24;color:#231a02;font-weight:650;white-space:nowrap;margin-bottom:.4cqw;max-width:23cqw;overflow:hidden;text-overflow:ellipsis}' +
    '.ias-fig{position:relative;display:flex;flex-direction:column;align-items:center}' +
    '.ias-cadeira{position:absolute;left:50%;top:1.6cqw;width:6.4cqw;height:6.6cqw;transform:translateX(-50%);border-radius:1.4cqw 1.4cqw .6cqw .6cqw;background:linear-gradient(180deg,#2c2640,#1b1729);z-index:0}' +
    '.ias-cab{position:relative;width:4.9cqw;height:4.9cqw;border-radius:50%;background:var(--pele,#f1c7a0) center/cover;border:.24cqw solid #1b1528;z-index:2}' +
    '.ias-cab .cabelo{position:absolute;inset:-9% -9% 44% -9%;border-radius:50% 50% 38% 38%;background:var(--cabelo,#3a2616)}.ias-crina{position:absolute;left:50%;top:-.4cqw;width:6.2cqw;height:6.9cqw;transform:translateX(-50%);border-radius:50% 50% 30% 30%;z-index:1}' +
    '.ias-cab.coque .cabelo::after{content:"";position:absolute;left:32%;right:32%;top:-34%;height:54%;border-radius:50%;background:var(--cabelo)}.ias-cab.barba::after{content:"";position:absolute;inset:56% 12% -4% 12%;border-radius:20% 20% 50% 50%;background:var(--cabelo)}' +
    '.ias-cab .olhos{position:absolute;left:30%;top:52%;width:9%;height:11%;border-radius:50%;background:#1b1528;box-shadow:1.55cqw 0 0 #1b1528;z-index:1}' +
    '.ias-cab.foto .cabelo,.ias-cab.foto .olhos,.ias-cab.foto::after{display:none}' +
    '.ias-corpo{position:relative;width:6cqw;height:3.9cqw;margin-top:-.8cqw;border-radius:2.2cqw 2.2cqw .6cqw .6cqw;background:linear-gradient(180deg,#8b5cf6,#5b21b6);z-index:1}' +
    '.ias-pernas{width:3.4cqw;height:2.2cqw;margin-top:-.2cqw;background:linear-gradient(90deg,#221b33 0 42%,transparent 42% 58%,#221b33 58%);border-radius:0 0 .4cqw .4cqw;z-index:1}' +
    '.ias-p.em-pe .ias-cadeira{display:none}' +
    '.ias-p.anda .ias-fig{animation:ias-passo .34s ease-in-out infinite alternate}@keyframes ias-passo{from{transform:translateY(0) rotate(-2.5deg)}to{transform:translateY(-.55cqw) rotate(2.5deg)}}' +
    '.ias-fala{position:absolute;left:50%;bottom:100%;transform:translate(-50%,-.6cqw);width:max-content;max-width:26cqw;padding:.7cqw .9cqw;border-radius:1.1cqw;background:#fff;color:#1c1630;font-size:max(10.5px,1.06cqw);line-height:1.35;box-shadow:0 .6cqw 1.8cqw rgba(0,0,0,.45);z-index:300;animation:ias-surge .25s ease-out;overflow-wrap:anywhere}' +
    '.ias-fala::after{content:"";position:absolute;left:50%;top:100%;border:.65cqw solid transparent;border-top-color:#fff;transform:translateX(-50%)}.ias-fala small{display:block;font-size:max(9px,.86cqw);font-weight:650;color:#6d28d9;margin-bottom:.15cqw}' +
    '@keyframes ias-surge{from{opacity:0;transform:translate(-50%,.4cqw)}to{opacity:1;transform:translate(-50%,-.6cqw)}}' +
    '.ias-digita{display:inline-flex;gap:.25cqw;margin-left:.4cqw}.ias-digita u{width:.45cqw;height:.45cqw;min-width:3px;min-height:3px;border-radius:50%;background:#231a02;animation:ias-pt 1s infinite}.ias-digita u:nth-child(2){animation-delay:.18s}.ias-digita u:nth-child(3){animation-delay:.36s}@keyframes ias-pt{0%,60%,100%{opacity:.25}30%{opacity:1}}' +
    '.ias-aviso{position:absolute;left:50%;bottom:2.6%;transform:translateX(-50%);padding:.5cqw 1.2cqw;border-radius:2cqw;background:rgba(16,12,30,.92);border:1px solid rgba(255,255,255,.2);font-size:max(10.5px,1.05cqw);white-space:nowrap;z-index:250}' +
    // embaixo da sala
    '.ias-baixo{display:grid;grid-template-columns:360px minmax(0,1fr);gap:18px;align-items:start;margin-top:18px}.ias-baixo h2{margin:0 0 4px;font-size:16px;font-weight:650}.ias-baixo .sub{margin:0 0 10px;font-size:13px}' +
    '.ias-baixo .iaa-cel{margin:0;width:100%}.ias-baixo .iaa-tela{height:420px}' +
    '.ias-agora{display:grid;gap:6px}.ias-agora div{padding:10px 12px;border:1px solid var(--hairline);border-radius:10px;font-size:13.5px;color:var(--label-2);background:var(--surface)}.ias-agora b{color:var(--label);font-weight:600}' +
    '.ias-legenda{margin:12px 0 0;font-size:13px;line-height:1.55;color:var(--label-2)}' +
    '@media (max-width:860px){.ias-baixo{grid-template-columns:1fr}.ias-baixo .iaa-cel{width:min(360px,100%)}}' +
    '@media (prefers-reduced-motion:reduce){.ias-p{transition:none}.ias-p.anda .ias-fig,.ias-digita u,.ias-fala{animation:none}}';
  document.head.appendChild(e);
})();

function iasCurto(t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; }
function iasLugar(funcao) { return IAS_POS[funcao] || [50, 80]; }

async function carregaIaSala() {
  const el = document.getElementById('ia-sala');
  if (!el) return;
  el.innerHTML = '<div class="loading-page">Carregando…</div>';
  IAS.vistos = null; IAS.selo = ''; IAS.filaAnim = []; IAS.animando = false;
  if (!IAS.relogio) IAS.relogio = setInterval(function () { if (!document.hidden && iaVisivel('iasala')) iasBusca(false); }, 5000);
  await iasBusca(true);
}
async function iasBusca(forca) {
  const el = document.getElementById('ia-sala');
  if (!el) return;
  const pedido = ++IAS.seq;
  let d;
  try { d = await apiCm('ia_atd_sala'); } catch (e) { if (forca) iaErro(el, e); return; }
  if (pedido !== IAS.seq) return;
  IAS.d = d;
  await iaCarregaFotos(d.agentes);
  if (forca || !document.getElementById('ias-sala')) iasMonta(el, d);
  iasAtualiza(d);
  // a primeira leitura só marca o que já aconteceu; daí em diante, cada conversa nova vira movimento
  if (!IAS.vistos) { IAS.vistos = {}; d.eventos.forEach(function (ev) { IAS.vistos[ev.id] = true; }); return; }
  const novos = d.eventos.filter(function (ev) { return !IAS.vistos[ev.id]; });
  novos.forEach(function (ev) { IAS.vistos[ev.id] = true; });
  if (novos.length) { IAS.filaAnim = IAS.filaAnim.concat(novos).slice(-6); iasProxima(); }
}
function iasMonta(el, d) {
  el.innerHTML = '<div class="ias-wrap"><div class="ias-rolo"><div class="ias-sala" id="ias-sala" role="img" aria-label="A sala do time de agentes">' +
    '<div class="ias-parede"><div class="ias-lema">Estratégia<br>Performance<br>Resultados</div><div class="ias-estante"></div><div class="ias-marca"><b><i>⚡</i>StartDigital</b><span>ASSESSORIA DE MARKETING</span></div>' +
    '<div class="ias-quadro"><div class="ias-ped" id="ias-ped"></div><div class="ias-nums" id="ias-nums"></div></div></div>' +
    '<div class="ias-chao"></div><div class="ias-rodape"></div><div class="ias-tapete"></div>' +
    '<span class="ias-planta" style="left:4%;top:56%"></span><span class="ias-planta" style="left:96%;top:56%"></span><span class="ias-planta" style="left:8%;top:99%"></span><span class="ias-planta" style="left:92%;top:99%"></span><div class="ias-redonda"></div>' +
    d.agentes.map(function (a) { const p = iasLugar(a.funcao); return '<div class="ias-mesa' + (a.funcao === 'head' ? ' central' : '') + '" data-mesa="' + a.id + '" style="left:' + p[0] + '%;top:' + p[1] + '%;z-index:' + (Math.round(p[1]) + 1) + '"><span class="pe a"></span><span class="pe b"></span><span class="tampo"></span><span class="coisa"></span><span class="tela">⚡</span></div>'; }).join('') +
    d.agentes.map(function (a) { const p = iasLugar(a.funcao); return '<div class="ias-p" data-ag="' + a.id + '" style="left:' + p[0] + '%;top:' + p[1] + '%;z-index:' + Math.round(p[1]) + '"></div>'; }).join('') +
    '<div class="ias-aviso" id="ias-aviso" hidden></div></div></div>' +
    '<div class="ias-baixo"><div><h2>Conversa interna do time</h2><p class="sub">Ao vivo. O cliente não vê esta conversa.</p><div id="ias-cel"></div></div>' +
    '<div><h2>Agora</h2><p class="sub">O que cada agente tem marcado para fazer.</p><div class="ias-agora" id="ias-agora"></div>' +
    '<p class="ias-legenda">Como ler a sala: a etiqueta amarela diz o que o agente vai fazer e a que horas. Quando um agente fala com outro, ele anda até a mesa do colega e o balão mostra o que foi dito. Balão na própria mesa é resposta no grupo do cliente. Boneco apagado é agente sem WhatsApp conectado.</p></div></div></div>';
}
function iasFigura(a) {
  const f = IA.fotos[a.id], c = IAS_CARA[a.funcao] || IAS_CARA.suporte;
  return '<div class="ias-fig"><span class="ias-cadeira"></span>' + (!(f && f.foto) && c[2] === 'longo' ? '<span class="ias-crina" style="background:' + c[1] + '"></span>' : '') + '<span class="ias-cab ' + (f && f.foto ? 'foto' : c[2]) + '" style="' + (f && f.foto ? 'background-image:url(' + f.foto + ')' : '--pele:' + c[0] + ';--cabelo:' + c[1]) + '"><span class="cabelo"></span><span class="olhos"></span></span><span class="ias-corpo"></span><span class="ias-pernas"></span></div>';
}
function iasAtualiza(d) {
  const selo = JSON.stringify([d.agentes, d.pedidos, d.numeros, d.ligado, d.aberto_agora, d.eventos.length, Object.keys(IA.fotos).map(function (k) { return IA.fotos[k].foto_v; })]);
  if (selo === IAS.selo) return;
  IAS.selo = selo;
  d.agentes.forEach(function (a) {
    const p = document.querySelector('.ias-p[data-ag="' + a.id + '"]'), mesa = document.querySelector('.ias-mesa[data-mesa="' + a.id + '"]');
    if (!p) return;
    const fala = p.querySelector('.ias-fala');
    const faz = a.tarefa ? '<div class="ias-faz">' + (a.tarefa.agora ? 'trabalhando agora<span class="ias-digita"><u></u><u></u><u></u></span>' : esc(iasCurto('vai ' + a.tarefa.texto + (a.tarefa.cliente ? ' · ' + a.tarefa.cliente : ''), 64)) + ' · ' + iaaHora(a.tarefa.quando)) + '</div>' : '';
    p.classList.toggle('fora', !a.conectado);
    p.title = (a.nome || a.funcao_nome) + ' — ' + a.funcao_nome + (a.conectado ? '' : (a.fase === 1 ? ' (WhatsApp não conectado)' : ' (próxima fase)'));
    p.innerHTML = '<div class="ias-tag"><div><b>' + esc(a.funcao_nome) + '</b><span><i class="' + (a.conectado ? 'on' : '') + '"></i>' + (a.nome ? esc(a.nome) : 'Sem nome') + '</span></div></div>' + faz + iasFigura(a);
    if (fala) p.appendChild(fala);                                            // o balão que estava aberto continua
    if (mesa) mesa.classList.toggle('viva', !!a.tarefa);
  });
  document.getElementById('ias-ped').innerHTML = '<h3>Pedidos de clientes</h3>' + (d.pedidos.length ? d.pedidos.map(function (p) { return '<div><span>nº ' + p.numero + ' · ' + esc(p.titulo) + ' (' + esc(p.cliente) + ')</span><em class="' + p.status + '">' + esc(p.status_nome) + '</em></div>'; }).join('') : '<p>Nenhum pedido em aberto.</p>');
  document.getElementById('ias-nums').innerHTML = '<div><small>Pedidos abertos</small><b>' + d.numeros.pedidos_abertos + '</b></div><div><small>Clientes atendidos</small><b>' + d.numeros.clientes_atendidos + '</b></div><div><small>Respostas hoje</small><b>' + d.numeros.respostas_hoje + (d.numeros.cortado ? '+' : '') + '</b></div>';
  const aviso = document.getElementById('ias-aviso'), texto = !d.ligado ? 'Atendimento automático desligado: o time está parado.' : (!d.aberto_agora ? 'Fora do horário de atendimento. O time volta ' + iaaQuando(d.abre_em) + '.' : '');
  aviso.hidden = !texto; aviso.textContent = texto;
  iasCelular(d);
  const comTarefa = d.agentes.filter(function (a) { return a.tarefa; });
  document.getElementById('ias-agora').innerHTML = comTarefa.length ? comTarefa.map(function (a) { return '<div><b>' + esc(a.nome || a.funcao_nome) + '</b> ' + (a.tarefa.agora ? 'está trabalhando agora' : 'vai ' + esc(a.tarefa.texto) + (a.tarefa.cliente ? ' de ' + esc(a.tarefa.cliente) : '') + ' ' + iaaQuando(a.tarefa.quando)) + '.</div>'; }).join('')
    : '<div>' + (d.ligado ? 'Ninguém tem tarefa marcada agora. O time se mexe quando um cliente escreve.' : 'Ligue o atendimento em Agentes de IA → Atendimento.') + '</div>';
}
function iasCelular(d) {
  const nomes = {}; d.agentes.forEach(function (a) { nomes[a.id] = a; });
  const head = d.agentes.filter(function (a) { return a.funcao === 'head'; })[0], internas = d.eventos.filter(function (ev) { return ev.tipo === 'interna'; }).slice(-14);
  const cx = document.getElementById('ias-cel'), embaixo = (function () { const c = document.getElementById('iaa-chat'); return !c || c.scrollHeight - c.scrollTop - c.clientHeight < 40; })();
  cx.innerHTML = iaaCelular('Time Start · interno', 'Últimas 2 horas', internas.length ? internas.map(function (ev) {
    const de = nomes[ev.de_id] || {}, para = nomes[ev.para_id];
    return '<div class="iaa-b' + (head && ev.de_id === head.id ? ' dir' : '') + '"><span class="q">' + esc(de.nome || de.funcao_nome || 'Agente') + ' <i>· ' + esc(de.funcao_nome || '') + (para ? ' → ' + esc(para.nome || para.funcao_nome) : '') + '</i></span>' + esc(ev.texto) +
      '<span class="h">' + (ev.pedido ? 'nº ' + ev.pedido + ' · ' : '') + esc(ev.cliente) + ' · ' + iaaHora(ev.quando) + '</span></div>';
  }).join('') : '<div class="iaa-vz">O time ainda não conversou nas últimas horas. Quando o Suporte levar um pedido ao Head, a conversa aparece aqui.</div>');
  if (embaixo) iaaDesce();
}
// uma conversa de cada vez: quem fala anda até a mesa do colega, o balão aparece, e ele volta
function iasProxima() {
  if (IAS.animando) return;
  const ev = IAS.filaAnim.shift();
  if (!ev) return;
  const de = document.querySelector('.ias-p[data-ag="' + ev.de_id + '"]'), agDe = IAS.d.agentes.filter(function (a) { return a.id === ev.de_id; })[0], agPara = ev.para_id ? IAS.d.agentes.filter(function (a) { return a.id === ev.para_id; })[0] : null;
  if (!de || !agDe || !iaVisivel('iasala')) { iasProxima(); return; }
  IAS.animando = true;
  const calmo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, casa = iasLugar(agDe.funcao);
  const balao = function () {
    const b = document.createElement('div');
    b.className = 'ias-fala';
    b.innerHTML = '<small>' + (ev.tipo === 'grupo' ? 'No grupo de ' + esc(ev.cliente) : 'Para ' + esc(agPara ? (agPara.nome || agPara.funcao_nome) : 'o time') + (ev.pedido ? ' · pedido nº ' + ev.pedido : '')) + '</small>' + esc(iasCurto(ev.texto, 150));
    de.querySelectorAll('.ias-fala').forEach(function (x) { x.remove(); });
    de.appendChild(b);
    return b;
  };
  const fim = function (b) { if (b) b.remove(); IAS.animando = false; setTimeout(iasProxima, 500); };
  if (ev.tipo === 'grupo' || !agPara || calmo) { const b = balao(); setTimeout(function () { fim(b); }, 5200); return; }
  const alvo = iasLugar(agPara.funcao), lado = casa[0] <= alvo[0] ? -9 : 9;
  de.classList.add('anda', 'em-pe'); de.style.left = (alvo[0] + lado) + '%'; de.style.top = (alvo[1] + 5) + '%'; de.style.zIndex = String(Math.round(alvo[1]) + 8);
  setTimeout(function () {
    de.classList.remove('anda');
    const b = balao();
    setTimeout(function () {
      b.remove(); de.classList.add('anda'); de.style.left = casa[0] + '%'; de.style.top = casa[1] + '%';
      setTimeout(function () { de.classList.remove('anda', 'em-pe'); de.style.zIndex = String(Math.round(casa[1])); fim(null); }, 1600);
    }, 5600);
  }, 1600);
}
