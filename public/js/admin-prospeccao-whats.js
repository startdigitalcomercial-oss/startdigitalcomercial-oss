/* ============================================================
   PROSPECÇÃO — DISPAROS → MEUS WHATSAPPS
   ------------------------------------------------------------
   Os números de WhatsApp da prospecção: criar a conexão, ligar
   pelo QR code (como no WhatsApp Web), ver se está conectado,
   testar, desconectar e remover.
   O estado mostrado vem sempre do servidor do WhatsApp; o número
   de telefone ninguém digita, ele é lido depois do QR code.
   Este arquivo é carregado só quando a aba é aberta (veja prdWhats
   em admin-prospeccao-listas.js) e usa o que está em
   admin-prospeccao.js (PR, prModal, prFone, prOpcoes…).
   ============================================================ */
const PRW = { dados: null, selo: '', seq: 0, vigia: null };
const PRW_COR = { conectado: 'tag-verde', aguardando: 'tag-ambar', desconectado: 'tag-vermelho', ausente: 'tag-vermelho' };

(function prwEstilo() {
  if (document.getElementById('prw-estilo')) return;
  const e = document.createElement('style'); e.id = 'prw-estilo';
  e.textContent =
    '.prw-tab .pr-cab,.prw-tab .pr-lin{grid-template-columns:minmax(150px,1.3fr) 150px 190px minmax(110px,1fr) 330px}.prw-tab .pr-lin{cursor:default}' +
    '.prw-acoes{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}' +
    '.prw-qr{display:grid;place-items:center;gap:12px;padding:6px 0 2px;text-align:center}.prw-qr img{width:248px;height:248px;max-width:100%;image-rendering:pixelated;background:#fff;border-radius:14px;padding:10px}' +
    '.prw-qr .cod{font-size:20px;font-weight:650;letter-spacing:.12em;font-variant-numeric:tabular-nums}.prw-passos{margin:0;padding-left:18px;font-size:13.5px;color:var(--label-2);line-height:1.55;text-align:left}' +
    '.prw-ok{display:grid;place-items:center;gap:8px;padding:22px 0;text-align:center}.prw-ok b{font-size:17px}.prw-ok .bola{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;background:var(--fill-1);color:var(--green-soft,inherit);font-size:26px}' +
    '@media (max-width:860px){.prw-tab .pr-cab{display:none}.prw-tab .pr-lin{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.prw-tab .pr-lin>div:first-child,.prw-tab .pr-lin>div:last-child{grid-column:1/-1}.prw-acoes{justify-content:flex-start}}';
  document.head.appendChild(e);
})();

/* ---------------- a lista ---------------- */
async function prwAbre() { PRW.selo = ''; return prwCarrega(true); }
// chamado pelo relógio da Prospecção (a cada 15 s): só redesenha se algo mudou
function prwAtualiza() { return prwCarrega(false); }
async function prwCarrega(forca) {
  const corpo = document.getElementById('prd-corpo');
  if (!corpo || PRD.aba !== 'whats') return;
  const pedido = ++PRW.seq;
  let d;
  try { d = await apiCm('pr_wa_lista'); } catch (e) { if (forca) corpo.innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>'; return; }
  if (pedido !== PRW.seq || PRD.aba !== 'whats') return;
  const selo = JSON.stringify(d);
  if (!forca && selo === PRW.selo) return;
  PRW.selo = selo; PRW.dados = d;
  const s = d.servidor, r = d.resumo;
  const cel = function (rot, html) { return '<div><span class="pr-rot">' + rot + '</span>' + html + '</div>'; };
  const aviso = !s.configurado
    ? '<div class="alert alert-aviso" style="margin:14px 0">O servidor do WhatsApp ainda não está configurado. Configure em <strong>RH → Ajustes → WhatsApp</strong> (endereço e chave do servidor) e volte aqui.</div>'
    : (!s.ok ? '<div class="alert alert-aviso" style="margin:14px 0">Não consegui falar com o servidor do WhatsApp agora (' + esc(s.erro) + '). Abaixo está o <strong>último estado conhecido</strong> de cada número — pode não ser o de agora.</div>' : '');
  corpo.innerHTML = '<div class="pr-topo"><p class="sub" style="margin:0;max-width:660px">Os números de WhatsApp usados na prospecção. Cada um é ligado pelo QR code, igual ao WhatsApp Web. ' +
    'Os números do RH, da IA de recrutamento e dos avisos ficam em Ajustes e não aparecem aqui.</p><span class="pr-vago"></span>' +
    (s.configurado ? '<button class="btn btn-sm btn-ghost" id="prw-varios">Criar vários</button><button class="btn btn-sm" id="prw-novo">+ Adicionar WhatsApp</button>' : '') + '</div>' + aviso +
    '<div class="prd-nums"><div><b>' + r.total + '</b><span>' + (r.total === 1 ? 'número cadastrado' : 'números cadastrados') + '</span></div><div class="bom"><b>' + r.conectados + '</b><span>conectados</span></div>' +
    '<div><b>' + r.aguardando + '</b><span>aguardando o QR code</span></div><div><b>' + r.parados + '</b><span>desconectados</span></div>' +
    '<div><b>' + (s.total === null ? '—' : s.total) + '</b><span>conexões no servidor (todas as áreas)</span></div></div>' +
    '<div class="pr-tab prw-tab"><div class="pr-cab"><div>Número</div><div>Telefone</div><div>Situação</div><div>Responsável</div><div></div></div>' +
    (d.numeros.length ? d.numeros.map(function (n) {
      return '<div class="pr-lin" data-wa="' + n.id + '"><div><div class="n">' + esc(n.apelido) + '</div><div class="s">' + esc(n.tipo_nome) + '</div></div>' +
        cel('Telefone', n.numero ? '<span class="pr-num">' + esc(prFone(n.numero)) + '</span>' : '<span class="pr-fraco">—</span>') +
        cel('Situação', '<span class="tag ' + (PRW_COR[n.estado] || 'pr-neutra') + '">' + esc(n.estado_nome) + '</span>' +
          (n.repetido_em ? '<div class="s" style="color:var(--red,#e5484d)">Mesmo telefone ligado em: ' + esc(n.repetido_em.join(', ')) + '. Um derruba o outro.</div>' : '')) +
        cel('Responsável', esc(prNomeDe(d.pessoas, n.responsavel_id)) || '<span class="pr-fraco">—</span>') +
        '<div class="prw-acoes">' + (n.estado === 'conectado'
          ? '<button class="pr-mini" data-ac="testar">Testar</button><button class="pr-mini" data-ac="desconectar">Desconectar</button>'
          : '<button class="pr-mini" data-ac="qr"' + (s.configurado ? '' : ' disabled') + '>Conectar (QR code)</button>') +
        '<button class="pr-mini" data-ac="editar">Editar</button><button class="pr-mini perigo" data-ac="remover">Remover</button></div></div>';
    }).join('') : '<div class="pr-vazio">Nenhum número ainda.' + (s.configurado ? ' Clique em "+ Adicionar WhatsApp" para ligar o primeiro.' : '') + '</div>') + '</div>' +
    '<p class="small muted" style="margin:12px 2px 40px"><strong>API Oficial (Meta):</strong> ainda não configurada. Os números oficiais entram numa etapa própria, com a conta da Meta e os modelos de mensagem aprovados.</p>';
  const novo = document.getElementById('prw-novo'); if (novo) novo.addEventListener('click', prwNovo);
  const varios = document.getElementById('prw-varios'); if (varios) varios.addEventListener('click', prwVarios);
  corpo.querySelectorAll('[data-wa] [data-ac]').forEach(function (b) {
    b.addEventListener('click', function () {
      const n = d.numeros.filter(function (x) { return x.id === b.closest('[data-wa]').dataset.wa; })[0];
      if (!n) return;
      if (b.dataset.ac === 'qr') return prwQr(n, b);
      if (b.dataset.ac === 'editar') return prwEditar(n);
      if (b.dataset.ac === 'testar') return prwTestar(n);
      if (b.dataset.ac === 'desconectar') return prwDesconectar(n, b);
      return prwRemover(n, b);
    });
  });
}

/* ---------------- adicionar ---------------- */
function prwPessoas(valor) { return prOpcoes(((PRW.dados && PRW.dados.pessoas) || []).map(function (p) { return [p.id, p.nome]; }), valor, 'Sem responsável'); }
function prwProximoNome(base) {
  const usados = ((PRW.dados && PRW.dados.numeros) || []).map(function (n) { return n.apelido.toLowerCase(); });
  for (let i = 1; i < 999; i++) { const nome = base + ' ' + String(i).padStart(2, '0'); if (usados.indexOf(nome.toLowerCase()) < 0) return { nome: nome, i: i }; }
  return { nome: base, i: 1 };
}
function prwNovo() {
  const m = prModal('<h3>Adicionar WhatsApp</h3><p class="sub">Como este número vai se ligar ao sistema?</p><div class="prd-fontes">' +
    '<button class="prd-fonte" data-t="conexao"><b>Conexão por QR code</b><span>Você lê o QR code com o celular do número, igual ao WhatsApp Web. Fica pronto na hora.</span></button>' +
    '<button class="prd-fonte" disabled><b>API Oficial (Meta)</b><span>Número aprovado pela Meta, com modelos de mensagem. Depende da conta da Meta e entra numa etapa própria.</span><span class="tag tag-ambar">Ainda não configurado</span></button></div>' +
    '<div id="prw-form" hidden><div class="pr-duas" style="margin-top:16px"><div class="field"><label for="prw-apelido">Nome deste número</label><input type="text" id="prw-apelido" maxlength="60" value="' + esc(prwProximoNome('Prospecção').nome) + '">' +
    '<div class="hint">Só para o time reconhecer. O telefone aparece sozinho depois do QR code.</div></div><div class="field"><label for="prw-resp">Responsável (opcional)</label><select id="prw-resp">' + prwPessoas('') + '</select></div></div></div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prw-ok" hidden>Criar e mostrar o QR code</button></div>', true);
  m.querySelector('[data-t="conexao"]').addEventListener('click', function () {
    this.style.borderColor = 'var(--accent)'; m.querySelector('#prw-form').hidden = false; m.querySelector('#prw-ok').hidden = false; m.querySelector('#prw-apelido').focus();
  });
  m.querySelector('#prw-ok').addEventListener('click', async function () {
    const apelido = m.querySelector('#prw-apelido').value.trim();
    if (!apelido) return toast('Dê um nome para este número.', true);
    this.disabled = true; this.textContent = 'Criando…';
    try {
      const r = await apiCm('pr_wa_criar', { body: { apelido: apelido, responsavel_id: m.querySelector('#prw-resp').value || null } });
      prwMostraQr(r.numero, r.qr, r.codigo);
      prwCarrega(true);
    } catch (e) { toast(e.message, true); this.disabled = false; this.textContent = 'Criar e mostrar o QR code'; }
  });
}
// Cria várias conexões de uma vez (uma por pedido, para o servidor não engasgar). O QR code de cada uma é lido depois.
function prwVarios() {
  const m = prModal('<h3>Criar vários números</h3><p class="sub">Cria as conexões de uma vez, já com nome em sequência. Depois é só clicar em "Conectar (QR code)" em cada uma e ler com o celular certo.</p>' +
    '<div class="pr-duas"><div class="field"><label for="prw-v-base">Nome base</label><input type="text" id="prw-v-base" maxlength="40" value="Prospecção"><div class="hint">Vira "Prospecção 01", "Prospecção 02"…</div></div>' +
    '<div class="field"><label for="prw-v-qtd">Quantos</label><input type="number" id="prw-v-qtd" min="1" max="40" value="5"><div class="hint">Até 40 por vez.</div></div></div>' +
    '<div id="prw-v-and"></div><div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prw-v-ok">Criar</button></div>');
  m.querySelector('#prw-v-ok').addEventListener('click', async function () {
    const base = m.querySelector('#prw-v-base').value.trim(), qtd = Math.round(Number(m.querySelector('#prw-v-qtd').value));
    if (!base) return toast('Escreva o nome base.', true);
    if (!(qtd >= 1 && qtd <= 40)) return toast('Escolha de 1 a 40.', true);
    const botao = this, and = m.querySelector('#prw-v-and'), fundo = document.getElementById('pr-mfundo');
    botao.disabled = true; if (fundo) fundo.dataset.trava = '1';
    let feitos = 0, erro = '';
    and.innerHTML = '<div class="prd-prog"><i style="width:0%"></i></div><p class="small muted" id="prw-v-txt">Criando… não feche esta janela.</p>';
    for (let k = 0; k < qtd; k++) {
      const nome = prwProximoNome(base).nome;
      try {
        const r = await apiCm('pr_wa_criar', { body: { apelido: nome, sem_qr: true } });
        PRW.dados.numeros.push(r.numero); feitos++;
      } catch (e) { erro = e.message; break; }
      and.querySelector('.prd-prog i').style.width = Math.round((k + 1) / qtd * 100) + '%';
      and.querySelector('#prw-v-txt').textContent = 'Criando… ' + (k + 1) + ' de ' + qtd + '. Não feche esta janela.';
    }
    if (fundo) delete fundo.dataset.trava;
    prwCarrega(true);
    if (erro) { and.innerHTML = '<div class="alert alert-erro">' + (feitos ? feitos + (feitos === 1 ? ' número foi criado' : ' números foram criados') + ' e depois o servidor parou: ' : '') + esc(erro) + '</div>'; botao.disabled = false; return; }
    prFechaModal(); toast(feitos + (feitos === 1 ? ' número criado' : ' números criados') + '. Agora conecte cada um pelo QR code.');
  });
}

/* ---------------- QR code ---------------- */
async function prwQr(n, botao) {
  botao.disabled = true;
  try {
    const r = await apiCm('pr_wa_qr', { body: { id: n.id } });
    if (r.ja_conectado) { toast('Este número já está conectado'); prwCarrega(true); }
    else prwMostraQr(n, r.qr, r.codigo);
  } catch (e) { toast(e.message, true); }
  botao.disabled = false;
}
function prwParaVigia() { if (PRW.vigia) { clearInterval(PRW.vigia); PRW.vigia = null; } }
function prwMostraQr(n, qr, codigo) {
  prwParaVigia();
  if (!qr) { prFechaModal(); return toast('Conexão criada. Clique em "Conectar (QR code)" para ler o código.'); }
  const m = prModal('<h3>Conectar ' + esc(n.apelido) + '</h3><div id="prw-q"><div class="prw-qr"><img id="prw-q-img" alt="QR code para conectar o WhatsApp" src="' + esc(qr) + '">' +
    (codigo ? '<div><div class="small muted">ou digite este código no celular</div><div class="cod">' + esc(codigo) + '</div></div>' : '') + '</div>' +
    '<ol class="prw-passos"><li>No celular <strong>deste número</strong>, abra o WhatsApp.</li><li>Toque em <strong>Mais opções</strong> (ou Configurações) → <strong>Dispositivos conectados</strong> → <strong>Conectar dispositivo</strong>.</li>' +
    '<li>Aponte a câmera para o QR code acima.</li></ol><p class="small muted" id="prw-q-st" style="margin:10px 0 0">Esperando a leitura… O código se renova sozinho.</p></div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button></div>');
  let voltas = 0, ocupado = false;
  PRW.vigia = setInterval(async function () {
    if (!document.body.contains(m)) { prwParaVigia(); prwCarrega(true); return; }           // fechou a janela
    if (ocupado) return;
    ocupado = true; voltas++;
    try {
      const s = await apiCm('pr_wa_estado', { params: { id: n.id } });
      if (!document.body.contains(m)) return;
      if (s.numero.estado === 'conectado') {
        prwParaVigia();
        m.querySelector('#prw-q').innerHTML = '<div class="prw-ok"><div class="bola">✓</div><b>' + esc(n.apelido) + ' está conectado</b>' +
          (s.numero.numero ? '<span class="pr-num">' + esc(prFone(s.numero.numero)) + '</span>' : '') +
          (s.numero.repetido_em ? '<div class="alert alert-aviso" style="margin-top:8px;text-align:left">Este mesmo telefone já está ligado em: <strong>' + esc(s.numero.repetido_em.join(', ')) + '</strong>. Um derruba o outro — deixe em um só.</div>' : '') + '</div>';
        prwCarrega(true);
      } else if (voltas % 10 === 0) {
        // o QR code vale por pouco tempo: pede outro a cada meio minuto
        const r = await apiCm('pr_wa_qr', { body: { id: n.id } });
        if (r.qr && document.body.contains(m) && m.querySelector('#prw-q-img')) m.querySelector('#prw-q-img').src = r.qr;
      }
    } catch (e) { const st = m.querySelector('#prw-q-st'); if (st) st.textContent = 'Sem resposta do servidor agora. Tentando de novo…'; }
    ocupado = false;
  }, 3000);
}

/* ---------------- editar, testar, desconectar, remover ---------------- */
function prwEditar(n) {
  const m = prModal('<h3>Editar número</h3><div class="field"><label for="prw-e-apelido">Nome</label><input type="text" id="prw-e-apelido" maxlength="60" value="' + esc(n.apelido) + '"></div>' +
    '<div class="field"><label for="prw-e-resp">Responsável</label><select id="prw-e-resp">' + prwPessoas(n.responsavel_id) + '</select></div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prw-e-ok">Salvar</button></div>');
  m.querySelector('#prw-e-ok').addEventListener('click', async function () {
    this.disabled = true;
    try { await apiCm('pr_wa_salvar', { body: { id: n.id, apelido: m.querySelector('#prw-e-apelido').value, responsavel_id: m.querySelector('#prw-e-resp').value || null } }); prFechaModal(); toast('Número atualizado'); prwCarrega(true); }
    catch (e) { toast(e.message, true); this.disabled = false; }
  });
}
function prwTestar(n) {
  const m = prModal('<h3>Testar ' + esc(n.apelido) + '</h3><p class="sub">O sistema manda uma mensagem curta de teste por este número. Use o seu próprio celular para receber.</p>' +
    '<div class="field"><label for="prw-t-tel">Telefone que vai receber (com DDD)</label><input type="tel" id="prw-t-tel" maxlength="22" placeholder="(13) 90000-0000"></div>' +
    '<div class="pe"><button class="btn btn-sm btn-ghost" data-fechar>Fechar</button><button class="btn btn-sm" id="prw-t-ok">Enviar teste</button></div>');
  m.querySelector('#prw-t-ok').addEventListener('click', async function () {
    this.disabled = true; this.textContent = 'Enviando…';
    try { await apiCm('pr_wa_testar', { body: { id: n.id, telefone: m.querySelector('#prw-t-tel').value } }); prFechaModal(); toast('Teste enviado. Confira no celular.'); }
    catch (e) { toast(e.message, true); this.disabled = false; this.textContent = 'Enviar teste'; }
  });
}
async function prwDesconectar(n, botao) {
  if (!confirm('Desconectar "' + n.apelido + '"?\n\nO número sai do sistema até alguém ler o QR code de novo. O cadastro dele continua aqui.')) return;
  botao.disabled = true;
  try { await apiCm('pr_wa_desconectar', { body: { id: n.id } }); toast('Número desconectado'); } catch (e) { toast(e.message, true); }
  prwCarrega(true);
}
async function prwRemover(n, botao) {
  if (!confirm('Remover "' + n.apelido + '"?\n\nA conexão é apagada do servidor do WhatsApp e o número sai desta lista. As conversas no celular não são afetadas.')) return;
  botao.disabled = true;
  try { await apiCm('pr_wa_remover', { body: { id: n.id } }); toast('Número removido'); } catch (e) { toast(e.message, true); }
  prwCarrega(true);
}
