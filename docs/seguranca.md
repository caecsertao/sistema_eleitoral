# Segurança e revisão antes de uso oficial

## Controles implementados

Autenticação por conta verificada e vínculo matrícula/e-mail importado; transação de voto único; regras Firestore fechadas; App Check obrigatório em produção; MFA TOTP e três papéis administrativos; limites por usuário para upload, voto e operações administrativas; limite de conferência por código de recibo; criptografia das cédulas armazenadas com RSA-OAEP SHA-256; chave privada offline; validação estrutural básica de PDF; trava operacional de produção; exportação apenas após encerramento explícito. O registro de auditoria administrativo não contém escolhas.

## Ameaças residuais

A infraestrutura privilegiada pode ler a requisição, alterar o código, ignorar regras, inserir ou excluir cédulas e correlacionar transações. A exportação tem hash local para conferência de versões, mas não é prova de completude ou autenticidade pública. A criptografia protege o conteúdo armazenado enquanto a chave privada estiver separada, não garante sigilo de ponta a ponta. Uma conta privilegiada, autenticação comprometida, PDF malicioso, DDoS, perda da chave, falha de OAuth ou indisponibilidade de serviços continuam possíveis. Logs da plataforma podem conter identificadores ou metadados; desative logs de corpos de requisição e restrinja IAM e logs. Não guarde a chave privada na mesma infraestrutura.

## Condições para habilitação

Aprovação formal da comissão e do edital, revisão independente de sigilo, integridade e autorização, testes de integração com ambiente real de homologação, conferência do backup cifrado da chave, teste de recuperação e contingência, revisão de regras e IAM, política de privacidade, testes de carga e custos, controle de alterações e revisão de dependências. Se o edital exige anonimato criptográfico verificável, este projeto não atende sozinho a essa exigência. Use uma solução eleitoral auditada se necessário. A configuração `enabled-after-audit` é um mecanismo operacional, não um certificado.
