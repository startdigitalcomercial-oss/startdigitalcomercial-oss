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
  if ((r.headers.get('content-type') || '').indexOf('officedocument') >= 0) return { ok: true, docx: Buffer.from(await r.arrayBuffer()), nome: r.headers.get('content-disposition') || '', _status: r.status };
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const adm = (a, b, t) => chama('admin', a, b, t);
const cmCru = (a, b, t, p) => chama('comercial', a, b, t, p);
// Gerar contrato exige a CONFERENCIA FINAL. Para os testes antigos seguirem curtos, o "cm" faz como a tela:
// pede a previa, marca os quatro itens e envia. Quem quer testar a conferencia em si usa "cmCru".
const TUDO_MARCADO = { setup: true, mensalidade: true, vencimento: true, signatario: true };
const cm = async (a, b, t, p) => {
  if (a === 'ct_gerar' && b && b.conferencia === undefined) {
    const pv = await cmCru('ct_previa', b, t, p);
    if (pv.ok && pv.conferencia) b = Object.assign({}, b, { conferencia: { dados: pv.conferencia, marcados: TUDO_MARCADO } });
  }
  return cmCru(a, b, t, p);
};
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
// abre um .docx (que e um ZIP) e devolve { 'word/document.xml': 'texto', ... }
function abreZip(buf) {
  const saida = {}; let p = 0;
  while (p + 30 < buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const comp = buf.readUInt32LE(p + 18), nNome = buf.readUInt16LE(p + 26), nExtra = buf.readUInt16LE(p + 28);
    const nome = buf.slice(p + 30, p + 30 + nNome).toString('utf8'), ini = p + 30 + nNome + nExtra;
    saida[nome] = require('zlib').inflateRawSync(buf.slice(ini, ini + comp)).toString('utf8');
    p = ini + comp;
  }
  return saida;
}
const ultimoEmail = async () => (await (await fetch('http://127.0.0.1:54322/__ultimo-email')).json());
const idem = () => crypto.randomUUID();
const TABELAS = ['ct_envios', 'ct_visuais', 'ct_eventos', 'ct_assinaturas', 'ct_contratos', 'ct_autorizacoes', 'ct_signatarios', 'ct_modelos', 'ct_bonus', 'meta_lancamentos', 'cm_reunioes', 'cm_leads', 'gm_time'];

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
  check('o cliente recebe o e-mail com o assunto pedido e o link seguro', mail.subject === 'Pessoa, seu contrato com a Start está disponível' && !!token && /Olá, Pessoa!/.test(mail.text) && /REVISAR E ASSINAR CONTRATO/.test(mail.html) && mail.to[0] === DADOS.email, mail.subject);

  let d = await cm('ct_detalhe', null, BARBARA.token, { id: g1.id });
  const nomeDe = (n) => d.assinaturas.filter((a) => a.nome.indexOf(n) === 0)[0];
  check('quem autorizou ja aparece assinado, "mediante autorizacao registrada"', nomeDe('Clóvis').status === 'assinado' && nomeDe('Daniela').status === 'assinado' && nomeDe('Clóvis').automatica === true && /Autorização eletrônica interna/.test(nomeDe('Clóvis').metodo));
  check('quem NAO autorizou (Raissa) fica pendente: nada e assinado sem autorizacao', nomeDe('Raissa').status === 'pendente');
  check('o cliente fica pendente e o contrato "Parcialmente assinado" (2 de 4)', nomeDe('Pessoa').status === 'pendente' && d.contrato.status === 'parcial');
  const assBanco = await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + g1.id);
  check('cada assinatura automatica e um registro PROPRIO deste contrato, preso ao hash e a autorizacao',
    assBanco.filter((a) => a.status === 'assinado').every((a) => a.hash_documento === linha.hash && !!a.autorizacao_id && !!a.assinado_em) && new Set(assBanco.map((a) => a.id)).size === 4);
  check('a tela nao recebe token, hash completo nem codigo de verificacao', !/token_hash|otp_hash/.test(JSON.stringify(d)) && JSON.stringify(d).indexOf(linha.hash) < 0 && JSON.stringify(d).indexOf(token) < 0);
  check('a trilha conta a historia: criado, conferido, internas processadas, enviado e acompanhamento ligado', ['criado', 'conferido', 'internas', 'envio', 'regua'].every((t) => d.eventos.some((e) => e.tipo === t)), d.eventos.map((e) => e.tipo));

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
  check('o cliente recebe a copia final por e-mail, com um link NOVO', mf.subject === 'Pessoa, seu contrato com a Start foi concluído' && !!tokenFinal && tokenFinal !== token, mf.subject);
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

  console.log('\n-- link individual de cada signatario --');
  const gL = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id }, BASE), BARBARA.token);
  const linkEnviado = (String((await ultimoEmail()).text).match(/https?:\/\/[^\s"<]+\/assinar\/[A-Za-z0-9_-]+/) || [])[0];
  const dL = await cm('ct_detalhe', null, BARBARA.token, { id: gL.id });
  const aCli = dL.assinaturas.filter((a) => a.tipo === 'cliente')[0], aInt = dL.assinaturas.filter((a) => a.tipo === 'interno' && a.status !== 'assinado')[0], aFeita = dL.assinaturas.filter((a) => a.status === 'assinado')[0];
  check('o preparo tem um interno ja assinado (autorizado), um interno pendente e o cliente pendente', !!aCli && !!aInt && !!aFeita, dL.assinaturas.map((a) => a.nome + ':' + a.status));
  const lk1 = await cm('ct_link', { id: gL.id, assinatura_id: aCli.id }, BARBARA.token);
  const lk2 = await cm('ct_link', { id: gL.id, assinatura_id: aCli.id }, BARBARA.token);
  const lk3 = await cm('ct_link', { id: gL.id, assinatura_id: aCli.id }, T);
  check('copiar o link do cliente devolve o MESMO link que foi enviado (nao nasce link novo)', lk1.ok && lk1.url === linkEnviado && lk2.url === lk1.url && lk3.url === lk1.url && !lk1.novo, [lk1.url === linkEnviado, lk1.error]);
  const linhaL = (await banco('ct_contratos', 'GET', 'select=*&id=eq.' + gL.id))[0];
  check('no banco continua so o hash do link + uma semente: o link em si nao esta guardado', JSON.stringify(linhaL).indexOf(lk1.url.split('/assinar/')[1]) < 0 && /^[0-9a-f]{32}$/.test(linhaL.token_semente) && linhaL.token_hash === ct.sha256(lk1.url.split('/assinar/')[1]));
  check('o link e longo e imprevisivel (nada de /assinar?id=123)', /\/assinar\/[A-Za-z0-9_-]{43}$/.test(lk1.url) && lk1.url.indexOf(gL.id) < 0);
  check('outra closer e o visitante nao copiam o link deste contrato', (await cm('ct_link', { id: gL.id, assinatura_id: aCli.id }, FERNANDA.token))._status === 403 && (await cm('ct_link', { id: gL.id, assinatura_id: aCli.id }, FORA.token))._status === 403);
  check('assinatura de outro contrato nao serve aqui', (await cm('ct_link', { id: gL.id, assinatura_id: (await banco('ct_assinaturas', 'GET', 'select=id&contrato_id=eq.' + gb.id))[0].id }, BARBARA.token))._status === 404);
  check('quem ja assinou nao tem "copiar link para assinar"', (await cm('ct_link', { id: gL.id, assinatura_id: aFeita.id }, BARBARA.token))._status === 409);
  const lInt = await cm('ct_link', { id: gL.id, assinatura_id: aInt.id }, BARBARA.token);
  check('o link do signatario interno leva ao contrato dentro do painel (ele entra com o proprio login)', lInt.ok && lInt.interno === true && lInt.url.indexOf('/admin#contrato=' + gL.id) > 0 && lInt.url.indexOf('/assinar/') < 0);
  const evL = (await cm('ct_detalhe', null, BARBARA.token, { id: gL.id })).eventos.filter((e) => /copiado por/.test(e.texto));
  check('o historico anota a copia — uma vez por pessoa e por signatario, sem encher', evL.length === 3 && evL.some((e) => /Link de assinatura de Pessoa Exemplo copiado por Bárbara/.test(e.texto)), evL.map((e) => e.texto));
  const tkL = lk1.url.split('/assinar/')[1];
  check('o link do cliente abre o contrato dele', (await cm('ct_abrir', null, '', { t: tkL })).codigo === gL.codigo);
  await cm('ct_codigo', { t: tkL, canal: 'email' }, '');
  await cm('ct_validar', { t: tkL, codigo: (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1] }, '');
  const sL = await cm('ct_assinar', { t: tkL, nome: 'Pessoa Exemplo', li: true, aceite: true }, '');
  const depoisL = await banco('ct_assinaturas', 'GET', 'select=*&contrato_id=eq.' + gL.id);
  check('o link do cliente registra SO a assinatura do cliente: o interno pendente continua pendente', sL.ok && depoisL.filter((a) => a.tipo === 'cliente')[0].status === 'assinado' && depoisL.filter((a) => a.id === aInt.id)[0].status === 'pendente');
  const gV = await cm('ct_gerar', Object.assign({ idem: idem(), modelo_id: mSem.id }, BASE), BARBARA.token);
  const aV = (await banco('ct_assinaturas', 'GET', 'select=id&tipo=eq.cliente&contrato_id=eq.' + gV.id))[0];
  const lV = await cm('ct_link', { id: gV.id, assinatura_id: aV.id }, BARBARA.token);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + gV.id, { expira_em: new Date(Date.now() - 60000).toISOString() });
  const lVenc = await cm('ct_link', { id: gV.id, assinatura_id: aV.id }, BARBARA.token);
  check('link vencido: nao copia o velho, oferece gerar um novo', lVenc.ok && lVenc.precisa_novo === true && lVenc.motivo === 'vencido' && !lVenc.url);
  const lNovo = await cm('ct_link', { id: gV.id, assinatura_id: aV.id, novo: true }, BARBARA.token);
  check('gerar novo link: nasce outro, com prazo novo, e o anterior deixa de valer', lNovo.ok && lNovo.novo === true && lNovo.url !== lV.url && (await cm('ct_abrir', null, '', { t: lV.url.split('/assinar/')[1] }))._status === 404 && (await cm('ct_abrir', null, '', { t: lNovo.url.split('/assinar/')[1] })).ok === true);
  check('e o historico registra o link novo', (await cm('ct_detalhe', null, BARBARA.token, { id: gV.id })).eventos.some((e) => /Novo link de assinatura de Pessoa Exemplo gerado por Bárbara/.test(e.texto)));
  await banco('ct_contratos', 'PATCH', 'id=eq.' + gV.id, { token_semente: null });
  check('link criado antes desta mudanca (sem semente): avisa que precisa gerar um novo', (await cm('ct_link', { id: gV.id, assinatura_id: aV.id }, BARBARA.token)).motivo === 'antigo');

  console.log('\n-- alterar contrato (so a copia) e previa --');
  const mt = await cm('ct_modelo_texto', null, BARBARA.token, { id: mCom.id });
  check('a closer recebe o texto do modelo para ajustar uma copia; o visitante nao', mt.ok && /\{\{razao_social\}\}/.test(mt.corpo) && mt.campos.indexOf('valor') >= 0 && (await cm('ct_modelo_texto', null, FORA.token, { id: mCom.id }))._status === 403);
  const modeloAntes = JSON.stringify((await banco('ct_modelos', 'GET', 'select=*&id=eq.' + mCom.id))[0]);
  const EDITADO = mt.corpo.replace('SERVIÇO: {{servico}} por {{valor}}.', '# CLÁUSULA DO SERVIÇO\n\nSERVIÇO: {{servico}} por **{{valor}}**, com as seguintes entregas:\n- Primeira entrega combinada\n- Segunda entrega, **sem custo**') + '\n\nCláusula extra pedida pelo cliente: prazo de 90 dias.';
  const PED = Object.assign({ modelo_id: mCom.id, endereco: 'Rua Um, 1', bonus_ids: [b2.id] }, BASE);
  const antesP = (await banco('ct_contratos', 'GET', 'select=id')).length;
  const pv0 = await cm('ct_previa', Object.assign({}, PED), BARBARA.token);
  const pv1 = await cm('ct_previa', Object.assign({ corpo_personalizado: EDITADO }, PED), BARBARA.token);
  check('a previa mostra o texto ja preenchido e NAO grava nada', pv0.ok && /Empresa Exemplo Ltda/.test(pv0.texto) && /R\$\s5\.000,00/.test(pv0.texto) && !/\{\{/.test(pv0.texto) && pv0.tipo === 'padrao' && (await banco('ct_contratos', 'GET', 'select=id')).length === antesP);
  check('a previa do contrato alterado traz a clausula nova, o bonus e avisa que e personalizado', pv1.ok && pv1.tipo === 'personalizado' && pv1.personalizado === true && /Cláusula extra pedida pelo cliente/.test(pv1.texto) && /Implementação de follow-up/.test(pv1.texto) && /\*\*R\$\s5\.000,00\*\*/.test(pv1.texto));
  check('a previa lista quem assina: no padrao o autorizado assina sozinho; no alterado, ninguem da Start assina sozinho', pv0.signatarios.some((x) => x.automatica) && pv1.signatarios.every((x) => !x.automatica) && pv1.signatarios.some((x) => x.cliente && x.nome === 'Pessoa Exemplo'));
  check('visitante nao pede previa', (await cm('ct_previa', Object.assign({}, PED), FORA.token))._status === 403);
  check('campo inventado no texto alterado e barrado', /desconhecido/.test((await cm('ct_previa', Object.assign({ corpo_personalizado: EDITADO + ' {{campo_inventado}}' }, PED), BARBARA.token)).error || ''));
  check('chave quebrada no texto alterado e barrada (para nao sair "{{valor}" no contrato)', /quebrado/.test((await cm('ct_previa', Object.assign({ corpo_personalizado: EDITADO.replace('{{servico}}', '{{servico}') }, PED), BARBARA.token)).error || ''));
  const gP = await cm('ct_gerar', Object.assign({ idem: idem(), corpo_personalizado: EDITADO }, PED), BARBARA.token);
  const dP = await cm('ct_detalhe', null, BARBARA.token, { id: gP.id });
  check('gerar usa o texto alterado — igual ao da previa (so muda o codigo)', gP.ok && dP.contrato.corpo === pv1.texto.split(pv1.codigo).join(gP.codigo) && dP.contrato.tipo === 'personalizado' && dP.contrato.alterado === true);
  check('REGRA ABSOLUTA: o modelo mestre continua identico, letra por letra', JSON.stringify((await banco('ct_modelos', 'GET', 'select=*&id=eq.' + mCom.id))[0]) === modeloAntes);
  const linhaP = (await banco('ct_contratos', 'GET', 'select=*&id=eq.' + gP.id))[0];
  check('o contrato guarda de onde veio: modelo, versao do modelo, texto original e texto alterado', linhaP.modelo_id === mCom.id && !!linhaP.modelo_atualizado_em && linhaP.personalizacao.original === mt.corpo && linhaP.personalizacao.editado === EDITADO && /Bárbara/.test(linhaP.personalizacao.por));
  check('contrato alterado: nenhuma assinatura interna automatica (cada um assina com a senha)', dP.assinaturas.filter((a) => a.tipo === 'interno').length >= 1 && dP.assinaturas.filter((a) => a.tipo === 'interno').every((a) => a.status === 'pendente'));
  check('a lista marca o contrato como personalizado, e o historico registra', (await cm('ct_lista', null, BARBARA.token)).contratos.filter((x) => x.id === gP.id)[0].alterado === true && dP.eventos.some((e) => /cláusulas alteradas só neste contrato/.test(e.texto)));
  const gIgual = await cm('ct_gerar', Object.assign({ idem: idem(), corpo_personalizado: mt.corpo + '\n' }, PED), BARBARA.token);
  check('abrir o editor e nao mudar nada NAO vira personalizado', gIgual.ok && (await banco('ct_contratos', 'GET', 'select=tipo,personalizacao&id=eq.' + gIgual.id))[0].tipo === 'padrao' && (await banco('ct_contratos', 'GET', 'select=personalizacao&id=eq.' + gIgual.id))[0].personalizacao === null);
  check('a closer ve o texto alterado para continuar numa nova versao; o signatario nao recebe esse campo', dP.contrato.texto_editado === EDITADO && (await cm('ct_detalhe', null, DANIELA.token, { id: gP.id })).contrato.texto_editado === null);
  check('depois de enviado nao existe porta para mudar o texto: o hash guardado continua batendo', ct.sha256(linhaP.corpo) === linhaP.hash && (await cm('ct_detalhe', null, BARBARA.token, { id: gP.id })).contrato.integro === true);
  const pdfP = (await cm('ct_pdf', null, BARBARA.token, { id: gP.id })).pdf.toString('latin1');
  check('o PDF usa o texto alterado, com titulo, negrito e lista de verdade (sem # nem ** sobrando)', /Cl.usula extra pedida pelo cliente/.test(pdfP) && /\/F2 10\.5 Tf \(R\$.5\.000,00/.test(pdfP) && /\(CL.USULA DO SERVI.O\)/.test(pdfP) && /Primeira entrega combinada/.test(pdfP) && pdfP.indexOf('**') < 0 && !/\(# /.test(pdfP));
  check('o PDF do cliente nao diz "personalizado" nem "contrato padrao"', !/personalizado|contrato padr/i.test(pdfP));
  check('a pagina do cliente tambem nao diz que o contrato foi modificado', !/personaliz|alterad|modific/i.test(JSON.stringify(await cm('ct_abrir', null, '', { t: (await cm('ct_link', { id: gP.id, assinatura_id: dP.assinaturas.filter((a) => a.tipo === 'cliente')[0].id }, BARBARA.token)).url.split('/assinar/')[1] }))));

  console.log('\n-- DOCX --');
  const dx = await cm('ct_docx', null, BARBARA.token, { id: gP.id });
  const zp = dx.docx ? abreZip(dx.docx) : {};
  check('Baixar DOCX entrega um .docx de verdade (ZIP com os XML do Word)', dx.ok && dx.docx.slice(0, 2).toString() === 'PK' && /\.docx"/.test(dx.nome) && !!zp['word/document.xml'] && !!zp['[Content_Types].xml'] && !!zp['word/styles.xml'] && !!zp['word/footer1.xml']);
  const xml = zp['word/document.xml'] || '';
  check('o DOCX tem o texto DAQUELE contrato (a clausula alterada), com titulo, negrito e lista', /Cláusula extra pedida pelo cliente/.test(xml) && /<w:pStyle w:val="Titulo2"\/><\/w:pPr><w:r><w:t xml:space="preserve">CLÁUSULA DO SERVIÇO/.test(xml) && /<w:b\/><\/w:rPr><w:t xml:space="preserve">R\$\s5\.000,00/.test(xml) && /Primeira entrega combinada/.test(xml) && xml.indexOf('**') < 0);
  check('o rodape do DOCX traz o codigo/hash/validacao e avisa que o oficial e o PDF', zp['word/footer1.xml'].indexOf(linhaP.hash) > 0 && /verificar\/CTR-/.test(zp['word/footer1.xml']) && /vers.o oficial e imut.vel deste contrato . o PDF/.test(zp['word/footer1.xml']));
  check('sem assinatura nenhuma ainda, o DOCX nao inventa registro de assinaturas', !/Registro de Assinaturas/.test(xml));
  await cm('ct_modelo_salvar', { id: mCom.id, corpo: mt.corpo + '\n\nCLÁUSULA NOVA DO MODELO, criada depois.' }, T);
  const xml2 = abreZip((await cm('ct_docx', null, BARBARA.token, { id: gP.id })).docx)['word/document.xml'];
  check('mudar o modelo DEPOIS nao muda o DOCX de contrato ja gerado (sai do texto congelado)', xml2 === xml && !/CLÁUSULA NOVA DO MODELO/.test(xml2));
  await cm('ct_modelo_salvar', { id: mCom.id, corpo: mt.corpo }, T);
  const depoisDx = (await banco('ct_contratos', 'GET', 'select=*&id=eq.' + gP.id))[0];
  check('baixar o DOCX nao mexe no contrato guardado (texto, hash e data iguais)', depoisDx.corpo === linhaP.corpo && depoisDx.hash === linhaP.hash && depoisDx.updated_at === linhaP.updated_at);
  const xmlFim = abreZip((await cm('ct_docx', null, BARBARA.token, { id: g1.id })).docx)['word/document.xml'];
  check('contrato com assinaturas: o DOCX mostra o registro das assinaturas (nome, metodo e data)', /Registro de Assinaturas e Evidências/.test(xmlFim) && /Método: /.test(xmlFim) && /Pessoa Exemplo/.test(xmlFim));
  check('visitante nao baixa DOCX; signatario do contrato baixa', (await cm('ct_docx', null, FORA.token, { id: gP.id }))._status === 403 && !!(await cm('ct_docx', null, CLOVIS.token, { id: gP.id })).docx);
  check('o mesmo contrato gera sempre o mesmo DOCX, byte a byte', (await cm('ct_docx', null, BARBARA.token, { id: gP.id })).docx.equals(dx.docx));

  /* ---------------------------------------------------------- */
  console.log('\n-- conferencia final: setup, mensalidade, vencimento e signatario --');
  const SVC = 'http://127.0.0.1:54322';
  const zaps = async () => (await (await fetch(SVC + '/__zaps')).json());
  const emails = async () => (await (await fetch(SVC + '/__emails')).json());
  const limpaCaixas = async () => { await fetch(SVC + '/__zaps?limpar=1'); await fetch(SVC + '/__emails?limpar=1'); };
  const modo = (q) => fetch(SVC + '/__modo?' + q);
  const zapAntes = (await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); await banco('settings', 'POST', '', { key: 'whatsapp', value: { instance: 'start-rh' } });
  await banco('settings', 'DELETE', 'key=eq.contratos'); await banco('settings', 'DELETE', 'key=eq.contratos_tique');
  for (const p of [CLOVIS, DANIELA, RAISSA]) await cm('ct_autorizar', { senha: SEN, aceite: true }, p.token);
  // os contratos das secoes anteriores saem da regua, para esta parte olhar um contrato de cada vez
  for (const x of await banco('ct_contratos', 'GET', 'select=id')) await banco('ct_contratos', 'PATCH', 'id=eq.' + x.id, { regua: null });
  const CORPO2 = CORPO + '\n\nSetup: {{setup}}. Mensalidade: {{mensalidade}}, com vencimento no {{vencimento}}.';
  const mNovo = await cm('ct_modelo_salvar', { nome: 'Aceleração em Vendas', corpo: CORPO2, padrao: true }, T);
  const NOVO = Object.assign({}, DADOS, { modelo_id: mNovo.id, valor: '', setup: '1.500,00', mensalidade: '1.250,00', vencimento: '10', email: 'cliente.' + SUF + '@exemplo.test' });
  const pv = await cmCru('ct_previa', Object.assign({ idem: idem() }, NOVO), BARBARA.token);
  check('a previa traz o que a closer vai conferir, com os dados REAIS deste contrato', pv.ok && pv.conferencia.setup.replace(/\s/g, ' ') === 'R$ 1.500,00' && pv.conferencia.mensalidade.replace(/\s/g, ' ') === 'R$ 1.250,00' && pv.conferencia.vencimento === 'Dia 10' && pv.conferencia.signatario === 'Pessoa Exemplo' && pv.contatos.whatsapp === '13999990000' && pv.contatos.email === NOVO.email && pv.cliente_nome === 'Empresa Exemplo', pv.conferencia);
  const antesN = (await banco('ct_contratos', 'GET', 'select=id')).length;
  check('sem conferencia o contrato NAO e enviado', (await cmCru('ct_gerar', Object.assign({ idem: idem() }, NOVO), BARBARA.token))._status === 409 && (await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: {} } }, NOVO), BARBARA.token))._status === 409);
  check('com tres dos quatro itens marcados tambem nao', (await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: { setup: true, mensalidade: true, vencimento: true } } }, NOVO), BARBARA.token))._status === 409);
  const mudou = await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: TUDO_MARCADO } }, NOVO, { mensalidade: '1.350,00' }), BARBARA.token);
  check('mudar um valor depois de conferir INVALIDA a conferencia', mudou._status === 409 && /mudaram depois da conferência/.test(mudou.error), mudou);
  check('trocar o signatario ou o vencimento tambem invalida', (await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: TUDO_MARCADO } }, NOVO, { responsavel: 'Outra Pessoa' }), BARBARA.token))._status === 409 &&
    (await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: TUDO_MARCADO } }, NOVO, { vencimento: '15' }), BARBARA.token))._status === 409);
  check('e nada foi gravado nem enviado nessas tentativas', (await banco('ct_contratos', 'GET', 'select=id')).length === antesN);
  check('dia de vencimento fora de 1 a 31 e recusado', (await cmCru('ct_previa', Object.assign({ idem: idem() }, NOVO, { vencimento: '32' }), BARBARA.token)).ok === false);
  await limpaCaixas();
  const gN = await cmCru('ct_gerar', Object.assign({ idem: idem(), conferencia: { dados: pv.conferencia, marcados: TUDO_MARCADO } }, NOVO), BARBARA.token);
  const lN = (await banco('ct_contratos', 'GET', 'id=eq.' + gN.id))[0];
  check('conferido: o contrato e gerado, com setup, mensalidade e vencimento guardados', gN.ok && lN.setup_centavos === 150000 && lN.mensalidade_centavos === 125000 && lN.vencimento_dia === 10, [gN, lN && lN.setup_centavos]);
  check('fica registrado QUEM conferiu, QUANDO, os dados conferidos e a versao enviada', lN.conferencia.por === 'Bárbara Closer' && !!lN.conferencia.em && lN.conferencia.versao === 1 && lN.conferencia.dados.vencimento === 'Dia 10' && lN.conferencia.dados.email === NOVO.email, lN.conferencia);
  check('o texto usa {{setup}}, {{mensalidade}} e {{vencimento}}; sem "valor", vale a mensalidade', /Setup: R\$\s?1\.500,00\. Mensalidade: R\$\s?1\.250,00, com vencimento no dia 10\./.test(lN.corpo) && /pelo valor de R\$\s?1\.250,00/.test(lN.corpo) && lN.valor_centavos === 125000, lN.corpo.slice(-200));
  const pvSem = await cmCru('ct_previa', Object.assign({ idem: idem() }, DADOS), BARBARA.token);
  check('contrato sem setup, mensalidade ou vencimento diz isso com todas as letras (nada de campo vazio)', pvSem.conferencia.setup === 'Sem setup' && pvSem.conferencia.mensalidade === 'Sem mensalidade' && pvSem.conferencia.vencimento === 'Sem dia de vencimento', pvSem.conferencia);

  console.log('\n-- envio automatico pelos dois canais, sem repetir --');
  let cx = { z: await zaps(), e: await emails() };
  check('um clique: o contrato sai por WhatsApp E por e-mail, uma vez em cada', gN.envio.whatsapp.status === 'enviado' && gN.envio.email.status === 'enviado' && cx.z.length === 1 && cx.e.length === 1, [gN.envio, cx.z.length, cx.e.length]);
  const tokN = (String(cx.e[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  check('WhatsApp: mensagem curta, com o primeiro nome do cliente e o link individual', /^Olá, Pessoa! Tudo bem\?\n\nSeu contrato com a Start Digital está disponível para assinatura\./.test(cx.z[0].text) && cx.z[0].text.indexOf('/assinar/' + tokN) > 0 && cx.z[0].number.indexOf('13999990000') >= 0, cx.z[0]);
  check('e-mail: assunto com o nome, botao REVISAR E ASSINAR CONTRATO, logo da Start e o mesmo link', cx.e[0].subject === 'Pessoa, seu contrato com a Start está disponível' && /REVISAR E ASSINAR CONTRATO/.test(cx.e[0].html) && /icone-192\.png/.test(cx.e[0].html) && />StartDigital</.test(cx.e[0].html) && cx.e[0].html.indexOf('/assinar/' + tokN) > 0 && cx.e[0].to[0] === NOVO.email, cx.e[0].subject);
  let fichas = await banco('ct_envios', 'GET', 'contrato_id=eq.' + gN.id);
  check('cada envio tem a sua ficha unica: contrato + signatario + canal + etapa', fichas.length === 2 && fichas.every((f) => f.etapa === 0 && f.status === 'enviado' && f.tentativas === 1) && new Set(fichas.map((f) => f.canal)).size === 2, fichas);
  const duplicada = await banco('ct_envios', 'POST', '', { contrato_id: gN.id, assinatura_id: fichas[0].assinatura_id, canal: fichas[0].canal, etapa: 0, dia: fichas[0].dia });
  check('o banco recusa uma segunda ficha igual (e isso que impede mensagem repetida)', !Array.isArray(duplicada) && (await banco('ct_envios', 'GET', 'contrato_id=eq.' + gN.id)).length === 2, duplicada);
  let dN = await cm('ct_detalhe', null, BARBARA.token, { id: gN.id });
  check('o contrato mostra o acompanhamento: ativo, 0 de 7, com o proximo lembrete marcado', dN.acompanhamento.status === 'ativa' && dN.acompanhamento.enviados === 0 && dN.acompanhamento.maximo === 7 && !!dN.acompanhamento.proximo && dN.acompanhamento.proximo.hora === 10 && dN.acompanhamento.canais.whatsapp.status === 'enviado' && dN.acompanhamento.canais.email.status === 'enviado', dN.acompanhamento);
  check('e os dados novos: setup, mensalidade, vencimento e quem conferiu', dN.contrato.setup_centavos === 150000 && dN.contrato.mensalidade_centavos === 125000 && dN.contrato.vencimento_dia === 10 && dN.contrato.conferido_por === 'Bárbara Closer' && dN.mexe === true);

  // o agendador: a chave mora no banco e so com ela o tique roda
  await cm('ct_lista', null, T);
  const cron = ((await banco('settings', 'GET', 'select=value&key=eq.contratos_cron'))[0] || {}).value || {};
  check('o agendador tem endereco e chave guardados no banco', /^[0-9a-f]{48}$/.test(cron.k) && !!cron.url, cron.url);
  check('sem a chave certa o tique nao roda', (await cmCru('ct_tique', null, '', { k: 'errada' }))._status === 403 && (await cmCru('ct_tique', null, '', {}))._status === 403);
  const tique = (agora) => cmCru('ct_tique', null, '', { k: cron.k, agora: agora });
  // sexta-feira 05/03/2027, 15h de Brasilia: e o "dia 0" deste contrato
  const fixa = async (id, extra) => banco('ct_contratos', 'PATCH', 'id=eq.' + id, Object.assign({ regua: { ativa: true, inicio: '2027-03-05T18:00:00.000Z' }, expira_em: '2027-12-31T00:00:00.000Z' }, extra || {}));
  await fixa(gN.id);
  for (const f of fichas) await banco('ct_envios', 'PATCH', 'id=eq.' + f.id, { dia: '2027-03-05' });
  await limpaCaixas();

  console.log('\n-- a regua: um lembrete por dia util, ate sete --');
  let t1 = await tique('2027-03-05T20:00:00Z');
  check('no proprio dia do envio nao sai lembrete (o envio inicial nao conta)', t1.ok && t1.rodou && t1.lembretes === 0 && (await zaps()).length === 0, t1);
  await tique('2027-03-06T14:00:00Z'); await tique('2027-03-07T14:00:00Z');
  check('sabado e domingo: nenhuma mensagem', (await zaps()).length === 0 && (await emails()).length === 0);
  await tique('2027-03-08T12:00:00Z');
  check('segunda antes do horario configurado (10h): ainda nao', (await zaps()).length === 0);
  t1 = await tique('2027-03-08T13:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('segunda 10h30: sai o PRIMEIRO lembrete, pelos dois canais', t1.lembretes === 1 && cx.z.length === 1 && cx.e.length === 1, [t1, cx.z.length, cx.e.length]);
  check('com o texto do primeiro lembrete e o MESMO link individual', /Seu contrato com a Start ainda está aguardando assinatura\./.test(cx.z[0].text) && cx.z[0].text.indexOf('/assinar/' + tokN) > 0 && cx.e[0].subject === 'Lembrete: seu contrato com a Start aguarda assinatura' && /ASSINAR MEU CONTRATO/.test(cx.e[0].html) && /Parar de receber/.test(cx.e[0].html), cx.z[0].text);
  await Promise.all([tique('2027-03-08T13:40:00Z'), tique('2027-03-08T13:40:01Z'), tique('2027-03-08T18:00:00Z')]);
  check('chamar o tique de novo no mesmo dia (ate ao mesmo tempo) NAO repete a mensagem', (await zaps()).length === 1 && (await emails()).length === 1);
  await tique('2027-03-09T13:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('terca: segundo lembrete, com OUTRO texto', cx.z.length === 2 && /Passando para lembrar/.test(cx.z[1].text) && cx.e.length === 2, cx.z.length);
  // quarta e feriado cadastrado pela administracao
  const cfgF = await cm('ct_config', { automacao: { feriados: [{ data: '2027-03-10', todo_ano: false, motivo: 'Feriado de teste' }] } }, T);
  check('a administracao cadastra um feriado', cfgF.ok && cfgF.config.automacao.feriados.length === 1, cfgF);
  await tique('2027-03-10T13:30:00Z');
  check('no feriado nada e enviado', (await zaps()).length === 2);
  await tique('2027-03-11T13:30:00Z'); cx.z = await zaps();
  check('quinta: terceiro lembrete (o feriado nao acumulou dois de uma vez)', cx.z.length === 3 && /Precisa de alguma ajuda para concluir\?/.test(cx.z[2].text), cx.z.length);
  check('closer de outro contrato nao pausa este', (await cm('ct_regua', { id: gN.id, acao: 'pausar' }, FERNANDA.token))._status === 403);
  check('a dona do contrato pausa o acompanhamento', (await cm('ct_regua', { id: gN.id, acao: 'pausar' }, BARBARA.token)).ok === true && (await cm('ct_detalhe', null, BARBARA.token, { id: gN.id })).acompanhamento.status === 'pausada');
  await tique('2027-03-12T13:30:00Z');
  check('pausado: sexta nao sai nada', (await zaps()).length === 3);
  check('e retoma', (await cm('ct_regua', { id: gN.id, acao: 'retomar' }, BARBARA.token)).ok === true);
  await tique('2027-03-15T13:30:00Z'); cx.z = await zaps();
  check('segunda: sai UM lembrete (o quarto) — o dia perdido nao acumula', cx.z.length === 4, cx.z.length);
  // um canal cai: so ele e repetido
  await modo('zap=falha');
  await tique('2027-03-16T13:30:00Z'); cx = { z: await zaps(), e: await emails() };
  fichas = (await banco('ct_envios', 'GET', 'contrato_id=eq.' + gN.id + '&etapa=eq.5'));
  check('quinto lembrete com o WhatsApp fora do ar: o e-mail vai, o WhatsApp fica marcado como falha', cx.z.length === 4 && cx.e.length === 5 && fichas.filter((f) => f.canal === 'whatsapp')[0].status === 'falhou' && fichas.filter((f) => f.canal === 'email')[0].status === 'enviado', fichas);
  await modo('zap=ok');
  await tique('2027-03-16T13:31:00Z');
  check('logo em seguida nao insiste (espera alguns minutos entre as tentativas)', (await zaps()).length === 4);
  await banco('ct_envios', 'PATCH', 'id=eq.' + fichas.filter((f) => f.canal === 'whatsapp')[0].id, { atualizado_em: new Date(Date.now() - 600000).toISOString() });
  await tique('2027-03-16T14:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('depois repete SO o WhatsApp — o e-mail, que ja tinha ido, nao sai de novo', cx.z.length === 5 && cx.e.length === 5 && (await banco('ct_envios', 'GET', 'contrato_id=eq.' + gN.id + '&etapa=eq.5&canal=eq.whatsapp'))[0].tentativas === 2, [cx.z.length, cx.e.length]);
  await tique('2027-03-17T13:30:00Z'); await tique('2027-03-18T13:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('sexto e setimo lembretes; o ultimo oferece ajuda', cx.z.length === 7 && /Caso tenha alguma dúvida, nossa equipe está à disposição\./.test(cx.z[6].text), cx.z.length);
  check('os sete textos de WhatsApp sao diferentes entre si', new Set(cx.z.map((m) => m.text)).size === 7);
  dN = await cm('ct_detalhe', null, BARBARA.token, { id: gN.id });
  check('a tela mostra 7 de 7 e o historico de cada envio', dN.acompanhamento.enviados === 7 && dN.acompanhamento.historico.length === 16 && dN.acompanhamento.proximo === null, [dN.acompanhamento.enviados, dN.acompanhamento.historico.length]);
  t1 = await tique('2027-03-19T13:30:00Z'); await tique('2027-03-22T13:30:00Z');
  dN = await cm('ct_detalhe', null, BARBARA.token, { id: gN.id });
  check('depois dos sete: nenhuma mensagem a mais, e o contrato vai para acompanhamento MANUAL', (await zaps()).length === 7 && t1.encerrados === 1 && dN.acompanhamento.status === 'encerrada' && dN.acompanhamento.manual === true, dN.acompanhamento);
  check('sem cancelar o contrato: ele continua aguardando assinatura', dN.contrato.status === 'aguardando' && (await cm('ct_lista', null, BARBARA.token)).contratos.filter((x) => x.id === gN.id)[0].manual === true);
  check('religar nao manda um oitavo lembrete: a tela explica', (await cm('ct_regua', { id: gN.id, acao: 'retomar' }, BARBARA.token)).ok === false);
  check('a trilha guarda os lembretes e o encerramento', dN.eventos.filter((e) => e.tipo === 'lembrete').length >= 7 && dN.eventos.some((e) => e.tipo === 'regua' && /acompanhamento manual/.test(e.texto)));

  console.log('\n-- quem ja assinou nao e cobrado; assinatura, cancelamento e pedido encerram a regua --');
  await cm('ct_revogar', {}, RAISSA.token);
  await limpaCaixas();
  const gR = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'outro.' + SUF + '@exemplo.test' }), BARBARA.token);
  const tokR = (String((await emails())[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  await fixa(gR.id); await banco('ct_envios', 'PATCH', 'contrato_id=eq.' + gR.id, { dia: '2027-03-05' });
  const assR = await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + gR.id);
  check('preparo: a Raissa (sem autorizacao) e o cliente estao pendentes', assR.filter((a) => a.status === 'pendente').length === 2);
  await cm('ct_codigo', { t: tokR, canal: 'email' }, '');
  await cm('ct_validar', { t: tokR, codigo: (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1] }, '');
  await limpaCaixas();
  const asR = await cm('ct_assinar', { t: tokR, nome: 'Pessoa Exemplo', li: true, aceite: true }, '');
  cx = { z: await zaps(), e: await emails() };
  check('o cliente assina e recebe a confirmacao de que a assinatura chegou (falta alguem da Start)', asR.ok && asR.concluido === false && cx.z.length === 1 && /recebemos a sua assinatura/.test(cx.z[0].text) && cx.e.length === 1 && cx.e[0].subject === 'Recebemos a sua assinatura', [cx.z.length, cx.e.length]);
  await limpaCaixas();
  await tique('2027-03-08T13:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('no dia seguinte o cliente NAO e cobrado; a cobranca vai so para quem falta (a Raissa, por e-mail, com o atalho do painel)', cx.z.length === 0 && cx.e.length === 1 && /^raissa\.ct\./.test(cx.e[0].to[0]) && /\/admin#contrato=/.test(cx.e[0].html) && !/Parar de receber/.test(cx.e[0].html), [cx.z.length, cx.e.map((m) => m.to[0])]);
  await limpaCaixas();
  const minhaR = (await cm('ct_detalhe', null, RAISSA.token, { id: gR.id })).assinaturas.filter((a) => a.minha)[0];
  const fimR = await cm('ct_assinar_interno', { id: minhaR.id, senha: SEN }, RAISSA.token);
  cx = { z: await zaps(), e: await emails() };
  check('a ultima assinatura conclui o contrato e a copia final sai sozinha: e-mail com o PDF em anexo e WhatsApp com o link seguro', fimR.ok && cx.e.length === 1 && cx.e[0].subject === 'Pessoa, seu contrato com a Start foi concluído' && cx.e[0].anexos.length === 1 && /^CTR-\d{4}-[A-Z0-9]{6}\.pdf$/.test(cx.e[0].anexos[0].nome) && cx.e[0].anexos[0].tamanho > 2000 &&
    cx.z.length === 1 && /seu contrato com a Start foi concluído com sucesso!/.test(cx.z[0].text) && /Seja bem-vindo à Start Digital!/.test(cx.z[0].text) && /\/assinar\//.test(cx.z[0].text), [cx.e.length, cx.z.length, cx.e[0] && cx.e[0].anexos]);
  await limpaCaixas();
  await tique('2027-03-09T13:30:00Z'); await tique('2027-03-10T13:30:00Z');
  dN = await cm('ct_detalhe', null, T, { id: gR.id });
  check('assinou: a regua para na hora (nenhum lembrete depois)', (await zaps()).length === 0 && (await emails()).length === 0 && dN.acompanhamento.status === 'encerrada' && dN.acompanhamento.motivo === 'assinado', dN.acompanhamento);
  await cm('ct_autorizar', { senha: SEN, aceite: true }, RAISSA.token);
  const gC = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'cancela.' + SUF + '@exemplo.test' }), BARBARA.token);
  await fixa(gC.id); await limpaCaixas();
  await cm('ct_cancelar', { id: gC.id }, BARBARA.token);
  await tique('2027-03-11T13:30:00Z');
  check('contrato cancelado: nenhum lembrete', (await zaps()).length === 0 && (await cm('ct_detalhe', null, T, { id: gC.id })).acompanhamento.motivo === 'cancelado');
  const gPa = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'parar.' + SUF + '@exemplo.test' }), BARBARA.token);
  const tokPa = (String((await emails()).slice(-1)[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  await fixa(gPa.id); await limpaCaixas();
  const pr1 = await cm('ct_parar', { t: tokPa }, '');
  await tique('2027-03-11T13:31:00Z');
  check('o cliente pede para parar os lembretes (link do e-mail): param, e o contrato continua valendo', pr1.ok && pr1.parou === true && (await zaps()).length === 0 && (await cm('ct_detalhe', null, T, { id: gPa.id })).acompanhamento.motivo === 'pedido' && (await cm('ct_abrir', null, '', { t: tokPa })).ok === true);
  const gV2 = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'versao.' + SUF + '@exemplo.test', substitui_id: gPa.id }), BARBARA.token);
  check('nova versao: a regua da versao antiga nao volta, e a nova comeca do zero', gV2.ok && (await cm('ct_detalhe', null, T, { id: gV2.id })).acompanhamento.status === 'ativa' && (await cm('ct_detalhe', null, T, { id: gV2.id })).acompanhamento.enviados === 0);

  console.log('\n-- configuracoes da automacao --');
  check('closer nao muda a automacao', (await cm('ct_config', { automacao: { hora: 9 } }, BARBARA.token))._status === 403);
  check('horario, quantidade e intervalo fora da faixa sao recusados', (await cm('ct_config', { automacao: { hora: 25 } }, T)).ok === false && (await cm('ct_config', { automacao: { maximo: 0 } }, T)).ok === false && (await cm('ct_config', { automacao: { intervalo: 9 } }, T)).ok === false);
  check('mensagem sem o link, ou com campo inventado, e recusada', (await cm('ct_config', { automacao: { msg_inicial: 'Olá, {{cliente_primeiro_nome}}! Assine.' } }, T)).ok === false && (await cm('ct_config', { automacao: { lembretes: ['Oi {{nome_do_cliente}} {{link_assinatura}}'] } }, T)).ok === false);
  check('nao da para desligar os dois canais', (await cm('ct_config', { automacao: { whatsapp: false, email: false } }, T)).ok === false);
  const padraoCfg = (await cm('ct_admin', null, T)).config.automacao;
  check('os padroes pedidos ja vem configurados: ligada, 1 dia util, 7 lembretes, 10h, dois canais', padraoCfg.ativo === true && padraoCfg.intervalo === 1 && padraoCfg.maximo === 7 && padraoCfg.hora === 10 && padraoCfg.whatsapp === true && padraoCfg.email === true && padraoCfg.lembretes.length === 7);
  const cfg2 = await cm('ct_config', { automacao: { hora: 14, maximo: 2, whatsapp: false, feriados: [], lembretes: ['Texto proprio {{cliente_primeiro_nome}}: {{link_assinatura}}'] } }, T);
  check('a administracao troca horario, quantidade, canal e o texto do primeiro lembrete', cfg2.ok && cfg2.config.automacao.hora === 14 && cfg2.config.automacao.maximo === 2 && cfg2.config.automacao.lembretes[0].indexOf('Texto proprio') === 0 && cfg2.config.automacao.lembretes[1] === padraoCfg.lembretes[1]);
  await fixa(gV2.id); await banco('ct_envios', 'PATCH', 'contrato_id=eq.' + gV2.id, { dia: '2027-03-05' }); await limpaCaixas();
  await tique('2027-03-08T13:30:00Z');
  check('com o horario em 14h, as 10h30 nada sai', (await emails()).length === 0);
  await tique('2027-03-08T17:30:00Z'); cx = { z: await zaps(), e: await emails() };
  check('as 14h30 sai — so por e-mail (o WhatsApp foi desligado)', cx.e.length === 1 && cx.z.length === 0, [cx.e.length, cx.z.length]);
  await cm('ct_config', { automacao: { whatsapp: true } }, T);
  await tique('2027-03-09T17:30:00Z'); cx.z = await zaps();
  check('WhatsApp religado: o lembrete usa o texto que a administracao escreveu... no primeiro; o segundo segue o padrao', cx.z.length === 1 && /Passando para lembrar/.test(cx.z[0].text), cx.z.map((m) => m.text));
  await tique('2027-03-10T17:30:00Z'); await tique('2027-03-11T17:30:00Z');
  check('com o limite em 2, depois do segundo lembrete o contrato vai para o acompanhamento manual', (await zaps()).length === 1 && (await cm('ct_detalhe', null, T, { id: gV2.id })).acompanhamento.manual === true);
  await cm('ct_config', { automacao: { ativo: false } }, T);
  await limpaCaixas();
  const gD = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'desligada.' + SUF + '@exemplo.test' }), BARBARA.token);
  cx = { z: await zaps(), e: await emails() };
  check('automacao desligada: o contrato ainda e enviado pelos dois canais, mas sem regua de lembretes', gD.ok && cx.z.length === 1 && cx.e.length === 1 && (await cm('ct_detalhe', null, T, { id: gD.id })).acompanhamento.status === 'sem');
  await banco('settings', 'DELETE', 'key=eq.contratos');
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); if (zapAntes) await banco('settings', 'POST', '', { key: 'whatsapp', value: zapAntes.value });
  const libR = require('../api/_lib/ct-regua.js');
  const cfgP = libR.normaliza({});
  check('dias uteis: sabado, domingo e feriado nacional de data fixa nao contam', libR.diaUtil('2027-03-05', cfgP) && !libR.diaUtil('2027-03-06', cfgP) && !libR.diaUtil('2027-03-07', cfgP) && !libR.diaUtil('2027-12-25', cfgP) && !libR.diaUtil('2028-09-07', cfgP) && libR.uteisEntre('2027-03-05', '2027-03-08', cfgP) === 1 && libR.proximoUtil('2027-03-05', cfgP, 1) === '2027-03-08');
  check('o relogio usa o horario de Sao Paulo (23h de la ainda e o mesmo dia, mesmo ja sendo outro dia em UTC)', (function () { process.env.CT_RELOGIO_TESTE = '1'; const r = libR.relogio('2027-03-06T02:00:00Z'); return r.dia === '2027-03-05' && r.hora === 23; })());

  console.log('\n-- assinatura visual: cursiva, rubrica e o desenho dentro do PDF --');
  const libV = require('../api/_lib/ct-visual.js');
  // uma figura PNG de teste: um traco ondulado (ou, se "cheio", um borrao que cobre tudo)
  const rabisco = function (w, h, cheio) {
    const t = Buffer.alloc(w * h);
    if (cheio) t.fill(255);
    else for (let x = 10; x < w - 10; x++) { const y = Math.round(h / 2 + Math.sin(x / 14) * h / 4); for (let k = -2; k <= 2; k++) t[(y + k) * w + x] = 255; }
    return 'data:image/png;base64,' + libV.fazPng(w, h, t).toString('base64');
  };
  const FIG = { tipo: 'cursiva', estilo: 2, assinatura: rabisco(600, 200), rubrica: rabisco(240, 160) };
  const v1 = libV.limpa(FIG);
  check('a figura da assinatura e aberta, conferida e refeita do zero (com a mascara que o PDF usa)', !!v1 && v1.tipo === 'cursiva' && v1.estilo === 2 && v1.a.w === 600 && v1.a.h === 200 && !!v1.a.alfa && !!libV.lePng(Buffer.from(v1.a.png, 'base64')) && v1.r.w === 240);
  check('folha em branco, borrao, figura gigante e arquivo que nao e PNG sao recusados', libV.limpa({ assinatura: 'data:image/png;base64,' + libV.fazPng(600, 200, Buffer.alloc(120000)).toString('base64') }) === null &&
    libV.limpa({ assinatura: rabisco(600, 200, true) }) === null && libV.limpa({ assinatura: rabisco(1200, 400) }) === null && libV.limpa({ assinatura: 'data:image/jpeg;base64,AAAA' }) === null &&
    libV.limpa({ assinatura: 'data:image/png;base64,' + Buffer.from('isto nao e uma figura').toString('base64') }) === null && libV.limpa(null) === null);
  check('sem rubrica a assinatura vale; rubrica ruim e ignorada', libV.limpa({ assinatura: FIG.assinatura, rubrica: 'x' }).r === null);
  check('a senha mestra nao escolhe assinatura (nao e uma pessoa)', (await cm('ct_minha_visual', FIG, T))._status === 403);
  check('sem a rubrica o signatario interno nao salva', (await cm('ct_minha_visual', { tipo: 'cursiva', estilo: 1, assinatura: FIG.assinatura }, CLOVIS.token)).ok === false);
  const svV = await cm('ct_minha_visual', FIG, CLOVIS.token);
  const minhaV = await cm('ct_minha_assinatura', null, CLOVIS.token);
  check('o Clóvis escolhe a assinatura e a rubrica uma vez, e o painel mostra de volta', svV.ok === true && /^data:image\/png;base64,/.test(minhaV.visual.assinatura) && /^data:image\/png;base64,/.test(minhaV.visual.rubrica) &&
    (await cm('ct_minha_assinatura', null, DANIELA.token)).visual === null, svV);
  for (const p of [CLOVIS, DANIELA, RAISSA]) await cm('ct_autorizar', { senha: SEN, aceite: true }, p.token);
  await limpaCaixas();
  const gFig = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'visual.' + SUF + '@exemplo.test' }), BARBARA.token);
  const tokFig = (String((await emails())[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  const assFig = await banco('ct_assinaturas', 'GET', 'contrato_id=eq.' + gFig.id);
  const doClovis = assFig.filter((a) => a.user_id === CLOVIS.uid)[0], daDaniela = assFig.filter((a) => a.user_id === DANIELA.uid)[0];
  check('a assinatura automatica do Clóvis ja leva a figura dele, copiada para o contrato; a da Daniela (que nao escolheu) vai sem', doClovis.status === 'assinado' && !!doClovis.visual && !!doClovis.visual.a.alfa && daDaniela.status === 'assinado' && !daDaniela.visual);
  await cm('ct_codigo', { t: tokFig, canal: 'email' }, '');
  await cm('ct_validar', { t: tokFig, codigo: (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1] }, '');
  const asFig = await cm('ct_assinar', { t: tokFig, nome: 'Pessoa Exemplo', li: true, aceite: true, visual: { tipo: 'desenho', assinatura: rabisco(600, 200), rubrica: rabisco(240, 160) } }, '');
  const dFig = await cm('ct_detalhe', null, T, { id: gFig.id });
  const cliFig = dFig.assinaturas.filter((a) => a.tipo === 'cliente')[0];
  check('o cliente assina com a figura desenhada e a rubrica; o painel recebe a figura para mostrar, sem os dados internos do PDF', asFig.ok && asFig.concluido === true && !!cliFig.visual && cliFig.visual.tipo === 'desenho' &&
    /^data:image\/png/.test(cliFig.visual.assinatura) && JSON.stringify(dFig).indexOf('"alfa"') < 0 && /assinatura desenhada e rubrica/.test(dFig.eventos.map((e) => e.texto).join('|')), asFig);
  const cFig = (await banco('ct_contratos', 'GET', 'id=eq.' + gFig.id))[0];
  const pdfFig = (await cm('ct_pdf', null, BARBARA.token, { id: gFig.id })).pdf, txtFig = pdfFig.toString('latin1');
  check('o PDF final traz o quadro "Assinaturas" com as figuras (2 pessoas com assinatura e rubrica = 4 figuras)', cFig.pdf_layout === 4 && /\(Assinaturas\) Tj/.test(txtFig) && (txtFig.match(/\/SMask \d+ 0 R/g) || []).length === 4 &&
    /Assinado eletronicamente em/.test(txtFig) && (txtFig.match(/\/Im\d+ Do/g) || []).length >= 4, [cFig.pdf_layout, (txtFig.match(/\/SMask \d+ 0 R/g) || []).length, (txtFig.match(/\/Im\d+ Do/g) || []).length]);
  check('e continua batendo com o hash guardado na conclusao (gerar de novo da o mesmo arquivo)', crypto.createHash('sha256').update(pdfFig).digest('hex') === cFig.pdf_hash);
  await cm('ct_minha_visual', { tipo: 'cursiva', estilo: 3, assinatura: rabisco(500, 180), rubrica: rabisco(200, 140) }, CLOVIS.token);
  check('o Clóvis troca de assinatura e o contrato ja assinado NAO muda (o PDF continua identico)', crypto.createHash('sha256').update((await cm('ct_pdf', null, BARBARA.token, { id: gFig.id })).pdf).digest('hex') === cFig.pdf_hash);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + gFig.id, { pdf_layout: 3 });
  const pAntigo = (await cm('ct_pdf', null, BARBARA.token, { id: gFig.id })).pdf.toString('latin1');
  check('contrato fechado no desenho antigo continua saindo como era (sem figuras)', !/\/SMask/.test(pAntigo) && !/\(Assinaturas\) Tj/.test(pAntigo));
  await banco('ct_contratos', 'PATCH', 'id=eq.' + gFig.id, { pdf_layout: 4, campos: [{ quem: 'cliente', tipo: 'assinatura', pagina: 0, x: 0.55, y: 0.8, w: 0.3, h: 0.06 },
    { quem: 'u:' + CLOVIS.uid, tipo: 'rubrica', pagina: 0, x: 0.1, y: 0.9, w: 0.08, h: 0.04 }, { quem: 'cliente', tipo: 'assinatura', pagina: 99, x: 0.1, y: 0.1, w: 0.2, h: 0.05 }, { bobagem: true }] });
  const pPos = (await cm('ct_pdf', null, BARBARA.token, { id: gFig.id })).pdf.toString('latin1');
  check('com posicoes escolhidas, cada figura vai no lugar marcado (posicao invalida e ignorada); quem ficou sem lugar para a assinatura vai no quadro ao final', /\(Assinaturas\) Tj/.test(pPos) && (pPos.match(/\/Im\d+ Do/g) || []).length === 3, (pPos.match(/\/Im\d+ Do/g) || []).length);
  await banco('ct_contratos', 'PATCH', 'id=eq.' + gFig.id, { campos: null });
  await limpaCaixas();
  const gSem = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'semfigura.' + SUF + '@exemplo.test' }), BARBARA.token);
  const tokSem = (String((await emails())[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  await cm('ct_codigo', { t: tokSem, canal: 'email' }, '');
  await cm('ct_validar', { t: tokSem, codigo: (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1] }, '');
  const asSem = await cm('ct_assinar', { t: tokSem, nome: 'Pessoa Exemplo', li: true, aceite: true, visual: { assinatura: 'data:image/png;base64,AAAA' } }, '');
  const pSem = (await cm('ct_pdf', null, BARBARA.token, { id: gSem.id })).pdf.toString('latin1');
  check('se a figura nao vier (ou vier estragada), a assinatura eletronica vale do mesmo jeito; no quadro fica "Assinado eletronicamente"', asSem.ok === true && asSem.concluido === true && /\(Assinado eletronicamente\) Tj/.test(pSem) && (pSem.match(/\/SMask \d+ 0 R/g) || []).length === 2, asSem);
  const SITE = process.env.BASE_URL || 'http://localhost:3000';
  const fN9 = await fetch(SITE + '/api/comercial?action=ct_fonte&n=9'), fN1 = await fetch(SITE + '/api/comercial?action=ct_fonte&n=1');
  const bN1 = Buffer.from(await fN1.arrayBuffer());
  check('as letras cursivas saem do proprio sistema, e so se o arquivo for exatamente o esperado (arquivo diferente e recusado)', fN9.status === 404 &&
    ((fN1.status === 200 && /font\/woff2/.test(fN1.headers.get('content-type') || '') && crypto.createHash('sha256').update(bN1).digest('hex') === 'c59dc73d29daf142ef2431f455d21464172374aa750d793a79d608735db2d856') || fN1.status === 502), [fN9.status, fN1.status]);

  console.log('\n-- posicionar assinaturas: desenho das paginas, campos do contrato e padrao do modelo --');
  const pvP = await cmCru('ct_previa', NOVO, BARBARA.token);
  check('a previa traz o desenho das paginas (o mesmo do PDF) e quem assina, cada um com a sua chave', pvP.ok && pvP.desenho.paginas.length >= 1 && pvP.desenho.largura > 500 && pvP.desenho.paginas[0].some((l) => /Contrato CTR-/.test(l.txt || '')) &&
    pvP.signatarios.filter((x) => x.quem === 'cliente').length === 1 && pvP.signatarios.some((x) => x.quem === 'u:' + CLOVIS.uid) && pvP.campos_padrao.length === 0 && pvP.pode_padrao === false, pvP.signatarios);
  const POS = [{ quem: 'cliente', tipo: 'assinatura', pagina: 0, x: 0.55, y: 0.8, w: 0.3, h: 0.06 }, { quem: 'cliente', tipo: 'rubrica', pagina: 0, x: 0.85, y: 0.9, w: 0.1, h: 0.038 },
    { quem: 'u:' + CLOVIS.uid, tipo: 'assinatura', pagina: 0, x: 0.1, y: 0.8, w: 0.3, h: 0.06 }, { quem: 'u:' + FORA.uid, tipo: 'assinatura', pagina: 0, x: 0.1, y: 0.5, w: 0.3, h: 0.06 }];
  const conferida = { dados: pvP.conferencia, marcados: TUDO_MARCADO };
  check('campo em pagina que nao existe trava o envio (o documento mudou de tamanho)', (await cmCru('ct_gerar', Object.assign({ idem: idem() }, NOVO, { conferencia: Object.assign({}, conferida, { campos: [{ quem: 'cliente', tipo: 'assinatura', pagina: 50, x: 0.1, y: 0.1, w: 0.3, h: 0.06 }] }) }), BARBARA.token))._status === 409);
  await limpaCaixas();
  const gPos = await cmCru('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'pos.' + SUF + '@exemplo.test', conferencia: Object.assign({}, conferida, { campos: POS }) }), BARBARA.token);
  const tokPos = (String((await emails())[0].text).match(/\/assinar\/([A-Za-z0-9_-]{40,60})/) || [])[1];
  const cPos = (await banco('ct_contratos', 'GET', 'id=eq.' + gPos.id))[0];
  check('as posicoes ficam guardadas no contrato — so as de quem realmente assina (quem nao e signatario fica de fora)', gPos.ok && (cPos.campos || []).length === 3 && cPos.campos.every((c) => c.quem === 'cliente' || c.quem === 'u:' + CLOVIS.uid) &&
    /Assinaturas posicionadas no documento: 3 campos definidos por/.test((await cm('ct_detalhe', null, T, { id: gPos.id })).eventos.map((e) => e.texto).join('|')), gPos);
  const abrPos = await cm('ct_abrir', null, '', { t: tokPos });
  check('a pagina do cliente fica sabendo onde a assinatura e a rubrica dele vao aparecer', JSON.stringify(abrPos.locais) === JSON.stringify([{ tipo: 'assinatura', pagina: 1 }, { tipo: 'rubrica', pagina: 1 }]), abrPos.locais);
  await cm('ct_codigo', { t: tokPos, canal: 'email' }, '');
  await cm('ct_validar', { t: tokPos, codigo: (String((await ultimoEmail()).text).match(/\b(\d{6})\b/) || [])[1] }, '');
  const asPos = await cm('ct_assinar', { t: tokPos, nome: 'Pessoa Exemplo', li: true, aceite: true, visual: FIG }, '');
  const pdfPos = (await cm('ct_pdf', null, BARBARA.token, { id: gPos.id })).pdf, txtPos = pdfPos.toString('latin1');
  check('no PDF, cada figura vai no lugar marcado (3 campos = 3 figuras) e quem ficou sem lugar aparece no quadro ao final', asPos.ok && asPos.concluido === true && (txtPos.match(/\/Im\d+ Do/g) || []).length === 3 && /\(Assinaturas\) Tj/.test(txtPos) &&
    /\(Assinado eletronicamente\) Tj/.test(txtPos) && crypto.createHash('sha256').update(pdfPos).digest('hex') === (await banco('ct_contratos', 'GET', 'id=eq.' + gPos.id))[0].pdf_hash, (txtPos.match(/\/Im\d+ Do/g) || []).length);
  check('a closer nao salva posicao padrao no modelo (isso e de quem cuida dos modelos)', (await cm('ct_desenho', { modelo_id: mNovo.id, paginas: pvP.desenho.paginas.length, campos: POS }, BARBARA.token))._status === 403);
  const antesMod = (await banco('ct_modelos', 'GET', 'id=eq.' + mNovo.id))[0].updated_at;
  const sdP = await cm('ct_desenho', { modelo_id: mNovo.id, paginas: pvP.desenho.paginas.length, campos: POS }, T);
  const pvP2 = await cmCru('ct_previa', NOVO, BARBARA.token);
  check('o gestor salva as posicoes no modelo (sem mexer na versao do texto) e a proxima previa ja vem com elas', sdP.ok && sdP.campos === 4 && pvP2.campos_padrao.length === 3 && (await banco('ct_modelos', 'GET', 'id=eq.' + mNovo.id))[0].updated_at === antesMod, sdP);
  const gPad = await cm('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'padrao.' + SUF + '@exemplo.test' }), BARBARA.token);
  check('contrato novo, sem a closer mexer, nasce com as posicoes do modelo', ((await banco('ct_contratos', 'GET', 'id=eq.' + gPad.id))[0].campos || []).length === 3 &&
    /\(posições padrão do modelo\)/.test((await cm('ct_detalhe', null, T, { id: gPad.id })).eventos.map((e) => e.texto).join('|')));
  const gQuadro = await cmCru('ct_gerar', Object.assign({ idem: idem() }, NOVO, { email: 'quadro.' + SUF + '@exemplo.test', conferencia: Object.assign({}, conferida, { campos: [] }) }), BARBARA.token);
  check('se a closer limpar tudo, este contrato fica no quadro padrao (o modelo nao e imposto)', gQuadro.ok && (await banco('ct_contratos', 'GET', 'id=eq.' + gQuadro.id))[0].campos === null);
  await banco('ct_modelos', 'PATCH', 'id=eq.' + mNovo.id, { campos: { paginas: 9, itens: POS } });
  const pvP3 = await cmCru('ct_previa', NOVO, BARBARA.token);
  check('se o documento ficou com outro numero de paginas, as posicoes do modelo NAO sao aplicadas as cegas (a tela avisa)', pvP3.campos_padrao.length === 0 && pvP3.campos_padrao_fora === true);
  const sdZ = await cm('ct_desenho', { modelo_id: mNovo.id, paginas: 1, campos: [] }, T);
  check('da para apagar as posicoes padrao do modelo', sdZ.ok && (await banco('ct_modelos', 'GET', 'id=eq.' + mNovo.id))[0].campos === null);

  console.log('\n-- arquivos --');
  const raiz = path.join(__dirname, '..');
  const sql = fs.readFileSync(path.join(raiz, 'sql', '2026-12-06-contratos.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao cria as 6 tabelas com RLS e nao mexe em tabela antiga', ['ct_modelos', 'ct_signatarios', 'ct_autorizacoes', 'ct_contratos', 'ct_assinaturas', 'ct_eventos'].every((t) => new RegExp('create table if not exists public\\.' + t).test(sql) && new RegExp('alter table public\\.' + t + '\\s+enable row level security').test(sql)) && !/drop\s|delete\s+from|alter table public\.(?!ct_)/i.test(sql));
  const fonte = fs.readFileSync(path.join(raiz, 'api', 'comercial.js'), 'utf8');
  const acoes = Array.from(new Set((fonte.match(/action === '(ct_[a-z_]+)'/g) || []).map((x) => x.replace(/action === |'/g, '')).concat((fonte.match(/'(ct_(?:abrir|codigo|validar|assinar|pdf_publico|verificar|parar))'/g) || []).map((x) => x.replace(/'/g, '')))));
  const PUB = ['ct_abrir', 'ct_codigo', 'ct_validar', 'ct_assinar', 'ct_pdf_publico', 'ct_verificar', 'ct_tique', 'ct_parar', 'ct_fonte'];
  check('toda acao ct_ esta classificada (' + acoes.length + '), e as publicas estao declaradas de proposito', acoes.length >= 20 && acoes.filter((a) => PUB.indexOf(a) < 0).every((a) => perms.ACOES[a] === 'livre') && PUB.every((a) => perms.SEM_MODULO.indexOf(a) >= 0), acoes.filter((a) => PUB.indexOf(a) < 0 && !perms.ACOES[a]));
  const lib = fs.readFileSync(path.join(raiz, 'api', '_lib', 'contratos.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const sql2 = fs.readFileSync(path.join(raiz, 'sql', '2026-12-07-contratos-bonus.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao dos bonus cria ct_bonus com RLS e so acrescenta colunas em ct_contratos', /create table if not exists public\.ct_bonus/.test(sql2) && /alter table public\.ct_bonus\s+enable row level security/.test(sql2) && (sql2.match(/alter table public\.ct_contratos add column if not exists/g) || []).length === 3 && !/drop\s|delete\s+from|alter table public\.(?!ct_)/i.test(sql2));
  const sql3 = fs.readFileSync(path.join(raiz, 'sql', '2026-12-08-contratos-links-e-personalizacao.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao de links e personalizacao so acrescenta 3 colunas em ct_contratos', (sql3.match(/alter table public\.ct_contratos add column if not exists/g) || []).length === 3 && !/drop\s|delete\s+from|create table|alter table public\.(?!ct_contratos)/i.test(sql3));
  const tela = fs.readFileSync(path.join(raiz, 'public', 'assinar.html'), 'utf8');
  check('a comemoracao da assinatura respeita quem pediu menos animacao e a pagina nao carrega nada de fora (so arquivos do proprio sistema)', /prefers-reduced-motion/.test(tela) && /as-festa/.test(tela) && !/<script[^>]+src=(?!"\/js\/)|https?:\/\/(?!www\.w3\.org)/.test(tela) && !/https?:\/\//.test(fs.readFileSync(path.join(raiz, 'public', 'js', 'assinatura-visual.js'), 'utf8')));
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
