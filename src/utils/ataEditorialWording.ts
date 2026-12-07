// Apply these alternatives to template wording before merging any process data.
export const ATA_CLOSING_WORDING = [
  {id:'esta-ata',find:'lavrada a presente ata',replace:'lavrada esta ata'},
  {id:'redigida',find:'lavrada a presente ata',replace:'redigida a presente ata'},
] as const;

export type AtaClosingWording = typeof ATA_CLOSING_WORDING[number]['id'];

export function ataClosingReplacement(value:unknown) {
  return ATA_CLOSING_WORDING.find(option=>option.id===value);
}
