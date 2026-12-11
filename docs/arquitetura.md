# Arquitetura CAEC 2.0

- `src/main.jsx`: estado e navegação do eleitor, cabeçalho e urna.
- `src/components/Admin.jsx`: painel segregado por papel.
- `src/api.js`: Auth, MFA, App Check, chamadas e leitura de arquivo.
- `src/receipt.js`: comprovante PDF. `src/services/export.js`: exportação de cédulas cifradas.
- `functions/index.cjs`: entrada das Functions; `public.cjs`, `documents.cjs`, `voting.cjs`, `administration.cjs`: operações agrupadas por domínio.
- `functions/lib/context.cjs`: inicialização, permissões, limites e eventos. `access.cjs`, `validation.cjs`, `ballot-crypto.cjs`: regras testáveis isoladas.
- `scripts/tally.cjs`: apuração offline; `scripts/emulator-test.cjs`: teste local.

As regras Firestore negam todas as operações diretas dos clientes. O backend tem autorização privilegiada e valida todas as operações. Coleções: `electors`, `accounts`, `emailIndex`, `config`, `ballots`, `receipts`, `rateLimits`, `adminAudit`. Cédulas possuem ID aleatório, versão e ciphertext, sem opção clara ou dados pessoais. O recibo comprova participação, não o conteúdo da cédula. A chave pública fica configurada no backend e seu fingerprint é congelado na configuração da eleição. A chave privada fica offline.

O código ainda é JavaScript com módulos separados. A migração completa para TypeScript e modularização de cada tela foram deliberadamente adiadas para preservar o comportamento existente, evitando uma reescrita não testada.
