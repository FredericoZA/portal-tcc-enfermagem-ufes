begin;
set local lock_timeout = '5s';

-- Keep the server-only evidence for workflow phases and publication checks
-- in the same revision as the catalog. No envelope, token or PDF payload.
create or replace function public.portal_read_repository_projection_v2(known_fingerprint text default null)
returns table(revision bigint, fingerprint text, payload jsonb)
language plpgsql stable security invoker set search_path = pg_catalog, pg_temp as $fn$
begin
  if known_fingerprint is not null and known_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid repository projection fingerprint.' using errcode = '22023';
  end if;
  return query
  with catalog as materialized (
    select * from public.portal_read_repository_v1()
  ), projected as materialized (
    select c.revision, c.payload || jsonb_build_object(
      'processes', coalesce((
        select jsonb_agg(case when p->>'id' in (select original->>'id' from jsonb_array_elements(s.payload->'processes') original
          where original->'closureEmailPending' = 'true'::jsonb)
          then p || '{"closureEmailPending":true}'::jsonb else p end order by n)
        from jsonb_array_elements(c.payload->'processes') with ordinality as entry(p,n)
      ), '[]'::jsonb),
      'repositorySignatures', coalesce((
        select jsonb_agg((select jsonb_object_agg(k,case when k='signers' then (
            select coalesce(jsonb_agg((select jsonb_object_agg(field,val) from jsonb_each(signer) pair(field,val)
              where field in ('name','email','role','signingOrder','status')) order by ord), '[]'::jsonb)
            from jsonb_array_elements(case when jsonb_typeof(v)='array' then v else '[]'::jsonb end)
              with ordinality as person(signer,ord)
          ) else v end) from jsonb_each(j) fields(k,v)
          where k in ('processId','documentType','sourceDataRevision','documentVersion','status',
            'provider','driveSignedFileId','driveUnsignedFileId','signedSha256','ataSignerPolicy',
            'signerPolicySnapshot','signers')) order by position)
        from jsonb_array_elements(coalesce(s.payload->'signatureJobs','[]'::jsonb))
          with ordinality as job(j,position)
        where j->>'documentType' in ('ATA','TERMO','DECLARACAO') and j->>'status' <> 'CANCELED'
          and j->>'processId' in (select proc->>'id' from jsonb_array_elements(c.payload->'processes') proc
            where proc->>'status'<>'EM_RASCUNHO')
      ), '[]'::jsonb)) as value
    from catalog c
    join public.portal_runtime_state s on s.id = 'global' and s.revision = c.revision
  ), identified as materialized (
    select p.revision, p.value, encode(sha256(convert_to(p.value::text, 'UTF8')), 'hex') as content_hash
    from projected p
  )
  select i.revision, i.content_hash, case when i.content_hash = known_fingerprint then null::jsonb else i.value end
  from identified i;
end;
$fn$;
revoke all on function public.portal_read_repository_projection_v2(text) from public, anon, authenticated;
grant execute on function public.portal_read_repository_projection_v2(text) to service_role;
notify pgrst, 'reload schema';
commit;
