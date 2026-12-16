import {authorReferenceOptions} from '../../src/utils/registrationIdentity';
import { registrationPayload, registrationQuestions } from '../../src/utils/operationalConfig';
import { buildProcessVariables } from './runtime';
import type { IntegrationStudioSettings } from '../../src/types/integrationStudio';
import type { DocumentType, ProcessData } from '../../src/types';
export function previewProcess(studio:Partial<IntegrationStudioSettings>, supplied:Record<string,unknown>={},type?:DocumentType) {
  const answers:Record<string,string|number|boolean>={};
  for(const question of registrationQuestions(studio)){
    const key=question.fieldKey;const suppliedValue=supplied[key];
    if(suppliedValue!==undefined){if(!['string','number','boolean'].includes(typeof suppliedValue)||String(suppliedValue).length>10000)throw new Error(`Amostra inválida: ${key}.`);answers[key]=suppliedValue as string;continue;}
    answers[key]=question.options?.[0]||(/_EMAIL$/.test(key)?`${key.toLowerCase()}@example.invalid`:/_NOME$/.test(key)?`${question.label} de Demonstração`:/MATRICULA|SIAPE/.test(key)?'0000001':key==='TITULO'?'Trabalho fictício para revisão do modelo':question.fieldType==='datetime-local'?'2026-10-20T14:30':question.fieldType==='date'?'2026-10-20':question.fieldType==='number'?8:question.fieldType==='checkbox'?true:`Exemplo de ${question.label}`);
  }
  for(const [rawKey,value] of Object.entries(supplied)){
    const key=rawKey.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase();
    if(!key||key.length>100||key in answers)continue;
    if(!['string','number','boolean'].includes(typeof value)||String(value).length>10000)throw new Error(`Amostra inválida: ${key}.`);
    answers[key]=value as string|number|boolean;
  }
  const sampleNames:Record<string,string>={ALUNO_1_NOME:'Mariana Alves da Silva',ALUNO_2_NOME:'Lucas Pereira Costa',ALUNO_3_NOME:'Juliana Rocha Martins',ORIENTADOR_NOME:'Ana Carolina Martins',COORIENTADOR_NOME:'Paulo Henrique Souza',EXAMINADOR_2_NOME:'Beatriz Oliveira Santos',EXAMINADOR_3_NOME:'Rafael Almeida Lima'};
  for(const [key,value] of Object.entries(sampleNames))if(supplied[key]===undefined)answers[key]=value;
  if(supplied.TITULO===undefined)answers.TITULO='Educação em saúde na atenção primária: práticas de enfermagem para promoção do autocuidado';
  // Canonical date fields may be customized as text in the studio; samples still need a valid instant.
  if(supplied.DEFESA_DATA_HORA===undefined)answers.DEFESA_DATA_HORA='2026-10-20T14:30';
  answers.TEM_ALUNO_2=supplied.TEM_ALUNO_2==='Sim'?'Sim':'Não';
  // Show the optional acknowledgment in the sample only. Real issues use the registered participants.
  const hasCoadvisor=supplied.TEM_COORIENTADOR ?? (type==='DECLARACAO'?'Sim':'Não');
  answers.TEM_COORIENTADOR=hasCoadvisor==='Sim'||hasCoadvisor===true?'Sim':'Não';
  answers.TEM_ALUNO_3=answers.TEM_ALUNO_2==='Sim'&&supplied.TEM_ALUNO_3==='Sim'?'Sim':'Não';
  for(const[key,value]of Object.entries({ALUNO_1_TRATAMENTO:'Aluna',ALUNO_2_TRATAMENTO:'Aluno',ALUNO_3_TRATAMENTO:'Aluna',ORIENTADOR_TRATAMENTO:'Professora',ORIENTADOR_TITULACAO:'Doutora',COORIENTADOR_TRATAMENTO:'Professor',COORIENTADOR_TITULACAO:'Mestre',EXAMINADOR_2_TRATAMENTO:'Professora',EXAMINADOR_2_TITULACAO:'Mestra',EXAMINADOR_3_TRATAMENTO:'Professor',EXAMINADOR_3_TITULACAO:'Doutor'}))if(supplied[key]===undefined)answers[key]=value;
  if(supplied.AUTORIA_REFERENCIA===undefined)answers.AUTORIA_REFERENCIA=answers.TEM_ALUNO_2==='Sim'?(answers.ALUNO_1_TRATAMENTO==='Aluna'&&answers.ALUNO_2_TRATAMENTO==='Aluna'&&(answers.TEM_ALUNO_3!=='Sim'||answers.ALUNO_3_TRATAMENTO==='Aluna')?'as alunas':'os alunos'):(answers.ALUNO_1_TRATAMENTO==='Aluna'?'a aluna':'o aluno');
  if(!authorReferenceOptions(answers.TEM_ALUNO_2==='Sim').includes(String(answers.AUTORIA_REFERENCIA)))throw new Error('A referência da autoria deve corresponder à quantidade de autores da amostra.');
  const payload=registrationPayload(answers,studio.operationsPolicy?.timezone||'America/Sao_Paulo');
  const person=(value:any)=>({nome:value.nome,email:value.email,matricula:value.matricula,tratamento:value.tratamento});
  const advisor=(value:any)=>value?{nome:value.nome,email:value.email,siape:value.siape,instituicao:value.instituicao,tratamento:value.tratamento,titulacao:value.titulacao}:null;
  const yes=(value:unknown,fallback=false)=>value===undefined?fallback:value===true||/^(sim|true|1)$/i.test(String(value).trim());
  const keywords=String(supplied.PALAVRAS_CHAVE||'').split(/[;,\n]+/).map(value=>value.trim()).filter(Boolean);
  const p:ProcessData={authorOrder:payload.authorOrder,id:'model-preview',protocolo:'AMOSTRA-SEM-VALIDADE',createdByEmail:'amostra@example.invalid',createdAt:'2026-10-01T12:00:00Z',updatedAt:'2026-10-01T12:00:00Z',dataRevision:1,status:'AGUARDANDO_ASSINATURA',etapaAtual:'REPOSITORIO',titulo:payload.titulo,aluno1:person(payload.aluno1),aluno2:payload.aluno2?person(payload.aluno2):null,aluno3:payload.aluno3?person(payload.aluno3):null,orientador:advisor(payload.orientador)!,coorientador:advisor(payload.coorientador),banca:payload.banca.map((member,index)=>({id:`sample-${index+1}`,nome:member.nome,tratamento:member.tratamento as any,titulacao:member.titulacao,email:member.email,siape:member.siape,instituicao:member.instituicao,funcao:(index===0?'EXAMINER_2':'EXAMINER_3')})),defesa:{...payload.defesa,endAt:new Date(Date.parse(payload.defesa.startAt)+90*60_000).toISOString(),localStatus:'CONFIRMADO'},registrationAnswers:payload.registrationAnswers,avaliacao:{status:'CONCLUIDO',resultadoCode:'APROVADO',resultadoLabel:String(supplied.RESULTADO||'Aprovado'),parecer:String(supplied.PARECER||'Parecer fictício para conferência do modelo.')},acervo:{submittedAt:'2026-10-21T12:00:00Z',publishFullWork:yes(supplied.PUBLICAR_TRABALHO,true),publishExpandedAbstract:yes(supplied.PUBLICAR_RESUMO_EXPANDIDO),palavrasChave:keywords.length?keywords.slice(0,5):['Cuidado','Ensino','Pesquisa','Saúde','Enfermagem'],resumoSintese:String(supplied.RESUMO_SINTETICO||'Resumo fictício.\n\nMétodo fictício.\n\nResultados fictícios.')}};
  const variables=buildProcessVariables({process:p,eventCode:'MODEL_PREVIEW',actorEmail:'amostra@example.invalid',actorRoles:[],extraVariables:answers});
  variables.DEFESA_DATA_HORA=p.defesa.startAt;
  return {process:p,variables};
}
