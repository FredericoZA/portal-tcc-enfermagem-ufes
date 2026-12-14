import type {ProcessData} from '../types';

export const ataRecordLabels = {
  titulo: 'Título do trabalho',
  aluno1: 'Nome do primeiro autor',
  aluno2: 'Nome do segundo autor',
  aluno3: 'Nome do terceiro autor',
  orientador: 'Nome na orientação',
  coorientador: 'Nome na coorientação',
  EXAMINER_2: 'Nome do primeiro examinador',
  EXAMINER_3: 'Nome do segundo examinador',
} as const;

export type AtaRecordCorrections = Partial<Record<keyof typeof ataRecordLabels, string>>;

export function ataRecordFields(process: ProcessData): AtaRecordCorrections {
  return {
    titulo: process.titulo,
    aluno1: process.aluno1.nome,
    aluno2: process.aluno2?.nome,
    aluno3: process.aluno3?.nome,
    orientador: process.orientador.nome,
    coorientador: process.coorientador?.nome,
    EXAMINER_2: process.banca.find(person => person.funcao === 'EXAMINER_2')?.nome,
    EXAMINER_3: process.banca.find(person => person.funcao === 'EXAMINER_3')?.nome,
  };
}

/** Preserve the prose edited in the previous preview when changing record fields. */
export function updateAtaRecordMentions(text:string, previous:AtaRecordCorrections, next:AtaRecordCorrections):string{
  const replacements=new Map<string,string>();
  for(const key of Object.keys(ataRecordLabels) as Array<keyof AtaRecordCorrections>){
    const from=previous[key],to=next[key];
    if(from&&to&&from!==to)replacements.set(from,to);
  }
  if(!replacements.size)return text;
  const names=[...replacements.keys()].sort((a,b)=>b.length-a.length);
  const alternatives=names.map(name=>name.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('|');
  return text.replace(new RegExp('(?<![\\p{L}\\p{N}])(?:'+alternatives+')(?![\\p{L}\\p{N}])','gu'),match=>replacements.get(match)!);
}
