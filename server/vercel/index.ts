import type { Request, Response } from 'express';
import { admitPortalRequest } from '../security/requestAdmission';
import { getSupabaseRuntimeStatus, loadPortalRepositorySnapshot, publicPortalRevisionToken, readPortalRuntimeRevision } from '../integrations/supabase';
import { createPublicRepositoryHandler, createPublicRepositoryReader } from '../publicRepositoryData';

type StartupFailure = { code: string; message: string; missingGroups?: string[]; runtimeSignal?: string };
type StartupStage = 'IMPORT_SERVER' | 'CREATE_APP';
type StartupState = { app: ((req: Request, res: Response) => unknown) | null; error: unknown; stage?: StartupStage };

function configured(name: string, minLength = 1): boolean {
  return String(process.env[name] || '').trim().length >= minLength;
}

function deployedCommit(): string {
  return String(process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || process.env.PORTAL_GIT_COMMIT || '').trim();
}

function productionPreflight(): StartupFailure | null {
  if (!process.env.VERCEL && process.env.NODE_ENV !== 'production') return null;

  const missing: string[] = [];
  if (!configured('PORTAL_BOOTSTRAP_MASTER_EMAIL')) missing.push('MASTER');
  if (!configured('SUPABASE_URL') || process.env.PORTAL_PERSISTENCE_PROVIDER !== 'supabase') missing.push('SUPABASE_BASE');
  if (!configured('SUPABASE_SECRET_KEY') && !configured('SUPABASE_SERVICE_ROLE_KEY')) missing.push('SUPABASE_SERVER_KEY');
  if (!configured('PORTAL_SESSION_SECRET', 32)) missing.push('SESSION');
  if (!configured('PORTAL_OTP_PEPPER', 32)) missing.push('OTP');
  if (!configured('PORTAL_SECRET_ENCRYPTION_KEY', 32)) missing.push('SECRET_STORE');
  if (!configured('PORTAL_UPLOAD_BINDING_SECRET', 32) || !configured('SUPABASE_SECURE_FILES_BUCKET')) missing.push('FILE_TRANSPORT');
  if (!configured('CRON_SECRET', 32)) missing.push('CRON');
  if (!configured('PORTAL_VERIFICATION_SECRET', 32)) missing.push('DOCUMENT_VERIFICATION');
  if (!configured('GOOGLE_OAUTH_CLIENT_ID') || !configured('GOOGLE_OAUTH_CLIENT_SECRET')) missing.push('GOOGLE_OAUTH_CLIENT');
  if (!configured('GOOGLE_OAUTH_STATE_SECRET', 32)) missing.push('GOOGLE_OAUTH_STATE');

  const exclusives = [
    'PORTAL_SESSION_SECRET', 'PORTAL_OTP_PEPPER', 'GOOGLE_OAUTH_STATE_SECRET',
    'PORTAL_SECRET_ENCRYPTION_KEY', 'PORTAL_SECRET_ENCRYPTION_KEY_V2',
    'PORTAL_VERIFICATION_SECRET', 'PORTAL_UPLOAD_BINDING_SECRET', 'PORTAL_SECURITY_WEBHOOK_SECRET',
    'ASTEN_SESSION_ENCRYPTION_KEY', 'ASTEN_WEBHOOK_SECRET', 'CRON_SECRET'
  ].map((name) => [name, String(process.env[name] || '').trim()] as const).filter(([, value]) => value);
  const seen = new Set<string>();
  if (exclusives.some(([, value]) => seen.has(value) || !seen.add(value))) missing.push('SECRET_SEPARATION');

  const unique = [...new Set(missing)];
  return unique.length ? {
    code: 'PRODUCTION_CONFIGURATION_REQUIRED',
    message: 'A produção ainda precisa de configuração segura antes de iniciar.',
    missingGroups: unique
  } : null;
}

function runtimeSignal(error: unknown): string {
  const candidate = typeof error === 'object' && error ? String((error as { code?: unknown }).code || '') : '';
  if (/^[A-Z0-9_]{2,64}$/.test(candidate)) return candidate;
  if (error instanceof Error && /^[A-Za-z]{2,40}Error$/.test(error.name)) return error.name.toUpperCase();
  return 'UNKNOWN';
}

function safeStartupLog(stage: StartupStage, error: unknown): void {
  const name = error instanceof Error && /^[A-Za-z0-9_.-]{1,64}$/.test(error.name) ? error.name : 'Error';
  console.error('[Startup] Falha ao inicializar o Portal TCC.', JSON.stringify({ stage, name, code: classifyStartupFailure(error, stage).code, signal: runtimeSignal(error) }));
}

function classifyStartupFailure(error: unknown, stage?: StartupStage): StartupFailure {
  const detail = error instanceof Error ? error.message : String(error || '');
  const signal = runtimeSignal(error);
  if (stage === 'IMPORT_SERVER') {
    if (['ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND'].includes(signal) || /cannot find (module|package)/i.test(detail)) return { code: 'SERVER_MODULE_NOT_FOUND_ERROR', message: 'Uma dependência do servidor não foi empacotada corretamente para o runtime da Vercel.', runtimeSignal: signal };
    if (['EROFS','EACCES','EPERM'].includes(signal)) return { code: 'SERVER_FILESYSTEM_ERROR', message: 'O servidor tentou acessar uma área do sistema de arquivos indisponível no runtime da Vercel.', runtimeSignal: signal };
    if (/require is not defined|must use import|esm/i.test(detail)) return { code: 'SERVER_MODULE_FORMAT_ERROR', message: 'Há incompatibilidade de formato de módulo no pacote executado pela Vercel.', runtimeSignal: signal };
    return { code: 'SERVER_IMPORT_ERROR', message: 'O módulo principal do Portal não conseguiu ser carregado no runtime de produção.', runtimeSignal: signal };
  }
  if (detail.includes('PORTAL_BOOTSTRAP_MASTER_EMAIL')) return { code: 'MASTER_EMAIL_REQUIRED', message: 'A identidade inicial de administração ainda não foi configurada.' };
  if (detail.includes('persistência durável do Supabase')) return { code: 'SUPABASE_CONFIGURATION_REQUIRED', message: 'A persistência durável ainda não está configurada.' };
  if (
    detail.includes('Persistência Supabase configurada, mas indisponível') ||
    detail.includes('Falha ao carregar o estado do Supabase') ||
    detail.includes('Falha no commit transacional do Supabase') ||
    detail.includes('O Supabase não confirmou a revisão transacional esperada') ||
    detail.includes('Conflito de concorrência')
  ) return { code: 'SUPABASE_RUNTIME_STATE_ERROR', message: 'O estado operacional do Portal no Supabase ainda não conseguiu ser carregado ou inicializado com segurança.' };
  if (detail.includes('PORTAL_OTP_PEPPER')) return { code: 'OTP_CONFIGURATION_REQUIRED', message: 'A proteção de códigos de acesso ainda não está configurada.' };
  if (detail.includes('PORTAL_SECRET_ENCRYPTION_KEY')) return { code: 'SECRET_STORE_REQUIRED', message: 'O cofre de integrações ainda não está configurado.' };
  if (detail.includes('PORTAL_UPLOAD_BINDING_SECRET')) return { code: 'FILE_TRANSPORT_SECURITY_REQUIRED', message: 'A proteção do transporte privado de arquivos ainda não está configurada.' };
  if (detail.includes('CRON_SECRET')) return { code: 'CRON_SECRET_REQUIRED', message: 'A autenticação da rotina agendada ainda não está configurada.' };
  if (detail.includes('PORTAL_VERIFICATION_SECRET')) return { code: 'VERIFICATION_SECRET_REQUIRED', message: 'A chave de verificação documental ainda não está configurada.' };
  if (detail.includes('GOOGLE_') || detail.toLowerCase().includes('oauth')) return { code: 'GOOGLE_OAUTH_SECURITY_REQUIRED', message: 'A integração Google ainda não passou na verificação de segurança.' };
  if (detail.includes('PORTAL_SESSION_SECRET') || detail.toLowerCase().includes('sessão')) return { code: 'SESSION_SECRET_REQUIRED', message: 'A proteção de sessão ainda não está configurada.' };
  if (signal === 'SUPABASE_CONNECTION_FAILED' || /^SUPABASE_HTTP_\d{3}$/.test(signal)) return { code: 'SUPABASE_CONNECTION_UNAVAILABLE', message: 'A conexão do Portal com o banco está indisponível.' };
  if (signal === 'SUPABASE_CAPABILITY_FAILED' || signal === 'SUPABASE_TABLE_CHECK_FAILED') return { code: 'SUPABASE_SCHEMA_REQUIRED', message: 'O esquema transacional do banco ainda não foi validado.' };
  if (detail.includes('Asten') || detail.includes('ASTEN_')) return { code: 'ASTEN_SECURITY_REQUIRED', message: 'A integração de assinatura ainda não passou na verificação de segurança.' };
  return { code: 'PORTAL_APP_INITIALIZATION_ERROR', message: 'A aplicação foi carregada, mas uma validação interna ainda impede a inicialização segura.', runtimeSignal: signal };
}

let startupPromise: Promise<StartupState> | null = null;
let retryStartupAt = 0;

function startup(isolatedReads: boolean): Promise<StartupState> {
  if (!startupPromise || (retryStartupAt && Date.now() >= retryStartupAt)) {
    retryStartupAt = 0;
    // This handler is emitted at dist/server/vercel/index.cjs. Keep the main
    // application lazy: admission must run before loading or hydrating it.
    startupPromise = Promise.resolve().then(() => require('../server.cjs'))
      .then(async ({ createPortalApp }) => {
        try {
          if (typeof createPortalApp !== 'function') throw Object.assign(new Error('Bundle sem createPortalApp.'), { code: 'PORTAL_SERVER_EXPORT_MISSING' });
          const app = await createPortalApp({ isolatedReads });
          return { app: app as StartupState['app'], error: null };
        } catch (error) {
          safeStartupLog('CREATE_APP', error);
          if (classifyStartupFailure(error, 'CREATE_APP').code === 'SUPABASE_RUNTIME_STATE_ERROR' || runtimeSignal(error).startsWith('SUPABASE_')) {
            retryStartupAt = Date.now() + 10_000;
          }
          return { app: null, error, stage: 'CREATE_APP' as const };
        }
      })
      .catch((error) => {
        safeStartupLog('IMPORT_SERVER', error);
        return { app: null, error, stage: 'IMPORT_SERVER' as const };
      });
  }
  return startupPromise;
}

const publicRepository = createPublicRepositoryHandler(createPublicRepositoryReader({
  durable: () => getSupabaseRuntimeStatus().durablePersistenceReady,
  readRevision: readPortalRuntimeRevision,
  readDurable: () => loadPortalRepositorySnapshot({includeSignatureEvidence:true}),
  readLocal: () => { throw new Error('Catálogo sem fonte durável.'); },
}), true);

function unavailable(res: Response, diagnostic: StartupFailure) {
  const retrySeconds=Math.ceil((retryStartupAt-Date.now())/1000);
  if(retrySeconds>0)res.setHeader('Retry-After',String(retrySeconds));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(503).json({
    status: 'unavailable',
    code: diagnostic.code,
    error: diagnostic.message,
    message: diagnostic.message,
    commit: deployedCommit(),
    ...(diagnostic.missingGroups?.length ? { missingGroups: diagnostic.missingGroups } : {}),
    ...(diagnostic.runtimeSignal ? { runtimeSignal: diagnostic.runtimeSignal } : {})
  });
}

export default async function handler(req: Request, res: Response, isolatedReads = false) {
  if (!admitPortalRequest(req, res)) return;
  const preflight = productionPreflight();
  if (preflight) return unavailable(res, preflight);

  const requestPath = String(req.url || '').split('?')[0];
  if ((req.method === 'GET' || req.method === 'HEAD') && requestPath === '/api/public/repository'
    && getSupabaseRuntimeStatus().durablePersistenceReady) {
    return publicRepository(req, res);
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && requestPath === '/api/public/sync/version'
    && getSupabaseRuntimeStatus().durablePersistenceReady) {
    try {
      const token = await publicPortalRevisionToken();
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=10');
      return res.json({token});
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(503).json({error:'Não foi possível consultar a atualização do portal.'});
    }
  }

  const state = await startup(isolatedReads);
  if (!state.app) return unavailable(res, classifyStartupFailure(state.error, state.stage));

  if (requestPath === '/api/health' || requestPath === '/health') {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ status: 'ok', timestamp: new Date().toISOString(), commit: deployedCommit() });
  }
  return state.app(req, res);
}

// Keep these fast, read-only routes on a separate function instance. The
// application still executes the same session, access and revision checks.
export async function handlePortalRead(req: Request, res: Response) {
  const requestPath = String(req.url || '').split('?')[0];
  const allowed = /^\/api\/(?:me|capabilities|academic-cycles)$/.test(requestPath)
    || /^\/api\/processes\/[^/]+\/(?:detail|documents|verifications|evaluation\/schema|data-review\/schema)$/.test(requestPath);
  if (!allowed || !['GET','HEAD'].includes(req.method)) {
    res.setHeader('Cache-Control','no-store');
    return res.status(404).json({error:'Recurso não encontrado.'});
  }
  return handler(req,res,true);
}
