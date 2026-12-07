-- 数据字典默认值（可随时在数据库中增改，界面会自动读取）
-- 《魔兽世界：无限》：等级上限 60，9 个职业、27 个天赋专精。
-- 副本列表为演示用（含可配置的五人本），不代表实时开团或当前游戏规则，请按官方实际开放内容调整。

insert into instances (id, name_zh, name_en, aliases, kind, default_size, max_size, default_tank, default_healer, sort) values
  ('ony',  '奥妮克希亚的巢穴', 'Onyxia''s Lair',      '{Ony,黑龙}',          'raid',    40, 40, 3, 10, 10),
  ('ubrs', '黑石塔上层',       'Upper Blackrock Spire','{UBRS,黑上}',         'raid',    10, 10, 1, 2,  20),
  ('mc',   '熔火之心',         'Molten Core',          '{MC,熔火}',           'raid',    40, 40, 4, 10, 30),
  ('bwl',  '黑翼之巢',         'Blackwing Lair',       '{BWL,黑翼}',          'raid',    40, 40, 4, 10, 40),
  ('zg',   '祖尔格拉布',       'Zul''Gurub',           '{ZG,祖格}',           'raid',    20, 20, 2, 5,  50),
  ('aq40', '安其拉神殿',       'Temple of Ahn''Qiraj', '{AQ40,TAQ,神殿}',     'raid',    40, 40, 4, 10, 60),
  ('naxx', '纳克萨玛斯',       'Naxxramas',            '{Naxx,NAXX}',         'raid',    40, 40, 4, 11, 70),
  ('strat','斯坦索姆',         'Stratholme',           '{Strat,斯坦,STSM}',   'dungeon',  5,  5, 1, 1,  80),
  ('scholo','通灵学院',        'Scholomance',          '{Scholo,通灵}',       'dungeon',  5,  5, 1, 1,  90);

insert into realms (id, name_zh, name_en, region, kind, sort) values
  ('ashbringer',  '灰烬使者', 'Ashbringer',  'CN', 'PvP', 10),
  ('shimmering',  '碧玉矿洞', 'Jade Mine',   'CN', 'PvE', 20),
  ('hydraxian',   '海达希亚', 'Hydraxian',   'CN', 'PvP', 30),
  ('whitemane',   '怀特迈恩', 'Whitemane',   'US', 'PvP', 40),
  ('mankrik',     '曼克里克', 'Mankrik',     'US', 'PvE', 50);

insert into classes (id, name_zh, name_en, color, sort) values
  ('warrior', '战士',     'Warrior', '#C69B6D', 10),
  ('paladin', '圣骑士',   'Paladin', '#F48CBA', 20),
  ('hunter',  '猎人',     'Hunter',  '#AAD372', 30),
  ('rogue',   '潜行者',   'Rogue',   '#FFF468', 40),
  ('priest',  '牧师',     'Priest',  '#F0F0F0', 50),
  ('shaman',  '萨满祭司', 'Shaman',  '#2E8FFF', 60),
  ('mage',    '法师',     'Mage',    '#3FC7EB', 70),
  ('warlock', '术士',     'Warlock', '#8788EE', 80),
  ('druid',   '德鲁伊',   'Druid',   '#FF7C0A', 90);

insert into specs (id, class_id, name_zh, name_en, roles, sort) values
  ('warrior-arms',     'warrior', '武器', 'Arms',          '{dps}',         1),
  ('warrior-fury',     'warrior', '狂怒', 'Fury',          '{dps}',         2),
  ('warrior-prot',     'warrior', '防护', 'Protection',    '{tank}',        3),
  ('paladin-holy',     'paladin', '神圣', 'Holy',          '{healer}',      1),
  ('paladin-prot',     'paladin', '防护', 'Protection',    '{tank}',        2),
  ('paladin-ret',      'paladin', '惩戒', 'Retribution',   '{dps}',         3),
  ('hunter-bm',        'hunter',  '野兽控制', 'Beast Mastery', '{dps}',     1),
  ('hunter-mm',        'hunter',  '射击', 'Marksmanship',  '{dps}',         2),
  ('hunter-surv',      'hunter',  '生存', 'Survival',      '{dps}',         3),
  ('rogue-assa',       'rogue',   '刺杀', 'Assassination', '{dps}',         1),
  ('rogue-combat',     'rogue',   '战斗', 'Combat',        '{dps}',         2),
  ('rogue-sub',        'rogue',   '敏锐', 'Subtlety',      '{dps}',         3),
  ('priest-disc',      'priest',  '戒律', 'Discipline',    '{healer}',      1),
  ('priest-holy',      'priest',  '神圣', 'Holy',          '{healer}',      2),
  ('priest-shadow',    'priest',  '暗影', 'Shadow',        '{dps}',         3),
  ('shaman-ele',       'shaman',  '元素', 'Elemental',     '{dps}',         1),
  ('shaman-enh',       'shaman',  '增强', 'Enhancement',   '{dps,tank}',    2),
  ('shaman-resto',     'shaman',  '恢复', 'Restoration',   '{healer}',      3),
  ('mage-arcane',      'mage',    '奥术', 'Arcane',        '{dps}',         1),
  ('mage-fire',        'mage',    '火焰', 'Fire',          '{dps}',         2),
  ('mage-frost',       'mage',    '冰霜', 'Frost',         '{dps}',         3),
  ('warlock-aff',      'warlock', '痛苦', 'Affliction',    '{dps}',         1),
  ('warlock-demo',     'warlock', '恶魔学识', 'Demonology', '{dps}',        2),
  ('warlock-destro',   'warlock', '毁灭', 'Destruction',   '{dps}',         3),
  ('druid-balance',    'druid',   '平衡', 'Balance',       '{dps}',         1),
  ('druid-feral',      'druid',   '野性战斗', 'Feral',     '{tank,dps}',    2),
  ('druid-resto',      'druid',   '恢复', 'Restoration',   '{healer}',      3);

insert into raid_styles (id, name_zh, name_en, sort) values
  ('pug',         '野团',     'PUG',          10),
  ('static',      '固定团',   'Static',       20),
  ('progression', '练习开荒', 'Progression',  30),
  ('farm',        '熟练速刷', 'Farm / Speed', 40),
  ('newbie',      '新人友好', 'New-player friendly', 50);

insert into loot_methods (id, name_zh, name_en, sort) values
  ('ms_os',        '主需优先', 'Main spec > Off spec', 10),
  ('os',           '副需',     'Off spec',             20),
  ('soft_res',     '软保留',   'Soft reserve',         30),
  ('loot_council', '团长分配', 'Loot council',         40),
  ('roll',         '自由 Roll','Free roll',            50),
  ('dkp',          'DKP',      'DKP',                  60);
