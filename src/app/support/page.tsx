import type { Metadata } from "next";
import Link from "next/link";
import { isZh, tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata: Metadata = tr({ title: "帮助与支持" });

const CONTACT = "support@readycheckraids.com";

/** 支持页：应用商店要求的「支持网址」 */
export default function SupportPage() {
  return isZh() ? (
    <article className="panel stack prose">
      <h1>Ready Check 帮助与支持</h1>
      <p>Ready Check 是《魔兽世界》无限（World of Warcraft Forever）的组团工具：团长发团、玩家报名、出正式名单、团内聊天和就位确认，名单还能订阅进手机日历。</p>
      <h2>联系我们</h2>
      <p>有问题、建议或要举报，写信到 <a href={`mailto:${CONTACT}`}>{CONTACT}</a>，我们一般在 2 个工作日内回复。也可以在网站或 App 里点「反馈」。</p>
      <h2>常见问题</h2>
      <ul>
        <li><b>怎么报名？</b>在「找团」里打开一个团，选角色和职责后点报名。团长确认后会出现在正式名单里。</li>
        <li><b>怎么收到开团提醒？</b>在「我的 → 通知」里打开推送，或订阅日历。</li>
        <li><b>怎么绑定战网？</b>在「我的」里点「绑定战网」，授权后会自动同步角色。</li>
        <li><b>遇到骚扰怎么办？</b>在对方资料或聊天里可以举报和拉黑，管理员会处理。</li>
        <li><b>怎么注销账号？</b>见 <Link href="/delete-account">注销账号说明</Link>。</li>
      </ul>
      <p className="small"><Link href="/privacy">隐私政策</Link></p>
    </article>
  ) : (
    <article className="panel stack prose">
      <h1>Ready Check Help &amp; Support</h1>
      <p>Ready Check is a raid organizer for World of Warcraft Forever: leaders post raids, players sign up, leaders publish the final roster, and everyone chats and runs ready checks. Rosters can also be added to your phone calendar.</p>
      <h2>Contact us</h2>
      <p>For questions, suggestions or reports, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We usually reply within 2 business days. You can also tap Feedback in the site or app.</p>
      <h2>FAQ</h2>
      <ul>
        <li><b>How do I sign up for a raid?</b> Open a raid in the lobby, pick a character and role, and tap Sign up. Once the leader confirms you, you appear on the final roster.</li>
        <li><b>How do I get raid reminders?</b> Turn on push notifications under Me → Notifications, or subscribe to the calendar.</li>
        <li><b>How do I connect Battle.net?</b> Tap Connect Battle.net under Me; your characters sync after you authorize.</li>
        <li><b>Someone is harassing me.</b> Report or block them from their profile or the chat; moderators review every report.</li>
        <li><b>How do I delete my account?</b> See <Link href="/delete-account">Delete your account</Link>.</li>
      </ul>
      <p className="small"><Link href="/privacy">Privacy Policy</Link></p>
    </article>
  );
}
