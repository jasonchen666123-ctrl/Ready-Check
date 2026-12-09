# 生成界面词典：
#   scripts/i18n/en.json            → src/lib/i18n-en.ts（英文随代码打包）
#   scripts/i18n/{zh-TW,ko,de,fr,es}.json → src/lib/i18n-data/<语言>.json（服务器启动时全部注册）
#                                     → public/i18n/<语言>.js（浏览器只加载当前语言那一份）
# 繁體由简体原文用 OpenCC（s2twp，台湾用词）自动转换，缺的会补上；其他语言改对应的 json。
import json, hashlib, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = lambda *a: os.path.join(ROOT, *a)
LANGS = ['zh-TW', 'ko', 'de', 'fr', 'es']

en = json.load(open(P('scripts/i18n/en.json')))
open(P('src/lib/i18n-en.ts'), 'w').write("/** 英文词典：键是代码里的中文原文。由 scripts/i18n/en.json 生成，改译文请改那个文件后运行 python3 scripts/i18n/build.py */\nexport const EN: Record<string, string> = " + json.dumps(en, ensure_ascii=False, indent=1, sort_keys=True) + ";\n")

dicts = {l: json.load(open(P(f'scripts/i18n/{l}.json'))) for l in LANGS}
# 繁體：所有已知的键都转一遍（新加的句子自动补上）
try:
    import opencc
    cc = opencc.OpenCC('s2twp')
    keys = set(en) | set(dicts['ko'])
    for k in keys:
        if k not in dicts['zh-TW']: dicts['zh-TW'][k] = cc.convert(k)
    json.dump(dicts['zh-TW'], open(P('scripts/i18n/zh-TW.json'), 'w'), ensure_ascii=False, indent=2, sort_keys=True)
except ImportError:
    print('（没装 opencc，繁體不补新句子：pip install opencc）')

os.makedirs(P('src/lib/i18n-data'), exist_ok=True)
os.makedirs(P('public/i18n'), exist_ok=True)
h = hashlib.sha1()
for l in LANGS:
    s = json.dumps(dicts[l], ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    h.update(l.encode() + s.encode())
    open(P(f'src/lib/i18n-data/{l}.json'), 'w').write(s)
    open(P(f'public/i18n/{l}.js'), 'w').write(f'(self.__rcDicts=self.__rcDicts||{{}})[{json.dumps(l)}]={s};\n')
open(P('src/lib/i18n-version.ts'), 'w').write(f'// 词典文件的版本号（由 scripts/i18n/build.py 生成；改了译文浏览器缓存随之失效）\nexport const I18N_V = "{h.hexdigest()[:10]}";\n')
print(len(en), {l: len(d) for l, d in dicts.items()})
