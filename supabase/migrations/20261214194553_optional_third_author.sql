begin;
set local lock_timeout='5s';

-- Extend only the author lists in the installed functions. Preserve existing
-- projection filters, grants and unrelated customizations. Abort on drift.
do $migration$
declare
  definition text;
  second_author text;
  third_author text;
  target text;
begin
  definition := pg_get_functiondef('public.portal_projection_rows_v1(jsonb,text)'::regprocedure);
  target := $part$p->'aluno2',p->'orientador'$part$;
  if (length(definition)-length(replace(definition,target,''))) <> 2*length(target) then
    raise exception 'Confira a comparação dos participantes do processo.';
  end if;
  execute replace(definition,target,$part$p->'aluno2',p->'aluno3',p->'orientador'$part$);

  definition := pg_get_functiondef('public.portal_project_runtime_state(jsonb)'::regprocedure);
  second_author := $part$    if coalesce(process_row#>>'{aluno2,email}', '') <> '' then
      selected_user_id := public.portal_upsert_runtime_user(process_row#>>'{aluno2,email}', process_row#>>'{aluno2,nome}', process_row#>>'{aluno2,matricula}', null);
      insert into public.portal_process_authors(process_id,user_id,author_order) values(selected_process_id,selected_user_id,2) on conflict do nothing;
    end if;$part$;
  if position('aluno3' in definition)>0 or length(definition)-length(replace(definition,second_author,'')) <> length(second_author) then
    raise exception 'Confira a projeção dos autores antes da migração.';
  end if;
  third_author := replace(replace(second_author,'aluno2','aluno3'),'selected_user_id,2)','selected_user_id,3)');
  execute replace(definition,second_author,second_author || chr(10) || third_author);

  definition := pg_get_functiondef('public.portal_read_repository_v1()'::regprocedure);
  target := $part$'aluno2','orientador'$part$;
  if length(definition)-length(replace(definition,target,'')) <> length(target) then
    raise exception 'Confira os campos de autoria do repositório.';
  end if;
  execute replace(definition,target,$part$'aluno2','aluno3','orientador'$part$);
end;
$migration$;
commit;
