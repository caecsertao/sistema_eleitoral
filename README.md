## Permissões do Drive (fluxo atual do eleitor)

A função electoral-voter usa as credenciais OAuth do servidor, não do eleitor. A pasta configurada deve pertencer à conta da integração, estar no Meu Drive e ter acesso restrito. A lista de permissões é conferida integralmente: proprietário OAuth e coordenadores/revisores ativos e confirmados no banco são os únicos admitidos. Contas de apuração, grupos, domínio e links públicos não são admitidos. A função não concede nem revoga compartilhamentos automaticamente; o proprietário administra esses acessos no Drive. O segredo DRIVE_ALLOWED_EMAILS não é mais usado pelo fluxo electoral-voter (permanece exigido pela função legada electoral). Não se altera o destino dos PDFs.

## Ciclo eleitoral e testes

O coordenador pode reabrir uma votação encerrada apenas antes da apuração definitiva, com novo horário e motivo registrado, respeitando o edital. O modo de teste é marcado na preparação e fica congelado na abertura. Uma urna de teste encerrada e apurada (ou sem votos) pode ser arquivada após confirmação explícita; a urna ativa volta vazia à preparação oficial. O arquivo privado conserva a configuração, cédulas cifradas, comprovantes e registros de conferência, sem tokens de sessão. Os PDFs existentes no Drive permanecem e devem seguir a política de retenção. Contas, chapas, opções de voto e impressão digital são preservadas; recomenda-se uma chave nova para a eleição oficial. Urnas oficiais não podem ser reiniciadas por essa função. O ensaio de 11/12/2026 é identificado como teste pela migração, sem arquivá-lo automaticamente.

## Cadastro direto da comissão (fluxo atual)

O coordenador informa e-mail, senha inicial exclusiva de pelo menos 12 caracteres e função. A Edge Function commission-create valida a sessão e o papel, cria a conta confirmada via Auth Admin e concede apenas reviewer ou tally. Não há envio de e-mail nem convite no novo fluxo. Confira a identidade do membro por canal próprio antes de criar a conta, compartilhe a senha em particular e solicite sua alteração no primeiro acesso. Contas preexistentes não são substituídas nem têm a senha alterada; devem ser regularizadas separadamente. A função precisa estar publicada com a migração de provisionamento aplicada. A seção de convites descrita abaixo é histórica.

## Comissão e apuração pelo painel

O coordenador cadastra e revoga revisores e apuradores na seção Comissão eleitoral. O código privado de convite expira em 7 dias e é usado uma única vez por uma conta com o e-mail autorizado e confirmado. Entregue o código por canal privado. O membro cria sua senha no primeiro acesso, confirma o e-mail e aceita o convite. Contas já confirmadas podem entrar diretamente e aceitar. O envio de confirmações para endereços externos exige configuração SMTP e a URL de retorno /comissao autorizada no Supabase; mantenha a confirmação de e-mail ativada. O código não substitui a confirmação.

A apuração é realizada na conta do apurador, somente após encerramento e revisão dos votos. Selecione urna-private.pem no navegador confiável. O arquivo não é enviado ao servidor nem persistido pelo aplicativo. A apuração verifica a impressão digital e o total de cédulas; a exportação offline permanece disponível. O PDF não contém dados individuais. Percentuais são sobre todas as cédulas aprovadas, incluindo branco e nulo. A chave privada deve ficar com o apurador, separado da administração do banco. Não use a mesma urna de teste na eleição oficial.

# Atualização — eleitor sem conta + CAPTCHA

O eleitor preenche nome, matrícula, comprovante PDF (até 5 MB) e a caixa reCAPTCHA v2. Nenhum login Google é solicitado. A sessão privada é guardada neste navegador; não limpe os dados até baixar o comprovante. A comissão deve conferir a matrícula na lista oficial, verificar o PDF e receber o código de conferência por um contato institucional previamente conhecido antes de aprovar. O código não é a sessão nem revela o voto. O coordenador deve importar a lista de matrículas e contatos oficiais antes de habilitar a eleição; o revisor e o apurador têm papéis separados. Não basta possuir um PDF para comprovar identidade.

## Configuração antes de publicar

1. Registre reCAPTCHA v2, caixa “Não sou um robô”, para o domínio eleicoes-caec.web.app. Não é login Google. Insira a chave pública em VITE_RECAPTCHA_SITE_KEY na configuração local; configure RECAPTCHA_SECRET nos segredos da Edge Function no Supabase. Nunca coloque o segredo no GitHub ou no frontend. Sem chaves válidas o envio fica bloqueado.
2. Com eleição desabilitada e após backup, aplique a migração 003. Publique a função electoral-voter (verify_jwt=false; autenticação própria por token de sessão aleatório, hash no banco). Preserve os segredos existentes do Drive, a origem permitida e a chave pública eleitoral.
3. Teste a origem real, CAPTCHA inválido/expirado, upload privado, rejeição de matrícula alheia, conferência, votação única e recuperação do comprovante. O fluxo Google anterior permanece para compatibilidade até desativação explícita após homologação; não habilite a eleição antes de desativá-lo.
4. Compile com VITE_MODE=production e publique somente Hosting. Não use chaves de teste reCAPTCHA em produção.

# Atualização 3.1 — editor visual da chapa

## Atualizar uma instalação 3.0 já existente

1. Faça backup do projeto e banco. Confirme que a eleição não foi habilitada nem encerrada; os dados da chapa continuam congelados nessas fases.
2. No Supabase, abra SQL Editor do projeto correto e execute **somente** o arquivo `supabase/migrations/202612110002_editor.sql` (uma única vez). Em projeto novo, execute ambas as migrações em ordem. Não reaplique a migração 001 na instalação existente. Se você já controla as migrações pela CLI, use `supabase db push` após verificar o projeto vinculado e a lista de migrações.
3. Preserve seu `.env`, configurações locais e segredos (não sobrescreva nem envie ao GitHub). Instale com Node >= 22.18, `npm ci`, execute `npm test`, `npm run lint`, `npm run build` e teste a publicação com uma conta fictícia em homologação.
4. Publique o frontend atualizado com `firebase deploy --only hosting`. A Edge Function da votação e o fluxo de PDF/Drive não foram alterados. A migração não requer Firebase Blaze.
5. Entre em `/comissao` como coordenador com MFA. Adicione nome e cargo, opcionalmente uma fotografia JPG/PNG/WebP, ajuste o recorte, reordene pelas setas ou arraste, abra a prévia e clique em **Publicar composição**. Isso salva somente integrantes e não habilita a urna. Salvar a configuração eleitoral é uma ação separada. Sem foto, o site mostra iniciais.

### Fotografias e privacidade

O bucket `caec-integrantes` é público para a apresentação oficial. Somente a coordenação com MFA pode enviar arquivos, e somente antes da habilitação. Arquivos são preparados no navegador em JPEG 512 × 512, até 512 KiB, sem metadados do original. O upload ocorre ao publicar; o consentimento é obrigatório apenas se houver fotografias novas. As fotos são públicas assim que o Storage recebe o arquivo, mesmo se o salvamento seguinte falhar. Se uma publicação falhar, confira e exclua os objetos órfãos no painel do Storage após verificar que não estão referenciados. Ao retirar uma foto e publicar, o aplicativo tenta excluir os objetos antigos que não estejam mais referenciados, mas caches e cópias de terceiros podem persistir. Fotos estáticas antigas em `/integrantes/` devem ser removidas do Hosting quando necessário. Nunca armazene PDFs de eleitores nesse bucket. A publicação sem foto não requer upload ou consentimento de imagem.

Não há salvamento automático ou publicação automática: mudanças ficam locais até confirmação. O nome oficial da chapa continua fixo na configuração original (Emílio Baugart); o editor gerencia os integrantes, não cria chapas concorrentes nem altera o edital.

**Validação desta atualização:** ver `docs/editor-3.1.md`. As verificações anteriores em `docs/validacao.md` se referem à versão 3.0, não à 3.1.

---

# ELEIÇÕES CAEC — 3.0.0

Migração da base 2.1.0 para **Firebase Hosting Spark + Supabase Free** (Google Auth, PostgreSQL e Edge Function), com documentos em pasta privada do Google Drive via OAuth da conta proprietária. Sem Cloud Functions Firebase, Firestore, Cloudflare ou deploy automático.

**Estado:** implementação para configuração e homologação. Não é auditoria, urna certificada ou declaração de prontidão para produção. Nenhum serviço foi publicado e nenhuma credencial real acompanha o projeto. Consulte `docs/validacao.md` para distinguir testes executados de integrações pendentes.

## Origem e preservação

Base: [caecsertao/sistema_eleitoral](https://github.com/caecsertao/sistema_eleitoral), commit `1580dfd1ed79b761beb73790629dfa68b67714e9`, `package.json` 2.1.0. O ZIP da conversa não estava acessível pelos recursos disponíveis: a equivalência exata com CAEC-v2.1.zip **não foi comprovada**. A procedência e o hash da logo estão em `docs/origem.json`.

Logo original e CSS preservados. Mantidos formulário acadêmico, card expansível da chapa e confirmação com “Obrigado pela sua participação”. Cabeçalho **ELEIÇÕES CAEC**; sem “Voto registrado” na confirmação nem link público para comissão. `/comissao` exige papel protegido no banco e sessão MFA `aal2` para dados e operações administrativas. PDF de participação e QR code não incluem a escolha. A consulta pública do código retorna apenas validade; não autentica os campos nome/matrícula impressos no PDF, que são uma apresentação local.

## Rodar demonstração

Use Node **22.18 ou superior** e npm. Não é preciso configurar nuvem para a demonstração.

```powershell
npm ci
npm test
npm run check:edge
npm run lint
npm run build
npm run dev
```

Abra o endereço exibido. `VITE_MODE` diferente de `production` usa demonstração sem votos reais; PDFs trazem marca de demonstração. Não confunda a compilação Vite “production” com `VITE_MODE=production`: são opções distintas. A demonstração contém nomes ilustrativos, não uma composição oficial.

## Preparar Supabase Free

1. Crie uma organização **Free**, sem contratar add-ons ou upgrade. Crie um projeto e guarde credenciais fora do repositório.
2. Aplique `supabase/migrations/202612110001_caec.sql` **uma vez em um projeto novo**, seguido de `202612110002_editor.sql`, pelo SQL Editor ou `supabase db push` após vincular explicitamente o projeto correto. Revise o SQL antes. `supabase/config.toml` é a configuração local; não importa automaticamente as opções de Auth no painel hospedado.
3. Habilite Google em Authentication → Providers. Crie um cliente OAuth Google **Web** e autorize o callback exato mostrado pelo Supabase, normalmente `https://PROJECT.supabase.co/auth/v1/callback`. Guarde o client secret somente no painel Auth. Solicite apenas os escopos normais de login; não peça acesso ao Drive aos eleitores.
4. Em Authentication → URL Configuration, configure Site URL para a origem HTTPS do Hosting e Redirect URLs **exatas** para `/` e `/comissao`. Para homologação local, inclua `http://localhost:5173` e `/comissao` explicitamente. Evite curingas em produção. O aplicativo usa PKCE e retorno na mesma origem/aba; valide o callback no navegador final.
5. Habilite MFA TOTP (enrollment e verification) e limite fatores segundo a necessidade da comissão. TOTP da aplicação é diferente do MFA do painel Supabase e do MFA da conta Google. Só TOTP é usado aqui; SMS não é necessário.
6. Crie `.env` a partir de `.env.example`: URL e **anon key pública** do projeto, `VITE_MODE=production`. A anon key não é a service role. **Jamais** coloque service role, refresh token, client secret ou chave privada em variáveis `VITE_*`.

## Cadastrar comissão e MFA

Cada integrante faz um primeiro login Google e sai. O administrador de infraestrutura confere a conta em Auth → Users e copia seu UUID. Conceda **um papel por pessoa**, executando manualmente no SQL Editor com autoridade de proprietário:

```sql
insert into caec_private.admins(uid,role)
values ('UUID_REAL_CONFERIDO_EM_AUTH_USERS','coordinator');
-- Repita com UUIDs diferentes e roles reviewer e tally.
```

Não execute o placeholder acima literalmente. Papéis: `coordinator` importa elegíveis/configura/encerra; `reviewer` analisa documentos; `tally` exporta apenas após encerramento e não recebe a lista nominal. O papel não vem de `user_metadata`. Revogação: `delete from caec_private.admins where uid='UUID_REAL';`.

Entre por `/comissao`, clique em **Configurar ou verificar MFA**, registre a chave no aplicativo autenticador e informe o código TOTP. O cadastro e o desafio elevam a sessão; sem `aal2` o banco bloqueia a comissão. Recusa, perda do fator e recuperação devem ser exercitadas antes da eleição. Recuperação é administrativa pelo responsável do Supabase, com verificação da identidade e registro em ata; não existe bypass no aplicativo.

## Google Drive: OAuth separado e pasta privada

Use uma conta proprietária dedicada, com espaço livre e recuperação protegida. Crie outro cliente OAuth Google para o Drive, habilite a Drive API, configure consentimento e o callback `http://127.0.0.1:8765/callback` (cliente Web) ou use cliente Desktop com loopback. Baixe o JSON do cliente **fora** do projeto. Adicione a conta proprietária como test user enquanto o consentimento estiver em Testing.

```powershell
node scripts/setup-drive.cjs C:/seguro/cliente-drive.json C:/seguro/novo-drive-caec
```

O script exibe a URL de consentimento, valida `state`, usa PKCE, solicita `drive.file` com acesso offline e cria a pasta pelo **mesmo aplicativo**. Ele grava `drive.env` fora do projeto, sem imprimir tokens. Não use uma pasta arbitrária criada pela interface do Drive: `drive.file` concede acesso aos arquivos criados/selecionados para o aplicativo, não a todo o Drive.

Na pasta criada, compartilhe somente com e-mails específicos dos revisores; nunca “qualquer pessoa com o link”, domínio ou grupo. Preencha `DRIVE_ALLOWED_EMAILS` com proprietário e revisores autorizados. A função recusa uploads se encontrar concessões de outro tipo ou destinatário fora dessa lista. A configuração não cria links públicos. Não mova a pasta para outra pasta compartilhada ou Shared Drive.

**Testing + escopo Drive:** refresh tokens de clientes externos podem expirar em **7 dias**; solicite publicação do consentimento e cumpra os requisitos do Google quando aplicável. Teste renovação, revogação e expiração. A sessão Google do estudante e o OAuth Drive da conta proprietária são independentes.

## Chaves da urna e função Edge

Em máquina confiável, gere uma pasta nova **fora** do checkout:

```powershell
node scripts/generate-ballot-key.cjs C:/seguro/chaves-caec-2026
node scripts/fingerprint.cjs C:/seguro/chaves-caec-2026/urna-public.b64
```

Guarde `urna-private.pem` offline, com cópia protegida e acesso acordado pela comissão. O arquivo não tem senha própria: use volume/mídia criptografada e controles do Windows. A perda da chave torna a apuração impossível. Não a coloque em Firebase, Supabase, Drive ou GitHub. Somente `urna-public.b64` vai ao segredo `ELECTION_PUBLIC_KEY_B64`. O SHA-256 impresso vai à configuração da eleição no painel e deve ser conferido por outra pessoa.

Monte um arquivo de segredos fora do checkout a partir de `supabase/functions/.env.example` e `drive.env`, com `ALLOWED_ORIGIN` igual à origem final do Hosting, sem barra final. `DRIVE_ALLOWED_EMAILS` é obrigatório. O runtime hospedado fornece `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`; não substitua as chaves públicas do frontend pela service role.

Com Supabase CLI instalada e **depois de conferir o project ref**, os comandos manuais são:

```powershell
supabase link --project-ref SEU_PROJECT_REF
supabase secrets set --env-file C:/seguro/edge.env
supabase functions deploy electoral --no-verify-jwt
```

`verify_jwt=false` é intencional: a função valida explicitamente o Bearer token em `/auth/v1/user` antes de qualquer operação. Não é acesso anônimo à votação. O usuário autenticado é derivado da resposta do Auth; `uid` enviado pelo cliente é ignorado. A gravação cifrada usa RPC exclusivo da service role. CORS aceita uma origem; CORS sozinho não autentica nem bloqueia clientes externos.

## Configurar e homologar a eleição

Antes de habilitar, a coordenação importa matrícula/e-mail (até 200 por lote; máximo 5000), horários do edital, integrantes oficiais, opções permitidas e SHA-256 da chave pública. O editor visual permite publicar a composição com ou sem fotografias. A data de 17/12/2026 exibida no cabeçalho e os horários sugeridos vieram da base: **confirme o edital** e altere o cabeçalho se necessário. Conversão administrativa usa UTC−03:00.

Habilitar congela lista, opções, integrantes, horários e chave. Não há reabertura pelo aplicativo após encerramento. Cada eleitor usa a conta Google cujo e-mail consta junto da matrícula, envia PDF de até 5 MB e aguarda revisão; depois pode votar uma vez. Não há aprovação automática. O bloqueio de voto único é por registro de matrícula e UID vinculados à lista, não uma prova biométrica de pessoa única.

Confira `docs/homologacao.md` integralmente com dados fictícios. Um checkbox não comprova homologação ou auditoria. O teste deve incluir contas reais controladas de cada papel, MFA, privacidade do Drive, concorrência, conectividade e restauração.

## Firebase Hosting Spark — publicação manual

Crie/mantenha o projeto **Spark**, sem ativar Blaze. Use Firebase CLI compatível. O arquivo `firebase.json` contém somente Hosting; não há funções nem banco Firebase.

```powershell
npm run build
firebase login
firebase deploy --only hosting --project SEU_ID_FIREBASE
```

Esses comandos são instruções, **não foram executados**. Antes, verifique `.env`, domínio, callback Google/Supabase, origem CORS e todos os testes. O ZIP não traz build pré-configurado nem `.firebaserc` com projeto real. Não rode `firebase init` aceitando substituição dos arquivos sem revisar. O workflow GitHub só verifica código, sem publicar.

## Apuração offline

A coordenação encerra definitivamente; o responsável `tally`, com MFA, exporta `urna-criptografada.json`. Leve exportação e chave privada à máquina offline. O script usa apenas módulos nativos do Node, sem precisar de npm ou rede:

```powershell
node scripts/tally.cjs C:/seguro/urna-criptografada.json E:/offline/urna-private.pem C:/seguro/resultado.json
```

Rejeita chave divergente, formato, contagem ou cédula inválida; não ignora silenciosamente falhas. O resultado contém SHA-256 do arquivo exportado. Compare total com participações e registre em ata o hash, custódia e responsáveis. O hash identifica o arquivo, **não é assinatura de autenticidade do servidor**. A escolha é recebida transitoriamente pela função Edge e cifrada RSA-OAEP/SHA-256 antes do banco. Metadados de infraestrutura podem permitir correlação; não se promete anonimato verificável, resistência à coerção ou prova ponta a ponta.

## GitHub — caecsertao/sistema_eleitoral

Preserve o histórico criando uma branch no clone existente. Faça cópia de trabalho e dos dados antes. Copie os arquivos desta versão sobre o checkout, sem copiar `node_modules`, `dist`, dados ou segredos. Remova do Git os arquivos antigos de `functions/`, `firestore.rules` e workflows Firebase antigos **após revisar o diff**. O pacote 3.0 não os utiliza; deixá-los no clone mantém configuração obsoleta.

```powershell
git status
git switch -c migracao/caec-3.0
git remote -v
git remote set-url origin https://github.com/caecsertao/sistema_eleitoral.git
npm ci
npm test
npm run check:edge
npm run lint
npm run build
git diff --stat
git status --short
```

Confira também arquivos não rastreados e o conteúdo que será adicionado. Depois, manualmente:

```powershell
git add .
git diff --cached
git commit -m "Migra CAEC 3.0 para Hosting Spark e Supabase Free"
git push -u origin migracao/caec-3.0
```

Abra PR para revisão. Não use `--force`, não recrie `origin`, não envie documentos/listas/chaves/tokens, mesmo em repositório privado. Nenhum push, PR ou deploy foi feito nesta entrega. Dependabot/CI legado deve ser revisado para apontar apenas aos pacotes presentes nesta versão.

## Migração dos dados e operação

Esta migração cria um banco novo; **não copia automaticamente Firebase Auth, Firestore ou votos antigos**. Cadastre contas Google no novo Auth, reconceda papéis por UUID, reimporte a lista de elegíveis e faça nova análise conforme procedimento aprovado. Não migre uma votação em andamento: conserve exportação e chave da versão anterior e realize seu encerramento/apuração no ambiente original. IDs e sessões do Firebase não se tornam usuários Supabase por simples cópia de tabela.

Veja `docs/seguranca.md`, `docs/quotas.md`, `docs/homologacao.md` e `docs/validacao.md`. Antes da coleta real, publique aviso de privacidade aprovado com responsável, finalidade, base aplicável, prazo de retenção, canal e exclusão. Defina backup protegido e teste restauração; Free não substitui um plano de continuidade eleitoral.
