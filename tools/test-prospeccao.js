'use strict';
// ============================================================
// TESTE — PROSPECÇÃO, etapa 1 (base do módulo)
//
// Confere, contra os espelhos locais (banco de mentira):
//   1. quem pode o quê: o Dono pode tudo; os demais só o que o Dono
//      marcou — e a tranca é no servidor, ação por ação;
//   2. importar planilha: a prévia não grava nada e diz exatamente o
//      que vai acontecer (válidos, inválidos, repetidos, já existentes);
//   3. um cadastro por empresa: o mesmo CNPJ ou o mesmo telefone nunca
//      viram dois contatos, por nenhum caminho;
//   4. lista de bloqueio: quem pediu para parar não entra em lista
//      nenhuma, nem por planilha, nem por reaproveitamento;
//   5. telefone não é autorização: todo contato nasce "não verificada";
//   6. leads: busca, filtros, quadro (Kanban), ficha, histórico;
//   7. listas: números ao vivo, tirar contato, apagar sem perder dado;
//   8. reaproveitar a base e exportar (com registro de quem exportou);
//   9. Meus WhatsApps: criar a conexão, QR code, estado que vem do servidor,
//      mesmo telefone em duas conexões, limite do plano, remover — e a
//      garantia de que este módulo nunca mexe na conexão de outra área.
//  10. lista pelo Google Maps (Apify): teto de gasto, importação em páginas,
//      um cadastro por empresa, bloqueado fora, falha e interrupção no meio.
//
// Uso:  node tools/test-prospeccao.js   (com a variável ADMIN_PASSWORD no terminal; veja o CLAUDE.md, parte 7)
// ============================================================
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const SUF = Date.now().toString(36);
let ok = 0, falhas = 0, T = '';
if (!SENHA) { console.error('Falta a senha de teste. Defina a variável ADMIN_PASSWORD no terminal e rode:  node tools/test-prospeccao.js'); process.exit(1); }

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 500) : '')); }
}
async function chama(rota, action, body, params, token) {
  const qs = new URLSearchParams(Object.assign({ action: action }, params || {}));
  const r = await fetch(BASE + '/api/' + rota + '?' + qs, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token === undefined ? T : token) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
const pr = function (action, body, params, token) { return chama('comercial', action, body, params, token); };
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
// números que não se repetem entre uma rodada e outra do teste (o espelho guarda os dados)
const N = String(Date.now()).slice(-7);
const fone = function (i) { return '5513' + '9' + N + String(i); };                 // 55 + 13 + 9 dígitos
// CNPJ válido montado na hora (com os dois dígitos verificadores certos)
function cnpj(i) {
  const base = ('00' + N + String(i)).slice(-8) + '0001';
  const dv = function (b) { let s = 0, p = b.length - 7; for (let k = 0; k < b.length; k++) { s += Number(b[k]) * p; p = p === 2 ? 9 : p - 1; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(base), d2 = dv(base + d1);
  return base + d1 + d2;
}

(async function () {
  const entra = await chama('admin', 'login', { password: SENHA }, null, '');
  T = entra.token;
  if (!T) { console.error('Não consegui entrar com a senha mestra.', entra); process.exit(1); }

  // ---------------------------------------------------------------
  console.log('\n-- o Dono enxerga o módulo --');
  const eu = await pr('pr_eu');
  check('o Dono pode tudo', eu.ok === true && eu.dono === true && eu.capacidades.length === 7, eu);
  check('o caminho do lead tem as 14 etapas pedidas', eu.etapas.length === 14 && eu.etapas[0].chave === 'novo' && eu.etapas[13].chave === 'perdido', eu.etapas);
  check('o menu do Dono tem Leads e Disparos da Prospecção', Array.isArray(entra.menu) && entra.menu.indexOf('prleads') >= 0 && entra.menu.indexOf('prdisparos') >= 0, entra.menu);
  const semCracha = await pr('pr_leads', null, null, '');
  check('sem entrar no painel, ninguém lê os leads', semCracha.ok === false && semCracha._status === 401, semCracha._status);

  // ---------------------------------------------------------------
  console.log('\n-- segmentos --');
  const seg = await pr('pr_segmento_salvar', { nome: 'Advogados ' + SUF, nicho: 'Advocacia', descricao: 'Escritórios' });
  check('cria o segmento', seg.ok === true && !!seg.segmento.id, seg);
  const SEG = seg.segmento.id;
  const segIgual = await pr('pr_segmento_salvar', { nome: 'ADVOGADOS ' + SUF.toUpperCase() });
  check('não cria dois segmentos com o mesmo nome (maiúscula não engana)', segIgual.ok === false && segIgual._status === 409, segIgual);
  const segVazio = await pr('pr_segmento_salvar', { nome: '   ' });
  check('segmento sem nome é recusado', segVazio.ok === false, segVazio);
  const segEdita = await pr('pr_segmento_salvar', { id: SEG, nome: 'Advogados ' + SUF, nicho: 'Advocacia', descricao: 'Trabalhista e cível', ativo: true });
  check('edita o segmento', segEdita.ok === true && segEdita.segmento.descricao === 'Trabalhista e cível', segEdita);

  // ---------------------------------------------------------------
  console.log('\n-- importar planilha: a prévia --');
  const C1 = cnpj(1), C2 = cnpj(2), F1 = fone(1), F2 = fone(2), F3 = fone(3), F4 = fone(4);
  const linhas = [
    { nome_fantasia: 'Escritório Álvares ' + SUF, telefone: '(13) 9' + F1.slice(5, 9) + '-' + F1.slice(9), cidade: 'Santos', uf: 'sp', email: 'contato@alvares.example' },
    { razao_social: 'Beta Advocacia Ltda ' + SUF, cnpj: C1.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'), telefone: F2, capital_social: '150.000,00' },
    { nome_fantasia: 'Sem contato nenhum' },
    { nome_fantasia: 'Telefone torto', telefone: '12345' },
    { nome_fantasia: 'Álvares repetido', telefone: F1 },
    { nome_fantasia: 'CNPJ errado', cnpj: '11.111.111/1111-11' },
    { nome_fantasia: 'Autorizou ' + SUF, telefone: F3, autorizacao: 'Sim' }
  ];
  const antesLeads = (await pr('pr_leads')).total;
  const previa = await pr('pr_importar', { simular: true, linhas: linhas });
  check('a prévia conta: 3 novos, 1 repetido, 3 inválidos', previa.ok === true && previa.resumo.novos === 3 && previa.resumo.duplicados === 1 && previa.resumo.invalidos === 3 && previa.resumo.validos === 3, previa.resumo);
  check('a prévia diz o motivo de cada inválido', previa.linhas[2].motivo === 'sem telefone e sem CNPJ' && /fora do formato/.test(previa.linhas[3].motivo), previa.linhas);
  check('a prévia devolve as chaves de cada linha (para achar repetidas entre levas)', previa.linhas[1].chaves.indexOf('c' + C1) >= 0 && previa.linhas[1].chaves.indexOf('t' + F2) >= 0, previa.linhas[1]);
  check('a prévia NÃO grava nada', (await pr('pr_leads')).total === antesLeads);
  const semLista = await pr('pr_importar', { linhas: linhas });
  check('importar de verdade exige uma lista', semLista.ok === false && semLista._status === 404, semLista);

  // ---------------------------------------------------------------
  console.log('\n-- importar planilha: de verdade --');
  const lista = await pr('pr_lista_criar', { nome: 'Advogados Santos ' + SUF, nicho: 'Advogados', origem: 'planilha', segmento_id: SEG });
  check('cria a lista', lista.ok === true && !!lista.id, lista);
  const L1 = lista.id;
  const naoPronta = (await pr('pr_listas')).listas.filter(function (l) { return l.id === L1; })[0];
  check('a lista nasce marcada como "gerando" (se a importação parar no meio, dá para ver)', naoPronta && naoPronta.status === 'gerando', naoPronta);
  const imp = await pr('pr_importar', { lista_id: L1, linhas: linhas });
  check('importou os 3 válidos', imp.ok === true && imp.na_lista === 3 && imp.resumo.novos === 3, imp);
  await pr('pr_lista_fechar', { id: L1, resumo: Object.assign({ arquivo: 'advogados.csv' }, imp.resumo) });
  const l1 = (await pr('pr_listas')).listas.filter(function (l) { return l.id === L1; })[0];
  check('a lista mostra os números ao vivo', l1.total === 3 && l1.com_telefone === 3 && l1.autorizados === 1 && l1.status === 'pronta' && l1.segmento === 'Advogados ' + SUF, l1);
  check('o resumo da importação fica guardado', l1.resumo && l1.resumo.invalidos === 3 && l1.resumo.duplicados === 1 && l1.resumo.arquivo === 'advogados.csv', l1.resumo);
  const daLista = await pr('pr_leads', null, { lista: L1 });
  check('os contatos da lista aparecem', daLista.total === 3 && daLista.itens.length === 3, daLista.total);
  const alvares = daLista.itens.filter(function (x) { return x.telefone === F1; })[0];
  const beta = daLista.itens.filter(function (x) { return x.cnpj === C1; })[0];
  const autorizou = daLista.itens.filter(function (x) { return x.telefone === F3; })[0];
  check('o telefone é guardado limpo, com 55 e DDD', !!alvares && alvares.telefone === F1, daLista.itens.map(function (x) { return x.telefone; }));
  check('UF em maiúscula, segmento da lista e origem "planilha"', alvares.uf === 'SP' && alvares.segmento_id === SEG && alvares.origem === 'planilha', alvares);
  check('capital social em formato brasileiro vira número', !!beta && beta.capital_social === 150000, beta && beta.capital_social);
  check('TELEFONE NÃO É AUTORIZAÇÃO: quem veio da planilha nasce "não verificada"', alvares.autorizacao === 'nao_verificada' && beta.autorizacao === 'nao_verificada', [alvares.autorizacao, beta.autorizacao]);
  check('só quem a planilha diz que autorizou entra como autorizado (com a origem anotada)', autorizou.autorizacao === 'autorizado' && /planilha/i.test(autorizou.autorizacao_obs) && autorizou.etapa === 'autorizado', autorizou);
  const cruBeta = (await banco('pr_contatos', 'GET', 'id=eq.' + beta.id))[0];
  check('o texto de busca fica sem acento e em minúscula', /beta advocacia/.test(cruBeta.busca) && cruBeta.busca === cruBeta.busca.toLowerCase(), cruBeta.busca);

  // ---------------------------------------------------------------
  console.log('\n-- um cadastro por empresa --');
  const totalAntes = (await pr('pr_leads')).total;
  const deNovo = await pr('pr_importar', { lista_id: L1, linhas: linhas });
  check('importar a mesma planilha de novo não cria ninguém', deNovo.ok === true && deNovo.resumo.novos === 0 && deNovo.resumo.existentes === 3 && deNovo.na_lista === 0, deNovo);
  check('o total de leads não mudou', (await pr('pr_leads')).total === totalAntes);
  const lista2 = await pr('pr_lista_criar', { nome: 'Segunda lista ' + SUF, novo_segmento: 'Contadores ' + SUF });
  check('criar lista já com um segmento novo', lista2.ok === true && !!lista2.segmento_id && lista2.segmento_id !== SEG, lista2);
  const L2 = lista2.id;
  const imp2 = await pr('pr_importar', { lista_id: L2, linhas: [
    { nome_fantasia: 'Beta por outro caminho', cnpj: C1, email: 'beta@beta.example', site: 'beta.example' },     // já existe pelo CNPJ
    { nome_fantasia: 'Beta pelo telefone', telefone: F2 },                                                       // a MESMA empresa, agora pelo telefone
    { nome_fantasia: 'Gama Contabilidade ' + SUF, cnpj: C2, telefone: F4 }
  ] });
  check('a mesma empresa em outra lista: entra na lista, sem virar cadastro novo', imp2.ok === true && imp2.resumo.existentes === 1 && imp2.resumo.novos === 1 && imp2.na_lista === 2, imp2);
  check('a mesma empresa por dois caminhos (CNPJ numa linha, telefone na outra) conta como repetida', imp2.resumo.duplicados === 1, imp2.resumo);
  const fichaBeta = await pr('pr_lead', null, { id: beta.id });
  check('a ficha mostra as duas listas em que a empresa está', fichaBeta.ok === true && fichaBeta.listas.length === 2, fichaBeta.listas);
  check('a importação só completa o que estava em branco (e-mail, site)', fichaBeta.contato.email === 'beta@beta.example' && fichaBeta.contato.site === 'beta.example', fichaBeta.contato);
  check('...e não troca o que já estava preenchido (a razão social continua)', fichaBeta.contato.razao_social === 'Beta Advocacia Ltda ' + SUF && fichaBeta.contato.nome_fantasia === 'Beta por outro caminho', fichaBeta.contato);
  const maoRepetida = await pr('pr_lead_salvar', { nome_fantasia: 'Cópia do Álvares', telefone: F1 });
  check('cadastro à mão com telefone que já existe é recusado, dizendo de quem é', maoRepetida.ok === false && maoRepetida._status === 409 && /Álvares/.test(maoRepetida.error), maoRepetida);
  const maoCnpj = await pr('pr_lead_salvar', { nome_fantasia: 'Cópia da Beta', cnpj: C1 });
  check('cadastro à mão com CNPJ que já existe é recusado', maoCnpj.ok === false && maoCnpj._status === 409, maoCnpj);
  const direto = await banco('pr_contatos', 'POST', '', { nome_fantasia: 'Direto no banco', telefone: F1, origem: 'manual' });
  check('o próprio banco recusa o telefone repetido (a última barreira)', !Array.isArray(direto) || !direto.length || !direto[0].id, direto);

  // ---------------------------------------------------------------
  console.log('\n-- cadastro à mão e ficha --');
  const F5 = fone(5), F6 = fone(6);
  const semNada = await pr('pr_lead_salvar', { nome_fantasia: 'Sem contato' });
  check('lead sem telefone e sem CNPJ é recusado', semNada.ok === false, semNada);
  const semNome = await pr('pr_lead_salvar', { telefone: F5 });
  check('lead sem nome é recusado', semNome.ok === false, semNome);
  const cnpjRuim = await pr('pr_lead_salvar', { nome_fantasia: 'X', cnpj: '12345678000199' });
  check('CNPJ com dígito verificador errado é recusado', cnpjRuim.ok === false && /CNPJ/.test(cnpjRuim.error), cnpjRuim);
  const novo = await pr('pr_lead_salvar', { nome_fantasia: 'Delta Odonto ' + SUF, telefone: F5, responsavel: 'Dra. Ana', instagram: 'https://instagram.com/deltaodonto/', cidade: 'Praia Grande', uf: 'SP' });
  check('cadastra o lead à mão', novo.ok === true && novo.contato.etapa === 'novo' && novo.contato.origem === 'manual' && novo.contato.autorizacao === 'nao_verificada', novo);
  check('o Instagram é guardado só com o nome do perfil', novo.contato.instagram === 'deltaodonto', novo.contato.instagram);
  const DELTA = novo.contato.id;
  const autSemOrigem = await pr('pr_lead_salvar', { id: DELTA, autorizacao: 'autorizado' });
  check('marcar "autorizado" sem dizer de onde veio a autorização é recusado', autSemOrigem.ok === false && /de onde veio/.test(autSemOrigem.error), autSemOrigem);
  const autOk = await pr('pr_lead_salvar', { id: DELTA, autorizacao: 'autorizado', autorizacao_obs: 'Pediu contato pelo site' });
  check('com a origem, a autorização é gravada', autOk.ok === true && autOk.contato.autorizacao === 'autorizado', autOk);
  const move = await pr('pr_lead_mover', { id: DELTA, etapa: 'interessado' });
  check('muda o lead de etapa', move.ok === true && move.movidos === 1, move);
  const moveIgual = await pr('pr_lead_mover', { id: DELTA, etapa: 'interessado' });
  check('mover para a etapa em que já está não gera histórico repetido', moveIgual.ok === true && moveIgual.movidos === 0, moveIgual);
  const moveRuim = await pr('pr_lead_mover', { id: DELTA, etapa: 'inventada' });
  check('etapa que não existe é recusada', moveRuim.ok === false, moveRuim);
  const nota = await pr('pr_lead_nota', { id: DELTA, texto: 'Ligar na terça de manhã.' });
  check('anota no lead', nota.ok === true, nota);
  const fichaDelta = await pr('pr_lead', null, { id: DELTA });
  const tipos = fichaDelta.historico.map(function (h) { return h.tipo; });
  check('o histórico guarda tudo: cadastro, autorização, etapa e anotação', tipos.indexOf('criado') >= 0 && tipos.indexOf('edicao') >= 0 && tipos.indexOf('etapa') >= 0 && tipos.indexOf('nota') >= 0, tipos);
  check('a mudança de etapa diz de onde para onde', fichaDelta.historico.some(function (h) { return h.tipo === 'etapa' && /Novo lead → Interessado/.test(h.texto); }), fichaDelta.historico);
  const fichaTorta = await pr('pr_lead', null, { id: 'abc' });
  check('ficha com id sem pé nem cabeça responde "não encontrado" (não erro do banco)', fichaTorta.ok === false && fichaTorta._status === 404, fichaTorta);

  // ---------------------------------------------------------------
  console.log('\n-- busca, filtros e quadro --');
  const buscaAcento = await pr('pr_leads', null, { busca: 'ALVARES ' + SUF });
  check('a busca ignora acento e maiúscula', buscaAcento.total === 1 && buscaAcento.itens[0].telefone === F1, buscaAcento.total);
  const buscaFone = await pr('pr_leads', null, { busca: F5.slice(-8) });
  check('a busca acha pelo telefone', buscaFone.total === 1 && buscaFone.itens[0].id === DELTA, buscaFone.total);
  const buscaCnpj = await pr('pr_leads', null, { busca: C1 });
  check('a busca acha pelo CNPJ', buscaCnpj.total === 1 && buscaCnpj.itens[0].id === beta.id, buscaCnpj.total);
  const porEtapa = await pr('pr_leads', null, { etapa: 'interessado', busca: SUF });
  check('filtro por etapa', porEtapa.total === 1 && porEtapa.itens[0].id === DELTA, porEtapa.total);
  const porSeg = await pr('pr_leads', null, { segmento: SEG });
  check('filtro por segmento', porSeg.total === 3, porSeg.total);
  const porAut = await pr('pr_leads', null, { autorizacao: 'autorizado', busca: SUF });
  check('filtro por autorização', porAut.total === 2, porAut.total);
  const pag = await pr('pr_leads', null, { por: 10, pagina: 1 });
  check('a lista vem em páginas, com o total', pag.por === 10 && pag.itens.length <= 10 && pag.total >= 5, [pag.por, pag.itens.length, pag.total]);
  const quadro = await pr('pr_quadro', null, { busca: SUF });
  const col = function (e) { return quadro.colunas.filter(function (c) { return c.etapa === e; })[0]; };
  check('o quadro tem as 14 colunas, na ordem', quadro.colunas.length === 14 && quadro.colunas[0].etapa === 'novo', quadro.colunas.map(function (c) { return c.etapa; }));
  check('o quadro conta cada etapa', col('interessado').total === 1 && col('autorizado').total === 1 && col('novo').total === 3, quadro.colunas.map(function (c) { return c.etapa + ':' + c.total; }));

  // ---------------------------------------------------------------
  console.log('\n-- lista de bloqueio: quem pediu para parar, parou --');
  const bloq = await pr('pr_bloquear', { contato_id: alvares.id, motivo: 'Pediu para sair' });
  check('bloqueia o contato', bloq.ok === true && bloq.novos === 1, bloq);
  const fichaAlv = await pr('pr_lead', null, { id: alvares.id });
  check('o contato fica marcado como bloqueado e "não autorizado"', fichaAlv.contato.bloqueado === true && fichaAlv.contato.autorizacao === 'nao_autorizado', fichaAlv.contato);
  check('o cadastro e o histórico continuam (bloquear não apaga)', fichaAlv.historico.some(function (h) { return h.tipo === 'bloqueio'; }), fichaAlv.historico);
  const bloqDeNovo = await pr('pr_bloquear', { contato_id: alvares.id });
  check('bloquear duas vezes não duplica o registro', bloqDeNovo.ok === true && bloqDeNovo.novos === 0, bloqDeNovo);
  const lista3 = await pr('pr_lista_criar', { nome: 'Terceira ' + SUF });
  const L3 = lista3.id;
  const previaBloq = await pr('pr_importar', { simular: true, linhas: [{ nome_fantasia: 'Álvares voltando', telefone: F1 }, { nome_fantasia: 'Gama', cnpj: C2 }] });
  check('a prévia já avisa que o bloqueado fica de fora', previaBloq.resumo.bloqueados === 1 && previaBloq.resumo.existentes === 1, previaBloq.resumo);
  const impBloq = await pr('pr_importar', { lista_id: L3, linhas: [{ nome_fantasia: 'Álvares voltando', telefone: F1 }, { nome_fantasia: 'Gama', cnpj: C2 }] });
  check('BLOQUEADO NÃO VOLTA por planilha', impBloq.ok === true && impBloq.resumo.bloqueados === 1 && impBloq.na_lista === 1, impBloq);
  check('...e não está na lista nova', (await pr('pr_leads', null, { lista: L3 })).itens.every(function (x) { return x.telefone !== F1; }));
  const soltoRuim = await pr('pr_bloquear', { telefone: '123' });
  check('bloqueio solto exige telefone ou CNPJ válido', soltoRuim.ok === false, soltoRuim);
  const solto = await pr('pr_bloquear', { telefone: F6, nome: 'Fulano que ligou reclamando' });
  check('dá para bloquear um telefone que nem está no sistema', solto.ok === true && solto.novos === 1, solto);
  const impSolto = await pr('pr_importar', { lista_id: L3, linhas: [{ nome_fantasia: 'Fulano', telefone: F6 }] });
  check('...e ele não entra depois por planilha', impSolto.resumo.bloqueados === 1 && impSolto.resumo.novos === 0, impSolto.resumo);
  const telaBloq = await pr('pr_bloqueio', null, { busca: F6.slice(-8) });
  check('a lista de bloqueio tem busca por telefone', telaBloq.total === 1 && telaBloq.itens[0].telefone === F6 && telaBloq.itens[0].nome === 'Fulano que ligou reclamando', telaBloq);

  // ---------------------------------------------------------------
  console.log('\n-- reaproveitar a base --');
  const conta = await pr('pr_reaproveitar', { simular: true, filtros: { segmento: SEG, sem_clientes: true } });
  check('a contagem não cria lista', conta.ok === true && conta.simulado === true && conta.encontrados === 2, conta);
  check('...e já desconta quem não autorizou (o bloqueado)', conta.encontrados === 2);
  const antesListas = (await pr('pr_listas')).listas.length;
  const reap = await pr('pr_reaproveitar', { nome: 'Reaproveitada ' + SUF, filtros: { segmento: SEG, sem_clientes: true }, segmento_id: SEG });
  check('cria a lista reaproveitada', reap.ok === true && reap.na_lista === 2, reap);
  const lr = (await pr('pr_listas')).listas.filter(function (l) { return l.id === reap.id; })[0];
  check('ela aparece como "Base reaproveitada", pronta', lr && lr.origem === 'reaproveitada' && lr.status === 'pronta' && lr.total === 2 && (await pr('pr_listas')).listas.length === antesListas + 1, lr);
  check('o bloqueado não entrou', (await pr('pr_leads', null, { lista: reap.id })).itens.every(function (x) { return x.id !== alvares.id; }));
  // alguém foi bloqueado só pelo telefone solto, sem mexer no cadastro: mesmo assim não pode entrar
  await banco('pr_supressao', 'POST', '', { telefone: F4, motivo: 'bloqueio direto', origem: 'manual' });
  const reap2 = await pr('pr_reaproveitar', { nome: 'Reaproveitada 2 ' + SUF, filtros: { lista: L2, sem_clientes: true } });
  check('reaproveitar confere a lista de bloqueio na hora (mesmo com o cadastro "limpo")', reap2.ok === true && reap2.na_lista === 1 && reap2.bloqueados === 1, reap2);
  const porEtapas = await pr('pr_reaproveitar', { simular: true, filtros: { etapas: ['interessado'], sem_clientes: true } });
  check('filtro por etapa no reaproveitamento', porEtapas.encontrados >= 1, porEtapas);
  const vazio = await pr('pr_reaproveitar', { nome: 'Vazia', filtros: { segmento: '00000000-0000-4000-8000-000000000009' } });
  check('sem ninguém nos filtros, não cria lista vazia', vazio.ok === false, vazio);
  const semNomeL = await pr('pr_reaproveitar', { filtros: { segmento: SEG } });
  check('lista reaproveitada sem nome é recusada', semNomeL.ok === false, semNomeL);

  // ---------------------------------------------------------------
  console.log('\n-- tirar da lista, apagar lista --');
  const tira = await pr('pr_lista_tirar', { lista_id: L1, ids: [beta.id] });
  check('tira um contato da lista', tira.ok === true && tira.removidos === 1, tira);
  check('a lista diminui', (await pr('pr_leads', null, { lista: L1 })).total === 2);
  check('o contato continua no sistema', (await pr('pr_lead', null, { id: beta.id })).ok === true);
  const apaga = await pr('pr_lista_apagar', { id: L3 });
  check('apaga a lista', apaga.ok === true, apaga);
  check('ela some da tela', (await pr('pr_listas')).listas.every(function (l) { return l.id !== L3; }));
  check('...mas os contatos dela continuam no sistema', (await pr('pr_leads', null, { busca: C2 })).total === 1);
  check('...e nada foi apagado do banco (a lista só foi marcada)', (await banco('pr_listas', 'GET', 'id=eq.' + L3)).length === 1);

  // ---------------------------------------------------------------
  console.log('\n-- exportar --');
  const exp = await pr('pr_exportar', null, { lista: L1 });
  check('exporta os contatos da lista', exp.ok === true && exp.itens.length === 2 && exp.acabou === true, exp);
  const reg = await banco('audit_log', 'GET', 'action=eq.prospeccao_exportacao&order=id.desc&limit=1');
  check('a exportação fica registrada (quem e o quê)', Array.isArray(reg) && reg.length === 1 && /lista/.test(reg[0].target), reg);

  // ---------------------------------------------------------------
  console.log('\n-- permissões: cada pessoa só faz o que o Dono marcou --');
  const conta1 = await chama('admin', 'usuario_salvar', { name: 'SDR Prospec ' + SUF, email: 'sdr.pr.' + SUF + '@teste.local', role: 'leitura' });
  const conta2 = await chama('admin', 'usuario_salvar', { name: 'Fora Prospec ' + SUF, email: 'fora.pr.' + SUF + '@teste.local', role: 'rh', modulos: ['vagas'] });
  check('as duas contas de teste foram criadas', conta1.ok === true && conta2.ok === true, [conta1.error, conta2.error]);
  const U1 = conta1.usuario.id, U2 = conta2.usuario.id;
  const convite = function (c) { const m = String((c.convite || {}).link || '').match(/[?&]t=([^&]+)/); return m ? decodeURIComponent(m[1]) : ''; };
  await chama('admin', 'convite_senha', { t: convite(conta1), password: 'prospec-' + SUF }, null, '');
  await chama('admin', 'convite_senha', { t: convite(conta2), password: 'prospec2-' + SUF }, null, '');
  const T1 = (await chama('admin', 'login', { email: 'sdr.pr.' + SUF + '@teste.local', password: 'prospec-' + SUF }, null, '')).token;
  const T2 = (await chama('admin', 'login', { email: 'fora.pr.' + SUF + '@teste.local', password: 'prospec2-' + SUF }, null, '')).token;
  check('as duas pessoas entraram com a própria senha', !!T1 && !!T2);

  const eu1 = await pr('pr_eu', null, null, T1);
  check('quem não teve nada marcado não tem nenhuma capacidade', eu1.ok === true && eu1.dono === false && eu1.capacidades.length === 0 && eu1.pessoas.length === 0, eu1);
  const ler1 = await pr('pr_leads', null, null, T1);
  check('...e não lê os leads', ler1.ok === false && ler1._status === 403, ler1);
  const eu2 = await pr('pr_eu', null, null, T2);
  check('quem não tem o módulo Prospecção nem chega na porta', eu2.ok === false && eu2._status === 403, eu2);

  const tela = await pr('pr_acessos');
  check('a tela de permissões lista quem tem o módulo (e não quem não tem)', tela.ok === true && tela.pessoas.some(function (p) { return p.id === U1; }) && !tela.pessoas.some(function (p) { return p.id === U2; }), tela.pessoas);
  check('as 7 capacidades vêm do servidor, com explicação', tela.capacidades.length === 7 && tela.capacidades.every(function (c) { return c.nome && c.explica; }), tela.capacidades);
  const naoDono = await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads', 'exportar'] }, null, T1);
  check('ninguém além do Dono dá permissão (nem para si mesmo)', naoDono.ok === false && naoDono._status === 403, naoDono);
  const salva = await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads', 'inventada'] });
  check('o Dono libera "Visualizar leads" (capacidade inventada é ignorada)', salva.ok === true && salva.lista.length === 1 && salva.lista[0] === 'ver_leads', salva);

  const eu1b = await pr('pr_eu', null, null, T1);
  check('a pessoa passa a ter só o que foi marcado', eu1b.capacidades.length === 1 && eu1b.capacidades[0] === 'ver_leads', eu1b.capacidades);
  check('agora lê os leads e as listas', (await pr('pr_leads', null, null, T1)).ok === true && (await pr('pr_listas', null, null, T1)).ok === true);
  const tentativas = [
    ['editar lead', 'pr_lead_salvar', { id: DELTA, cidade: 'Outra' }], ['mudar etapa', 'pr_lead_mover', { id: DELTA, etapa: 'perdido' }], ['anotar', 'pr_lead_nota', { id: DELTA, texto: 'x' }],
    ['bloquear', 'pr_bloquear', { contato_id: DELTA }], ['criar lista', 'pr_lista_criar', { nome: 'Minha' }], ['importar', 'pr_importar', { simular: true, linhas: [{ telefone: F5 }] }],
    ['reaproveitar', 'pr_reaproveitar', { simular: true, filtros: {} }], ['apagar lista', 'pr_lista_apagar', { id: L1 }], ['tirar da lista', 'pr_lista_tirar', { lista_id: L1, ids: [DELTA] }],
    ['criar segmento', 'pr_segmento_salvar', { nome: 'Meu segmento ' + SUF }], ['desbloquear', 'pr_desbloquear', { id: telaBloq.itens[0].id }]
  ];
  for (const t of tentativas) {
    const r = await pr(t[1], t[2], null, T1);
    check('só com "Visualizar": ' + t[0] + ' é barrado no servidor', r.ok === false && r._status === 403, r);
  }
  const expNegado = await pr('pr_exportar', null, null, T1);
  check('só com "Visualizar": exportar é barrado', expNegado.ok === false && expNegado._status === 403, expNegado);
  check('nada mudou no lead depois das tentativas', (await pr('pr_lead', null, { id: DELTA })).contato.etapa === 'interessado');

  await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads', 'atender', 'gerar_listas'] });
  check('com "Trabalhar os leads", muda a etapa', (await pr('pr_lead_mover', { id: DELTA, etapa: 'qualificado' }, null, T1)).movidos === 1);
  const respDele = await pr('pr_lead_salvar', { id: DELTA, responsavel_id: U1 }, null, T1);
  check('...e assume o lead como responsável', respDele.ok === true && respDele.contato.responsavel_id === U1, respDele);
  const respFora = await pr('pr_lead_salvar', { id: DELTA, responsavel_id: U2 });
  check('quem não tem o módulo não pode ser responsável por lead', respFora.ok === false, respFora);
  check('filtro "meus leads" (por responsável)', (await pr('pr_leads', null, { responsavel: U1 })).total === 1);
  const semScripts = await pr('pr_lista_criar', { nome: 'Lista do SDR ' + SUF, novo_segmento: 'Segmento do SDR ' + SUF }, null, T1);
  check('com "Gerar listas" mas sem "Alterar segmentos": não cria segmento novo pela lista', semScripts.ok === false && semScripts._status === 403, semScripts);
  check('...e nenhuma lista ficou pela metade', (await pr('pr_listas')).listas.every(function (l) { return l.nome !== 'Lista do SDR ' + SUF; }));
  const comExistente = await pr('pr_lista_criar', { nome: 'Lista do SDR ' + SUF, segmento_id: SEG }, null, T1);
  check('...mas cria a lista usando um segmento que já existe', comExistente.ok === true, comExistente);
  await pr('pr_lista_fechar', { id: comExistente.id, resumo: {} }, null, T1);

  await pr('pr_acessos_salvar', { usuario_id: U1, lista: [] });
  check('tirando tudo, a pessoa volta a não ler nada', (await pr('pr_leads', null, null, T1))._status === 403);
  const donoDesb = await pr('pr_desbloquear', { id: telaBloq.itens[0].id });
  check('só o Dono tira alguém da lista de bloqueio', donoDesb.ok === true, donoDesb);
  check('...e fica registrado', (await banco('audit_log', 'GET', 'action=eq.prospeccao_desbloqueio&order=id.desc&limit=1')).length === 1);
  const leitura = await pr('pr_lead_nota', null, { id: DELTA });
  check('ação de escrita por GET é recusada', leitura.ok === false && leitura._status === 405, leitura);
  const desconhecida = await pr('pr_nao_existe');
  check('ação que não existe é recusada', desconhecida.ok === false, desconhecida);

  // ---------------------------------------------------------------
  console.log('\n-- Meus WhatsApps --');
  const ESPELHO = 'http://127.0.0.1:54322';
  const zap = async function (caminho, metodo) { const r = await fetch(ESPELHO + caminho, { method: metodo || 'GET' }); return r.json().catch(function () { return {}; }); };
  await zap('/__wa-inst?limpar=1');
  await banco('pr_whatsapps', 'PATCH', 'excluido_em=is.null', { excluido_em: new Date().toISOString() });      // sobras de outra rodada do teste
  const instDe = async function (id) { return (await banco('pr_whatsapps', 'GET', 'id=eq.' + id))[0].instancia; };

  check('sem a permissão "Conectar WhatsApps", ninguém vê os números', (await pr('pr_wa_lista', null, null, T1))._status === 403);
  await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['ver_leads'] });
  check('...nem quem só visualiza os leads', (await pr('pr_wa_lista', null, null, T1))._status === 403 && (await pr('pr_wa_criar', { apelido: 'Invasor' }, null, T1))._status === 403);
  await pr('pr_acessos_salvar', { usuario_id: U1, lista: ['whatsapps'] });
  const waVazia = await pr('pr_wa_lista', null, null, T1);
  check('com a permissão, a pessoa vê a lista (vazia) e o estado do servidor', waVazia.ok === true && waVazia.numeros.length === 0 && waVazia.servidor.configurado === true && waVazia.servidor.ok === true && waVazia.servidor.total === 2, waVazia);
  check('...mas continua sem ver os leads (cada permissão abre só a sua parte)', (await pr('pr_leads', null, null, T1))._status === 403);
  check('a API Oficial aparece como não configurada (não finge que funciona)', waVazia.oficial.configurada === false);

  const waSemNome = await pr('pr_wa_criar', { apelido: '  ' });
  check('número sem nome é recusado', waSemNome.ok === false, waSemNome);
  const waOficial = await pr('pr_wa_criar', { apelido: 'Oficial 01', tipo: 'oficial' });
  check('criar número da API Oficial responde "ainda não configurada"', waOficial.ok === false && /ainda não está configurada/.test(waOficial.error) && Object.keys(await zap('/__wa-inst')).length === 0, waOficial);
  const waRespFora = await pr('pr_wa_criar', { apelido: 'Com dono errado', responsavel_id: U2 });
  check('responsável sem acesso à Prospecção é recusado (e nada é criado no servidor)', waRespFora.ok === false && Object.keys(await zap('/__wa-inst')).length === 0, waRespFora);

  const wa1 = await pr('pr_wa_criar', { apelido: 'Prospecção 01', responsavel_id: U1 }, null, T1);
  check('cria a conexão e devolve o QR code', wa1.ok === true && wa1.numero.estado === 'aguardando' && /^data:image/.test(wa1.qr) && !!wa1.codigo && wa1.numero.responsavel_id === U1, wa1);
  check('a tela não recebe o nome interno da conexão', wa1.numero.instancia === undefined);
  const I1 = await instDe(wa1.numero.id);
  check('no servidor, a conexão nasce com o nome começando em "prosp-"', /^prosp-prospeccao-01-[0-9a-f]{6}$/.test(I1) && !!(await zap('/__wa-inst'))[I1], I1);
  const waRepete = await pr('pr_wa_criar', { apelido: 'PROSPECCAO 01' });
  check('dois números não têm o mesmo nome (maiúscula e acento não enganam)', waRepete.ok === false && waRepete._status === 409 && Object.keys(await zap('/__wa-inst')).length === 1, waRepete);

  const est0 = await pr('pr_wa_estado', null, { id: wa1.numero.id });
  check('antes de ler o QR code: aguardando, sem telefone', est0.numero.estado === 'aguardando' && est0.numero.numero === '', est0);
  const FW1 = '5513' + '9' + N + '7';
  await zap('/__wa-inst?nome=' + I1 + '&estado=open&numero=' + FW1);
  const est1 = await pr('pr_wa_estado', null, { id: wa1.numero.id });
  check('depois de ler: conectado, e o telefone vem do servidor (ninguém digitou)', est1.numero.estado === 'conectado' && est1.numero.numero === FW1 && !!est1.numero.conectado_em && !est1.numero.repetido_em, est1);
  const qrDeNovo = await pr('pr_wa_qr', { id: wa1.numero.id });
  check('pedir QR code de número já conectado avisa que já está conectado', qrDeNovo.ok === true && qrDeNovo.ja_conectado === true && !qrDeNovo.qr, qrDeNovo);

  const wa2 = await pr('pr_wa_criar', { apelido: 'Prospecção 02', sem_qr: true });
  check('"criar vários" cria sem devolver QR code', wa2.ok === true && wa2.qr === null && wa2.numero.estado === 'aguardando', wa2);
  const I2 = await instDe(wa2.numero.id);
  const qr2 = await pr('pr_wa_qr', { id: wa2.numero.id });
  check('o QR code é pedido depois, número por número', qr2.ok === true && /^data:image/.test(qr2.qr), qr2);
  await zap('/__wa-inst?nome=' + I2 + '&estado=open&numero=' + FW1);
  const est2 = await pr('pr_wa_estado', null, { id: wa2.numero.id });
  check('o MESMO telefone lido em duas conexões: avisa em qual já está', est2.numero.estado === 'conectado' && JSON.stringify(est2.numero.repetido_em) === JSON.stringify(['Prospecção 01']), est2.numero);
  await zap('/__wa-inst?nome=' + I2 + '&estado=open&numero=5513988887777');
  const listaRep = await pr('pr_wa_lista');
  const n2 = listaRep.numeros.filter(function (x) { return x.id === wa2.numero.id; })[0];
  check('telefone que já é de outra área do sistema (RH): avisa também, sem dizer o nome interno', n2.numero === '5513988887777' && JSON.stringify(n2.repetido_em) === JSON.stringify(['outra área do sistema']), n2);
  check('o resumo conta: 2 números, 2 conectados; o servidor tem 4 conexões ao todo', listaRep.resumo.total === 2 && listaRep.resumo.conectados === 2 && listaRep.servidor.total === 4, [listaRep.resumo, listaRep.servidor]);

  await zap('/__wa-inst?nome=' + I2 + '&estado=close&numero=');
  const listaCaiu = await pr('pr_wa_lista');
  check('alguém desconectou pelo celular: a lista mostra "desconectado" sozinha', listaCaiu.numeros.filter(function (x) { return x.id === wa2.numero.id; })[0].estado === 'desconectado' && listaCaiu.resumo.conectados === 1 && listaCaiu.resumo.parados === 1, listaCaiu.resumo);
  check('...e o banco guardou o estado novo', (await banco('pr_whatsapps', 'GET', 'id=eq.' + wa2.numero.id))[0].estado === 'desconectado');

  await zap('/__wa-inst?fora=1');
  const listaFora = await pr('pr_wa_lista');
  check('servidor do WhatsApp fora do ar: a tela é avisada e vê o ÚLTIMO estado conhecido (não inventa)', listaFora.ok === true && listaFora.servidor.ok === false && !!listaFora.servidor.erro && listaFora.servidor.total === null && listaFora.numeros.length === 2 && listaFora.numeros.filter(function (x) { return x.id === wa1.numero.id; })[0].estado === 'conectado', listaFora.servidor);
  await zap('/__wa-inst?fora=0');

  await zap('/instance/delete/' + I2, 'DELETE');                                   // apagaram a conexão direto no servidor
  const listaSumiu = await pr('pr_wa_lista');
  check('conexão apagada direto no servidor aparece como "Não existe no servidor"', listaSumiu.numeros.filter(function (x) { return x.id === wa2.numero.id; })[0].estado === 'ausente', listaSumiu.numeros);
  const qrRecria = await pr('pr_wa_qr', { id: wa2.numero.id });
  check('"Conectar" cria a conexão de novo, com o mesmo nome, e mostra o QR code', qrRecria.ok === true && /^data:image/.test(qrRecria.qr) && !!(await zap('/__wa-inst'))[I2], qrRecria);

  await zap('/__wa-inst?limite=2');
  const antesLimite = (await pr('pr_wa_lista')).numeros.length;
  const waLimite = await pr('pr_wa_criar', { apelido: 'Prospecção 03' });
  check('plano do servidor no limite: o erro explica e cita o limite do plano', waLimite.ok === false && /limite do seu plano/.test(waLimite.error) && /Instance limit/.test(waLimite.error), waLimite);
  check('...e não sobra número fantasma na lista', (await pr('pr_wa_lista')).numeros.length === antesLimite && (await banco('pr_whatsapps', 'GET', 'apelido=eq.' + encodeURIComponent('Prospecção 03'))).length === 0);
  await zap('/__wa-inst?limite=0');

  const waRen = await pr('pr_wa_salvar', { id: wa2.numero.id, apelido: 'Comercial Sul', responsavel_id: U1 });
  check('renomeia e troca o responsável', waRen.ok === true && waRen.numero.apelido === 'Comercial Sul' && waRen.numero.responsavel_id === U1, waRen);
  check('renomear não muda a conexão no servidor', (await instDe(wa2.numero.id)) === I2);
  const waRenRep = await pr('pr_wa_salvar', { id: wa2.numero.id, apelido: 'prospecção 01' });
  check('renomear para um nome que já existe é recusado', waRenRep.ok === false && waRenRep._status === 409, waRenRep);

  const testeFechado = await pr('pr_wa_testar', { id: wa2.numero.id, telefone: F5 });
  check('teste por número que não está conectado é recusado', testeFechado.ok === false && /não está conectado/.test(testeFechado.error), testeFechado);
  const testeSemFone = await pr('pr_wa_testar', { id: wa1.numero.id, telefone: '123' });
  check('teste sem telefone válido é recusado', testeSemFone.ok === false, testeSemFone);
  const teste = await pr('pr_wa_testar', { id: wa1.numero.id, telefone: F5 });
  const saiu = await zap('/__ultimo-zap');
  check('a mensagem de teste sai pelo número escolhido (e não pelo do RH)', teste.ok === true && saiu.instancia === I1 && /Prospecção 01/.test(saiu.text), [teste, saiu]);

  // o botão antigo "Apagar as outras" (Ajustes → WhatsApp) não pode levar os números da Prospecção
  const waAntes = (await banco('settings', 'GET', 'key=eq.whatsapp'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); await banco('settings', 'POST', '', { key: 'whatsapp', value: { instance: 'start-rh' } });
  const limpeza = await chama('admin', 'wa_limpar', {});
  check('"Apagar as outras" de Ajustes poupa os números da Prospecção', limpeza.ok === true && limpeza.poupadas === 2 && limpeza.apagadas.every(function (n) { return n.indexOf('prosp-') !== 0; }) && !!(await zap('/__wa-inst'))[I1] && !!(await zap('/__wa-inst'))[I2], limpeza);
  await banco('settings', 'DELETE', 'key=eq.whatsapp'); if (waAntes) await banco('settings', 'POST', '', waAntes);

  const waDesc = await pr('pr_wa_desconectar', { id: wa1.numero.id });
  check('desconecta o número (no servidor e na lista)', waDesc.ok === true && waDesc.numero.estado === 'desconectado' && (await zap('/__wa-inst'))[I1].estado === 'close', waDesc);
  const waRem = await pr('pr_wa_remover', { id: wa1.numero.id });
  check('remove: a conexão some do servidor e o número sai da lista', waRem.ok === true && !(await zap('/__wa-inst'))[I1] && (await pr('pr_wa_lista')).numeros.every(function (x) { return x.id !== wa1.numero.id; }), waRem);
  check('...mas o registro fica guardado (nada é apagado do banco)', !!(await banco('pr_whatsapps', 'GET', 'id=eq.' + wa1.numero.id))[0].excluido_em);
  const regs = await banco('audit_log', 'GET', 'action=like.prospeccao_whatsapp_*&order=id.desc&limit=20');
  const acoes = regs.map(function (x) { return x.action; });
  check('criar, testar, desconectar e remover ficam registrados', ['prospeccao_whatsapp_criado', 'prospeccao_whatsapp_teste', 'prospeccao_whatsapp_desconectado', 'prospeccao_whatsapp_removido'].every(function (a) { return acoes.indexOf(a) >= 0; }), acoes);
  const waReusa = await pr('pr_wa_criar', { apelido: 'Prospecção 01', sem_qr: true });
  check('o nome de um número removido pode ser usado de novo', waReusa.ok === true, waReusa);
  const apagadasNoServidor = (await zap('/__wa-inst'));
  check('este módulo só mexeu em conexões "prosp-" (as do RH continuam no servidor)', Object.keys(apagadasNoServidor).every(function (n) { return n.indexOf('prosp-') === 0; }) && (await pr('pr_wa_lista')).servidor.total === 2 + Object.keys(apagadasNoServidor).length);
  check('ação de escrita por GET é recusada também aqui', (await pr('pr_wa_remover', null, { id: wa2.numero.id }))._status === 405);
  check('número que não existe responde "não encontrado"', (await pr('pr_wa_qr', { id: 'abc' }))._status === 404 && (await pr('pr_wa_estado', null, { id: '00000000-0000-4000-8000-000000000001' }))._status === 404);
  // deixa o espelho limpo para as outras suítes
  for (const x of (await pr('pr_wa_lista')).numeros) await pr('pr_wa_remover', { id: x.id });
  await zap('/__wa-inst?limpar=1');
  check('no fim, nenhuma conexão da Prospecção sobra no servidor de teste', Object.keys(await zap('/__wa-inst')).length === 0 && (await pr('pr_wa_lista')).numeros.length === 0);
  await pr('pr_acessos_salvar', { usuario_id: U1, lista: [] });

  // ---------------------------------------------------------------
  console.log('\n-- lista pelo Google Maps (Apify) --');
  await zap('/__apify?limpar=1');
  const mapsLib = require('../api/_lib/pr-maps.js');
  const semChave = (function () { const g = process.env.APIFY_TOKEN; delete process.env.APIFY_TOKEN; const r = mapsLib.configurado(); if (g !== undefined) process.env.APIFY_TOKEN = g; return r; })();
  check('sem a chave do Apify no servidor, a pesquisa se declara "não configurada"', semChave === false);
  check('estado por extenso vira sigla ("State of São Paulo" → SP)', mapsLib.ufDe('State of São Paulo') === 'SP' && mapsLib.ufDe('rj') === 'RJ' && mapsLib.ufDe('Lisboa') === '');
  const estadoAte = async function (id, fase, token) { let e; for (let k = 0; k < 12; k++) { e = await pr('pr_maps_estado', { lista_id: id }, null, token); if (e.fase === fase || e.ok === false) break; } return e; };

  check('sem a permissão "Gerar listas", ninguém pesquisa no Google Maps', (await pr('pr_maps_info', null, null, T1))._status === 403 && (await pr('pr_maps_iniciar', { termo: 'dentista', onde: 'Santos', nome: 'x' }, null, T1))._status === 403);
  const mInfo = await pr('pr_maps_info');
  check('a tela recebe: configurado, o uso do mês no Apify e o limite por pesquisa', mInfo.ok === true && mInfo.configurado === true && mInfo.conta.gasto_usd === 1.25 && mInfo.conta.limite_usd === 5 && mInfo.max_por_busca === 500, mInfo);
  check('a chave do Apify nunca vai para a tela', JSON.stringify(mInfo).indexOf('token-de-teste') < 0);
  const ruins = [[{ termo: 'd', onde: 'Santos', nome: 'x' }, 'termo curto'], [{ termo: 'dentista', onde: '', nome: 'x' }, 'sem cidade'], [{ termo: 'dentista', onde: 'Santos', quantidade: 501, nome: 'x' }, 'acima do limite'],
    [{ termo: 'dentista', onde: 'Santos', quantidade: -3, nome: 'x' }, 'quantidade negativa'], [{ termo: 'dentista', onde: 'Santos', nome: '' }, 'sem nome']];
  for (const rm of ruins) check('pedido inválido (' + rm[1] + ') é recusado', (await pr('pr_maps_iniciar', rm[0])).ok === false);
  check('...e nenhum deles chegou a gastar no Apify', (await zap('/__apify')).ultima === null);

  const antesM = (await pr('pr_leads')).total;
  const m1 = await pr('pr_maps_iniciar', { termo: 'dentista', onde: 'Santos, SP', quantidade: 20, nome: 'Dentistas Santos ' + SUF, segmento_id: SEG });
  check('inicia a pesquisa e devolve a estimativa de custo', m1.ok === true && !!m1.id && m1.estimativa_usd === 0.087 && m1.teto_usd === 0.224, m1);
  const pedido = (await zap('/__apify')).ultima;
  check('o Apify recebeu o robô oficial, o termo, a cidade com o país, o limite de locais e o idioma', pedido.ator === 'compass~crawler-google-places' && pedido.entrada.searchStringsArray[0] === 'dentista' && pedido.entrada.locationQuery === 'Santos, SP, Brasil' &&
    pedido.entrada.maxCrawledPlacesPerSearch === 20 && pedido.entrada.language === 'pt-BR' && pedido.entrada.skipClosedPlaces === true && pedido.entrada.scrapeContacts === false, pedido);
  check('toda pesquisa vai com teto de gasto, e a chave vai no cabeçalho (não no endereço)', pedido.teto === 0.224 && pedido.token_na_url === false, pedido);
  const lm0 = (await pr('pr_listas')).listas.filter(function (l) { return l.id === m1.id; })[0];
  check('a lista nasce como "Google Maps", ainda incompleta e vazia', lm0 && lm0.origem === 'maps' && lm0.origem_nome === 'Google Maps' && lm0.status === 'gerando' && lm0.total === 0, lm0);
  const e1 = await pr('pr_maps_estado', { lista_id: m1.id });
  check('enquanto o Apify trabalha: "pesquisando", nada importado', e1.ok === true && e1.fase === 'pesquisando' && e1.importados === 0 && (await pr('pr_leads')).total === antesM, e1);
  const e2 = await estadoAte(m1.id, 'pronta');
  check('quando termina: importa e fecha — 20 locais, 17 novos, 1 repetido, 2 sem telefone', e2.fase === 'pronta' && e2.importados === 20 && e2.total === 20 && e2.resumo.novos === 17 && e2.resumo.duplicados === 1 && e2.resumo.invalidos === 2, e2);
  check('o custo mostrado é o que o Apify cobrou de verdade', e2.custo_usd === 0.087 && e2.falha === '', e2);
  const lm1 = (await pr('pr_listas')).listas.filter(function (l) { return l.id === m1.id; })[0];
  check('a lista fica pronta, com 17 contatos e o custo guardado', lm1.status === 'pronta' && lm1.total === 17 && lm1.com_telefone === 17 && lm1.resumo.custo_usd === 0.087 && lm1.segmento === 'Advogados ' + SUF, lm1);
  const cMaps = (await pr('pr_leads', null, { lista: m1.id, por: 100 })).itens;
  check('os contatos vêm com cidade, UF, site, segmento da lista e origem "Google Maps"', cMaps.length === 17 && cMaps.every(function (x) { return x.origem === 'maps' && x.origem_nome === 'Google Maps' && x.cidade === 'Santos' && x.uf === 'SP' && x.segmento_id === SEG; }) && cMaps.some(function (x) { return /exemplo\d+\.example/.test(x.site); }), cMaps[0]);
  check('ESTAR NO GOOGLE MAPS NÃO É AUTORIZAÇÃO: todos nascem "não verificada"', cMaps.every(function (x) { return x.autorizacao === 'nao_verificada' && x.etapa === 'novo'; }));
  const fm = await pr('pr_lead', null, { id: cMaps[0].id });
  check('a ficha guarda o que veio do Maps: categoria, nota, avaliações, endereço e o link', fm.contato.maps && fm.contato.maps.categoria === 'dentista' && fm.contato.maps.nota >= 4 && fm.contato.maps.avaliacoes >= 12 && /Rua das Palmeiras/.test(fm.contato.maps.endereco) && /^https:\/\/www\.google\.com\/maps\//.test(fm.contato.maps.maps_url), fm.contato.maps);
  check('o histórico diz que entrou pela lista do Google Maps', fm.historico.some(function (h) { return /\(Google Maps\)/.test(h.texto); }), fm.historico);
  check('lead que não veio do Maps não ganha esses dados', (await pr('pr_lead', null, { id: DELTA })).contato.maps === null);
  const e3 = await pr('pr_maps_estado', { lista_id: m1.id });
  check('perguntar de novo depois de pronta não importa nada outra vez', e3.fase === 'pronta' && (await pr('pr_leads', null, { lista: m1.id })).total === 17 && (await pr('pr_leads')).total === antesM + 17);
  check('a pesquisa fica registrada (quem pediu, o quê e o teto de gasto)', (await banco('audit_log', 'GET', 'action=eq.prospeccao_maps_pesquisa&order=id.desc&limit=1'))[0].detail.teto_usd === 0.224);

  // pesquisa grande: entra em páginas de 200, uma por pergunta
  await zap('/__apify?demora=0');
  const m2 = await pr('pr_maps_iniciar', { termo: 'restaurante', onde: 'São Vicente, SP', quantidade: 450, nome: 'Restaurantes SV ' + SUF });
  const p1 = await pr('pr_maps_estado', { lista_id: m2.id }), p2 = await pr('pr_maps_estado', { lista_id: m2.id }), p3 = await pr('pr_maps_estado', { lista_id: m2.id });
  check('450 locais entram em 3 páginas (200, 400, 450), com o andamento a cada passo', p1.fase === 'importando' && p1.importados === 200 && p1.total === 450 && p2.importados === 400 && p3.fase === 'pronta' && p3.importados === 450, [p1, p2, p3].map(function (x) { return [x.fase, x.importados, x.total]; }));
  check('...e a soma fecha: 385 novos, 1 repetido, 64 sem telefone', p3.resumo.novos === 385 && p3.resumo.duplicados === 1 && p3.resumo.invalidos === 64 && p3.resumo.total === 450, p3.resumo);

  // com e-mail (o extra pago do Apify)
  const m3 = await pr('pr_maps_iniciar', { termo: 'contabilidade', onde: 'Guarujá', quantidade: 10, com_email: true, nome: 'Contabilidade Guarujá ' + SUF });
  check('pedindo e-mail: liga o extra de contatos e a estimativa sobe', m3.ok === true && m3.estimativa_usd === 0.067 && (await zap('/__apify')).ultima.entrada.scrapeContacts === true, m3);
  await estadoAte(m3.id, 'pronta');
  const c3 = (await pr('pr_leads', null, { lista: m3.id, por: 100 })).itens;
  check('os contatos trazem e-mail e Instagram quando o Apify acha', c3.some(function (x) { return /^contato@exemplo\d+\.example$/.test(x.email) && /^exemplo\d+$/.test(x.instagram); }) && c3.some(function (x) { return !x.email; }), c3.map(function (x) { return [x.email, x.instagram]; }));

  // o mesmo local em duas pesquisas: um cadastro só; bloqueado não volta
  await zap('/__apify?semente=77');
  const m4 = await pr('pr_maps_iniciar', { termo: 'pet shop', onde: 'Santos', quantidade: 10, nome: 'Pet A ' + SUF }); const f4 = await estadoAte(m4.id, 'pronta');
  const totalDepoisA = (await pr('pr_leads')).total;
  const umDoA = (await pr('pr_leads', null, { lista: m4.id })).itens[0];
  await pr('pr_bloquear', { contato_id: umDoA.id, motivo: 'Pediu para sair' });
  const m5 = await pr('pr_maps_iniciar', { termo: 'pet shop', onde: 'Santos', quantidade: 10, nome: 'Pet B ' + SUF }); const f5 = await estadoAte(m5.id, 'pronta');
  check('primeira pesquisa: 8 novos', f4.resumo.novos === 8, f4.resumo);
  check('a mesma pesquisa de novo: ninguém vira cadastro duplicado (7 já existiam) e o bloqueado fica de fora', f5.resumo.novos === 0 && f5.resumo.existentes === 7 && f5.resumo.bloqueados === 1 && (await pr('pr_leads')).total === totalDepoisA, f5.resumo);
  check('...e o bloqueado não está na lista nova', (await pr('pr_leads', null, { lista: m5.id })).itens.every(function (x) { return x.id !== umDoA.id; }));
  await zap('/__apify?semente=');

  // duas telas perguntando ao mesmo tempo não importam a mesma página duas vezes
  const m6 = await pr('pr_maps_iniciar', { termo: 'academia', onde: 'Santos', quantidade: 10, nome: 'Academias ' + SUF });
  const juntos = await Promise.all([pr('pr_maps_estado', { lista_id: m6.id }), pr('pr_maps_estado', { lista_id: m6.id }), pr('pr_maps_estado', { lista_id: m6.id })]);
  const f6 = await estadoAte(m6.id, 'pronta');
  check('três perguntas ao mesmo tempo: a conta não dobra (10 locais, 8 novos)', juntos.every(function (x) { return x.ok === true; }) && f6.resumo.total === 10 && f6.resumo.novos === 8 && f6.importados === 10, [juntos.map(function (x) { return x.fase; }), f6.resumo]);

  // o robô não aceita o idioma: tenta de novo sem ele
  await zap('/__apify?modo=idioma');
  const m7 = await pr('pr_maps_iniciar', { termo: 'ótica', onde: 'Santos', quantidade: 5, nome: 'Óticas ' + SUF });
  check('se o robô recusar o idioma, a pesquisa começa mesmo assim (sem o idioma)', m7.ok === true && (await zap('/__apify')).ultima.entrada.language === undefined, m7);
  await zap('/__apify?modo=ok'); await estadoAte(m7.id, 'pronta');

  // sem crédito no Apify
  await zap('/__apify?modo=sem_credito');
  const antesListasM = (await pr('pr_listas')).listas.length;
  const m8 = await pr('pr_maps_iniciar', { termo: 'padaria', onde: 'Santos', quantidade: 5, nome: 'Padarias ' + SUF });
  check('Apify sem crédito: o erro explica e nenhuma lista vazia fica para trás', m8.ok === false && /limite de uso ou de crédito/.test(m8.error) && (await pr('pr_listas')).listas.length === antesListasM, m8);
  await zap('/__apify?modo=ok');

  // a pesquisa falha no meio: entra o que ela já tinha achado, com o aviso
  await zap('/__apify?modo=falha');
  const m9 = await pr('pr_maps_iniciar', { termo: 'floricultura', onde: 'Santos', quantidade: 30, nome: 'Floriculturas ' + SUF });
  await zap('/__apify?modo=ok');
  const f9 = await estadoAte(m9.id, 'pronta');
  check('pesquisa que falha no Apify: a lista fecha com o que veio (3) e diz o que houve', f9.fase === 'pronta' && f9.importados === 3 && f9.resumo.novos === 3 && /não terminou normalmente \(falhou\)/.test(f9.falha), f9);
  check('...e o aviso fica guardado na lista', /falhou/.test((await pr('pr_listas')).listas.filter(function (l) { return l.id === m9.id; })[0].resumo.falha));

  // parar no meio
  await zap('/__apify?demora=50');
  const m10 = await pr('pr_maps_iniciar', { termo: 'barbearia', onde: 'Santos', quantidade: 40, nome: 'Barbearias ' + SUF });
  check('ainda pesquisando', (await pr('pr_maps_estado', { lista_id: m10.id })).fase === 'pesquisando');
  const para = await pr('pr_maps_cancelar', { lista_id: m10.id });
  const f10 = await estadoAte(m10.id, 'pronta');
  check('"Parar a pesquisa" interrompe no Apify e a lista fecha com o que já tinha', para.ok === true && f10.fase === 'pronta' && f10.importados === 3 && /foi interrompida/.test(f10.falha), [para, f10]);
  check('parar uma pesquisa que já acabou não faz nada', (await pr('pr_maps_cancelar', { lista_id: m10.id })).ja_terminou === true);
  await zap('/__apify?demora=1');

  // Apify fora do ar durante a espera
  const m11 = await pr('pr_maps_iniciar', { termo: 'lavanderia', onde: 'Santos', quantidade: 5, nome: 'Lavanderias ' + SUF });
  await zap('/__apify?modo=fora');
  const fora11 = await pr('pr_maps_estado', { lista_id: m11.id });
  check('Apify fora do ar no meio: a tela é avisada e nada se perde', fora11.ok === true && /Sem resposta do Apify/.test(fora11.aviso) && fora11.fase === 'pesquisando', fora11);
  await zap('/__apify?modo=ok');
  check('...quando volta, a lista termina normalmente', (await estadoAte(m11.id, 'pronta')).resumo.total === 5);

  check('pedir o estado de uma lista que não é do Google Maps responde "não encontrada"', (await pr('pr_maps_estado', { lista_id: L1 }))._status === 404 && (await pr('pr_maps_estado', { lista_id: 'abc' }))._status === 404);
  check('iniciar por GET é recusado', (await pr('pr_maps_iniciar', null, { termo: 'x' }))._status === 405);
  // ninguém de fora consegue plantar "dados do Maps" pela importação de planilha
  const lPlant = await pr('pr_lista_criar', { nome: 'Planilha com truque ' + SUF });
  await pr('pr_importar', { lista_id: lPlant.id, linhas: [{ nome_fantasia: 'Truque ' + SUF, telefone: fone(8), _detalhe: { maps_url: 'https://www.google.com/maps/falso', nota: 5 } }] });
  await pr('pr_lista_fechar', { id: lPlant.id, resumo: {} });
  const plantado = (await banco('pr_contatos', 'GET', 'telefone=eq.' + fone(8)))[0];
  check('linha de planilha não consegue se passar por dado do Google Maps', plantado.origem === 'planilha' && !plantado.origem_detalhe.maps_url && plantado.origem_detalhe.nota === undefined, plantado.origem_detalhe);
  await zap('/__apify?limpar=1');

  // ---------------------------------------------------------------
  console.log('\n-- o resto do sistema continua igual --');
  const cm = await chama('comercial', 'cm_participantes');
  check('o Comercial continua respondendo pela mesma porta', cm.ok === true, cm._status);

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
