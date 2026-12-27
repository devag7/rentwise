-- Check of phase 23, 1 of 3: post one marked test flat as the site admin's own user, asking to be approved straight away.
do $$ declare d text := (select user_id::text from public.site_admins); f int; begin
perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', d, true), set_config('role', 'authenticated', true);
insert into public.properties (landlord_id, area_id, address, society, property_type, rent, description, review, is_active)
values (d::uuid, (select min(area_id) from public.areas), 'TEST FLAT, PLEASE IGNORE', 'TEST FLAT, PLEASE IGNORE', '2BHK', 10000, 'A test by the site owner. Not a real flat.', 'approved', true) returning property_id into f;
insert into public.owner_contacts values (f, '0000000000');
end $$;
