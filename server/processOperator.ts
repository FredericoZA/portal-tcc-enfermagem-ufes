import type { Response } from 'express';
import type { AuditLog } from '../src/types';

export function processOperator(res: Pick<Response, 'locals'>, email: string, roles: AuditLog['actorRoles'] = []) {
  const masterEmail = res.locals.accountView?.masterEmail as string | undefined;
  if (!masterEmail) {
    const linkedLoginEmail = res.locals.linkedLoginEmail as string | undefined;
    return { email, roles, context: linkedLoginEmail ? { linkedLoginEmail } : {} };
  }

  return {
    email: masterEmail,
    roles: ['MASTER_ADMIN'] as AuditLog['actorRoles'],
    context: { viewedAccountEmail: email },
  };
}
