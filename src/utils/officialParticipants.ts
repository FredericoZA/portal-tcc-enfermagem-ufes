import type { ProcessData } from '../types';
import { formatTccTitle } from './formatters';
import { academicName } from './personPresentation';

type WorkParticipants = Pick<ProcessData, 'titulo'|'aluno1'|'aluno2'|'aluno3'|'orientador'|'banca'|'coorientador'|'registrationAnswers'>;

export interface OfficialParticipantLine {
  role: 'Aluno autor'|'Aluna autora'|'Orientador'|'Orientadora'|'Examinador'|'Examinadora'|'Coorientador'|'Coorientadora';
  name: string;
  key: string;
}

type PersonRecord = {nome?:string;tratamento?:string;titulacao?:string;genero?:string;referencia?:string};
function value(answers: WorkParticipants['registrationAnswers'], key: string): string {
  return String(answers?.[key] ?? '').trim();
}

function declaredTreatment(answers: WorkParticipants['registrationAnswers'], prefix: string, person?: PersonRecord): string {
  return person?.tratamento ?? value(answers, prefix+'_TRATAMENTO');
}

/** O gênero é exclusivamente o informado no cadastro, nunca inferido pelo primeiro nome. */
export function participantIsFemale(answers: WorkParticipants['registrationAnswers'], prefix: string, person?: PersonRecord): boolean {
  const treatment = declaredTreatment(answers, prefix, person);
  if (treatment === 'Senhora' || treatment === 'Professora') return true;
  if (treatment === 'Senhor' || treatment === 'Professor') return false;
  const declared = [value(answers, prefix+'_TRATAMENTO'), value(answers, prefix+'_GENERO'), value(answers,prefix+'_REFERENCIA'),value(answers,prefix+'_TITULACAO'),person?.tratamento,person?.genero,person?.referencia,person?.titulacao].join(' ');
  return /(?:^|\s)(?:feminino|fem|f|aluna|autora|professora|profª|profa\.?|dra\.?|doutora)(?:\s|$)/iu.test(declared);
}

function roleFor(kind: 'student'|'advisor'|'examiner'|'coadvisor', female: boolean): OfficialParticipantLine['role'] {
  const names = {
    student: ['Aluno autor', 'Aluna autora'],
    advisor: ['Orientador', 'Orientadora'],
    examiner: ['Examinador', 'Examinadora'],
    coadvisor: ['Coorientador', 'Coorientadora'],
  } as const;
  return names[kind][female ? 1 : 0];
}

/** Rótulo compartilhado pelas tabelas e documentos, conforme o tratamento cadastrado. */
export function participantRole(kind: 'student'|'advisor'|'examiner'|'coadvisor', answers: WorkParticipants['registrationAnswers'], prefix: string, person?: PersonRecord): OfficialParticipantLine['role'] {
  return roleFor(kind, participantIsFemale(answers, prefix, person));
}

function displayName(name: string, answers: WorkParticipants['registrationAnswers'], prefix: string, student: boolean, person?: PersonRecord): string {
  const clean = String(name || '').trim();
  if (!clean || student) return clean;
  const selectedTreatment = declaredTreatment(answers, prefix, person);
  const selectedDegree = person?.titulacao ?? value(answers, prefix+'_TITULACAO');
  if (selectedTreatment === 'Senhor' || selectedTreatment === 'Senhora' || person?.tratamento === '') {
    return academicName({
      nome: clean,
      tratamento: selectedTreatment,
      titulacao: selectedDegree,
    }, 'abbreviated');
  }
  if (/^(?:prof(?:essor(?:a)?)?\.?|profª\.?|dr(?:a|ª)?\.?)(?:\s|$)/iu.test(clean)) return clean;
  const treatment = selectedTreatment.toLocaleLowerCase('pt-BR');
  const degree = selectedDegree.toLocaleLowerCase('pt-BR');
  if (!treatment && !degree) return clean;
  const female = participantIsFemale(answers,prefix,person);
  const teacher = /prof/.test(treatment) ? (female?'Profª.':'Prof.') : '';
  const title = /doutor/.test(degree) ? (female?'Drª.':'Dr.') :
    /mest/.test(degree) ? (female?'Ma.':'Me.') : '';
  return [teacher,title,clean].filter(Boolean).join(' ');
}

export function officialParticipantLines(process: WorkParticipants): OfficialParticipantLine[] {
  const result: OfficialParticipantLine[] = [];
  const add = (prefix: string, kind: 'student'|'advisor'|'examiner'|'coadvisor', person?: PersonRecord|null) => {
    if (!String(person?.nome || '').trim()) return;
    result.push({
      key: prefix,
      role: participantRole(kind,process.registrationAnswers,prefix,person),
      name: displayName(String(person.nome),process.registrationAnswers,prefix,kind==='student',person),
    });
  };
  const source=process as WorkParticipants & {authorOrder?:string};
  if(source.authorOrder==='ALUNO_2_FIRST' && process.aluno2){
    add('ALUNO_2','student',process.aluno2);
    add('ALUNO_1','student',process.aluno1);
  }else{
    add('ALUNO_1','student',process.aluno1);
    add('ALUNO_2','student',process.aluno2);
  }
  if(process.aluno2)add('ALUNO_3','student',process.aluno3);
  add('ORIENTADOR','advisor',process.orientador);
  const examiners = (process.banca || []).filter(item=>item.funcao !== 'ORIENTADOR');
  for(const [index, examiner] of examiners.entries()) {
    const num=examiner.funcao.match(/EXAMINER_(\d+)/)?.[1] || String(index+2);
    add('EXAMINADOR_'+num,'examiner',examiner);
  }
  add('COORIENTADOR','coadvisor',process.coorientador);
  return result;
}

/** Sequência única utilizada por e-mails, carta-convite, comprovantes e resumos. */
export function officialIdentificationLines(process: WorkParticipants): string[] {
  return [
    'Título: '+formatTccTitle(process.titulo),
    ...officialParticipantLines(process).map(item=>item.role+': '+item.name),
  ];
}

export function officialIdentificationBlock(process: WorkParticipants): string {
  return officialIdentificationLines(process).join('\n');
}
