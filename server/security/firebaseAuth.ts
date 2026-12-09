import type { NextFunction, Request, Response } from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { normalizeEmail } from '../../src/utils/formatters';

export interface PortalIdentity {
  sessionId: string;
  uid: string;
  email: string;
  emailVerified: boolean;
  authTime: number;
  issuedAt: number;
  expiresAt: number;
  isDemo: boolean;
  method: 'EMAIL_OTP' | 'GOOGLE_SIGN_IN' | 'GOOGLE_BOOTSTRAP' | 'DEVELOPMENT_DEMO';
}

const LEGACY_COOKIE_NAME = 'portal_tcc_session';
export const SESSION_IDLE_TTL_SECONDS = 3 * 60 * 60;
export const SESSION_ABSOLUTE_TTL_SECONDS = 12 * 60 * 60;
const secureRuntime = () => process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const demoAuthenticationEnabled = (req: Request) => !secureRuntime()
  && process.env.PORTAL_ALLOW_INSECURE_DEMO_AUTH === 'true'
  && (!process.env.PORTAL_PERSISTENCE_PROVIDER || process.env.PORTAL_PERSISTENCE_PROVIDER === 'local_file')
  && !process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY
  && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress || '');
const cookieName = () => secureRuntime() ? '__Host-portal_tcc_session' : LEGACY_COOKIE_NAME;

function sessionSecret(): string {
  return String(process.env.PORTAL_SESSION_SECRET || '').trim();
}

export function getPortalSessionRuntimeStatus() {
  const secretConfigured = sessionSecret().length >= 32;
  const distinctFromOtp = process.env.NODE_ENV !== 'production'
    || !process.env.PORTAL_OTP_PEPPER
    || sessionSecret() !== String(process.env.PORTAL_OTP_PEPPER).trim();
  const distinctFromGoogleOAuth = process.env.NODE_ENV !== 'production'
    || !process.env.GOOGLE_OAUTH_STATE_SECRET
    || sessionSecret() !== String(process.env.GOOGLE_OAUTH_STATE_SECRET).trim();
  const distinctFromSensitiveSecrets = process.env.NODE_ENV !== 'production' || ![
    process.env.PORTAL_SECRET_ENCRYPTION_KEY,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY_V2,
    process.env.PORTAL_VERIFICATION_SECRET,
    process.env.PORTAL_UPLOAD_BINDING_SECRET,
    process.env.PORTAL_SECURITY_WEBHOOK_SECRET,
    process.env.ASTEN_SESSION_ENCRYPTION_KEY,
    process.env.ASTEN_WEBHOOK_SECRET,
    process.env.CRON_SECRET
  ].map((value) => String(value || '').trim()).filter(Boolean).includes(sessionSecret());
  return {
    configured: secretConfigured && distinctFromOtp && distinctFromGoogleOAuth && distinctFromSensitiveSecrets,
    secretConfigured,
    distinctFromOtp,
    distinctFromGoogleOAuth,
    distinctFromSensitiveSecrets
  } as const;
}

export function assertPortalSessionConfigured(): void {
  const status = getPortalSessionRuntimeStatus();
  if (!status.secretConfigured) throw new Error('PORTAL_SESSION_SECRET precisa ter pelo menos 32 caracteres.');
  if (!status.distinctFromOtp || !status.distinctFromGoogleOAuth || !status.distinctFromSensitiveSecrets) {
    throw new Error('PORTAL_SESSION_SECRET deve ser exclusivo e diferente dos demais segredos em produção.');
  }
}

function encodeSession(identity: PortalIdentity): string {
  assertPortalSessionConfigured();
  const payload = Buffer.from(JSON.stringify(identity), 'utf8').toString('base64url');
  const signature = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function decodeSession(value: string): PortalIdentity {
  assertPortalSessionConfigured();
  const [payload, suppliedSignature] = String(value || '').split('.');
  if (!payload || !suppliedSignature) throw new Error('Sessão inválida.');
  const expected = createHmac('sha256', sessionSecret()).update(payload).digest();
  const received = Buffer.from(suppliedSignature, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error('Sessão adulterada.');
  const identity = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as PortalIdentity;
  const now = Math.floor(Date.now() / 1000);
  const validMethod = ['EMAIL_OTP', 'GOOGLE_SIGN_IN', 'GOOGLE_BOOTSTRAP', 'DEVELOPMENT_DEMO'].includes(String(identity?.method || ''));
  const absoluteExpiry = Number(identity?.issuedAt || 0) + SESSION_ABSOLUTE_TTL_SECONDS;
  if (
    !identity?.email
    || !identity.uid
    || identity.emailVerified !== true
    || !validMethod
    || !Number.isSafeInteger(identity.issuedAt)
    || !Number.isSafeInteger(identity.authTime)
    || !Number.isSafeInteger(identity.expiresAt)
    || identity.expiresAt <= now
    || identity.issuedAt > now + 60
    || identity.authTime > now + 60
    || identity.authTime < identity.issuedAt - 60
    || absoluteExpiry <= now
    || identity.expiresAt > absoluteExpiry
  ) {
    throw new Error('Sessão expirada.');
  }
  if (!identity.sessionId || !/^[A-Za-z0-9_-]{20,100}$/.test(identity.sessionId)) throw new Error('Sessão sem identificador seguro.');
  const normalizedEmail = normalizeEmail(identity.email);
  const isDemoIdentity = identity.method === 'DEVELOPMENT_DEMO';
  if (!normalizedEmail || identity.isDemo !== isDemoIdentity) throw new Error('Sessão inválida.');
  const expectedUid = isDemoIdentity ? `demo:${normalizedEmail}` : `email:${normalizedEmail}`;
  if (identity.uid !== expectedUid) throw new Error('Sessão inválida.');
  return { ...identity, email: normalizedEmail };
}

function parseCookies(req: Request): Record<string, string> {
  const header = String(req.headers.cookie || '');
  return Object.fromEntries(header.split(';').flatMap((part) => {
    const index = part.indexOf('=');
    if (index < 1) return [];
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { return [[key, decodeURIComponent(value)]]; } catch { return [[key, value]]; }
  }));
}

function demoIdentity(req: Request): PortalIdentity | null {
  if (!demoAuthenticationEnabled(req)) return null;
  const email = normalizeEmail(String(req.headers['x-demo-user-email'] || ''));
  if (!email) return null;
  const now = Math.floor(Date.now() / 1000);
  return {
    sessionId: `demo_${randomBytes(18).toString('base64url')}`, uid: `demo:${email}`, email, emailVerified: true, authTime: now, issuedAt: now,
    expiresAt: now + 3600, isDemo: true, method: 'DEVELOPMENT_DEMO'
  };
}

function writePortalSessionCookie(res: Response, identity: PortalIdentity): void {
  const token = encodeSession(identity);
  const secure = secureRuntime();
  const now = Math.floor(Date.now() / 1000);
  const maxAge = Math.max(0, Math.min(SESSION_IDLE_TTL_SECONDS, identity.expiresAt - now));
  res.setHeader('Set-Cookie', [
    `${cookieName()}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax',
    secure ? 'Secure' : '', 'Priority=High', `Max-Age=${maxAge}`
  ].filter(Boolean).join('; '));
}

function refreshPortalIdentity(identity: PortalIdentity): PortalIdentity {
  const now = Math.floor(Date.now() / 1000);
  const absoluteExpiry = identity.issuedAt + SESSION_ABSOLUTE_TTL_SECONDS;
  return { ...identity, expiresAt: Math.min(now + SESSION_IDLE_TTL_SECONDS, absoluteExpiry) };
}

function shouldRefreshForUserActivity(req: Request): boolean {
  if (req.method.toUpperCase() !== 'GET') return false;
  const requestPath = String(req.originalUrl || req.url || '').split('?')[0];
  return requestPath === '/api/me' || req.path === '/me';
}

export function createPortalIdentity(email: string, method: PortalIdentity['method'] = 'EMAIL_OTP'): PortalIdentity {
  const normalized = normalizeEmail(email);
  const now = Math.floor(Date.now() / 1000);
  return {
    sessionId: randomBytes(24).toString('base64url'), uid: `email:${normalized}`, email: normalized, emailVerified: true, authTime: now,
    issuedAt: now, expiresAt: now + SESSION_IDLE_TTL_SECONDS, isDemo: false, method
  };
}

export function setPortalSessionCookie(res: Response, email: string, method: PortalIdentity['method'] = 'EMAIL_OTP'): PortalIdentity {
  const identity = createPortalIdentity(email, method);
  writePortalSessionCookie(res, identity);
  return identity;
}

export function clearPortalSessionCookie(res: Response): void {
  const secure = secureRuntime();
  const expired = (name: string) => [
    `${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', secure ? 'Secure' : '', 'Max-Age=0'
  ].filter(Boolean).join('; ');
  res.setHeader('Set-Cookie', Array.from(new Set([cookieName(), LEGACY_COOKIE_NAME])).map(expired));
}

export async function attachPortalIdentity(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req);
    const token = cookies[cookieName()];
    let identity = token ? decodeSession(token) : demoIdentity(req);
    if (identity?.isDemo && !demoAuthenticationEnabled(req)) throw new Error('Sessão inválida.');
    if (token && identity && !identity.isDemo && shouldRefreshForUserActivity(req)) {
      identity = refreshPortalIdentity(identity);
      writePortalSessionCookie(res, identity);
    }
    (req as any).portalIdentity = identity;
  } catch (error) {
    (req as any).portalIdentity = null;
    (req as any).portalAuthError = error instanceof Error ? error.message : 'Sessão inválida.';
  }
  next();
}

export function getPortalIdentity(req: Request): PortalIdentity | null { return (req as any).portalIdentity || null; }

export function requireAuthenticated(req: Request, res: Response, next: NextFunction) {
  if (!getPortalIdentity(req)) {
    return res.status(401).json({
      error: (req as any).portalAuthError || 'Informe seu e-mail e o código de acesso.',
      code: 'AUTHENTICATION_REQUIRED'
    });
  }
  next();
}

export function hasRecentAuthentication(identity: PortalIdentity, maxAgeSeconds = 600): boolean {
  return identity.isDemo || Math.floor(Date.now() / 1000) - identity.authTime <= maxAgeSeconds;
}

const accountViewCookie = () => secureRuntime() ? '__Host-portal_tcc_view' : 'portal_tcc_view';
const accountViewSession = (identity: PortalIdentity) => identity.isDemo ? identity.uid : identity.sessionId;
const accountViewMac = (payload: string) => createHmac('sha256', sessionSecret()).update('account-view:').update(payload).digest();

export function writeAccountViewCookie(res: Response, identity: PortalIdentity | null, email: string | null) {
  const name = accountViewCookie();
  const common = { httpOnly: true, secure: secureRuntime(), sameSite: 'strict' as const, path: '/' };
  if (!email) { res.clearCookie(name, common); return; }
  if (!identity || sessionSecret().length < 32) throw new Error('A visualização de contas exige uma sessão segura.');
  const ttl = SESSION_ABSOLUTE_TTL_SECONDS * 1000;
  const payload = Buffer.from(JSON.stringify({ email, session: accountViewSession(identity), expires: Date.now() + ttl })).toString('base64url');
  res.cookie(name, `${payload}.${accountViewMac(payload).toString('base64url')}`, { ...common, maxAge: ttl });
}

/** undefined means normal session. null means a present token that must fail closed. */
export function readAccountViewCookie(req: Request, identity: PortalIdentity | null): string | null | undefined {
  const token = parseCookies(req)[accountViewCookie()];
  if (!token) return undefined;
  if (!identity || sessionSecret().length < 32 || token.length > 1024) return null;
  try {
    const [payload, proof, extra] = token.split('.');
    if (!payload || !proof || extra !== undefined) return null;
    const mac = Buffer.from(proof, 'base64url'), expected = accountViewMac(payload);
    if (mac.length !== expected.length || !timingSafeEqual(mac, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.session !== accountViewSession(identity) || data.expires <= Date.now() || typeof data.email !== 'string') return null;
    return data.email;
  } catch { return null; }
}

// Admission priority is granted only with a valid signed session. The
// request still needs the database-backed revocation and ACL checks.
export function hasSignedPortalSession(req: Request): boolean {
  const token = parseCookies(req)[cookieName()];
  if (!token) return false;
  try { return Boolean(decodeSession(token)); }
  catch { return false; }
}

/** Only a signed view bound to a valid session can request the historical access projection. */
export function hasAuthenticatedAccountView(req: Request): boolean {
  const cookies = parseCookies(req);
  if (!cookies[accountViewCookie()] || !cookies[cookieName()]) return false;
  try { return Boolean(readAccountViewCookie(req, decodeSession(cookies[cookieName()]))); }
  catch { return false; }
}
