import type { Express, Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { recordedRestriction } from '../src/utils/publicationRestriction';
import { DocumentModelError } from '../src/utils/documentModelErrors';
import { safeRepositorySignatureError } from './workflow/automaticRepositorySignatureRecovery';
import { randomUUID } from 'node:crypto';
import type { AuditLog, ProcessData, SignatureJob } from '../src/types';
import {
  authorMayChangePublication,
  beginPublicationChoice,
  finishPublicationRevocation,
  publicationChoiceView,
} from './workflow/publicationChoice';

interface Ports {
  authenticate: RequestHandler;
  limit?: RequestHandler;
  email: (req: Request) => string | undefined;
  process: (id: string) => ProcessData | undefined;
  master?: (email: string) => boolean;
  operator?: (res: Response, email: string, roles: AuditLog['actorRoles']) => {
    email: string;
    roles: AuditLog['actorRoles'];
    context: { viewedAccountEmail?: string };
  };
  access: (email: string, p: ProcessData) => boolean;
  replace: (p: ProcessData) => void;
  validateChoice?: (p: ProcessData) => void;
  declaration?: (p: ProcessData) => Promise<Buffer>;
  jobs: () => SignatureJob[];
  audit: (log: AuditLog) => void;
  persist: () => Promise<void>;
  revoke: (ids: string[]) => Promise<void>;
  destroyPreviousTerms: (p: ProcessData) => Promise<void>;
  term: (p: ProcessData, email: string) => Promise<void>;
}
export function installPublicationChoiceRoutes(app: Pick<Express, 'get' | 'post'>, ports: Ports) {
  const running = new Set<string>();
  // Reads and PDF generation must not exhaust the author's separate amendment quota.
  const readOptions = {
    windowMs: 60_000,
    standardHeaders: 'draft-8' as const,
    legacyHeaders: false,
    keyGenerator: (req: Request) => ports.email(req) || ipKeyGenerator(req.ip || ''),
  };
  const acting = (res: Response, email: string) => {
    const roles: AuditLog['actorRoles'] = ports.master?.(email) ? ['MASTER_ADMIN'] : ['STUDENT'];
    return ports.operator?.(res,email,roles) ?? {email,roles,context:{}};
  };
  const publicationView = (p: ProcessData, operator: ReturnType<typeof acting>) =>
    publicationChoiceView(p,operator.email,operator.roles.includes('MASTER_ADMIN'),ports.jobs());
  const resolve = (req: Request, res: Response) => {
    const email = ports.email(req);
    const p = ports.process(String(req.params.id));
    return {
      email,
      p,
      allowed: Boolean(
        email && p && !acting(res,email).context.viewedAccountEmail && authorMayChangePublication(p, email, ports.access(email, p), ports.master?.(email)),
      ),
    };
  };
  app.get('/api/processes/:id/publication-choice', ports.authenticate, rateLimit({ ...readOptions, limit: 60 }), (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const { email, p, allowed } = resolve(req,res);
    if (!email) return res.status(401).json({ error: 'Entre no Portal para continuar.' });
    if (!p || !allowed)
      return res.status(404).json({ error: 'Solicitação não disponível para este usuário.' });
    return res.json(publicationView(p,acting(res,email)));
  });
  app.get('/api/processes/:id/publication-choice/:requestId/declaration', ports.authenticate, rateLimit({ ...readOptions, limit: 10 }), async (req, res) => {
    res.setHeader('Cache-Control','private, no-store');
    const {p,allowed} = resolve(req,res);
    const change = p?.acervo?.publicationChange;
    if (!allowed || !p || !ports.declaration || !change || change.id !== req.params.requestId ||
        change.revision !== p.dataRevision || !recordedRestriction(change)) return res.sendStatus(404);
    const pdf = await ports.declaration(p);
    if (ports.process(p.id)?.acervo?.publicationChange?.id !== change.id) return res.sendStatus(409);
    res.attachment('declaracao-publicacao-'+p.protocolo.replace(/[^A-Za-z0-9-]+/g,'')+'.pdf');
    return res.type('application/pdf').send(pdf);
  });
  app.post(
    '/api/processes/:id/publication-choice/edit',
    ports.authenticate,
    ...(ports.limit ? [ports.limit] : []),
    async (req, res) => {
      res.setHeader('Cache-Control', 'private, no-store');
      const { email, p: initial, allowed } = resolve(req,res);
      if (!email || !initial || !allowed)
        return res.status(404).json({ error: 'Solicitação não disponível para este usuário.' });
      if (running.has(initial.id) || req.body?.expectedRevision !== initial.dataRevision)
        return res.status(409).json({ error: 'Atualize os dados antes de substituir o arquivo.' });
      const operator=acting(res,email);
      if (initial.acervo.publicationChange?.status === 'EDITING')
        return res.json(publicationView(initial,operator));
      running.add(initial.id);
      try {
        const current = publicationView(initial,operator);
        const p = beginPublicationChoice(
          initial,
          current,
          ports.jobs(),
          operator.email,
          `publication-${randomUUID()}`,
          new Date().toISOString(),
          true,
          operator.roles.includes('MASTER_ADMIN'),
        );
        ports.replace(p);
        ports.audit({
          id: `log-${randomUUID()}`,
          processId: p.id,
          actorEmail: operator.email,
          actorRoles: operator.roles,
          action: 'PUBLICACAO_ARQUIVOS_EDICAO_INICIADA',
          entityType: 'publication',
          entityId: p.acervo.publicationChange!.id,
          ...(Object.keys(operator.context).length ? {after:operator.context} : {}),
          timestamp: p.updatedAt,
        });
        await ports.persist();
        await ports.revoke(p.acervo.publicationChange!.revokeFileIds);
        p.acervo.publicationChange!.status = 'EDITING';
        await ports.persist();
        return res.json(publicationView(p,operator));
      } catch {
        return res
          .status(503)
          .json({
            error:
              'Não foi possível preparar a substituição. Os arquivos permanecem bloqueados no Portal até a conferência do Drive.',
          });
      } finally {
        running.delete(initial.id);
      }
    },
  );
  app.post(
    '/api/processes/:id/publication-choice',
    ports.authenticate,
    ...(ports.limit ? [ports.limit] : []),
    async (req, res) => {
      res.setHeader('Cache-Control', 'private, no-store');
      const { email, p: initial, allowed } = resolve(req,res);
      if (!email) return res.status(401).json({ error: 'Entre no Portal para continuar.' });
      if (!initial || !allowed)
        return res.status(404).json({ error: 'Solicitação não disponível para este usuário.' });
      if (running.has(initial.id))
        return res
          .status(409)
          .json({ error: 'A solicitação está sendo processada. Atualize a situação antes de repetir.' });
      if (req.body?.confirmed !== true || req.body?.expectedRevision !== initial.dataRevision)
        return res.status(409).json({ error: 'Confira a escolha e atualize os dados antes de confirmar.' });
      const operator=acting(res,email);
      const administrative=operator.roles.includes('MASTER_ADMIN');
      const current = initial.acervo?.publicationChange;
      const retry =
        typeof req.body?.requestId === 'string' &&
        current?.id === req.body.requestId &&
        (current.requestedBy === operator.email || administrative) &&
        current.status !== 'COMPLETED' && current.status !== 'EDITING';
      if (req.body?.requestId && !retry)
        return res.status(409).json({ error: 'Esta solicitação não está mais pendente para este usuário.' });
      if (retry && (['publishFullWork','publishExpandedAbstract','publicationNotBefore'] as const)
        .some(key => Object.hasOwn(req.body,key) && req.body[key] !== current[key]))
        return res.status(409).json({error:'A escolha mudou. Confira os arquivos e confirme a nova solicitação.'});
      let p = initial;
      running.add(p.id);
      try {
        if (!retry) {
          try {
            p = beginPublicationChoice(
              p,
              {
                publishFullWork: req.body.publishFullWork,
                publishExpandedAbstract: req.body.publishExpandedAbstract,
                ...(req.body.publicationNotBefore!==undefined?{publicationNotBefore:req.body.publicationNotBefore}:{}),
              },
              ports.jobs(),
              operator.email,
              `publication-${randomUUID()}`,
              new Date().toISOString(),
              false,
              administrative,
            );
            ports.validateChoice?.(p);
          } catch (error) {
            return res
              .status(400)
              .json({ error: error instanceof Error ? error.message : 'Escolha inválida.' });
          }
          ports.replace(p);
          ports.audit({
            id: `log-${randomUUID()}`,
            processId: p.id,
            actorEmail: operator.email,
            actorRoles: operator.roles,
            action: 'ALTERACAO_PUBLICACAO_SOLICITADA',
            entityType: 'publication',
            entityId: p.acervo!.publicationChange!.id,
            timestamp: p.updatedAt,
            after: {
              previouslyPublic: p.acervo!.publicationChange!.previouslyPublic,
              publishFullWork: req.body.publishFullWork,
              publishExpandedAbstract: req.body.publishExpandedAbstract,
              ...(p.acervo!.publicationChange!.publicationNotBefore?{publicationNotBefore:p.acervo!.publicationChange!.publicationNotBefore}:{}),
              ...operator.context,
            },
          });
          await ports.persist();
        }
        const request = p.acervo!.publicationChange!;
        if (request.revision !== p.dataRevision) return res.status(409).json({error:'A solicitação mudou. Atualize o TCC.'});
        if (request.status === 'REVOKING_DRIVE') {
          try {
            await ports.revoke(request.revokeFileIds);
          } catch {
            request.lastError =
              'Os arquivos estão bloqueados no Portal. A retirada do acesso público no Drive aguarda conclusão.';
            await ports.persist();
            return res.status(202).json(publicationView(p,operator));
          }
          try {
            await ports.destroyPreviousTerms(p);
            request.previousTermsDestroyedAt = new Date().toISOString();
          } catch {
            request.lastError = 'O acesso público foi retirado. A exclusão do termo anterior na Asten ou no Drive ainda não foi confirmada. Nenhum novo termo foi enviado.';
            await ports.persist();
            return res.status(202).json(publicationView(p,operator));
          }
          finishPublicationRevocation(p, new Date().toISOString());
          await ports.persist();
        }
        if (request.status === 'AWAITING_SIGNATURE') {
          try {
            await ports.term(p, operator.email);
            request.lastError = undefined;
          } catch (error) {
            request.lastError = error instanceof DocumentModelError ? safeRepositorySignatureError(error).lastError :
              (error as { code?: string })?.code === 'LEGACY_PUBLICATION_SCOPE_RESTRICTED'
                ? 'Este PDF não consta no conjunto histórico autorizado. A publicação permanece privada.'
                : (error as { code?: string })?.code === 'PUBLICATION_CONTACTS_UNVERIFIED'
                ? 'A publicação permanece restrita. O Master precisa confirmar os contatos de todos os autores e do orientador antes da assinatura do novo termo.'
                : 'A escolha foi registrada. A assinatura do novo termo ou a sincronização no Drive aguarda conclusão.';
          }
          await ports.persist();
        }
        return res.status(request.status === 'COMPLETED' ? 200 : 202).json(publicationView(p,operator));
      } catch {
        return res.status(503).json({
          error: 'Não foi possível confirmar a solicitação. Atualize a situação antes de tentar novamente.',
        });
      } finally {
        running.delete(initial.id);
      }
    },
  );
}
