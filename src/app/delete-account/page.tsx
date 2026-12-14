import type { Metadata } from "next";
import Link from "next/link";
import { isZh, tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata: Metadata = tr({ title: "注销账号" });

const CONTACT = "support@readycheckraids.com";

/** 应用商店要求的公开删除说明页：不用安装 App 也能知道怎么删账号 */
export default function DeleteAccountPage() {
  const zh = isZh();
  return (
    <article className="panel stack prose">
      <h1>{zh ? "注销 Ready Check 账号" : "Delete your Ready Check account"}</h1>
      {zh ? (
        <>
          <ol>
            <li>登录 <Link href="/me">readycheckraids.com/me</Link>（或在 App 里打开「我的」）。</li>
            <li>滑到页面底部，点「注销账号」。</li>
            <li>输入 DELETE 并点「永久注销」。</li>
          </ol>
          <p>无法登录时，用注册邮箱写信到 <a href={`mailto:${CONTACT}`}>{CONTACT}</a>，我们会在 7 天内处理。</p>
          <h2>会删除</h2>
          <p>登录账号、邮箱或手机号、战网绑定、没有报过名的角色、通知设置、推送设备、日历订阅链接。立即生效，无法恢复。</p>
          <h2>会保留（匿名）</h2>
          <p>以前参加过的团的名单、团内聊天和私信、收到的评价，用来保持其他玩家的记录完整。名字改为「已注销玩家」，不再与任何人关联。服务器日志 30 天内自动清除。</p>
          <p className="small"><Link href="/privacy">隐私政策</Link></p>
        </>
      ) : (
        <>
          <ol>
            <li>Sign in at <Link href="/me">readycheckraids.com/me</Link> (or open Me in the app).</li>
            <li>Scroll to the bottom and tap &quot;Delete account&quot;.</li>
            <li>Type DELETE and tap &quot;Delete permanently&quot;.</li>
          </ol>
          <p>If you can&apos;t sign in, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a> from your account email and we will handle it within 7 days.</p>
          <h2>Deleted</h2>
          <p>Your sign-in account, email or phone, Battle.net link, characters without sign-ups, notification settings, push devices and calendar feed link. Takes effect immediately and cannot be undone.</p>
          <h2>Kept (anonymized)</h2>
          <p>Rosters of past raids, raid chat and direct messages, and reviews you received, so other players&apos; records stay intact. Your name becomes &quot;Deleted player&quot; and is no longer linked to anyone. Server logs are cleared within 30 days.</p>
          <p className="small"><Link href="/privacy">Privacy Policy</Link></p>
        </>
      )}
    </article>
  );
}
