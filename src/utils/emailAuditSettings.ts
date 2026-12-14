import type { GlobalSettings } from '../types';
import { isEmailHeaderAddress } from './emailAddress';

export const EMAIL_AUDIT_TYPES = [
  {id:'access-code', label:'Envio de código de acesso'},
  {id:'signed-minutes', label:'Ata assinada'},
  {id:'committee-invitation', label:'Convite para a banca'},
  {id:'declaration', label:'Encerramento e documentos finais'},
  {id:'reservation', label:'Avisos de reserva'},
  {id:'authorization-term', label:'Termo de autorização'},
  {id:'other', label:'Outros avisos administrativos'},
] as const;
export type EmailAuditType = typeof EMAIL_AUDIT_TYPES[number]['id'];

type EmailAuditSettings = Pick<GlobalSettings, 'masterEmail' | 'emailConfig'>;

export function isEmailAuditType(value: unknown): value is EmailAuditType {
  return EMAIL_AUDIT_TYPES.some(type=>type.id===value);
}

export function selectedEmailAuditTypes(settings: EmailAuditSettings): EmailAuditType[] {
  const configured=settings.emailConfig?.auditEmailTypes;
  if(Array.isArray(configured))return Array.from(new Set(configured.filter(isEmailAuditType)));
  // An explicitly enabled legacy configuration keeps its operational notices.
  return isEmailAuditEnabled(settings) ? EMAIL_AUDIT_TYPES.map(type=>type.id).filter(id=>id!=='access-code') : [];
}

export function emailAuditTypeForTemplate(templateId?: string): EmailAuditType {
  switch(templateId){
    case 'email-convite': return 'committee-invitation';
    case 'email-entrega-repositorio': return 'signed-minutes';
    case 'email-conclusao': return 'declaration';
    case 'email-assinatura-termo':
    case 'email-termo-assinado': return 'authorization-term';
    case 'email-reserva':
    case 'email-reserva-autores':
    case 'email-comprovante-reserva':
    case 'email-resposta-departamento':
    case 'email-local-indisponivel': return 'reservation';
    default: return 'other';
  }
}

export function sameEmailAuditMailbox(first: string, second: string): boolean {
  const mailbox=(email:string)=>{
    const normalized=email.trim().toLowerCase();
    const [address,domain]=normalized.split('@');
    return domain==='gmail.com'||domain==='googlemail.com'
      ? address.split('+')[0].replaceAll('.','')+'@gmail.com'
      : normalized;
  };
  return mailbox(first)===mailbox(second);
}

export function isEmailAuditEnabled(settings: EmailAuditSettings): boolean {
  return settings.emailConfig?.auditEmailsEnabled === true;
}

export function emailAuditMailbox(settings: EmailAuditSettings, type?: EmailAuditType): string | undefined {
  if (!isEmailAuditEnabled(settings) || (type!==undefined&&!selectedEmailAuditTypes(settings).includes(type))) return undefined;
  const configured=settings.emailConfig?.auditCopyEmail;
  const raw=configured===undefined?settings.masterEmail:configured;
  if(typeof raw!=='string'||/[\u0000-\u001f\u007f]/.test(raw))return undefined;
  const email = raw.trim().toLowerCase();
  return isEmailHeaderAddress(email) ? email : undefined;
}
