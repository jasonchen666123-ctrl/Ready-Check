# Supabase 邮件模板（Ready Check 品牌）

在 Supabase 后台 Authentication → Emails → Templates 里，把对应模板的「Subject」和「Body」替换成下面的内容：

| 模板 | Subject | Body 文件 |
|---|---|---|
| Confirm signup | Confirm your Ready Check email · 确认你的邮箱 | confirm-signup.html |
| Magic link | Your Ready Check login link · 登录链接 | magic-link.html |
| Reset password | Reset your Ready Check password · 重置密码 | reset-password.html |

发件人名字（Sender name）要在 Authentication → Emails → SMTP Settings 开启自定义 SMTP 后才能改成 Ready Check。
