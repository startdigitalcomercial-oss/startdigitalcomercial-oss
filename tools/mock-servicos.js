// ============================================================
// Espelho local da Anthropic e da Evolution (SO PARA TESTE)
// Uso: node tools/mock-servicos.js   (porta 54322)
// ============================================================
'use strict';
const http = require('http');

function ler(req) {
  return new Promise(function (res) {
    let b = '';
    req.on('data', function (c) { b += c; });
    req.on('end', function () { req._cru = b; try { res(JSON.parse(b || '{}')); } catch (e) { res({}); } });
  });
}

// Os provedores de verdade demoram. Com DEMORA_MS o espelho demora
// igual, e da para MEDIR se um disparo para o time inteiro cabe no
// limite de 60 segundos da Vercel — em vez de achar que cabe.
const DEMORA_MS = Number(process.env.DEMORA_MS || 0);
const cochila = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

const server = http.createServer(async function (req, res) {
  const url = new URL(req.url, 'http://x');
  const body = await ler(req);
  if (DEMORA_MS > 0 && /\/(message|emails|messages)\//.test(url.pathname + '/')) {
    await cochila(DEMORA_MS);
  }
  // Segundo argumento e o codigo HTTP. Sem ele o padrao continua 200 —
  // mas quem passa 400 tem que ver 400 chegar do outro lado, senao o
  // espelho mente sobre como o servico de verdade se comporta.
  const json = function (o, codigo) {
    res.statusCode = codigo || 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(o));
  };

  // ---------------- Anthropic ----------------
  if (url.pathname === '/__ultimo-prompt') return json(global.__prompt || {});
  if (url.pathname === '/__wa-webhooks') { if (url.searchParams.get('limpar')) global.__waWebhooks = {}; if (url.searchParams.get('falha') !== null) global.__waWebhookFalha = url.searchParams.get('falha') === '1'; return json(global.__waWebhooks || {}); }
  // AGENTES DE IA (atendimento): /__ia-atd?modo=ok|erro, ?zerar=1 zera a contagem e a lista de pedidos feitos a IA
  if (url.pathname === '/__ia-atd') { if (url.searchParams.get('modo')) global.__iaAtd = url.searchParams.get('modo'); if (url.searchParams.get('zerar')) global.__iaAtdPedidos = []; return json({ modo: global.__iaAtd || 'ok', pedidos: global.__iaAtdPedidos || [] }); }
  if (url.pathname === '/__ia-leitura') { if (url.searchParams.get('modo')) global.__iaLeitura = url.searchParams.get('modo'); if (url.searchParams.get('zerar')) global.__iaLeituras = 0; return json({ modo: global.__iaLeitura || 'ok', leituras: global.__iaLeituras || 0 }); }

  if (url.pathname === '/v1/messages') {
    const sys = String(body.system || '');
    global.__prompt = { system: sys, ferramenta: (body.tools || [])[0] ? body.tools[0].name : null, mensagens: body.messages || [] };
    const tool = (body.tools || [])[0];

    if (tool && tool.name === 'responder_candidato') {
      const m = sys.match(/(\d+)\.\s+>>> PERGUNTA ATUAL <<</);
      const atual = m ? Number(m[1]) : 1;
      const todas = (sys.match(/^\s*(\d+)\.\s/gm) || []).map(function (x) { return Number(x.trim()); });
      const total = todas.length ? Math.max.apply(null, todas) : 1;
      const ultima = String((body.messages || []).slice(-1)[0] && (body.messages || []).slice(-1)[0].content || '');
      const fim = atual >= total;
      // devolve a PROXIMA pergunta do roteiro, igual a IA de verdade faria
      function perguntaDeNumero(n) {
        const re = new RegExp('^\\s*' + n + '\\.[^\\n]*\\n\\s*Pergunta:\\s*(.+)$', 'm');
        const achou = sys.match(re);
        return achou ? achou[1].trim() : ('Próxima pergunta ' + n + '?');
      }
      return json({
        content: [{
          type: 'tool_use', name: tool.name,
          input: {
            mensagem: fim ? 'Prontinho! Obrigada pelas respostas.' : perguntaDeNumero(atual + 1),
            resposta_capturada: ultima.slice(0, 200),
            avancar: true,
            encerrar: fim,
            motivo_encerramento: fim ? 'concluida' : null
          }
        }]
      });
    }

    // AGENTES DE IA: o Suporte e o Head no atendimento dos grupos. As respostas saem de palavras-chave da mensagem,
    // para o teste saber de antemao o que "a IA" vai decidir.
    if (tool && (tool.name === 'atender_cliente' || tool.name === 'decidir_pedido')) {
      const conteudo = String(((body.messages || [])[0] || {}).content || '');
      (global.__iaAtdPedidos = global.__iaAtdPedidos || []).push({ ferramenta: tool.name, system: sys, conteudo: conteudo });
      if (global.__iaAtdPedidos.length > 60) global.__iaAtdPedidos.shift();
      if (global.__iaAtd === 'erro') { res.statusCode = 529; return res.end(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })); }
      const usa = function (input) { return json({ content: [{ type: 'tool_use', name: tool.name, input: input }] }); };
      if (tool.name === 'atender_cliente') {
        const novas = conteudo.split('MENSAGENS NOVAS DO CLIENTE')[1] || '', trecho = (novas.split('\n').filter(function (l) { return /^\[/.test(l); }).pop() || '').replace(/^\[[^\]]*\]\s*[^:]*:\s*/, '').slice(0, 80);
        if (/pre[cç]o|cancelar|contrato|reclama/i.test(novas)) return usa({ mensagens: ['Entendi. Vou verificar com o time e já te retorno.'], pedido: 'nenhum', pedido_tipo: 'outro', levar_ao_head: false, recado_ao_head: 'O cliente falou de um assunto delicado: ' + trecho, assunto_delicado: true });
        const num = /pedido (\d+)/i.exec(novas);
        if (num) return usa({ mensagens: ['Anotado, vou atualizar o pedido ' + num[1] + '.'], pedido: 'existente', pedido_numero: Number(num[1]), pedido_resumo: 'Atualização: ' + trecho, pedido_tipo: 'arte', levar_ao_head: true, recado_ao_head: 'O cliente complementou o pedido ' + num[1] + '.', assunto_delicado: false });
        if (/arte|criativo/i.test(novas)) return usa({ mensagens: ['Recebi o seu pedido!', 'Já passei para o time.'], pedido: 'novo', pedido_titulo: 'Arte: ' + trecho, pedido_resumo: 'O cliente pediu: ' + trecho, pedido_tipo: 'arte', levar_ao_head: true, recado_ao_head: 'Chegou um pedido de arte: ' + trecho, assunto_delicado: false });
        if (/^\s*(ok|obrigad[oa])\W*$/i.test(trecho)) return usa({ mensagens: [], pedido: 'nenhum', pedido_tipo: 'outro', levar_ao_head: false, assunto_delicado: false });
        return usa({ mensagens: ['Resposta do suporte: ' + trecho], pedido: 'nenhum', pedido_tipo: 'duvida', levar_ao_head: false, assunto_delicado: false });
      }
      // o Head: de proposito, no assunto delicado a "IA" tenta dar por resolvido — quem segura e o servidor
      if (/ASSUNTO DELICADO/.test(conteudo)) return usa({ fala_interna: 'Deixa comigo.', encaminhar_para: null, mensagem_ao_cliente: 'Vou verificar isso com a diretoria e retorno.', situacao: 'resolvido' });
      if (/falta informa/i.test(conteudo)) return usa({ fala_interna: 'Falta o formato. Vou perguntar.', encaminhar_para: null, mensagem_ao_cliente: 'Qual o formato da arte?', situacao: 'aguardando_cliente' });
      if (/\(Arte\)/.test(conteudo)) return usa({ fala_interna: 'Recebido. Vou passar para o design.', encaminhar_para: 'designer', recado_ao_encaminhado: 'Preciso de uma arte para este cliente. Detalhes no pedido.', mensagem_ao_cliente: null, situacao: 'em_producao' });
      return usa({ fala_interna: 'Resolvido por aqui.', encaminhar_para: null, mensagem_ao_cliente: null, situacao: 'resolvido' });
    }

    // AGENTES DE IA: leitura de PDF do cerebro. /__ia-leitura?modo=ok|ilegivel|erro|lento muda a resposta.
    if (tool && tool.name === 'guardar_conhecimento') {
      const modo = global.__iaLeitura || 'ok';
      const doc = ((((body.messages || [])[0] || {}).content || []).filter(function (c) { return c.type === 'document'; })[0] || {}).source || {};
      global.__iaLeituras = (global.__iaLeituras || 0) + 1;
      if (modo === 'erro') { res.statusCode = 529; return res.end(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })); }
      if (modo === 'ilegivel') return json({ content: [{ type: 'tool_use', name: tool.name, input: { legivel: false, conteudo: '' } }] });
      const texto = Buffer.from(String(doc.data || ''), 'base64').toString('latin1');
      const achado = (texto.match(/CONTEUDO-DE-TESTE:([^\n%]+)/) || [])[1] || 'sem marca';
      return json({ content: [{ type: 'tool_use', name: tool.name, input: { legivel: true, conteudo: '- Regra lida do arquivo: ' + achado.trim() + '\n- Responder sempre com educação.', faltou: null } }] });
    }

    // acompanhamento do funil da landing
    if (tool && tool.name === 'acompanhar_candidato') {
      const conversa = (body.messages || []).filter(function (m) { return m.role === 'user'; })
        .map(function (m) { return String(m.content || ''); }).join(' ').toLowerCase();
      const temVideo = /V[ií]deo recebido at[ée] agora: SIM/i.test(sys);
      const desistiu = /(n[ãa]o tenho interesse|desisto|para de|parar)/i.test(conversa);
      // considera respondido quando a pessoa falou dos quatro assuntos
      const semPerguntas = /esta vaga não tem perguntas/i.test(sys);
      const completas = semPerguntas || (
        /meta ads|google ads/.test(conversa) &&
        /(mil|milh|r\$|rodei)/.test(conversa) &&
        /curso|sobral|formaç/.test(conversa));
      return json({
        content: [{
          type: 'tool_use', name: tool.name,
          input: {
            mensagem: desistiu ? 'Tudo bem, obrigada pelo seu tempo!'
              : (completas && !temVideo ? 'Perfeito! Só falta o vídeo de 1 minuto.'
                : (completas ? '' : 'Legal! Me conta o resto quando puder.')),
            respostas_completas: completas,
            resumo_respostas: completas ? '1. 4 anos\n2. sim\n3. 3 milhoes\n4. sim' : null,
            desistiu: desistiu
          }
        }]
      });
    }

    if (tool && tool.name === 'resumir_prequalificacao') {
      return json({
        content: [{
          type: 'tool_use', name: tool.name,
          input: {
            resumo: 'Candidato respondeu todas as perguntas. Tem experiencia na area e estrutura para o remoto.',
            nota: 8, recomendacao: 'avancar',
            pontos_fortes: ['Experiencia relevante', 'Disponibilidade imediata'],
            pontos_atencao: ['Pretensao acima da media']
          }
        }]
      });
    }

    // ---------- PRE-QUALIFICACAO DA TRIAGEM (api/_lib/prequal.js) ----------
    // Espelho da IA: previsivel, para o teste poder conferir cada caminho.
    const ultimaDoUsuario = function () {
      const m = (body.messages || []).slice(-1)[0] || {};
      return typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
    };
    if (global.__iaFalha) return json({ error: { message: 'servico fora do ar (teste)' } }, 529);
    if (global.__iaDemora) await new Promise(function (ok) { setTimeout(ok, global.__iaDemora); });

    if (tool && tool.name === 'conduzir_prequalificacao') {
      const roteiro = [];
      sys.replace(/^(\d+)\. \[(PENDENTE|RESPONDIDA)\] Pergunta: (.+)$/gm, function (m, n, st, q) { roteiro.push({ n: Number(n), pendente: st === 'PENDENTE', pergunta: q }); return m; });
      const pendentes = roteiro.filter(function (q) { return q.pendente; });
      const ultima = ultimaDoUsuario(), baixo = ultima.toLowerCase();
      const falasDaIA = (body.messages || []).filter(function (m) { return m.role === 'assistant'; }).length;
      let respostas = [], mensagem = '', mensagens = null, concluir = false, motivo = null, impeditivo = null, interesse = 'sim', perguntaNumero = null, esclarecer = null;
      const semMarcas = function (t) { return t.replace(/\(áudio transcrito\)\s*/gi, '').replace(/\[(responde tudo|fragmenta|bloco|picado|inventa|sem interesse claro)\]/gi, '').trim(); };
      // ele contou se esta trabalhando: vai para "situacao_atual" (contexto, sem nota)
      const sit = ultima.match(/(?:hoje |atualmente )?(?:trabalho (?:n[ao]|numa?|em|como)[^.,\n]*|estou desempregad[oa][^.,\n]*)/i);
      if (/n[aã]o tenho (mais )?interesse/.test(baixo)) { concluir = true; motivo = 'sem_interesse'; interesse = 'nao'; mensagem = 'Tudo bem, obrigada pelo seu tempo!'; }
      // requisito essencial nao atendido: a IA para de perguntar
      else if (/n[aã]o consigo trabalhar presencial/.test(baixo)) { concluir = true; motivo = 'fora_do_criterio'; impeditivo = 'A vaga é presencial e ele disse que não consegue comparecer.'; }
      // o espelho "escorrega" de proposito: elogio + emoji + travessao, para o teste ver a rede de seguranca do tom
      else if (/\[ia tagarela\]/.test(baixo)) mensagem = 'Que legal! Excelente! 😊 ' + (pendentes[0] ? pendentes[0].pergunta : '') + ' — pode contar';
      else if (/quero parar|desisto/.test(baixo)) { concluir = true; motivo = 'desistencia'; mensagem = 'Sem problema, obrigada!'; }
      else if (falasDaIA <= 1 && !/\[responde tudo\]/.test(baixo)) {
        // ele so respondeu ao "podemos conversar?": comeca pela primeira pergunta
        mensagem = 'Que bom! ' + (pendentes[0] ? pendentes[0].pergunta : ''); perguntaNumero = pendentes[0] ? pendentes[0].n : null;
      } else if (/vaga [eé] presencial\?/.test(baixo)) {
        // o candidato fez uma pergunta: responde primeiro (curto) e so depois segue o roteiro. Nada e registrado como resposta.
        mensagens = ['Sim, é presencial em Praia Grande.', pendentes[0] ? pendentes[0].pergunta : 'Você teria disponibilidade?'];
      } else if (/tenho bastante experi[eê]ncia\s*$/.test(baixo.trim())) {
        // resposta vaga: UMA pergunta complementar, sem registrar nada ainda
        mensagem = 'Legal! Pode me dar um exemplo concreto disso? [complemento]'; esclarecer = pendentes[0] ? pendentes[0].n : null;
      } else {
        const cobre = /\[responde tudo\]/.test(baixo) ? pendentes : pendentes.slice(0, 1);
        // a evidencia e o trecho que ele disse; com [inventa] o espelho cita uma frase que NAO esta na conversa (o sistema tem que recusar)
        respostas = cobre.map(function (q) { return { numero: q.n, resposta: semMarcas(ultima).slice(0, 300), evidencia: /\[inventa\]/.test(baixo) ? 'trabalhei dezessete anos pilotando helicopteros militares' : semMarcas(ultima).slice(0, 160) }; });
        const sobra = pendentes.filter(function (q) { return cobre.indexOf(q) < 0; });
        if (!sobra.length) concluir = true;
        // o espelho tenta ENCERRAR antes da hora: o sistema nao pode deixar com obrigatoria pendente
        else if (/\[encerra ja\]/.test(baixo)) { concluir = true; mensagens = []; }
        // a IA decide em quantas mensagens responde (1 a 3). Os marcadores abaixo forcam cada caso no teste:
        else if (/\[fragmenta\]/.test(baixo)) mensagens = ['Entendi.', 'Anotei o que você contou sobre isso.', sobra[0].pergunta];
        // ...um "blocao" numa mensagem so (o sistema tem que quebrar nas frases)
        else if (/\[bloco\]/.test(baixo)) mensagem = 'Entendi. Anotei tudo o que você contou sobre a sua trajetória profissional até aqui, incluindo a promoção interna e o período em que ficou no atendimento. ' + sobra[0].pergunta;
        // ...e picado demais (o sistema tem que juntar e nunca passar de 3)
        else if (/\[picado\]/.test(baixo)) mensagens = ['Certo.', 'Entendi.', 'Uma dúvida', 'rápida:', sobra[0].pergunta];
        else mensagem = 'Entendi! ' + sobra[0].pergunta;
        if (sobra.length && !concluir) perguntaNumero = sobra[0].n;
      }
      if (/\[sem interesse claro\]/.test(baixo) && interesse === 'sim') interesse = 'indefinido';
      return json({ content: [{ type: 'tool_use', name: tool.name, input: { mensagens: mensagens || (mensagem ? [mensagem] : []), respostas: respostas, concluir: concluir, motivo: motivo, impeditivo: impeditivo, situacao_atual: sit ? sit[0].trim() : null, interesse: interesse, pergunta_numero: perguntaNumero, esclarecer: esclarecer } }] });
    }

    if (tool && tool.name === 'avaliar_prequalificacao') {
      // nota de cada criterio pela propria resposta: "nota 9" escrito nela
      // vale 9; "nunca"/"nao tenho" vale 3; o resto vale 8.
      const texto = ultimaDoUsuario(), criterios = [];
      texto.replace(/(?:^|\n)(\d+)\. [^\n]*(?:\n   O que avaliar: [^\n]*)?\n   Resposta: ([^\n]*)/g, function (m, n, resp) {
        const dita = resp.match(/nota (\d+(?:[.,]\d+)?)/i);
        const nota = /\(não respondeu\)/.test(resp) ? 0 : (dita ? Number(dita[1].replace(',', '.')) : (/nunca|n[aã]o tenho/i.test(resp) ? 3 : 8));
        criterios.push({ numero: Number(n), nota: nota, observacao: 'Disse: ' + resp.slice(0, 80) });
        return m;
      });
      global.__avaliacao = { texto: texto, system: sys };
      // a ficha objetiva: so o que esta escrito na conversa (o que nao esta, "Nao informado")
      const ficha = { cidade: (texto.match(/Cidade: ([^\n]+)/) || [])[1] || 'Não informado', empregado: /\[empregado\]/.test(texto) ? 'sim' : (/\[desempregado\]/.test(texto) ? 'nao' : 'nao_informado'),
        pretensao_salarial: (texto.match(/R\$ ?[\d.]+,\d\d/) || ['Não informado'])[0], tempo_experiencia: (texto.match(/\d+ anos? [^\n.,]{0,30}/) || ['Não informado'])[0].trim(),
        principais_experiencias: /Empresa Exemplo/.test(texto) ? ['SDR na Empresa Exemplo'] : [], disponibilidade_inicio: /começar já/.test(texto) ? 'imediata' : 'Não informado' };
      return json({ content: [{ type: 'tool_use', name: tool.name, input: { ficha: ficha, criterios: criterios, resumo: 'Resumo da conversa (teste).',
        pontos_fortes: ['Comunicação clara'], pontos_aprofundar: ['Confirmar resultados em entrevista'],
        impeditivo: /s[oó] consigo remoto/i.test(texto) ? 'A vaga é presencial e ele só consegue trabalhar remoto.' : null } }] });
    }

    if (tool && tool.name === 'interpretar_resposta_agenda') {
      const t = ultimaDoUsuario().toLowerCase();
      let intencao = 'duvida', opcao = null, outros = false, mensagem = 'A entrevista dura cerca de 30 minutos.';
      if (/pode ser o do meio/.test(t)) { intencao = 'escolher'; opcao = 2; }
      else if (/cancelar|n[aã]o quero mais/.test(t)) intencao = 'cancelar';
      else if (/remarcar|n[aã]o vou conseguir|trocar o hor/.test(t)) { intencao = 'remarcar'; outros = true; }
      else if (/nenhum|outros hor|outro dia|n[aã]o posso/.test(t)) { intencao = 'outros_horarios'; outros = true; }
      else if (/obrigad|combinado|at[eé] l[aá]|confirmad/.test(t)) { intencao = 'confirmar'; mensagem = 'Combinado, até lá!'; }
      return json({ content: [{ type: 'tool_use', name: tool.name, input: { opcao: opcao, quer_outros: outros, intencao: intencao, mensagem: mensagem } }] });
    }
    if (/extrai fatos de currículos/.test(sys)) return json({ content: [{ type: 'text', text: 'Gestor de tráfego na Agência Exemplo (2022–2025). Ferramentas: Meta Ads, Google Ads.' }] });

    return json({ content: [{ type: 'text', text: 'Conexao com a Aurea funcionando.' }] });
  }
  // liga/desliga falhas de mentira, para testar o que acontece quando um servico cai
  if (url.pathname === '/__modo') {
    if (url.searchParams.has('zap')) global.__zapFalha = url.searchParams.get('zap') === 'falha';
    if (url.searchParams.has('ia')) global.__iaFalha = url.searchParams.get('ia') === 'falha';
    if (url.searchParams.has('email')) global.__emailFalha = url.searchParams.get('email') === 'falha';
    if (url.searchParams.has('ia_demora')) global.__iaDemora = Number(url.searchParams.get('ia_demora')) || 0;
    return json({ zap_falha: !!global.__zapFalha, ia_falha: !!global.__iaFalha, ia_demora: global.__iaDemora || 0 });
  }
  // as letras cursivas: aqui vem um arquivo que NAO e o verdadeiro — o sistema precisa recusar
  if (url.pathname.indexOf('/fontes/') === 0) { res.writeHead(200, { 'Content-Type': 'font/woff2' }); return res.end('isto nao e a letra verdadeira'); }
  if (url.pathname === '/__zaps') {
    if (url.searchParams.get('limpar')) global.__zaps = [];
    return json(global.__zaps || []);
  }

  // ---------------- Evolution: instancias ----------------
  let ESTADO = global.__waEstado || (global.__waEstado = { criada: false, aberta: false, escaneios: 0 });

  // ---------------- Apify: pesquisa no Google Maps (lista da Prospeccao) ----------------
  // Espelho da API do Apify. Cada pesquisa "anda" a cada consulta de estado e depois entrega
  // locais inventados, do tamanho pedido. Controles:
  //   GET /__apify                 -> o que foi pedido ate agora (pesquisas e a ultima entrada)
  //   GET /__apify?limpar=1        -> zera tudo
  //   GET /__apify?modo=X          -> ok | sem_credito | idioma | falha (a pesquisa termina FAILED com 3 locais) | fora (nao responde)
  //   GET /__apify?demora=N        -> quantas consultas de estado ate terminar (padrao 1)
  //   GET /__apify?semente=N       -> as proximas pesquisas devolvem os MESMOS telefones (semente= volta ao normal)
  const AP = global.__apify || (global.__apify = { runs: {}, modo: 'ok', demora: 1, ultima: null, seq: 0 });
  if (url.pathname === '/__apify') {
    if (url.searchParams.get('limpar')) { AP.runs = {}; AP.modo = 'ok'; AP.demora = 1; AP.ultima = null; AP.semente = null; }
    if (url.searchParams.get('modo')) AP.modo = url.searchParams.get('modo');
    if (url.searchParams.get('demora') !== null) AP.demora = Number(url.searchParams.get('demora')) || 0;
    if (url.searchParams.get('semente') !== null) AP.semente = url.searchParams.get('semente') === '' ? null : Number(url.searchParams.get('semente'));
    return json({ modo: AP.modo, demora: AP.demora, ultima: AP.ultima, runs: Object.keys(AP.runs).map(function (k) { return { id: k, status: AP.runs[k].status, teto: AP.runs[k].teto, autorizacao: AP.runs[k].autorizacao }; }) });
  }
  if (url.pathname.indexOf('/apify/v2/') === 0) {
    const rota = url.pathname.replace('/apify/v2', '');
    if (AP.modo === 'fora') { res.statusCode = 502; return res.end('Bad Gateway'); }
    if (String(req.headers.authorization || '') !== 'Bearer token-de-teste-apify') return json({ error: { type: 'user-or-token-not-found', message: 'User was not found or authentication token is not valid' } }, 401);
    if (rota === '/users/me/limits') return json({ data: { monthlyUsageCycle: { startAt: '2026-12-01T00:00:00.000Z', endAt: '2026-12-31T23:59:59.999Z' }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 1.25 } } });
    let m = /^\/actors\/([^/]+)\/runs$/.exec(rota);
    if (m && req.method === 'POST') {
      AP.ultima = { ator: decodeURIComponent(m[1]), entrada: body, teto: Number(url.searchParams.get('maxTotalChargeUsd')), token_na_url: url.searchParams.has('token') };
      if (AP.modo === 'sem_credito') return json({ error: { type: 'platform-feature-disabled', message: 'Monthly usage hard limit exceeded' } }, 402);
      if (AP.modo === 'idioma' && body.language) return json({ error: { type: 'invalid-input', message: 'Input is not valid: Field input.language must be equal to one of the allowed values' } }, 400);
      const id = 'run' + (++AP.seq) + 'x' + Date.now().toString(36);
      AP.runs[id] = { status: 'RUNNING', entrada: body, consultas: 0, dataset: 'ds' + id, teto: AP.ultima.teto, autorizacao: 'cabecalho', falha: AP.modo === 'falha', semente: AP.semente === null || AP.semente === undefined ? AP.seq % 90 : AP.semente };
      res.statusCode = 201;
      return json({ data: { id: id, actId: 'nwua9Gu5YrADL7ZDj', status: 'RUNNING', defaultDatasetId: 'ds' + id } }, 201);
    }
    const quantos = function (r) { return r.falha || r.status === 'ABORTED' ? Math.min(3, Number(r.entrada.maxCrawledPlacesPerSearch) || 0) : Number(r.entrada.maxCrawledPlacesPerSearch) || 0; };
    m = /^\/actor-runs\/([^/]+)(\/abort)?$/.exec(rota);
    if (m) {
      const r = AP.runs[m[1]];
      if (!r) return json({ error: { type: 'record-not-found', message: 'Actor run was not found' } }, 404);
      if (m[2]) { if (r.status === 'RUNNING') r.status = 'ABORTED'; }
      else if (r.status === 'RUNNING') { r.consultas++; if (r.consultas > AP.demora) r.status = r.falha ? 'FAILED' : 'SUCCEEDED'; }
      return json({ data: { id: m[1], status: r.status, defaultDatasetId: r.dataset, usageTotalUsd: r.status === 'RUNNING' ? 0 : Math.round((0.007 + quantos(r) * (r.entrada.scrapeContacts ? 0.006 : 0.004)) * 10000) / 10000 } });
    }
    m = /^\/datasets\/([^/]+)\/items$/.exec(rota);
    if (m) {
      const id = Object.keys(AP.runs).filter(function (k) { return AP.runs[k].dataset === m[1]; })[0], r = AP.runs[id];
      if (!r) return json({ error: { type: 'record-not-found', message: 'Dataset was not found' } }, 404);
      const total = quantos(r), ini = Number(url.searchParams.get('offset')) || 0, lim = Number(url.searchParams.get('limit')) || 1000;
      const termo = String((r.entrada.searchStringsArray || [''])[0]), cidade = String(r.entrada.locationQuery || '').split(',')[0].trim();
      const semente = r.semente;                                                     // cada pesquisa tem telefones proprios
      const itens = [];
      for (let i = ini; i < Math.min(total, ini + lim); i++) {
        const n = String(i + 1).padStart(3, '0');
        const it = { title: termo.charAt(0).toUpperCase() + termo.slice(1) + ' Exemplo ' + n, categoryName: termo, address: 'Rua das Palmeiras, ' + (100 + i) + ' - Centro, ' + cidade + ' - SP', street: 'Rua das Palmeiras, ' + (100 + i), city: cidade,
          state: 'State of São Paulo', countryCode: 'BR', totalScore: 4 + (i % 10) / 10, reviewsCount: 12 + i, placeId: 'ChIJ' + id + n, url: 'https://www.google.com/maps/place/?q=place_id:ChIJ' + id + n,
          website: i % 3 === 0 ? null : 'https://exemplo' + n + '.example', permanentlyClosed: false, temporarilyClosed: false };
        // 1 em cada 7 sem telefone; o 6o local repete o telefone do 5o (a mesma empresa duas vezes no Maps)
        if (i % 7 !== 6) { const k = i === 5 ? 4 : i; it.phone = '(13) 99' + String(10 + semente) + String(k).padStart(1, '0'); it.phoneUnformatted = '+55139' + String(9000000 + semente * 10000 + k).padStart(7, '0') + '0'; }
        if (r.entrada.scrapeContacts && i % 2 === 0) { it.emails = ['contato@exemplo' + n + '.example']; it.instagrams = ['https://www.instagram.com/exemplo' + n + '/']; }
        itens.push(it);
      }
      res.setHeader('X-Apify-Pagination-Total', String(total));
      return json(itens);
    }
    return json({ error: { type: 'page-not-found', message: 'rota do Apify nao espelhada: ' + rota } }, 404);
  }

  // ---------------- Evolution: os numeros da PROSPECCAO ----------------
  // Conexoes cujo nome comeca com "prosp-" tem estado proprio, uma por uma
  // (as outras continuam no estado unico acima, como sempre foi).
  //   GET /__wa-inst                       -> o que existe
  //   GET /__wa-inst?limpar=1              -> apaga todas
  //   GET /__wa-inst?limite=3              -> o "plano" passa a aceitar so 3 (0 = sem limite)
  //   GET /__wa-inst?nome=X&estado=open&numero=5513...  -> simula a pessoa lendo o QR code
  //   GET /__wa-inst?fora=1                -> o servidor para de responder a lista (fora=0 volta)
  const INST = global.__waInst || (global.__waInst = {});
  const eProsp = function (n) { return /^(prosp|agente)-/.test(String(n || '')); };      // os numeros dos Agentes de IA ("agente-") seguem a mesma regra
  const nomeDe = function (prefixo) { return decodeURIComponent(url.pathname.split(prefixo)[1] || ''); };
  const naoExiste = function (n) { return json({ status: 404, error: 'Not Found', response: { message: ['The "' + n + '" instance does not exist'] } }, 404); };
  if (url.pathname === '/__wa-inst') {
    if (url.searchParams.get('limpar')) { Object.keys(INST).forEach(function (k) { delete INST[k]; }); global.__waLimite = 0; global.__waForaDoAr = false; }
    if (url.searchParams.get('fora') !== null) global.__waForaDoAr = url.searchParams.get('fora') === '1';
    if (url.searchParams.get('limite') !== null) global.__waLimite = Number(url.searchParams.get('limite')) || 0;
    const n = url.searchParams.get('nome');
    if (n && INST[n]) { if (url.searchParams.get('estado')) INST[n].estado = url.searchParams.get('estado'); if (url.searchParams.get('numero') !== null) INST[n].numero = url.searchParams.get('numero'); }
    return json(INST);
  }
  // ---------------- Evolution: GRUPOS (Agentes de IA) ----------------
  //   GET /__wa-grupos                                  -> o que existe
  //   GET /__wa-grupos?limpar=1                         -> apaga todos
  //   GET /__wa-grupos?jid=1203...@g.us&nome=Cliente X&de=agente-a,agente-b  -> cria/atualiza o grupo e diz quais conexoes participam
  //   GET /__wa-grupos?fora=1                           -> a lista de grupos para de responder (fora=0 volta)
  const GRUPOS = global.__waGrupos || (global.__waGrupos = {});
  if (url.pathname === '/__wa-grupos') {
    if (url.searchParams.get('limpar')) { Object.keys(GRUPOS).forEach(function (k) { delete GRUPOS[k]; }); global.__waGruposFora = false; }
    if (url.searchParams.get('fora') !== null) global.__waGruposFora = url.searchParams.get('fora') === '1';
    const j = url.searchParams.get('jid');
    if (j) GRUPOS[j] = { nome: url.searchParams.get('nome') || 'Grupo', de: String(url.searchParams.get('de') || '').split(',').filter(Boolean), pessoas: Number(url.searchParams.get('pessoas')) || 3 };
    return json(GRUPOS);
  }
  if (url.pathname.indexOf('/group/fetchAllGroups/') === 0) {
    const n = nomeDe('/group/fetchAllGroups/');
    if (global.__waGruposFora) { res.statusCode = 502; return res.end('Bad Gateway'); }
    if (!INST[n]) return naoExiste(n);
    if (INST[n].estado !== 'open') return json({ status: 400, error: 'Bad Request', response: { message: ['Connection Closed'] } }, 400);
    return json(Object.keys(GRUPOS).filter(function (j) { return GRUPOS[j].de.indexOf(n) >= 0; }).map(function (j) {
      return { id: j, subject: GRUPOS[j].nome, subjectOwner: '5513900000000@s.whatsapp.net', subjectTime: 1714769954, pictureUrl: null, size: GRUPOS[j].pessoas, creation: 1714769954, owner: '5513900000000@s.whatsapp.net', restrict: false, announce: false };
    }));
  }
  if (url.pathname.indexOf('/group/participants/') === 0) {
    const n = nomeDe('/group/participants/'), j = url.searchParams.get('groupJid');
    if (global.__waGruposFora) { res.statusCode = 502; return res.end('Bad Gateway'); }
    if (!INST[n]) return naoExiste(n);
    // quem nao participa do grupo nao consegue ler a lista de participantes
    if (!GRUPOS[j] || GRUPOS[j].de.indexOf(n) < 0) return json({ status: 400, error: 'Bad Request', response: { message: ['item-not-found'] } }, 400);
    const gente = [];
    for (let i = 0; i < GRUPOS[j].pessoas; i++) gente.push({ id: '55139000000' + String(i).padStart(2, '0') + '@s.whatsapp.net', admin: i === 0 ? 'superadmin' : null });
    return json({ participants: gente });
  }

  if (url.pathname === '/instance/create' && eProsp(body.instanceName)) {
    if (INST[body.instanceName]) return json({ status: 403, error: 'Forbidden', response: { message: ['This name "' + body.instanceName + '" is already in use.'] } }, 403);
    if (global.__waLimite && Object.keys(INST).length >= global.__waLimite) return json({ status: 400, error: 'Bad Request', response: { message: ['Instance limit reached for this plan'] } }, 400);
    INST[body.instanceName] = { estado: 'connecting', numero: '' };
    return json({ instance: { instanceName: body.instanceName, status: 'created' }, qrcode: { base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', code: '2@abc', pairingCode: 'ABCD-1234' } });
  }
  if (url.pathname.indexOf('/instance/connect/') === 0 && eProsp(nomeDe('/instance/connect/'))) {
    const n = nomeDe('/instance/connect/');
    if (!INST[n]) return naoExiste(n);
    if (INST[n].estado === 'open') return json({ instance: { instanceName: n, state: 'open' } });
    INST[n].estado = 'connecting';
    return json({ base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', code: '2@abc', pairingCode: 'ABCD-1234' });
  }
  if (url.pathname.indexOf('/instance/connectionState/') === 0 && eProsp(nomeDe('/instance/connectionState/'))) {
    const n = nomeDe('/instance/connectionState/');
    return INST[n] ? json({ instance: { instanceName: n, state: INST[n].estado } }) : naoExiste(n);
  }
  if (url.pathname.indexOf('/instance/logout/') === 0 && eProsp(nomeDe('/instance/logout/'))) {
    const n = nomeDe('/instance/logout/');
    if (!INST[n]) return naoExiste(n);
    INST[n].estado = 'close';
    return json({ status: 'SUCCESS' });
  }
  if (url.pathname.indexOf('/instance/delete/') === 0 && eProsp(nomeDe('/instance/delete/'))) {
    const n = nomeDe('/instance/delete/');
    ESTADO.apagadas = ESTADO.apagadas || [];
    ESTADO.apagadas.push(n);
    if (!INST[n]) return naoExiste(n);
    delete INST[n];
    return json({ status: 'SUCCESS', instanceName: n });
  }

  if (url.pathname === '/instance/create') {
    ESTADO.criada = true; ESTADO.aberta = false; ESTADO.escaneios = 0;
    return json({
      instance: { instanceName: body.instanceName, status: 'created' },
      qrcode: { base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', code: '2@abc', pairingCode: 'ABCD-1234' }
    });
  }
  if (url.pathname.indexOf('/instance/connect/') === 0) {
    ESTADO.criada = true;
    return json({ base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==', code: '2@abc', pairingCode: 'ABCD-1234' });
  }
  if (url.pathname.indexOf('/instance/connectionState/') === 0) {
    // simula o usuario escaneando depois de 2 consultas
    ESTADO.escaneios++;
    if (ESTADO.escaneios >= 2) ESTADO.aberta = true;
    return json({ instance: { instanceName: 'x', state: ESTADO.aberta ? 'open' : 'connecting' } });
  }
  if (url.pathname.indexOf('/instance/logout/') === 0) {
    ESTADO.aberta = false;
    return json({ status: 'SUCCESS' });
  }
  if (url.pathname.indexOf('/instance/delete/') === 0) {
    const nome = decodeURIComponent(url.pathname.split('/instance/delete/')[1] || '');
    ESTADO.apagadas = ESTADO.apagadas || [];
    ESTADO.apagadas.push(nome);
    ESTADO.criada = false; ESTADO.aberta = false; ESTADO.escaneios = 0;
    return json({ status: 'SUCCESS', instanceName: nome });
  }
  if (url.pathname.indexOf('/webhook/set/') === 0) {
    if (!body.webhook) { res.statusCode = 400; return res.end('{"message":"formato v1"}'); }
    global.__waWebhook = { url: body.webhook ? body.webhook.url : body.url };
    // por conexao tambem (os Agentes de IA ligam o aviso em cada numero): GET /__wa-webhooks mostra, ?limpar=1 apaga
    if (global.__waWebhookFalha) return json({ status: 500, error: 'Internal Server Error' }, 500);
    (global.__waWebhooks = global.__waWebhooks || {})[decodeURIComponent(url.pathname.split('/webhook/set/')[1] || '')] = global.__waWebhook.url;
    return json({ webhook: { enabled: true, url: global.__waWebhook.url } });
  }

  // le de volta o webhook guardado (para o painel conferir)
  if (url.pathname.indexOf('/webhook/find/') === 0) {
    const g = global.__waWebhook;
    if (!g) return json({ webhook: { url: null, enabled: false, events: [] } });
    return json({ webhook: { url: g.url, enabled: true, events: ['MESSAGES_UPSERT'] } });
  }

  // AUDIO: a Evolution devolve o arquivo e o servico de transcricao devolve o texto.
  // O "audio" de mentira carrega o proprio texto: base64("AUDIO:" + o que a pessoa falou).
  if (url.pathname.indexOf('/chat/getBase64FromMediaMessage/') === 0) {
    const id = String((body.message && body.message.key && body.message.key.id) || '');
    const fala = (global.__audios || {})[id];
    if (global.__audioFalha === 'baixar' || fala === undefined) return json({ error: 'media not found' }, 404);
    return json({ base64: Buffer.from('AUDIO:' + fala, 'utf8').toString('base64'), mimetype: 'audio/ogg; codecs=opus' });
  }
  if (url.pathname === '/__audio') {             // o teste registra o que "foi dito" num audio:  POST {id, fala}
    global.__audios = global.__audios || {}; global.__audios[body.id] = body.fala; return json({ ok: true });
  }
  if (url.pathname === '/__audio-modo') { global.__audioFalha = url.searchParams.get('falha') || ''; global.__audioDemora = Number(url.searchParams.get('demora')) || 0; return json({ falha: global.__audioFalha, demora: global.__audioDemora }); }
  if (url.pathname === '/__transcricoes') return json(global.__transcricoes || []);
  if (url.pathname === '/transcricao') {
    (global.__transcricoes = global.__transcricoes || []).push({ em: Date.now(), auth: req.headers.authorization || '', tipo: req.headers['content-type'] || '' });
    if (global.__audioDemora) await new Promise(function (ok) { setTimeout(ok, global.__audioDemora); });
    if (global.__audioFalha === 'transcrever') return json({ error: { message: 'servico de transcricao fora do ar (teste)' } }, 503);
    const m = String(req._cru || '').match(/AUDIO:([^\r\n]*)/);
    return json({ text: m ? m[1] : '' });
  }
  // presenca ("digitando...")
  if (url.pathname.indexOf('/chat/sendPresence/') === 0 || url.pathname.indexOf('/chat/updatePresence/') === 0) {
    global.__waPresenca = (global.__waPresenca || []).concat([{ number: body.number, presence: body.presence, delay: body.delay, em: Date.now() }]);
    return json({ presence: body.presence || 'composing' });
  }
  if (url.pathname === '/__presencas') return json(global.__waPresenca || []);

  // ---------------- consulta de CNPJ (dois servicos publicos) ----------------
  // 11222333000181 → o primeiro servico responde
  // 11444777000161 → o primeiro cai, o reserva responde
  // 22333444000181 → empresa baixada   ·   qualquer outro → nao existe
  if (url.pathname.indexOf('/api/cnpj/v1/') === 0) {
    const n = url.pathname.split('/').pop();
    global.__cnpjChamadas = (global.__cnpjChamadas || 0) + 1;
    if (n === '11444777000161') return json({ message: 'fora do ar' }, 500);
    if (n === '11222333000181' || n === '22333444000181') return json({
      cnpj: n, razao_social: 'EMPRESA EXEMPLO LTDA', nome_fantasia: 'EXEMPLO DIGITAL',
      descricao_situacao_cadastral: n === '22333444000181' ? 'BAIXADA' : 'ATIVA',
      descricao_tipo_de_logradouro: 'AVENIDA', logradouro: 'PRESIDENTE KENNEDY', numero: '1000', complemento: 'SALA 12',
      bairro: 'GUILHERMINA', municipio: 'PRAIA GRANDE', uf: 'SP', cep: '11702200',
      ddd_telefone_1: '1333330000', email: 'CONTATO@EXEMPLO.TEST', qsa: [{ nome_socio: 'PESSOA EXEMPLO DA SILVA', qualificacao_socio: 'Sócio-Administrador' }]
    });
    return json({ message: 'CNPJ nao encontrado' }, 404);
  }
  if (url.pathname.indexOf('/cnpj2/') === 0) {
    const n = url.pathname.split('/').pop();
    if (n === '11444777000161') return json({
      razao_social: 'OUTRA EMPRESA EXEMPLO S.A.', socios: [{ nome: 'PRIMEIRA SOCIA' }, { nome: 'SEGUNDO SOCIO' }],
      estabelecimento: { nome_fantasia: null, situacao_cadastral: 'Ativa', tipo_logradouro: 'RUA', logradouro: 'DAS FLORES', numero: '55', complemento: null,
        bairro: 'CENTRO', cep: '01001000', ddd1: '11', telefone1: '40000000', email: null, cidade: { nome: 'São Paulo' }, estado: { sigla: 'SP' } }
    });
    return json({ detalhes: 'nao encontrado' }, 404);
  }

  // ---------------- Resend (e-mail) ----------------
  if (url.pathname === '/__ultimo-email') {
    return json(global.__resend || {});
  }
  // todos os e-mails enviados (para os testes da regua de contratos contarem um por um)
  if (url.pathname === '/__emails') {
    if (url.searchParams.get('limpar')) global.__emails = [];
    return json(global.__emails || []);
  }
  if (url.pathname === '/emails') {
    if (String(req.headers['authorization'] || '') !== 'Bearer chave-resend-teste') {
      res.statusCode = 401;
      return res.end(JSON.stringify({ name: 'validation_error', message: 'API key invalida' }));
    }
    if (global.__emailFalha) { res.statusCode = 500; return res.end(JSON.stringify({ name: 'internal_server_error', message: 'falha de mentira' })); }
    global.__resend = body;
    (global.__emails = global.__emails || []).push({ to: body.to, subject: body.subject, text: body.text, html: body.html, anexos: (body.attachments || []).map(function (a) { return { nome: a.filename, tamanho: String(a.content || '').length }; }), em: Date.now() });
    return json({ id: 'email-' + Math.random().toString(36).slice(2, 10) });
  }

  // ---------------- Comtele (API v4 do painel novo) ----------------
  if (url.pathname === '/__ultimo-sms') {
    return json(global.__comtele || {});
  }
  if (url.pathname === '/routes') {
    if (req.headers['x-api-key'] !== 'chave-comtele-teste') {
      res.statusCode = 401;
      return res.end(JSON.stringify({ hasError: true, message: 'Chave invalida', errors: [], totalRecords: 0 }));
    }
    return json({
      hasError: false, message: null, totalRecords: 2, errors: [],
      object: [
        { id: 11, displayName: 'Marketing', productName: 'SMS', productId: 1, farePrice: 0.1, replyFarePrice: 0 },
        { id: 17, displayName: 'Premium', productName: 'SMS', productId: 2, farePrice: 0.12, replyFarePrice: 0 }
      ]
    });
  }
  if (url.pathname === '/balance') {
    return json({ hasError: false, message: null, totalRecords: 1, errors: [], object: { balance: 50.9 } });
  }
  if (url.pathname === '/reports/messages/sent') {
    const env = global.__comtele;
    return json({
      hasError: false, message: null, totalRecords: env ? 1 : 0, errors: [],
      object: env ? [{
        id: 'cmt-1', receiver: String(env.receivers && env.receivers[0]), content: env.message,
        createdAt: '2026-07-28T03:36:20Z', sentAt: '2026-07-28T03:36:22Z',
        status: 'Entregue', statusDetails: '', route: String(env.route), tag: env.tag
      }] : []
    });
  }
  if (url.pathname === '/messages/sms/send') {
    if (req.headers['x-api-key'] !== 'chave-comtele-teste') {
      res.statusCode = 401;
      return res.end(JSON.stringify({ hasError: true, message: 'Chave invalida', errors: [], totalRecords: 0 }));
    }
    const b = body || {};
    const faltando = ['receivers', 'contactGroups', 'message', 'route', 'tag'].filter(function (k) {
      return b[k] === undefined || b[k] === null || b[k] === '';
    });
    if (faltando.length) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ hasError: true, message: 'Campos obrigatorios', errors: faltando, totalRecords: 0 }));
    }
    global.__comtele = { receivers: b.receivers, route: b.route, message: b.message, tag: b.tag };
    return json({ hasError: false, message: 'Enfileirado', totalRecords: 1, errors: [], object: { id: 'cmt-1' } });
  }

  // ---------------- Evolution ----------------
  if (url.pathname === '/__ultimo-zap') return json(global.__zap || {});
  if (url.pathname === '/__ultima-midia') return json(global.__zapMidia || {});
  if (url.pathname === '/__midias') { if (url.searchParams.get('limpar')) global.__midias = []; return json(global.__midias || []); }
  // ---------- GOOGLE CALENDAR DE MENTIRA (para os testes das Vagas) ----------
  // Guarda os compromissos na memoria. O mesmo numero de compromisso duas vezes da 409, como o Google de verdade.
  if (url.pathname === '/__google') {
    const g = global.__google = global.__google || { eventos: {}, busy: [], falha: '', pedidos: [] };
    if (url.searchParams.get('limpar')) { g.eventos = {}; g.busy = []; g.falha = ''; g.pedidos = []; g.busy_por = {}; }
    if (req.method === 'POST') { if (body.busy) g.busy = body.busy; if (body.falha !== undefined) g.falha = body.falha; if (body.busy_por) g.busy_por = body.busy_por; }
    return json(g);
  }
  if (url.pathname.indexOf('/google/') === 0) {
    const g = global.__google = global.__google || { eventos: {}, busy: [], falha: '', pedidos: [] };
    const rota = url.pathname.replace('/google', '');
    g.pedidos.push(req.method + ' ' + rota);
    if (rota === '/token') {
      if (g.falha === 'token') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: 'invalid_grant' })); }
      const forma = new URLSearchParams(req._cru || '');
      // Contas com nome (codigo "conta-XYZ"): a chave carrega o nome, para o espelho saber de quem e cada pedido
      // (assim da para ocupar a agenda de UM closer so). Sem nome, tudo continua como sempre foi.
      const nomeConta = /^conta-/.test(String(forma.get('code') || '')) ? forma.get('code') : (/^renovacao-conta-/.test(String(forma.get('refresh_token') || '')) ? forma.get('refresh_token').replace('renovacao-', '') : '');
      if (nomeConta) return json({ access_token: 'acesso-' + nomeConta + '-' + Date.now(), refresh_token: forma.get('grant_type') === 'authorization_code' ? 'renovacao-' + nomeConta : undefined, expires_in: 3600, scope: 'calendar.events calendar.freebusy' });
      return json({ access_token: 'acesso-' + Date.now(), refresh_token: forma.get('grant_type') === 'authorization_code' ? 'renovacao-de-teste' : undefined, expires_in: 3600, scope: 'calendar.events calendar.freebusy' });
    }
    if (rota === '/userinfo') { const cu = (/^Bearer acesso-(conta-[A-Za-z0-9_]+)-/.exec(String(req.headers.authorization || '')) || [])[1]; return json({ email: cu ? cu + '@exemplo.test' : 'recrutador@exemplo.test' }); }
    if (rota === '/revoke') return json({});
    if (g.falha === 'api') { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'fora do ar' } })); }
    const daConta = (/^Bearer acesso-(conta-[A-Za-z0-9_]+)-/.exec(String(req.headers.authorization || '')) || [])[1] || '';
    if (daConta && g.falha === 'api:' + daConta) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'fora do ar' } })); }
    if (rota === '/calendar/v3/freeBusy') return json({ calendars: { primary: { busy: daConta && g.busy_por && g.busy_por[daConta] ? g.busy_por[daConta] : (daConta ? [] : g.busy) } } });
    const base = '/calendar/v3/calendars/primary/events';
    if (rota === base && req.method === 'POST') {
      if (g.eventos[body.id]) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'The requested identifier already exists.' } })); }
      if (daConta) body._conta = daConta;
      if (body.conferenceData && body.conferenceData.createRequest) body.hangoutLink = 'https://meet.google.com/tst-' + String(body.id).slice(-8);
      g.eventos[body.id] = body; return json(body);
    }
    if (rota.indexOf(base + '/') === 0) {
      const id = rota.slice(base.length + 1);
      if (!g.eventos[id]) { res.writeHead(req.method === 'DELETE' ? 410 : 404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'nao existe' } })); }
      if (req.method === 'DELETE') { delete g.eventos[id]; res.writeHead(204); return res.end(); }
      g.eventos[id] = Object.assign({}, g.eventos[id], body); return json(g.eventos[id]);
    }
    res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{}');
  }
  if (url.pathname.indexOf('/message/sendMedia/') === 0) {
    global.__zapMidia = {
      instancia: decodeURIComponent(url.pathname.split('/message/sendMedia/')[1] || ''),
      number: body.number, mediatype: body.mediatype, media: body.media, caption: body.caption, fileName: body.fileName, em: Date.now()
    };
    (global.__midias = global.__midias || []).push(global.__zapMidia);
    if (global.__midias.length > 100) global.__midias.shift();
    return json({ key: { id: 'mock-midia-' + Math.random().toString(36).slice(2, 9) } });
  }
  if (url.pathname.indexOf('/message/sendText/') === 0) {
    if (global.__zapFalha) return json({ status: 500, error: 'Internal Server Error', response: { message: 'Connection Closed' } }, 500);
    global.__zap = { instancia: decodeURIComponent(url.pathname.split('/message/sendText/')[1] || ''), number: body.number, text: body.text, em: Date.now() };
    (global.__zaps = global.__zaps || []).push(global.__zap);
    if (global.__zaps.length > 400) global.__zaps.shift();
    return json({ key: { id: 'mock-' + Math.random().toString(36).slice(2, 9) } });
  }
  if (url.pathname.indexOf('/chat/whatsappNumbers/') === 0) {
    const nums = (body && body.numbers) || [];
    return json(nums.map(function (n) {
      const d = String(n);
      // Simula o numero brasileiro antigo, cadastrado no WhatsApp SEM o nono
      // digito. So para o numero de teste terminado em 88559994.
      let jid = d;
      if (/88559994$/.test(d) && d.length === 13) jid = d.slice(0, 4) + d.slice(5);
      return { exists: true, jid: jid + '@s.whatsapp.net', number: d };
    }));
  }
  if (url.pathname === '/instance/fetchInstances') {
    // chave errada: a Evolution de verdade responde 401
    if (String(req.headers.apikey || '') === 'chave-recusada-teste') return json({ status: 401, error: 'Unauthorized' }, 401);
    // a Evolution de verdade devolve o numero conectado em ownerJid
    if (global.__waForaDoAr) { res.statusCode = 502; return res.end('Bad Gateway'); }
    return json([
      { instance: { instanceName: 'start-comercial', connectionStatus: 'open', ownerJid: '5511999999999@s.whatsapp.net' } },
      { instance: { instanceName: 'start-rh', connectionStatus: 'open', ownerJid: '5513988887777@s.whatsapp.net' } }
    ].concat(Object.keys(global.__waInst || {}).map(function (n) {
      const i = global.__waInst[n];
      return { instance: { instanceName: n, connectionStatus: i.estado, ownerJid: i.numero ? i.numero + '@s.whatsapp.net' : undefined } };
    })));
  }

  // ---------------- Asaas ----------------
  // Espelho do banco. Guarda o que recebeu em __asaas para o teste
  // conferir, e obedece a __asaas_modo para simular recusa e timeout.
  if (url.pathname.indexOf('/asaas/') === 0) {
    const caminho = url.pathname.replace('/asaas', '');
    if (req.headers['access_token'] !== 'chave-asaas-de-mentira') {
      return json({ errors: [{ code: 'invalid_access_token', description: 'A chave de API fornecida é inválida' }] }, 401);
    }

    if (caminho === '/finance/balance') return json({ balance: 12345.67 });

    if (caminho === '/transfers' && req.method === 'POST') {
      const modo = global.__asaas_modo || 'ok';
      if (modo === 'recusa') {
        return json({ errors: [{ code: 'invalid_pixAddressKey', description: 'Chave Pix inválida ou não encontrada' }] }, 400);
      }
      if (modo === 'demora') {
        // nunca responde: o cliente tem que desistir sozinho
        return;
      }
      const t = {
        object: 'transfer',
        id: 'tr_' + Math.random().toString(36).slice(2, 10),
        status: modo === 'japago' ? 'DONE' : 'PENDING',
        type: 'PIX', operationType: 'PIX',
        value: body.value,
        externalReference: body.externalReference,
        transactionReceiptUrl: modo === 'japago' ? 'https://asaas.com/comprovante/x' : null,
        bankAccount: { pixAddressKey: body.pixAddressKey }
      };
      global.__asaas = Object.assign({}, body);
      const lista = global.__asaas_transfers || (global.__asaas_transfers = []);
      lista.push(t);
      return json(t);
    }

    if (caminho === '/transfers' && req.method === 'GET') {
      const ref = url.searchParams.get('externalReference');
      const todas = global.__asaas_transfers || [];
      const achadas = ref ? todas.filter(function (x) { return x.externalReference === ref; }) : todas;
      return json({ data: achadas, totalCount: achadas.length });
    }

    return json({ errors: [{ code: 'not_found', description: 'nao existe' }] }, 404);
  }

  // espiadas do teste
  if (url.pathname === '/__asaas') return json(global.__asaas || {});
  if (url.pathname === '/__asaas-modo') {
    global.__asaas_modo = url.searchParams.get('m') || 'ok';
    return json({ modo: global.__asaas_modo });
  }
  if (url.pathname === '/__asaas-limpar') {
    global.__asaas = null; global.__asaas_transfers = []; global.__asaas_modo = 'ok';
    return json({ limpo: true });
  }

  res.statusCode = 404;
  res.end('{}');
});

server.listen(54322, function () { console.log('mock servicos em http://127.0.0.1:54322'); });
