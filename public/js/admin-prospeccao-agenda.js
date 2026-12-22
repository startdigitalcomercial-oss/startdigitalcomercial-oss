/* ============================================================
   PROSPECÇÃO — AGENDA INTELIGENTE (telas)
   ------------------------------------------------------------
   • Reuniões                 o que está marcado, com remarcar e cancelar
   • Agendar                  lead → dia → hora → a fileira de closers
                              (foto, disponibilidade, conversão) → confirmar
   • Desempenho               o ranking, com cada número clicável
   • Distribuição inteligente os pesos e as regras (só o Dono)
   Quem decide quem está livre, quem recebe e se pode agendar é sempre
   o servidor (api/_lib/pr-agenda.js). Usa o que está em
   admin-prospeccao.js (PR, prModal, prPode, prFone, prOpcoes…).
   ============================================================ */
const PRA = { aba: 'reunioes', filtro: 'proximas', pagina: 1, selo: '', seq: 0, fotos: null, painel: null, per: { periodo: '', de: '', ate: '' } };
const PRA_COR = { agendada: 'tag-azul', realizada: 'tag-verde', vendida: 'tag-verde', nao_compareceu: 'tag-ambar', cancelada: 'tag-vermelho' };
const PRA_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

(function praEstilo() {
  if (document.getElementById('pra-estilo')) return;
  const e = document.createElement('style'); e.id = 'pra-estilo';
  e.textContent =
    '.pra-av{width:34px;height:34px;border-radius:50%;flex:none;display:inline-grid;place-items:center;background:var(--fill-1);border:1px solid var(--hairline);font-size:13px;font-weight:650;color:var(--label-2);overflow:hidden}.pra-av img{width:100%;height:100%;object-fit:cover;display:block}.pra-av.g{width:56px;height:56px;font-size:19px}' +
    '.pra-quem{display:flex;gap:10px;align-items:center;min-width:0}.pra-quem>div{min-width:0}' +
    '.pra-reu .pr-cab,.pra-reu .pr-lin{grid-template-columns:150px minmax(150px,1.3fr) minmax(130px,1fr) minmax(150px,1fr) 150px 190px}.pra-reu .pr-lin{cursor:default}' +
    '.pra-des .pr-cab,.pra-des .pr-lin{grid-template-columns:44px minmax(150px,1.3fr) 84px 84px 74px minmax(120px,1fr) 104px 92px minmax(120px,1fr)}.pra-des .pr-lin{cursor:default}' +
    'button.pra-n{appearance:none;font:inherit;font-weight:650;font-size:15px;font-variant-numeric:tabular-nums;color:inherit;background:var(--fill-1);border:1px solid var(--hairline);border-radius:9px;min-width:44px;height:32px;padding:0 10px;cursor:pointer;transition:border-color .15s ease,background-color .15s ease}' +
    'button.pra-n:hover{border-color:var(--accent)}.pra-barra{height:6px;border-radius:999px;background:var(--fill-1);overflow:hidden;margin-top:5px}.pra-barra i{display:block;height:100%;border-radius:999px;background:var(--accent);transition:width .3s ease}' +
    '.pra-fila{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 10px}' +
    'button.pra-c{appearance:none;font:inherit;color:inherit;flex:0 0 132px;display:grid;justify-items:center;gap:5px;text-align:center;padding:14px 8px 12px;background:var(--fill-1);border:1px solid var(--hairline);border-radius:16px;cursor:pointer;transition:border-color .15s ease,transform .15s ease,opacity .15s ease}' +
    'button.pra-c:hover:not(:disabled){border-color:var(--accent);transform:translateY(-1px)}button.pra-c.on{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent) inset}button.pra-c:disabled{cursor:default;opacity:.5}' +
    '.pra-c b{font-size:14.5px;font-weight:600}.pra-c .cv{font-size:12px;color:var(--label-2)}.pra-c .tag{font-size:11px}.pra-c.auto .pra-av{background:var(--accent);color:#fff;border-color:transparent}' +
    '.pra-sug{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.pra-lead{display:grid;gap:4px;margin-top:6px}.pra-lead button{appearance:none;font:inherit;color:inherit;text-align:left;background:var(--fill-1);border:1px solid var(--hairline);border-radius:10px;padding:8px 11px;cursor:pointer}.pra-lead button:hover{border-color:var(--accent)}' +
    '.pra-pesos{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}.pra-pesos .field{margin:0}.pra-cl{display:flex;gap:10px 16px;align-items:center;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--hairline)}.pra-cl:first-child{border-top:0}' +
    '.pra-cl .n{flex:1 1 160px;min-width:0}.pra-dias{display:flex;gap:6px 12px;flex-wrap:wrap;font-size:13.5px}.pra-dias label,.pra-liga{display:inline-flex;gap:7px;align-items:center;cursor:pointer;font-size:13.5px}' +
    '.pra-dias input,.pra-liga input,.pra-cl input[type=checkbox]{width:15px;height:15px;margin:0;accent-color:var(--accent);flex:none}.pra-ok{display:grid;gap:8px;padding:6px 0}.pra-ok .t{font-size:17px;font-weight:650}.pra-ok li{font-size:13.5px;color:var(--label-2);line-height:1.5}' +
    '@media (max-width:980px){.pra-reu .pr-cab,.pra-des .pr-cab{display:none}.pra-reu .pr-lin,.pra-des .pr-lin{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.pra-reu .pr-lin>div:last-child,.pra-des .pr-lin>div:nth-child(2){grid-column:1/-1}.pra-des .pr-lin>div:first-child{display:none}}';
  document.head.appendChild(e);
})();

function praReal(centavos) { return centavos === null || centavos === undefined ? '—' : (Number(centavos) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function praPct(n) { return n === null || n === undefined ? '—' : String(n).replace('.', ',') + '%'; }
function praAvatar(c, grande) {
  const f = PRA.fotos && PRA.fotos[c.id];
  return '<span class="pra-av' + (grande ? ' g' : '') + '">' + (f ? '<img alt="" src="' + esc(f) + '">' : esc(String(c.primeiro || c.nome || '?').charAt(0).toUpperCase())) + '</span>';
}
async function praFotos() {
  if (PRA.fotos) return;
  PRA.fotos = {};
  try { (await apiCm('pr_ag_fotos')).fotos.forEach(function (f) { PRA.fotos[f.id] = f.foto; }); } catch (e) { /* sem foto, vale a inicial do nome */ }
}

/* ============================================================
   A PÁGINA
   ============================================================ */
async function carregaPrAgenda() {
  const el = document.getElementById('pr-agenda');
  if (!el) return;
  try { await prEu(); } catch (e) { el.innerHTML = '<div class="alert alert-erro" style="margin-top:18px">' + esc(e.message) + '</div>'; return; }
  if (!prPode('ver_leads')) return prSemAcesso(el);
  const abas = [['reunioes', 'Reuniões'], ['desempenho', 'Desempenho']].concat(PR.eu.dono ? [['config', 'Distribuição inteligente']] : []);
  if (!abas.some(function (a) { return a[0] === PRA.aba; })) PRA.aba = 'reunioes';
  el.innerHTML = '<div class="segmented" id="pra-abas" style="margin:18px 0 4px;display:inline-flex;max-width:100%;overflow-x:auto">' + abas.map(function (a) { return '<button data-a="' + a[0] + '" style="flex:0 0 auto;white-space:nowrap">' + a[1] + '</button>'; }).join('') + '</div><div id="pra-corpo"><div class="loading-page">Carregando…</div></div>';
  el.querySelectorAll('#pra-abas button').forEach(function (b) { b.addEventListener('click', function () { PRA.aba = b.dataset.a; praDesenha(); }); });
  prLigaRelogio();
  await praFotos();
  praDesenha();
}
function praDesenha() {
  document.querySelectorAll('#pra-abas button').forEach(function (b) { b.classList.toggle('on', b.dataset.a === PRA.aba); });
  PRA.selo = '';
  if (PRA.aba === 'desempenho') return praDesempenho(true);
  if (PRA.aba === 'config') return praConfig();
  return praReunioes(true);
}
// chamado pelo relógio da Prospecção (a cada 15 s): só redesenha se algo mudou
function prAgendaAtualiza() {
  if (!document.getElementById('pra-corpo') || document.getElementById('pr-mfundo')) return;
  if (PRA.aba === 'reunioes') return praReunioes(false);
  if (PRA.aba === 'desempenho') return praDesempenho(false);
}

/* ============================================================
   REUNIÕES
   ============================================================ */
async function praReunioes(forca) {
  const corpo = document.getElementById('pra-corpo');
  if (!corpo || PRA.aba !== 'reunioes') return;
  const pedido = ++PRA.seq;
  let d;
  try { d = await apiCm('pr_ag_lista', { params: { filtro: PRA.filtro, pagina: PRA.pagina } }); } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PRA.seq || PRA.aba !== 'reunioes') return;
  const selo = JSON.stringify(d);
  if (!forca && selo === PRA.selo) return;
  PRA.selo = selo;
  const pode = prPode('agendar'), paginas = Math.max(1, Math.ceil(d.total / d.por));
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  corpo.innerHTML = '<div class="pr-topo"><div class="segmented" id="pra-filtro">' + [['proximas', 'Próximas'], ['passadas', 'Passadas'], ['canceladas', 'Canceladas']].map(function (f) { return '<button data-f="' + f[0] + '"' + (f[0] === PRA.filtro ? ' class="on"' : '') + '>' + f[1] + '</button>'; }).join('') + '</div>' +
    '<span class="pr-vago"></span>' + (pode ? '<button class="btn btn-sm" id="pra-novo">Agendar reunião</button>' : '') + '</div>' +
    '<p class="sub" style="margin:0 0 12px;max-width:720px">As reuniões da Prospecção moram na mesma Agenda Comercial de sempre: aparecem lá, contam na Gamificação e é lá que o closer marca se aconteceu.</p>' +
    '<div class="pr-tab pra-reu"><div class="pr-cab"><div>Quando</div><div>Lead</div><div>Closer</div><div>Quem agendou</div><div>Situação</div><div></div></div>' +
    (d.itens.length ? d.itens.map(function (x) {
      const conf = x.confirmacao && x.confirmacao.lead;
      return '<div class="pr-lin" data-ag="' + x.id + '">' + cel('Quando', '<div class="n">' + esc(x.dia) + '</div><div class="s pr-num">' + esc(x.hora) + ' · ' + x.duracao_min + ' min</div>') +
        cel('Lead', '<div class="n"><button class="prd-volta" data-lead="' + x.lead.id + '" style="font-size:inherit;font-weight:inherit;color:inherit">' + esc(x.lead.nome) + '</button></div><div class="s">' + esc(x.lead.cidade || prFone(x.lead.telefone)) + '</div>') +
        cel('Closer', '<div class="pra-quem">' + praAvatar(x.closer) + '<div class="n">' + esc(x.closer.primeiro) + '</div></div>') +
        cel('Quem agendou', '<div>' + esc(x.agendado_por || '—') + ' <span class="tag ' + (x.origem === 'sdr_ia' ? 'tag-roxo' : 'pr-neutra') + '">' + (x.origem === 'sdr_ia' ? 'SDR IA' : 'SDR') + '</span></div><div class="s">' +
          (x.escolha === 'automatica' ? '<button class="prd-volta" data-porque="' + x.id + '">Closer escolhido pelo sistema · por quê?</button>' : 'Closer escolhido à mão') + '</div>') +
        cel('Situação', '<span class="tag ' + (PRA_COR[x.situacao] || 'pr-neutra') + '">' + esc(x.situacao_nome) + '</span>' +
          (x.meet_link ? '<div class="s"><a href="' + esc(x.meet_link) + '" target="_blank" rel="noopener noreferrer">Abrir o Meet</a></div>' : '') +
          (x.google === 'erro' ? '<div class="s" style="color:var(--red,#e5484d)" title="' + esc(x.google_erro) + '">Google: não sincronizou</div>' : (x.google === 'criado' ? '<div class="s">No Google Calendar</div>' : '')) +
          (conf ? '<div class="s"' + (conf.enviado ? '' : ' title="' + esc(conf.motivo || '') + '"') + '>' + (conf.enviado ? 'Confirmação enviada' : 'Confirmação não enviada') + '</div>' : '')) +
        '<div class="prw-acoes" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">' + (pode && x.situacao === 'agendada' ? '<button class="pr-mini" data-ac="remarcar">Remarcar</button><button class="pr-mini perigo" data-ac="cancelar">Cancelar</button>' : '') + '</div></div>';
    }).join('') : '<div class="pr-vazio">' + ({ proximas: 'Nenhuma reunião marcada.' + (pode ? ' Clique em "Agendar reunião".' : ''), passadas: 'Nenhuma reunião passada.', canceladas: 'Nenhuma reunião cancelada.' })[PRA.filtro] + '</div>') + '</div>' +
    '<div class="pr-pe"><span>' + (d.total ? d.total + (d.total === 1 ? ' reunião' : ' reuniões') : '') + '</span>' + (paginas > 1 ? '<span class="p"><button class="pr-mini" data-pag="-1"' + (d.pagina <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span>Página ' + d.pagina + ' de ' + paginas + '</span>' +
      '<button class="pr-mini" data-pag="1"' + (d.pagina >= paginas ? ' disabled' : '') + '>Próxima ›</button></span>' : '') + '</div>';
  corpo.querySelectorAll('#pra-filtro button').forEach(function (b) { b.addEventListener('click', function () { PRA.filtro = b.dataset.f; PRA.pagina = 1; praReunioes(true); }); });
  corpo.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { PRA.pagina += Number(b.dataset.pag); praReunioes(true); }); });
  corpo.querySelectorAll('[data-lead]').forEach(function (b) { b.addEventListener('click', function () { prAbreLead(b.dataset.lead); }); });
  const novo = document.getElementById('pra-novo'); if (novo) novo.addEventListener('click', function () { praAgendar(null); });
  const item = function (el) { return d.itens.filter(function (x) { return x.id === el.closest('[data-ag]').dataset.ag; })[0]; };
  corpo.querySelectorAll('[data-porque]').forEach(function (b) { b.addEventListener('click', function () { praPorque(item(b)); }); });
  corpo.querySelectorAll('[data-ac="remarcar"]').forEach(function (b) { b.addEventListener('click', function () { const x = item(b); praAgendar({ id: x.lead.id, nome: x.lead.nome }, x); }); });
  corpo.querySelectorAll('[data-ac="cancelar"]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const x = item(b);
      if (!confirm('Cancelar a reunião de ' + x.lead.nome + ' (' + x.dia + ', ' + x.hora + ')?\n\nEla sai da Agenda Comercial e do Google Calendar do closer.')) return;
      b.disabled = true;
      try { await apiCm('pr_ag_cancelar', { body: { id: x.id } }); toast('Reunião cancelada'); } catch (e) { toast(e.message, true); }
      praReunioes(true);
    });
  });
}
// "Por quê?" — o que entrou na conta da escolha automática (fica guardado em cada reunião)
function praPorque(x) {
  const d = x.distribuicao || {}, modos = { ponderada: 'ponderada pela performance', igualitaria: 'igualitária' };
  prModal('<h3>Por que ' + esc(x.closer.primeiro) + '?</h3><p class="sub">O sistema sorteou entre os closers livres naquele horário, na forma <strong>' + esc(modos[d.modo] || d.modo || '') + '</strong>' +
    (d.periodo ? ', olhando a performance de ' + esc(String(d.periodo.nome || '').toLowerCase()) : '') + '. Número sorteado: ' + String(d.sorteio === undefined ? '—' : d.sorteio).replace('.', ',') + '.</p>' +
    '<div class="pr-tab"><div class="pr-cab" style="grid-template-columns:44px minmax(120px,1fr) 90px 90px minmax(120px,1fr)"><div>Pos.</div><div>Closer</div><div>Conversão</div><div>Chance</div><div>Situação</div></div>' +
    (d.candidatos || []).map(function (c) {
      return '<div class="pr-lin" style="cursor:default;grid-template-columns:44px minmax(120px,1fr) 90px 90px minmax(120px,1fr)"><div class="pr-num">' + (c.posicao || '—') + '</div><div class="n">' + esc(c.nome) + (c.closer_id === d.escolhido ? ' <span class="tag tag-verde">Escolhido</span>' : '') + '</div>' +
        '<div class="pr-num">' + praPct(c.conversao) + '</div><div class="pr-num">' + praPct(c.peso_usado) + '</div><div class="pr-fraco">' + (c.livre && !c.motivo ? 'Livre' : esc(({ pausado: 'Pausado', ocupado: 'Ocupado', ocupado_google: 'Ocupado no Google', limite: 'Limite do dia', google_falhou: 'Google sem resposta', sem_google: 'Sem Google', sem_ranking: 'Sem histórico mínimo' })[c.motivo] || 'Fora')) + '</div></div>';
    }).join('') + '</div><div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>', true);
}

/* ============================================================
   AGENDAR (e remarcar): lead → dia → hora → closer
   ============================================================ */
async function praAgendar(lead, remarca) {
  try { await prEu(); await praFotos(); if (!PRA.painel) PRA.painel = await apiCm('pr_ag_painel'); } catch (e) { return toast(e.message, true); }
  const cfg = PRA.painel.config, passo = 30, st = { lead: lead, closer: remarca ? remarca.closer.id : '', dados: null, seq: 0 };
  const horas = [];
  for (let t = Number(cfg.expediente.de.slice(0, 2)) * 60 + Number(cfg.expediente.de.slice(3)); t + PRA.painel.duracao_min <= Number(cfg.expediente.ate.slice(0, 2)) * 60 + Number(cfg.expediente.ate.slice(3)); t += passo) horas.push(String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'));
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  let numeros = { numeros: [], sugerido: null };
  if (!remarca) { try { numeros = await apiCm('pr_ag_numeros'); } catch (e) { /* sem números, a confirmação não é oferecida */ } }
  const m = prModal('<h3>' + (remarca ? 'Remarcar reunião' : 'Agendar reunião') + '</h3>' +
    '<div class="field" id="pra-a-leadc"><label for="pra-a-busca">Lead</label><div id="pra-a-lead"></div></div>' +
    '<div class="pr-duas"><div class="field"><label for="pra-a-data">Dia</label><input type="date" id="pra-a-data" min="' + hoje + '" value="' + (remarca ? remarca.data : '') + '"></div>' +
    '<div class="field"><label for="pra-a-hora">Horário</label><select id="pra-a-hora">' + prOpcoes(horas.map(function (h) { return [h, h]; }), remarca ? remarca.hora : '', 'Escolha') + '</select><div class="hint">Reunião de ' + PRA.painel.duracao_min + ' minutos.</div></div></div>' +
    '<div id="pra-a-fila"></div>' +
    (remarca ? '' : '<div id="pra-a-conf" style="margin-top:6px">' + (numeros.numeros.length
      ? '<label class="pra-liga"><input type="checkbox" id="pra-a-env"' + (cfg.confirmar_lead ? ' checked' : ' disabled') + '> Enviar a confirmação ao lead pelo WhatsApp</label><div class="field" style="margin-top:8px"><label for="pra-a-num">Por qual número</label><select id="pra-a-num">' + prOpcoes(numeros.numeros.map(function (n) { return [n.id, n.apelido]; }), numeros.sugerido || numeros.numeros[0].id) + '</select></div>'
      : '<p class="small muted" style="margin:0">Nenhum número de WhatsApp da Prospecção está conectado: a confirmação ao lead não será enviada.</p>') + '</div>') +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="pra-a-ok" disabled>' + (remarca ? 'Confirmar o novo horário' : 'Confirmar agendamento') + '</button></div>', true);
  const q = function (s) { return m.querySelector(s); };
  const pronto = function () { q('#pra-a-ok').disabled = !(st.lead && st.closer && st.dados && st.dados.horario_ok && q('#pra-a-data').value && q('#pra-a-hora').value); };
  const leadHtml = function () {
    if (st.lead) { q('#pra-a-lead').innerHTML = '<div class="pra-quem"><div class="n" style="font-weight:600">' + esc(st.lead.nome) + '</div>' + (remarca || lead ? '' : '<button class="pr-mini" id="pra-a-troca">Trocar</button>') + '</div>'; const t = q('#pra-a-troca'); if (t) t.addEventListener('click', function () { st.lead = null; leadHtml(); pronto(); }); return; }
    q('#pra-a-lead').innerHTML = '<input type="search" id="pra-a-busca" placeholder="Buscar por empresa, telefone ou CNPJ…" autocomplete="off"><div class="pra-lead" id="pra-a-res"></div>';
    let espera = null;
    q('#pra-a-busca').addEventListener('input', function () {
      const v = this.value.trim(); clearTimeout(espera);
      espera = setTimeout(async function () {
        if (v.length < 2) { q('#pra-a-res').innerHTML = ''; return; }
        try {
          const r = await apiCm('pr_leads', { params: { busca: v, por: 10, com_telefone: '1' } });
          if (!q('#pra-a-res')) return;
          q('#pra-a-res').innerHTML = r.itens.length ? r.itens.slice(0, 6).map(function (x) { return '<button data-l="' + x.id + '"><strong>' + esc(x.nome) + '</strong> <span class="pr-fraco">' + esc([prFone(x.telefone), x.cidade].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') : '<p class="small muted" style="margin:4px 0 0">Nenhum lead com telefone encontrado.</p>';
          q('#pra-a-res').querySelectorAll('[data-l]').forEach(function (b) { b.addEventListener('click', function () { const x = r.itens.filter(function (i) { return i.id === b.dataset.l; })[0]; st.lead = { id: x.id, nome: x.nome }; leadHtml(); pronto(); }); });
        } catch (e) { toast(e.message, true); }
      }, 260);
    });
  };
  const fila = async function () {
    const data = q('#pra-a-data').value, hora = q('#pra-a-hora').value, alvo = q('#pra-a-fila'), pedido = ++st.seq;
    st.dados = null; if (!remarca) st.closer = ''; pronto();
    if (!data || !hora) { alvo.innerHTML = ''; return; }
    alvo.innerHTML = '<p class="small muted" style="margin:6px 0">Consultando as agendas…</p>';
    let d;
    try { d = await apiCm('pr_ag_closers', { params: Object.assign({ data: data, hora: hora }, remarca ? { ignorar_agendamento: remarca.id } : {}) }); } catch (e) { alvo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
    if (pedido !== st.seq || !document.body.contains(m)) return;
    st.dados = d;
    const sug = d.sugestoes && d.sugestoes.length ? '<div class="small muted" style="margin-top:6px">Próximos horários livres:</div><div class="pra-sug">' + d.sugestoes.map(function (s) { return '<button class="pr-mini" data-sd="' + s.data + '" data-sh="' + s.hora + '">' + esc(s.dia) + ' · ' + s.hora + '</button>'; }).join('') + '</div>' : '';
    if (!d.horario_ok) alvo.innerHTML = '<div class="alert alert-aviso" style="margin:4px 0">' + esc(d.aviso) + '</div>' + sug;
    else {
      if (remarca && !d.closers.some(function (c) { return c.id === st.closer && c.livre; })) st.closer = '';
      alvo.innerHTML = '<div class="pr-sec" style="margin-top:6px">Quem atende</div><div class="pra-fila">' +
        (!remarca && d.modo !== 'manual' && d.algum_livre ? '<button class="pra-c auto' + (st.closer === 'auto' ? ' on' : '') + '" data-c="auto"><span class="pra-av g">✦</span><b>O sistema escolhe</b><span class="cv">' + esc(d.modo === 'ponderada' ? 'Pela performance' : 'Por igual') + '</span></button>' : '') +
        d.closers.map(function (c) {
          return '<button class="pra-c' + (st.closer === c.id ? ' on' : '') + '" data-c="' + c.id + '"' + (c.livre ? '' : ' disabled') + ' title="' + esc(c.nome) + '">' + praAvatar(c, true) + '<b>' + esc(c.primeiro) + '</b>' +
            '<span class="tag ' + (c.livre ? 'tag-verde' : 'tag-vermelho') + '">' + (c.livre ? 'Livre' : esc(c.motivo_nome || 'Ocupado')) + '</span>' +
            '<span class="cv">' + (c.conversao === null ? 'Sem histórico' : 'Conversão ' + praPct(c.conversao)) + '</span>' + (c.livre && c.google === 'sem' ? '<span class="cv" title="Conferido só pela Agenda Comercial">Sem Google</span>' : '') + '</button>';
        }).join('') + '</div>' + (d.algum_livre ? '' : '<div class="alert alert-aviso" style="margin:4px 0">Nenhum closer livre neste horário.</div>' + sug);
      alvo.querySelectorAll('[data-c]').forEach(function (b) { b.addEventListener('click', function () { st.closer = b.dataset.c; alvo.querySelectorAll('[data-c]').forEach(function (x) { x.classList.toggle('on', x === b); }); pronto(); }); });
    }
    alvo.querySelectorAll('[data-sd]').forEach(function (b) { b.addEventListener('click', function () { q('#pra-a-data').value = b.dataset.sd; q('#pra-a-hora').value = b.dataset.sh; fila(); }); });
    pronto();
  };
  leadHtml();
  q('#pra-a-data').addEventListener('change', fila); q('#pra-a-hora').addEventListener('change', fila);
  if (remarca) fila();
  q('#pra-a-ok').addEventListener('click', async function () {
    const botao = this, corpo = { data: q('#pra-a-data').value, hora: q('#pra-a-hora').value, closer_id: st.closer };
    botao.disabled = true; botao.textContent = 'Agendando…';
    try {
      if (remarca) { const r = await apiCm('pr_ag_remarcar', { body: Object.assign({ id: remarca.id }, corpo) }); prFechaModal(); toast('Reunião remarcada para ' + r.dia + ', às ' + r.hora + (r.google_erro ? ' (o Google não sincronizou)' : ''), !!r.google_erro); }
      else {
        const env = q('#pra-a-env');
        const r = await apiCm('pr_ag_agendar', { body: Object.assign({ contato_id: st.lead.id, enviar_confirmacao: !!(env && env.checked), whatsapp_id: q('#pra-a-num') ? q('#pra-a-num').value : null }, corpo) });
        const a = r.agendamento, cl = a.confirmacao || {}, notas = [];
        notas.push(a.escolha === 'automatica' ? 'O sistema escolheu ' + a.closer.primeiro + ' entre os closers livres.' : 'Closer escolhido por você.');
        if (a.meet_link) notas.push('Link do Meet criado: ' + a.meet_link);
        if (a.google_erro) notas.push('O compromisso NÃO foi criado no Google Calendar: ' + a.google_erro);
        if (cl.lead) notas.push(cl.lead.enviado ? 'Confirmação enviada ao lead pelo WhatsApp.' : 'Confirmação ao lead não enviada: ' + (cl.lead.motivo || 'sem motivo informado') + '.');
        if (cl.closer) notas.push(cl.closer.enviado ? 'O closer foi avisado pelo WhatsApp.' : 'Aviso ao closer não enviado: ' + (cl.closer.motivo || 'sem motivo informado') + '.');
        prModal('<div class="pra-ok"><div class="t">Reunião agendada</div><div>' + esc(st.lead.nome) + ' — <strong>' + esc(a.dia) + ', às ' + esc(a.hora) + '</strong>, com <strong>' + esc(a.closer.nome) + '</strong>.</div><ul style="margin:4px 0 0;padding-left:18px">' +
          notas.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div><div class="pe"><button class="btn btn-sm" data-fechar>Fechar</button></div>');
      }
      if (PR.aoMudar) PR.aoMudar();
      if (document.getElementById('pra-corpo') && PRA.aba === 'reunioes') praReunioes(true);
    } catch (e) { toast(e.message, true); botao.textContent = remarca ? 'Confirmar o novo horário' : 'Confirmar agendamento'; await fila(); }
  });
}

/* ============================================================
   DESEMPENHO
   ============================================================ */
async function praDesempenho(forca) {
  const corpo = document.getElementById('pra-corpo');
  if (!corpo || PRA.aba !== 'desempenho') return;
  const pedido = ++PRA.seq, per = PRA.per;
  let d;
  try { d = await apiCm('pr_ag_painel', { params: per.periodo ? { periodo: per.periodo, de: per.de, ate: per.ate } : {} }); } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PRA.seq || PRA.aba !== 'desempenho') return;
  const selo = JSON.stringify(d);
  if (!forca && selo === PRA.selo) return;
  PRA.selo = selo; PRA.painel = d;
  const chave = d.periodo.chave, cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  const maior = Math.max.apply(null, d.closers.map(function (c) { return c.conversao || 0; }).concat([1]));
  const ordem = d.closers.slice().sort(function (a, b) { return (a.posicao || 999) - (b.posicao || 999) || a.nome.localeCompare(b.nome); });
  corpo.innerHTML = '<div class="pr-filtros" style="margin-top:14px"><select id="pra-p" aria-label="Período">' + prOpcoes(Object.keys(d.periodos).map(function (k) { return [k, d.periodos[k]]; }), chave) + '</select>' +
    '<input type="date" id="pra-p-de" aria-label="De" value="' + esc(per.de || d.config.de || '') + '"' + (chave === 'personalizado' ? '' : ' hidden') + '><input type="date" id="pra-p-ate" aria-label="Até" value="' + esc(per.ate || d.config.ate || '') + '"' + (chave === 'personalizado' ? '' : ' hidden') + '></div>' +
    '<p class="sub" style="margin:0 0 12px;max-width:760px">Conversão = vendas ÷ reuniões executadas. Os números vêm da Agenda Comercial e das vendas já lançadas; nada é digitado aqui. Clique num número para ver o que há por trás dele. “Recebidas” já conta as reuniões marcadas para os próximos dias. ' +
    'A distribuição automática está em <strong>' + esc(d.modo_nome.toLowerCase()) + '</strong> e só classifica quem tem pelo menos ' + d.minimo + (d.minimo === 1 ? ' reunião executada' : ' reuniões executadas') + ' no período dela (' + esc(d.periodos[d.periodo_da_distribuicao].toLowerCase()) + ').</p>' +
    (d.cortado ? '<div class="alert alert-aviso" style="margin-bottom:12px">Este período tem mais registros do que o sistema lê de uma vez (1.000): os totais podem estar menores do que o real. Escolha um período mais curto.</div>' : '') +
    '<div class="pr-tab pra-des"><div class="pr-cab"><div>Pos.</div><div>Closer</div><div>Recebidas</div><div>Executadas</div><div>Vendas</div><div>Conversão</div><div>Ticket médio</div><div>Peso</div><div>Recebeu</div></div>' +
    (ordem.length ? ordem.map(function (c) {
      return '<div class="pr-lin" data-cl="' + c.id + '"><div class="pr-num" style="font-weight:650">' + (c.posicao ? c.posicao + 'º' : '—') + '</div>' +
        '<div><div class="pra-quem">' + praAvatar(c) + '<div><div class="n">' + esc(c.nome) + '</div><div class="s">' + (c.pausado ? 'Recebimento pausado' : (c.posicao ? (c.qualificado ? '' : 'Ainda sem o mínimo de reuniões') : 'Fora da distribuição automática')) + '</div></div></div></div>' +
        cel('Recebidas', '<button class="pra-n" data-t="recebidas" aria-label="' + c.recebidas + ' reuniões recebidas por ' + esc(c.primeiro) + ': ver">' + c.recebidas + '</button>') +
        cel('Executadas', '<button class="pra-n" data-t="executadas" aria-label="' + c.executadas + ' reuniões executadas por ' + esc(c.primeiro) + ': ver">' + c.executadas + '</button>') +
        cel('Vendas', '<button class="pra-n" data-t="vendas" aria-label="' + c.vendas + ' vendas de ' + esc(c.primeiro) + ': ver">' + c.vendas + '</button>') +
        cel('Conversão', '<span class="pr-num">' + praPct(c.conversao) + '</span><div class="pra-barra"><i style="width:' + Math.round((c.conversao || 0) / maior * 100) + '%"></i></div>') +
        cel('Ticket médio', '<span class="pr-num">' + praReal(c.ticket_centavos) + '</span>') + cel('Peso', '<span class="pr-num">' + (c.posicao ? praPct(c.peso_config) : '—') + '</span>') +
        cel('Recebeu', '<span class="pr-num">' + praPct(c.recebido_pct) + '</span><div class="pra-barra"><i style="width:' + Math.round(c.recebido_pct || 0) + '%"></i></div>') + '</div>';
    }).join('') : '<div class="pr-vazio">Nenhum closer ativo na equipe. Cadastre em Comercial → Gamificação → Equipe.</div>') + '</div><div style="height:40px"></div>';
  const troca = function () { const k = document.getElementById('pra-p').value; PRA.per = { periodo: k, de: document.getElementById('pra-p-de').value, ate: document.getElementById('pra-p-ate').value }; if (k === 'personalizado' && !(PRA.per.de && PRA.per.ate)) { document.getElementById('pra-p-de').hidden = document.getElementById('pra-p-ate').hidden = false; return; } praDesempenho(true); };
  ['pra-p', 'pra-p-de', 'pra-p-ate'].forEach(function (i) { document.getElementById(i).addEventListener('change', troca); });
  corpo.querySelectorAll('.pra-n').forEach(function (b) { b.addEventListener('click', function () { praDetalhe(d.closers.filter(function (c) { return c.id === b.closest('[data-cl]').dataset.cl; })[0], b.dataset.t, d); }); });
}
async function praDetalhe(c, tipo, d) {
  const titulos = { recebidas: 'Reuniões recebidas', executadas: 'Reuniões executadas', vendas: 'Vendas' };
  const m = prModal('<h3>' + titulos[tipo] + ' — ' + esc(c.nome) + '</h3><p class="sub">' + esc(d.periodos[d.periodo.chave]) + '</p><div id="pra-d"><p class="small muted">Carregando…</p></div><div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>', true);
  let r;
  try { r = await apiCm('pr_ag_detalhe', { params: Object.assign({ closer: c.id, tipo: tipo }, PRA.per.periodo ? { periodo: PRA.per.periodo, de: PRA.per.de, ate: PRA.per.ate } : {}) }); } catch (e) { if (document.body.contains(m)) m.querySelector('#pra-d').innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  if (!document.body.contains(m)) return;
  m.querySelector('#pra-d').innerHTML = r.itens.length ? '<div class="pr-tab">' + r.itens.map(function (x) {
    return '<div class="pr-lin" style="cursor:default;grid-template-columns:minmax(140px,1.4fr) 130px minmax(110px,1fr)"><div><div class="n">' + (x.contato_id ? '<button class="prd-volta" data-lead="' + x.contato_id + '" style="font-size:inherit;font-weight:inherit;color:inherit">' + esc(x.titulo) + '</button>' : esc(x.titulo)) + '</div>' +
      '<div class="s">' + esc(tipo === 'vendas' ? (x.detalhe || '') : (x.da_prospeccao ? 'Da Prospecção' + (x.escolha === 'automatica' ? ' · escolha automática' : '') : 'Agenda Comercial')) + '</div></div>' +
      '<div class="pr-num">' + esc(prDataHora(x.quando)) + '</div><div>' + (tipo === 'vendas' ? '<strong class="pr-num">' + praReal(x.valor_centavos) + '</strong>' : '<span class="tag ' + (PRA_COR[x.situacao] || 'pr-neutra') + '">' + esc(x.situacao_nome) + '</span>') + '</div></div>';
  }).join('') + '</div>' : '<div class="pr-vazio">Nada neste período.</div>';
  m.querySelectorAll('[data-lead]').forEach(function (b) { b.addEventListener('click', function () { prFechaModal(); prAbreLead(b.dataset.lead); }); });
}

/* ============================================================
   DISTRIBUIÇÃO INTELIGENTE (só o Dono)
   ============================================================ */
async function praConfig() {
  const corpo = document.getElementById('pra-corpo');
  let d;
  try { d = await apiCm('pr_ag_painel'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (PRA.aba !== 'config') return;
  PRA.painel = d;
  const c = d.config, ativos = d.closers.filter(function (x) { return !x.pausado; }).length || d.closers.length || 1, pesos = [];
  for (let i = 0; i < Math.max(ativos, 1); i++) pesos.push(c.pesos[i] === undefined ? 0 : c.pesos[i]);
  const liga = function (id, rotulo, on) { return '<label class="pra-liga"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + rotulo + '</label>'; };
  corpo.innerHTML = '<div class="card" style="margin-top:14px"><h2>Como o sistema escolhe o closer</h2><p class="sub">Vale quando o SDR clica em "O sistema escolhe" e para a SDR IA. O sorteio é sempre entre quem está livre no horário.</p>' +
    '<div style="display:grid;gap:10px;margin-bottom:14px">' + liga('pra-k-ativa', 'Distribuição inteligente ligada (desligada, o sorteio é por igual)', c.ativa) + '</div>' +
    '<div class="pr-duas"><div class="field"><label for="pra-k-modo">Forma de distribuir</label><select id="pra-k-modo">' + prOpcoes(Object.keys(d.modos).map(function (k) { return [k, d.modos[k]]; }), c.modo) + '</select></div>' +
    '<div class="field"><label for="pra-k-per">Período da performance</label><select id="pra-k-per">' + prOpcoes(Object.keys(d.periodos).map(function (k) { return [k, d.periodos[k]]; }), c.periodo) + '</select></div>' +
    '<div class="field" id="pra-k-dec"' + (c.periodo === 'personalizado' ? '' : ' hidden') + '><label for="pra-k-de">De</label><input type="date" id="pra-k-de" value="' + esc(c.de) + '"></div><div class="field" id="pra-k-atec"' + (c.periodo === 'personalizado' ? '' : ' hidden') + '><label for="pra-k-ate">Até</label><input type="date" id="pra-k-ate" value="' + esc(c.ate) + '"></div>' +
    '<div class="field"><label for="pra-k-min">Mínimo de reuniões executadas para entrar no ranking</label><input type="number" id="pra-k-min" min="0" max="500" value="' + c.minimo + '"><div class="hint">Evita que alguém vire o "melhor" com uma ou duas reuniões.</div></div>' +
    '<div class="field"><label for="pra-k-nov">Quem ainda não tem o mínimo</label><select id="pra-k-nov">' + prOpcoes(Object.keys(d.novatos).map(function (k) { return [k, d.novatos[k]]; }), c.novatos) + '</select></div>' +
    '<div class="field"><label for="pra-k-max">Máximo de reuniões por dia, por closer</label><input type="number" id="pra-k-max" min="0" max="50" value="' + c.max_dia + '"><div class="hint">0 = sem limite.</div></div></div>' +
    '<div class="pr-sec">Peso de cada posição do ranking (precisa somar 100%)</div><div class="pra-pesos" id="pra-k-pesos">' + pesos.map(function (p, i) { return '<div class="field"><label for="pra-k-p' + i + '">' + (i + 1) + 'º colocado</label><input type="number" id="pra-k-p' + i + '" data-peso min="0" max="100" step="0.5" value="' + p + '"></div>'; }).join('') + '</div>' +
    '<p class="small" id="pra-k-soma" style="margin:8px 0 0"></p></div>' +
    '<div class="card"><h2>Closers</h2><p class="sub">São os closers ativos da equipe do Comercial. Para incluir alguém novo, cadastre em <strong>Comercial → Gamificação → Equipe</strong>: ele aparece aqui sozinho.</p>' +
    (d.google_configurado ? '' : '<div class="alert alert-aviso" style="margin-bottom:10px">Google Calendar <strong>ainda não configurado</strong> no servidor (faltam as variáveis GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel). Até lá, a disponibilidade é conferida só pela Agenda Comercial.</div>') +
    '<div>' + (d.closers.length ? d.closers.map(function (x) {
      return '<div class="pra-cl" data-cl="' + x.id + '">' + praAvatar(x) + '<div class="n"><strong>' + esc(x.nome) + '</strong><div class="small muted">' + (x.google.conectado ? 'Google: ' + esc(x.google.email || 'conectado') + (x.google.erro ? ' — ' + esc(x.google.erro) : '') : 'Google Calendar não conectado') + '</div></div>' +
        '<label class="pra-liga"><input type="checkbox" data-pausa' + (x.pausado ? ' checked' : '') + '> Pausar recebimento</label>' +
        (d.google_configurado ? (x.google.conectado ? '<button class="pr-mini perigo" data-g="desligar">Desligar o Google</button>' : '<button class="pr-mini" data-g="link">Conectar o Google</button>') : '') + '</div>';
    }).join('') : '<p class="small muted" style="margin:0">Nenhum closer ativo na equipe.</p>') + '</div></div>' +
    '<div class="card"><h2>Horário das reuniões</h2><div class="pra-dias" id="pra-k-dias">' + PRA_DIAS.map(function (n, i) { return '<label><input type="checkbox" value="' + i + '"' + (c.expediente.dias.indexOf(i) >= 0 ? ' checked' : '') + '> ' + n + '</label>'; }).join('') + '</div>' +
    '<div class="pr-duas" style="margin-top:12px"><div class="field"><label for="pra-k-hde">Das</label><input type="time" id="pra-k-hde" step="1800" value="' + esc(c.expediente.de) + '"></div><div class="field"><label for="pra-k-hate">Até</label><input type="time" id="pra-k-hate" step="1800" value="' + esc(c.expediente.ate) + '"></div></div>' +
    '<p class="small muted" style="margin:6px 0 0">A duração da reunião (' + d.duracao_min + ' min) é a mesma da Agenda Comercial.</p></div>' +
    '<div class="card"><h2>Google, confirmação e lembretes</h2><div style="display:grid;gap:10px">' + liga('pra-k-meet', 'Criar link do Google Meet no compromisso (para quem conectou o Google)', c.meet) +
    liga('pra-k-exg', 'Só distribuir para quem tem o Google Calendar conectado', c.exigir_google) + liga('pra-k-conf', 'Enviar confirmação ao lead pelo WhatsApp quando agendar', c.confirmar_lead) + liga('pra-k-lemb', 'Enviar lembretes ao lead antes da reunião', c.lembretes.ativo) + '</div>' +
    '<div class="pr-duas" style="margin-top:12px"><div class="field"><label for="pra-k-lh">Lembrar quantas horas antes</label><input type="text" id="pra-k-lh" value="' + esc(c.lembretes.horas.join(', ')) + '" placeholder="24, 1"><div class="hint">Separe por vírgula. Ex.: 24, 1</div></div><div></div></div>' +
    '<div class="field"><label for="pra-k-mc">Mensagem de confirmação</label><textarea id="pra-k-mc" rows="2" maxlength="600">' + esc(c.msg_confirmacao) + '</textarea></div>' +
    '<div class="field"><label for="pra-k-ml">Mensagem de lembrete</label><textarea id="pra-k-ml" rows="2" maxlength="600">' + esc(c.msg_lembrete) + '</textarea><div class="hint">Pode usar {dia}, {hora}, {closer}, {empresa} e {meet}. Contato bloqueado ou que não autorizou mensagens nunca recebe.</div></div></div>' +
    '<div style="display:flex;justify-content:flex-end;margin:0 0 40px"><button class="btn" id="pra-k-ok">Salvar</button></div>';
  const g = function (id) { return document.getElementById(id); };
  const soma = function () { const t = Math.round(Array.prototype.reduce.call(corpo.querySelectorAll('[data-peso]'), function (s, i) { return s + (Number(i.value) || 0); }, 0) * 100) / 100, el = g('pra-k-soma'); el.textContent = 'Soma: ' + String(t).replace('.', ',') + '%' + (t === 100 ? '' : ' — precisa dar 100%'); el.style.color = t === 100 ? '' : 'var(--red,#e5484d)'; return t; };
  corpo.querySelectorAll('[data-peso]').forEach(function (i) { i.addEventListener('input', soma); }); soma();
  g('pra-k-per').addEventListener('change', function () { g('pra-k-dec').hidden = g('pra-k-atec').hidden = this.value !== 'personalizado'; });
  corpo.querySelectorAll('[data-g]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const id = b.closest('[data-cl]').dataset.cl, x = d.closers.filter(function (k) { return k.id === id; })[0];
      if (b.dataset.g === 'desligar') { if (!confirm('Desligar o Google Calendar de ' + x.nome + '?\n\nA agenda dele deixa de ser consultada e os compromissos novos não vão para o Google.')) return; try { await apiCm('pr_ag_google_desligar', { body: { closer_id: id } }); toast('Google desligado'); praConfig(); } catch (e) { toast(e.message, true); } return; }
      b.disabled = true;
      try {
        const r = await apiCm('pr_ag_google_link', { body: { closer_id: id } });
        const m = prModal('<h3>Conectar o Google de ' + esc(x.primeiro) + '</h3><p class="sub">Envie este link para ' + esc(x.primeiro) + '. Ele abre, entra com a conta Google <strong>dele</strong> e autoriza. O link vale por 30 minutos.</p><div class="field"><input type="text" id="pra-g-link" readonly value="' + esc(r.link) + '"></div>' +
          '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="pra-g-copia">Copiar o link</button></div>');
        m.querySelector('#pra-g-copia').addEventListener('click', async function () { try { await navigator.clipboard.writeText(r.link); toast('Link copiado'); } catch (e) { m.querySelector('#pra-g-link').select(); toast('Selecione e copie o link', true); } });
      } catch (e) { toast(e.message, true); }
      b.disabled = false;
    });
  });
  g('pra-k-ok').addEventListener('click', async function () {
    if (soma() !== 100) return toast('Os pesos precisam somar 100%.', true);
    const horas = g('pra-k-lh').value.split(',').map(function (h) { return Number(String(h).trim().replace(',', '.')); }).filter(function (h) { return h > 0; });
    const novo = { ativa: g('pra-k-ativa').checked, modo: g('pra-k-modo').value, periodo: g('pra-k-per').value, de: g('pra-k-de').value, ate: g('pra-k-ate').value, minimo: Number(g('pra-k-min').value), novatos: g('pra-k-nov').value, max_dia: Number(g('pra-k-max').value),
      pesos: Array.prototype.map.call(corpo.querySelectorAll('[data-peso]'), function (i) { return Number(i.value) || 0; }), pausados: Array.prototype.map.call(corpo.querySelectorAll('[data-pausa]:checked'), function (i) { return i.closest('[data-cl]').dataset.cl; }),
      expediente: { dias: Array.prototype.map.call(corpo.querySelectorAll('#pra-k-dias input:checked'), function (i) { return Number(i.value); }), de: g('pra-k-hde').value, ate: g('pra-k-hate').value },
      meet: g('pra-k-meet').checked, exigir_google: g('pra-k-exg').checked, confirmar_lead: g('pra-k-conf').checked, lembretes: { ativo: g('pra-k-lemb').checked, horas: horas.length ? horas : c.lembretes.horas }, msg_confirmacao: g('pra-k-mc').value, msg_lembrete: g('pra-k-ml').value };
    this.disabled = true;
    try { await apiCm('pr_ag_config_salvar', { body: novo }); toast('Distribuição salva'); PRA.painel = null; praConfig(); } catch (e) { toast(e.message, true); this.disabled = false; }
  });
}
