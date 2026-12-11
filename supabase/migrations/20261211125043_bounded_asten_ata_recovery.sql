begin;

create table public.portal_asten_ata_recovery (
  process_id text not null,
  document_revision integer not null check (document_revision >= 0),
  queued_at timestamptz not null,
  next_check_at timestamptz not null,
  wake_after timestamptz not null,
  wake_token_sha256 text,
  attempts smallint not null default 0 check (attempts between 0 and 3),
  finished_at timestamptz,
  last_outcome text,
  primary key (process_id, document_revision)
);

create index portal_asten_ata_recovery_due_idx
  on public.portal_asten_ata_recovery (next_check_at)
  where finished_at is null and attempts < 3;

create unique index portal_asten_ata_recovery_wake_token_idx
  on public.portal_asten_ata_recovery (wake_token_sha256)
  where wake_token_sha256 is not null;

alter table public.portal_asten_ata_recovery enable row level security;
alter table public.portal_asten_ata_recovery force row level security;
revoke all on table public.portal_asten_ata_recovery from public, anon, authenticated;
grant select on table public.portal_asten_ata_recovery to service_role;

create function public.portal_sync_asten_ata_recovery()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Record only newly accepted revisions. Changes to an existing intent, such
  -- as attemptedAt, cannot restart the timer or requeue historical failures.
  with current_intents as materialized (
    select p->>'id' as process_id, (i->>'revision')::integer as document_revision,
           (i->>'queuedAt')::timestamptz as queued_at
    from jsonb_array_elements(new.payload->'processes') as p
    cross join lateral (select p->'astenSignatureIntent' as i) as intent
    where p#>>'{avaliacao,status}' = 'CONCLUIDO'
      and coalesce(p#>>'{signatureProviderPreferences,ATA}', '') <> 'GOV_BR'
      and i->>'documentType' = 'ATA'
      and jsonb_typeof(i->'revision') = 'number'
      and i->>'queuedAt' is not null
  ), previous_intents as (
    select p->>'id' as process_id, (p#>>'{astenSignatureIntent,revision}')::integer as document_revision
    from jsonb_array_elements(old.payload->'processes') as p
    where p#>>'{astenSignatureIntent,documentType}' = 'ATA'
      and jsonb_typeof(p#>'{astenSignatureIntent,revision}') = 'number'
  ), closed as (
    update public.portal_asten_ata_recovery q
       set finished_at = now(), wake_token_sha256 = null, last_outcome = coalesce(q.last_outcome, 'INTENT_CLOSED')
     where q.finished_at is null
       and not exists (select 1 from current_intents c where c.process_id = q.process_id and c.document_revision = q.document_revision)
  )
  insert into public.portal_asten_ata_recovery (process_id, document_revision, queued_at, next_check_at, wake_after)
  select c.process_id, c.document_revision, c.queued_at, c.queued_at + interval '15 minutes', c.queued_at + interval '15 minutes'
    from current_intents c
   where not exists (select 1 from previous_intents p where p.process_id = c.process_id and p.document_revision = c.document_revision)
  on conflict (process_id, document_revision) do nothing;
  return new;
end;
$$;

create trigger portal_asten_ata_recovery_from_approval
after update of payload on public.portal_runtime_state
for each row
when (new.id = 'global' and (old.payload->'processes') is distinct from (new.payload->'processes'))
execute function public.portal_sync_asten_ata_recovery();

create function public.portal_claim_due_asten_ata_recovery(p_wake_token_sha256 text)
returns table (process_id text, document_revision integer, attempt smallint)
language sql security definer set search_path = ''
as $$
  with due as (
    select q.process_id, q.document_revision from public.portal_asten_ata_recovery q
    where q.finished_at is null and q.attempts < 3 and q.next_check_at <= now()
      and q.wake_token_sha256 = p_wake_token_sha256 and q.wake_after > now()
    order by q.next_check_at, q.process_id, q.document_revision
    limit 1 for update skip locked
  )
  update public.portal_asten_ata_recovery q
     set attempts = q.attempts + 1,
         next_check_at = now() + interval '15 minutes',
         wake_token_sha256 = null,
         last_outcome = 'CHECKING',
         finished_at = case when q.attempts = 2 then now() end
    from due
   where q.process_id = due.process_id and q.document_revision = due.document_revision
  returning q.process_id, q.document_revision, q.attempts;
$$;

create function public.portal_finish_asten_ata_recovery(
  p_process_id text, p_document_revision integer, p_attempt smallint, p_outcome text
) returns void language sql security definer set search_path = ''
as $$
  update public.portal_asten_ata_recovery q
     set last_outcome = p_outcome,
         finished_at = case when p_outcome in ('SENT', 'SUPERSEDED', 'REVIEW_REQUIRED') then coalesce(q.finished_at, now()) else q.finished_at end
   where q.process_id = p_process_id and q.document_revision = p_document_revision and q.attempts = p_attempt
     and p_outcome in ('SENT', 'SUPERSEDED', 'REVIEW_REQUIRED', 'PENDING');
$$;

revoke all on function public.portal_sync_asten_ata_recovery() from public, anon, authenticated;
revoke all on function public.portal_claim_due_asten_ata_recovery(text) from public, anon, authenticated;
revoke all on function public.portal_finish_asten_ata_recovery(text, integer, smallint, text) from public, anon, authenticated;
grant execute on function public.portal_claim_due_asten_ata_recovery(text) to service_role;
grant execute on function public.portal_finish_asten_ata_recovery(text, integer, smallint, text) to service_role;

notify pgrst, 'reload schema';
commit;
