-- Supabase stopped granting table privileges on new public tables by default
-- (new projects from May 2026, all projects from 30 Oct 2026). Our earlier
-- migrations granted anon/authenticated explicitly, but relied on the old
-- default for service_role, so every server-side write through the secret key
-- (saving quotations, payments, the customer portal, webhooks, the daily job
-- and the admin panel) failed with "permission denied".
--
-- service_role is only used on the server, after our own permission checks,
-- and already bypasses RLS, so it gets full access to the public schema.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;

-- Tables and sequences created by later migrations get the same grants.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select, update on sequences to service_role;
