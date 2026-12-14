import { displayParticipantInstitution } from '../utils/institutionName';
import React from 'react';
import type { RegistrationQuestion } from '../types/operationalConfig';
import type { RegistrationFinding } from '../types/workflowOperations';
import { registrationParticipantLabel } from '../utils/workflowOperations';
import {isRegistrationIdentifierField} from '../utils/operationalConfig';
import {DEFAULT_INSTALLATION_PROFILE} from '../constants/installation';
import {contactCheckLabel, type RegistrationContactChecks, type RegistrationContactField} from '../utils/registrationContactVerification';
import {isEmailHeaderAddress} from '../utils/emailAddress';
import {isActiveFacultyField} from '../utils/registrationInstitutionalEmail';

const PERSON_FIELD = /^(?:ALUNO_[123]|ORIENTADOR|COORIENTADOR|EXAMINADOR_[23])_(?:NOME|EMAIL|INSTITUICAO|TRATAMENTO|TITULACAO)$/;
const PARTICIPANTS = [
  ['ALUNO_1', 'Autor'],
  ['ALUNO_2', 'Autor'],
  ['ALUNO_3', 'Autor'],
  ['ORIENTADOR', 'Orientador'],
  ['EXAMINADOR_2', 'Examinador'],
  ['EXAMINADOR_3', 'Examinador'],
  ['COORIENTADOR', 'Coorientador'],
] as const;

export function RegistrationReview({ fields, valueFor, findings = [], institutionName = DEFAULT_INSTALLATION_PROFILE.institutionName, contactVerification }: {
  fields: RegistrationQuestion[];
  valueFor: (field: RegistrationQuestion) => string;
  findings?: RegistrationFinding[];
  institutionName?: string;
  contactVerification?: {
    checks: RegistrationContactChecks;
    ownerEmail: string;
    disabled: boolean;
    request: (field:RegistrationContactField,email:string)=>void;
    refresh: ()=>void;
  };
}) {
  const values = new Map(fields.map(field => [field.fieldKey, valueFor(field)]));
  const value = (key: string) => values.get(key) || '';
  const participants = PARTICIPANTS.filter(([prefix]) => value(`${prefix}_NOME`));
  // The participants already show the author list. Repeating both branching questions is ambiguous.
  const processFields = fields.filter(field => !['TEM_ALUNO_2','TEM_ALUNO_3'].includes(field.fieldKey) && !PERSON_FIELD.test(field.fieldKey) && !isActiveFacultyField(field.fieldKey) && !isRegistrationIdentifierField(field.fieldKey, field.label) && valueFor(field) !== '');
  const processColumns = [0, 1].map(column => processFields.filter((_, index) => index % 2 === column)).filter(column => column.length > 0);

  return <section className="space-y-3" aria-labelledby="document-identification-title">
    <div className="portal-registration-review-data portal-card p-3">
      <h2 id="document-identification-title" className="mb-2 font-bold">Conferência dos dados</h2>
      <div className="portal-registration-review-columns">
        {processColumns.map((column, index) => <div key={index} className="portal-members-table-scroll" role="region" aria-label={`Conferência dos dados — caixa ${index + 1}`} tabIndex={0}>
          <table className="portal-members-table portal-registration-review-table" aria-label={`Conferência dos dados — caixa ${index + 1}`}>
            <colgroup><col style={{width:'42%'}}/><col style={{width:'58%'}}/></colgroup>
            <thead><tr><th scope="col">Campo</th><th scope="col">Informação</th></tr></thead>
            <tbody>{column.map(field => <tr key={field.fieldKey}><th scope="row">{field.label}</th><td>{valueFor(field)}</td></tr>)}</tbody>
          </table>
        </div>)}
      </div>
    </div>
    <div className="portal-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Dados dos participantes</h2>
        {contactVerification&&Object.keys(contactVerification.checks).length>0&&<button type="button" className="portal-action" disabled={contactVerification.disabled} onClick={contactVerification.refresh}>Atualizar confirmações</button>}
      </div>
      <div className="portal-members-table-scroll" role="region" aria-label="Conferência dos participantes com rolagem horizontal" tabIndex={0}>
        <table className="portal-members-table portal-registration-review-table" aria-label="Conferência dos participantes">
          <colgroup><col style={{width:'35%'}}/><col style={{width:'35%'}}/><col style={{width:'30%'}}/></colgroup>
          <thead><tr>{['Participante', 'E-mail', 'Dados institucionais'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{participants.map(([prefix, role]) => {
            const field = `${prefix}_EMAIL` as RegistrationContactField;
            const email = value(field);
            const faculty = value(`${prefix}_DOCENTE_ATIVO`);
            const loginAddress = email.trim().toLowerCase()===contactVerification?.ownerEmail.trim().toLowerCase();
            const check = contactVerification?.checks[field];
            const status = loginAddress?'E-mail do acesso':contactCheckLabel(check,email);
            const canSend = !loginAddress && status!=='E-mail confirmado' && status!=='Aguardando confirmação' && isEmailHeaderAddress(email);
            return <tr key={prefix}>
            <th scope="row"><span className="block font-normal">{role}</span><strong className="block text-[var(--portal-text-dark)]">{value(`${prefix}_NOME`)}</strong></th>
            <td>{email || '—'}{contactVerification&&email&&<div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-xs" role="status">{status}</span>
              {canSend&&<button type="button" className="text-xs font-semibold underline disabled:opacity-50" aria-label={`Enviar link de confirmação para ${value(`${prefix}_NOME`)}`} disabled={contactVerification.disabled} onClick={()=>contactVerification.request(field,email)}>Enviar link</button>}
            </div>}</td>
            <td>{[value(`${prefix}_TRATAMENTO`), value(`${prefix}_TITULACAO`)].filter(Boolean).length > 0 && <span className="block">{[value(`${prefix}_TRATAMENTO`), value(`${prefix}_TITULACAO`)].filter(Boolean).join(' · ')}</span>}<span className="block">{displayParticipantInstitution(prefix === 'ORIENTADOR' ? institutionName : value(`${prefix}_INSTITUICAO`) || (prefix.startsWith('ALUNO_') ? 'UFES' : '—'))}</span>{faculty&&<span className="block text-xs">{faculty==='Sim'?'Docente em atividade na instituição':'Sem vínculo docente ativo'}</span>}</td>
          </tr>;})}</tbody>
        </table>
      </div>
    </div>
    {findings.length > 0 && <aside className="portal-instruction portal-registration-review-findings p-3" role="alert" aria-labelledby="registration-findings-title">
      <h2 id="registration-findings-title" className="mb-2 font-bold">Confira antes de gerar os documentos</h2>
      <div className="portal-members-table-scroll" role="region" aria-label="Dados para conferir com rolagem horizontal" tabIndex={0}>
        <table className="portal-members-table portal-registration-review-table" aria-label="Dados para conferir">
          <colgroup><col style={{width:'25%'}}/><col style={{width:'75%'}}/></colgroup>
          <thead><tr><th scope="col">Campo</th><th scope="col">O que conferir</th></tr></thead>
          <tbody>{findings.map((item, index) => <tr key={`${item.fieldKey}-${index}`}><th scope="row">{registrationParticipantLabel(item.fieldKey)}</th><td>{item.message}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="mt-2 text-sm">Volte à etapa correspondente para corrigir. E-mails repetidos impedem o envio do cadastro.</p>
    </aside>}
  </section>;
}
