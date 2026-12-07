'use strict';
// ============================================================
// TESTE — CONTRATOS E ASSINATURA ELETRÔNICA PRÓPRIA
//
// A cadeia inteira no servidor: modelo → gerar → assinaturas
// internas autorizadas → link → código (OTP) → cliente assina →
// concluído → PDF → verificação. E as travas em volta.
//
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-contratos.js
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const ct = require('../api/_lib/contratos.js');
const pdf = require('../api/_lib/pdf.js');
const perms = require('../api/_lib/perms.js');
let ok = 0, falhas = 0;
if (!SENHA) { console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-contratos.js'); process.exit(1); }
function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 400) : '')); }
}
async function chama(rota, action, body, token, params) {
  const cab = { 'Content-Type': 'application/json', 'User-Agent': 'teste-contratos' };
  if (token) cab.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api/' + rota + '?' + new URLSearchParams(Object.assign({ action: action }, params || {})), { method: body ? 'POST' : 'GET', headers: cab, body: body ? JSON.stringify(body) : undefined });
  if ((r.headers.get('content-type') || '').indexOf('pdf') >= 0) return { ok: true, pdf: Buffer.from(await r.arrayBuffer()), _status: r.status };
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const adm = (a, b, t) => chama('admin', a, b, t);
const cm = (a, b, t, p) => chama('comercial', a, b, t, p);
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const ultimoEmail = async () => (await (await fetch('http://127.0.0.1:54322/__ultimo-email')).json());
const idem = () => crypto.randomUUID();
const TABELAS = ['ct_eventos', 'ct_assinaturas', 'ct_contratos', 'ct_autorizacoes', 'ct_signatarios', 'ct_modelos', 'ct_bonus', 'meta_lancamentos', 'cm_reunioes', 'cm_leads', 'gm_time'];

(async function () {
  console.log('\n=== CONTRATOS E ASSINATURA ELETRÔNICA ===\n');
  const SUF = Date.now().toString(36), SEN = 'SenhaForte' + SUF + '9';
  for (const x of (await banco('panel_users', 'GET', 'select=id,email'))) if (/\.test$/.test(String(x.email || ''))) await banco('panel_users', 'DELETE', 'id=eq.' + x.id);
  for (const t of TABELAS) for (const x of (await banco(t, 'GET', 'select=id'))) await banco(t, 'DELETE', 'id=eq.' + x.id);
  for (const x of (await banco('collaborators', 'GET', 'select=id,email'))) if (/^ct\..*@start\.test$/.test(String(x.email || ''))) await banco('collaborators', 'DELETE', 'id=eq.' + x.id);
  await banco('settings', 'DELETE', 'key=eq.contratos');

  console.log('-- as peças, sozinhas --');
  const pr = ct.preenche('Contrato de {{servico}} com {{ cliente_nome }}, valor {{valor}}. {{observacoes}}', { servico: 'Assessoria', cliente_nome: 'XYZ', valor: 'R$ 3.500,00' });
  check('os {{campos}} do modelo sao trocados pelos dados', pr.texto === 'Contrato de Assessoria com XYZ, valor R$ 3.500,00. ' && pr.faltando.join() === 'observacoes', pr);
  check('mudar UMA letra do documento muda o hash inteiro', ct.sha256('Contrato A') !== ct.sha256('Contrato B') && ct.sha256('Contrato A') === ct.sha256('Contrato A') && ct.sha256('x').length === 64);
  const p1 = pdf.gera([{ t: 'h1', x: 'Título — ação' }, { t: 'p', x: 'Cláusula 1ª. '.repeat(300) }], { rodape: 'CTR' }), p2 = pdf.gera([{ t: 'h1', x: 'Título — ação' }, { t: 'p', x: 'Cláusula 1ª. '.repeat(300) }], { rodape: 'CTR' });
  check('o gerador de PDF e do servidor, sem biblioteca, e o mesmo conteudo da o MESMO arquivo', p1.slice(0, 5).toString() === '%PDF-' && p1.equals(p2) && /%%EOF\s*$/.test(p1.slice(-8).toString()) && p1.length > 1500);
  check('telefone e e-mail aparecem mascarados para o publico', ct.mascaraFone('13999990000') === '(13) *****-0000' && ct.mascaraEmail('contato@exemplo.test') === 'co***@exemplo.test');

  console.log('\n-- preparo: gestor, closer e os tres signatarios --');
  const T = (await adm('login', { password: SENHA })).token;
  async function pessoa(nome, papel, modulos) {
    const c = (await banco('collaborators', 'POST', null, { name: nome + ' ' + SUF, email: 'ct.' + nome.split(' ')[0].toLowerCase() + '.' + SUF + '@start.test' }))[0];
    const r = await adm('usuario_salvar', { name: nome, email: nome.split(' ')[0].toLowerCase() + '.ct.' + SUF + '@start.test', role: papel, modulos: modulos }, T);
    await adm('usuario_salvar', { id: r.usuario.id, collaborator_id: c.id }, T);
    await adm('convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
    return { colab: c.id, uid: r.usuario.id, nome: nome, token: (await adm('login', { email: r.usuario.email, password: SEN })).token };
  }
  const BARBARA = await pessoa('Bárbara Closer', 'rh', ['comercial']);
  const FERNANDA = await pessoa('Fernanda Closer', 'rh', ['comercial']);
  const CLOVIS = await pessoa('Clóvis Diretor', 'rh', ['financeiro']);
  const DANIELA = await pessoa('Daniela Madeira', 'leitura', undefined);
  const RAISSA = await pessoa('Raissa do Carmo', 'leitura', undefined);
  const FORA = await pessoa('Visitante Comum', 'leitura', undefined);
  BARBARA.id = (await cm('gm_membro_salvar', { collaborator_id: BARBARA.colab, funcao: 'closer' }, T)).id;
  FERNANDA.id = (await cm('gm_membro_salvar', { collaborator_id: FERNANDA.colab, funcao: 'closer' }, T)).id;

  const CORPO = 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS {{codigo}}\n\nCONTRATANTE: {{razao_social}}, CNPJ/CPF {{documento}}, representada por {{responsavel}}.\n\n' +
    'Cláusula 1ª. A Start prestará o serviço de {{servico}} pelo valor de {{valor}}, com início em {{data_inicio}}. {{condicoes}}\n\nCloser responsável: {{closer}}. Data: {{data_hoje}}.';
  check('modelo com campo inventado e recusado', (await cm('ct_modelo_salvar', { nome: 'X', corpo: CORPO + ' {{campo_que_nao_existe}}' }, T)).ok === false);
  const mPad = await cm('ct_modelo_salvar', { nome: 'Assessoria de Marketing', corpo: CORPO, padrao: true }, T);
  const mPers = await cm('ct_modelo_salvar', { nome: 'Contrato sob medida', corpo: CORPO + '\n\nCláusula especial negociada.', padrao: false }, T);
  check('o gestor cadastra um modelo padrao e um personalizado', mPad.ok && mPers.ok);
  check('closer NAO altera modelo, signatario nem ajuste', (await cm('ct_modelo_salvar', { id: mPad.id, corpo: CORPO + ' alterado pela closer com mais de quarenta letras' }, BARBARA.token))._status === 403 &&
    (await cm('ct_signatario_salvar', { user_id: BARBARA.uid }, BARBARA.token))._status === 403 && (await cm('ct_admin', null, BARBARA.token))._status === 403);
  for (const [p, cargo, ordem] of [[CLOVIS, 'Diretor', 1], [DANIELA, 'Financeiro', 2], [RAISSA, 'Operações', 3]]) await cm('ct_signatario_salvar', { user_id: p.uid, cargo: cargo, ordem: ordem }, T);
  const admin = await cm('ct_admin', null, T);
  check('os tres signatarios internos sao CONFIGURACAO (nenhum nome no codigo)', admin.signatarios.length === 3 && admin.signatarios.every((s) => !s.autorizado) &&
    !/Cl[oó]vis|Daniela|Raissa/.test(fs.readFileSync(path.join(__dirname, '..', 'api', '_lib', 'contratos.js'), 'utf8')));
  check('a mesma pessoa nao entra duas vezes como signataria', (await cm('ct_signatario_salvar', { user_id: CLOVIS.uid }, T)).ok === false);

  console.log('\n-- a autorizacao unica de cada signatario --');
  const minha = await cm('ct_minha_assinatura', null, DANIELA.token);
  check('a signataria ve o termo, mesmo sem ter o modulo Comercial', minha.ok && minha.signatario === true && minha.autorizacao.ativa === false && /Autorizo a utilização/.test(minha.termo.texto));
  check('quem nao e signatario nao consegue autorizar', (await cm('ct_autorizar', { senha: SEN, aceite: true }, FORA.token))._status === 403);
  check('senha errada nao autoriza', (await cm('ct_autorizar', { senha: 'errada', aceite: true }, DANIELA.token))._status === 403);
  check('sem marcar o aceite nao autoriza', (await cm('ct_autorizar', { senha: SEN }, DANIELA.token)).ok === false);
  check('a senha mestra nao representa uma pessoa: nao autoriza', (await cm('ct_autorizar', { senha: SENHA, aceite: true }, T))._status === 403);
  check('Clóvis e Daniela autorizam (uma vez so, com a propria senha)', (await cm('ct_autorizar', { senha: SEN, aceite: true }, CLOVIS.token)).ok && (await cm('ct_autorizar', { senha: SEN, aceite: true, nome: 'Daniela M.' }, DANIELA.token)).ok);
  const aut = (await banco('ct_autorizacoes', 'GET', 'user_id=eq.' + DANIELA.uid))[0];
  check('a autorizacao guarda as provas: usuario, colaborador, texto exato e versao do termo, metodo, IP, navegador e data',
    aut.user_id === DANIELA.uid && aut.collaborator_id === DANIELA.colab && aut.termo_texto === ct.TERMO.texto && aut.termo_versao === ct.TERMO.versao && /senha/.test(aut.metodo) && !!aut.user_agent && !!aut.criado_em && aut.revogado_em === null, aut);
  check('nao da para autorizar duas vezes', (await cm('ct_autorizar', { senha: SEN, aceite: true }, DANIELA.token)).ok === false);

  /* ---------------------------------------------------------- */
  console.log('\n-- contrato padrao: gerar e enviar --');
  const DADOS = { modelo_id: mPad.id, cliente_nome: 'Empresa Exemplo', razao_social: 'Empresa Exemplo Ltda', documento: '12.345.678/0001-90', responsavel: 'Pessoa Exemplo',
    email: 'contato.' + SUF + '@exemplo.test', whatsapp: '(13) 99999-0000', servico: 'Assessoria de Marketing', valor: '3.500,00', condicoes: 'Pagamento todo dia 10.', data_inicio: '2027-01-05' };
  check('visitante sem papel no Comercial nao gera contrato', (await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS), FORA.token))._status === 403);
  check('sem cliente, sem valor ou sem contato o contrato nao nasce', (await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { cliente_nome: '' }), BARBARA.token)).ok === false &&
    (await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { valor: 'abc' }), BARBARA.token)).ok === false && (await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { email: '', whatsapp: '' }), BARBARA.token)).ok === false);
  const etiqueta = idem();
  const [g1, g2] = await Promise.all([cm('ct_gerar', Object.assign({ idem: etiqueta }, DADOS), BARBARA.token), new Promise((r) => setTimeout(r, 400)).then(() => cm('ct_gerar', Object.assign({ idem: etiqueta }, DADOS), BARBARA.token))]);
  check('a closer gera o contrato', g1.ok && /^CTR-\d{4}-[A-Z0-9]{6}$/.test(g1.codigo), g1);
  check('duplo clique NAO cria dois contratos (o segundo pedido devolve o primeiro)', g2.ok && g2.id === g1.id && (await banco('ct_contratos', 'GET', 'select=id')).length === 1, [g1.id, g2.id]);
  check('e-mail enviado; WhatsApp falhou neste ambiente — e o contrato vale do mesmo jeito', g1.envio.email.status === 'enviado' && g1.envio.whatsapp.status !== 'enviado', g1.envio);
  const linha = (await banco('ct_contratos', 'GET', 'id=eq.' + g1.id))[0];
  check('o contrato guarda closer, quem criou, modelo, versao 1 e tipo padrao', linha.closer_id === BARBARA.id && linha.criado_por === BARBARA.uid && linha.modelo_nome === 'Assessoria de Marketing' && linha.versao === 1 && linha.tipo === 'padrao');
  check('o texto foi congelado ja preenchido', /Empresa Exemplo Ltda/.test(linha.corpo) && /12\.345\.678\/0001-90/.test(linha.corpo) && /R\$\s?3\.500,00/.test(linha.corpo) && /05\/01\/2027/.test(linha.corpo) && linha.corpo.indexOf(g1.codigo) > 0 && !/\{\{/.test(linha.corpo));
  check('com o SHA-256 do proprio texto', linha.hash === crypto.createHash('sha256').update(linha.corpo, 'utf8').digest('hex'));
  check('no banco fica so o HASH do link (quem le o banco nao abre o contrato)', /^[0-9a-f]{64}$/.test(linha.token_hash) && JSON.stringify(linha).indexOf('/assinar/') < 0);
  const mail = await ultimoEmail();
  const token = (String(mail.text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  check('o cliente recebe o e-mail com o assunto pedido e o link seguro', mail.subject === 'Seu contrato com a Start está pronto' && !!token && /Olá, Pessoa/.test(mail.text) && mail.to[0] === DADOS.email, mail.subject);

  let d = await cm('ct_detalhe', null, BARBARA.token, { id: g1.id });
  const nomeDe = (n) => d.assinaturas.filter((a) => a.nome.indexOf(n) === 0)[0];
  check('quem autorizou ja aparece assinado, "mediante autorizacao registrada"', nomeDe('Clóvis').status === 'assinado' && nomeDe('Daniela').status === 'assinado' && nomeDe('Clóvis').automatica === true && /Autorização eletrônica interna/.test(nomeDe('Clóvis').metodo));
  check('quem NAO autorizou (Raissa) fica pendente: nada e assinado sem autorizacao', nomeDe('Raissa').status === 'pendente');
  check('o cliente fica pendente e o contrato "Parcialmente assinado" (2 de 4)', nomeDe('Pessoa').status === 'pendente' && d.contrato.status === 'parcial');
  const assBanco = await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id);
  check('cada assinatura automatica e um registro PROPRIO deste contrato, preso ao hash e a autorizacao',
    assBanco.filter((a) => a.status === 'assinado').every((a) => a.hash_documento === linha.hash && !!a.autorizacao_id && !!a.assinado_em) && new Set(assBanco.map((a) => a.id)).size === 4);
  check('a tela nao recebe token, hash completo nem codigo de verificacao', !/token_hash|otp_hash/.test(JSON.stringify(d)) && JSON.stringify(d).indexOf(linha.hash) < 0 && JSON.stringify(d).indexOf(token) < 0);
  check('a trilha conta a historia: criado, internas processadas, e-mail, WhatsApp', ['criado', 'internas', 'envio_email', 'envio_whatsapp'].every((t) => d.eventos.some((e) => e.tipo === t)), d.eventos.map((e) => e.tipo));

  console.log('\n-- quem pode ver --');
  check('a outra closer nao ve o contrato da Bárbara (nem trocando o id na URL)', (await cm('ct_detalhe', null, FERNANDA.token, { id: g1.id }))._status === 403 && (await cm('ct_lista', null, FERNANDA.token)).contratos.length === 0 && (await cm('ct_pdf', null, FERNANDA.token, { id: g1.id }))._status === 403);
  check('usuario sem papel nenhum nos contratos e barrado', (await cm('ct_lista', null, FORA.token))._status === 403 && (await cm('ct_detalhe', null, FORA.token, { id: g1.id }))._status === 403);
  check('sem login, nada', (await cm('ct_lista', null, ''))._status === 401);
  check('o gestor ve todos; a signataria ve o que assina', (await cm('ct_lista', null, T)).contratos.length === 1 && (await cm('ct_lista', null, RAISSA.token)).contratos.length === 1);
  const li = (await cm('ct_lista', null, T));
  check('a lista traz cliente, servico, valor, closer, status e "2 de 4"', li.contratos[0].cliente_nome === 'Empresa Exemplo' && li.contratos[0].valor_centavos === 350000 && /Bárbara/.test(li.contratos[0].closer_nome) && li.contratos[0].assinadas === 2 && li.contratos[0].total === 4);
  check('os indicadores saem dos registros reais', li.indicadores.gerados === 1 && li.indicadores.aguardando === 1 && li.indicadores.concluidos === 0);
  check('pedir de novo com o mesmo selo devolve so "igual"', (await cm('ct_lista', null, T, { selo: li.selo })).igual === true);

  console.log('\n-- signataria sem autorizacao assina este contrato na mao --');
  const aR = assBanco.filter((a) => a.user_id === RAISSA.uid)[0];
  check('outra pessoa nao assina no lugar dela', (await cm('ct_assinar_interno', { id: aR.id, senha: SEN }, DANIELA.token))._status === 403);
  check('senha errada nao assina', (await cm('ct_assinar_interno', { id: aR.id, senha: 'x' }, RAISSA.token))._status === 403);
  check('Raissa assina com login + senha', (await cm('ct_assinar_interno', { id: aR.id, senha: SEN }, RAISSA.token)).ok === true);
  d = await cm('ct_detalhe', null, T, { id: g1.id });
  check('agora so falta o cliente: "Aguardando assinatura" (3 de 4)', d.contrato.status === 'aguardando' && d.assinaturas.filter((a) => a.status === 'assinado').length === 3);

  /* ---------------------------------------------------------- */
  console.log('\n-- o cliente abre o link --');
  check('link inventado nao abre nada', (await cm('ct_abrir', null, '', { t: 'A'.repeat(43) }))._status === 404 && (await cm('ct_abrir', null, '', { t: '../etc' }))._status === 404);
  const ab = await cm('ct_abrir', null, '', { t: token });
  check('o cliente ve o contrato completo, as partes e o texto do consentimento', ab.ok && ab.corpo === linha.corpo && ab.partes.length === 4 && ab.consentimento.texto === ct.CONSENTIMENTO.texto && ab.assinou === false);
  check('o contato dele aparece mascarado', ab.canais.whatsapp === '(13) *****-0000' && /^co\*\*\*@/.test(ab.canais.email) && JSON.stringify(ab).indexOf(DADOS.email) < 0);
  check('"Cliente abriu o contrato" entra na trilha', (await cm('ct_detalhe', null, T, { id: g1.id })).eventos.some((e) => e.tipo === 'aberto'));
  check('abrir e NAO assinar nao muda nada', (await cm('ct_detalhe', null, T, { id: g1.id })).contrato.status === 'aguardando');
  check('sem codigo validado nao assina', (await cm('ct_assinar', { t: token, nome: 'Pessoa Exemplo', li: true, aceite: true }, ''))._status === 403);

  console.log('\n-- o codigo de verificacao (OTP) --');
  const c1 = await cm('ct_codigo', { t: token, canal: 'email' }, '');
  check('o codigo e enviado para o e-mail do cliente', c1.ok && c1.canal === 'email' && /\*\*\*@/.test(c1.destino), c1);
  const otp = (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1];
  const aC = () => banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id + '&tipo=eq.cliente').then((l) => l[0]);
  check('tem 6 digitos, e no banco fica so o hash dele', /^\d{6}$/.test(otp) && /^[0-9a-f]{64}$/.test((await aC()).otp_hash) && JSON.stringify(await aC()).indexOf(otp) < 0);
  check('o codigo nao aparece na trilha de auditoria', JSON.stringify((await cm('ct_detalhe', null, T, { id: g1.id })).eventos).indexOf(otp) < 0);
  check('pedir outro codigo em seguida e freado', (await cm('ct_codigo', { t: token, canal: 'email' }, ''))._status === 429);
  const errado = otp === '000000' ? '111111' : '000000';
  check('codigo errado e recusado, e a tentativa fica contada', (await cm('ct_validar', { t: token, codigo: errado }, ''))._status === 403 && (await aC()).otp_tentativas === 1);
  for (let i = 0; i < 4; i++) await cm('ct_validar', { t: token, codigo: errado }, '');
  check('depois de 5 erros nem o codigo certo passa: tem que pedir outro', (await cm('ct_validar', { t: token, codigo: otp }, ''))._status === 429);
  await banco('ct_assinaturas', 'PATCH', 'id=eq.' + (await aC()).id, { otp_ultimo: new Date(Date.now() - 120000).toISOString() });
  await cm('ct_codigo', { t: token, canal: 'email' }, '');
  const otp2 = (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1];
  await banco('ct_assinaturas', 'PATCH', 'id=eq.' + (await aC()).id, { otp_expira: new Date(Date.now() - 1000).toISOString() });
  check('codigo vencido e recusado', (await cm('ct_validar', { t: token, codigo: otp2 }, ''))._status === 410);
  await banco('ct_assinaturas', 'PATCH', 'id=eq.' + (await aC()).id, { otp_expira: new Date(Date.now() + 300000).toISOString() });
  check('codigo certo, dentro do prazo, e aceito', (await cm('ct_validar', { t: token, codigo: otp2 }, '')).ok === true);
  check('e e queimado na hora: o mesmo codigo nao serve duas vezes', (await aC()).otp_hash === null && (await cm('ct_validar', { t: token, codigo: otp2 }, '')).ok === false);

  console.log('\n-- o cliente assina --');
  check('sem marcar a leitura e o aceite nao assina', (await cm('ct_assinar', { t: token, nome: 'Pessoa Exemplo', li: true }, '')).ok === false);
  check('so o primeiro nome nao basta', (await cm('ct_assinar', { t: token, nome: 'Pessoa', li: true, aceite: true }, '')).ok === false);
  check('se a tela mostrar um documento diferente do registrado, a assinatura e bloqueada', (await cm('ct_assinar', { t: token, nome: 'Pessoa Exemplo', li: true, aceite: true, hash: 'f'.repeat(64) }, ''))._status === 409);
  const as = await cm('ct_assinar', { t: token, nome: 'Pessoa Exemplo', li: true, aceite: true, hash: linha.hash }, '');
  check('o cliente assina', as.ok === true && as.concluido === true && /\/assinar\//.test(as.link), as);
  const ev = await aC();
  check('a assinatura guarda: metodo (codigo + aceite), data, IP/navegador, hash do documento, nome digitado e o texto e a versao do consentimento',
    ev.status === 'assinado' && /Código de verificação \(e-mail\) \+ aceite/.test(ev.metodo) && !!ev.assinado_em && ev.user_agent === 'teste-contratos' && ev.hash_documento === linha.hash &&
    ev.nome_digitado === 'Pessoa Exemplo' && ev.consentimento_texto === ct.CONSENTIMENTO.texto && ev.consentimento_versao === ct.CONSENTIMENTO.versao && !!ev.sessao, ev);
  check('assinar de novo e recusado (nao existe assinatura em dobro)', (await cm('ct_assinar', { t: token, nome: 'Pessoa Exemplo', li: true, aceite: true }, '')).ok === false && (await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id)).length === 4);

  console.log('\n-- contrato concluido, PDF e verificacao --');
  d = await cm('ct_detalhe', null, T, { id: g1.id });
  check('todas as assinaturas feitas: status CONCLUÍDO, sem ninguem clicar em nada', d.contrato.status === 'concluido' && !!d.contrato.concluido_em && d.contrato.integro === true);
  check('a trilha fecha a historia: codigo validado, aceite, assinou, concluido, copia final', ['otp_validado', 'aceite', 'assinado_cliente', 'concluido', 'copia_final'].every((t) => d.eventos.some((e) => e.tipo === t)), d.eventos.map((e) => e.tipo));
  const mf = await ultimoEmail();
  const tokenFinal = (String(mf.text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  check('o cliente recebe a copia final por e-mail, com um link NOVO', mf.subject === 'Seu contrato com a Start foi concluído' && !!tokenFinal && tokenFinal !== token);
  check('o link de assinatura antigo nao vale mais (token nao e reaproveitado)', (await cm('ct_abrir', null, '', { t: token }))._status === 404);
  const pf = await cm('ct_pdf_publico', null, '', { t: tokenFinal });
  const fim = (await banco('ct_contratos', 'GET', 'id=eq.' + g1.id))[0];
  check('o PDF final e gerado no servidor e bate com o hash guardado na conclusao', pf.pdf && pf.pdf.slice(0, 5).toString() === '%PDF-' && crypto.createHash('sha256').update(pf.pdf).digest('hex') === fim.pdf_hash);
  const pi = await cm('ct_pdf', null, BARBARA.token, { id: g1.id });
  check('a closer baixa o mesmo PDF pelo painel', pi.pdf && pi.pdf.equals(pf.pdf));
  check('o PDF traz o contrato e o "Registro de Assinaturas e Evidências", e nao se diz ICP-Brasil', (function () { const t = pf.pdf.toString('latin1'); return t.indexOf('Registro de Assinaturas e Evid') > 0 && t.indexOf(g1.codigo) > 0 && t.indexOf(linha.hash) > 0 && /N.o se trata de assinatura digital com certificado ICP-Brasil/.test(t); })());
  check('o hash do contrato continua o mesmo depois de tudo', fim.hash === linha.hash && fim.corpo === linha.corpo);
  const vf = await cm('ct_verificar', null, '', { codigo: g1.codigo });
  check('a verificacao publica confirma: existe, concluido, integro, 4 de 4', vf.existe === true && vf.status === 'concluido' && vf.integro === true && vf.assinaturas === 4 && vf.hash === linha.hash);
  check('mostra o titulo, a base legal e quem assinou (nome, papel e data) — como no PDF', /^Contrato /.test(vf.titulo) && /Lei 14\.063\/2020/.test(vf.base_legal) && vf.signatarios.length === 4 && vf.signatarios.every((x) => x.ok && x.nome && x.em));
  check('e NAO mostra o texto do contrato, valor, e-mail, telefone, documento nem IP', !/350000|corpo|"email"|whatsapp|documento|"ip"|user_agent|exemplo\.test|99999/i.test(JSON.stringify(vf)));
  check('codigo que nao existe: "nao encontrado"', (await cm('ct_verificar', null, '', { codigo: 'CTR-2026-ZZZZZZ' })).existe === false);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + g1.id, { corpo: linha.corpo + ' (adulterado)' });
  check('se alguem mexer no texto guardado, a verificacao acusa', (await cm('ct_verificar', null, '', { codigo: g1.codigo })).integro === false && (await cm('ct_detalhe', null, T, { id: g1.id })).contrato.integro === false);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + g1.id, { corpo: linha.corpo });
  check('contrato concluido nao pode ser cancelado', (await cm('ct_cancelar', { id: g1.id }, BARBARA.token)).ok === false);

  /* ---------------------------------------------------------- */
  console.log('\n-- revogacao, personalizado, reenvio, expirado, cancelado, nova versao --');
  check('Daniela revoga a autorizacao', (await cm('ct_revogar', {}, DANIELA.token)).ok === true && !!(await banco('ct_autorizacoes', 'GET', 'user_id=eq.' + DANIELA.uid))[0].revogado_em);
  const g3 = await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { cliente_nome: 'Cliente Dois' }), BARBARA.token);
  d = await cm('ct_detalhe', null, T, { id: g3.id });
  check('depois da revogacao, contrato novo NAO recebe a assinatura dela (so a de quem ainda autoriza)', nomeDe('Daniela').status === 'pendente' && nomeDe('Clóvis').status === 'assinado');
  check('o contrato antigo continua com a assinatura dela, intacta', (await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id)).filter((a) => a.user_id === DANIELA.uid)[0].status === 'assinado');
  const g4 = await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { modelo_id: mPers.id, cliente_nome: 'Cliente Sob Medida' }), BARBARA.token);
  d = await cm('ct_detalhe', null, T, { id: g4.id });
  check('contrato PERSONALIZADO: nenhuma assinatura interna automatica, mesmo com autorizacao ativa', d.contrato.tipo === 'personalizado' && d.assinaturas.filter((a) => a.tipo === 'interno').every((a) => a.status === 'pendente'));
  check('a regra do personalizado e um ajuste (so o gestor muda)', (await cm('ct_config', { auto_personalizado: true }, BARBARA.token))._status === 403 && (await cm('ct_config', { auto_personalizado: true }, T)).config.auto_personalizado === true && (await cm('ct_config', { auto_personalizado: false }, T)).ok);

  const t3 = (String((await ultimoEmail()).text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  const re = await cm('ct_reenviar', { id: g4.id, canais: ['email'] }, BARBARA.token);
  const t4 = (String((await ultimoEmail()).text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  check('reenviar manda um link novo e mata o anterior', re.ok && re.envio.email.status === 'enviado' && t4 !== t3 && (await cm('ct_abrir', null, '', { t: t3 }))._status === 404 && (await cm('ct_abrir', null, '', { t: t4 })).ok === true);
  check('a outra closer nao reenvia nem cancela contrato alheio', (await cm('ct_reenviar', { id: g4.id }, FERNANDA.token))._status === 403 && (await cm('ct_cancelar', { id: g4.id }, FERNANDA.token))._status === 403);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + g4.id, { expira_em: new Date(Date.now() - 60000).toISOString() });
  check('link vencido: o cliente nao abre, nao recebe codigo, e o contrato aparece como Expirado', (await cm('ct_abrir', null, '', { t: t4 }))._status === 410 && (await cm('ct_codigo', { t: t4 }, '')).ok === false && (await cm('ct_detalhe', null, T, { id: g4.id })).contrato.status === 'expirado');
  check('cancelar o contrato invalida o link', (await cm('ct_cancelar', { id: g3.id }, BARBARA.token)).ok === true && (await cm('ct_detalhe', null, T, { id: g3.id })).contrato.status === 'cancelado' && (await banco('ct_contratos', 'GET', 'id=eq.' + g3.id))[0].token_hash === null);
  const v2 = await cm('ct_gerar', Object.assign({ idem: idem() }, DADOS, { valor: '4.000,00', substitui_id: g1.id }), BARBARA.token);
  const l2 = (await banco('ct_contratos', 'GET', 'id=eq.' + v2.id))[0];
  check('nova versao: nasce a v2 com hash e assinaturas NOVOS; a v1 vira "Substituído" e nada e apagado',
    v2.ok && l2.versao === 2 && l2.substitui_id === g1.id && l2.hash !== linha.hash && (await cm('ct_detalhe', null, T, { id: g1.id })).contrato.status === 'substituido' &&
    (await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id)).length === 4 && (await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + v2.id)).every((a) => a.hash_documento === null || a.hash_documento === l2.hash));
  check('um cliente pode ter varios contratos, cada um com o seu codigo', new Set((await banco('ct_contratos', 'GET', 'select=codigo')).map((c) => c.codigo)).size === 4);

  console.log('\n-- dados que o CRM ja tem --');
  await cm('gm_venda_salvar', { cliente: 'Cliente da Venda', servico: 'Website', valor: '2.000,00' }, BARBARA.token);
  const f = await cm('ct_formulario', null, BARBARA.token);
  check('o formulario ja traz os modelos ativos e as vendas da closer para preencher sozinho', f.ok && f.modelos.length === 2 && f.vendas.some((v) => v.cliente === 'Cliente da Venda' && v.servico === 'Website' && v.valor_centavos === 200000) && f.closers.length === 0);

  console.log('\n-- bonus --');
  check('closer nao cadastra bonus (so o gestor)', (await cm('ct_bonus_salvar', { nome: 'Bonus da closer' }, BARBARA.token))._status === 403);
  check('bonus sem nome e recusado', (await cm('ct_bonus_salvar', { nome: '', descricao: 'x' }, T)).ok === false);
  const b1 = await cm('ct_bonus_salvar', { nome: 'Posicione', descricao: 'Diagnóstico de posicionamento\nRoteiro de conteúdo para 30 dias' }, T);
  const b2 = await cm('ct_bonus_salvar', { nome: 'Implementação de follow-up', descricao: 'Pré-qualificação e cadência de mensagens' }, T);
  const b3 = await cm('ct_bonus_salvar', { nome: 'Bônus antigo', descricao: '' }, T);
  await cm('ct_bonus_salvar', { id: b3.id, ativo: false }, T);
  const fb = await cm('ct_formulario', null, BARBARA.token);
  check('o formulario da closer traz so os bonus ativos', b1.ok && b2.ok && fb.bonus.length === 2 && fb.bonus.every((x) => x.nome !== 'Bônus antigo'));
  check('o gestor ve todos, inclusive o desativado', (await cm('ct_admin', null, T)).bonus.length === 3);
  const mSem = (await cm('ct_admin', null, T)).modelos.filter((m) => m.ativo && m.padrao)[0];
  const mCom = await cm('ct_modelo_salvar', { nome: 'Aceleração com bônus', corpo: 'CONTRATO {{codigo}}\n\nCONTRATANTE: {{razao_social}}, com sede em {{endereco}}, por {{responsavel}}.\n\nSERVIÇO: {{servico}} por {{valor}}.\n\nCLÁUSULA DE BÔNUS\n{{bonus}}\n\nFim.' }, T);
  check('o modelo aceita os campos novos {{bonus}} e {{endereco}}', mCom.ok === true);
  const BASE = { cliente_nome: 'Empresa Exemplo', razao_social: 'Empresa Exemplo Ltda', documento: '11.222.333/0001-81', responsavel: 'Pessoa Exemplo', email: 'cliente@exemplo.test', servico: 'Aceleração em vendas', valor: '5.000,00', data_inicio: '2027-01-10', condicoes: 'A vista.' };
  check('modelo que pede endereco nao gera sem endereco', /endereco/.test((await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mCom.id }, BASE), BARBARA.token)).error || ''));
  const gb = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mCom.id, endereco: 'Avenida Exemplo, 1000, Praia Grande/SP', bonus_ids: [b1.id, b2.id] }, BASE), BARBARA.token);
  const db1 = await cm('ct_detalhe', null, BARBARA.token, { id: gb.id });
  check('os bonus escolhidos entram no lugar de {{bonus}}, com nome e descricao', gb.ok && /CLÁUSULA DE BÔNUS\n• Implementação de follow-up\nPré-qualificação/.test(db1.contrato.corpo) && /• Posicione\nDiagnóstico de posicionamento\nRoteiro/.test(db1.contrato.corpo) && !/\{\{/.test(db1.contrato.corpo));
  check('o contrato guarda a copia dos bonus e o endereco', db1.contrato.bonus.length === 2 && db1.contrato.endereco === 'Avenida Exemplo, 1000, Praia Grande/SP' && /com sede em Avenida Exemplo, 1000/.test(db1.contrato.corpo));
  check('a trilha registra quais bonus entraram', db1.eventos.some((e) => /bônus: .*Posicione/.test(e.texto)));
  await cm('ct_bonus_salvar', { id: b1.id, nome: 'Posicione 2.0', descricao: 'Outra coisa' }, T);
  check('mudar o bonus no catalogo NAO muda contrato ja gerado', /• Posicione\nDiagnóstico/.test((await cm('ct_detalhe', null, BARBARA.token, { id: gb.id })).contrato.corpo));
  const gs = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mCom.id, endereco: 'Rua Um, 1' }, BASE), BARBARA.token);
  check('sem bonus marcado, o modelo com {{bonus}} diz que nao ha bonus (nao fica buraco)', (await cm('ct_detalhe', null, BARBARA.token, { id: gs.id })).contrato.corpo.indexOf(ct.SEM_BONUS) > 0);
  const ga = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id, bonus_ids: [b2.id] }, BASE), BARBARA.token);
  check('modelo SEM {{bonus}}: os bonus marcados vao num bloco ao final', /BÔNUS INCLUÍDOS NESTE CONTRATO\n\n• Implementação de follow-up/.test((await cm('ct_detalhe', null, BARBARA.token, { id: ga.id })).contrato.corpo));
  const gn = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id }, BASE), BARBARA.token);
  check('modelo SEM {{bonus}} e sem bonus marcado: o texto fica exatamente como era', !/BÔNUS|bônus/.test((await cm('ct_detalhe', null, BARBARA.token, { id: gn.id })).contrato.corpo));
  check('bonus desativado ou inventado nao entra', (await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id, bonus_ids: [b3.id] }, BASE), BARBARA.token)).ok === false);

  console.log('\n-- busca do CNPJ --');
  check('visitante nao consulta CNPJ', (await cm('ct_cnpj', null, FORA.token, { cnpj: '11222333000181' }))._status === 403);
  check('CNPJ com digito errado e barrado antes de consultar', (await cm('ct_cnpj', null, BARBARA.token, { cnpj: '11.222.333/0001-82' })).ok === false && (await cm('ct_cnpj', null, BARBARA.token, { cnpj: '123' })).ok === false);
  const q1 = await cm('ct_cnpj', null, BARBARA.token, { cnpj: '11.222.333/0001-81' });
  check('CNPJ valido traz razao social, endereco montado, e-mail, telefone e o socio', q1.ok && q1.razao_social === 'EMPRESA EXEMPLO LTDA' && q1.fantasia === 'Exemplo Digital' &&
    q1.endereco === 'Avenida Presidente Kennedy, 1000, Sala 12, Guilhermina, Praia Grande/SP, CEP 11702-200' && q1.email === 'contato@exemplo.test' && q1.telefone === '1333330000' && q1.socios[0] === 'Pessoa Exemplo da Silva' && q1.ativa === true, q1);
  const q2 = await cm('ct_cnpj', null, BARBARA.token, { cnpj: '11444777000161' });
  check('se o primeiro servico cai, o reserva responde', q2.ok && q2.razao_social === 'OUTRA EMPRESA EXEMPLO S.A.' && q2.endereco === 'Rua das Flores, 55, Centro, São Paulo/SP, CEP 01001-000' && q2.telefone === '1140000000' && q2.socios.length === 2, q2);
  check('empresa baixada vem marcada como nao ativa (a tela avisa)', (await cm('ct_cnpj', null, BARBARA.token, { cnpj: '22333444000181' })).ativa === false);
  check('CNPJ que nao existe: aviso claro, sem travar', (await cm('ct_cnpj', null, BARBARA.token, { cnpj: '55666777000181' }))._status === 404);
  check('CNPJ novo com letras: o digito e conferido e a mascara sai certa', ct.cnpjValido('12.ABC.345/0001-88') === true && ct.cnpjValido('12.ABC.345/0001-87') === false && ct.docFormatado('12abc345000188') === '12.ABC.345/0001-88');
  const gl = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id }, BASE, { documento: '12.ABC.345/0001-88' }), BARBARA.token);
  check('contrato com CNPJ de letras guarda o documento inteiro', gl.ok && (await cm('ct_detalhe', null, BARBARA.token, { id: gl.id })).contrato.documento === '12.ABC.345/0001-88');

  console.log('\n-- rodape do PDF --');
  const pNovo = (await cm('ct_pdf', null, BARBARA.token, { id: gb.id })).pdf.toString('latin1');
  check('PDF de contrato em aberto: rodape com a marca, a lei, o hash e o link — e diz que ainda aguarda', /StartDigital/.test(pNovo) && /Lei 14\.063\/2020 e Regulamento 910\/2014\/EC/.test(pNovo) && pNovo.indexOf('Hash do documento original \\(SHA-256\\): ' + ct.sha256(db1.contrato.corpo)) > 0 && /\/verificar\/CTR-/.test(pNovo) && /Documento aguardando assinaturas/.test(pNovo) && !/Assinado com assinatura/.test(pNovo));
  check('o logo e desenhado em vetor (degrade + raio), nao e imagem colada', /\/Sh1 sh/.test(pNovo) && /\/ShadingType 2/.test(pNovo) && !/\/Subtype \/Image/.test(pNovo));
  const velho = (await banco('ct_contratos', 'GET', 'select=*&id=eq.' + g1.id))[0];
  const assVelho = await banco('ct_assinaturas', 'GET', 'select=*&order=ordem.asc&contrato_id=eq.' + g1.id);
  check('contrato concluido agora fecha com o rodape novo: "Assinado com assinatura eletronica, conforme Art. 4o, II..."', !!velho.concluido_em && velho.pdf_layout === ct.PDF_LAYOUT && /Assinado com assinatura eletr.nica, conforme Art\. 4., II da Lei 14\.063\/2020/.test(ct.montaPdf(velho, assVelho).toString('latin1')), [velho.status, velho.pdf_layout, (ct.montaPdf(velho, assVelho).toString('latin1').match(/\((Assinado|Documento agu)[^)]{0,80}/) || [])[0]]);
  check('o PDF final continua batendo com o hash guardado na conclusao', crypto.createHash('sha256').update((await cm('ct_pdf', null, BARBARA.token, { id: g1.id })).pdf).digest('hex') === velho.pdf_hash);
  const antigo = ct.montaPdf(Object.assign({}, velho, { pdf_layout: 1 }), assVelho).toString('latin1');
  check('contrato concluido ANTES desta mudanca continua saindo com o desenho antigo (igual ao que o cliente recebeu)', !/Sh1 sh/.test(antigo) && !/Hash do documento original/.test(antigo) && /p.gina 1 de/.test(antigo));

  console.log('\n-- arquivos --');
  const raiz = path.join(__dirname, '..');
  const sql = fs.readFileSync(path.join(raiz, 'sql', '2026-12-06-contratos.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao cria as 6 tabelas com RLS e nao mexe em tabela antiga', ['ct_modelos', 'ct_signatarios', 'ct_autorizacoes', 'ct_contratos', 'ct_assinaturas', 'ct_eventos'].every((t) => new RegExp('create table if not exists public\\.' + t).test(sql) && new RegExp('alter table public\\.' + t + '\\s+enable row level security').test(sql)) && !/drop\s|delete\s+from|alter table public\.(?!ct_)/i.test(sql));
  const fonte = fs.readFileSync(path.join(raiz, 'api', 'comercial.js'), 'utf8');
  const acoes = Array.from(new Set((fonte.match(/action === '(ct_[a-z_]+)'/g) || []).map((x) => x.replace(/action === |'/g, '')).concat((fonte.match(/'(ct_(?:abrir|codigo|validar|assinar|pdf_publico|verificar))'/g) || []).map((x) => x.replace(/'/g, '')))));
  const PUB = ['ct_abrir', 'ct_codigo', 'ct_validar', 'ct_assinar', 'ct_pdf_publico', 'ct_verificar'];
  check('toda acao ct_ esta classificada (' + acoes.length + '), e as publicas estao declaradas de proposito', acoes.length >= 20 && acoes.filter((a) => PUB.indexOf(a) < 0).every((a) => perms.ACOES[a] === 'livre') && PUB.every((a) => perms.SEM_MODULO.indexOf(a) >= 0), acoes.filter((a) => PUB.indexOf(a) < 0 && !perms.ACOES[a]));
  const lib = fs.readFileSync(path.join(raiz, 'api', '_lib', 'contratos.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const sql2 = fs.readFileSync(path.join(raiz, 'sql', '2026-12-07-contratos-bonus.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao dos bonus cria ct_bonus com RLS e so acrescenta colunas em ct_contratos', /create table if not exists public\.ct_bonus/.test(sql2) && /alter table public\.ct_bonus\s+enable row level security/.test(sql2) && (sql2.match(/alter table public\.ct_contratos add column if not exists/g) || []).length === 3 && !/drop\s|delete\s+from|alter table public\.(?!ct_)/i.test(sql2));
  const tela = fs.readFileSync(path.join(raiz, 'public', 'assinar.html'), 'utf8');
  check('a comemoracao da assinatura respeita quem pediu menos animacao e nao carrega nada de fora', /prefers-reduced-motion/.test(tela) && /as-festa/.test(tela) && !/<script[^>]+src=|https?:\/\/(?!www\.w3\.org)/.test(tela));
  check('nenhum provedor externo de assinatura no codigo', !/clicksign|zapsign|docusign|autentique|d4sign|adobe/i.test(lib + fonte));
  check('continua sem funcao nova na Vercel (12 arquivos em api/) e sem dependencia', fs.readdirSync(path.join(raiz, 'api')).filter((x) => /\.js$/.test(x)).length === 12 && !JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8')).dependencies);
  const pag = fs.readFileSync(path.join(raiz, 'public', 'assinar.html'), 'utf8');
  check('a pagina do cliente nao guarda chave nenhuma e nao vaza o link para outros sites', !/APP_SECRET|sb_secret|service_role|apikey/i.test(pag) && /name="referrer" content="no-referrer"/.test(pag));

  for (const t of TABELAS) for (const x of (await banco(t, 'GET', 'select=id'))) await banco(t, 'DELETE', 'id=eq.' + x.id);
  for (const x of [BARBARA, FERNANDA, CLOVIS, DANIELA, RAISSA, FORA]) { await banco('panel_users', 'DELETE', 'id=eq.' + x.uid); await banco('collaborators', 'DELETE', 'id=eq.' + x.colab); }
  await banco('settings', 'DELETE', 'key=eq.contratos');
  console.log('\n----------------------------------------');
  console.log(ok + ' passaram · ' + falhas + ' falharam');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('EXPLODIU:', e.stack || e.message); process.exit(1); });
