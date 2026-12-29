/* ============================================================
   OPERAÇÃO (Start Intelligence) — parte 2

   Head de Operações, Capacidade operacional, Renovações, Churn,
   Clientes em risco e Fechamento semanal.

   Usa o que é comum (cartões, filtros, gaveta, ficha do cliente e os
   formulários de risco e de cancelamento) de admin-operacao.js, que é
   carregado antes.
   ============================================================ */

// o destaque de capacidade e o "Excluir gestor" moram num arquivo próprio (carregado aqui, depois deste e do admin-operacao.js)
(function () {
  if (document.getElementById('op-cap-js')) return;
  const s = document.createElement('script'); s.id = 'op-cap-js'; s.src = '/js/admin-operacao-capacidade.js'; s.async = false;
  document.head.appendChild(s);
})();

let OPH = null, OPC = null, OPR = null, OPK = null, OPK_POR = 'motivo', OPX = null, OPW = null, OPW_SEMANA = '';

function siTile(nome, valor, nota, dica) {
  return '<div class="si-kpi parado"><div class="rot">' + esc(nome) + '</div><div class="num' + (valor === null || valor === undefined ? ' ind' : '') + '">' + (valor === null || valor === undefined ? 'Sem dados' : valor) + '</div>' + (nota ? '<div class="pe">' + nota + '</div>' : '') +
    (dica ? '<button type="button" class="si-i" data-dica="' + esc(dica) + '" aria-label="' + esc(dica) + '">i</button>' : '') + '</div>';
}
function siErro(alvo, e) { alvo.innerHTML = '<div class="card"><p class="err">' + esc(e.message) + '</p></div>'; }
function siAbreClientes(raiz) { raiz.querySelectorAll('[data-c]').forEach(function (el) { el.addEventListener('click', function (ev) { if (ev.target.closest('button,select,input,textarea')) return; opFicha(el.dataset.c); }); }); }
const SI_FECH_COR = { aprovado: 'verde', finalizado: 'verde', enviado: 'azul', correcao: 'laranja', preenchendo: '', nao_iniciado: '' };
const SI_FECH_NOME = { nao_iniciado: 'Não iniciado', preenchendo: 'Em preenchimento', enviado: 'Aguardando validação', correcao: 'Correção solicitada', aprovado: 'Aprovado', finalizado: 'Finalizado' };

/* ============================================================
   TELA — HEAD DE OPERAÇÕES
   ============================================================ */
async function carregaOpHead() {
  const alvo = document.getElementById('painel-ophead');
  if (!alvo) return;
  if (!OPH) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPH = await apiOp('op_head'); desenhaOpHead(); }
  catch (e) { OPH = null; alvo.innerHTML = '<div class="card si-vazio">' + esc(e.message) + '</div>'; }
}
function desenhaOpHead() {
  const alvo = document.getElementById('painel-ophead'), d = OPH, t = d.totais;
  const lista = function (titulo, sub, itens, linha, vazio) {
    return '<div class="card si-sec" style="margin:0"><h3>' + titulo + ' <span class="small muted" style="font-weight:400">(' + itens.length + ')</span></h3><div class="sub">' + sub + '</div>' +
      (itens.length ? '<div class="si-rola"><table class="tbl" style="min-width:0"><tbody>' + itens.slice(0, 12).map(linha).join('') + '</tbody></table></div>' + (itens.length > 12 ? '<div class="small muted" style="margin-top:8px">e mais ' + (itens.length - 12) + '.</div>' : '') : '<div class="small muted">' + vazio + '</div>') + '</div>';
  };
  const PRI = { alta: 'vermelho', media: 'laranja', baixa: '' }, PST = { aberto: 'Aberto', andamento: 'Em andamento', concluido: 'Concluído', cancelado: 'Cancelado' };
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">A operação inteira em uma tela: onde está apertado, o que vence, quem precisa de atenção e o que foi combinado fazer.</div></div>' +
      '<button type="button" class="btn btn-sm" id="oh-plano">+ Plano de ação</button></div>' +
    '<div class="si-kpis">' + siTile('Líderes', siNum(t.lideres)) + siTile('Gestores de tráfego', siNum(t.gestores)) + siTile('Clientes ativos', siNum(t.clientes_ativos), t.onboarding + ' em onboarding') +
      siTile('Capacidade ocupada', t.ocupacao === null ? null : siPct(t.ocupacao), 'de ' + siNum(t.capacidade) + ' vagas nas carteiras') + siTile('Churn na semana', siNum(t.churn_semana), siNum(t.churn_mes) + ' no mês') + siTile('Clientes em risco', siNum(t.em_risco)) +
      siTile('Churn projetado', d.churn_projetado === null ? null : String(d.churn_projetado).replace('.', ',') + ' / mês', d.churn_projetado === null ? 'ainda sem meses fechados com histórico' : 'média dos últimos meses fechados', 'Média mensal de cancelamentos dos últimos 3 meses fechados. Sem histórico suficiente, fica indisponível.') + '</div>' +
    (d.contratacao.length ? '<div class="si-aviso"><b>Capacidade:</b> ' + d.contratacao.map(function (c) { return esc(c.nome) + ' — faltam ' + c.falta + ' ' + esc(c.unidade) + ' de capacidade (contratar ' + c.contratar + ')'; }).join(' · ') + '. Detalhes em Capacidade operacional.</div>' : '') +
    '<div class="si-dois">' +
      lista('Gestores sobrecarregados', 'Acima de 100% da capacidade configurada.', d.sobrecarregados, function (g) { return '<tr><td><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:7px"></i>' + esc(g.nome) + '</td><td>' + g.ativos + ' de ' + g.capacidade + '</td><td>' + siPino('vermelho', siPct(g.ocupacao)) + '</td></tr>'; }, 'Nenhum gestor acima da capacidade.') +
      lista('Gestores com espaço', 'Onde cabe cliente novo, do maior espaço para o menor.', d.com_espaco, function (g) { return '<tr><td><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:7px"></i>' + esc(g.nome) + '</td><td>' + g.ativos + ' de ' + g.capacidade + '</td><td>' + g.disponivel + (g.disponivel === 1 ? ' vaga' : ' vagas') + '</td></tr>'; }, 'Nenhuma carteira com vaga.') +
      lista('Onboardings atrasados', 'Prazo vencido e ainda em aberto.', d.onboarding_atrasado, function (o) { return '<tr class="si-clic" data-c="' + esc(o.cliente_id) + '"><td>' + esc(o.nome) + '</td><td>' + esc(o.gestor) + '</td><td>' + siPino('laranja', o.dias + (o.dias === 1 ? ' dia de atraso' : ' dias de atraso')) + '</td></tr>'; }, 'Nenhum onboarding atrasado.') +
      lista('Renovações a tratar', 'Contratos que vencem em até 30 dias ou já venceram.', d.renovacoes_pendentes, function (r) { return '<tr class="si-clic" data-c="' + esc(r.cliente_id) + '"><td>' + esc(r.nome) + '</td><td>' + esc(r.gestor) + '</td><td>' + (r.atrasada ? siPino('vermelho', 'Venceu em ' + siCurta(r.vence_em)) : siPino('', 'Vence em ' + siCurta(r.vence_em))) + '</td></tr>'; }, 'Nenhuma renovação nos próximos 30 dias.') +
      lista('Clientes em risco', 'Do mais grave para o mais leve.', d.em_risco, function (c) { return '<tr class="si-clic" data-c="' + esc(c.cliente_id) + '"><td>' + esc(c.nome) + '<div class="small muted">' + esc(c.motivos.join(' · ') || 'sem motivo registrado') + '</div></td><td>' + esc(c.gestor) + '</td><td>' + siPino(SI_SAUDE_COR[c.saude] || '', c.saude_nome) + (c.tem_plano ? '' : '<div class="small muted" style="margin-top:4px">sem plano</div>') + '</td></tr>'; }, 'Nenhum cliente em risco.') +
      '<div class="card si-sec" style="margin:0"><h3>Principais motivos de churn</h3><div class="sub">Cancelamentos efetivados nos últimos 90 dias.</div>' + (d.motivos.length ? siBarras(d.motivos, function (m) { return m.quantidade; }, function (m) { return '<b>' + m.quantidade + '</b>'; }) : '<div class="small muted">Nenhum cancelamento efetivado no período.</div>') + '</div>' +
    '</div>' +
    '<div class="card si-sec"><h3>Fechamento da semana de ' + siCurta(d.fechamento.semana) + '</h3><div class="sub">Quem ainda não enviou e como está a consolidação.</div>' +
      '<div class="small" style="margin-bottom:8px">Gestores que ainda não enviaram: ' + (d.fechamento.pendentes.length ? esc(d.fechamento.pendentes.map(function (g) { return g.nome; }).join(', ')) : 'nenhum — todos enviaram') + '</div>' +
      '<div class="small" style="margin-bottom:8px">Líderes: ' + (d.fechamento.lideres.length ? d.fechamento.lideres.map(function (l) { return esc(l.dono_nome) + ' ' + siPino(SI_FECH_COR[l.status] || '', SI_FECH_NOME[l.status] || l.status); }).join(' ') : 'nenhum consolidado enviado ainda') + '</div>' +
      '<div class="small">Operação: ' + siPino(d.fechamento.head ? SI_FECH_COR[d.fechamento.head.status] || '' : '', d.fechamento.head ? SI_FECH_NOME[d.fechamento.head.status] || d.fechamento.head.status : 'Não finalizado') + ' <button type="button" class="btn btn-sm btn-ghost" id="oh-fecha" style="margin-left:8px">Abrir fechamento semanal</button></div></div>' +
    '<div class="card si-sec"><h3>Planos de ação</h3><div class="sub">O que foi combinado fazer, com responsável e prazo. Cada alteração fica no histórico do plano.</div>' +
      (d.planos.length ? '<div class="si-rola"><table class="tbl"><thead><tr><th>Problema</th><th>Ação</th><th>Responsável</th><th>Prioridade</th><th>Prazo</th><th>Situação</th></tr></thead><tbody>' + d.planos.map(function (p) {
        const atrasado = p.prazo && p.prazo < OPB.hoje && (p.status === 'aberto' || p.status === 'andamento');
        return '<tr class="si-clic" data-plano="' + esc(p.id) + '"><td><b style="font-weight:500">' + esc(p.problema) + '</b></td><td>' + esc(p.acao || '—') + '</td><td>' + esc(p.responsavel || '—') + '</td><td>' + siPino(PRI[p.prioridade] || '', { alta: 'Alta', media: 'Média', baixa: 'Baixa' }[p.prioridade] || p.prioridade) + '</td><td>' + (p.prazo ? siData(p.prazo) + (atrasado ? '<div class="small" style="color:var(--red)">atrasado</div>' : '') : '—') + '</td><td>' + esc(PST[p.status] || p.status) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="small muted">Nenhum plano de ação registrado.</div>') + '</div></div>';
  siAbreClientes(alvo);
  document.getElementById('oh-plano').addEventListener('click', function () { opFormPlano(null); });
  document.getElementById('oh-fecha').addEventListener('click', function () { opVaiPara('opfecha'); });
  alvo.querySelectorAll('[data-plano]').forEach(function (tr) { tr.addEventListener('click', function () { opFormPlano(d.planos.filter(function (p) { return p.id === tr.dataset.plano; })[0]); }); });
  opAnima('painel-ophead');
}
function opFormPlano(p) {
  siGaveta(p ? 'Plano de ação' : 'Novo plano de ação', p ? 'Criado por ' + (p.criado_por || '—') : '', '<div class="si-form">' +
    siCampo('Problema identificado', '<textarea id="pl-prob" rows="2">' + esc(p ? p.problema : '') + '</textarea>', 'toda') + siCampo('Ação necessária', '<textarea id="pl-acao" rows="2">' + esc(p ? p.acao || '' : '') + '</textarea>', 'toda') +
    siCampo('Responsável', '<input type="text" id="pl-resp" value="' + esc(p ? p.responsavel || '' : '') + '">') + siCampo('Prazo', '<input type="date" id="pl-prazo" value="' + esc(p ? p.prazo || '' : '') + '">') +
    siCampo('Prioridade', '<select id="pl-pri">' + siOpcoes([{ id: 'alta', nome: 'Alta' }, { id: 'media', nome: 'Média' }, { id: 'baixa', nome: 'Baixa' }], p ? p.prioridade : 'media') + '</select>') +
    siCampo('Situação', '<select id="pl-st">' + siOpcoes([{ id: 'aberto', nome: 'Aberto' }, { id: 'andamento', nome: 'Em andamento' }, { id: 'concluido', nome: 'Concluído' }, { id: 'cancelado', nome: 'Cancelado' }], p ? p.status : 'aberto') + '</select>') +
    siCampo('Resultado esperado', '<textarea id="pl-esp" rows="2">' + esc(p ? p.resultado_esperado || '' : '') + '</textarea>', 'toda') + siCampo('Resultado alcançado', '<textarea id="pl-res" rows="2">' + esc(p ? p.resultado || '' : '') + '</textarea>', 'toda') +
    '</div><div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="pl-ok">Salvar</button></div>' +
    (p && (p.historico || []).length ? '<h3 style="font-size:14.5px;margin:22px 0 8px">Histórico</h3><ul class="si-linha-tempo">' + p.historico.slice().reverse().map(function (h) {
      return '<li>' + esc((h.mudou || []).map(function (m) { return m.campo === 'criado' ? 'Plano criado' : 'Mudou ' + m.campo; }).join(', ')) + '<div class="q">' + siData(String(h.em).slice(0, 10)) + ' · ' + esc(h.quem || '') + '</div></li>'; }).join('') + '</ul>' : ''));
  document.getElementById('pl-ok').addEventListener('click', async function () {
    const r = await siEnvia(this, 'op_plano_salvar', { id: p ? p.id : undefined, problema: siV('pl-prob'), acao: siV('pl-acao'), responsavel: siV('pl-resp'), prazo: siV('pl-prazo'), prioridade: siV('pl-pri'), status: siV('pl-st'), resultado_esperado: siV('pl-esp'), resultado: siV('pl-res') }, 'Plano salvo');
    if (r) { siFecha(); carregaOpHead(); }
  });
}

/* ============================================================
   TELA — CAPACIDADE OPERACIONAL
   ============================================================ */
async function carregaOpCap() {
  const alvo = document.getElementById('painel-opcap');
  if (!alvo) return;
  if (!OPC) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPC = await apiOp('op_capacidade'); desenhaOpCap(); } catch (e) { siErro(alvo, e); }
}
function desenhaOpCap() {
  const alvo = document.getElementById('painel-opcap'), d = OPC;
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">Quanto a equipe aguenta, quanto já está ocupado e quantas pessoas faltam para o que vem aí.</div></div>' +
      (d.config ? '<button type="button" class="btn btn-sm" id="oc-config">Configurações</button>' : '') + '</div>' +
    '<div class="si-kpis">' + siTile('Clientes ativos', siNum(d.ativos)) + siTile('Em onboarding', siNum(d.onboarding), 'vão precisar de vaga') +
      siTile('Vendas previstas (30 dias)', d.previsao_vendas === null ? null : siNum(d.previsao_vendas), d.previsao_vendas === null ? 'informe em Configurações' : 'informado pela gestão', 'Número informado pela gestão em Configurações. Enquanto não for informado, a previsão considera só os clientes em onboarding.') +
      siTile('Churn projetado', d.churn_projetado === null ? null : String(d.churn_projetado).replace('.', ',') + ' / mês', d.churn_projetado === null ? 'sem meses fechados com histórico' : 'média dos últimos meses fechados') +
      (d.sem_gestor ? siTile('Clientes sem gestor', siNum(d.sem_gestor)) : '') + '</div>' +
    '<div class="card si-sec"><h3>Por área</h3><div class="sub">Demanda atual ÷ capacidade total. "Previsto" soma quem está em onboarding e as vendas previstas. "Contratar" é quantas pessoas faltam para caber o previsto.</div>' +
      '<div class="si-rola"><table class="tbl"><thead><tr><th>Área</th><th>Pessoas</th><th>Capacidade</th><th style="min-width:210px">Ocupação</th><th>Disponível</th><th>Previsto</th><th>Contratar</th></tr></thead><tbody>' + d.linhas.map(function (l) {
        return '<tr><td><b style="font-weight:500">' + esc(l.nome) + '</b>' + (l.quantidade_automatica ? '<div class="small muted">contados em Colaboradores (' + esc(l.area || 'área não definida') + ')</div>' : '') + '</td><td>' + siNum(l.quantidade) + '</td>' +
          '<td>' + (l.capacidade_total ? siNum(l.capacidade_total) + ' ' + esc(l.unidade) : '—') + (l.capacidade_individual ? '<div class="small muted">' + l.capacidade_individual + ' por pessoa</div>' : '') + '</td>' +
          '<td>' + siOcupacao(l.ocupacao, l.faixa, l.faixa_nome, siNum(l.demanda) + ' ' + esc(l.unidade)) + '</td><td>' + (l.disponivel === null ? '—' : siNum(l.disponivel)) + '</td><td>' + siNum(l.previsto) + (l.entrando ? '<div class="small muted">+' + l.entrando + ' entrando</div>' : '') + '</td>' +
          '<td>' + (l.contratar ? siPino('vermelho', '+' + l.contratar) : (l.capacidade_total ? siPino('verde', 'Não precisa') : '—')) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
    '<div class="card si-sec"><h3>Carteira de cada gestor</h3><div class="sub">Ideal entre ' + siPct(d.metas.ocupacao_min) + ' e ' + siPct(d.metas.ocupacao_max) + ' de ocupação.</div>' +
      (d.gestores.length ? d.gestores.map(function (g) { return '<div style="margin-bottom:6px"><div style="display:flex;justify-content:space-between;font-size:13.5px"><span><i class="si-bola" style="background:' + opCor(g.cor) + ';margin-right:7px"></i>' + esc(g.nome) + '</span><span class="small muted">' + g.ativos + ' de ' + g.capacidade + (g.onboarding ? ' · +' + g.onboarding + ' em onboarding' : '') + '</span></div>' +
        siOcupacao(g.ocupacao, g.faixa, g.faixa_nome, g.disponivel + (g.disponivel === 1 ? ' vaga' : ' vagas')) + '</div>'; }).join('') : '<div class="si-vazio">Nenhum gestor cadastrado.</div>') + '</div></div>';
  const b = document.getElementById('oc-config'); if (b) b.addEventListener('click', opConfig);
  opAnima('painel-opcap');
}
function opConfig() {
  const c = OPC.config, m = c.metas, num = function (id, v, max) { return '<input type="number" id="' + id + '" min="0" max="' + (max || 1000) + '" value="' + (v === null || v === undefined ? '' : v) + '">'; };
  siGaveta('Configurações da operação', 'Valem para todas as telas da Operação.',
    '<h3 style="font-size:15px;margin:0 0 10px">Previsão e metas</h3><div class="si-form">' +
      siCampo('Vendas previstas nos próximos 30 dias', num('cf-vendas', c.previsao_vendas)) + siCampo('Gestores por líder', num('cf-lider', c.lider_capacidade, 100)) +
      siCampo('Ocupação ideal — mínimo (%)', num('cf-omin', m.ocupacao_min, 200)) + siCampo('Ocupação ideal — máximo (%)', num('cf-omax', m.ocupacao_max, 200)) +
      siCampo('Meta de renovação (%)', num('cf-ren', m.renovacao, 100)) + siCampo('Teto de churn (%)', num('cf-churn', m.churn, 100)) +
      siCampo('Dia do fechamento semanal', '<select id="cf-dia">' + siOpcoes(['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'].map(function (n, i) { return { id: i + 1, nome: n }; }), c.fechamento_dia) + '</select>') + '</div>' +
    '<h3 style="font-size:15px;margin:22px 0 4px">Áreas e capacidade por pessoa</h3><div class="small muted" style="margin-bottom:10px">"Pessoas" em branco = o sistema conta os colaboradores ativos daquela área. Sem produto marcado = a área atende todos os clientes ativos.</div>' +
      '<div id="cf-deps">' + c.departamentos.map(function (d, i) { return opConfigDep(d, i, c.produtos); }).join('') + '</div><button type="button" class="btn btn-sm btn-ghost" id="cf-dep-mais">+ Área</button>' +
    '<h3 style="font-size:15px;margin:22px 0 4px">Produtos</h3><div class="small muted" style="margin-bottom:10px">Um por linha. Acrescente "(pontual)" no fim para serviço que não é recorrente.</div>' +
      '<textarea id="cf-prod" rows="6">' + esc(c.produtos.map(function (p) { return p.nome + (p.recorrente === false ? ' (pontual)' : ''); }).join('\n')) + '</textarea>' +
    '<h3 style="font-size:15px;margin:22px 0 4px">Motivos de cancelamento</h3><div class="small muted" style="margin-bottom:10px">Um por linha.</div><textarea id="cf-mc" rows="7">' + esc(c.motivos_churn.join('\n')) + '</textarea>' +
    '<h3 style="font-size:15px;margin:22px 0 4px">Motivos de risco</h3><div class="small muted" style="margin-bottom:10px">Um por linha.</div><textarea id="cf-mr" rows="6">' + esc(c.motivos_risco.join('\n')) + '</textarea>' +
    '<div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="cf-ok">Salvar configurações</button></div>');
  document.getElementById('cf-dep-mais').addEventListener('click', function () { document.getElementById('cf-deps').insertAdjacentHTML('beforeend', opConfigDep({ chave: '', nome: '', area: '', capacidade: 20, quantidade: null, produtos: [] }, Date.now(), c.produtos)); });
  document.getElementById('cf-ok').addEventListener('click', async function () {
    const linhas = function (id) { return siV(id).split('\n').map(function (x) { return x.trim(); }).filter(Boolean); };
    const antigos = {}; c.produtos.forEach(function (p) { antigos[p.nome.toLowerCase()] = p.chave; });
    const produtos = linhas('cf-prod').map(function (t) { const pontual = /\(pontual\)\s*$/i.test(t), nome = t.replace(/\(pontual\)\s*$/i, '').trim(); return { nome: nome, chave: antigos[nome.toLowerCase()] || '', recorrente: !pontual }; });
    const deps = Array.prototype.map.call(document.querySelectorAll('#cf-deps .si-caixa'), function (el) {
      return { chave: el.dataset.chave, nome: el.querySelector('[data-k="nome"]').value, area: el.querySelector('[data-k="area"]').value, capacidade: el.querySelector('[data-k="cap"]').value, quantidade: el.querySelector('[data-k="qtd"]').value,
        produtos: Array.prototype.map.call(el.querySelectorAll('input[type=checkbox]:checked'), function (x) { return x.value; }) };
    }).filter(function (x) { return x.nome.trim(); });
    const r = await siEnvia(this, 'op_config_salvar', { previsao_vendas: siV('cf-vendas'), lider_capacidade: siV('cf-lider'), fechamento_dia: siV('cf-dia'), metas: { ocupacao_min: siV('cf-omin'), ocupacao_max: siV('cf-omax'), renovacao: siV('cf-ren'), churn: siV('cf-churn') },
      departamentos: deps, produtos: produtos, motivos_churn: linhas('cf-mc'), motivos_risco: linhas('cf-mr') }, 'Configurações salvas');
    if (r) { siFecha(); await opBase(true); OPC = null; carregaOpCap(); }
  });
}
function opConfigDep(d, i, produtos) {
  return '<div class="si-caixa" data-chave="' + esc(d.chave || '') + '"><div class="si-form">' +
    siCampo('Área', '<input type="text" data-k="nome" value="' + esc(d.nome) + '">') + siCampo('Área no cadastro de colaboradores', '<input type="text" data-k="area" value="' + esc(d.area || '') + '">') +
    siCampo('Clientes por pessoa', '<input type="number" data-k="cap" min="1" max="1000" value="' + esc(d.capacidade) + '">') + siCampo('Pessoas (em branco = contar)', '<input type="number" data-k="qtd" min="0" max="500" value="' + (d.quantidade === null || d.quantidade === undefined ? '' : esc(d.quantidade)) + '">') +
    siCampo('Atende quem tem', '<div class="si-marca">' + produtos.map(function (p) { return '<label><input type="checkbox" value="' + esc(p.chave) + '"' + ((d.produtos || []).indexOf(p.chave) >= 0 ? ' checked' : '') + '>' + esc(p.nome) + '</label>'; }).join('') + '</div>', 'toda') + '</div></div>';
}

/* ============================================================
   TELA — RENOVAÇÕES
   ============================================================ */
async function carregaOpRenov() {
  const alvo = document.getElementById('painel-oprenov');
  if (!alvo) return;
  if (!OPR) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPR = await apiOp('op_renovacoes', { params: siParams({ produto: '', nicho: '', closer: '', sdr: '' }) }); desenhaOpRenov(); } catch (e) { siErro(alvo, e); }
}
function desenhaOpRenov() {
  const alvo = document.getElementById('painel-oprenov'), d = OPR, i = d.indicadores, fin = i.preservada_centavos !== undefined;
  const COR = { aguardando: '', contatado: 'azul', negociacao: 'azul', proposta: 'azul', assinatura: 'roxo', pagamento: 'roxo', renovado: 'verde', nao_renovado: 'vermelho' };
  const lista = d.renovacoes.slice().sort(function (a, b) { return (a.aberta === b.aberta ? 0 : (a.aberta ? -1 : 1)) || (a.vence_em < b.vence_em ? -1 : 1); });
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">Contratos com prazo que estão vencendo. Renovar não é pagar a mensalidade: é o contrato ser renovado. Contrato de renovação automática não entra na taxa.</div>' +
      '<div class="small" style="margin-top:4px"><b>' + esc(d.periodo.rotulo) + '</b> · vencimentos de ' + siData(d.periodo.de) + ' a ' + siData(d.periodo.ate) + '</div></div></div>' +
    siFiltros(['periodo', 'lider', 'gestor'], { lideres: OPB.eu.nivel === 'tudo' ? OPB.lideres : [], gestores: OPB.gestores }) +
    (d.vencidas ? '<div class="si-aviso"><b>' + d.vencidas + (d.vencidas === 1 ? ' contrato já venceu' : ' contratos já venceram') + '</b> e ainda ' + (d.vencidas === 1 ? 'está' : 'estão') + ' sem desfecho.</div>' : '') +
    '<div class="si-kpis">' + siTile('Elegíveis no período', siNum(i.elegiveis)) + siTile('Renovados', siNum(i.renovadas)) + siTile('Em negociação', siNum(i.negociando)) + siTile('Aguardando abordagem', siNum(i.pendentes)) + siTile('Não renovados', siNum(i.nao_renovadas)) +
      siTile('Taxa de renovação', i.taxa === null ? null : siPct(i.taxa), i.taxa === null ? 'nenhum contrato elegível no período' : 'Meta: ' + siPct(OPB.metas.renovacao), 'Renovados ÷ elegíveis do período.') +
      (fin ? siTile('Receita preservada', siBRL(i.preservada_centavos)) + siTile('Receita ainda em jogo', siBRL(i.em_risco_centavos), 'contratos do período sem desfecho') : '') + '</div>' +
    '<div class="card si-sec"><h3>Vencem nos próximos dias</h3><div class="sub">Contratos em aberto, contando a partir de hoje' + (d.automaticas ? ' · ' + d.automaticas + ' com renovação automática (fora desta lista)' : '') + '.</div>' +
      '<div class="si-ponte">' + d.previsao.map(function (p) { return '<div class="p" style="cursor:default"><b>' + p.quantidade + '</b><span>em até ' + p.dias + ' dias</span></div>'; }).join('') + '</div></div>' +
    '<div class="card si-sec"><h3>Central de renovações</h3><div class="sub">Clique em uma linha para registrar o andamento.</div>' +
      (lista.length ? '<div class="si-rola"><table class="tbl"><thead><tr><th>Cliente</th><th>Vencimento</th><th>Situação</th><th>Responsável</th><th>Próxima ação</th><th>Chance</th>' + (fin ? '<th>Valor atual</th>' : '') + '</tr></thead><tbody>' + lista.map(function (r) {
        return '<tr class="si-clic" data-r="' + esc(r.id) + '"><td><b style="font-weight:500">' + esc(r.cliente) + '</b><div class="small muted">' + esc(r.gestor) + ' · ' + siTempo(r.permanencia_dias) + ' de casa</div></td>' +
          '<td>' + siData(r.vence_em) + (r.aberta ? '<div class="small' + (r.dias < 0 ? '" style="color:var(--red)' : ' muted') + '">' + (r.dias < 0 ? 'venceu há ' + (-r.dias) + (r.dias === -1 ? ' dia' : ' dias') : (r.dias === 0 ? 'vence hoje' : 'em ' + r.dias + (r.dias === 1 ? ' dia' : ' dias'))) + '</div>' : '') + '</td>' +
          '<td>' + siPino(COR[r.status] || '', r.status_nome) + '</td><td>' + esc(r.responsavel || '—') + '</td><td>' + esc(r.proxima_acao || '—') + '</td><td>' + (r.probabilidade === null || r.probabilidade === undefined ? '—' : r.probabilidade + '%') + '</td>' + (fin ? '<td>' + siBRL(r.valor_atual_centavos) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<div class="si-vazio">Nenhum contrato vencendo neste período. As renovações aparecem sozinhas quando o cliente tem início e prazo de contrato informados.</div>') + '</div>' +
    (d.sem_data.length ? '<details class="card si-sec"><summary style="cursor:pointer;font-weight:500">' + d.sem_data.length + (d.sem_data.length === 1 ? ' cliente ativo sem' : ' clientes ativos sem') + ' data de renovação informada</summary><div class="small muted" style="margin:10px 0">Sem início e prazo do contrato, o sistema não consegue avisar da renovação. Abra o cliente e use "Editar dados".</div>' +
      '<div class="si-rola"><table class="tbl" style="min-width:0"><tbody>' + d.sem_data.map(function (c) { return '<tr class="si-clic" data-c="' + esc(c.id) + '"><td>' + esc(c.nome) + '</td><td>' + esc(c.gestor) + '</td></tr>'; }).join('') + '</tbody></table></div></details>' : '') + '</div>';
  siLigaFiltros(alvo, carregaOpRenov);
  siAbreClientes(alvo);
  alvo.querySelectorAll('[data-r]').forEach(function (tr) { tr.addEventListener('click', function () { opFormRenovacao(d.renovacoes.filter(function (r) { return r.id === tr.dataset.r; })[0], d.status); }); });
}
function opFormRenovacao(r, status) {
  const fin = r.valor_atual_centavos !== undefined, pode = OPB.eu.mexer && r.aberta, real = function (c) { return c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','); };
  siGaveta('Renovação — ' + r.cliente, 'Vence em ' + siData(r.vence_em) + ' · ' + r.gestor,
    (r.aberta ? '' : '<div class="si-aviso">Esta renovação foi encerrada como "' + esc(r.status_nome) + '"' + (r.concluida_em ? ' em ' + siData(r.concluida_em) : '') + '. O desfecho não é reescrito.</div>') +
    '<div class="si-form">' +
      siCampo('Situação', '<select id="rn-st"' + (pode ? '' : ' disabled') + '>' + siOpcoes(status.map(function (s) { return { id: s.chave, nome: s.nome }; }), r.status) + '</select>') +
      siCampo('Chance de renovar (%)', '<input type="number" id="rn-prob" min="0" max="100" value="' + (r.probabilidade === null || r.probabilidade === undefined ? '' : r.probabilidade) + '"' + (pode ? '' : ' disabled') + '>') +
      siCampo('Responsável', '<input type="text" id="rn-resp" value="' + esc(r.responsavel) + '">') + siCampo('Próxima ação', '<input type="text" id="rn-acao" value="' + esc(r.proxima_acao) + '">') +
      siCampo('Novo prazo do contrato (meses)', '<input type="number" id="rn-meses" min="1" max="120" value="' + (r.meses || '') + '"' + (pode ? '' : ' disabled') + '>') +
      (fin ? siCampo('Nova mensalidade (R$)', '<input type="text" id="rn-valor" inputmode="decimal" value="' + real(r.valor_novo_centavos === null ? r.valor_atual_centavos : r.valor_novo_centavos) + '"' + (pode ? '' : ' disabled') + '>') : '') +
      siCampo('Observações', '<textarea id="rn-obs" rows="3">' + esc(r.observacoes) + '</textarea>', 'toda') + '</div>' +
    '<div class="small muted" style="margin-top:12px">Ao marcar "Renovado", o contrato do cliente passa para o próximo ciclo e a renovação entra no histórico dele. "Não renovado" encerra a renovação — o cancelamento do cliente, se houver, é registrado em Churn.</div>' +
    (OPB.eu.mexer ? '<div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="rn-ok">Salvar</button><button type="button" class="btn btn-ghost" id="rn-ficha">Abrir ficha do cliente</button></div>' : ''));
  const ok = document.getElementById('rn-ok');
  if (ok) ok.addEventListener('click', async function () {
    const corpo = { id: r.id, responsavel: siV('rn-resp'), proxima_acao: siV('rn-acao'), observacoes: siV('rn-obs') };
    if (pode) {
      corpo.status = siV('rn-st'); corpo.probabilidade = siV('rn-prob'); corpo.meses = siV('rn-meses');
      if (fin) { const v = siCentavos(siV('rn-valor')); if (Number.isNaN(v)) return toast('Valor inválido', true); corpo.valor_novo_centavos = v; }
    }
    const res = await siEnvia(this, 'op_renovacao_salvar', corpo, 'Renovação salva');
    if (res) { siFecha(); carregaOpRenov(); }
  });
  const f = document.getElementById('rn-ficha'); if (f) f.addEventListener('click', function () { opFicha(r.cliente_id); });
}

/* ============================================================
   TELA — CHURN
   ============================================================ */
async function carregaOpChurn() {
  const alvo = document.getElementById('painel-opchurn');
  if (!alvo) return;
  if (!OPK) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPK = await apiOp('op_churn', { params: siParams() }); desenhaOpChurn(); } catch (e) { siErro(alvo, e); }
}
function desenhaOpChurn() {
  const alvo = document.getElementById('painel-opchurn'), d = OPK, i = d.indicadores, fin = i.mrr_perdido_centavos !== undefined;
  const POR = [['motivo', 'Motivo'], ['gestor', 'Gestor'], ['lider', 'Líder'], ['produto', 'Produto'], ['nicho', 'Nicho'], ['closer', 'Closer'], ['sdr', 'SDR'], ['origem', 'Origem']];
  const CLS = { evitavel: 'Evitável', nao_evitavel: 'Não evitável', em_analise: 'Em análise' };
  const filtros = { lideres: OPB.eu.nivel === 'tudo' ? OPB.lideres : [], gestores: OPB.gestores, produtos: OPB.produtos };
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">Quem saiu, por quê e quanto custou. Cancelar um serviço só não é churn de cliente. A taxa conta quem estava na base no início do período.</div>' +
      '<div class="small" style="margin-top:4px"><b>' + esc(d.periodo.rotulo) + '</b> · ' + siData(d.periodo.de) + ' a ' + siData(d.periodo.ate) + '</div></div>' +
      (OPB.eu.mexer ? '<button type="button" class="btn btn-sm" id="ok-novo">Registrar pedido de cancelamento</button>' : '') + '</div>' +
    siFiltros(['periodo', 'lider', 'gestor', 'produto'], filtros) +
    '<div class="si-kpis">' + siTile('Clientes que cancelaram', siNum(i.churn), i.entrou_e_saiu ? i.entrou_e_saiu + ' entrou e saiu no mesmo período' : '') +
      siTile('Taxa de churn', i.taxa === null ? null : siPct(i.taxa), i.taxa === null ? 'sem clientes na base inicial' : i.da_base + ' de ' + i.base_ini + ' da base inicial · teto ' + siPct(i.meta), 'Clientes que estavam na base no início do período e cancelaram ÷ base inicial × 100.') +
      siTile('Pedidos em aberto', siNum(i.pedidos_abertos), 'ainda na base — dá para reter') + siTile('Cancelaram só parte', siNum(i.parciais), 'o cliente continua ativo') +
      siTile('Tempo médio de casa', i.permanencia_media_dias === null ? null : siTempo(i.permanencia_media_dias), 'de quem cancelou no período') +
      siTile('Churn precoce', siNum(i.precoce.d90), i.precoce.d30 + ' em até 30 dias · ' + i.precoce.d60 + ' em até 60', 'Clientes que cancelaram com até 90 dias de casa.') +
      (fin ? siTile('Receita recorrente perdida', siBRL(i.mrr_perdido_centavos), (i.mrr_perdido_parcial_centavos ? siBRL(i.mrr_perdido_parcial_centavos) + ' de serviços cancelados' : '') + (i.sem_valor ? ' · ' + i.sem_valor + ' sem valor registrado' : '')) +
        siTile('Ticket médio perdido', siBRL(i.ticket_perdido_centavos)) + siTile('Churn de receita', i.taxa_receita === null ? null : siPct(i.taxa_receita), i.taxa_receita === null ? 'sem cobranças do mês inicial' : 'da receita recorrente inicial') : '') + '</div>' +
    '<div class="small muted" style="margin:-10px 0 16px">Na semana: <b style="color:var(--label)">' + i.semana + '</b> · no mês: <b style="color:var(--label)">' + i.mes + '</b> · no ano: <b style="color:var(--label)">' + i.ano + '</b> · classificação da liderança: ' + i.classificacao.evitavel + ' evitável, ' + i.classificacao.nao_evitavel + ' não evitável, ' + i.classificacao.em_analise + ' em análise</div>' +
    (d.pedidos.length ? '<div class="card si-sec"><h3>Pedidos de cancelamento em aberto</h3><div class="sub">O cliente continua na base até o cancelamento ser efetivado.</div>' + d.pedidos.map(function (k) {
      return '<div class="si-caixa" data-c="' + esc(k.cliente_id) + '" style="cursor:pointer"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><b>' + esc(k.cliente) + '</b> ' + siPino(k.tipo === 'parcial' ? '' : 'roxo', k.tipo === 'parcial' ? 'Parte dos serviços' : 'Cancelamento total') +
        '<div class="small muted" style="margin-top:4px">' + esc(k.motivo) + (k.motivo2 ? ' · ' + esc(k.motivo2) : '') + ' · pedido em ' + siData(k.solicitado_em) + ' · ' + esc(k.gestor) + (k.produtos.length && k.tipo === 'parcial' ? ' · ' + esc(k.produtos.join(', ')) : '') + (k.valor_centavos !== undefined && k.valor_centavos !== null ? ' · ' + siBRL(k.valor_centavos) : '') + '</div>' +
        (k.retencao ? '<div class="small" style="margin-top:4px">Retenção: ' + esc(k.retencao) + '</div>' : '') + '</div>' +
        (d.pode_decidir ? '<div class="row row-wrap" style="gap:8px"><button type="button" class="btn btn-sm" data-efetiva="' + esc(k.id) + '">Efetivar</button><button type="button" class="btn btn-sm btn-ghost" data-reverte="' + esc(k.id) + '">Cliente retido</button></div>' : '<span class="small muted">A liderança efetiva ou reverte.</span>') + '</div></div>';
    }).join('') + '</div>' : '') +
    '<div class="card si-sec"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:flex-start"><div><h3>Onde está o churn</h3><div class="sub">Cancelamentos totais efetivados no período.</div></div>' +
      '<div class="fd2-filtro" id="ok-por" style="flex-wrap:wrap">' + POR.map(function (p) { return '<button type="button" data-v="' + p[0] + '"' + (OPK_POR === p[0] ? ' class="on"' : '') + '>' + p[1] + '</button>'; }).join('') + '</div></div>' +
      siBarras(d.por[OPK_POR] || [], function (x) { return x.quantidade; }, function (x) { return '<b>' + x.quantidade + '</b>' + (x.valor_centavos !== undefined ? ' · ' + siBRL(x.valor_centavos) : ''); }) + '</div>' +
    '<div class="card si-sec"><h3>Cancelamentos do período</h3><div class="sub">Ninguém é responsabilizado automaticamente: a classificação é feita pela liderança, caso a caso.</div>' +
      (d.cancelamentos.length ? '<div class="si-rola"><table class="tbl"><thead><tr><th>Cliente</th><th>Tipo</th><th>Encerrado em</th><th>Motivo</th><th>Gestor na época</th><th>Tempo de casa</th>' + (fin ? '<th>Mensalidade</th>' : '') + '<th>Classificação</th></tr></thead><tbody>' + d.cancelamentos.map(function (k) {
        return '<tr class="si-clic" data-c="' + esc(k.cliente_id) + '"><td><b style="font-weight:500">' + esc(k.cliente) + '</b></td><td>' + (k.status === 'revertido' ? siPino('verde', 'Retido') : (k.tipo === 'parcial' ? 'Parte dos serviços' : 'Total')) + '</td><td>' + (k.efetivo_em ? siData(k.efetivo_em) : '—') + '</td><td>' + esc(k.motivo) + '</td><td>' + esc(k.gestor) + '</td><td>' + siTempo(k.permanencia_dias) + '</td>' +
          (fin ? '<td>' + siBRL(k.valor_centavos) + '</td>' : '') + '<td>' + (k.status !== 'efetivado' ? '—' : (d.pode_decidir ? '<select data-cls="' + esc(k.id) + '" aria-label="Classificação" style="height:34px;font-size:13px;width:auto">' + siOpcoes(Object.keys(CLS).map(function (c) { return { id: c, nome: CLS[c] }; }), k.classificacao) + '</select>' : esc(CLS[k.classificacao] || ''))) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="si-vazio">Nenhum cancelamento efetivado neste período.</div>') + '</div></div>';
  siLigaFiltros(alvo, carregaOpChurn);
  siAbreClientes(alvo);
  alvo.querySelectorAll('#ok-por button').forEach(function (b) { b.addEventListener('click', function () { OPK_POR = b.dataset.v; desenhaOpChurn(); }); });
  alvo.querySelectorAll('[data-cls]').forEach(function (s) { s.addEventListener('change', async function () { const r = await siEnvia(null, 'op_cancelamento_salvar', { id: s.dataset.cls, acao: 'classificar', classificacao: s.value }, 'Classificação salva'); if (r) carregaOpChurn(); }); });
  alvo.querySelectorAll('[data-efetiva]').forEach(function (b) { b.addEventListener('click', function () { opDecideCancelamento(d.pedidos.filter(function (k) { return k.id === b.dataset.efetiva; })[0], 'efetivar'); }); });
  alvo.querySelectorAll('[data-reverte]').forEach(function (b) { b.addEventListener('click', function () { opDecideCancelamento(d.pedidos.filter(function (k) { return k.id === b.dataset.reverte; })[0], 'reverter'); }); });
  const novo = document.getElementById('ok-novo'); if (novo) novo.addEventListener('click', opEscolheParaCancelar);
  opAnima('painel-opchurn');
}
function opDecideCancelamento(k, acao) {
  const hoje = opHoje(), efetivar = acao === 'efetivar';
  siGaveta(efetivar ? 'Efetivar cancelamento' : 'Cliente retido', k.cliente,
    '<div class="small muted" style="margin-bottom:14px">' + (efetivar ? (k.tipo === 'parcial' ? 'O cliente continua ativo e perde só os serviços deste pedido.' : 'O cliente sai da base ativa nesta data e a mensalidade é contada como receita perdida. Renovações e onboarding em aberto se encerram junto.') : 'O pedido é encerrado, o cliente continua ativo e fica marcado como "em atenção".') + '</div><div class="si-form">' +
    (efetivar ? siCampo('Data de encerramento', '<input type="date" id="dk-data" value="' + esc(k.efetivo_em && k.efetivo_em <= hoje ? k.efetivo_em : hoje) + '" max="' + hoje + '">') : siCampo('O que foi feito para reter', '<textarea id="dk-ret" rows="3">' + esc(k.retencao) + '</textarea>', 'toda')) +
    '</div><div class="row" style="gap:10px;margin-top:18px"><button type="button" class="btn" id="dk-ok">' + (efetivar ? 'Efetivar cancelamento' : 'Confirmar retenção') + '</button></div>');
  document.getElementById('dk-ok').addEventListener('click', async function () {
    const r = await siEnvia(this, 'op_cancelamento_salvar', efetivar ? { id: k.id, acao: 'efetivar', efetivo_em: siV('dk-data') } : { id: k.id, acao: 'reverter', retencao: siV('dk-ret') }, efetivar ? 'Cancelamento efetivado' : 'Cliente retido');
    if (r) { siFecha(); carregaOpChurn(); }
  });
}
async function opEscolheParaCancelar() {
  siGaveta('Registrar pedido de cancelamento', '', '<div class="spinner"></div>');
  try {
    const lista = (await apiOp('op_clientes')).clientes.filter(function (c) { return c.status !== 'cancelado'; });
    document.getElementById('g-corpo').innerHTML = siCampo('Cliente', '<select id="ec-cli">' + siOpcoes(lista.map(function (c) { return { id: c.id, nome: c.nome + ' — ' + c.gestor }; }), '', 'Escolha o cliente…') + '</select>') + '<div id="si-acao"></div>';
    document.getElementById('ec-cli').addEventListener('change', function () {
      const c = lista.filter(function (x) { return x.id === document.getElementById('ec-cli').value; })[0], alvo = document.getElementById('si-acao');
      if (!c) { alvo.innerHTML = ''; return; }
      opFormCancelamento(c, alvo, function () { siFecha(); carregaOpChurn(); });
    });
  } catch (e) { document.getElementById('g-corpo').innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
}

/* ============================================================
   TELA — CLIENTES EM RISCO
   ============================================================ */
async function carregaOpRisco() {
  const alvo = document.getElementById('painel-oprisco');
  if (!alvo) return;
  if (!OPX) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPX = await apiOp('op_riscos'); desenhaOpRisco(); } catch (e) { siErro(alvo, e); }
}
function desenhaOpRisco() {
  const alvo = document.getElementById('painel-oprisco'), d = OPX, ct = d.contagem, pode = OPB.eu.mexer;
  const saudaveis = d.todos.filter(function (c) { return c.saude === 'saudavel'; });
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">O radar da retenção: quem precisa de atenção antes de virar cancelamento, por quê, quem está cuidando e até quando.</div></div></div>' +
    '<div class="si-kpis">' + siTile('Saudáveis', siNum(ct.saudavel), 'de ' + siNum(d.total) + ' clientes') + siTile('Em atenção', siNum(ct.atencao)) + siTile('Críticos', siNum(ct.critico)) + siTile('Solicitaram cancelamento', siNum(ct.cancelamento)) +
      (d.em_risco_centavos !== undefined ? siTile('Receita recorrente em risco', siBRL(d.em_risco_centavos)) : '') + '</div>' +
    (d.criticos_sem_plano ? '<div class="si-aviso"><b>' + d.criticos_sem_plano + (d.criticos_sem_plano === 1 ? ' cliente crítico está' : ' clientes críticos estão') + ' sem plano de ação.</b></div>' : '') +
    (pode && saudaveis.length ? '<div class="card si-sec"><h3>Marcar um cliente</h3><div class="op-filtros" style="margin-top:10px"><select id="ox-cli" aria-label="Cliente" style="min-width:240px">' + siOpcoes(saudaveis.map(function (c) { return { id: c.id, nome: c.nome + ' — ' + c.gestor }; }), '', 'Escolha um cliente saudável…') + '</select><button type="button" class="btn btn-sm" id="ox-marca">Avaliar saúde</button></div></div>' : '') +
    ((d.em_atraso || []).length ? '<div class="card si-sec"><h3>Sinal do Financeiro</h3><div class="sub">Estão com cobrança em atraso e ainda marcados como saudáveis. Vale avaliar.</div><div class="si-rola"><table class="tbl" style="min-width:0"><tbody>' +
      d.em_atraso.map(function (c) { return '<tr><td>' + esc(c.nome) + '</td><td>' + esc(c.gestor) + '</td><td style="text-align:right">' + (pode ? '<button type="button" class="btn btn-sm btn-ghost" data-avalia="' + esc(c.id) + '" data-nome="' + esc(c.nome) + '">Avaliar</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '') +
    '<div class="card si-sec"><h3>Clientes em risco <span class="small muted" style="font-weight:400">(' + d.clientes.length + ')</span></h3><div class="sub">Do mais grave para o mais leve.</div>' +
      (d.clientes.length ? d.clientes.map(function (c) {
        const r = c.risco || {}, atrasado = r.prazo && r.prazo < OPB.hoje;
        return '<div class="si-caixa"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><b>' + esc(c.nome) + '</b> ' + siSaude(c) + '<div class="small muted" style="margin-top:4px">' + esc(c.gestor) + ' · ' + siTempo(c.permanencia_dias) + ' de casa' + (c.mensalidade_centavos !== undefined && c.mensalidade_centavos !== null ? ' · ' + siBRL(c.mensalidade_centavos) : '') + (c.renovacao_em ? ' · renova em ' + siData(c.renovacao_em) : '') + '</div></div>' +
          '<div class="row row-wrap" style="gap:8px">' + (pode ? '<button type="button" class="btn btn-sm" data-avalia="' + esc(c.id) + '">Atualizar</button>' : '') + '<button type="button" class="btn btn-sm btn-ghost" data-ficha="' + esc(c.id) + '">Abrir ficha</button></div></div>' +
          '<dl class="si-dl" style="margin-top:10px"><dt>Motivos</dt><dd>' + esc((r.motivos || []).join(' · ') || '—') + '</dd><dt>Responsável</dt><dd>' + esc(r.responsavel || 'ninguém definido') + '</dd><dt>Plano de ação</dt><dd>' + esc(r.plano || 'sem plano') + '</dd>' +
          '<dt>Prazo</dt><dd>' + (r.prazo ? siData(r.prazo) + (atrasado ? ' <span style="color:var(--red)">(vencido)</span>' : '') : '—') + (r.proximo_contato ? ' · próximo contato ' + siData(r.proximo_contato) : '') + '</dd>' + (r.status_recuperacao ? '<dt>Andamento</dt><dd>' + esc(r.status_recuperacao) + '</dd>' : '') + '</dl></div>';
      }).join('') : '<div class="si-vazio">Nenhum cliente em risco no momento.</div>') + '</div></div>';
  const abre = function (c) { siGaveta('Saúde do cliente', c.nome, '<div id="si-acao"></div>'); opFormRisco(c, document.getElementById('si-acao'), function () { siFecha(); carregaOpRisco(); }); document.getElementById('si-nao').addEventListener('click', siFecha); };
  alvo.querySelectorAll('[data-avalia]').forEach(function (b) { b.addEventListener('click', function () {
    const c = d.clientes.filter(function (x) { return x.id === b.dataset.avalia; })[0] || { id: b.dataset.avalia, nome: b.dataset.nome || (d.todos.filter(function (x) { return x.id === b.dataset.avalia; })[0] || {}).nome, saude: 'saudavel', risco: null };
    abre(c);
  }); });
  alvo.querySelectorAll('[data-ficha]').forEach(function (b) { b.addEventListener('click', function () { opFicha(b.dataset.ficha); }); });
  const m = document.getElementById('ox-marca'); if (m) m.addEventListener('click', function () { const c = saudaveis.filter(function (x) { return x.id === siV('ox-cli'); })[0]; if (!c) return toast('Escolha o cliente', true); abre({ id: c.id, nome: c.nome, saude: 'saudavel', risco: null }); });
}

/* ============================================================
   TELA — FECHAMENTO SEMANAL
   ============================================================ */
const SI_TXT_GESTOR = [['dificuldades', 'Principais dificuldades da semana'], ['atencao', 'Clientes que precisam de atenção'], ['problemas', 'Problemas operacionais'], ['acoes', 'Ações realizadas'], ['pendencias', 'Pendências'], ['estrategia', 'Estratégia para a próxima semana'], ['solicitacoes', 'Solicitações para a liderança']];
const SI_TXT_LIDER = [['analise', 'Análise da semana'], ['gargalos', 'Gargalos'], ['prioridades', 'Prioridades da próxima semana']];
const SI_NUM = [['ativos_inicio', 'Ativos no início'], ['novos', 'Novos clientes'], ['transferencias_recebidas', 'Recebidos por transferência'], ['transferencias_realizadas', 'Transferidos'], ['reativados', 'Reativados / retomados'], ['cancelados', 'Cancelados'], ['suspensos', 'Suspensos'],
  ['ativos_fim', 'Ativos no fim'], ['elegiveis_renovacao', 'Elegíveis para renovação'], ['renovados', 'Renovados'], ['em_risco', 'Em risco'], ['renovacoes_proxima_semana', 'Renovações na próxima semana']];
async function carregaOpFecha() {
  const alvo = document.getElementById('painel-opfecha');
  if (!alvo) return;
  if (!OPW) alvo.innerHTML = '<div class="spinner"></div>';
  try { await opBase(); OPW = await apiOp('op_fechamentos', { params: OPW_SEMANA ? { semana: OPW_SEMANA } : {} }); desenhaOpFecha(); } catch (e) { OPW_SEMANA = ''; siErro(alvo, e); }
}
function desenhaOpFecha() {
  const alvo = document.getElementById('painel-opfecha'), d = OPW, DIAS = ['', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
  const cartao = function (f, extra) {
    const n = f.numeros;
    return '<div class="si-gcard" role="button" tabindex="0" data-f="' + f.nivel + '|' + f.dono_id + '"><div class="topo" style="padding-right:0;justify-content:space-between;flex-wrap:wrap"><b>' + esc(f.nome) + '</b>' + siPino(SI_FECH_COR[f.status] || '', f.status_nome) + '</div>' +
      '<div class="si-mini"><div><span>Ativos no início</span><b>' + n.ativos_inicio + '</b></div><div><span>Ativos no fim</span><b>' + n.ativos_fim + '</b></div><div><span>Novos</span><b>' + n.novos + '</b></div><div><span>Cancelados</span><b>' + n.cancelados + '</b></div></div>' +
      '<div class="small muted" style="margin-top:10px">' + (f.fotografia ? 'Números fotografados no envio' + (f.versao > 1 ? ' · versão ' + f.versao : '') : 'Números ao vivo (ainda não enviado)') + (extra ? ' · ' + extra : '') + '</div></div>';
  };
  const bloco = function (titulo, sub, itens) { return itens.length ? '<h3 style="font-size:15.5px;margin:22px 0 4px">' + titulo + '</h3><div class="small muted" style="margin-bottom:12px">' + sub + '</div><div class="si-grade">' + itens.join('') + '</div>' : ''; };
  alvo.innerHTML = '<div class="op">' +
    '<div class="op-cab"><div><div class="small muted">A prestação de contas da semana: Gestores → Líderes → Head. Os números vêm do sistema; cada um escreve só a análise. No envio, os números são fotografados.</div>' +
      '<div class="small" style="margin-top:4px"><b>Semana de ' + siData(d.semana) + ' a ' + siData(d.semana_fim) + '</b>' + (d.atual ? ' · semana atual · fechamento na ' + DIAS[d.dia_do_fechamento] : '') + '</div></div>' +
      '<div class="row" style="gap:8px"><button type="button" class="btn btn-sm btn-ghost" id="ow-ant">← Semana anterior</button>' + (d.proxima ? '<button type="button" class="btn btn-sm btn-ghost" id="ow-prox">Semana seguinte →</button>' : '') + '</div></div>' +
    (d.head ? bloco('Operação', 'O fechamento da Head: consolida os líderes e encerra a semana.', [cartao(d.head, d.head.lideres.aprovados + ' de ' + d.head.lideres.total + ' líderes aprovados')]) : '') +
    bloco('Líderes', 'Cada líder revisa os gestores da equipe e envia o consolidado para a Head.', d.lideres.map(function (l) { return cartao(l, l.equipe.aprovados + ' de ' + l.equipe.gestores + ' gestores aprovados' + (l.equipe.aguardando ? ' · ' + l.equipe.aguardando + ' aguardando você' : '')); })) +
    bloco('Gestores', 'Cada gestor confere os números da própria carteira, escreve a análise e envia ao líder.', d.gestores.map(function (g) { return cartao(g); })) +
    (!d.gestores.length && !d.lideres.length && !d.head ? '<div class="card si-vazio">Nenhum fechamento para mostrar. Cadastre os gestores em Gestores de tráfego.</div>' : '') + '</div>';
  document.getElementById('ow-ant').addEventListener('click', function () { OPW_SEMANA = d.anterior; OPW = null; carregaOpFecha(); });
  const px = document.getElementById('ow-prox'); if (px) px.addEventListener('click', function () { OPW_SEMANA = d.proxima; OPW = null; carregaOpFecha(); });
  alvo.querySelectorAll('[data-f]').forEach(function (el) {
    const abre = function () { const p = el.dataset.f.split('|'); opAbreFechamento((p[0] === 'head' ? [d.head] : (p[0] === 'lider' ? d.lideres : d.gestores)).filter(function (f) { return f.dono_id === p[1]; })[0]); };
    el.addEventListener('click', abre); el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') abre(); });
  });
}
function opAbreFechamento(f) {
  const d = OPW, eu = d.eu, n = f.numeros, campos = f.nivel === 'gestor' ? SI_TXT_GESTOR : SI_TXT_LIDER;
  const aberto = ['nao_iniciado', 'preenchendo', 'correcao'].indexOf(f.status) >= 0;
  const podePreencher = eu.mexer && aberto && (f.nivel === 'gestor' || eu.nivel === 'tudo' || (f.nivel === 'lider' && eu.lider_id === f.dono_id));
  const podeValidar = eu.mexer && (f.nivel === 'gestor' ? (eu.nivel === 'tudo' || (eu.nivel === 'lider' && eu.lider_id === f.lider_id)) : eu.nivel === 'tudo');
  const nomes = n.nomes || {}, lista = function (rot, l) { return (l || []).length ? '<dt>' + rot + '</dt><dd>' + esc(l.join(', ')) + '</dd>' : ''; };
  const envia = f.nivel === 'gestor' ? 'Enviar ao líder' : (f.nivel === 'lider' ? 'Enviar à Head' : 'Finalizar a semana');
  siGaveta('Fechamento — ' + f.nome, 'Semana de ' + siData(d.semana) + ' a ' + siData(d.semana_fim) + ' · ' + f.status_nome,
    (f.parecer && f.parecer.observacao ? '<div class="si-aviso"><b>' + (f.parecer.acao === 'aprovar' ? 'Parecer' : 'Correção solicitada') + ' por ' + esc(f.parecer.por || '') + ':</b> ' + esc(f.parecer.observacao) + '</div>' : '') +
    '<div class="small muted" style="margin-bottom:10px">' + (f.fotografia ? 'Números fotografados no envio' + (f.enviado_por ? ' por ' + esc(f.enviado_por) : '') + (f.versao > 1 ? ' — versão ' + f.versao + ' (' + f.versoes_anteriores + ' anterior' + (f.versoes_anteriores === 1 ? '' : 'es') + ' guardada' + (f.versoes_anteriores === 1 ? '' : 's') + ')' : '') + '.' : 'Números calculados agora pelo sistema, a partir do histórico. Ninguém digita número aqui.') + '</div>' +
    '<div class="si-kpis" style="grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px">' + SI_NUM.map(function (x) { return '<div class="si-kpi parado" style="padding:10px 12px"><div class="rot" style="padding:0;font-size:11.5px">' + x[1] + '</div><div class="num" style="font-size:20px">' + siNum(n[x[0]]) + '</div></div>'; }).join('') + '</div>' +
    (n.ajuste ? '<div class="small muted" style="margin:-12px 0 12px">' + siValor(n.ajuste, 'saldo') + ' por troca de equipe de gestor durante a semana.</div>' : '') +
    (n.consolidado ? '<div class="si-caixa" style="margin-top:0"><b>Consolidação</b><div class="small" style="margin-top:6px">' + n.consolidado.aprovados + ' de ' + n.consolidado.recebidos + ' fechamentos recebidos estavam aprovados no envio' + (n.consolidado.pendentes.length ? ' · pendentes: ' + esc(n.consolidado.pendentes.join(', ')) : '') + '.</div></div>' : '') +
    '<dl class="si-dl" style="margin-bottom:16px">' + lista('Novos', nomes.novos) + lista('Recebidos', nomes.recebidos) + lista('Transferidos', nomes.transferidos) + lista('Cancelados', nomes.cancelados) + lista('Reativados', nomes.reativados) + lista('Renovados', nomes.renovados) + lista('Em risco', nomes.em_risco) + lista('Renovam na próxima semana', nomes.a_renovar) + '</dl>' +
    campos.map(function (c) { return siCampo(c[1], '<textarea rows="3" data-txt="' + c[0] + '"' + (podePreencher ? '' : ' disabled') + '>' + esc((f.texto || {})[c[0]] || '') + '</textarea>'); }).join('') +
    (podePreencher ? '<div class="row row-wrap" style="gap:10px;margin-top:16px"><button type="button" class="btn btn-ghost" id="fw-salva">Salvar rascunho</button><button type="button" class="btn" id="fw-envia">' + envia + '</button></div>' +
      (f.nivel === 'lider' && f.equipe && f.equipe.pendentes + f.equipe.aguardando > 0 ? '<div class="small muted" style="margin-top:8px">Atenção: ' + (f.equipe.pendentes + f.equipe.aguardando) + ' fechamento(s) de gestor ainda não aprovado(s). Você pode enviar mesmo assim — a pendência fica registrada.</div>' : '') : '') +
    (podeValidar && f.status === 'enviado' && f.nivel !== 'head' ? '<div class="si-caixa"><b>Validação</b>' + siCampo('Observação (obrigatória para pedir correção)', '<textarea id="fw-obs" rows="2"></textarea>') + '<div class="row row-wrap" style="gap:10px;margin-top:10px"><button type="button" class="btn btn-sm" id="fw-aprova">Aprovar</button><button type="button" class="btn btn-sm btn-ghost" id="fw-corrige">Pedir correção</button></div></div>' : '') +
    (podeValidar && (f.status === 'aprovado' || f.status === 'finalizado') ? '<div class="si-caixa"><b>Reabrir</b><div class="small muted" style="margin-top:4px">A versão atual fica guardada no histórico; o novo envio vira uma versão nova.</div>' + siCampo('O que precisa ser corrigido', '<textarea id="fw-obs" rows="2"></textarea>') + '<button type="button" class="btn btn-sm btn-ghost" id="fw-reabre" style="margin-top:10px">Reabrir para correção</button></div>' : '') +
    (!podePreencher && aberto && !eu.mexer ? '<div class="small muted">O seu acesso é só de consulta.</div>' : ''));
  const texto = function () { const t = {}; document.querySelectorAll('#g-corpo [data-txt]').forEach(function (x) { t[x.dataset.txt] = x.value; }); return t; };
  const manda = async function (botao, acao, extra, certo) {
    const r = await siEnvia(botao, 'op_fechamento_salvar', Object.assign({ nivel: f.nivel, dono_id: f.dono_id, semana: d.semana, acao: acao }, extra || {}), certo);
    if (r) { OPW = await apiOp('op_fechamentos', { params: { semana: d.semana } }); desenhaOpFecha(); if (acao === 'salvar') return; siFecha(); }
  };
  const liga = function (id, fn) { const e = document.getElementById(id); if (e) e.addEventListener('click', fn); };
  liga('fw-salva', function () { manda(this, 'salvar', { texto: texto() }, 'Rascunho salvo'); });
  liga('fw-envia', function () {
    if (!confirm(envia + '? Os números da semana serão fotografados agora e o texto não poderá mais ser editado (só se pedirem correção).')) return;
    manda(this, f.nivel === 'head' ? 'finalizar' : 'enviar', { texto: texto() }, f.nivel === 'head' ? 'Semana finalizada' : 'Fechamento enviado');
  });
  liga('fw-aprova', function () { manda(this, 'aprovar', { observacao: siV('fw-obs') }, 'Fechamento aprovado'); });
  liga('fw-corrige', function () { manda(this, 'corrigir', { observacao: siV('fw-obs') }, 'Correção solicitada'); });
  liga('fw-reabre', function () { manda(this, 'reabrir', { observacao: siV('fw-obs') }, 'Fechamento reaberto'); });
}
