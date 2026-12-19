-- 团长填的 Discord 频道 Webhook：发布名单时自动把名单发到频道。只有团长自己能看到这个地址
alter table events add column if not exists discord_webhook text;
alter table events add column if not exists discord_posted_at timestamptz;
alter table events add column if not exists discord_error text;
