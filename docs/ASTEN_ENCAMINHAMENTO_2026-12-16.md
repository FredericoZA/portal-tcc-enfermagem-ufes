# Interrupção entre a criação e o envio na Asten

## Diagnóstico do TCC 00010

Em 16/12/2026, às 08h04 de Brasília, o Portal registrou a criação do envelope 95871. A operação seguinte precisava persistir a intenção de envio antes de chamar a Asten. O PostgreSQL cancelou comandos por tempo excedido (SQLSTATE 57014). No intervalo de 08h04 a 08h05 houve três cancelamentos em portal_commit_signature_jobs e dois em portal_read_runtime_projection_v1. O Portal registrou a falha em PERSIST_SEND. A Asten conservou o rascunho. O encaminhamento posterior do mesmo envelope foi confirmado.

Mesmo recebendo apenas a alteração de uma assinatura, a função de gravação reconstruía o estado global e calculava o hash do conjunto inteiro. Os registros mostram cancelamentos durante a substituição de signatureJobs e o cálculo do hash. O estado medido na investigação tinha cerca de 6,5 MB em texto. Os registros não permitem atribuir todos os comandos ao mesmo pedido nem concluir que faltou CPU ou que a franquia foi esgotada.

## Comportamento para novas solicitações

- O Portal preserva o PDF e a identidade do envelope antes do envio. Uma criação interrompida volta à mesma reserva. Uma reserva que pode ter iniciado a criação externa não concede outra criação.
- Para processos atuais, portal_start_asten_forward confere a revisão e grava somente a tentativa na linha da reserva. A operação verifica a solicitação, o arquivo, o hash e a identidade do envelope. Apenas service_role executa a função. O histórico sem projeção de assinatura mantém a gravação anterior.
- Se faltar a resposta do banco, a mesma execução pode repetir uma vez a reserva com o mesmo identificador. Nenhuma repetição de rede envolve a chamada de envio à Asten. Uma tentativa diferente não assume a reserva por decurso de tempo.
- Se a reserva falhou antes do envio, a retomada elegível verifica o mesmo rascunho, pasta, PDF, destinatários e autenticação. Se a Asten já aceitou o envelope, a confirmação corrige o registro. A consulta de um rascunho nunca conta como envio.
- Se houve interrupção após reservar e antes de obter confirmação, a consulta à Asten tem prioridade. Caso o envelope permaneça em construção com reserva já ocupada, é necessária conferência humana. Não apagar a reserva, criar outro envelope ou marcar assinatura manualmente para contornar essa situação.
- Permanecem gravações globais na preparação, no registro do envelope e na conclusão. Monitorar separadamente os erros 57014 e os tempos dessas operações.

## Ordem de implantação e conferência

1. Aplicar a migração 20261216193000_asten_forward_receipt.sql antes da versão da aplicação que usa a função. Conferir as colunas forward_attempt_id e forward_started_at e a permissão de execução para service_role. A migração não dispara envios.
2. Evitar execução simultânea de duas versões do remetente durante a troca. Conferir as solicitações em trânsito antes de direcionar o tráfego à nova versão.
3. Na primeira solicitação autorizada, acompanhar a sequência de criação, reserva, aceite da Asten e retorno. Conferir o mesmo ID na Asten e no Portal. Não usar documentos reais para gerar tráfego de teste.
4. Em caso de reversão, interromper os novos disparos e conferir as reservas iniciadas sem aceite antes de voltar ao remetente anterior. Preservar as evidências existentes.

A consulta abaixo identifica reservas iniciadas ou com divergência de ID sem expor endereços, arquivos ou tokens.

```sql
select c.state, c.forward_started_at, j.document_type, j.status,
       c.provider_envelope_id, j.provider_envelope_id as recorded_id
from public.portal_asten_dispatch_claims c
left join public.portal_signature_jobs j
  on j.external_id = c.job_external_id and j.idempotency_key = c.idempotency_key
where c.state <> 'DISPATCHED'
   or c.provider_envelope_id is distinct from j.provider_envelope_id
order by c.updated_at;
```
