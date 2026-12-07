-- ═════════════════════════════════════════════════════════════════════
-- 私聊与群聊：账号与账号之间的会话
-- 只有会话成员能读写；私聊受对方「谁能私聊我」设置和拉黑限制；群聊由群主 / 管理员管理成员
-- ═════════════════════════════════════════════════════════════════════
alter table profiles
  add column dm_policy text not null default 'everyone' check (dm_policy in ('everyone','raidmates','nobody'));
-- everyone  任何玩家都可以私聊我、拉我进群
-- raidmates 只有一起报过 / 打过同一个团的人可以
-- nobody    不接收新的私聊和群邀请（已有会话不受影响）

create table conversations (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('direct','group')),
  title           text check (title is null or char_length(title) between 1 and 40),
  direct_key      text unique,            -- 私聊：两个 user_id 排序后拼接，保证同一对人只有一个会话
  created_by      uuid not null references profiles(id),
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check ((kind = 'direct') = (direct_key is not null))
);

create table conversation_members (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id         uuid not null references profiles(id) on delete cascade,
  role            text not null default 'member' check (role in ('owner','admin','member')),
  joined_at       timestamptz not null default now(),
  left_at         timestamptz,            -- 退群 / 被移出；之后看不到新消息
  last_read_at    timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index conversation_members_user on conversation_members (user_id) where left_at is null;

create table conversation_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id         uuid references profiles(id) on delete set null,   -- 系统消息为空
  kind            text not null default 'text' check (kind in ('text','system')),
  body            text not null check (char_length(body) between 1 and 1000),
  created_at      timestamptz not null default clock_timestamp(),
  deleted_at      timestamptz
);
create index conversation_messages_feed on conversation_messages (conversation_id, created_at desc, id desc);

create table user_blocks (
  blocker_id uuid not null references profiles(id) on delete cascade,
  blocked_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table conversations         enable row level security;
alter table conversation_members  enable row level security;
alter table conversation_messages enable row level security;
alter table user_blocks           enable row level security;
