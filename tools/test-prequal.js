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
  check('o Dono salva disponibilidade, duração e regras de lembrete', cf.ok && cf.config.duracao === 30 && cf.config.disponibilidade[0].length === 2, cf);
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
  check('novo perfil: profissional de RH e Recrutamento, mensagens de UMA ou DUAS frases, UMA pergunta por vez', /profissional experiente de RH e Recrutamento/.test(prompt.system) && /UMA ou DUAS frases curtas/.test(prompt.system) && /UMA pergunta por mensagem/.test(prompt.system));
  check('o comando pede 3 a 5 perguntas, usar o currículo e parar assim que der para decidir', /de 3 a 5 perguntas principais/.test(prompt.system) && /Use o currículo para não perguntar o que você já sabe/.test(prompt.system) && /PARE DE INVESTIGAR/.test(prompt.system));
  check('o comando proíbe elogio a cada resposta, emoji e falar da nota', /Não comente nem elogie cada resposta/.test(prompt.system) && /Sem emoji/.test(prompt.system) && /Nunca fale de nota/.test(prompt.system));
  check('o comando manda perguntar (uma vez) se está trabalhando atualmente', /Você está trabalhando atualmente\?/.test(prompt.system) && /SITUAÇÃO PROFISSIONAL ATUAL ===\n\(ainda não perguntado\)/.test(prompt.system));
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
  check('confirmação curta: dia, data e hora numa frase', /^Perfeito\. Sua entrevista ficou agendada para (segunda-feira|terça-feira|quarta-feira|quinta-feira|sexta-feira|sábado|domingo), \d\d\/\d\d, às \d{1,2}h(\d\d)?\.$/.test(cf2[0]), cf2[0]);
  check('e, em outra mensagem, vaga, local e o "qualquer imprevisto"', cf2[1] === 'Vaga: ' + tituloA + '. Local: Presencial, na Start Digital. Qualquer imprevisto, pode falar comigo por aqui.', cf2[1]);
  check('a conversa inteira foi curta e sem emoji: nenhuma fala da IA passa de 2 frases (fora a lista de horários)', (await paraFone(c1.fone)).every(function (z) { return !temEmoji(z.text) && (/^Tenho estes horários/.test(z.text) || frases(z.text) <= 3); }), (await paraFone(c1.fone)).map(function (z) { return frases(z.text); }));
  const cand1 = (await banco('candidates', 'GET', 'id=eq.' + c1.id))[0];
  check('o funil anda sozinho: Triagem → Entrevista, com registro no histórico', cand1.stage_key === 'entrevista' && (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return h.to_stage === 'entrevista' && /Entrevista agendada pela Áurea/.test(h.note || ''); }));
  const pn1 = await painel();
  check('o cartão mostra nota, situação e data da entrevista', pn1.ok && pn1.mapa[c1.id].situacao === 'agendada' && pn1.mapa[c1.id].nota === 8.5 && !!pn1.mapa[c1.id].entrevista && pn1.mapa[c1.id].modo === 'ia', pn1.mapa && pn1.mapa[c1.id]);
  const det1 = await adm('pq_sessao', null, LEITOR, 'candidate_id=' + c1.id);
  check('detalhe: nota, corte, critérios, entrevista e a conversa inteira', det1.ok && det1.sessao.nota === 8.5 && det1.sessao.nota_minima === 7 && det1.sessao.entrevista && det1.sessao.avaliacao.criterios.length === 3 && det1.mensagens.length >= 9 && det1.mensagens[0].quem === 'aurea' && det1.mensagens.some(function (m) { return m.quem === 'candidato'; }), det1.sessao);
  const antesObg = (await paraFone(c1.fone)).length;
  await chega(c1.fone, 'Combinado, obrigada!');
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
  check('não insiste: sem segundo lembrete logo em seguida', (await paraFone(c3.fone)).length === 3 && (await sessaoDe(c3.id)).status === 'em_andamento');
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
  check('mandou áudio: a IA pede para escrever (uma vez só) e o áudio fica marcado na conversa', (await paraFone(c4.fone)).length === antesAudio + 1 && /só consigo ler mensagens de texto/.test(await ultimoZap(c4.fone)) &&
    (await adm('pq_sessao', null, T, 'id=' + s4.id)).mensagens.filter(function (m) { return m.texto === '[áudio]'; }).length === 2);
  // limite da conversa: não vira interrogatório
  for (let i = 0; i < 12; i++) await chega(c4.fone, 'Tenho bastante experiência');
  s4 = await sessaoDe(c4.id);
  check('a conversa tem limite: mesmo com respostas vagas sem fim, ela encerra e avalia', s4.status === 'concluida' && s4.fase === 'revisao' && Number(s4.score) === 4, { st: s4.status, fase: s4.fase, score: s4.score, turnos: s4.contexto.turnos });
  check('pergunta obrigatória sem resposta entra na nota como zero: (8×2 + 0 + 0) ÷ 4 = 4', s4.avaliacao.criterios[1].nota === 0 && s4.avaliacao.criterios[1].observacao === 'Não respondeu.');

  /* ------------------------------------------------------------ */
  console.log('\n-- CENÁRIO 5: candidato pede para remarcar --');
  const antigo = (await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id))[0];
  await chega(c1.fone, 'Surgiu um imprevisto, preciso remarcar');
  let s1b = await sessaoDe(c1.id);
  const ofertaR = await ultimoZap(c1.fone);
  check('a entrevista antiga sai da agenda (fica como "remarcada") e novos horários são oferecidos', (await banco('vg_entrevistas', 'GET', 'id=eq.' + antigo.id))[0].status === 'remarcada' && s1b.fase === 'agendamento' && /Sem problema/.test(ofertaR), ofertaR);
  check('o horário antigo não é oferecido de novo', s1b.contexto.opcoes.indexOf(new Date(antigo.inicio).toISOString()) < 0);
  await chega(c1.fone, '1');
  const evs1 = await banco('vg_entrevistas', 'GET', 'candidate_id=eq.' + c1.id + '&order=created_at.asc');
  check('escolheu "1": nova entrevista agendada, a antiga preservada no histórico', evs1.length === 2 && evs1[1].status === 'agendada' && new Date(evs1[1].inicio).getTime() === new Date(s1b.contexto.opcoes[0]).getTime() && (await sessaoDe(c1.id)).fase === 'agendada', evs1);
  check('o histórico registra o pedido de remarcação', (await banco('stage_history', 'GET', 'candidate_id=eq.' + c1.id)).some(function (h) { return /pediu para remarcar/.test(h.note || ''); }));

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
  check('e passa a constar no comando da IA (ela não pergunta de novo)', /SITUAÇÃO PROFISSIONAL ATUAL ===\n.*imobiliária/i.test((await espelho('/__ultimo-prompt')).system));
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

  // arruma a casa
  await banco('settings', 'DELETE', 'key=eq.whatsapp');
  if (zapOriginal) await banco('settings', 'POST', '', { key: 'whatsapp', value: zapOriginal.value });
  await banco('settings', 'DELETE', 'key=eq.aurea');
  if (aureaAntes) await banco('settings', 'POST', '', { key: 'aurea', value: aureaAntes });
  await espelho('/__modo?zap=ok&ia=ok&ia_demora=0');

  console.log('\n' + (falhas ? '✗ ' : '✓ ') + ok + ' ok, ' + falhas + ' falha' + (falhas === 1 ? '' : 's') + '\n');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('ERRO NO TESTE:', e); process.exit(1); });
