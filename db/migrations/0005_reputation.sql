-- 0005 玩家信用与双向评价
--
-- 身份：events.leader_id 仍是「团队创建者（Organizer）」，拥有管理权限；
--       commander_id 为「实际指挥（Raid Leader）」，assistant_id 为「副团长」（可选）。
--       创建时指挥默认为创建者本人，之后只能改成本团已录取的成员（对方报过名，等于同意参加）。
-- 生命周期：published →（团长点「开始活动」）started_at →（「结束活动」）status=completed, ended_at
--       开始时把已录取成员快照进 raid_members（平台确认参团）。这不是游戏内的真实参团记录：
--       本平台无法读取游戏数据，所有「参团」都标记 source = 'platform'。

-- ───────────── 运行参数（后台可调） ─────────────
create table reputation_settings (
  key   text primary key,
  value numeric not null,
  note  text not null default ''
);
insert into reputation_settings (key, value, note) values
  ('review_window_days', 7, '活动结束后开放评价的天数'),
  ('bayes_m', 10, '贝叶斯加权：最低可信评价数量 m'),
  ('bayes_default_c', 4.0, '平台还没有评价数据时使用的平均分 C'),
  ('no_show_grace_minutes', 30, '开始活动后多少分钟内团长可以把成员标为未到场'),
  ('start_early_minutes', 120, '最早可在开打前多少分钟点击开始活动'),
  ('min_duration_minutes', 15, '活动时长低于此值时，本场评价标记为异常'),
  ('pair_repeat_events', 3, '同一对玩家在窗口期内互评五星达到此场数即标记异常'),
  ('pair_repeat_days', 14, '互刷检测的时间窗口（天）');

-- ───────────── 活动扩展 ─────────────
alter table events
  add column commander_id           uuid references profiles(id),
  add column commander_character_id uuid references characters(id) on delete set null,
  add column assistant_id           uuid references profiles(id),
  add column assistant_character_id uuid references characters(id) on delete set null,
  add column review_enabled         boolean not null default true,
  add column started_at             timestamptz,
  add column ended_at               timestamptz,
  add column review_deadline        timestamptz;
update events set commander_id = leader_id, commander_character_id = leader_character_id where commander_id is null;
alter table events alter column commander_id set not null;
create index events_commander on events (commander_id);
create index events_review_deadline on events (review_deadline) where review_deadline is not null;

-- ───────────── 参团成员（平台确认） ─────────────
create table raid_members (
  event_id      uuid not null references events(id) on delete cascade,
  user_id       uuid not null references profiles(id),
  character_id  uuid references characters(id) on delete set null,
  char_snapshot jsonb not null,
  member_role   text not null check (member_role in ('leader','assistant','member')),  -- leader = 实际指挥
  combat_role   text check (combat_role in ('tank','healer','dps')),
  source        text not null default 'platform' check (source in ('platform')),     -- 预留：将来接入游戏数据
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,                                                         -- 提前离队或被移出
  left_reason   text check (left_reason in ('left','removed')),
  no_show       boolean not null default false,                                      -- 仅开始后宽限期内可标记
  primary key (event_id, user_id)
);
create index raid_members_user on raid_members (user_id);

-- ───────────── 评价标签（后台可增改、停用、分类） ─────────────
create table review_tags (
  id        text primary key,
  target    text not null check (target in ('leader','member')),
  category  text not null check (category in ('leader','general','dps','healer','tank')),
  polarity  text not null check (polarity in ('positive','improve')),
  name_zh   text not null,
  name_en   text not null,
  sort      int  not null default 0,
  active    boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((target = 'leader') = (category = 'leader'))
);

insert into review_tags (id, target, category, polarity, name_zh, name_en, sort) values
  ('l_excellent','leader','leader','positive','优秀指挥','Excellent Raid Leader',1),
  ('l_fair','leader','leader','positive','公正公平','Fair & Impartial',2),
  ('l_mechanics','leader','leader','positive','机制大师','Mechanics Master',3),
  ('l_organized','leader','leader','positive','组织有序','Well Organized',4),
  ('l_efficient','leader','leader','positive','高效开团','Efficient Organizer',5),
  ('l_teacher','leader','leader','positive','耐心教学','Patient Teacher',6),
  ('l_newbie','leader','leader','positive','新人友好','Beginner Friendly',7),
  ('l_loot','leader','leader','positive','分配透明','Transparent Loot',8),
  ('l_calm','leader','leader','positive','临危不乱','Calm Under Pressure',9),
  ('l_vibes','leader','leader','positive','氛围担当','Great Atmosphere',10),
  ('l_punctual','leader','leader','positive','准时开团','Punctual',11),
  ('l_reliable','leader','leader','positive','稳定通关','Reliable Clear',12),
  ('l_trust','leader','leader','positive','值得信赖','Trustworthy',13),
  ('l_again','leader','leader','positive','下次还来','Would Join Again',14),
  ('l_x_unclear','leader','leader','improve','指挥不清晰','Unclear Calls',50),
  ('l_x_loot','leader','leader','improve','分配有争议','Disputed Loot',51),
  ('l_x_chaos','leader','leader','improve','组织混乱','Disorganized',52),
  ('l_x_comms','leader','leader','improve','沟通不畅','Poor Communication',53),
  ('l_x_patience','leader','leader','improve','缺乏耐心','Impatient',54),
  ('l_x_late','leader','leader','improve','开团延误','Late Start',55),
  ('l_x_rules','leader','leader','improve','规则临时变更','Rules Changed Last Minute',56),
  ('d_carry','member','dps','positive','绝对DPS','DPS Carry',1),
  ('d_machine','member','dps','positive','输出机器','Damage Machine',2),
  ('d_fire','member','dps','positive','火力全开','Full Firepower',3),
  ('d_steady','member','dps','positive','稳定输出','Consistent DPS',4),
  ('d_kick','member','dps','positive','精准打断','Interrupt Master',5),
  ('d_switch','member','dps','positive','转火达人','Target Switch Master',6),
  ('h_angel','member','healer','positive','保你不死','Guardian Angel',1),
  ('h_elite','member','healer','positive','神级治疗','Elite Healer',2),
  ('h_clutch','member','healer','positive','救场大师','Clutch Healer',3),
  ('h_machine','member','healer','positive','奶量拉满','Healing Machine',4),
  ('h_dispel','member','healer','positive','驱散及时','Dispel Master',5),
  ('h_mana','member','healer','positive','蓝量管理大师','Mana Master',6),
  ('t_wall','member','tank','positive','铜墙铁壁','Iron Wall',1),
  ('t_threat','member','tank','positive','仇恨稳如山','Threat Master',2),
  ('t_pull','member','tank','positive','拉怪艺术家','Pull Master',3),
  ('t_safe','member','tank','positive','安全感拉满','Reliable Tank',4),
  ('t_pace','member','tank','positive','节奏大师','Pace Setter',5),
  ('t_position','member','tank','positive','走位精准','Positioning Master',6),
  ('g_iq','member','general','positive','灵性拉满','High Game IQ',10),
  ('g_mechanics','member','general','positive','机制大师','Mechanics Master',11),
  ('g_aware','member','general','positive','意识在线','Situational Awareness',12),
  ('g_execution','member','general','positive','执行力拉满','Excellent Execution',13),
  ('g_team','member','general','positive','团队至上','Team Player',14),
  ('g_comms','member','general','positive','沟通积极','Great Communication',15),
  ('g_punctual','member','general','positive','准时到场','Punctual',16),
  ('g_prepared','member','general','positive','准备充分','Well Prepared',17),
  ('g_reliable','member','general','positive','稳定靠谱','Reliable',18),
  ('g_clutch','member','general','positive','救场达人','Clutch Player',19),
  ('g_vibes','member','general','positive','氛围担当','Great Vibes',20),
  ('g_newbie','member','general','positive','新人友好','Beginner Friendly',21),
  ('g_again','member','general','positive','下次还组','Would Group Again',22),
  ('g_x_mechanics','member','general','improve','机制不熟悉','Unfamiliar with Mechanics',50),
  ('d_x_output','member','dps','improve','输出有待提升','Damage Could Improve',51),
  ('h_x_output','member','healer','improve','治疗有待提升','Healing Could Improve',52),
  ('t_x_threat','member','tank','improve','仇恨控制不稳定','Unstable Threat',53),
  ('g_x_comms','member','general','improve','沟通不足','Limited Communication',54),
  ('g_x_coop','member','general','improve','配合度不足','Limited Coordination',55),
  ('g_x_prep','member','general','improve','准备不足','Underprepared',56),
  ('g_x_afk','member','general','improve','频繁AFK','Often AFK',57),
  ('g_x_left','member','general','improve','无故提前离队','Left Early Without Notice',58),
  ('g_x_rules','member','general','improve','未遵守团队规则','Did Not Follow Raid Rules',59);

-- ───────────── 评价 ─────────────
-- status: pending（双盲，尚未公开）→ published；管理员判定无效 → invalid（不参与统计，记录保留）
create table raid_reviews (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  reviewer_id     uuid not null references profiles(id),
  reviewee_id     uuid not null references profiles(id),
  reviewer_role   text not null check (reviewer_role in ('leader','assistant','member')),
  reviewee_kind   text not null check (reviewee_kind in ('leader','member')),   -- 计入团长信用还是团员信用
  reviewee_member_role text not null check (reviewee_member_role in ('leader','assistant','member')),
  reviewee_combat_role text check (reviewee_combat_role in ('tank','healer','dps')),
  rating          smallint not null check (rating between 1 and 5),
  comment         text not null default '' check (char_length(comment) <= 500),
  status          text not null default 'pending' check (status in ('pending','published','invalid')),
  flags           text[] not null default '{}',                                -- 风控标记，供管理员审核
  created_at      timestamptz not null default now(),
  published_at    timestamptz,
  invalidated_at  timestamptz,
  check (reviewer_id <> reviewee_id),
  unique (event_id, reviewer_id, reviewee_id)                                  -- 同一活动对同一对象只能评一次
);
create index raid_reviews_reviewee on raid_reviews (reviewee_id, reviewee_kind, status, published_at desc);
create index raid_reviews_event_status on raid_reviews (event_id, status);
create index raid_reviews_flagged on raid_reviews (created_at desc) where flags <> '{}';

create table review_tag_mappings (
  review_id uuid not null references raid_reviews(id) on delete cascade,
  tag_id    text not null references review_tags(id),
  primary key (review_id, tag_id)
);
create index review_tag_mappings_tag on review_tag_mappings (tag_id);

-- ───────────── 统计（每次评价公开/失效时在同一事务内重算） ─────────────
create table reputation_stats (
  user_id      uuid not null references profiles(id) on delete cascade,
  kind         text not null check (kind in ('leader','member')),
  review_count int not null default 0,
  rating_sum   int not null default 0,
  dist         int[] not null default '{0,0,0,0,0}',   -- 1~5 星各多少条
  tag_counts   jsonb not null default '{}',           -- {tag_id: n}
  role_scores  jsonb not null default '{}',           -- 仅团员：{tank:{n,sum},...}
  updated_at   timestamptz not null default now(),
  primary key (user_id, kind)
);
create index reputation_stats_rank on reputation_stats (kind, review_count);

-- ───────────── 隐私（团长信用与团员信用分别设置） ─────────────
create table reputation_privacy (
  user_id           uuid primary key references profiles(id) on delete cascade,
  leader_visibility text not null default 'all' check (leader_visibility in ('all','no_text','hidden')),
  member_visibility text not null default 'all' check (member_visibility in ('all','no_text','hidden')),
  updated_at        timestamptz not null default now()
);

-- ───────────── 举报、申诉与审核 ─────────────
create table review_reports (
  id          uuid primary key default gen_random_uuid(),
  review_id   uuid not null references raid_reviews(id) on delete cascade,
  reporter_id uuid not null references profiles(id),
  kind        text not null check (kind in ('report','appeal')),   -- appeal 仅被评价者本人
  reason      text not null check (char_length(reason) between 2 and 500),
  status      text not null default 'open' check (status in ('open','upheld','rejected')),
  resolution  text not null default '',
  resolved_by uuid references profiles(id),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index review_reports_one_open on review_reports (review_id, reporter_id) where status = 'open';
create index review_reports_status on review_reports (status, created_at);

create table review_moderation_logs (
  id         bigserial primary key,
  review_id  uuid references raid_reviews(id) on delete cascade,
  tag_id     text references review_tags(id),
  actor_id   uuid references profiles(id),
  action     text not null,
  detail     jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index review_moderation_logs_review on review_moderation_logs (review_id, created_at);

-- 通知类型扩展：开放评价
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in
  ('accepted','benched','rejected','removed','roster_published','rescheduled','cancelled','withdrawn',
   'review_open','review_published','review_moderated'));

alter table reputation_settings   enable row level security;
alter table raid_members          enable row level security;
alter table review_tags           enable row level security;
alter table raid_reviews          enable row level security;
alter table review_tag_mappings   enable row level security;
alter table reputation_stats      enable row level security;
alter table reputation_privacy    enable row level security;
alter table review_reports        enable row level security;
alter table review_moderation_logs enable row level security;
