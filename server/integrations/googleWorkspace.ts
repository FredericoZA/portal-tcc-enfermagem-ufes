import {joinAuthorNames} from '../../src/utils/personPresentation';
import {renderBlankAttendanceReferencePdf} from './googleDocsRenderer';
import type {PublicBlankPdfArtifact} from '../../src/types';
import {defenseEndAt} from '../../src/utils/defenseSchedule';
import {isEmailHeaderAddress} from '../../src/utils/emailAddress';
import {DocumentModelError} from '../../src/utils/documentModelErrors';
import {isReferenceDocumentModel, type ReferenceDocumentModelType} from '../../src/utils/referenceDocumentModels';
import { createHash, createHmac, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'crypto';
import { loadIntegrationSecret, saveIntegrationSecret } from './integrationSecrets';
import { GmailDeliveryError } from './gmailDeliveryError';
import {isUnsafePrivateContainerPermission,listDriveFilePermissions} from './googleDriveArchive';
import {readBoundedResponse} from '../security/boundedResponse';
import type { GoogleCalendarSyncedEvent, ProcessData } from '../../src/types';
import { DRIVE_ACADEMIC_FOLDER_NAMES, DRIVE_ACADEMIC_FOLDER_ALIASES } from '../../src/utils/driveProcessLayout';
import { DRIVE_DOCUMENT_MODEL_FOLDERS, DRIVE_MODEL_LIFECYCLE_FOLDERS } from '../../src/utils/driveDocumentModels';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const MAX_OAUTH_STATE_LENGTH = 16 * 1024;
const DEFAULT_GOOGLE_RETURN_TO = '/?google=connected';

export const GOOGLE_WORKSPACE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events'
];

export function existingDriveModelLinkImportEnabled(): boolean {
  return process.env.GOOGLE_ALLOW_EXISTING_MODEL_LINKS === 'true';
}

export function getGoogleWorkspaceScopes(): string[] {
  if(process.env.GOOGLE_MANAGE_EXISTING_DRIVE_FILES==='true')return [...GOOGLE_WORKSPACE_SCOPES,'https://www.googleapis.com/auth/drive'];
  return existingDriveModelLinkImportEnabled()
    ? [...GOOGLE_WORKSPACE_SCOPES, 'https://www.googleapis.com/auth/drive.readonly']
    : [...GOOGLE_WORKSPACE_SCOPES];
}

export const DRIVE_FOLDER_NAMES = {
  root: 'PORTAL_TCC',
  system: '00_SISTEMA',
  models: DRIVE_ACADEMIC_FOLDER_NAMES.documents,
  processes: DRIVE_ACADEMIC_FOLDER_NAMES.processes,
  modelTypes: Object.fromEntries(Object.entries(DRIVE_DOCUMENT_MODEL_FOLDERS).map(([type, folder]) => [type, folder.name])),
  modelLifecycles: ['00_MODELO_ATIVO', '01_HISTORICO_MODELOS']
} as const;

interface GoogleTokenResponse {
  access_token: string;
  id_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  webViewLink?: string;
  parents?: string[];
  modifiedTime?: string;
  version?: string;
  headRevisionId?: string;
}

const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const REFERENCE_MODEL_FOLDERS: Record<ReferenceDocumentModelType, readonly string[]> = {
  COMPROVANTES_RESERVA: DRIVE_DOCUMENT_MODEL_FOLDERS.COMPROVANTES_RESERVA.aliases,
  DECLARACAO_COMPARECIMENTO: DRIVE_DOCUMENT_MODEL_FOLDERS.DECLARACAO_COMPARECIMENTO.aliases
};

function extractDriveFileId(value: string): string {
  const input = String(value || '').trim();
  const match = input.match(/\/(?:document|file)\/d\/([a-zA-Z0-9_-]+)/)
    || input.match(/[?&]id=([a-zA-Z0-9_-]+)/)
    || input.match(/^([a-zA-Z0-9_-]{10,})$/);
  const id = match?.[1] || '';
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) throw new Error('Informe um link ou ID válido do Google Drive.');
  return id;
}

function collectGoogleDocText(value: unknown, output: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectGoogleDocText(item, output);
    return output;
  }
  if (!value || typeof value !== 'object') return output;
  const record = value as Record<string, unknown>;
  const textRun = record.textRun as { content?: unknown } | undefined;
  if (typeof textRun?.content === 'string') output.push(textRun.content);
  for (const [key, child] of Object.entries(record)) {
    if (key !== 'textRun') collectGoogleDocText(child, output);
  }
  return output;
}

function extractModelVariables(text: string): string[] {
  return Array.from(new Set(text.match(/<<[^<>]{2,100}>>|\{\{[^{}]{2,100}\}\}|\[\[[^\[\]]{2,100}\]\]|«[^«»]{2,100}»|-[A-Z][A-Z0-9_]{2,80}-/g) || []));
}

export interface GoogleDriveManifest {
  rootFolderId: string;
  rootFolderUrl: string;
  folders: Record<string, string>;
  modelFiles: Record<string, string>;
  createdFolders: number;
  existingFolders: number;
  uploadedModels: number;
  existingModels: number;
}

function clientId(): string { return String(process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim(); }
function clientSecret(): string { return String(process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim(); }
function appUrl(): string { return String(process.env.APP_URL || 'http://localhost:3000').trim().replace(/\/$/, ''); }
function redirectUri(): string { return `${appUrl()}/api/integrations/google/oauth/callback`; }
function stateSecret(): string { return String(process.env.GOOGLE_OAUTH_STATE_SECRET || '').trim(); }

function oauthStateSecretSeparated(): boolean {
  if (process.env.NODE_ENV !== 'production') return true;
  const secret = stateSecret();
  const otherSecrets = [
    process.env.PORTAL_SESSION_SECRET,
    process.env.PORTAL_OTP_PEPPER,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY_V2,
    process.env.PORTAL_VERIFICATION_SECRET,
    process.env.PORTAL_UPLOAD_BINDING_SECRET,
    process.env.PORTAL_SECURITY_WEBHOOK_SECRET,
    process.env.ASTEN_SESSION_ENCRYPTION_KEY,
    process.env.ASTEN_WEBHOOK_SECRET,
    process.env.CRON_SECRET,
    process.env.GOOGLE_OAUTH_CLIENT_SECRET
  ].map(value => String(value || '').trim()).filter(Boolean);
  return Boolean(secret) && !otherSecrets.includes(secret);
}

export function safeGoogleReturnTo(value: unknown, fallback = DEFAULT_GOOGLE_RETURN_TO): string {
  const candidate = String(value || '').trim();
  if (!candidate || candidate.length > 1024 || /[\\\x00-\x20\x7f]/.test(candidate)) return fallback;
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return fallback;
  const base = 'https://portal.invalid';
  try {
    const target = new URL(candidate, base);
    if (target.origin !== base || target.pathname.startsWith('//')) return fallback;
    return target.pathname + target.search + target.hash;
  } catch { return fallback; }
}

export function getGoogleOAuthSecurityPreflight() {
  const stateSecretStrong = stateSecret().length >= 32;
  const stateSecretSeparated = oauthStateSecretSeparated();
  const issues: string[] = [];
  if (!stateSecretStrong) issues.push('GOOGLE_OAUTH_STATE_SECRET precisa ter pelo menos 32 caracteres.');
  if (!stateSecretSeparated) issues.push('GOOGLE_OAUTH_STATE_SECRET deve ser exclusivo e diferente dos demais segredos em produção.');
  return {
    stateSecretStrong,
    stateSecretSeparated,
    ready: stateSecretStrong && stateSecretSeparated,
    issues
  } as const;
}

function assertGoogleOAuthSecurityPreflight(): void {
  const preflight = getGoogleOAuthSecurityPreflight();
  if (!preflight.ready) throw new Error(preflight.issues.join(' '));
}

function encodeState(payload: Record<string, unknown>): string {
  assertGoogleOAuthSecurityPreflight();
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', stateSecret()).update(body).digest('base64url');
  return `${body}.${signature}`;
}

function decodeSignedGoogleState(value: string) {
  assertGoogleOAuthSecurityPreflight();
  const rawState = String(value || '');
  if (!rawState || rawState.length > MAX_OAUTH_STATE_LENGTH) throw new Error('Estado OAuth inválido.');
  const [body, supplied, extra] = rawState.split('.');
  if (!body || !supplied || extra !== undefined) throw new Error('Estado OAuth inválido.');
  const expected = createHmac('sha256', stateSecret()).update(body).digest();
  const received = Buffer.from(supplied, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error('Estado OAuth adulterado.');
  const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (!parsed?.exp || Number(parsed.exp) <= Date.now()) throw new Error('A autorização Google expirou.');
  return parsed;
}

export function decodeGoogleOAuthState(value: string): { email?: string; bootstrap: boolean; returnTo: string; exp: number } {
  const parsed = decodeSignedGoogleState(value);
  if (parsed.purpose !== undefined) throw new Error('Estado inválido para a integração Google.');
  return {
    email: parsed.email ? String(parsed.email).toLowerCase() : undefined,
    bootstrap: Boolean(parsed.bootstrap),
    returnTo: safeGoogleReturnTo(parsed.returnTo),
    exp: Number(parsed.exp)
  };
}

export function getGoogleWorkspaceConfigStatus() {
  const security = getGoogleOAuthSecurityPreflight();
  const oauthConfigured = Boolean(clientId() && clientSecret() && security.ready && process.env.PORTAL_SECRET_ENCRYPTION_KEY);
  return {
    oauthConfigured,
    stateSecretConfigured: security.stateSecretStrong,
    stateSecretSeparated: security.stateSecretSeparated,
    securityIssues: security.issues,
    redirectUri: redirectUri(),
    scopes: getGoogleWorkspaceScopes(),
    existingFileManagementRequested:process.env.GOOGLE_MANAGE_EXISTING_DRIVE_FILES==='true',
    existingModelLinkImportEnabled: existingDriveModelLinkImportEnabled()
  };
}

export function buildGoogleAuthorizationUrl(input: { email?: string; bootstrap?: boolean; returnTo?: string }): string {
  const security = getGoogleOAuthSecurityPreflight();
  if (!security.ready) throw new Error(security.issues.join(' '));
  if (!getGoogleWorkspaceConfigStatus().oauthConfigured) throw new Error('OAuth do Google ainda não foi configurado no servidor.');
  const state = encodeState({
    email: input.email?.toLowerCase(),
    bootstrap: Boolean(input.bootstrap),
    returnTo: safeGoogleReturnTo(input.returnTo),
    exp: Date.now() + 10 * 60_000
  });
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: getGoogleWorkspaceScopes().join(' '),
    state
  });
  if (input.email) params.set('login_hint', input.email);
  return `${GOOGLE_AUTH_URL}?${params}`;
}

export class GoogleWorkspaceAuthorizationError extends Error {
  readonly code='GOOGLE_REAUTHORIZATION_REQUIRED';
  constructor(){
    super('Reconecte a conta Google do Portal para sincronizar os arquivos no Drive.');
    this.name='GoogleWorkspaceAuthorizationError';
  }
}

async function tokenRequest(params: URLSearchParams): Promise<GoogleTokenResponse> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: params,
    signal: AbortSignal.timeout(20_000),
    redirect: 'error',
    cache: 'no-store'
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.access_token) {
    if(response.status===401||response.status===403||(response.status===400&&payload?.error==='invalid_grant'))throw new GoogleWorkspaceAuthorizationError();
    throw new Error(`Não foi possível concluir a autorização Google (HTTP ${response.status}).`);
  }
  return payload as GoogleTokenResponse;
}

export const GOOGLE_PORTAL_LOGIN_PREFIX = 'portal-login.';
export const GOOGLE_PORTAL_LOGIN_TTL_MS = 10 * 60_000;
export const googlePortalLoginAvailable = () => Boolean(clientId() && clientSecret() && getGoogleOAuthSecurityPreflight().ready);

export function startGooglePortalLogin(returnTo: unknown, requestedEmail?: string) {
  if (!googlePortalLoginAvailable()) throw new Error('A entrada pelo Google está indisponível.');
  const state = GOOGLE_PORTAL_LOGIN_PREFIX + randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const destination = new URL(safeGoogleReturnTo(returnTo, '/'), 'https://portal.invalid');
  const context = encodeState({
    purpose:'portal-login', state, nonce, verifier, requestedEmail,
    returnTo:destination.pathname === '/' ? `/${destination.search}${destination.hash}` : '/',
    issuedAt:Math.floor(Date.now() / 1000),
    exp:Date.now() + GOOGLE_PORTAL_LOGIN_TTL_MS
  });
  const params = new URLSearchParams({
    client_id:clientId(), redirect_uri:redirectUri(), response_type:'code', scope:'openid email',
    state, nonce, prompt:'select_account',
    code_challenge:createHash('sha256').update(verifier).digest('base64url'), code_challenge_method:'S256'
  });
  return {url:`${GOOGLE_AUTH_URL}?${params}`, context};
}

export function readGooglePortalLogin(state: string, cookie: string) {
  const context = decodeSignedGoogleState(cookie);
  if (context.purpose !== 'portal-login' || context.state !== state || !state.startsWith(GOOGLE_PORTAL_LOGIN_PREFIX)) {
    throw new Error('A solicitação de entrada pelo Google é inválida.');
  }
  return context as {nonce:string; verifier:string; returnTo:string; issuedAt:number; requestedEmail?:string};
}

export async function exchangeGooglePortalLogin(code: string, context: ReturnType<typeof readGooglePortalLogin>): Promise<string> {
  if (!googlePortalLoginAvailable() || !code || code.length > 4096) throw new Error('Solicitação de entrada inválida.');
  const tokens = await tokenRequest(new URLSearchParams({
    client_id:clientId(), client_secret:clientSecret(), redirect_uri:redirectUri(),
    grant_type:'authorization_code', code, code_verifier:context.verifier
  }));
  const parts = tokens.id_token?.split('.') || [];
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]{1,16384}$/.test(part))) throw new Error('Identidade Google inválida.');
  const [headerPart, claimsPart, signaturePart] = parts;
  const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Assinatura Google inválida.');
  const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
    redirect:'error', signal:AbortSignal.timeout(5_000), headers:{Accept:'application/json'}
  });
  if (!response.ok) throw new Error('Não foi possível verificar a identidade Google.');
  const {keys} = await response.json() as {keys?: Array<import('crypto').JsonWebKey & {kid:string}>};
  const publicKey = Array.isArray(keys) && keys.find(key => key.kid === header.kid && key.kty === 'RSA');
  if (!publicKey || !verify('RSA-SHA256', Buffer.from(`${headerPart}.${claimsPart}`), createPublicKey({format:'jwk',key:publicKey}), Buffer.from(signaturePart,'base64url'))) {
    throw new Error('Assinatura Google inválida.');
  }
  const claims = JSON.parse(Buffer.from(claimsPart, 'base64url').toString('utf8'));
  const now = Math.floor(Date.now() / 1000);
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  const googleManagesAddress = email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && Boolean(claims.hd));
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== clientId()
    || (claims.azp && claims.azp !== clientId()) || claims.nonce !== context.nonce
    || !Number.isSafeInteger(claims.exp) || claims.exp <= now || !Number.isSafeInteger(claims.iat) || claims.iat > now + 60
    || claims.iat < context.issuedAt - 60 || typeof claims.sub !== 'string' || !claims.sub
    || claims.email_verified !== true || !isEmailHeaderAddress(email) || !googleManagesAddress) {
    throw new Error('A conta Google não pôde ser confirmada.');
  }
  return email;
}

export async function exchangeGoogleAuthorizationCode(code: string): Promise<{ email: string; refreshToken: string; accessToken: string; scopes: string[] }> {
  const tokens = await tokenRequest(new URLSearchParams({
    client_id: clientId(),
    client_secret: clientSecret(),
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri()
  }));
  if (!tokens.refresh_token) throw new Error('O Google não devolveu autorização permanente. Revogue o acesso anterior e autorize novamente.');
  const userResponse = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
    cache: 'no-store'
  });
  const user = await userResponse.json().catch(() => ({}));
  if (!userResponse.ok || !user?.email || user?.verified_email === false) throw new Error('Não foi possível validar o e-mail da conta Google.');
  return {
    email: String(user.email).trim().toLowerCase(),
    refreshToken: tokens.refresh_token,
    accessToken: tokens.access_token,
    scopes: String(tokens.scope || '').split(/\s+/).filter(Boolean)
  };
}

export async function persistGoogleWorkspaceAuthorization(input: { email: string; refreshToken: string; scopes: string[] }): Promise<void> {
  await saveIntegrationSecret('google_workspace', input.refreshToken, {
    email: input.email,
    scopes: input.scopes,
    connectedAt: new Date().toISOString()
  });
}

export async function getGoogleWorkspaceStatus() {
  const config = getGoogleWorkspaceConfigStatus();
  if (!config.oauthConfigured) return { ...config, connected: false, connectedEmail: '', connectedAt: '',existingFileManagementAuthorized:false };
  const stored = await loadIntegrationSecret('google_workspace').catch(() => null);
  return {
    ...config,
    connected: Boolean(stored),
    existingFileManagementAuthorized:Array.isArray(stored?.metadata?.scopes)&&stored.metadata.scopes.some((scope:unknown)=>scope==='https://www.googleapis.com/auth/drive'),
    connectedEmail: String(stored?.metadata?.email || ''),
    connectedAt: String(stored?.metadata?.connectedAt || stored?.updatedAt || '')
  };
}

function gmailSenderFromMetadata(metadata: Record<string, unknown>):string|undefined {
  const email=String(metadata.email||'').trim().toLowerCase();
  return isEmailHeaderAddress(email)?email:undefined;
}

export async function getGoogleWorkspaceSender():Promise<string|undefined> {
  const stored=await loadIntegrationSecret('google_workspace').catch(()=>null);
  return stored ? gmailSenderFromMetadata(stored.metadata) : undefined;
}

async function getGoogleWorkspaceCredentials(): Promise<{accessToken: string; sender?: string}> {
  const stored = await loadIntegrationSecret('google_workspace');
  if (!stored?.value) throw new GoogleWorkspaceAuthorizationError();
  const tokens = await tokenRequest(new URLSearchParams({
    client_id: clientId(),
    client_secret: clientSecret(),
    refresh_token: stored.value,
    grant_type: 'refresh_token'
  }));
  return {accessToken: tokens.access_token, sender: gmailSenderFromMetadata(stored.metadata)};
}

export async function getGoogleWorkspaceAccessToken(): Promise<string> {
  return (await getGoogleWorkspaceCredentials()).accessToken;
}

async function googleCalendarJson<T>(accessToken:string,url:string,init:RequestInit={}):Promise<T>{
  const response=await fetch(url,{...init,headers:{Authorization:`Bearer ${accessToken}`,Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...(init.headers||{})},signal:AbortSignal.timeout(20_000)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(String(payload?.error?.message||`Google Calendar respondeu ${response.status}.`));
  return payload as T;
}

export async function synchronizeDefenseCalendar(input:{accessToken:string;processes:ProcessData[];calendarId?:string;portalName?:string;courseName?:string;institutionName?:string}):Promise<{calendarId:string;created:number;events:GoogleCalendarSyncedEvent[]}>{
  const summary=`Defesas de TCC — ${String(input.courseName||'Curso').trim()}`;
  const description=`Calendário institucional das defesas de TCC de ${String(input.courseName||'curso não configurado').trim()} — ${String(input.institutionName||'instituição não configurada').trim()}. Gerenciado por ${String(input.portalName||'Portal de TCC').trim()}.`;
  let calendarId=String(input.calendarId||'').trim();
  if(!calendarId){
    const calendars=await googleCalendarJson<{items?:Array<{id:string;summary?:string}>}>(input.accessToken,`${CALENDAR_API}/users/me/calendarList?maxResults=250`);
    calendarId=calendars.items?.find(item=>String(item.summary||'').toLocaleLowerCase('pt-BR')===summary.toLocaleLowerCase('pt-BR'))?.id||'';
    if(!calendarId){
      const created=await googleCalendarJson<{id:string}>(input.accessToken,`${CALENDAR_API}/calendars`,{method:'POST',body:JSON.stringify({summary,description,timeZone:'America/Sao_Paulo'})});
      calendarId=created.id;
    }
  }
  const encoded=encodeURIComponent(calendarId);
  const timeMin=new Date(Date.now()-366*24*60*60_000).toISOString();
  const timeMax=new Date(Date.now()+4*366*24*60*60_000).toISOString();
  const listUrl=`${CALENDAR_API}/calendars/${encoded}/events?singleEvents=true&maxResults=2500&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;
  type CalendarEvent={id:string;status?:string;summary?:string;description?:string;location?:string;start?:{dateTime?:string;date?:string};end?:{dateTime?:string;date?:string};extendedProperties?:{private?:Record<string,string>;shared?:Record<string,string>}};
  const current=await googleCalendarJson<{items?:CalendarEvent[]}>(input.accessToken,listUrl);
  const eventsByProcessId=new Map((current.items||[]).filter(event=>event.id&&event.status!=='cancelled'&&event.extendedProperties?.private?.portalTccProcessId).map(event=>[event.extendedProperties!.private!.portalTccProcessId,event]));
  const protocolOwners=new Map(input.processes.map(process=>[process.protocolo,process.id]));
  const sameInstant=(value:string|undefined,expected:string)=>Boolean(value&&Number.isFinite(Date.parse(value))&&Date.parse(value)===Date.parse(expected));
  const sameLocation=(left:string|undefined,right:string)=>String(left||'').normalize('NFC').trim()===right.normalize('NFC').trim();
  let created=0,changed=false;
  for(const process of input.processes.filter(item=>item.defesa?.startAt&&item.defesa.localStatus==='CONFIRMADO')){
    const students=joinAuthorNames([process.aluno1.nome,process.aluno2?.nome,process.aluno3?.nome].filter(Boolean));
    const payload={summary:`Defesa de TCC — ${students}`,description:[`Trabalho: ${process.titulo}`,`Orientador: ${process.orientador.nome}`,process.coorientador?`Coorientador: ${process.coorientador.nome}`:'',`Banca: ${process.banca.map(member=>member.nome).join(', ')}`,`Protocolo: ${process.protocolo}`].filter(Boolean).join('\n'),location:process.defesa.local,start:{dateTime:process.defesa.startAt},end:{dateTime:defenseEndAt(process.defesa.startAt)},extendedProperties:{private:{portalTccProtocol:process.protocolo,portalTccProcessId:process.id}}};
    const references=new Set([process.protocolo,...(process.previousProtocols||[]).filter(reference=>!protocolOwners.has(reference)||protocolOwners.get(reference)===process.id)]);
    const existing=eventsByProcessId.get(process.id)||(current.items||[]).find(event=>event.id&&event.status!=='cancelled'&&!event.extendedProperties?.private?.portalTccProcessId&&references.has(event.extendedProperties?.private?.portalTccProtocol||'')&&sameInstant(event.start?.dateTime,payload.start.dateTime)&&sameInstant(event.end?.dateTime,payload.end.dateTime)&&sameLocation(event.location,payload.location));
    if(existing){
      const properties=existing.extendedProperties?.private;
      const unchanged=properties?.portalTccProcessId===process.id&&properties.portalTccProtocol===process.protocolo&&existing.summary===payload.summary&&existing.description===payload.description&&sameLocation(existing.location,payload.location)&&sameInstant(existing.start?.dateTime,payload.start.dateTime)&&sameInstant(existing.end?.dateTime,payload.end.dateTime);
      if(unchanged)continue;
      const update={...payload,extendedProperties:{...existing.extendedProperties,private:{...properties,...payload.extendedProperties.private}}};
      const event=await googleCalendarJson<CalendarEvent>(input.accessToken,`${CALENDAR_API}/calendars/${encoded}/events/${encodeURIComponent(existing.id)}`,{method:'PATCH',body:JSON.stringify(update)});
      eventsByProcessId.set(process.id,{...existing,...update,...event});changed=true;
    }else{
      const event=await googleCalendarJson<CalendarEvent>(input.accessToken,`${CALENDAR_API}/calendars/${encoded}/events`,{method:'POST',body:JSON.stringify(payload)});
      eventsByProcessId.set(process.id,event);created++;changed=true;
    }
  }
  const refreshed=changed?await googleCalendarJson<{items?:CalendarEvent[]}>(input.accessToken,listUrl):current;
  const syncedAt=new Date().toISOString();
  const events=(refreshed.items||[]).map(event=>({id:String(event.id),summary:String(event.summary||'Defesa de TCC'),portalTccProtocol:event.extendedProperties?.private?.portalTccProtocol?String(event.extendedProperties.private.portalTccProtocol):undefined,description:event.description?String(event.description):undefined,location:event.location?String(event.location):undefined,start:String(event.start?.dateTime||event.start?.date||''),end:String(event.end?.dateTime||event.end?.date||''),syncedAt})).filter(event=>event.id&&event.start);
  return{calendarId,created,events};
}

async function driveJson<T>(accessToken: string, url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {})
    },
    signal: AbortSignal.timeout(20_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload?.error?.message || `Google Drive respondeu ${response.status}.`));
  return payload as T;
}

function escapeDriveQuery(value: string): string { return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }

async function findChild(accessToken: string, name: string, parentId?: string, mimeType?: string): Promise<DriveFile | null> {
  const filters = [
    `name = '${escapeDriveQuery(name)}'`,
    'trashed = false',
    parentId ? `'${escapeDriveQuery(parentId)}' in parents` : "'root' in parents"
  ];
  if (mimeType) filters.push(`mimeType = '${escapeDriveQuery(mimeType)}'`);
  const params = new URLSearchParams({
    q: filters.join(' and '),
    fields: 'nextPageToken,files(id,name,mimeType,webViewLink,parents)',
    pageSize: '10',
    spaces: 'drive'
  });
  const matches: DriveFile[] = [];
  const seenTokens = new Set<string>();
  do {
    const result = await driveJson<{files?: DriveFile[]; nextPageToken?: string}>(accessToken, `${DRIVE_API}/files?${params}`);
    matches.push(...(result.files || []));
    if (matches.length > 1) throw new Error(`Há mais de um item chamado "${name}" no mesmo local do Drive.`);
    if (!result.nextPageToken) return matches[0] || null;
    if (seenTokens.has(result.nextPageToken)) throw new Error('A lista de pastas do Drive não pôde ser confirmada.');
    seenTokens.add(result.nextPageToken);
    params.set('pageToken', result.nextPageToken);
  } while (seenTokens.size < 20);
  throw new Error('A lista de pastas do Drive não pôde ser confirmada.');
}

async function ensureFolder(accessToken: string, name: string, parentId?: string): Promise<{ file: DriveFile; created: boolean }> {
  const mimeType = 'application/vnd.google-apps.folder';
  const existing = await findChild(accessToken, name, parentId, mimeType);
  if (existing) return { file: existing, created: false };
  const file = await driveJson<DriveFile>(accessToken, `${DRIVE_API}/files?fields=id,name,mimeType,webViewLink,parents`, {
    method: 'POST',
    body: JSON.stringify({
      name,
      mimeType,
      ...(parentId ? { parents: [parentId] } : {}),
      appProperties: { portal: 'portal-tcc', schema: '4' }
    })
  });
  return { file, created: true };
}

/** Resolve either display generation without creating parallel folders during migration. */
async function findAliasedFolder(accessToken: string, aliases: readonly string[], parentId: string): Promise<DriveFile | null> {
  const matches = (await Promise.all([...new Set(aliases)].map(name => findChild(accessToken, name, parentId, FOLDER_MIME)))).filter((file): file is DriveFile => file !== null);
  const byId = new Map(matches.map(file => [file.id, file]));
  if (byId.size > 1) throw new Error('Há pastas antigas e novas correspondentes ao mesmo destino. Confira a organização do Drive antes de gravar.');
  return byId.values().next().value || null;
}

async function ensureAliasedFolder(accessToken: string, name: string, aliases: readonly string[], parentId: string): Promise<{file: DriveFile; created: boolean}> {
  const existing = await findAliasedFolder(accessToken, aliases, parentId);
  return existing ? {file: existing, created: false} : ensureFolder(accessToken, name, parentId);
}

/** Verify availability with metadata only: never downloads model content. */
export async function verifyDriveReferenceMetadata(accessToken:string,fileId:string,folder=false):Promise<void>{
  const file=await driveJson<DriveFile & {trashed?:boolean}>(accessToken,`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,mimeType,trashed&supportsAllDrives=true`);
  if(file.id!==fileId||file.trashed!==false||!file.mimeType||(folder?file.mimeType!==FOLDER_MIME:file.mimeType===FOLDER_MIME))throw new Error('Referência do Drive indisponível, excluída ou com tipo incorreto.');
}

export async function verifyPrivateDriveFolder(accessToken:string,folderId:string):Promise<void>{
  const permissions=await listDriveFilePermissions(accessToken,folderId);
  const broad=permissions.filter(isUnsafePrivateContainerPermission);
  if(broad.length)throw new Error('A pasta do portal está compartilhada por link, domínio, grupo ou permissão não reconhecida. Remova essas permissões no Google Drive antes de armazenar documentos sigilosos.');
}

export async function resolveReferenceDocumentModelFolder(accessToken: string, type: ReferenceDocumentModelType, configuredRootId?: string, forWrite = false) {
  const rootId = String(configuredRootId || process.env.PORTAL_DRIVE_ROOT_FOLDER_ID || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(rootId)) throw new Error('Configure a pasta raiz do Google Drive para cadastrar documentos de referência.');
  const root = await driveJson<DriveFile & {trashed?: boolean}>(accessToken, `${DRIVE_API}/files/${encodeURIComponent(rootId)}?fields=id,mimeType,trashed&supportsAllDrives=true`);
  if (root.id !== rootId || root.mimeType !== FOLDER_MIME || root.trashed !== false) throw new Error('A raiz configurada no Drive precisa ser uma pasta ativa.');
  await verifyPrivateDriveFolder(accessToken, rootId);

  const documents = await findAliasedFolder(accessToken, DRIVE_ACADEMIC_FOLDER_ALIASES.documents, rootId);
  if (!documents || !DRIVE_ACADEMIC_FOLDER_ALIASES.documents.some(name => name === documents.name) || documents.mimeType !== FOLDER_MIME || !documents.parents?.includes(rootId) || !/^[a-zA-Z0-9_-]{10,}$/.test(documents.id)) throw new Error('A pasta Documentos não foi localizada na raiz configurada do Portal.');
  await verifyPrivateDriveFolder(accessToken, documents.id);

  const folder = await findAliasedFolder(accessToken, REFERENCE_MODEL_FOLDERS[type], documents.id);
  if (!folder) throw new Error('A pasta de referência não foi localizada em Documentos no Google Drive.');
  if (!REFERENCE_MODEL_FOLDERS[type].includes(folder.name) || !folder.parents?.includes(documents.id) || folder.mimeType !== FOLDER_MIME || !/^[a-zA-Z0-9_-]{10,}$/.test(folder.id)) throw new Error('O destino dos documentos de referência não pôde ser validado.');
  await verifyPrivateDriveFolder(accessToken, folder.id);
  if (forWrite) {
    const writable = await driveJson<DriveFile & {capabilities?: {canAddChildren?: boolean}}>(accessToken, `${DRIVE_API}/files/${encodeURIComponent(folder.id)}?fields=id,capabilities(canAddChildren)&supportsAllDrives=true`);
    if (writable.id !== folder.id || writable.capabilities?.canAddChildren !== true) throw new Error('A conta Google do Portal precisa ter permissão para gravar na pasta de referência.');
  }
  return {id: folder.id, name: folder.name, url: `https://drive.google.com/drive/folders/${encodeURIComponent(folder.id)}`, rootFolderId: rootId};
}

/** Keep technical storage private, including when it lives inside Documentos. */
export async function resolvePortalTechnicalRoot(accessToken:string,rootFolderId:string):Promise<string>{
  const configured=String(process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID||'').trim();
  if(!configured)throw new Error('Configure PORTAL_DRIVE_TECHNICAL_FOLDER_ID para usar a pasta técnica privada.');
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(configured)||configured===rootFolderId)throw new Error('A pasta técnica deve ser diferente da raiz acadêmica.');
  const folder=await driveJson<DriveFile & {inheritedPermissionsDisabled?:boolean;capabilities?:{canAddChildren?:boolean}}>(accessToken,`${DRIVE_API}/files/${encodeURIComponent(configured)}?fields=id,name,mimeType,parents,inheritedPermissionsDisabled,capabilities(canAddChildren)&supportsAllDrives=true`);
  if(folder.id!==configured||folder.mimeType!==FOLDER_MIME||folder.capabilities?.canAddChildren!==true)throw new Error('A pasta técnica deve existir e permitir gravação pela conta Google do portal.');

  const visited=new Set([configured]);
  let current:DriveFile=folder;
  while(current.parents?.length){
    const [parentId]=current.parents;
    if(current.parents.length!==1||visited.has(parentId)||visited.size>=20)throw new Error('Não foi possível confirmar a origem da pasta técnica.');
    if(parentId===rootFolderId){
      // Keep the previous location compatible while a private folder is moved.
      const insideDocuments=visited.size===2&&DRIVE_ACADEMIC_FOLDER_ALIASES.documents.some(name=>name===current.name);
      if(current!==folder&&!insideDocuments)throw new Error('Dentro da raiz acadêmica, use Documentos como pasta mãe direta do suporte técnico.');
      if(folder.inheritedPermissionsDisabled!==true)throw new Error('Ative o acesso limitado na pasta técnica dentro do Portal de TCC.');
      const permissions=await listDriveFilePermissions(accessToken,configured);
      const effective=permissions.filter(permission=>permission?.view!=='metadata');
      if(permissions.some(isUnsafePrivateContainerPermission)||effective.length!==1||effective[0]?.role!=='owner'){
        throw new Error('A pasta técnica dentro do Portal de TCC deve permitir acesso ao conteúdo somente à conta proprietária.');
      }
      return configured;
    }
    visited.add(parentId);
    current=await driveJson<DriveFile>(accessToken,`${DRIVE_API}/files/${encodeURIComponent(parentId)}?fields=id,name,mimeType,parents&supportsAllDrives=true`);
    if(current.id!==parentId||current.mimeType!==FOLDER_MIME)throw new Error('Não foi possível confirmar a origem da pasta técnica.');
  }
  // Existing external installations have their own permissions and continue to work.
  await verifyPrivateDriveFolder(accessToken,configured);
  return configured;
}

export async function ensurePortalRenderFolder(accessToken:string,rootFolderId:string):Promise<string>{
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(rootFolderId))throw new Error('Configure a raiz do Drive antes de preparar documentos.');
  await verifyPrivateDriveFolder(accessToken,rootFolderId);
  const technicalRoot=await resolvePortalTechnicalRoot(accessToken,rootFolderId);
  const temporary=await ensureFolder(accessToken,'03_TEMPORARIOS_DOCUMENTAIS',technicalRoot);
  await verifyPrivateDriveFolder(accessToken,temporary.file.id);
  return temporary.file.id;
}

async function uploadBinary(
  accessToken: string,
  input: { name: string; parentId: string; mimeType: string; content: Buffer; appProperties?: Record<string, string>; targetMimeType?: string }
): Promise<DriveFile> {
  const boundary = `portal-tcc-${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: input.name,
    ...(input.targetMimeType ? {mimeType:input.targetMimeType} : {}),
    parents: [input.parentId],
    appProperties: { portal: 'portal-tcc', ...(input.appProperties || {}) }
  });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`, 'utf8'),
    input.content,
    Buffer.from(`\r\n--${boundary}--`, 'utf8')
  ]);
  const response = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,webViewLink,parents`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
      'Content-Length': String(body.length),
      Accept: 'application/json'
    },
    body,
    signal: AbortSignal.timeout(30_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload?.error?.message || `Falha ao enviar ${input.name} ao Drive.`));
  return payload as DriveFile;
}

export async function storePrivatePortalBackup(input:{accessToken:string;rootFolderId:string;fileName:string;content:Buffer;sha256:string}){
  if(!/^PORTAL_TCC_BACKUP_[0-9TZ-]+\.ptb$/.test(input.fileName))throw new Error('Nome de backup inválido.');
  if(!/^[a-f0-9]{64}$/.test(input.sha256))throw new Error('Hash do backup inválido.');
  if(!input.content.length||input.content.length>32*1024*1024)throw new Error('Backup fora do limite seguro de 32 MB.');
  await verifyPrivateDriveFolder(input.accessToken,input.rootFolderId);
  const technicalRoot=await resolvePortalTechnicalRoot(input.accessToken,input.rootFolderId);
  const backupFolder=await ensureFolder(input.accessToken,'02_BACKUPS_CIFRADOS',technicalRoot);
  await verifyPrivateDriveFolder(input.accessToken,backupFolder.file.id);
  const created=await uploadBinary(input.accessToken,{name:input.fileName,parentId:backupFolder.file.id,mimeType:'application/octet-stream',content:input.content,appProperties:{schema:'9',lifecycle:'encrypted-backup',sha256:input.sha256,createdAt:new Date().toISOString()}});
  return{id:created.id,name:created.name,webViewLink:created.webViewLink||`https://drive.google.com/file/d/${created.id}/view`,folderId:backupFolder.file.id};
}

export async function readPrivatePortalBackup(accessToken:string,fileId:string):Promise<Buffer>{
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(fileId))throw new Error('ID do backup inválido.');
  const permissions=await listDriveFilePermissions(accessToken,fileId);
  if(permissions.some(isUnsafePrivateContainerPermission))throw new Error('O backup não está restrito a usuários nominais.');
  const response=await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${accessToken}`},signal:AbortSignal.timeout(30_000)});
  if(!response.ok)throw new Error(`Não foi possível reler o backup cifrado no Drive (${response.status}).`);
  const bytes=await readBoundedResponse(response,32*1024*1024);
  return bytes;
}

export async function bootstrapGoogleDriveStructure(accessToken?: string, options?:{rootFolderName?:string;rootFolderId?:string}): Promise<GoogleDriveManifest> {
  const token = accessToken || await getGoogleWorkspaceAccessToken();
  const folders: Record<string, string> = {};
  const modelFiles: Record<string, string> = {};
  let createdFolders = 0;
  let existingFolders = 0;
  let uploadedModels = 0;
  let existingModels = 0;

  const rootName=String(options?.rootFolderName||process.env.PORTAL_DRIVE_ROOT_FOLDER_NAME||DRIVE_FOLDER_NAMES.root).trim()||DRIVE_FOLDER_NAMES.root;
  const pinnedRootId=String(options?.rootFolderId||process.env.PORTAL_DRIVE_ROOT_FOLDER_ID||'').trim();
  let root: {file:DriveFile;created:boolean};
  if(pinnedRootId){
    if(!/^[a-zA-Z0-9_-]{10,}$/.test(pinnedRootId))throw new Error('PORTAL_DRIVE_ROOT_FOLDER_ID deve conter somente o ID válido da pasta raiz.');
    const file=await driveJson<DriveFile & {trashed?:boolean;capabilities?:{canAddChildren?:boolean}}>(token,`${DRIVE_API}/files/${encodeURIComponent(pinnedRootId)}?fields=id,name,mimeType,webViewLink,trashed,capabilities(canAddChildren)&supportsAllDrives=true`);
    if(file.mimeType!=='application/vnd.google-apps.folder'||file.trashed)throw new Error('A raiz configurada no Drive precisa ser uma pasta ativa.');
    if(file.capabilities?.canAddChildren!==true)throw new Error('A conta Google do portal não tem permissão para gravar na pasta raiz configurada.');
    root={file,created:false};
  }else{
    root=await ensureFolder(token, rootName);
  }
  await verifyPrivateDriveFolder(token,root.file.id);
  root.created ? createdFolders++ : existingFolders++;
  folders.root = root.file.id;

  for (const [key, name, aliases] of [
    ['models', DRIVE_FOLDER_NAMES.models, DRIVE_ACADEMIC_FOLDER_ALIASES.documents],
    ['processes', DRIVE_FOLDER_NAMES.processes, DRIVE_ACADEMIC_FOLDER_ALIASES.processes]
  ] as const) {
    const result = await ensureAliasedFolder(token, name, aliases, root.file.id);
    result.created ? createdFolders++ : existingFolders++;
    folders[key] = result.file.id;
  }

  for (const [type, folder] of Object.entries(DRIVE_DOCUMENT_MODEL_FOLDERS)) {
    const typeFolder = await ensureAliasedFolder(token, folder.name, folder.aliases, folders.models);
    typeFolder.created ? createdFolders++ : existingFolders++;
    folders[`documents.${type}`] = typeFolder.file.id;
    for (const [lifecycle, names] of Object.entries(DRIVE_MODEL_LIFECYCLE_FOLDERS)) {
      const lifecycleFolder = await ensureAliasedFolder(token, names.name, names.aliases, typeFolder.file.id);
      lifecycleFolder.created ? createdFolders++ : existingFolders++;
      folders[`documents.${type}.${lifecycle}`] = lifecycleFolder.file.id;
    }
  }

  return {
    rootFolderId: root.file.id,
    rootFolderUrl: `https://drive.google.com/drive/folders/${root.file.id}`,
    folders,
    modelFiles,
    createdFolders,
    existingFolders,
    uploadedModels,
    existingModels
  };
}

function normalizeDocumentModelType(value:string):string{
  const normalized=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,48);
  if(normalized.length<2)throw new Error('Tipo de modelo documental inválido.');
  return normalized;
}

function documentModelLabel(type:string):string{
  return DRIVE_DOCUMENT_MODEL_FOLDERS[type as keyof typeof DRIVE_DOCUMENT_MODEL_FOLDERS]?.name.replace(/^\d+ - /,'')
    || type.toLocaleLowerCase('pt-BR').replace(/_/g,' ');
}

async function ensureDocumentModelFolders(accessToken:string,manifest:GoogleDriveManifest,rawType:string):Promise<{type:string;activeFolderId:string;historyFolderId:string}>{
  const type=normalizeDocumentModelType(rawType);
  let typeFolderId=manifest.folders[`documents.${type}`];
  if(!typeFolderId){
    const known=DRIVE_DOCUMENT_MODEL_FOLDERS[type as keyof typeof DRIVE_DOCUMENT_MODEL_FOLDERS];
    const folderName=known?.name||`99 - ${documentModelLabel(type)}`;
    typeFolderId=(await ensureAliasedFolder(accessToken,folderName,known?.aliases||[folderName,`99_${type}`],manifest.folders.models)).file.id;
    manifest.folders[`documents.${type}`]=typeFolderId;
  }
  for(const [lifecycle, names] of Object.entries(DRIVE_MODEL_LIFECYCLE_FOLDERS)){
    const key=`documents.${type}.${lifecycle}`;
    if(!manifest.folders[key])manifest.folders[key]=(await ensureAliasedFolder(accessToken,names.name,names.aliases,typeFolderId)).file.id;
  }
  return{type,activeFolderId:manifest.folders[`documents.${type}.00_MODELO_ATIVO`],historyFolderId:manifest.folders[`documents.${type}.01_HISTORICO_MODELOS`]};
}

async function listChildren(accessToken:string,parentId:string):Promise<DriveFile[]>{
  const params=new URLSearchParams({q:`'${escapeDriveQuery(parentId)}' in parents and trashed = false`,fields:'files(id,name,mimeType,webViewLink,parents)',pageSize:'100',spaces:'drive'});
  return (await driveJson<{files?:DriveFile[]}>(accessToken,`${DRIVE_API}/files?${params}`)).files||[];
}

export interface DriveModelFingerprint {
  variables?: string[];
  contentSha256: string;
  driveRevisionId: string;
  driveModifiedTime: string;
}

async function canonicalDocxSha256(bytes:Buffer,markers?:string[]):Promise<string>{
  const JSZip=(await import('jszip')).default;
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  if(!zip.file('word/document.xml'))throw new Error('O modelo não contém a estrutura obrigatória de um DOCX.');
  const digest=createHash('sha256');
  for(const name of Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort()){
    const part=await zip.files[name].async('nodebuffer');
    if(markers&&/^word\/(document|header\d*|footer\d*)\.xml$/.test(name)){
      const text=part.toString('utf8').replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
      markers.push(...extractModelVariables(text));
    }
    digest.update(name,'utf8');digest.update('\0');digest.update(part);digest.update('\0');
  }
  return digest.digest('hex');
}

// For native models pin the reviewed Drive version
// and structured content instead of depending on Google's DOCX converter.
const nativePrefixes=new Map([
  ['TERMO','docs-term-v1:'],['DECLARACAO','docs-declaracao-v1:'],
  ['ATA','docs-ata-v1:'],['CONVITE','docs-convite-v1:']
]);

function canonicalDocsValue(value:unknown):unknown {
  if(Array.isArray(value))return value.map(canonicalDocsValue);
  if(!value||typeof value!=='object')return value;
  const fields=value as Record<string,unknown>;
  return Object.fromEntries(Object.keys(fields).sort().map(key=>{
    const item=fields[key];
    // Temporary image URLs expire independently of the embedded image.
    // The Drive version below pins media changes as well as the document.
    if(key==='imageProperties'&&item&&typeof item==='object'){
      const {contentUri,...image}=item as Record<string,unknown>;
      return [key,canonicalDocsValue(image)];
    }
    return [key,canonicalDocsValue(item)];
  }));
}

export async function readDriveModelFingerprint(accessToken:string,fileId:string,modelType?:string):Promise<DriveModelFingerprint>{
  const metadata=await driveJson<DriveFile>(accessToken,`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime,version,headRevisionId&supportsAllDrives=true`);
  const prefix=nativePrefixes.get(modelType||'');
  if(prefix&&metadata.mimeType===GOOGLE_DOC_MIME){
    if(metadata.id!==fileId||!metadata.version)throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
    const response=await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(fileId)}?includeTabsContent=true`,{
      headers:{Authorization:`Bearer ${accessToken}`},signal:AbortSignal.timeout(20_000)
    });
    if(!response.ok)throw new Error(`Não foi possível conferir o modelo no Google Docs (${response.status}).`);
    const {revisionId,...doc}=JSON.parse((await readBoundedResponse(response,12*1024*1024)).toString('utf8'));
    if(doc.documentId!==fileId||!Array.isArray(doc.tabs)||!doc.tabs[0]?.documentTab?.body?.content?.length)
      throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
    const driveRevisionId=prefix+metadata.version;
    return {
      variables:extractModelVariables(collectGoogleDocText(doc.tabs).join('')),
      contentSha256:createHash('sha256').update(driveRevisionId+'\0'+JSON.stringify(canonicalDocsValue(doc))).digest('hex'),
      driveRevisionId,driveModifiedTime:String(metadata.modifiedTime||'')
    };
  }
  const mediaUrl=metadata.mimeType===GOOGLE_DOC_MIME
    ?`${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(DOCX_MIME)}`
    :`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const response=await fetch(mediaUrl,{headers:{Authorization:`Bearer ${accessToken}`},signal:AbortSignal.timeout(30_000)});
  if(!response.ok)throw new Error(`Não foi possível fixar a versão do modelo no Drive (${response.status}).`);
  const bytes=await readBoundedResponse(response,12*1024*1024);
  if(!bytes.length||bytes.length>12*1024*1024||bytes.subarray(0,2).toString('hex')!=='504b')throw new Error('O modelo ativo não é um DOCX válido ou ultrapassa 12 MB.');
  const markers=prefix?[] as string[]:undefined;
  return{
    contentSha256:await canonicalDocxSha256(bytes,markers),
    ...(markers?{variables:[...new Set(markers)]}:{}),
    driveRevisionId:String(metadata.headRevisionId||metadata.version||''),
    driveModifiedTime:String(metadata.modifiedTime||'')
  };
}

// A proof supplements the original approval. Only bind an unchanged legacy
// export to the very same native Drive revision, never a mismatched document.
export async function verifiedNativeProof(token:string,type:string,model:{driveFileId:string;driveRevisionId?:string;driveModifiedTime?:string;contentSha256?:string},verified:DriveModelFingerprint){
  if(!model.driveModifiedTime||!model.driveRevisionId||!/^\d+$/.test(model.driveRevisionId)
    ||model.contentSha256!==verified.contentSha256||model.driveRevisionId!==verified.driveRevisionId
    ||model.driveModifiedTime!==verified.driveModifiedTime||!nativePrefixes.has(type))return;
  const source=await readDriveModelFingerprint(token,model.driveFileId,type);
  if(source.driveRevisionId!==nativePrefixes.get(type)!+model.driveRevisionId||source.driveModifiedTime!==model.driveModifiedTime)
    throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
  return {fileId:model.driveFileId,approvedHash:verified.contentSha256,approvedRevision:verified.driveRevisionId,
    driveRevisionId:source.driveRevisionId,contentSha256:source.contentSha256};
}

export async function verifyMasterDocumentModelFingerprint(input:{accessToken:string;fileId:string;contentSha256:string;driveRevisionId?:string;driveModifiedTime?:string}):Promise<DriveModelFingerprint>{
  if(!/^[a-f0-9]{64}$/.test(String(input.contentSha256||'')))throw new DocumentModelError('DOCUMENT_MODEL_UNPUBLISHED');
  // Never upgrade a legacy fingerprint without a reviewed publication.
  const native=[...nativePrefixes].find(([,prefix])=>input.driveRevisionId?.startsWith(prefix))?.[0];
  const current=await readDriveModelFingerprint(input.accessToken,input.fileId,native);
  if((native&&input.driveRevisionId!==current.driveRevisionId)||current.contentSha256!==input.contentSha256){
    throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
  }
  return current;
}

// A snapshot is a separate, integrity-checked recovery file. The editable
// template remains the active source, so edits still require a new approval.
export async function preserveReviewedModel(token:string,type:string,fileId:string,version:number,approved:DriveModelFingerprint,rootFolderId?:string){
  const root=rootFolderId||process.env.PORTAL_DRIVE_ROOT_FOLDER_ID;
  if(!root)throw new Error('Configure a pasta privada dos modelos antes de publicar.');
  const manifest=await bootstrapGoogleDriveStructure(token,{rootFolderId:root});
  const {historyFolderId}=await ensureDocumentModelFolders(token,manifest,type);
  await verifyPrivateDriveFolder(token,historyFolderId);
  const native=approved.driveRevisionId.startsWith('docs-');
  const name='Histórico - '+documentModelLabel(type)+' - v'+version+(native?'':'.docx');
  const copy=await driveJson<DriveFile>(token,DRIVE_API+'/files/'+encodeURIComponent(fileId)+'/copy?fields=id,parents,mimeType&supportsAllDrives=true',{
    method:'POST',body:JSON.stringify({name,parents:[historyFolderId],appProperties:{portal:'portal-tcc',documentType:type,lifecycle:'historical-model'}})
  });
  if(!copy.id||copy.id===fileId||!copy.parents?.includes(historyFolderId)||copy.mimeType!==(native?GOOGLE_DOC_MIME:DOCX_MIME))
    throw new Error('O Drive não confirmou o histórico do modelo.');
  await verifyPrivateDriveFolder(token,copy.id);
  const saved=await readDriveModelFingerprint(token,copy.id,type);
  // Copies of native documents get their own document ID and version.
  if((!native&&saved.contentSha256!==approved.contentSha256)||JSON.stringify(saved.variables)!==JSON.stringify(approved.variables))
    throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
  const source=await readDriveModelFingerprint(token,fileId,type);
  if(source.contentSha256!==approved.contentSha256||source.driveRevisionId!==approved.driveRevisionId)
    throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
  return {driveFileId:copy.id,driveFileUrl:'https://drive.google.com/open?id='+encodeURIComponent(copy.id),...saved};
}

export async function readReferenceDocumentModelVersion(input: {type: ReferenceDocumentModelType; rootFolderId?: string; fileId: string; contentSha256: string; accessToken?: string}): Promise<Buffer> {
  const token = input.accessToken || await getGoogleWorkspaceAccessToken();
  const destination = await resolveReferenceDocumentModelFolder(token, input.type, input.rootFolderId);
  const url = `${DRIVE_API}/files/${encodeURIComponent(input.fileId)}`;
  const file = await driveJson<DriveFile & {trashed?: boolean}>(token, `${url}?fields=id,parents,mimeType,trashed&supportsAllDrives=true`);
  if (file.id !== input.fileId || file.mimeType !== DOCX_MIME || file.trashed !== false || !file.parents?.includes(destination.id)) throw new Error('Esta versão não está na pasta privada de referência configurada.');
  await verifyPrivateDriveFolder(token, file.id);
  const download = await fetch(`${url}?alt=media&supportsAllDrives=true`, {headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20_000)});
  if (!download.ok) throw new Error('O DOCX publicado não pôde ser baixado do Drive.');
  const bytes = await readBoundedResponse(download, 12 * 1024 * 1024);
  if (await canonicalDocxSha256(bytes) !== input.contentSha256) throw new DocumentModelError('DOCUMENT_MODEL_CONTENT_CHANGED');
  return bytes;
}

export async function verifyReferenceDocumentModelVersion(input: {type: ReferenceDocumentModelType; rootFolderId?: string; fileId: string; contentSha256: string}) {
  await readReferenceDocumentModelVersion(input);
}

export async function accessListGoogleSheetsTemplate(input:{accessToken:string;rootFolderId:string;content:Buffer}){
  const token=input.accessToken;
  await verifyPrivateDriveFolder(token,input.rootFolderId);
  const documents=await ensureAliasedFolder(token,DRIVE_FOLDER_NAMES.models,DRIVE_ACADEMIC_FOLDER_ALIASES.documents,input.rootFolderId);
  const mimeType='application/vnd.google-apps.spreadsheet';
  const name='Modelo de lista de acesso - v3';
  const previousName='MODELO_LISTA_ACESSO_V3';
  let existing=await findChild(token,name,documents.file.id,mimeType)
    ||await findChild(token,previousName,documents.file.id,mimeType);
  // Read compatibility for a template created before the two-folder layout.
  if(!existing){
    const oldSystem=await findChild(token,DRIVE_FOLDER_NAMES.system,input.rootFolderId,FOLDER_MIME);
    if(oldSystem){await verifyPrivateDriveFolder(token,oldSystem.id);existing=await findChild(token,previousName,oldSystem.id,mimeType);}
  }
  const file=existing||await uploadBinary(token,{name,parentId:documents.file.id,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',targetMimeType:mimeType,content:input.content,appProperties:{purpose:'access-list-template',schema:'3'}});
  return {id:file.id,url:`https://docs.google.com/spreadsheets/d/${encodeURIComponent(file.id)}/copy`,created:!existing};
}

export async function publishMasterDocumentModel(input:{type:string;fileName:string;content:Buffer;rootFolderName?:string;rootFolderId?:string}){
  if(!input.content.length||input.content.length>12*1024*1024)throw new Error('O modelo deve ter entre 1 byte e 12 MB.');
  if(input.content.subarray(0,2).toString('hex')!=='504b')throw new Error('O arquivo informado não é um DOCX válido.');
  const token=await getGoogleWorkspaceAccessToken();
  if (isReferenceDocumentModel(input.type)) {
    const type = input.type;
    const fingerprint = await canonicalDocxSha256(input.content);
    const destination = await resolveReferenceDocumentModelFolder(token, type, input.rootFolderId, true);
    const name = referenceModelFileName(type);
    const uploaded = await uploadBinary(token, {name, parentId: destination.id, mimeType: DOCX_MIME, content: input.content, appProperties: {documentType: type, lifecycle: 'reference-model'}});
    return await validateWrittenReferenceModel(token, uploaded, destination, fingerprint);
  }
  const manifest=await bootstrapGoogleDriveStructure(token,{rootFolderName:input.rootFolderName,rootFolderId:input.rootFolderId});
  const {type,activeFolderId,historyFolderId}=await ensureDocumentModelFolders(token,manifest,input.type);
  for(const current of await listChildren(token,activeFolderId)){
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    await driveJson(token,`${DRIVE_API}/files/${current.id}?addParents=${encodeURIComponent(historyFolderId)}&removeParents=${encodeURIComponent(activeFolderId)}&fields=id`,{method:'PATCH',body:JSON.stringify({name:`Histórico - ${documentModelLabel(type)} - ${stamp} - ${current.name}`.slice(0,180),appProperties:{documentType:type,lifecycle:'historical-model',archivedAt:new Date().toISOString()}})});
  }
  const fileName=`Modelo ativo - ${documentModelLabel(type)}.docx`;
  const uploaded=await uploadBinary(token,{name:fileName,parentId:activeFolderId,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',content:input.content,appProperties:{documentType:type,lifecycle:'active-model',uploadedBy:'master'}});
  const fingerprint=await readDriveModelFingerprint(token,uploaded.id);
  return {id:uploaded.id,name:uploaded.name,webViewLink:uploaded.webViewLink||`https://drive.google.com/file/d/${uploaded.id}/view`,rootFolderId:manifest.rootFolderId,...fingerprint};
}

function referenceModelFileName(type: ReferenceDocumentModelType): string {
  return `Modelo de referência - ${documentModelLabel(type)} - ${randomUUID()}.docx`;
}

async function validateWrittenReferenceModel(token: string, file: DriveFile, destination: {id: string; rootFolderId: string}, expectedHash: string) {
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(file.id) || file.mimeType !== DOCX_MIME || !file.parents?.includes(destination.id)) throw new Error('O Drive não confirmou a pasta do DOCX de referência.');
  await verifyPrivateDriveFolder(token, file.id);
  const verified = await readDriveModelFingerprint(token, file.id);
  if (expectedHash !== verified.contentSha256) throw new Error('O DOCX enviado ao Drive não corresponde ao arquivo original.');
  return {id: file.id, name: file.name, webViewLink: `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`, rootFolderId: destination.rootFolderId, ...verified};
}

export async function registerMasterDocumentModelFromDrive(input:{type:string;linkOrId:string;rootFolderName?:string;rootFolderId?:string}){
  if(!existingDriveModelLinkImportEnabled()){
    throw new Error('A importação por link está desativada nesta instalação. Envie o arquivo DOCX; para habilitar links, o administrador precisa autorizar explicitamente o escopo Google Drive somente leitura.');
  }
  const sourceId=extractDriveFileId(input.linkOrId);
  const token=await getGoogleWorkspaceAccessToken();
  const referenceType = isReferenceDocumentModel(input.type) ? input.type : undefined;
  const referenceFolder = referenceType ? await resolveReferenceDocumentModelFolder(token, referenceType, input.rootFolderId, true) : undefined;
  const source=await driveJson<DriveFile&{trashed?:boolean;capabilities?:{canCopy?:boolean}}>(token,`${DRIVE_API}/files/${encodeURIComponent(sourceId)}?fields=id,name,mimeType,webViewLink,parents,trashed,capabilities(canCopy)&supportsAllDrives=true`);
  if(source.trashed)throw new Error('O modelo selecionado está na lixeira.');
  if(source.mimeType!==GOOGLE_DOC_MIME&&source.mimeType!==DOCX_MIME)throw new Error('O modelo deve ser um Google Docs nativo ou um arquivo DOCX.');
  if(source.capabilities?.canCopy===false)throw new Error('A conta Google conectada não pode copiar este modelo. Compartilhe o arquivo com essa conta ou envie o DOCX.');
  if(referenceFolder){
    if(source.id!==sourceId||source.trashed!==false||source.mimeType!==DOCX_MIME||!source.parents?.includes(referenceFolder.id))throw new Error('Para importar um DOCX de referência, use um arquivo na pasta privada exibida no Portal.');
    await verifyPrivateDriveFolder(token,sourceId);
  }

  let variables:string[]=[];
  let referenceHash='';
  if(source.mimeType===GOOGLE_DOC_MIME){
    const document=await driveJson<Record<string,unknown>>(token,`https://docs.googleapis.com/v1/documents/${encodeURIComponent(sourceId)}?includeTabsContent=true`);
    variables=extractModelVariables(collectGoogleDocText(document).join('\n'));
  }else{
    const response=await fetch(`${DRIVE_API}/files/${encodeURIComponent(sourceId)}?alt=media&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20_000)});
    if(!response.ok)throw new Error(`Não foi possível validar o DOCX do Drive (${response.status}).`);
    const bytes=await readBoundedResponse(response,12*1024*1024);
    if(!bytes.length||bytes.length>12*1024*1024||bytes.subarray(0,2).toString('hex')!=='504b')throw new Error('O DOCX do Drive é inválido ou ultrapassa 12 MB.');
    if(referenceFolder)referenceHash=await canonicalDocxSha256(bytes);
    // O conteúdo será inspecionado novamente pelo motor durante a geração; aqui
    // registramos as variáveis detectáveis sem armazenar o arquivo no portal.
    const JSZip=(await import('jszip')).default;
    const zip=await JSZip.loadAsync(bytes);
    const pieces:string[]=[];
    for(const name of Object.keys(zip.files).filter(name=>/^word\/(document|header\d*|footer\d*)\.xml$/.test(name))){
      const xml=await zip.file(name)!.async('string');
      pieces.push(xml.replace(/<w:tab\/?\s*>/g,'\t').replace(/<\/w:p>/g,'\n').replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'));
    }
    variables=extractModelVariables(pieces.join('\n'));
  }

  if(referenceType&&referenceFolder){
    const copied=await driveJson<DriveFile>(token,`${DRIVE_API}/files/${encodeURIComponent(sourceId)}/copy?fields=id,name,mimeType,parents&supportsAllDrives=true`,{method:'POST',body:JSON.stringify({name:referenceModelFileName(referenceType),parents:[referenceFolder.id],appProperties:{portal:'portal-tcc',documentType:referenceType,lifecycle:'reference-model',sourceModelId:sourceId}})});
    return{...await validateWrittenReferenceModel(token,copied,referenceFolder,referenceHash),mimeType:copied.mimeType,variables};
  }

  const manifest=await bootstrapGoogleDriveStructure(token,{rootFolderName:input.rootFolderName,rootFolderId:input.rootFolderId});
  const {type,activeFolderId,historyFolderId}=await ensureDocumentModelFolders(token,manifest,input.type);
  for(const current of await listChildren(token,activeFolderId)){
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    await driveJson(token,`${DRIVE_API}/files/${current.id}?addParents=${encodeURIComponent(historyFolderId)}&removeParents=${encodeURIComponent(activeFolderId)}&fields=id`,{method:'PATCH',body:JSON.stringify({name:`Histórico - ${documentModelLabel(type)} - ${stamp} - ${current.name}`.slice(0,180),appProperties:{documentType:type,lifecycle:'historical-model',archivedAt:new Date().toISOString()}})});
  }
  const activeName=`Modelo ativo - ${documentModelLabel(type)}${source.mimeType===GOOGLE_DOC_MIME?'':'.docx'}`;
  const copied=await driveJson<DriveFile>(token,`${DRIVE_API}/files/${encodeURIComponent(sourceId)}/copy?fields=id,name,mimeType,webViewLink,parents&supportsAllDrives=true`,{method:'POST',body:JSON.stringify({name:activeName,parents:[activeFolderId],appProperties:{portal:'portal-tcc',documentType:type,lifecycle:'active-model',sourceModelId:sourceId}})});
  const fingerprint=await readDriveModelFingerprint(token,copied.id,type);
  return{id:copied.id,name:copied.name,mimeType:copied.mimeType,webViewLink:copied.webViewLink||`https://drive.google.com/file/d/${copied.id}/view`,rootFolderId:manifest.rootFolderId,variables,...fingerprint};
}

function sanitizeHeader(value: string): string { return value.replace(/[\r\n]+/g, ' ').trim(); }
function encodeMimeHeader(value: string): string {
  const safe = sanitizeHeader(value);
  if (safe.length <= 69 && /^[\x20-\x7E]*$/.test(safe)) return safe;

  const words: string[] = [];
  let word = '';
  let bytes = 0;
  for (const character of safe) {
    const size = Buffer.byteLength(character);
    if (bytes + size > 42) {
      words.push(word);
      word = '';
      bytes = 0;
    }
    word += character;
    bytes += size;
  }
  if (word) words.push(word);
  return words.map(part => `=?UTF-8?B?${Buffer.from(part, 'utf8').toString('base64')}?=`).join('\r\n ');
}

export interface GmailMessageInput { threadId?:string; messageId?:string; inReplyTo?:string; to: string; additionalRecipients?: string[]; cc?: string[]; subject: string; text: string; html?: string; attachments?: Array<{ fileName: string; mimeType: string; content: Buffer }> }

export function buildGmailRawMessage(input: GmailMessageInput, boundarySeed = Date.now().toString(36), sender?: string): string {
  const alternativeBoundary = `portal-tcc-alt-${boundarySeed}`;
  const encodedBody=(value:string)=>Buffer.from(value,'utf8').toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
  const body = input.html
    ? [
        `Content-Type: multipart/alternative; boundary="${alternativeBoundary}"`,
        '',
        `--${alternativeBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        encodedBody(input.text),
        `--${alternativeBoundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        encodedBody(input.html),
        `--${alternativeBoundary}--`
      ].join('\r\n')
    : ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', encodedBody(input.text)].join('\r\n');
  const attachments=input.attachments||[];
  const attachmentBytes=attachments.reduce((sum,item)=>sum+item.content.length,0);
  if(attachmentBytes>20*1024*1024)throw new Error('Os anexos do e-mail ultrapassam o limite seguro de 20 MB.');
  const mixedBoundary=`portal-tcc-mixed-${boundarySeed}`;
  const content=attachments.length?[
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    body,
    ...attachments.flatMap(item=>{
      const fileName=sanitizeHeader(item.fileName).replace(/["\\]/g,'_').slice(0,180)||'documento.pdf';
      const encoded=item.content.toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
      return [`--${mixedBoundary}`,`Content-Type: ${sanitizeHeader(item.mimeType)||'application/octet-stream'}; name="${fileName}"`,'Content-Transfer-Encoding: base64',`Content-Disposition: attachment; filename="${fileName}"`,'',encoded];
    }),
    `--${mixedBoundary}--`
  ].join('\r\n'):body;
  const additionalRecipients=(input.additionalRecipients||[]).map(email=>{
    if(!isEmailHeaderAddress(email))throw new Error('Destinatário inválido.');
    return email.trim().toLowerCase();
  });
  return [
    ...(sender ? [`From: ${sender}`] : []),
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `To: ${[sanitizeHeader(input.to),...additionalRecipients].join(', ')}`,
    ...(input.cc?.length?[`Cc: ${input.cc.map(email=>{if(!isEmailHeaderAddress(email))throw new Error('E-mail de cópia inválido.');return email.trim().toLowerCase();}).join(', ')}`]:[]),
    `Subject: ${encodeMimeHeader(input.subject)}`,
    ...(input.messageId?[`Message-ID: <${sanitizeHeader(input.messageId)}>`]:[]),
    ...(input.inReplyTo?[`In-Reply-To: <${sanitizeHeader(input.inReplyTo)}>`,`References: <${sanitizeHeader(input.inReplyTo)}>`]:[]),
    'MIME-Version: 1.0',
    content
  ].join('\r\n');
}

export async function sendGmailMessage(input: GmailMessageInput): Promise<{id?:string;threadId?:string;sender?:string}> {
  // The authenticated account's email comes from the same credential read used
  // for the token; no extra userinfo/profile request or secret lookup is needed.
  let credentials:Awaited<ReturnType<typeof getGoogleWorkspaceCredentials>>,raw:string;
  try {
    credentials = await getGoogleWorkspaceCredentials();
    const {sender} = credentials;
    const messageId = input.messageId ?? (sender ? `${randomUUID()}@${sender.split('@')[1]}` : undefined);
    raw = buildGmailRawMessage({...input, messageId}, undefined, sender);
  } catch (error) {
    throw new GmailDeliveryError(error instanceof Error?error.message:'Não foi possível preparar o envio ao Gmail.','NOT_SENT');
  }
  const {accessToken,sender}=credentials;
  let response:Response;
  try { response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ raw: Buffer.from(raw, 'utf8').toString('base64url'),...(input.threadId?{threadId:input.threadId}:{}) }),
    signal: AbortSignal.timeout(20_000)
  }); } catch (error) {
    throw new GmailDeliveryError(error instanceof Error?error.message:'O retorno do Gmail não foi confirmado.','UNCERTAIN');
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new GmailDeliveryError(String(payload?.error?.message || `Gmail respondeu ${response.status}.`),'REJECTED',response.status);
  }
  const payload = await response.json().catch(() => null);
  const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
  if (!id) {
    throw new GmailDeliveryError('O Gmail respondeu sem confirmar o identificador da mensagem.', 'UNCERTAIN');
  }
  return {id,threadId:typeof payload.threadId==='string'?payload.threadId:undefined,sender};
}

/** Delete only events bound to this exact TCC in the configured calendar. */
export async function deleteProcessCalendarEvents(input:{accessToken:string;calendarId:string;processId:string;protocol:string;deletedAt?:string}):Promise<void>{
 const base=`${CALENDAR_API}/calendars/${encodeURIComponent(input.calendarId)}/events`;
 const found=new Map<string,any>();
 for(const property of [`portalTccProcessId=${input.processId}`,`portalTccProtocol=${input.protocol}`]){
  let pageToken='';do{
   const page=await googleCalendarJson<{items?:any[];nextPageToken?:string}>(input.accessToken,`${base}?maxResults=2500&privateExtendedProperty=${encodeURIComponent(property)}${pageToken?'&pageToken='+encodeURIComponent(pageToken):''}`);
   for(const event of page.items||[]){const tag=event.extendedProperties?.private||{};if(tag.portalTccProcessId===input.processId||!tag.portalTccProcessId&&tag.portalTccProtocol===input.protocol&&(!input.deletedAt||event.created&&Date.parse(event.created)<=Date.parse(input.deletedAt)))found.set(event.id,event);}
   pageToken=page.nextPageToken||'';
  }while(pageToken);
 }
 for(const id of found.keys()){
  const response=await fetch(`${base}/${encodeURIComponent(id)}?sendUpdates=none`,{method:'DELETE',headers:{Authorization:`Bearer ${input.accessToken}`},signal:AbortSignal.timeout(15000)});
  if(!response.ok&&![404,410].includes(response.status))throw Error(`Google Calendar: remoção pendente (${response.status}).`);
 }
}

/** Master publication only. The derivative remains private in the approved 07 folder. */
export async function prepareAttendanceReferencePdf(input:{fileId:string;sourceContentSha256:string;sourceVersion:number;rootFolderId?:string}):Promise<PublicBlankPdfArtifact>{
  const token=await getGoogleWorkspaceAccessToken();
  const bytes=await readReferenceDocumentModelVersion({type:'DECLARACAO_COMPARECIMENTO',fileId:input.fileId,contentSha256:input.sourceContentSha256,rootFolderId:input.rootFolderId,accessToken:token});
  const folder=await resolveReferenceDocumentModelFolder(token,'DECLARACAO_COMPARECIMENTO',input.rootFolderId,true);
  const pdf=await renderBlankAttendanceReferencePdf({accessToken:token,fileId:input.fileId,verifiedDocxBytes:bytes,temporaryParentId:folder.id});
  if(pdf.length>2*1024*1024||pdf.subarray(0,5).toString()!=='%PDF-')throw new Error('PDF em branco inválido ou maior que 2 MB.');
  const sha256=createHash('sha256').update(pdf).digest('hex');
  const fileName=`Declaração de comparecimento - PDF aprovado do modelo v${input.sourceVersion} - ${sha256.slice(0,16)}.pdf`;
  const file=await uploadBinary(token,{name:fileName,parentId:folder.id,mimeType:'application/pdf',content:pdf,appProperties:{documentType:'DECLARACAO_COMPARECIMENTO',lifecycle:'approved-blank-reference',sourceContentSha256:input.sourceContentSha256,sourceVersion:String(input.sourceVersion),sha256}});
  const artifact={driveFileId:file.id,sha256,byteLength:pdf.length,sourceContentSha256:input.sourceContentSha256,sourceVersion:input.sourceVersion,publishedAt:new Date().toISOString()};
  await readAttendanceReferencePdf(artifact,input.rootFolderId,token);
  return artifact;
}
/** Read-only: never creates, converts, exports or grants permissions. */
export async function readAttendanceReferencePdf(artifact:PublicBlankPdfArtifact,rootFolderId?:string,accessToken?:string):Promise<Buffer>{
  const token=accessToken||await getGoogleWorkspaceAccessToken();
  const folder=await resolveReferenceDocumentModelFolder(token,'DECLARACAO_COMPARECIMENTO',rootFolderId);
  const file=await driveJson<DriveFile&{trashed?:boolean}>(token,`${DRIVE_API}/files/${encodeURIComponent(artifact.driveFileId)}?fields=id,mimeType,parents,trashed&supportsAllDrives=true`);
  if(file.mimeType!=='application/pdf'||file.trashed!==false||!file.parents?.includes(folder.id))throw new Error('PDF aprovado fora da pasta 07 privada.');
  await verifyPrivateDriveFolder(token,file.id);
  const response=await fetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('Não foi possível ler o PDF aprovado.');
  const bytes=await readBoundedResponse(response,2*1024*1024);
  if(bytes.length!==artifact.byteLength||bytes.subarray(0,5).toString()!=='%PDF-'||createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new Error('O PDF aprovado diverge da versão publicada.');
  return bytes;
}
