import type { Request, Response } from 'express';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { normalizeEmail } from '../../src/utils/formatters';
import { sendGmailMessage } from '../integrations/googleWorkspace';

interface OtpChallenge {
  id: string;
  email: string;
  code_hash: string;
  expires_at: string;
  attempts: number;
  max_attempts: number;
  consumed_at?: string | null;
  requested_ip_hash?: string | null;
  created_at: string;
}

const localChallenges = new Map<string, OtpChallenge>();
const OTP_RESEND_INTERVAL_MS = 60_000;
const EMAIL_LINK_HASH_PREFIX = 'link:';

export class OtpResendCooldownError extends Error {
  constructor(readonly retryAfterSeconds: number, readonly canVerifyExistingCode: boolean) {
    super('Aguarde antes de solicitar outro código.');
  }
}

function supabaseUrl(): string { return String(process.env.SUPABASE_URL || '').trim().replace(/\/$/, ''); }
function validatedSupabaseUrl(): string {
  const raw = supabaseUrl();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return '';
    if (!['https:', 'http:'].includes(parsed.protocol)) return '';
    if ((process.env.NODE_ENV === 'production' || process.env.VERCEL) && parsed.protocol !== 'https:') return '';
    return raw;
  } catch {
    return '';
  }
}
function supabaseSecret(): string { return String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(); }
function canUseSupabase(): boolean { return Boolean(validatedSupabaseUrl() && supabaseSecret()); }
const isLocalOtpRuntime = () => process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
function allowLocalFallback(): boolean {
  return isLocalOtpRuntime() && process.env.PORTAL_ALLOW_LOCAL_OTP_STORE === 'true'
    && (!process.env.PORTAL_PERSISTENCE_PROVIDER || process.env.PORTAL_PERSISTENCE_PROVIDER === 'local_file')
    && !process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY;
}
const useLocalOtpDelivery = () => allowLocalFallback() && process.env.PORTAL_OTP_DELIVERY_MODE === 'log';
function pepper(): string { return String(process.env.PORTAL_OTP_PEPPER || '').trim(); }
function pepperIsSeparated(): boolean {
  if (isLocalOtpRuntime()) return true;
  const otherSecrets = [
    process.env.PORTAL_SESSION_SECRET,
    process.env.GOOGLE_OAUTH_STATE_SECRET,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY,
    process.env.PORTAL_VERIFICATION_SECRET,
    process.env.PORTAL_UPLOAD_BINDING_SECRET,
    process.env.ASTEN_SESSION_ENCRYPTION_KEY,
    process.env.ASTEN_WEBHOOK_SECRET
  ].map((value) => String(value || '').trim()).filter(Boolean);
  return !otherSecrets.includes(pepper());
}
function adminHeaders(): Record<string, string> {
  const secret = supabaseSecret();
  const headers:Record<string,string>={ apikey: secret, 'Content-Type': 'application/json', Accept: 'application/json' };
  if(!secret.startsWith('sb_secret_'))headers.Authorization=`Bearer ${secret}`;
  return headers;
}

function assertConfigured(): void {
  if (pepper().length < 32) throw new Error('PORTAL_OTP_PEPPER precisa ter pelo menos 32 caracteres.');
  if (!pepperIsSeparated()) throw new Error('PORTAL_OTP_PEPPER deve ser exclusivo e diferente dos demais segredos em produção.');
  if (!canUseSupabase() && !allowLocalFallback()) throw new Error('O armazenamento de códigos OTP não está configurado.');
}

function hashCode(id: string, email: string, code: string, linkSession?: string): string {
  const hash = createHmac('sha256', pepper());
  if (linkSession) hash.update(JSON.stringify(['link-email', linkSession]) + '\n');
  return hash.update(`${id}\n${email}\n${code}`).digest('hex');
}

function hashIp(ip: string): string {
  return createHash('sha256').update(`${pepper()}\n${ip}`).digest('hex');
}

function safeEqualHex(left: string, right: string): boolean {
  try {
    const a = Buffer.from(left, 'hex');
    const b = Buffer.from(right, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}

async function insertChallenge(challenge: OtpChallenge): Promise<void> {
  if (!canUseSupabase()) {
    localChallenges.set(challenge.id, challenge);
    return;
  }
  const response = await fetch(`${validatedSupabaseUrl()}/rest/v1/portal_otp_challenges`, {
    method: 'POST',
    headers: { ...adminHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify(challenge),
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`Não foi possível registrar o código de acesso (${response.status}).`);
}

async function recentChallenges(email: string): Promise<OtpChallenge[]> {
  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  if (!canUseSupabase()) {
    return [...localChallenges.values()]
      .filter((challenge) => challenge.email === email && challenge.created_at >= since)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);
  }
  const query = new URLSearchParams({
    email: `eq.${email}`,
    created_at: `gte.${since}`,
    select: 'id,email,code_hash,expires_at,attempts,max_attempts,consumed_at,requested_ip_hash,created_at',
    order: 'created_at.desc',
    limit: '10'
  });
  const response = await fetch(`${validatedSupabaseUrl()}/rest/v1/portal_otp_challenges?${query}`, {
    headers: adminHeaders(), signal: AbortSignal.timeout(12_000), redirect: 'error', cache: 'no-store'
  });
  if (!response.ok) throw new Error(`Não foi possível consultar os códigos de acesso (${response.status}).`);
  return await response.json() as OtpChallenge[];
}

async function recentChallengesForIp(ip:string):Promise<number>{
  const ipHash=hashIp(ip);
  const since=new Date(Date.now()-15*60_000).toISOString();
  if(!canUseSupabase())return[...localChallenges.values()].filter(challenge=>challenge.requested_ip_hash===ipHash&&challenge.created_at>=since).length;
  const query=new URLSearchParams({requested_ip_hash:`eq.${ipHash}`,created_at:`gte.${since}`,select:'id',limit:'11'});
  const response=await fetch(`${validatedSupabaseUrl()}/rest/v1/portal_otp_challenges?${query}`,{headers:adminHeaders(),signal:AbortSignal.timeout(12_000),redirect:'error',cache:'no-store'});
  if(!response.ok)throw new Error(`Não foi possível validar o limite de solicitações (${response.status}).`);
  const rows=await response.json();return Array.isArray(rows)?rows.length:0;
}

async function updateChallenge(id: string, changes: Partial<OtpChallenge>, expectedAttempts?: number): Promise<boolean> {
  if (!canUseSupabase()) {
    const current = localChallenges.get(id);
    if (!current || current.consumed_at || (expectedAttempts!==undefined&&current.attempts!==expectedAttempts)) return false;
    localChallenges.set(id, { ...current, ...changes });
    return true;
  }
  const attemptsFilter=expectedAttempts===undefined?'':`&attempts=eq.${expectedAttempts}`;
  const response = await fetch(`${validatedSupabaseUrl()}/rest/v1/portal_otp_challenges?id=eq.${encodeURIComponent(id)}&consumed_at=is.null${attemptsFilter}`, {
    method: 'PATCH',
    headers: { ...adminHeaders(), Prefer: 'return=representation' },
    body: JSON.stringify(changes),
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
    cache: 'no-store'
  });
  if (!response.ok) throw new Error(`Não foi possível atualizar o código de acesso (${response.status}).`);
  const rows = await response.json();
  return Array.isArray(rows) && rows.length === 1;
}

function makeCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function getOtpRuntimeStatus() {
  return {
    configured: pepper().length >= 32 && pepperIsSeparated() && (canUseSupabase() || allowLocalFallback()),
    pepperConfigured: pepper().length >= 32,
    pepperSeparated: pepperIsSeparated(),
    durable: canUseSupabase(),
    delivery: useLocalOtpDelivery() ? 'DEVELOPMENT_LOG' : 'GMAIL'
  } as const;
}

export async function requestPortalOtp(input: { email: string; ip?: string; portalName?:string; browserChallengeId?: string; linkSession?: string }): Promise<string> {
  assertConfigured();
  const email = normalizeEmail(input.email);
  if(input.ip&&(await recentChallengesForIp(input.ip))>=10)throw new Error('Limite temporário de solicitações atingido. Tente novamente mais tarde.');
  const recent = await recentChallenges(email);
  const linking = Boolean(input.linkSession);
  const samePurpose = recent.filter(challenge => challenge.code_hash.startsWith(EMAIL_LINK_HASH_PREFIX) === linking);
  const newest = samePurpose[0];
  const nowMs = Date.now();
  const retryAfterSeconds = newest ? Math.ceil((Date.parse(newest.created_at) + OTP_RESEND_INTERVAL_MS - nowMs) / 1000) : 0;
  if (retryAfterSeconds > 0) {
    const canVerifyExistingCode = samePurpose.some(challenge =>
      challenge.id === input.browserChallengeId &&
      !challenge.consumed_at &&
      Date.parse(challenge.expires_at) > nowMs &&
      challenge.attempts < challenge.max_attempts,
    );
    throw new OtpResendCooldownError(retryAfterSeconds, canVerifyExistingCode);
  }
  if (recent.length >= 5) throw new Error('Limite temporário de códigos atingido. Tente novamente mais tarde.');

  const id = randomBytes(18).toString('base64url');
  const code = makeCode();
  const now = new Date();
  const challenge: OtpChallenge = {
    id,
    email,
    code_hash: (linking ? EMAIL_LINK_HASH_PREFIX : '') + hashCode(id, email, code, input.linkSession),
    expires_at: new Date(now.getTime() + 10 * 60_000).toISOString(),
    attempts: 0,
    max_attempts: 5,
    consumed_at: null,
    requested_ip_hash: input.ip ? hashIp(input.ip) : null,
    created_at: now.toISOString()
  };
  await insertChallenge(challenge);

  if (useLocalOtpDelivery()) {
    console.info(`[Portal OTP desenvolvimento] ${email}: ${code}`);
    return id;
  }

  try {
    const portalName=String(input.portalName||'Portal de TCC').replace(/[\r\n]+/g,' ').trim().slice(0,120)||'Portal de TCC';
    const safePortalName=portalName.replace(/[&<>"']/g,(character)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[character]||character));
    if (input.linkSession) {
      await sendGmailMessage({
        to: email,
        subject: `Confirmação de vínculo de e-mail — ${portalName}`,
        text: `Seu código para vincular este endereço à sua conta no Portal é ${code}. Use-o na tela Vincular e-mails em até 10 minutos. Se você não solicitou o vínculo, ignore esta mensagem.`,
      });
      return id;
    }
    const text=`Seu código de acesso é ${code}. Ele expira em 10 minutos e só pode ser usado uma vez. Se você não solicitou este acesso, ignore esta mensagem.`;
    const html=`<div style="font-family:Arial,sans-serif;color:#172033;max-width:560px;margin:auto"><h2 style="color:#005a3c">${safePortalName}</h2><p>Use o código abaixo para concluir seu acesso:</p><div style="font-size:30px;letter-spacing:8px;font-weight:800;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:12px;padding:18px;text-align:center">${code}</div><p style="font-size:13px;color:#475569">O código expira em 10 minutos e só pode ser usado uma vez.</p></div>`;
    await sendGmailMessage({
      to: email,
      subject: `Código de acesso — ${portalName}`,
      text,
      html
    });
  } catch (error) {
    await updateChallenge(id, { consumed_at: new Date().toISOString() }).catch(() => undefined);
    throw error;
  }
  return id;
}

export async function verifyPortalOtp(input: { email: string; code: string; challengeId: string; linkSession?: string }): Promise<void> {
  assertConfigured();
  const email = normalizeEmail(input.email);
  const code = String(input.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new Error('Informe o código de seis dígitos.');
  if (!/^[A-Za-z0-9_-]{24}$/.test(input.challengeId || '')) throw new Error('Solicite o código neste navegador.');
  const challenge = (await recentChallenges(email)).find((item) => item.id === input.challengeId && !item.consumed_at);
  if (!challenge || new Date(challenge.expires_at).getTime() <= Date.now()) throw new Error('Código inválido ou expirado.');
  if (challenge.attempts >= challenge.max_attempts) throw new Error('Código bloqueado após excesso de tentativas.');
  const linking = challenge.code_hash.startsWith(EMAIL_LINK_HASH_PREFIX);
  if (linking !== Boolean(input.linkSession)) throw new Error('Código inválido ou expirado.');
  const expectedHash = linking ? challenge.code_hash.slice(EMAIL_LINK_HASH_PREFIX.length) : challenge.code_hash;
  const matches = safeEqualHex(hashCode(challenge.id, email, code, input.linkSession), expectedHash);
  if (!matches) {
    const nextAttempts = challenge.attempts + 1;
    const updated=await updateChallenge(challenge.id, {
      attempts: nextAttempts,
      ...(nextAttempts >= challenge.max_attempts ? { consumed_at: new Date().toISOString() } : {})
    },challenge.attempts);
    if(!updated)throw new Error('O código foi verificado simultaneamente. Solicite um novo código.');
    throw new Error('Código inválido ou expirado.');
  }
  const consumed = await updateChallenge(challenge.id, { consumed_at: new Date().toISOString() },challenge.attempts);
  if (!consumed) throw new Error('Este código já foi utilizado.');
}

const OTP_COOKIE = 'portal_otp_challenge';
export function setOtpChallengeCookie(res: Response, challengeId: string): void {
  res.cookie(OTP_COOKIE, challengeId, {httpOnly:true, secure:process.env.NODE_ENV==='production'||Boolean(process.env.VERCEL), sameSite:'lax', path:'/api', maxAge:10*60_000});
}
export function readOtpChallengeCookie(req: Request): string {
  const value=String(req.headers.cookie||'').split(';').map(part=>part.trim()).find(part=>part.startsWith(`${OTP_COOKIE}=`))?.slice(OTP_COOKIE.length+1)||'';
  return /^[A-Za-z0-9_-]{24}$/.test(value)?value:'';
}
