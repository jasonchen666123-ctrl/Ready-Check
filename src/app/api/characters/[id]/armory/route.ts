import { authedRoute } from "@/server/http";
import { characterArmory } from "@/server/characters";
import { lang } from "@/lib/i18n";

/** 角色的副本经验和装备（悬浮卡片） */
export const GET = authedRoute<{ id: string }>(({ pool, params, session }) => characterArmory(pool, session.id, params.id, lang()));
