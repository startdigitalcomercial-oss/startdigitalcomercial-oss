/* ============================================================
   AGENTES DE IA — etapa 1: o cadastro do time
   ------------------------------------------------------------
   Três telas do grupo "Agentes de IA" do menu:
     Time      — cada agente: nome, foto, jeito de falar, o cérebro
                 (textos, PDFs, imagens, links) e o WhatsApp dele;
     Clientes  — quem o time atende: a ficha (briefing), o grupo de
                 WhatsApp e quem do time já está no grupo;
     Regras    — horário, tempos de resposta e limites.
   O atendimento automático nos grupos entra na etapa seguinte:
   por isso nada aqui envia mensagem para cliente.
   Quem tranca de verdade é o servidor (api/_lib/ia-agentes.js).
   ============================================================ */
const IA = { painel: null, fotos: {}, selo: '', seloCli: '', clientes: null, busca: '', gaveta: null, relogio: null, seq: 0 };

(function iaEstilo() {
  if (document.getElementById('ia-estilo')) return;
  const e = document.createElement('style');
  e.id = 'ia-estilo';
  e.textContent =
    '.ia-topo{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:16px 0 14px}.ia-vago{flex:1}' +
    '.ia-nota{margin:0 0 16px;max-width:780px;font-size:14px;line-height:1.5;color:var(--label-2)}' +
    '.ia-serv{display:flex;gap:6px;flex-wrap:wrap}' +
    '.ia-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin-bottom:40px}' +
    '.ia-card{appearance:none;font:inherit;color:inherit;text-align:left;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:16px;background:var(--surface);border:1px solid var(--hairline);cursor:pointer;transition:border-color .15s ease,box-shadow .15s ease,transform .1s ease}' +
    '.ia-card:hover{border-color:var(--hairline-strong);box-shadow:var(--shadow-2)}.ia-card:active{transform:scale(.99)}.ia-card:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    '.ia-quem{display:flex;gap:12px;align-items:center;min-width:0}.ia-quem>div{min-width:0}.ia-quem .n{font-size:16px;font-weight:650;letter-spacing:-.01em;overflow-wrap:anywhere}.ia-quem .s{font-size:13px;color:var(--label-2);margin-top:1px}' +
    '.ia-av{flex:none;width:48px;height:48px;border-radius:50%;display:grid;place-items:center;background:var(--fill-2);color:var(--label-2);font-weight:650;font-size:17px;background-size:cover;background-position:center;border:1px solid var(--hairline)}.ia-av.g{width:72px;height:72px;font-size:24px}' +
    '.ia-card .p{font-size:13px;line-height:1.45;color:var(--label-2);flex:1}.ia-card .t{display:flex;gap:5px;flex-wrap:wrap}' +
    '.ia-semnome{color:var(--label-3);font-style:italic}.ia-fraco{color:var(--label-3)}.ia-num{font-variant-numeric:tabular-nums}' +
    // listas (clientes, materiais)
    '.ia-tab{border:1px solid var(--hairline);border-radius:14px;background:var(--surface);overflow:hidden}' +
    '.ia-cab,.ia-lin{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.6fr) 90px minmax(0,1.3fr) 110px;gap:12px;align-items:center;padding:0 16px}' +
    '.ia-cab{height:38px;font-size:12px;font-weight:600;color:var(--label-3);border-bottom:1px solid var(--hairline)}' +
    '.ia-lin{min-height:56px;padding-top:9px;padding-bottom:9px;border-bottom:1px solid var(--hairline);font-size:13.5px;cursor:pointer;transition:background-color .12s ease}.ia-lin:last-child{border-bottom:0}.ia-lin:hover{background:var(--fill-1)}' +
    '.ia-lin>div{min-width:0;overflow-wrap:anywhere}.ia-lin .n{font-weight:600;font-size:14px}.ia-rot{display:none;font-size:11px;color:var(--label-3)}' +
    '.ia-vazio{padding:38px 16px;text-align:center;color:var(--label-2);font-size:14px;line-height:1.5}' +
    '.ia-mat{display:grid;gap:8px}.ia-m{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px solid var(--hairline);border-radius:12px;background:var(--surface)}.ia-m.off{opacity:.6}' +
    '.ia-m .ic{flex:none;width:34px;height:34px;border-radius:9px;display:grid;place-items:center;background:var(--fill-2);font-size:11px;font-weight:700;color:var(--label-2);letter-spacing:.02em}' +
    '.ia-m .c{flex:1;min-width:0}.ia-m .n{font-size:14px;font-weight:600;overflow-wrap:anywhere}.ia-m .s{font-size:12.5px;color:var(--label-2);margin-top:2px;overflow-wrap:anywhere}.ia-m .t{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}' +
    '.ia-m .x{font-size:12.5px;color:var(--label-2);margin-top:6px;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}' +
    '.ia-m .a{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}' +
    '.ia-mini{appearance:none;font:inherit;font-size:12.5px;font-weight:550;height:30px;padding:0 11px;border-radius:9px;border:1px solid var(--hairline);background:transparent;color:var(--label);cursor:pointer;white-space:nowrap}' +
    '.ia-mini:hover{border-color:var(--hairline-strong)}.ia-mini.perigo{color:var(--red-soft)}.ia-mini:disabled{opacity:.5;cursor:default}' +
    '.ia-sec{margin:22px 0 8px;font-size:12.5px;font-weight:600;color:var(--label-2)}.ia-sec:first-child{margin-top:0}' +
    '.ia-duas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}.ia-duas .field{margin:0}.ia-duas .larga{grid-column:1/-1}' +
    '.ia-falta{margin:0 0 14px;padding:12px 14px;border-radius:12px;background:var(--orange-tint);color:var(--orange-soft);font-size:13.5px;line-height:1.5}.ia-falta ul{margin:4px 0 0;padding-left:18px}.ia-falta.ok{background:var(--green-tint);color:var(--green-soft)}' +
    '.ia-time{display:grid;gap:6px}.ia-time div{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid var(--hairline);border-radius:10px;font-size:13.5px}' +
    '.ia-grupos{display:grid;gap:6px;max-height:46vh;overflow:auto;margin-top:10px}.ia-g{appearance:none;font:inherit;color:inherit;text-align:left;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--hairline);border-radius:10px;background:transparent;cursor:pointer}' +
    '.ia-g:hover{border-color:var(--hairline-strong);background:var(--fill-1)}.ia-g:disabled{opacity:.55;cursor:default}.ia-g b{font-weight:600;overflow-wrap:anywhere}.ia-g small{color:var(--label-3);white-space:nowrap}' +
    '.ia-eq{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 34px;gap:8px;margin-bottom:8px}.ia-eq input{min-width:0}' +
    '.ia-qr{display:grid;place-items:center;gap:10px;padding:6px 0 2px;text-align:center}.ia-qr img{width:240px;height:240px;border-radius:12px;background:#fff;padding:8px}' +
    '.ia-cx{display:flex;gap:8px;align-items:center;font-size:13.5px;cursor:pointer}.ia-cx input{width:16px;height:16px;margin:0;flex:none;accent-color:var(--accent)}' +
    // gaveta e janela
    '.ia-fundo{position:fixed;inset:0;z-index:57;background:rgba(0,0,0,.34);opacity:0;transition:opacity .22s ease}.ia-fundo.aberto{opacity:1}' +
    '.ia-gv{position:fixed;top:0;right:0;bottom:0;z-index:58;width:min(660px,100%);display:flex;flex-direction:column;background:var(--canvas);border-left:1px solid var(--hairline);box-shadow:var(--shadow-3);transform:translateX(28px);opacity:0;transition:transform .24s cubic-bezier(.3,0,.2,1),opacity .2s ease}' +
    '.ia-gv.aberto{transform:none;opacity:1}.ia-gv-cab{display:flex;gap:14px;align-items:center;padding:18px 22px 14px}.ia-gv-cab>div.c{flex:1;min-width:0}' +
    '.ia-gv-cab h2{margin:0;font-size:19px;font-weight:650;letter-spacing:-.02em;overflow-wrap:anywhere}.ia-gv-cab .s{font-size:13px;color:var(--label-2);margin-top:2px}' +
    '.ia-x{flex:none;width:34px;height:34px;border-radius:10px;border:1px solid var(--hairline);background:transparent;color:var(--label);cursor:pointer;font-size:16px;line-height:1}.ia-x:hover{border-color:var(--hairline-strong)}' +
    '.ia-gv-abas{padding:0 22px 12px;border-bottom:1px solid var(--hairline)}.ia-gv-abas .segmented{display:inline-flex;max-width:100%;overflow-x:auto}.ia-gv-abas .segmented button{flex:0 0 auto;white-space:nowrap}' +
    '.ia-gv-corpo{flex:1;overflow-y:auto;padding:18px 22px 44px}' +
    '.ia-mfundo{position:fixed;inset:0;z-index:82;background:rgba(0,0,0,.5);display:grid;place-items:center;padding:16px}' +
    '.ia-modal{width:min(580px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface);border:1px solid var(--hairline);border-radius:18px;padding:20px 22px;box-shadow:var(--shadow-3)}' +
    '.ia-modal h3{margin:0 0 4px;font-size:18px;font-weight:650;letter-spacing:-.015em}.ia-modal .sub{margin:0 0 14px}.ia-modal .pe,.ia-pe{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}' +
    '.ia-modal textarea,.ia-gv textarea{resize:vertical}' +
    '[hidden].ia-esc{display:none!important}' +
    '@media (max-width:860px){.ia-cab{display:none}.ia-lin{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.ia-lin>div:first-child{grid-column:1/-1}.ia-rot{display:block}.ia-duas{grid-template-columns:1fr}' +
    '.ia-gv-cab,.ia-gv-corpo{padding-left:16px;padding-right:16px}.ia-gv-abas{padding-left:16px;padding-right:16px}.ia-eq{grid-template-columns:minmax(0,1fr) 34px}.ia-eq input:first-child{grid-column:1/-1}}' +
    '@media (prefers-reduced-motion:reduce){.ia-gv,.ia-fundo,.ia-card,.ia-lin{transition:none}}';
  document.head.appendChild(e);
})();

/* ---------------- ajudantes ---------------- */
// O grupo do menu nasce escondido: só aparece para quem o servidor diz que pode ver (Dono e RH com o módulo).
function iaAjustaMenu(eu) {
  const g = document.querySelector('#abas .nav-grupo[data-grupo="agentes"]');
  if (g) g.style.display = eu && Array.isArray(eu.menu) && eu.menu.indexOf('iatime') >= 0 ? '' : 'none';
}
function iaFone(n) {
  n = String(n || '').replace(/\D+/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return n.length === 11 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7) : (n.length === 10 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6) : n);
}
function iaTamanho(b) { b = Number(b) || 0; return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function iaQuando(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; }
function iaNome(a) { return a.nome ? esc(a.nome) : '<span class="ia-semnome">Sem nome</span>'; }
function iaAvatar(a, grande) {
  const f = IA.fotos[a.id];
  return '<span class="ia-av' + (grande ? ' g' : '') + '"' + (f && f.foto ? ' style="background-image:url(' + f.foto + ')"' : '') + ' aria-hidden="true">' + (f && f.foto ? '' : esc((a.nome || a.funcao_nome || '?').trim().charAt(0).toUpperCase())) + '</span>';
}
const IA_COR = { conectado: 'tag-verde', aguardando: 'tag-ambar', desconectado: 'tag-vermelho', ausente: 'tag-vermelho', sem_numero: '' };
function iaTagWhats(a) { return '<span class="tag ' + (IA_COR[a.estado] || '') + '">WhatsApp: ' + esc(a.estado === 'conectado' && a.numero ? iaFone(a.numero) : a.estado_nome.toLowerCase()) + '</span>'; }
function iaErro(el, e) { el.innerHTML = '<div class="alert alert-erro" style="margin-top:18px">' + esc(e.message) + '</div>'; }
async function iaCarregaFotos(agentes) {
  // só busca de novo quando alguma foto mudou (as fotos não vêm na lista para ela ficar leve)
  if (!agentes.some(function (a) { return a.foto_v && (!IA.fotos[a.id] || IA.fotos[a.id].foto_v !== a.foto_v); })) return;
  try { const r = await apiCm('ia_fotos'); IA.fotos = {}; r.fotos.forEach(function (f) { IA.fotos[f.id] = f; }); } catch (e) { /* sem foto: fica a inicial */ }
}
// janela no meio da tela (fecha no X, no fundo e no Esc)
function iaModal(html) {
  iaFechaModal();
  const f = document.createElement('div');
  f.className = 'ia-mfundo'; f.id = 'ia-mfundo';
  f.innerHTML = '<div class="ia-modal" role="dialog" aria-modal="true">' + html + '</div>';
  f.addEventListener('mousedown', function (ev) { if (ev.target === f && !f.dataset.trava) iaFechaModal(); });
  document.body.appendChild(f);
  f.querySelectorAll('[data-fechar]').forEach(function (b) { b.addEventListener('click', iaFechaModal); });
  const foco = f.querySelector('input:not([type=hidden]):not([type=file]),select,textarea,button');
  if (foco) foco.focus();
  return f;
}
function iaFechaModal() { const f = document.getElementById('ia-mfundo'); if (f) { if (f._aoFechar) f._aoFechar(); f.remove(); } }
// ficha lateral, com abas
function iaGaveta(cab, abas, atual, desenha, aoFechar) {
  iaFechaGaveta(true);
  const fundo = document.createElement('div'); fundo.className = 'ia-fundo'; fundo.id = 'ia-fundo';
  const g = document.createElement('aside'); g.className = 'ia-gv'; g.id = 'ia-gv'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true');
  g.innerHTML = '<div class="ia-gv-cab" id="ia-gv-cab">' + cab + '<button class="ia-x" id="ia-gv-x" aria-label="Fechar">✕</button></div>' +
    '<div class="ia-gv-abas"><div class="segmented" id="ia-gv-abas">' + abas.map(function (a) { return '<button data-a="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div></div><div class="ia-gv-corpo" id="ia-gv-corpo"></div>';
  document.body.appendChild(fundo); document.body.appendChild(g);
  IA.gaveta = { aba: atual, desenha: desenha, aoFechar: aoFechar };
  const vai = function (a) { IA.gaveta.aba = a; g.querySelectorAll('#ia-gv-abas button').forEach(function (b) { b.classList.toggle('on', b.dataset.a === a); }); desenha(a, document.getElementById('ia-gv-corpo')); };
  g.querySelectorAll('#ia-gv-abas button').forEach(function (b) { b.addEventListener('click', function () { vai(b.dataset.a); }); });
  fundo.addEventListener('click', function () { iaFechaGaveta(); });
  document.getElementById('ia-gv-x').addEventListener('click', function () { iaFechaGaveta(); });
  requestAnimationFrame(function () { fundo.classList.add('aberto'); g.classList.add('aberto'); });
  vai(atual);
}
function iaFechaGaveta(semAviso) {
  const g = document.getElementById('ia-gv'), f = document.getElementById('ia-fundo'), era = IA.gaveta;
  if (g) g.remove(); if (f) f.remove();
  IA.gaveta = null;
  if (era && era.aoFechar && !semAviso) era.aoFechar();
}
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape') return;
  const m = document.getElementById('ia-mfundo');
  if (m) { if (!m.dataset.trava) iaFechaModal(); return; }
  if (document.getElementById('ia-gv')) iaFechaGaveta();
});
function iaVisivel(aba) { const s = document.querySelector('section[data-painel="' + aba + '"]'); return !!s && s.style.display !== 'none'; }
// a cada 15 s confere se algo mudou (número conectou, leitura terminou); só redesenha se mudou, e nunca por cima de uma ficha aberta
function iaLigaRelogio() {
  if (IA.relogio) return;
  IA.relogio = setInterval(function () {
    if (document.hidden || document.getElementById('ia-mfundo') || document.getElementById('ia-gv')) return;
    if (iaVisivel('iatime') && document.getElementById('ia-grade')) iaTime(false);
    else if (iaVisivel('iaclientes') && document.getElementById('ia-cli-corpo')) iaClientes(false);
  }, 15000);
}
// reduz a foto no próprio navegador: o banco guarda uma imagem pequena
function iaReduzFoto(arquivo) {
  return new Promise(function (ok, erro) {
    const img = new Image(), url = URL.createObjectURL(arquivo);
    img.onload = function () {
      const L = 256, c = document.createElement('canvas'), lado = Math.min(img.width, img.height);
      c.width = c.height = L;
      c.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, L, L);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = function () { URL.revokeObjectURL(url); erro(new Error('Não consegui abrir essa imagem.')); };
    img.src = url;
  });
}

/* ============================================================
   TIME
   ============================================================ */
async function carregaIaTime() {
  const el = document.getElementById('ia-time');
  if (!el) return;
  el.innerHTML = '<div class="loading-page">Carregando…</div>';
  IA.selo = '';
  iaLigaRelogio();
  await iaTime(true);
}
async function iaTime(forca) {
  const el = document.getElementById('ia-time');
  if (!el) return;
  const pedido = ++IA.seq;
  let d;
  try { d = await apiCm('ia_time'); } catch (e) { if (forca) iaErro(el, e); return; }
  if (pedido !== IA.seq) return;
  IA.painel = d;
  await iaCarregaFotos(d.agentes);
  const selo = JSON.stringify([d.agentes, d.servicos, d.uso, Object.keys(IA.fotos).map(function (k) { return IA.fotos[k].foto_v; })]);
  if (!forca && selo === IA.selo) return;
  IA.selo = selo;
  const s = d.servicos, chip = function (ok, sim, nao) { return '<span class="tag ' + (ok ? 'tag-verde' : 'tag-ambar') + '">' + (ok ? sim : nao) + '</span>'; };
  el.innerHTML = '<div class="ia-topo"><div class="ia-serv">' + chip(s.ia, 'Inteligência artificial: configurada', 'Inteligência artificial: ainda não configurada') +
    chip(s.whatsapp, 'Servidor do WhatsApp: configurado', 'Servidor do WhatsApp: ainda não configurado') + chip(s.imagens, 'Criação de imagens: configurada', 'Criação de imagens: ainda não configurada') + '</div><span class="ia-vago"></span>' +
    (d.uso.arquivos ? '<span class="ia-fraco ia-num" style="font-size:12.5px">Arquivos guardados: ' + d.uso.arquivos + ' · ' + iaTamanho(d.uso.bytes) + (d.uso.cortado ? ' (ou mais)' : '') + '</span>' : '') + '</div>' +
    '<p class="ia-nota">Aqui você monta o time: o nome e a foto de cada agente, o que ele precisa saber (o cérebro) e o WhatsApp dele. Para o time começar a responder nos grupos, ligue em <strong>Agentes de IA → Atendimento</strong>.</p>' +
    '<div class="ia-grade" id="ia-grade">' + d.agentes.map(function (a) {
      return '<button class="ia-card" data-ag="' + a.id + '"><div class="ia-quem">' + iaAvatar(a) + '<div><div class="n">' + iaNome(a) + '</div><div class="s">' + esc(a.funcao_nome) + '</div></div></div>' +
        '<div class="p">' + esc(a.papel) + '</div><div class="t">' + iaTagWhats(a) + '<span class="tag">' + a.materiais + (a.materiais === 1 ? ' material' : ' materiais') + '</span>' +
        (a.materiais_lendo ? '<span class="tag tag-azul">lendo ' + a.materiais_lendo + '</span>' : '') + (a.materiais_falhou ? '<span class="tag tag-vermelho">' + a.materiais_falhou + ' sem leitura</span>' : '') +
        '<span class="tag ' + (a.fase === 1 ? 'tag-roxo' : '') + '">' + (a.fase === 1 ? 'Primeiro beta' : 'Próxima fase') + '</span></div></button>';
    }).join('') + '</div>';
  el.querySelectorAll('[data-ag]').forEach(function (b) { b.addEventListener('click', function () { iaAbreAgente(b.dataset.ag, 'perfil'); }); });
}
async function iaAbreAgente(id, aba) {
  let f;
  try { f = await apiCm('ia_agente', { params: { id: id } }); } catch (e) { toast(e.message, true); return; }
  const cab = function () { return iaAvatar(f.agente) + '<div class="c"><h2>' + iaNome(f.agente) + '</h2><div class="s">' + esc(f.agente.funcao_nome) + '</div></div>'; };
  const refaz = function () { const c = document.getElementById('ia-gv-cab'); if (c) { const x = c.querySelector('#ia-gv-x'); c.innerHTML = cab(); c.appendChild(x); } };
  iaGaveta(cab(), [['perfil', 'Perfil'], ['cerebro', 'Cérebro'], ['whats', 'WhatsApp']], aba || 'perfil', function (a, corpo) {
    if (a === 'perfil') return iaPerfil(corpo, f, refaz);
    if (a === 'cerebro') return iaCerebro(corpo, { agente_id: f.agente.id }, f.materiais, { clientes: f.clientes, intro: 'Tudo o que ' + (f.agente.nome || 'este agente') + ' precisa saber para trabalhar. Só o que estiver aqui (e ligado) entra na cabeça dele.' });
    return iaWhats(corpo, f, refaz);
  }, function () { iaTime(true); });
}
function iaPerfil(corpo, f, refaz) {
  const a = f.agente, pode = IA.painel && IA.painel.pode_mexer, tr = pode ? '' : ' disabled';
  corpo.innerHTML = '<div style="display:flex;gap:16px;align-items:center;margin-bottom:16px">' + iaAvatar(a, true) + (pode ? '<div><label class="btn btn-ghost btn-sm" style="cursor:pointer">Trocar a foto<input type="file" id="ia-p-foto" accept="image/png,image/jpeg,image/webp" hidden></label>' +
      (IA.fotos[a.id] ? ' <button class="ia-mini" id="ia-p-semfoto">Tirar a foto</button>' : '') + '<div class="sub" style="margin:8px 0 0;font-size:12.5px">A foto aparece no time e, depois, na sala.</div></div>' : '') + '</div>' +
    '<div class="field"><label for="ia-p-nome">Nome do agente</label><input id="ia-p-nome" maxlength="40" value="' + esc(a.nome) + '" placeholder="Como ele se chama"' + tr + '></div>' +
    '<div class="field"><label for="ia-p-apres">Como ele se apresenta ao cliente</label><textarea id="ia-p-apres" rows="3" maxlength="600" placeholder="Ex.: Me chamo …, sou do suporte. Obrigado por iniciar o seu projeto conosco."' + tr + '>' + esc(a.apresentacao) + '</textarea></div>' +
    '<div class="field"><label for="ia-p-inst">Jeito de falar e regras só dele</label><textarea id="ia-p-inst" rows="8" maxlength="6000" placeholder="Ex.: Frases curtas. Sempre cumprimenta pelo nome. Nunca promete prazo sem falar com o Head."' + tr + '>' + esc(a.instrucoes) + '</textarea>' +
    '<div class="hint">O que ele faz no time: ' + esc(a.papel) + '</div></div>' +
    (pode ? '<div class="ia-pe"><button class="btn btn-sm" id="ia-p-ok">Salvar</button></div>' : '<p class="sub">O seu acesso é só de consulta nesta tela.</p>');
  if (!pode) return;
  const salva = async function (dados, recado) {
    try { const r = await apiCm('ia_agente_salvar', { body: Object.assign({ id: a.id }, dados) }); Object.assign(f.agente, r.agente, { materiais: a.materiais }); await iaCarregaFotos([f.agente]); refaz(); toast(recado); return true; }
    catch (e) { toast(e.message, true); return false; }
  };
  document.getElementById('ia-p-ok').addEventListener('click', function () { salva({ nome: document.getElementById('ia-p-nome').value, apresentacao: document.getElementById('ia-p-apres').value, instrucoes: document.getElementById('ia-p-inst').value }, 'Agente salvo'); });
  document.getElementById('ia-p-foto').addEventListener('change', async function () {
    const arq = this.files[0]; if (!arq) return;
    try { const foto = await iaReduzFoto(arq); if (await salva({ foto: foto }, 'Foto trocada')) iaPerfil(corpo, f, refaz); } catch (e) { toast(e.message, true); }
  });
  const sem = document.getElementById('ia-p-semfoto');
  if (sem) sem.addEventListener('click', async function () { if (await salva({ foto: null }, 'Foto tirada')) { delete IA.fotos[a.id]; refaz(); iaPerfil(corpo, f, refaz); } });
}

/* ---------------- o cérebro (serve para agente e para cliente) ---------------- */
const IA_SIGLA = { texto: 'TXT', pdf: 'PDF', imagem: 'IMG', link: 'LINK' };
function iaCerebro(corpo, dono, lista, opt) {
  opt = opt || {};
  const pode = IA.painel && IA.painel.pode_mexer, lim = (IA.painel && IA.painel.limites) || { arquivo: 26214400 };
  const refaz = function () { iaCerebro(corpo, dono, lista, opt); };
  const meus = lista.filter(function (m) { return !opt.soDoCliente || !m.agente_id; }), dosAgentes = opt.soDoCliente ? lista.filter(function (m) { return m.agente_id; }) : [];
  const linha = function (m, leitura) {
    const estado = m.leitura === 'pronta' || m.leitura === 'nao_se_aplica' ? '' : '<span class="tag ' + (m.leitura === 'falhou' ? 'tag-vermelho' : 'tag-azul') + '">' + esc(m.leitura_nome) + '</span>';
    return '<div class="ia-m' + (m.ativo ? '' : ' off') + '" data-m="' + m.id + '"><span class="ic">' + IA_SIGLA[m.tipo] + '</span><div class="c"><div class="n">' + esc(m.titulo) + '</div>' +
      '<div class="s">' + [m.tipo_nome, m.tamanho ? iaTamanho(m.tamanho) : '', m.url ? esc(m.url) : '', 'por ' + esc(m.criado_por || '—'), iaQuando(m.criado_em)].filter(Boolean).join(' · ') + '</div>' +
      '<div class="t">' + estado + (m.ativo ? '' : '<span class="tag">Desligado</span>') + (m.cliente_nome ? '<span class="tag tag-roxo">' + esc(m.cliente_nome) + '</span>' : '') + (m.agente_nome ? '<span class="tag tag-roxo">Guardado por ' + esc(m.agente_nome) + '</span>' : '') + '</div>' +
      (m.leitura_erro ? '<div class="s" style="color:var(--' + (m.leitura === 'falhou' ? 'red' : 'orange') + '-soft)">' + esc(m.leitura_erro) + '</div>' : '') + (m.conteudo ? '<div class="x">' + esc(m.conteudo) + '</div>' : '') +
      (leitura ? '' : '<div class="a">' + (pode ? '<button class="ia-mini" data-a="ver">' + (m.tipo === 'imagem' ? 'Anotação' : 'Ver e corrigir') + '</button>' : '') + (m.tem_arquivo ? '<button class="ia-mini" data-a="abrir">Abrir o arquivo</button>' : '') +
        (pode && m.tipo === 'pdf' && m.leitura !== 'lendo' ? '<button class="ia-mini" data-a="ler">' + (m.leitura === 'pronta' ? 'Ler de novo' : 'Ler agora') + '</button>' : '') +
        (pode ? '<button class="ia-mini" data-a="liga">' + (m.ativo ? 'Desligar' : 'Ligar') + '</button><button class="ia-mini perigo" data-a="apaga">Apagar</button>' : '') + '</div>') + '</div></div>';
  };
  corpo.innerHTML = (opt.intro ? '<p class="ia-nota" style="margin-bottom:12px">' + esc(opt.intro) + '</p>' : '') +
    (pode ? '<div class="ia-topo" style="margin-top:0"><button class="btn btn-sm" id="ia-c-arq">Enviar PDF ou imagem</button><button class="btn btn-ghost btn-sm" id="ia-c-txt">Escrever texto</button><button class="btn btn-ghost btn-sm" id="ia-c-link">Adicionar link</button>' +
      '<input type="file" id="ia-c-file" accept="application/pdf,image/png,image/jpeg,image/webp" multiple hidden></div><div id="ia-c-and" class="sub" style="margin:0 0 10px" aria-live="polite"></div>' : '') +
    (meus.length ? '<div class="ia-mat">' + meus.map(function (m) { return linha(m, false); }).join('') + '</div>' : '<div class="ia-vazio">Nada guardado ainda.' + (pode ? '<br>PDF: a IA lê uma vez e mostra o que aprendeu, para você conferir. Vídeo entra como link, com uma anotação do que observar.' : '') + '</div>') +
    (dosAgentes.length ? '<div class="ia-sec">Referências deste cliente guardadas no cérebro dos agentes</div><div class="ia-mat">' + dosAgentes.map(function (m) { return linha(m, true); }).join('') + '</div>' : '');
  const troca = function (novo) { const i = lista.findIndex(function (x) { return x.id === novo.id; }); const junto = i >= 0 ? Object.assign({}, lista[i], novo) : novo; if (i >= 0) lista[i] = junto; else lista.unshift(junto); };
  const ler = async function (m) {
    troca({ id: m.id, leitura: 'lendo', leitura_nome: 'Lendo…', leitura_erro: '' }); refaz();
    try { const r = await apiCm('ia_material_ler', { body: { id: m.id } }); troca(r.material); }
    catch (e) { toast(e.message, true); troca({ id: m.id, leitura: m.leitura, leitura_nome: m.leitura_nome }); }
    if (document.body.contains(corpo)) refaz();
  };
  corpo.querySelectorAll('.ia-m [data-a]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const m = lista.filter(function (x) { return x.id === b.closest('[data-m]').dataset.m; })[0], a = b.dataset.a;
      if (!m) return;
      if (a === 'ver') return iaEditaMaterial(dono, m, opt, function (novo) { troca(novo); refaz(); });
      if (a === 'ler') return ler(m);
      try {
        if (a === 'abrir') { const r = await apiCm('ia_material_abrir', { params: { id: m.id } }); window.open(r.link, '_blank', 'noopener'); return; }
        if (a === 'liga') { const r = await apiCm('ia_material_salvar', { body: { id: m.id, ativo: !m.ativo } }); troca(r.material); refaz(); return; }
        if (a === 'apaga') {
          if (!confirm('Apagar "' + m.titulo + '"? ' + (m.tem_arquivo ? 'O arquivo sai do sistema e não volta.' : 'Não dá para desfazer.'))) return;
          await apiCm('ia_material_apagar', { body: { id: m.id } }); lista.splice(lista.indexOf(m), 1); refaz(); toast('Material apagado');
        }
      } catch (e) { toast(e.message, true); }
    });
  });
  if (!pode) return;
  document.getElementById('ia-c-txt').addEventListener('click', function () { iaEditaMaterial(dono, { tipo: 'texto' }, opt, function (novo) { troca(novo); refaz(); }); });
  document.getElementById('ia-c-link').addEventListener('click', function () { iaEditaMaterial(dono, { tipo: 'link' }, opt, function (novo) { troca(novo); refaz(); }); });
  const campo = document.getElementById('ia-c-file');
  document.getElementById('ia-c-arq').addEventListener('click', function () { campo.click(); });
  campo.addEventListener('change', async function () {
    const arqs = Array.prototype.slice.call(campo.files || []), and = function (t) { const x = document.getElementById('ia-c-and'); if (x) x.textContent = t; };
    const paraLer = [];
    for (let i = 0; i < arqs.length; i++) {
      const a = arqs[i];
      and('Enviando ' + (i + 1) + ' de ' + arqs.length + ': ' + a.name + '…');
      try {
        if (a.size > lim.arquivo) throw new Error(a.name + ': o arquivo pode ter até 25 MB.');
        const lk = await apiCm('ia_material_link', { body: Object.assign({ nome: a.name, tipo: a.type, tamanho: a.size }, dono) });
        const env = await fetch(lk.enviar_para, { method: 'PUT', headers: { 'Content-Type': a.type, 'x-upsert': 'true' }, body: a });
        if (!env.ok) throw new Error(a.name + ': o envio não chegou ao depósito. Tente de novo.');
        const r = await apiCm('ia_material_confirma', { body: Object.assign({ caminho: lk.caminho, nome: a.name, tamanho: a.size }, dono) });
        troca(r.material); if (r.material.tipo === 'pdf') paraLer.push(r.material);
      } catch (e) { toast(e.message, true); }
    }
    and('');
    if (!document.body.contains(corpo)) return;
    refaz();
    // um PDF de cada vez: a leitura de cada um leva alguns segundos
    for (const m of paraLer) { if (!document.body.contains(corpo)) return; await ler(m); }
  });
}
function iaEditaMaterial(dono, m, opt, aoSalvar) {
  const novo = !m.id, tipo = m.tipo, cs = (opt && opt.clientes) || [];
  const rotulo = tipo === 'texto' ? 'Texto' : (tipo === 'link' ? 'O que observar neste link' : (tipo === 'pdf' ? 'O que o agente aprendeu deste PDF' : 'Anotação (o que esta imagem mostra de bom)'));
  const f = iaModal('<h3>' + (novo ? (tipo === 'texto' ? 'Escrever texto' : 'Adicionar link') : esc(m.titulo)) + '</h3>' +
    '<p class="sub">' + (tipo === 'pdf' ? 'Este é o texto que a IA tirou do arquivo. É isto que o agente vai saber: confira, corrija e complete.' : (tipo === 'link' ? 'A IA não assiste a vídeo nem abre a página: escreva ao lado o que este link ensina.' : (tipo === 'imagem' ? 'A imagem fica guardada como referência. A anotação diz ao agente o que reparar nela.' : 'Regras, processos, exemplos de resposta — o que o agente precisa saber.'))) + '</p>' +
    '<div class="field"><label for="ia-e-tit">Título</label><input id="ia-e-tit" maxlength="120" value="' + esc(m.titulo || '') + '"></div>' +
    (tipo === 'link' ? '<div class="field"><label for="ia-e-url">Link</label><input id="ia-e-url" type="url" inputmode="url" maxlength="600" placeholder="https://…" value="' + esc(m.url || '') + '"></div>' : '') +
    '<div class="field"><label for="ia-e-txt">' + rotulo + '</label><textarea id="ia-e-txt" rows="' + (tipo === 'texto' || tipo === 'pdf' ? 12 : 4) + '" maxlength="30000">' + esc(m.conteudo || '') + '</textarea></div>' +
    (dono.agente_id && cs.length && (novo || m.agente_id) ? '<div class="field"><label for="ia-e-cli">É de um cliente específico?</label><select id="ia-e-cli"><option value="">Não — vale para todos</option>' + cs.map(function (c) { return '<option value="' + c.id + '"' + (c.id === m.cliente_id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="pe"><button class="btn btn-ghost btn-sm" data-fechar>Fechar</button><button class="btn btn-sm" id="ia-e-ok">Salvar</button></div>');
  f.querySelector('#ia-e-ok').addEventListener('click', async function () {
    const corpo = { titulo: f.querySelector('#ia-e-tit').value, conteudo: f.querySelector('#ia-e-txt').value };
    if (tipo === 'link') corpo.url = f.querySelector('#ia-e-url').value;
    const cli = f.querySelector('#ia-e-cli');
    if (novo) { Object.assign(corpo, dono, { tipo: tipo }); if (cli && cli.value) corpo.cliente_id = cli.value; } else { corpo.id = m.id; if (cli) corpo.cliente_id = cli.value || null; }
    this.disabled = true;
    try {
      const r = await apiCm('ia_material_salvar', { body: corpo });
      const c = cs.filter(function (x) { return x.id === r.material.cliente_id; })[0];
      if (dono.agente_id) r.material.cliente_nome = c ? c.nome : '';
      iaFechaModal(); aoSalvar(r.material); toast('Material salvo');
    } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}

/* ---------------- o WhatsApp do agente ---------------- */
function iaWhats(corpo, f, refaz) {
  const a = f.agente, dono = IA.painel && IA.painel.dono, servidor = IA.painel && IA.painel.servicos.whatsapp;
  const desenha = function () {
    corpo.innerHTML = '<p class="ia-nota" style="margin-bottom:14px">Cada agente tem o próprio número. É com ele que o agente entra nos grupos dos clientes. Use um chip só para isso, já aquecido.</p>' +
      (servidor ? '' : '<div class="alert alert-aviso" style="margin-bottom:14px">O servidor do WhatsApp ainda não está configurado (Ajustes → WhatsApp).</div>') +
      '<div class="ia-time"><div><span>Situação</span><span class="tag ' + (IA_COR[a.estado] || '') + '">' + esc(a.estado_nome) + '</span></div>' +
      '<div><span>Número</span><span class="ia-num">' + (a.numero ? esc(iaFone(a.numero)) : '<span class="ia-fraco">—</span>') + '</span></div></div>' +
      (a.repetido_em ? '<div class="alert alert-erro" style="margin-top:12px">Este mesmo chip também está conectado em: ' + esc(a.repetido_em.join(', ')) + '. O mesmo número em duas conexões derruba as duas — use um chip para cada agente.</div>' : '') +
      (a.aviso ? '<div class="alert alert-aviso" style="margin-top:12px">Não consegui confirmar agora com o servidor (' + esc(a.aviso) + '). Mostrando a última situação conhecida.</div>' : '') +
      (dono ? '<div class="ia-pe" style="justify-content:flex-start">' + (a.estado === 'conectado' ? '' : '<button class="btn btn-sm" id="ia-w-qr"' + (servidor ? '' : ' disabled') + '>Conectar pelo QR code</button>') +
        '<button class="btn btn-ghost btn-sm" id="ia-w-ver">Conferir agora</button>' + (a.estado === 'conectado' ? '<button class="ia-mini" id="ia-w-sai" style="height:36px">Desconectar</button>' : '') +
        (a.tem_numero ? '<button class="ia-mini perigo" id="ia-w-rem" style="height:36px">Remover a conexão</button>' : '') + '</div>' : '<p class="sub" style="margin-top:14px">Só o Dono conecta ou remove números.</p>');
    if (!dono) return;
    const faz = async function (acao, corpoReq, recado) { try { const r = await apiCm(acao, corpoReq); Object.assign(a, { repetido_em: null, aviso: null }, r.agente, { materiais: a.materiais, aviso: r.aviso || null }); refaz(); desenha(); if (recado) toast(recado); return r; } catch (e) { toast(e.message, true); return null; } };
    const q = document.getElementById('ia-w-qr'); if (q) q.addEventListener('click', function () { iaQr(a, function () { faz('ia_wa_estado', { params: { id: a.id } }); }); });
    document.getElementById('ia-w-ver').addEventListener('click', function () { faz('ia_wa_estado', { params: { id: a.id } }, 'Situação conferida'); });
    const s = document.getElementById('ia-w-sai'); if (s) s.addEventListener('click', function () { if (confirm('Desconectar o WhatsApp de ' + (a.nome || 'este agente') + '? Ele para de receber mensagens até ler o QR code de novo.')) faz('ia_wa_desconectar', { body: { id: a.id } }, 'Número desconectado'); });
    const r = document.getElementById('ia-w-rem'); if (r) r.addEventListener('click', function () { if (confirm('Remover a conexão de ' + (a.nome || 'este agente') + '? Use isto para trocar de chip. O agente, o nome e o cérebro continuam.')) faz('ia_wa_remover', { body: { id: a.id } }, 'Conexão removida'); });
  };
  desenha();
}
async function iaQr(a, aoFechar) {
  let r;
  try { r = await apiCm('ia_wa_conectar', { body: { id: a.id } }); } catch (e) { toast(e.message, true); return; }
  if (r.ja_conectado) { toast('Este número já está conectado'); aoFechar(); return; }
  const f = iaModal('<h3>Conectar o WhatsApp de ' + esc(a.nome || 'o agente') + '</h3><p class="sub">No celular do agente: WhatsApp → Aparelhos conectados → Conectar um aparelho, e aponte para o código.</p>' +
    '<div class="ia-qr"><img id="ia-q-img" alt="QR code para conectar o WhatsApp" src="' + r.qr + '">' + (r.codigo ? '<div class="sub" style="margin:0">Ou digite o código: <strong class="ia-num">' + esc(r.codigo) + '</strong></div>' : '') +
    '<div class="sub" style="margin:0" id="ia-q-and" aria-live="polite">Aguardando a leitura…</div></div><div class="pe"><button class="btn btn-ghost btn-sm" id="ia-q-novo">Gerar outro código</button><button class="btn btn-sm" data-fechar>Fechar</button></div>');
  let vivo = true;
  const olha = setInterval(async function () {
    if (!vivo) return;
    try {
      const e = await apiCm('ia_wa_estado', { params: { id: a.id } });
      if (vivo && e.agente.estado === 'conectado') { toast('WhatsApp conectado'); iaFechaModal(); }
    } catch (x) { /* tenta de novo na próxima volta */ }
  }, 3000);
  f._aoFechar = function () { vivo = false; clearInterval(olha); aoFechar(); };
  f.querySelector('#ia-q-novo').addEventListener('click', async function () {
    try { const n = await apiCm('ia_wa_conectar', { body: { id: a.id } }); if (n.ja_conectado) { toast('WhatsApp conectado'); iaFechaModal(); return; } f.querySelector('#ia-q-img').src = n.qr; } catch (e) { toast(e.message, true); }
  });
}

/* ============================================================
   CLIENTES
   ============================================================ */
async function carregaIaClientes() {
  const el = document.getElementById('ia-clientes');
  if (!el) return;
  el.innerHTML = '<div class="loading-page">Carregando…</div>';
  IA.seloCli = '';
  iaLigaRelogio();
  try { if (!IA.painel) IA.painel = await apiCm('ia_time'); } catch (e) { iaErro(el, e); return; }
  el.innerHTML = '<div class="ia-topo">' + buscaHtml('ia-cli-busca', 'Buscar cliente ou grupo', IA.busca) + '<span class="ia-vago"></span>' + (IA.painel.pode_mexer ? '<button class="btn btn-sm" id="ia-cli-novo">Novo cliente</button>' : '') + '</div>' +
    '<p class="ia-nota">Cada cliente tem um grupo de WhatsApp, uma ficha com o briefing e os materiais dele. A lista mostra o que ainda falta para o time poder atender.</p><div id="ia-cli-corpo"></div>';
  ligaBusca('ia-cli-busca', function (v) { IA.busca = v; iaClientesDesenha(); });
  const n = document.getElementById('ia-cli-novo'); if (n) n.addEventListener('click', iaNovoCliente);
  await iaClientes(true);
}
async function iaClientes(forca) {
  const corpo = document.getElementById('ia-cli-corpo');
  if (!corpo) return;
  let d;
  try { d = await apiCm('ia_clientes'); } catch (e) { if (forca) iaErro(corpo, e); return; }
  const selo = JSON.stringify(d.clientes);
  if (!forca && selo === IA.seloCli) return;
  IA.seloCli = selo; IA.clientes = d;
  iaClientesDesenha();
}
function iaClientesDesenha() {
  const corpo = document.getElementById('ia-cli-corpo'), d = IA.clientes;
  if (!corpo || !d) return;
  const q = IA.busca.trim().toLowerCase(), beta = d.agentes.filter(function (a) { return a.precisa; });      // quem precisa estar no grupo para o atendimento começar
  const lista = d.clientes.filter(function (c) { return !q || (c.nome + ' ' + c.grupo_nome).toLowerCase().indexOf(q) >= 0; });
  const cel = function (rot, html) { return '<div><span class="ia-rot">' + rot + '</span>' + html + '</div>'; };
  corpo.innerHTML = '<div class="ia-tab"><div class="ia-cab"><div>Cliente</div><div>Grupo</div><div>Ficha</div><div>Time no grupo</div><div>Situação</div></div>' +
    (lista.length ? lista.map(function (c) {
      const visto = (c.time && c.time.agentes) || {}, dentro = beta.filter(function (a) { return visto[a.id] === 'sim'; }).length;
      return '<div class="ia-lin" data-cli="' + c.id + '" tabindex="0" role="button"><div><div class="n">' + esc(c.nome) + '</div></div>' +
        cel('Grupo', c.grupo_nome ? esc(c.grupo_nome) : '<span class="ia-fraco">Sem grupo</span>') + cel('Ficha', '<span class="ia-num">' + c.ficha.feitos + ' de ' + c.ficha.total + '</span>') +
        cel('Time no grupo', c.time ? '<span class="ia-num">' + dentro + ' de ' + beta.length + '</span>' : '<span class="ia-fraco">Não conferido</span>') +
        cel('Situação', '<span class="tag ' + (c.pronto ? 'tag-verde' : 'tag-ambar') + '">' + (c.pronto ? 'Pronto' : 'Falta ' + c.falta.length) + '</span>') + '</div>';
    }).join('') : '<div class="ia-vazio">' + (d.clientes.length ? 'Nenhum cliente com esse nome.' : 'Nenhum cliente ainda. Comece por “Novo cliente”.') + '</div>') + '</div><div style="height:40px"></div>';
  corpo.querySelectorAll('[data-cli]').forEach(function (l) {
    l.addEventListener('click', function () { iaAbreCliente(l.dataset.cli, 'ficha'); });
    l.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); iaAbreCliente(l.dataset.cli, 'ficha'); } });
  });
}
async function iaNovoCliente() {
  let ops = [];
  try { ops = (await apiCm('ia_operacao')).clientes; } catch (e) { /* sem a Operação, dá para digitar o nome */ }
  const f = iaModal('<h3>Novo cliente</h3><p class="sub">Escolha um cliente que já está na Operação ou digite o nome.</p>' +
    (ops.length ? '<div class="field"><label for="ia-n-op">Cliente da Operação</label><select id="ia-n-op"><option value="">— digitar o nome —</option>' + ops.map(function (o) { return '<option value="' + o.id + '">' + esc(o.nome) + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="field" id="ia-n-cx"><label for="ia-n-nome">Nome do cliente</label><input id="ia-n-nome" maxlength="120"></div>' +
    '<div class="pe"><button class="btn btn-ghost btn-sm" data-fechar>Fechar</button><button class="btn btn-sm" id="ia-n-ok">Criar</button></div>');
  const op = f.querySelector('#ia-n-op');
  if (op) op.addEventListener('change', function () { f.querySelector('#ia-n-cx').hidden = !!op.value; });
  f.querySelector('#ia-n-ok').addEventListener('click', async function () {
    this.disabled = true;
    try {
      const r = await apiCm('ia_cliente_salvar', { body: op && op.value ? { op_cliente_id: op.value } : { nome: f.querySelector('#ia-n-nome').value } });
      iaFechaModal(); await iaClientes(true); iaAbreCliente(r.cliente.id, 'ficha');
    } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}
async function iaAbreCliente(id, aba) {
  let f;
  try { f = await apiCm('ia_cliente', { params: { id: id } }); } catch (e) { toast(e.message, true); return; }
  const cab = function () { return '<div class="c"><h2>' + esc(f.cliente.nome) + '</h2><div class="s">' + (f.cliente.grupo_nome ? 'Grupo: ' + esc(f.cliente.grupo_nome) : 'Sem grupo') + '</div></div>'; };
  const refaz = function () { const c = document.getElementById('ia-gv-cab'); if (c) { const x = c.querySelector('#ia-gv-x'); c.innerHTML = cab(); c.appendChild(x); } };
  iaGaveta(cab(), [['ficha', 'Ficha'], ['grupo', 'Grupo e time'], ['materiais', 'Materiais']], aba || 'ficha', function (a, corpo) {
    if (a === 'ficha') return iaFicha(corpo, f, refaz);
    if (a === 'grupo') return iaGrupo(corpo, f, refaz);
    return iaCerebro(corpo, { cliente_id: f.cliente.id }, f.materiais, { soDoCliente: true, intro: 'Logo, manual da marca, fotos dos produtos — o que é só deste cliente.' });
  }, function () { iaClientes(true); });
}
function iaFaltaHtml(c) {
  return c.pronto ? '<div class="ia-falta ok"><strong>Pronto para o atendimento.</strong> Ficha completa, grupo escolhido, Suporte e Head dentro do grupo. Ligue este cliente em Agentes de IA → Atendimento.</div>'
    : '<div class="ia-falta"><strong>O que ainda falta</strong><ul>' + c.falta.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
}
function iaFicha(corpo, f, refaz) {
  const c = f.cliente, pode = IA.painel && IA.painel.pode_mexer, tr = pode ? '' : ' disabled', campos = (IA.painel && IA.painel.briefing) || [];
  corpo.innerHTML = iaFaltaHtml(c) + '<div class="field"><label for="ia-f-nome">Nome do cliente</label><input id="ia-f-nome" maxlength="120" value="' + esc(c.nome) + '"' + tr + '></div>' +
    '<div class="ia-sec">Briefing</div>' + campos.map(function (k) {
      return '<div class="field"><label for="ia-f-' + k.chave + '">' + esc(k.nome) + (k.pede ? ' <span class="req">*</span>' : '') + '</label><textarea id="ia-f-' + k.chave + '" data-b="' + k.chave + '" rows="' + (k.linhas || 2) + '" maxlength="1500"' + tr + '>' + esc(c.briefing[k.chave] || '') + '</textarea></div>';
    }).join('') +
    (pode ? '<div class="ia-pe" style="justify-content:space-between"><button class="ia-mini perigo" id="ia-f-rem" style="height:36px">Remover cliente</button><button class="btn btn-sm" id="ia-f-ok">Salvar a ficha</button></div>' : '');
  if (!pode) return;
  document.getElementById('ia-f-ok').addEventListener('click', async function () {
    const b = {}; corpo.querySelectorAll('[data-b]').forEach(function (t) { b[t.dataset.b] = t.value; });
    this.disabled = true;
    try { const r = await apiCm('ia_cliente_salvar', { body: { id: c.id, nome: document.getElementById('ia-f-nome').value, briefing: b } }); f.cliente = r.cliente; f.materiais = r.materiais; refaz(); iaFicha(corpo, f, refaz); toast('Ficha salva'); }
    catch (e) { toast(e.message, true); this.disabled = false; }
  });
  document.getElementById('ia-f-rem').addEventListener('click', async function () {
    if (!confirm('Remover ' + c.nome + ' da lista? O grupo fica livre para outro cliente. A ficha continua guardada no banco.')) return;
    try { await apiCm('ia_cliente_apagar', { body: { id: c.id } }); toast('Cliente removido'); iaFechaGaveta(); } catch (e) { toast(e.message, true); }
  });
}
const IA_NO_GRUPO = { sim: ['No grupo', 'tag-verde'], nao: ['Fora do grupo', 'tag-vermelho'], sem_numero: ['Sem número', ''], desconectado: ['WhatsApp desconectado', 'tag-ambar'], sem_resposta: ['Sem resposta do servidor', 'tag-ambar'] };
function iaGrupo(corpo, f, refaz) {
  const c = f.cliente, pode = IA.painel && IA.painel.pode_mexer, visto = (c.time && c.time.agentes) || null;
  corpo.innerHTML = iaFaltaHtml(c) + '<div class="ia-sec">Grupo de WhatsApp</div>' +
    '<div class="ia-time"><div><span>' + (c.grupo_nome ? '<strong>' + esc(c.grupo_nome) + '</strong>' : '<span class="ia-fraco">Nenhum grupo escolhido</span>') + (c.time && c.time.pessoas ? ' <span class="ia-fraco">· ' + c.time.pessoas + ' pessoas</span>' : '') + '</span>' +
    (pode ? '<span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="ia-mini" id="ia-g-esc">' + (c.grupo_jid ? 'Trocar' : 'Escolher o grupo') + '</button>' + (c.grupo_jid ? '<button class="ia-mini perigo" id="ia-g-sol">Soltar</button>' : '') + '</span>' : '') + '</div></div>' +
    '<p class="sub" style="margin:8px 0 0;font-size:12.5px">Crie o grupo no WhatsApp, coloque o cliente e os números dos agentes, e escolha-o aqui.</p>' +
    '<div class="ia-sec">Quem do time está no grupo</div>' +
    (c.grupo_jid ? (visto ? '<div class="ia-time">' + f.agentes.map(function (a) { const v = IA_NO_GRUPO[visto[a.id]] || ['Não conferido', '']; return '<div><span>' + iaNome(a) + ' <span class="ia-fraco">· ' + esc(a.funcao_nome) + (a.fase === 1 ? '' : ' (próxima fase)') + '</span></span><span class="tag ' + v[1] + '">' + v[0] + '</span></div>'; }).join('') + '</div>' +
      '<p class="sub" style="margin:8px 0 0;font-size:12.5px">Conferido em ' + esc(iaQuando(c.time.conferido_em)) + '. “Fora do grupo” quer dizer que o WhatsApp daquele agente não enxerga este grupo.</p>' : '<div class="ia-vazio" style="padding:18px">Ainda não conferido.</div>') +
      (pode ? '<div class="ia-pe" style="justify-content:flex-start"><button class="btn btn-sm" id="ia-g-conf">Conferir agora</button></div>' : '') : '<div class="ia-vazio" style="padding:18px">Escolha o grupo primeiro.</div>');
  if (!pode) return;
  const aplica = function (r, recado) { f.cliente = r.cliente; f.agentes = r.agentes; f.materiais = r.materiais; refaz(); iaGrupo(corpo, f, refaz); if (recado) toast(recado); };
  document.getElementById('ia-g-esc').addEventListener('click', function () { iaEscolheGrupo(c, function (r) { aplica(r, 'Grupo escolhido'); }); });
  const sol = document.getElementById('ia-g-sol');
  if (sol) sol.addEventListener('click', async function () { if (!confirm('Soltar o grupo de ' + c.nome + '? O cliente fica sem grupo até você escolher outro.')) return; try { aplica(await apiCm('ia_cliente_grupo', { body: { id: c.id, grupo_jid: '' } }), 'Grupo solto'); } catch (e) { toast(e.message, true); } });
  const conf = document.getElementById('ia-g-conf');
  if (conf) conf.addEventListener('click', async function () { this.disabled = true; this.textContent = 'Conferindo…'; try { aplica(await apiCm('ia_cliente_conferir', { body: { id: c.id } }), 'Time conferido'); } catch (e) { toast(e.message, true); this.disabled = false; this.textContent = 'Conferir agora'; } });
}
async function iaEscolheGrupo(c, aoEscolher) {
  const f = iaModal('<h3>Escolher o grupo de ' + esc(c.nome) + '</h3><p class="sub" id="ia-eg-sub">Lendo os grupos do WhatsApp…</p><div id="ia-eg-corpo"></div><div class="pe"><button class="btn btn-ghost btn-sm" data-fechar>Fechar</button></div>');
  const carrega = async function (agente) {
    const corpo = f.querySelector('#ia-eg-corpo'), sub = f.querySelector('#ia-eg-sub');
    corpo.innerHTML = ''; sub.textContent = 'Lendo os grupos do WhatsApp…';
    let d;
    try { d = await apiCm('ia_grupos', { params: agente ? { agente: agente } : {} }); } catch (e) { sub.textContent = ''; corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
    if (!document.body.contains(f)) return;
    sub.textContent = 'Estes são os grupos em que ' + d.lido_por.nome + ' está.';
    corpo.innerHTML = (d.opcoes.length > 1 ? '<div class="field"><label for="ia-eg-quem">Ler os grupos pelo WhatsApp de</label><select id="ia-eg-quem">' + d.opcoes.map(function (o) { return '<option value="' + o.id + '"' + (o.id === d.lido_por.id ? ' selected' : '') + '>' + esc(o.nome) + '</option>'; }).join('') + '</select></div>' : '') +
      (d.grupos.length > 8 ? '<input id="ia-eg-busca" type="search" placeholder="Buscar grupo" aria-label="Buscar grupo">' : '') +
      (d.grupos.length ? '<div class="ia-grupos">' + d.grupos.map(function (g) { const ocupado = g.cliente_id && g.cliente_id !== c.id; return '<button class="ia-g" data-j="' + esc(g.jid) + '" data-n="' + esc(g.nome) + '"' + (ocupado ? ' disabled' : '') + '><b>' + esc(g.nome) + '</b><small>' + (ocupado ? 'já é de ' + esc(g.cliente_nome) : (g.cliente_id === c.id ? 'grupo atual' : g.pessoas + ' pessoas')) + '</small></button>'; }).join('') + '</div>'
        : '<div class="ia-vazio">Este número ainda não está em nenhum grupo.</div>');
    const quem = corpo.querySelector('#ia-eg-quem'); if (quem) quem.addEventListener('change', function () { carrega(quem.value); });
    const busca = corpo.querySelector('#ia-eg-busca'); if (busca) busca.addEventListener('input', function () { const q = busca.value.trim().toLowerCase(); corpo.querySelectorAll('.ia-g').forEach(function (b) { b.hidden = !!q && b.dataset.n.toLowerCase().indexOf(q) < 0; b.classList.toggle('ia-esc', b.hidden); }); });
    corpo.querySelectorAll('.ia-g').forEach(function (b) {
      b.addEventListener('click', async function () {
        try { const r = await apiCm('ia_cliente_grupo', { body: { id: c.id, grupo_jid: b.dataset.j, grupo_nome: b.dataset.n } }); iaFechaModal(); aoEscolher(r); } catch (e) { toast(e.message, true); }
      });
    });
  };
  carrega('');
}

/* ============================================================
   REGRAS
   ============================================================ */
async function carregaIaRegras() {
  const el = document.getElementById('ia-regras');
  if (!el) return;
  el.innerHTML = '<div class="loading-page">Carregando…</div>';
  let d;
  try { d = await apiCm('ia_time'); } catch (e) { iaErro(el, e); return; }
  IA.painel = d;
  const c = d.config, dono = d.dono, tr = dono ? '' : ' disabled';
  const hora = function (id, v, rot) { return '<div class="field"><label for="' + id + '">' + rot + '</label><input type="time" id="' + id + '" value="' + esc(v) + '"' + tr + '></div>'; };
  const num = function (id, v, rot, min, max, dica) { return '<div class="field"><label for="' + id + '">' + rot + '</label><input type="number" inputmode="numeric" id="' + id + '" min="' + min + '" max="' + max + '" value="' + v + '"' + tr + '>' + (dica ? '<div class="hint">' + dica + '</div>' : '') + '</div>'; };
  const pessoa = function (p) { return '<div class="ia-eq"><input data-eq="nome" maxlength="80" placeholder="Nome" aria-label="Nome" value="' + esc(p.nome || '') + '"' + tr + '><input data-eq="telefone" inputmode="tel" maxlength="20" placeholder="WhatsApp com DDD" aria-label="WhatsApp com DDD" value="' + esc(iaFone(p.telefone || '')) + '"' + tr + '>' + (dono ? '<button class="ia-x" data-eq-x aria-label="Tirar da lista">✕</button>' : '') + '</div>'; };
  el.innerHTML = '<p class="ia-nota" style="margin-top:16px">As regras que o time obedece ao atender os grupos. Valem na hora: o que você salvar aqui já vale para a próxima mensagem.' + (dono ? '' : ' Só o Dono muda estas regras.') + '</p>' +
    '<div class="card" style="max-width:780px"><h2 style="margin-bottom:12px">Horário de atendimento</h2><div class="ia-duas">' + hora('ia-r-sd', c.horario.semana.de, 'Segunda a sexta — das') + hora('ia-r-sa', c.horario.semana.ate, 'até') +
      hora('ia-r-fd', c.horario.fim_de_semana.de, 'Sábado e domingo — das') + hora('ia-r-fa', c.horario.fim_de_semana.ate, 'até') +
      '<div class="field larga"><label for="ia-r-fora">Mensagem que chega fora do horário</label><select id="ia-r-fora"' + tr + '><option value="silencio"' + (c.fora_do_horario === 'silencio' ? ' selected' : '') + '>O time fica em silêncio e responde na abertura do dia seguinte</option><option value="aviso"' + (c.fora_do_horario === 'aviso' ? ' selected' : '') + '>O Suporte manda um aviso e responde no dia seguinte</option></select></div>' +
      '<div class="field larga" id="ia-r-aviso-cx"' + (c.fora_do_horario === 'aviso' ? '' : ' hidden') + '><label for="ia-r-aviso">Texto do aviso</label><textarea id="ia-r-aviso" rows="2" maxlength="400"' + tr + '>' + esc(c.aviso_fora) + '</textarea></div></div></div>' +
    '<div class="card" style="max-width:780px"><h2>Tempo para responder</h2><p class="sub" style="margin:2px 0 14px">Ninguém responde na hora, como uma pessoa não responderia.</p><div class="ia-duas">' +
      num('ia-r-ts', c.tempos.suporte_seg, 'Suporte — a partir de (segundos)', 30, 600, 'Mínimo: 30 segundos.') + num('ia-r-to', c.tempos.outros_seg, 'Os outros agentes — a partir de (segundos)', 180, 3600, 'Mínimo: 180 segundos (3 minutos).') + '</div></div>' +
    '<div class="card" style="max-width:780px"><h2 style="margin-bottom:12px">Limites</h2><div class="ia-duas">' + num('ia-r-aa', c.alteracoes.arte, 'Alterações por arte', 0, 20, 'Depois disso, o ajuste vira pedido novo.') + num('ia-r-av', c.alteracoes.video, 'Alterações por vídeo', 0, 20, '') +
      num('ia-r-img', c.imagens_dia, 'Imagens criadas por dia, em cada grupo', 0, 200, 'Trava de gasto: passou disso, o time avisa e para.') + num('ia-r-ci', c.conversa_interna_max, 'Falas na conversa interna, por pedido', 2, 30, 'Cada fala entre os agentes custa uso da IA.') + '</div></div>' +
    '<div class="card" style="max-width:780px"><h2>Quem é avisado nos assuntos delicados</h2><p class="sub" style="margin:2px 0 14px">Preço, contrato, cancelamento e cliente irritado: o Head diz ao cliente que vai verificar e avisa esta pessoa.</p><div class="ia-duas">' +
      '<div class="field"><label for="ia-r-an">Nome</label><input id="ia-r-an" maxlength="80" value="' + esc(c.avisar.nome) + '"' + tr + '></div><div class="field"><label for="ia-r-at">WhatsApp com DDD</label><input id="ia-r-at" inputmode="tel" maxlength="20" value="' + esc(iaFone(c.avisar.telefone)) + '"' + tr + '></div></div></div>' +
    '<div class="card" style="max-width:780px"><h2>Pessoas da Start que estão nos grupos</h2><p class="sub" style="margin:2px 0 14px">O time reconhece os colegas pelo número. Quem não estiver aqui (nem for um agente) é tratado como cliente.</p><div id="ia-r-eq">' + c.equipe.map(pessoa).join('') + '</div>' +
      (dono ? '<button class="ia-mini" id="ia-r-eq-mais">Adicionar pessoa</button>' : (c.equipe.length ? '' : '<p class="sub">Ninguém cadastrado.</p>')) + '</div>' +
    (dono ? '<div class="ia-pe" style="max-width:780px;justify-content:flex-start;margin-bottom:44px"><button class="btn" id="ia-r-ok">Salvar as regras</button></div>' : '<div style="height:44px"></div>');
  if (!dono) return;
  const fora = document.getElementById('ia-r-fora');
  fora.addEventListener('change', function () { document.getElementById('ia-r-aviso-cx').hidden = fora.value !== 'aviso'; });
  const eq = document.getElementById('ia-r-eq'), tira = function (raiz) { raiz.querySelectorAll('[data-eq-x]').forEach(function (b) { b.onclick = function () { b.closest('.ia-eq').remove(); }; }); };
  tira(eq);
  document.getElementById('ia-r-eq-mais').addEventListener('click', function () { eq.insertAdjacentHTML('beforeend', pessoa({})); tira(eq); eq.lastElementChild.querySelector('input').focus(); });
  document.getElementById('ia-r-ok').addEventListener('click', async function () {
    const v = function (id) { return document.getElementById(id).value; }, bt = this;
    const equipe = Array.prototype.map.call(eq.querySelectorAll('.ia-eq'), function (l) { return { nome: l.querySelector('[data-eq="nome"]').value, telefone: l.querySelector('[data-eq="telefone"]').value }; }).filter(function (p) { return p.nome.trim() || p.telefone.trim(); });
    bt.disabled = true;
    try {
      await apiCm('ia_config_salvar', { body: { horario: { semana: { de: v('ia-r-sd'), ate: v('ia-r-sa') }, fim_de_semana: { de: v('ia-r-fd'), ate: v('ia-r-fa') } }, fora_do_horario: fora.value, aviso_fora: v('ia-r-aviso'),
        tempos: { suporte_seg: Number(v('ia-r-ts')), outros_seg: Number(v('ia-r-to')) }, alteracoes: { arte: Number(v('ia-r-aa')), video: Number(v('ia-r-av')) }, imagens_dia: Number(v('ia-r-img')), conversa_interna_max: Number(v('ia-r-ci')),
        avisar: { nome: v('ia-r-an'), telefone: v('ia-r-at') }, equipe: equipe } });
      toast('Regras salvas'); carregaIaRegras();
    } catch (e) { toast(e.message, true); bt.disabled = false; }
  });
}
