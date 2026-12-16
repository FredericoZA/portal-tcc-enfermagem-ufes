import type { SignatureJob, SignatureJobStatus, SignatureSignerStatus } from '../../src/types';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'crypto';
import { loadIntegrationSecret, saveIntegrationSecret } from './integrationSecrets';

const API_BASE = 'https://plataforma.astenassinatura.com.br/api';
const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_ASTEN_JSON_BYTES = 72 * 1024 * 1024;
const MAX_ASTEN_PDF_BYTES = 50 * 1024 * 1024;
const MAX_ASTEN_TOKEN_LENGTH = 4096;
const MAX_PROVIDER_ERROR_LENGTH = 300;
const MAX_ASTEN_SESSION_ID_LENGTH = 16 * 1024;
const ASTEN_WEBHOOK_PATH = '/api/integrations/asten/webhook';
type Service = 'getIdentificador' | 'getRepositoriosDoUsuario' | 'getPastasDoRepositorio' | 'getDadosPasta' | 'inserirEnvelope' | 'encaminharEnvelopeParaAssinaturas' | 'getDadosEnvelope' | 'getSignatariosPorEnvelope' | 'downloadPDFEnvelopeDocs' | 'getDocumentosEXMLsAssinadosDoEnvelope' | 'reenviarLinksDeAssinatura' | 'cancelarEnvelope' | 'expurgarEnvelope';
const allowed = new Set<Service>(['getIdentificador','getRepositoriosDoUsuario','getPastasDoRepositorio','getDadosPasta','inserirEnvelope','encaminharEnvelopeParaAssinaturas','getDadosEnvelope','getSignatariosPorEnvelope','downloadPDFEnvelopeDocs','getDocumentosEXMLsAssinadosDoEnvelope','reenviarLinksDeAssinatura','cancelarEnvelope','expurgarEnvelope']);
interface Session { token: string; ownerEmail: string; identifier: string; repositoryId?: number; expiresAt: number; }
const sessions = new Map<string, Session>();
const readonlyAstenServices = new Set<Service>(['getIdentificador', 'getRepositoriosDoUsuario', 'getPastasDoRepositorio', 'getDadosPasta', 'getDadosEnvelope', 'getSignatariosPorEnvelope', 'downloadPDFEnvelopeDocs', 'getDocumentosEXMLsAssinadosDoEnvelope']);
// Dupla autorização: credencial validada não autoriza enviar documentos.
// Em produção, uma autorização de release adicional evita que variáveis antigas
// da Vercel liberem assinaturas automaticamente na publicação desta revisão.
const enabled = () =>
  process.env.ASTEN_INTEGRATION_ENABLED === 'true' &&
  process.env.ASTEN_PILOT_APPROVED === 'true' &&
  (process.env.NODE_ENV !== 'production' && !process.env.VERCEL ||
    process.env.ASTEN_PRODUCTION_RELEASE_APPROVED === 'true');
const storedToken = () => process.env.ASTEN_ALLOW_STORED_TOKEN === 'true' ? String(process.env.ASTEN_API_KEY || '').trim() || null : null;
const MIN_WEBHOOK_SECRET_LENGTH = 32;

function assertValidAstenToken(token: string): void {
  if (token.length < 12 || token.length > MAX_ASTEN_TOKEN_LENGTH || /[\u0000-\u001f\u007f]/.test(token)) {
    throw new Error('Configuração Asten inválida.');
  }
}

function safeProviderError(value: unknown, token: string, fallback: string): string {
  let message = String(value || fallback).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (token) message = message.split(token).join('[credencial omitida]');
  return (message || fallback).slice(0, MAX_PROVIDER_ERROR_LENGTH);
}

export interface AstenSecurityPreflight {
  callbackUrl: string;
  callbackUrlSecure: boolean;
  callbackSameOrigin: boolean;
  callbackEndpointValid: boolean;
  webhookSecretStrong: boolean;
  webhookSecretSeparated: boolean;
  signerLoginRequired: boolean;
  signerCodeRequired: boolean;
  authenticationMethodSupported: boolean;
  callbackConfigured: boolean;
  issues: string[];
}

function isSecureCallbackUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function getAstenSecurityPreflight(): AstenSecurityPreflight {
  const callbackUrl = String(process.env.ASTEN_CALLBACK_URL || '').trim();
  const webhookSecret = String(process.env.ASTEN_WEBHOOK_SECRET || '').trim();
  const callbackUrlSecure = isSecureCallbackUrl(callbackUrl);
  const expectedPortalUrl = String(process.env.PORTAL_PUBLIC_URL || process.env.APP_URL || '').trim();
  let callbackSameOrigin = false;
  let callbackEndpointValid = false;
  if (callbackUrlSecure) {
    try {
      const parsedCallback = new URL(callbackUrl);
      callbackEndpointValid =
        parsedCallback.pathname === ASTEN_WEBHOOK_PATH &&
        parsedCallback.search === '' &&
        parsedCallback.hash === '';
      if (expectedPortalUrl) callbackSameOrigin = parsedCallback.origin === new URL(expectedPortalUrl).origin;
    } catch {
      callbackSameOrigin = false;
      callbackEndpointValid = false;
    }
  }
  const webhookSecretStrong =
    webhookSecret.length >= MIN_WEBHOOK_SECRET_LENGTH &&
    webhookSecret.length <= 4096 &&
    !/[\u0000-\u001f\u007f]/.test(webhookSecret);
  const otherSecrets = [
    process.env.PORTAL_SESSION_SECRET,
    process.env.PORTAL_OTP_PEPPER,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY,
    process.env.PORTAL_SECRET_ENCRYPTION_KEY_V2,
    process.env.PORTAL_VERIFICATION_SECRET,
    process.env.PORTAL_UPLOAD_BINDING_SECRET,
    process.env.CRON_SECRET,
    process.env.ASTEN_SESSION_ENCRYPTION_KEY
  ].map(value => String(value || '').trim()).filter(Boolean);
  const webhookSecretSeparated = Boolean(webhookSecret) && !otherSecrets.includes(webhookSecret);
  const signerLoginRequired = process.env.ASTEN_REQUIRE_LOGIN !== 'false';
  // Asten exigirCodigo requires a manually distributed code, not delivered by the provider.
  const signerCodeRequired = process.env.ASTEN_REQUIRE_CODE !== 'false';
  // O provedor exige SMS para envelopes confidenciais; os celulares são validados por signatário antes da criação.
  const profile=String(process.env.ASTEN_SIGNING_PROFILE||'CONFIDENTIAL_SMS');
  const emailProfile=profile==='EMAIL_LINK'||profile==='EMAIL_LOGIN';
  const authenticationMethodSupported = emailProfile ? Number(process.env.ASTEN_AUTHENTICATION_OPTION||0)===0 : profile==='CONFIDENTIAL_SMS'&&Number(process.env.ASTEN_AUTHENTICATION_OPTION || 0) === 4;
  const signerAccessConfigured=profile==='EMAIL_LINK'?!signerLoginRequired:signerLoginRequired;
  const issues: string[] = [];
  if (!callbackUrlSecure) issues.push('Configure ASTEN_CALLBACK_URL com uma URL HTTPS válida, sem credenciais embutidas.');
  if (!expectedPortalUrl) issues.push('Configure PORTAL_PUBLIC_URL para validar a origem do callback Asten.');
  if (!callbackSameOrigin) issues.push('ASTEN_CALLBACK_URL deve usar a mesma origem pública do portal.');
  if (!callbackEndpointValid) issues.push(`ASTEN_CALLBACK_URL deve apontar exatamente para ${ASTEN_WEBHOOK_PATH}, sem query string ou fragmento.`);
  if (!webhookSecretStrong) issues.push(`Configure ASTEN_WEBHOOK_SECRET com pelo menos ${MIN_WEBHOOK_SECRET_LENGTH} caracteres válidos e sem controles.`);
  if (!webhookSecretSeparated) issues.push('ASTEN_WEBHOOK_SECRET deve ser exclusivo e diferente dos demais segredos do portal.');
  if (!signerAccessConfigured) issues.push('ASTEN_REQUIRE_LOGIN deve corresponder ao perfil de assinatura escolhido.');
  if (signerCodeRequired) issues.push('Defina ASTEN_REQUIRE_CODE=false: o código manual não dispõe de entrega independente segura.');
  if (!authenticationMethodSupported) issues.push('Configure o perfil Asten: CONFIDENTIAL_SMS usa autenticação 4; EMAIL_LINK e EMAIL_LOGIN usam 0, sem SMS.');
  return {
    callbackUrl,
    callbackUrlSecure,
    callbackSameOrigin,
    callbackEndpointValid,
    webhookSecretStrong,
    webhookSecretSeparated,
    signerLoginRequired,
    signerCodeRequired,
    authenticationMethodSupported,
    callbackConfigured:
      callbackUrlSecure &&
      callbackSameOrigin &&
      callbackEndpointValid &&
      webhookSecretStrong &&
      webhookSecretSeparated &&
      signerAccessConfigured &&
      !signerCodeRequired &&
      authenticationMethodSupported,
    issues
  };
}

export function assertAstenDispatchPreflight(): AstenSecurityPreflight {
  const preflight = getAstenSecurityPreflight();
  if (!preflight.callbackConfigured) {
    throw new Error(`O envio Asten está bloqueado: ${preflight.issues.join(' ')}`);
  }
  return preflight;
}
const sessionEncryptionKey = (): Buffer | null => {
  const raw = String(process.env.ASTEN_SESSION_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  try { const key = Buffer.from(raw, 'base64'); return key.length === 32 ? key : null; } catch { return null; }
};

function sealSession(session: Session): string {
  const key = sessionEncryptionKey();
  if (!key) throw new Error('A chave de sessão Asten do servidor não foi configurada.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('portal-tcc-asten-session-v1'));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}

function openSealedSession(id: string): Session | null {
  if (id.length > MAX_ASTEN_SESSION_ID_LENGTH) throw new Error('Sessão Asten inválida ou adulterada.');
  if (!id.startsWith('v1.')) return null;
  const key = sessionEncryptionKey();
  if (!key) throw new Error('A chave de sessão Asten do servidor não está disponível.');
  try {
    const [, iv, tag, encrypted] = id.split('.');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from('portal-tcc-asten-session-v1'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8')) as Session;
  } catch { throw new Error('Sessão Asten inválida ou adulterada.'); }
}

export class AstenAuthorizationRejectedError extends Error {}

export async function callAsten(service: Service, params: Record<string, unknown>, token: string, timeoutMs = 30_000): Promise<any> {
  // Consulta de envelopes existentes permanece disponível durante suspensão de novos envios.
  // Mutações de envelopes exigem autorização dupla e permanecem bloqueadas no modo seguro.
  if (!enabled() && !readonlyAstenServices.has(service)) throw new Error('A integração Asten está bloqueada para operações de documentos.');
  if (!allowed.has(service)) throw new Error('Serviço Asten não permitido.');
  const apiToken = String(token || '').trim();
  if (new URL(API_BASE).protocol !== 'https:' || new URL(API_BASE).hostname !== 'plataforma.astenassinatura.com.br') throw new Error('Configuração Asten inválida.');
  assertValidAstenToken(apiToken);
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE}/${service}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-api-key': apiToken },
      body: JSON.stringify({ params }),
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store'
    });
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_ASTEN_JSON_BYTES) throw new Error('A resposta da Asten excedeu o limite seguro do portal.');
    const raw = await response.text();
    if (Buffer.byteLength(raw, 'utf8') > MAX_ASTEN_JSON_BYTES) throw new Error('A resposta da Asten excedeu o limite seguro do portal.');
    let payload;
    try { payload = JSON.parse(raw); }
    catch { payload = null; }
    if (!response.ok || payload?.error) {
      if (response.status === 401 || response.status === 403) {
        throw new AstenAuthorizationRejectedError('Asten rejeitou a credencial ou a autorização da conta.');
      }
      const fallback = `Asten respondeu ${response.status}.`;
      const providerError = typeof payload?.error === 'string' ? payload.error : payload?.error?.message || payload?.error?.descricao;
      throw new Error(safeProviderError(providerError, apiToken, fallback));
    }
    const result=payload?.response ?? payload;
    if (!result || typeof result !== 'object' || (!Array.isArray(result) && !Object.keys(result).length)) {
      throw new Error('A Asten não retornou uma resposta válida para a operação.');
    }
    let confirmed = false;
    for (const source of [result, result.data]) {
      const providerNotices = source?.listaAvisos?.aviso;
      const notices = Array.isArray(providerNotices) ? providerNotices : providerNotices ? [providerNotices] : [];
      const failure = notices.find((notice: any) => String(notice?.tipo || '').toUpperCase() === 'E');
      if (failure) throw new Error(safeProviderError(failure.mensagem, apiToken, 'A Asten rejeitou a operação.'));
      confirmed ||= notices.some((notice: any) => String(notice?.tipo || '').toUpperCase() === 'S');
    }
    if ((service === 'encaminharEnvelopeParaAssinaturas' || service === 'expurgarEnvelope') && !confirmed) {
      throw new Error(service === 'expurgarEnvelope' ? 'A ASTEN não confirmou a exclusão definitiva do envelope.' : 'A Asten não confirmou o encaminhamento do envelope.');
    }
    return result;
  } finally { clearTimeout(timer); }
}

export class AstenRepositorySelectionError extends Error {
  readonly code = 'ASTEN_REPOSITORY_SELECTION_REQUIRED';
  constructor(readonly repositories: Array<{id: number; name: string}>) {
    super('Escolha o repositório Asten para guardar os documentos. ASTEN_REPOSITORY_ID não foi definido.');
  }
}

export function parseAstenAccountAndRepository(identity: unknown, repositories: unknown, configuredRepositoryId: string | undefined): {identifier:string;repositoryId:number} {
  const ownerId=Number((identity as any)?.Usuario?.id);
  if(!Number.isSafeInteger(ownerId)||ownerId<=0)throw new Error('A Asten não retornou Usuario.id válido para esta conta.');
  if(!Array.isArray(repositories))throw new Error('A Asten não retornou a lista de repositórios esperada.');
  const authorized=repositories.filter((item:any)=>{
    const id=Number(item?.id),owner=Number(item?.Usuario?.id);
    return Number.isSafeInteger(id)&&id>0&&owner===ownerId&&(item?.isProprietario==='S'||item?.compartilharCriacaoDocs==='S');
  });
  const requested=String(configuredRepositoryId||'').trim();
  if(requested&&!/^[1-9][0-9]*$/.test(requested))throw new Error('ASTEN_REPOSITORY_ID deve ser um ID numérico válido.');
  if (!requested && authorized.length > 1) throw new AstenRepositorySelectionError(authorized.map((item:any) => ({id: Number(item.id), name: String(item.nome || item.descricao || `Repositório ${item.id}`).slice(0, 160)})));
  const selected=requested?authorized.find((item:any)=>Number(item.id)===Number(requested)):authorized.length===1?authorized[0]:undefined;
  if(!selected)throw new Error(requested?'O repositório Asten informado não pertence à conta ou não permite criar envelopes.':'Nenhum repositório Asten autorizado para criar documentos foi localizado. Confira os repositórios e as permissões da conta na Asten.');
  return {identifier:String(ownerId),repositoryId:Number(selected.id)};
}
export async function createEphemeralAstenSession(ownerEmail: string, suppliedToken?: string) {
  const token = String(suppliedToken || storedToken() || '').trim();
  if (!token) throw new Error('Informe o token Asten para esta sessão protegida. Ele não será persistido.');
  const identity = await callAsten('getIdentificador', {}, token);
  const ownerId=Number(identity?.Usuario?.id);
  if(!Number.isSafeInteger(ownerId)||ownerId<=0)throw new Error('A Asten não retornou o ID da conta.');
  const repositories=await callAsten('getRepositoriosDoUsuario',{idProprietario:ownerId},token);
  const account=parseAstenAccountAndRepository(identity,repositories,process.env.ASTEN_REPOSITORY_ID);
  const id = randomBytes(32).toString('base64url');
  const session: Session = { token, ownerEmail: ownerEmail.toLowerCase(), identifier:account.identifier, repositoryId:account.repositoryId, expiresAt: Date.now() + SESSION_TTL_MS };
  const key = sessionEncryptionKey();
  if (!key && (process.env.VERCEL || process.env.NODE_ENV === 'production')) throw new Error('Configure ASTEN_SESSION_ENCRYPTION_KEY antes de usar sessões temporárias em produção.');
  const sessionId = key ? sealSession(session) : id;
  if (!key) sessions.set(id, session);
  purge();
  return { sessionId, expiresAt: new Date(session.expiresAt).toISOString(), astenIdentifier: session.identifier, repositoryConfigured: Boolean(session.repositoryId) };
}
function purge() { for (const [id, session] of sessions) if (session.expiresAt <= Date.now()) sessions.delete(id); }
export function getEphemeralAstenSession(id: string, email: string): Session { purge(); const session = openSealedSession(id) || sessions.get(id); if (!session || session.expiresAt <= Date.now()) throw new Error('Sessão Asten ausente ou expirada.'); if (session.ownerEmail !== email.toLowerCase()) throw new Error('Sessão Asten pertence a outro usuário.'); return session; }

export function getAstenIntegrationStatus() {
  const stored = Boolean(storedToken());
  purge();
  const activeSession = sessions.size > 0;
  const statelessSessionReady = Boolean(sessionEncryptionKey());
  const security = getAstenSecurityPreflight();
  const credentialReady = stored || statelessSessionReady || (!process.env.VERCEL && process.env.NODE_ENV !== 'production');
  return { enabled: enabled(), mode: enabled() ? (stored ? 'SERVER_SECRET' : statelessSessionReady ? 'STATELESS_ENCRYPTED_SESSION' : 'EPHEMERAL_SESSION') : 'DISABLED', configured: stored || statelessSessionReady || activeSession, dispatchEnabled: enabled() && credentialReady && security.callbackConfigured, sessionTtlMinutes: 10, callbackConfigured: security.callbackConfigured, securityIssues: security.issues, securityMessage: !enabled() ? 'Integração bloqueada. Ative somente depois de configurar autenticação e segredos no servidor.' : security.callbackConfigured ? 'Todo envio exige autenticação, callback HTTPS e webhook autenticado.' : `Envio bloqueado: ${security.issues.join(' ')}` } as const;
}

export async function connectPersistentAsten(tokenInput: string, repositoryId?: string) {
  const token = String(tokenInput || '').trim();
  if (!token) throw new Error('Informe o token da API Asten.');
  const identity = await callAsten('getIdentificador', {}, token);
  const ownerId=Number(identity?.Usuario?.id);
  if(!Number.isSafeInteger(ownerId)||ownerId<=0)throw new Error('A Asten não retornou o ID da conta.');
  const repositories=await callAsten('getRepositoriosDoUsuario',{idProprietario:ownerId},token);
  const {repositoryId: selectedRepositoryId,identifier}=parseAstenAccountAndRepository(identity,repositories,repositoryId || process.env.ASTEN_REPOSITORY_ID);
  await saveIntegrationSecret('asten', token, {
    identifier,
    repositoryId: selectedRepositoryId,
    validatedContractVersion:2,
    connectedAt: new Date().toISOString()
  });
  return { identifier, repositoryId: selectedRepositoryId, connectedAt: new Date().toISOString() };
}

export async function getPersistentAstenConnection(): Promise<{ token: string; identifier: string; repositoryId: number } | null> {
  const stored = await loadIntegrationSecret('asten').catch(() => null);
  if (!stored?.value||stored.metadata?.validatedContractVersion!==2) return null;
  const repositoryId = Number(stored.metadata?.repositoryId || process.env.ASTEN_REPOSITORY_ID || 0);
  if (!repositoryId) return null;
  return { token: stored.value, identifier: String(stored.metadata?.identifier || ''), repositoryId };
}

export async function getPersistentAstenStatus() {
  const connection = await getPersistentAstenConnection();
  const security = getAstenSecurityPreflight();
  return {
    enabled: enabled(),
    mode: enabled() ? 'ENCRYPTED_PERSISTENT_TOKEN' : 'DISABLED',
    configured: Boolean(connection),
    dispatchEnabled: enabled() && Boolean(connection) && security.callbackConfigured,
    sessionTtlMinutes: 0,
    callbackConfigured: security.callbackConfigured,
    securityIssues: security.issues,
    connectedIdentifier: connection?.identifier || '',
    securityMessage: !enabled()
      ? 'Envio Asten desativado no servidor. A conexão de leitura pode continuar ativa; confira a liberação da integração, do piloto e da produção.'
      : !connection
      ? 'Conecte a conta Asten em Configurações. O token nunca é devolvido ao navegador.'
      : security.callbackConfigured
        ? 'Token criptografado no servidor, callback HTTPS e webhook autenticado. O envio ocorre somente por ação autorizada.'
        : `Envio bloqueado: ${security.issues.join(' ')}`
  } as const;
}

export async function getAstenSignerPhones(): Promise<Record<string,string>> {
  const stored=await loadIntegrationSecret('asten_signer_contacts');
  if(!stored)return {};
  const origin=new URL(String(process.env.APP_URL||process.env.PORTAL_PUBLIC_URL||'')).origin;
  if(stored.metadata.portalOrigin!==origin)throw new Error('Os contatos Asten pertencem a outra instalação.');
  const contacts=JSON.parse(stored.value) as Record<string,string>;
  if(!contacts||Array.isArray(contacts)||typeof contacts!=='object')throw new Error('Contatos Asten inválidos.');
  for(const[email,phone]of Object.entries(contacts))if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||!/^\d{10,13}$/.test(String(phone)))throw new Error('Contato Asten inválido.');
  return contacts;
}

export type AstenSigningProfile='CONFIDENTIAL_SMS'|'EMAIL_LOGIN'|'EMAIL_LINK';
export function getAstenSigningProfile():AstenSigningProfile {
  const profile=process.env.ASTEN_SIGNING_PROFILE||'CONFIDENTIAL_SMS';
  if(!['CONFIDENTIAL_SMS','EMAIL_LOGIN','EMAIL_LINK'].includes(profile))throw new Error('Perfil de assinatura Asten inválido.');
  return profile as AstenSigningProfile;
}
export function buildAstenEnvelopeParams(input: { description: string; fileName: string; mimeType: string; contentBase64: string; signers: Array<{name:string;email:string;order:number;cellphone?:string}>; repositoryId?: number; folderId?:number; authenticationProfile?:AstenSigningProfile; }) {
  if (!Number.isSafeInteger(input.repositoryId) || input.repositoryId <= 0) throw new Error('Nenhum repositório Asten válido foi localizado.');
  if (input.folderId !== undefined && (!Number.isSafeInteger(input.folderId) || input.folderId <= 0)) throw new Error('A pasta Asten informada é inválida.');
  const security = assertAstenDispatchPreflight();
  const description = String(input.description || '').trim();
  const fileName = String(input.fileName || '').trim();
  const mimeType = String(input.mimeType || '').trim().toLowerCase();
  const compactBase64 = String(input.contentBase64 || '').replace(/\s/g, '');
  if (!description || description.length > 300) throw new Error('Descrição do envelope Asten inválida.');
  if (!fileName.toLowerCase().endsWith('.pdf') || fileName.length > 180 || /[\r\n]/.test(fileName)) throw new Error('Nome do PDF Asten inválido.');
  if (mimeType !== 'application/pdf') throw new Error('Somente PDF pode ser encaminhado à Asten.');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compactBase64) || compactBase64.length > Math.ceil(MAX_ASTEN_PDF_BYTES * 4 / 3) + 4) throw new Error('Conteúdo PDF Asten inválido ou acima do limite seguro.');
  const pdf = Buffer.from(compactBase64, 'base64');
  if (!pdf.length || pdf.length > MAX_ASTEN_PDF_BYTES || pdf.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('Conteúdo PDF Asten inválido ou acima do limite seguro.');
  if (!Array.isArray(input.signers) || input.signers.length < 1 || input.signers.length > 20) throw new Error('A lista de signatários Asten é inválida.');
  const normalizedSigners = input.signers.map((signer) => ({
    name: String(signer.name || '').trim(),
    email: String(signer.email || '').trim().toLowerCase(),
    order: Number(signer.order),
    cellphone: signer.cellphone === undefined ? undefined : String(signer.cellphone).replace(/[\s()+-]/g,'')
  }));
  if (normalizedSigners.some((signer) => !signer.name || signer.name.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(signer.email) || !Number.isSafeInteger(signer.order) || signer.order < 1 || signer.order > 50)) {
    throw new Error('Há signatário Asten com nome, e-mail ou ordem inválidos.');
  }
  if (new Set(normalizedSigners.map((signer) => signer.email)).size !== normalizedSigners.length) throw new Error('A lista Asten contém signatários duplicados.');
  if(normalizedSigners.some(signer=>signer.cellphone!==undefined&&!/^\d{10,13}$/.test(signer.cellphone)))throw new Error('Celular do signatário Asten inválido.');
  const profile=input.authenticationProfile||getAstenSigningProfile();
  if(!['CONFIDENTIAL_SMS','EMAIL_LOGIN','EMAIL_LINK'].includes(profile))throw new Error('Perfil de assinatura Asten inválido.');
  const sms=profile==='CONFIDENTIAL_SMS';
  if(sms&&normalizedSigners.some(signer=>!signer.cellphone))throw new Error('Informe o celular autorizado de todos os signatários antes de criar o envelope confidencial Asten.');
  const envelope: Record<string, unknown> = { descricao: description, usarOrdem:'S', Repositorio: { id: input.repositoryId }, listaDocumentos: { Documento: [{ nomeArquivo: fileName, mimeType, conteudo: compactBase64 }] }, listaSignatariosEnvelope: { SignatarioEnvelope: normalizedSigners.map((s) => ({ ordem: s.order, ConfigAssinatura: { emailSignatario: s.email, nomeSignatario: s.name, ...(sms&&s.cellphone ? {celularSignatario:s.cellphone} : {}), opcaoAutenticacao: sms?'4':null, tipoAssinatura: 1, permitirDelegar: 'N', exigirLogin: profile==='EMAIL_LINK'?'N':'S', exigirCodigo: 'N', exigirDadosIdentif: profile==='EMAIL_LINK'?'N':'S' } })) }, confidencial: sms?'S':'N', exigirLeitura: 'S', bloquearDesenhoPaginas: 'S' };
  if (input.folderId !== undefined) envelope.Pasta = { id: input.folderId };
  envelope.urlCallback = security.callbackUrl;
  envelope.urlCallbackHeaderProp = 'x-portal-webhook-key';
  envelope.urlCallbackHeaderValue = String(process.env.ASTEN_WEBHOOK_SECRET || '').trim();
  return { Envelope: envelope, encaminharImediatamente: 'N', detectarCampos: 'N', detectarModeloSimilar:'N', verificarDuplicidadeConteudo: 'S', processarImagensEmSegundoPlano: 'N' };
}
export function assertAstenEnvelopeAuthentication(response:unknown, expected:Array<{email:string;order:number;cellphone?:string}>,profile:AstenSigningProfile='CONFIDENTIAL_SMS'):void {
  const actual:Array<{email:string;order:number;config:any}>=[];
  const visit=(value:any):void=>{
    if(Array.isArray(value)){value.forEach(visit);return;}
    if(!value||typeof value!=='object')return;
    const config=value.ConfigAssinatura||value.configAssinatura;
    if(config?.emailSignatario){actual.push({email:String(config.emailSignatario).trim().toLowerCase(),order:Number(value.ordem),config});return;}
    Object.values(value).forEach(visit);
  };
  visit(response);
  if(actual.length!==expected.length||expected.some(wanted=>!actual.some(s=>s.email===wanted.email.trim().toLowerCase()&&s.order===wanted.order)))throw new Error('Os signatários gravados na Asten divergem do envio aprovado.');
  for(const signer of actual){
    const wanted=expected.find(s=>s.email.trim().toLowerCase()===signer.email&&s.order===signer.order)!;
    const c=signer.config;
    const sms=profile==='CONFIDENTIAL_SMS';
    const authenticationMatches=sms?String(c.opcaoAutenticacao)==='4':(c.opcaoAutenticacao===undefined||c.opcaoAutenticacao===null||['','0'].includes(String(c.opcaoAutenticacao).trim()));
    const phoneMatches=!sms||(/^\d{10,13}$/.test(wanted.cellphone||'')&&String(c.celularSignatario).replace(/[\s()+-]/g,'')===wanted.cellphone);
    if(!authenticationMatches||c.exigirLogin!==(profile==='EMAIL_LINK'?'N':'S')||c.exigirDadosIdentif!==(profile==='EMAIL_LINK'?'N':'S')||c.exigirCodigo!=='N'||c.permitirDelegar!=='N'||!phoneMatches)throw new Error('A autenticação ou o celular gravado na Asten diverge do envio aprovado.');
  }
}
export function extractAstenEnvelopeIdentity(response: any) {
  const data = response?.data ?? response;
  const rawId = data?.idEnvelope ?? data?.Envelope?.id ?? data?.envelope?.id ?? data?.id;
  const id = String(rawId ?? '').trim();
  // A própria reconciliação e os callbacks usam IDs numéricos com até 24 dígitos.
  // Jamais persistir um ID inválido ou encaminhar assinatura para ele.
  if (!/^[1-9][0-9]{0,23}$/.test(id)) {
    throw new Error('A Asten não confirmou um ID numérico de envelope válido; reconciliação manual necessária.');
  }
  const rawHash = data?.hashSHA256 ?? data?.Envelope?.hashSHA256 ?? data?.envelope?.hashSHA256;
  const hash = rawHash == null ? undefined : String(rawHash).trim();
  return { id, ...(hash ? { hash } : {}) };
}
export function assertAstenEnvelopeDestination(
  response: unknown, expected: { envelopeId: string; repositoryId: number; folderId: number }
): void {
  const result = response as { data?: unknown } | null;
  const data = (result?.data ?? result) as { Repositorio?: { id?: unknown }; Pasta?: { id?: unknown } } | null;
  if (extractAstenEnvelopeIdentity(data).id !== expected.envelopeId ||
      String(data?.Repositorio?.id) !== String(expected.repositoryId) ||
      String(data?.Pasta?.id) !== String(expected.folderId)) {
    throw new Error('A Asten não confirmou o envelope na pasta esperada. O convite não foi encaminhado.');
  }
}

// Status 1 is the only state in which an existing envelope can be forwarded.
type AstenEnvelopeInfo={status?:unknown;hashSHA256?:unknown};
function envelopeDetails(response:unknown){
  const data=(response as {data?:unknown}|null)?.data??response;
  return data as (AstenEnvelopeInfo&{Envelope?:AstenEnvelopeInfo;envelope?:AstenEnvelopeInfo;statusEnvelope?:unknown})|null;
}
function astenEnvelopeStatus(response:unknown):number {
  const data=envelopeDetails(response);
  const value=data?.Envelope?.status??data?.envelope?.status??data?.statusEnvelope??data?.status;
  return typeof value==='number'||typeof value==='string' ? Number(value) : NaN;
}

export function inspectAstenForward(response:unknown, job:SignatureJob):'DRAFT'|'SENT'|'SIGNED' {
  const identity=extractAstenEnvelopeIdentity(response);
  if(identity.id!==job.providerEnvelopeId||
      (identity.hash && identity.hash.toLowerCase()!==job.providerEnvelopeHash?.toLowerCase())){
    throw new Error('A Asten não confirmou a identidade do envelope. Confira a situação antes de retomar.');
  }
  const remote=astenEnvelopeStatus(response);
  if(remote===1)return 'DRAFT';
  if(remote===2)return 'SENT';
  if((remote===3||remote===4)&&inferAstenJobStatus(response,'PROVIDER_ERROR',identity.id)==='SIGNED')return 'SIGNED';
  throw new Error('A Asten não confirmou um envelope em construção ou encaminhado. Confira a situação antes de retomar.');
}

export function inferAstenJobStatus(response: unknown, current: SignatureJobStatus, envelopeId: string): SignatureJobStatus {
  if (extractAstenEnvelopeIdentity(response).id !== envelopeId) {
    throw new Error('A Asten retornou dados de outro envelope. A situação anterior foi preservada.');
  }
  if (current === 'ARCHIVED' || current === 'SIGNED' || current === 'DRIVE_SYNC_PENDING') return current;
  const result = response as { data?: unknown } | null;
  const data = (result?.data ?? result) as {
    Envelope?: { status?: unknown; dataHoraConclusao?: unknown }; envelope?: { status?: unknown; dataHoraConclusao?: unknown };
    statusEnvelope?: unknown; status?: unknown; operacao?: unknown; evento?: unknown; dataHoraConclusao?: unknown;
  } | null;
  const status = astenEnvelopeStatus(response);
  if (status === 3) return 'SIGNED';
  if (status === 4) {
    const completedAt = data?.Envelope?.dataHoraConclusao ?? data?.envelope?.dataHoraConclusao ?? data?.dataHoraConclusao;
    return typeof completedAt === 'string' && Number.isFinite(Date.parse(completedAt)) ? 'SIGNED' : current;
  }
  if (status === 5) return 'CANCELED';
  if (status === 6) return 'EXPIRED';
  if (status === 2) return current === 'PARTIALLY_SIGNED' ? current : 'SENT';
  const operation = String(data?.operacao || data?.evento || '').toLowerCase();
  if (operation.includes('recus')) return 'DECLINED';
  if (operation.includes('assin')) return 'PARTIALLY_SIGNED';
  return current;
}

function matchAstenEnvelopeSigners(response: unknown, expected: Array<{email:string;order:number}>) {
  type Evidence = {email:string;order:number;status:SignatureSignerStatus;signedAt?:string};
  const evidence:Evidence[]=[];
  const normalizedStatus=(value:unknown)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const visit=(value:any):void=>{
    if(Array.isArray(value)){value.forEach(visit);return;}
    if(!value||typeof value!=='object')return;
    const config=value.ConfigAssinatura||value.configAssinatura||value.configuracaoAssinatura||{};
    const email=String(value.emailSignatario||value.email||config.emailSignatario||config.email||'').trim().toLowerCase();
    if(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){
      const order=Number(value.ordem??value.ordemAssinatura??value.sequencia??config.ordem??config.ordemAssinatura);
      const signedAt=value.dataAssinatura||value.dataHoraAssinatura||value.dhAssinatura||value.signedAt||value.momentoAssinatura;
      const flag=value.assinado??value.assinaturaRealizada??value.signed;
      const flagText=normalizedStatus(flag);
      const rawStatus=value.statusAssinatura??value.situacaoAssinatura??value.status??value.situacao;
      const statusText=normalizedStatus(rawStatus);
      const declined=/(^|\b)recusad[oa]\b/.test(statusText);
      const negativeStatus=/(^|\b)(nao[ _-]?assinad[oa]|pendente|aguardando|recusad[oa]|cancelad[oa]|expirad[oa]|nao[ _-]?concluid[oa]|nao[ _-]?finalizad[oa])\b/.test(statusText);
      const positiveStatus=/(^|\b)(assinad[oa]|concluid[oa]|finalizad[oa])\b/.test(statusText);
      const numerical=String(rawStatus??'').trim();
      const signatureTime=typeof signedAt==='string'&&Number.isFinite(Date.parse(signedAt))?new Date(signedAt).toISOString():undefined;
      const signed=!negativeStatus&&!['1','2','4','5','6'].includes(numerical)&&
        (numerical==='3'||Boolean(signatureTime)||['s','sim','true','1'].includes(flagText)||positiveStatus);
      const status=signed?'SIGNED':declined?'DECLINED':/^(visualizad[oa]|lido|lida)$/.test(statusText.trim())?'VIEWED':'WAITING';
      evidence.push({email,order,status,...(signed&&signatureTime?{signedAt:signatureTime}:{})});
      return;
    }
    Object.values(value).forEach(visit);
  };
  visit(response);
  const priority:Record<SignatureSignerStatus,number>={WAITING:0,VIEWED:1,DECLINED:2,SIGNED:3};
  const unique=new Map<string,Evidence>();
  for(const signer of evidence){
    const key=`${signer.email}|${signer.order}`;
    const previous=unique.get(key);
    if(!previous||priority[signer.status]>priority[previous.status]||signer.status===previous.status&&signer.signedAt&&!previous.signedAt)unique.set(key,signer);
  }
  const actual=[...unique.values()];
  const wanted=expected.map(signer=>({email:String(signer.email||'').trim().toLowerCase(),order:Number(signer.order)}));
  if(!actual.length)throw new Error('A Asten não devolveu evidência verificável dos signatários; o PDF não será arquivado.');
  if(actual.length!==wanted.length||wanted.some(signer=>!actual.some(item=>item.email===signer.email&&item.order===signer.order)))throw new Error('Os signatários ou a ordem do envelope Asten divergem da versão registrada no portal.');
  return unique;
}

export function assertAstenEnvelopeSigners(response: unknown, expected: Array<{email:string;order:number}>): Array<{email:string;order:number;signedAt?:string}> {
  const actual=[...matchAstenEnvelopeSigners(response,expected).values()];
  if(actual.some(signer=>signer.status!=='SIGNED'))throw new Error('A Asten ainda não confirma a assinatura de todos os participantes esperados.');
  return actual.map(({email,order,signedAt})=>({email,order,signedAt}));
}

export async function readAstenSignatureState(job: SignatureJob, token: string) {
  const idEnvelope=job.providerEnvelopeId;
  if(!idEnvelope)throw new Error('Envelope Asten não encontrado.');
  const envelope=await callAsten('getDadosEnvelope',{idEnvelope,getLobs:'N'},token);
  if(job.status==='PROVIDER_ERROR'&&job.providerCreationState==='CONFIRMED')inspectAstenForward(envelope,job);
  const remoteStatus=astenEnvelopeStatus(envelope);
  if(![2,3,4,5,6].includes(remoteStatus))throw new Error('A Asten ainda não confirmou o encaminhamento deste envelope.');
  const status=inferAstenJobStatus(envelope,job.status,idEnvelope);
  if(remoteStatus===4&&status!=='SIGNED')throw new Error('A Asten ainda não confirmou a conclusão do envelope arquivado.');
  if(status!=='SENT'&&status!=='PARTIALLY_SIGNED')return {status,signers:job.signers};

  const response=await callAsten('getSignatariosPorEnvelope',{idEnvelope},token);
  const evidence=matchAstenEnvelopeSigners(response,job.signers.map(signer=>({email:signer.email,order:signer.signingOrder})));
  const next=job.signers.map(signer=>{
    const seen=evidence.get(`${signer.email.trim().toLowerCase()}|${signer.signingOrder}`)!;
    if(seen.status==='WAITING'||(signer.status==='SIGNED'&&seen.status!=='SIGNED')||(signer.status==='DECLINED'&&seen.status==='VIEWED'))return signer;
    const signedAt=signer.signedAt||seen.signedAt;
    if(signer.status===seen.status&&signer.signedAt===signedAt)return signer;
    return {...signer,status:seen.status,...(signedAt?{signedAt}:{})};
  });
  const signers=next.some((signer,index)=>signer!==job.signers[index])?next:job.signers;
  return {status:signers.some(signer=>signer.status==='SIGNED')?'PARTIALLY_SIGNED' as const:status,signers};
}
export function extractAstenSignedPdf(response: any): Buffer {
  // API Asten: envelopeContent, com incluirDocs=N para receber PDF (S retorna ZIP).
  const data=response?.response??response;
  const mime=String(data?.mimeType||'').trim().toLowerCase();
  if(mime&&mime!=='application/pdf')throw new Error('A Asten retornou arquivo diferente de PDF. Use incluirDocs=N.');
  const raw=data?.envelopeContent??data?.pdfBase64??data?.conteudoBase64;
  if(typeof raw!=='string')throw new Error('A Asten não retornou envelopeContent Base64.');
  const encoded=raw.replace(/\s/g,'');
  if(!encoded||encoded.length>Math.ceil(MAX_ASTEN_PDF_BYTES*4/3)+4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw new Error('PDF assinado inválido ou acima do limite.');
  const pdf=Buffer.from(encoded,'base64');
  if(pdf.length<100||pdf.length>MAX_ASTEN_PDF_BYTES||pdf.subarray(0,5).toString('ascii')!=='%PDF-')throw new Error('O retorno não é um PDF assinado válido.');
  return pdf;
}
export function safeCompareWebhookSecret(received: string): boolean {
  const expected = String(process.env.ASTEN_WEBHOOK_SECRET || '').trim();
  const supplied = String(received || '').trim();
  if (expected.length < MIN_WEBHOOK_SECRET_LENGTH || supplied.length < MIN_WEBHOOK_SECRET_LENGTH) return false;
  return timingSafeEqual(createHash('sha256').update(supplied).digest(), createHash('sha256').update(expected).digest());
}
export function fingerprintWebhook(body: unknown): string { const clean = JSON.parse(JSON.stringify(body || {})); if (clean && typeof clean === 'object') { delete clean.tokenAPI; delete clean.link; delete clean.linkAssinatura; } return createHash('sha256').update(JSON.stringify(clean)).digest('hex'); }
