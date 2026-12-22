/* ============================================================
   inicio
   ============================================================ */
async function iniciar() {
  document.getElementById('tela-login').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  // Primeiro descobre o que esta pessoa pode ver. Antes isto rodava
  // em paralelo com o Dashboard; agora o Dashboard espera, porque para
  // quem não tem o módulo Vagas ele nem deve ser pedido.
  const eu = await escondeFinanceiroSeNaoPode();

  // A aparencia desta pessoa (novo design ou classico), o convite e o
  // tour. Se o arquivo do design nao subiu, o painel segue igual.
  if (typeof designInicia === 'function') designInicia(eu);

  // Quem e Closer ou SDR da equipe comercial enxerga a Gamificacao no
  // menu, seja qual for o nivel de acesso. (Quem tranca e o servidor.)
  if (typeof gmAjustaMenu === 'function') gmAjustaMenu(eu);

  // Contratos: o item nasce escondido e so aparece para quem gera,
  // acompanha ou assina (closer, gestor do Comercial, signatario).
  if (typeof ctAjustaMenu === 'function') ctAjustaMenu();

  // Prospecção: o grupo nasce escondido e só aparece para quem o Dono
  // liberou alguma coisa lá dentro. (Quem tranca é o servidor.)
  if (typeof prAjustaMenu === 'function') prAjustaMenu();

  // Agentes de IA: o grupo nasce escondido e aparece para o Dono e o RH
  // que têm o módulo. (Quem tranca é o servidor.)
  if (typeof iaAjustaMenu === 'function') iaAjustaMenu(eu);

  // Quem tem módulos restritos e NÃO tem o Dashboard cai direto na
  // primeira tela que pode ver, em vez de num erro de "sem acesso".
  if (eu && Array.isArray(eu.modulos) && eu.menu.indexOf('dashboard') < 0) {
    const primeira = Array.prototype.filter.call(
      document.querySelectorAll('#abas button[data-aba]'),
      function (b) { return b.style.display !== 'none' && eu.menu.indexOf(b.dataset.aba) >= 0; })[0];
    if (primeira) { primeira.click(); return; }
    document.querySelector('section[data-painel="dashboard"]').innerHTML =
      '<div class="card"><div class="alert alert-info"><strong>O seu acesso ainda não inclui nenhuma área.</strong> ' +
      'Fale com o administrador para liberar os módulos de que você precisa.</div></div>';
    return;
  }

  try { await carregaBoard(); await carregaDashboard(); }
  catch (e) { if (e.message !== 'sessao expirada') toast(e.message, true); }
}

if (TOKEN) iniciar(); else document.getElementById('tela-login').style.display = 'grid';
