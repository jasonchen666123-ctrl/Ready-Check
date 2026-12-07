-- Ready Check · 初始结构
-- 所有时间字段使用 timestamptz（UTC 存储），由前端按访问者时区显示；
-- 活动另存创建者的 IANA 时区（例如 America/Vancouver）。

create extension if not exists pgcrypto;

-- ───────────── 数据字典（可配置） ─────────────
create table instances (
  id           text primary key,
  name_zh      text not null,
  name_en      text not null,
  aliases      text[] not null default '{}',
  kind         text not null default 'raid' check (kind in ('raid','dungeon')),
  default_size int  not null check (default_size between 1 and 80),
  max_size     int  not null check (max_size between 1 and 80),
  default_tank int  not null default 2,
  default_healer int not null default 5,
  sort         int  not null default 0,
  active       boolean not null default true
);

create table realms (
  id      text primary key,
  name_zh text not null,
  name_en text not null,
  region  text not null default 'CN',
  kind    text not null default 'PvE',
  sort    int  not null default 0,
  active  boolean not null default true
);

create table classes (
  id       text primary key,
  name_zh  text not null,
  name_en  text not null,
  color    text not null,           -- 职业颜色，#RRGGBB
  sort     int  not null default 0
);

create table specs (
  id       text primary key,
  class_id text not null references classes(id),
  name_zh  text not null,
  name_en  text not null,
  roles    text[] not null,          -- 该专精可承担的职责：tank / healer / dps（职业-专精-职责映射）
  sort     int  not null default 0,
  check (roles <@ array['tank','healer','dps']::text[] and cardinality(roles) > 0)
);

create table raid_styles (
  id      text primary key,
  name_zh text not null,
  name_en text not null,
  sort    int not null default 0
);

create table loot_methods (
  id      text primary key,
  name_zh text not null,
  name_en text not null,
  sort    int not null default 0,
  active  boolean not null default true
);

-- ───────────── 账号与角色 ─────────────
-- profiles.id = Supabase auth.users.id。这里不保存邮箱，邮箱只存在于 Supabase Auth。
create table profiles (
  id           uuid primary key,
  display_name text not null,
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

-- 角色为玩家自填资料
create table characters (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 24),
  realm_id    text not null references realms(id),
  faction     text not null check (faction in ('alliance','horde')),
  class_id    text not null references classes(id),
  level       int  not null check (level between 1 and 60),
  spec_id     text references specs(id),          -- 主专精（可选）
  off_spec_id text references specs(id),          -- 备用专精（可选）
  roles       text[] not null default '{}',       -- 可打职责（可选，空则按专精推导）
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (roles <@ array['tank','healer','dps']::text[])
);
-- 同账号、同服务器内角色名按大小写归一去重（归档角色不占名字）
create unique index characters_user_realm_name on characters (user_id, realm_id, lower(name)) where archived_at is null;
create index characters_user on characters (user_id);

-- ───────────── 活动 ─────────────
-- 存储状态：draft → published → (cancelled | completed)
-- 「报名关闭」为派生状态：published 且已过报名截止时间。
create table events (
  id                uuid primary key default gen_random_uuid(),   -- 随机 UUID，不可枚举，兼作分享标识
  leader_id         uuid not null references profiles(id),
  title             text not null check (char_length(title) between 2 and 80),
  description       text not null default '',
  instance_id       text not null references instances(id),
  realm_id          text not null references realms(id),
  faction           text not null check (faction in ('alliance','horde')),
  visibility        text not null default 'public' check (visibility in ('public','unlisted')),
  style_id          text not null references raid_styles(id),
  loot_id           text not null references loot_methods(id),
  loot_note         text not null default '',
  timezone          text not null default 'UTC',                  -- 创建时区（IANA）
  gather_at         timestamptz not null,
  start_at          timestamptz not null,
  signup_deadline   timestamptz not null,
  max_size          int not null check (max_size between 1 and 80),
  quota_tank        int not null check (quota_tank >= 0),
  quota_healer      int not null check (quota_healer >= 0),
  quota_dps         int not null check (quota_dps >= 0),
  group_size        int not null default 5 check (group_size between 1 and 40),
  min_level         int not null default 60 check (min_level between 1 and 60),
  class_preferences text not null default '',
  gather_location   text not null default '',
  voice_requirement text not null default '',
  progress_note     text not null default '',   -- 开门说明
  gear_requirements text not null default '',   -- 装备与消耗品要求
  discord_invite    text not null default '',
  rules             text not null default '',
  status            text not null default 'draft'
                    check (status in ('draft','published','cancelled','completed')),
  cancel_reason     text not null default '',
  hidden_at         timestamptz,                 -- 管理员隐藏
  published_at      timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (quota_tank + quota_healer + quota_dps = max_size),
  check (gather_at <= start_at),
  check (signup_deadline <= start_at),
  check (discord_invite = '' or discord_invite ~ '^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]+$')
);
create index events_status_start on events (status, start_at);
create index events_leader on events (leader_id);

-- ───────────── 报名 ─────────────
-- attendance（出勤意向，玩家填写）与 status（审核结果，团长决定）是两个独立字段。
create table signups (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  user_id       uuid not null references profiles(id),
  character_id  uuid references characters(id) on delete set null,
  char_snapshot jsonb not null,       -- 报名时的角色资料快照，之后编辑角色不回写
  spec_id       text not null references specs(id),
  role          text not null check (role in ('tank','healer','dps')),
  alt_role      text check (alt_role in ('tank','healer','dps')),
  attendance    text not null check (attendance in ('confirmed','tentative','late','bench_ok')),
  late_eta      timestamptz,
  experience    text not null default '',
  progress      text not null default '',
  private_note  text not null default '',   -- 仅团长可见
  status        text not null default 'pending'
                check (status in ('pending','accepted','bench','rejected','withdrawn')),
  reject_reason text not null default '',   -- 仅团长与本人可见
  bench_order   int,
  group_no      int check (group_no is null or group_no >= 1),
  slot_order    int not null default 0,     -- 队内顺序
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (attendance <> 'late' or late_eta is not null)
);
-- 同一账号每场活动只能有一条当前报名（撤回后可重新报名）
create unique index signups_one_active_per_user
  on signups (event_id, user_id) where status <> 'withdrawn';
create index signups_event_status on signups (event_id, status);
create index signups_user on signups (user_id);

-- ───────────── 名单发布版本 ─────────────
-- snapshot 内部记录 signup_id 用于比对变动与标记「已退出」；公开接口只输出
-- 角色名、职业、专精、职责、分队和顺序。
create table roster_versions (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  version      int  not null,
  snapshot     jsonb not null,
  published_by uuid not null references profiles(id),
  published_at timestamptz not null default now(),
  unique (event_id, version)
);

-- ───────────── 站内通知 ─────────────
create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  event_id   uuid references events(id) on delete cascade,
  kind       text not null check (kind in
               ('accepted','benched','rejected','removed','roster_published','rescheduled','cancelled','withdrawn')),
  title      text not null,
  body       text not null default '',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_created on notifications (user_id, created_at desc);

-- ───────────── 审计、举报 ─────────────
create table audit_logs (
  id         bigserial primary key,
  actor_id   uuid references profiles(id),
  event_id   uuid references events(id) on delete cascade,
  signup_id  uuid references signups(id) on delete set null,
  action     text not null,
  detail     jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_event on audit_logs (event_id, created_at);

create table reports (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  reporter_id uuid not null references profiles(id),
  reason      text not null check (char_length(reason) between 2 and 500),
  status      text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolution  text not null default '',
  resolved_by uuid references profiles(id),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);

-- 在 Supabase 上启用 RLS 且不建策略：所有读写只经 Next.js 服务端（直连数据库、表所有者），
-- 用 anon / authenticated key 通过 PostgREST 无法直接读取这些表。
alter table profiles        enable row level security;
alter table characters      enable row level security;
alter table events          enable row level security;
alter table signups         enable row level security;
alter table roster_versions enable row level security;
alter table notifications   enable row level security;
alter table audit_logs      enable row level security;
alter table reports         enable row level security;
