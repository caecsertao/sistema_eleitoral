# Planos e cotas — consulta em 11/12/2026

Não é promessa de disponibilidade nem garantia de custo futuro. Conferir painéis do projeto antes do evento; nenhuma conta/plano real foi inspecionada nesta entrega.

| Serviço                     | Referência gratuita consultada                                                                                                  | Consequência para este projeto                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firebase Hosting Spark      | 10 GB de armazenamento; guia Hosting atualizado em 09/12/2026 informa 10 GB/mês de transferência                                | Releases antigos consomem armazenamento. Excesso de transferência pode desabilitar o site após tolerância até o próximo mês. Manter Spark, sem funções Firebase. |
| Supabase Free               | Banco 500 MB/projeto, Auth 50 mil MAU, Edge 500 mil invocações; Storage 1 GB                                                    | PDFs não vão ao Storage. Requisições com erro também podem consumir invocações. Conferir uso antes/durante eleição.                                              |
| Supabase Free: rede/projeto | 5 GB de egress não cacheado e 5 GB cacheado/mês; projetos podem pausar após uma semana de inatividade                           | Restabelecer projeto pelo painel antes do ensaio, monitorar cotas e continuidade; não prometer SLA.                                                              |
| Supabase Auth MFA           | TOTP disponível gratuitamente                                                                                                   | Usar aplicativo autenticador, sem depender de SMS pago.                                                                                                          |
| Drive API Standard Tier     | Sem cobranças Google Cloud nesse tier; cotas atuais em unidades por método: 1.000.000/min/projeto e 325.000/min/usuário/projeto | A conta proprietária concentra as chamadas. Monitorar Console e tratar 403/429 operacionalmente. Não aderir ao Scaled Tier para esta proposta gratuita.          |
| Google Drive armazenamento  | Depende da conta e espaço compartilhado com outros produtos                                                                     | Usar o espaço realmente disponível, não presumir capacidade ilimitada; 5000 PDFs de 5 MB podem exceder conta comum.                                              |
| GitHub                      | Repositório e CI sujeitos à política/cotas da conta                                                                             | Não há deploy por push; workflow apenas testa.                                                                                                                   |

**Divergência Firebase:** a tabela geral de preços ainda exibe referência de 360 MB/dia em partes da página, enquanto o guia específico Hosting atualizado informa 10 GB/mês. Não somar franquias nem tratar 360 MB/dia como garantia adicional. Conferir a medição aplicada no painel antes do evento.

**Mudança Drive:** o guia oficial consultado descreve atualizações de quotas em 2026 e aplicação de limites Standard/Scaled e cobrança Scaled a partir de 01/04/2027. Não é correto repetir a afirmação antiga de “12 mil requisições por 60 segundos, sem qualquer mudança de cobrança”. Este aplicativo usa REST, não o servidor MCP; o limite diário MCP não deve ser confundido com quota REST. O tier Standard nunca produz cobrança segundo a documentação consultada, mas limitações podem impedir novos envios.

Estimativa de planejamento, não benchmark: 1000 documentos de 1 MB ocupam aproximadamente 1 GB no Drive; 5000 × 5 MB ≈ 25 GB. Reserve espaço para versões, tentativas órfãs, logs e backups. Evite polling automático e fotos grandes. O teto de 5000 cadastros é proteção de aplicação, não garantia de que planos gratuitos suportarão o evento.

## Fontes oficiais

- [Firebase Hosting: uso e cotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing)
- [Firebase preços](https://firebase.google.com/pricing)
- [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase)
- [Supabase preços](https://supabase.com/pricing)
- [Supabase Edge invocations](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations)
- [Supabase egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
- [Supabase MFA TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp)
- [Drive quotas e tiers](https://developers.google.com/workspace/drive/api/guides/quotas)
- [Drive escopos OAuth](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Google OAuth e expiração de refresh tokens](https://developers.google.com/identity/protocols/oauth2#expiration)
- [Supabase Google Auth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

Decisão de custo: permanecer Spark/Free/Standard, sem add-ons e sem upgrade automático. Ao esgotar recursos, aceitar bloqueio ou adotar contingência aprovada. O aplicativo não pode impor a escolha de plano nem impedir mudanças de faturamento feitas pelo proprietário no painel.
