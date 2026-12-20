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
//   8. reaproveitar a base e exportar (com registro de quem exportou).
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
  check('o Dono pode tudo', eu.ok === true && eu.dono === true && eu.capacidades.length === 5, eu);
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
  check('as 5 capacidades vêm do servidor, com explicação', tela.capacidades.length === 5 && tela.capacidades.every(function (c) { return c.nome && c.explica; }), tela.capacidades);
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
  console.log('\n-- o resto do sistema continua igual --');
  const cm = await chama('comercial', 'cm_participantes');
  check('o Comercial continua respondendo pela mesma porta', cm.ok === true, cm._status);

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
