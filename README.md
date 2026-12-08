# Ready Check · 魔兽无限组团助手

**Find raids. Sign up. Build your roster.**

《魔兽世界：无限》（WoW Forever）的组团 Web App。手机优先，电脑上也能用；同一账号可以同时在手机和电脑上登录，所有数据都存在服务端，两边看到的报名、名单和消息一致。

- **玩家**：注册 → 添加角色 → 找团（今晚 / 同服同阵营 / 缺我的职责）→ 选角色、专精、职责和出勤意向报名 → 在「我的活动」查看审核结果
- **团长**：建团（草稿 / 预览 / 发布）→ 审核（录取 / 替补 / 拒绝）→ 编排（分队、队内顺序、替补排序、补位）→ 发布名单（有版本号）→ 复制到 Discord

技术栈：Next.js 15（App Router）、TypeScript、PostgreSQL、Supabase Auth。

---

## 本地运行（5 分钟，不需要 Supabase）

需要：Node 20+、PostgreSQL 14+。

```bash
npm install
cp .env.example .env.local          # 默认 AUTH_MODE=demo，改一下 DATABASE_URL 即可
createdb readycheck                 # 或在 psql 里 create database readycheck;
npm run db:migrate                  # 建表 + 写入数据字典
npm run db:seed                     # 演示账号、角色和几个活动
npm run dev                         # http://localhost:3000
```

演示模式下，登录页可以直接选身份：

| 身份 | 用途 |
|---|---|
| 团长·凯丽丝（国服） | 出团角色：凯丽丝（PvP服 联盟）、夜刃（普通服 部落）；4 个已发布活动和 1 个草稿 |
| 玩家·米瑞尔（国服） | 牧师、潜行者（PvP服 联盟），萨满（普通服 部落）。报 PvP 服的团时，报名表里不会出现那个萨满 |
| 玩家·托尔根（国服） | 战士坦克，已被录取进海加尔山巅 |
| 团长·Garrok（美服） | 出团角色 Garrok（PvP服）、Thalia（普通服），各开了一个美服团 |
| 玩家·Ashe（美服） | **验收用**：区服 A（PvP服）有盗贼 Ashe，区服 B（普通服）有法师 Ashfire |
| 新玩家（未选大区） | 登录后先看到大区选择页，选完才进大厅 |
| 管理员 | 处理举报、隐藏活动 |

想同时体验两个身份：用一个普通窗口和一个无痕窗口，或者手机和电脑各登一个。

### 跑完整流程

1. 用**团长**登录 → 「建团」→ 选副本（总容量和职责配额会自动填入默认值）→ 发布活动
2. 换**玩家**登录 → 「找团」→ 报名 → 选角色、专精、职责和出勤意向 → 提交，状态显示「待审核」
3. 回到**团长** → 「我的活动 → 我组织的」→ 打开工作台 →「审核」里录取 →「编排」里分队 →「发布名单」
4. 点「复制名单」，粘贴到 Discord。时间使用 `<t:…:F>` 时间戳，每个群成员看到的都是自己的本地时间

---

## 用 Supabase（正式环境）

1. 新建 Supabase 项目。在 **Authentication → URL Configuration** 中：
   - Site URL：`https://你的域名`
   - Redirect URLs：加上 `https://你的域名/auth/callback`（本地调试时再加 `http://localhost:3000/auth/callback`）
2. 在 **Authentication → Providers → Email** 中保持 “Confirm email” 开启（未验证邮箱的账号不能建团）
3. 配置环境变量：

   ```bash
   AUTH_MODE=supabase
   DATABASE_URL=postgres://…（Settings → Database 的连接串）
   DATABASE_SSL=true
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=…
   SUPABASE_SERVICE_ROLE_KEY=…   # 只给 seed 脚本用，不要放到前端
   ```

4. `npm run db:migrate`
5. 创建测试账号（可选）：`npm run db:seed -- --supabase`。它会通过 Admin API 创建 4 个**已验证邮箱**的账号：
   `leader@demo.readycheck.app`、`player@demo.readycheck.app`、`player2@demo.readycheck.app`、`admin@demo.readycheck.app`，
   密码都是 `ReadyCheck-2026!`。注意：这个命令会清空活动、报名和角色数据，**只对演示库运行**。
6. 设置管理员：`update profiles set is_admin = true where id = '<用户 id>';`

注册、登录、验证邮箱、重置密码都走 Supabase Auth：`/signup`、`/login`、`/forgot-password`、`/update-password`，邮件链接统一回到 `/auth/callback`。退出登录只退出当前设备（`scope: local`），其他设备不受影响。

---

## 界面素材

界面与演示版是同一套视觉。团本插画、团本图标、职业 / 专精图标都在 `public/` 下：

- `public/art/<团本>-list.webp`、`-detail.webp`、`-mobile.webp`：找团卡片、详情页桌面、详情页手机三种裁切；`icon-<团本>.webp|svg` 为团本图标
- 新增团本素材时，把文件放进 `public/art/`，再在 `src/lib/art-data.ts` 的 `ART`、`ICON_ART` 里加一行。没有素材的团本自动用矢量场景
- `public/wi/`：职业、专精、职责图标

## Claude 上的演示版（与本仓库同步）

`npm run build:claude` 把这份代码打包成能在 Claude 页面里运行的演示版，输出到 `dist-claude/`，把整个目录发布到 Claude 即可。

- 页面、组件、样式、接口路由、数据库迁移和示例数据**全部来自本仓库同一份代码**（`src/`、`scripts/`、`db/migrations/`），改了代码重新打包就同步了
- 数据库是浏览器里的 PostgreSQL（PGlite），首次打开运行同样的迁移和 `scripts/seed.ts`；每位访客的数据保存在自己的浏览器里，互不影响
- 演示版只用演示身份登录（不连 Supabase），不发系统推送；分享链接里的域名是示例域名
- 地址后加 `#reset` 打开可以清空本机演示数据重新开始
- 接线部分在 `claude-demo/`：用浏览器替身代替 Next.js 服务端、`pg`、Node 内置模块，代码不改业务逻辑

## 用 Supabase 做数据库、邮箱和短信验证码

步骤见 [SUPABASE.md](SUPABASE.md)：建表、SMTP 发信、中文邮件模板（6 位验证码）、短信验证码（`supabase/functions/send-sms`：+86 走阿里云，其他走 Twilio）、`supabase config push` 推送账号设置。

## 测试版部署

想让一群人一起真实试用：看 [DEPLOY-BETA.md](DEPLOY-BETA.md)（一台服务器 + Docker Compose，一条命令启动），发给测试玩家的说明在 [TESTING.md](TESTING.md)。

测试版相关的配置：

- `BETA_ACCESS_CODE`：设置后，进站要先输入访问码（`/api/health` 除外）
- `NEXT_PUBLIC_BETA_LABEL`：页面上的测试版标识；设置后每页右下角会出现「反馈」按钮，管理员在 `/admin/feedback` 查看
- `/api/health`：返回版本号和数据库迁移状态，可接监控

## 命令

| 命令 | 作用 |
|---|---|
| `npm run dev` / `build` / `start` | 开发 / 构建 / 运行 |
| `npm run db:migrate` | 执行 `db/migrations/*.sql` 中还没执行过的迁移 |
| `npm run db:seed` | 写入演示数据（会清空活动、报名、角色等业务数据） |
| `npm run db:reset` | 清空 public schema 后重新迁移并写入演示数据（仅本地） |
| `npm test` | 35 个服务端回归测试（使用 `TEST_DATABASE_URL`，会被清空重建） |
| `npm run e2e` | 端到端冒烟测试：用两个演示身份通过 HTTP 跑完整流程（见下） |
| `npm run typecheck` | TypeScript 类型检查 |

`npm run e2e` 需要服务以演示登录模式运行：

```bash
npm run build
DEMO_AUTH_ALLOW_PRODUCTION=true DEMO_COOKIE_INSECURE=true npm start   # 仅本地验收
BASE_URL=http://localhost:3000 npm run e2e
```

> TypeScript 固定为 5.x：TypeScript 7 与 Next.js 15 读取 tsconfig 的方式不兼容，会导致构建失败。

---

## 已验证的内容

自动化测试（`npm test`，65 项全部通过）与端到端冒烟（`npm run e2e`，57 项全部通过），另外在无头 Chromium 中用手机（390px）和桌面（1360px）两种尺寸、温哥华和多伦多两个时区实际点过界面。

| 验收项 | 验证方式 |
|---|---|
| 重复报名只留一条有效记录（含 5 个并发请求） | `signup.test.ts`，e2e 返回 409 |
| 撤回后可以重新报名 | `signup.test.ts` |
| 区服、阵营、等级不符时给出具体原因（报名表只列匹配角色，后端同样校验） | `signup.test.ts`、e2e、报名面板截图 |
| 职业 → 专精 → 职责映射（如潜行者不能报坦克） | `signup.test.ts` |
| **最后一个同职责席位被两人同时争抢：只有一人录取成功**（连续 15 轮）；6 人并发抢 3 个 DPS 席位，正好录取 3 人 | `capacity.test.ts` |
| 重复点击「录取」是幂等的（只生效一次、只发一条通知） | `capacity.test.ts` |
| 越权：非团长调用审核、报名列表、名单草稿、发布、分队、补位、取消、编辑、日志都返回 403；游客调用返回 401；不能撤回别人的报名、不能用别人的角色报名 | `roster-authz.test.ts`、e2e |
| 游客从公开接口和页面拿不到邮箱、私密备注、拒绝理由、账号 ID、未发布名单 | `roster-authz.test.ts`、e2e |
| 报名截止后直接调用报名接口被拒绝；截止后团长仍可审核、补位 | `signup.test.ts`、e2e |
| 修改草稿不影响已发布名单；重新发布版本号递增，只通知名单有变动的人 | `roster-authz.test.ts`、e2e |
| 已发布成员撤回 → 公开名单标记「已退出」，团长收到通知，可从替补补位后重新发布 | `roster-authz.test.ts`、`capacity.test.ts` |
| 改期、取消会通知有效申请人，并写入审计日志 | `roster-authz.test.ts` |
| 职责配额之和必须等于总容量；集合时间和截止时间不得晚于开打时间；人数不超过副本上限 | `roster-authz.test.ts` |
| 中英文副本名和别名搜索（海加尔 / Hyjal / 海山）、缺职责筛选、已开打活动不出现在结果里、凭链接访问的活动不进列表 | `roster-authz.test.ts` |
| 「今晚」= 本地 18:00 到次日 06:00，凌晨算上一晚；温哥华与多伦多显示同一时刻；夏令时换算 | `time.test.ts`、界面截图 |
| 管理员隐藏被举报的活动 | `roster-authz.test.ts` |
| 美服/欧服/国服各 4 个规则集、韩服/台服各 2 个；未开放的组合被数据库拒绝 | `roster-authz.test.ts` |
| **首次登录必须选大区**；大区存在账号资料里，换设备、重新登录自动加载；未开放的大区和区服不能选 | `region-flow.test.ts`、e2e、截图 |
| **找团按大区隔离**：美服玩家只看到美服团和美服区服；URL 里带其他大区的区服或 `region` 参数、清空筛选都不会越界；没选大区时接口返回 428 | `region-flow.test.ts`、`roster-authz.test.ts`、e2e |
| **区服 A 的盗贼、区服 B 的法师独立保存**；改一个不影响另一个；同账号同区服角色名不区分大小写唯一 | `region-flow.test.ts`、e2e |
| **在区服 B 报名时不出现区服 A 的角色**；直接调用接口用 A 角色报 B 的团被拒绝 | `region-flow.test.ts`、e2e、报名面板截图 |
| 没有匹配角色时显示「添加该区服角色」，区服锁定、只列该阵营种族，加完回到报名表并自动选中 | `region-flow.test.ts`、界面实测 |
| 种族决定阵营（前端传的 faction 被忽略）；职业只列该种族当前版本可选的；天裔按势力拆成两个种族 | `region-flow.test.ts` |
| 建团时大区、区服、阵营从出团角色带入；不能用别人的角色或其他大区的角色 | `region-flow.test.ts`、e2e |

### 关于温哥华时区

这台机器的时区库（tzdata 2026e）已经把 `America/Vancouver` 定为全年 UTC−7（BC 省取消了夏令时切换）。代码不写死任何时区偏移，全部用浏览器和 Node 自带的 `Intl` 换算；如果某台旧设备的时区库仍按 UTC−8 计算，那台设备显示的就是 UTC−8。

---

## 关键设计

**状态是两个独立字段。** 报名里，`attendance`（确定参加 / 可能参加 / 会迟到 / 愿意替补）由玩家填写，`status`（待审核 / 正式录取 / 替补 / 未录取 / 已撤回）由团长决定。「愿意替补」的人可以录成正式，「确定参加」的人也可以放进替补。

**活动状态。** 数据库只存 `draft → published → cancelled / completed`。「报名关闭」「进行中」「已结束」根据截止时间和开打时间推算（`eventPhase()`），以服务端时间为准。

**名额并发。** 录取、补位、改派职责、分队都在事务里先对活动行加 `SELECT … FOR UPDATE` 锁，再统计名额并写入，所以同一活动的名额变更是逐个执行的。玩家报名对活动行加 `FOR SHARE` 锁，保证和改期、取消不冲突。「每个账号每场只有一条有效报名」由部分唯一索引 `signups (event_id, user_id) where status <> 'withdrawn'` 保证。

**名单版本。** 团长的所有编排都直接改报名记录（这就是草稿）。发布时把当前名单写成一个不可修改的快照（`roster_versions`）。公开接口只读最新快照，并且只输出角色名、职业、专精、职责、分队和替补顺位；快照里用来比对变化的 `signup_id` 不会对外输出。

**隐私。** `profiles` 表不保存邮箱，邮箱只在 Supabase Auth 里，因此任何接口都不可能把邮箱带出去。公开查询使用字段白名单（`PUBLIC_EVENT_COLUMNS`）。所有业务表都开启了 RLS 但没有建任何策略：在 Supabase 上用 anon key 通过 PostgREST 读不到这些表，读写只能经过 Next.js 服务端。

**其他服务端防护。** 每个账号的写操作有限流；文本一律按纯文本渲染；Discord 邀请链接只接受 `https://discord.gg/…` 和 `https://discord.com/invite/…`；`/auth/callback` 的 `next` 参数只接受站内路径，防止开放重定向；演示登录在生产环境默认禁用。

### 目录

```
db/migrations/        0001 表结构、约束、索引、RLS；0002 数据字典
scripts/              migrate / seed / e2e-smoke
src/server/           领域逻辑（events、signups、roster、characters、notifications、auth、guards）
src/app/api/          HTTP 接口（30 个路由）
src/app/              页面：/raids、/raids/[id]、/raids/[id]/roster、/my/events、/my/characters、
                      /messages、/me、/leader/raids/new、/leader/raids/[id]、/admin、认证相关页面
src/lib/              前后端共用：常量、Discord 文本格式、时区工具
tests/                vitest 回归测试
```

---

## 数据字典：需要运营配置的部分

数据字典存在数据库表里，改完界面会自动读取（服务端缓存 60 秒）：

- `instances`：副本，包括中英文名、别名（用于搜索）、类型（团本或五人本）、默认人数、人数上限、默认坦克和治疗数
- 界面统一叫法：大服叫**大区**（美服、欧服、国服、韩服、台服），小服叫**区服**。《魔兽世界：无限》没有具名服务器，玩家在大区里按规则集分流，所以一个区服 = 大区 × 规则集（「美服 · PvP服」，id `us-pvp`）。
- 区服按「大区 × 规则集」组织（迁移 `0003_regions_rulesets.sql`，`0004_region_race.sql` 加了开关和种族）：

  | 大区 | 开放的规则集 | 数量 |
  |---|---|---|
  | 美服（美洲及大洋洲，US） | Normal、PvP、Roleplay、Roleplay-PvP | 4 |
  | 欧服（EU） | Normal、PvP、Roleplay、Roleplay-PvP | 4 |
  | 国服（CN） | 普通、PvP、角色扮演、角色扮演 PvP | 4 |
  | 韩服（KR） | Normal、PvP | 2 |
  | 台服（TW） | Normal、PvP | 2 |

  - `regions`：地区；`rulesets`：规则集（带 `pvp`、`roleplay` 标记）；`region_rulesets`：每个地区开放哪些规则集
  - `realms`：具体服务器，必须属于某个已开放的「地区 × 规则集」组合（复合外键 `realms_region_ruleset_open`），所以数据库里不可能出现「韩服角色扮演服」这样的组合
  - 目前每个组合一台占位服务器，名称形如「国服 · PvP」（id 如 `cn-pvp`、`kr-normal`）。正式服务器名公布后，直接改名，或在同一组合下增加多台：
    `insert into realms (id, name_zh, name_en, region_id, ruleset_id) values ('cn-pvp-2', '某某服', 'Some Realm', 'cn', 'pvp');`
  - 某地区以后开放新的规则集时，先在 `region_rulesets` 加一行，再加服务器
  - 开关：`regions.active`、`realms.active`。关掉后不再出现在选择列表，已选了这个大区的账号会被要求重选
  - 大区隔离由后端强制：找团接口的大区来自账号资料（游客来自 `rc_region` cookie），不读 URL 参数
- `races` / `race_classes`：种族（决定阵营）和当前版本可用的「种族 – 职业」组合。按《无限》新增的组合配置（如人类猎人、侏儒牧师、矮人萨满、巨魔术士、兽人法师、亡灵圣骑士）；天裔拆成「天裔（至高秩序）」联盟、「天裔（御风者）」部落两行，分别多出法师、萨满。版本更新时只改这两张表
- `classes` / `specs`：9 个职业、27 个专精和各专精可承担的职责（职业颜色也在这里）
- `raid_styles`：团风格（野团、固定团、练习开荒、熟练速刷、新人友好）
- `loot_methods`：分配方式（主需优先、副需、软保留、团长分配、自由 Roll、DKP），可用 `active` 开关停用

**只做已开放的 10 人及以上团本**：深穴（10 人）、海加尔山巅（20 人）、奥妮克希亚的巢穴（40 人）、黑石塔上层（10 人）。熔火之心、黑翼之巢、祖尔格拉布、安其拉神殿、纳克萨玛斯尚未开放，5 人副本不做（迁移 `0010_open_raids_only.sql`）。后端会拒绝在未开放团本或 5 人副本上建团。新团本开放时，在 `instances` 表把它设为 `active`，并按「界面素材」一节补上插画。

---

## 玩家信用与双向评价

### 流程

建团（可开/关评价）→ 招募 → 审核 → 「开团与评价」页指定实际指挥、副团长 → **开始活动**（已录取成员快照为参团成员）→ 开始后 30 分钟内可标记未到场 → **结束活动**（开放评价窗口，默认 7 天，发站内通知）→ 玩家在 `/raids/[id]/review` 批量评价 → 双盲公开 → 更新信用统计。

- **身份**：`events.leader_id` 是创建者（管理权限）；`commander_id` 是实际指挥（收「团长评价」）；`assistant_id` 是副团长。指挥默认为创建者本人，只能改成创建者或已录取成员（对方报过名，等于同意参加），开始后锁定。创建者和指挥身份在列表、详情、个人主页始终公开。
- **评价关系**：团员 → 指挥（计入团长信用）、指挥 → 团员、团员 → 团员（计入团员信用）。双方都必须在本场参团成员里且未被标为未到场。
- **参团来源**：本平台读不到游戏数据，所有参团记录都是 `source = 'platform'`（平台确认），界面上也这样写，没有冒充游戏内验证。
- **防躲差评**：开始后被移出或退出的人保留评价资格（`left_reason` 记为 removed / left）；未到场只能在宽限期内标；开始后不能关评价、不能取消活动；指挥不能被移出；团长没有删除评价的接口。
- **双盲**：评价先存为 pending；对方也评了自己时两条同时公开，否则窗口结束时公开（读取时自动执行，另有 `POST /api/cron/reviews` 供定时任务调用，需 `CRON_SECRET`）。公开接口不返回评价者身份，后台审核可见。
- **统计**：只统计 published。团长、团员分开；原始平均分用于展示，贝叶斯加权分 `(v×R + m×C)/(v+m)` 用于「按团长信用」排序和申请者排序，C 为平台同类平均分，m 等参数在后台可调。新玩家显示「暂无评价」，不是 0 星。
- **隐私**：团长信用、团员信用分别可设「公开全部 / 仅公开星级和标签 / 隐藏」。隐藏后对外只返回 `visibility: hidden`（显示「评分未公开」），分数不出服务端，也不参与别人的分数筛选；历史评价保留，别人仍可评价。
- **风控**：拒绝联系方式和人身攻击的文字；标记（不拦截）过短活动、同一对玩家反复互评五星、短时间反复同组、集中差评，进入管理员队列；举报（任何登录玩家）和申诉（仅被评价者）；管理员可判定无效 / 恢复 / 核实保留，全部写入 `review_moderation_logs`。
- **并发**：同一对玩家的提交加事务级咨询锁，唯一约束 `(event_id, reviewer_id, reviewee_id)` 兜底；批量提交逐条用保存点，一条失败不影响其他条。

### 数据表（迁移 `0005_reputation.sql`）

`reputation_settings`、`raid_members`、`review_tags`（63 个初始标签，后台可增改停用）、`raid_reviews`、`review_tag_mappings`、`reputation_stats`、`reputation_privacy`、`review_reports`、`review_moderation_logs`；`events` 增加 `commander_id / assistant_id / review_enabled / started_at / ended_at / review_deadline`。

### 接口

| 接口 | 说明 |
|---|---|
| `POST /api/events/[id]/lifecycle` | `start` / `end` / `no_show` / `present` / `leadership`（创建者） |
| `GET /api/events/[id]/members` | 参团成员（创建者和成员可见） |
| `GET/POST /api/events/[id]/reviews` | 评价页数据；批量提交 |
| `GET /api/players/[id]`、`GET /api/players/[id]/reviews?kind=&cursor=` | 信用主页；评价分页 |
| `GET/PUT /api/me/reputation-privacy`、`GET /api/me/review-tasks` | 隐私设置；待评价任务 |
| `POST /api/reviews/[id]/report` | 举报 / 申诉 |
| `GET /api/review-tags` | 标签字典 |
| `GET /api/admin/reviews`、`POST /api/admin/reviews/[id]` | 审核队列；处理 |
| `GET/POST /api/admin/review-tags`、`PATCH /api/admin/review-tags/[id]` | 标签管理 |
| `GET/PUT /api/admin/reputation-settings` | 参数 |
| `GET /api/events?min_leader_score=&min_leader_raids=&leader_tags=&review=on|off&leader_public=1|0&sort=leader` | 找团按团长信用筛选 |

演示数据（`npm run db:seed`）里有三场已结束的国服团和一场美服团：凯丽丝有 9 条团长评价，米瑞尔在「昨晚 深穴 练习」还有待评价任务，Ashe 隐藏了团员评分。


## 消息通知中心

所有通知都由后端业务事件在同一个数据库事务里写入（报名、审核、发布名单、改期、取消、开始/结束、评价公开、就绪确认、团公告），前端不会模拟任何通知。

- **入口**：导航里的铃铛显示未读数（超过 99 显示 99+）。电脑上点开是下拉预览，手机上进入独立的 `/notifications` 页面。
- **实时**：写入通知时 `pg_notify`，事务提交后经 `/api/notifications/stream`（SSE）推到所有在线设备；已读、删除也会同步到同一账号的其他设备。SSE 断开会自动重连，连续失败改为 30 秒轮询。
- **分类**：全部、团队通知、报名审核、就绪确认、信用评价、系统通知；可只看未读、全部已读、单条已读、删除（只删自己的通知记录，团队数据不受影响）；游标分页。
- **跳转**：每条通知带目标页面（名单、审核页、就绪确认、团详情、评价页、信用主页）。团队已删除、被隐藏时不给跳转并说明原因；已取消、评价已截止、已不是管理者时改去团详情并提示。
- **提醒方式**：普通通知只更新未读数；重要通知（名单发布、入选、替补转正、改期、取消、团公告）顶部横幅；紧急通知（就绪确认、即将开团、开打前 2 小时内的名单变动）弹窗。就绪确认弹窗可直接选「已就绪 / 未就绪」，倒计时按服务器时间。
- **名单通知**：发布时按每个人的实际状态发「正式入选 / 替补 / 本次未入选 / 替补转正 / 名单调整」；与上一版完全相同的名单不会再发；「未入选」每人只发一次。
- **团长、指挥、副团长**：新申请、取消报名、正式/替补退出、满员、空缺、开团前 30 分钟（附空缺人数）、就绪确认完成/有人未就绪/有人没回应。操作者本人不会收到自己触发的通知。
- **开团提醒**：玩家可选提前 24 小时、1 小时、30 分钟、15 分钟、5 分钟（默认 30 和 5）。改期自动重排，退出、被移出、取消、开始后自动作废。时间都存 UTC，显示按设备时区。
- **个人设置**（「我的」页）：8 类通知开关、推送、提示音、免打扰时段、通知语言（简体中文 / English）。关掉某类只停止推送、弹窗和提示音，站内消息中心照样保留。
- **去重**：`(user_id, dedupe_key)` 唯一索引，重复触发同一事件只写一条。

### 系统推送

| 平台 | 状态 |
|---|---|
| Web Push / PWA（Android 浏览器、桌面浏览器、iOS 16.4+ 添加到主屏幕后） | 已实现：配置 VAPID 后可用 |
| iOS 原生（APNs） | 预留 `PushProvider` 接口，未接入；这类订阅的投递会记为失败并写明原因 |
| Android 原生（FCM） | 同上 |

只有玩家在设置页点「开启推送」、浏览器弹出授权并同意后才会保存订阅；未授权的设备不会收到推送。失败按 1、2、4、8 分钟退避重试，最多 5 次；订阅失效（404/410）自动停用。通知上的 `delivery_status` 只在真的送达后才是 `sent`。点击系统通知直接打开对应页面（`public/sw.js`）。

### 定时任务

`/api/cron/notifications`（每分钟）：开团提醒、就绪确认超时结算、推送投递重试、评价到期公开。常驻进程部署时也会在进程内每 30 秒自动跑一次（`NOTIFY_SCHEDULER=off` 可关闭）；多实例用 advisory lock 保证同一时刻只跑一份。

## 就绪确认（Ready Check）

团长、实际指挥、副团长在开打前 2 小时内或活动进行中可发起（30/60/90/120 秒），同一场同一时间只有一个进行中的确认。参与者为正式名单（开始后为在场成员）。所有人回应后立即结束，超时由定时任务或下次读取时结算。页面：`/raids/[id]/ready-check`。

## 团聊天

每个团的详情页底部有公开聊天区，能看到这个团的人都能看聊天记录。

- 团长（以及实际指挥、副团长）可以发**公告**：自动置顶，并通知所有报名的人。
- **发言权限**由团长设置：所有玩家（同大区）/ 报名的人（默认）/ 只有正式名单 / 只有团长 / 关闭聊天。
- 团长可以置顶、删除任何消息，禁言某个玩家（不能禁言团长、指挥、副团长）；玩家可以删除自己的消息。
- 每人每团 2 秒最多 1 条，单条最多 500 字。消息实时推送（SSE）。返回数据只有昵称/角色名和用户 id，没有邮箱或私密备注。


## 私聊与群聊

账号与账号之间可以私聊，也可以拉群（最多 50 人）。入口：导航「聊天」、玩家信用主页上的「发私信」。

- **权限**：只有会话里的有效成员能读写；退群或被移出后看不到之后的消息；新入群的人只看得到入群之后的消息。
- **谁能私聊我**（「我的」页）：所有玩家 / 一起打过团的人 / 不接收。发起私聊和拉人进群都会检查。
- **拉黑**：双向生效，被拉黑后不能发起会话、不能再发消息、不能被拉进群，搜索里也互相看不到。
- **群管理**：群主可以改群名、拉人、设管理员、移出成员；管理员可以改群名、拉人、移出普通成员、删除群消息；群主退群时自动转给管理员或最早加入的人。群里的这些操作都会留下系统消息。
- **消息**：自己的消息可以撤回；每人每会话每秒最多 1 条，单条最多 1000 字；实时推送（复用通知中心的 SSE 连接），多设备已读同步；导航显示未读数。
- 返回数据只有昵称、主角色名和用户 id，没有邮箱或手机号。
- 数据库：`db/migrations/0008_direct_messages.sql`（conversations、conversation_members、conversation_messages、user_blocks，profiles.dm_policy）。

## 这一版没有做的部分

PRD 中属于原生 App 的部分，本版按 Web App 交付，没有实现：

- iOS / Android 原生 App（Expo、EAS Build）、Universal Links / App Links
- 推送通知（Expo Notifications、设备令牌绑定）。目前只有站内消息（底部导航「消息」带未读数）和系统分享菜单
- Discord 登录、Discord 机器人发卡、频道内按钮（按原需求放到后续版本）

另外几点限制：

- 信用系统：界面目前只有中文。标签、参数等数据已存中英文两套（`name_zh` / `name_en`），但全站还没有接入语言切换
- 风控规则是启发式的：固定团每周一起打并互给五星，也会被标为「反复互评五星」，需要管理员点「核实保留」。没有做账号关联（同设备、同 IP）检测
- 「开始 / 结束活动」需要团长手动点；忘了点就不会生成评价任务。没有做自动结束

- 限流计数存在单实例内存里。多实例部署时请换成 Redis 等共享存储
- 数字字体（Barlow Semi Condensed）从 Google Fonts 加载，加载失败时会回退到系统字体
- 只用无头浏览器模拟过手机尺寸。在真实 iPhone 和 Android 设备上的手感还需要实际测试
- Supabase 的邮件流程（注册验证、重置密码）代码已写好，但这里没有可用的 Supabase 项目，没有实际收发过邮件。需要在你的项目里走一遍

## 界面语言（英文默认，可切中文）

- 代码里的中文原文就是翻译的键：界面文字写成 `tt("中文")`，带变量写 `tt("缺 {0} 人", n)`，句子里要嵌链接用 `tj("只显示 {0} 的区服", <Link/>)`。
- 模块级的常量表（如 `ROLE_LABEL`）用 `tr({...})` 包起来；团本、区服、职业等字典数据用 `nm(x)` 取名字。
- 英文译文在 `scripts/i18n/en.json`，改完运行 `python3 scripts/i18n/build.py` 生成 `src/lib/i18n-en.ts`。
- `node scripts/i18n/extract.mjs --missing` 列出还没翻译的句子；测试 `tests/i18n.test.ts` 也会检查，有遗漏会失败。
- 语言存在 cookie `rc_lang`（en / zh），顶部「中文 / EN」按钮切换；没有 cookie 时是英文。
