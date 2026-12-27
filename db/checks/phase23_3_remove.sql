-- 3 of 3: remove the test flat, and only that.
do $$ declare d text := (select user_id::text from public.site_admins); begin
perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', d, true), set_config('role', 'authenticated', true);
delete from public.properties where society = 'TEST FLAT, PLEASE IGNORE' and landlord_id = d::uuid;
end $$;
