// ============================================================
// PAPEIS E PERMISSOES DO PAINEL
//
// Sao quatro papeis, do mais para o menos poderoso:
//
//   dono       — faz tudo, inclusive criar e remover usuarios
//   rh         — cuida do processo inteiro: candidatos, time, avisos,
//                aulas, quiz, mensagens e ajustes. Nao mexe em usuarios.
//   avaliador  — ve os candidatos e corrige o quiz. Nao envia mensagem
//                nem muda configuracao.
//   leitura    — so olha. Nao muda nada.
//
// A regra vale no SERVIDOR. Esconder botao na tela e so gentileza —
// quem manda e esta lista.
// ============================================================
'use strict';

const PAPEIS = ['dono', 'rh', 'avaliador', 'leitura'];

const NOMES = {
  dono: 'Dono',
  rh: 'RH',
  avaliador: 'Avaliador',
  leitura: 'Leitura'
};

const DESCRICOES = {
  dono: 'Faz tudo, inclusive criar e remover usuários do painel.',
  rh: 'Cuida do processo inteiro: candidatos, time, avisos, aulas e ajustes.',
  avaliador: 'Vê os candidatos e corrige o quiz. Não envia mensagem nem muda configuração.',
  leitura: 'Só acompanha. Não altera nada.'
};

// O que cada papel PODE fazer, por area.
// ver = enxergar a tela. mexer = alterar/criar/excluir. enviar = disparar mensagem.
//
// comercial_gerir = cadastrar participante e ver a simulacao dos OUTROS.
// Quem nao tem isso ainda pode usar o modulo, mas so a propria carteira —
// e quem decide isso e o api/comercial.js, olhando o dono do registro.
// Papel sozinho nao resolve aqui: dois usuarios com o mesmo papel "leitura"
// podem ser SDRs diferentes, cada um com os seus leads.
const PODE = {
  dono:      { ver: '*', mexer: '*', enviar: true, usuarios: true, ajustes: true,
               financeiro: true, financeiro_mexer: true, comercial_gerir: true },
  rh:        { ver: '*', mexer: '*', enviar: true, usuarios: false, ajustes: true,
               financeiro: true, financeiro_mexer: true, comercial_gerir: true },
  avaliador: {
    ver: ['dashboard', 'candidatos', 'quiz', 'aulas', 'time'],
    mexer: ['quiz_nota', 'candidato_nota'],
    enviar: false, usuarios: false, ajustes: false,
    financeiro: false, financeiro_mexer: false, comercial_gerir: false
  },
  // Leitura ve quase tudo, mas dinheiro nao. Valor de contrato e
  // telefone de cliente nao sao coisa de "so olhar".
  leitura:   { ver: '*', mexer: [], enviar: false, usuarios: false, ajustes: false,
               financeiro: false, financeiro_mexer: false, comercial_gerir: false }
};

// Cada acao da API declara o que exige.
// Quem nao esta nesta lista cai na regra padrao: precisa de "mexer".
const ACOES = {
  // --- so olhar ---
  board: 'ver', candidate: 'ver', archived: 'ver', dashboard: 'ver',
  candidates_list: 'ver', logs: 'ver', content: 'ver', quiz_admin: 'ver',
  disc_admin: 'ver', templates: 'ver', settings: 'ver', preview: 'ver',
  team: 'ver', prequal: 'ver', aurea: 'ver', aurea_session: 'ver',
  broadcast_info: 'ver', broadcast_preview: 'ver', dica_senha: 'livre',
  login: 'livre', logout_todos: 'livre', usuarios_eu: 'livre',
  aparencia_salvar: 'livre',
  sms_rotas: 'ver', sms_entregas: 'ver', wa_status: 'ver', wa_estado: 'ver',

  // --- PRÉ-QUALIFICAÇÃO INTELIGENTE (Vagas) ---
  // olhar: todo mundo que vê a Triagem. Operar (iniciar, assumir a
  // conversa, agendar): quem pode disparar mensagem. Configurar
  // (perguntas, nota de corte, agenda, número): só o Dono — essa parte
  // é conferida dentro do api/_lib/prequal.js.
  pq_painel: 'ver', pq_sessao: 'ver', pq_vagas: 'ver', pq_vaga: 'ver', pq_config: 'ver', pq_agenda: 'ver',
  pq_iniciar: 'enviar', pq_reenviar: 'enviar', pq_assumir: 'enviar', pq_enviar: 'enviar',
  pq_revisar: 'enviar', pq_encerrar: 'enviar', pq_entrevista_salvar: 'enviar',
  pq_vaga_salvar: 'ajustes', pq_config_salvar: 'ajustes', pq_whats_salvar: 'ajustes', pq_whats_conectar: 'ajustes',
  // recrutadores, jornada do candidato, Mídia Kit e Google Calendar (quem configura é o Dono: conferido em _lib/vg-recrutadores.js)
  pq_rec_lista: 'ver', pq_rec_dash: 'ver', pq_jornada: 'ver', pq_rec_salvar: 'ajustes', pq_rec_agenda: 'ajustes', pq_jornada_salvar: 'ajustes',
  pq_kit_enviar: 'ajustes', pq_kit_link: 'ajustes', pq_kit_ok: 'ajustes', pq_kit_remover: 'ajustes', pq_google_link: 'ajustes', pq_google_desligar: 'ajustes',

  // --- PROSPECÇÃO: o nível (Dono, RH, Leitura…) só abre a porta. Quem pode o quê lá
  //     dentro é marcado pessoa por pessoa e conferido em _lib/prospeccao.js, pedido por pedido.
  pr_eu: 'ver', pr_leads: 'ver', pr_quadro: 'ver', pr_lead: 'ver', pr_listas: 'ver', pr_bloqueio: 'ver', pr_segmentos: 'ver',
  pr_lead_salvar: 'ver', pr_lead_mover: 'ver', pr_lead_nota: 'ver', pr_bloquear: 'ver', pr_desbloquear: 'ver',
  pr_lista_criar: 'ver', pr_lista_fechar: 'ver', pr_importar: 'ver', pr_reaproveitar: 'ver', pr_lista_apagar: 'ver', pr_lista_tirar: 'ver',
  pr_segmento_salvar: 'ver', pr_exportar: 'ver', pr_acessos: 'ver', pr_acessos_salvar: 'ver',
  pr_ag_lista: 'ver', pr_ag_painel: 'ver', pr_ag_detalhe: 'ver', pr_ag_fotos: 'ver', pr_ag_closers: 'ver', pr_ag_numeros: 'ver', pr_ag_agendar: 'ver', pr_ag_remarcar: 'ver', pr_ag_cancelar: 'ver',
  pr_ag_config_salvar: 'ver', pr_ag_google_link: 'ver', pr_ag_google_desligar: 'ver',
  pr_maps_info: 'ver', pr_maps_iniciar: 'ver', pr_maps_estado: 'ver', pr_maps_cancelar: 'ver',
  // --- AGENTES DE IA: olhar é 'ver' (e, lá dentro, só Dono e RH entram); o resto cai na regra padrão ("mexer").
  //     Conectar número e mudar as regras é só do Dono: conferido em _lib/ia-agentes.js.
  ia_atd_painel: 'ver', ia_atd_pedido: 'ver', ia_atd_grupo: 'ver', ia_atd_sala: 'ver',
  ia_time: 'ver', ia_fotos: 'ver', ia_agente: 'ver', ia_clientes: 'ver', ia_cliente: 'ver', ia_operacao: 'ver', ia_grupos: 'ver', ia_material_abrir: 'ver', ia_wa_estado: 'ver',
  pr_wa_lista: 'ver', pr_wa_estado: 'ver', pr_wa_criar: 'ver', pr_wa_qr: 'ver', pr_wa_salvar: 'ver', pr_wa_desconectar: 'ver', pr_wa_remover: 'ver', pr_wa_testar: 'ver',

  // --- correcao do quiz: o avaliador pode ---
  grade_attempt: 'quiz_nota',
  update_candidate: 'candidato_nota',

  // --- disparo de mensagem ---
  send: 'enviar', broadcast_send: 'enviar', aviso_imagem: 'enviar', sms_teste: 'enviar',
  wa_teste: 'enviar', aurea_start: 'enviar', import_candidates: 'enviar',

  // --- configuracao pesada ---
  settings_save: 'ajustes', aurea_config_save: 'ajustes', wa_conectar: 'ajustes',
  wa_recriar: 'ajustes', wa_limpar: 'ajustes', wa_desconectar: 'ajustes',
  wa_webhook: 'ajustes', wa_qr: 'ajustes', wa_diagnostico: 'ajustes',
  wa_servidor: 'ajustes', wa_servidor_salvar: 'ajustes',

  // --- gestao de usuarios: so o dono ---
  usuarios: 'usuarios', usuario_salvar: 'usuarios', usuario_excluir: 'usuarios',
  usuario_senha: 'usuarios', auditoria: 'usuarios',
  // convite de colaborador: gerar, renovar e cancelar e gestao de
  // usuarios, entao segue a mesma tranca (so o Dono).
  cv_criar: 'usuarios', cv_renovar: 'usuarios', cv_cancelar: 'usuarios',
  vagas: 'ver', vaga_salvar: 'mexer', vaga_excluir: 'mexer', vaga_ordem: 'mexer',
  curriculo_link: 'ver',

  // --- financeiro: so quem cuida do dinheiro ---
  fin_lista: 'financeiro', fin_resumo: 'financeiro', fin_relatorio: 'financeiro',
  fin_salvar: 'financeiro_mexer', fin_excluir: 'financeiro_mexer',
  fin_importar: 'financeiro_mexer', fin_virada: 'financeiro', fin_dre: 'financeiro',
  fc_lista: 'financeiro', fc_ficha: 'financeiro', fc_salvar: 'financeiro_mexer',
  fg_lista: 'financeiro', fg_salvar: 'financeiro_mexer', fg_excluir: 'financeiro_mexer',

  // --- OPERACAO: a carteira de trafego por gestor ---
  // (nova Operação) olhar: quem tem o módulo. O que cada um ENXERGA — a
  // própria carteira, a equipe ou tudo — e quem vê valores em dinheiro
  // é decidido dentro do api/operacao.js, pela hierarquia.
  op_base: 'ver', op_painel: 'ver', op_detalhe: 'ver', op_gestores: 'ver', op_gestor: 'ver', op_lideres: 'ver',
  op_capacidade: 'ver', op_head: 'ver', op_cliente: 'ver', op_clientes: 'ver', op_disponiveis: 'ver',
  op_renovacoes: 'ver', op_churn: 'ver', op_riscos: 'ver', op_fechamentos: 'ver',
  ob_lista: 'ver', ob_salvar: 'mexer', ob_mover: 'mexer',
  ag_lista: 'ver', ag_salvar: 'mexer', ag_status: 'mexer', ag_excluir: 'mexer',
  ag_google_status: 'ver', ag_google_ligar: 'ajustes',
  ag_google_desligar: 'ajustes', ag_google_sync: 'mexer',
  op_gestor_salvar: 'mexer', op_gestor_excluir: 'mexer', op_cliente_salvar: 'mexer',
  op_cliente_excluir: 'mexer', op_movimentar: 'mexer',
  op_equipe_salvar: 'ajustes', op_equipe_excluir: 'ajustes', op_config_salvar: 'ajustes', op_importar: 'mexer', op_upsell: 'mexer',
  op_renovacao_salvar: 'mexer', op_cancelamento_salvar: 'mexer', op_risco_salvar: 'mexer',
  op_plano_salvar: 'mexer', op_fechamento_salvar: 'mexer',

  // --- START PLAY: a roleta. Ver o historico e coisa de quem cuida
  // do time; mexer nos premios tambem. Giro em si nao passa por aqui:
  // a pagina do colaborador e publica, sem login.
  pl_painel: 'ver', pl_historico: 'ver',
  pl_premio_salvar: 'mexer', pl_ordem: 'mexer',

  // --- COMERCIAL / SIMULACOES ---
  // Marcadas como 'livre' DE PROPOSITO, e nao por descuido: 'livre' aqui
  // quer dizer "o papel sozinho nao decide". A porta ja exigiu um cracha
  // valido antes de chegar neste ponto; quem decide o que a pessoa ve e
  // o que ela pode mexer e o api/comercial.js, que olha de quem e o
  // registro. Um SDR mexe na carteira dele e em mais nenhuma.
  // GAMIFICACAO COMERCIAL: a porta e livre de nivel porque quem decide
  // e o lugar da pessoa na equipe (closer, SDR ou gestor), conferido
  // dentro do api/comercial.js. O modulo Comercial continua valendo.
  gm_eu: 'livre', gm_placar: 'livre', gm_fotos: 'livre', gm_dash: 'livre',
  gm_disponibilidade: 'livre', gm_agendar: 'livre', gm_reagendar: 'livre',
  gm_reuniao_status: 'livre', gm_venda_salvar: 'livre', gm_venda_excluir: 'livre',
  gm_equipe: 'livre', gm_membro_salvar: 'livre', gm_config: 'livre',
  // CONTRATOS: quem pode o que e decidido dentro do api/comercial.js
  // (closer ve os seus, gestor ve todos, signatario interno ve o que assina).
  ct_eu: 'livre', ct_lista: 'livre', ct_detalhe: 'livre', ct_pdf: 'livre', ct_formulario: 'livre',
  ct_gerar: 'livre', ct_reenviar: 'livre', ct_cancelar: 'livre', ct_assinar_interno: 'livre',
  ct_minha_assinatura: 'livre', ct_autorizar: 'livre', ct_revogar: 'livre',
  ct_admin: 'livre', ct_modelo_salvar: 'livre', ct_signatario_salvar: 'livre', ct_config: 'livre',
  ct_cnpj: 'livre', ct_bonus_salvar: 'livre',
  ct_docx: 'livre', ct_link: 'livre', ct_previa: 'livre', ct_modelo_texto: 'livre',
  ct_regua: 'livre', ct_desenho: 'livre', ct_minha_visual: 'livre',
  cm_participantes: 'livre', cm_painel: 'livre', cm_dashboard: 'livre',
  cm_lead_salvar: 'livre', cm_lead_campo: 'livre', cm_lead_excluir: 'livre',
  cm_participante_salvar: 'comercial_gerir',
  cm_participante_excluir: 'comercial_gerir',
  cm_usuarios: 'comercial_gerir',
  // Black Week Start (api/blackweek.js): leads da landing page tem
  // nome, telefone e e-mail de gente de verdade — so quem gere o comercial.
  cm_bw_leads: 'comercial_gerir', cm_bw_config: 'comercial_gerir',
  cm_bw_lead_status: 'comercial_gerir', cm_bw_reenviar: 'comercial_gerir',

  // --- META EM TEMPO REAL ---
  // O placar entra dinheiro de verdade, entao usa a MESMA tranca do
  // Financeiro, que e onde dinheiro ja mora. Nao inventamos papel
  // novo: 'financeiro' e 'financeiro_mexer' hoje sao true so para
  // Dono e RH, que e exatamente quem o Clovis escolheu para lancar.
  // Se um dia nascer o papel "Comercial", ele herda isto sozinho.
  //
  // mt_tv NAO esta nesta lista de proposito: a tela da televisao nao
  // tem login nenhum, ela entra por um codigo secreto e e conferida
  // antes da porta, dentro do api/comercial.js.
  mt_placar: 'financeiro',
  mt_lista: 'financeiro',
  mt_salvar: 'financeiro_mexer',
  mt_excluir: 'financeiro_mexer',
  mt_config: 'financeiro_mexer',

  // --- Space Colaborador: libera dinheiro de verdade, mesma tranca ---
  sp_painel: 'financeiro',
  sp_voucher_salvar: 'financeiro_mexer', sp_liberar: 'financeiro_mexer',
  sp_cancelar: 'financeiro_mexer', sp_conferir: 'financeiro_mexer',
  sp_config_save: 'financeiro_mexer'
};

/* ============================================================
   MODULOS — o que cada USUARIO pode acessar

   Ate aqui existia uma pergunta so: "este NIVEL pode fazer isto?".
   Agora existem duas, e as duas precisam dizer sim:

     1. o NIVEL permite a acao?        (dono, rh, avaliador, leitura)
     2. o MODULO esta liberado para esta pessoa?

   O nivel diz O QUE a pessoa pode fazer (so olhar, alterar, mexer
   em dinheiro). O modulo diz ONDE. Um colaborador do Comercial pode
   ter nivel para alterar e, mesmo assim, nao enxergar o Financeiro.

   A lista abaixo e o espelho do menu lateral: cada modulo e um
   grupo do menu, com as mesmas abas. Um teste confere que toda aba
   do menu e toda acao da API pertencem a algum modulo — assim, quem
   criar uma tela nova e esquecer de dizer de qual modulo ela e nao
   consegue passar despercebido.

   modulos = null  ->  sem restricao (vale so o nivel). E como todos
                       os usuarios que ja existiam continuam.
   modulos = [...]  -> so os modulos da lista.
   Dono             -> sempre tudo. Restringir o Dono criaria o risco
                       de ninguem mais conseguir abrir Usuarios para
                       desfazer a restricao.
   ============================================================ */
const MODULOS = [
  { chave: 'vagas', nome: 'Vagas', grupo: 'principal',
    abas: ['dashboard', 'vagas', 'triagem', 'candidatos', 'vgprequal', 'vgagenda', 'vgrecrut'] },
  { chave: 'automacao', nome: 'Automação', grupo: 'automacao',
    abas: ['prequalificacao', 'aurea', 'preonboarding'] },
  { chave: 'colaboradores', nome: 'Colaboradores', grupo: 'time',
    abas: ['colaboradores', 'avisos', 'space', 'play'] },
  { chave: 'operacao', nome: 'Operação', grupo: 'operacao',
    abas: ['opdash', 'opgestores', 'oplider', 'ophead', 'oprenov', 'opchurn', 'oprisco', 'opcap', 'opfecha', 'oponboarding', 'opagenda'] },
  { chave: 'comercial', nome: 'Comercial', grupo: 'comercial',
    abas: ['gamificacao', 'cmleads', 'cmagenda', 'cmatendimento', 'cmsimulacoes', 'cmblackfriday', 'meta', 'metagerente', 'contratos'] },
  { chave: 'prospeccao', nome: 'Prospecção', grupo: 'prospeccao',
    abas: ['prleads', 'prdisparos', 'pragenda'] },
  { chave: 'agentes', nome: 'Agentes de IA', grupo: 'agentes',
    abas: ['iasala', 'iaatendimento', 'iatime', 'iaclientes', 'iaregras'] },
  { chave: 'academy', nome: 'Start Academy', grupo: 'conteudo',
    abas: ['conteudo', 'quiz', 'mensagens'] },
  { chave: 'financeiro', nome: 'Financeiro', grupo: 'financeiro',
    abas: ['findash', 'financeiro', 'finclientes', 'fingastos', 'findre'] },
  { chave: 'rh', nome: 'RH', grupo: 'admin',
    abas: ['usuarios', 'ajustes'] }
];

const MODULO_CHAVES = MODULOS.map(function (m) { return m.chave; });

// De qual modulo e cada acao da API. Quase todas saem pelo prefixo
// (fin_ e Financeiro, op_ e Operacao...); as do api/admin.js, que
// nasceram antes dos prefixos, estao escritas uma a uma.
const PREFIXOS = [
  ['fin_', 'financeiro'], ['fc_', 'financeiro'], ['fg_', 'financeiro'],
  ['op_', 'operacao'], ['ob_', 'operacao'], ['ag_', 'operacao'],
  ['cm_', 'comercial'], ['mt_', 'comercial'], ['gm_', 'comercial'], ['ct_', 'comercial'],
  ['pr_', 'prospeccao'],
  ['ia_', 'agentes'],
  ['sp_', 'colaboradores'], ['pl_', 'colaboradores'],
  ['aurea', 'automacao'], ['prequal', 'automacao'],
  ['vaga', 'vagas'], ['pq_', 'vagas'], ['wa_', 'rh'], ['sms_', 'rh'],
  ['usuario_', 'rh'], ['cv_', 'rh'],
  ['lesson_', 'academy'], ['module_', 'academy'], ['question_', 'academy'],
  ['quiz_', 'academy'], ['template', 'academy'], ['team', 'colaboradores'],
  ['broadcast_', 'colaboradores']
];

const ACAO_MODULOS = {
  // recrutamento
  board: ['vagas'], candidate: ['vagas'], archived: ['vagas'], dashboard: ['vagas'],
  candidates_list: ['vagas'], move: ['vagas'], update_candidate: ['vagas'],
  delete_candidate: ['vagas'], grade_attempt: ['vagas'], curriculo_link: ['vagas'],
  disc_admin: ['vagas'], disc_question_save: ['vagas'],
  // usadas pela Triagem E pela Automacao: basta ter um dos dois
  send: ['vagas', 'automacao'], preview: ['vagas', 'automacao'],
  import_candidates: ['automacao'],
  // time
  aviso_imagem: ['colaboradores'],
  // academy
  content: ['academy'],
  // administracao
  usuarios: ['rh'], auditoria: ['rh'], settings: ['rh'], settings_save: ['rh'], logs: ['rh']
};

// Acoes que nao pertencem a modulo nenhum: entrar, saber quem sou,
// sair. Estao aqui escritas para o teste distinguir "livre de
// proposito" de "esqueceram de classificar".
const SEM_MODULO = ['login', 'dica_senha', 'usuarios_eu', 'aparencia_salvar', 'logout_todos',
  'convite_info', 'convite_senha', 'cv_abrir', 'cv_identificar', 'cv_confirmar',
  'mt_tv', 'gm_tv',
  // CONTRATOS: as portas publicas (o cliente assinando e a pagina de
  // verificacao) e as do signatario interno, que pode nao ter o modulo
  // Comercial e mesmo assim precisa autorizar e ver o que assina.
  'ct_abrir', 'ct_codigo', 'ct_validar', 'ct_assinar', 'ct_pdf_publico', 'ct_verificar',
  'ct_tique', 'ct_parar', 'ct_fonte',
  'ct_eu', 'ct_lista', 'ct_detalhe', 'ct_pdf', 'ct_docx', 'ct_assinar_interno', 'ct_minha_assinatura', 'ct_autorizar', 'ct_revogar', 'ct_minha_visual',
  // Rotas que nem passam pela porta do painel: paginas do proprio
  // colaborador (beneficio, roleta) e retornos de servicos externos.
  'meu_space', 'sacar', 'webhook', 'play_roleta', 'play_girar', 'google_callback',
  // Landing page Black Week Start: o formulario publico (api/blackweek.js).
  'bw_lead'];

function modulosDaAcao(acao) {
  if (SEM_MODULO.indexOf(acao) >= 0) return null;
  if (ACAO_MODULOS[acao]) return ACAO_MODULOS[acao];
  for (let i = 0; i < PREFIXOS.length; i++) {
    if (String(acao).indexOf(PREFIXOS[i][0]) === 0) return [PREFIXOS[i][1]];
  }
  return null;
}

// Arruma o que veio da tela ou do banco: so chaves que existem, sem
// repetir. Devolve null quando nao ha restricao.
function modulosLimpos(lista) {
  if (lista === null || lista === undefined) return null;
  if (!Array.isArray(lista)) return null;
  const vistos = {};
  return MODULO_CHAVES.filter(function (k) {
    if (lista.indexOf(k) < 0 || vistos[k]) return false;
    vistos[k] = true;
    return true;
  });
}

// Esta pessoa (nivel + modulos) pode executar esta acao?
function moduloPermite(papel, modulos, acao) {
  if (papel === 'dono') return true;
  const lista = modulosLimpos(modulos);
  if (lista === null) return true;                 // sem restricao
  const precisa = modulosDaAcao(acao);
  if (!precisa) return true;                       // acao sem modulo
  return precisa.some(function (m) { return lista.indexOf(m) >= 0; });
}

function nomeDoModulo(chave) {
  const m = MODULOS.filter(function (x) { return x.chave === chave; })[0];
  return m ? m.nome : chave;
}

function recadoModulo(acao) {
  const precisa = modulosDaAcao(acao) || [];
  return 'O seu acesso não inclui o módulo ' + nomeDoModulo(precisa[0] || '') +
    '. Se precisar dele, fale com o administrador.';
}

// O menu de uma pessoa: o que o nivel mostra, menos o que os
// modulos escondem.
function menuDaPessoa(papel, modulos) {
  const base = menuDoPapel(papel);
  if (papel === 'dono') return base;
  const lista = modulosLimpos(modulos);
  if (lista === null) return base;
  const liberadas = {};
  MODULOS.forEach(function (m) {
    if (lista.indexOf(m.chave) >= 0) m.abas.forEach(function (a) { liberadas[a] = true; });
  });
  return base.filter(function (aba) { return liberadas[aba]; });
}

// GAMIFICACAO: quem e Closer ou SDR da equipe enxerga a Gamificacao,
// os Leads e a Agenda do Comercial, seja qual for o nivel dele — desde
// que o modulo Comercial nao tenha sido tirado. (E so o menu: o que
// cada um VE la dentro e decidido no servidor, pedido por pedido.)
const ABAS_DA_EQUIPE = ['gamificacao', 'cmleads', 'cmagenda', 'contratos'];
function menuComEquipe(menu, papel, modulos, membro) {
  if (!membro) return menu;
  const lista = papel === 'dono' ? null : modulosLimpos(modulos);
  if (lista !== null && lista.indexOf('comercial') < 0) return menu;
  const novo = menu.slice();
  ABAS_DA_EQUIPE.forEach(function (a) { if (novo.indexOf(a) < 0) novo.push(a); });
  return novo;
}

function papelValido(p) { return PAPEIS.indexOf(p) >= 0; }

// Responde: este papel pode executar esta acao?
function permite(papel, acao) {
  const exige = ACOES[acao] || 'mexer';
  if (exige === 'livre') return true;

  const regra = PODE[papel];
  if (!regra) return false;

  if (exige === 'enviar') return regra.enviar === true;
  if (exige === 'usuarios') return regra.usuarios === true;
  if (exige === 'ajustes') return regra.ajustes === true;
  if (exige === 'financeiro') return regra.financeiro === true;
  if (exige === 'financeiro_mexer') return regra.financeiro_mexer === true;
  if (exige === 'comercial_gerir') return regra.comercial_gerir === true;

  if (exige === 'ver') {
    return regra.ver === '*' || (Array.isArray(regra.ver) && regra.ver.length > 0);
  }

  // exige "mexer" ou uma permissao nomeada (quiz_nota, candidato_nota...)
  if (regra.mexer === '*') return true;
  if (!Array.isArray(regra.mexer)) return false;
  return regra.mexer.indexOf(exige) >= 0;
}

// Recado claro quando falta permissao — nada de "erro 403".
function recado(papel, acao) {
  const exige = ACOES[acao] || 'mexer';
  const nome = NOMES[papel] || papel;
  if (exige === 'usuarios') return 'Só o Dono pode mexer nos usuários do painel.';
  if (exige === 'financeiro' || exige === 'financeiro_mexer') {
    return 'O seu acesso (' + nome + ') não enxerga o financeiro.';
  }
  if (exige === 'comercial_gerir') {
    return 'Só o Dono ou o RH podem cadastrar participantes e ver a simulação dos outros.';
  }
  if (exige === 'enviar') return 'O seu acesso (' + nome + ') não permite disparar mensagens.';
  if (exige === 'ajustes') return 'O seu acesso (' + nome + ') não permite mudar as configurações.';
  return 'O seu acesso (' + nome + ') é só de consulta — esta ação não é permitida.';
}

// O que a tela deve mostrar para cada papel. Serve para esconder menu,
// mas quem realmente barra e o servidor.
function menuDoPapel(papel) {
  if (papel === 'dono') {
    return ['dashboard', 'vagas', 'triagem', 'candidatos', 'vgprequal', 'vgagenda', 'vgrecrut', 'prequalificacao', 'aurea', 'preonboarding',
      'colaboradores', 'avisos', 'space', 'play', 'conteudo', 'quiz', 'mensagens',
      'opdash', 'opgestores', 'oplider', 'ophead', 'oprenov', 'opchurn', 'oprisco', 'opcap', 'opfecha', 'oponboarding', 'opagenda',
      'gamificacao', 'cmleads', 'cmagenda', 'cmatendimento', 'cmsimulacoes', 'cmblackfriday', 'meta', 'metagerente', 'contratos', 'prleads', 'prdisparos', 'pragenda', 'iasala', 'iaatendimento', 'iatime', 'iaclientes', 'iaregras',
      'financeiro', 'finclientes', 'findash', 'fingastos', 'findre', 'ajustes', 'usuarios'];
  }
  if (papel === 'rh') {
    return ['dashboard', 'vagas', 'triagem', 'candidatos', 'vgprequal', 'vgagenda', 'vgrecrut', 'prequalificacao', 'aurea', 'preonboarding',
      'colaboradores', 'avisos', 'space', 'play', 'conteudo', 'quiz', 'mensagens',
      'opdash', 'opgestores', 'oplider', 'ophead', 'oprenov', 'opchurn', 'oprisco', 'opcap', 'opfecha', 'oponboarding', 'opagenda',
      'gamificacao', 'cmleads', 'cmagenda', 'cmatendimento', 'cmsimulacoes', 'cmblackfriday', 'meta', 'metagerente', 'contratos', 'prleads', 'prdisparos', 'pragenda', 'iasala', 'iaatendimento', 'iatime', 'iaclientes', 'iaregras',
      'financeiro', 'finclientes', 'findash', 'fingastos', 'findre', 'ajustes'];
  }
  if (papel === 'avaliador') {
    return ['dashboard', 'vagas', 'triagem', 'candidatos', 'vgprequal', 'vgagenda', 'vgrecrut', 'quiz', 'conteudo'];
  }
  return ['dashboard', 'vagas', 'triagem', 'candidatos', 'vgprequal', 'vgagenda', 'vgrecrut', 'colaboradores', 'conteudo', 'quiz'];
}

module.exports = {
  PAPEIS, NOMES, DESCRICOES, ACOES, permite, recado, menuDoPapel, papelValido,
  MODULOS, MODULO_CHAVES, SEM_MODULO, modulosDaAcao, modulosLimpos, moduloPermite,
  nomeDoModulo, recadoModulo, menuDaPessoa, menuComEquipe, ABAS_DA_EQUIPE
};
