# Roteiro de homologação antes de dados reais

Execute em ambiente separado com pessoas e documentos fictícios. Registre data, versão, aprovadores e evidência. Itens abaixo não foram considerados cumpridos só porque existem no checklist.

## Verificações automatizadas locais

```powershell
npm ci
npm run lint
npm run check:edge
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

O teste de PostgreSQL concorrente usa **banco novo e descartável**, com superusuário local para montar roles/schema Auth de teste. Não aponte `TEST_DATABASE_URL` a Supabase hospedado ou banco com dados. Ele não elimina schemas existentes: falha se já houver bootstrap. Prepare outro banco para repetir.

```powershell
$env:TEST_DATABASE_URL='postgres://postgres:SENHA_LOCAL@127.0.0.1:5432/caec_test_novo'
npm run test:postgres
Remove-Item Env:TEST_DATABASE_URL
```

Sem essa variável o teste é **pulado**, não aprovado. O CI cria PostgreSQL 17 descartável e executa a corrida de 20 conexões. PGlite executa a migração e os testes de regras localmente, mas não substitui o teste de concorrência com servidor nem o Auth real.

## Auth e comissão hospedados

1. Testar login Google em desktop e celular, PKCE, reload, sign-out, callback errado e redirects fora da allowlist. Login de eleitor não pede Drive.
2. Conta sem papel não recebe painel nem dados chamando REST/RPC diretamente. Metadados `admin=true` não alteram autorização.
3. Cada papel sem TOTP e com sessão `aal1` deve receber recusa; cadastrar fator, desafiar, cancelar, errar código e verificar expiração/refresh da sessão. TOTP já cadastrado deve poder ser desafiado sem criar outro fator.
4. Revisor não configura/encerra/exporta. Tally não recebe lista nominal e não exporta antes do fechamento. Revogar papel deve bloquear a próxima chamada. Simular perda de fator e ensaiar recuperação administrativa segura.
5. Chamada Edge sem Bearer, JWT expirado/forjado, UID alheio no corpo, método/origem incorretos e corpo excessivo deve falhar. Testar erros em Auth, SQL e Drive sem exposição de tokens/escolha nos logs.

## Documentos e eleição

1. Importar matrículas duplicadas, mesmo e-mail em duas matrículas, conta divergente e matrícula inexistente. Nada pode autorizar duas identidades para uma matrícula. Reenvio após rejeição deve ser possível; aprovado/pendente não pode ser substituído.
2. PDF válido até 5 MB; arquivo grande, base64 inválido e arquivo sem assinatura/EOF devem falhar. Validação estrutural básica não substitui antimalware.
3. Checar permissões do folder e arquivos com conta não autorizada e navegação privada. Testar concessão pública/grupo/domínio e comprovar recusa de novos uploads. Remover compartilhamento indevido e verificar arquivos já criados.
4. Simular revogação/expiração do refresh token Drive (incluindo consentimento Testing com sete dias), timeout depois do upload e antes/depois da conclusão. Reconciliar por UUID de tentativa, sem apagar arquivo cujo commit é incerto.
5. Testar abertura exata, encerramento por horário e fechamento definitivo; chaves divergentes devem impedir voto. Homologar as opções e composição reais antes de congelar.
6. Vinte requisições paralelas do mesmo eleitor devem gerar uma cédula, uma participação e um recibo. Repetir após perda da resposta e após encerramento deve recuperar o mesmo código. Eleitor pendente/rejeitado não vota.
7. Simular falha na atualização final de participação: nenhuma cédula/recibo pode permanecer. Fechar durante requisições deve produzir ordem consistente, sem voto confirmado depois de fechamento já efetivado.
8. Comprovante PDF: sem escolha/chapa, sem texto de confirmação removido, QR validando apenas participação. Conferir que o site não autentica o nome editável no PDF e explicar isso no procedimento.
9. Exportar apenas após fechamento; conferir total, apurar offline com chave correta, rejeitar chave errada, corrupção e contagem divergente. Guardar hash e ata. Exportação não pode carregar UID, matrícula ou receipt.
10. Testar restauração conjunta de banco, função/configuração e acesso aos documentos. Verificar orçamento de uso, espaço, pausa de projeto, carga com o tamanho esperado e contingência eleitoral antes de abrir o sistema.
