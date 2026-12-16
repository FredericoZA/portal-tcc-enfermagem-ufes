import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('o repositório e a tabela de autores acompanham a inclusão e a retirada do terceiro aluno', async () => {
  const db = new PGlite({extensions:{pgcrypto}});
  const sql = (name:string) => readFile('supabase/migrations/'+name+'.sql','utf8');
  try {
    await db.exec('create role anon; create role authenticated; create role service_role; create schema auth; create function auth.uid() returns uuid language sql as $$select null::uuid$$;');
    for (const file of ['202608270001_portal_producao','202608290001_portal_normalized_core','202608310001_portal_transactional_runtime','20260911102237_portal_author_access_trigger_fix']) {
      await db.exec(await sql(file));
    }
    const selective = await sql('20261115162608_selective_runtime_projection');
    await db.exec(selective.slice(0,selective.indexOf('do $guard$'))+'commit;');
    const runtime = selective.slice(selective.indexOf('CREATE OR REPLACE FUNCTION public.portal_project_runtime_state('));
    await db.exec(runtime.slice(0,runtime.indexOf('do $guard$')));
    await db.exec(await sql('20261125155300_repository_legacy_faculty_evidence'));
    await db.exec(await sql('20261214194553_optional_third_author'));
    const person=(nome:string)=>({nome,email:nome+'@example.invalid'});
    const base={id:'fixture',titulo:'Teste',protocolo:'TCC-99999',aluno1:person('Ana'),orientador:person('Maria'),banca:[]};
    for (const count of [1,2,3,2,1]) {
      const record={...base,...(count>=2?{aluno2:person('Lucas')}:{}),...(count===3?{aluno3:person('Beatriz')}:{})};
      const payload=JSON.stringify({settings:{masterEmail:'master@example.invalid'},processes:[record]});
      await db.query('select public.portal_project_runtime_state($1::jsonb)',[payload]);
      await db.query("insert into portal_runtime_state(id,payload) values('global',$1) on conflict(id) do update set payload=excluded.payload",[payload]);
      const authors=await db.query<{author_order:number}>('select author_order from portal_process_authors order by author_order');
      assert.deepEqual(authors.rows.map(a=>a.author_order),[1,2,3].slice(0,count));
      const repo=await db.query<{third:string|null}>("select payload#>>'{processes,0,aluno3,nome}' as third from portal_read_repository_v1()");
      assert.equal(repo.rows[0].third,count===3?'Beatriz':null);
    }
  } finally {await db.close();}
});
