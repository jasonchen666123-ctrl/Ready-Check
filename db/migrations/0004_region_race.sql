-- 大区 → 区服 → 角色
-- 界面用语：「大区」= regions（国服、美服、欧服……），「区服」= realms（大区下按规则集划分的服务器）。
-- 《魔兽世界：无限》没有传统的命名服务器，玩家按「大区 + 规则集」进入，所以区服按规则集命名。

-- 1. 大区可单独开关；账号资料记录当前大区（首次注册必选）
alter table regions add column active boolean not null default true;
alter table profiles add column region_id text references regions(id);

-- 2. 种族：选种族即确定阵营。天裔不属于任何阵营，按所选阵营拆成两个选项，可选职业也不同。
create table races (
  id      text primary key,
  name_zh text not null,
  name_en text not null,
  faction text not null check (faction in ('alliance','horde')),
  sort    int  not null default 0,
  active  boolean not null default true
);

-- 每个种族在当前版本可用的职业（含无限服新增组合：人类猎人、侏儒牧师、矮人萨满、巨魔术士、兽人法师、亡灵圣骑士）
create table race_classes (
  race_id  text not null references races(id),
  class_id text not null references classes(id),
  primary key (race_id, class_id)
);

insert into races (id, name_zh, name_en, faction, sort) values
  ('human',      '人类',               'Human',                 'alliance', 10),
  ('dwarf',      '矮人',               'Dwarf',                 'alliance', 20),
  ('nightelf',   '暗夜精灵',           'Night Elf',             'alliance', 30),
  ('gnome',      '侏儒',               'Gnome',                 'alliance', 40),
  ('skyborne_a', '天裔（至高秩序）',   'Skyborne (High Order)', 'alliance', 50),
  ('orc',        '兽人',               'Orc',                   'horde',    60),
  ('undead',     '亡灵',               'Undead',                'horde',    70),
  ('tauren',     '牛头人',             'Tauren',                'horde',    80),
  ('troll',      '巨魔',               'Troll',                 'horde',    90),
  ('skyborne_h', '天裔（御风者）',     'Skyborne (Windshapers)','horde',   100);

insert into race_classes (race_id, class_id)
select r, c from (values
  ('human','warrior'),('human','paladin'),('human','hunter'),('human','rogue'),('human','priest'),('human','mage'),('human','warlock'),
  ('dwarf','warrior'),('dwarf','paladin'),('dwarf','hunter'),('dwarf','rogue'),('dwarf','priest'),('dwarf','shaman'),
  ('nightelf','warrior'),('nightelf','hunter'),('nightelf','rogue'),('nightelf','priest'),('nightelf','druid'),
  ('gnome','warrior'),('gnome','rogue'),('gnome','priest'),('gnome','mage'),('gnome','warlock'),
  ('skyborne_a','warrior'),('skyborne_a','hunter'),('skyborne_a','rogue'),('skyborne_a','druid'),('skyborne_a','mage'),
  ('orc','warrior'),('orc','hunter'),('orc','rogue'),('orc','shaman'),('orc','mage'),('orc','warlock'),
  ('undead','warrior'),('undead','paladin'),('undead','rogue'),('undead','priest'),('undead','mage'),('undead','warlock'),
  ('tauren','warrior'),('tauren','hunter'),('tauren','shaman'),('tauren','druid'),
  ('troll','warrior'),('troll','hunter'),('troll','rogue'),('troll','priest'),('troll','shaman'),('troll','mage'),('troll','warlock'),
  ('skyborne_h','warrior'),('skyborne_h','hunter'),('skyborne_h','rogue'),('skyborne_h','druid'),('skyborne_h','shaman')
) v(r, c);

-- 3. 角色登记种族（已有角色可为空，新角色由后端要求必填）
alter table characters add column race_id text references races(id);

-- 4. 团长建团时选择出团角色，区服和阵营从角色带入
alter table events add column leader_character_id uuid references characters(id) on delete set null;

-- 5. 区服名称：大区内按规则集区分，例如「PvP服」「普通服」；界面上与大区一起显示为「美服 · PvP服」
update realms r set
  name_zh = s.name_zh || '服',
  name_en = s.name_en
from rulesets s where s.id = r.ruleset_id;

alter table races        enable row level security;
alter table race_classes enable row level security;
