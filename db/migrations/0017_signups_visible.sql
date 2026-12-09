-- 报名表可选对团员公开：已报名的玩家能看到所有报名的人（角色、职业、职责），看不到备注和装备
alter table events add column if not exists signups_visible boolean not null default false;
