// Copied beside emitted artifacts by test-serverless-build.mjs. All upstreams
// are synthetic, intercepted here before any application bundle is imported.
import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import JSZip from 'jszip';
import sharp from 'sharp';

const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#31785b' } }).png().toBuffer();
const imageHash = createHash('sha256').update(png).digest('hex');
const word = new JSZip();
word.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>');
const docx = await word.generateAsync({ type: 'nodebuffer' });
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', Buffer.from(process.env.PORTAL_SECRET_ENCRYPTION_KEY, 'hex'), iv);
cipher.setAAD(Buffer.from('portal-tcc:google_workspace:v1'));
const ciphertext = Buffer.concat([cipher.update(randomBytes(32).toString('hex')), cipher.final()]);
const secretRow = { provider: 'google_workspace', ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), auth_tag: cipher.getAuthTag().toString('base64'), metadata: { __portalCryptoKeyId: 'v1' } };
const calls = [];
const unexpected = [];
let initialHealthCheckFailed = false;
let initialHydrationFailed = false;
let holdNextRuntimeRead = false;
let releaseRuntimeRead;
const json = (value) => Response.json(value);
const runtimePayload={settings:{driveRootFolderId:'root_fixture_123'},processes:[],legacyAcademicRecords:Array.from({length:6},(_,index)=>({
  id:`legado-${String(index+1).padStart(4,'0')}`,protocolo:`${String(index+1).padStart(3,'0')} - Legado`,sourceFingerprint:createHash('sha256').update(String(index)).digest('hex'),titulo:'Private historical title',autores:['Private historical person'],orientador:'Private historical advisor',coorientador:'',coorientadorInstituicao:'',examinadores:[],resumo:'Private historical summary',palavrasChave:['Private historical keyword'],dataDefesa:'2025-08-28',horaDefesa:'',localDefesa:'Private historical location',isPublic:index<3,publishFullWork:index<3,publishExpandedAbstract:false,publicationState:index<3?'PUBLIC':'NOT_REQUESTED',authorizationDecision:index<3?'AUTHORIZED':'DENIED',provenance:{publicationImportBaseline:{publicFiles:[{kind:'TRABALHO_COMPLETO',sha256:'b'.repeat(64)}]},originalConsent:[index<3?'Sim':'Não']},attachments:[{driveFileId:`private_historical_file_${index}`,fileName:'private-historical.pdf',kind:'TRABALHO_COMPLETO',sha256:'b'.repeat(64),evidence:'Original histórico'}],
}))};

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = String(init.method || 'GET').toUpperCase();
  calls.push({ host: url.host, path: url.pathname, method });
  if (url.origin === 'https://database.example.invalid') {
    if(holdNextRuntimeRead){
      holdNextRuntimeRead=false;
      await new Promise(resolve=>{releaseRuntimeRead=resolve;});
      releaseRuntimeRead=undefined;
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_read_runtime_projection_v1') {
      const request=JSON.parse(init.body);
      const {legacyAcademicRecords,...lean}=runtimePayload;
      const payload=request.projection_kind==='LEAN'?lean:runtimePayload;
      const fingerprint=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      return json([{revision:1,fingerprint,payload:request.known_fingerprint===fingerprint?null:payload}]);
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_read_repository_projection_v2') {
      const payload = { processes: [], legacyAcademicRecords: runtimePayload.legacyAcademicRecords, repositorySignatures: [] };
      const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
      return json([{ revision: 1, fingerprint, payload: JSON.parse(init.body).known_fingerprint === fingerprint ? null : payload }]);
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_check_runtime_v1') {
      if (!initialHealthCheckFailed) {
        initialHealthCheckFailed = true;
        throw new DOMException('Temporary connection timeout', 'TimeoutError');
      }
      return json({normalized_tables_ready: true, transactional_runtime: true, secure_file_transport: 'SUPABASE_PRIVATE_STORAGE', asten_transactional_outbox: true, schema_version: 6});
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_runtime_capabilities') {
      return json({ transactional_runtime: true, secure_file_transport: 'SUPABASE_PRIVATE_STORAGE', asten_transactional_outbox: true, schema_version: 6 });
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_read_runtime_wire_bytes_v1') {
      if(new Headers(init.headers).get('accept')!=='application/octet-stream')throw new Error('Raw snapshot must request its declared media type.');
      if (!initialHydrationFailed) {
        initialHydrationFailed = true;
        throw new DOMException('Temporary hydration timeout', 'TimeoutError');
      }
      return new Response(JSON.stringify([{payload:runtimePayload,revision:1}]),{headers:{'content-type':'application/octet-stream'}});
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/portal_read_runtime_snapshot_v1') {
      if (!initialHydrationFailed) throw new DOMException('Temporary snapshot timeout', 'TimeoutError');
      return json([{payload:runtimePayload,revision:1,audit_chunks:null}]);
    }
    if (method === 'GET' && url.pathname === '/rest/v1/portal_runtime_state') {
      if (!initialHealthCheckFailed && url.searchParams.get('select') === 'id') {
        initialHealthCheckFailed = true;
        return Response.json({ code: 'TEST_UNAVAILABLE' }, { status: 503 });
      }
      if (!initialHydrationFailed && url.searchParams.get('select') === 'payload,revision') {
        initialHydrationFailed = true;
        throw new DOMException('Temporary hydration timeout', 'TimeoutError');
      }
      if(url.searchParams.get('select')==='processes:payload->processes,legacyAcademicRecords:payload->legacyAcademicRecords')return json([{processes:runtimePayload.processes,legacyAcademicRecords:runtimePayload.legacyAcademicRecords}]);
      if(url.searchParams.get('select')==='driveRootFolderId:payload->settings->>driveRootFolderId')return json([{driveRootFolderId:runtimePayload.settings.driveRootFolderId}]);
      return json([{payload:runtimePayload,revision:1}]);
    }
    if (method === 'GET' && url.pathname === '/rest/v1/portal_runtime_assets') {
      if (url.searchParams.get('asset_key') === 'eq.' + 'b'.repeat(64)) {
        return json([{ drive_file_id: 'image_fixture_123', content_sha256: imageHash, mime_type: 'image/png', byte_length: png.length }]);
      }
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="green"/></svg>';
      return json([{ mime_type: 'image/svg+xml', data_url: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') }]);
    }
    if (method === 'GET' && url.pathname === '/rest/v1/portal_integration_secrets') return json([secretRow]);
    // Startup checks query only empty normalized tables. Never allow database writes.
    if (method === 'GET' && url.pathname.startsWith('/rest/v1/portal_') && url.searchParams.get('limit') === '0') return json([]);
  }
  if (method === 'POST' && url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') return json({ access_token: randomBytes(32).toString('hex') });
  if (method === 'GET' && url.origin === 'https://www.googleapis.com') {
    if (url.pathname.endsWith('/permissions')) return json({ permissions: [{ type: 'user', role: 'owner' }] });
    if (url.pathname === '/drive/v3/files/technical_fixture_123') return json({ id: 'technical_fixture_123', mimeType: 'application/vnd.google-apps.folder', parents: [], capabilities: { canAddChildren: true } });
    if (url.pathname === '/drive/v3/files') return json({ files: [{ id: 'visual_folder_fixture_123' }] });
    if (url.pathname === '/drive/v3/files/image_fixture_123') {
      if (url.searchParams.get('alt') === 'media') return new Response(png, { headers: { 'Content-Length': String(png.length) } });
      return json({ size: String(png.length), mimeType: 'image/png', parents: ['visual_folder_fixture_123'], appProperties: { imageKind: 'RUNTIME_ASSET', sha256: imageHash } });
    }
    if (url.pathname.startsWith('/drive/v3/files/')) return new Response(docx);
  }
  unexpected.push({ host: url.host, path: url.pathname, method });
  throw new Error('Unexpected upstream in serverless artifact smoke test.');
};

const handlers = {};
for (const name of ['index', 'runtime-asset', 'replication-model', 'public-indicators', 'portal-read']) {
  handlers[name] = (await import('./api/' + name + '.js')).default;
  assert.equal(typeof handlers[name], 'function');
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/__smoke/calls') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ calls, unexpected }));
    return;
  }
  if(url.pathname==='/__smoke/hold-runtime'){holdNextRuntimeRead=true;res.end();return;}
  if(url.pathname==='/__smoke/runtime-held'){res.end(JSON.stringify({held:Boolean(releaseRuntimeRead)}));return;}
  if(url.pathname==='/__smoke/release-runtime'){releaseRuntimeRead?.();res.end();return;}
  const name = url.pathname.startsWith('/asset') ? 'runtime-asset'
    : url.pathname.startsWith('/replication') ? 'replication-model'
      : url.pathname === '/api/public/indicators' ? 'public-indicators'
        : ['/api/portal-read','/api/capabilities'].includes(url.pathname) || /^\/api\/processes\/[^/]+\/(?:detail|evaluation\/schema)$/.test(url.pathname) ? 'portal-read' : 'index';
  req.query = Object.fromEntries(url.searchParams);
  req.headers['x-real-ip'] = '127.0.0.1';
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (value) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); return res; };
  res.send = (value) => { res.end(value); return res; };
  try { await handlers[name](req, res); }
  catch (error) {
    console.error(error);
    if (!res.writableEnded) res.status(500).json({ error: 'SERVERLESS_ARTIFACT_EXECUTION_FAILED' });
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
console.log(JSON.stringify({ port: server.address().port }));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
