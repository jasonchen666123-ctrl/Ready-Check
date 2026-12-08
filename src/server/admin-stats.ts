/**
 * 管理员后台：网站运行数据。只读，全部是聚合数字，不返回邮箱或私信内容。
 */
import type { Pool } from "pg";
import { blizzardConfigured } from "./blizzard";

const started = Date.now();

async function one<T = any>(pool: Pool, sql: string, args: unknown[] = []): Promise<T> {
  const { rows } = await pool.query(sql, args);
  return rows[0] as T;
}
async function all<T = any>(pool: Pool, sql: string, args: unknown[] = []): Promise<T[]> {
  const { rows } = await pool.query(sql, args);
  return rows as T[];
}

export async function adminStats(pool: Pool) {
  const t0 = Date.now();
  await pool.query("select 1");
  const dbLatencyMs = Date.now() - t0;

  const [users, chars, events, signups, mod, msgs, notif, byRegion, byInstance, trend, topLeaders, recentUsers, dbSize] = await Promise.all([
    one(pool, `select count(*)::int as total,
                      count(*) filter (where created_at > now() - interval '24 hours')::int as new_24h,
                      count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
                      count(*) filter (where region_id is null)::int as no_region,
                      count(*) filter (where is_admin)::int as admins
                 from profiles`),
    one(pool, `select count(*)::int as total,
                      count(*) filter (where bnet_synced_at is not null)::int as synced,
                      count(*) filter (where created_at > now() - interval '7 days')::int as new_7d
                 from characters where archived_at is null`),
    one(pool, `select count(*) filter (where status = 'published' and start_at > now() and started_at is null)::int as upcoming,
                      count(*) filter (where status = 'published' and started_at is not null)::int as running,
                      count(*) filter (where status = 'draft')::int as drafts,
                      count(*) filter (where status = 'completed' and ended_at > now() - interval '7 days')::int as completed_7d,
                      count(*) filter (where status = 'cancelled' and updated_at > now() - interval '7 days')::int as cancelled_7d,
                      count(*) filter (where hidden_at is not null)::int as hidden,
                      count(*) filter (where created_at > now() - interval '7 days')::int as created_7d,
                      count(*)::int as total
                 from events`),
    one(pool, `select count(*) filter (where created_at > now() - interval '24 hours')::int as new_24h,
                      count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
                      count(*) filter (where status = 'pending')::int as pending,
                      count(*) filter (where status = 'accepted')::int as accepted,
                      count(*) filter (where status = 'bench')::int as bench,
                      count(*)::int as total
                 from signups`),
    one(pool, `select (select count(*) from reports where status = 'open')::int as event_reports,
                      (select count(*) from review_reports where status = 'open')::int as review_reports,
                      (select count(*) from feedback where status = 'open')::int as feedback,
                      (select count(*) from raid_reviews where created_at > now() - interval '7 days')::int as reviews_7d`),
    one(pool, `select (select count(*) from raid_chat_messages where created_at > now() - interval '24 hours')::int as raid_chat_24h,
                      (select count(*) from conversation_messages where created_at > now() - interval '24 hours')::int as dm_24h,
                      (select count(*) from conversations)::int as conversations`),
    one(pool, `select (select count(*) from notifications where created_at > now() - interval '24 hours')::int as created_24h,
                      (select count(*) from notification_deliveries where status in ('pending','failed'))::int as deliveries_queued,
                      (select count(*) from notification_deliveries where status = 'gave_up' and next_attempt_at > now() - interval '24 hours')::int as deliveries_failed_24h,
                      (select count(*) from push_subscriptions where disabled_at is null)::int as push_devices`).catch(() => null),
    all(pool, `select coalesce(region_id, '-') as region, count(*)::int as users from profiles group by 1 order by 2 desc`),
    all(pool, `select e.instance_id as id, count(*)::int as events,
                      coalesce(sum((select count(*) from signups s where s.event_id = e.id and s.status in ('pending','accepted','bench'))), 0)::int as signups
                 from events e where e.status in ('published','completed') and e.start_at > now() - interval '30 days'
                group by 1 order by 2 desc`),
    all(pool, `with days as (select generate_series((now() at time zone 'utc')::date - 13, (now() at time zone 'utc')::date, interval '1 day')::date as d)
               select to_char(d, 'MM-DD') as day,
                      (select count(*) from profiles p where (p.created_at at time zone 'utc')::date = d)::int as users,
                      (select count(*) from events e where (e.created_at at time zone 'utc')::date = d)::int as events,
                      (select count(*) from signups s where (s.created_at at time zone 'utc')::date = d)::int as signups
                 from days order by d`),
    all(pool, `select p.id, p.display_name, count(*)::int as events
                 from events e join profiles p on p.id = e.leader_id
                where e.status in ('published','completed') and e.created_at > now() - interval '30 days'
                group by 1, 2 order by 3 desc limit 5`),
    all(pool, `select id, display_name, region_id, created_at from profiles order by created_at desc limit 8`),
    one<{ bytes: string }>(pool, "select pg_database_size(current_database())::text as bytes").catch(() => null),
  ]);

  // 演示版在浏览器里跑，没有 memoryUsage
  const mem = typeof process !== "undefined" && typeof process.memoryUsage === "function" ? process.memoryUsage() : { rss: 0 };
  return {
    generated_at: new Date().toISOString(),
    users, chars, events, signups, moderation: mod, messages: msgs, notifications: notif,
    byRegion, byInstance, trend, topLeaders, recentUsers,
    system: {
      db_latency_ms: dbLatencyMs,
      db_bytes: dbSize ? Number(dbSize.bytes) : null,
      uptime_s: Math.round((Date.now() - started) / 1000),
      memory_mb: Math.round(mem.rss / 1048576),
      node: typeof process !== "undefined" ? process.version ?? null : null,
      version: process.env.NEXT_PUBLIC_APP_VERSION ?? null,
      commit: (process.env.RAILWAY_GIT_COMMIT_SHA ?? "").slice(0, 7) || null,
      blizzard: blizzardConfigured(),
      push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
    },
  };
}
