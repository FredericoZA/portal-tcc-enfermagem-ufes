# Portal TCC | Capacidade e reservas para 2027

Revisão de 14/12/2026, horário de Brasília. O dia 14 é parcial. A versão publicada na Vercel e a ponta de main no GitHub correspondiam a `32c3693`. A base local da revisão foi `a529297`, que inclui o terceiro autor opcional. O levantamento de produção foi somente leitura. As mudanças descritas abaixo estão em desenvolvimento local.

## Decisão operacional

Manter a infraestrutura atual durante a preparação. Há espaço de banco disponível. A margem para uma semana com defesas simultâneas depende principalmente do tempo das operações sobre o estado compartilhado, do tráfego de saída e do uso das funções. Ainda não há uma medição completa das janelas de consumo para atestar essa margem. Confirmar a adequação do plano da Vercel ao uso institucional antes de depender dele em 2027.

## Medições de produção

O projeto TCC Enfermagem UFES estava saudável no Supabase Free. A consulta de alertas de desempenho e saúde não retornou avisos. Isso descreve o momento da consulta.

| Indicador | Resultado | Leitura operacional |
| --- | ---: | --- |
| Base postgres, pg_database_size | 49.515.667 bytes | Em 15/11 eram 45.976.723 bytes. Aumento de 3,54 MB em 29 dias. |
| Soma das bases, incluindo as de modelo | 64.630.961 bytes | Aproximação conservadora de 12,9% dos 500 MB por projeto do [Supabase Free](https://supabase.com/pricing). Confirmar o valor contabilizado no painel. |
| Estado operacional em JSON, revisão 2710 | 5.635.459 bytes | Em 15/11 eram 1.875.041 bytes. O conteúdo serializado triplicou mesmo com crescimento pequeno do disco. |
| Projeção LEAN sem auditoria e acervo histórico | 1.854.681 bytes | Cerca de 67% menor que o JSON completo. Tamanho lógico antes de transporte, compressão e cache. |
| Processos no conjunto operacional | 14 | 13 datas de defesa entre 1º e 14/12. Agendamento não comprova realização. |
| Gravações do estado global | 854 | 564 entre 7 e 11/12, 66% da amostra. Pico diário de 151 em 7/12 e pico de 63 em uma hora de 14/12. |

Volumes em MB decimais. Principais relações, com índices e armazenamento auxiliar, em MB aproximados — auditoria 7,25, backups 6,87, cópia para transmissão 6,45 e estado operacional 5,87. Preservar histórico, auditorias e backups. [Referência de novembro](PUBLICACAO_E_CONSUMO_2026-11-15.md).

Contagem diária em `portal_runtime_commits` pelo horário local de `committed_at`.

| Dezembro | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09 | 10 | 11 | 12 | 13 | 14 parcial |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gravações | 29 | 69 | 12 | 30 | 30 | 2 | 151 | 118 | 105 | 117 | 73 | 20 | 5 | 93 |

Uma ação pode provocar várias gravações. Esses números não permitem contar usuários, pedidos HTTP, funções ou sessões simultâneas.

### Tempo no Postgres

Amostra das consultas do serviço em `pg_stat_statements`, com reinício global em 28/10. Há mistura de versões do Portal e pode haver descarte de entradas. As linhas representam consultas específicas. Evitar somá-las ou extrapolar máximos para todos os usuários.

| Consulta observada | Chamadas | Média | Máximo |
| --- | ---: | ---: | ---: |
| portal_read_runtime_projection_v1 | 3.397 | 415 ms | 7.952 ms |
| Leitura de portal_runtime_state | 7.524 | 396 ms | 7.952 ms |
| portal_read_runtime_wire_bytes_v1 | 965 | 272 ms | 5.081 ms |
| portal_commit_runtime_patch_v1 | 1.178 | 1.504 ms | 11.629 ms |
| portal_commit_runtime_state | 750 | 2.209 ms | 10.042 ms |

Os tempos são de execução SQL. Para medir a experiência da pessoa, medir também espera na fila, rede, processamento da função e tempo da tela. Um máximo isolado não comprova indisponibilidade. O principal risco do código é a concorrência por uma mesma revisão global quando vários trabalhos avançam ao mesmo tempo.

### Limites e lacunas

- Os [termos da Vercel, seção 4](https://vercel.com/legal/terms), descrevem uso pessoal ou não comercial. O enquadramento institucional deve ser confirmado. O [plano Hobby da Vercel](https://vercel.com/docs/plans/hobby) não tem um ciclo de cobrança convencional e pode exigir uma espera de 30 dias após ultrapassar limites. As referências mensais incluem 4 h de CPU ativa, 360 GB-h de memória provisionada e 1 milhão de invocações. A consulta identificou Hobby. A consulta de cobrança não retornou valores (404) e a consulta avançada exigiu Observability Plus (402). Esses retornos não comprovam esgotamento. Não foi possível obter o consumo mensal de CPU, memória, invocações ou transferência.
- O [Supabase contabiliza saída por organização](https://supabase.com/kb/faqs/platform/egress-cost). No Free, comparar separadamente os 5 GB de saída sem cache e os 5 GB com cache. O painel exigiu autenticação. Saída, uso computacional e consulta de logs do ciclo continuam sem leitura confirmada. Valores de novembro não substituem os de dezembro.
- Registrar as datas das janelas de medição de cada serviço e o consumo acumulado no [painel do Supabase](https://supabase.com/dashboard/org/hrgikcarrxuoitwjexxp/usage) e no Usage da equipe na Vercel. Separar total da organização e parcela do Portal. Comparar os cinco dias de defesa, os dias comuns e o dia de maior movimento. Calcular margem por recurso como cota menos uso acumulado, descontando ainda a demanda prevista até a renovação. A projeção deve incluir quantos dias de pico restam. Evitar varreduras contínuas de logs.

## Revisão de código e próximos controles

1. **Reserva aberta e sem alterações.** Em `PortalLiveSync` e `ProcessoDetailPage`, a mudança de revisão continua provocando verificação imediata. Quando o sinal de sincronização está saudável, a consulta de segurança dos detalhes passa para cinco minutos. Sinal ausente ou atrasado mantém a tentativa a cada minuto com aba visível e conexão. Na simulação estável, a consulta periódica de detalhes caiu de 60 para 12 por hora por aba. A verificação leve de revisão continua. O percentual de 80% só vale para a consulta simulada.
2. **Leituras condicionais.** Em `server/integrations/supabase.ts`, uma cópia LITE da mesma origem e revisão confirmada pelo banco pode atender uma atualização LEAN. A cópia exclui auditoria e histórico, fica isolada de mutações e evita uma consulta de projeção nesse cenário. Medir acertos e bytes reais após publicação.
3. **Prioridade antes de ampliar a carga.** Medir leituras e escritas por rota, tamanho da resposta, tempo de espera e falhas por intervalo, sem registrar dados de alunos. Atacar primeiro leituras de detalhe que ainda dependem do estado geral. Migrar por processo com comparação de resultados e permissões, mantendo controle de revisão e reversão. Só depois reduzir o escopo das gravações. Transferir o JSON completo a cada servidor local ampliaria o tráfego.
4. **Ensaio de capacidade antes do semestre.** Em homologação com dados sintéticos, reproduzir uma hora com 63 gravações e uma com o dobro, incluindo rajadas simultâneas de reserva, entrega e assinatura em processos iguais e diferentes. Comparar versões com a mesma carga e cache frio e aquecido. Medir p50 e p95 das rotas, respostas 409 esperadas, 429, 503, timeouts, filas e duplicações. Parar a implantação se houver perda, duplicação, permissão divergente ou piora consistente do p95. Não houve teste de carga no ambiente real.

### Ensaio local de leitura

Em 14/12, com servidor local, armazenamento em arquivo, uma identidade de demonstração e 14 processos sintéticos, foram executadas dez rodadas de 14 leituras simultâneas por rota, após aquecimento. O teste conferiu o token e o identificador de cada resposta. Cada execução produziu 280 respostas válidas. A tabela registra a primeira execução, com a suíte de testes rodando na mesma máquina.

| Rota | Respostas | Mediana | p95 | Máximo | Corpos JSON somados |
| --- | ---: | ---: | ---: | ---: | ---: |
| Revisão pública | 140 | 15,5 ms | 35,4 ms | 41,4 ms | 5.040 bytes |
| Detalhes sem auditoria | 140 | 25,3 ms | 81,7 ms | 124,6 ms | 514.540 bytes |

A segunda execução com o [roteiro de medição](../scripts/measure-local-reads.mjs) retornou os mesmos volumes, com p95 de 26,0 ms para a revisão e 24,9 ms para detalhes. Na terceira execução, após terminar a suíte de testes, os valores foram de 10,8 ms e 16,6 ms, respectivamente. As três execuções somaram 840 respostas corretas. Para repetir em desenvolvimento, usar `node --import tsx scripts/measure-local-reads.mjs` na raiz do Portal. O roteiro inicia e encerra um servidor de demonstração temporário em 127.0.0.1.

O p95 indica o tempo dentro do qual 95% dessas respostas chegaram. A variação entre as execuções ilustra a influência da carga da máquina. Esses resultados verificam as rotas e o custo relativo dos corpos de resposta no ambiente de demonstração. A amostra não incluiu gravações simultâneas, acesso à internet, Supabase, Vercel ou provedores externos.

## Ativação da Semana de Defesas

Na versão local, a administração Master abre **Configurações → Formulários → Cadastro inicial do TCC e participantes → Semana de Defesas de TCC**. Cadastra o período letivo a partir de 2027, marca o intervalo autorizado pelo departamento, seleciona as salas e, se já definido, informa o limite de antecedência fora da semana. Conferir a prévia e usar a publicação normal das configurações quando houver calendário oficial. A semana preferencial é a última de aulas, escolhida pelo departamento. As datas das capturas são fictícias.

| Condição | Resultado previsto no Portal |
| --- | --- |
| Sem configuração aplicável | Fluxo existente. A virada do ano sozinha não ativa regras. |
| Semana configurada e sala ativa pré-autorizada | Verificar conflitos de horário, sala e participantes. Com vaga, registrar a confirmação e emitir o comprovante para autores e orientador sem abrir pedido à secretaria. |
| Sala sem pré-autorização | Mantém a confirmação pelo responsável atual. Para outro local, o orientador é o responsável. |
| Fora da semana e dentro do período configurado | Exigir justificativa no cadastro e reagendamento, guardar no processo e aplicar o limite de antecedência em dias corridos somente se configurado. |
| Recusa em reserva do novo fluxo | O orientador escolhe uma alternativa que dispense novo pedido à secretaria. Preservar protocolo, histórico e justificativa anterior. |

A configuração recusa períodos sobrepostos, datas inválidas e semanas acima de sete dias. Usar horário de Brasília. As regras existentes de dias úteis e horário seguem aplicáveis. A pré-autorização cobre a agenda que o Portal conhece. Antes de ativar, garantir que as salas estejam reservadas para TCC na agenda institucional. O Portal ainda não bloqueia uma reserva simultânea em outro sistema.

## Implantação futura em 2027

- **Fonte de datas e salas.** Definir com o sistema de reservas o identificador estável de sala, intervalo, fuso, versão, política do responsável, estado e chave de operação. Importar o calendário aprovado e identificar divergências com o manual. Para confirmar, exigir reserva atômica pela autoridade da agenda, com consulta pelo identificador em caso de resposta perdida. Em indisponibilidade, manter pendente até conciliar. Definir se há necessidade de perfil próprio do departamento e quais salas exigem autorização individual.
- **Dois servidores institucionais.** Manter a interface e as rotas na Vercel, a fila durável e o registro oficial no Supabase e os arquivos no Drive. O primeiro servidor assume a tarefa e o segundo pode retomá-la quando expirar a concessão. Usar credenciais distintas, conexões de saída, privilégios mínimos, limites por sistema e prioridade para defesas. Notebook com instalador opcional e participação desativada por padrão. Confirmar a instituição anfitriã antes de provisionar. O Portal continua identificado como UFES.
- **Primeiro piloto.** Renderizar PDFs em paralelo de validação, sem enviar mensagens nem assinar. Transportar referências e hashes dos arquivos. Comparar conteúdo e tempo com a versão em nuvem. Só transferir a responsabilidade de uma tarefa após comprovar ganho e integridade.
- **Continuidade.** Aquisição atômica, renovação periódica e identificador crescente de posse impedem que uma máquina atrasada confirme o trabalho da outra. Chave única por sistema, processo, revisão, documento e ação. Guardar confirmação do provedor e conciliar resultados incertos antes de repetir Gmail, Asten ou reserva. Se ambas as máquinas pararem, a nuvem reassume pela mesma fila. A queda da nuvem exige plano próprio.
- **Aceite e reversão.** Desligar cada máquina no meio de uma tarefa, simular perda de rede e retorno tardio, verificar ausência de duplicações e medir a retomada. Testar também os dois servidores desligados. Reverter por tipo de tarefa ao processamento na nuvem, preservando a fila e os registros. O instalador, a fila distribuída e a integração com a agenda externa continuam como trabalho futuro.

## Evidência local

Revisões locais de desempenho `4852ccf` e de reservas `9720f33`. A execução completa registrou 2.304 testes aprovados e nenhuma falha. Durante a execução, um teste de sincronização foi movido de arquivo. Os dois arquivos finais foram rodados juntos e passaram nos nove casos, incluindo a simulação de 60 minutos. Também passaram as 40 verificações do fluxo seguro, a checagem de tipos, a compilação, contratos de provedores, acessibilidade estática, finalização, testes HTTP e serverless e a verificação de segredos.

Testes automatizados com servidor HTTP e dados de demonstração verificaram a exigência da justificativa, a pré-autorização, um único comprovante destinado a dois autores e orientador, a proteção contra repetição desatualizada e a retomada pelo orientador após recusa. O navegador foi usado para conferir configuração, agendamento na semana e fora dela. Nenhum e-mail real foi enviado. Nenhum servidor institucional foi instalado, nem houve alteração de plano, publicação ou migração de produção.
