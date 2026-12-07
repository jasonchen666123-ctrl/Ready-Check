# Ready Check 测试版部署指南

这份指南把 Ready Check 部署成一个**多人可以同时真实使用**的测试站：所有人看到同一份数据，报名、排名单、团聊天、私聊、通知都是实时的。

有两种做法，按你的测试规模选：

| | A. 内部测试（推荐先用这个） | B. 公开测试 |
|---|---|---|
| 登录 | 不用注册，打开网站选一个测试身份 | 真实邮箱 / 手机号注册 |
| 需要的东西 | 一台 Linux 服务器 + 一个域名 | 再加一个 Supabase 项目 |
| 适合 | 自己人、公会 10～50 人试用 | 拉陌生玩家进来 |
| 准备时间 | 约 20 分钟 | 约 1 小时 |

> **内部测试模式下，任何人都能选「管理员」身份。**所以一定要设置访问码（`BETA_ACCESS_CODE`），只把访问码发给信任的人。

---

## A. 内部测试：一台服务器 + Docker

### 1. 准备服务器和域名

- 服务器：任意云厂商的 Linux 服务器，**2 核 2 GB 内存**起步，系统选 Ubuntu 22.04 / 24.04。开放 80、443 端口。
  - 国服玩家多：选香港、新加坡或国内机房（国内机房的域名需要备案）。
  - 美服玩家多：选美西（例如洛杉矶、西雅图）。
- 域名：在域名服务商那里加一条 **A 记录**，例如 `beta.你的域名.com` → 服务器 IP。

### 2. 安装 Docker

SSH 登录服务器后执行：

```bash
curl -fsSL https://get.docker.com | sh
```

### 3. 上传代码并填写配置

把 `ready-check.zip` 传到服务器（例如用 `scp`），然后：

```bash
unzip ready-check.zip -d ready-check && cd ready-check
cp .env.beta.example .env.beta
nano .env.beta
```

至少填这几项：

| 配置 | 填什么 |
|---|---|
| `DOMAIN` | 第 1 步解析好的域名，例如 `beta.example.com` |
| `POSTGRES_PASSWORD` | 一串随机字符，执行 `openssl rand -hex 24` 生成 |
| `DEMO_AUTH_SECRET` | 另一串随机字符，同上 |
| `BETA_ACCESS_CODE` | 进站访问码，例如 `raid2026`，发给测试玩家 |
| `BETA_LABEL` | 页面上的测试版标识，默认「测试版」；留空则不显示标识和反馈按钮 |

`AUTH_MODE=demo` 保持不变。

### 4. 启动

```bash
docker compose --env-file .env.beta up -d --build
```

第一次构建约 3～5 分钟。它会依次：

1. 启动 PostgreSQL 数据库；
2. 建表，并在数据库为空时写入示例数据（示例团、测试身份）；
3. 启动网站；
4. 由 Caddy 自动申请 HTTPS 证书。

检查是否正常：

```bash
docker compose --env-file .env.beta ps
curl https://你的域名/api/health
# 返回 {"ok":true,"version":"0.9.0-beta.1",...} 就说明好了
```

### 5. 发给测试玩家

把这两样发出去：

- 网址：`https://你的域名`
- 访问码：你在 `BETA_ACCESS_CODE` 里填的值

再附上 [TESTING.md](TESTING.md) 里的测试任务清单。

### 6. 看反馈

用「管理员」身份登录，进入 `https://你的域名/admin/feedback`。玩家在任意页面右下角点「反馈」提交的内容都在这里，会附带页面地址、版本号和浏览器信息。处理完点「标为处理完」。

### 日常维护

| 要做的事 | 命令 |
|---|---|
| 看网站日志 | `docker compose --env-file .env.beta logs -f app` |
| 更新到新版本 | 上传新代码覆盖后，再执行一次第 4 步的命令（会自动执行新的数据库迁移） |
| 备份数据库 | `docker compose --env-file .env.beta exec db pg_dump -U readycheck readycheck > backup-$(date +%F).sql` |
| 恢复备份 | `cat backup-xxxx.sql \| docker compose --env-file .env.beta exec -T db psql -U readycheck readycheck` |
| 清空数据重新开始 | `docker compose --env-file .env.beta down -v`，再执行第 4 步（**会删掉所有数据**） |
| 换访问码 | 改 `.env.beta` 里的 `BETA_ACCESS_CODE`，再执行第 4 步。已进站的人需要重新输入 |
| 停止测试站 | `docker compose --env-file .env.beta down`（保留数据） |

建议每天自动备份一次，例如用 `crontab -e` 加一行：

```
0 5 * * * cd /root/ready-check && docker compose --env-file .env.beta exec -T db pg_dump -U readycheck readycheck > /root/backup-$(date +\%F).sql
```

---

## B. 公开测试：真实注册（Supabase）

> 完整的数据库、邮箱验证码、短信验证码配置见 [SUPABASE.md](SUPABASE.md)，下面是最简步骤。

和 A 的区别只在登录：玩家用邮箱或手机号注册，账号是真实的，不能冒充别人。

### 1. 创建 Supabase 项目

1. 在 supabase.com 创建项目，区域选离玩家近的。
2. 在 **Project Settings → API** 复制：Project URL、`anon` key、`service_role` key。
3. 在 **Authentication → URL Configuration** 把 Site URL 设为 `https://你的域名`，Redirect URLs 加上 `https://你的域名/auth/callback`。
4. 要用手机号注册：在 **Authentication → Providers → Phone** 打开，并接入短信服务商（Twilio 等）。只用邮箱的话可以跳过。
5. 默认邮件服务每小时只能发很少几封，公开测试建议在 **Authentication → SMTP Settings** 接入自己的发信服务。

### 2. 填配置

在 `.env.beta` 里：

```
AUTH_MODE=supabase
DEMO_AUTH_ALLOW_PRODUCTION=false
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

`SUPABASE_SERVICE_ROLE_KEY` 只在服务器上使用，不会发到浏览器。不要把它贴到任何聊天或前端代码里。

数据库继续用 Docker 里的 PostgreSQL 即可；也可以把 `DATABASE_URL` 换成 Supabase 自带的数据库（这时加 `DATABASE_SSL=true`）。

### 3. 启动

和 A 的第 4 步一样。`NEXT_PUBLIC_*` 这几项是在构建时写进页面的，改了之后必须带 `--build` 重新构建。

### 4. 设管理员

自己先在网站上注册一个账号，在 Supabase 后台 **Authentication → Users** 找到你的用户 ID（UID），然后执行：

```bash
docker compose --env-file .env.beta exec db psql -U readycheck readycheck \
  -c "update profiles set is_admin = true where id = '你的用户ID'"
```

### 5. 可选：预先建好测试账号

```bash
docker compose --env-file .env.beta run --rm migrate npm run db:seed -- --supabase
```

会在 Supabase 里创建几个已验证邮箱的测试账号（团长、玩家、管理员），密码会打印在终端里。

---

## 可选：浏览器推送

不配置也能用，通知会出现在站内「消息」里，只是不会在关掉网页后弹系统通知。要开启：

```bash
npx web-push generate-vapid-keys
```

把生成的两个 key 填到 `.env.beta` 的 `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`，`VAPID_SUBJECT` 填你的邮箱（`mailto:you@example.com`），然后重新执行启动命令。玩家需要在「我的 → 通知设置」里自己点开启，浏览器会先弹出授权请求；没有授权就不会发系统推送。

iPhone 上，玩家需要先用 Safari「添加到主屏幕」，从主屏幕图标打开后才能收到推送（iOS 16.4 及以上）。

---

## 能不能放到 Vercel？

可以，但有两个限制，所以测试阶段更推荐用一台服务器：

- **实时功能会变慢**：团聊天、私聊、通知的实时推送依赖长连接，Vercel 的函数会被定时切断，页面会退回到每隔几秒刷新一次。
- **定时任务要另配**：开团提醒、就绪确认超时这些在服务器上是网站自己每 30 秒跑一次；在 Vercel 上要设置一个每分钟调用 `/api/cron/notifications` 的定时任务，请求头带 `Authorization: Bearer <CRON_SECRET>`。

如果还是要用 Vercel：数据库用 Supabase，在 Vercel 的环境变量里填上面 B 部分的配置，再加上 `DATABASE_URL`（Supabase 的连接池地址）、`DATABASE_LISTEN_URL`（Supabase 的直连地址，用于实时消息）、`DATABASE_SSL=true`、`CRON_SECRET`、`NOTIFY_SCHEDULER=off`。第一次部署前在本地对着这个数据库执行一次 `npm run db:migrate`。

---

## 测试期间要知道的

- 测试数据可能会被清空，请在网站上和给玩家的说明里提前讲清楚（访问码页面已经写了这句）。
- 限流计数存在单个进程的内存里。测试版只跑一个网站进程，没有问题；以后要多实例部署时需要换成 Redis。
- 健康检查地址 `/api/health` 不需要访问码，可以接到 UptimeRobot 之类的监控服务上。
