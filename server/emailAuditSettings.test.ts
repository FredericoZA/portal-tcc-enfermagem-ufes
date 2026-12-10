import test from 'node:test';
import assert from 'node:assert/strict';
import type { GlobalSettings } from '../src/types';
import { emailAuditMailbox, emailAuditTypeForTemplate, isEmailAuditEnabled, sameEmailAuditMailbox, selectedEmailAuditTypes } from '../src/utils/emailAuditSettings';

const settings = (emailConfig?: GlobalSettings['emailConfig'], masterEmail = 'master@example.invalid') => ({ masterEmail, emailConfig });

test('auditoria começa desativada e usa o endereço do Master quando ativada sem destino explícito', () => {
  assert.equal(isEmailAuditEnabled(settings()), false);
  assert.equal(emailAuditMailbox(settings()), undefined);
  assert.equal(emailAuditMailbox(settings({ auditEmailsEnabled: false })), undefined);
  assert.equal(emailAuditMailbox(settings({ auditEmailsEnabled: true }, ' NEW-MASTER@example.invalid ')), 'new-master@example.invalid');
});

test('destino configurado substitui somente cópia de auditoria; inválido explícito não usa endereço antigo', () => {
  assert.equal(emailAuditMailbox(settings({ auditEmailsEnabled: true, auditCopyEmail: ' NEW-AUDIT@example.invalid ' })), 'new-audit@example.invalid');
  for(const auditCopyEmail of ['', 'invalid','one@example.invalid,two@example.invalid','one@example.invalid\r\nBcc:foreign@example.invalid'])assert.equal(emailAuditMailbox(settings({auditEmailsEnabled:true,auditCopyEmail})),undefined);
  assert.equal(emailAuditMailbox(settings({ auditEmailsEnabled: true }, '')), undefined);
  assert.equal(emailAuditMailbox(settings({ auditEmailsEnabled: true }, 'master@example.invalid\r\nBcc:foreign@example.invalid')), undefined);
  assert.equal(isEmailAuditEnabled(settings({ auditEmailsEnabled: 'false' } as unknown as GlobalSettings['emailConfig'])), false);
});

test('instalação replicada só habilita cópia após escolha explícita', () => {
  const replicated = { ...settings(), installationProfile: { installationId: 'other-course' } as GlobalSettings['installationProfile'] };
  assert.equal(isEmailAuditEnabled(replicated), false);
  assert.equal(emailAuditMailbox(replicated), undefined);
  assert.equal(emailAuditMailbox({ ...replicated, emailConfig: { auditEmailsEnabled: true } }), 'master@example.invalid');
});

test('tipos selecionados limitam as cópias e configuração antiga não inclui avisos de acesso',()=>{
  const legacy=settings({auditEmailsEnabled:true});
  assert.ok(selectedEmailAuditTypes(legacy).includes('signed-minutes'));
  assert.equal(emailAuditMailbox(legacy,'access-code'),undefined);
  const selective=settings({auditEmailsEnabled:true,auditEmailTypes:['committee-invitation','access-code']});
  assert.equal(emailAuditMailbox(selective,emailAuditTypeForTemplate('email-convite')),'master@example.invalid');
  assert.equal(emailAuditMailbox(selective,emailAuditTypeForTemplate('email-entrega-repositorio')),undefined);
  assert.equal(emailAuditMailbox(selective,emailAuditTypeForTemplate('email-conclusao')),undefined);
  assert.equal(emailAuditMailbox(selective,'access-code'),'master@example.invalid');
  assert.equal(emailAuditMailbox(settings({auditEmailsEnabled:true,auditEmailTypes:[]}),'other'),undefined);
});

test('alias do Gmail identifica a mesma caixa, com nome exato para endereços institucionais',()=>{
  assert.ok(sameEmailAuditMailbox('tcc.fixture+master@Gmail.com','tccfixture@googlemail.com'));
  assert.equal(sameEmailAuditMailbox('teste+audit@ufes.br','teste@ufes.br'),false);
});
