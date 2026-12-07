-- 测试版反馈：玩家在任何页面点「反馈」提交，管理员在后台查看和处理
create table feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references profiles(id) on delete set null,
  category    text not null check (category in ('bug','suggestion','other')),
  body        text not null check (char_length(body) between 5 and 2000),
  page        text not null default '',
  user_agent  text not null default '',
  app_version text not null default '',
  status      text not null default 'open' check (status in ('open','done')),
  admin_note  text not null default '',
  created_at  timestamptz not null default now(),
  handled_at  timestamptz
);
create index feedback_open on feedback (created_at desc) where status = 'open';
alter table feedback enable row level security;
