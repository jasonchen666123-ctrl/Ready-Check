// 注册所有外语词典（服务器启动时、演示版里用；浏览器正式站只加载当前语言的 /i18n/<语言>.js）
import { registerDict } from "./i18n";
import zhTW from "./i18n-data/zh-TW.json";
import ko from "./i18n-data/ko.json";
import de from "./i18n-data/de.json";
import fr from "./i18n-data/fr.json";
import es from "./i18n-data/es.json";

registerDict("zh-TW", zhTW as Record<string, string>);
registerDict("ko", ko as Record<string, string>);
registerDict("de", de as Record<string, string>);
registerDict("fr", fr as Record<string, string>);
registerDict("es", es as Record<string, string>);
