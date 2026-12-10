-- 日历订阅：每个用户一个随机令牌，订阅地址 /api/calendar/<令牌>.ics（不用登录，日历 App 会定时拉取）
alter table profiles add column if not exists calendar_token text unique;
