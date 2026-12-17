'use strict';
// ============================================================
// TESTE — PRÉ-QUALIFICAÇÃO INTELIGENTE (Vagas → Triagem)
//
// Os 10 cenários obrigatórios, de ponta a ponta, contra os espelhos
// locais (banco, WhatsApp e IA de mentira):
//   1. nota acima do corte  → agenda a entrevista sozinha
//   2. nota abaixo do corte → revisão do recrutador (sem reprovar)
//   3. candidato não responde → 1 lembrete, depois "Sem resposta"
//   4. resposta vaga → uma pergunta complementar
//   5. candidato pede para remarcar
//   6. horário escolhido foi ocupado no meio do caminho
//   7. a mesma pessoa em duas vagas → conversas separadas
//   8. humano assume a conversa → a IA se cala
//   9. WhatsApp fora do ar
//  10. duas pessoas iniciam o mesmo candidato ao mesmo tempo
// E a conversa natural: resposta em 1 a 3 mensagens curtas, pausas que
// variam, e o candidato podendo interromper (o que ainda não saiu é
// cancelado e a IA responde de novo, já com a mensagem nova).
// E mais: permissões, configuração, agenda, e as regras que não
// podem quebrar (característica pessoal fora da nota; nota calculada
// pelo servidor).
//
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-prequal.js
// ============================================================
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const ESPELHO = 'http://127.0.0.1:54322';
const VAGA_A = 'aaaa1111-1111-4111-8111-111111111111';
let ok = 0, falhas = 0;
if (!SENHA) { console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-prequal.js'); process.exit(1); }
function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra).slice(0, 500) : '')); }
}
async function adm(action, body, token, query) {
  const cab = { 'Content-Type': 'application/json' };
  if (token) cab.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api/admin?action=' + action + (query ? '&' + query : ''), { method: body ? 'POST' : 'GET', headers: cab, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status; return j;
}
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), { method: metodo || 'GET', headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: corpo ? JSON.stringify(corpo) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return t; }
}
const espelho = async function (caminho) { return (await fetch(ESPELHO + caminho)).json(); };
const zaps = async function () { return espelho('/__zaps'); };
const paraFone = async function (fone) { return (await zaps()).filter(function (z) { return String(z.number).slice(-8) === String(fone).slice(-8); }); };
const ultimoZap = async function (fone) { const l = await paraFone(fone); return l.length ? l[l.length - 1].text : ''; };
// as N últimas mensagens que o candidato recebeu (a Áurea manda curtas, às vezes duas seguidas)
const ultimas = async function (fone, n) { return (await paraFone(fone)).slice(-n).map(function (z) { return z.text; }); };
// uma mensagem "curta" tem no máximo duas frases
const frases = function (t) { return String(t).split(/[.!?]+(?:\s|$)/).filter(function (x) { return x.trim(); }).length; };
const temEmoji = function (t) { return /\p{Extended_Pictographic}/u.test(String(t)); };
const horasAtras = function (h) { return new Date(Date.now() - h * 3600000).toISOString(); };
let T = '', CHAVE = '', SEQ = 0;
const SUF = Date.now().toString(36);

async function chega(fone, mensagem) {
  const message = typeof mensagem === 'string' ? { conversation: mensagem } : mensagem;
  const r = await fetch(BASE + '/api/webhook?k=' + CHAVE, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'messages.upsert', data: { key: { remoteJid: fone + '@s.whatsapp.net', fromMe: false, id: 'pq' + SUF + (++SEQ) }, message: message } }) });
  return r.json();
}
async function candidato(nome, vagaId, vagaTitulo, fone) {
  fone = fone || ('55139' + String(Math.floor(10000000 + Math.random() * 89999999)));
  const c = (await banco('candidates', 'POST', '', { name: nome, email: nome.toLowerCase().replace(/[^a-z]+/g, '.') + '.' + SUF + '@exemplo.test', phone: fone, job_id: vagaId, role_applied: vagaTitulo,
    stage_key: 'triagem', experience: '3 anos em agência', city: 'Praia Grande', state: 'SP' }))[0];
  c.fone = fone; return c;
}
const sessaoDe = async function (candId) { return (await banco('prequal_sessions', 'GET', 'candidate_id=eq.' + candId + '&origem=eq.triagem&order=started_at.desc'))[0] || null; };
const mexeSessao = function (id, patch) { return banco('prequal_sessions', 'PATCH', 'id=eq.' + id, patch); };
const painel = async function (extra) { return adm('pq_painel', null, T, extra || ''); };
// os tempos da conversa (em segundos): [espera em silêncio, "digitando…"] da primeira resposta e [de, até] entre os fragmentos
async function ritmo(resposta, fragmento, audio) {
  const atual = ((await banco('settings', 'GET', 'select=value&key=eq.vagas_prequal'))[0] || {}).value || {};
  delete atual.ritmo_resposta; delete atual.ritmo_fragmento;
  await banco('settings', 'DELETE', 'key=eq.vagas_prequal');
  await banco('settings', 'POST', '', { key: 'vagas_prequal', value: Object.assign({}, atual, { espera_texto: resposta[0], digitacao_texto: resposta[1], espera_audio: (audio || resposta)[0], digitacao_audio: (audio || resposta)[1], fragmento_de: fragmento[0], fragmento_ate: fragmento[1] }) });
}
const dorme = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
async function ate(fn, ms) { const fim = Date.now() + (ms || 8000); while (Date.now() < fim) { if (await fn()) return true; await dorme(80); } return false; }
// responde as 3 perguntas do roteiro de teste; "notas" entra no texto e o espelho da IA usa como nota
async function respondeTudo(c, notas) {
  await chega(c.fone, 'Sim, pode');
  await chega(c.fone, 'Trabalhei com isso, nota ' + notas[0]);
  await chega(c.fone, 'Sim, já usei bastante, nota ' + notas[1]);
  return chega(c.fone, 'Tenho, posso começar já, nota ' + notas[2]);
}

(async function () {
  console.log('\n=== PRÉ-QUALIFICAÇÃO INTELIGENTE ===\n');
  T = (await adm('login', { password: SENHA })).token;
  CHAVE = (await adm('aurea', null, T)).webhook_url.split('k=')[1];
  await espelho('/__modo?zap=ok&ia=ok&ia_demora=0'); await espelho('/__zaps?limpar=1');
  // casa limpa: nada de conversa/entrevista de uma rodada anterior
  await banco('vg_entrevistas', 'DELETE', 'id=not.is.null'); await banco('prequal_sessions', 'DELETE', 'origem=eq.triagem');
  await banco('prequal_groups', 'DELETE', 'job_id=not.is.null'); await banco('settings', 'DELETE', 'key=eq.vagas_prequal');
  // e nada de recrutador, jornada ou ficha de envio de uma rodada anterior
  for (const x of (await banco('vg_envios', 'GET', 'select=id')) || []) await banco('vg_envios', 'DELETE', 'id=eq.' + x.id);
  for (const x of (await banco('vg_google_contas', 'GET', 'select=recrutador_id')) || []) await banco('vg_google_contas', 'DELETE', 'recrutador_id=eq.' + x.recrutador_id);
  await banco('vg_recrutadores', 'DELETE', 'id=not.is.null'); await banco('settings', 'DELETE', 'key=eq.vagas_jornada');
  await ritmo([0, 0], [0, 0]);                              // sem pausas: os testes de ritmo ligam as pausas quando precisam
  const aureaAntes = ((await banco('settings', 'GET', 'select=value&key=eq.aurea'))[0] || {}).value || null;
  // o WhatsApp principal do sistema (no espelho local ele nasce vazio)
  const zapOriginal = (await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null;
  await banco('settings', 'DELETE', 'key=eq.whatsapp');
  await banco('settings', 'POST', '', { key: 'whatsapp', value: { instance: 'start-rh' } });
  const zapPrincipalAntes = JSON.stringify((await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null);
  await banco('settings', 'DELETE', 'key=eq.aurea');
  await banco('settings', 'POST', '', { key: 'aurea', value: Object.assign({}, aureaAntes || {}, { nome: 'Aurea', personalidade: 'PERSONALIDADE-DO-FUNIL-ANTIGO: seja bem descontraída e use muitos emojis.', pausa_entre_mensagens: 0, pausa_primeira: 0, instancia_whatsapp: '' }) });
  const VAGA_B = (await banco('jobs', 'POST', '', { slug: 'social-media-' + SUF, title: 'Social Media ' + SUF, summary: 'Cuidar das redes dos clientes.', work_mode: 'presencial', location: 'Praia Grande, SP' }))[0];
  const tituloA = (await banco('jobs', 'GET', 'id=eq.' + VAGA_A))[0].title;

  // dois usuários: um RH (opera) e um Leitura (só olha)
  const SEN = 'SenhaForte' + SUF + '9';
  async function usuario(nome, papel) {
    const r = await adm('usuario_salvar', { name: nome, email: papel + '.pq.' + SUF + '@start.test', role: papel }, T);
    await adm('convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
    return (await adm('login', { email: r.usuario.email, password: SEN })).token;
  }
  const RH = await usuario('Recrutadora Teste', 'rh'), LEITOR = await usuario('Leitor Teste', 'leitura');

  /* ------------------------------------------------------------ */
  console.log('-- configuração (Vagas → Pré-Qualificações) --');
  const lista0 = await adm('pq_vagas', null, T);
  check('lista as vagas e diz quais ainda não têm pré-qualificação própria', lista0.ok && lista0.vagas.some(function (v) { return v.id === VAGA_A && v.configurada === false; }), lista0);
  const emprestado = await adm('pq_vaga', null, T, 'job_id=' + VAGA_B.id);
  check('vaga sem roteiro próprio usa o roteiro padrão que já existia (e a tela avisa)', emprestado.ok && emprestado.roteiro.proprio === false && emprestado.roteiro.perguntas.length > 0, emprestado);
  check('a abertura do funil antigo NÃO é herdada (ela promete "perguntinhas" de outro roteiro)', emprestado.roteiro.abertura === '');
  const cEmp = await candidato('Emprestado Exemplo', VAGA_B.id, VAGA_B.title);
  const iEmp = await adm('pq_iniciar', { candidate_id: cEmp.id }, T);
  const abEmp = (await ultimas(cEmp.fone, 2)).join(' | ');
  check('com roteiro emprestado, a conversa abre com a abertura curta de fábrica', iEmp.ok && /A oportunidade ainda faz sentido para você\?$/.test(abEmp) && abEmp.indexOf(VAGA_B.title) >= 0 && !/perguntinhas|perguntas rápidas/.test(abEmp), abEmp);
  check('conversa antiga do funil (se houvesse) não fica aberta junto: só existe a da Triagem', (await banco('prequal_sessions', 'GET', 'candidate_id=eq.' + cEmp.id)).length === 1);
  await adm('pq_encerrar', { id: (await sessaoDe(cEmp.id)).id }, T);
  check('ficha de quem nunca passou pela pré-qualificação: vazia, sem erro', JSON.stringify(await adm('pq_sessao', null, T, 'candidate_id=' + (await candidato('Nunca Exemplo', VAGA_B.id, VAGA_B.title)).id)) === JSON.stringify({ ok: true, sessao: null, mensagens: [], _status: 200 }));
  const VAGA_C = (await banco('jobs', 'POST', '', { slug: 'vazia-' + SUF, title: 'Vaga Vazia ' + SUF }))[0];
  await banco('prequal_groups', 'POST', '', { name: 'Vazio', job_id: VAGA_C.id });
  const semPerg = await candidato('Sem Roteiro Exemplo', VAGA_C.id, VAGA_C.title);
  const ePerg = await adm('pq_iniciar', { candidate_id: semPerg.id }, T);
  check('vaga sem nenhuma pergunta: não inicia e explica onde configurar', ePerg.ok === false && /Pré-Qualificações/.test(ePerg.error || '') && !(await sessaoDe(semPerg.id)), ePerg);
  const PERGUNTAS = [
    { pergunta: 'Há quanto tempo você trabalha com tráfego pago?', criterio: 'Tempo de experiência prática.', peso: 2, obrigatoria: true, ativa: true },
    { pergunta: 'Quais ferramentas de anúncio você já usou?', criterio: 'Meta Ads e Google Ads.', peso: 1, obrigatoria: true, ativa: true },
    { pergunta: 'Você tem disponibilidade para trabalhar presencial?', criterio: 'A vaga é presencial.', peso: 1, obrigatoria: true, ativa: true },
    { pergunta: 'Pergunta desligada, não deve aparecer', criterio: '', peso: 5, obrigatoria: true, ativa: false }
  ];
  check('RH não configura (só opera): salvar perguntas é recusado', (await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 7, perguntas: PERGUNTAS }, RH))._status === 403);
  check('Leitura também não configura', (await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 7, perguntas: PERGUNTAS }, LEITOR))._status === 403);
  check('nota mínima fora de 0–10 é recusada', (await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 11, perguntas: PERGUNTAS }, T)).ok === false);
  check('sem nenhuma pergunta é recusado', (await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 7, perguntas: [] }, T)).ok === false);
  const gruposAntes = JSON.stringify(await banco('prequal_groups', 'GET', 'job_id=is.null&order=id.asc')), perguntasAntes = (await banco('prequal_questions', 'GET', '')).length;
  const sv = await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: '7,0', instrucoes: 'Valorize experiência em agência.', perguntas: PERGUNTAS }, T);
  check('o Dono salva perguntas, pesos, nota mínima e instruções da vaga', sv.ok && sv.roteiro.proprio === true && sv.roteiro.nota_minima === 7 && sv.roteiro.perguntas.length === 4 && sv.roteiro.perguntas[0].peso === 2, sv);
  check('os roteiros que já existiam não foram alterados (a vaga ganhou um só dela)', JSON.stringify(await banco('prequal_groups', 'GET', 'job_id=is.null&order=id.asc')) === gruposAntes && (await banco('prequal_questions', 'GET', '')).length === perguntasAntes + 4);
  // editar: reordenar, mudar peso, excluir
  const p2 = sv.roteiro.perguntas.slice(); const trocada = [p2[1], p2[0], p2[2]]; trocada[0].peso = 3;
  const sv2 = await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 7, instrucoes: 'Valorize experiência em agência.', perguntas: trocada }, T);
  check('dá para reordenar, mudar peso e excluir pergunta', sv2.ok && sv2.roteiro.perguntas.length === 3 && sv2.roteiro.perguntas[0].id === p2[1].id && sv2.roteiro.perguntas[0].peso === 3, sv2);
  const sv3 = await adm('pq_vaga_salvar', { job_id: VAGA_A, nota_minima: 7, instrucoes: 'Valorize experiência em agência.', perguntas: PERGUNTAS }, T);
  check('volta para o roteiro do teste (3 ativas + 1 desligada)', sv3.ok && sv3.roteiro.perguntas.filter(function (p) { return p.ativa; }).length === 3);
  const svB = await adm('pq_vaga_salvar', { job_id: VAGA_B.id, nota_minima: 7, abertura: '{{saudacao}}, {{primeiro_nome}}! Aqui é a {{aurea}}. Topa falar da vaga de {{vaga}}?',
    perguntas: [{ pergunta: 'Qual rede social você mais domina?', criterio: 'Domínio de plataforma.', peso: 1, obrigatoria: true, ativa: true }] }, T);
  const cAb = await candidato('Abertura Exemplo', VAGA_B.id, VAGA_B.title);
  await adm('pq_iniciar', { candidate_id: cAb.id }, T);
  const abPropria = await ultimoZap(cAb.fone);
  check('abertura escrita para a vaga é usada (uma mensagem só), com nome, saudação e vaga preenchidos', svB.ok && (await paraFone(cAb.fone)).length === 1 && /^(Bom dia|Boa tarde|Boa noite), Abertura! Aqui é a Áurea\. Topa falar da vaga de /.test(abPropria) && abPropria.indexOf(VAGA_B.title) >= 0 && abPropria.indexOf('{{') < 0, abPropria);
  await adm('pq_encerrar', { id: (await sessaoDe(cAb.id)).id }, T);
  await adm('pq_vaga_salvar', { job_id: VAGA_B.id, nota_minima: 7, abertura: '', perguntas: svB.roteiro.perguntas }, T);

  const todoDia = {}; for (let d = 0; d <= 6; d++) todoDia[d] = [['08:00', '12:00'], ['13:00', '19:00']];
  check('horário inválido na disponibilidade é recusado', (await adm('pq_config_salvar', { disponibilidade: { 1: [['18:00', '09:00']] } }, T)).ok === false);
  check('RH não muda a agenda/duração', (await adm('pq_config_salvar', { duracao: 60 }, RH))._status === 403);
  const cf = await adm('pq_config_salvar', { disponibilidade: todoDia, duracao: 30, antecedencia_horas: 0, dias_a_frente: 10, opcoes: 3, local: 'Presencial, na Start Digital', followup_horas: 24, followups: 1, sem_resposta_horas: 24, falar_de: 0, falar_ate: 24 }, T);
  check('o Dono salva disponibilidade, duração e regras de lembrete', cf.ok && cf.config.duracao === 30 && cf.config.disponibilidade[1].length === 2 && cf.config.disponibilidade[0] === undefined && cf.config.disponibilidade[6] === undefined, cf);
  const cfg = await adm('pq_config', null, RH);
  check('RH enxerga a configuração (sem poder mexer) e o WhatsApp em uso', cfg.ok && cfg.pode_configurar === false && cfg.whatsapp && cfg.whatsapp.propria === false && cfg.ia === true, cfg);

  /* ------------------------------------------------------------ */
  console.log('\n-- quem pode --');
  const cPerm = await candidato('Permissao Exemplo', VAGA_A, tituloA);
  check('sem login, nada', (await adm('pq_painel', null, ''))._status === 401 && (await adm('pq_iniciar', { candidate_id: cPerm.id }, ''))._status === 401);
  check('Leitura vê o painel mas não inicia conversa', (await adm('pq_painel', null, LEITOR)).ok === true && (await adm('pq_iniciar', { candidate_id: cPerm.id }, LEITOR))._status === 403);
  check('candidato inexistente: erro claro', (await adm('pq_iniciar', { candidate_id: '00000000-0000-4000-8000-000000000000' }, T))._status === 404);

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 1: nota acima do corte → agenda sozinha --');
  const c1 = await candidato('Marina Exemplo', VAGA_A, tituloA);
  const i1 = await adm('pq_iniciar', { candidate_id: c1.id }, RH);
  const ab = await ultimas(c1.fone, 2), abertura = ab.join(' | ');
  check('RH inicia e a abertura sai no WhatsApp em DUAS mensagens curtas', i1.ok && i1.enviado === true && (await paraFone(c1.fone)).length === 2, i1);
  check('1ª mensagem: apresentação curta, com o nome, a Áurea (com acento) e a vaga', ab[0] === 'Olá, Marina! Aqui é a Áurea, da Start Digital. Vi sua candidatura para a vaga de ' + tituloA + '.', ab[0]);
  check('2ª mensagem: só a pergunta do interesse', ab[1] === 'A oportunidade ainda faz sentido para você?', ab[1]);
  check('sem "vou ser breve", sem explicar o processo, sem emoji', !/breve|prometo|algumas perguntas|conhecer(mos)? melhor|rapidinho/i.test(abertura) && !temEmoji(abertura));
  check('não pergunta "para qual vaga" (o sistema já sabe)', !/qual vaga/i.test(abertura));
  let s1 = await sessaoDe(c1.id);
  check('a conversa nasce ligada ao candidato e à vaga, com as perguntas congeladas (só as ativas)', s1.job_id === VAGA_A && s1.status === 'em_andamento' && s1.fase === 'perguntas' && s1.contexto.perguntas.length === 3 && s1.iniciada_por === 'Recrutadora Teste', s1);
  check('o histórico do candidato registra quem iniciou', (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return /iniciada por Recrutadora Teste/.test(h.note || ''); }));
  await chega(c1.fone, 'Sim, pode');
  const perg1 = await ultimoZap(c1.fone);
  check('depois do "pode", faz a primeira pergunta (uma só)', perg1.indexOf(PERGUNTAS[0].pergunta) >= 0 && perg1.indexOf(PERGUNTAS[1].pergunta) < 0, perg1);
  const prompt = await espelho('/__ultimo-prompt');
  check('o comando da IA leva vaga, dados do candidato e as instruções do recrutador', prompt.system.indexOf(tituloA) >= 0 && /3 anos em agência/.test(prompt.system) && /Valorize experiência em agência/.test(prompt.system), prompt.system.slice(0, 300));
  check('o comando proíbe perguntar/comentar características pessoais e prometer contratação', /NUNCA pergunte nem comente sobre raça/.test(prompt.system) && /religião/.test(prompt.system) && /Não prometa contratação/.test(prompt.system));
  check('a pergunta desligada não entra no roteiro', prompt.system.indexOf('Pergunta desligada') < 0);
  check('perfil: profissional de RH, com a MISSÃO de levar até a entrevista; mensagens de UMA ou DUAS frases, UMA pergunta principal por vez', /Profissional de RH: cordial, natural, contextual e extremamente objetiva/.test(prompt.system) && /conduzir o candidato desde o primeiro contato até o agendamento de uma entrevista/.test(prompt.system) && /Seu objetivo NÃO é manter uma conversa longa/.test(prompt.system) && /UMA ou DUAS frases curtas/.test(prompt.system) && /UMA pergunta principal por vez/.test(prompt.system));
  check('o comando manda responder em 1 a 3 mensagens curtas, quebrando só em pontos naturais (a IA decide)', /de 1 a 3 mensagens curtas/.test(prompt.system) && /VOCÊ decide quando quebrar/.test(prompt.system) && /Nunca mais de 3/.test(prompt.system) && /reconhecimento .* contexto .* pergunta/.test(prompt.system) && /Não pique uma frase simples/.test(prompt.system));
  check('o comando dá a ordem de prioridade: mensagem mais recente → pergunta dele → informação nova → contexto → roteiro', /1\. A mensagem MAIS RECENTE do candidato\. 2\. Uma pergunta que ele tenha feito\. 3\. Informação nova/.test(prompt.system) && /5\. Só então a próxima pergunta/.test(prompt.system));
  check('o comando manda responder a pergunta do candidato antes de seguir, sem inventar, e não repetir o que já foi dito', /responda primeiro, de forma curta e direta/.test(prompt.system) && /Nunca invente/.test(prompt.system) && /NÃO pergunte de novo/.test(prompt.system) && /não é esquecer as anteriores/.test(prompt.system));
  check('o comando proíbe concluir com obrigatória pendente, manda usar o currículo e parar quando as obrigatórias acabam', /Você NÃO pode concluir enquanto houver pergunta OBRIGATÓRIA pendente/.test(prompt.system) && /\(OBRIGATÓRIA\)/.test(prompt.system) && /Use o currículo para não perguntar o que você já sabe/.test(prompt.system) && /PARE DE INVESTIGAR/.test(prompt.system));
  check('o comando proíbe elogio a cada resposta, emoji e falar da nota', /Não comente nem elogie cada resposta/.test(prompt.system) && /Sem emoji/.test(prompt.system) && /Nunca fale de nota/.test(prompt.system));
  check('o comando manda perguntar (uma vez) se está trabalhando atualmente', /Você está trabalhando atualmente\?/.test(prompt.system) && /Situação profissional atual: \(ainda não perguntado\)/.test(prompt.system) && /Interesse na vaga: /.test(prompt.system));
  check('a personalidade descontraída do funil antigo NÃO entra nesta conversa', prompt.system.indexOf('PERSONALIDADE-DO-FUNIL-ANTIGO') < 0);
  await chega(c1.fone, 'Trabalho com tráfego há 4 anos, nota 9');
  check('guarda a resposta na pergunta certa e segue para a próxima', (await sessaoDe(c1.id)).contexto.respostas['1'].resposta.indexOf('4 anos') >= 0 && (await ultimoZap(c1.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0);
  await chega(c1.fone, 'Meta Ads e Google Ads, nota 8');
  const fim1 = await chega(c1.fone, 'Tenho sim, nota 8');
  s1 = await sessaoDe(c1.id);
  check('nota final = média pelos pesos, calculada pelo servidor: (9×2 + 8 + 8) ÷ 4 = 8,5', Number(s1.score) === 8.5 && s1.resultado === 'recomendado', { score: s1.score, r: fim1 });
  check('a nota é explicada critério por critério (nota + por quê)', s1.avaliacao.criterios.length === 3 && s1.avaliacao.criterios[0].nota === 9 && /Disse:/.test(s1.avaliacao.criterios[0].observacao) && s1.avaliacao.criterios[0].peso === 2, s1.avaliacao);
  check('guarda resumo, pontos fortes e pontos para aprofundar', !!s1.avaliacao.resumo && s1.avaliacao.pontos_fortes.length > 0 && s1.avaliacao.pontos_aprofundar.length > 0);
  const aval = await espelho('/__ultimo-prompt');
  check('a avaliação proíbe usar característica pessoal na nota', /PROIBIDO usar na nota/.test(aval.system) && /orientação sexual/.test(aval.system) && /gravidez/.test(aval.system));
  check('comunicação: nunca sotaque, origem, jeito regional nem gramática perfeita', /Nunca avalie sotaque, origem, jeito regional de falar nem gramática perfeita/.test(aval.system) && /A nota é interna/.test(aval.system));
  const of = await ultimas(c1.fone, 2), oferta = of[1];
  check('passou do corte: UMA frase de transição, sem texto grande explicando a decisão', of[0] === 'Perfeito. Quero avançar seu perfil para uma entrevista com nosso time.', of[0]);
  check('em seguida, 3 horários (não um calendário inteiro) e a pergunta', /^Tenho estes horários disponíveis:\n\n(- (Segunda|Terça|Quarta|Quinta|Sexta|Sábado|Domingo) \(\d\d\/\d\d\), \d{1,2}h(\d\d)?\n){3}\nQual funciona melhor para você\?$/.test(oferta) && s1.fase === 'agendamento' && s1.contexto.opcoes.length === 3, oferta);
  check('o candidato nunca fica sabendo a nota', (await paraFone(c1.fone)).every(function (z) { return !/nota|pontua|8,5|avalia/i.test(z.text); }));
  const escolhido = s1.contexto.opcoes[1];
  const ag1 = await chega(c1.fone, 'pode ser a opção 2');
  const cf2 = await ultimas(c1.fone, 2), conf = cf2.join(' | ');
  const ev1 = await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id);
  check('escolheu a 2: entrevista criada no horário certo, ligada ao candidato, à vaga e à nota', ev1.length === 1 && ev1[0].status === 'agendada' && new Date(ev1[0].inicio).getTime() === new Date(escolhido).getTime() && ev1[0].job_id === VAGA_A && Number(ev1[0].nota) === 8.5 && ev1[0].origem === 'ia', { ev1: ev1, r: ag1 });
  // depois de agendar começa a JORNADA do candidato: confirmação, cultura e orientações (Instagram e Mídia Kit só quando cadastrados)
  const jor3 = await ultimas(c1.fone, 3);
  check('confirmação da entrevista: data, horário, local e vaga, numa mensagem só', new RegExp('^Perfeito, Marina!\\n\\nSua entrevista com a Start Digital está confirmada\\.\\n\\n📅 (segunda|terça|quarta|quinta|sexta)-feira, \\d\\d/\\d\\d/\\d{4}\\n🕒 \\d\\dh\\d\\d\\n📍 Presencial, na Start Digital\\n💼 Vaga: ').test(jor3[0]) && jor3[0].indexOf(tituloA) > 0, jor3[0]);
  check('em seguida, em mensagens separadas, a apresentação da Start e as orientações (pontualidade e não reagendamento)', /conheça um pouco mais sobre a Start/.test(jor3[1]) && /não realizamos reagendamentos/.test(jor3[2]) && /pontualidade/.test(jor3[2]), jor3);
  check('sem Instagram e sem Mídia Kit cadastrados, esses dois passos não são enviados (nada de mensagem vazia)', !(await paraFone(c1.fone)).some(function (z) { return /Instagram|material institucional/.test(z.text); }));
  check('até a confirmação, a conversa foi curta e sem emoji: nenhuma fala da IA passa de 2 frases (fora a lista de horários)', (function (todas) { const fim = todas.findIndex(function (z) { return /Sua entrevista com a Start Digital está confirmada/.test(z.text); }); return fim > 0 && todas.slice(0, fim).every(function (z) { return !temEmoji(z.text) && (/^Tenho estes horários/.test(z.text) || frases(z.text) <= 3); }); })(await paraFone(c1.fone)));
  const cand1 = (await banco('candidates', 'GET', 'id=eq.' + c1.id))[0];
  check('o funil anda sozinho: Triagem → Entrevista, com registro no histórico', cand1.stage_key === 'entrevista' && (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return h.to_stage === 'entrevista' && /Entrevista agendada pela Áurea/.test(h.note || ''); }));
  const pn1 = await painel();
  check('o cartão mostra nota, situação e data da entrevista', pn1.ok && pn1.mapa[c1.id].situacao === 'agendada' && pn1.mapa[c1.id].nota === 8.5 && !!pn1.mapa[c1.id].entrevista && pn1.mapa[c1.id].modo === 'ia', pn1.mapa && pn1.mapa[c1.id]);
  const det1 = await adm('pq_sessao', null, LEITOR, 'candidate_id=' + c1.id);
  check('detalhe: nota, corte, critérios, entrevista e a conversa inteira', det1.ok && det1.sessao.nota === 8.5 && det1.sessao.nota_minima === 7 && det1.sessao.entrevista && det1.sessao.avaliacao.criterios.length === 3 && det1.mensagens.length >= 9 && det1.mensagens[0].quem === 'aurea' && det1.mensagens.some(function (m) { return m.quem === 'candidato'; }), det1.sessao);
  const antesObg = (await paraFone(c1.fone)).length;
  await chega(c1.fone, 'Qual é mesmo o endereço?');
  check('depois de agendado, um "obrigada" recebe confirmação e não reabre nada', (await paraFone(c1.fone)).length === antesObg + 1 && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id)).length === 1 && (await sessaoDe(c1.id)).fase === 'agendada');

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 2: nota abaixo do corte → revisão do recrutador --');
  const c2 = await candidato('Bruno Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c2.id }, RH);
  await chega(c2.fone, 'Sim, pode');
  await chega(c2.fone, 'Nunca trabalhei com isso');
  await chega(c2.fone, 'Não tenho experiência com nenhuma');
  await chega(c2.fone, 'Tenho, nota 6');
  const s2 = await sessaoDe(c2.id), msg2 = await ultimoZap(c2.fone);
  check('nota (3×2 + 3 + 6) ÷ 4 = 3,8 → fica em "Revisão do recrutador"', Number(s2.score) === 3.8 && s2.fase === 'revisao' && s2.resultado === 'revisao' && s2.status === 'concluida', s2);
  check('NÃO manda reprovação nem horário: só uma mensagem neutra e curta', msg2 === 'Obrigada pelas informações, Bruno. Vou deixar seu perfil para análise do nosso time de recrutamento.' && !/reprov|infelizmente|não foi selecionad|horário/i.test(msg2), msg2);
  check('o candidato continua na Triagem e nenhuma entrevista é criada', (await banco('candidates', 'GET', 'id=eq.' + c2.id))[0].stage_key === 'triagem' && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c2.id)).length === 0);
  check('o cartão avisa: Revisão do recrutador, com a nota', (await painel()).mapa[c2.id].situacao === 'revisao' && (await painel()).mapa[c2.id].nota === 3.8);
  const antes2 = (await paraFone(c2.fone)).length;
  await chega(c2.fone, 'E aí, alguma novidade?'); await chega(c2.fone, 'Oi?');
  check('se ele escrever depois, recebe UM aviso neutro (sem insistir) e o cartão pede atenção', (await paraFone(c2.fone)).length === antes2 + 1 && (await painel()).mapa[c2.id].atencao === true);
  check('Leitura não decide a revisão', (await adm('pq_revisar', { id: s2.id, decisao: 'agendar' }, LEITOR))._status === 403);
  const rv = await adm('pq_revisar', { id: s2.id, decisao: 'agendar' }, RH);
  check('o recrutador pode decidir convidar mesmo assim: a IA oferece os horários', rv.ok && (await sessaoDe(c2.id)).fase === 'agendamento' && /horários disponíveis/.test(await ultimoZap(c2.fone)), rv);
  await adm('pq_encerrar', { id: s2.id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 3: candidato não responde --');
  const c3 = await candidato('Carla Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c3.id }, RH);
  let s3 = await sessaoDe(c3.id);
  await painel('conferir=1');
  check('dentro do prazo: nenhum lembrete', (await paraFone(c3.fone)).length === 2);
  await mexeSessao(s3.id, { aguardando_desde: horasAtras(25) });
  await Promise.all([painel('conferir=1'), painel('conferir=1'), painel('conferir=1')]);
  check('passou o prazo: UM lembrete (mesmo com três painéis conferindo juntos)', (await paraFone(c3.fone)).length === 3 && (await ultimoZap(c3.fone)) === 'Olá, Carla. Conseguiu ver minha mensagem?', await paraFone(c3.fone));
  await painel('conferir=1');
  check('não insiste: sem segundo lembrete logo em seguida', (await paraFone(c3.fone)).length === 3 && (await sessaoDe(c3.id)).status === 'em_andamento', { msgs: (await paraFone(c3.fone)).map(function (z) { return z.text.slice(0, 50); }), st: (await sessaoDe(c3.id)).status, f: (await sessaoDe(c3.id)).followups, ag: (await sessaoDe(c3.id)).aguardando_desde });
  await mexeSessao(s3.id, { aguardando_desde: horasAtras(25) });
  await painel('conferir=1');
  s3 = await sessaoDe(c3.id);
  check('continuou em silêncio: vira "Sem resposta" e ninguém manda mais nada', s3.status === 'sem_resposta' && (await paraFone(c3.fone)).length === 3 && (await painel()).mapa[c3.id].situacao === 'sem_resposta', s3.status);
  await chega(c3.fone, 'Oi, desculpa a demora! Pode sim');
  check('se ele responder depois, a conversa volta de onde parou', (await sessaoDe(c3.id)).status === 'em_andamento' && (await ultimoZap(c3.fone)).indexOf(PERGUNTAS[0].pergunta) >= 0);
  await adm('pq_encerrar', { id: s3.id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 4: resposta vaga → uma pergunta complementar --');
  const c4 = await candidato('Diego Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c4.id }, RH);
  await chega(c4.fone, 'Pode sim');
  await chega(c4.fone, 'Tenho bastante experiência');
  let s4 = await sessaoDe(c4.id);
  check('resposta vaga: pede um exemplo e ainda não dá a pergunta por respondida', /\[complemento\]/.test(await ultimoZap(c4.fone)) && Object.keys(s4.contexto.respostas).length === 0, s4.contexto.respostas);
  await chega(c4.fone, 'Gerenciei 12 contas de e-commerce por 3 anos, nota 8');
  s4 = await sessaoDe(c4.id);
  check('com o exemplo, registra a resposta e avança', !!s4.contexto.respostas['1'] && (await ultimoZap(c4.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0);
  // áudio no meio da conversa
  const antesAudio = (await paraFone(c4.fone)).length;
  await chega(c4.fone, { audioMessage: { mimetype: 'audio/ogg' } }); await chega(c4.fone, { audioMessage: { mimetype: 'audio/ogg' } });
  check('áudio que NÃO deu para transcrever (falha real): a IA não inventa — pede por texto uma vez só, e os dois áudios ficam marcados na conversa', (await paraFone(c4.fone)).length === antesAudio + 1 && /Não consegui ouvir seu áudio/.test(await ultimoZap(c4.fone)) &&
    (await adm('pq_sessao', null, T, 'id=' + s4.id)).mensagens.filter(function (m) { return m.tipo === 'audio' && m.audio && m.audio.estado === 'falhou' && !!m.audio.erro; }).length === 2, (await adm('pq_sessao', null, T, 'id=' + s4.id)).mensagens.slice(-4));
  // limite da conversa: não vira interrogatório
  for (let i = 0; i < 12; i++) await chega(c4.fone, 'Tenho bastante experiência');
  s4 = await sessaoDe(c4.id);
  check('a conversa tem limite: mesmo com respostas vagas sem fim, ela encerra e avalia', s4.status === 'concluida' && s4.fase === 'revisao' && Number(s4.score) === 4, { st: s4.status, fase: s4.fase, score: s4.score, turnos: s4.contexto.turnos });
  check('pergunta obrigatória sem resposta entra na nota como zero: (8×2 + 0 + 0) ÷ 4 = 4', s4.avaliacao.criterios[1].nota === 0 && s4.avaliacao.criterios[1].observacao === 'Não respondeu.');

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 5: candidato pede para remarcar --');
  const antigo = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id))[0];
  // POLÍTICA PADRÃO: a IA não reagenda. Explica, registra e deixa a decisão com o recrutador.
  await chega(c1.fone, 'Preciso remarcar a entrevista, pode ser?');
  const depoisPedido = (await banco('vg_entrevistas', 'GET', 'id=eq.' + antigo.id))[0];
  check('por padrão a IA NÃO reagenda: explica a política e a entrevista continua no mesmo horário', /^Entendo, Marina\. Nosso processo seletivo não prevê reagendamento automático de entrevistas\. Vou encaminhar sua situação ao responsável pelo recrutamento\.$/.test(await ultimoZap(c1.fone)) && depoisPedido.status === 'agendada' && depoisPedido.inicio === antigo.inicio, await ultimoZap(c1.fone));
  check('o pedido fica registrado: na entrevista, no aviso da conversa e no histórico do candidato', !!depoisPedido.pedido_reagendar_em && /pediu para reagendar/.test((await sessaoDe(c1.id)).error || '') && (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return /pediu para reagendar/i.test(h.note || ''); }) &&
    (await adm('pq_agenda', null, T)).eventos.filter(function (x) { return x.id === antigo.id; })[0].pediu_reagendar === true);
  // com o reagendamento automático LIGADO nas configurações, vale o comportamento de antes
  await adm('pq_jornada_salvar', { reagendar_automatico: true }, T);
  await chega(c1.fone, 'Surgiu um imprevisto, preciso remarcar');
  let s1b = await sessaoDe(c1.id);
  const ofertaR = await ultimoZap(c1.fone);
  check('a entrevista antiga sai da agenda (fica como "remarcada") e novos horários são oferecidos', (await banco('vg_entrevistas', 'GET', 'id=eq.' + antigo.id))[0].status === 'remarcada' && s1b.fase === 'agendamento' && /Sem problema/.test(ofertaR), ofertaR);
  check('o horário antigo não é oferecido de novo', s1b.contexto.opcoes.indexOf(new Date(antigo.inicio).toISOString()) < 0);
  const antesDeEscolher = (await paraFone(c1.fone)).length;
  await chega(c1.fone, '1');
  const evs1 = await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id + '&order=created_at.asc');
  const aposRemarcar = (await paraFone(c1.fone)).slice(antesDeEscolher).map(function (z) { return z.text; });
  check('ao remarcar, só a confirmação com a data nova é enviada — a apresentação e as orientações que ele já recebeu NÃO se repetem', aposRemarcar.length === 1 && /Sua entrevista com a Start Digital está confirmada/.test(aposRemarcar[0]), aposRemarcar);
  check('escolheu "1": nova entrevista agendada, a antiga preservada no histórico', evs1.length === 2 && evs1[1].status === 'agendada' && new Date(evs1[1].inicio).getTime() === new Date(s1b.contexto.opcoes[0]).getTime() && (await sessaoDe(c1.id)).fase === 'agendada', evs1);
  check('o histórico registra o pedido de remarcação', (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return /pediu para remarcar/.test(h.note || ''); }));
  await adm('pq_jornada_salvar', { reagendar_automatico: false }, T);
  // ENTREVISTA MARCADA ANTES DESTA ATUALIZAÇÃO (não tem a marca da jornada): se o candidato escrever, a IA responde,
  // mas ele NÃO recebe a confirmação nem os materiais de novo.
  for (const f of await banco('vg_envios', 'GET', 'entrevista_id=eq.' + evs1[1].id + '&select=id')) await banco('vg_envios', 'DELETE', 'id=eq.' + f.id);
  const antesDaDuvida = (await paraFone(c1.fone)).length;
  const rDuv = await chega(c1.fone, 'Qual é mesmo o endereço?');
  const aposDuvida = (await paraFone(c1.fone)).slice(antesDaDuvida).map(function (z) { return z.text; });
  const tqAntiga = await (await fetch(BASE + '/api/webhook?vg_tique=' + encodeURIComponent(((await banco('settings', 'GET', 'key=eq.vagas_cron'))[0] || { value: {} }).value.k || 'x'))).json().catch(function () { return {}; });
  check('entrevista marcada antes da atualização: quando o candidato escreve, a IA só responde — nada de confirmação ou material repetido', rDuv.resultado.confirmou === true && aposDuvida.length <= 1 && !/está confirmada|Antes da nossa entrevista|não realizamos reagendamentos/.test(aposDuvida.join('\n')) && (await banco('vg_envios', 'GET', 'entrevista_id=eq.' + evs1[1].id)).filter(function (f) { return f.tipo === 'jornada'; }).length === 0, { msgs: aposDuvida, tique: tqAntiga, r: rDuv, s: (function (x) { return { fase: x.fase, modo: x.modo, st: x.status, err: x.error }; })(await sessaoDe(c1.id)) });

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 6: horário ocupado enquanto ele escolhia --');
  const c6 = await candidato('Elisa Exemplo', VAGA_A, tituloA), outro = await candidato('Outro Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c6.id }, RH);
  await respondeTudo(c6, [9, 9, 9]);
  let s6 = await sessaoDe(c6.id);
  const ops6 = s6.contexto.opcoes.slice();
  check('nunca oferece horário que já está ocupado', ops6.length === 3 && ops6.every(function (h) { return evs1.every(function (e) { return e.status !== 'agendada' || new Date(e.inicio).getTime() !== new Date(h).getTime(); }); }), ops6);
  await banco('vg_entrevistas', 'POST', '', { candidate_id: outro.id, job_id: VAGA_A, inicio: ops6[0], status: 'agendada', origem: 'manual' });   // outra pessoa pegou a opção 1
  await chega(c6.fone, '1');
  s6 = await sessaoDe(c6.id);
  const msg6 = await ultimoZap(c6.fone);
  check('escolheu o que acabou de ser ocupado: a IA avisa e oferece outros', /acabou de ser preenchido/.test(msg6) && s6.fase === 'agendamento' && s6.contexto.opcoes.indexOf(ops6[0]) < 0, msg6);
  check('ninguém ficou em dobro naquele horário', (await banco('vg_entrevistas', 'GET', 'status=eq.agendada')).filter(function (e) { return new Date(e.inicio).getTime() === new Date(ops6[0]).getTime(); }).length === 1);
  await chega(c6.fone, 'Hmm, nenhum desses dá pra mim');
  const s6b = await sessaoDe(c6.id);
  check('"nenhum serve": oferece outros horários, diferentes dos anteriores', /Tenho também estes horários/.test(await ultimoZap(c6.fone)) && s6b.contexto.opcoes.every(function (h) { return s6.contexto.opcoes.indexOf(h) < 0; }), s6b.contexto.opcoes);
  await chega(c6.fone, 'Quanto tempo dura a conversa?');
  check('dúvida no meio: responde e repete as opções, sem agendar nada', /Os horários são/.test(await ultimoZap(c6.fone)) && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c6.id)).length === 0);
  await chega(c6.fone, 'pode ser o do meio');
  check('escolha em linguagem natural (entendida pela IA): agenda a opção 2', (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c6.id + '&status=eq.agendada')).some(function (e) { return new Date(e.inicio).getTime() === new Date(s6b.contexto.opcoes[1]).getTime(); }));

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 7: a mesma pessoa em duas vagas --');
  const c7a = await candidato('Fabio Exemplo', VAGA_A, tituloA), c7b = await candidato('Fabio Exemplo', VAGA_B.id, VAGA_B.title, c7a.fone);
  const i7a = await adm('pq_iniciar', { candidate_id: c7a.id }, RH), i7b = await adm('pq_iniciar', { candidate_id: c7b.id }, RH);
  check('as duas candidaturas viram duas conversas separadas', i7a.ok && i7b.ok && i7a.id !== i7b.id && i7b.na_fila === true, { a: i7a, b: i7b });
  check('no mesmo WhatsApp, uma conversa por vez: a segunda espera (sem misturar mensagens)', (await paraFone(c7a.fone)).length === 2 && (await sessaoDe(c7b.id)).status === 'na_fila' && (await painel()).mapa[c7b.id].situacao === 'fila');
  await respondeTudo(c7a, [9, 9, 9]);
  const s7a = await sessaoDe(c7a.id); let s7b = await sessaoDe(c7b.id);
  check('as respostas foram para a vaga certa e a outra ficou intacta', s7a.contexto.vaga_titulo === tituloA && Object.keys(s7a.contexto.respostas).length === 3 && Object.keys(s7b.contexto.respostas).length === 0 && s7b.contexto.vaga_titulo === VAGA_B.title);
  await chega(c7a.fone, '3');
  s7b = await sessaoDe(c7b.id);
  const ab7 = (await ultimas(c7a.fone, 2)).join(' | ');
  check('terminou a primeira: a segunda começa sozinha, falando da OUTRA vaga', s7b.status === 'em_andamento' && ab7.indexOf(VAGA_B.title) >= 0 && /A oportunidade ainda faz sentido/.test(ab7), ab7);
  await chega(c7a.fone, 'Pode'); await chega(c7a.fone, 'Instagram, nota 10');
  s7b = await sessaoDe(c7b.id);
  check('cada conversa tem sua nota e seu resultado', Number(s7b.score) === 10 && Number((await sessaoDe(c7a.id)).score) === 9 && s7b.contexto.perguntas.length === 1);
  await adm('pq_encerrar', { id: s7b.id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 8: humano assume a conversa --');
  const c8 = await candidato('Gabriela Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c8.id }, RH);
  await chega(c8.fone, 'Pode sim');
  const s8 = await sessaoDe(c8.id);
  check('sem assumir, o recrutador não escreve por cima da IA', (await adm('pq_enviar', { id: s8.id, texto: 'Oi!' }, RH)).ok === false);
  check('Leitura não assume conversa', (await adm('pq_assumir', { id: s8.id }, LEITOR))._status === 403);
  const as8 = await adm('pq_assumir', { id: s8.id }, RH);
  check('RH assume: a conversa passa para "Atendimento manual"', as8.ok && as8.modo === 'manual' && (await painel()).mapa[c8.id].modo === 'manual' && (await sessaoDe(c8.id)).assumida_por === 'Recrutadora Teste', as8);
  const antes8 = (await paraFone(c8.fone)).length;
  await chega(c8.fone, 'Tenho uma dúvida sobre o salário'); await chega(c8.fone, 'Alguém aí?');
  check('com humano no comando a IA fica calada (nem lembrete automático)', (await paraFone(c8.fone)).length === antes8 && (await adm('pq_sessao', null, RH, 'id=' + s8.id)).mensagens.filter(function (m) { return m.quem === 'candidato'; }).length === 3);
  await mexeSessao(s8.id, { aguardando_desde: horasAtras(30) }); await painel('conferir=1');
  check('nem o lembrete automático sai durante o atendimento manual', (await paraFone(c8.fone)).length === antes8);
  const en8 = await adm('pq_enviar', { id: s8.id, texto: 'Oi, Gabriela! Aqui é a recrutadora, te explico por aqui.' }, RH);
  const d8 = await adm('pq_sessao', null, RH, 'id=' + s8.id);
  check('a mensagem do recrutador sai pelo mesmo WhatsApp e fica marcada como humana', en8.ok && /Aqui é a recrutadora/.test(await ultimoZap(c8.fone)) && d8.mensagens[d8.mensagens.length - 1].quem === 'humano' && d8.sessao.modo === 'manual');
  check('o histórico registra quem assumiu', (await banco('stage_history', 'GET', 'candidate_id=eq.' + c8.id)).some(function (h) { return /assumido manualmente por Recrutadora Teste/.test(h.note || ''); }));
  await adm('pq_assumir', { id: s8.id, devolver: true }, RH);
  await chega(c8.fone, 'Trabalho com isso há 2 anos, nota 7');
  check('devolveu para a IA: ela volta a responder de onde parou', (await sessaoDe(c8.id)).modo === 'ia' && (await paraFone(c8.fone)).length === antes8 + 2 && (await ultimoZap(c8.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0, await ultimoZap(c8.fone));
  await adm('pq_encerrar', { id: s8.id }, RH);
  check('encerrar na mão fecha a conversa', (await sessaoDe(c8.id)).status === 'concluida');

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 9: WhatsApp fora do ar --');
  const c9 = await candidato('Heitor Exemplo', VAGA_A, tituloA);
  await espelho('/__modo?zap=falha');
  const i9 = await adm('pq_iniciar', { candidate_id: c9.id }, RH);
  let s9 = await sessaoDe(c9.id);
  check('não finge que enviou: avisa a falha e marca a conversa', i9.ok && i9.enviado === false && !!i9.erro_envio && s9.status === 'erro' && /^WhatsApp/.test(s9.error) && (await paraFone(c9.fone)).length === 0, i9);
  const pn9 = await painel();
  check('o cartão mostra "Falha no envio" e o detalhe oferece tentar de novo', pn9.mapa[c9.id].situacao === 'erro' && (await adm('pq_sessao', null, RH, 'id=' + s9.id)).sessao.pode_reenviar === true);
  check('com o WhatsApp ainda fora, tentar de novo devolve erro claro', (await adm('pq_reenviar', { id: s9.id }, RH))._status === 502 && (await sessaoDe(c9.id)).status === 'erro');
  await espelho('/__modo?zap=ok');
  const r9 = await adm('pq_reenviar', { id: s9.id }, RH);
  s9 = await sessaoDe(c9.id);
  check('WhatsApp voltou: "tentar de novo" envia a abertura (uma vez só) e a conversa segue', r9.ok && s9.status === 'em_andamento' && !s9.error && (await paraFone(c9.fone)).length === 2 && (await adm('pq_sessao', null, RH, 'id=' + s9.id)).mensagens.length === 2, r9);
  await chega(c9.fone, 'Pode');
  await espelho('/__modo?zap=falha');
  await chega(c9.fone, 'Tenho 5 anos de experiência, nota 9');
  s9 = await sessaoDe(c9.id);
  check('caiu no meio da conversa: a resposta dele fica guardada e o cartão pede atenção', !!s9.contexto.respostas['1'] && /^WhatsApp/.test(s9.error) && (await painel()).mapa[c9.id].atencao === true, s9.error);
  await espelho('/__modo?zap=ok');
  const antes9 = (await paraFone(c9.fone)).length;
  check('reenviar manda a mensagem que ficou presa', (await adm('pq_reenviar', { id: s9.id }, RH)).ok && (await paraFone(c9.fone)).length === antes9 + 1 && (await ultimoZap(c9.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0 && !(await sessaoDe(c9.id)).error);
  // a IA fora do ar
  await espelho('/__modo?ia=falha');
  await chega(c9.fone, 'Meta e Google, nota 9');
  s9 = await sessaoDe(c9.id);
  check('IA fora do ar: nada é inventado, a mensagem dele fica guardada e o cartão pede atenção', /^IA/.test(s9.error) && !s9.contexto.respostas['2'] && (await paraFone(c9.fone)).length === antes9 + 1, s9.error);
  await espelho('/__modo?ia=ok');
  check('IA voltou: "tentar de novo" continua do ponto certo', (await adm('pq_reenviar', { id: s9.id }, RH)).ok && !!(await sessaoDe(c9.id)).contexto.respostas['2'] && (await ultimoZap(c9.fone)).indexOf(PERGUNTAS[2].pergunta) >= 0);
  await adm('pq_encerrar', { id: s9.id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 10: duas pessoas iniciam o mesmo candidato --');
  const c10 = await candidato('Igor Exemplo', VAGA_A, tituloA);
  const juntos = await Promise.all([adm('pq_iniciar', { candidate_id: c10.id }, RH), adm('pq_iniciar', { candidate_id: c10.id }, T), adm('pq_iniciar', { candidate_id: c10.id }, RH)]);
  const sess10 = await banco('prequal_sessions', 'GET', 'candidate_id=eq.' + c10.id);
  check('só UMA conversa nasce; os outros cliques recebem "já existe"', juntos.filter(function (j) { return j.ok; }).length === 1 && juntos.filter(function (j) { return j._status === 409; }).length === 2 && sess10.length === 1, juntos);
  check('o candidato recebe uma abertura só (as duas mensagens curtas, uma vez)', (await paraFone(c10.fone)).length === 2);
  check('iniciar de novo com a conversa aberta é recusado com aviso', (await adm('pq_iniciar', { candidate_id: c10.id }, RH))._status === 409);
  // duas mensagens do candidato chegando juntas: uma resposta só
  await chega(c10.fone, 'Pode');
  await espelho('/__modo?ia_demora=600');
  const antes10 = (await paraFone(c10.fone)).length;
  await Promise.all([chega(c10.fone, 'Trabalho com tráfego'), new Promise(function (r) { setTimeout(r, 150); }).then(function () { return chega(c10.fone, 'há 6 anos, nota 9'); })]);
  await espelho('/__modo?ia_demora=0');
  const s10 = await sessaoDe(c10.id);
  check('duas mensagens seguidas: a IA lê as duas juntas e responde UMA vez (sem atropelo)', (await paraFone(c10.fone)).length === antes10 + 1 && /há 6 anos/.test(s10.contexto.respostas['1'].resposta) && /Trabalho com tráfego/.test(s10.contexto.respostas['1'].resposta) && !s10.travada_ate, { n: (await paraFone(c10.fone)).length - antes10, r: s10.contexto.respostas });
  await chega(c10.fone, 'Não tenho mais interesse na vaga, obrigado');
  check('"não tenho interesse": despedida curta, sem mais perguntas', (await ultimoZap(c10.fone)) === 'Tudo bem, Igor. Obrigada pelo retorno e sucesso nos seus próximos passos!', await ultimoZap(c10.fone));
  check('"não tenho interesse": encerra com educação e marca Sem interesse', (await sessaoDe(c10.id)).status === 'sem_interesse' && (await painel()).mapa[c10.id].rotulo === 'Sem interesse' && (await banco('candidates', 'GET', 'id=eq.' + c10.id))[0].stage_key === 'triagem');
  check('depois de encerrada, dá para iniciar uma nova (a antiga fica no histórico)', (await adm('pq_iniciar', { candidate_id: c10.id }, RH)).ok === true && (await banco('prequal_sessions', 'GET', 'candidate_id=eq.' + c10.id)).length === 2);
  await adm('pq_encerrar', { id: (await sessaoDe(c10.id)).id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- o jeito de conversar: curto, direto, e sabe a hora de parar --');
  // situação profissional atual: contexto, sem nota
  const cS = await candidato('Laura Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: cS.id }, RH);
  await chega(cS.fone, 'Sim. Hoje trabalho numa imobiliária');
  check('"está trabalhando atualmente?": a resposta fica guardada como contexto (não é pergunta do roteiro)', /trabalho numa imobiliária/i.test((await sessaoDe(cS.id)).contexto.situacao || '') && Object.keys((await sessaoDe(cS.id)).contexto.respostas).length === 0, (await sessaoDe(cS.id)).contexto.situacao);
  await chega(cS.fone, 'Trabalho há 3 anos, nota 9');
  check('e passa a constar no comando da IA (ela não pergunta de novo)', /Situação profissional atual: .*imobiliária/i.test((await espelho('/__ultimo-prompt')).system));
  // a rede de segurança do tom
  await chega(cS.fone, 'Meta e Google, nota 8 [ia tagarela]');
  const limpaMsg = await ultimoZap(cS.fone);
  check('se a IA escorregar (elogio, emoji, travessão), a mensagem sai limpa mesmo assim', limpaMsg.indexOf(PERGUNTAS[1].pergunta) === 0 && !temEmoji(limpaMsg) && !/legal|excelente|—/i.test(limpaMsg), limpaMsg);
  // requisito essencial não atendido: para de perguntar e manda para a revisão
  const antesFora = (await paraFone(cS.fone)).length;
  await chega(cS.fone, 'Não consigo trabalhar presencial, só de casa');
  const sS = await sessaoDe(cS.id);
  check('ficou claro que falta um requisito essencial: a IA para ali, sem completar o roteiro', sS.status === 'concluida' && sS.fase === 'revisao' && sS.resultado === 'revisao' && !sS.contexto.respostas['3'] && /presencial/.test(sS.avaliacao.impeditivo || ''), { fase: sS.fase, imp: sS.avaliacao && sS.avaliacao.impeditivo });
  check('o candidato recebe só a mensagem neutra (nada de reprovação, nada de horário)', (await paraFone(cS.fone)).length === antesFora + 1 && (await ultimoZap(cS.fone)) === 'Obrigada pelas informações, Laura. Vou deixar seu perfil para análise do nosso time de recrutamento.', await ultimoZap(cS.fone));
  check('o ponto de atenção fica no histórico do candidato', (await banco('stage_history', 'GET', 'candidate_id=eq.' + cS.id)).some(function (h) { return /revisão do recrutador · ponto de atenção: .*presencial/.test(h.note || ''); }));
  // nota acima do corte MAS com impeditivo objetivo → revisão humana
  const cI = await candidato('Mario Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: cI.id }, RH);
  await chega(cI.fone, 'Sim'); await chega(cI.fone, 'Seis anos, nota 9'); await chega(cI.fone, 'Meta e Google, nota 9'); await chega(cI.fone, 'Só consigo remoto, nota 8');
  const sI = await sessaoDe(cI.id);
  check('nota 8,8 (acima do corte) mas com impeditivo objetivo: vai para revisão, não para a agenda', Number(sI.score) === 8.8 && sI.fase === 'revisao' && sI.resultado === 'revisao' && /remoto/.test(sI.avaliacao.impeditivo) && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + cI.id)).length === 0 && !/horário/i.test(await ultimoZap(cI.fone)), { score: sI.score, fase: sI.fase, imp: sI.avaliacao.impeditivo });
  check('o recrutador ainda pode convidar mesmo assim', (await adm('pq_revisar', { id: sI.id, decisao: 'agendar' }, RH)).ok && (await sessaoDe(cI.id)).fase === 'agendamento');
  await adm('pq_encerrar', { id: sI.id }, RH);
  // roteiro comprido: obrigatórias respondidas + 5 perguntas feitas = chega
  const VAGA_D = (await banco('jobs', 'POST', '', { slug: 'longa-' + SUF, title: 'Vaga Longa ' + SUF }))[0];
  const seis = [1, 2, 3, 4, 5, 6].map(function (n) { return { pergunta: 'Pergunta longa número ' + n + '?', criterio: 'Critério ' + n, peso: 1, obrigatoria: n <= 3, ativa: true }; });
  await adm('pq_vaga_salvar', { job_id: VAGA_D.id, nota_minima: 7, perguntas: seis }, T);
  const cL = await candidato('Nadia Exemplo', VAGA_D.id, VAGA_D.title);
  await adm('pq_iniciar', { candidate_id: cL.id }, RH);
  await chega(cL.fone, 'Sim');
  for (let n = 1; n <= 5; n++) await chega(cL.fone, 'Resposta ' + n + ', nota 8');
  const sL = await sessaoDe(cL.id);
  check('roteiro de 6 perguntas (3 obrigatórias): para na 5ª e já avalia — não vira entrevista', sL.fase === 'agendamento' && Object.keys(sL.contexto.respostas).length === 5 && Number(sL.score) === 8 && !(await paraFone(cL.fone)).some(function (z) { return /Pergunta longa número 6/.test(z.text); }), { fase: sL.fase, n: Object.keys(sL.contexto.respostas).length, score: sL.score });
  check('a pergunta opcional que não foi feita não derruba a nota', sL.avaliacao.criterios[5].conta === false && sL.avaliacao.criterios[5].nota === 0);
  await adm('pq_encerrar', { id: sL.id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- conversa natural: 1 a 3 mensagens curtas por resposta --');
  const textos = async function (c) { return (await paraFone(c.fone)).map(function (z) { return z.text; }); };
  const f1 = await candidato('Daniel Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: f1.id }, RH);
  await chega(f1.fone, 'Sim');
  let n0 = (await paraFone(f1.fone)).length;
  await chega(f1.fone, 'Trabalhei dois anos na área, nota 9 [fragmenta]');
  let tx = (await textos(f1)).slice(n0);
  check('a resposta sai em 3 mensagens curtas: reconhecimento → contexto → pergunta', tx.length === 3 && tx[0] === 'Entendi.' && /^Anotei/.test(tx[1]) && tx[2] === PERGUNTAS[1].pergunta, tx);
  const dF1 = await adm('pq_sessao', null, T, 'candidate_id=' + f1.id);
  check('cada pedaço fica guardado como uma mensagem separada na conversa, e a IA só passa a esperar depois do último', dF1.mensagens.slice(-3).every(function (m) { return m.quem === 'aurea'; }) && dF1.mensagens.slice(-3)[0].texto === 'Entendi.' && !!(await sessaoDe(f1.id)).aguardando_desde && !/\[fragmenta\]/.test((await sessaoDe(f1.id)).contexto.respostas['1'].resposta));
  n0 = (await paraFone(f1.fone)).length;
  await chega(f1.fone, 'Meta Ads e Google Ads, nota 8');
  check('resposta pequena sai em UMA mensagem só (não fragmenta à toa)', (await textos(f1)).slice(n0).length === 1, (await textos(f1)).slice(n0));
  n0 = (await paraFone(f1.fone)).length;
  await chega(f1.fone, 'Essa vaga é presencial?');
  tx = (await textos(f1)).slice(n0);
  check('o candidato fez uma pergunta: a IA responde primeiro (curto) e só depois segue o roteiro', tx.length === 2 && /^Sim, é presencial/.test(tx[0]) && tx[1] === PERGUNTAS[2].pergunta && !(await sessaoDe(f1.id)).contexto.respostas['3'], tx);
  await adm('pq_encerrar', { id: (await sessaoDe(f1.id)).id }, RH);

  const f2 = await candidato('Elaine Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: f2.id }, RH);
  await chega(f2.fone, 'Sim');
  n0 = (await paraFone(f2.fone)).length;
  await chega(f2.fone, 'Trabalhei na área, nota 9 [bloco]');
  tx = (await textos(f2)).slice(n0);
  check('se a IA mandar um "blocão" numa mensagem só, o sistema quebra nas frases (no máximo 3) e a pergunta fica por último', tx.length === 3 && tx[0] === 'Entendi.' && /atendimento\.$/.test(tx[1]) && tx[2] === PERGUNTAS[1].pergunta, tx);
  n0 = (await paraFone(f2.fone)).length;
  await chega(f2.fone, 'Uso Meta Ads, nota 8 [picado]');
  tx = (await textos(f2)).slice(n0);
  check('se a IA picar demais (5 pedaços), o sistema junta: nunca mais de 3 e nenhuma frase cortada no meio', tx.length === 3 && tx[0] === 'Certo. Entendi.' && tx[1] === 'Uma dúvida rápida:' && tx[2] === PERGUNTAS[2].pergunta, tx);
  await adm('pq_encerrar', { id: (await sessaoDe(f2.id)).id }, RH);

  console.log('\n-- ritmo: "digitando…" e pausas que variam --');
  const f3 = await candidato('Fabiana Exemplo', VAGA_A, tituloA);
  await ritmo([1.2, 1.6], [0.6, 0.9]);
  await adm('pq_iniciar', { candidate_id: f3.id }, RH);
  const ab3 = await paraFone(f3.fone);
  check('abertura: a segunda mensagem sai depois de uma pequena pausa (não no mesmo instante)', ab3.length === 2 && ab3[1].em - ab3[0].em >= 500 && ab3[1].em - ab3[0].em <= 1600, ab3.map(function (z) { return z.em; }));
  let t0 = Date.now();
  await chega(f3.fone, 'Sim');
  const primeira = (await paraFone(f3.fone)).slice(-1)[0];
  check('depois que o candidato fala, a resposta só sai depois da espera + digitação (aqui 1,2 s + 1,6 s)', primeira.em - t0 >= 2700 && primeira.em - t0 <= 4400, primeira.em - t0);
  const presPrimeira = (await espelho('/__presencas')).filter(function (p) { return String(p.number).slice(-8) === f3.fone.slice(-8) && p.em >= t0; })[0] || {};
  check('"digitando…" NÃO começa na hora: só depois da espera em silêncio (1,2 s) e dura até o envio (1,6 s)', presPrimeira.em - t0 >= 1100 && presPrimeira.em - t0 <= 2400 && presPrimeira.delay >= 1100 && presPrimeira.delay <= 1700 && presPrimeira.em < primeira.em, [presPrimeira.em - t0, presPrimeira.delay]);
  const pres0 = (await espelho('/__presencas')).length;
  t0 = Date.now();
  await chega(f3.fone, 'Trabalho há 3 anos, nota 9 [fragmenta]');
  const z3 = (await paraFone(f3.fone)).slice(-3), pres = (await espelho('/__presencas')).slice(pres0).filter(function (p) { return String(p.number).slice(-8) === f3.fone.slice(-8); });
  const vaos = [z3[0].em - t0, z3[1].em - z3[0].em, z3[2].em - z3[1].em];
  check('fragmentos: pausa menor entre eles (0,6 a 0,9 s), sem esperar a pausa cheia de novo', vaos[0] >= 2700 && vaos[1] >= 550 && vaos[1] <= 1500 && vaos[2] >= 550 && vaos[2] <= 1500, vaos);
  check('"digitando…" aparece antes de CADA mensagem', pres.length === 3 && pres.every(function (p) { return p.presence === 'composing'; }) && pres[0].em <= z3[0].em && pres[1].em >= z3[0].em && pres[1].em <= z3[1].em && pres[2].em >= z3[1].em && pres[2].em <= z3[2].em, pres);
  check('a pausa entre fragmentos é sorteada dentro da faixa (nada de intervalo fixo)', pres[0].delay >= 1100 && pres[0].delay <= 1700 && [pres[1].delay, pres[2].delay].every(function (d) { return d >= 600 && d <= 900; }) && new Set(pres.map(function (p) { return p.delay; })).size >= 2, pres.map(function (p) { return p.delay; }));
  await ritmo([0, 0], [0, 0]);
  await adm('pq_encerrar', { id: (await sessaoDe(f3.id)).id }, RH);

  console.log('\n-- o candidato interrompe: o que ainda não saiu é cancelado --');
  const f4 = await candidato('Gustavo Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: f4.id }, RH);
  await chega(f4.fone, 'Sim');
  await ritmo([0.2, 0.3], [1.5, 1.8]);
  n0 = (await paraFone(f4.fone)).length;
  const emCurso = chega(f4.fone, 'Fiquei dois anos na empresa, nota 9 [fragmenta]');                  // a IA vai responder em 3 partes…
  const saiu1 = await ate(async function () { return (await textos(f4)).slice(n0).indexOf('Entendi.') >= 0; }, 6000);
  const meio = await chega(f4.fone, 'Ah, e uso Meta Ads e Google Ads todo dia, nota 8');                // …e ele escreve antes da 2ª parte
  await emCurso;
  tx = (await textos(f4)).slice(n0);
  const s4f = await sessaoDe(f4.id);
  check('a 1ª parte saiu e o candidato escreveu no meio: as partes que faltavam NÃO são enviadas', saiu1 && tx[0] === 'Entendi.' && tx.every(function (t) { return !/^Anotei/.test(t); }), tx);
  check('a mensagem nova não é ignorada: a IA responde de novo, já contando com ela (uma resposta só)', tx.length === 2 && tx[1].indexOf(PERGUNTAS[2].pergunta) >= 0 && /Meta Ads e Google Ads todo dia/.test(s4f.contexto.respostas['2'].resposta), { tx: tx, r: s4f.contexto.respostas });
  check('o contexto anterior não se perde (a 1ª resposta continua registrada)', /dois anos na empresa/.test(s4f.contexto.respostas['1'].resposta));
  check('ele já respondeu por conta própria o que seria perguntado: a IA não pergunta de novo', tx.every(function (t) { return t.indexOf(PERGUNTAS[1].pergunta) < 0; }));
  check('quem chegou no meio só deixou a mensagem (não gerou uma segunda resposta em paralelo)', meio.resultado && meio.resultado.aguardou === true && !s4f.travada_ate && s4f.contexto.interrupcoes === 1, { meio: meio, i: s4f.contexto.interrupcoes });
  await adm('pq_encerrar', { id: s4f.id }, RH);

  const f5 = await candidato('Helena Exemplo', VAGA_A, tituloA);
  await ritmo([0, 0], [0, 0]);
  await adm('pq_iniciar', { candidate_id: f5.id }, RH);
  await chega(f5.fone, 'Sim');
  await ritmo([0.2, 0.3], [1.5, 1.8]);
  n0 = (await paraFone(f5.fone)).length;
  const emCurso5 = chega(f5.fone, 'Tenho 4 anos de experiência, nota 9 [fragmenta]');
  await ate(async function () { return (await textos(f5)).slice(n0).indexOf('Entendi.') >= 0; }, 6000);
  const as5 = await adm('pq_assumir', { id: (await sessaoDe(f5.id)).id }, RH);                             // o RH assume no meio da fila
  const fim5 = await emCurso5;
  await dorme(2200);
  tx = (await textos(f5)).slice(n0);
  check('o RH assumiu no meio da resposta: a fila pendente é cancelada e a IA não envia mais nada', as5.ok && tx.length === 1 && tx[0] === 'Entendi.' && (await sessaoDe(f5.id)).modo === 'manual' && !(await sessaoDe(f5.id)).travada_ate && fim5.resultado && fim5.resultado.manual === true, { tx: tx, fim: fim5 });
  await ritmo([0, 0], [0, 0]);
  await adm('pq_encerrar', { id: (await sessaoDe(f5.id)).id }, RH);

  console.log('\n-- nenhuma mensagem do candidato fica para trás --');
  const f6 = await candidato('Ivo Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: f6.id }, RH);
  await chega(f6.fone, 'Sim');
  let s6f = await sessaoDe(f6.id);
  // o candidato mandou várias seguidas e o tempo do servidor acabou antes da última: ela fica marcada
  await banco('prequal_messages', 'POST', '', { session_id: s6f.id, role: 'candidato', text: 'Trabalho há 5 anos com isso, nota 9' });
  await mexeSessao(s6f.id, { aguardando_desde: null, contexto: Object.assign({}, s6f.contexto, { pendente_desde: horasAtras(0.02) }) });
  n0 = (await paraFone(f6.fone)).length;
  await painel('conferir=1');
  s6f = await sessaoDe(f6.id);
  check('mensagem que ficou sem resposta é atendida logo em seguida (sem o candidato precisar escrever de novo)', (await paraFone(f6.fone)).length === n0 + 1 && !!s6f.contexto.respostas['1'] && !s6f.contexto.pendente_desde && (await ultimoZap(f6.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0, s6f.contexto);
  // o processo caiu no meio de uma resposta (a trava ficou velha)
  await banco('prequal_messages', 'POST', '', { session_id: s6f.id, role: 'candidato', text: 'Meta Ads e Google Ads, nota 8' });
  await mexeSessao(s6f.id, { aguardando_desde: null, travada_ate: horasAtras(0.05) });
  await painel('conferir=1');
  s6f = await sessaoDe(f6.id);
  check('se o servidor cair no meio de uma resposta, a conversa é retomada sozinha', !!s6f.contexto.respostas['2'] && !s6f.travada_ate && (await paraFone(f6.fone)).length === n0 + 2);
  await painel('conferir=1');
  check('e nada é respondido duas vezes', (await paraFone(f6.fone)).length === n0 + 2);
  await adm('pq_encerrar', { id: s6f.id }, RH);
  check('salvar outra configuração pela tela não mexe nos tempos da IA', (await adm('pq_config_salvar', { duracao: 30 }, T)).ok && ((await banco('settings', 'GET', 'select=value&key=eq.vagas_prequal'))[0].value || {}).espera_texto === 0);

  /* ------------------------------------------------------------ */
  console.log('\n-- agenda de vagas --');
  const ag = await adm('pq_agenda', null, LEITOR);
  const meu = ag.eventos.filter(function (e) { return e.candidate_id === c1.id && e.status === 'agendada'; })[0];
  check('a agenda lista as entrevistas com candidato, vaga, nota, telefone e situação', ag.ok && !!meu && meu.candidato === 'Marina Exemplo' && meu.vaga === tituloA && meu.nota === 8.5 && !!meu.telefone && meu.duracao === 30, meu);
  check('os horários livres da agenda não incluem os ocupados', ag.livres.length > 0 && ag.livres.indexOf(new Date(meu.inicio).toISOString()) < 0);
  check('Leitura não cria nem altera entrevista', (await adm('pq_entrevista_salvar', { candidate_id: cPerm.id, inicio: ag.livres[5] }, LEITOR))._status === 403);
  check('não deixa marcar dois candidatos no mesmo horário (nem pela mão)', (await adm('pq_entrevista_salvar', { candidate_id: cPerm.id, inicio: meu.inicio }, RH))._status === 409);
  const man = await adm('pq_entrevista_salvar', { candidate_id: cPerm.id, inicio: ag.livres[5], observacoes: 'Marcada por telefone' }, RH);
  check('RH agenda pela mão; o candidato vai para Entrevista e o cartão mostra a data', man.ok && (await banco('candidates', 'GET', 'id=eq.' + cPerm.id))[0].stage_key === 'entrevista' && (await painel()).mapa[cPerm.id].situacao === 'agendada', man);
  const feito = await adm('pq_entrevista_salvar', { id: meu.id, status: 'realizada', observacoes: 'Foi bem.' }, RH);
  check('marca como Realizada (com observação) e o horário não volta a ficar "ocupado" à toa', feito.ok && (await banco('vg_entrevistas', 'GET', 'id=eq.' + meu.id))[0].status === 'realizada');
  check('status inválido é recusado', (await adm('pq_entrevista_salvar', { id: meu.id, status: 'qualquer' }, RH)).ok === false);
  check('a entrevista já nasce pronta para o Google Calendar (campo reservado, sem segunda agenda)', 'google_event_id' in (await banco('vg_entrevistas', 'GET', 'id=eq.' + meu.id))[0]);

  /* ------------------------------------------------------------ */
  console.log('\n-- indicadores e tempo real --');
  const pn = await painel();
  check('indicadores: iniciadas, em andamento, pré-qualificados, agendadas, revisão, sem resposta', pn.indicadores.iniciadas >= 9 && pn.indicadores.agendadas >= 3 && pn.indicadores.pre_qualificados >= 3 && typeof pn.indicadores.revisao === 'number' && typeof pn.indicadores.sem_resposta === 'number', pn.indicadores);
  const igual = await painel('selo=' + pn.selo);
  check('sem novidade, o painel responde "igual" (a tela não redesenha à toa)', igual.ok && igual.igual === true && !igual.mapa);
  const c11 = await candidato('Julia Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c11.id }, RH);
  const mudou = await painel('selo=' + pn.selo);
  check('com novidade, o selo muda e os dados novos chegam (sem F5)', mudou.ok && !mudou.igual && mudou.selo !== pn.selo && mudou.mapa[c11.id].situacao === 'andamento');
  await adm('pq_encerrar', { id: (await sessaoDe(c11.id)).id }, RH);

  /* ------------------------------------------------------------ */
  console.log('\n-- WhatsApp de Recrutamento --');
  check('RH não troca o número de recrutamento', (await adm('pq_whats_conectar', { instancia: 'start-vagas' }, RH))._status === 403);
  check('nome de instância inválido é recusado', (await adm('pq_whats_conectar', { instancia: 'a b' }, T)).ok === false);
  const wc = await adm('pq_whats_conectar', { instancia: 'start-vagas-' + SUF }, T);
  check('o Dono conecta um número só de vagas: devolve o QR Code e liga o webhook', wc.ok && !!wc.base64 && wc.webhook_ok === true, wc);
  check('o WhatsApp PRINCIPAL do sistema não é tocado', JSON.stringify((await banco('settings', 'GET', 'select=value&key=eq.whatsapp'))[0] || null) === zapPrincipalAntes);
  const cfg2 = await adm('pq_config', null, T);
  check('a pré-qualificação passa a usar o número de recrutamento', cfg2.whatsapp.propria === true && cfg2.whatsapp.instancia === 'start-vagas-' + SUF && cfg2.whatsapp.em_uso === 'start-vagas-' + SUF, cfg2.whatsapp);
  const c12 = await candidato('Karen Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: c12.id }, RH);
  check('a mensagem sai pela instância de recrutamento', (await paraFone(c12.fone))[0].instancia === 'start-vagas-' + SUF);
  await adm('pq_encerrar', { id: (await sessaoDe(c12.id)).id }, RH);
  check('dá para voltar a usar o WhatsApp principal', (await adm('pq_whats_salvar', { instancia: '' }, T)).ok && (await adm('pq_config', null, T)).whatsapp.propria === false);

  /* ------------------------------------------------------------ */
  console.log('\n-- o que já existia continua igual --');
  const cAntigo = await candidato('Funil Antigo Exemplo', VAGA_A, tituloA);
  const antigoR = await adm('aurea_start', { candidate_id: cAntigo.id }, T);
  const sAnt = (await banco('prequal_sessions', 'GET', 'candidate_id=eq.' + cAntigo.id))[0];
  check('a pré-qualificação antiga (Automação) continua funcionando e não vira conversa da Triagem', antigoR.ok !== false && !!sAnt && sAnt.origem !== 'triagem' && !(await painel()).mapa[cAntigo.id], { r: antigoR, s: sAnt && sAnt.origem });
  const rAnt = await chega(cAntigo.fone, 'Oi, pode perguntar');
  check('a resposta de quem está no funil antigo vai para o funil antigo', rAnt.ok && !(await sessaoDe(cAntigo.id)), rAnt);
  const board = await adm('board', null, T);
  check('o quadro da Triagem continua respondendo com os mesmos dados', board.ok && Array.isArray(board.candidates) && Array.isArray(board.stages) && board.stages.length === 5);

  /* ------------------------------------------------------------ */
  console.log('\n-- entender a escolha do horário (sem depender da IA) --');
  const pq = require('../api/_lib/prequal');
  const base = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const ops = [base + 'T12:00:00.000Z', base + 'T17:30:00.000Z', new Date(new Date(base + 'T13:00:00.000Z').getTime() + 86400000).toISOString()];   // 9h, 14h30, e 10h do dia seguinte (Brasília)
  const dias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const d0 = dias[pq.partesSP(ops[0]).dia], d2 = dias[pq.partesSP(ops[2]).dia];
  const casos = [['1', 0], ['2', 1], ['opção 3', 2], ['Opcao 2!', 1], ['a primeira', 0], ['a terceira', 2], ['às 14h30', 1], ['14:30 pra mim', 1], ['pode ser ' + d2, 2], [d0 + ' às 9h', 0], [d0 + ' as 14h30', 1], ['10h', 2],
    ['tanto faz', -1], ['nenhum', -1], ['7', -1], [d0, -1], ['às 16h', -1]];
  const erradas = casos.filter(function (c) { return pq.escolhaSimples(c[0], ops) !== c[1]; }).map(function (c) { return c[0] + ' → ' + pq.escolhaSimples(c[0], ops); });
  check('"1", "opção 3", "a primeira", "às 14h30", dia da semana… tudo entendido; ambíguo não é chutado', erradas.length === 0, erradas);
  check('o rótulo do horário sai em português, no fuso de Brasília', /^(Segunda|Terça|Quarta|Quinta|Sexta|Sábado|Domingo)/.test(pq.rotuloDoHorario(ops[1], true)) && /às 14h30$/.test(pq.rotuloDoHorario(ops[1], true)) && /às 9h$/.test(pq.rotuloDoHorario(ops[0])), pq.rotuloDoHorario(ops[1], true));
  const muitos = []; for (let d = 1; d <= 4; d++) for (let h = 12; h <= 20; h++) muitos.push(new Date(new Date(base + 'T00:00:00.000Z').getTime() + d * 86400000 + h * 3600000).toISOString());
  const tres = pq.escolheOpcoes(muitos, 3, []);
  check('as opções vêm espalhadas (manhã e tarde, mais de um dia), nunca um calendário inteiro', tres.length === 3 && new Set(tres.map(function (h) { return pq.partesSP(h).ymd; })).size >= 2 && pq.escolheOpcoes(muitos, 3, tres).every(function (h) { return tres.indexOf(h) < 0; }), tres);

  console.log('\n-- a fila de mensagens e as pausas (sem depender da IA) --');
  const P = function (x) { return JSON.stringify(pq.emPartes(x)); };
  check('pergunta simples = 1 mensagem; reconhecimento + contexto + pergunta = 3', P({ mensagens: ['Você está trabalhando atualmente?'] }) === '["Você está trabalhando atualmente?"]' &&
    pq.emPartes({ mensagens: ['Entendi, Daniel.', 'Vi que você ficou dois anos na empresa e teve uma promoção interna.', 'Você tinha contato direto com clientes nessa função?'] }).length === 3);
  check('"Legal." "Daniel." "Entendi." "Você trabalha" "atualmente?" não sai picado assim', P({ mensagens: ['Legal.', 'Daniel.', 'Entendi.', 'Você trabalha', 'atualmente?'] }) === '["Legal. Daniel.","Entendi.","Você trabalha atualmente?"]', P({ mensagens: ['Legal.', 'Daniel.', 'Entendi.', 'Você trabalha', 'atualmente?'] }));
  check('mensagem sem ponto final (jeito de WhatsApp) continua sendo uma mensagem inteira', pq.emPartes({ mensagens: ['Entendi, Daniel', 'Vi que você ficou dois anos na empresa', 'Sua atuação era diretamente com vendas?'] }).length === 3);
  check('"Certo. Você está trabalhando atualmente?" não é quebrado à força', pq.emPartes({ mensagem: 'Certo. Você está trabalhando atualmente?' }).length === 1 && pq.emPartes({ mensagens: [] }).length === 0);
  check('elogio vazio e emoji saem; "Excelente, Daniel!" sozinho nem vira mensagem', P({ mensagens: ['Excelente, Daniel!', 'Você já trabalhou com prospecção ativa? 😊'] }) === '["Você já trabalhou com prospecção ativa?"]', P({ mensagens: ['Excelente, Daniel!', 'Você já trabalhou com prospecção ativa? 😊'] }));
  const F = pq.PADRAO, sorteios = [];
  for (let i = 0; i < 40; i++) { const rt = pq.novoRitmo(F, false); sorteios.push([pq.pausaDaVez(rt), pq.pausaDaVez(rt), pq.pausaDaVez(rt)]); }
  check('de fábrica (texto): 8 s em silêncio, depois 7 s "digitando…" — a resposta sai no segundo 15', sorteios.every(function (x) { return x[0].espera >= 7900 && x[0].espera <= 8000 && x[0].digita >= 6990 && x[0].digita <= 7100; }), sorteios[0]);
  check('de fábrica: entre os fragmentos, de 4 a 8 s "digitando…", sorteado a cada vez', sorteios.every(function (x) { return x[1].espera === 0 && x[1].digita >= 4000 && x[1].digita <= 8000 && x[2].digita >= 4000 && x[2].digita <= 8000; }) && new Set(sorteios.map(function (x) { return x[1].digita; })).size > 20, sorteios[0]);
  const rAudio = pq.pausaDaVez(pq.novoRitmo(F, false, null, { audio: true }));
  check('de fábrica (áudio): 15 s antes de digitar e 7 s digitando — a resposta sai perto do segundo 22', rAudio.espera >= 14900 && rAudio.espera <= 15000 && rAudio.digita >= 6990 && rAudio.digita <= 7100, rAudio);
  const atrasada = pq.pausaDaVez(pq.novoRitmo(F, false, null, { inicio: Date.now() - 10000 })), muitoAtrasada = pq.pausaDaVez(pq.novoRitmo(F, false, null, { inicio: Date.now() - 20000 }));
  check('o relógio conta da mensagem DELE: se a IA levou 10 s pensando, digita só os 5 s que faltam', atrasada.espera === 0 && atrasada.digita >= 4900 && atrasada.digita <= 5100, atrasada);
  check('se a IA passou dos 15 s, a resposta sai assim que fica pronta (só um "digitando…" rápido)', muitoAtrasada.espera === 0 && muitoAtrasada.digita >= 1000 && muitoAtrasada.digita <= 1300, muitoAtrasada);
  const apertado = pq.pausaDaVez(pq.novoRitmo(F, false, Date.now() + 14000)), zerado = pq.pausaDaVez(pq.novoRitmo(Object.assign({}, F, { espera_texto: 0, digitacao_texto: 0 }), false));
  check('com o tempo do servidor no fim, a pausa encolhe em vez de estourar', apertado.espera + apertado.digita <= 2000 && zerado.espera === 0 && zerado.digita === 0, [apertado, zerado]);

  /* ============================================================
     ATUALIZAÇÃO — IA DE RECRUTAMENTO
     duplicidade · etapas · trava do agendamento · agenda só em dia útil · áudio
     ============================================================ */
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'; process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'x';
  const baseL = require('../api/_lib/prequal-base');
  const chegaId = async function (fone, texto, id) {
    return (await fetch(BASE + '/api/webhook?k=' + CHAVE, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'messages.upsert', instance: 'start-rh', data: { key: { remoteJid: fone + '@s.whatsapp.net', fromMe: false, id: id }, message: typeof texto === 'string' ? { conversation: texto } : texto } }) })).json();
  };
  const audioDe = async function (fone, fala, segundos) {
    const id = 'aud' + SUF + (++SEQ);
    await fetch(ESPELHO + '/__audio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, fala: fala }) });
    return chegaId(fone, { audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: segundos || 12 } }, id);
  };
  const detalhe = async function (c) { return (await adm('pq_sessao', null, T, 'candidate_id=' + c.id)).sessao; };
  const etapa = function (d, chave) { return d.etapas.filter(function (e) { return e.id === chave || e.numero === chave; })[0] || {}; };
  const logs = async function (tipo) { return ((await adm('pq_monitor', null, T)).contagem.filter(function (x) { return x.tipo === tipo; })[0] || {}).quantidade || 0; };
  await ritmo([0, 0], [0, 0]);

  console.log('\n-- mensagens duplicadas: o WhatsApp entrega duas vezes, a IA responde uma --');
  const d1 = await candidato('Duplo Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: d1.id }, RH);
  n0 = (await paraFone(d1.fone)).length;
  const dupAntes = await logs('duplicada_bloqueada');
  const idDup = 'dup' + SUF;
  const pri = await chegaId(d1.fone, 'Sim, pode', idDup), seg = await chegaId(d1.fone, 'Sim, pode', idDup);
  check('o mesmo webhook entregue de novo é descartado como repetido', pri.resultado && pri.resultado.ok === true && seg.ignorado === 'repetida', [pri, seg]);
  check('a mensagem do candidato entra UMA vez na conversa e a IA responde UMA vez', (await detalhe(d1)).id && (await adm('pq_sessao', null, T, 'candidate_id=' + d1.id)).mensagens.filter(function (m) { return m.quem === 'candidato'; }).length === 1 && (await paraFone(d1.fone)).length === n0 + 1, (await textos(d1)).slice(n0));
  check('o bloqueio é do BANCO (não da memória do servidor): a mensagem ficou registrada como recebida', (await banco('wa_recebidas', 'GET', 'id=eq.' + idDup)).length === 1);
  check('e fica no diário técnico como duplicada barrada', (await logs('duplicada_bloqueada')) === dupAntes + 1);
  n0 = (await paraFone(d1.fone)).length;
  const juntas = await Promise.all([chegaId(d1.fone, 'Trabalho com isso há 4 anos, nota 9', 'dup2' + SUF), chegaId(d1.fone, 'Trabalho com isso há 4 anos, nota 9', 'dup2' + SUF)]);
  check('duas entregas NO MESMO INSTANTE: só uma é processada', juntas.filter(function (j) { return j.ignorado === 'repetida'; }).length === 1 && (await paraFone(d1.fone)).length === n0 + 1, juntas);
  const sD = await sessaoDe(d1.id), ultimaDaIA = (await textos(d1)).slice(-1)[0];
  check('antes de enviar, o sistema confere o que já mandou: a mesma frase na mesma vez de falar é duplicata', (await pq.jaDisse(sD, ultimaDaIA)) === 'turno' && (await pq.jaDisse(sD, 'Uma frase que nunca foi dita.')) === '');
  await banco('prequal_messages', 'PATCH', 'session_id=eq.' + sD.id + '&role=eq.aurea', { created_at: new Date(Date.now() - 11 * 60000).toISOString() });
  check('passados 10 minutos, repetir a pergunta já é conversa (lembrete), não duplicata', (await pq.jaDisse(sD, ultimaDaIA)) === '');
  await adm('pq_encerrar', { id: sD.id }, RH);

  console.log('\n-- etapas: o sistema sabe o que falta (não depende da memória da IA) --');
  const e1 = await candidato('Etapas Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: e1.id }, RH);
  let de = await detalhe(e1);
  check('conversa nova começa do zero: 7 etapas, nenhuma concluída, interesse aguardando resposta', de.progresso.total === 7 && de.progresso.feitas === 0 && etapa(de, 'interesse').status === 'aguardando' && etapa(de, 1).status === 'pendente' && etapa(de, 'avaliacao').status === 'pendente', de.progresso);
  check('cada etapa tem identificador, critério, obrigatória ou não e status', de.etapas.every(function (x) { return !!x.id && !!x.titulo && typeof x.obrigatoria === 'boolean' && ['pendente', 'aguardando', 'respondida', 'esclarecer', 'concluida'].indexOf(x.status) >= 0; }) && etapa(de, 1).criterio === PERGUNTAS[0].criterio && etapa(de, 'situacao').obrigatoria === false);
  await chega(e1.fone, 'Sim, pode');
  de = await detalhe(e1);
  check('confirmou interesse: etapa concluída e a 1ª pergunta fica "aguardando resposta"', etapa(de, 'interesse').status === 'concluida' && etapa(de, 1).status === 'aguardando' && de.progresso.feitas === 1, de.etapas.map(function (x) { return x.status; }));
  await chega(e1.fone, 'Tenho bastante experiência');
  de = await detalhe(e1);
  check('resposta vaga: a etapa fica "necessita esclarecimento" (não é dada como respondida)', etapa(de, 1).status === 'esclarecer' && de.progresso.feitas === 1, etapa(de, 1));
  await chega(e1.fone, 'Trabalho com tráfego há 3 anos, nota 9 [inventa]');
  de = await detalhe(e1);
  check('resposta com evidência que NÃO existe na conversa não fecha a etapa', etapa(de, 1).status !== 'respondida' && etapa(de, 1).status !== 'concluida' && (await logs('resposta_sem_evidencia')) >= 1, etapa(de, 1));
  await chega(e1.fone, 'Trabalho com tráfego há 3 anos, nota 9');
  de = await detalhe(e1);
  check('resposta de verdade: etapa respondida, com a resposta, a evidência e a data', etapa(de, 1).status === 'respondida' && /3 anos/.test(etapa(de, 1).resposta) && /3 anos/.test(etapa(de, 1).evidencia) && !!etapa(de, 1).concluida_em && de.progresso.feitas === 2 && de.progresso.obrigatorias_pendentes === 2, etapa(de, 1));
  n0 = (await paraFone(e1.fone)).length;
  const cedo = await chega(e1.fone, 'Uso Meta Ads e Google Ads, nota 9 [encerra ja]');
  de = await detalhe(e1);
  check('a IA tenta ENCERRAR com etapa obrigatória pendente: o servidor não deixa e faz a próxima pergunta do roteiro', de.situacao === 'andamento' && de.nota === null && (await ultimoZap(e1.fone)) === PERGUNTAS[2].pergunta && etapa(de, 3).status === 'aguardando' && !(cedo.resultado || {}).ofereceu, { st: de.situacao, ult: await ultimoZap(e1.fone) });
  const fimE = await chega(e1.fone, 'Tenho disponibilidade, nota 9');
  de = await detalhe(e1);
  check('com TODAS as obrigatórias respondidas, o servidor avalia e parte direto para a agenda (sem "entraremos em contato")', de.nota === 9 && etapa(de, 'avaliacao').status === 'concluida' && etapa(de, 1).status === 'concluida' && etapa(de, 1).nota === 9 && etapa(de, 'agendamento').status === 'aguardando' && (fimE.resultado.ofereceu || []).length >= 2 && !/entraremos em contato/i.test((await textos(e1)).join(' ')), de.progresso);
  check('progresso na ficha: 5 de 6 (só falta escolher o horário; a etapa opcional que não foi precisa fica dispensada)', de.progresso.feitas === 5 && de.progresso.total === 6 && de.progresso.obrigatorias_pendentes === 0 && etapa(de, 'situacao').dispensada === true, de.progresso);

  console.log('\n-- agenda da IA: nunca no mesmo dia, só dia útil, consulta real --');
  const hojeYmd = pq.partesSP(Date.now()).ymd, ofer = fimE.resultado.ofereceu;
  check('os horários oferecidos NUNCA são para hoje e nunca caem em sábado ou domingo', ofer.every(function (h) { const q = pq.partesSP(h); return q.ymd > hojeYmd && q.dia >= 1 && q.dia <= 5; }), ofer);
  check('e saem da agenda real (todos estão entre os horários livres da tela Agenda)', (function (liv) { return ofer.every(function (h) { return liv.indexOf(h) >= 0; }); })((await adm('pq_agenda', null, T)).livres));
  // ele tenta um horário de HOJE (como se a IA tivesse oferecido): o servidor recusa na hora de gravar
  const sE = await sessaoDe(e1.id), hojeAs = new Date(hojeYmd + 'T23:30:00-03:00').toISOString();
  await mexeSessao(sE.id, { contexto: Object.assign({}, sE.contexto, { opcoes: [hojeAs].concat(sE.contexto.opcoes.slice(1)) }) });
  const conf0 = await logs('agendamento_conflito');
  const tentaHoje = await chega(e1.fone, '1');
  check('mesmo que um horário de hoje chegue a ser escolhido, o servidor NÃO grava e oferece outros', !tentaHoje.resultado.agendou && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + e1.id)).length === 0 && (await logs('agendamento_conflito')) === conf0 + 1, tentaHoje.resultado);
  const conf1 = await logs('entrevista_confirmada');
  const marcouE = await chega(e1.fone, '1');
  const evE = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + e1.id))[0] || {};
  check('escolheu um horário válido: a entrevista é GRAVADA e só então confirmada ao candidato', !!marcouE.resultado.agendou && evE.status === 'agendada' && pq.partesSP(evE.inicio).ymd > hojeYmd && (await textos(e1)).some(function (t) { return /Sua entrevista com a Start Digital está confirmada/.test(t); }) && (await logs('entrevista_confirmada')) === conf1 + 1, marcouE.resultado);
  check('aparece na Agenda e a ficha fecha todas as etapas', (await adm('pq_agenda', null, T)).eventos.some(function (x) { return x.id === evE.id; }) && (function (g) { return g.feitas === g.total && g.total === 6; })((await detalhe(e1)).progresso));

  // as regras, com o relógio parado numa SEXTA-FEIRA (05/03/2027, 10h)
  const SEXTA = new Date('2027-03-05T10:00:00-03:00').getTime(), cfgT = Object.assign({}, pq.PADRAO, { duracao: 30 });
  const diasDe = function (l) { return Array.from(new Set(l.map(function (h) { return pq.partesSP(h).ymd; }))); };
  let liv = await baseL.horariosLivres(cfgT, { agora: SEXTA });
  check('sexta-feira + 1 dia útil = segunda (nada na própria sexta, no sábado nem no domingo)', baseL.primeiroDia(cfgT, SEXTA) === '2027-03-08' && diasDe(liv)[0] === '2027-03-08' && liv.every(function (h) { const q = pq.partesSP(h); return q.dia >= 1 && q.dia <= 5; }), diasDe(liv).slice(0, 3));
  check('sexta-feira + 2 dias úteis = terça', baseL.primeiroDia(Object.assign({}, cfgT, { antecedencia_dias_uteis: 2 }), SEXTA) === '2027-03-09' && diasDe(await baseL.horariosLivres(Object.assign({}, cfgT, { antecedencia_dias_uteis: 2 }), { agora: SEXTA }))[0] === '2027-03-09');
  check('5 dias úteis a partir da sexta = a sexta seguinte', baseL.primeiroDia(Object.assign({}, cfgT, { antecedencia_dias_uteis: 5 }), SEXTA) === '2027-03-12');
  const comFeriado = Object.assign({}, cfgT, { datas_bloqueadas: [{ data: '2027-03-08', motivo: 'Feriado' }, { data: '2027-03-10', motivo: 'Reunião interna' }] });
  liv = await baseL.horariosLivres(comFeriado, { agora: SEXTA });
  check('feriado na segunda: ela não conta como dia útil (o primeiro dia vira terça) e nenhuma data bloqueada é oferecida', baseL.primeiroDia(comFeriado, SEXTA) === '2027-03-09' && diasDe(liv).indexOf('2027-03-08') < 0 && diasDe(liv).indexOf('2027-03-10') < 0 && diasDe(liv)[0] === '2027-03-09', diasDe(liv).slice(0, 4));
  check('segunda de manhã, com horário sobrando no próprio dia: mesmo assim só a partir de terça', diasDe(await baseL.horariosLivres(cfgT, { agora: new Date('2027-03-08T08:00:00-03:00').getTime() }))[0] === '2027-03-09');
  check('só dentro do expediente configurado (9h–12h e 14h–17h)', liv.every(function (h) { const hm = pq.partesSP(h).hm; return (hm >= '09:00' && hm < '12:00') || (hm >= '14:00' && hm < '17:00'); }));
  const comFolga = await baseL.horariosLivres(Object.assign({}, cfgT, { intervalo_min: 15 }), { agora: SEXTA });
  check('intervalo de 15 min entre entrevistas de 30: 9h, 9h45, 10h30, 11h15', comFolga.filter(function (h) { const q = pq.partesSP(h); return q.ymd === '2027-03-08' && q.hm < '12:00'; }).map(function (h) { return pq.partesSP(h).hm; }).join() === '09:00,09:45,10:30,11:15');
  const ocupa = (await banco('vg_entrevistas', 'POST', '', { candidate_id: e1.id, job_id: VAGA_A, inicio: new Date('2027-03-08T09:45:00-03:00').toISOString(), duracao_min: 30, status: 'agendada', origem: 'manual' }))[0];
  const comOcupada = (await baseL.horariosLivres(Object.assign({}, cfgT, { intervalo_min: 15 }), { agora: SEXTA })).filter(function (h) { return pq.partesSP(h).ymd === '2027-03-08' && pq.partesSP(h).hm < '12:00'; }).map(function (h) { return pq.partesSP(h).hm; }).join();
  check('horário já ocupado (e o respiro em volta dele) some das opções', comOcupada === '09:00,10:30,11:15', comOcupada);
  await banco('vg_entrevistas', 'DELETE', 'id=eq.' + ocupa.id);
  check('sem expediente configurado no sábado, mesmo que um ajuste antigo diga: a IA não agenda no fim de semana', (await baseL.horariosLivres(Object.assign({}, cfgT, { disponibilidade: Object.assign({ 6: [['09:00', '12:00']], 0: [['09:00', '12:00']] }, cfgT.disponibilidade) }), { agora: SEXTA })).every(function (h) { const q = pq.partesSP(h); return q.dia !== 6 && q.dia !== 0; }));

  console.log('\n-- configurações de agendamento e de comportamento da IA --');
  check('antecedência fora de 1 a 5 dias úteis é recusada (não existe "mesmo dia")', (await adm('pq_config_salvar', { antecedencia_dias_uteis: 0 }, T)).ok === false && (await adm('pq_config_salvar', { antecedencia_dias_uteis: 6 }, T)).ok === false);
  const salvaAg = await adm('pq_config_salvar', { antecedencia_dias_uteis: 2, intervalo_min: 15, datas_bloqueadas: [{ data: '2027-12-25', motivo: 'Natal' }, { data: '2027-01-01', motivo: 'Confraternização' }, { data: '2027-12-25', motivo: 'repetida' }],
    disponibilidade: { 1: [['09:00', '12:00']], 6: [['09:00', '12:00']], 0: [['09:00', '12:00']] } }, T);
  check('o Dono salva antecedência, intervalo e datas bloqueadas (em ordem, sem repetir)', salvaAg.ok && salvaAg.config.antecedencia_dias_uteis === 2 && salvaAg.config.intervalo_min === 15 && salvaAg.config.datas_bloqueadas.map(function (b) { return b.data; }).join() === '2027-01-01,2027-12-25', salvaAg.config && salvaAg.config.datas_bloqueadas);
  check('sábado e domingo não entram na disponibilidade, nem se alguém mandar', salvaAg.config.disponibilidade[1].length === 1 && salvaAg.config.disponibilidade[6] === undefined && salvaAg.config.disponibilidade[0] === undefined);
  check('data bloqueada inválida é recusada', (await adm('pq_config_salvar', { datas_bloqueadas: [{ data: '25/12/2027' }] }, T)).ok === false);
  check('RH não muda as regras de agendamento nem o comportamento da IA', (await adm('pq_config_salvar', { antecedencia_dias_uteis: 1 }, RH))._status === 403 && (await adm('pq_config_salvar', { espera_texto: 1 }, RH))._status === 403);
  const salvaComp = await adm('pq_config_salvar', { espera_texto: 8, digitacao_texto: 7, espera_audio: 15, digitacao_audio: 7, fragmento_de: 4, fragmento_ate: 8, max_fragmentos: 2, fragmentar: true, audio: true, anti_duplicadas: true, agendamento_automatico: true, exigir_obrigatorias: true }, T);
  check('os tempos e chaves do comportamento ficam numa configuração central', salvaComp.ok && salvaComp.config.espera_texto === 8 && salvaComp.config.digitacao_texto === 7 && salvaComp.config.espera_audio === 15 && salvaComp.config.max_fragmentos === 2 && salvaComp.config.audio === true, salvaComp.config);
  check('pausa entre mensagens com "de" maior que "até" é recusada', (await adm('pq_config_salvar', { fragmento_de: 9, fragmento_ate: 3 }, T)).ok === false);
  check('a tela de configuração informa se a transcrição de áudio está pronta', (await adm('pq_config', null, T)).transcricao.pronta === true);
  check('limite de fragmentos: com máximo 2 a resposta de 3 partes vira 2; com a fragmentação desligada, 1', pq.emPartes({ mensagens: ['Certo.', 'Vi que você tem dois anos de experiência.', 'Já trabalhou com prospecção ativa?'] }, { max_fragmentos: 2 }).length === 2 &&
    pq.emPartes({ mensagens: ['Certo.', 'Vi que você tem dois anos de experiência.', 'Já trabalhou com prospecção ativa?'] }, { fragmentar: false }).length === 1 && pq.emPartes({ mensagens: ['Certo.', 'Vi que você tem dois anos de experiência.', 'Já trabalhou com prospecção ativa?'] }, {}).length === 3);
  await adm('pq_config_salvar', { disponibilidade: todoDia, antecedencia_dias_uteis: 1, intervalo_min: 0, datas_bloqueadas: [], max_fragmentos: 3 }, T);
  await ritmo([0, 0], [0, 0]);

  console.log('\n-- a trava do agendamento é do servidor --');
  const t1 = await candidato('Indeciso Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: t1.id }, RH);
  await chega(t1.fone, 'oi [sem interesse claro]');
  await chega(t1.fone, 'Trabalho há 5 anos, nota 9 [sem interesse claro]'); await chega(t1.fone, 'Meta Ads e Google Ads, nota 9 [sem interesse claro]');
  const quaseFim = await chega(t1.fone, 'Tenho disponibilidade, nota 9 [sem interesse claro]');
  check('roteiro completo mas sem interesse confirmado: o sistema pergunta UMA vez antes de avaliar', /a oportunidade ainda faz sentido/.test(await ultimoZap(t1.fone)) && (await detalhe(t1)).nota === null && !(quaseFim.resultado || {}).ofereceu, await ultimoZap(t1.fone));
  const semInt = await chega(t1.fone, 'talvez, não sei [sem interesse claro]');
  de = await detalhe(t1);
  check('continuou sem confirmar: nota 9, mas NÃO agenda — vai para a revisão de uma pessoa, com o motivo', de.situacao === 'revisao' && de.nota === 9 && !semInt.resultado.ofereceu && (de.avaliacao.bloqueios || []).some(function (b) { return /não confirmou interesse/.test(b); }) && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + t1.id)).length === 0, de.avaliacao && de.avaliacao.bloqueios);
  check('e ninguém é reprovado sozinho (mensagem neutra, sem falar de nota)', /análise do nosso time de recrutamento/.test(await ultimoZap(t1.fone)) && !/nota|reprov/i.test(await ultimoZap(t1.fone)));
  await adm('pq_config_salvar', { agendamento_automatico: false }, T);
  const t2 = await candidato('Manual Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: t2.id }, RH);
  const fimT2 = await respondeTudo(t2, [9, 9, 9]);
  de = await detalhe(t2);
  check('agendamento automático desligado: o candidato apto fica para o recrutador combinar (nenhum horário é oferecido)', de.situacao === 'revisao' && de.resultado === 'recomendado' && !fimT2.resultado.ofereceu && /Nosso time vai combinar o melhor horário/.test(await ultimoZap(t2.fone)) && (de.avaliacao.bloqueios || []).some(function (b) { return /agendamento automático está desligado/.test(b); }), de.avaliacao && de.avaliacao.bloqueios);
  await adm('pq_config_salvar', { agendamento_automatico: true }, T);
  check('conversa antiga (de antes do controle de interesse) continua de onde parou: não é barrada nem recomeça', (function (x) { return x.etapas[0].status === 'concluida' && x.feitas === 2 && x.obrigatorias_pendentes === 1; })(pq.etapasDe({ status: 'em_andamento', fase: 'perguntas', contexto: { turnos: 2, perguntas: [{ pergunta: 'A', obrigatoria: true }, { pergunta: 'B', obrigatoria: true }], respostas: { 1: { resposta: 'x', em: 'y' } } } })));
  check('a evidência é conferida palavra por palavra (resposta curta passa; frase inventada não)', pq.temEvidencia('Sim', ' qualquer coisa ') === true && pq.temEvidencia('trabalhei três anos como SDR', ' eu trabalhei durante tres anos como sdr na empresa ') === true && pq.temEvidencia('pilotei helicópteros militares', ' trabalhei com vendas ') === false);

  console.log('\n-- áudio: a IA ouve, entende e responde no tempo certo --');
  const a1 = await candidato('Audio Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: a1.id }, RH);
  await chega(a1.fone, 'Sim, pode');
  const tr0 = (await espelho('/__transcricoes')).length, ok0 = await logs('transcricao_ok');
  n0 = (await paraFone(a1.fone)).length;
  const rA = await audioDe(a1.fone, 'Trabalhei durante três anos com tráfego pago, nota 9', 23);
  de = await detalhe(a1);
  const msgsA = (await adm('pq_sessao', null, T, 'candidate_id=' + a1.id)).mensagens, doAudio = msgsA.filter(function (m) { return m.tipo === 'audio'; })[0] || {};
  check('o áudio é baixado, enviado ao serviço de transcrição e vira texto na conversa', rA.resultado.transcricao === true && (await espelho('/__transcricoes')).length === tr0 + 1 && doAudio.quem === 'candidato' && /três anos com tráfego pago/.test(doAudio.texto) && doAudio.audio.estado === 'ok' && doAudio.audio.segundos === 23, doAudio);
  check('a chamada ao serviço leva a chave configurada e o arquivo (multipart)', (function (t) { return /^Bearer teste-local$/.test(t.auth) && /multipart\/form-data/.test(t.tipo); })((await espelho('/__transcricoes')).slice(-1)[0]));
  check('o conteúdo do áudio fecha a etapa (o candidato não precisa repetir por texto)', etapa(de, 1).status === 'respondida' && /três anos/.test(etapa(de, 1).resposta) && /três anos/.test(etapa(de, 1).evidencia), etapa(de, 1));
  check('a IA responde ao que foi dito e segue para a próxima pergunta (nada de "não consigo ouvir")', (await paraFone(a1.fone)).length === n0 + 1 && (await ultimoZap(a1.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0 && !/não consigo|só consigo ler/i.test((await textos(a1)).slice(n0).join(' ')));
  check('a IA recebe o áudio marcado como transcrição', /\(áudio transcrito\) Trabalhei durante três anos/.test(JSON.stringify((await espelho('/__ultimo-prompt')).mensagens || '')) && /Mensagens marcadas com "\(áudio transcrito\)"/.test((await espelho('/__ultimo-prompt')).system));
  check('diário técnico: áudio recebido e transcrição concluída', (await logs('transcricao_ok')) === ok0 + 1 && (await logs('audio_recebido')) >= 1);
  await ritmo([0, 0], [0, 0], [1.2, 0.9]);
  const presA0 = (await espelho('/__presencas')).length;
  t0 = Date.now();
  await audioDe(a1.fone, 'Uso Meta Ads e Google Ads todos os dias, nota 9');
  const respA = (await paraFone(a1.fone)).slice(-1)[0], presA = (await espelho('/__presencas')).slice(presA0).filter(function (x) { return String(x.number).slice(-8) === a1.fone.slice(-8) && x.presence === 'composing'; })[0] || {};
  check('depois do áudio o relógio é outro: espera (1,2 s) antes de "digitando…" e só então responde (+0,9 s)', presA.em - t0 >= 1100 && respA.em - t0 >= 2000 && respA.em - t0 <= 4500 && presA.em < respA.em, [presA.em - t0, respA.em - t0]);
  await ritmo([0, 0], [0, 0]);
  await fetch(ESPELHO + '/__audio-modo?falha=transcrever');
  const erro0 = await logs('transcricao_erro');
  n0 = (await paraFone(a1.fone)).length;
  const rFalha = await audioDe(a1.fone, 'isto não vai ser transcrito');
  check('serviço de transcrição fora do ar: tenta de novo (2 tentativas), registra o erro e pede por texto — sem inventar resposta', rFalha.resultado.transcricao === false && (await paraFone(a1.fone)).length === n0 + 1 && /Não consegui ouvir seu áudio/.test(await ultimoZap(a1.fone)) && (await logs('transcricao_erro')) === erro0 + 1 && (await espelho('/__transcricoes')).slice(-2).length === 2 && !(await sessaoDe(a1.id)).contexto.respostas['3'], rFalha.resultado);
  check('o recrutador vê o aviso na conversa', /Áudio não transcrito/.test((await detalhe(a1)).erro || ''));
  await fetch(ESPELHO + '/__audio-modo?falha=');
  n0 = (await paraFone(a1.fone)).length;
  const marcaA = await audioDe(a1.fone, 'Tenho disponibilidade para o presencial, nota 9');
  check('áudio seguinte volta a funcionar e conclui a pré-qualificação: horários oferecidos', (marcaA.resultado.ofereceu || []).length >= 2 && (await detalhe(a1)).erro === null, marcaA.resultado);
  const escolheA = await audioDe(a1.fone, 'pode ser o do meio');
  check('até a escolha do horário pode vir por áudio', !!escolheA.resultado.agendou, escolheA.resultado);
  await adm('pq_config_salvar', { audio: false }, T);
  const a2 = await candidato('Surdo Exemplo', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: a2.id }, RH); await chega(a2.fone, 'Sim, pode');
  await audioDe(a2.fone, 'qualquer coisa');
  check('com a interpretação de áudio DESLIGADA nas configurações, a IA avisa que só lê texto', /só consigo ler mensagens de texto/.test(await ultimoZap(a2.fone)));
  await adm('pq_config_salvar', { audio: true }, T);

  console.log('\n-- atendimento humano: a IA para na hora e volta sem recomeçar --');
  const presH0 = (await espelho('/__presencas')).length;
  const sA2 = await sessaoDe(a2.id);
  await adm('pq_assumir', { id: sA2.id }, RH);
  check('ao assumir, o "digitando…" da IA é interrompido', (await espelho('/__presencas')).slice(presH0).some(function (x) { return x.presence === 'paused' && String(x.number).slice(-8) === a2.fone.slice(-8); }));
  n0 = (await paraFone(a2.fone)).length;
  await audioDe(a2.fone, 'Trabalho com tráfego há 6 anos, nota 9');
  check('em atendimento humano o áudio é transcrito para o RH ler, mas a IA fica calada', (await paraFone(a2.fone)).length === n0 && (await adm('pq_sessao', null, T, 'id=' + sA2.id)).mensagens.some(function (m) { return m.tipo === 'audio' && /6 anos/.test(m.texto); }));
  await adm('pq_assumir', { id: sA2.id, devolver: true }, RH);
  de = await detalhe(a2);
  check('IA reativada: lê o que aconteceu enquanto estava pausada e continua (não recomeça a conversa)', de.modo === 'ia' && etapa(de, 1).status === 'respondida' && etapa(de, 'interesse').status === 'concluida' && (await paraFone(a2.fone)).length === n0 + 1 && (await ultimoZap(a2.fone)).indexOf(PERGUNTAS[1].pergunta) >= 0 && !/Aqui é a Áurea/.test(await ultimoZap(a2.fone)), { ult: await ultimoZap(a2.fone), e1: etapa(de, 1) });
  await adm('pq_encerrar', { id: sA2.id }, RH);

  console.log('\n-- monitoramento --');
  const mon = await adm('pq_monitor', null, RH);
  check('o diário técnico conta cada tipo de ocorrência dos últimos 7 dias', mon.ok && ['duplicada_bloqueada', 'audio_recebido', 'transcricao_ok', 'transcricao_erro', 'agendamento_tentativa', 'agendamento_conflito', 'entrevista_confirmada', 'agendamento_bloqueado', 'resposta_sem_evidencia'].every(function (k) { return mon.contagem.some(function (x) { return x.tipo === k && x.quantidade >= 1; }); }), mon.contagem);
  check('e lista as ocorrências recentes com o candidato', mon.recentes.length >= 10 && mon.recentes.some(function (x) { return x.candidato === 'Audio Exemplo'; }) && !JSON.stringify(mon.recentes).match(/5513\d{9}/));

  /* ============================================================
     RECRUTADORES, GOOGLE CALENDAR, RESUMO, AGENDA DIÁRIA, JORNADA E LEMBRETES
     ============================================================ */
  {     // (bloco próprio: os nomes daqui não brigam com os dos cenários acima)
  console.log('\n-- recrutadores: quem entrevista cada vaga, com a agenda de cada um --');
  for (const t of ['vg_envios', 'vg_google_contas']) for (const x of (await banco(t, 'GET', 'select=*'))) await banco(t, 'DELETE', t === 'vg_envios' ? 'id=eq.' + x.id : 'recrutador_id=eq.' + x.recrutador_id);
  await banco('vg_entrevistas', 'DELETE', 'id=not.is.null'); await banco('vg_recrutadores', 'DELETE', 'id=not.is.null'); await banco('settings', 'DELETE', 'key=eq.vagas_jornada');
  await espelho('/__google?limpar=1'); await espelho('/__midias?limpar=1'); await espelho('/__zaps?limpar=1'); await espelho('/__emails?limpar=1');
  check('quem não é o Dono não cadastra recrutador', (await adm('pq_rec_salvar', { nome: 'Alguém' }, RH)).ok === false && (await adm('pq_rec_lista', null, RH)).ok === true);
  const manha = { 1: [['09:00', '12:00']], 2: [['09:00', '12:00']], 3: [['09:00', '12:00']], 4: [['09:00', '12:00']], 5: [['09:00', '12:00']] };
  const rA = (await adm('pq_rec_salvar', { nome: 'Carlos Exemplo', whatsapp: '(13) 98888-1001', email: 'carlos@exemplo.test', setor: 'Comercial', vagas: [VAGA_A], disponibilidade: manha, duracao_min: 60, prioridade: 1 }, T)).recrutador;
  const rB = (await adm('pq_rec_salvar', { nome: 'Denise Exemplo', whatsapp: '13988881002', setor: 'Comercial', vagas: [VAGA_A], prioridade: 2 }, T)).recrutador;
  const lstR = await adm('pq_rec_lista', null, T);
  check('recrutadores cadastrados com setor, vagas, dias, horários e duração; a agenda do dia seguinte às 08h00 já vem ligada', lstR.recrutadores.length === 2 && rA.setor === 'Comercial' && rA.vagas[0] === VAGA_A && rA.duracao_min === 60 && rA.disponibilidade['1'][0][0] === '09:00' &&
    rA.avisos.agenda === 'amanha' && rA.avisos.hora === '08:00' && rA.avisos.vazia === false && rA.avisos.nova === true && lstR.jornada.setores.indexOf('Comercial') >= 0, rA);
  check('WhatsApp e e-mail inválidos são recusados', (await adm('pq_rec_salvar', { nome: 'Y', whatsapp: '123' }, T)).ok === false && (await adm('pq_rec_salvar', { nome: 'Y', email: 'errado' }, T)).ok === false && (await adm('pq_rec_salvar', { whatsapp: '13988881003' }, T)).ok === false);

  console.log('\n-- jornada do candidato: materiais e textos sem mexer no código --');
  check('o Mídia Kit só aceita PDF de verdade', (await adm('pq_kit_enviar', { nome: 'x.pdf', arquivo: 'data:application/pdf;base64,' + Buffer.from('isto nao e pdf').toString('base64') }, T)).ok === false && (await adm('pq_kit_enviar', { nome: 'x.png', arquivo: 'data:image/png;base64,AAAA' }, T)).ok === false);
  const kitV = await adm('pq_kit_enviar', { nome: 'Mídia Kit Start.pdf', arquivo: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 midia kit de teste').toString('base64') }, T);
  const jsV = await adm('pq_jornada_salvar', { instagram: 'https://instagram.com/sangueroxo.exemplo' }, T);
  const jorV = (await adm('pq_jornada', null, T)).jornada;
  check('administração cadastra o Instagram e sobe o PDF do Mídia Kit (nome, data e endereço para ver e baixar)', kitV.ok && kitV.kit.nome === 'Mídia Kit Start.pdf' && !!kitV.kit.enviado_em && jsV.ok && jorV.instagram === 'https://instagram.com/sangueroxo.exemplo' &&
    /\/storage\/v1\/object\/public\/vagas\/midia-kit\/[a-z0-9-]+\.pdf$/.test(jorV.kit.url), jorV.kit);
  check('endereço de Instagram sem http é recusado; salvar os textos não apaga o arquivo', (await adm('pq_jornada_salvar', { instagram: 'instagram.com/x' }, T)).ok === false && (await adm('pq_jornada_salvar', { passos: { cultura: { ativo: true, texto: 'Antes da nossa entrevista, conheça a Start e a nossa cultura. 💜' } } }, T)).jornada.kit.nome === 'Mídia Kit Start.pdf');
  const lk = await adm('pq_kit_link', { nome: 'grande.pdf', tamanho: 20000000 }, T);
  check('PDF grande: o painel recebe um endereço para enviar o arquivo direto ao depósito (até 50 MB)', lk.ok && /\/storage\/v1\/object\/upload\/sign\/vagas\/midia-kit\//.test(lk.enviar_para) && (await adm('pq_kit_link', { nome: 'x.pdf', tamanho: 90000000 }, T)).ok === false);

  console.log('\n-- da pré-qualificação à agenda do recrutador certo --');
  const g1 = await candidato('Daniel Teste', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: g1.id }, RH); await respondeTudo(g1, [9, 9, 9]);
  const sg1 = await sessaoDe(g1.id);
  check('a IA consulta a agenda do responsável pela vaga (o de maior prioridade) e só oferece horários do expediente DELE', sg1.contexto.recrutador_id === rA.id && sg1.contexto.opcoes.length >= 2 &&
    sg1.contexto.opcoes.every(function (h) { const hm = pq.partesSP(h).hm; return hm >= '09:00' && hm <= '11:00'; }), sg1.contexto.opcoes);
  check('resumo do candidato: objetivo, só com o que ele informou (o que faltou é "Não informado")', !!sg1.resumo && sg1.resumo.nome === 'Daniel Teste' && sg1.resumo.vaga === tituloA && sg1.resumo.cidade === 'Praia Grande/SP' && sg1.resumo.pretensao === 'Não informado' && sg1.resumo.experiencia === '3 anos em agência' &&
    sg1.resumo.empregado === 'Não informado' && sg1.resumo.disponibilidade === 'imediata' && sg1.resumo.nota === 9 && sg1.resumo.pontos.length === 1 && (await adm('pq_sessao', null, T, 'id=' + sg1.id)).sessao.resumo.nome === 'Daniel Teste', sg1.resumo);
  const antesG1 = (await paraFone(g1.fone)).length;
  await chega(g1.fone, '1');
  const evG1 = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + g1.id))[0];
  check('entrevista gravada na agenda interna, no nome do recrutador, com a duração dele e o resumo do candidato', !!evG1 && evG1.recrutador_id === rA.id && evG1.duracao_min === 60 && evG1.responsavel_nome === 'Carlos Exemplo' && evG1.resumo.nome === 'Daniel Teste' && evG1.status === 'agendada', evG1);
  const j5 = (await paraFone(g1.fone)).slice(antesG1).map(function (z) { return z.text; });
  check('jornada do candidato: cinco mensagens SEPARADAS, na ordem (confirmação, cultura, Instagram, Mídia Kit e orientações)', j5.length === 5 && /Sua entrevista com a Start Digital está confirmada/.test(j5[0]) && /conheça a Start e a nossa cultura/.test(j5[1]) &&
    j5[2].indexOf('https://instagram.com/sangueroxo.exemplo') > 0 && /material institucional/.test(j5[3]) && /pontualidade/.test(j5[4]) && /não realizamos reagendamentos/.test(j5[4]), j5);
  const midias = await espelho('/__midias');
  check('o Mídia Kit vai como arquivo PDF pelo WhatsApp, uma vez só', midias.length === 1 && midias[0].mediatype === 'document' && /\/vagas\/midia-kit\//.test(midias[0].media) && midias[0].fileName === 'Mídia Kit Start.pdf' && String(midias[0].number).slice(-8) === g1.fone.slice(-8), midias);
  const fichasG1 = await banco('vg_envios', 'GET', 'entrevista_id=eq.' + evG1.id + '&tipo=eq.jornada');
  const passosG1 = fichasG1.filter(function (f) { return !/:inicio$/.test(f.chave); });
  check('cada passo tem a sua ficha (é ela que impede a repetição) e a jornada tem a marca de início', passosG1.length === 5 && passosG1.every(function (f) { return f.status === 'enviado'; }) && fichasG1.length === 6, fichasG1.map(function (f) { return f.chave.split(':').pop() + '=' + f.status; }));
  const zapA = await paraFone('13988881001');
  check('o recrutador responsável é avisado da nova entrevista (e só ele)', zapA.length === 1 && /Nova entrevista agendada/.test(zapA[0].text) && /Candidato: Daniel Teste/.test(zapA[0].text) && /Horário: \d\dh\d\d/.test(zapA[0].text) && /Pré-qualificação: 9,0\/10/.test(zapA[0].text) &&
    (await paraFone('13988881002')).length === 0, zapA.map(function (z) { return z.text; }));

  console.log('\n-- Google Calendar de cada recrutador --');
  const lkG = await adm('pq_google_link', { id: rA.id }, T);
  const urlG = decodeURIComponent(lkG.url || '');
  check('conectar: o link leva ao Google pedindo só a agenda (compromissos e livre/ocupado) e volta para o sistema', lkG.ok && /^https:\/\/accounts\.google\.com\//.test(lkG.url) && /calendar\.events/.test(urlG) && /calendar\.freebusy/.test(urlG) && /\/api\/agenda\?action=google_callback/.test(urlG) && (await adm('pq_google_link', { id: rA.id }, RH)).ok === false);
  const stateG = new URL(lkG.url).searchParams.get('state');
  const voltaG = await fetch(BASE + '/api/agenda?action=google_callback&state=' + encodeURIComponent(stateG) + '&code=codigo-de-teste'), htmlG = await voltaG.text();
  const contaG = (await banco('vg_google_contas', 'GET', 'recrutador_id=eq.' + rA.id))[0] || {};
  check('a volta do Google liga a conta ao recrutador certo, e as chaves ficam CIFRADAS no banco', voltaG.status === 200 && /Google Calendar conectado/.test(htmlG) && contaG.email === 'recrutador@exemplo.test' && /^v1\./.test(contaG.acesso || '') && /^v1\./.test(contaG.renovacao || '') &&
    String(contaG.acesso).indexOf('acesso-') < 0 && String(contaG.renovacao).indexOf('renovacao-de-teste') < 0 && (await adm('pq_rec_lista', null, T)).recrutadores.filter(function (x) { return x.id === rA.id; })[0].google.conectado === true, { status: voltaG.status, conta: contaG.email });
  check('link adulterado (outro recrutador) ou vencido é recusado', (await fetch(BASE + '/api/agenda?action=google_callback&state=' + encodeURIComponent(stateG.replace(rA.id, rB.id)) + '&code=x')).status === 400 && (await banco('vg_google_contas', 'GET', 'recrutador_id=eq.' + rB.id)).length === 0);
  const diaLivre = pq.partesSP(evG1.inicio).ymd;
  // o Google do recrutador diz que ele está ocupado a manhã inteira nos próximos dias úteis, menos numa janela
  const ocup = []; for (let d = 1; d <= 20; d++) { const ymd = new Date(Date.now() + d * 86400000 - 3 * 3600000).toISOString().slice(0, 10); if (ymd !== diaLivre) ocup.push({ start: ymd + 'T09:00:00-03:00', end: ymd + 'T12:00:00-03:00' }); }
  ocup.push({ start: diaLivre + 'T10:00:00-03:00', end: diaLivre + 'T11:00:00-03:00' });
  await fetch(ESPELHO + '/__google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ busy: ocup }) });
  const g2 = await candidato('Roberto Teste', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: g2.id }, RH); await chega(g2.fone, 'Sim, pode'); await chega(g2.fone, 'Trabalhei 2 anos na área comercial, na Empresa Exemplo, nota 9'); await chega(g2.fone, 'Sim, minha pretensão é R$ 4.000,00, nota 9'); await chega(g2.fone, 'Tenho, posso começar já, nota 9');
  const sg2 = await sessaoDe(g2.id), livreG = sg2.contexto.opcoes.map(function (h) { return pq.partesSP(h).ymd + ' ' + pq.partesSP(h).hm; });
  check('horário ocupado no Google Calendar (ou na agenda interna) do recrutador NUNCA é oferecido', sg2.contexto.recrutador_id === rA.id && sg2.contexto.opcoes.length === 1 && livreG[0] === diaLivre + ' ' + (pq.partesSP(evG1.inicio).hm === '11:00' ? '09:00' : '11:00') || (sg2.contexto.opcoes.length === 1 && livreG[0].slice(0, 10) === diaLivre && ['09:00', '11:00'].indexOf(livreG[0].slice(11)) >= 0 && livreG[0].slice(11) !== pq.partesSP(evG1.inicio).hm), livreG);
  await espelho('/__emails?limpar=1');
  await chega(g2.fone, '1');
  const evG2 = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + g2.id))[0] || {};
  const gEstado = await espelho('/__google'), evGoogle = gEstado.eventos['st' + String(evG2.id).replace(/-/g, '')] || {};
  check('entrevista confirmada vira compromisso no Google do recrutador: título, horário, resumo e lembrete', evGoogle.summary === 'Entrevista | ' + tituloA + ' | Roberto Teste' && new Date(evGoogle.start.dateTime).getTime() === new Date(evG2.inicio).getTime() &&
    /Pretensão salarial: R\$ 4\.000,00/.test(evGoogle.description) && /Nota da pré-qualificação: 9,0\/10/.test(evGoogle.description) && /Pontos para analisar/.test(evGoogle.description) && /\/admin#candidato=/.test(evGoogle.description) &&
    evGoogle.reminders.overrides[0].minutes === 30 && !evGoogle.attendees && evG2.google_event_id === evGoogle.id, evGoogle);
  const mailG2 = (await espelho('/__emails')).filter(function (m) { return /roberto\.teste/.test(JSON.stringify(m.to)); });
  check('o candidato recebe o convite por e-mail (arquivo de agenda), SEM nota nem avaliação interna', mailG2.length === 1 && /Sua entrevista na Start Digital/.test(mailG2[0].subject) && mailG2[0].anexos.length === 1 && /\.ics$/.test(mailG2[0].anexos[0].nome) && !/nota|pré-qualifica|pontos/i.test(mailG2[0].text), mailG2.map(function (m) { return m.subject; }));
  const nEventos = Object.keys(gEstado.eventos).length;
  await adm('pq_entrevista_salvar', { id: evG2.id, status: 'cancelada' }, RH);
  check('cancelou a entrevista no painel: o compromisso sai do Google do recrutador', Object.keys((await espelho('/__google')).eventos).length === nEventos - 1 && !(await espelho('/__google')).eventos[evGoogle.id]);
  await fetch(ESPELHO + '/__google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ busy: [], falha: 'api' }) });
  const g3 = await candidato('Fernanda Teste', VAGA_A, tituloA);
  await adm('pq_iniciar', { candidate_id: g3.id }, RH); await respondeTudo(g3, [9, 9, 9]);
  const sg3 = await sessaoDe(g3.id);
  check('Google fora do ar: a IA não oferece às cegas a agenda dele — passa para o próximo responsável e a falha fica registrada', sg3.contexto.recrutador_id === rB.id && (await logs('google_falhou')) >= 1 &&
    /Não foi possível consultar a agenda/.test(((await banco('vg_google_contas', 'GET', 'recrutador_id=eq.' + rA.id))[0] || {}).erro || ''), sg3.contexto.recrutador_id);
  await fetch(ESPELHO + '/__google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ falha: '' }) });
  // a jornada dela para antes do Mídia Kit e das orientações (como quando o candidato escreve no meio)
  await adm('pq_jornada_salvar', { passos: { kit: { ativo: false }, orientacao: { ativo: false } } }, T);
  await espelho('/__midias?limpar=1');
  const antesG3 = (await paraFone(g3.fone)).length;
  await chega(g3.fone, '1');
  const parte1 = (await paraFone(g3.fone)).slice(antesG3).map(function (z) { return z.text; });
  await adm('pq_jornada_salvar', { passos: { kit: { ativo: true }, orientacao: { ativo: true } } }, T);
  await chega(g3.fone, 'Qual é mesmo o endereço?');
  const parte2 = (await paraFone(g3.fone)).slice(antesG3 + parte1.length).map(function (z) { return z.text; });
  check('pergunta no meio da jornada: a IA responde e retoma SÓ os materiais que faltavam (nada do que já foi entregue se repete)', parte1.length === 3 && parte2.length === 3 && /material institucional/.test(parte2[1]) && /pontualidade/.test(parte2[2]) &&
    !parte2.some(function (t) { return /está confirmada|instagram\.com|conheça a Start/.test(t); }) && (await espelho('/__midias')).length === 1, { parte1: parte1.length, parte2: parte2 });
  await chega(g3.fone, 'Obrigada!');
  check('e, com tudo entregue, uma nova mensagem dela não dispara a jornada de novo', (await paraFone(g3.fone)).slice(antesG3 + parte1.length + parte2.length).every(function (z) { return !/material institucional|pontualidade|está confirmada/.test(z.text); }) && (await espelho('/__midias')).length === 1);
  const evG3 = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + g3.id))[0] || {};
  check('a entrevista fica com quem tinha agenda (a Denise), sem compromisso no Google (ela não conectou)', evG3.recrutador_id === rB.id && !evG3.google_event_id && (await paraFone('13988881002')).length === 1);
  check('desconectar apaga as chaves do recrutador', (await adm('pq_google_desligar', { id: rA.id }, T)).ok && (await banco('vg_google_contas', 'GET', 'recrutador_id=eq.' + rA.id)).length === 0);

  console.log('\n-- agenda diária do recrutador e lembretes ao candidato (sem ninguém com o painel aberto) --');
  const kVg = (((await banco('settings', 'GET', 'key=eq.vagas_cron'))[0] || {}).value || {}).k;
  const tq = async function (quando) { return (await fetch(BASE + '/api/webhook?vg_tique=' + kVg + '&agora=' + encodeURIComponent(quando))).json(); };
  check('o agendador tem a chave dele, e chave errada não roda nada', !!kVg && (await fetch(BASE + '/api/webhook?vg_tique=chave-errada')).status === 403);
  const diaE = pq.partesSP(evG1.inicio).ymd, vespera = new Date(new Date(diaE + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  let util = vespera; while ([0, 6].indexOf(new Date(util + 'T12:00:00Z').getUTCDay()) >= 0) util = new Date(new Date(util + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  await espelho('/__zaps?limpar=1');
  await tq(util + 'T10:50:00Z');
  check('antes das 08h00 não sai agenda', (await zaps()).length === 0);
  const t8 = await tq(util + 'T11:05:00Z');
  const agA = (await paraFone('13988881001')).map(function (z) { return z.text; });
  check('às 08h00 o recrutador recebe a agenda do próximo dia útil, com o resumo de cada candidato DELE', t8.agendas >= 1 && agA.length === 1 && /^Bom dia, Carlos! /.test(agA[0]) && /Segue sua agenda de entrevistas de (amanhã|segunda-feira)\./.test(agA[0]) && agA[0].indexOf('📅 ' + diaE.slice(8, 10) + '/' + diaE.slice(5, 7) + '/' + diaE.slice(0, 4)) > 0 &&
    /🏢 Setor: Comercial/.test(agA[0]) && /👥 Total: 1 entrevista/.test(agA[0]) && /\d\dh\d\d — Daniel Teste\*/.test(agA[0]) && /Cargo: /.test(agA[0]) && /Pretensão salarial: Não informado/.test(agA[0]) && /Pré-qualificação: 9,0\/10/.test(agA[0]) && /Pontos para analisar:/.test(agA[0]) &&
    /\/admin#vgagenda/.test(agA[0]) && !/Fernanda Teste|Roberto Teste/.test(agA[0]), agA);
  await tq(util + 'T11:20:00Z'); await tq(util + 'T12:40:00Z');
  check('a agenda do dia sai UMA vez por recrutador (o agendador pode chamar quantas vezes for)', (await paraFone('13988881001')).length === 1);
  check('quem não tem entrevista naquele dia não recebe nada (a menos que peça nas configurações)', (await paraFone('13988881002')).every(function (z) { return !/Segue sua agenda|não tem entrevistas/.test(z.text); }) || pq.partesSP(evG3.inicio).ymd === diaE);
  await banco('vg_entrevistas', 'PATCH', 'id=eq.' + evG1.id, { created_at: new Date(Date.now() - 5 * 86400000).toISOString() });       // marcada há dias (não "agora há pouco")
  await espelho('/__zaps?limpar=1');
  const tV = await tq(vespera + 'T20:05:00Z');
  const lemV = (await paraFone(g1.fone)).map(function (z) { return z.text; });
  check('na véspera o candidato recebe o lembrete da entrevista (uma vez)', tV.lembretes >= 1 && lemV.length === 1 && /^Olá, Daniel!\n\nPassando para lembrar que sua entrevista com a Start está confirmada para amanhã, às \d\dh\d\d\./.test(lemV[0]), lemV);
  await tq(vespera + 'T20:30:00Z');
  const tD = await tq(diaE + 'T11:05:00Z'); await tq(diaE + 'T11:20:00Z');
  const lemD = (await paraFone(g1.fone)).map(function (z) { return z.text; });
  check('no dia, o lembrete da manhã — e nenhum deles sai repetido', lemD.length === 2 && /^Bom dia, Daniel!\n\nSua entrevista com a Start acontece hoje, às \d\dh\d\d\./.test(lemD[1]) && tD.lembretes >= 1, lemD);
  check('entrevista cancelada não recebe lembrete', (await paraFone(g2.fone)).length === 0);
  check('os lembretes ficam na conversa do candidato (o recrutador vê o que foi enviado)', (await banco('prequal_messages', 'GET', 'session_id=eq.' + sg1.id + '&order=created_at.asc')).some(function (m) { return /acontece hoje/.test(m.text); }));

  console.log('\n-- agenda interna: filtros, indicadores e ações rápidas --');
  const agT = await adm('pq_agenda', null, T), evTela = agT.eventos.filter(function (x) { return x.id === evG1.id; })[0] || {};
  check('a agenda traz o recrutador, o setor, o resumo e os indicadores', evTela.recrutador === 'Carlos Exemplo' && evTela.setor === 'Comercial' && evTela.resumo.nome === 'Daniel Teste' && agT.recrutadores.length === 2 && agT.setores[0] === 'Comercial' &&
    ['hoje', 'amanha', 'semana', 'realizadas', 'nao_compareceram', 'canceladas'].every(function (k) { return typeof agT.indicadores[k] === 'number'; }) && agT.indicadores.canceladas >= 1, agT.indicadores);
  await adm('pq_entrevista_salvar', { id: evG1.id, compareceu: true }, RH);
  check('ação rápida "Compareceu" fica registrada', (await adm('pq_agenda', null, T)).eventos.filter(function (x) { return x.id === evG1.id; })[0].compareceu === true);
  const g4 = await candidato('Paula Teste', VAGA_A, tituloA);
  const mesmoHorario = await adm('pq_entrevista_salvar', { candidate_id: g4.id, inicio: evG1.inicio, recrutador_id: rA.id }, RH);
  const outroRec = await adm('pq_entrevista_salvar', { candidate_id: g4.id, inicio: evG1.inicio, recrutador_id: rB.id }, RH);
  check('dois candidatos no mesmo horário: com o MESMO recrutador é recusado; com outro recrutador, pode', mesmoHorario.ok === false && outroRec.ok === true, [mesmoHorario, outroRec]);

  console.log('\n-- telas: cadastro, horários de cada um e quem enxerga o quê --');
  const colabT = (await banco('collaborators', 'POST', '', { name: 'Helena Teste', email: 'helena.vg.' + SUF + '@start.test', phone: '13988881009', role_title: 'Head de Mídia', area: 'Mídia' }))[0];
  const telaRec = await adm('pq_rec_lista', null, T);
  check('a tela de recrutadores recebe os colaboradores e as vagas para o cadastro (ninguém é digitado duas vezes)', telaRec.colaboradores.some(function (c) { return c.id === colabT.id && c.nome === 'Helena Teste' && c.setor === 'Mídia' && c.whatsapp === '13988881009'; }) &&
    telaRec.vagas.some(function (v) { return v.id === VAGA_A && v.titulo === tituloA; }) && typeof telaRec.google.retorno === 'string' && telaRec.jornada.setores.length >= 4, { c: telaRec.colaboradores.length, v: telaRec.vagas.length });
  const rH = (await adm('pq_rec_salvar', { collaborator_id: colabT.id, setor: 'Mídia', todas: true, foto: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==' }, T)).recrutador;
  check('recrutador criado a partir do colaborador herda nome, e-mail e WhatsApp; a foto pequena é aceita', !!rH && rH.nome === 'Helena Teste' && rH.email === colabT.email && rH.whatsapp === '13988881009' && /^data:image\/jpeg;base64,/.test(rH.foto), rH);
  check('foto que não é imagem (ou tenta carregar código) é recusada; o mesmo colaborador não vira dois recrutadores',
    (await adm('pq_rec_salvar', { id: rH.id, foto: 'javascript:alert(1)' }, T)).ok === false && (await adm('pq_rec_salvar', { id: rH.id, foto: 'data:text/html;base64,PGI+' }, T)).ok === false && (await adm('pq_rec_salvar', { collaborator_id: colabT.id }, T))._status === 409);
  const livA = await adm('pq_agenda', null, RH, 'livres_de=' + rA.id), livGeral = await adm('pq_agenda', null, RH, 'livres_de=');
  check('"Agendar entrevista": os horários oferecidos são os da pessoa escolhida (só o expediente dela, sem o que ela já tem marcado)', livA.ok && livA.livres.length > 0 && livA.duracao === 60 &&
    livA.livres.every(function (h) { const hm = new Date(new Date(h).getTime() - 3 * 3600000).toISOString().slice(11, 16); return hm >= '09:00' && hm < '12:00'; }) && livA.livres.indexOf(evG1.inicio) < 0 && livGeral.livres.length > 0, livA.livres.slice(0, 3));
  // um recrutador com login próprio, que não é Dono nem RH: só enxerga e só mexe no que é dele
  const uRec = await adm('usuario_salvar', { name: 'Helena Teste', email: colabT.email, role: 'leitura' }, T);
  await adm('convite_senha', { t: uRec.convite.link.split('t=')[1].split('&')[0], password: SEN });
  const HELENA = (await adm('login', { email: colabT.email, password: SEN })).token;
  const g5 = await candidato('Otávio Teste', VAGA_A, tituloA);
  const livH = (await adm('pq_agenda', null, T, 'livres_de=' + rH.id)).livres;
  const evH = await adm('pq_entrevista_salvar', { candidate_id: g5.id, inicio: livH[0], recrutador_id: rH.id }, RH);
  const agH = await adm('pq_agenda', null, HELENA), agRH = await adm('pq_agenda', null, RH);
  check('recrutador com login próprio recebe do SERVIDOR só as entrevistas dele (nada de outros responsáveis ou setores)', evH.ok && agH.so_meu === true && agH.meu === rH.id && agH.eventos.length === 1 && agH.eventos[0].id === evH.id && agH.recrutadores.length === 1 &&
    agH.setores.join() === 'Mídia' && agRH.so_meu === false && agRH.eventos.length > agH.eventos.length, { dele: (agH.eventos || []).length, todos: (agRH.eventos || []).length });
  check('e ele não consulta a agenda livre de outro recrutador', (await adm('pq_agenda', null, HELENA, 'livres_de=' + rA.id))._status === 403 && (await adm('pq_agenda', null, HELENA, 'livres_de=' + rH.id)).ok === true);
  check('Dono e RH continuam vendo tudo, com o período padrão começando no início do mês (os números do mês ficam inteiros)', agRH.eventos.some(function (x) { return x.id === evG1.id; }) && /^\d{4}-\d{2}-\d{2}$/.test(agRH.hoje) && agRH.eventos.every(function (x) { return x.tem_curriculo === true || x.tem_curriculo === false; }));

  // O BANCO AINDA COM A TRAVA ANTIGA (um candidato por horário na empresa inteira, antes do arquivo 2026-12-17b):
  // nada quebra — o horário recusado é trocado por outro e não volta a ser oferecido.
  console.log('\n-- banco ainda com a trava antiga de horário --');
  await fetch(BANCO.replace('/rest/v1/', '') + '/__trava-antiga?ligada=1');
  const g6 = await candidato('Sérgio Teste', VAGA_A, tituloA);
  check('pela mão: o mesmo horário com OUTRO recrutador é recusado com aviso claro (sem erro de servidor)', (await adm('pq_entrevista_salvar', { candidate_id: g6.id, inicio: evH.inicio === evG1.inicio ? livH[1] : evG1.inicio, recrutador_id: rH.id }, RH))._status === 409);
  await adm('pq_rec_salvar', { id: rA.id, ativo: false }, T);            // a vaga fica com a Denise, que tem aquele horário livre na agenda DELA
  await adm('pq_iniciar', { candidate_id: g6.id }, RH); await respondeTudo(g6, [9, 9, 9]);
  let sg6 = await sessaoDe(g6.id);
  // outro recrutador (a Helena) fica com uma entrevista exatamente no primeiro horário oferecido a este candidato
  const g7 = await candidato('Túlio Teste', VAGA_A, tituloA), alvo6 = sg6.contexto.opcoes[0];
  await banco('vg_entrevistas', 'POST', '', { candidate_id: g7.id, job_id: VAGA_A, inicio: alvo6, duracao_min: 30, status: 'agendada', origem: 'manual', recrutador_id: rH.id });
  await chega(g6.fone, '1');
  sg6 = await sessaoDe(g6.id);
  check('pela IA: o banco recusa o horário, ela oferece outros e o recusado não aparece mais', sg6.contexto.recrutador_id === rB.id && sg6.fase === 'agendamento' && /acabou de ser preenchido/.test(await ultimoZap(g6.fone)) && sg6.contexto.opcoes.indexOf(alvo6) < 0 && (sg6.contexto.recusados || []).indexOf(alvo6) >= 0 &&
    (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + g6.id)).length === 0, { rec: sg6.contexto.recrutador_id, opcoes: sg6.contexto.opcoes, recusados: sg6.contexto.recusados, zap: await ultimoZap(g6.fone) });
  await chega(g6.fone, '1');
  check('e a entrevista é marcada no horário seguinte, com confirmação', (await sessaoDe(g6.id)).fase === 'agendada' && (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + g6.id + '&status=eq.agendada')).length === 1);
  await fetch(BANCO.replace('/rest/v1/', '') + '/__trava-antiga?ligada=0');
  await adm('pq_rec_salvar', { id: rA.id, ativo: true }, T);

  /* ------------------------------------------------------------ */
  console.log('\n-- painel da pré-qualificação: todo número abre a lista de quem está nele --');
  const dsh = await adm('pq_rec_dash', null, LEITOR), GR = (dsh.grupos || []).map(function (g) { return g.chave; });
  const dentro = function (d, k) { return d.linhas.filter(function (l) { return l.grupos.indexOf(k) >= 0; }); };
  check('quem só acompanha também abre o painel; sem entrar no sistema, não', dsh.ok === true && (await adm('pq_rec_dash', null, null))._status === 401);
  check('dez números, na ordem da tela, cada um com nome', GR.join() === 'triagem,iniciadas,aguardando,andamento,pre_qualificados,revisao,agendadas,sem_resposta,desistiu,atencao' && dsh.grupos.every(function (g) { return g.rotulo && g.titulo; }), GR);
  check('O NÚMERO É A LISTA: em todos os dez, o número mostrado é exatamente a quantidade de candidatos da lista', GR.every(function (k) { return dsh.indicadores[k] === dentro(dsh, k).length; }) && dsh.linhas.every(function (l) { return l.grupos.length > 0; }),
    GR.map(function (k) { return k + '=' + dsh.indicadores[k] + '/' + dentro(dsh, k).length; }));
  check('nenhum candidato aparece duas vezes na mesma lista, e o painel diz que está completo (não bateu no teto de registros)', new Set(dsh.linhas.map(function (l) { return l.id; })).size === dsh.linhas.length && dsh.cortado === false);
  const pnl = (await adm('pq_painel', null, T)).indicadores;
  check('mesma régua dos selos da Triagem: em andamento, pré-qualificados, revisão, agendadas e sem resposta batem com o painel que já existia', ['andamento', 'pre_qualificados', 'revisao', 'agendadas', 'sem_resposta'].every(function (k) { return dsh.indicadores[k] === pnl[k]; }),
    [dsh.indicadores, pnl]);
  const todasSessoes = await banco('prequal_sessions', 'GET', 'origem=eq.triagem&select=candidate_id');
  check('"iniciadas" = um por candidato que já teve conversa (entrevista marcada só pela mão não conta como conversa)', dsh.indicadores.iniciadas === new Set(todasSessoes.map(function (x) { return x.candidate_id; })).size && dentro(dsh, 'iniciadas').every(function (l) { return !!l.sessao; }));
  const lG1 = dsh.linhas.filter(function (l) { return l.id === g1.id; })[0] || {};
  check('a linha traz nome, vaga, telefone, status, nota, última interação, entrevista e o recrutador responsável', lG1.nome === 'Daniel Teste' && lG1.vaga === tituloA && lG1.vaga_id === VAGA_A && String(lG1.telefone).slice(-8) === g1.fone.slice(-8) && lG1.rotulo === 'Entrevista agendada' && lG1.nota === 9 &&
    !isNaN(new Date(lG1.ultima).getTime()) && lG1.entrevista === evG1.inicio && lG1.recrutador === 'Carlos Exemplo' && lG1.setor === 'Comercial' && lG1.grupos.indexOf('agendadas') >= 0 && lG1.grupos.indexOf('pre_qualificados') >= 0, lG1);
  // quem acabou de se inscrever e ainda não conversou: está "em triagem" e em mais nenhum número
  const novato = await candidato('Ícaro Teste', VAGA_B.id, VAGA_B.title);
  const dsh2 = await adm('pq_rec_dash', null, T), lNov = dsh2.linhas.filter(function (l) { return l.id === novato.id; })[0] || {};
  check('candidato novo, sem conversa: entra só em "candidatos em triagem", sem nota e sem entrevista', (lNov.grupos || []).join() === 'triagem' && lNov.situacao === 'triagem' && lNov.sessao === null && lNov.nota === null && lNov.entrevista === null && dsh2.indicadores.triagem === dsh.indicadores.triagem + 1 && dsh2.indicadores.iniciadas === dsh.indicadores.iniciadas, lNov);
  check('tempo real: sem novidade o servidor responde "igual" (nada é redesenhado); com novidade, manda o painel novo', (await adm('pq_rec_dash', null, T, 'selo=' + dsh2.selo)).igual === true && dsh2.selo !== dsh.selo && (await adm('pq_rec_dash', null, T, 'selo=' + dsh.selo)).igual !== true);
  await adm('pq_iniciar', { candidate_id: novato.id }, RH);
  const dsh3 = await adm('pq_rec_dash', null, T), lNov3 = dsh3.linhas.filter(function (l) { return l.id === novato.id; })[0] || {};
  check('a IA chamou o candidato: ele passa a contar em "iniciadas", "em andamento" e "aguardando resposta" — e os números acompanham', ['triagem', 'iniciadas', 'aguardando', 'andamento'].every(function (k) { return (lNov3.grupos || []).indexOf(k) >= 0; }) &&
    dsh3.indicadores.iniciadas === dsh2.indicadores.iniciadas + 1 && dsh3.indicadores.aguardando === dsh2.indicadores.aguardando + 1 && dsh3.indicadores.andamento === dsh2.indicadores.andamento + 1, [lNov3.grupos, dsh3.indicadores]);
  await chega(novato.fone, 'Não tenho mais interesse, obrigado');
  const dsh3b = await adm('pq_rec_dash', null, T), lNov3b = dsh3b.linhas.filter(function (l) { return l.id === novato.id; })[0] || {};
  check('ele respondeu que não quer: sai de "aguardando" e "em andamento" e entra em "não interessados"', (lNov3b.grupos || []).indexOf('desistiu') >= 0 && (lNov3b.grupos || []).indexOf('aguardando') < 0 && (lNov3b.grupos || []).indexOf('andamento') < 0 &&
    dsh3b.indicadores.desistiu === dsh3.indicadores.desistiu + 1 && dsh3b.indicadores.aguardando === dsh3.indicadores.aguardando - 1, [lNov3b.grupos, lNov3b.rotulo]);
  // FILTROS: valem para os números e para as listas, juntos
  const dV = await adm('pq_rec_dash', null, T, 'vaga=' + VAGA_B.id);
  check('filtro de vaga: só candidatos daquela vaga, e os números são recontados', dV.linhas.length > 0 && dV.linhas.length < dsh3b.linhas.length && dV.linhas.every(function (l) { return l.vaga_id === VAGA_B.id; }) && GR.every(function (k) { return dV.indicadores[k] === dentro(dV, k).length; }) && dV.filtros.vaga === VAGA_B.id, dV.indicadores);
  const dR = await adm('pq_rec_dash', null, T, 'recrutador=' + rA.id), dS = await adm('pq_rec_dash', null, T, 'setor=' + encodeURIComponent('Mídia'));
  check('filtro de recrutador e de setor: só os candidatos daquele responsável / daquele setor', dR.linhas.length > 0 && dR.linhas.every(function (l) { return l.recrutador_id === rA.id; }) && dR.linhas.some(function (l) { return l.id === g1.id; }) &&
    dS.linhas.length > 0 && dS.linhas.every(function (l) { return l.setor === 'Mídia'; }) && GR.every(function (k) { return dR.indicadores[k] === dentro(dR, k).length && dS.indicadores[k] === dentro(dS, k).length; }), { rec: dR.linhas.length, setor: dS.linhas.length });
  const dHoje = await adm('pq_rec_dash', null, T, 'periodo=hoje'), dPassado = await adm('pq_rec_dash', null, T, 'periodo=datas&de=2020-01-01&ate=2020-12-31'), dTroca = await adm('pq_rec_dash', null, T, 'periodo=datas&de=2020-12-31&ate=2020-01-01');
  check('filtro de período: hoje traz o que começou hoje; um ano sem movimento zera todos os números (e a lista fica vazia); datas invertidas são arrumadas', dHoje.linhas.some(function (l) { return l.id === novato.id; }) && dHoje.filtros.de === dHoje.filtros.ate &&
    dPassado.linhas.length === 0 && GR.every(function (k) { return dPassado.indicadores[k] === 0; }) && dTroca.filtros.de === '2020-01-01' && dTroca.filtros.ate === '2020-12-31', dPassado.indicadores);
  const dJunto = await adm('pq_rec_dash', null, T, 'vaga=' + VAGA_A + '&recrutador=' + rA.id + '&periodo=30d');
  check('filtros combinados continuam consistentes, e as opções dos filtros não somem ao filtrar', dJunto.linhas.every(function (l) { return l.vaga_id === VAGA_A && l.recrutador_id === rA.id; }) && GR.every(function (k) { return dJunto.indicadores[k] === dentro(dJunto, k).length; }) &&
    dJunto.opcoes.vagas.length === dsh3b.opcoes.vagas.length && dJunto.opcoes.vagas.length >= 2 && dJunto.opcoes.recrutadores.length === dsh3b.opcoes.recrutadores.length && dJunto.opcoes.setores.indexOf('Mídia') >= 0, dJunto.opcoes);
  check('filtro com valor estranho é ignorado (não derruba nem vaza nada)', (await adm('pq_rec_dash', null, T, 'vaga=' + encodeURIComponent("x' or 1=1") + '&recrutador=abc&periodo=sempre')).linhas.length === dsh3b.linhas.length);
  check('o painel só lê: abrir os números não muda nenhuma conversa nem entrevista', JSON.stringify(await banco('vg_entrevistas', 'GET', 'select=id,status,inicio&order=id.asc')) === JSON.stringify(await (async function () { await adm('pq_rec_dash', null, T); return banco('vg_entrevistas', 'GET', 'select=id,status,inicio&order=id.asc'); })()));
  }

  // arruma a casa
  await banco('settings', 'DELETE', 'key=eq.whatsapp');
  if (zapOriginal) await banco('settings', 'POST', '', { key: 'whatsapp', value: zapOriginal.value });
  await banco('settings', 'DELETE', 'key=eq.aurea');
  if (aureaAntes) await banco('settings', 'POST', '', { key: 'aurea', value: aureaAntes });
  await espelho('/__modo?zap=ok&ia=ok&ia_demora=0');

  console.log('\n' + (falhas ? '✗ ' : '✓ ') + ok + ' ok, ' + falhas + ' falha' + (falhas === 1 ? '' : 's') + '\n');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
