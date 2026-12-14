import type {ProcessData} from '../../src/types';
import {documentEmailAudience} from '../../src/utils/emailRecipientRoles';
import {isValidSignatureEmail} from './signaturePolicy';
import {reservationCopies} from './reservationEmail';
import {operationalEmailRouting} from '../../src/utils/studioOperationalCatalog';
/** Department action links are never copied to participants: each recipient gets its own message. */
export function operationalEmailRecipients(templateId:string,process:Parameters<typeof reservationCopies>[0]&Partial<Pick<ProcessData,'banca'|'coorientador'|'avaliacao'>>,department:string,configured:string[],president?:string):string[]{
 const documentAudience=documentEmailAudience(templateId,process);
 if(documentAudience)return documentAudience.to;
 const audience=operationalEmailRouting(templateId)?.audience;
 const participants=()=>reservationCopies(process,'');
 if(templateId==='email-assinatura-declaracao'){if(!isValidSignatureEmail(president))throw new Error('Confira o e-mail da presidência antes do aviso de assinatura da declaração.');return [president!.trim().toLowerCase()];}
 if(audience==='participants'||['email-instrucoes-cadastro','email-confirmacao','email-assinatura-ata'].includes(templateId))return participants();
 return configured;
}

export function invitationEmailCopies(process:Parameters<typeof operationalEmailRecipients>[1], masterEmail?:string):string[]{
 const {to,cc}=documentEmailAudience('email-convite',process)!;
 const examiners=new Set(to);
 const copies=[...cc,masterEmail];
 return [...new Set(copies.filter(Boolean).map(email=>email!.trim().toLowerCase()))].filter(email=>!examiners.has(email));
}
