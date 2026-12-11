# Verificações da entrega — 11/12/2026

## Código anterior

Repositório recuperado por clone somente leitura do commit indicado em `origem.json`. O ZIP da conversa não foi obtido, portanto a comparação é com o GitHub, não uma afirmação de igualdade com CAEC-v2.1.zip. A logo tem hash preservado e teste automatizado de integridade.

Os **8 testes nativos da base 2.1 passaram** nesta máquina. Isso não equivale a testar Firebase hospedado, App Check, Drive, login real ou emuladores da versão antiga. Revisão estática identificou Firebase Auth/Functions/App Check no cliente, funções Node/Firestore e integração OAuth Drive; estes foram substituídos para a arquitetura solicitada. Tally nativo RSA-OAEP e identidade visual foram reaproveitados. Não se transportaram promessas anteriores de “produção pronta” ou “auditoria”.

## Migrações e controle de voto

**19 testes PostgreSQL/PGlite passaram**, executando o SQL da migração com roles de teste e stub mínimo do schema Auth. Incluem ACL, MFA `aal1`/`aal2`, metadados forjados, papéis separados, revogação, recuperação do mesmo comprovante, rollback de cédula/recibo quando a atualização final falha, horário, fechamento, chave divergente, vínculo do documento e configuração/congelamento da eleição.

**1 teste de integração em PostgreSQL 17.6 local passou**, com 20 conexões simultâneas e credenciais exclusivamente fictícias: uma cédula e um recibo para o mesmo eleitor; requisição aguardando lock foi recusada depois do commit de fechamento. O servidor temporário foi encerrado. O teste está no projeto e CI; não depende do runtime temporário usado nesta máquina.

PGlite não simula serviço Auth nem rede real. O bootstrap de Auth existe apenas nos testes; não deve ser aplicado ao Supabase. O schema real `auth.users` é fornecido pelo Supabase.

## Edge, criptografia e documentos

**4 testes de criptografia/validação/logo + 7 testes do handler Edge passaram**. Total de `npm test`: **30/30**. Compatibilidade WebCrypto→apuração Node comprovada; cédulas aleatórias e falhas de formato/contagem/seleção indevida exercitadas.

Handler real TypeScript executado em ambiente de contrato Node com Auth/REST/Drive fictícios: rejeição de JWT ausente/recusado, origem incorreta, opção inválida, UID do corpo ignorado, gravação pela service role, PDF validado antes da reserva, pasta pública recusada e tentativa correta na conclusão. **Não é execução no runtime Deno hospedado nem chamada ao Google real.**

`npm run check:edge` passou (TypeScript). `npm run lint` passou sem avisos. Build Vite passou; o bundler apontou chunk acima de 500 kB, sem falha de compilação. `npm install` informou **0 vulnerabilidades conhecidas** no conjunto instalado; isso é diagnóstico da base de dependências naquele momento, não auditoria do sistema. O lockfile está incluído.

## Interface e comprovante

**4 testes Playwright/Chromium passaram**: identificação→card expansível→confirmação→download do PDF; `/comissao` bloqueada no modo demo; formulário em viewport móvel de 390 px sem transbordamento horizontal; PDF com nome longo, código de 64 caracteres e QR. Fluxo preserva logo, cabeçalho maiúsculo e ausência do texto removido na confirmação. PDFs demonstrativo e com QR fictício foram extraídos, renderizados e conferidos visualmente, sem escolha e sem sobreposição.

Testes locais executados com Node 25.5.0 no Windows. Projeto requer Node 22.18+; CI configurado para Node 22, **a execução remota do CI não foi realizada nesta entrega**. Chromium de teste não representa todos os navegadores e aparelhos.

## Auth, MFA e segurança hospedados: pendentes

Não executados: configuração/consentimento OAuth Google real, login/callback PKCE no domínio final, TOTP real, integração Edge no Supabase, upload/renovação/revogação Drive reais, quotas da conta, ensaio de carga na nuvem, restauração e revisão externa. Nenhum deploy, migração em nuvem, push, PR ou alteração no GitHub foi feito.

O código e o roteiro estão entregues; operação eleitoral depende dessas verificações e decisões humanas. Limitações materiais — correlação de metadados, confiança no operador, ausência de antimalware, limites de abuso, recuperação de upload e indisponibilidade Free — estão documentadas em `seguranca.md` e `homologacao.md`.
