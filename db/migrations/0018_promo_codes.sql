-- 推广码：每个推广员一个码。用户注册时带上推广码（链接 ?ref=CODE 或注册页手填），记在 profiles.referred_by_code。
-- stats_token 用于给推广员看自己数据的只读链接（不含任何用户个人信息）。
create table if not exists promo_codes (
  code        text primary key check (code ~ '^[A-Z0-9_-]{3,20}$'),
  label       text not null check (char_length(label) between 1 and 60),
  note        text check (char_length(note) <= 200),
  active      boolean not null default true,
  stats_token text not null unique,
  created_at  timestamptz not null default now()
);
alter table promo_codes enable row level security;

alter table profiles add column if not exists referred_by_code text references promo_codes(code) on update cascade;
alter table profiles add column if not exists referred_at timestamptz;
-- 最近一次打开网站/App 的时间（最多每小时写一次），用来算“在活”
alter table profiles add column if not exists last_seen_at timestamptz;
create index if not exists profiles_referred on profiles (referred_by_code) where referred_by_code is not null;
