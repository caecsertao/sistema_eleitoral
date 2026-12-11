# Modelo e limites de segurança

Revisão de implementação, não auditoria independente ou certificação. Administradores do projeto Supabase, detentores da service role, conta Drive e máquina com chave privada são partes confiáveis. Eles podem contornar controles do aplicativo; segregue pessoas, proteja contas e registre decisões.

## Controles implementados

- Tabelas em schema não exposto, sem USAGE/ACL para anon/authenticated, com RLS sem políticas públicas. Funções definidoras têm `search_path` vazio, referências qualificadas e permissões explícitas. Nenhum CRUD direto pelo navegador.
- Google Auth via Supabase, e-mail confirmado e correspondência com lista de elegíveis. Nome enviado não é prova de identidade; o revisor confronta documento e lista. Matrícula e UID têm unicidade, e-mail tem unicidade normalizada.
- Papéis em tabela protegida e `aal2` em cada RPC administrativa. Usuário não pode promover a si mesmo editando metadados. Revogação de papel passa a valer nas próximas chamadas.
- Eleição desabilitada por padrão; horários, revisão e elegibilidade são conferidos no servidor. Configuração congelada ao habilitar e encerramento irreversível pela interface.
- Cédula, marcação de participação e código de comprovante são uma única transação PostgreSQL. Lock da eleição serializa fechamento, voto e mutações administrativas; lock do eleitor e estado `voted` impedem duplicação. Repetição retorna o recibo original, inclusive após fechamento, sem inserir outro voto.
- Criptografia RSA 3072 OAEP SHA-256 no Edge. A chave pública é fixada por hash na configuração congelada. A privada não pertence ao backend. Cédula não inclui UID, matrícula, horário ou recibo; escolha não vai ao PDF ou logs de aplicação.
- Exportação somente após encerramento, papel `tally` e MFA. CSV nominal não faz parte da exportação de votos. Registro de ações administrativas não armazena escolha.
- OAuth Drive separado do login do eleitor, escopo `drive.file`, tokens somente no runtime. Pasta criada pelo mesmo aplicativo e conferência de permissões explícitas em cada upload. Links de documentos exigem login Google e permissão real no Drive.
- Limites de corpo e PDF em cliente e servidor; cabeçalho e EOF não equivalem a análise antimalware. Documento hostil deve ser aberto em visualizador atualizado e isolado. Não há antivírus integrado.
- Headers Hosting (CSP, nosniff, frame denial, referrer e permissões). Conteúdo de integrantes passa por React e fotos têm caminho local restrito. SDK mantém sessão no armazenamento do navegador; evite scripts de terceiros e computadores compartilhados, encerre a sessão.

## Limitações e ações operacionais

As chamadas aceitas têm limite por UID/operação no SQL. Falhas que abortam a transação também desfazem o contador: **não é limitação completa de abuso**, nem proteção contra DDoS. As rotas públicas de configuração/validade também consomem recursos; códigos aleatórios de 256 bits reduzem enumeração, não custo de requisições. Use limites Auth e monitoramento de plataforma; simule carga antes da eleição.

A função Edge vê a escolha antes de cifrar. A service role pode submeter ciphertexts e proprietários do banco podem adulterar dados. Logs/WAL/backups/tempos de rede podem permitir correlação. Não há mistura criptográfica, prova ponta a ponta, autenticação do arquivo exportado, chave em múltiplas partes, assinatura do comprovante ou garantia contra coerção. Comprovantes locais podem ter nome alterado; o código prova somente a existência de participação e não autentica texto nominal.

Os 5000 eleitores são um teto de aplicação, não uma estimativa de capacidade garantida. O lock único favorece consistência e pode limitar throughput. A função Edge e o Auth hospedados não foram ensaiados sob carga real. Queda de rede depois do voto: atualizar `/` recupera `me`; repetir a chamada não duplica a cédula.

Drive e PostgreSQL não compartilham transação. Reserva usa UUID de tentativa e lease de 5 minutos; conclusão exige a mesma tentativa. Falha/timeout pode deixar arquivo órfão e eleitor em `uploading`. **Não apagamos automaticamente após resposta incerta**, pois a confirmação pode ter sido gravada. Reconciliar antes de retry/exclusão:

1. Coordenação consulta no SQL Editor o eleitor e `attempt`, `status`, `file_id`; não faça consulta pública nem exporte dados a logs.
2. Proprietário procura na pasta o arquivo `<attempt>.pdf` e confere se corresponde ao envio.
3. Se ainda está `uploading` e a tentativa é a mesma, pode concluir pela RPC `caec_finish_upload` com credencial administrativa segura e o ID correto; após encerramento não concluir novos documentos.
4. Para falha comprovada sem arquivo, chame a mesma RPC com `p_file_id = null` para liberar como `rejected`. Nunca redefina `voted` ou reatribua UID manualmente durante eleição.
5. Se houver arquivo de tentativa substituída e sem referência em banco, remova pelo Drive segundo retenção. Compare o estado novamente antes; não há retry cego de upload.

Se a pasta se tornar pública, uploads futuros falham, mas isso não revoga uma exposição anterior. A conferência e criação são chamadas separadas e a permissão pode mudar entre elas; restrinja quem pode compartilhar. Os PDFs herdam acesso aos usuários específicos da pasta. Não crie permissões públicas nos arquivos individuais. Mudanças de comissão exigem revogar tanto papel Supabase quanto concessões Drive; MFA do site não controla links já acessíveis no Drive.

## Privacidade, backups e incidentes

Lista, nome, e-mail, matrícula, documento e estado de participação são dados pessoais. Defina prazo de retenção e descarte de pasta, tabela, recibos, logs, cópias e exports; separar identidade e voto no modelo não torna todo o sistema anônimo. Não há rotina automática de exclusão para evitar perda silenciosa durante eleição.

Faça backup cifrado por responsável autorizado e teste a restauração antes de habilitar. Supabase Free não fornece as mesmas garantias e recursos de recuperação dos planos pagos. Considere indisponibilidade, expiração de consentimento OAuth, perda de chave e pausa do projeto no plano de contingência. Não colete votos em planilhas improvisadas sem procedimento eleitoral aprovado. Nunca restaure só a tabela de eleitores ou só cédulas: participação, recibos e cédulas devem permanecer consistentes.
