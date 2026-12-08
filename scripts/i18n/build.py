# 从 scripts/i18n/en.json 生成 src/lib/i18n-en.ts
import json
en = json.load(open('scripts/i18n/en.json'))
src = "/** 英文词典：键是代码里的中文原文。由 scripts/i18n/en.json 生成，改译文请改那个文件后运行 python3 scripts/i18n/build.py */\nexport const EN: Record<string, string> = " + json.dumps(en, ensure_ascii=False, indent=1, sort_keys=True) + ";\n"
open('src/lib/i18n-en.ts', 'w').write(src)
print(len(en))
