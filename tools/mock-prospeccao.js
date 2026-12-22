'use strict';
/* ============================================================
   ESPELHO LOCAL — as tabelas da PROSPECÇÃO
   ------------------------------------------------------------
   O tools/mock-supabase.js carrega este arquivo. Aqui ficam, para
   os testes, as mesmas regras que o banco de verdade tem para as
   tabelas pr_*: o que cada linha ganha ao nascer, o que não pode
   se repetir (índices únicos) e a "visão" que junta a lista com os
   dados do contato.
   Tabela nova da Prospecção entra AQUI, sem mexer no espelho grande.
   As tabelas dos AGENTES DE IA (ia_*) moram aqui também, pelo
   mesmo motivo.
   ============================================================ */
let numeroDoPedido = 0;        // o banco de verdade numera os pedidos sozinho (ia_demandas.numero)
module.exports = {
  padroes: function (uuid, agora) {
    return {
      pr_segmentos: function () { return { id: uuid(), nicho: null, descricao: null, ativo: true, criado_por: null, created_at: agora(), updated_at: agora() }; },
      pr_contatos: function () {
        return { id: uuid(), cnpj: null, telefone: null, nome_fantasia: null, razao_social: null, responsavel: null, email: null, site: null, instagram: null, cidade: null, uf: null,
          cnae: null, cnae_descricao: null, capital_social: null, porte: null, origem: 'manual', origem_detalhe: null, segmento_id: null, etapa: 'novo', etapa_em: agora(), responsavel_id: null,
          autorizacao: 'nao_verificada', autorizacao_obs: null, whatsapp: 'nao_verificado', cliente_start: false, observacoes: null, busca: null, ultimo_contato_em: null, criado_por: null,
          created_at: agora(), updated_at: agora(), excluido_em: null };
      },
      pr_listas: function () { return { id: uuid(), nicho: null, origem: 'planilha', segmento_id: null, filtros: null, resumo: null, status: 'pronta', criado_por: null, created_at: agora(), updated_at: agora(), excluido_em: null }; },
      pr_lista_contatos: function () { return { created_at: agora() }; },
      pr_supressao: function () { return { id: uuid(), telefone: null, cnpj: null, nome: null, motivo: null, origem: 'manual', contato_id: null, criado_por: null, created_at: agora() }; },
      pr_historico: function () { return { id: uuid(), texto: null, autor: null, dados: null, created_at: agora() }; },
      pr_agendamentos: function () { return { id: uuid(), reuniao_id: null, sdr_id: null, duracao_min: 60, status: 'agendada', desfecho: null, origem: 'sdr_humano', escolha: 'manual', distribuicao: null, google_evento: null, meet_link: null, google_erro: null,
        confirmacao: null, agendado_por: null, agendado_por_nome: null, cancelado_em: null, cancelado_por: null, created_at: agora(), updated_at: agora() }; },
      pr_agenda_travas: function () { return { agendamento_id: null, created_at: agora() }; },
      pr_google_contas: function () { return { email: null, acesso: null, renovacao: null, expira_em: null, escopo: null, erro: null, conectado_em: agora(), updated_at: agora() }; },
      pr_agenda_envios: function () { return { agendamento_id: null, created_at: agora() }; },
      ia_agentes: function () { return { id: uuid(), nome: '', foto: null, foto_v: 0, apresentacao: null, instrucoes: null, ativo: true, instancia: null, numero: null, estado: 'sem_numero', estado_em: null, conectado_em: null, lid: null, created_at: agora(), updated_at: agora() }; },
      ia_clientes: function () { return { id: uuid(), op_cliente_id: null, grupo_jid: null, grupo_nome: null, briefing: {}, time: null, atendimento: false, pausado: false, pausado_por: null, pausado_em: null, criado_por: null, created_at: agora(), updated_at: agora(), excluido_em: null }; },
      ia_demandas: function () { return { id: uuid(), numero: ++numeroDoPedido, resumo: null, tipo: 'outro', status: 'com_head', responsavel_id: null, delicado: false, alteracoes: 0, falas_internas: 0, encerrada_por: null, encerrada_em: null, created_at: agora(), updated_at: agora() }; },
      ia_mensagens: function () { return { id: uuid(), autor: 'cliente', agente_id: null, de: null, de_nome: null, tipo: 'texto', texto: null, detalhe: null, lida: false, demanda_id: null, enviada_em: agora(), created_at: agora() }; },
      ia_conversa: function () { return { id: uuid(), de_agente_id: null, para_agente_id: null, created_at: agora() }; },
      ia_fila: function () { return { id: uuid(), demanda_id: null, agente_id: null, chave: null, status: 'pendente', tentativas: 0, erro: null, iniciado_em: null, feito_em: null, created_at: agora() }; },
      ia_envios: function () { return { created_at: agora() }; },
      ia_materiais: function () { return { id: uuid(), agente_id: null, cliente_id: null, conteudo: null, arquivo: null, arquivo_nome: null, arquivo_tipo: null, tamanho: null, url: null, leitura: 'pronta', leitura_erro: null, lido_em: null, ativo: true,
        criado_por: null, created_at: agora(), updated_at: agora(), excluido_em: null }; },
      pr_whatsapps: function () { return { id: uuid(), tipo: 'conexao', instancia: null, numero: null, estado: 'aguardando', estado_em: agora(), conectado_em: null, responsavel_id: null, criado_por: null, created_at: agora(), updated_at: agora(), excluido_em: null }; }
    };
  },
  // o que o banco recusa repetir (uma chave, ou várias quando a tabela tem mais de um índice único)
  unicos: {
    pr_segmentos: function (r) { return 'prseg|' + String(r.nome || '').trim().toLowerCase(); },
    pr_contatos: function (r) {
      if (r.excluido_em) return null;                                       // índices parciais: contato apagado libera o CNPJ e o telefone
      return [r.cnpj ? 'prc|c|' + r.cnpj : null, r.telefone ? 'prc|t|' + r.telefone : null].filter(Boolean);
    },
    pr_lista_contatos: function (r) { return 'prlc|' + r.lista_id + '|' + r.contato_id; },
    pr_supressao: function (r) { return [r.telefone ? 'prs|t|' + r.telefone : null, r.cnpj ? 'prs|c|' + r.cnpj : null].filter(Boolean); },
    pr_agenda_travas: function (r) { return 'prtrava|' + r.closer_id + '|' + new Date(r.bloco).getTime(); },
    pr_google_contas: function (r) { return 'prgoogle|' + r.closer_id; },
    pr_agenda_envios: function (r) { return 'prenvio|' + r.chave; },
    ia_agentes: function (r) { return ['iaag|f|' + r.funcao, r.instancia ? 'iaag|i|' + r.instancia : null].filter(Boolean); },
    ia_clientes: function (r) { return r.grupo_jid && !r.excluido_em ? 'iacli|g|' + r.grupo_jid : null; },
    ia_mensagens: function (r) { return 'iamsg|' + r.grupo_jid + '|' + r.msg_id; },
    ia_fila: function (r) { return r.chave && r.status === 'pendente' ? 'iafila|' + r.chave : null; },
    ia_envios: function (r) { return 'iaenvio|' + r.chave; },
    pr_whatsapps: function (r) { return [r.instancia ? 'prw|i|' + r.instancia : null, r.excluido_em ? null : 'prw|a|' + String(r.apelido || '').trim().toLowerCase()].filter(Boolean); }
  },
  // a visão pr_lista_contatos_v: cada vínculo com os dados do contato ao lado (sem os apagados)
  visoes: {
    pr_lista_contatos_v: function (DB) {
      const porId = {};
      (DB.pr_contatos || []).forEach(function (c) { porId[c.id] = c; });
      return (DB.pr_lista_contatos || []).filter(function (l) { return porId[l.contato_id] && !porId[l.contato_id].excluido_em; })
        .map(function (l) { return Object.assign({}, porId[l.contato_id], { lista_id: l.lista_id, entrou_em: l.created_at }); });
    }
  }
};
