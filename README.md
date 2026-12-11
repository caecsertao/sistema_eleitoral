# Eleições CAEC 2.0

Gestão 2027.1 a 2028.1 · eleição prevista para 17/12/2026. React, Vite, Firebase Hosting, Authentication, Firestore, Cloud Functions e Google Drive. **Sem Cloudflare.** Logo original em `public/logo-caec.webp`, interfaces minimalistas, chapa expansível, comprovante de participação PDF. A lista oficial e os horários devem ser informados pela comissão.

**Estado:** versão de desenvolvimento, bloqueada para votação real por padrão. Oito testes unitários e verificação de sintaxe foram concluídos. Instalação de dependências, compilação, testes de emulador, App Check, TOTP e Drive reais ainda precisam ser executados. Não é uma urna certificada nem um protocolo de anonimato verificável.

## 1. Rodar no computador

Instale Node.js 22 e Git. Abra a pasta no VS Code. No terminal:

```bash
npm install
npm --prefix functions install
npm test
npm run dev
```

Abra a URL exibida (normalmente http://localhost:5173). O modo padrão é demonstrativo: use um PDF fictício e dados inventados. Nada é enviado ao Drive, e o comprovante não tem validade. `npm run lint` verifica o código, `npm run format` aplica Prettier, `npm run build` gera `dist`.

Os arquivos `package-lock.json` não foram gerados neste ambiente sem acesso ao registro npm. Os dois comandos de instalação os geram. Revise vulnerabilidades (`npm audit` e `npm --prefix functions audit`), fixe os lockfiles no Git e use `npm ci` nas instalações seguintes. Não use `npm audit fix --force` sem revisão.

## 2. GitHub

Crie um repositório privado e vazio. Antes de `git add .`, confira `git status --ignored` e revise arquivos novos; jamais envie documentos acadêmicos, listas reais de eleitores, chaves privadas, tokens OAuth ou arquivos `.env` reais. O `.gitignore` inclui variantes de ambiente e chaves comuns, mas não é um filtro de dados sensíveis.

```bash
git init
git add .
git commit -m "Sistema eleitoral CAEC 2.0"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/eleicoes-caec.git
git push -u origin main
```

Se você já tem o repositório da v1, preserve seu histórico: crie branch `v2`, copie apenas os arquivos novos sobre a cópia local, exclua arquivos obsoletos conforme o diff e faça pull request. Não use push forçado. Não reutilize a base Firestore da v1. Em Settings > Rules (ou Branches), configure proteção da main, revisão de PR e o check `build-test` obrigatório, se disponível no plano. A CI em `.github/workflows/ci.yml` não publica automaticamente. Dependabot está configurado; os checks devem passar no GitHub antes da implantação.

## 3. Firebase e App Check

1. Crie um projeto **novo** em https://console.firebase.google.com/ para a v2. Use um projeto separado para homologação, com dados sintéticos. Ative Blaze e configure alertas de orçamento; alertas não limitam gastos.
2. Registre um aplicativo Web, Authentication > Google, e Firestore em modo produção. Habilite **Firebase Authentication com Identity Platform** e TOTP MFA (veja a documentação oficial abaixo). O serviço pode ter cobrança. Autorize os domínios do Hosting no Authentication.
3. Crie chave Web do reCAPTCHA Enterprise com avaliação por pontuação, autorizando os domínios de hospedagem, e registre o aplicativo em App Check. Não autorize localhost na chave de produção. A proteção é obrigatória nas Functions reais. Teste o fluxo de homologação e métricas antes da eleição.
4. Copie `.env.example` para `.env` na raiz. Preencha as variáveis `VITE_FIREBASE_*` e `VITE_APP_CHECK_SITE_KEY` e use `VITE_MODE=production` apenas no ambiente conectado. Nenhum segredo administrativo deve usar prefixo VITE.

```bash
npm install -g firebase-tools
firebase login
firebase use --add
```

Selecione o projeto correto. Não execute `firebase init` sobre as configurações já incluídas. Região `southamerica-east1`.

## 4. Google Drive privado

Habilite Drive API no Google Cloud Console, configure consentimento OAuth e um cliente Web. Use conta institucional da comissão. Uma opção para obter refresh token é https://developers.google.com/oauthplayground/ usando suas próprias credenciais OAuth. Cadastre `https://developers.google.com/oauthplayground` como redirect URI, autorize `https://www.googleapis.com/auth/drive.file` e troque o código por tokens. Em apps externos no estado Testing, a validade do refresh token pode ser limitada; confirme antes da eleição. Nunca compartilhe o token.

Crie **fora do repositório** um arquivo `drive-oauth.json` com `client_id`, `client_secret`, `refresh_token`. Execute:

```bash
cd functions
node setup-drive.cjs /caminho/seguro/drive-oauth.json
cd ..
firebase functions:secrets:set DRIVE_OAUTH_JSON
```

Quando solicitado, informe o JSON em uma linha. Copie `functions/.env.example` para `functions/.env`. Preencha `DRIVE_FOLDER_ID` com o ID da pasta criada pelo script. Compartilhe apenas com as pessoas autorizadas a revisar documentos. Teste com conta não autorizada. A validação de cabeçalho e final de PDF não é antivírus nem comprova seu conteúdo. Veja `docs/privacidade.md`.

## 5. Gerar a chave da urna

Em computador seguro, com Node 22, execute:

```bash
node functions/generate-ballot-key.cjs /caminho/seguro/chaves-caec
```

O caminho deve ser uma pasta nova e fora do repositório. No Windows, use por exemplo `C:\\CAEC-seguro\\chaves` (sem copiar o exemplo literalmente se a pasta já existir). A chave privada `urna-private.pem` deve ficar offline, com backup cifrado sob custódia da comissão responsável pela apuração. Não a coloque no Firebase, no Drive de documentos, no GitHub ou na interface Web. Copie **apenas** o conteúdo de `urna-public.b64` para `CAEC_BALLOT_PUBLIC_KEY_B64` no `functions/.env`. A chave pública não é secreta. O backend congela seu fingerprint ao configurar a eleição. Se a chave privada se perder, os votos não poderão ser recuperados.

Deixe `CAEC_REAL_ELECTION=disabled`. Esse bloqueio impede aceitar documentos e votos reais, inclusive via chamada direta. Só depois de homologação e revisão independente, altere para `enabled-after-audit` e reimplante as Functions. A mudança não é prova de auditoria, é uma trava operacional. A configuração da eleição também precisa ser habilitada pelo coordenador.

## 6. Publicar no Firebase Hosting

```bash
npm test
npm run lint
npm run build
firebase deploy --only firestore:rules,functions,hosting
```

A CLI indica a URL `https://SEU-PROJETO.web.app`. Não publique se a compilação ou os testes falharem. O site conectado pode permanecer bloqueado enquanto a comissão configura o ambiente.

## 7. Perfis da comissão e MFA

Cada pessoa deve usar sua própria conta Google verificada. Entre no site uma vez para criar o usuário. Em máquina autorizada com Google Cloud CLI, use Application Default Credentials:

```bash
gcloud auth application-default login
cd functions
node set-admin.cjs SEU-PROJETO coordenacao@exemplo.com grant coordinator
node set-admin.cjs SEU-PROJETO revisao@exemplo.com grant reviewer
node set-admin.cjs SEU-PROJETO apuracao@exemplo.com grant tally
cd ..
```

Substitua projeto e e-mails pelos oficiais. Não use a mesma conta para os três papéis. A conta que executa o script precisa das permissões Firebase Auth adequadas. Cada administrador deve abrir a rota `/comissao`, entrar novamente e escolher **Configurar MFA**, adicionar a chave manualmente em aplicativo autenticador TOTP e informar o código. A sessão será encerrada; entre novamente e informe o código TOTP. Acesse diretamente `https://SEU-PROJETO.web.app/comissao`. Não há botão de acesso administrativo na interface pública. A rota exige conta autorizada e MFA TOTP e não exibe o painel em modo demonstrativo. A URL não é secreta; a autorização é aplicada pelo backend. O servidor verifica tanto o papel quanto o segundo fator, o registro de MFA, o estado atual da conta, os claims atuais e a data de revogação de sessão. A interface de cadastro usa prompts simples; teste em navegador e celular. Em caso de perda de autenticador, siga o procedimento institucional de recuperação; não compartilhe a chave TOTP.

Para revogar, `node set-admin.cjs SEU-PROJETO EMAIL revoke`. Revogue também o acesso ao Drive e IAM quando aplicável. Não conceda papel de proprietário do projeto à comissão que só precisa de acesso via site.

| Papel | Permissões no site |
|---|---|
| coordinator | Importar eleitores, configurar, consultar cadastro, encerrar |
| reviewer | Consultar cadastro, abrir PDF se autorizado no Drive, aprovar ou recusar |
| tally | Exportar cédulas cifradas após fechamento definitivo, sem lista nominal |

As ações administrativas de alteração e exportação registram evento em `adminAudit`. Não é um log imutável contra proprietários do projeto.

## 8. Configurar e operar

1. O coordenador importa lista oficial `matricula,email`, sem cabeçalho, até 200 por lote e 5.000 no total. O sistema impede duplicação de matrícula e de e-mail entre lotes em um banco novo. Não use contas compartilhadas. A lista deve ser revisada antes da abertura.
2. Coloque fotos autorizadas em `public/integrantes/`, publique e cadastre nomes e cargos em JSON no painel. Exemplo fictício de formato: `[{"name":"Nome oficial","role":"Cargo oficial","photo":"/integrantes/foto.webp"}]`. A chapa conhecida é Emílio Baugart. Não há membros oficiais preenchidos no código.
3. Informe horários e opções válidas segundo edital. Os valores 08h e 21h de 17/12 são sugestões de formulário, não horários confirmados. O fuso adotado é UTC−03:00 (Alagoas). A configuração fica congelada após habilitação. Confira se o edital permite o envio de documentos antes da abertura e até o fechamento.
4. Com o servidor habilitado após auditoria, marque revisão e habilite a eleição. O eleitor entra com Google, envia nome, matrícula e PDF; o revisor verifica e aprova. Recusas permitem reenvio. PDFs anteriores precisam ser tratados pela política de retenção.
5. Após aprovação e dentro do horário, o eleitor escolhe e confirma o voto. A transação impede gravar duas cédulas para a mesma matrícula e retorna o mesmo recibo em tentativa repetida. O QR do comprovante consulta o código e permite conferir os dados do PDF sem revelar a escolha. Não é uma assinatura ICP-Brasil.
6. O horário final bloqueia novas votações. Para apurar, a coordenação deve ainda **encerrar definitivamente** no painel. Essa etapa explícita impede exportação durante a janela e fornece uma barreira transacional de fechamento. Não encerre antes da hora oficial, exceto quando autorizado pelo edital.
7. O responsável `tally` exporta `urna-criptografada.json` pelo painel. Em computador offline com a chave privada e o código previamente conferido, execute:

```bash
node scripts/tally.cjs urna-criptografada.json /caminho/seguro/urna-private.pem resultado.json
```

O arquivo de resultado contém apenas totais por opção, quantidade e hashes. Confira o total com a lista de participação, repita a apuração independentemente conforme procedimento aprovado e formalize a ata. Não há publicação automática de resultados nem ata assinada; a apuração real é offline, não na página hospedada. A exportação é limitada a 5.000 cédulas.

## 9. Testar antes de produção

```bash
npm test
npm run lint
npm run build
npm run test:emulator
```

Para o último comando, instale Firebase CLI e Java 21, dependências do backend e frontend. O script gera uma chave descartável e usa exclusivamente o projeto local `demo-caec`. Ele cria temporariamente `functions/.env.local` e `functions/.secret.local` e os remove ao final. Não execute com credenciais ou dados reais; se esses arquivos já existirem, o script se recusa a sobrescrever. O teste verifica dois votos simultâneos, ausência de escolha em texto claro, opções inválidas, papéis autorizados e apuração bloqueada antes do fechamento. O emulador desabilita apenas App Check e MFA obrigatório para testar a lógica local; teste os dois mecanismos em homologação real.

Confira ainda com dados fictícios: envio e recusa/reenvio do PDF, privacidade do Drive, bloqueio de regras Firestore por cliente, contas sem permissão e revogadas, estabilidade de rede e reenvio de voto, recibo e QR, acesso mobile, acessibilidade, carga, backup, fechamento e recontagem. Use a CI para repetir verificações em cada alteração. Se qualquer etapa crítica falhar, mantenha o bloqueio da votação real.

## 10. Limitações e segurança

Leia `docs/arquitetura.md`, `docs/seguranca.md` e `docs/privacidade.md`. A v2 cifra cédulas com RSA-OAEP SHA-256 e mantém chave privada offline, mas o servidor ainda recebe identidade e escolha na mesma requisição e grava participação/cédula na mesma transação. **Não garante anonimato criptográfico verificável.** Operadores privilegiados, código alterado e metadados podem permitir associação. Não há assinatura cega, protocolo de verificação de ponta a ponta, provas de integridade da urna ou auditoria independente. Para exigência de voto secreto verificável, utilize solução institucional auditada ou faça revisão profissional antes de decidir. App Check e limites de frequência reduzem abuso, não eliminam DDoS ou fraudes. O uso real depende de autorização e política de dados.

## Referências oficiais

- https://firebase.google.com/docs/hosting
- https://firebase.google.com/docs/functions/config-env
- https://firebase.google.com/docs/firestore/manage-data/transactions
- https://firebase.google.com/docs/app-check/cloud-functions
- https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider
- https://firebase.google.com/docs/auth/web/totp-mfa
- https://firebase.google.com/docs/emulator-suite/install_and_configure
- https://developers.google.com/workspace/drive/api/guides/api-specific-auth
