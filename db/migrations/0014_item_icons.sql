-- 装备图标地址（暴雪物品图标，按物品编号缓存；第一次有人查看时向暴雪要，之后直接读表）
create table if not exists item_icons (
  id         int primary key,
  icon       text not null check (icon like 'https://%'),
  updated_at timestamptz not null default now()
);
alter table item_icons enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on item_icons from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'ready_check_app') then grant select, insert, update, delete on item_icons to ready_check_app; end if;
end $$;
