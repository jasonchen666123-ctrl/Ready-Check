-- ═════════════════════════════════════════════════════════════════════
-- 团聊天：每个团一个公开聊天区。团长（创建者 / 实际指挥 / 副团长）发置顶公告、
-- 决定谁能发言、禁言个人、删除消息；所有能看到这个团的人都能看聊天记录。
-- ═════════════════════════════════════════════════════════════════════
alter table events
  add column chat_policy text not null default 'signed_up'
    check (chat_policy in ('everyone','signed_up','roster','leaders','off'));
-- everyone   所有登录玩家（同大区）都能发言
-- signed_up  报名了（待审核 / 正式 / 替补）的玩家能发言（默认）
-- roster     只有正式名单成员能发言
-- leaders    只有团长能发言（只发公告）
-- off        关闭聊天区（历史记录仍可查看）

create table raid_chat_messages (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  author_name  text not null,          -- 发言时的角色名或昵称快照
  author_class text,
  author_role  text not null default 'member' check (author_role in ('leader','commander','assistant','member','visitor')),
  kind         text not null default 'message' check (kind in ('message','announcement')),
  body         text not null check (char_length(body) between 1 and 500),
  pinned       boolean not null default false,
  deleted_at   timestamptz,
  deleted_by   uuid references profiles(id),
  created_at   timestamptz not null default clock_timestamp()
);
create index raid_chat_messages_feed on raid_chat_messages (event_id, created_at desc, id desc);
create index raid_chat_messages_pinned on raid_chat_messages (event_id) where pinned and deleted_at is null;

create table raid_chat_mutes (
  event_id   uuid not null references events(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  muted_by   uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- 团公告通知
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'signup_submitted','accepted','rejected','benched','roster_selected','roster_bench','roster_not_selected',
  'promoted','roster_changed','removed','rescheduled','info_changed','starting_soon','ready_check',
  'cancelled','raid_ended','review_open',
  'new_applicant','signup_withdrawn','member_left','bench_left','raid_full','raid_vacancy',
  'leader_starting_soon','ready_check_complete','ready_check_incomplete','ready_check_declined',
  'reviews_published','review_moderated','system','raid_announcement',
  'roster_published','withdrawn','review_published'));

alter table raid_chat_messages enable row level security;
alter table raid_chat_mutes    enable row level security;
