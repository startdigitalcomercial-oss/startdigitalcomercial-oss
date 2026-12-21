/* ============================================================
   WHATSAPP — conectar por QR code
   ============================================================ */
let WA_TIMER = null;

/* ------------------------------------------------------------
   O webhook e a ORELHA do sistema: sem ele a Aurea manda mensagem
   mas nunca escuta a resposta. Aqui a gente compara o que a
   Evolution guardou de verdade com o endereco que deveria estar la.
   ------------------------------------------------------------ */
function caixaWebhook(d) {
  const g = d.webhook || {};
  const mono = 'font-family:ui-monospace,monospace;font-size:12px;word-break:break-all';

  const quando = d.ultima_recebida
    ? 'Última mensagem recebida de um candidato: <strong>' + dataBr(d.ultima_recebida) + '</strong>.'
    : '<strong>Nunca chegou mensagem nenhuma de candidato.</strong>';

  // caso 1: nem deu para perguntar para a Evolution
  if (!g.ok) {
    return '<div class="alert alert-aviso" style="margin:0">' +
      '<strong>Não consegui conferir o webhook.</strong> ' + esc(g.erro || '') +
      '<div class="small" style="margin-top:8px">' + quando + '</div>' +
      '<div class="small" style="margin-top:8px">Deveria estar assim:<br>' +
      '<span style="' + mono + '">' + esc(d.webhook_url) + '</span></div></div>';
  }

  // caso 2: está tudo certo
  if (g.confere && g.ouve_mensagens) {
    return '<div class="alert alert-ok" style="margin:0">' +
      '<strong>Webhook conferido.</strong> A Evolution está mandando as mensagens recebidas para o sistema.' +
      '<div class="small" style="margin-top:8px">' + quando + '</div></div>';
  }

  // caso 3: tem algo errado — explica o quê e como resolver
  let motivo;
  if (!g.url) {
    motivo = 'A Evolution está <strong>sem webhook nenhum</strong> nesta instância. ' +
      'Ou seja: ela recebe as mensagens e não avisa o sistema.';
  } else if (!g.mesmo_endereco) {
    motivo = 'O webhook aponta para <strong>outro endereço</strong>. ' +
      'As mensagens estão indo para um lugar que não é este sistema.';
  } else if (!g.mesma_chave) {
    motivo = 'O endereço está certo, mas a <strong>chave mudou</strong> — isso acontece quando o ' +
      '<code>APP_SECRET</code> é trocado na Vercel. O sistema recusa as mensagens porque a chave não bate.';
  } else if (g.ligado === false) {
    motivo = 'O webhook existe mas está <strong>desligado</strong> na Evolution.';
  } else {
    motivo = 'O webhook não está ouvindo o evento de mensagem recebida ' +
      '(<code>MESSAGES_UPSERT</code>), então nada chega aqui.';
  }

  return '<div class="alert alert-erro" style="margin:0">' +
    '<strong>É por isso que a Aurea não responde.</strong><br>' + motivo +
    '<div class="small" style="margin-top:10px">' + quando + '</div>' +
    '<div class="small" style="margin-top:10px">Na Evolution está:<br>' +
    '<span style="' + mono + '">' + esc(g.url || '(vazio)') + '</span></div>' +
    '<div class="small" style="margin-top:8px">Deveria estar:<br>' +
    '<span style="' + mono + '">' + esc(d.webhook_url) + '</span></div>' +
    '<div style="margin-top:12px"><button class="btn btn-sm" id="wa-arrumar">Arrumar o webhook agora</button></div>' +
    '</div>';
}

/* ------------------------------------------------------------
   As ultimas vezes que a Evolution bateu aqui — inclusive as que
   o sistema descartou. E o unico jeito de separar "ela nao chamou"
   de "ela chamou e a gente ignorou".
   ------------------------------------------------------------ */
function caixaBatidas(d) {
  const b = d.batidas || [];

  if (!b.length) {
    return '<hr class="sep"><div class="alert alert-aviso" style="margin:0">' +
      '<strong>A Evolution nunca chamou este sistema.</strong> ' +
      'O endereço está configurado, mas nenhuma mensagem chegou até aqui — nem uma descartada.' +
      '<div class="small" style="margin-top:10px">Isso aponta para um destes casos:' +
      '<ul style="margin:8px 0 0;padding-left:18px;line-height:1.9">' +
      '<li>O site está com <strong>proteção de acesso na Vercel</strong> (Deployment Protection). ' +
      'A Evolution tenta entregar, recebe uma tela de login e desiste. É a causa mais comum.</li>' +
      '<li>O servidor da Evolution <strong>não alcança a internet</strong> para chegar até aqui.</li>' +
      '<li>Você mandou a mensagem <strong>do mesmo celular</strong> onde o WhatsApp da Aurea está conectado. ' +
      'Aí é você falando com você, e o WhatsApp nem gera evento.</li>' +
      '</ul></div></div>';
  }

  const rot = {
    'mensagem nossa': 'era mensagem enviada por este próprio número',
    'mensagem de grupo': 'veio de um grupo',
    'status': 'era um status',
    'repetida': 'repetida, já tratada antes',
    'sem texto': 'sem texto (áudio, figurinha, imagem sem legenda)',
    'telefone invalido': 'telefone em formato estranho',
    'chave invalida': 'CHAVE ERRADA — o APP_SECRET não bate'
  };

  return '<hr class="sep">' +
    '<h3 style="font-size:14px;margin:0 0 4px">Últimas chamadas do WhatsApp</h3>' +
    '<p class="small muted" style="margin:0 0 12px">Tudo que a Evolution mandou para cá, inclusive o que foi ' +
    'descartado e por quê.</p>' +
    '<table class="tbl"><thead><tr><th>Quando</th><th>De</th><th>O que aconteceu</th></tr></thead><tbody>' +
    b.slice(0, 12).map(function (x) {
      const entregue = String(x.decisao || '').indexOf('entregue') === 0;
      const grave = x.decisao === 'chave invalida' || x.decisao === 'erro';
      const cls = entregue ? 'tag-verde' : (grave ? 'tag-vermelho' : 'tag-ambar');
      const texto = entregue ? 'entregue para a Aurea'
        : (x.decisao === 'erro' ? 'erro: ' + esc(x.erro || '')
        : (rot[x.decisao] || esc(x.decisao || '')));
      return '<tr><td class="small muted" style="white-space:nowrap">' + dataBr(x.em) + '</td>' +
        '<td class="small">' + esc(x.de || '—') + '</td>' +
        '<td><span class="tag ' + cls + '">' + (entregue ? 'ok' : 'descartada') + '</span> ' +
        '<span class="small">' + texto + '</span>' +
        (x.texto ? '<div class="small muted">“' + esc(x.texto) + '”</div>' : '') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

async function carregaWhatsApp() {
  const box = document.getElementById('wa-area');
  if (!box) return;
  let d;
  try { d = await api('wa_status'); }
  catch (e) {
    // "fetch failed" = o servidor do WhatsApp não atendeu. Mostra o que é
    // e deixa o formulário do servidor à mão, para conferir o endereço.
    box.innerHTML = '<div class="alert alert-erro" style="margin:0">' + (/fetch failed/i.test(e.message)
      ? '<strong>O servidor do WhatsApp não respondeu.</strong> O endereço pode estar errado, ou o servidor ainda não terminou de instalar. Confira abaixo.'
      : esc(e.message)) + '</div>';
    waServidor(box, true);
    return;
  }

  if (!d.configurada) {
    box.innerHTML = '<div class="alert alert-aviso" style="margin:0">' +
      '<strong>Falta dizer qual é o servidor do WhatsApp.</strong> Informe abaixo o endereço e a chave da Evolution API ' +
      '(ou coloque as variáveis <code>EVOLUTION_API_URL</code> e <code>EVOLUTION_API_KEY</code> na Vercel e faça Redeploy).</div>';
    waServidor(box, true);
    return;
  }

  const conectada = d.estado && d.estado.conectada;
  const inst = d.escolhida || '';
  const rotEstado = { open: ['tag-verde', 'conectado'], connecting: ['tag-ambar', 'conectando'], close: ['tag-vermelho', 'desconectado'] };
  const e = d.estado ? (rotEstado[d.estado.estado] || ['tag', d.estado.estado]) : null;

  box.innerHTML =
    '<div class="row row-wrap" style="gap:10px;margin-bottom:16px">' +
      (inst ? '<span class="tag">instância: <strong style="margin-left:4px">' + esc(inst) + '</strong></span>' : '') +
      (e ? '<span class="tag ' + e[0] + '">' + e[1] + '</span>' : '') +
    '</div>' +

    (conectada
      ? '<div class="alert alert-ok"><strong>WhatsApp conectado.</strong> A Aurea já pode falar com os candidatos por este número.</div>' +
        '<div class="field" style="max-width:340px"><label>Mandar uma mensagem de teste</label>' +
        '<span class="hint">Coloque o número com DDD para conferir se chega.</span>' +
        '<input type="tel" id="wa-teste-fone" placeholder="(11) 91234-5678"></div>' +
        '<div class="row row-wrap" style="gap:10px;margin-top:14px">' +
          '<button class="btn btn-sm" id="wa-testar">Enviar teste</button>' +
          '<button class="btn btn-sm btn-ghost" id="wa-diag">Diagnóstico completo</button>' +
          '<span style="flex:1"></span>' +
          '<button class="btn btn-sm btn-ghost" id="wa-webhook">Reconfigurar webhook</button>' +
          '<button class="btn btn-sm btn-ghost" id="wa-sair">Desconectar</button>' +
        '</div><div id="wa-teste-res"></div>'

      : '<p class="small muted" style="margin:0 0 14px">Abra o WhatsApp no celular → <strong>Aparelhos conectados</strong> → ' +
        '<strong>Conectar um aparelho</strong> e aponte para o código. ' +
        'O código vence em poucos segundos — o sistema troca por um novo sozinho, você não precisa clicar de novo.</p>' +
        '<div class="row row-wrap" style="gap:10px;align-items:center">' +
          '<button class="btn" id="wa-conectar">Gerar QR code</button>' +
          '<button class="btn btn-ghost btn-sm" id="wa-recriar">Recomeçar do zero</button>' +
          '<input type="hidden" id="wa-nome" value="' + esc(inst || 'start-rh') + '">' +
        '</div><div id="wa-qr"></div>') +

    '<hr class="sep">' + caixaWebhook(d) + caixaBatidas(d) +

    ((d.sobrando || []).length
      ? '<hr class="sep"><div class="alert alert-aviso" style="margin:0">' +
        '<strong>Sobrou ' + d.sobrando.length + ' instância' + (d.sobrando.length > 1 ? 's' : '') + ' antiga' + (d.sobrando.length > 1 ? 's' : '') + ' na Evolution.</strong> ' +
        'O sistema usa só uma. As outras ficam ocupando espaço: ' +
        d.sobrando.map(function (i) { return '<code>' + esc(i.name) + '</code>'; }).join(', ') +
        '<div style="margin-top:10px"><button class="btn btn-sm" id="wa-limpar">Apagar as outras</button></div></div>'
      : '');

  ligaWhatsApp(inst);
  waServidor(box, false);
}

/* O SERVIDOR do WhatsApp (Evolution API): endereço e chave, informados
   aqui mesmo — sem precisar mexer na Vercel. Só quem cuida dos Ajustes
   vê este bloco. A chave entra e nunca volta para a tela. */
async function waServidor(box, aberto) {
  let s;
  try { s = await api('wa_servidor'); } catch (e) { return; }      // sem permissão: o bloco não aparece
  const velho = document.getElementById('wa-servidor');
  if (velho) velho.remove();
  const onde = s.origem === 'painel' ? 'informado aqui no painel' : (s.origem === 'vercel' ? 'vindo das variáveis da Vercel' : 'ainda não informado');
  box.insertAdjacentHTML('beforeend',
    '<details id="wa-servidor" style="margin-top:16px;border-top:1px solid var(--hairline);padding-top:14px"' + (aberto ? ' open' : '') + '>' +
    '<summary style="cursor:pointer"><b>Servidor do WhatsApp</b> <span class="small muted">' + (s.api_url ? esc(s.api_url.replace(/^https?:\/\//, '')) + ' · ' : '') + onde + '</span></summary>' +
    '<form id="wa-servidor-form" style="display:grid;gap:12px;margin-top:12px;max-width:560px">' +
      '<div class="field"><label for="wa-srv-url">Endereço da Evolution API</label><input type="url" id="wa-srv-url" placeholder="https://seu-servidor.exemplo.com" value="' + esc(s.origem === 'painel' ? s.api_url : '') + '" autocomplete="off"></div>' +
      '<div class="field"><label for="wa-srv-chave">Chave de API</label><input type="password" id="wa-srv-chave" autocomplete="new-password" placeholder="' + (s.origem === 'painel' ? 'Em branco = manter a chave já salva' : 'Cole a chave do servidor') + '"></div>' +
      '<div class="row row-wrap"><button class="btn btn-sm" id="wa-srv-salvar">Testar e salvar</button>' +
        (s.origem === 'painel' ? '<button type="button" class="btn btn-sm btn-ghost" id="wa-srv-limpar">Voltar a usar o da Vercel</button>' : '') + '</div>' +
      '<div class="small muted">O sistema testa a conexão antes de salvar. Vale na hora, sem Redeploy. Trocar de servidor desconecta o número: depois é preciso gerar o QR code de novo.</div>' +
      '<div id="wa-srv-res"></div></form></details>');
  const el = function (id) { return document.getElementById(id); };
  el('wa-servidor-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    const b = el('wa-srv-salvar'); b.disabled = true; b.textContent = 'Testando…';
    try {
      const r = await api('wa_servidor_salvar', { body: { api_url: el('wa-srv-url').value, api_key: el('wa-srv-chave').value } });
      toast('Servidor do WhatsApp salvo' + (r.instancias ? ' (' + r.instancias + ' instância' + (r.instancias > 1 ? 's' : '') + ' encontrada' + (r.instancias > 1 ? 's' : '') + ')' : ''));
      carregaWhatsApp();
    } catch (e) {
      el('wa-srv-res').innerHTML = '<div class="alert alert-erro" style="margin:0">' + esc(e.message) + '</div>';
      b.disabled = false; b.textContent = 'Testar e salvar';
    }
  });
  if (el('wa-srv-limpar')) el('wa-srv-limpar').addEventListener('click', async function () {
    if (!confirm('Apagar o servidor informado aqui e voltar a usar o que está nas variáveis da Vercel?')) return;
    try { await api('wa_servidor_salvar', { body: { limpar: true } }); toast('Voltou a usar o servidor da Vercel'); carregaWhatsApp(); }
    catch (e) { toast(e.message, true); }
  });
}

function ligaWhatsApp(inst) {
  const b = function (id) { return document.getElementById(id); };

  async function abreQr(acao, btn, rotulo) {
    const nome = b('wa-nome') ? b('wa-nome').value.trim() : inst;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Gerando…';
    try {
      const r = await api(acao, { body: { instance: nome } });
      if (r.ja_conectada) { toast('Este número já está conectado'); return carregaWhatsApp(); }
      if (!r.base64) throw new Error('A Evolution não devolveu o QR code. Clique em "Recomeçar do zero".');
      desenhaQr(r);
      vigiaConexao(nome);
    } catch (e) {
      b('wa-qr').innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>';
    }
    btn.disabled = false; btn.textContent = rotulo;
  }

  if (b('wa-conectar')) {
    b('wa-conectar').addEventListener('click', function () {
      abreQr('wa_conectar', this, 'Gerar QR code');
    });
  }

  if (b('wa-recriar')) {
    b('wa-recriar').addEventListener('click', function () {
      if (!confirm('Isto apaga a instância na Evolution e cria uma nova, limpinha. É o que resolve quando o QR code não conecta de jeito nenhum. Continuar?')) return;
      abreQr('wa_recriar', this, 'Recomeçar do zero');
    });
  }

  if (b('wa-limpar')) {
    b('wa-limpar').addEventListener('click', async function () {
      if (!confirm('Apagar as outras instâncias da Evolution? Continuam só a que o sistema usa e os números da Prospecção.')) return;
      this.disabled = true; this.innerHTML = '<span class="spinner"></span> Apagando…';
      try {
        const r = await api('wa_limpar', { body: {} });
        toast(r.apagadas.length + ' instância(s) apagada(s)');
        if (r.falhas && r.falhas.length) toast('Não deu para apagar: ' + r.falhas.map(function (f) { return f.nome; }).join(', '), true);
        carregaWhatsApp();
      } catch (e) { toast(e.message, true); this.disabled = false; this.textContent = 'Apagar as outras'; }
    });
  }

  if (b('wa-testar')) {
    b('wa-testar').addEventListener('click', async function () {
      const fone = b('wa-teste-fone').value.trim();
      if (!fone) return toast('Coloque um número', true);
      this.disabled = true;
      try {
        await api('wa_teste', { body: { phone: fone } });
        b('wa-teste-res').innerHTML = '<div class="alert alert-ok" style="margin-top:14px">Mensagem enviada. Confira o celular.</div>';
      } catch (e) {
        b('wa-teste-res').innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>';
      }
      this.disabled = false;
    });
  }

  if (b('wa-diag')) {
    b('wa-diag').addEventListener('click', async function () {
      const fone = b('wa-teste-fone').value.trim();
      if (!fone) return toast('Coloque o número que está dando problema', true);
      this.disabled = true; this.textContent = 'Checando…';
      b('wa-teste-res').innerHTML = '<div class="loading-page" style="padding:20px">Rodando os testes…</div>';
      try {
        const d = await api('wa_diagnostico', { body: { phone: fone } });
        b('wa-teste-res').innerHTML =
          '<div class="card" style="margin-top:14px"><h3 style="font-size:13.5px;margin:0 0 12px">Resultado do diagnóstico</h3>' +
          d.passos.map(function (p) {
            return '<div class="row" style="gap:10px;padding:7px 0;border-top:1px solid var(--hairline)">' +
              '<span style="font-weight:600;color:' + (p.ok ? 'var(--green)' : 'var(--red)') + '">' +
              (p.ok ? '✓' : '✕') + '</span>' +
              '<span style="min-width:170px">' + esc(p.passo) + '</span>' +
              '<span class="small muted" style="word-break:break-all">' + esc(String(p.detalhe)) + '</span></div>';
          }).join('') +
          '<p class="small muted" style="margin:12px 0 0">Endereço que o sistema está usando nos links: <strong>' +
          esc(d.base || '(não descoberto)') + '</strong></p></div>';
      } catch (e) {
        b('wa-teste-res').innerHTML = '<div class="alert alert-erro" style="margin-top:14px">' + esc(e.message) + '</div>';
      }
      this.disabled = false; this.textContent = 'Diagnóstico completo';
    });
  }

  if (b('wa-arrumar')) {
    b('wa-arrumar').addEventListener('click', async function () {
      this.disabled = true;
      this.innerHTML = '<span class="spinner"></span> Arrumando…';
      try {
        await api('wa_webhook', { body: {} });
        toast('Webhook arrumado');
        carregaWhatsApp();
      } catch (e) {
        toast(e.message, true);
        this.disabled = false;
        this.textContent = 'Arrumar o webhook agora';
      }
    });
  }

  if (b('wa-webhook')) {
    b('wa-webhook').addEventListener('click', async function () {
      try { await api('wa_webhook', { body: {} }); toast('Webhook reconfigurado'); carregaWhatsApp(); }
      catch (e) { toast(e.message, true); }
    });
  }

  if (b('wa-sair')) {
    b('wa-sair').addEventListener('click', async function () {
      if (!confirm('Desconectar este número do sistema? A Aurea para de mandar mensagem até você conectar de novo.')) return;
      try { await api('wa_desconectar', { body: {} }); toast('Desconectado'); carregaWhatsApp(); }
      catch (e) { toast(e.message, true); }
    });
  }

}

// desenha (ou troca) a imagem do QR code na tela
function desenhaQr(r) {
  const alvo = document.getElementById('wa-qr');
  if (!alvo) return;
  const img = r.base64.indexOf('data:') === 0 ? r.base64 : 'data:image/png;base64,' + r.base64;
  const antiga = document.getElementById('wa-qr-img');

  // se o QR já está na tela, só troca a figura — sem piscar o resto
  if (antiga) {
    antiga.src = img;
    const p = document.getElementById('wa-pairing');
    if (p && r.pairingCode) p.innerHTML = 'Se preferir, use o código de pareamento: <strong style="font-size:16px;letter-spacing:2px">' + esc(r.pairingCode) + '</strong>';
    return;
  }

  alvo.innerHTML =
    '<div class="qr-box">' +
      '<img id="wa-qr-img" src="' + img + '" alt="QR code do WhatsApp">' +
      '<div class="qr-passos">' +
        '<h4>Escaneie com o WhatsApp do número da Start</h4>' +
        '<ol>' +
          '<li>Abra o WhatsApp no celular</li>' +
          '<li>Toque nos três pontinhos → <strong>Aparelhos conectados</strong></li>' +
          '<li>Toque em <strong>Conectar um aparelho</strong></li>' +
          '<li>Aponte a câmera para este código</li>' +
        '</ol>' +
        '<p class="small" id="wa-pairing">' + (r.pairingCode ? 'Se preferir, use o código de pareamento: <strong style="font-size:16px;letter-spacing:2px">' + esc(r.pairingCode) + '</strong>' : '') + '</p>' +
        '<p class="small muted" id="wa-espera">Esperando você escanear… o código se renova sozinho, pode ficar com a câmera apontada.</p>' +
        (r.webhook_ok === false
          ? '<p class="small" style="color:var(--orange)">Não consegui configurar o webhook sozinho: ' + esc(r.webhook_erro || '') + '</p>'
          : '<p class="small" style="color:var(--accent-soft)">Webhook configurado automaticamente.</p>') +
      '</div>' +
    '</div>';
}

// Fica olhando se conectou. E, o mais importante: TROCA O QR sozinho.
// O código da Evolution vence em menos de 1 minuto — era por isso que
// escanear não funcionava: a pessoa lia um código já morto.
function vigiaConexao(nome) {
  clearInterval(WA_TIMER);
  let tentativas = 0;
  WA_TIMER = setInterval(async function () {
    tentativas++;

    // 5 minutos de paciência (100 voltas de 3s)
    if (tentativas > 100) {
      clearInterval(WA_TIMER);
      const el = document.getElementById('wa-espera');
      if (el) {
        el.innerHTML = 'Passaram 5 minutos sem conectar. Clique em <strong>Recomeçar do zero</strong> — ' +
          'isso apaga a instância travada e cria uma nova.';
      }
      return;
    }

    // a cada 8 voltas (24 segundos) pede um código novo
    if (tentativas % 8 === 0) {
      try {
        const q = await api('wa_qr', { params: { instance: nome } });
        if (q.ja_conectada) {
          clearInterval(WA_TIMER); toast('WhatsApp conectado!'); return carregaWhatsApp();
        }
        if (q.base64) desenhaQr(q);
      } catch (e) { /* tenta na proxima volta */ }
    }

    try {
      const r = await api('wa_estado', { params: { instance: nome } });
      if (r.conectada) {
        clearInterval(WA_TIMER);
        toast('WhatsApp conectado!');
        carregaWhatsApp();
      }
    } catch (e) { /* segue tentando */ }
  }, 3000);
}
