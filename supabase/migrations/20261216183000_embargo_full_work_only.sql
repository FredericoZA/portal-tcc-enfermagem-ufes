begin;
set local lock_timeout = '5s';

-- The overall publication remains pending while the full work is scheduled.
-- Only the independently authorized and synchronized abstract can be public.
do $migration$
declare
  definition text := pg_get_functiondef('public.portal_project_runtime_state(jsonb)'::regprocedure);
  start_at integer;
  end_at integer;
  policy text;
  updated text;
begin
  start_at := strpos(definition,$start$coalesce((process_row#>>'{acervo,publishExpandedAbstract}')::boolean,false) and ($start$);
  end_at := strpos(substr(definition,start_at),$end$ then 'PUBLIC_PORTAL'$end$);
  if start_at=0 or end_at=0 then
    raise exception 'Missing scheduled abstract projection';
  end if;
  policy := substr(definition,start_at,end_at-1);
  updated := replace(policy,
    $old$process_row#>>'{acervo,publicationState}' = 'PUBLIC'$old$,
    $new$process_row#>>'{acervo,publicationState}' in ('PUBLIC','SCHEDULED')
      and nullif(process_row#>>'{acervo,submittedAt}','') is not null
      and process_row#>>'{acervo,publicExpandedAbstractFileId}' = selected_drive_id
      and (process_row#>'{acervo,publicationChange}' is null or (
        process_row#>>'{acervo,publicationChange,status}' = 'COMPLETED'
        and process_row#>>'{acervo,publicationChange,publicationNotBefore}' = process_row#>>'{acervo,publicationNotBefore}'
      ))$new$);
  if updated=policy or strpos(policy,'publishFullWork')>0 then
    raise exception 'Unexpected publication policy';
  end if;
  updated := replace(updated,
    $old$and (process_row#>>'{acervo,publicationNotBefore}')::date <= (now() at time zone 'America/Sao_Paulo')::date$old$,
    $new$and (process_row#>>'{acervo,publicationNotBefore}')::date is not null$new$);
  if strpos(updated,'America/Sao_Paulo')>0 then
    raise exception 'Unexpected abstract date check';
  end if;
  execute replace(definition,policy,updated);
end;
$migration$;
commit;
