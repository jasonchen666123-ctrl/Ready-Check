-- 从暴雪同步角色：「无限」的角色是「名字 + 姓氏」，大区内唯一
alter table characters add column if not exists surname text check (surname is null or char_length(surname) between 1 and 24);
-- 最近一次从暴雪读到资料的时间；为空表示「自填」
alter table characters add column if not exists bnet_synced_at timestamptz;
-- 暴雪给出的装备等级（只做展示）
alter table characters add column if not exists bnet_item_level int check (bnet_item_level is null or bnet_item_level between 0 and 1000);

-- 同名不同姓是两个角色
drop index if exists characters_user_realm_name;
create unique index characters_user_realm_name on characters (user_id, realm_id, lower(name), lower(coalesce(surname, ''))) where archived_at is null;
