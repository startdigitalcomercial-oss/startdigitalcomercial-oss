/* ============================================================
   VAGAS — Recrutadores, Jornada do Candidato, Integrações e Agenda
   ------------------------------------------------------------
   Este arquivo desenha quatro coisas do menu Vagas:
     1. Recrutadores  → quem entrevista, de qual setor e de quais vagas,
                        em que dias e horários, e o Google Calendar de cada um.
     2. Pré-Qualificações → aba "Jornada do candidato" (as mensagens que o
                        candidato recebe depois de agendar, Instagram, Mídia Kit,
                        política de reagendamento e lembretes).
     3. Pré-Qualificações → aba "Integrações" (Google Calendar).
     4. Agenda        → filtros, números do dia/semana/mês, ficha resumida
                        do candidato e as ações rápidas.
   As regras moram no servidor (api/_lib/vg-recrutadores.js); aqui é só a tela.
   Usa o que já existe no admin-prequal.js (pqModal, pqHora, PQ_ST…).
   ============================================================ */
const VR = { d: null, ag: null, doDia: null, f: { periodo: 'proximas', dia: '', rec: '', setor: '', vaga: '', status: '' }, focoLigado: false };
const VR_DIA = ['', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex'];

(function vrEstilo() {
  if (document.getElementById('vr-estilo')) return;
  const e = document.createElement('style'); e.id = 'vr-estilo';
  e.textContent =
    '.vr-topo{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;margin:18px 0 6px}.vr-topo p{margin:0;max-width:640px}' +
    '.vr-grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}' +
    '.vr-rec{background:var(--surface);border:1px solid var(--hairline);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px;min-width:0}.vr-rec.off{opacity:.62}' +
    '.vr-cab{display:flex;gap:12px;align-items:center;min-width:0}.vr-cab>div:last-child{min-width:0;flex:1}' +
    '.vr-av{flex:none;width:46px;height:46px;border-radius:50%;background:var(--accent-tint);color:var(--label);display:grid;place-items:center;font-weight:650;font-size:15px;overflow:hidden}' +
    '.vr-av img{width:100%;height:100%;object-fit:cover;display:block}' +
    '.vr-nome{font-weight:650;font-size:15px;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.vr-selos{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}' +
    '.vr-dados{display:grid;gap:6px;font-size:13px;color:var(--label);line-height:1.4}.vr-dados div{display:grid;grid-template-columns:76px 1fr;gap:8px;min-width:0}' +
    '.vr-dados b{font-weight:400;color:var(--label-3)}.vr-dados span{overflow-wrap:anywhere;min-width:0}' +
    '.vr-pe{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:2px}' +
    '.vr-filtros{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0 4px}' +
    '.vr-filtros select,.vr-filtros input[type=date]{height:34px;padding:0 10px;font-size:13px;width:auto;max-width:210px;min-width:0}' +
    '.vr-ficha{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0}' +
    '.vr-ficha div{background:var(--fill-1);border-radius:10px;padding:9px 11px;min-width:0}.vr-ficha small{display:block;font-size:11.5px;color:var(--label-3);margin-bottom:2px}' +
    '.vr-ficha span{font-size:13.5px;overflow-wrap:anywhere}' +
    '.vr-sec{margin:14px 0 4px;font-size:12.5px;font-weight:600;color:var(--label-2)}' +
    '.vr-passo{border-top:1px solid var(--hairline);padding:14px 0}.vr-passo:first-of-type{border-top:0;padding-top:2px}.vr-passo:last-of-type{padding-bottom:2px}' +
    '.vr-passo textarea{width:100%;min-height:78px;resize:vertical;margin-top:8px}.vr-passo .linha{display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
    '.vr-passo input[type=time]{width:116px;height:34px;padding:0 8px}' +
    '.vr-vagas{max-height:176px;overflow:auto;border:1px solid var(--hairline);border-radius:10px;padding:9px 11px;display:grid;gap:7px;font-size:13.5px}' +
    '.vr-vagas label,.vr-marca{display:flex;gap:8px;align-items:center;cursor:pointer;font-size:13.5px}' +
    '.vr-vagas input,.vr-marca input{accent-color:var(--accent);width:15px;height:15px;flex:none;margin:0}' +
    '.vr-duas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.vr-duas .field{margin:0}@media (max-width:560px){.vr-duas{grid-template-columns:1fr}}' +
    '.pq-modal.larga{width:min(720px,100%)}' +
    '.vr-kit{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--hairline);border-radius:12px;background:var(--fill-1)}' +
    '.vr-kit .n{flex:1;min-width:180px}.vr-kit .n b{display:block;font-size:14px;font-weight:600;overflow-wrap:anywhere}.vr-kit .n small{color:var(--label-3);font-size:12.5px}' +
    '.vr-foto{display:flex;gap:12px;align-items:center;flex-wrap:wrap}' +
    '.vr-foto,.vr-kit{position:relative}input.vr-arq{position:absolute;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none}' +
    '.vr-dica{font-size:12.5px;color:var(--label-3);margin-top:6px;line-height:1.45}' +
    '.vr-cod{display:block;padding:9px 11px;border-radius:10px;background:var(--fill-1);font:12.5px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere;user-select:all}' +
    '.pq-ev.vr-clica{cursor:pointer}.pq-ev.vr-clica:hover{border-color:var(--hairline-strong)}' +
    '.vr-linha{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:11px 0;border-top:1px solid var(--hairline);font-size:14px}.vr-linha:first-of-type{border-top:0}' +
    '@media (max-width:640px){.vr-dados div{grid-template-columns:1fr;gap:0}.vr-filtros select,.vr-filtros input[type=date]{flex:1 1 46%;max-width:none}}';
  document.head.appendChild(e);
})();

function vrIniciais(nome) { const p = String(nome || '').trim().split(/\s+/); return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase() || '?'; }
function vrAvatar(r) { return '<div class="vr-av">' + (r.foto ? '<img src="' + esc(r.foto) + '" alt="">' : esc(vrIniciais(r.nome))) + '</div>'; }
function vrFone(n) { n = String(n || '').replace(/\D+/g, '').replace(/^55(?=\d{10,11}$)/, ''); return n.length === 11 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7) : (n.length === 10 ? '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6) : n); }
function vrHorarioTexto(d) {
  const partes = [];
  for (let dia = 1; dia <= 5; dia++) { const f = (d && d[dia]) || []; if (f.length) partes.push(VR_DIA[dia] + ' ' + f.map(function (x) { return x[0] + '–' + x[1]; }).join(' e ')); }
  return partes.join(' · ');
}
function vrTamanho(b) { b = Number(b) || 0; return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function vrDataHora(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: PQ_FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
async function vrCopia(texto, aviso) {
  try { await navigator.clipboard.writeText(texto); toast(aviso || 'Copiado'); }
  catch (e) { window.prompt('Copie o texto abaixo:', texto); }
}

/* ============================================================
   1. RECRUTADORES
   ============================================================ */
async function carregaVgRecrut() {
  const el = document.getElementById('vg-recrut');
  if (!el) return;
  if (!VR.d) el.innerHTML = '<div class="loading-page">Carregando…</div>';
  let d;
  try { d = VR.d = await api('pq_rec_lista'); }
  catch (e) { el.innerHTML = '<div class="alert alert-erro" style="margin-top:16px">' + esc(e.message) + '</div>'; return; }
  const pode = d.pode_configurar, recs = d.recrutadores;
  let h = '<div class="vr-topo"><p class="sub">Quem entrevista os candidatos. A IA olha a agenda da pessoa responsável pela vaga antes de oferecer um horário, e cada um recebe no WhatsApp a própria agenda do dia.</p>' +
    (pode ? '<button class="btn btn-sm" id="vr-novo">+ Novo recrutador</button>' : '') + '</div>';
  if (!pode) h += pqSoDono;
  if (!recs.length) {
    h += '<div class="card" style="margin-top:12px"><h2>Nenhum recrutador cadastrado</h2><p class="sub" style="margin:0">Enquanto não houver ninguém aqui, tudo continua como antes: a IA usa a agenda geral de entrevistas. ' +
      'Cadastre a primeira pessoa para a IA passar a marcar na agenda dela.</p></div>';
  } else {
    // agrupados por setor (sem setor vai para o fim)
    const grupos = {};
    recs.forEach(function (r) { (grupos[r.setor || ''] = grupos[r.setor || ''] || []).push(r); });
    Object.keys(grupos).sort(function (a, b) { return a === '' ? 1 : (b === '' ? -1 : a.localeCompare(b)); }).forEach(function (s) {
      h += '<div class="pq-ag-dia">' + esc(s || 'Sem setor') + '</div><div class="vr-grade">' + grupos[s].map(function (r) { return vrRecCartao(r, d); }).join('') + '</div>';
    });
  }
  h += '<p class="small muted" style="margin:20px 2px 40px">Vários responsáveis pela mesma vaga? A IA segue ' + (d.jornada.distribuicao === 'rodizio' ? 'o <strong>rodízio</strong> (quem tem menos entrevistas marcadas vem primeiro)' : 'a <strong>prioridade</strong> de cada um (1 vem primeiro)') +
    '. Isso se ajusta em Pré-Qualificações → Jornada do candidato.</p>';
  el.innerHTML = h;
  const novo = document.getElementById('vr-novo');
  if (novo) novo.addEventListener('click', function () { vrRecModal(null); });
  el.querySelectorAll('[data-vr-editar]').forEach(function (b) { b.addEventListener('click', function () { vrRecModal(vrRec(b.dataset.vrEditar)); }); });
  el.querySelectorAll('[data-vr-google]').forEach(function (b) { b.addEventListener('click', function () { vrGoogleConecta(vrRec(b.dataset.vrGoogle)); }); });
  el.querySelectorAll('[data-vr-desligar]').forEach(function (b) { b.addEventListener('click', function () { vrGoogleDesliga(vrRec(b.dataset.vrDesligar), carregaVgRecrut); }); });
  el.querySelectorAll('[data-vr-agenda]').forEach(function (b) { b.addEventListener('click', function () { vrAgendaAgora(vrRec(b.dataset.vrAgenda)); }); });
}
function vrRec(id) { return ((VR.d && VR.d.recrutadores) || []).filter(function (r) { return r.id === id; })[0] || null; }
function vrGoogleSelo(r) {
  const g = r.google || {};
  if (g.conectado && g.erro) return '<span class="tag tag-ambar" title="' + esc(g.erro) + '">Google com falha</span>';
  if (g.conectado) return '<span class="tag tag-verde">Google conectado</span>';
  return '<span class="tag pq-neutra">Google não conectado</span>';
}
function vrRecCartao(r, d) {
  const pode = d.pode_configurar, nomes = {};
  d.vagas.forEach(function (v) { nomes[v.id] = v.titulo; });
  const vagas = r.vagas.map(function (id) { return nomes[id]; }).filter(Boolean);
  const quais = (vagas.join(', ') + (r.todas ? (vagas.length ? ' + ' : '') + 'as vagas sem responsável próprio' : '')) || 'Nenhuma vaga ligada ainda';
  const av = r.avisos || {}, agenda = { hoje: 'agenda de hoje', amanha: 'agenda do dia seguinte', ambas: 'agenda de hoje e do dia seguinte' }[av.agenda];
  return '<div class="vr-rec' + (r.ativo ? '' : ' off') + '" data-rec="' + r.id + '"><div class="vr-cab">' + vrAvatar(r) + '<div><div class="vr-nome">' + esc(r.nome) + '</div>' +
    '<div class="vr-selos"><span class="tag ' + (r.ativo ? 'tag-verde' : 'pq-neutra') + '">' + (r.ativo ? 'Ativo' : 'Inativo') + '</span>' + vrGoogleSelo(r) + '</div></div></div>' +
    '<div class="vr-dados">' +
    '<div><b>WhatsApp</b><span>' + (r.whatsapp ? esc(vrFone(r.whatsapp)) : '<span class="muted">não cadastrado — sem ele a agenda diária não chega</span>') + '</span></div>' +
    '<div><b>E-mail</b><span>' + (r.email ? esc(r.email) : '<span class="muted">—</span>') + '</span></div>' +
    '<div><b>Vagas</b><span>' + esc(quais) + '</span></div>' +
    '<div><b>Horários</b><span>' + (r.disponibilidade ? esc(vrHorarioTexto(r.disponibilidade)) : 'Os mesmos da agenda geral') + '</span></div>' +
    '<div><b>Entrevista</b><span>' + (r.duracao_min ? r.duracao_min + ' minutos' : 'Duração padrão da agenda') + ' · prioridade ' + r.prioridade + '</span></div>' +
    '<div><b>Avisos</b><span>' + (agenda ? 'Recebe a ' + agenda + ' às ' + esc(av.hora) : 'Não recebe a agenda diária') + (av.nova ? ' · avisado a cada nova entrevista' : '') + '</span></div>' +
    (r.google && r.google.conectado && r.google.email ? '<div><b>Google</b><span>' + esc(r.google.email) + '</span></div>' : '') + '</div>' +
    (pode ? '<div class="vr-pe"><button class="pq-mini" data-vr-editar="' + r.id + '">Editar</button>' +
      (r.google && r.google.conectado ? '<button class="pq-mini" data-vr-desligar="' + r.id + '">Desconectar Google</button>' : '<button class="pq-mini" data-vr-google="' + r.id + '">Conectar Google Calendar</button>') +
      (r.whatsapp ? '<button class="pq-mini" data-vr-agenda="' + r.id + '">Enviar agenda agora</button>' : '') + '</div>' : '') + '</div>';
}

/* ---- cadastro ---- */
function vrRecModal(r) {
  const d = VR.d, novo = !r;
  r = r || { nome: '', whatsapp: '', email: '', foto: '', setor: '', vagas: [], todas: false, disponibilidade: null, duracao_min: null, prioridade: 1, ativo: true, avisos: { agenda: 'amanha', hora: '08:00', vazia: false, nova: true }, collaborator_id: null };
  const setores = d.jornada.setores.concat(r.setor && d.jornada.setores.indexOf(r.setor) < 0 ? [r.setor] : []);
  const usados = {};
  d.recrutadores.forEach(function (x) { if (x.collaborator_id && x.id !== r.id) usados[x.collaborator_id] = true; });
  const disp = r.disponibilidade || {};
  const vagasOrd = d.vagas.slice().sort(function (a, b) { return (a.ativa === b.ativa ? 0 : (a.ativa ? -1 : 1)) || String(a.titulo).localeCompare(String(b.titulo)); });
  const f = pqModal('<h3>' + (novo ? 'Novo recrutador' : 'Editar recrutador') + '</h3><p class="sub">Quem é, quais vagas entrevista e quando pode atender.</p>' +
    '<div class="field"><label for="vr-colab">Colaborador já cadastrado</label><select id="vr-colab"><option value="">— Não está na lista (vou digitar) —</option>' +
    d.colaboradores.filter(function (c) { return !usados[c.id]; }).map(function (c) { return '<option value="' + c.id + '"' + (c.id === r.collaborator_id ? ' selected' : '') + '>' + esc(c.nome) + (c.cargo ? ' — ' + esc(c.cargo) : '') + '</option>'; }).join('') +
    '</select><div class="vr-dica">Ao escolher, o nome, o e-mail e o WhatsApp vêm do cadastro da pessoa.</div></div>' +
    '<div class="vr-duas"><div class="field"><label for="vr-nome">Nome</label><input type="text" id="vr-nome" maxlength="120" value="' + esc(r.nome) + '"></div>' +
    '<div class="field"><label for="vr-zap">WhatsApp (com DDD)</label><input type="tel" id="vr-zap" maxlength="20" inputmode="tel" value="' + esc(vrFone(r.whatsapp)) + '" placeholder="(13) 99999-0000"></div>' +
    '<div class="field"><label for="vr-email">E-mail</label><input type="email" id="vr-email" maxlength="160" value="' + esc(r.email) + '"></div>' +
    '<div class="field"><label for="vr-setor">Setor</label><select id="vr-setor"><option value="">— Sem setor —</option>' + setores.map(function (s) { return '<option' + (s === r.setor ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="field" style="margin-top:14px"><label>Foto</label><div class="vr-foto"><span id="vr-foto-ver">' + vrAvatar(r) + '</span>' +
    '<button type="button" class="btn btn-sm btn-ghost" id="vr-foto-botao">Escolher foto</button><input type="file" class="vr-arq" id="vr-foto-arq" accept="image/png,image/jpeg,image/webp" tabindex="-1" aria-hidden="true">' +
    '<button type="button" class="btn btn-sm btn-ghost" id="vr-foto-x"' + (r.foto ? '' : ' hidden') + '>Remover</button></div></div>' +
    '<div class="vr-sec">Vagas que esta pessoa entrevista</div>' +
    '<label class="vr-marca" style="margin-bottom:8px"><input type="checkbox" id="vr-todas"' + (r.todas ? ' checked' : '') + '><span>Também atende as vagas que não têm um responsável próprio</span></label>' +
    (vagasOrd.length ? '<div class="vr-vagas">' + vagasOrd.map(function (v) { return '<label><input type="checkbox" data-vaga="' + v.id + '"' + (r.vagas.indexOf(v.id) >= 0 ? ' checked' : '') + '><span>' + esc(v.titulo) + (v.ativa ? '' : ' <span class="muted">(fechada)</span>') + '</span></label>'; }).join('') + '</div>'
      : '<p class="small muted" style="margin:0">Nenhuma vaga cadastrada ainda.</p>') +
    '<div class="vr-sec">Dias e horários de atendimento</div>' +
    '<label class="vr-marca" style="margin-bottom:10px"><input type="checkbox" id="vr-geral"' + (r.disponibilidade ? '' : ' checked') + '><span>Usar os mesmos dias e horários da agenda geral</span></label>' +
    '<div class="pq-disp" id="vr-disp"' + (r.disponibilidade ? '' : ' hidden') + '>' + [1, 2, 3, 4, 5].map(function (dia) {
      const fx = disp[dia] || [], on = fx.length > 0, f1 = fx[0] || ['09:00', '12:00'], f2 = fx[1] || ['', ''];
      return '<label><input type="checkbox" data-dia="' + dia + '"' + (on ? ' checked' : '') + '> ' + PQ_DIAS[dia] + '</label><div class="faixas" data-faixas="' + dia + '">' +
        '<span><input type="time" data-f="0a" value="' + f1[0] + '" aria-label="Início"> até <input type="time" data-f="0b" value="' + f1[1] + '" aria-label="Fim"></span>' +
        '<span>e <input type="time" data-f="1a" value="' + f2[0] + '" aria-label="Início do segundo período"> até <input type="time" data-f="1b" value="' + f2[1] + '" aria-label="Fim do segundo período"></span></div>';
    }).join('') + '</div>' +
    '<div class="vr-duas" style="margin-top:14px"><div class="field"><label for="vr-dur">Duração da entrevista</label><select id="vr-dur"><option value="">Padrão da agenda</option>' +
    [15, 30, 45, 60].map(function (m) { return '<option value="' + m + '"' + (m === r.duracao_min ? ' selected' : '') + '>' + m + ' minutos</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="vr-prio">Prioridade</label><input type="number" id="vr-prio" min="1" max="99" value="' + r.prioridade + '"><div class="hint">Com mais de um responsável na vaga, o 1 é consultado primeiro.</div></div></div>' +
    '<div class="vr-sec">Avisos no WhatsApp dele(a)</div>' +
    '<div class="vr-duas"><div class="field"><label for="vr-av-ag">Agenda diária</label><select id="vr-av-ag">' +
    [['amanha', 'Entrevistas do dia seguinte'], ['hoje', 'Entrevistas de hoje'], ['ambas', 'Hoje e dia seguinte'], ['nao', 'Não enviar']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === r.avisos.agenda ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="vr-av-h">Horário do envio</label><input type="time" id="vr-av-h" value="' + esc(r.avisos.hora) + '"><div class="hint">De segunda a sexta. Na sexta, "dia seguinte" é a segunda.</div></div></div>' +
    '<div class="pq-liga" style="margin-top:12px">' +
    pqLiga('vr-av-vazia', r.avisos.vazia, '', 'Avisar também quando não houver entrevista', 'Desligado, o dia sem entrevistas passa em silêncio.') +
    pqLiga('vr-av-nova', r.avisos.nova, '', 'Avisar a cada nova entrevista agendada', 'Uma mensagem curta com candidato, vaga, dia, horário e nota.') +
    pqLiga('vr-ativo', r.ativo, '', 'Recrutador ativo', 'Inativo, a IA não marca mais na agenda desta pessoa. O histórico fica guardado.') + '</div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="vr-salvar">Salvar</button></div>');
  f.firstChild.classList.add('larga');
  let foto = r.foto || '';
  const q = function (s) { return f.querySelector(s); };
  q('#vr-colab').addEventListener('change', function () {
    const c = d.colaboradores.filter(function (x) { return x.id === q('#vr-colab').value; })[0];
    if (!c) return;
    q('#vr-nome').value = c.nome;
    if (c.email) q('#vr-email').value = c.email;
    if (c.whatsapp) q('#vr-zap').value = vrFone(c.whatsapp);
    if (c.setor && !q('#vr-setor').value) { const o = Array.prototype.filter.call(q('#vr-setor').options, function (x) { return x.value.toLowerCase() === c.setor.toLowerCase(); })[0]; if (o) q('#vr-setor').value = o.value; }
    if (!foto) q('#vr-foto-ver').innerHTML = vrAvatar({ nome: c.nome });
  });
  q('#vr-geral').addEventListener('change', function () { q('#vr-disp').hidden = this.checked; });
  q('#vr-foto-botao').addEventListener('click', function () { q('#vr-foto-arq').click(); });
  q('#vr-foto-arq').addEventListener('change', async function () {
    const arq = this.files && this.files[0];
    if (!arq) return;
    try { foto = await vrFotoPequena(arq); q('#vr-foto-ver').innerHTML = vrAvatar({ nome: q('#vr-nome').value, foto: foto }); q('#vr-foto-x').hidden = false; }
    catch (e) { toast('Não consegui ler essa imagem. Tente outra (PNG ou JPG).', true); }
  });
  q('#vr-foto-x').addEventListener('click', function () { foto = ''; q('#vr-foto-ver').innerHTML = vrAvatar({ nome: q('#vr-nome').value }); this.hidden = true; });
  q('#vr-salvar').addEventListener('click', async function () {
    const botao = this;
    let disponibilidade = null;
    if (!q('#vr-geral').checked) {
      disponibilidade = {};
      let tem = false, erro = '';
      for (let dia = 1; dia <= 5; dia++) {
        const cx = q('#vr-disp [data-dia="' + dia + '"]'), fx = q('#vr-disp [data-faixas="' + dia + '"]'), v = function (k) { return fx.querySelector('[data-f="' + k + '"]').value; };
        disponibilidade[dia] = [];
        if (!cx.checked) continue;
        [[v('0a'), v('0b')], [v('1a'), v('1b')]].forEach(function (p) {
          if (!p[0] && !p[1]) return;
          if (!p[0] || !p[1] || p[0] >= p[1]) { erro = PQ_DIAS[dia] + ': confira o início e o fim do período.'; return; }
          disponibilidade[dia].push(p); tem = true;
        });
      }
      if (erro) return toast(erro, true);
      if (!tem) return toast('Marque pelo menos um dia com horário, ou use a agenda geral.', true);
    }
    const corpo = {
      id: r.id || undefined, collaborator_id: q('#vr-colab').value || null, nome: q('#vr-nome').value.trim(), whatsapp: q('#vr-zap').value, email: q('#vr-email').value.trim(), foto: foto, setor: q('#vr-setor').value,
      vagas: Array.prototype.map.call(f.querySelectorAll('[data-vaga]:checked'), function (x) { return x.dataset.vaga; }), todas: q('#vr-todas').checked,
      disponibilidade: disponibilidade, duracao_min: q('#vr-dur').value, prioridade: q('#vr-prio').value,
      avisos: { agenda: q('#vr-av-ag').value, hora: q('#vr-av-h').value, vazia: q('#vr-av-vazia').checked, nova: q('#vr-av-nova').checked }, ativo: q('#vr-ativo').checked
    };
    if (!corpo.nome) return toast('Escreva o nome do responsável.', true);
    if (!corpo.todas && !corpo.vagas.length && corpo.ativo && !confirm('Nenhuma vaga foi marcada.\n\nSem vaga, a IA não agenda entrevistas com esta pessoa. Salvar assim mesmo?')) return;
    botao.disabled = true;
    try { await api('pq_rec_salvar', { body: corpo }); pqFechaModal(); toast(novo ? 'Recrutador cadastrado' : 'Recrutador atualizado'); carregaVgRecrut(); }
    catch (e) { toast(e.message, true); botao.disabled = false; }
  });
}
// A foto vira um quadradinho de 128 px (cabe no banco e carrega na hora).
function vrFotoPequena(arq) {
  return new Promise(function (ok, falha) {
    const img = new Image(), url = URL.createObjectURL(arq);
    img.onload = function () {
      const lado = Math.min(img.naturalWidth, img.naturalHeight), cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      cv.getContext('2d').drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 128, 128);
      URL.revokeObjectURL(url);
      ok(cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = function () { URL.revokeObjectURL(url); falha(new Error('imagem')); };
    img.src = url;
  });
}

/* ---- Google Calendar de cada um ---- */
function vrGoogleFalta(d) {
  pqModal('<h3>Falta ligar o sistema ao Google</h3><p class="sub">É feito uma vez só, por quem cuida do sistema. Depois disso cada recrutador conecta a própria conta com um clique.</p>' +
    '<ol style="margin:0;padding-left:18px;font-size:14px;line-height:1.6"><li>No Google Cloud, crie uma credencial do tipo <strong>ID do cliente OAuth → Aplicativo da Web</strong> e ative a <strong>Google Calendar API</strong>.</li>' +
    '<li>Em "URIs de redirecionamento autorizados", cole este endereço:<span class="vr-cod" style="margin:6px 0">' + esc(d.google.retorno) + '</span></li>' +
    '<li>Na Vercel, crie as variáveis <strong>GOOGLE_CLIENT_ID</strong> e <strong>GOOGLE_CLIENT_SECRET</strong> com os dois códigos que o Google mostrar.</li>' +
    '<li>Faça o <strong>Redeploy</strong>. (Mudou variável = Redeploy.)</li></ol>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" id="vr-g-copia">Copiar o endereço</button><button class="btn btn-sm" data-fechar>Entendi</button></div>')
    .querySelector('#vr-g-copia').addEventListener('click', function () { vrCopia(d.google.retorno, 'Endereço copiado'); });
}
async function vrGoogleConecta(r) {
  const d = VR.d;
  if (!r || !d) return;
  if (!d.google.configurado) return vrGoogleFalta(d);
  let link;
  try { link = await api('pq_google_link', { body: { id: r.id } }); } catch (e) { return toast(e.message, true); }
  const f = pqModal('<h3>Conectar o Google Calendar de ' + esc(r.nome) + '</h3>' +
    '<p class="sub">Quem autoriza é a própria pessoa, entrando com a conta Google <strong>dela</strong>. O sistema só enxerga os horários ocupados e cria os eventos de entrevista — não lê o conteúdo dos outros compromissos.</p>' +
    '<div class="alert alert-info">Se é você, clique em "Abrir o Google". Se é outra pessoa, copie o link e envie para ela. O link vale ' + (link.vale_minutos || 30) + ' minutos.</div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm btn-ghost" id="vr-g-link">Copiar o link</button><button class="btn btn-sm" id="vr-g-abrir">Abrir o Google</button></div>');
  f.querySelector('#vr-g-link').addEventListener('click', function () { vrCopia(link.url, 'Link copiado. Envie para ' + r.nome + '.'); });
  f.querySelector('#vr-g-abrir').addEventListener('click', function () { window.open(link.url, '_blank', 'noopener'); pqFechaModal(); toast('Quando terminar no Google, volte para esta tela.'); });
  // ao voltar para a aba, a tela confere sozinha se a conta foi conectada
  if (!VR.focoLigado) {
    VR.focoLigado = true;
    window.addEventListener('focus', function () {
      if (pqVisivel('vgrecrut') && !document.getElementById('pq-fundo')) carregaVgRecrut();
      else if (pqVisivel('vgprequal') && PQ.aba === 'integra' && !document.getElementById('pq-fundo')) vrIntegracoes();
    });
  }
}
async function vrGoogleDesliga(r, depois) {
  if (!r || !confirm('Desconectar o Google Calendar de ' + r.nome + '?\n\nA IA deixa de olhar os compromissos do Google dele(a) e volta a considerar só a agenda interna. Os eventos já criados continuam no Google.')) return;
  try { await api('pq_google_desligar', { body: { id: r.id } }); toast('Google desconectado'); } catch (e) { toast(e.message, true); }
  if (depois) depois();
}
function vrAgendaAgora(r) {
  if (!r) return;
  const f = pqModal('<h3>Enviar a agenda para ' + esc(r.nome) + '</h3><p class="sub">Vai agora no WhatsApp ' + esc(vrFone(r.whatsapp)) + ', com um bloco por candidato. Não troca o envio automático do dia.</p>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm btn-ghost" data-q="hoje">Entrevistas de hoje</button><button class="btn btn-sm" data-q="amanha">Próximo dia útil</button></div>');
  f.querySelectorAll('[data-q]').forEach(function (b) {
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { const x = await api('pq_rec_agenda', { body: { id: r.id, quando: b.dataset.q } }); pqFechaModal(); toast('Agenda enviada (' + x.entrevistas + (x.entrevistas === 1 ? ' entrevista' : ' entrevistas') + ')'); }
      catch (e) { toast(e.message, true); b.disabled = false; }
    });
  });
}

/* ============================================================
   2. JORNADA DO CANDIDATO (aba de Pré-Qualificações)
   ============================================================ */
const VR_PASSO_DICA = {
  confirmacao: 'Sai assim que o horário é confirmado.',
  cultura: 'Abre a apresentação da empresa.',
  instagram: 'Só é enviada se o endereço do Instagram estiver cadastrado acima.',
  kit: 'Logo depois deste texto vai o PDF do Mídia Kit. Sem arquivo cadastrado, este passo é pulado.',
  orientacao: 'Fecha a sequência com a regra de pontualidade.'
};
async function vrJornada() {
  const corpo = document.getElementById('pq-corpo');
  if (!corpo) return;
  let d;
  try { d = await api('pq_jornada'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  const j = d.jornada, pode = d.pode_configurar, tr = pode ? '' : ' disabled';
  const lemb = function (k, titulo, dica) {
    const l = j.lembretes[k];
    return '<div class="vr-passo" data-lemb="' + k + '"><div class="linha"><label class="vr-marca" style="flex:1;min-width:200px"><input type="checkbox" data-ativo' + (l.ativo ? ' checked' : '') + tr + '><span><strong>' + titulo + '</strong></span></label>' +
      '<span class="small muted">enviar às</span><input type="time" data-hora value="' + esc(l.hora) + '"' + tr + ' aria-label="Horário do lembrete"></div>' +
      '<textarea data-texto maxlength="800"' + tr + ' aria-label="Texto do lembrete">' + esc(l.texto) + '</textarea><div class="vr-dica">' + dica + '</div></div>';
  };
  corpo.innerHTML = (pode ? '' : pqSoDono) +
    '<div class="card"><h2>Materiais da Start</h2><p class="sub">O que o candidato recebe para conhecer a empresa antes da entrevista.</p>' +
    '<div class="field"><label for="vr-insta">Instagram Sangue Roxo (endereço completo)</label><input type="url" id="vr-insta" maxlength="300" value="' + esc(j.instagram) + '" placeholder="https://www.instagram.com/…"' + tr + '></div>' +
    '<div class="field" style="margin-bottom:0"><label>Mídia Kit (PDF)</label><div id="vr-kit"></div></div></div>' +

    '<div class="card"><h2>Mensagens depois do agendamento</h2><p class="sub">Saem uma de cada vez, com um intervalo e o "digitando…" entre elas — nunca tudo junto. Se o candidato perguntar algo no meio, a IA para, responde e continua só o que faltava. ' +
    'Cada candidato recebe cada mensagem uma única vez.</p>' +
    Object.keys(j.passos_nome).map(function (k, i) {
      const p = j.passos[k];
      return '<div class="vr-passo" data-passo="' + k + '"><label class="vr-marca"><input type="checkbox" data-ativo' + (p.ativo ? ' checked' : '') + tr + '><span><strong>' + (i + 1) + '. ' + esc(j.passos_nome[k]) + '</strong></span></label>' +
        '<textarea data-texto maxlength="1500"' + tr + ' aria-label="Texto: ' + esc(j.passos_nome[k]) + '">' + esc(p.texto) + '</textarea><div class="vr-dica">' + VR_PASSO_DICA[k] + '</div></div>';
    }).join('') +
    '<p class="small muted" style="margin:12px 0 0">O sistema troca sozinho: <code>{{primeiro_nome}}</code> <code>{{nome_vaga}}</code> <code>{{data_entrevista}}</code> <code>{{horario_entrevista}}</code> <code>{{local_entrevista}}</code> <code>{{link_instagram_sangue_roxo}}</code>. ' +
    'Uma linha cuja informação estiver vazia é retirada da mensagem.</p></div>' +

    '<div class="card"><h2>Reagendamento</h2><p class="sub">Por padrão a IA <strong>não</strong> remarca uma entrevista já confirmada: ela explica a política, registra o pedido e encaminha ao recrutador, que decide na Agenda.</p>' +
    '<div class="field"><label for="vr-reag">O que a IA responde quando o candidato pede para trocar o horário</label><textarea id="vr-reag" rows="4" maxlength="800"' + tr + '>' + esc(j.reagendamento) + '</textarea></div>' +
    '<div class="pq-liga">' + pqLiga('vr-reag-auto', j.reagendar_automatico, tr, 'Permitir que a IA reagende sozinha', 'Ligado, a IA oferece novos horários ao candidato sem passar pelo recrutador. Recomendado manter desligado.') + '</div></div>' +

    '<div class="card"><h2>Lembretes ao candidato</h2><p class="sub">Só para entrevistas que continuam agendadas. Não repete, não envia depois do horário nem para entrevista cancelada.</p>' +
    lemb('vespera', 'No dia anterior', 'Se a entrevista foi marcada há menos de 3 horas, este lembrete é dispensado (a confirmação acabou de chegar).') +
    lemb('dia', 'No dia da entrevista', 'Use <code>{{horario}}</code> para o horário e <code>{{primeiro_nome}}</code> para o nome.') + '</div>' +

    '<div class="card"><h2>Responsáveis por setor</h2><p class="sub">Os setores que aparecem no cadastro de recrutadores e a regra quando uma vaga tem mais de um responsável.</p>' +
    '<div class="vr-duas"><div class="field"><label for="vr-setores">Setores (um por linha)</label><textarea id="vr-setores" rows="5"' + tr + '>' + esc(j.setores.join('\n')) + '</textarea></div>' +
    '<div class="field"><label for="vr-dist">Vaga com vários responsáveis</label><select id="vr-dist"' + tr + '><option value="prioridade"' + (j.distribuicao === 'prioridade' ? ' selected' : '') + '>Seguir a prioridade de cada um</option>' +
    '<option value="rodizio"' + (j.distribuicao === 'rodizio' ? ' selected' : '') + '>Distribuir (quem tem menos entrevistas primeiro)</option></select>' +
    '<div class="hint">Em qualquer caso, se o primeiro não tiver horário livre, a IA olha o próximo.</div></div></div></div>' +
    (pode ? '<div style="display:flex;justify-content:flex-end;margin:4px 0 40px"><button class="btn" id="vr-j-salvar">Salvar a jornada</button></div>' : '<div style="height:40px"></div>');
  vrKitDesenha(j.kit, pode);
  const salvar = document.getElementById('vr-j-salvar');
  if (salvar) salvar.addEventListener('click', async function () {
    const passos = {}, lembretes = {};
    corpo.querySelectorAll('[data-passo]').forEach(function (p) { passos[p.dataset.passo] = { ativo: p.querySelector('[data-ativo]').checked, texto: p.querySelector('[data-texto]').value }; });
    corpo.querySelectorAll('[data-lemb]').forEach(function (p) { lembretes[p.dataset.lemb] = { ativo: p.querySelector('[data-ativo]').checked, hora: p.querySelector('[data-hora]').value, texto: p.querySelector('[data-texto]').value }; });
    const vazio = Object.keys(passos).filter(function (k) { return passos[k].ativo && !passos[k].texto.trim(); })[0];
    if (vazio) return toast('A mensagem "' + j.passos_nome[vazio] + '" está ligada mas sem texto.', true);
    salvar.disabled = true;
    try {
      await api('pq_jornada_salvar', { body: { instagram: document.getElementById('vr-insta').value.trim(), passos: passos, lembretes: lembretes, reagendamento: document.getElementById('vr-reag').value,
        reagendar_automatico: document.getElementById('vr-reag-auto').checked, setores: document.getElementById('vr-setores').value.split('\n'), distribuicao: document.getElementById('vr-dist').value } });
      toast('Jornada do candidato salva'); VR.d = null;
    } catch (e) { toast(e.message, true); }
    salvar.disabled = false;
  });
}
function vrKitDesenha(kit, pode) {
  const el = document.getElementById('vr-kit');
  if (!el) return;
  const escolher = pode ? '<button type="button" class="btn btn-sm' + (kit ? ' btn-ghost' : '') + '" id="vr-kit-botao">' + (kit ? 'Substituir' : 'Enviar o PDF') + '</button><input type="file" class="vr-arq" id="vr-kit-arq" accept="application/pdf,.pdf" tabindex="-1" aria-hidden="true">' : '';
  el.innerHTML = kit
    ? '<div class="vr-kit"><div class="n"><b>' + esc(kit.nome) + '</b><small>' + vrTamanho(kit.tamanho) + ' · enviado em ' + esc(vrDataHora(kit.enviado_em)) + (kit.por ? ' por ' + esc(kit.por) : '') + '</small></div>' +
      '<a class="btn btn-sm btn-ghost" href="' + esc(kit.url) + '" target="_blank" rel="noopener">Visualizar</a><a class="btn btn-sm btn-ghost" href="' + esc(kit.url) + '?download=' + encodeURIComponent(kit.nome) + '" rel="noopener">Baixar</a>' +
      escolher + (pode ? '<button type="button" class="btn btn-sm btn-ghost" id="vr-kit-x">Remover</button>' : '') + '</div>'
    : '<div class="vr-kit"><div class="n"><b>Nenhum arquivo cadastrado</b><small>Envie o PDF institucional (até 50 MB). Enquanto não houver arquivo, o passo "Mídia Kit" é pulado.</small></div>' + escolher + '</div>';
  el.insertAdjacentHTML('beforeend', '<div class="vr-dica" id="vr-kit-st"></div>');
  const arq = document.getElementById('vr-kit-arq'), st = document.getElementById('vr-kit-st'), botaoArq = document.getElementById('vr-kit-botao');
  if (botaoArq) botaoArq.addEventListener('click', function () { arq.click(); });
  if (arq) arq.addEventListener('change', async function () {
    const a = this.files && this.files[0];
    if (!a) return;
    if (!/\.pdf$/i.test(a.name) && a.type !== 'application/pdf') return toast('O Mídia Kit precisa ser um arquivo PDF.', true);
    if (a.size > 50 * 1024 * 1024) return toast('O PDF pode ter até 50 MB.', true);
    st.textContent = 'Enviando ' + a.name + '…';
    try {
      let r;
      if (a.size <= 3 * 1024 * 1024) {
        const dados = await new Promise(function (ok, falha) { const l = new FileReader(); l.onload = function () { ok(String(l.result).replace(/^data:[^;]*;/, 'data:application/pdf;')); }; l.onerror = falha; l.readAsDataURL(a); });
        r = await api('pq_kit_enviar', { body: { nome: a.name, arquivo: dados } });
      } else {
        // arquivo grande: vai direto para o depósito de arquivos, sem passar pelo servidor do painel
        const lk = await api('pq_kit_link', { body: { nome: a.name, tamanho: a.size } });
        const env = await fetch(lk.enviar_para, { method: 'PUT', headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, body: a });
        if (!env.ok) throw new Error('O envio do arquivo falhou. Tente de novo.');
        r = await api('pq_kit_ok', { body: { caminho: lk.caminho, nome: a.name, tamanho: a.size } });
      }
      toast('Mídia Kit atualizado'); vrKitDesenha(r.kit, pode);
    } catch (e) { st.textContent = ''; toast(e.message, true); }
  });
  const x = document.getElementById('vr-kit-x');
  if (x) x.addEventListener('click', async function () {
    if (!confirm('Remover o Mídia Kit?\n\nOs próximos candidatos deixam de receber o PDF até você enviar outro.')) return;
    try { await api('pq_kit_remover', { body: {} }); toast('Mídia Kit removido'); vrKitDesenha(null, pode); } catch (e) { toast(e.message, true); }
  });
}

/* ============================================================
   3. INTEGRAÇÕES (aba de Pré-Qualificações) — Google Calendar
   ============================================================ */
async function vrIntegracoes() {
  const corpo = document.getElementById('pq-corpo');
  if (!corpo) return;
  let d;
  try { d = VR.d = await api('pq_rec_lista'); } catch (e) { corpo.innerHTML = '<div class="alert alert-erro">' + esc(e.message) + '</div>'; return; }
  const pode = d.pode_configurar, tr = pode ? '' : ' disabled', g = d.google, j = d.jornada, ativos = d.recrutadores.filter(function (r) { return r.ativo; });
  corpo.innerHTML = (pode ? '' : pqSoDono) +
    '<div class="card"><h2>Google Calendar</h2><p class="sub">Cada recrutador conecta a própria conta. Antes de oferecer um horário, a IA confere a agenda interna <strong>e</strong> o Google da pessoa — horário ocupado em qualquer um dos dois nunca é oferecido. ' +
    'Ao confirmar, a entrevista entra nos dois lugares; ao cancelar ou mudar, o Google acompanha.</p>' +
    '<div class="alert ' + (g.configurado ? 'alert-ok' : 'alert-aviso') + '">' + (g.configurado ? 'O sistema está ligado ao Google. Falta só cada recrutador conectar a própria conta.'
      : 'O sistema ainda não está ligado ao Google. Até lá tudo funciona pela agenda interna, sem olhar o Google de ninguém.') +
    (g.configurado ? '' : ' <button class="pq-mini" id="vr-i-como" style="margin-left:6px">Ver o passo a passo</button>') + '</div>' +
    (ativos.length ? ativos.map(function (r) {
      const c = r.google && r.google.conectado;
      return '<div class="vr-linha"><div style="display:flex;gap:10px;align-items:center;min-width:0">' + vrAvatar(r) + '<div style="min-width:0"><div class="vr-nome">' + esc(r.nome) + '</div><div class="small muted">' +
        (c ? esc(r.google.email || 'conta conectada') + (r.google.erro ? ' · última falha: ' + esc(r.google.erro) : '') : 'ainda não conectou') + '</div></div></div>' +
        '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' + vrGoogleSelo(r) +
        (pode ? (c ? '<button class="pq-mini" data-vr-desligar="' + r.id + '">Desconectar</button>' : '<button class="pq-mini" data-vr-google="' + r.id + '">Conectar Google Calendar</button>') : '') + '</div></div>';
    }).join('') : '<p class="sub" style="margin:14px 0 0">Cadastre os recrutadores em <strong>Vagas → Recrutadores</strong> para conectar a conta de cada um.</p>') + '</div>' +

    '<div class="card"><h2>O que vai para o Google e para o candidato</h2><p class="sub">O evento do recrutador leva o resumo interno (nota, pontos para analisar, link da ficha). Isso fica <strong>só</strong> na agenda dele.</p>' +
    '<div class="vr-duas"><div class="field"><label for="vr-i-lemb">Lembrete no Google do recrutador</label><select id="vr-i-lemb"' + tr + '>' +
    [0, 10, 15, 30, 60, 120].concat([0, 10, 15, 30, 60, 120].indexOf(j.google_lembrete_min) < 0 ? [j.google_lembrete_min] : []).map(function (m) { return '<option value="' + m + '"' + (m === j.google_lembrete_min ? ' selected' : '') + '>' + (m ? m + ' minutos antes' : 'Sem lembrete') + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="pq-liga" style="margin-top:12px">' + pqLiga('vr-i-convite', j.convite_email, tr, 'Enviar convite de calendário por e-mail ao candidato', 'Quando ele informou e-mail, recebe um convite com data, horário e local para salvar na agenda. Sem nota, sem avaliação e sem nenhum dado interno.') + '</div>' +
    (pode ? '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn btn-sm" id="vr-i-salvar">Salvar</button></div>' : '') + '</div>' +
    '<p class="small muted" style="margin:0 2px 40px">As chaves de acesso de cada conta ficam guardadas embaralhadas (cifradas) no banco e nunca aparecem na tela. Falhas de sincronização ficam registradas em Configurações → diário técnico.</p>';
  const como = document.getElementById('vr-i-como');
  if (como) como.addEventListener('click', function () { vrGoogleFalta(d); });
  corpo.querySelectorAll('[data-vr-google]').forEach(function (b) { b.addEventListener('click', function () { vrGoogleConecta(vrRec(b.dataset.vrGoogle)); }); });
  corpo.querySelectorAll('[data-vr-desligar]').forEach(function (b) { b.addEventListener('click', function () { vrGoogleDesliga(vrRec(b.dataset.vrDesligar), vrIntegracoes); }); });
  const salvar = document.getElementById('vr-i-salvar');
  if (salvar) salvar.addEventListener('click', async function () {
    salvar.disabled = true;
    try { await api('pq_jornada_salvar', { body: { google_lembrete_min: Number(document.getElementById('vr-i-lemb').value), convite_email: document.getElementById('vr-i-convite').checked } }); toast('Integração salva'); }
    catch (e) { toast(e.message, true); }
    salvar.disabled = false;
  });
}

/* ============================================================
   4. AGENDA DE ENTREVISTAS
   ============================================================ */
const VR_PERIODOS = [['proximas', 'Próximas'], ['hoje', 'Hoje'], ['amanha', 'Amanhã'], ['semana', 'Semana'], ['mes', 'Mês'], ['passadas', 'Anteriores'], ['todas', 'Todas']];
function vrMaisDia(ymd, n) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
async function carregaVgAgenda() {
  const el = document.getElementById('pq-agenda');
  if (!el) return;
  if (VR_PERIODOS.every(function (p) { return p[0] !== VR.f.periodo; }) && VR.f.periodo !== 'dia') VR.f.periodo = 'proximas';
  el.innerHTML = '<div class="pq-inds" id="vr-ag-inds"></div>' +
    '<div class="row row-wrap" style="justify-content:space-between;gap:10px"><div class="segmented" id="pq-ag-f">' +
    VR_PERIODOS.map(function (p) { return '<button data-f="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
    (pqPode().operar ? '<button class="btn btn-sm" id="pq-ag-novo">+ Agendar entrevista</button>' : '') + '</div>' +
    '<div class="vr-filtros" id="vr-ag-filtros"></div>' +
    '<div id="pq-ag-lista"><div class="loading-page">Carregando…</div></div>' +
    '<p class="small muted" style="margin:18px 2px 40px">Clique em uma entrevista para ver a ficha resumida do candidato. Os números de realizadas, faltas e cancelamentos são do mês atual.</p>';
  el.querySelectorAll('#pq-ag-f button').forEach(function (b) { b.addEventListener('click', function () { VR.f.periodo = b.dataset.f; VR.f.dia = ''; VR.doDia = null; const i = document.getElementById('vr-ag-dia'); if (i) i.value = ''; pqAgDesenha(); }); });
  const novo = document.getElementById('pq-ag-novo');
  if (novo) novo.addEventListener('click', function () { pqAgModal(null); });
  pqLigaRelogio();
  await pqAgCarrega(false);
}
async function pqAgCarrega(quieto) {
  const alvo = document.getElementById('pq-ag-lista');
  if (!alvo) return;
  try {
    VR.ag = PQ.agenda = await api('pq_agenda');
    if (VR.f.periodo === 'dia' && VR.f.dia) VR.doDia = await api('pq_agenda', { params: { de: VR.f.dia, ate: VR.f.dia } });
  } catch (e) { if (!quieto) alvo.innerHTML = '<div class="alert alert-erro" style="margin-top:16px">' + esc(e.message) + '</div>'; return; }
  vrAgFiltrosDesenha(); pqAgDesenha();
}
function vrAgTodos() { return (VR.ag.eventos || []).concat(VR.doDia ? VR.doDia.eventos.filter(function (e) { return !VR.ag.eventos.some(function (x) { return x.id === e.id; }); }) : []); }
// os filtros (recrutador, setor, vaga, situação e um dia específico)
function vrAgFiltrosDesenha() {
  const el = document.getElementById('vr-ag-filtros'), a = VR.ag, f = VR.f;
  if (!el || !a) return;
  const vagas = Array.from(new Set(vrAgTodos().map(function (e) { return e.vaga; }).filter(Boolean))).sort();
  const sel = function (id, rotulo, itens, atual) {
    return '<select id="' + id + '" aria-label="' + rotulo + '"><option value="">' + rotulo + '</option>' + itens.map(function (i) { return '<option value="' + esc(i[0]) + '"' + (i[0] === atual ? ' selected' : '') + '>' + esc(i[1]) + '</option>'; }).join('') + '</select>';
  };
  if (f.rec && !a.recrutadores.some(function (r) { return r.id === f.rec; })) f.rec = '';
  el.innerHTML = '<input type="date" id="vr-ag-dia" value="' + esc(f.dia) + '" aria-label="Ver um dia específico" title="Ver um dia específico">' +
    (a.recrutadores.length > 1 ? sel('vr-ag-rec', 'Todos os recrutadores', a.recrutadores.map(function (r) { return [r.id, r.nome + (r.ativo ? '' : ' (inativo)')]; }), f.rec) : '') +
    (a.setores.length > 1 ? sel('vr-ag-setor', 'Todos os setores', a.setores.map(function (s) { return [s, s]; }), f.setor) : '') +
    (vagas.length > 1 ? sel('vr-ag-vaga', 'Todas as vagas', vagas.map(function (v) { return [v, v]; }), f.vaga) : '') +
    sel('vr-ag-st', 'Todas as situações', Object.keys(PQ_ST).map(function (k) { return [k, PQ_ST[k][0]]; }), f.status) +
    (a.so_meu ? '<span class="tag pq-neutra">Mostrando só as suas entrevistas</span>' : (a.meu && a.recrutadores.length > 1 ? '<button class="pq-mini" id="vr-ag-meu">Só as minhas</button>' : '')) +
    '<button class="pq-mini" id="vr-ag-limpa" hidden>Limpar filtros</button>';
  const liga = function (id, chave) { const s = document.getElementById(id); if (s) s.addEventListener('change', function () { f[chave] = s.value; pqAgDesenha(); }); };
  liga('vr-ag-rec', 'rec'); liga('vr-ag-setor', 'setor'); liga('vr-ag-vaga', 'vaga'); liga('vr-ag-st', 'status');
  document.getElementById('vr-ag-dia').addEventListener('change', async function () {
    f.dia = this.value; VR.doDia = null;
    if (f.dia) { f.periodo = 'dia'; try { VR.doDia = await api('pq_agenda', { params: { de: f.dia, ate: f.dia } }); } catch (e) { toast(e.message, true); } }
    else f.periodo = 'proximas';
    pqAgDesenha();
  });
  const meu = document.getElementById('vr-ag-meu');
  if (meu) meu.addEventListener('click', function () { f.rec = a.meu; vrAgFiltrosDesenha(); pqAgDesenha(); });
  document.getElementById('vr-ag-limpa').addEventListener('click', function () { f.rec = f.setor = f.vaga = f.status = f.dia = ''; if (f.periodo === 'dia') f.periodo = 'proximas'; VR.doDia = null; vrAgFiltrosDesenha(); pqAgDesenha(); });
}
function vrAgFiltra() {
  const a = VR.ag, f = VR.f, agora = Date.now() - 3600000, hoje = a.hoje || pqYmd(new Date().toISOString());
  const diaSem = (new Date(hoje + 'T12:00:00Z').getUTCDay() + 6) % 7, seg = vrMaisDia(hoje, -diaSem), dom = vrMaisDia(seg, 6);
  let evs = (f.periodo === 'dia' && VR.doDia ? VR.doDia.eventos : a.eventos).slice();
  evs = evs.filter(function (e) {
    const dia = pqYmd(e.inicio), t = new Date(e.inicio).getTime();
    if (f.rec && e.recrutador_id !== f.rec) return false;
    if (f.setor && e.setor !== f.setor) return false;
    if (f.vaga && e.vaga !== f.vaga) return false;
    if (f.status && e.status !== f.status) return false;
    if (f.periodo === 'proximas') return t >= agora && (f.status ? true : e.status === 'agendada');
    if (f.periodo === 'passadas') return t < agora || e.status !== 'agendada';
    if (f.periodo === 'hoje') return dia === hoje;
    if (f.periodo === 'amanha') return dia === vrMaisDia(hoje, 1);
    if (f.periodo === 'semana') return dia >= seg && dia <= dom;
    if (f.periodo === 'mes') return dia.slice(0, 7) === hoje.slice(0, 7);
    if (f.periodo === 'dia') return dia === f.dia;
    return true;
  });
  if (f.periodo === 'passadas') evs.reverse();
  return evs;
}
function vrAgSelos(e) {
  const st = PQ_ST[e.status] || [e.status, 'pq-neutra'];
  return (e.pediu_reagendar ? '<span class="tag tag-ambar" title="O candidato pediu para trocar o horário. A decisão é sua.">Pediu reagendamento</span>' : '') +
    (e.compareceu && e.status === 'agendada' ? '<span class="tag tag-azul">Compareceu</span>' : '') +
    (e.google && !e.google.ok ? '<span class="tag tag-ambar" title="' + esc(e.google.erro || 'O evento não foi criado no Google Calendar.') + '">Fora do Google</span>' : '') +
    (e.nota !== null ? '<span class="tag pq-neutra" title="Nota da pré-qualificação">Nota ' + pqNota(e.nota) + '</span>' : '') + '<span class="tag ' + st[1] + '">' + st[0] + '</span>';
}
function pqAgDesenha() {
  const alvo = document.getElementById('pq-ag-lista');
  if (!alvo || !VR.ag) return;
  const f = VR.f, a = VR.ag, pode = pqPode().operar, i = a.indicadores || {};
  document.querySelectorAll('#pq-ag-f button').forEach(function (b) { b.classList.toggle('on', b.dataset.f === f.periodo); });
  const limpa = document.getElementById('vr-ag-limpa');
  if (limpa) limpa.hidden = !(f.rec || f.setor || f.vaga || f.status || f.dia);
  const inds = document.getElementById('vr-ag-inds');
  if (inds) {
    const t = function (n, l) { return '<div class="pq-ind"><b>' + (n === undefined ? '—' : n) + '</b><span>' + l + '</span></div>'; };
    inds.innerHTML = t(i.hoje, 'entrevistas hoje') + t(i.amanha, 'amanhã') + t(i.semana, 'nesta semana') + t(i.realizadas, 'realizadas no mês') + t(i.nao_compareceram, 'não compareceram') + t(i.canceladas, 'canceladas');
  }
  const evs = vrAgFiltra();
  if (!evs.length) {
    const filtrando = f.rec || f.setor || f.vaga || f.status;
    alvo.innerHTML = '<div class="card" style="margin-top:14px"><p class="sub" style="margin:0">' + (filtrando ? 'Nenhuma entrevista com estes filtros.' :
      (f.periodo === 'proximas' ? 'Nenhuma entrevista marcada. Quando um candidato passa na pré-qualificação, a IA agenda aqui sozinha.' : 'Nenhuma entrevista neste período.')) + '</p></div>';
    return;
  }
  let dia = '', h = '';
  evs.forEach(function (e) {
    const d = pqYmd(e.inicio);
    if (d !== dia) { dia = d; h += '<div class="pq-ag-dia">' + esc(pqDiaLongo(e.inicio)) + '</div>'; }
    const passou = new Date(e.inicio).getTime() < Date.now(), com = e.recrutador || e.responsavel;
    h += '<div class="pq-ev vr-clica" data-ficha="' + e.id + '"><div class="pq-ev-h">' + pqHora(e.inicio) + '<small>' + e.duracao + ' min</small></div><div style="min-width:0">' +
      '<button class="pq-ev-n" data-ficha-nome="' + e.id + '">' + esc(e.candidato) + '</button>' +
      '<div class="pq-ev-s">' + esc(e.vaga || 'sem vaga') + (com ? ' · com ' + esc(com) : '') + (e.setor ? ' · ' + esc(e.setor) : '') + (e.telefone ? ' · ' + esc(vrFone(e.telefone)) : '') + (e.origem === 'ia' ? ' · agendada pela IA' : '') + '</div>' +
      (e.observacoes ? '<div class="pq-ev-s">' + esc(e.observacoes) + '</div>' : '') + '</div><div class="pq-ev-b">' + vrAgSelos(e) +
      (pode && e.status === 'agendada' ? (passou ? '<button class="pq-mini" data-ev="' + e.id + '" data-st="realizada">Realizada</button><button class="pq-mini" data-ev="' + e.id + '" data-st="nao_compareceu">Não compareceu</button>' : '') +
        '<button class="pq-mini" data-ev="' + e.id + '" data-editar>Alterar</button>' : '') + '</div></div>';
  });
  alvo.innerHTML = h;
  alvo.querySelectorAll('[data-ficha]').forEach(function (l) {
    l.addEventListener('click', function (ev) { if (ev.target.closest('.pq-mini')) return; vrAgFicha(l.dataset.ficha); });
  });
  alvo.querySelectorAll('[data-st]').forEach(function (b) {
    b.addEventListener('click', function () { b.disabled = true; vrAgSalva({ id: b.dataset.ev, status: b.dataset.st }, 'Entrevista atualizada'); });
  });
  alvo.querySelectorAll('[data-editar]').forEach(function (b) { b.addEventListener('click', function () { pqAgModal(vrAgEvento(b.dataset.ev)); }); });
}
function vrAgEvento(id) { return vrAgTodos().filter(function (e) { return e.id === id; })[0] || null; }
async function vrAgSalva(corpo, aviso) {
  try { await api('pq_entrevista_salvar', { body: corpo }); toast(aviso || 'Agenda atualizada'); }
  catch (e) { toast(e.message, true); await pqAgCarrega(true); return false; }
  await pqAgCarrega(true); pqAtualiza(true);
  return true;
}
async function vrAbreCandidato(id, aba) {
  if (!(BOARD.stages || []).length) { try { BOARD = await api('board'); } catch (e) { return toast(e.message, true); } }
  await abreCandidato(id);
  if (aba && typeof desenhaGaveta === 'function' && atualCand && atualCand.candidate && atualCand.candidate.id === id) desenhaGaveta(aba);
}

/* ---- a ficha resumida: o que o recrutador precisa saber antes de entrar na sala ---- */
function vrAgFicha(id) {
  const e = vrAgEvento(id);
  if (!e) return;
  const NI = 'Não informado', r = e.resumo || {}, pode = pqPode().operar, st = PQ_ST[e.status] || [e.status, 'pq-neutra'], com = e.recrutador || e.responsavel;
  const v = function (x) { return x === undefined || x === null || x === '' ? NI : x; };
  const campo = function (rotulo, valor) { return '<div><small>' + rotulo + '</small><span>' + esc(v(valor)) + '</span></div>'; };
  const lista = function (titulo, itens) { return (itens || []).length ? '<div class="vr-sec">' + titulo + '</div><ul class="pq-lista">' + itens.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; };
  const agendada = e.status === 'agendada';
  const f = pqModal('<h3>' + esc(e.candidato) + '</h3><p class="sub">' + esc(e.vaga || 'sem vaga') + ' · ' + esc(e.rotulo) + ' · ' + e.duracao + ' min' + (com ? ' · com ' + esc(com) : '') + '</p>' +
    '<div class="vr-selos" style="margin:0 0 4px"><span class="tag ' + st[1] + '">' + st[0] + '</span>' + (e.origem === 'ia' ? '<span class="tag pq-neutra">Agendada pela IA</span>' : '') +
    (e.compareceu ? '<span class="tag tag-azul">Compareceu</span>' : '') + (e.pediu_reagendar ? '<span class="tag tag-ambar">Pediu reagendamento</span>' : '') +
    (e.google ? (e.google.ok ? '<span class="tag tag-verde">No Google Calendar</span>' : '<span class="tag tag-ambar" title="' + esc(e.google.erro) + '">Fora do Google</span>') : '') + '</div>' +
    (e.pediu_reagendar ? '<div class="alert alert-aviso" style="margin-top:12px">O candidato pediu para trocar o horário. A IA explicou a política e <strong>não remarcou</strong>. Você decide: ' +
      (pode ? '<span style="display:inline-flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="pq-mini" data-a="excecao">Abrir exceção e escolher novo horário</button><button class="pq-mini" data-a="manter">Manter o horário</button></span>' : 'peça a quem opera a agenda.') + '</div>' : '') +
    '<div class="vr-ficha">' + campo('Cidade', r.cidade) + campo('Empregado atualmente', r.empregado) + campo('Pretensão salarial', r.pretensao) + campo('Tempo de experiência', r.experiencia) +
    campo('Disponibilidade para início', r.disponibilidade) + campo('Pré-qualificação', e.nota === null || e.nota === undefined ? null : pqNota(e.nota) + ' / 10') + '</div>' +
    (lista('Principais experiências', r.experiencias) || '<div class="vr-sec">Principais experiências</div><p class="small muted" style="margin:0">' + NI + '</p>') +
    lista('Pontos para analisar na entrevista', r.pontos) +
    (e.observacoes ? '<div class="vr-sec">Observações</div><p style="margin:0;font-size:13.5px;line-height:1.5;white-space:pre-wrap">' + esc(e.observacoes) + '</p>' : '') +
    '<div class="vr-sec">Contato</div><p style="margin:0;font-size:13.5px">' + esc(e.telefone ? vrFone(e.telefone) : NI) + (e.email ? ' · ' + esc(e.email) : '') + '</p>' +
    (e.session_id || e.resumo ? '' : '<p class="small muted" style="margin:10px 0 0">Este candidato foi agendado pela mão, sem a conversa com a IA — por isso o resumo está vazio.</p>') +
    (pode ? '<div class="vr-sec">Ações rápidas</div><div class="pq-acoes" style="margin-top:6px">' +
      (agendada ? '<button class="btn btn-sm' + (e.compareceu ? ' btn-ghost' : '') + '" data-a="compareceu">' + (e.compareceu ? 'Desfazer presença' : 'Compareceu') + '</button>' +
        '<button class="btn btn-sm btn-ghost" data-a="realizada">Entrevista realizada</button><button class="btn btn-sm btn-ghost" data-a="faltou">Não compareceu</button>' +
        '<button class="btn btn-sm btn-ghost" data-a="alterar">Alterar</button><button class="btn btn-sm btn-danger" data-a="cancelar">Cancelar</button>'
        : '<button class="btn btn-sm btn-ghost" data-a="reabrir">Voltar para "Agendada"</button>') + '</div>' : '') +
    '<div class="pe" style="justify-content:flex-start"><button class="btn btn-sm btn-ghost" data-a="completa">Abrir ficha completa</button>' +
    (e.tem_curriculo ? '<button class="btn btn-sm btn-ghost" data-a="curriculo">Abrir currículo</button>' : '') +
    (e.session_id ? '<button class="btn btn-sm btn-ghost" data-a="prequal">Visualizar pré-qualificação</button>' : '') +
    '<button class="btn btn-sm btn-ghost" data-fechar style="margin-left:auto">Fechar</button></div>');
  f.firstChild.classList.add('larga');
  const acoes = {
    compareceu: function () { return vrAgSalva({ id: e.id, compareceu: !e.compareceu }, e.compareceu ? 'Presença desfeita' : 'Presença registrada'); },
    realizada: function () { return vrAgSalva({ id: e.id, status: 'realizada' }, 'Entrevista realizada'); },
    faltou: function () { return confirm('Registrar que ' + e.candidato + ' não compareceu?') ? vrAgSalva({ id: e.id, status: 'nao_compareceu' }, 'Falta registrada') : null; },
    cancelar: function () { return confirm('Cancelar esta entrevista?\n\nO horário volta a ficar livre e o evento sai do Google Calendar. Avise o candidato.') ? vrAgSalva({ id: e.id, status: 'cancelada' }, 'Entrevista cancelada') : null; },
    reabrir: function () { return vrAgSalva({ id: e.id, status: 'agendada' }, 'Entrevista reaberta'); },
    manter: function () { return vrAgSalva({ id: e.id, resolver_reagendamento: true }, 'Pedido encerrado: horário mantido'); }
  };
  f.querySelectorAll('[data-a]').forEach(function (b) {
    b.addEventListener('click', async function () {
      const a = b.dataset.a;
      if (a === 'completa') { pqFechaModal(); return vrAbreCandidato(e.candidate_id); }
      if (a === 'prequal') { pqFechaModal(); return vrAbreCandidato(e.candidate_id, 'pq'); }
      if (a === 'alterar') return pqAgModal(e);
      if (a === 'excecao') return pqAgModal(e, true);
      if (a === 'curriculo') {
        b.disabled = true;
        try { const x = await api('curriculo_link', { params: { id: e.candidate_id } }); window.open(x.url || x.link, '_blank', 'noopener'); } catch (err) { toast(err.message, true); }
        b.disabled = false; return;
      }
      b.disabled = true;
      const feito = await acoes[a]();
      if (feito) pqFechaModal(); else b.disabled = false;
    });
  });
}

/* ---- agendar ou alterar pela mão ---- */
async function pqAgModal(ev, excecao) {
  const a = VR.ag || {}, recs = (a.recrutadores || []).filter(function (r) { return r.ativo || (ev && r.id === ev.recrutador_id); });
  let candidatos = '';
  if (!ev) {
    // a lista é buscada na hora: quem se inscreveu depois que a tela abriu também aparece
    try { BOARD = await api('board'); } catch (e) { if (!(BOARD.candidates || []).length) return toast(e.message, true); }
    candidatos = '<div class="field"><label for="pq-ev-cand">Candidato</label><select id="pq-ev-cand"><option value="">Escolha…</option>' +
      BOARD.candidates.slice().sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); }).map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + (c.role_applied ? ' — ' + esc(c.role_applied) : '') + '</option>';
      }).join('') + '</select></div>';
  }
  const recAtual = ev ? (ev.recrutador_id || '') : (a.so_meu ? a.meu : '');
  const f = pqModal('<h3>' + (excecao ? 'Exceção: novo horário' : (ev ? 'Alterar entrevista' : 'Agendar entrevista')) + '</h3><p class="sub">' + (ev ? esc(ev.candidato) + ' · ' + esc(ev.rotulo) : 'Só aparecem horários realmente livres.') + '</p>' + candidatos +
    (recs.length ? '<div class="field"><label for="pq-ev-rec">Quem entrevista</label><select id="pq-ev-rec"' + (a.so_meu ? ' disabled' : '') + '>' + (ev || a.so_meu ? '' : '<option value="">Responsável pela vaga (automático)</option>') +
      (ev && !ev.recrutador_id ? '<option value="">Sem recrutador definido</option>' : '') +
      recs.map(function (r) { return '<option value="' + r.id + '"' + (r.id === recAtual ? ' selected' : '') + '>' + esc(r.nome) + (r.setor ? ' — ' + esc(r.setor) : '') + '</option>'; }).join('') + '</select></div>' : '') +
    '<div class="field"><label for="pq-ev-h">' + (ev ? 'Novo horário' : 'Horário') + '</label><select id="pq-ev-h"><option value="">Carregando horários…</option></select><div class="hint" id="pq-ev-h-dica"></div></div>' +
    '<div class="field"><label for="pq-ev-obs">Observações</label><textarea id="pq-ev-obs" rows="2" maxlength="1500">' + esc(ev ? ev.observacoes : '') + '</textarea></div>' +
    (ev ? '<div class="alert alert-info">Ao mudar o horário por aqui, avise o candidato: o sistema não manda mensagem automática nesta alteração. O Google Calendar do recrutador é atualizado sozinho.</div>' : '') +
    '<div class="pe">' + (ev && !excecao ? '<button class="btn btn-sm btn-danger" id="pq-ev-cancelar" style="margin-right:auto">Cancelar entrevista</button>' : '') +
    '<button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="pq-ev-ok">Salvar</button></div>');
  const selH = f.querySelector('#pq-ev-h'), selR = f.querySelector('#pq-ev-rec'), dica = f.querySelector('#pq-ev-h-dica');
  // os horários livres são os da pessoa escolhida (agenda interna + Google dela)
  const horarios = async function () {
    const rid = selR ? selR.value : '';
    let livres = a.livres || [], falha = '';
    if (rid) {
      selH.innerHTML = '<option value="">Carregando horários…</option>';
      try { const x = await api('pq_agenda', { params: { livres_de: rid } }); livres = x.livres || []; falha = x.falha || ''; } catch (e) { livres = []; falha = e.message; }
    }
    if (!document.body.contains(selH)) return;
    selH.innerHTML = pqHorariosHtml(livres, ev && ev.inicio);
    dica.textContent = falha || (livres.length ? '' : 'Sem horário livre. Confira os dias e horários ' + (rid ? 'deste recrutador.' : 'em Pré-Qualificações → Configurações.'));
  };
  if (selR) selR.addEventListener('change', horarios);
  await horarios();
  const salva = async function (corpo, botao) {
    botao.disabled = true;
    try { await api('pq_entrevista_salvar', { body: corpo }); pqFechaModal(); toast('Agenda atualizada'); await pqAgCarrega(true); pqAtualiza(true); }
    catch (e) { toast(e.message, true); botao.disabled = false; }
  };
  f.querySelector('#pq-ev-ok').addEventListener('click', function () {
    const h = selH.value, obs = f.querySelector('#pq-ev-obs').value, rid = selR ? selR.value : undefined;
    if (ev) {
      if (excecao && !h) return toast('Escolha o novo horário.', true);
      const corpo = Object.assign({ id: ev.id, observacoes: obs }, h ? { inicio: h } : {});
      if (selR && !a.so_meu && rid !== (ev.recrutador_id || '')) corpo.recrutador_id = rid;
      if (excecao || (ev.pediu_reagendar && h)) corpo.resolver_reagendamento = true;
      return salva(corpo, this);
    }
    const cand = f.querySelector('#pq-ev-cand').value;
    if (!cand) return toast('Escolha o candidato.', true);
    if (!h) return toast('Escolha o horário.', true);
    salva(Object.assign({ candidate_id: cand, inicio: h, observacoes: obs }, rid ? { recrutador_id: rid } : {}), this);
  });
  const canc = f.querySelector('#pq-ev-cancelar');
  if (canc) canc.addEventListener('click', function () {
    if (confirm('Cancelar esta entrevista?\n\nO horário volta a ficar livre. Avise o candidato.')) salva({ id: ev.id, status: 'cancelada' }, this);
  });
}

/* ---- o resumo objetivo, dentro da ficha do candidato (aba Pré-qualificação) ---- */
function vrResumoHtml(s) {
  const r = s && s.resumo;
  if (!r) return '';
  const NI = 'Não informado', v = function (x) { return x === undefined || x === null || x === '' ? NI : x; };
  const campo = function (rotulo, valor) { return '<div><small>' + rotulo + '</small><span>' + esc(v(valor)) + '</span></div>'; };
  return '<div class="card"><h2>Resumo para o recrutador</h2><p class="sub">Só o que o candidato informou. O que ele não disse aparece como "Não informado".</p><div class="vr-ficha" style="margin-bottom:0">' +
    campo('Vaga', r.vaga) + campo('Cidade', r.cidade) + campo('Empregado atualmente', r.empregado) + campo('Pretensão salarial', r.pretensao) + campo('Tempo de experiência', r.experiencia) + campo('Disponibilidade para início', r.disponibilidade) + '</div>' +
    ((r.experiencias || []).length ? '<div class="vr-sec">Principais experiências</div><ul class="pq-lista">' + r.experiencias.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
}
