-- ═════════════════════════════════════════════════════════════════════
-- 消息通知中心：分类、优先级、去重、软删除、投递状态；
-- 个人通知设置、开团定时提醒、就绪确认（Ready Check）、推送订阅与投递重试
-- ═════════════════════════════════════════════════════════════════════

-- ───────────── notifications 扩展 ─────────────
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  -- 团员
  'signup_submitted','accepted','rejected','benched','roster_selected','roster_bench','roster_not_selected',
  'promoted','roster_changed','removed','rescheduled','info_changed','starting_soon','ready_check',
  'cancelled','raid_ended','review_open',
  -- 团长 / 指挥 / 副团长
  'new_applicant','signup_withdrawn','member_left','bench_left','raid_full','raid_vacancy',
  'leader_starting_soon','ready_check_complete','ready_check_incomplete','ready_check_declined',
  -- 信用评价、系统
  'reviews_published','review_moderated','system',
  -- 旧类型（历史数据仍可展示）
  'roster_published','withdrawn','review_published'));

-- 团队被删除时保留通知记录（显示「团队已删除」），而不是连带删除
alter table notifications drop constraint notifications_event_id_fkey;
alter table notifications add constraint notifications_event_id_fkey
  foreign key (event_id) references events(id) on delete set null;

alter table notifications
  add column category text not null default 'raid'
    check (category in ('raid','application','ready_check','reputation','system')),
  add column priority text not null default 'normal' check (priority in ('normal','important','urgent')),
  add column params jsonb not null default '{}',
  add column character_id uuid references characters(id) on delete set null,
  add column action_url text not null default '',
  add column dedupe_key text,
  add column deleted_at timestamptz,
  add column delivery_status text not null default 'in_app'
    check (delivery_status in ('in_app','queued','sent','partial','failed'));
-- 同一事务里先后写入的通知也保持先后顺序
alter table notifications alter column created_at set default clock_timestamp();

create unique index notifications_dedupe on notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_user_feed on notifications (user_id, created_at desc, id desc) where deleted_at is null;
create index notifications_user_unread on notifications (user_id, category) where read_at is null and deleted_at is null;

-- 历史数据归类
update notifications set category = case
  when kind in ('accepted','rejected','benched') then 'application'
  when kind in ('review_open','review_published','review_moderated') then 'reputation'
  else 'raid' end;

-- ───────────── 个人通知设置 ─────────────
-- 开关只控制「推送 / 弹窗 / 提示音」，站内消息中心始终保留业务通知
create table notification_settings (
  user_id          uuid primary key references profiles(id) on delete cascade,
  application      boolean not null default true,   -- 报名审核
  roster           boolean not null default true,   -- 团队名单
  raid_change      boolean not null default true,   -- 团队变更（改期、信息变更、取消、结束）
  new_applicant    boolean not null default true,   -- 新玩家报名（团长）
  start_reminder   boolean not null default true,   -- 开团时间提醒
  ready_check      boolean not null default true,
  reputation       boolean not null default true,
  system           boolean not null default true,
  push_enabled     boolean not null default false,  -- 手机 / 浏览器系统推送（需设备授权）
  sound            boolean not null default true,
  quiet_enabled    boolean not null default false,
  quiet_start      time not null default '23:00',
  quiet_end        time not null default '08:00',
  timezone         text not null default 'UTC',
  locale           text not null default 'zh-CN' check (locale in ('zh-CN','en')),
  reminder_offsets int[] not null default '{30,5}'
    check (reminder_offsets <@ '{1440,60,30,15,5}'::int[]),
  updated_at       timestamptz not null default now()
);

-- ───────────── 开团定时提醒 ─────────────
create table notification_reminders (
  id          bigserial primary key,
  user_id     uuid not null references profiles(id) on delete cascade,
  event_id    uuid not null references events(id) on delete cascade,
  audience    text not null check (audience in ('member','manager')),
  offset_min  int not null,
  fire_at     timestamptz not null,
  status      text not null default 'pending' check (status in ('pending','sent','cancelled')),
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, event_id, audience, offset_min, fire_at)
);
create index notification_reminders_due on notification_reminders (fire_at) where status = 'pending';
create index notification_reminders_event on notification_reminders (event_id) where status = 'pending';

-- ───────────── 就绪确认 ─────────────
create table ready_checks (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  started_by  uuid not null references profiles(id),
  started_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  status      text not null default 'open' check (status in ('open','completed','expired','cancelled')),
  closed_at   timestamptz
);
create unique index ready_checks_one_open on ready_checks (event_id) where status = 'open';
create index ready_checks_event on ready_checks (event_id, started_at desc);
create index ready_checks_open_expiry on ready_checks (expires_at) where status = 'open';

create table ready_check_responses (
  check_id     uuid not null references ready_checks(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  char_name    text not null default '',
  class_id     text,
  response     text not null default 'pending' check (response in ('pending','ready','not_ready')),
  responded_at timestamptz,
  primary key (check_id, user_id)
);

-- ───────────── 推送订阅与投递 ─────────────
create table push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete cascade,
  platform      text not null check (platform in ('web','ios','android')),
  endpoint      text not null unique,        -- Web Push endpoint，或原生设备 token
  p256dh        text,
  auth          text,
  user_agent    text not null default '',
  created_at    timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count int not null default 0,
  disabled_at   timestamptz
);
create index push_subscriptions_user on push_subscriptions (user_id) where disabled_at is null;

create table notification_deliveries (
  id               bigserial primary key,
  notification_id  uuid not null references notifications(id) on delete cascade,
  subscription_id  uuid not null references push_subscriptions(id) on delete cascade,
  status           text not null default 'pending' check (status in ('pending','sent','failed','gave_up')),
  attempts         int not null default 0,
  next_attempt_at  timestamptz not null default now(),
  last_error       text not null default '',
  sent_at          timestamptz,
  unique (notification_id, subscription_id)
);
create index notification_deliveries_due on notification_deliveries (next_attempt_at) where status in ('pending','failed');

alter table notification_settings   enable row level security;
alter table notification_reminders  enable row level security;
alter table ready_checks            enable row level security;
alter table ready_check_responses   enable row level security;
alter table push_subscriptions      enable row level security;
alter table notification_deliveries enable row level security;
