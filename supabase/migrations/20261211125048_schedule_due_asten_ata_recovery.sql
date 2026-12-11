begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create function public.portal_wake_due_asten_ata_recovery()
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  due public.portal_asten_ata_recovery%rowtype;
  endpoint text;
  ticket text;
begin
  select * into due from public.portal_asten_ata_recovery q
   where q.finished_at is null and q.attempts < 3 and q.next_check_at <= now() and q.wake_after <= now()
   order by q.next_check_at, q.process_id, q.document_revision
   limit 1 for update skip locked;
  if not found then
    -- Stop the schedule when the queue is empty. Serialize this decision with
    -- scheduling on insert so a concurrent approval always gets a wake-up.
    perform pg_advisory_xact_lock(649431, 12);
    if not exists (select 1 from public.portal_asten_ata_recovery q where q.finished_at is null and q.attempts < 3) then
      perform cron.unschedule('portal-asten-ata-recovery');
    end if;
    return null;
  end if;

  select decrypted_secret into endpoint from vault.decrypted_secrets where name = 'portal_asten_ata_recovery_url';
  if endpoint is null or endpoint !~ '^https://[a-z0-9.-]+/api/cron/asten-ata-recovery$' then return null; end if;

  -- pg_net queues headers in its own tables. Provide only a one-use ticket
  -- scoped to this due row, never a shared secret or an administrative key.
  ticket := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  -- If the request never reaches the Portal, retry the wake-up after five
  -- minutes. Only a claimed check consumes one of the three attempts.
  update public.portal_asten_ata_recovery
     set wake_after = now() + interval '5 minutes',
         wake_token_sha256 = encode(sha256(convert_to(ticket, 'UTF8')), 'hex')
   where process_id = due.process_id and document_revision = due.document_revision;

  return net.http_post(url := endpoint, body := '{}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || ticket, 'Content-Type', 'application/json'),
    timeout_milliseconds := 10000);
end;
$$;

revoke all on function public.portal_wake_due_asten_ata_recovery() from public, anon, authenticated, service_role;

create function public.portal_schedule_asten_ata_recovery()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(649431, 12);
  if not exists (select 1 from cron.job where jobname = 'portal-asten-ata-recovery') then
    perform cron.schedule('portal-asten-ata-recovery', '* * * * *',
      $job$select public.portal_wake_due_asten_ata_recovery();$job$);
  end if;
  return null;
end;
$$;

revoke all on function public.portal_schedule_asten_ata_recovery() from public, anon, authenticated, service_role;

create trigger portal_asten_ata_recovery_schedule_on_insert
after insert on public.portal_asten_ata_recovery
for each row execute function public.portal_schedule_asten_ata_recovery();

commit;
