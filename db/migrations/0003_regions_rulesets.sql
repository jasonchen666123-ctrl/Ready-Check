-- 服务器按「地区 × 规则集」组织
--   美服（美洲及大洋洲，US）、欧服（EU）、国服（CN）：普通、PvP、角色扮演、角色扮演 PvP（4 个）
--   韩服（KR）、台服（TW）：普通、PvP（2 个）
-- 每个地区开放哪些规则集记在 region_rulesets 中；realms 通过复合外键引用它，
-- 因此数据库层面不可能出现「韩服角色扮演服」这类未开放的组合。

create table regions (
  id         text primary key,
  name_zh    text not null,     -- 美服（美洲及大洋洲）
  short_zh   text not null,     -- 美服
  name_en    text not null,     -- US
  sort       int  not null default 0
);

create table rulesets (
  id        text primary key,
  name_zh   text not null,
  name_en   text not null,
  pvp       boolean not null,
  roleplay  boolean not null,
  sort      int not null default 0
);

create table region_rulesets (
  region_id  text not null references regions(id),
  ruleset_id text not null references rulesets(id),
  primary key (region_id, ruleset_id)
);

insert into regions (id, name_zh, short_zh, name_en, sort) values
  ('us', '美服（美洲及大洋洲）', '美服', 'US', 10),
  ('eu', '欧服',                 '欧服', 'EU', 20),
  ('cn', '国服',                 '国服', 'CN', 30),
  ('kr', '韩服',                 '韩服', 'KR', 40),
  ('tw', '台服',                 '台服', 'TW', 50);

insert into rulesets (id, name_zh, name_en, pvp, roleplay, sort) values
  ('normal', '普通',         'Normal',       false, false, 10),
  ('pvp',    'PvP',          'PvP',          true,  false, 20),
  ('rp',     '角色扮演',     'Roleplay',     false, true,  30),
  ('rppvp',  '角色扮演 PvP', 'Roleplay-PvP', true,  true,  40);

insert into region_rulesets (region_id, ruleset_id) values
  ('us','normal'),('us','pvp'),('us','rp'),('us','rppvp'),
  ('eu','normal'),('eu','pvp'),('eu','rp'),('eu','rppvp'),
  ('cn','normal'),('cn','pvp'),('cn','rp'),('cn','rppvp'),
  ('kr','normal'),('kr','pvp'),
  ('tw','normal'),('tw','pvp');

alter table realms add column region_id text references regions(id);
alter table realms add column ruleset_id text references rulesets(id);

-- 每个「地区 × 规则集」一组服务器。名称为占位，正式服务器名公布后在这里改名或增加多台。
insert into realms (id, name_zh, name_en, region, kind, sort, region_id, ruleset_id)
select rg.id || '-' || rs.id,
       rg.short_zh || ' · ' || rs.name_zh,
       rg.name_en || ' · ' || rs.name_en,
       upper(rg.id), rs.name_en,
       rg.sort * 10 + rs.sort / 10,
       rg.id, rs.id
  from region_rulesets x join regions rg on rg.id = x.region_id join rulesets rs on rs.id = x.ruleset_id;

-- 把旧的演示服务器映射到新结构
create temporary table realm_map (old text primary key, new text not null) on commit drop;
insert into realm_map values
  ('ashbringer','cn-pvp'), ('shimmering','cn-normal'), ('hydraxian','cn-rp'),
  ('whitemane','us-pvp'), ('mankrik','us-normal');

update characters c set realm_id = m.new from realm_map m where c.realm_id = m.old;
update events e     set realm_id = m.new from realm_map m where e.realm_id = m.old;
update signups s    set char_snapshot = jsonb_set(s.char_snapshot, '{realm_id}', to_jsonb(m.new))
  from realm_map m where s.char_snapshot->>'realm_id' = m.old;
delete from realms where id in (select old from realm_map);

alter table realms alter column region_id set not null;
alter table realms alter column ruleset_id set not null;
alter table realms add constraint realms_region_ruleset_open
  foreign key (region_id, ruleset_id) references region_rulesets (region_id, ruleset_id);
alter table realms drop column region;
alter table realms drop column kind;
create index realms_region on realms (region_id, ruleset_id);
