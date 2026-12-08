-- 暴雪账号认证：玩家用战网登录授权后，只能同步自己战网账号里的角色，防止冒充
-- 本站账号 ↔ 战网账号（一个战网账号只能绑一个本站账号）
create table if not exists bnet_links (
  user_id    uuid primary key references profiles(id) on delete cascade,
  bnet_id    bigint not null unique,
  battletag  text not null,
  linked_at  timestamptz not null default now()
);
-- 授权时读到的战网账号里的角色（按大区；每次重新授权整批替换）
create table if not exists bnet_account_characters (
  user_id       uuid not null references profiles(id) on delete cascade,
  region_id     text not null,
  character_id  bigint not null,
  slug          text not null,
  name          text not null,
  level         int,
  class_id      text,
  race_id       text,
  faction       text,
  fetched_at    timestamptz not null default now(),
  primary key (user_id, region_id, character_id)
);
create index if not exists bnet_account_characters_slug on bnet_account_characters (region_id, slug);

-- 角色的认证状态：通过战网账号证明归属的时间，和「大区:暴雪角色编号」
alter table characters add column if not exists bnet_verified_at timestamptz;
alter table characters add column if not exists bnet_character_key text;
-- 同一个暴雪角色只能被一个人认证
create unique index if not exists characters_bnet_verified_unique on characters (bnet_character_key)
  where bnet_verified_at is not null and archived_at is null;

alter table bnet_links enable row level security;
alter table bnet_account_characters enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on bnet_links, bnet_account_characters from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'ready_check_app') then
    grant select, insert, update, delete on bnet_links, bnet_account_characters to ready_check_app;
  end if;
end $$;
