import assert from 'node:assert/strict';
import test from 'node:test';
import { assertAstenEnvelopeSigners, readAstenSignatureState } from './asten';
import type { SignatureJob } from '../../src/types';

test('Asten não trata status negativo como assinatura concluída', () => {
  assert.throws(() => assertAstenEnvelopeSigners({signatarios:[{email:'aluno@ufes.br',ordem:1,status:'Não assinado'}]},[{email:'aluno@ufes.br',order:1}]), /ainda não confirma/);
  assert.throws(() => assertAstenEnvelopeSigners({signatarios:[{email:'aluno@ufes.br',ordem:1,status:'Pendente'}]},[{email:'aluno@ufes.br',order:1}]), /ainda não confirma/);
  assert.doesNotThrow(() => assertAstenEnvelopeSigners({signatarios:[{email:'aluno@ufes.br',ordem:1,status:'Assinado'}]},[{email:'aluno@ufes.br',order:1}]));
});

test('Asten reconhece o código numérico 3 como assinado, 1 e 2 como pendentes',()=>{
    assert.doesNotThrow(()=>assertAstenEnvelopeSigners({SignatarioEnvelope:[{ordem:'1',status:'3',ConfigAssinatura:{emailSignatario:'aluno@ufes.br'}}]},[{email:'aluno@ufes.br',order:1}]));
    for(const status of ['1','2','4','5'])assert.throws(()=>assertAstenEnvelopeSigners({SignatarioEnvelope:[{ordem:1,status,ConfigAssinatura:{emailSignatario:'aluno@ufes.br'}}]},[{email:'aluno@ufes.br',order:1}]),/ainda não confirma/);
  });

test('consulta parcial confirma apenas os signatários do envelope e preserva evidência anterior', async t=>{
  const job={providerEnvelopeId:'123',status:'SENT',signers:[
    {id:'a',email:'primeira@example.invalid',signingOrder:1,status:'WAITING'},
    {id:'b',email:'segunda@example.invalid',signingOrder:1,status:'WAITING'},
    {id:'c',email:'terceira@example.invalid',signingOrder:1,status:'WAITING'},
  ]} as SignatureJob;
  const records=job.signers.map((signer,index)=>({
    ordem:1,statusAssinatura:index===0?'Assinada':index===1?'3':'Visualizado',
    emailSignatario:signer.email.toUpperCase(),
  }));
  const fetch=t.mock.method(globalThis,'fetch',async(input:string,init:RequestInit)=>{
    assert.equal(JSON.parse(String(init.body)).params.idEnvelope,'123');
    if(new URL(input).pathname.endsWith('/getDadosEnvelope'))return Response.json({id:123,status:2});
    assert.ok(new URL(input).pathname.endsWith('/getSignatariosPorEnvelope'));
    return Response.json({listaSignatariosEnvelope:{SignatarioEnvelope:records}});
  });
  const token='fixture-readonly-token';
  const verified=await readAstenSignatureState(job,token);
  assert.equal(verified.status,'PARTIALLY_SIGNED');
  assert.deepEqual(verified.signers.map(signer=>signer.status),['SIGNED','SIGNED','VIEWED']);
  assert.equal(job.signers[0].status,'WAITING');
  records[0].statusAssinatura='Pendente';
  assert.strictEqual((await readAstenSignatureState({...job,...verified},token)).signers,verified.signers);
  records[0].emailSignatario='outra-pessoa@example.invalid';
  await assert.rejects(readAstenSignatureState(job,token),/divergem/);
  assert.equal(fetch.mock.callCount(),6);
});

test('um rascunho não confirma envio mesmo com signatários cadastrados',async t=>{
  const job={providerEnvelopeId:'123',status:'PROVIDER_ERROR',signers:[]} as unknown as SignatureJob;
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({Envelope:{id:123,status:1}}));
  await assert.rejects(readAstenSignatureState(job,'fake-asten-token-for-tests-123456789'),/não confirmou o encaminhamento/);
  assert.equal(fetch.mock.callCount(),1);
});
