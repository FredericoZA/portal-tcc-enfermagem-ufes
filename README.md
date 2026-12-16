# Portal Institucional de TCC

Software aberto para centralizar o ciclo de Trabalho de Conclusão de Curso de uma unidade acadêmica: autorização de acesso, cadastro, banca, agenda, conceito e ata, documentos, assinatura ASTEN, arquivo privado no Google Drive e repositório público.

Esta implantação atende **somente o Curso de Enfermagem**. Identidade, regras, modelos DOCX, e-mails, formulários, fluxo e aparência são publicados pelo usuário Master em **Configurações**. O código aberto e o guia do GitHub permitem que outra secretaria crie uma instalação independente, sem transformar este portal em um sistema multicurso.

A versão de execução é definida em `package.json`. Não use documentação histórica para inferir qual build está em produção; compare sempre os commits com `npm run parity:check`.

O formulário do orientador está integrado à tela e à API: o conceito, o parecer e a revisão atual são obrigatórios. A ata é preenchida pelo DOCX ativo do Master. A avaliação e o lançamento da nota acadêmica são feitos no Portal do Professor. Tabelas e pop-ups compartilham a aparência publicada. O departamento aceita ou recusa a reserva dos locais que administra pelo pedido recebido por e-mail; outros locais são confirmados pelo orientador. A resposta e o comprovante ficam registrados automaticamente.

**Comece por [CHECKLIST_IMPLANTACAO.md](./CHECKLIST_IMPLANTACAO.md)**. A visão geral está em [COMECE_AQUI.md](./COMECE_AQUI.md). Para continuidade técnica, consulte também `AGENTS.md` e a documentação de implantação. O fluxo da revisão atual está em [Fluxo atual](./docs/FLUXO_ATUAL_2026-10-26.md). A descrição [RC9](./docs/FLUXO_OPERACIONAL_RC9.md) é histórica, com [resultados dos testes](./docs/RELATORIO_VALIDACAO_RC10.md) e [homologação pendente](./docs/HOMOLOGACAO_RC10.md). Os documentos RC5 a RC8 registram rodadas anteriores.

O estado da assinatura, da organização por pastas e do piloto separado em 15/10/2026 está em [Consolidação Asten](./docs/CONSOLIDACAO_ASTEN_2026-10-15.md). O [roteiro de configuração Asten](./docs/ASTEN_CONFIGURACAO_SEGURA_PASSO_A_PASSO.md) descreve a conexão e os controles de envio. As evidências desse piloto não comprovam publicação dessas alterações no GitHub ou na instalação principal.

## Regras centrais

- O Master administra o Portal. A Presidência acompanha e assina as declarações aptas na sua área. Outros dados privados dependem de vínculo com o TCC.
- O acesso usa a conta Google do e-mail já cadastrado no Portal ou um código de uso único por e-mail. Para entrar com um alias Gmail que tenha `+`, informe o endereço cadastrado antes de escolher a conta Google principal.
- O Master pré-autoriza os alunos. Ao salvar o primeiro formulário, os e-mails válidos dos autores, orientador, coorientador e banca passam a ter acesso ao processo.
- Cada aluno pode criar somente um TCC de graduação, mas pode participar sem limite como orientador, coorientador ou examinador em outros processos.
- Calendário, tutorial e repositório público dispensam login. Dados privados, arquivos e downloads usam autorização por processo.
- Nenhum modelo documental operacional está incluído. O Master envia os quatro DOCX em Configurações; cada versão ativa permanece no Drive da própria instalação. A importação de arquivo preexistente por link é opcional e fica desativada por padrão, pois exige o escopo Google `drive.readonly`.
- O ASTEN encaminha automaticamente os pedidos de assinatura quando as condições de cada documento forem cumpridas. Após registrar e conferir o conceito e a ata, ou confirmar a entrega final, os participantes acompanham o estado em Documentos administrativos e assinam pelo link pessoal recebido por e-mail. No ASTEN: ata pelo orientador, pelos dois examinadores, pelos autores e pelo coorientador presente na sessão, todos na prioridade 1 (até seis assinaturas); termo pelos autores e orientador simultaneamente, todos na prioridade 1; declaração pela presidência. Convite e comprovante não exigem assinatura. O perfil `EMAIL_LINK` envia o link sem exigir conta Asten, SMS ou celular. O Portal confirma as assinaturas na API e arquiva os bytes originais no Drive institucional. Convite, comprovante de agendamento, ata, termo de autorização quando houver e declaração são públicos depois de expedidos. TCC e resumo expandido permanecem privados, salvo autorização individual para publicar cada PDF. Pastas, cadastros completos e respostas de formulários internos continuam restritos. Gov.br permite baixar e devolver o PDF, seguido de conferência manual no VALIDAR/ITI. A aprovação exige o hash exato, a revisão atual e confirmação dos titulares e do conteúdo; o envio isolado permanece pendente. Consulte [Assinatura Gov.br e conferência manual](./docs/ASSINATURA_GOVBR_CONFERENCIA_MANUAL.md).
- O Registro de logs reúne atividades e envios, com destinatários, tentativas e conteúdo seguro. Consulte [Auditoria de envios e atividades](./docs/AUDITORIA_ENVIOS_E_ATIVIDADES.md) para cópias institucionais, estados e limites da comprovação.
- Os destinatários vêm dos cadastros persistidos. O Master escolhe três pastas diferentes no repositório Asten, uma para cada tipo de documento. O Portal valida a conta e o repositório de cada destino e fixa o destino no job antes de criar o envelope; alterar a configuração vale para os próximos envelopes.
- O retorno HTTPS da Asten é registrado na fila privada `portal_asten_webhook_inbox` e processado em segundo plano na Vercel, com reconciliação diária de contingência. A migração `202610140001_asten_webhook_inbox.sql` é necessária antes de publicar esse fluxo com Supabase.
- Antes de registrar a ata, o orientador vinculado ao trabalho pode corrigir dados preenchidos incorretamente em Conceito e Ata → Verificar dados do processo. Com o cadastro correto, a conferência é dispensável. Apenas o e-mail do orientador não pode ser alterado. Confira o passo a passo no manual público.
- O termo existe somente quando há pedido expresso de publicação.
- A ação Ver abre o arquivo específico no Google Drive a partir do ID e da referência canônica já persistidos no Portal. Vale para documentos administrativos, comprovantes, trabalhos, resumos e instrumentos legados acessíveis ao usuário. A rota mantém os controles de sessão, papel, publicação e seleção da versão, sem OAuth Google, consulta de ACL ou inspeção de PDF no clique. A conta aberta no navegador fica sujeita às permissões do próprio Drive, que pode negar o acesso. Falta de vínculo aparece como pendência; Ver não troca silenciosamente para uma prévia no Portal. Baixar PDF permanece uma ação separada. A leitura pública é preparada no evento autorizado de emissão ou publicação. TCC e resumo mantêm consentimentos independentes; os novos originais públicos permitem edição somente ao proprietário.
- Nos processos novos, trabalho completo, resumo textual e palavras-chave são obrigatórios na entrega; o PDF do resumo expandido é opcional. A publicação dos PDFs é opcional e independente por arquivo. O resumo textual do catálogo não é ocultado pela recusa de publicação do PDF.
- O embargo de publicação restringe apenas o PDF do TCC completo até a véspera da data de acesso, inclusive, no horário de Brasília. A ficha pública exibe o prazo. O resumo expandido segue autorização independente. O termo e o e-mail de encerramento registram o embargo. A declaração e o encerramento seguem o fluxo normal. Para refazer um termo enquanto a edição estiver disponível, o autor edita a entrega e confirma as escolhas novamente. O Portal não oferece a exclusão de um envelope para aplicar embargo.
- Para ativar o agendamento, aplique as migrações `20261216111342_scheduled_publication.sql` e `20261216183000_embargo_full_work_only.sql` nessa ordem, uma única vez, antes de publicar o aplicativo. A rotina autenticada `/api/cron/scheduled-publications` verifica diariamente às 03h UTC os prazos vencidos pelo calendário de Brasília. Se a última assinatura chegar depois do prazo, o arquivamento também tenta a liberação. Falhas de preparação ou de acesso no Drive deixam a publicação agendada para nova tentativa. A resposta da rotina informa quantos processos foram liberados, falharam ou ficaram para depois. Um retorno 503 requer conferir os contadores e a integração antes de repetir a rotina.
- Registros legados usam as mesmas telas do Portal, com código `NNN - Legado`, campos ausentes preservados e arquivos originais. Documentos administrativos contém cinco cartões nos processos novos. Nos legados, não há cartão de comprovante de reserva; o cartão do instrumento de avaliação permanece visível como restrito para visitantes, e o convite aparece apenas quando há arquivo e acesso permitido. A importação não gera novas assinaturas nem autoriza arquivos automaticamente. Importações e restaurações de backup preservam o limite de publicação existente e as retiradas anteriores. Nos legados, somente ata, termo de autorização e declaração identificados são documentos administrativos públicos; instrumentos de avaliação e convites ficam privados. A autorização histórica dos PDFs acadêmicos exige hiperlink na própria linha do trabalho na tabela do site da Enfermagem; constar em ANEXOS não autoriza publicação. TCC e resumo expandido têm autorizações independentes, limitadas ao tipo e conteúdo do arquivo vinculado, inclusive nas renovações.
- A consulta privada ao instrumento de avaliação legado é permitida aos autores e ao orientador somente depois que o Master confirma os e-mails, os papéis e a evidência do vínculo, com os nomes fixos do catálogo. Não há vínculo presumido pelo nome nem por e-mails sem papel comprovado. O Master mantém a gestão do acervo e pode revogar os acessos. Essa confirmação não envia e-mail ou convite automaticamente, não publica o instrumento e não libera acesso para visitantes ou examinadores.
- Google Drive é o arquivo definitivo dos modelos, formulários, trabalhos, documentos gerados e assinados. Supabase guarda o estado operacional, permissões, auditoria, projeções e metadados de transferência. O Drive privado recebe os arquivos temporários.
- O arquivo privado `00 - Dados do processo.md` é atualizado pelo mesmo ID quando os dados acadêmicos mudam. Edições cadastrais são persistidas primeiro; uma falha posterior no Drive fica pendente no processo e pode ser repetida pelo Master, sem desfazer o cadastro. As operações documentais também tentam atualizar esse registro. Um legado sem pasta original vinculada não cria uma pasta nova apenas para editar consentimento.
- Leituras do Supabase usam projeções condicionais por conteúdo quando a rota foi revisada: `SIGNATURES` para acompanhar assinaturas e uma RPC própria para o catálogo. Revisão, sessão e vínculos continuam sendo conferidos; projeções parciais não servem de base para commits CAS, e a recuperação operacional carrega o estado completo antes de agir. A compatibilidade com migração ausente mantém leitores confirmados, sem servir cache antigo após negação ou erro. `Log Query` mede bytes varridos nos logs da plataforma, distinto da auditoria SQL do Portal. Tamanhos de resposta e capturas históricas não comprovam consumo faturado, latência ou franquia atual. Consulte a [política de Egress e retenção](./docs/POLITICA_EGRESS_RETENCAO_2026-11-11.md).
- Cada resposta de reserva gera um comprovante preservado no histórico do mesmo TCC. O cartão informa a quantidade; com mais de um comprovante, Ver e Baixar PDF permitem escolher a resposta por data, local e resultado. Uma nova solicitação pendente mantém o histórico acessível; uma recusa atual aparece em vermelho. Os novos e-mails vinculam o comprovante à resposta original. A consulta pública omite matrículas e e-mails pessoais.
- Os dois formulários nativos são o cadastro inicial e a homologação da reserva pelo responsável, acessada pelo link enviado por e-mail. A secretaria confirma o uso do Auditório e da Sala de Reuniões do Prédio do Departamento de Enfermagem. O orientador confirma os demais locais. Conceito/ata e entrega final são preenchidos nas abas do processo, com preservação dos campos e registros históricos.
- Formulários personalizados criados no Estúdio aparecem automaticamente no processo apenas para o papel definido, preservam a revisão usada, geram PDF no Drive e podem disparar eventos `FORM_<ID>_SUBMITTED`.
- Área temática, tema principal, tipo de estudo e finalidade podem ser coletados por campos canônicos configuráveis. Os relatórios não inferem esses dados do título ou do resumo.
- Os indicadores administrativos agregados exigem identificação do Master ou da Presidência. O relatório avançado e suas exportações são restritos ao Master. As rotas públicas desativadas retornam HTTP 410. O relatório institucional usa dados agregados, filtros de período, comparação, gráficos vetoriais e metodologia explícita; grupos pequenos continuam protegidos.

> **Migração local (Portal TCC 16):** consulte [Guia de continuidade local e estado das plataformas](./docs/TRANSICAO_LOCAL_PORTAL_TCC16_2026-10-13.md). O modo padrão é isolado; nunca copie segredos da Vercel nem uma base de produção para o computador.

## Executar localmente

Para o ambiente já preparado neste Mac, consulte [Desenvolvimento local](./DESENVOLVIMENTO_LOCAL.md). O atalho `Iniciar Portal TCC.command` abre o portal e mantém o servidor ativo enquanto a janela estiver aberta.

Requisitos: Node.js 22 e npm 11.

```bash
npm run local
```

O portal inicia em `http://localhost:3000`. O comando `npm run local` prepara automaticamente o workspace: cria `.env.local` a partir do exemplo seguro caso ele ainda não exista e instala dependências quando necessário. A interface atualiza ao salvar e a API reinicia automaticamente quando seu código muda, mantendo autenticação e dados de demonstração locais. Para conferir a interface compilada antes de publicar, use `npm run local:compiled`. Nenhum desses comandos faz deploy.

Para desenvolvimento rápido com HMR, depois da preparação use `npm run dev`. Antes de comparar qualquer tela local com a Vercel, execute `npm run parity:check` e confirme que os commits coincidem.

O arquivo de desenvolvimento habilita apenas dados e autenticação simulados locais; nunca o envie à Vercel. Para produção, use `.env.example` como checklist de variáveis do painel da Vercel. Produção bloqueia inicialização sem Master de bootstrap, segredos fortes e runtime Supabase v6. Uploads de DOCX e PDF vão do navegador para a pasta técnica privada do Drive. Depois de validar tamanho, MIME, SHA-256 e estrutura, o Portal arquiva o documento no destino definitivo e limpa a cópia temporária. Downloads grandes são enviados em fluxo após a autorização e a verificação do arquivo. As prévias grandes ficam temporariamente no Drive, com acesso vinculado à sessão. A limpeza continua aceitando registros antigos do bucket Supabase.

## Verificar

```bash
npm run test:ci
npm run test:secure-flow
npm run test:http
npm audit --omit=dev --audit-level=high
```

`test:ci` valida TypeScript, contratos dos provedores, regras do fluxo e build. O fluxo seguro realiza verificações locais sem usar credenciais reais; `test:http` confere o servidor compilado e a separação entre cliente e API. Esses comandos não comprovam envio pelo Gmail, fidelidade de exportação no Google Docs, assinatura real na Asten, persistência em um Supabase remoto, limites da Vercel nem aparência renderizada em diferentes dispositivos.

## Implantar

Siga, nesta ordem:

1. [Primeiro acesso](./docs/PRIMEIRO_ACESSO.md)
2. [Implantação de produção](./IMPLANTACAO_PRODUCAO.md)
3. [Guia da nova instalação](./public/replicacao/GUIA_DE_INSTALACAO.md)
4. [Modelos e variáveis](./MODELOS_E_VARIAVEIS.md)
5. [Referências do curso](./docs/REFERENCIAS_DO_CURSO.md)
6. [Testes de homologação](./docs/TESTES_HOMOLOGACAO.md)
7. [Atualização e rollback](./docs/ATUALIZACAO_E_ROLLBACK.md)
8. [Fluxo operacional RC9](./docs/FLUXO_OPERACIONAL_RC9.md)
9. [Guia de entrega ao Codex de implantação](./docs/ENTREGA_AO_CODEX.md)

As integrações externas só podem ser consideradas homologadas depois de um piloto no ambiente do proprietário das credenciais. A instalação deve usar projetos e credenciais próprios, diferentes entre desenvolvimento e produção. Nunca publique ou envie chaves Supabase, OAuth Google, token Asten, segredos de sessão ou webhook.

## Contribuir

Leia [CONTRIBUTING.md](./CONTRIBUTING.md) e [SECURITY.md](./SECURITY.md). O projeto é distribuído sob licença MIT.

### Proteção de capacidade do transporte temporário

As migrações `20261022025423_bound_upload_allocations.sql` e
`20261022030312_bound_download_allocations.sql` limitam atomicamente os objetos e
bytes temporários antes da emissão de uploads ou da criação de downloads. Devem
acompanhar o código do transporte. Os arquivos novos são transferidos para o
Drive privado; o Supabase reserva somente os metadados de capacidade. O bucket
legado continua privado para a limpeza de objetos anteriores, com limite de
110 MiB por objeto; isso não habilita novos uploads pelo Supabase. Reservas de
upload são mantidas por 135 minutos para proteger sessões ainda em andamento;
o prazo de uso dentro do Portal é de 15 minutos. Prévias no Drive duram de 30
a 300 segundos e têm limite de 110 MiB. Downloads possuem limites por solicitante
e globais, com limpeza limitada de arquivos expirados antes de uma nova reserva.

A preparação de publicação executa `scripts/check-release-dependencies.mjs`; falhas
altas ou críticas impedem a publicação. Se o serviço de avisos npm não responder,
a conferência consulta a OSV e bloqueia qualquer correspondência pendente.
