begin;
set local lock_timeout='2s';

-- Separate the right to forward from envelope creation. The owner never
-- expires: time alone is not evidence that an external call did not happen.
alter table public.portal_asten_dispatch_claims
  add column forward_attempt_id uuid,
  add column forward_started_at timestamptz;

create function public.portal_start_asten_forward(
  p_expected_revision bigint, p_idempotency_key text, p_job_external_id text,
  p_content_sha256 text, p_envelope_id text, p_envelope_hash text, p_attempt_id uuid
) returns text language plpgsql security invoker
set search_path='' set lock_timeout='2s' as $$
declare
  reservation public.portal_asten_dispatch_claims%rowtype;
begin
  if p_attempt_id is null or coalesce(p_envelope_id,'') !~ '^[1-9][0-9]{0,23}$' then
    raise exception 'Identificação do envio inválida.' using errcode='22023';
  end if;
  -- Lock the revision for this short transaction only. Do not load or write
  -- the aggregate, rebuild its projections or calculate another full digest.
  perform 1 from public.portal_runtime_state
    where id='global' and revision=p_expected_revision for share;
  if not found then return 'STALE'; end if;

  select * into reservation from public.portal_asten_dispatch_claims
    where idempotency_key=p_idempotency_key and job_external_id=p_job_external_id
      and content_sha256=p_content_sha256 and provider_envelope_id=p_envelope_id
      and provider_envelope_hash is not distinct from p_envelope_hash for update;
  if not found then return 'MISMATCH'; end if;
  if reservation.state='DISPATCHED' then return 'DISPATCHED'; end if;
  if reservation.state<>'ENVELOPE_CREATED' then return 'MISMATCH'; end if;
  if not exists (
    select 1 from public.portal_signature_jobs j join public.portal_files f on f.id=j.source_file_id
    where j.external_id=p_job_external_id and j.idempotency_key=p_idempotency_key
      and j.provider_envelope_id=p_envelope_id and f.sha256=p_content_sha256
      and j.status in ('PENDING','FAILED','SUBMITTING') and j.sent_at is null and j.completed_at is null
  ) then return 'MISMATCH'; end if;
  if reservation.forward_attempt_id is not null then
    if reservation.forward_attempt_id=p_attempt_id then return 'STARTED'; end if;
    return 'UNCERTAIN';
  end if;
  update public.portal_asten_dispatch_claims
    set forward_attempt_id=p_attempt_id,forward_started_at=now(),updated_at=now()
    where idempotency_key=p_idempotency_key;
  return 'STARTED';
end;
$$;
revoke all on function public.portal_start_asten_forward(bigint,text,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.portal_start_asten_forward(bigint,text,text,text,text,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
