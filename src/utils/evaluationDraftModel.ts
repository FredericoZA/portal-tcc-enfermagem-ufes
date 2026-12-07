import type { AtaNarrative } from './ataEditorialWording';

export interface AtaDraftModel { documentText?:string; ataNarrative?:AtaNarrative; modelFingerprint?:string; documentTextReset?:boolean }
export function ataModelFingerprint(model?:{driveFileId?:string;contentSha256?:string}):string {
  return model?.contentSha256?`${model.driveFileId||''}:${model.contentSha256}`:'';
}
export function recoverEvaluationDocument<T extends AtaDraftModel>(draft:T|null|undefined,currentFingerprint:string):T|null {
  if(!draft)return null;
  const closingChanged = draft.modelFingerprint !== currentFingerprint && Boolean(draft.ataNarrative?.closingPhrase);
  const ataNarrative = closingChanged ? {...draft.ataNarrative, closingPhrase:undefined} : draft.ataNarrative;
  return {...draft,documentText:undefined,ataNarrative,modelFingerprint:currentFingerprint,
    documentTextReset:draft.documentText!==undefined||closingChanged||draft.documentTextReset};
}
