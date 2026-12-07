export const ATA_CLOSING_PHRASE = 'lavrada a presente ata';

// Previously registered choices remain valid for historical records.
export const ATA_CLOSING_WORDING = [
  {id:'esta-ata',find:ATA_CLOSING_PHRASE,replace:'lavrada esta ata'},
  {id:'redigida',find:ATA_CLOSING_PHRASE,replace:'redigida a presente ata'},
] as const;

export type AtaClosingWording = typeof ATA_CLOSING_WORDING[number]['id'];

export function ataClosingReplacement(value:unknown) {
  return ATA_CLOSING_WORDING.find(option=>option.id===value);
}

export const ATA_NARRATIVE_LIMITS = {
  beforeOpinion: 1000,
  afterOpinion: 1000,
  closingPhrase: 160,
} as const;

export type AtaNarrative = Partial<Record<keyof typeof ATA_NARRATIVE_LIMITS, string>>;

export function acceptAtaNarrative(input: unknown): AtaNarrative | undefined {
  if (input === undefined) return;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Confira a redação da ata.');
  }
  const narrative: AtaNarrative = {};
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(ATA_NARRATIVE_LIMITS, key)) {
      throw new Error('Use “Verificar dados do processo” para corrigir os dados oficiais da ata.');
    }
    const field = key as keyof AtaNarrative;
    if (typeof value !== 'string' || value.length > ATA_NARRATIVE_LIMITS[field]
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|<<|\{\{|\[\[|«|-[A-Z][A-Z0-9_]{2,80}-/u.test(value)
      || (field === 'closingPhrase' && /[\r\n\d]/u.test(value))) {
      throw new Error('Confira o tamanho e a redação dos trechos editados da ata. Use os campos do processo para alterar dados oficiais.');
    }
    const text = value.replace(/\r\n?/g, '\n').trim();
    if (text && (field !== 'closingPhrase' || text !== ATA_CLOSING_PHRASE)) narrative[field] = text;
  }
  return Object.keys(narrative).length ? narrative : undefined;
}

export function ataOpinionText(parecer: string, narrative?: AtaNarrative): string {
  return [narrative?.beforeOpinion, parecer, narrative?.afterOpinion].filter(Boolean).join('\n');
}

export function ataClosingPhraseIndex(text: string): number {
  const opening = 'foi encerrada a sessão e ';
  const start = text.lastIndexOf(opening + ATA_CLOSING_PHRASE + ', que segue para ser assinada.');
  return start < 0 ? -1 : start + opening.length;
}
