-- 「无限」装备资料：物品编号 → 装等等。用来算角色平均装等（暴雪物品接口缺很多「无限」物品）
-- 数据来自 db/data/forever-items.csv，用 npm run db:items 导入或更新
create table if not exists items (
  id              int primary key,
  name_en         text not null,
  item_level      int  not null check (item_level between 0 and 1000),
  required_level  int  not null default 0,
  quality         text not null,
  category        text not null,
  type            text not null,
  slot            text not null,
  obtainable      boolean not null default true,
  updated_at      timestamptz not null default now()
);
-- 与其他表一致：开启 RLS、不对公开 key 开放，只由网站后端读取
alter table items enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on items from anon, authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'ready_check_app') then grant select, insert, update, delete on items to ready_check_app; end if;
end $$;
