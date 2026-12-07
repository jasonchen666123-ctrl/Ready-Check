# 用 Supabase 搭数据库、邮箱验证码和短信验证码

做完这份指南，Ready Check 会：

- 把数据存在 Supabase 的 PostgreSQL 里（表结构仍由本仓库 `db/migrations` 管理）
- 用邮箱注册：邮件里有 6 位验证码，也有验证链接，任选其一
- 用邮箱登录：密码或 6 位验证码都可以
- 用手机号注册和登录：短信验证码。+86 号码走阿里云短信，其他国家和地区走 Twilio

用到的东西：

| 用途 | 服务 | 放在哪里 |
|---|---|---|
| 数据库、账号 | Supabase 项目 | Supabase 控制台 |
| 发邮件 | 你自己的发信服务（Resend、SendGrid、阿里云邮件推送等，任选一个支持 SMTP 的） | `supabase/config.toml` 的 SMTP 段 |
| 发短信 | `supabase/functions/send-sms`（Supabase 边缘函数） | Supabase Edge Functions |
| 国内短信 | 阿里云短信服务 | 边缘函数的密钥 |
| 海外短信 | Twilio | 边缘函数的密钥 |

---

## 1. 建 Supabase 项目

1. 在 supabase.com 新建项目。区域选离玩家近的：国服玩家多选新加坡或东京，美服玩家多选美西。
2. 记下这几样（**Project Settings**）：
   - **API**：Project URL、`anon` key、`service_role` key
   - **Database → Connection string**：
     - Transaction pooler（端口 6543）：给网站日常读写用
     - Session pooler（端口 5432）：给数据库迁移和实时消息用（实时消息需要 LISTEN，事务池不支持）
3. 装 Supabase CLI（Mac：`brew install supabase/tap/supabase`；其他系统看官方文档），然后在仓库根目录：

```bash
supabase login
supabase link --project-ref <你的项目 ref>
```

## 2. 建表

用本仓库自己的迁移（不要用 `supabase db push`，两套迁移不要混用）：

```bash
DATABASE_URL="<Session pooler 连接串>" DATABASE_SSL=true npm run db:migrate
```

迁移 `0011_supabase_lockdown.sql` 会对所有表开启 RLS，并收回 `anon`、`authenticated` 两个角色的权限。

为什么要这样：Supabase 会把 `public` 下的表通过自动生成的 REST 接口对外开放，而 `anon` key 是公开在网页里的。本应用所有读写都走自己的服务端，所以干脆让这个接口什么都读不到，邮箱、私人备注、还没公开的名单都不会被直接查出来。以后新加表，也要在迁移里 `enable row level security`；自动测试 `tests/security.test.ts` 会检查这一点。

可选：写入示例数据和几个已验证的测试账号（会清空现有业务数据，只在测试项目里用）：

```bash
DATABASE_URL="<Session pooler 连接串>" DATABASE_SSL=true \
NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
npm run db:seed -- --supabase
```

## 3. 配邮箱（SMTP）

Supabase 自带的发信服务每小时只能发几封，只能自己测着玩。对外测试必须接自己的发信服务：

1. 在发信服务商那里验证你的发信域名（按它的说明加 DNS 记录），拿到 SMTP 主机、用户名、密码。
2. 在仓库根目录建 `supabase/.env`（已在 `.gitignore` 里，不会提交）：

```bash
SITE_URL=https://你的域名
SMTP_HOST=smtp.resend.com
SMTP_USER=resend
SMTP_PASS=<发信服务给的密码或 API key>
SMTP_SENDER=no-reply@你的域名
SEND_SMS_HOOK_URI=https://<项目 ref>.supabase.co/functions/v1/send-sms
SEND_SMS_HOOK_SECRET=<第 4 步生成>
```

`config.toml` 里 SMTP 端口写的是 465（SSL）。如果你的服务商只给 587，改成 587。

邮件模板在 `supabase/templates/`（中文，深色样式）：

| 模板 | 什么时候发 | 内容 |
|---|---|---|
| `confirmation.html` | 邮箱注册 | 6 位验证码 + 验证按钮 |
| `magic_link.html` | 邮箱验证码登录 | 6 位验证码 + 直接登录按钮 |
| `recovery.html` | 忘记密码 | 设置新密码按钮 |
| `email_change.html` | 更换邮箱 | 6 位验证码 |

验证码 6 位、10 分钟有效，同一邮箱 60 秒内只能发一次（`config.toml` 的 `[auth.email]`）。

## 4. 配短信

短信全部由边缘函数 `send-sms` 发出：Supabase 生成验证码后调用它，它按号码选服务商。

### 4.1 生成钩子密钥

Supabase 控制台 → **Authentication → Hooks → Send SMS hook** → 选 **HTTPS**，地址填 `https://<项目 ref>.supabase.co/functions/v1/send-sms`，点 **Generate secret**。把生成的 `v1,whsec_...` 填到 `supabase/.env` 的 `SEND_SMS_HOOK_SECRET`。

### 4.2 国内短信：阿里云

1. 开通阿里云短信服务，申请**短信签名**（如「Ready Check」，需企业资质，审核通过后运营商还要实名报备，通常 5–10 个工作日）。
2. 申请**验证码模板**，内容例如：`你的验证码是${code}，10分钟内有效。` 变量名必须是 `code`。
3. 建一个只有短信权限的 RAM 子账号，拿 AccessKey。

### 4.3 海外短信：Twilio

在 Twilio 控制台拿 Account SID、Auth Token，再准备一个发信号码或 Messaging Service。

### 4.4 部署函数和密钥

```bash
supabase secrets set \
  SEND_SMS_HOOK_SECRET='v1,whsec_...' \
  ALIYUN_ACCESS_KEY_ID=... ALIYUN_ACCESS_KEY_SECRET=... \
  ALIYUN_SMS_SIGN_NAME='Ready Check' ALIYUN_SMS_TEMPLATE_CODE=SMS_xxxxxxx \
  TWILIO_ACCOUNT_SID=AC... TWILIO_AUTH_TOKEN=... TWILIO_MESSAGING_SERVICE_SID=MG...

supabase functions deploy send-sms --no-verify-jwt
```

只做国服可以不填 Twilio；只做美服可以不填阿里云。没填的一边，给那边的号码发码时会报「短信发送失败」。

函数只接受带正确钩子签名的请求，日志里不记手机号和验证码。

## 5. 推送账号配置

```bash
supabase config push
```

这会把 `supabase/config.toml` 里的账号设置推到线上：邮箱和手机号注册开关、验证码长度和有效期、发送频率、SMTP、邮件模板、短信钩子、每小时发送上限。推送前 CLI 会列出改动让你确认。

推送后到控制台 **Authentication → URL Configuration** 看一眼：Site URL 是你的域名，Redirect URLs 里有 `https://你的域名/auth/callback`。

## 6. 网站这边的环境变量

在 `.env.beta`（Docker 部署）或 Vercel 环境变量里：

```bash
AUTH_MODE=supabase
DEMO_AUTH_ALLOW_PRODUCTION=false
NEXT_PUBLIC_SUPABASE_URL=https://<项目 ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>       # 只放服务器上
DATABASE_URL=<Transaction pooler 连接串>
DATABASE_LISTEN_URL=<Session pooler 连接串>          # 实时消息用
DATABASE_SSL=true
```

如果用 Docker Compose 部署，又改用 Supabase 的数据库，就不需要 compose 里的 `db` 服务了：把 `DATABASE_URL` 指向 Supabase 即可（`DEPLOY-BETA.md` 的 B 部分）。

## 7. 验收清单

- [ ] 邮箱注册 → 收到中文邮件 → 输入验证码完成注册，自动登录
- [ ] 邮箱注册 → 不输验证码，点邮件里的按钮也能完成注册
- [ ] 邮箱登录 → 切到「验证码登录」→ 收到验证码邮件 → 登录
- [ ] 忘记密码 → 收到邮件 → 设置新密码
- [ ] +86 手机号注册 → 收到阿里云短信 → 完成注册
- [ ] 海外手机号注册 → 收到 Twilio 短信
- [ ] 60 秒内重复获取验证码会被拦下，提示「操作太频繁」
- [ ] 用浏览器直接请求 `https://<项目 ref>.supabase.co/rest/v1/profiles?select=*` 并带上 anon key → 返回空或无权限

## 常见问题

- **收不到邮件**：先看垃圾箱；再看发信服务商后台有没有发出去；确认发信域名的 SPF、DKIM 记录已生效。
- **国内短信报 `isv.SMS_SIGNATURE_ILLEGAL` 或 `PORT_NOT_REGISTERED`**：签名还没审核或运营商报备还没完成，只能等。
- **报「验证码不正确或已过期」**：验证码 10 分钟有效，而且只认最新的一条。
- **Edge Function 日志**：控制台 **Edge Functions → send-sms → Logs**。
