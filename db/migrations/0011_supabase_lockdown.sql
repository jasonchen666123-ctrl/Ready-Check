-- 部署到 Supabase 时的安全收口：
-- Supabase 会把 public schema 通过自动生成的 REST / GraphQL 接口暴露给 anon、authenticated 角色。
-- 本应用所有读写都走自己的服务端（直连数据库，以表所有者身份运行，不受 RLS 影响），
-- 所以对所有表开启 RLS 且不建任何策略，并收回这两个角色的权限：用公开的 anon key 读不到任何数据（邮箱、私人备注、未公开名单等）。
-- 在普通 PostgreSQL（本地、Docker 部署）上同样安全无害。
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
    execute 'revoke all on all functions in schema public from anon';
    execute 'alter default privileges in schema public revoke all on tables from anon';
    execute 'alter default privileges in schema public revoke all on sequences from anon';
    execute 'alter default privileges in schema public revoke all on functions from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
    execute 'revoke all on all functions in schema public from authenticated';
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from authenticated';
    execute 'alter default privileges in schema public revoke all on functions from authenticated';
  end if;
end $$;
