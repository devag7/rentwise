-- 2 of 3: who sees it before and after approval. Always ends in an error on purpose: the answer is the text after RESULT,
-- and the error undoes the approval, so the test flat is never public.
do $$ declare d text := (select user_id::text from public.site_admins); f int := (select property_id from public.properties where society = 'TEST FLAT, PLEASE IGNORE'); r text; x text; begin
select 'saved as ' || review || ' active=' || is_active into r from public.properties where property_id = f;
perform set_config('role', 'anon', true);
r := r || ' | anon sees ' || (select count(*) from public.properties where property_id = f) || ' and ' || (select count(*) from public.live_flats where property_id = f);
x := gen_random_uuid()::text;
perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', x, true), set_config('role', 'authenticated', true);
r := r || ' | stranger sees ' || (select count(*) from public.properties where property_id = f) || ', phone ' || (select count(*) from public.owner_contacts where property_id = f);
begin perform public.review_flat(f, true); r := r || ', approve ALLOWED'; exception when others then r := r || ', approve refused'; end;
perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', d, true);
perform public.review_flat(f, true);
perform set_config('role', 'anon', true);
r := r || ' | after approval anon sees ' || (select count(*) from public.properties where property_id = f) || ' and ' || (select count(*) from public.live_flats where property_id = f);
raise exception 'RESULT %', r;
end $$;
