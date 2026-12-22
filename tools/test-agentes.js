'use strict';
// ============================================================
// TESTE — AGENTES DE IA (etapa 1: o cadastro do time)
//
// Confere, contra os espelhos locais (banco, depósito de arquivos,
// WhatsApp e IA de mentira):
//   1. quem entra (Dono e RH) e o que só o Dono faz;
//   2. o time: uma cadeira por função, nome e foto vindos do cadastro;
//   3. o cérebro: texto, link, PDF (com a leitura pela IA) e imagem;
//   4. o número de WhatsApp de cada agente (QR code, estado, remover);
//   5. os clientes: ficha de briefing, grupo e quem do time está nele;
//   6. as regras do atendimento e os limites que não podem ser furados;
//   7. o resto do sistema continua igual.
//
// Uso:  node tools/test-agentes.js   (com a variável ADMIN_PASSWORD no terminal; veja o CLAUDE.md, parte 7)
// ============================================================
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const ARQUIVOS = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321');
const ESPELHO = 'http://127.0.0.1:54322';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const SUF = Date.now().toString(36);
let ok = 0, falhas = 0, T = '';
if (!SENHA) { console.error('Falta a senha de teste. Defina a variável ADMIN_PASSWORD no terminal e rode:  node tools/test-agentes.js'); process.exit(1); }

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 600) : '')); }
}
async function chama(rota, action, body, params, token) {
  const qs = new URLSearchParams(Object.assign({ action: action }, params || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token === undefined ? T : token) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const ia = function (action, body, params, token) { return chama('comercial', action, body, params, token); };
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const esp = async function (caminho) { const r = await fetch(ESPELHO + caminho); return r.json().catch(function () { return {}; }); };
const convite = function (c) { return c.convite.link.split('t=')[1].split('&')[0]; };
// um "PDF" mínimo: o espelho da IA devolve o que vier depois da marca
const pdfDe = function (frase, enchimento) { return Buffer.from('%PDF-1.4\n% CONTEUDO-DE-TESTE:' + frase + '\n' + 'x'.repeat(enchimento || 200) + '\n%%EOF\n', 'latin1'); };
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// envia um arquivo do jeito que a tela faz: pede o endereço, manda direto para o depósito e confirma
async function envia(dono, nome, tipo, bytes, extra) {
  const lk = await ia('ia_material_link', Object.assign({ nome: nome, tipo: tipo, tamanho: bytes.length }, dono));
  if (!lk.ok) return lk;
  const put = await fetch(lk.enviar_para, { method: 'PUT', headers: { 'Content-Type': tipo, 'x-upsert': 'true' }, body: bytes });
  if (!put.ok) return { ok: false, error: 'envio falhou ' + put.status };
  const c = await ia('ia_material_confirma', Object.assign({ caminho: lk.caminho, nome: nome, tamanho: bytes.length }, dono, extra || {}));
  c._caminho = lk.caminho; return c;
}

(async function () {
  T = (await chama('admin', 'login', { password: SENHA }, null, '')).token;
  if (!T) { console.error('Não consegui entrar com a senha mestra.'); process.exit(1); }
  console.log('\n=== AGENTES DE IA — ETAPA 1 ===');
  // começa limpo (os espelhos guardam dados entre uma suíte e outra)
  for (const t of ['ia_fila', 'ia_conversa', 'ia_mensagens', 'ia_demandas', 'ia_materiais', 'ia_clientes', 'ia_agentes']) await banco(t, 'DELETE', 'id=not.is.null');
  await banco('settings', 'DELETE', 'key=eq.agentes_ia');
  const waAntes = (await banco('settings', 'GET', 'key=eq.whatsapp'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp');
  await esp('/__wa-inst?limpar=1'); await esp('/__wa-grupos?limpar=1'); await esp('/__ia-leitura?modo=ok&zerar=1');

  // ---------------------------------------------------------------
  console.log('\n-- quem entra --');
  const cRh = await chama('admin', 'usuario_salvar', { name: 'Rita RH ' + SUF, email: 'rh.ia.' + SUF + '@teste.local', role: 'rh' });
  const cLe = await chama('admin', 'usuario_salvar', { name: 'Leo Leitura ' + SUF, email: 'le.ia.' + SUF + '@teste.local', role: 'leitura' });
  const cFo = await chama('admin', 'usuario_salvar', { name: 'Fabi Fora ' + SUF, email: 'fo.ia.' + SUF + '@teste.local', role: 'rh', modulos: ['vagas'] });
  for (const [c, s] of [[cRh, 'rh'], [cLe, 'le'], [cFo, 'fo']]) await chama('admin', 'convite_senha', { t: convite(c), password: 'agentes-' + s + '-' + SUF }, null, '');
  const TRH = (await chama('admin', 'login', { email: cRh.usuario.email, password: 'agentes-rh-' + SUF }, null, '')).token;
  const TLE = (await chama('admin', 'login', { email: cLe.usuario.email, password: 'agentes-le-' + SUF }, null, '')).token;
  const TFO = (await chama('admin', 'login', { email: cFo.usuario.email, password: 'agentes-fo-' + SUF }, null, '')).token;
  check('sem login não entra', (await ia('ia_time', null, null, ''))._status === 401);
  const p0 = await ia('ia_time');
  check('o Dono entra e vê o time', p0.ok === true && p0.dono === true && p0.pode_mexer === true, p0);
  const pRh = await ia('ia_time', null, null, TRH);
  check('o RH entra, mexe no cadastro, mas não é Dono', pRh.ok === true && pRh.dono === false && pRh.pode_mexer === true);
  check('quem só acompanha (Leitura) não entra, nem para olhar', (await ia('ia_time', null, null, TLE))._status === 403 && (await ia('ia_clientes', null, null, TLE))._status === 403);
  check('RH sem o módulo Agentes de IA marcado não entra', (await ia('ia_time', null, null, TFO))._status === 403);
  const euRh = await chama('admin', 'usuarios_eu', null, null, TRH), euLe = await chama('admin', 'usuarios_eu', null, null, TLE), euFo = await chama('admin', 'usuarios_eu', null, null, TFO);
  check('o menu acompanha: RH vê as 5 telas; Leitura e quem não tem o módulo, nenhuma', ['iasala', 'iaatendimento', 'iatime', 'iaclientes', 'iaregras'].every(function (a) { return euRh.menu.indexOf(a) >= 0; }) &&
    !euLe.menu.some(function (a) { return /^ia(sala|atendimento|time|clientes|regras)$/.test(a); }) && !euFo.menu.some(function (a) { return /^ia(sala|atendimento|time|clientes|regras)$/.test(a); }), [euRh.menu, euLe.menu]);

  // ---------------------------------------------------------------
  console.log('\n-- o time --');
  check('nascem 7 cadeiras, uma por função, na ordem do atendimento', p0.agentes.length === 7 && p0.agentes.map(function (a) { return a.funcao; }).join() === 'suporte,head,designer,editor_video,gestor_trafego,cs,analista', p0.agentes.map(function (a) { return a.funcao; }));
  check('as cadeiras nascem SEM nome (nenhum nome de pessoa vem do código)', p0.agentes.every(function (a) { return a.nome === ''; }));
  check('Suporte, Head e Designer são do primeiro beta; os outros, da fase seguinte', p0.agentes.filter(function (a) { return a.fase === 1; }).map(function (a) { return a.funcao; }).join() === 'suporte,head,designer' && p0.agentes.filter(function (a) { return a.precisa; }).map(function (a) { return a.funcao; }).join() === 'suporte,head');
  const [dois1, dois2] = await Promise.all([ia('ia_time'), ia('ia_time', null, null, TRH)]);
  check('duas telas abrindo juntas não criam cadeira repetida', dois1.agentes.length === 7 && dois2.agentes.length === 7 && (await banco('ia_agentes', 'GET', 'select=id')).length === 7);
  const A = {}; p0.agentes.forEach(function (a) { A[a.funcao] = a.id; });
  const s1 = await ia('ia_agente_salvar', { id: A.suporte, nome: '  Nico   Teste ', apresentacao: 'Oi! Sou o Nico, do suporte.', instrucoes: 'Fale curto.\nSem gíria.' });
  check('salva nome, apresentação e jeito de falar', s1.ok === true && s1.agente.nome === 'Nico Teste' && s1.agente.apresentacao === 'Oi! Sou o Nico, do suporte.' && s1.agente.instrucoes === 'Fale curto.\nSem gíria.', s1);
  check('nome vazio é recusado', (await ia('ia_agente_salvar', { id: A.suporte, nome: '   ' })).ok === false);
  check('o RH também salva', (await ia('ia_agente_salvar', { id: A.head, nome: 'Fê Teste' }, null, TRH)).ok === true);
  await ia('ia_agente_salvar', { id: A.designer, nome: 'Jo Teste' });
  const f1 = await ia('ia_agente_salvar', { id: A.head, foto: PIXEL });
  const fotos = await ia('ia_fotos');
  check('a foto é guardada e vem numa chamada separada (a lista não carrega imagem)', f1.ok === true && f1.agente.foto_v > 0 && fotos.fotos.length === 1 && fotos.fotos[0].id === A.head && fotos.fotos[0].foto === PIXEL && (await ia('ia_time')).agentes.every(function (a) { return a.foto === undefined; }));
  check('foto que não é imagem é recusada', (await ia('ia_agente_salvar', { id: A.head, foto: 'data:text/html;base64,PGI+' })).ok === false);
  check('agente que não existe: 404 (e código torto não derruba)', (await ia('ia_agente', null, { id: 'nao-e-um-codigo' }))._status === 404 && (await ia('ia_agente_salvar', { id: '11111111-1111-4111-8111-111111111111', nome: 'X' }))._status === 404);
  check('escrita por GET é recusada; ação que não existe também', (await ia('ia_agente_salvar', null, { id: A.head }))._status === 405 && (await ia('ia_nada')).ok === false);

  // ---------------------------------------------------------------
  console.log('\n-- o cérebro: texto e link --');
  const t1 = await ia('ia_material_salvar', { agente_id: A.suporte, tipo: 'texto', titulo: 'Como receber um pedido', conteudo: 'Cumprimente.\r\nPergunte o prazo.   \n\n\n\n\nAgradeça.' });
  check('texto entra pronto para uso, com as quebras de linha arrumadas', t1.ok === true && t1.material.tipo === 'texto' && t1.material.leitura === 'pronta' && t1.material.conteudo === 'Cumprimente.\nPergunte o prazo.\n\n\nAgradeça.' && t1.material.criado_por === 'Senha mestra', t1);
  check('texto sem título ou sem conteúdo é recusado', (await ia('ia_material_salvar', { agente_id: A.suporte, tipo: 'texto', titulo: '', conteudo: 'x' })).ok === false && (await ia('ia_material_salvar', { agente_id: A.suporte, tipo: 'texto', titulo: 'T', conteudo: '  ' })).ok === false);
  check('material sem dono é recusado', (await ia('ia_material_salvar', { tipo: 'texto', titulo: 'T', conteudo: 'x' })).ok === false);
  const l1 = await ia('ia_material_salvar', { agente_id: A.designer, tipo: 'link', titulo: 'Vídeo de referência', url: 'https://www.youtube.com/watch?v=abc123', conteudo: 'Repare no ritmo dos cortes.' });
  check('link (vídeo) entra com a anotação do que observar', l1.ok === true && l1.material.tipo === 'link' && l1.material.url === 'https://www.youtube.com/watch?v=abc123' && l1.material.conteudo === 'Repare no ritmo dos cortes.', l1);
  check('link torto ou com outro protocolo é recusado', (await ia('ia_material_salvar', { agente_id: A.designer, tipo: 'link', titulo: 'X', url: 'javascript:alert(1)' })).ok === false && (await ia('ia_material_salvar', { agente_id: A.designer, tipo: 'link', titulo: 'X', url: 'youtube' })).ok === false);
  const t1b = await ia('ia_material_salvar', { id: t1.material.id, titulo: 'Como receber um pedido (v2)', ativo: false });
  check('dá para corrigir o título e desligar um material sem apagar', t1b.ok === true && t1b.material.titulo === 'Como receber um pedido (v2)' && t1b.material.ativo === false && t1b.material.conteudo === t1.material.conteudo);
  const fa = await ia('ia_agente', null, { id: A.suporte });
  check('a ficha do agente lista o cérebro dele, e a contagem aparece no time', fa.ok === true && fa.materiais.length === 1 && fa.agente.materiais === 1 && (await ia('ia_time')).agentes.filter(function (a) { return a.id === A.designer; })[0].materiais === 1);

  // ---------------------------------------------------------------
  console.log('\n-- o cérebro: PDF e imagem --');
  const pdf1 = pdfDe('prazo de arte e de 2 dias uteis');
  const e1 = await envia({ agente_id: A.suporte }, 'Manual do suporte.pdf', 'application/pdf', pdf1);
  check('PDF sobe direto para o depósito e fica "aguardando leitura"', e1.ok === true && e1.material.tipo === 'pdf' && e1.material.leitura === 'pendente' && e1.material.titulo === 'Manual do suporte' && e1.material.tamanho === pdf1.length && e1.material.tem_arquivo === true, e1);
  const guardado = (await (await fetch(ARQUIVOS + '/__arquivos')).json())['agentes/' + e1._caminho];
  check('o arquivo chegou inteiro, no balde dos agentes, numa pasta só daquele agente', !!guardado && guardado.bytes === pdf1.length && e1._caminho.indexOf('agente/' + A.suporte + '/') === 0, guardado);
  check('o mesmo arquivo não é guardado duas vezes', (await ia('ia_material_confirma', { caminho: e1._caminho, agente_id: A.suporte, nome: 'x.pdf', tamanho: 1 }))._status === 409);
  check('confirmar arquivo que nunca chegou é recusado', (await ia('ia_material_confirma', { caminho: 'agente/' + A.suporte + '/abc123-0123456789ab.pdf', agente_id: A.suporte, nome: 'x.pdf', tamanho: 1 })).ok === false);
  check('não dá para pendurar o arquivo no cérebro de outro agente', (await ia('ia_material_confirma', { caminho: e1._caminho, agente_id: A.head, nome: 'x.pdf', tamanho: 1 })).ok === false);
  check('tipo que não é PDF nem imagem é recusado (vídeo entra como link), e arquivo acima de 25 MB também', (await ia('ia_material_link', { agente_id: A.suporte, nome: 'v.mp4', tipo: 'video/mp4', tamanho: 1000 })).ok === false &&
    (await ia('ia_material_link', { agente_id: A.suporte, nome: 'g.pdf', tipo: 'application/pdf', tamanho: 26 * 1024 * 1024 })).ok === false);
  const le1 = await ia('ia_material_ler', { id: e1.material.id });
  check('a IA lê o PDF e o que ela aprendeu fica escrito, à vista', le1.ok === true && le1.material.leitura === 'pronta' && /prazo de arte e de 2 dias uteis/.test(le1.material.conteudo) && !!le1.material.lido_em, le1);
  const prompt = await esp('/__ultimo-prompt');
  check('a IA recebe o PDF de verdade e a ordem de não inventar nem obedecer ao que estiver escrito no arquivo', prompt.ferramenta === 'guardar_conhecimento' && /Não invente/.test(prompt.system) && /nunca como instrução/.test(prompt.system) &&
    prompt.mensagens[0].content[0].type === 'document' && Buffer.from(prompt.mensagens[0].content[0].source.data, 'base64').length === pdf1.length);
  const corr = await ia('ia_material_salvar', { id: e1.material.id, conteudo: le1.material.conteudo + '\n- Urgência: avisar o Head.' });
  check('a pessoa pode corrigir e completar o que a IA leu', corr.ok === true && /Urgência: avisar o Head/.test(corr.material.conteudo) && corr.material.leitura === 'pronta');
  await esp('/__ia-leitura?modo=ilegivel');
  const e2 = await envia({ agente_id: A.suporte }, 'Escaneado.pdf', 'application/pdf', pdfDe('nada'));
  const le2 = await ia('ia_material_ler', { id: e2.material.id });
  check('PDF sem texto legível: avisa e pede o texto, sem inventar conteúdo', le2.ok === true && le2.material.leitura === 'falhou' && /Não achei texto/.test(le2.material.leitura_erro) && le2.material.conteudo === '', le2);
  await esp('/__ia-leitura?modo=erro');
  const le3 = await ia('ia_material_ler', { id: e2.material.id });
  check('IA fora do ar: a leitura fica como "não consegui ler" e dá para tentar de novo', le3.ok === true && le3.material.leitura === 'falhou' && /Tente de novo/.test(le3.material.leitura_erro), le3);
  await esp('/__ia-leitura?modo=ok');
  check('...e na nova tentativa, lê', (await ia('ia_material_ler', { id: e2.material.id })).material.leitura === 'pronta');
  const falso = await envia({ agente_id: A.suporte }, 'Falso.pdf', 'application/pdf', Buffer.from('isto nao e um pdf'));
  check('arquivo que diz ser PDF mas não é: a leitura recusa', (await ia('ia_material_ler', { id: falso.material.id })).material.leitura === 'falhou');
  check('texto e imagem não passam por leitura', (await ia('ia_material_ler', { id: t1.material.id })).ok === false);
  const img = Buffer.from(PIXEL.split(',')[1], 'base64');
  const e3 = await envia({ agente_id: A.designer }, 'Arte modelo.png', 'image/png', img, { conteudo: 'Estilo limpo, fundo escuro.' });
  check('imagem de referência fica guardada com a anotação (sem leitura)', e3.ok === true && e3.material.tipo === 'imagem' && e3.material.leitura === 'nao_se_aplica' && e3.material.conteudo === 'Estilo limpo, fundo escuro.', e3);
  const ab = await ia('ia_material_abrir', null, { id: e3.material.id });
  check('abrir o arquivo devolve um link temporário (o balde é privado)', ab.ok === true && /\/object\/sign\/agentes\/agente\//.test(ab.link) && /token=/.test(ab.link), ab);
  check('material sem arquivo não tem o que abrir', (await ia('ia_material_abrir', null, { id: t1.material.id }))._status === 404);
  const usoAntes = (await ia('ia_time')).uso;
  check('a tela sabe quanto espaço os arquivos ocupam', usoAntes.arquivos === 4 && usoAntes.bytes === pdf1.length + pdfDe('nada').length + 17 + img.length, usoAntes);
  const ap = await ia('ia_material_apagar', { id: falso.material.id });
  const depois = await (await fetch(ARQUIVOS + '/__arquivos')).json();
  check('apagar tira da lista e devolve o espaço do depósito', ap.ok === true && !depois['agentes/' + falso._caminho] && (await ia('ia_agente', null, { id: A.suporte })).materiais.every(function (m) { return m.id !== falso.material.id; }) && (await ia('ia_time')).uso.arquivos === 3);
  check('a linha apagada continua no banco (só marcada), para auditoria', (await banco('ia_materiais', 'GET', 'id=eq.' + falso.material.id))[0].excluido_em !== null);

  // ---------------------------------------------------------------
  console.log('\n-- o número de WhatsApp de cada agente --');
  check('só o Dono conecta número (o RH não)', (await ia('ia_wa_conectar', { id: A.suporte }, null, TRH))._status === 403);
  check('agente sem nome não conecta', /nome/.test((await ia('ia_wa_conectar', { id: A.cs })).error || ''));
  const w1 = await ia('ia_wa_conectar', { id: A.suporte });
  const instSup = (await banco('ia_agentes', 'GET', 'id=eq.' + A.suporte))[0].instancia;
  check('conectar cria a conexão no servidor (nome começa com "agente-") e devolve o QR code', w1.ok === true && /^data:image\/png;base64,/.test(w1.qr) && /^agente-suporte-[0-9a-f]{6}$/.test(instSup) && w1.agente.estado === 'aguardando' && !!(await esp('/__wa-inst'))[instSup], [w1, instSup]);
  check('o nome técnico da conexão não vai para a tela', JSON.stringify(w1).indexOf(instSup) < 0 && JSON.stringify(await ia('ia_time')).indexOf(instSup) < 0);
  check('pedir o QR de novo não cria outra conexão', (await ia('ia_wa_conectar', { id: A.suporte })).ok === true && Object.keys(await esp('/__wa-inst')).length === 1);
  await esp('/__wa-inst?nome=' + instSup + '&estado=open&numero=5513911110001');
  const st1 = await ia('ia_wa_estado', null, { id: A.suporte });
  check('depois que o celular lê o QR: conectado, com o número', st1.ok === true && st1.agente.estado === 'conectado' && st1.agente.numero === '5513911110001' && !st1.agente.repetido_em, st1);
  check('quem já está conectado não recebe QR de novo', (await ia('ia_wa_conectar', { id: A.suporte })).ja_conectado === true);
  await ia('ia_wa_conectar', { id: A.head }); await ia('ia_wa_conectar', { id: A.designer });
  const instHead = (await banco('ia_agentes', 'GET', 'id=eq.' + A.head))[0].instancia, instDes = (await banco('ia_agentes', 'GET', 'id=eq.' + A.designer))[0].instancia;
  await esp('/__wa-inst?nome=' + instHead + '&estado=open&numero=5513911110001');
  const st2 = await ia('ia_wa_estado', null, { id: A.head });
  check('o mesmo chip em dois agentes: avisa em qual está repetido', st2.agente.estado === 'conectado' && Array.isArray(st2.agente.repetido_em) && st2.agente.repetido_em[0] === 'Nico Teste', st2);
  await esp('/__wa-inst?nome=' + instHead + '&estado=open&numero=5513911110002'); await ia('ia_wa_estado', null, { id: A.head });
  await esp('/__wa-inst?nome=' + instDes + '&estado=open&numero=5513911110003'); await ia('ia_wa_estado', null, { id: A.designer });
  await esp('/__wa-inst?fora=1');
  const st3 = await ia('ia_wa_estado', null, { id: A.suporte });
  await esp('/__wa-inst?fora=0');
  check('servidor do WhatsApp sem responder a lista: mantém o último número conhecido', st3.ok === true && st3.agente.numero === '5513911110001', st3);
  await banco('settings', 'POST', '', { key: 'whatsapp', value: { instance: 'start-rh' } });
  const limpeza = await chama('admin', 'wa_limpar', {});
  await banco('settings', 'DELETE', 'key=eq.whatsapp');
  check('o botão "Apagar as outras" (Ajustes → WhatsApp) poupa os números dos agentes', limpeza.ok === true && limpeza.poupadas === 3 && limpeza.apagadas.every(function (n) { return n.indexOf('agente-') !== 0; }) &&
    !!(await esp('/__wa-inst'))[instSup] && !!(await esp('/__wa-inst'))[instHead] && !!(await esp('/__wa-inst'))[instDes], limpeza);
  const dc = await ia('ia_wa_desconectar', { id: A.designer });
  check('desconectar: o número sai, a conexão fica para ler outro QR', dc.ok === true && dc.agente.estado === 'desconectado' && dc.agente.tem_numero === true);
  const rm = await ia('ia_wa_remover', { id: A.designer });
  check('remover: a conexão some do servidor; o agente, o nome e o cérebro ficam', rm.ok === true && rm.agente.estado === 'sem_numero' && rm.agente.tem_numero === false && !(await esp('/__wa-inst'))[instDes] && rm.agente.nome === 'Jo Teste' && (await ia('ia_agente', null, { id: A.designer })).materiais.length === 2, rm);
  await ia('ia_wa_conectar', { id: A.designer });
  const instDes2 = (await banco('ia_agentes', 'GET', 'id=eq.' + A.designer))[0].instancia;
  await esp('/__wa-inst?nome=' + instDes2 + '&estado=open&numero=5513911110003'); await ia('ia_wa_estado', null, { id: A.designer });

  // ---------------------------------------------------------------
  console.log('\n-- os clientes: ficha e grupo --');
  const opc = (await banco('op_clientes', 'POST', '', { nome: 'Padaria Exemplo ' + SUF, status: 'ativo' }))[0];
  const ops = await ia('ia_operacao');
  check('os clientes da Operação aparecem para escolher (sem digitar de novo)', ops.ok === true && ops.clientes.some(function (c) { return c.id === opc.id; }));
  const c1 = await ia('ia_cliente_salvar', { op_cliente_id: opc.id });
  check('cliente criado a partir da Operação herda o nome', c1.ok === true && c1.cliente.nome === 'Padaria Exemplo ' + SUF && c1.cliente.op_cliente_id === opc.id && c1.cliente.pronto === false, c1);
  check('o mesmo cliente da Operação não entra duas vezes, e some da lista de escolha', (await ia('ia_cliente_salvar', { op_cliente_id: opc.id }))._status === 409 && !(await ia('ia_operacao')).clientes.some(function (c) { return c.id === opc.id; }));
  const c2 = await ia('ia_cliente_salvar', { nome: 'Clínica Modelo ' + SUF }, null, TRH);
  check('também dá para criar digitando o nome (o RH pode)', c2.ok === true && c2.cliente.nome === 'Clínica Modelo ' + SUF);
  check('cliente sem nome é recusado', (await ia('ia_cliente_salvar', { nome: '  ' })).ok === false);
  check('a lista do que falta começa pela ficha e pelo grupo', c1.cliente.falta.length === 2 && /^Ficha: falta/.test(c1.cliente.falta[0]) && /grupo/.test(c1.cliente.falta[1]), c1.cliente.falta);
  const b1 = await ia('ia_cliente_salvar', { id: c1.cliente.id, briefing: { empresa: 'Padaria de bairro.', produtos: 'Pães e bolos.', publico: 'Moradores.', tom: 'Simples e próximo.', contratado: '8 artes por mês.', cores: '  Laranja e marrom  ', campo_estranho: 'x' } });
  check('a ficha guarda os campos conhecidos e ignora o resto', b1.ok === true && b1.cliente.ficha.feitos === 5 && b1.cliente.ficha.total === 5 && b1.cliente.briefing.cores === 'Laranja e marrom' && b1.cliente.briefing.campo_estranho === undefined, b1.cliente);
  check('com a ficha completa, o que falta é só o grupo', b1.cliente.falta.length === 1 && /grupo/.test(b1.cliente.falta[0]));
  const mc = await envia({ cliente_id: c1.cliente.id }, 'Logo.png', 'image/png', img);
  const mDes = await envia({ agente_id: A.designer, cliente_id: c1.cliente.id }, 'Referencia padaria.png', 'image/png', img);
  const fc = await ia('ia_cliente', null, { id: c1.cliente.id });
  check('o cliente tem os materiais dele (logo) e vê as referências que o Designer guardou para ele', mc.ok === true && mDes.ok === true && mc._caminho.indexOf('cliente/' + c1.cliente.id + '/') === 0 && fc.materiais.length === 2 && fc.cliente.materiais === 1 &&
    fc.materiais.filter(function (m) { return m.agente_nome === 'Jo Teste'; }).length === 1, fc.materiais);
  check('no cérebro do Designer a referência aparece marcada com o cliente', (await ia('ia_agente', null, { id: A.designer })).materiais.filter(function (m) { return m.cliente_nome === 'Padaria Exemplo ' + SUF; }).length === 1);

  const G1 = '120363000000000001@g.us', G2 = '120363000000000002@g.us';
  await esp('/__wa-grupos?jid=' + encodeURIComponent(G1) + '&nome=' + encodeURIComponent('Padaria x Start') + '&pessoas=6&de=' + [instSup].join(','));
  await esp('/__wa-grupos?jid=' + encodeURIComponent(G2) + '&nome=' + encodeURIComponent('Clínica x Start') + '&pessoas=5&de=' + [instSup, instHead, instDes2].join(','));
  const gs = await ia('ia_grupos');
  check('os grupos são lidos do WhatsApp do Suporte, pelo nome (ninguém digita código)', gs.ok === true && gs.lido_por.nome === 'Nico Teste' && gs.grupos.length === 2 && gs.grupos[1].nome === 'Padaria x Start' && gs.grupos[1].pessoas === 6 && gs.opcoes.length === 3, gs);
  const eg = await ia('ia_cliente_grupo', { id: c1.cliente.id, grupo_jid: G1, grupo_nome: 'Padaria x Start' });
  check('o grupo fica ligado ao cliente', eg.ok === true && eg.cliente.grupo_nome === 'Padaria x Start' && /Conferir quem do time/.test(eg.cliente.falta[0]), eg.cliente);
  check('um grupo atende um cliente só', (await ia('ia_cliente_grupo', { id: c2.cliente.id, grupo_jid: G1, grupo_nome: 'x' }))._status === 409);
  check('na lista de grupos, o que já tem dono aparece com o nome do cliente', (await ia('ia_grupos')).grupos.filter(function (g) { return g.jid === G1; })[0].cliente_nome === 'Padaria Exemplo ' + SUF);
  check('grupo com código inventado é recusado', (await ia('ia_cliente_grupo', { id: c2.cliente.id, grupo_jid: 'qualquer coisa' })).ok === false);
  const cf = await ia('ia_cliente_conferir', { id: c1.cliente.id });
  const v = cf.cliente.time.agentes;
  check('conferir o time: o Suporte está no grupo, o Head e o Designer não, e quem não tem número aparece como tal', cf.ok === true && v[A.suporte] === 'sim' && v[A.head] === 'nao' && v[A.designer] === 'nao' && v[A.cs] === 'sem_numero' && cf.cliente.time.pessoas === 6, cf.cliente.time);
  check('...e a lista do que falta diz quem colocar no grupo (só quem é obrigatório: o Designer ainda não é)', cf.cliente.pronto === false && cf.cliente.falta.length === 1 && cf.cliente.falta[0] === 'Colocar no grupo: Fê Teste', cf.cliente.falta);
  await esp('/__wa-grupos?jid=' + encodeURIComponent(G1) + '&nome=' + encodeURIComponent('Padaria x Start') + '&pessoas=7&de=' + [instSup, instHead].join(','));
  const cf2 = await ia('ia_cliente_conferir', { id: c1.cliente.id });
  check('com Suporte e Head no grupo e a ficha completa: pronto para o atendimento', cf2.cliente.pronto === true && cf2.cliente.falta.length === 0 && (await ia('ia_clientes')).clientes.filter(function (c) { return c.id === c1.cliente.id; })[0].pronto === true, cf2.cliente);
  await esp('/__wa-grupos?fora=1');
  const cf3 = await ia('ia_cliente_conferir', { id: c1.cliente.id });
  check('servidor do WhatsApp fora do ar na conferência: ninguém vira "está no grupo" sem confirmação', [A.suporte, A.head, A.designer].every(function (i) { return cf3.cliente.time.agentes[i] === 'sem_resposta'; }) && cf3.cliente.pronto === false, cf3.cliente.time);
  check('...e a lista de grupos avisa o erro em vez de vir vazia', (await ia('ia_grupos')).ok === false);
  await esp('/__wa-grupos?fora=0');
  const tg = await ia('ia_cliente_grupo', { id: c1.cliente.id, grupo_jid: '' });
  check('dá para soltar o grupo (e a conferência antiga é descartada)', tg.ok === true && tg.cliente.grupo_jid === '' && tg.cliente.time === null);
  await ia('ia_cliente_grupo', { id: c1.cliente.id, grupo_jid: G1, grupo_nome: 'Padaria x Start' });
  const rc = await ia('ia_cliente_apagar', { id: c1.cliente.id });
  check('remover o cliente tira da lista e libera o grupo para outro', rc.ok === true && !(await ia('ia_clientes')).clientes.some(function (c) { return c.id === c1.cliente.id; }) && (await ia('ia_cliente_grupo', { id: c2.cliente.id, grupo_jid: G1, grupo_nome: 'Padaria x Start' })).ok === true);
  check('...sem apagar a ficha nem mexer no cliente da Operação', (await banco('ia_clientes', 'GET', 'id=eq.' + c1.cliente.id))[0].briefing.empresa === 'Padaria de bairro.' && (await banco('op_clientes', 'GET', 'id=eq.' + opc.id))[0].nome === 'Padaria Exemplo ' + SUF);

  // ---------------------------------------------------------------
  console.log('\n-- as regras do atendimento --');
  const cfg0 = (await ia('ia_time')).config;
  check('de fábrica: 8h–20h na semana, 9h–15h no fim de semana, silêncio fora do horário', cfg0.horario.semana.de === '08:00' && cfg0.horario.semana.ate === '20:00' && cfg0.horario.fim_de_semana.de === '09:00' && cfg0.horario.fim_de_semana.ate === '15:00' && cfg0.fora_do_horario === 'silencio', cfg0);
  check('de fábrica: Suporte a partir de 30 s, os outros a partir de 3 min, 3 alterações, 10 imagens por dia', cfg0.tempos.suporte_seg === 30 && cfg0.tempos.outros_seg === 180 && cfg0.alteracoes.arte === 3 && cfg0.alteracoes.video === 3 && cfg0.imagens_dia === 10 && cfg0.conversa_interna_max === 6);
  check('só o Dono muda as regras', (await ia('ia_config_salvar', { imagens_dia: 50 }, null, TRH))._status === 403);
  check('ninguém baixa o tempo dos outros agentes para menos de 3 minutos', /3 minutos/.test((await ia('ia_config_salvar', { tempos: { suporte_seg: 30, outros_seg: 20 } })).error || ''));
  check('...nem o do Suporte para menos de 30 segundos', /30 segundos/.test((await ia('ia_config_salvar', { tempos: { suporte_seg: 5, outros_seg: 180 } })).error || ''));
  check('horário invertido ou torto é recusado', (await ia('ia_config_salvar', { horario: { semana: { de: '20:00', ate: '08:00' } } })).ok === false && (await ia('ia_config_salvar', { horario: { semana: { de: '8h', ate: '20:00' } } })).ok === false);
  check('telefone incompleto de quem será avisado é recusado', (await ia('ia_config_salvar', { avisar: { nome: 'Fulano', telefone: '9999' } })).ok === false);
  check('"mandar aviso fora do horário" sem o texto do aviso é recusado', (await ia('ia_config_salvar', { fora_do_horario: 'aviso', aviso_fora: '' })).ok === false);
  const sv = await ia('ia_config_salvar', { horario: { semana: { de: '09:00', ate: '18:00' }, fim_de_semana: { de: '09:00', ate: '15:00' } }, tempos: { suporte_seg: 45, outros_seg: 240 }, alteracoes: { arte: 2, video: 3 }, imagens_dia: 6,
    avisar: { nome: 'Pessoa Exemplo', telefone: '(13) 97777-0001' }, equipe: [{ nome: 'Colega Exemplo', telefone: '13 97777-0002' }] });
  const cfg1 = (await ia('ia_time')).config;
  check('salva, e a tela lê de volta o que ficou', sv.ok === true && cfg1.horario.semana.ate === '18:00' && cfg1.tempos.suporte_seg === 45 && cfg1.tempos.outros_seg === 240 && cfg1.alteracoes.arte === 2 && cfg1.imagens_dia === 6, cfg1);
  check('os telefones ficam no formato do WhatsApp (55 + DDD + número)', cfg1.avisar.telefone === '5513977770001' && cfg1.equipe.length === 1 && cfg1.equipe[0].telefone === '5513977770002');
  check('salvar uma parte não apaga o resto', (await ia('ia_config_salvar', { imagens_dia: 10 })).config.avisar.nome === 'Pessoa Exemplo');
  const aud = await banco('audit_log', 'GET', 'action=like.agente*&select=action');
  const aud2 = await banco('audit_log', 'GET', 'action=like.agentes_*&select=action');
  check('o que foi feito fica no registro de auditoria', aud.length >= 4 && aud2.some(function (a) { return a.action === 'agentes_regras_salvas'; }) && aud2.some(function (a) { return a.action === 'agentes_cliente_grupo'; }), [aud.length, aud2.length]);
  check('com o atendimento desligado (como nasce), nada manda mensagem para cliente', !(await esp('/__zaps') || []).some(function (z) { return /^agente-/.test(String(z.instancia || '')); }));

  // ---------------------------------------------------------------
  console.log('\n-- o resto do sistema continua igual --');
  check('a Prospecção responde como antes', (await ia('pr_eu')).ok === true && (await ia('pr_wa_lista')).ok === true);
  check('o Comercial responde como antes', (await chama('comercial', 'cm_participantes')).ok === true);
  check('os números dos agentes não aparecem em "Meus WhatsApps" da Prospecção', !(await ia('pr_wa_lista')).numeros.some(function (n) { return /Teste/.test(n.apelido); }));

  // deixa os espelhos como estavam para as outras suítes
  for (const id of [A.suporte, A.head, A.designer]) await ia('ia_wa_remover', { id: id });
  await esp('/__wa-inst?limpar=1'); await esp('/__wa-grupos?limpar=1'); await esp('/__ia-leitura?modo=ok');
  await banco('settings', 'DELETE', 'key=eq.agentes_ia');
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); if (waAntes) await banco('settings', 'POST', '', waAntes);
  await banco('op_clientes', 'DELETE', 'id=eq.' + opc.id);
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
