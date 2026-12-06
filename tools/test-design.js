'use strict';
// ============================================================
// TESTE — NOVO DESIGN (a escolha de aparencia de cada pessoa)
//
// O que este teste prova, no servidor:
//   - a escolha e POR PESSOA: a Ana no novo nao muda a tela do Beto;
//   - a escolha fica gravada: sair e entrar de novo nao perde;
//   - o tour fica anotado como visto, e nao volta sozinho;
//   - ninguem consegue mexer na aparencia de outro usuario;
//   - nada disso depende de modulo nem de nivel de acesso;
//   - o novo design nao criou tabela, nem copiou dado nenhum.
//
// Uso:  ADMIN_PASSWORD="sua-senha" node tools/test-design.js
// (com o dev-server e o espelho do banco rodando)
// ============================================================
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BANCO = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321') + '/rest/v1/';
const SENHA = process.env.ADMIN_PASSWORD || process.env.ADMIN_SECRET || '';
const aparencia = require('../api/_lib/aparencia.js');
const perms = require('../api/_lib/perms.js');
let ok = 0, falhas = 0;

if (!SENHA) { console.error('Falta a senha. Rode:  ADMIN_PASSWORD="sua-senha" node tools/test-design.js'); process.exit(1); }

function check(nome, cond, extra) {
  if (cond) { ok++; console.log('  ok   ' + nome); }
  else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
async function adm(action, body, token) {
  const cab = { 'Content-Type': 'application/json' };
  if (token) cab.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api/admin?action=' + action, { method: body ? 'POST' : 'GET', headers: cab, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(function () { return { ok: false, error: 'resposta invalida' }; });
  j._status = r.status;
  return j;
}
async function banco(tabela, metodo, query, corpo) {
  const r = await fetch(BANCO + tabela + (query ? '?' + query : ''), {
    method: metodo || 'GET',
    headers: { apikey: 'x', Authorization: 'Bearer x', 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { return t; }
}
const entra = (email, senha) => adm('login', { email: email, password: senha });

(async function () {
  console.log('\n=== NOVO DESIGN — a escolha de cada pessoa ===\n');

  // mesa limpa: sobra de rodada anterior
  for (const x of (await banco('panel_users', 'GET', 'select=id,email'))) {
    if (/\.test$/.test(String(x.email || ''))) await banco('panel_users', 'DELETE', 'id=eq.' + x.id);
  }

  /* ---------------------------------------------------------- */
  console.log('-- a regra, sozinha (sem servidor) --');
  let a = aparencia.de(null, {});
  check('senha mestra: classico, com convite, guardado no navegador',
    a.design === 'classico' && a.convite === true && a.guardado === 'navegador' && a.pode_trocar === true, a);
  a = aparencia.de({ design: null, design_tour_em: null }, {});
  check('pessoa que nunca escolheu: classico + convite', a.design === 'classico' && a.convite === true && a.guardado === 'conta' && a.tour_visto === false, a);
  a = aparencia.de({ design: 'novo', design_tour_em: null }, {});
  check('escolheu o novo e ainda nao viu o tour', a.design === 'novo' && a.convite === false && a.tour_visto === false, a);
  a = aparencia.de({ design: 'novo', design_tour_em: '2026-12-02T10:00:00Z' }, {});
  check('escolheu o novo e ja viu o tour', a.design === 'novo' && a.tour_visto === true, a);
  a = aparencia.de({ design: 'classico' }, {});
  check('escolheu o classico: fica no classico, sem convite', a.design === 'classico' && a.convite === false, a);
  a = aparencia.de({ design: 'roxo-com-bolinhas' }, {});
  check('valor estranho no banco e tratado como "nunca escolheu"', a.design === 'classico' && a.convite === true && a.escolha === null, a);
  check('modo desconhecido vira "opcional"', aparencia.modoDe({ design_modo: 'qualquer' }) === 'opcional' && aparencia.modoDe(null) === 'opcional');

  a = aparencia.de({ design: null }, { design_modo: 'novo_padrao' });
  check('modo novo_padrao: quem nunca escolheu ja entra no novo, sem convite', a.design === 'novo' && a.convite === false && a.pode_trocar === true, a);
  a = aparencia.de({ design: 'classico' }, { design_modo: 'novo_padrao' });
  check('modo novo_padrao: quem escolheu o classico continua no classico', a.design === 'classico', a);
  a = aparencia.de({ design: 'classico' }, { design_modo: 'novo_todos' });
  check('modo novo_todos: todo mundo no novo, sem botao de voltar', a.design === 'novo' && a.pode_trocar === false && a.convite === false, a);

  check('remendo: design valido vira patch com a data da escolha',
    (function () { const r = aparencia.remendo({ design: 'novo' }, {}); return r.patch && r.patch.design === 'novo' && !!r.patch.design_escolhido_em && !('design_tour_em' in r.patch); })());
  check('remendo: tour visto grava so a data do tour',
    (function () { const r = aparencia.remendo({ tour: true }, {}); return r.patch && !!r.patch.design_tour_em && !('design' in r.patch); })());
  check('remendo: design inventado e recusado', !!aparencia.remendo({ design: 'azul' }, {}).erro);
  check('remendo: pedido vazio e recusado', !!aparencia.remendo({}, {}).erro && !!aparencia.remendo(null, {}).erro);
  check('remendo: no modo novo_todos nao da para voltar ao classico', !!aparencia.remendo({ design: 'classico' }, { design_modo: 'novo_todos' }).erro);
  check('remendo: so mexe em colunas de aparencia (nunca em papel, senha ou modulos)',
    Object.keys(aparencia.remendo({ design: 'novo', tour: true, role: 'dono', modulos: null, password_hash: 'x', id: 'outro' }, {}).patch).sort().join(',') ===
      'design,design_escolhido_em,design_tour_em');

  /* ---------------------------------------------------------- */
  console.log('\n-- o servidor --');
  const T = (await adm('login', { password: SENHA })).token;
  check('a senha mestra entrou', !!T);
  const euM = await adm('usuarios_eu', null, T);
  check('usuarios_eu devolve a aparencia', euM.ok && euM.aparencia && euM.aparencia.design === 'classico' && euM.aparencia.guardado === 'navegador', euM.aparencia);
  const salvaM = await adm('aparencia_salvar', { design: 'novo' }, T);
  check('senha mestra: o servidor aceita e avisa que a escolha fica no navegador',
    salvaM.ok && salvaM.aparencia.guardado === 'navegador', salvaM);
  check('sem login ninguem mexe em aparencia', (await adm('aparencia_salvar', { design: 'novo' }, '')).ok === false);
  check('a acao e livre de modulo e de nivel (qualquer pessoa logada pode)',
    perms.SEM_MODULO.indexOf('aparencia_salvar') >= 0 && perms.permite('leitura', 'aparencia_salvar') === true &&
    perms.moduloPermite('leitura', ['comercial'], 'aparencia_salvar') === true);

  // dois usuarios de verdade: Ana e Beto
  const SUF = Date.now().toString(36);
  const SEN = 'SenhaForte' + SUF + '9';
  async function cria(nome, papel, extra) {
    const r = await adm('usuario_salvar', Object.assign({ name: nome + ' ' + SUF, email: nome.toLowerCase() + '.' + SUF + '@start.test', role: papel }, extra || {}), T);
    if (!r.ok) throw new Error('nao criou ' + nome + ': ' + r.error);
    const s = await adm('convite_senha', { t: r.convite.link.split('t=')[1].split('&')[0], password: SEN });
    if (!s.ok) throw new Error('senha de ' + nome + ': ' + s.error);
    return { id: r.usuario.id, email: r.usuario.email };
  }
  const ANA = await cria('Ana', 'rh');
  const BETO = await cria('Beto', 'rh', { modulos: ['comercial'] });

  let la = await entra(ANA.email, SEN), lb = await entra(BETO.email, SEN);
  check('Ana e Beto entraram', la.ok && lb.ok, [la.error, lb.error]);
  check('o login ja diz a aparencia (a tela nasce certa, sem piscar)',
    la.aparencia && la.aparencia.design === 'classico' && la.aparencia.convite === true && la.aparencia.guardado === 'conta', la.aparencia);
  check('primeiro acesso dos dois: classico, com convite',
    (await adm('usuarios_eu', null, la.token)).aparencia.convite === true && (await adm('usuarios_eu', null, lb.token)).aparencia.convite === true);

  console.log('\n-- Ana escolhe o novo, Beto escolhe o classico --');
  const sa = await adm('aparencia_salvar', { design: 'novo' }, la.token);
  check('Ana: novo design guardado', sa.ok && sa.aparencia.design === 'novo' && sa.aparencia.convite === false && sa.aparencia.tour_visto === false, sa.aparencia);
  let euB = (await adm('usuarios_eu', null, lb.token)).aparencia;
  check('Beto NAO mudou: continua classico e ainda com o convite por responder', euB.design === 'classico' && euB.convite === true, euB);
  const sb = await adm('aparencia_salvar', { design: 'classico' }, lb.token);
  check('Beto: design classico guardado, e o convite nao volta', sb.ok && sb.aparencia.design === 'classico' && sb.aparencia.convite === false, sb.aparencia);
  check('Ana NAO mudou por causa do Beto', (await adm('usuarios_eu', null, la.token)).aparencia.design === 'novo');

  const linhaA = (await banco('panel_users', 'GET', 'id=eq.' + ANA.id))[0];
  const linhaB = (await banco('panel_users', 'GET', 'id=eq.' + BETO.id))[0];
  check('no banco: cada um com a sua escolha, na propria linha',
    linhaA.design === 'novo' && linhaB.design === 'classico' && !!linhaA.design_escolhido_em && !!linhaB.design_escolhido_em, [linhaA.design, linhaB.design]);
  check('a escolha nao tocou em papel, modulos nem senha',
    linhaA.role === 'rh' && linhaB.role === 'rh' && JSON.stringify(linhaB.modulos) === '["comercial"]' && !!linhaA.password_hash);

  console.log('\n-- ninguem mexe na aparencia do outro --');
  const invade = await adm('aparencia_salvar', { design: 'classico', id: ANA.id, user_id: ANA.id, email: ANA.email }, lb.token);
  check('Beto mandando o id da Ana: a mudanca cai na linha DELE, nao na dela',
    invade.ok && (await banco('panel_users', 'GET', 'id=eq.' + ANA.id))[0].design === 'novo');
  check('pedido torto e recusado sem gravar nada',
    (await adm('aparencia_salvar', { design: 'neon' }, la.token)).ok === false &&
    (await adm('aparencia_salvar', {}, la.token)).ok === false &&
    (await banco('panel_users', 'GET', 'id=eq.' + ANA.id))[0].design === 'novo');

  console.log('\n-- o tour --');
  check('antes de ver: tour_visto falso', (await adm('usuarios_eu', null, la.token)).aparencia.tour_visto === false);
  const st = await adm('aparencia_salvar', { tour: true }, la.token);
  check('terminou (ou pulou) o tour: fica anotado', st.ok && st.aparencia.tour_visto === true && st.aparencia.design === 'novo', st.aparencia);
  check('o tour da Ana nao marca o do Beto', (await adm('usuarios_eu', null, lb.token)).aparencia.tour_visto === false);

  console.log('\n-- sair e entrar de novo --');
  la = await entra(ANA.email, SEN); lb = await entra(BETO.email, SEN);
  check('Ana volta no novo, com o tour ja visto e sem convite',
    la.aparencia.design === 'novo' && la.aparencia.tour_visto === true && la.aparencia.convite === false, la.aparencia);
  check('Beto volta no classico, sem convite', lb.aparencia.design === 'classico' && lb.aparencia.convite === false, lb.aparencia);

  console.log('\n-- trocar depois --');
  let t1 = await adm('aparencia_salvar', { design: 'classico' }, la.token);
  check('Ana: Novo → Classico', t1.ok && t1.aparencia.design === 'classico' && t1.aparencia.tour_visto === true);
  t1 = await adm('aparencia_salvar', { design: 'novo' }, la.token);
  check('Ana: Classico → Novo (e o tour continua marcado como visto)', t1.ok && t1.aparencia.design === 'novo' && t1.aparencia.tour_visto === true);
  t1 = await adm('aparencia_salvar', { design: 'novo' }, lb.token);
  check('Beto: Classico → Novo (para ele o tour ainda e novidade)', t1.ok && t1.aparencia.design === 'novo' && t1.aparencia.tour_visto === false);

  console.log('\n-- mesmos dados nos dois designs --');
  const m1 = await adm('usuarios_eu', null, la.token);
  await adm('aparencia_salvar', { design: 'classico' }, la.token);
  const m2 = await adm('usuarios_eu', null, la.token);
  check('o menu, os modulos e o vinculo da pessoa sao identicos no novo e no classico',
    JSON.stringify(m1.menu) === JSON.stringify(m2.menu) && JSON.stringify(m1.modulos) === JSON.stringify(m2.modulos) &&
    JSON.stringify(m1.usuario) === JSON.stringify(m2.usuario) && JSON.stringify(m1.comercial) === JSON.stringify(m2.comercial));
  const mb = await adm('usuarios_eu', null, lb.token);
  check('Beto (so Comercial) continua vendo so o Comercial, em qualquer design',
    mb.menu.length > 0 && mb.menu.every((x) => /^cm|^meta|^gamificacao$|^contratos$/.test(x)), mb.menu);
  check('e continua barrado no Financeiro', (await adm('fin_lista', null, lb.token))._status === 403);

  console.log('\n-- o novo design e so tinta: nada de tabela nova, nada de dado copiado --');
  const raiz = path.join(__dirname, '..');
  const sql = fs.readFileSync(path.join(raiz, 'sql', '2026-12-02-novo-design.sql'), 'utf8').replace(/--.*$/gm, '');
  check('a migracao nao cria tabela nem copia dado', !/create\s+table/i.test(sql) && !/insert\s+into/i.test(sql) && !/\bupdate\s+public/i.test(sql));
  check('so acrescenta colunas em panel_users, e pode rodar mais de uma vez',
    /alter table public\.panel_users/i.test(sql) && (sql.match(/add column if not exists/gi) || []).length === 3 && !/drop\s+(table|column)/i.test(sql));
  const css = fs.readFileSync(path.join(raiz, 'public', 'novo.css'), 'utf8');
  const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const fora = semComentario.split('}').map((b) => b.trim()).filter(Boolean).map((b) => b.split('{')[0].trim())
    .filter((sel) => sel && !/^@/.test(sel) && !/^(from|to|\d+%)/.test(sel));
  const semTrava = fora.filter((sel) => sel.split(',').some((s) => {
    s = s.trim();
    return s && !/data-design="novo"/.test(s) && !/^\.(ap|nv)-/.test(s);
  }));
  check('novo.css: toda regra ou depende de data-design="novo" ou e de uma peca nova (.ap-/.nv-) — o classico nao e tocado',
    semTrava.length === 0, semTrava.slice(0, 5));
  const admin = fs.readFileSync(path.join(raiz, 'public', 'admin.html'), 'utf8');
  check('o painel carrega o novo.css por ultimo e o design.js antes de iniciar',
    admin.indexOf('<link rel="stylesheet" href="/novo.css">') > admin.lastIndexOf('</style>') &&
    admin.indexOf('/js/design.js') > 0 && admin.indexOf('/js/design.js') < admin.indexOf('/js/admin-inicio.js'));
  const jsDir = path.join(raiz, 'public', 'js');
  const telas = fs.readdirSync(jsDir).filter((f) => /^admin-/.test(f));
  const duplicadas = telas.filter((f) => /(old|new|novo|classico)/i.test(f));
  check('nao existe tela duplicada (nada de FinanceiroOld / FinanceiroNew)', duplicadas.length === 0, duplicadas);
  const design = fs.readFileSync(path.join(jsDir, 'design.js'), 'utf8');
  check('o design.js nao busca nem calcula dado de negocio (so conversa com aparencia_salvar)',
    (design.match(/api\('([a-z_]+)'/g) || []).join() === "api('aparencia_salvar'" && !/fetch\(/.test(design));
  check('o tour tem exatamente 4 passos, com os titulos pedidos',
    ['Navegação mais simples', 'Informações mais claras', 'Encontre tudo mais rápido', 'Mais rápido e agradável de usar'].every((t) => design.indexOf("titulo: '" + t + "'") > 0) &&
    (design.match(/\{ titulo: '/g) || []).length === 4);

  // limpeza
  for (const p of [ANA, BETO]) await banco('panel_users', 'DELETE', 'id=eq.' + p.id);

  console.log('\n----------------------------------------');
  console.log(ok + ' passaram · ' + falhas + ' falharam');
  process.exit(falhas ? 1 : 0);
})().catch(function (e) { console.error('EXPLODIU:', e.message); process.exit(1); });
