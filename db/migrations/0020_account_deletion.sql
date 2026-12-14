-- 注销账号：资料匿名化保留（团本历史、评价引用不断），登录账号本身删除
alter table profiles add column if not exists deleted_at timestamptz;

-- 删除 Supabase 登录账号。用 security definer 以表的拥有者身份执行，应用账号只能调这个函数；
-- 本地测试库没有 auth 模式时什么也不做
create or replace function rc_delete_auth_user(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('auth.users') is not null then
    execute 'delete from auth.users where id = $1' using uid;
  end if;
end $$;
revoke all on function rc_delete_auth_user(uuid) from public;
-- Supabase 默认把 public 里的函数开放给 anon/authenticated（可经接口直接调用），必须收回
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function rc_delete_auth_user(uuid) from anon, authenticated, service_role;
  end if;
end $$;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'ready_check_app') then
    grant execute on function rc_delete_auth_user(uuid) to ready_check_app;
  end if;
end $$;
