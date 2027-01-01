-- Phase 28: what each side of an application, a message and a tour may change.
-- Run once in the SQL editor. Safe to re-run. No row is changed or deleted, and
-- the site needs no new code: it already works this way.

begin;
set local lock_timeout = '5s';

-- 1. An application carries the applicant's own ID file (their folder is their
--    user id, the way the site uploads it), and is opened by the owner only then.
drop policy if exists "Tenants can insert applications" on public.applications;
create policy "Tenants can insert applications" on public.applications
    for insert to authenticated with check (
        (select auth.uid()) = tenant_id
        and status = 'pending'
        and (kyc_document_url is null or split_part(kyc_document_url, '/', 1) = (select auth.uid())::text)
    );

drop policy if exists "landlords read applicant kyc" on storage.objects;
create policy "landlords read applicant kyc" on storage.objects
    for select to authenticated using (
        bucket_id = 'kyc_documents'
        and exists (
            select 1
            from public.applications a
            join public.properties p on p.property_id = a.property_id
            where a.kyc_document_url = storage.objects.name
              and (storage.foldername(storage.objects.name))[1] = a.tenant_id::text
              and p.landlord_id = (select auth.uid())
        )
    );

-- 2. The row rules say whose row it is; these say which columns. Owners answer an
--    application or a tour, a receiver marks a message read, nothing else.
revoke update on public.applications, public.messages, public.tours from anon, authenticated;
grant update (status, updated_at) on public.applications to authenticated;
grant update (read_status) on public.messages to authenticated;
grant update (status) on public.tours to authenticated;

commit;

-- Check afterwards: this lists four rows (applications status and updated_at,
-- messages read_status, tours status) and no others.
-- select table_name, column_name from information_schema.column_privileges
-- where grantee = 'authenticated' and privilege_type = 'UPDATE'
--   and table_schema = 'public' and table_name in ('applications', 'messages', 'tours');
