# StartDigital RH — Recrutamento e Seleção

Sistema completo de recrutamento da StartDigital: formulário público, quadro Kanban,
teste DISC, quiz supervisionado, área de integração com aulas e envio de boas-vindas
por e-mail + WhatsApp + SMS.

Feito na mesma receita do `adv_01`: **zero dependências npm**, funções serverless em
`api/`, site estático em `public/`, Supabase acessado pela API REST.

---

## 1. As telas do sistema

| Endereço | Para quem | O que faz |
|---|---|---|
| `/vaga` | candidato | Formulário de candidatura (link para divulgar) |
| `/admin` | seu time | Painel: Kanban, fichas, aulas, quiz, mensagens |
| `/disc?t=TOKEN` | candidato | Teste de perfil comportamental (24 grupos) |
| `/prova?t=TOKEN` | candidato | Quiz ao vivo, com travas anti-consulta |
| `/portal?t=TOKEN` | contratado | Área de integração com os módulos e aulas |

O `TOKEN` é gerado sozinho para cada candidato. O painel mostra e copia esses links
na ficha da pessoa, aba **Ações**.

---

## 2. As etapas do Kanban

1. Formulário recebido
2. Triagem
3. Entrevista inicial
4. Teste prático
5. Teste DISC
6. Quiz supervisionado
7. Entrevista final
8. Aprovado / Boas-vindas
9. Contratado
10. Não seguiu

Arraste o cartão de uma coluna para a outra. Cada movimento fica registrado no
histórico do candidato.

---

## 3. Como publicar na Vercel (passo a passo)

1. **Vercel → Add New Project → Import** e escolha este repositório.
2. Não mexa em nada na tela de build (o projeto não tem build).
3. **Settings → Environment Variables**: cole as variáveis do arquivo `.env.example`,
   com os valores reais.
4. Faça o Deploy.
5. Volte em `APP_URL` e coloque o endereço final que a Vercel te deu
   (ex: `https://start-rh.vercel.app`). Isso é o que faz os links das mensagens
   funcionarem.
6. **REGRA SAGRADA:** mudou variável de ambiente? Faça **Redeploy**
   (Deployments → botão `⋯` → Redeploy). Sem isso a mudança não vale.

Todo commit novo no GitHub gera um deploy automático.

---

## 4. Variáveis de ambiente

| Variável | Para que serve | Obrigatória |
|---|---|---|
| `APP_URL` | Endereço público do sistema; monta os links enviados ao candidato | sim |
| `SUPABASE_URL` | Endereço do projeto no Supabase | sim |
| `SUPABASE_SECRET_KEY` | Chave secreta (`sb_secret_…`) que deixa o sistema escrever no banco | sim |
| `ADMIN_PASSWORD` | Senha para entrar em `/admin` | sim |
| `APP_SECRET` | Chave aleatória que assina a sessão do painel | sim |
| `RESEND_API_KEY` | Envio de e-mail | para e-mail |
| `MAIL_FROM` | Remetente. Sem domínio verificado use `StartDigital <onboarding@resend.dev>` | para e-mail |
| `MAIL_BCC` | Cópia oculta de todos os envios | não |
| `EVOLUTION_API_URL` | Endereço da Evolution API | para WhatsApp |
| `EVOLUTION_API_KEY` | Chave da Evolution API | para WhatsApp |
| `EVOLUTION_INSTANCE` | Nome da instância. Também pode ser escolhido no painel, em Ajustes | para WhatsApp |
| `TWILIO_ACCOUNT_SID` `TWILIO_AUTH_TOKEN` `TWILIO_FROM` | Envio de SMS | para SMS |

**WhatsApp sem mexer na Vercel:** o endereço e a chave da Evolution API também podem ser
informados no painel, em **Ajustes → WhatsApp → Servidor do WhatsApp**. O sistema testa a
conexão antes de salvar e passa a valer na hora (sem Redeploy). Se houver os dois, vale o
do painel; "Voltar a usar o da Vercel" apaga o do painel. A chave fica guardada só no
banco do servidor e nunca volta para a tela. Teste: `node tools/test-whatsapp-servidor.js`.

**Sem chave de um canal o sistema não quebra.** Ele grava a mensagem com a situação
`pendente_manual`, e você envia na mão. O e-mail do Resend sem domínio verificado só
chega no endereço do dono da conta.

---

## 5. Como usar no dia a dia

**Receber candidatos.** Divulgue `/vaga`. Cada envio cai na primeira coluna e o
candidato recebe um e-mail automático de confirmação.

**Avaliar.** Clique no cartão para abrir a ficha: respostas do formulário, resultado
do DISC, respostas do quiz, notas de 1 a 5 estrelas e anotações internas (o candidato
nunca vê essas anotações).

**Aplicar o DISC.** Mova para *Teste DISC*, vá em **Boas-vindas → Convite para o teste
DISC**, escolha os canais e envie. O candidato responde e o resultado aparece na ficha
com gráfico, pontos fortes, pontos de atenção e como liderar aquele perfil.

**Aplicar o quiz.** O quiz é para ser respondido **na sua frente, ao vivo**. Envie o
link só na hora da chamada. Durante a prova o sistema registra saídas da aba,
tentativas de colar texto, bloqueia copiar/colar e clique direito, e mostra
cronômetro. Tudo isso vai para a ficha como alerta de integridade.

**Corrigir a questão escrita.** As questões objetivas são corrigidas na hora. A
questão aberta você lê na aba Quiz da ficha e ajusta a nota final ali.

**Dar as boas-vindas.** Aba **Boas-vindas** → escolha a pessoa → revise os três textos
(pode editar antes de enviar) → **Enviar mensagens**. Isso move o candidato para
*Aprovado* e **libera a área de integração** dele automaticamente.

**Montar as aulas.** Aba **Aulas**: crie módulos, adicione aulas, cole o link do vídeo
(YouTube, Vimeo, Loom, Google Drive ou `.mp4`) e liste os materiais no formato
`Nome do material | https://link`, um por linha. O candidato assiste e marca como
concluída. Não existe comentário embaixo do vídeo.

**Editar os textos.** Aba **Mensagens**: todos os modelos de e-mail, WhatsApp e SMS.
Variáveis disponíveis:

```
{{nome}} {{primeiro_nome}} {{vaga}} {{email}} {{telefone}} {{cidade}}
{{empresa}} {{link_portal}} {{link_disc}} {{link_quiz}}
```

---

## 6. Segurança

- Todas as tabelas estão com RLS ligado e **sem policies**: a chave pública do
  Supabase não lê nem escreve nada. Só as funções do servidor, com a chave secreta,
  acessam o banco.
- O gabarito do quiz nunca é enviado para o navegador do candidato.
- O painel exige senha e a sessão vale 12 horas.
- `/admin`, `/disc`, `/prova` e `/portal` estão marcados como `noindex` e bloqueados
  no `robots.txt`.
- A chave secreta do Supabase **nunca** aparece no código do site — ela só existe
  como variável de ambiente na Vercel.

---

## 6.1 Campanha Black Week Start 2026

| Endereço | Para quem | O que faz |
|---|---|---|
| `/black-week` (ou `/blackfriday`) | público | Landing page da campanha, com formulário de nome, WhatsApp e e-mail |
| `/admin` → **Comercial → BLACK FRIDAY** | Dono e RH | Link da página, leads recebidos, mensagem automática de WhatsApp |

- Cada formulário enviado vira uma linha em `bw_leads` e dispara a mensagem de WhatsApp
  pela mesma Evolution API do resto do sistema. Sem a Evolution configurada, o lead é
  guardado e a mensagem fica como "Enviar manualmente".
- Antes do primeiro uso, rode `sql/2026-11-25-black-week-leads.sql` no Supabase.
- O prazo (30/11/2026, 23h59min59s de Brasília) vale na página e no servidor.
- Arquivos: `public/black-week.html`, `public/js/admin-blackfriday.js`, `api/blackweek.js`.
  Teste: `node tools/test-blackweek.js`.

---

## 7. Estrutura dos arquivos

```
api/
  public.js          rotas do candidato (formulário, DISC, quiz, portal)
  admin.js           rotas do painel (login, Kanban, aulas, mensagens, envios)
  _lib/db.js         acesso ao Supabase via REST
  _lib/util.js       sessão, templates, telefone, validação
  _lib/disc.js       cálculo e interpretação do DISC
  _lib/send.js       Resend, Evolution e Twilio
public/
  index.html         formulário público
  disc.html          teste DISC
  prova.html         quiz supervisionado
  portal.html        área de integração
  admin.html         painel
  ui.css             estilo compartilhado
tools/
  mock-supabase.js   espelho local do banco (só para testes)
  test-fluxo.js      teste do fluxo completo
dev-server.js        servidor local (a Vercel não usa)
```

## 8. Rodar e testar na sua máquina

```bash
cp .env.example .env      # preencha os valores
node dev-server.js        # http://localhost:3000

# teste automático do fluxo inteiro, sem tocar no banco real:
node tools/mock-supabase.js &
SUPABASE_URL=http://127.0.0.1:54321 node dev-server.js &
node tools/test-fluxo.js
```

---

## Novo design (opcional, por pessoa)

O painel tem duas "roupas": o **design clássico** e o **novo design**. É o mesmo
sistema — as mesmas telas, os mesmos dados e as mesmas contas. O que muda é só o visual.

- **Quem escolhe é cada pessoa.** Na primeira entrada aparece o convite
  ("Experimentar novo design" / "Continuar como está"). A escolha fica guardada no
  cadastro dela (`panel_users.design`) e não muda a tela de mais ninguém.
- **Dá para trocar depois:** botão **Aparência** (na barra lateral, e no menu do
  perfil no novo design). Lá também fica o **Rever tour**.
- **O tour** tem 4 passos, dá para pular em qualquer um, e não volta sozinho.
- **Deu problema no novo?** Aparência → Design clássico. Nenhum dado é perdido,
  porque nenhum dado é diferente.

Como funciona por dentro, em uma frase: tudo do novo design mora no `public/novo.css`
e só vale quando o `<html>` tem `data-design="novo"` — quem põe e tira esse atributo
é o `public/js/design.js`. Não existe tela duplicada nem regra duplicada.

Para o futuro (sem tela ainda): gravar `design_modo` no ajuste `painel` muda a regra
para todos — `opcional` (padrão), `novo_padrao` (quem nunca escolheu já entra no novo)
ou `novo_todos` (todo mundo no novo, sem botão de voltar).

Banco: `sql/2026-12-02-novo-design.sql` (três colunas a mais em `panel_users`).
Testes: `node tools/test-design.js`.

---

## Gamificação Comercial

O placar da equipe comercial (menu **Comercial → Gamificação**), feito para ficar aberto
no computador e numa TV. Ele não guarda número nenhum: **conta o que aconteceu**.

O caminho é sempre o mesmo: **SDR → Lead → Agenda → Closer → Reunião → Venda → Placar**.

- **Equipe e metas** (só o gestor): escolhe a pessoa na lista de Colaboradores, marca
  Closer ou SDR, define a meta do mês e, se quiser, sobe a foto. Vendedor não altera a
  própria meta. Para a pessoa usar o Dash, o usuário dela precisa estar vinculado ao
  colaborador (RH → Usuários) e ter o módulo Comercial.
- **Dash do SDR**: cadastra o lead, diz a data e o horário, e o sistema mostra qual closer
  está livre (o recomendado é quem tem menos reuniões no dia). Se ninguém está livre,
  mostra os horários mais próximos.
- **Dash do closer**: marca se o lead compareceu e registra a venda. Ticket médio,
  conversão e % da meta são calculados — ninguém digita.
- **Uma venda só**: a venda do closer é o mesmo lançamento da Meta (tipo Comercial).
  Aparece nos dois placares e comemora nas duas TVs.
- **Leads** e **Agenda** do Comercial leem essa mesma agenda. As Simulações continuam
  sendo treino, em tabelas separadas.
- **TV**: `Equipe e metas → Gerar link da TV` cria um link `/gamificacao?tv=CODIGO`, sem
  login, que só lê o placar. Acrescente `&aba=closers` ou `&aba=sdrs` para deixar a tela
  parada numa categoria; sem isso, ela alterna sozinha.

Banco: `sql/2026-12-03-gamificacao-comercial.sql` (tabelas `gm_time`, `cm_leads`,
`cm_reunioes` e quatro colunas a mais em `meta_lancamentos`).
Testes: `node tools/test-gamificacao.js`.

## Contratos e assinatura eletrônica própria

Menu **Comercial → Contratos**. A closer preenche os dados, clica em **Gerar e enviar
contrato** e o sistema faz o resto — sem Clicksign, Autentique, DocuSign nem nenhum
outro serviço de fora.

O caminho: **modelo aprovado → dados da closer → texto congelado → assinaturas internas →
link do cliente → código de 6 dígitos → aceite → concluído → PDF com as evidências**.

- **Modelos e signatários** (só o gestor): cole o texto aprovado do contrato e marque os
  campos entre chaves (`{{cliente_nome}}`, `{{valor}}`, `{{servico}}`…). O sistema só
  troca os campos; não mexe em cláusula. Os signatários internos são escolhidos entre os
  usuários do painel — nenhum nome fica fixo no código.
- **Configurar assinatura**: cada signatário entra com o próprio login, lê o termo,
  marca o aceite e confirma a senha — uma única vez. Fica guardado quem autorizou,
  quando, de onde e qual versão do termo. Dá para revogar; os contratos já assinados
  não mudam.
- **Contrato padrão** recebe a assinatura interna na hora. **Contrato personalizado**
  espera a assinatura manual de cada signatário (dá para mudar essa regra nos ajustes).
- **Cliente**: recebe o link `/assinar/…` por WhatsApp e e-mail, lê o contrato, pede o
  código de 6 dígitos (vale 10 minutos, 5 tentativas, serve uma vez só), digita o nome
  e aceita. O link vence (15 dias por padrão) e é trocado a cada reenvio.
- **Integridade**: o texto congelado tem um código SHA-256. Se uma letra mudar, o código
  não bate e o sistema avisa. Mudou algo no contrato? Gere uma **nova versão** — a
  antiga fica como "Substituído".
- **PDF final**: montado no servidor, com a página "Registro de Assinaturas e
  Evidências". Qualquer pessoa confere em `/verificar/CTR-…` (mostra só se é válido,
  as datas e o código — nunca o contrato).
- **Sem F5**: a lista e o detalhe se atualizam sozinhos a cada poucos segundos.
- **Lista em cartões**: cada contrato é um cartão com o cliente, a data, a faixa
  "Aguardando (2 de 3)" ou "Assinado" e os signatários com ✓ ou relógio.
- **Busca do CNPJ**: em Novo contrato, ao digitar o CNPJ o sistema consulta os dados
  públicos da empresa (BrasilAPI, com o cnpj.ws de reserva) e preenche razão social,
  endereço e contato — só nos campos vazios. CPF não tem busca. Se a consulta não
  responder, é só preencher à mão.
- **Bônus**: o gestor cadastra os bônus (Contratos → Bônus); a closer marca quais entram
  naquele contrato. Eles aparecem onde o modelo tiver `{{bonus}}` — ou num bloco ao
  final, se o modelo não tiver esse campo. O contrato guarda uma cópia: mudar o bônus
  depois não muda contrato já gerado.
- **Rodapé do PDF**: logo da Start, "Assinado com assinatura eletrônica, conforme
  Art. 4º, II da Lei 14.063/2020 e Regulamento 910/2014/EC", o hash do documento
  original e o link de validação. Contrato concluído antes desta mudança continua
  saindo com o desenho antigo, igual ao que o cliente recebeu.
- **Detalhe do contrato**: Signatários, Dados, Documento (Visualizar, **Baixar PDF**,
  **Baixar DOCX**) e o **Histórico de Auditoria** numa sanfona, fechada por padrão.
- **DOCX**: cópia editável para uso interno, tirada do mesmo texto congelado daquele
  contrato. O PDF continua sendo a versão oficial; baixar ou mexer no DOCX não muda nada
  no sistema.
- **Copiar link de assinatura**: cada signatário pendente tem o seu. O do cliente é o
  mesmo link já enviado (copiar não cria outro); se venceu, aparece "Gerar novo link".
  O do signatário interno leva ao contrato dentro do painel, onde ele entra com o próprio
  login e assina com a senha.
- **Alterar contrato** (antes de enviar): a closer ajusta cláusulas numa **cópia** — o
  modelo mestre nunca muda. Dá para restaurar uma cláusula ou o modelo inteiro, e ver a
  **prévia** exata do que será enviado. O contrato sai marcado como **Personalizado**
  (só por dentro; o cliente não vê isso) e, por ser fora do padrão, as assinaturas
  internas são manuais. Formatação simples no próprio texto: `# Título`, `- item de
  lista` e `**negrito**`.

Isto é **assinatura eletrônica**, não assinatura digital com certificado ICP-Brasil.
Peça ao jurídico para confirmar que o modelo tem a cláusula em que as partes aceitam
esse método.

Banco: `sql/2026-12-06-contratos.sql` (tabelas `ct_modelos`, `ct_signatarios`,
`ct_autorizacoes`, `ct_contratos`, `ct_assinaturas`, `ct_eventos`) e
`sql/2026-12-07-contratos-bonus.sql` (tabela `ct_bonus` e três colunas em
`ct_contratos`) e `sql/2026-12-08-contratos-links-e-personalizacao.sql` (mais três
colunas em `ct_contratos`). Nenhuma variável de ambiente nova. Testes: `node tools/test-contratos.js`.

## Pré-Qualificação Inteligente de candidatos (Vagas)

A Áurea chama o candidato no WhatsApp, conversa sobre a vaga, dá uma **nota de 0 a 10
explicada** e — se ele passar do corte — **agenda a entrevista sozinha**. Tudo dentro do
menu **Vagas**; o funil antigo (landing → Áurea → cadastro) continua igual.

O caminho: **Triagem → marcar candidatos → Iniciar Pré-Qualificação → conversa → nota →
(passou) horários → entrevista na Agenda → etapa "Entrevista"** ou **(não passou)
"Revisão do recrutador"**. Ninguém é reprovado pela IA.

- **Triagem**: cada cartão da etapa Triagem tem uma caixinha. Marque um ou vários (até 30
  por vez, para proteger o número) e clique em **Iniciar Pré-Qualificação**. Cada candidato
  ganha a sua conversa. O cartão mostra a nota, a situação e a data da entrevista — e se
  atualiza sozinho, sem F5.
- **Vagas → Pré-Qualificações** (só o Dono altera; o RH consulta): por vaga, as perguntas
  (ordem, peso de 0 a 10, obrigatória, ativa), a **nota mínima** (7,0 de fábrica), as
  instruções para a IA e a primeira mensagem. Vaga sem perguntas próprias usa o roteiro
  padrão que já existia; ao salvar, ela ganha um só dela.
- **O tom é de recrutadora de RH**: mensagens de uma ou duas frases, uma pergunta por
  vez, sem emoji e sem elogio a cada resposta. Abre com a apresentação e "A oportunidade
  ainda faz sentido para você?", pergunta se a pessoa está trabalhando, faz de 3 a 5
  perguntas e para assim que as obrigatórias foram respondidas. Se faltar um requisito
  essencial (ex.: vaga presencial e a pessoa não pode vir), ela para ali e manda para a
  revisão do recrutador. As perguntas ficam "congeladas" na conversa: mudar o roteiro
  depois não mexe em quem já começou.
- **Conversa de WhatsApp de verdade**: cada resposta sai em 1, 2 ou no máximo 3 mensagens
  curtas (reconhecimento → contexto → pergunta), com "digitando…" antes de cada uma. A
  primeira sai de 8 a 12 segundos depois que o candidato fala; as seguintes, de 3 a 6
  segundos — o tempo é sorteado a cada vez. **Se o candidato escrever no meio**, o que
  ainda não foi enviado é cancelado e a IA responde de novo, já contando com a mensagem
  nova (sem repetir pergunta que ele acabou de responder). Se o RH assumir no meio, a fila
  é cancelada e a IA se cala. Pergunta do candidato ("a vaga é presencial?") é respondida
  primeiro, com o que está cadastrado na vaga.
- **A nota** é conta do servidor: média das notas de cada pergunta pelo peso. A ficha do
  candidato (aba **Pré-qualificação**) mostra nota, critério por critério, resumo, pontos
  fortes, pontos para aprofundar e a conversa inteira numa sanfona.
- **Características pessoais** (raça, religião, saúde, gravidez, estado civil, idade…)
  nunca entram na nota — nem quando a pessoa conta por conta própria. A regra vai escrita
  nos dois comandos da IA (o da conversa e o da avaliação).
- **Agenda** (Vagas → Agenda): a IA oferece 3 horários livres, entende "2", "a primeira",
  "quinta às 14h" e marca. Um índice único no banco impede dois candidatos no mesmo
  horário. Dá para agendar, alterar, cancelar e marcar "Realizada / Não compareceu" pela
  mão. A tabela já tem o campo para um dia sincronizar com o Google Calendar.
- **Assumir conversa**: na ficha, o recrutador assume e a IA se cala ("Atendimento
  manual"); ele escreve pelo próprio painel e devolve para a IA quando quiser.
- **Sem resposta**: um lembrete depois de 24 h (só entre 8h e 20h) e, se continuar o
  silêncio, "Sem resposta". Os lembretes são conferidos enquanto alguém está com o painel
  aberto — não existe robô rodando de madrugada.
- **WhatsApp de Recrutamento**: em Pré-Qualificações → Configurações dá para conectar um
  número só de vagas. Sem ele, vale o WhatsApp principal do sistema.
- **Mesma pessoa em duas vagas**: duas conversas separadas; no mesmo WhatsApp, uma por
  vez (a segunda fica "Na fila" e começa sozinha quando a primeira termina).

Arquivos: `api/_lib/prequal.js` (a conversa), `api/_lib/prequal-base.js` (configuração,
perguntas e agenda), `public/js/admin-prequal.js` (as telas) e
`sql/2026-12-10-prequalificacao-triagem.sql` (rode no Supabase antes de publicar).
Teste: `ADMIN_PASSWORD="sua-senha" node tools/test-prequal.js` (os 10 cenários).
