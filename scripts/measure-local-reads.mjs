// Run from the portal root with node --import tsx scripts/measure-local-reads.mjs.
// Deliberately accepts no remote URL, account, or input dataset.
import { spawn } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { DEMO_MEMBERSHIPS, DEMO_PROCESSES, INITIAL_SETTINGS } from '../src/services/demoSeed.ts';

const sample = DEMO_PROCESSES[0];
const processes = Array.from({ length: 14 }, (_, i) => ({
  ...sample, id: 'local-' + i, protocolo: 'TCC - ' + (90001 + i)
}));
const members = DEMO_MEMBERSHIPS.filter(m => m.processId === sample.id);
const memberships = processes.flatMap(p => members.map(m => ({
  ...m, id: p.id + '-' + m.id, processId: p.id
})));
const root = await mkdtemp(path.join(tmpdir(), 'portal-benchmark-'));
const port = randomInt(47000, 49000);
const base = 'http://127.0.0.1:' + port;
const temporaryKey = () => randomBytes(32).toString('hex');
let child;

async function read(detail, p) {
  const route = detail ? '/api/processes/' + p.id + '/detail?includeAudit=false' : '/api/public/sync/version';
  const start = performance.now();
  const response = await fetch(base + route, {
    headers: detail ? { 'x-demo-user-email': p.aluno1.email } : {},
    signal: AbortSignal.timeout(10000), redirect: 'error'
  });
  const text = await response.text();
  if (!response.ok) throw Error('Falha local HTTP ' + response.status);
  const data = JSON.parse(text);
  if (detail ? data.process?.id !== p.id : !data.token) throw Error('Resposta inesperada');
  return { ms: performance.now() - start, bytes: Buffer.byteLength(text) };
}

async function measure(detail) {
  await read(detail, processes[0]);
  const samples = [];
  for (let i = 0; i < 10; i++) {
    samples.push(...await Promise.all(processes.map(p => read(detail, p))));
  }
  const times = samples.map(s => s.ms).sort((a, b) => a - b);
  const percentile = q => Number(times[Math.ceil(q * times.length) - 1].toFixed(1));
  return {
    rota: detail ? 'Detalhes' : 'Revisão', respostas: times.length,
    p50_ms: percentile(0.50), p95_ms: percentile(0.95), max_ms: percentile(1),
    bytes_json: samples.reduce((n, s) => n + s.bytes, 0)
  };
}

try {
  await writeFile(path.join(root, 'portal-state.json'), JSON.stringify({
    settings: INITIAL_SETTINGS, processes, memberships, signatureJobs: []
  }));
  child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      PATH: process.env.PATH, HOME: root, NODE_ENV: 'development', HOST: '127.0.0.1',
      PORT: String(port), PORTAL_PUBLIC_URL: base, APP_URL: base, PORTAL_DATA_DIR: root,
      PORTAL_PERSISTENCE_PROVIDER: 'local_file', PORTAL_ALLOW_INSECURE_DEMO_AUTH: 'true',
      PORTAL_ALLOW_LOCAL_OTP_STORE: 'true', PORTAL_ALLOW_LOCAL_SECRET_STORE: 'true',
      PORTAL_SESSION_SECRET: temporaryKey(),
      PORTAL_OTP_PEPPER: temporaryKey(),
      ASTEN_INTEGRATION_ENABLED: 'false',
      SUPABASE_URL: '',
      SUPABASE_SECRET_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      VERCEL: ''
    },
    stdio: ['ignore', 'pipe', 'ignore']
  });
  const lines = createInterface({ input: child.stdout, signal: AbortSignal.timeout(30000) });
  let ready = false;
  for await (const line of lines) {
    if (line.includes('Server listening on ' + base)) { ready = true; break; }
  }
  if (!ready) throw Error('O servidor de teste local não iniciou.');
  console.log('Leituras locais com dados de demonstração e armazenamento em arquivo');
  console.table([await measure(false), await measure(true)]);
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const done = once(child, 'exit');
    child.kill();
    await done;
  }
  await rm(root, { recursive: true, force: true });
}
