-- 本站只组已经开放、10 人及以上的团本。
-- 《魔兽世界：无限》首批团本（12 月 9 日美服 / 12 月 10 日国服开放）：深穴 10 人、海加尔山巅 20 人、奥妮克希亚的巢穴 40 人；
-- 另保留开服即可进入的黑石塔上层（10 人）。熔火之心、黑翼之巢、祖尔格拉布、安其拉神殿、纳克萨玛斯尚未开放，5 人副本不做。
insert into instances (id, name_zh, name_en, aliases, kind, default_size, max_size, default_tank, default_healer, sort) values
  ('hyjal',  '海加尔山巅', 'Hyjal Summit', '{Hyjal,海山,海加尔,Hyjal Summit}', 'raid', 20, 20, 2, 5, 15),
  ('barrow', '深穴',       'Barrow Deeps', '{Barrow,深穴,Barrow Deeps}',       'raid', 10, 10, 2, 2, 18)
on conflict (id) do update set active = true;

update instances set sort = 10 where id = 'ony';
update instances set sort = 20 where id = 'ubrs';

update instances set active = (id in ('ony', 'hyjal', 'barrow', 'ubrs'));

-- 未开放或 5 人副本上还没开打的活动改为取消并写明原因；历史活动保留
update events e
   set status = 'cancelled', cancel_reason = '本站只组已开放的 10 人及以上团本，这个副本已下线', updated_at = now()
  from instances i
 where i.id = e.instance_id and not i.active
   and e.status in ('draft', 'published') and e.started_at is null;
