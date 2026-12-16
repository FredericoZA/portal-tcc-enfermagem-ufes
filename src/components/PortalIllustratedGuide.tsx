import React, {useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, ExternalLink} from 'lucide-react';

export type GuideRole = 'aluno' | 'orientador' | 'examinador' | 'visitante';
export type GuideActivity = {
  id: string;
  title: string;
  roles: GuideRole[];
  imageId: string;
  imageCaption: string;
  illustrationsByRole?: Partial<Record<GuideRole, {imageId: string; imageCaption: string}>>;
  relatedImages?: {id: string; caption: string}[];
  steps: string[];
  done: string;
  help: string[];
};

// Labels intentionally follow the controls displayed in the current portal.
// Screenshots are captured from the same components with fictitious examples.
export const guideActivities: GuideActivity[] = [
  {
    id: 'acesso', title: 'Entrar com o e-mail do processo', roles: ['aluno', 'orientador', 'examinador'], imageId: 'acesso',
    imageCaption: 'Janela de acesso por e-mail. Use apenas o código recebido no seu endereço.',
    relatedImages: [{id: 'codigo-acesso', caption: 'Preencha o código de seis dígitos e clique em Entrar.'}],
    steps: [
      'No menu lateral, selecione Entrar no Portal.',
      'Informe o e-mail que a secretaria autorizou para o cadastro ou o que foi vinculado ao seu TCC.',
      'Clique em Enviar código. Digite os seis números recebidos no e-mail e clique em Entrar. O código é pessoal.',
      'Após entrar, abra Meus TCCs para localizar o trabalho ou continue na ficha aberta pelo link que recebeu.',
      'Sem login, consulte as informações públicas. As ações disponíveis após o acesso dependem do seu papel no processo.',
    ],
    done: 'Sua conta aparece no Portal e o processo exibe as ações correspondentes ao seu papel.',
    help: [
      'Código não recebido: confira o endereço digitado e a pasta de spam. Aguarde o prazo exibido antes de solicitar outro código.',
      'Se a janela fechou ou a página recarregou, informe o mesmo e-mail e clique em Já tenho um código. Se o código venceu, solicite outro e use o mais recente.',
      'Acesso ou TCC indisponível: confira se o e-mail está autorizado e se é o mesmo do cadastro do processo. Alunos sem cadastro inicial podem consultar a secretaria.',
    ],
  },
  {
    id: 'cadastro', title: 'Cadastrar o TCC e os participantes', roles: ['aluno'], imageId: 'cadastro',
    imageCaption: 'Cadastro inicial: sete etapas, com o e-mail do primeiro autor vinculado à conta.',
    relatedImages: [{id: 'reserva', caption: 'Última etapa: leia as orientações da reserva e confira todos os dados antes de enviar.'}],
    steps: [
      'Em Meus TCCs, clique em Cadastrar TCC. Se o trabalho já existe, abra seu código em vez de criar outro processo.',
      'Preencha o autor e, se houver, o segundo autor. A ordem dos autores será mantida nos documentos. O e-mail do primeiro autor é o da conta e fica bloqueado.',
      'Informe orientador, examinadores e coorientador, quando houver, com nome, e-mail, tratamento, titulação e instituição nos campos solicitados. O orientador é sempre da Universidade Federal do Espírito Santo. Confira as sugestões antes de aceitá-las.',
      'No título e nas instituições dos examinadores e do coorientador, digite o texto normalmente: o Portal reconhece siglas automaticamente e ajusta a capitalização. Nomes de pessoas seguem a capitalização do Portal.',
      'Use Continuar para salvar e avançar. Salvar e sair guarda o rascunho para retomar depois. A reserva é preenchida na última etapa; confira todas as tabelas antes de Cadastrar e solicitar reserva.',
    ],
    done: 'Um protocolo foi criado e o pedido de reserva foi registrado. O agendamento ainda aguarda a decisão do responsável.',
    help: [
      'Campo incorreto na conferência: use Voltar para corrigir a etapa correspondente.',
      'Dados repetidos entre pessoas: confira quem ocupa cada função, os nomes e os e-mails antes de enviar.',
      'Rascunho alterado em outra aba: mantenha uma única aba de preenchimento e siga a orientação exibida antes de salvar.',
    ],
  },
  {
    id: 'ficha', title: 'Abrir e conferir a ficha', roles: ['aluno', 'orientador', 'examinador'], imageId: 'ficha',
    imageCaption: 'Dados do processo na visão do aluno, com a ação de reserva quando a etapa permite.',
    illustrationsByRole: {
      orientador: {imageId: 'ficha-orientador', imageCaption: 'Visão do orientador na etapa em que pode corrigir título e participantes.'},
      examinador: {imageId: 'ficha-examinador', imageCaption: 'Visão do examinador, com os dados disponíveis para consulta.'},
    },
    steps: [
      'Em Meus TCCs, clique no código do trabalho. A mesma ficha também abre pelos códigos do Calendário, do Repositório e pelos links dos e-mails.',
      'Em Dados do processo, confira título, participantes, data, horário e local. Protocolo e data de registro são definidos pelo sistema e não podem ser alterados.',
      'As outras abas são Conceito e Ata, Repositório acadêmico e Documentos administrativos. A faixa superior indica a etapa atual; abrir uma aba não conclui essa etapa.',
      'Aluno e orientador podem corrigir título e participantes enquanto a edição estiver aberta, antes da emissão do convite. O examinador consulta a ficha.',
    ],
    done: 'A ficha corresponde ao trabalho e os dados conferidos estão corretos.',
    help: [
      'Sem controles de edição: confira seu acesso, seu papel e a etapa do trabalho. Campos de consulta não ficam editáveis apenas por clicar neles.',
      'Se houver dados incorretos antes do registro da ata, peça ao orientador que use Verificar dados do processo em Conceito e Ata. Após o encerramento dessa possibilidade, procure a comissão com o protocolo. Não crie outro processo para contornar o bloqueio.',
    ],
  },
  {
    id: 'agenda', title: 'Escolher ou alterar a reserva', roles: ['aluno'], imageId: 'confirmacao',
    imageCaption: 'Alteração de reserva em Dados do processo, disponível aos autores enquanto a etapa permitir.',
    steps: [
      'Na última etapa do cadastro, escolha um único local e informe data e horário. Para auditório e sala de reuniões, a homologação cabe ao departamento. Para outro local, informe o nome exato: ele aparecerá nos documentos e o orientador receberá o pedido.',
      'Confira a disponibilidade do espaço com o responsável antes de enviar. O Portal controla os pedidos feitos no próprio sistema.',
      'O Portal bloqueia 1h30 para a sessão e a organização do espaço. O aceite confirma a reserva. A recusa libera o intervalo.',
      'Para mudar um processo existente, abra Dados do processo e clique em Alterar reserva ou, após uma recusa, Refazer reserva. Preencha os novos dados e clique em Enviar nova solicitação.',
      'O novo pedido invalida a confirmação anterior. Aguarde outro aceite do departamento ou do orientador. A alteração deixa de estar disponível após o registro do conceito ou da entrega final.',
    ],
    done: 'O pedido está registrado com a data, o horário e o local pretendidos; a confirmação só vale depois do aceite.',
    help: [
      'Horário ocupado: escolha outro intervalo ou outro espaço e envie o pedido corrigido.',
      'Reserva recusada: use Refazer reserva no mesmo TCC. Não é necessário refazer o cadastro dos participantes.',
      'Local externo: o orientador também precisa garantir a reserva junto ao espaço escolhido; o bloqueio do Portal não faz essa reserva externa.',
    ],
  },
  {
    id: 'confirmacao', title: 'Acompanhar a confirmação da reserva', roles: ['aluno'], imageId: 'documentos',
    imageCaption: 'O comprovante fica na primeira caixa de Documentos administrativos, junto dos outros documentos.',
    steps: [
      'O responsável pelo local recebe os botões de aceitar ou recusar. Os autores e o orientador recebem uma comunicação informativa separada, como destinatários diretos e sem os botões reservados ao responsável. Se o responsável for o próprio orientador, ele recebe as duas mensagens.',
      'Enquanto aguarda resposta, o pedido aparece no Calendário com o texto em vermelho e (aguardando confirmação) logo após o horário. O aceite retira o aviso; a recusa retira somente o agendamento da agenda e mantém o código do TCC. Em Documentos administrativos, consulte o comprovante.',
      'O resultado responde à conversa do responsável, com o comprovante em PDF e com responsável, autores e orientador como destinatários diretos. Depois do aceite, confira data, horário, local e carta-convite em Documentos administrativos.',
      'Os dois examinadores recebem o convite juntos como destinatários, com cópia para os autores, o orientador e o coorientador, quando houver. A carta-convite é consultada no Portal.',
    ],
    done: 'A reserva está confirmada, o comprovante está disponível e os dados da defesa foram conferidos.',
    help: [
      'Ainda aguardando resposta: o envio do cadastro não equivale ao aceite da reserva.',
      'Ao aceitar ou recusar pelo e-mail, o responsável acompanha o registro automático e o download do comprovante. Se houver erro, confira o resultado antes de repetir; após alterar a reserva, use o e-mail mais recente.',
      'Pedido recusado: volte a Dados do processo e use Refazer reserva.',
    ],
  },
  {
    id: 'reserva-orientador', title: 'Conferir a reserva e o convite', roles: ['orientador'], imageId: 'documentos',
    imageCaption: 'Confira o comprovante e a carta-convite em Documentos administrativos.',
    steps: [
      'Abra Dados do processo e confira data, horário e local com os autores.',
      'Para auditório ou sala de reuniões, acompanhe a homologação do departamento. Se o pedido for para outro local, confira a disponibilidade com o espaço escolhido e use o botão de aceite ou recusa no e-mail de solicitação.',
      'Confira o comprovante e a carta-convite em Documentos administrativos. Se a proposta precisar mudar, combine os novos dados com os autores para que solicitem outra reserva.',
    ],
    done: 'A reserva atual foi confirmada e as informações da defesa no convite estão corretas.',
    help: ['Antes de registrar a ata, corrija eventuais divergências em Conceito e Ata → Verificar dados do processo. Se a etapa de correção já tiver sido encerrada, procure a comissão com o protocolo do trabalho.'],
  },
  {
    id: 'avaliacao', title: 'Registrar o conceito e conferir a ata', roles: ['orientador'], imageId: 'avaliacao',
    imageCaption: 'Conceito e Ata: preenchimento e conferência pelo orientador. Acompanhe a assinatura em Documentos administrativos.',
    relatedImages: [{id: 'ata-previa', caption: 'Conferência da prévia: confirme os dados antes de registrar o conceito e continuar nos documentos.'}],
    steps: [
      'No dia da defesa, entre com o e-mail do orientador, abra o TCC e acesse a aba Conceito e Ata para registrar o conceito, o parecer e a ata. A ata usa a data e o horário agendados.',
      'Quando a etapa de registro da ata estiver liberada, se houver dados preenchidos incorretamente no cadastro, clique em Verificar dados do processo antes de registrar a ata. Se o cadastro estiver correto, siga sem abrir essa conferência.',
      'Nas abas Trabalho, Autores, Orientação, Examinadores e Data e local, corrija as informações necessárias. É possível informar uma data passada ou futura, mantendo a verificação de conflitos no calendário.',
      'O acesso à correção é exclusivo do orientador vinculado ao trabalho. Apenas o e-mail do orientador não pode ser alterado. Escreva nomes completos e o nome ou endereço do local corretamente, sem abreviações: a grafia informada será usada na documentação.',
      'Confirme a conferência e clique em Salvar dados e voltar à ata. Depois, confira a prévia da ata com as informações corrigidas antes de registrar.',
      'Selecione Aprovado, Aprovado com ressalva ou Reprovado e preencha o Parecer da banca. Use Gerar rascunho de parecer para preencher um parágrafo completo com o conceito escolhido. Revise o texto e, se quiser, acrescente as considerações da banca ao final.',
      'Registre o conceito e o parecer deliberados pela banca. Se houve ressalvas, descreva-as no parecer. Faça a avaliação e lance notas e frequência no Portal do Professor, em professor.ufes.br.',
      'Clique em Visualizar ata. Confira a prévia e, se estiver correta, clique em Salvar e continuar.',
      'O Portal abre Documentos administrativos. Confira o estado da ata e as opções de assinatura disponíveis.',
    ],
    done: 'O conceito e o parecer foram registrados. Acompanhe a assinatura da ata em Documentos administrativos.',
    help: [
      'Registro indisponível: confira a data e o horário da defesa, a confirmação do local e se está na conta do orientador. O registro do convite à banca pode ser concluído separadamente.',
      'Na prévia, use Corrigir dados do processo para abrir o cadastro do trabalho e dos participantes. Use Corrigir conceito e/ou ata para voltar ao formulário e ajustar o conceito ou o parecer.',
      'Use Reabrir conceito e ata para corrigir o registro. O Portal encerra o pedido de assinatura pendente da versão anterior e recupera o parecer. A primeira entrega final bloqueia a reabertura.',
    ],
  },
  {
    id: 'assinatura-examinador', title: 'Assinar a ata como examinador', roles: ['examinador'], imageId: 'documentos-examinador',
    imageCaption: 'Documentos administrativos na visão do examinador, após o registro da ata pelo orientador.',
    steps: [
      'Use seu próprio e-mail cadastrado como examinador para entrar no Portal e abra o TCC em Meus TCCs ou pelo link do convite.',
      'Depois que o orientador registrar o conceito e o parecer, abra Documentos administrativos e confira a ata. O examinador não registra o conceito nem altera o parecer.',
      'Se a assinatura for pelo Asten, abra o link pessoal recebido por e-mail e assine. A ata só será arquivada depois de todas as assinaturas exigidas.',
      'Se usarem Gov.br, baixe o PDF preparado, assine o mesmo arquivo e encaminhe a versão assinada ao orientador para reunir todas as assinaturas exigidas e devolver o PDF completo no Portal.',
    ],
    done: 'Sua assinatura foi registrada no documento; a etapa só termina depois de todas as assinaturas exigidas e do arquivamento da ata.',
    help: [
      'Se o link do Asten ainda não chegou, confira o endereço registrado na banca e o estado da ata com o orientador.',
      'Gov.br: não devolva uma versão com uma única assinatura como arquivo final. O orientador reúne todas as assinaturas.',
    ],
  },
  {
    id: 'documentos', title: 'Conferir, assinar e baixar documentos', roles: ['aluno', 'orientador', 'examinador'], imageId: 'documentos-concluidos',
    imageCaption: 'Documentos administrativos em um processo concluído. Nos legados, o instrumento de avaliação aparece antes da ata.',
    illustrationsByRole: {
      orientador: {imageId: 'documentos', imageCaption: 'Documentos administrativos na visão do orientador, com a ata ainda em assinatura.'},
      examinador: {imageId: 'documentos-examinador', imageCaption: 'Documentos administrativos na visão do examinador, com as ações permitidas para a ata.'},
    },
    steps: [
      'Abra Documentos administrativos. Cada caixa informa a disponibilidade, os responsáveis e as ações do documento. Comprovante e carta-convite não exigem assinatura.',
      'O orientador, os dois examinadores, cada autor e o coorientador que participou da sessão assinam a ata. Todos os autores e o orientador assinam o termo, se houver publicação autorizada. A declaração é assinada pela presidência da comissão.',
      'Por padrão, a ASTEN envia o pedido por e-mail quando o documento fica disponível para assinatura. Confira o estado em Documentos administrativos e assine pelo seu link pessoal, recebido por e-mail.',
      'Se preferirem assinar pelo Gov.br, abram essa opção no cartão do documento. Cada participante assina o mesmo PDF. Na ata, o orientador reúne as assinaturas de todos os signatários indicados; no termo, reúne as dos autores e a sua. O orientador devolve um PDF completo para cada documento.',
      'Convite, comprovante de agendamento, ata, termo quando houver e declaração são públicos depois de expedidos, independentemente da autorização dos PDFs acadêmicos. Use Ver e Baixar PDF quando disponíveis. A ata assinada e arquivada libera a entrega final. A conclusão do processo depende também da entrega e dos demais documentos obrigatórios.',
    ],
    done: 'O documento aparece assinado e arquivado, com as ações de consulta e download disponíveis.',
    help: [
      'Pedido de assinatura ainda não recebido: confira o estado e os responsáveis em Documentos administrativos. O ASTEN encaminha os links quando as condições do documento estiverem atendidas.',
      'Solicitação Asten pendente: acompanhe o estado e o e-mail cadastrado; não crie outra solicitação para o mesmo documento.',
      'PDF devolvido pelo Gov.br: aguarde a conferência do Master. O envio isolado ainda não libera a próxima etapa.',
      'Nos legados, autores e orientador só consultam o instrumento de avaliação privado depois que o Master confirma seus e-mails e papéis com evidência, mantendo os nomes do catálogo. Essa confirmação não envia e-mail ou convite automaticamente. O Master mantém a gestão e a revogação dos acessos; visitantes e examinadores não consultam o instrumento.',
    ],
  },
  {
    id: 'assinatura-gov', title: 'Assinar e devolver pelo Gov.br', roles: ['aluno', 'orientador', 'examinador'], imageId: 'gov',
    imageCaption: 'Exemplo do orientador no Gov.br. O botão de devolução depende do documento e do papel.',
    illustrationsByRole: {
      aluno: {imageId: 'documentos-concluidos', imageCaption: 'O aluno pode assinar o termo, quando aplicável, e encaminhar o PDF ao orientador para devolução.'},
      examinador: {imageId: 'documentos-examinador', imageCaption: 'Exemplo do examinador. Ele assina a ata e encaminha o PDF ao orientador para devolução.'},
    },
    steps: [
      'Em Documentos administrativos, abra Gov.br na caixa do documento. O orientador prepara a ata. Os demais signatários podem baixar o PDF depois que ele for preparado. O orientador também pode preparar o termo, quando aplicável.',
      'Em 1. Baixar o documento, clique em Gerar e baixar PDF ou Baixar PDF para assinar. Use Abrir assinador Gov.br para assinar esse arquivo. Não o imprima nem gere outro PDF por cima dele.',
      'Na ata, orientador, dois examinadores, cada autor e o coorientador que participou da sessão devem assinar o mesmo PDF, que é devolvido pelo orientador. No termo, todos os autores e o orientador precisam assinar o mesmo PDF. O aluno encaminha sua assinatura ao orientador, que reúne o arquivo completo.',
      'O orientador usa 2. Devolver o documento assinado → Devolver PDF assinado e seleciona o PDF completo. O Portal aceita PDF de até 50 MB.',
      'O Master confere o arquivo no VALIDAR/ITI e registra a aprovação e o arquivamento. Até essa conferência, o documento permanece pendente.',
    ],
    done: 'Após a conferência e o arquivamento, a caixa do documento deixa de mostrar assinatura pendente.',
    help: [
      'Devolução indisponível: confirme se o PDF foi preparado e se está na conta responsável. Na ata e no termo, somente o orientador devolve o arquivo; o Master também pode intervir.',
      'Arquivo recusado: confira a versão do documento e as assinaturas exigidas. Preserve o original preparado pelo Portal.',
      'Para reduzir as etapas de download e devolução, prefira o Asten quando disponível.',
    ],
  },
  {
    id: 'repositorio', title: 'Entregar os arquivos e escolher o que será público', roles: ['aluno'], imageId: 'repositorio',
    imageCaption: 'Repositório acadêmico: PDF do TCC obrigatório, resumo expandido opcional e escolhas independentes de publicação.',
    relatedImages: [{id: 'entrega-confirmada', caption: 'Depois da entrega: campos bloqueados e Editar entrega disponível enquanto a etapa permitir.'}],
    steps: [
      'Depois de a ata assinada ser arquivada, abra Repositório acadêmico. Qualquer um dos autores pode realizar a entrega.',
      'Preencha o resumo síntese em até três parágrafos e 2.000 caracteres. Informe exatamente cinco palavras-chave, uma em cada campo.',
      'Clique em Escolher arquivo para anexar o PDF final do trabalho completo, obrigatório nos TCCs novos. O PDF do resumo expandido é opcional.',
      'A publicação é opcional. Anexar um arquivo não autoriza sua publicação. Assinale somente a caixa de seleção do arquivo que deseja tornar público: TCC, resumo expandido ou ambos. Sem nenhuma caixa assinalada, nenhum PDF será publicado e não haverá termo para assinar.',
      'Ao autorizar um ou ambos os PDFs, escolha “Sem embargo” ou “Com embargo”. O embargo de publicação mantém os arquivos privados até a véspera do primeiro dia de acesso público, inclusive. Confira a data no termo antes de assinar. O prazo vale apenas para os PDFs marcados e permite concluir o processo antes da publicação.',
      'Confira tudo e clique em Confirmar entrega e ir para documentos. Os campos ficam bloqueados. Havendo publicação autorizada, o Portal gera o termo e solicita automaticamente pela ASTEN as assinaturas dos autores e do orientador. Cada signatário recebe um link por e-mail. Para acompanhar o andamento ou optar pelo Gov.br, abra o cartão do termo em Documentos administrativos.',
      'Se ainda permitido, clique em Editar entrega, leia o aviso e informe o motivo solicitado. A reabertura invalida a autorização da entrega anterior; confirme novamente os arquivos e as escolhas de publicação. Havendo publicação autorizada, será necessário assinar o novo termo. Documentos já assinados permanecem no histórico. Depois da assinatura da declaração ou da conclusão, essa opção deixa de estar disponível.',
    ],
    done: 'A entrega foi registrada. A continuidade está em Documentos administrativos; o encerramento depende dos documentos obrigatórios arquivados. Após a conclusão, os autores vinculados e o Master podem usar o botão vermelho Alterar publicação dos arquivos, no canto superior direito do Repositório acadêmico. O próprio formulário permite alterar a publicação e substituir os PDFs. Nos legados, essa ação é exclusiva do Master e não amplia o conjunto histórico anteriormente autorizado. Uma nova liberação exige novo termo assinado por todos os autores e pelo orientador; o PDF do termo anterior é excluído do Drive após a confirmação da alteração.',
    help: [
      'Entrega bloqueada: confira se a ata foi realmente assinada e arquivada. Escolher o método ou apenas devolver um PDF não conclui a assinatura.',
      'Publicação do resumo indisponível: anexe o resumo expandido antes de marcar sua publicação.',
      'Termo ausente: ele só é necessário quando algum arquivo foi escolhido para publicação.',
    ],
  },
  {
    id: 'consulta-publica', title: 'Consultar calendário e trabalhos publicados', roles: ['visitante'], imageId: 'calendario',
    imageCaption: 'Calendário público: confira o período e abra o código da defesa desejada.',
    steps: [
      'No menu lateral, clique em Calendário. Selecione o mês e use Locais para filtrar os espaços da defesa. Sábados e domingos aparecem quando há agendamento nesses dias.',
      'Clique no código do TCC para abrir os detalhes públicos. Não é necessário entrar no Portal para consultar esses dados.',
      'Na ficha, confira Dados do processo, Conceito e Ata, Repositório acadêmico e Documentos administrativos. Somente as informações e os arquivos liberados ficam disponíveis.',
      'Para editar, registrar conceito ou assinar, entre com um e-mail vinculado ao processo. A consulta pública não libera essas ações.',
    ],
    done: 'Você localizou a defesa e consultou os dados públicos sem precisar entrar no Portal.',
    help: [
      'Defesa não aparece: confira os filtros e o período selecionado.',
      'Apareceu uma solicitação de login: feche a janela se quiser continuar apenas a consulta pública.',
    ],
  },
  {
    id: 'local-publico', title: 'Conferir data e local da defesa', roles: ['visitante'], imageId: 'calendario',
    imageCaption: 'Confira novamente o calendário antes de se deslocar: o agendamento pode ter sido alterado.',
    steps: [
      'No Calendário, selecione o período da defesa e abra o código do TCC.',
      'Confira a data, o horário e o local em Dados do processo. Use o comprovante disponível em Documentos administrativos para consultar o resultado da reserva.',
      'No menu Como chegar, consulte os mapas e as opções de rota. Para outro local, considere o endereço informado no processo.',
    ],
    done: 'Você sabe quando e onde a defesa ocorrerá.',
    help: ['Convite antigo com outra data: use as informações atualizadas no processo e no Calendário.'],
  },
  {
    id: 'repositorio-publico', title: 'Pesquisar o Repositório público', roles: ['visitante'], imageId: 'consulta-publica',
    imageCaption: 'Busca e filtros do Repositório. O ícone de resumo evita linhas extensas na tabela.',
    steps: [
      'No menu lateral, clique em Repositório. Abra a busca e digite título, autor ou outro dado do trabalho. A lista é filtrada enquanto você escreve, sem botão OK.',
      'Use os filtros e a paginação da tabela. Na coluna Resumo, passe o mouse sobre o ícone, use o foco do teclado ou toque no ícone no celular para ler o texto completo.',
      'Clique no código para abrir a mesma ficha do TCC em modo de consulta. E-mails e outros dados pessoais não aparecem na ficha pública.',
      'Em Repositório acadêmico, use Ver para visualizar no Google Drive ou Baixar PDF para baixar diretamente do Drive. Esses botões aparecem somente para cada arquivo autorizado como público. A presença do trabalho na lista não torna todos os seus arquivos públicos.',
    ],
    done: 'Você localizou o trabalho, leu o resumo e acessou os arquivos liberados para publicação.',
    help: [
      'Poucos resultados: limpe a busca e confira os filtros.',
      'Sem link para PDF: o arquivo pode ser privado ou não ter sido entregue. A ausência do link não é um erro de acesso.',
    ],
  },
  {
    id: 'legados', title: 'Consultar trabalhos legados', roles: ['visitante'], imageId: 'legados',
    imageCaption: 'Exemplo histórico com dados fictícios, na mesma ficha e nas mesmas abas do restante do Portal.',
    steps: [
      'No mesmo Repositório, procure códigos como 001 - Legado. A numeração identifica os trabalhos antigos importados.',
      'Abra o código e consulte as mesmas abas dos demais TCCs. Dados ou arquivos ausentes na origem podem permanecer sem preenchimento. Um trabalho antigo pode ter apenas resumo expandido.',
      'O resumo síntese pode ser lido na tabela e na ficha. Nos legados, os PDFs acadêmicos ficam públicos somente quando correspondem ao conjunto anteriormente fornecido para publicação, com hiperlink na própria linha do trabalho na tabela histórica. Constar em ANEXOS não autoriza publicação. TCC e resumo expandido são independentes: cada hiperlink vale somente para o tipo e conteúdo do arquivo vinculado. Apenas ata, termo de autorização quando houver e declaração identificados com segurança são documentos administrativos públicos. Instrumento de avaliação e convite permanecem privados. Na dúvida, o arquivo fica privado.',
      'O registro histórico não inicia outro cadastro, defesa ou assinatura. Não crie um novo processo para completar um trabalho antigo.',
    ],
    done: 'Você consultou os dados e os arquivos disponíveis do registro histórico.',
    help: ['O instrumento de avaliação e arquivos sem classificação pública permanecem restritos. TCC e resumo expandido permanecem limitados ao tipo e conteúdo do conjunto histórico anteriormente autorizado.'],
  },
  {
    id: 'sugestoes', title: 'Informar um problema ou sugerir melhoria', roles: ['aluno', 'orientador', 'examinador', 'visitante'], imageId: 'sugestoes',
    imageCaption: 'Enviar sugestão fica em Melhoria contínua, na parte inferior do menu lateral, e recebe relatos sobre o Portal.',
    steps: [
      'Na parte inferior do menu lateral, em Melhoria contínua, clique em Enviar sugestão. O envio também está disponível sem login.',
      'Descreva em qual tela estava, o que tentou fazer e o que ocorreu. Informe o protocolo do TCC quando necessário; não inclua códigos de acesso ou credenciais.',
      'Se ajudar, anexe uma imagem PNG, JPEG ou WebP de até 1,5 MB. Remova dados pessoais que não sejam necessários para explicar o problema.',
      'Clique em Enviar sugestão e aguarde a confirmação. O Master acompanha os registros em Configurações → Sugestões.',
    ],
    done: 'O Portal confirmou o recebimento da sugestão. Marcar uma sugestão como revisada não significa que a alteração já foi implementada.',
    help: ['Erro ao enviar: mantenha o texto, confira o tamanho da imagem e tente novamente após a mensagem de erro. Sem confirmação, o envio não está concluído.'],
  },
];

export const guideActivityOrder: Record<GuideRole, string[]> = {
  aluno: ['acesso', 'cadastro', 'ficha', 'agenda', 'confirmacao', 'repositorio', 'documentos', 'assinatura-gov', 'sugestoes'],
  orientador: ['acesso', 'ficha', 'reserva-orientador', 'avaliacao', 'documentos', 'assinatura-gov', 'sugestoes'],
  examinador: ['acesso', 'ficha', 'assinatura-examinador', 'documentos', 'assinatura-gov', 'sugestoes'],
  visitante: ['consulta-publica', 'local-publico', 'repositorio-publico', 'legados', 'sugestoes'],
};

export function activitiesForRole(role: string): GuideActivity[] {
  if (!Object.hasOwn(guideActivityOrder, role)) return [];
  return guideActivityOrder[role as GuideRole].flatMap(id => guideActivities.filter(item => item.id === id && item.roles.includes(role as GuideRole)));
}

function GuideText({text}: {text: string}) {
  const parts = text.split('professor.ufes.br');
  return <>{parts.map((part, index) => <React.Fragment key={index}>{index > 0 && <a href="https://professor.ufes.br/" target="_blank" rel="noopener noreferrer" className="underline">professor.ufes.br</a>}{part}</React.Fragment>)}</>;
}

export function PortalIllustratedGuide({role = 'aluno'}: {role?: string}) {
  const available = activitiesForRole(role);
  const [selected, setSelected] = useState({role, id: ''});
  const selectedId = selected.role === role ? selected.id : '';
  const current = available.find(item => item.id === selectedId) || available[0];
  const index = current ? available.indexOf(current) : -1;
  const previousButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<'previous' | 'next' | null>(null);
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === 'previous') previousButton.current?.focus();
    if (target === 'next') nextButton.current?.focus();
  }, [index]);

  if (!current) return null;
  const illustration = current.illustrationsByRole?.[role as GuideRole] ?? current;
  const imageUrl = `/manual/${illustration.imageId}.jpg?v=2026-11-08-perfis`;
  const selectScreen = (next: number) => {
    if (!available[next] || next === index) return;
    // At either end the focused control may become disabled after this update.
    if (next === 0 && document.activeElement === previousButton.current) pendingFocus.current = 'next';
    if (next === available.length - 1 && document.activeElement === nextButton.current) pendingFocus.current = 'previous';
    setSelected({role, id: available[next].id});
  };

  return (
    <section className="portal-illustrated-guide" aria-label="Manual ilustrado">
      <div id={`guide-panel-${role}`} role="region" aria-labelledby={`guide-activity-title-${role}`} className="portal-guide-sheet" data-guide-activity={current.id}>
        <div className="portal-guide-screen-nav flex items-center justify-between gap-3" role="group" aria-label="Navegação das telas" onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 : -1;
          if (next < 0 || next >= available.length) return;
          event.preventDefault();
          selectScreen(next);
        }}>
          <button ref={previousButton} type="button" className="portal-action portal-guide-screen-arrow" aria-label="Tela anterior" aria-controls={`guide-panel-${role}`} title="Tela anterior" disabled={index === 0} onClick={() => selectScreen(index - 1)}><ChevronLeft className="h-5 w-5" aria-hidden="true"/></button>
          <h2 id={`guide-activity-title-${role}`} className="portal-guide-screen-title text-center text-base font-bold" aria-live="polite" aria-atomic="true">{current.title} — {index + 1}/{available.length}</h2>
          <button ref={nextButton} type="button" className="portal-action portal-guide-screen-arrow" aria-label="Próxima tela" aria-controls={`guide-panel-${role}`} title="Próxima tela" disabled={index === available.length - 1} onClick={() => selectScreen(index + 1)}><ChevronRight className="h-5 w-5" aria-hidden="true"/></button>
        </div>
        <div className="portal-guide-content mt-3">
          <div className="portal-guide-instructions min-w-0">
            <ol className="my-0 list-decimal space-y-2 pl-5">{current.steps.map(step => <li key={step}><GuideText text={step} /></li>)}</ol>
            <p className="portal-guide-result mt-3"><strong>Como saber que terminou:</strong> {current.done}</p>
            <details key={`${role}-${current.id}`} className="portal-guide-help mt-3">
              <summary className="cursor-pointer font-semibold">Dúvidas desta atividade</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">{current.help.map(item => <li key={item}>{item}</li>)}</ul>
            </details>
          </div>
          <figure className="portal-guide-figure m-0 min-w-0 w-full">
            <a href={imageUrl} target="_blank" rel="noreferrer" aria-label={`Ampliar imagem: ${current.title}`} className="portal-guide-image-link">
              <img src={imageUrl} alt={illustration.imageCaption} loading="lazy" className="portal-guide-image" />
            </a>
            <figcaption className="mt-2 text-slate-600">{illustration.imageCaption} <a className="inline-flex items-center gap-1 underline" href={imageUrl} target="_blank" rel="noreferrer">Abrir imagem em tamanho maior<ExternalLink className="h-3 w-3" aria-hidden="true" /></a></figcaption>
          </figure>
        </div>
        {current.relatedImages?.map(related => {
          const url = `/manual/${related.id}.jpg?v=2026-11-08-telas`;
          return <details key={related.id} className="portal-guide-related mt-3">
            <summary className="cursor-pointer text-xs font-semibold">Ver exemplo: {related.caption}</summary>
            <a href={url} target="_blank" rel="noreferrer" className="portal-guide-image-link mt-3" aria-label={`Ampliar imagem: ${related.caption}`}><img src={url} alt={related.caption} loading="lazy" className="portal-guide-image" /></a>
          </details>;
        })}
      </div>
    </section>
  );
}
