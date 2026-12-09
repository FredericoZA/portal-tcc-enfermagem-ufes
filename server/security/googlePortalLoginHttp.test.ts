import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const authorized = 'aluna@edu.portal.invalid';
const master = 'portal-fixture+master@gmail.com';
const runtime = String.raw`
import {generateKeyPairSync, sign} from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
dotenv.config=()=>({parsed:{}});
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'test-google-key'};
const encode=(value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
const consumed=new Set();
globalThis.fetch=async(input,init={})=>{
  if(input==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
  assert.equal(input,'https://oauth2.googleapis.com/token');
  const params=new URLSearchParams(init.body);
  assert.match(params.get('code_verifier'),/^[A-Za-z0-9_-]{43}$/);
  assert.equal(params.get('redirect_uri'),process.env.APP_URL+'/api/integrations/google/oauth/callback');
  assert.equal(params.get('grant_type'),'authorization_code');
  assert.equal(params.get('client_id'),'fixture-client');
  const code=params.get('code');
  if(consumed.has(code))return Response.json({error:'invalid_grant'},{status:400});
  consumed.add(code);
  const [kind,nonce]=code.split(':');
  const now=Math.floor(Date.now()/1000);
  const payload={
    iss:'https://accounts.google.com',aud:kind==='wrong-audience'?'different-client':'fixture-client',
    nonce:kind==='wrong-nonce'?'different-nonce':nonce,
    sub:'synthetic-google-subject',iat:now,exp:kind==='expired'?now-1:now+600,
    email:kind==='unknown'?'unregistered@edu.portal.invalid':kind==='primary'?'portal-fixture@gmail.com':'aluna@edu.portal.invalid',
    email_verified:kind!=='unverified',
    ...(kind==='external-email'?{}:{hd:'portal.invalid'})
  };
  const signed=encode({alg:'RS256',kid:jwk.kid})+'.'+encode(payload);
  return Response.json({access_token:'fixture-token',id_token:signed+'.'+(kind==='bad-signature'?'bad-signature':sign('RSA-SHA256',Buffer.from(signed),privateKey).toString('base64url'))});
};
await import('./server.ts');
`;

test('Google login reuses current portal permissions and denies invalid or unauthorized identities', {timeout:35_000}, async () => {
  const directory=await mkdtemp(join(tmpdir(),'portal-google-login-'));
  const socket=createServer();
  await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const port=(socket.address() as {port:number}).port;
  await new Promise<void>((resolve,reject)=>socket.close(error=>error?reject(error):resolve()));
  const base=`http://127.0.0.1:${port}`;
  await writeFile(join(directory,'portal-state.json'),JSON.stringify({
    settings:{masterEmail:master,ownerEmail:master},processes:[],
    authorizedStudents:[{id:'student-fixture',email:authorized,nome:'Aluna teste',active:true,roles:['STUDENT']}],
    memberships:[],emailDeliveries:[],auditLogs:[]
  }));
  const inherited=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].map(key=>[key,process.env[key]]));
  const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',runtime],{
    env:{...inherited,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_PUBLIC_URL:base,APP_URL:base,
      PORTAL_DATA_DIR:directory,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_LOCAL_REVIEW_DATA:'false',
      PORTAL_ALLOW_INSECURE_DEMO_AUTH:'false',PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_OTP_DELIVERY_MODE:'log',
      PORTAL_SESSION_SECRET:randomBytes(32).toString('hex'),PORTAL_OTP_PEPPER:randomBytes(32).toString('hex'),
      GOOGLE_OAUTH_STATE_SECRET:randomBytes(32).toString('hex'),GOOGLE_OAUTH_CLIENT_ID:'fixture-client',
      GOOGLE_OAUTH_CLIENT_SECRET:'fixture-secret'},stdio:['ignore','pipe','pipe']
  });
  let output='';
  child.stdout.on('data',chunk=>{output=(output+chunk).slice(-3000);});
  child.stderr.on('data',chunk=>{output=(output+chunk).slice(-3000);});
  try {
    const deadline=Date.now()+12_000;
    while(Date.now()<deadline && child.exitCode===null){
      if(await fetch(base+'/api/health').then(response=>response.ok,()=>false))break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.ok(Date.now()<deadline && child.exitCode===null,output);
    const cookie=(res:Response,name:string)=>res.headers.getSetCookie().find(value=>value.startsWith(name+'='))?.split(';')[0];
    const start=async(returnTo='/?tcc=TCC%20-%2000002&secao=avaliacao',email='')=>{
      const response=await fetch(base+'/api/auth/google/start',{
        method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({returnTo,email})
      });
      assert.equal(response.status,200);
      const google=new URL((await response.json()).url);
      assert.equal(google.origin,'https://accounts.google.com');
      assert.equal(google.searchParams.get('scope'),'openid email');
      assert.equal(google.searchParams.get('code_challenge_method'),'S256');
      assert.match(response.headers.get('set-cookie')!,/HttpOnly; SameSite=Lax/);
      return {state:google.searchParams.get('state')!,nonce:google.searchParams.get('nonce')!,cookie:cookie(response,'portal_google_login')!};
    };
    const callback=(flow:Awaited<ReturnType<typeof start>>,kind:string, loginCookie?:string)=>fetch(
      base+'/api/integrations/google/oauth/callback?'+new URLSearchParams({state:flow.state,code:kind+':'+flow.nonce}),
      {redirect:'manual',headers:loginCookie?{cookie:loginCookie}:{}});
    const denied=(response:Response)=>assert.ok(response.headers.get('location')?.includes('loginGoogle=falhou')&&!cookie(response,'portal_tcc_session'));

    const flow=await start();
    denied(await callback(flow,'valid'));
    denied(await callback(flow,'valid',(await start()).cookie));
    const success=await callback(flow,'valid',flow.cookie);
    assert.equal(success.headers.get('location'),'/?tcc=TCC%20-%2000002&secao=avaliacao');
    assert.equal(cookie(success,'portal_google_login'),'portal_google_login=');
    const session=cookie(success,'portal_tcc_session');
    assert.ok(session);
    const user=await fetch(base+'/api/me',{headers:{cookie:session}}).then(response=>response.json());
    assert.equal(user.userEmail,authorized);
    assert.equal(user.authenticationMode,'GOOGLE_SIGN_IN');
    assert.deepEqual(user.globalRoles,[]);
    denied(await callback(flow,'valid',flow.cookie));

    const masterFlow=await start('/',master);
    denied(await callback(masterFlow,'valid',masterFlow.cookie));
    const masterLogin=await callback(masterFlow,'primary',masterFlow.cookie);
    const masterSession=cookie(masterLogin,'portal_tcc_session');
    assert.ok(masterSession);
    const masterUser=await fetch(base+'/api/me',{headers:{cookie:masterSession}}).then(response=>response.json());
    assert.equal(masterUser.userEmail,master);
    assert.ok(masterUser.globalRoles.includes('MASTER_ADMIN'));

    for(const kind of ['unknown','external-email','unverified','wrong-audience','wrong-nonce','expired','bad-signature']){
      const attempt=await start('https://example.invalid/');
      const result=await callback(attempt,kind,attempt.cookie);
      denied(result);
      assert.equal(result.headers.get('location'),'/?loginGoogle=falhou');
    }
  } finally {
    if(child.exitCode===null&&child.signalCode===null){
      const ended=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
      child.kill();
      await ended;
    }
    await rm(directory,{recursive:true,force:true});
  }
});
