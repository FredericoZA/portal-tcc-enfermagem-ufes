import React from 'react';
import {
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  FileSignature,
  GraduationCap,
  SearchCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { ColorfulHeaderIcon } from '../components/ColorfulHeaderIcon';
import { PortalSectionDivider } from '../components/PortalSectionDivider';
import { SignatureFlowSummary } from '../components/SignatureFlowSummary';

const phases = [
  {
    n: 1,
    title: 'Cadastrar o trabalho',
    actor: 'Aluno',
    icon: GraduationCap,
    where: 'Meus TCCs → Cadastrar TCC',
    summary: 'Entre com seu e-mail autorizado e preencha as sete etapas do formulário.',
    details: [
      'Informe os autores, os docentes, a banca e os dados do trabalho. O e-mail do primeiro autor é o do acesso utilizado.',
      'Na última etapa, escolha um local, uma data e um horário. Confira a tabela com os dados antes de usar Cadastrar e solicitar reserva.',
      'Para continuar depois, use Salvar e sair. Os dados também são salvos ao avançar ou voltar uma etapa.',
    ],
    gate: 'Formulário conferido, sem erros de preenchimento ou conflito de horário no local escolhido.',
    result: 'Protocolo criado e pedido de reserva encaminhado ao responsável.',
  },
  {
    n: 2,
    title: 'Homologar a reserva',
    actor: 'Departamento ou orientador',
    icon: CalendarCheck,
    where: 'E-mail do responsável → Aceitar reserva ou Recusar reserva',
    summary: 'O responsável decide sobre o local, a data e o horário solicitados.',
    details: [
      'Antes do pedido, alunos e orientador podem conferir mapa de salas, aulas, eventos, reservas e horários do prédio. Para auditório ou sala de reuniões, consulte o Departamento; para outro local, consulte o orientador.',
      'O departamento homologa auditório e sala de reuniões. Outro local é confirmado pelo orientador, que viabiliza a reserva junto ao espaço escolhido.',
      'O pedido bloqueia apenas o local selecionado durante o intervalo da defesa, de 1h30. A recusa libera esse intervalo; o Portal não controla reservas externas.',
      'Enquanto aguarda resposta, o agendamento aparece em vermelho no Calendário, com (aguardando confirmação) após o horário. O aceite retira o aviso; a recusa retira o agendamento e mantém o código do TCC.',
      'O resultado responde ao pedido enviado ao responsável, com o comprovante em PDF. Responsável, autores e orientador são destinatários diretos; o aviso inicial aos autores permanece separado. Para corrigir o agendamento, um dos autores usa Alterar reserva em Dados do processo ou Refazer reserva após uma recusa. O novo pedido exige outro aceite.',
    ],
    gate: 'Aceite do responsável registrado para a data, o horário e o local atuais.',
    result: 'Reserva confirmada e comprovante disponível em Documentos administrativos.',
  },
  {
    n: 3,
    title: 'Comunicar a banca',
    actor: 'Portal',
    icon: Users,
    where: 'Calendário e Documentos administrativos → Carta-Convite da Banca',
    summary: 'Com o local confirmado, o Portal prepara a carta-convite e comunica a defesa.',
    details: [
      'Os dois examinadores recebem o convite juntos como destinatários. Os autores, o orientador e o coorientador, quando houver, recebem cópia.',
      'O link do TCC abre os documentos administrativos. A carta-convite é consultada no Portal; nenhum PDF é anexado ao e-mail de convite.',
      'Confira a defesa no Calendário. Dados públicos podem ser consultados sem login; ações e informações restritas dependem do acesso do participante.',
    ],
    gate: 'Local confirmado e convite emitido para a composição atual da banca.',
    result: 'Banca comunicada e informações da defesa disponíveis para consulta.',
  },
  {
    n: 4,
    title: 'Registrar conceito e ata',
    actor: 'Orientador',
    icon: SearchCheck,
    where: 'Meus TCCs → TCC → Conceito e Ata',
    summary: 'No dia da defesa, o orientador deve registrar o conceito, o parecer e a ata em Conceito e Ata. A ata usa a data e o horário do agendamento.',
    details: [
      'Quando o registro da ata estiver liberado para o orientador, use Verificar dados do processo somente se houver dados preenchidos incorretamente no cadastro. Se os dados estiverem corretos, prossiga sem abrir a conferência.',
      'O orientador vinculado ao trabalho pode corrigir os dados nas abas Trabalho, Autores, Orientação, Examinadores e Data e local. Apenas o e-mail do orientador não pode ser alterado. É possível informar uma defesa com data passada ou futura; o calendário continua verificando conflitos.',
      'Confira nomes completos, grafia do título e nome ou endereço do local: essas informações serão usadas na ata e nos demais termos. Depois de revisar, confirme a conferência e clique em Salvar dados e voltar à ata; confira novamente a prévia antes do registro.',
      'Registre o conceito deliberado pela banca: Aprovado, Aprovado com ressalva ou Reprovado. Registre as ressalvas no parecer, quando houver. O docente faz a avaliação e lança notas e frequência no Portal do Professor, em professor.ufes.br.',
      'Clique em Visualizar ata, confira a prévia e confirme a conferência. Use Registrar conceito e ata e ir para documentos.',
      'Em Documentos administrativos, acompanhe a assinatura da ata pelo orientador, pelos dois examinadores, por cada autor e pelo coorientador que participou da sessão. Veja o estado do ASTEN ou use Gov.br quando disponível.',
    ],
    gate: 'Ata com todas as assinaturas exigidas e arquivada; escolher um método ou enviar um PDF ainda não conclui a assinatura.',
    result: 'Entrega final liberada aos autores, com aviso também ao orientador.',
  },
  {
    n: 5,
    title: 'Confirmar a entrega final',
    actor: 'Qualquer um dos autores',
    icon: BookOpenCheck,
    where: 'TCC → Repositório acadêmico',
    summary: 'Preencha os metadados e envie os arquivos finais após o arquivamento da ata assinada.',
    details: [
      'Informe o resumo e exatamente cinco palavras-chave. Anexe o PDF final do TCC, obrigatório para os trabalhos novos. O resumo expandido é opcional.',
      'Escolha separadamente se autoriza publicar o trabalho completo, o resumo expandido, ambos ou nenhum. Entregar o TCC não significa autorizar sua publicação.',
      'Para o TCC, escolha “Não autorizar”, “Autorizar” ou “Autorizar com embargo”. Se houver embargo, informe o primeiro dia de acesso público. Para o resumo expandido, escolha “Autorizar” ou “Não autorizar”, sem embargo. O termo mostra apenas os itens autorizados. Se não autorizar nenhum, o Portal dispensa o termo.',
      'Use Confirmar entrega e ir para documentos. Para corrigir enquanto a etapa permitir, use Editar entrega e informe o motivo. Confirme novamente as escolhas de publicação; uma nova autorização exige novo termo e novas assinaturas.',
      'Após a conclusão, os autores vinculados e o Master podem clicar no botão vermelho Alterar publicação dos arquivos, no canto superior direito do Repositório acadêmico. O mesmo formulário libera as escolhas de publicação e a substituição dos PDFs. Nos legados, somente o Master pode fazer essa alteração. A restrição retira o termo anterior da versão vigente. Uma nova liberação exige novo termo assinado por todos os autores e pelo orientador. O PDF do termo anterior é excluído do Drive após a confirmação da alteração.',
    ],
    gate: 'Arquivo obrigatório, resumo, palavras-chave e escolhas de publicação registrados.',
    result: 'Entrega confirmada e continuidade em Documentos administrativos.',
  },
  {
    n: 6,
    title: 'Assinar o termo de autorização',
    actor: 'Todos os autores e orientador',
    icon: FileSignature,
    where: 'E-mail da ASTEN ou Documentos administrativos → Gov.br',
    summary: 'O termo existe somente quando pelo menos um arquivo foi escolhido para publicação.',
    details: [
      'Sem publicação autorizada, esta assinatura não se aplica. O Portal prossegue sem gerar um termo vazio.',
      'Após a entrega com publicação autorizada, o Portal gera o termo e solicita automaticamente as assinaturas pela ASTEN. Todos os autores e o orientador recebem links pessoais por e-mail. Acompanhe o andamento em Documentos administrativos. Se preferirem assinar pelo Gov.br, abram essa opção no cartão do termo.',
      'Pelo Gov.br, o orientador reúne todas as assinaturas no mesmo PDF, assina por último e devolve o arquivo completo. O Master registra a conferência antes do arquivamento.',
    ],
    gate: 'Termo assinado e arquivado, quando houver publicação autorizada.',
    result: 'Quando houver publicação autorizada, o arquivamento do termo libera a etapa da declaração da banca.',
  },
  {
    n: 7,
    title: 'Assinar a declaração',
    actor: 'Presidente da Comissão',
    icon: UserCheck,
    where: 'Detalhes do TCC → Documentos administrativos',
    summary: 'A presidência da comissão assina a declaração de participação na banca.',
    details: [
      'A declaração depende da entrega final, da ata arquivada e do termo assinado e arquivado, quando aplicável.',
      'A presidência da comissão assina a declaração; o orientador preside a sessão e assina a ata com os dois examinadores, os autores e o coorientador presente na sessão. São responsabilidades diferentes.',
      'Pelo Asten, acompanhe o estado e siga o link pessoal recebido por e-mail. Pelo Gov.br, baixe, assine e devolva o PDF para conferência.',
    ],
    gate: 'Declaração assinada e arquivada, sem pendências obrigatórias.',
    result: 'Documentação final pronta para o encerramento do processo.',
  },
  {
    n: 8,
    title: 'Concluir e consultar',
    actor: 'Portal e participantes',
    icon: CheckCircle2,
    where: 'TCC → Documentos administrativos e Repositório acadêmico',
    summary: 'O Portal conclui o processo após o arquivamento dos documentos obrigatórios.',
    details: [
      'Autores, orientador, banca e presidência recebem o aviso final. Os documentos disponíveis podem ser consultados por Ver e Baixar PDF.',
      'O embargo não adia a declaração nem o encerramento. O e-mail final e a ficha pública mostram o prazo. Na data indicada, o Portal libera automaticamente o PDF do TCC para leitura por link.',
      'A consulta pública não exige login. Cada arquivo acadêmico depende de sua própria autorização de publicação.',
      'Após a assinatura da declaração ou a conclusão, a entrega não pode mais ser editada. O histórico permanece vinculado ao protocolo.',
    ],
    gate: 'Nenhuma entrega, assinatura ou conferência obrigatória pendente.',
    result: 'Etapa Concluído, com os arquivos liberados conforme as permissões de cada pessoa.',
  },
] as const;

export const FluxoTccPage: React.FC = () => (
  <div id="fluxo-tcc-page" className="mx-auto max-w-none space-y-0">
    <section className="portal-public-header">
      <div className="portal-public-title-row gap-2">
        <ColorfulHeaderIcon type="flow" />
        <h1 className="text-sm font-black normal-case tracking-tight text-white sm:text-base">Fluxo do TCC</h1>
      </div>
    </section>
    <PortalSectionDivider />

    <section className="portal-layer-panel p-3 sm:p-5">
      <h2 className="mb-2 text-sm font-bold text-slate-950">Passos do processo</h2>
      <p className="mb-5 text-xs leading-5 text-slate-700">Os passos abaixo mostram quem faz cada ação. Na ficha do TCC, o indicador acompanha as etapas Cadastro, Confirmação dos dados e local, Convite e Banca, Defesa, Conceito e Ata, Assinaturas, Documentos e Concluído. Ele avança conforme os registros e arquivamentos; apenas selecionar um método de assinatura não conclui a etapa.</p>
      <div className="portal-flow-snake" aria-label="Passos para concluir o TCC">
        {phases.map(({ n, title, actor, icon: Icon, where, summary, details, gate, result }) => (
          <article key={n} className="portal-flow-step portal-layer-card flex h-full flex-col rounded-2xl border border-slate-300 p-4 shadow-sm">
            <div className="portal-flow-number flex h-11 w-11 items-center justify-center rounded-full border-4 border-[var(--portal-surface-panel)] bg-[var(--portal-brand-header)] text-sm font-black text-white shadow-md" aria-label={`Passo ${n}`}>
              {n}
            </div>

            <div className="flex min-h-[48px] items-start gap-3 pl-7">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--portal-brand-action)] text-white shadow-sm" aria-hidden="true">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-black text-slate-950 sm:text-base">{title}</h2>
                  <span className="rounded-full border border-slate-300 bg-[#eef1f3] px-2 py-1 text-[8.5px] font-black normal-case tracking-wide text-slate-700">{actor}</span>
                </div>
                <span className="mt-1 inline-block text-[8.5px] font-black normal-case tracking-[0.16em] text-[var(--portal-brand-action)]">Passo {n}</span>
              </div>
            </div>

            <p className="mt-3 text-xs leading-5 text-slate-700">{summary}</p>
            <p className="mt-2 rounded-lg bg-[var(--portal-surface-panel)] px-2.5 py-2 text-[11px] leading-4.5 text-slate-800"><strong>Onde agir:</strong> {where}</p>

            <div className="mt-3 flex-1 space-y-1.5">
              {details.map((detail) => (
                <div key={detail} className="flex gap-2 text-[11px] leading-4.5 text-slate-700">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--portal-brand-action)]" aria-hidden="true" />
                  <span>{detail}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] px-3 py-2 text-[10.5px] leading-4 text-slate-700">
              <strong className="text-slate-900">Para avançar:</strong> {gate}
            </div>

            <div className="mt-2 flex min-h-[58px] items-start gap-2 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-inner)] px-3 py-2 text-[10.5px] font-semibold leading-4 text-slate-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--portal-brand-action)]" />
              <span><strong className="text-slate-900">Resultado:</strong> {result}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
    <div className="space-y-3 px-3 pb-3 sm:px-5 sm:pb-5">
      <SignatureFlowSummary />
    </div>
  </div>
);
