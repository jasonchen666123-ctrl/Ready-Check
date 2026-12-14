import type { Metadata } from "next";
import Link from "next/link";
import { isZh, tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";
export const metadata: Metadata = tr({ title: "隐私政策" });

const UPDATED = "2026-12-14";
const CONTACT = "support@readycheckraids.com";

/** 隐私政策：应用商店要求公开可访问。中文界面看中文，其他语言看英文 */
export default function PrivacyPage() {
  return <article className="panel stack prose">{isZh() ? <Zh /> : <En />}</article>;
}

function Zh() {
  return (
    <>
      <h1>Ready Check 隐私政策</h1>
      <p className="small muted">最后更新：{UPDATED}</p>
      <p>Ready Check（readycheckraids.com 以及 iOS、安卓 App，下称「本站」）帮助《魔兽世界》玩家组织团本、报名和沟通。本政策说明我们收集哪些信息、怎么用、和谁共享，以及你怎么删除它们。</p>
      <h2>我们收集的信息</h2>
      <ul>
        <li><b>账号信息</b>：注册用的邮箱或手机号、密码（由登录服务加密保存，我们看不到明文）、昵称、所选大区和界面语言、注册时填写的推广码。</li>
        <li><b>游戏角色</b>：你添加的角色名、服务器、阵营、职业、天赋等。如果你授权战网登录，我们会保存战网编号、BattleTag 和战网账号下的角色列表，并从暴雪公开接口读取角色装备和团本记录。</li>
        <li><b>你在本站的活动</b>：建的团、报名、名单、就位确认、团内聊天和私信、评价与信用记录、举报和反馈。</li>
        <li><b>设备与使用</b>：推送通知令牌（浏览器推送、苹果推送）、最近访问时间；服务器会短期记录访问日志（含 IP 地址），用于防滥用和排查故障。</li>
        <li><b>Cookie</b>：只用于保持登录、记住语言和大区、记录推广码。我们不使用广告或第三方统计 Cookie。</li>
      </ul>
      <h2>我们怎么使用</h2>
      <ul>
        <li>提供功能：组团、报名、名单、日历订阅、聊天、通知和信用评价。</li>
        <li>发送账号邮件或短信（验证码、找回密码）以及你开启的通知。</li>
        <li>维护安全：防刷、处理举报、排查故障。</li>
      </ul>
      <p>我们<b>不出售</b>你的个人信息，不投放广告，也不把信息用于广告追踪。</p>
      <h2>谁能看到</h2>
      <p>你的昵称、角色和公开的信用主页其他玩家可以看到（可在「我的」里调整信用资料的公开范围）。报名信息团长和管理人员可以看到。邮箱和手机号只有你自己能看到。</p>
      <h2>服务提供方</h2>
      <p>我们使用以下服务处理数据，它们只按我们的指示处理：Supabase（账号登录和数据库）、Railway（网站服务器）、Cloudflare（域名和邮件转发）、Twilio（短信验证码）、暴雪 Battle.net（角色资料和战网授权）、Apple 和 Google（推送通知、App 分发）。数据可能存储在美国。</p>
      <h2>保存与删除</h2>
      <p>账号存在期间我们保存你的信息。你可以随时在「我的」页面底部点「注销账号」，或在 <Link href="/delete-account">/delete-account</Link> 查看删除方式。注销后会立即删除登录账号、邮箱或手机号、战网绑定、未报名的角色、通知设置和推送设备；你以前参加过的团、团内聊天和收到的评价会保留以免破坏其他玩家的记录，但名字会改为「已注销玩家」，不再与任何人关联。服务器日志会在 30 天内自动清除。</p>
      <h2>儿童</h2>
      <p>本站不面向 13 岁以下儿童，也不会有意收集他们的信息。</p>
      <h2>你的权利</h2>
      <p>你可以查看和修改自己的资料、关闭通知、解除战网绑定或注销账号。如需导出数据或有其他问题，请写信到 <a href={`mailto:${CONTACT}`}>{CONTACT}</a>。</p>
      <h2>变更</h2>
      <p>政策有重要变化时，我们会更新本页日期并在站内提示。</p>
    </>
  );
}

function En() {
  return (
    <>
      <h1>Ready Check Privacy Policy</h1>
      <p className="small muted">Last updated: {UPDATED}</p>
      <p>Ready Check (readycheckraids.com and the iOS and Android apps, &quot;we&quot;) helps World of Warcraft players organize raids, sign-ups and communication. This policy explains what we collect, how we use it, who we share it with, and how you can delete it.</p>
      <h2>What we collect</h2>
      <ul>
        <li><b>Account</b>: the email or phone number you sign up with, your password (stored hashed by our sign-in provider; we never see it), display name, region, language, and any referral code you enter.</li>
        <li><b>Game characters</b>: character name, realm, faction, class and spec you add. If you connect Battle.net, we store your Battle.net ID, BattleTag and the characters on that account, and read public equipment and raid records from Blizzard&apos;s API.</li>
        <li><b>Activity</b>: raids you create, sign-ups, rosters, ready checks, raid chat and direct messages, reviews and reputation, reports and feedback.</li>
        <li><b>Device and usage</b>: push notification tokens (web push, Apple Push), last-seen time, and short-lived server logs (including IP address) for abuse prevention and debugging.</li>
        <li><b>Cookies</b>: only to keep you signed in and remember your language, region and referral code. No advertising or third-party analytics cookies.</li>
      </ul>
      <h2>How we use it</h2>
      <ul>
        <li>To run the service: raids, sign-ups, rosters, calendar feeds, chat, notifications and reputation.</li>
        <li>To send account emails or texts (verification codes, password resets) and the notifications you turn on.</li>
        <li>To keep the service safe: preventing spam, handling reports, fixing problems.</li>
      </ul>
      <p>We <b>do not sell</b> your personal information, show ads, or use your data for ad tracking.</p>
      <h2>Who can see it</h2>
      <p>Other players can see your display name, characters and public reputation page (you can limit reputation visibility under Me). Raid leaders and their officers see your sign-ups. Only you can see your email or phone number.</p>
      <h2>Service providers</h2>
      <p>We use these providers, which process data only on our instructions: Supabase (sign-in and database), Railway (hosting), Cloudflare (domain and email forwarding), Twilio (SMS codes), Blizzard Battle.net (character data and Battle.net sign-in), Apple and Google (push notifications and app distribution). Data may be stored in the United States.</p>
      <h2>Retention and deletion</h2>
      <p>We keep your information while your account exists. You can delete your account at any time from the bottom of the Me page, or see <Link href="/delete-account">/delete-account</Link>. Deletion immediately removes your sign-in account, email or phone, Battle.net link, characters without sign-ups, notification settings and push devices. Past raids, raid chat and reviews you received are kept so other players&apos; records stay intact, but your name is replaced with &quot;Deleted player&quot; and no longer linked to anyone. Server logs are cleared within 30 days.</p>
      <h2>Children</h2>
      <p>Ready Check is not directed at children under 13 and we do not knowingly collect their information.</p>
      <h2>Your choices</h2>
      <p>You can view and edit your profile, turn off notifications, disconnect Battle.net or delete your account. For a data export or any other question, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
      <h2>Changes</h2>
      <p>If this policy changes in an important way, we will update the date above and let you know in the app.</p>
    </>
  );
}
