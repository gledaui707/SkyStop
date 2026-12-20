-- SkyStop: keep a bought ViaVia guide PDF in the traveller's own SkyStop storage (owner decision, 20 Dec 2026).
-- Additive. A private Storage bucket 'viavia-guides' where each user (guest or registered) can read, write and delete
-- only files under a folder named after their own user id ("<uid>/<purchase id>.<title>.pdf"). The traveller saves a
-- guide on purpose ("Save to SkyStop"); SkyStop then opens that copy when ViaVia cannot send the PDF.
-- No table changes. Guarded: skipped where the Supabase `storage` schema does not exist (e.g. the local PGlite
-- regression harness). Safe to run twice.
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'storage schema not present: viavia-guides bucket skipped';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('viavia-guides', 'viavia-guides', false, 20971520, array['application/pdf'])
  on conflict (id) do nothing;
  execute 'drop policy if exists viavia_guides_owner_select on storage.objects';
  execute 'drop policy if exists viavia_guides_owner_insert on storage.objects';
  execute 'drop policy if exists viavia_guides_owner_update on storage.objects';
  execute 'drop policy if exists viavia_guides_owner_delete on storage.objects';
  execute $p$create policy viavia_guides_owner_select on storage.objects for select to authenticated
    using (bucket_id = 'viavia-guides' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy viavia_guides_owner_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'viavia-guides' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy viavia_guides_owner_update on storage.objects for update to authenticated
    using (bucket_id = 'viavia-guides' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'viavia-guides' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy viavia_guides_owner_delete on storage.objects for delete to authenticated
    using (bucket_id = 'viavia-guides' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
end $$;
