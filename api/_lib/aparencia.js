'use strict';
/* ============================================================
   APARENCIA — qual "roupa" o painel veste para cada pessoa

   O sistema e UM so. O que muda entre o design novo e o classico
   e so a roupa: as telas, os dados e as contas sao exatamente os
   mesmos. Por isso este arquivo e minusculo: ele so guarda uma
   palavrinha por pessoa ("novo" ou "classico") e a data em que
   ela viu o tour.

   ONDE FICA GUARDADO
   Na propria linha da pessoa em panel_users (colunas design e
   design_tour_em). E por pessoa de proposito: a escolha da Maria
   nunca muda a tela do Joao.

   Quem entra pela senha mestra nao tem linha em panel_users —
   nesse caso a escolha fica so no navegador (o servidor avisa
   isso respondendo guardado: "navegador").

   O MODO (preparado para o futuro, sem tela ainda)
   Em Ajustes existe o saco "painel". Se um dia quiser mudar a
   regra para todo mundo, basta gravar painel.design_modo:
     "opcional"     cada um escolhe; quem nunca escolheu ve o
                    convite e continua no classico  (e o padrao)
     "novo_padrao"  quem nunca escolheu ja entra no novo; ainda
                    da para voltar ao classico
     "novo_todos"   todo mundo no novo, sem botao de voltar
   ============================================================ */

const DESIGNS = ['novo', 'classico'];
const MODOS = ['opcional', 'novo_padrao', 'novo_todos'];

function modoDe(painelCfg) {
  const m = painelCfg && painelCfg.design_modo;
  return MODOS.indexOf(m) >= 0 ? m : 'opcional';
}

function designValido(d) { return DESIGNS.indexOf(d) >= 0; }

// O retrato da aparencia de UMA pessoa. `usuario` e a linha dela em
// panel_users (ou null, na senha mestra).
function de(usuario, painelCfg) {
  const modo = modoDe(painelCfg);
  const escolha = usuario && designValido(usuario.design) ? usuario.design : null;

  let design = escolha || 'classico';
  let convite = !escolha;          // nunca escolheu: mostra o convite
  let podeTrocar = true;

  if (modo === 'novo_padrao') { design = escolha || 'novo'; convite = false; }
  if (modo === 'novo_todos') { design = 'novo'; convite = false; podeTrocar = false; }

  return {
    design: design,
    escolha: escolha,
    convite: convite,
    pode_trocar: podeTrocar,
    tour_visto: !!(usuario && usuario.design_tour_em),
    modo: modo,
    guardado: usuario ? 'conta' : 'navegador'
  };
}

// O que a tela mandou vira um remendo para a linha da pessoa.
// Devolve { erro } ou { patch }. So duas coisas podem mudar:
//   design: "novo" | "classico"
//   tour:   true  (acabou ou pulou o tour)
function remendo(body, painelCfg) {
  body = body || {};
  const patch = {};
  const agora = new Date().toISOString();

  if (body.design !== undefined && body.design !== null) {
    if (!designValido(body.design)) return { erro: 'Design desconhecido. Use "novo" ou "classico".' };
    if (modoDe(painelCfg) === 'novo_todos' && body.design !== 'novo') {
      return { erro: 'O novo design esta definido para todos pelo administrador.' };
    }
    patch.design = body.design;
    patch.design_escolhido_em = agora;
  }
  if (body.tour === true) patch.design_tour_em = agora;

  if (!Object.keys(patch).length) return { erro: 'Nada para guardar.' };
  return { patch: patch };
}

module.exports = { DESIGNS, MODOS, modoDe, designValido, de, remendo };
