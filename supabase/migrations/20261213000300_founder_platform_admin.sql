-- Makes the founder's Quotexa login a platform admin, so /admin opens for it.
-- Does nothing if that account does not exist yet or is already an admin.
insert into public.platform_admins (user_id, note)
select id, 'founder' from auth.users where lower(email) = 'rahulpareek535@gmail.com'
on conflict (user_id) do nothing;
