# StartDigital — regras do projeto

Este arquivo é lido pelo Claude antes de qualquer trabalho neste repositório.
Ele guarda o que já foi combinado com o dono do sistema. Siga tudo daqui; se
um pedido novo contrariar uma regra, avise antes de fazer.

> Este repositório pode estar público. **Nunca** escreva chave, senha, token,
> e-mail pessoal, telefone ou dado de cliente em arquivo nenhum daqui.

## 1. Com quem você está falando

- O dono do sistema **não é programador**. Explique como para uma criança de
  10 anos: frases curtas, sem jargão, dizendo onde clicar.
- **Pergunta é pergunta.** Se ele perguntar "como faço X?" ou "é possível?",
  responda. Não comece a construir nem a publicar sem ele pedir.
- Ao terminar, diga em português simples: o que mudou, o que foi testado, o
  que **não** foi possível testar, e o que fica para ele fazer.
- Não diga que algo "está funcionando" sem ter visto funcionar. Se só rodou
  com serviço de mentira, diga isso.
- **REGRA SAGRADA: mudou variável de ambiente na Vercel = fazer Redeploy.**
  Sempre lembre disso quando pedir uma variável.

## 2. O que é o sistema

Sistema interno da StartDigital (agência de marketing). Um site só, com
vários módulos no painel `/admin`:

| Módulo | O que cuida |
|---|---|
| Vagas | vagas, triagem (Kanban), candidatos, pré-qualificação por IA no WhatsApp, agenda de entrevistas, recrutadores |
| Colaboradores | time, avisos, Space (benefício sacado por Pix), integração |
| Operação | carteira de clientes por gestor, onboarding, retenção, agenda |
| Comercial | leads, reuniões, metas, gamificação, placar de TV |
| Contratos | modelos, geração de PDF, assinatura eletrônica própria, régua de cobrança de assinatura |
| Start Academy | aulas, quiz, DISC |
| Financeiro | lançamentos e cobranças |

Páginas públicas: `/vaga`, `/vagas`, `/disc`, `/prova`, `/portal`, `/space`,
`/assinar`, `/meta`, entre outras (veja `vercel.json`).

## 3. Regras que não se quebram

1. **Zero dependências npm.** Só o que o Node já traz (`fetch`, `crypto`,
   `zlib`…). Não crie `node_modules`, não adicione nada ao `package.json`.
2. **No máximo 12 arquivos em `api/`** (limite do plano da hospedagem). Já
   são 12. Código novo vai em `api/_lib/` e entra por uma rota que já existe.
3. **Banco só pela API REST do Supabase**, através de `api/_lib/db.js`.
   Nunca use a biblioteca do Supabase.
4. **Não quebre nem altere módulo fora do pedido.** Mudança incremental.
   Nada de apagar dado, renomear coluna em uso ou "aproveitar para arrumar".
5. **Nada de dado fictício em produção**, botão sem função ou painel
   desligado do banco. Falta de dado aparece como "Não informado" ou "—",
   nunca como zero inventado.
6. **Nada de nome de pessoa fixo no código.** Quem assina, quem lidera, quem
   recruta: tudo vem de cadastro.
7. **Permissão se confere no servidor**, não só escondendo botão. Toda ação
   nova entra em `api/_lib/perms.js`.
8. **Segredo fica só na Vercel** (variável de ambiente). Nunca no código,
   nunca no navegador, nunca em mensagem. Se o dono colar uma chave na
   conversa, não use: peça para ele trocá-la.
9. **Dado pessoal (LGPD):** mostre o mínimo, não exponha CPF, não deixe
   informação interna vazar para candidato ou cliente.

### Regras de cada assunto

- **IA de recrutamento:** nunca pontua nem deduz característica pessoal
  protegida (raça, religião, saúde, estado civil, gravidez, orientação…).
  Não promete contratação. Não reprova sozinha: abaixo da nota de corte vai
  para revisão humana. Não inventa salário nem benefício. Entrevista só é
  confirmada depois de gravada. As regras importantes ficam **no servidor**,
  não só no texto de instrução da IA.
- **IA e pessoa nunca falam com o mesmo contato ao mesmo tempo.** Quando
  alguém assume a conversa, a IA para.
- **Mensagem automática sai uma vez só.** Use uma ficha com chave única no
  banco (padrão das tabelas `vg_envios` e `ct_envios`): o banco recusa a
  repetição.
- **WhatsApp:** um envio de cada vez, com pausa. Disparo em rajada bloqueia o
  número.
- **Contratos:** assinatura eletrônica **própria** (sem Clicksign, Autentique,
  DocuSign). O PDF assinado é a versão oficial e imutável. Não alterar o
  modelo mestre. Não cancelar contrato sozinho. Não cobrar quem já assinou.
- **Dinheiro (Space/Asaas):** sem liberação, ninguém saca; cada liberação vale
  um saque. Nunca libere benefício nem mexa em valor por conta própria.

## 4. Mapa do código

```
api/            12 portas (uma por arquivo). Não criar outra.
api/_lib/       as regras de verdade. Arquivo novo entra aqui.
public/         site estático: páginas .html, ui.css, novo.css
public/js/      telas do painel, um arquivo por assunto
sql/            mudanças do banco, com data no nome
tools/          testes e os "espelhos" locais do banco e dos serviços
dev-server.js   servidor local para testar
vercel.json     endereços, cabeçalhos e tempo das funções
```

Arquivos centrais: `api/admin.js` (porta do painel), `api/_lib/perms.js`
(quem pode o quê), `api/_lib/db.js` (banco), `api/_lib/send.js` (e-mail,
WhatsApp, SMS), `api/_lib/util.js` (ajudantes), `public/admin.html` e
`public/js/admin-core.js` (casca do painel).

Vários arquivos passam de 100 KB. Prefira **criar um arquivo novo** e
encostar nele com uma linha, em vez de engordar os grandes. Tela nova pode
ser carregada por um `<script>` criado na hora (veja o começo de
`public/js/admin-prequal.js`).

## 5. Como acrescentar uma coisa nova

1. **Tabela ou coluna:** arquivo em `sql/AAAA-MM-DD-assunto.sql`, que só
   acrescenta e pode rodar duas vezes (`if not exists`). Ligue a segurança
   por linha (RLS) em toda tabela nova, sem política: só o servidor lê.
2. **Regra:** arquivo em `api/_lib/`. Comece com um comentário dizendo, em
   português, o que ele faz e por quê.
3. **Rota:** uma ação a mais numa porta que já existe.
4. **Permissão:** registre a ação em `api/_lib/perms.js`. Ação que não está
   lá é tratada como "mexer" e quem só acompanha fica de fora.
5. **Tela:** arquivo em `public/js/`. Item de menu novo também entra nas
   listas de abas do `perms.js`.
6. **Teste:** acrescente conferências na suíte do assunto em `tools/`.

## 6. Banco de dados

- **O banco vem antes do código.** Aplique a mudança em produção e só depois
  publique o código que depende dela.
- Mudança que **remove** algo (`drop`, `delete`) vai em arquivo separado e só
  roda com o "sim" do dono, explicando o que se perde.
- Tarefas agendadas rodam pelo próprio banco (`pg_cron` chamando o site com
  uma chave guardada na tabela `settings`). Chamar duas vezes nunca pode
  repetir mensagem.
- O banco devolve no máximo 1.000 linhas por busca. Se um número puder passar
  disso, avise na tela em vez de mostrar um total menor.

## 7. Como testar

Os testes rodam contra espelhos locais: nada toca a produção.

```sh
cp tools/env-local.example .env      # só na primeira vez
sh tools/start-local.sh              # banco e serviços de mentira + site em :3000
node tools/test-prequal.js           # e as outras suítes tools/test-*.js
```

As suítes pedem a variável `ADMIN_PASSWORD` no terminal: use o valor de teste
que está no `.env` local (o mesmo do arquivo de exemplo).

- Rode **todas** as suítes `tools/test-*.js` antes de publicar, não só a do
  assunto. Mudou algo em `api/_lib/`? Reinicie o servidor local.
- Os espelhos guardam dados entre uma suíte e outra. Resultado estranho?
  Reinicie os espelhos e rode de novo antes de concluir que é defeito.
- `tools/test-novo.js` já falhava antes (não é referência).
- Tela nova: abra no navegador de verdade, nos dois visuais (clássico e
  novo) e na largura de celular (390 px). Não pode haver rolagem lateral.

## 8. Como publicar

- Um ramo por pacote, pedido de merge, merge "squash" na `main`. A hospedagem
  publica a `main` sozinha.
- Ordem: banco → servidor → tela → testes. Cada etapa precisa funcionar
  sozinha no ar (o código antigo e o novo convivem por alguns minutos).
- Depois de publicar, confira que o que subiu é o que foi testado e rode as
  suítes de novo sobre a `main`.
- Não mexa em variável da Vercel sem avisar; quando precisar de uma, diga o
  nome exato e lembre do Redeploy.

## 9. Estilo do código

- JavaScript comum (CommonJS no servidor, sem etapa de build no navegador).
- Nomes e comentários em **português**. Comente o **porquê**, não o óbvio.
- Texto para o usuário: português do Brasil, direto, sem termo técnico.
- Não use escapes `\uXXXX` nem caracteres invisíveis; escreva o caractere de
  verdade ou monte com `String.fromCodePoint`.
- Trate erro de serviço externo sem derrubar a ação principal (o aviso falhar
  não pode desfazer o que foi gravado).

## 10. Visual

- Padrão **START NEO DARK UI**: use as cores e classes que já existem
  (`var(--surface)`, `var(--hairline)`, `var(--accent)`, `.card`, `.btn`,
  `.tag`, `.field`, `.segmented`…). Não invente paleta nova.
- O painel tem dois visuais (clássico e novo) que precisam continuar
  funcionando.
- Detalhe abre em painel lateral, sem sair da tela. Lista grande tem busca,
  ordenação e páginas. Tudo que muda sozinho se atualiza sem F5 e sem apagar
  o que a pessoa estava digitando.
- Cuidado com caixinha de marcar: `width:auto` nela já esmagou a caixinha no
  visual novo. Dê tamanho fixo.

## 11. Limites da estrutura atual

Valem para qualquer módulo grande que venha depois:

- 12 funções na hospedagem e tempo curto por chamada: trabalho longo precisa
  ser fatiado em blocos pequenos ou agendado pelo banco.
- O banco tem limite de tamanho no plano atual: base pública muito grande
  não cabe sem mudar de plano.
- Integração paga só entra com autorização do dono. Enquanto a credencial não
  existir, a tela mostra "ainda não configurado" — nunca finge que funciona.
