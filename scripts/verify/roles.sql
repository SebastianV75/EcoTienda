-- What a Supabase project has before Auth and Storage create their own tables: roles, schemas
-- and default privileges. Shortened from github.com/supabase/postgres (init-scripts).
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'local-only';
create role supabase_auth_admin login noinherit createrole password 'local-only';
create role supabase_storage_admin login noinherit createrole password 'local-only';
grant anon, authenticated, service_role to authenticator, supabase_storage_admin;
alter role supabase_auth_admin set search_path = auth;
alter role supabase_storage_admin set search_path = storage;

create schema auth authorization supabase_auth_admin;
create schema storage authorization supabase_storage_admin;
create schema extensions;
create extension pgcrypto with schema extensions;
alter database postgres set search_path = public, extensions;
grant create on database postgres to supabase_auth_admin, supabase_storage_admin;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role supabase_storage_admin in schema storage grant all on tables to anon, authenticated, service_role;
alter default privileges for role supabase_storage_admin in schema storage grant all on functions to anon, authenticated, service_role;

create publication supabase_realtime;
