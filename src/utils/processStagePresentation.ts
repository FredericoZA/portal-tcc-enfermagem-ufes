import type {ProcessEtapa} from '../types';
export const ETAPAS_CONFIG: { code: ProcessEtapa; label: string; description: string }[] = [
  { code: 'CADASTRO', label: 'Cadastro', description: 'Dados do trabalho cadastrados no Portal.' },
  { code: 'AGENDAMENTO', label: 'Agendamento', description: 'Data, horário e local da defesa em confirmação.' },
  { code: 'CONVITE', label: 'Convite e Banca', description: 'Banca definida e convite encaminhado aos participantes.' },
  { code: 'DEFESA', label: 'Defesa', description: 'Apresentação do Trabalho de Conclusão de Curso.' },
  { code: 'AVALIACAO', label: 'Conceito e Ata', description: 'Registro do conceito deliberado pela banca e da ata da defesa.' },
  { code: 'ASSINATURA', label: 'Assinaturas', description: 'Documentos encaminhados para assinatura eletrônica.' },
  { code: 'DOCUMENTOS', label: 'Documentos', description: 'Documentos finais gerados, assinados, enviados ao repositório e arquivados.' },
  { code: 'CONCLUIDO', label: 'Concluído', description: 'Fluxo acadêmico e documental finalizado.' },
];

export const ETAPA_PROGRESS_ALIAS: Partial<Record<ProcessEtapa, ProcessEtapa>> = {
  CONFIRMACAO_LOCAL: 'AGENDAMENTO',
  REPOSITORIO: 'DOCUMENTOS',
};

export const ETAPA_CURRENT_LABEL: Partial<Record<ProcessEtapa, string>> = {
  CONFIRMACAO_LOCAL: 'Confirmação dos dados e local',
  REPOSITORIO: 'Repositório',
};

/** Presentation only. Persisted workflow codes continue to control permissions and actions. */
export const PROCESS_PHASES = [
  ...ETAPAS_CONFIG.slice(0,5),
  {code:'ATA_SIGN',label:'Assinatura da ata',description:'Coleta das assinaturas da ata e conferência do PDF.'},
  {code:'REPOSITORIO',label:'Repositório acadêmico',description:'Entrega do resumo, das palavras-chave e do trabalho.'},
  {code:'TERM',label:'Emissão do termo',description:'Preparação do termo de autorização para envio.'},
  {code:'TERM_SIGN',label:'Assinatura do termo',description:'Assinaturas dos autores e da orientação.'},
  {code:'DECLARATION',label:'Emissão da declaração',description:'Preparação da declaração de participação na banca.'},
  {code:'DECLARATION_SIGN',label:'Assinatura da declaração',description:'Assinatura da presidência da comissão.'},
  {code:'ARCHIVE',label:'Arquivamento',description:'Conferência dos documentos assinados e encerramento.'},
  ETAPAS_CONFIG[7]
];
