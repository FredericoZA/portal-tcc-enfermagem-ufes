begin;
set local lock_timeout = '5s';

-- Preserve the original grants and projection filters. The date lives with the
-- per-file consent in portal_runtime_state. Only the release worker sets PUBLIC
-- for scheduled files. Re-projecting an unrelated edit must never publish them.
do $migration$
declare
  definition text;
  target text;
  flag text;
  allowed text := $policy$(
    not coalesce((process_row->'acervo') ? 'publicationNotBefore',false)
    or (
      process_row->>'status' = 'CONCLUIDO'
      and process_row#>>'{acervo,publicationState}' = 'PUBLIC'
      and nullif(process_row#>>'{acervo,publicationSyncedAt}','') is not null
      and nullif(process_row#>>'{acervo,authorizationConfirmedAt}','') is not null
      and process_row#>>'{acervo,publicationWithdrawnAt}' is null
      and process_row#>>'{acervo,publicationNotBefore}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and (process_row#>>'{acervo,publicationNotBefore}')::date <= (now() at time zone 'America/Sao_Paulo')::date
    )
  )$policy$;
begin
  definition := pg_get_functiondef('public.portal_project_runtime_state(jsonb)'::regprocedure);
  foreach flag in array array['publishFullWork','publishExpandedAbstract'] loop
    target := format($part$coalesce((process_row#>>'{acervo,%s}')::boolean,false) then 'PUBLIC_PORTAL'$part$,flag);
    if (length(definition)-length(replace(definition,target,''))) <> length(target) then
      raise exception 'Unexpected academic file projection for %',flag;
    end if;
    definition := replace(definition,target,replace(target,' then ', ' and '||allowed||' then '));
  end loop;
  execute definition;

  definition := pg_get_functiondef('public.portal_project_publications_v8(jsonb)'::regprocedure);
  target := $part$and selected_auth_job_status = 'SIGNED'$part$;
  if (length(definition)-length(replace(definition,target,''))) <> length(target) then
    raise exception 'Unexpected authorization projection';
  end if;
  definition := replace(definition,target,target||' and '||allowed);
  target := $part$then coalesce(nullif(process_row->>'completedAt','')::timestamptz,$part$;
  if (length(definition)-length(replace(definition,target,''))) <> length(target) then
    raise exception 'Unexpected publication timestamp projection';
  end if;
  definition := replace(definition,target,$part$then coalesce(
    case when process_row#>>'{acervo,publicationNotBefore}' is not null
      then (process_row#>>'{acervo,publicationSyncedAt}')::timestamptz end,
    nullif(process_row->>'completedAt','')::timestamptz,$part$);
  execute definition;
end;
$migration$;
commit;
