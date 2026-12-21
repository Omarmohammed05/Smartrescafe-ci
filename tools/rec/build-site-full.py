#!/usr/bin/env python3
"""Builds the complete site for each of the three directions.

Same content as the live page: the 28-feature teaching section with its real
screenshots, the five downloads, the install steps, the licence, one phone
number and no price. Only the design differs, so a pick is a deploy.
"""
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
ns = {"__name__": "designs", "__file__": str(HERE / "build-redesign.py")}
exec(compile((HERE / "build-redesign.py").read_text(), str(HERE / "build-redesign.py"), "exec"), ns)

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "site-full"
FEATURES = ns["FEATURES"]
DOWNLOADS = ns["DOWNLOADS"]
PHONE = ns["PHONE"]
icon = ns["icon"]
nav = ns["nav"]
ICON_NAMES = ["table", "receipt", "grid", "box", "kitchen", "chart", "spark", "printer", "users", "clock", "shield", "phone"]

STEPS = [
    ("ويندوز", "10 / 11", [
        "نزّل ملف <code>SmartResCafe-Setup-0.1.5.exe</code> وشغّله.",
        "لو ظهر تحذير SmartScreen: <b>More info</b> ثم <b>Run anyway</b>.",
        "افتح البرنامج من قائمة ابدأ.",
    ], None),
    ("ماك — Apple Silicon", "M1 إلى M4", [
        "نزّل <code>SmartResCafe-0.1.5-arm64.dmg</code> وافتحه.",
        "اسحب <b>Smart ResCafe</b> إلى مجلد Applications.",
        "كليك يمين على الأيقونة ثم <b>Open</b> ثم <b>Open</b> مرة تانية.",
    ], "لو الجهاز رفض يفتحه: <code>xattr -dr com.apple.quarantine /Applications/Smart\\ ResCafe.app</code>"),
    ("ماك — Intel", "معالجات Intel", [
        "نزّل <code>SmartResCafe-0.1.5-x64.dmg</code> وافتحه.",
        "نفس الخطوات: اسحب البرنامج إلى Applications ثم كليك يمين ثم Open.",
        "لو ظهرت رسالة الحجر الصحي، استخدم نفس أمر xattr.",
    ], None),
    ("لينكس — AppImage", "أي توزيعة", [
        "نزّل <code>SmartResCafe-0.1.5.AppImage</code>.",
        "خليه قابل للتشغيل: <code>chmod +x SmartResCafe-0.1.5.AppImage</code>",
        "شغّله: <code>./SmartResCafe-0.1.5.AppImage</code>",
    ], None),
    ("لينكس — Debian / Ubuntu", "deb", [
        "نزّل <code>SmartResCafe-0.1.5.deb</code>.",
        "ثبّته: <code>sudo dpkg -i SmartResCafe-0.1.5.deb</code>",
        "أو افتحه من مدير الملفات وتابع التثبيت.",
    ], None),
]

LICENCE = [
    ("نسخة تجريبية صامتة", "البرنامج بيفتح ويشتغل من غير أي لافتة تجربة، وبعد كده تفعيل بكود."),
    ("كود الجهاز", "افتح البرنامج ثم الإعدادات ثم الترخيص. هتلاقي كود الجهاز، ابعته مع طلب الترخيص."),
    ("الكتابة والتفعيل", "تستلم كود بالشكل XXXX-XXXX-XXXX-XXXX، تكتبه في نفس الشاشة وتدوس تفعيل."),
    ("مربوط بالجهاز", "الترخيص مربوط بكود الجهاز. تقدر تنقله من شاشة الترخيص لو غيّرت الجهاز."),
]

FAQ = [
    ("البرنامج محتاج إنترنت؟", "لا. البرنامج بيشتغل بالكامل على جهازك: الطاولات، الكاشير، المطبخ، المخزون، التقارير، والطباعة. الإنترنت مطلوب مرة واحدة وقت التفعيل، واختياري للمتابعة من الموبايل وللمساعد."),
    ("بياناتي فين؟", "على جهازك، في قاعدة بيانات جوه البرنامج. مفيش سيرفر بياخد بياناتك، وتقدر تاخد نسخة احتياطية من الإعدادات وتسترجعها على جهاز تاني."),
    ("كام جهاز يشتغلوا مع بعض؟", "خمسة أجهزة على نفس المحل بترخيص واحد، وبيانات واحدة بينهم على الشبكة المحلية."),
    ("لو غيّرت الجهاز؟", "الترخيص مربوط بكود الجهاز. من شاشة الترخيص دوس «انقل الترخيص» وبيتحرر المقعد، وتفعّله على الجهاز الجديد."),
    ("الطابعة بتطبع عربي؟", "أيوه، بطريقتين: ترميز الصفحة 1256 على الطابعات اللي بتدعمه، أو طباعة صورة تشتغل على أي طابعة. الورق 80 مم أو 58 مم."),
    ("فيه نسخة تجريبية؟", "أيوه، تجربة صامتة من غير أي لافتة جوه البرنامج. بعدها التفعيل بكود، والشاشة بتقول «الترخيص ساري حتى …»."),
    ("التحديث بيضيّع البيانات؟", "لا. بتنزّل نفس ملف التثبيت وتثبّته فوق القديم، وقاعدة البيانات بتفضل مكانها."),
]


def faq_html():
    return "".join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q, a in FAQ)


CSS_EXTRA_A = """
.guide-all{margin-top:32px;border-top:1px solid var(--rule)}
.guide{border-bottom:1px solid var(--rule);padding:12px 0}
.guide summary{display:flex;gap:12px;align-items:baseline;cursor:pointer;font-size:16px;font-weight:500;list-style:none}
.guide summary::-webkit-details-marker{display:none}
.guide .num{color:var(--accent);font-size:13px;min-width:22px}
.guide-body p{margin:10px 0;color:var(--ink-2);font-size:15px;line-height:1.75}
.guide-body img{max-width:760px;width:100%;border:1px solid var(--rule);background:#fff;padding:6px;display:block;margin-bottom:12px}

.steps-grid{columns:2;column-gap:64px}
.step{padding:26px 0;border-top:1px solid var(--rule);break-inside:avoid}
.step h3{margin:0 0 10px;font-size:17.5px;font-weight:600;display:flex;align-items:center;gap:10px}
.step h3 span{font-size:12.5px;font-weight:400;color:var(--ink-2);border:1px solid var(--rule);padding:2px 8px;border-radius:3px}
.step ol{margin:0;padding-inline-start:18px;color:var(--ink-2);font-size:15px;line-height:1.9}
.step code{font-size:13px;background:#F1EBDF;padding:1px 6px;border-radius:3px;direction:ltr;display:inline-block}
.warn{margin-top:12px;border-inline-start:2px solid var(--accent);padding:8px 12px;font-size:13.5px;color:var(--ink-2);background:#F6F1E7}
.warn code{font-size:12.5px;direction:ltr;display:inline-block}
.lic{display:grid;grid-template-columns:1fr 1fr;column-gap:64px;margin-top:8px}
.lic-item{padding:22px 0;border-top:1px solid var(--rule)}
.lic-item b{display:block;font-size:16px;margin-bottom:4px}
.lic-item p{margin:0;color:var(--ink-2);font-size:15px;line-height:1.75}
.codebox{margin-top:24px;border:1px solid var(--rule);background:#fff;padding:18px 20px;font-size:15px;direction:ltr;text-align:left;letter-spacing:.16em}
"""

CSS_EXTRA_B = """
.screens{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:8px}
.screens figure{margin:0;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--panel)}
.screens img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top center}
.screens figcaption{padding:10px 12px;font-size:13px;color:var(--dim)}
.faq{margin-top:8px;border-top:1px solid var(--line)}
.faq details{border-bottom:1px solid var(--line);padding:18px 0}
.faq summary{cursor:pointer;font-size:16.5px;font-weight:600;list-style:none;display:flex;justify-content:space-between;gap:16px}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";color:var(--accent);font-weight:400}
.faq details[open] summary::after{content:"–"}
.faq p{margin:10px 0 0;color:var(--dim);font-size:15px;line-height:1.8;max-width:76ch}

.guide{border-top:1px solid var(--line);padding:14px 0}
.guide summary{display:flex;gap:12px;align-items:baseline;cursor:pointer;font-size:16px;font-weight:600;list-style:none}
.guide summary::-webkit-details-marker{display:none}
.guide .num{color:var(--accent);font-size:13px;min-width:22px}
.guide-body p{margin:10px 0;color:var(--dim);font-size:14.5px;line-height:1.75}
.guide-body img{max-width:760px;width:100%;border:1px solid var(--line);border-radius:10px;display:block;margin-bottom:12px}

.steps-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
.step{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:24px}
.step h3{margin:0 0 12px;font-size:16.5px;font-weight:600;display:flex;align-items:center;gap:10px}
.step h3 span{font-size:12px;font-weight:400;color:var(--dim);border:1px solid var(--line);padding:2px 8px;border-radius:999px}
.step ol{margin:0;padding-inline-start:18px;color:var(--dim);font-size:14.5px;line-height:1.9}
.step code{font-size:12.5px;background:#0B0F14;border:1px solid var(--line);padding:1px 6px;border-radius:5px;direction:ltr;display:inline-block;color:var(--text)}
.warn{margin-top:12px;border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:13px;color:var(--dim)}
.warn code{font-size:12px;direction:ltr;display:inline-block}
.lic{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;margin-top:8px}
.lic-item{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:22px}
.lic-item b{display:block;font-size:16px;margin-bottom:6px}
.lic-item p{margin:0;color:var(--dim);font-size:14.5px;line-height:1.75}
.codebox{margin-top:22px;border:1px dashed var(--line);border-radius:10px;padding:16px 18px;font-size:15px;direction:ltr;text-align:left;letter-spacing:.16em;color:var(--accent)}
"""

CSS_EXTRA_C = """
.steps-grid{columns:2;column-gap:72px}
.step{padding:22px 0;border-bottom:1px solid var(--rule);break-inside:avoid}
.step h3{margin:0 0 8px;font-size:17px;font-weight:700;display:flex;align-items:baseline;gap:10px}
.step h3 span{font-size:12.5px;font-weight:400;color:var(--ink-2)}
.step ol{margin:0;padding-inline-start:18px;color:var(--ink-2);font-size:14.5px;line-height:1.85}
.step code{font-size:12.5px;background:#F4F4F4;padding:1px 6px;border-radius:2px;direction:ltr;display:inline-block}
.warn{margin-top:10px;font-size:13px;color:var(--ink-2);border-inline-start:2px solid var(--green);padding-inline-start:10px}
.warn code{font-size:12px;direction:ltr;display:inline-block}
.lic{display:grid;grid-template-columns:1fr 1fr;column-gap:72px}
.lic-item{padding:20px 0;border-bottom:1px solid var(--rule)}
.lic-item b{display:block;font-size:16px;margin-bottom:4px}
.lic-item p{margin:0;color:var(--ink-2);font-size:14.5px;line-height:1.75}
.codebox{margin-top:22px;border:1px solid var(--rule);padding:16px 18px;font-size:15px;direction:ltr;text-align:left;letter-spacing:.16em;color:var(--green)}
"""


def steps_html():
    out = []
    for title, tag, items, warn in STEPS:
        lis = "".join(f"<li>{i}</li>" for i in items)
        w = f'<div class="warn">{warn}</div>' if warn else ""
        out.append(f'<div class="step"><h3>{title}<span>{tag}</span></h3><ol>{lis}</ol>{w}</div>')
    return "".join(out)


def licence_html():
    return "".join(f'<div class="lic-item"><b>{t}</b><p>{d}</p></div>' for t, d in LICENCE)


def downloads_a():
    out = []
    for plat, fname, size, arch in DOWNLOADS:
        out.append(f"""<a class="trow" href="/download/{fname}"><span class="plat">{plat} <span style="color:var(--ink-2);font-size:13px">{arch}</span></span>
          <span class="file">{fname}</span><span class="size">{size}</span><span class="go">{icon('download', 18)}</span></a>""")
    return "".join(out)


def downloads_b():
    out = []
    for i, (plat, fname, size, arch) in enumerate(DOWNLOADS):
        cls = "file primary" if i == 0 else "file"
        out.append(f"""<a class="{cls}" href="/download/{fname}">
          <div class="os"><span>{plat}</span><span style="font-size:12px;opacity:.7">{arch}</span></div>
          <div class="nm">{fname}</div><div class="sz"><span>{size}</span>{icon('download', 18)}</div></a>""")
    return "".join(out)


def downloads_c():
    out = []
    for plat, fname, size, arch in DOWNLOADS:
        out.append(f"""<a class="dl-row" href="/download/{fname}"><span class="p">{plat}<small>{arch}</small></span>
          <span class="f">{fname}</span><span class="s">{size}</span><span class="c">{icon('arrow', 20)}</span></a>""")
    return "".join(out)


def page_a_full():
    rows = []
    for i, f in enumerate(FEATURES[:8]):
        rows.append(f"""<div class="row"><div class="n">{f['n']:02d}</div><div>
          <div class="row-head">{icon(ICON_NAMES[i % len(ICON_NAMES)], 20)}<h3>{f['title']}</h3></div>
          <p>{f['what']}</p></div></div>""")
    guide = []
    for f in FEATURES:
        guide.append(f"""<details class="guide" id="g-{f['id']}"><summary><span class="num">{f['n']}</span><span class="ttl">{f['title']}</span></summary>
          <div class="guide-body"><p>{f['what']}</p>
          <figure><img src="../img/guide/{f['id']}.jpg" alt="{f['title']}" loading="lazy"></figure></div></details>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/plex.css"><style>{ns['CSS_A']}{CSS_EXTRA_A}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="brand">Smart ResCafe <small>كاشير وإدارة كافيه</small></div>
  <nav class="nav">{''.join(f'<a href="#{a}">{t}</a>' for a, t in zip(['program', 'features', 'guide', 'download', 'licence'], nav()))}</nav>
  <a class="cta" href="#download">{icon('download', 18)} حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap hero-grid">
  <div>
    <p class="eyebrow">الإصدار 0.1.5</p>
    <h1>كاشير وإدارة كافيه<br>شغّال من غير إنترنت</h1>
    <p class="lede">أوردرات، طاولات، شاشة مطبخ، منيو بتكلفة حقيقية، مخزون، ورديات، ودرج، وتقارير، وطابعة عربية سليمة. كل حاجة على جهازك، وبياناتك تفضل عندك.</p>
    <div class="actions"><a class="cta" href="#download">{icon('download', 18)} حمّل الآن</a><a class="link" href="#guide">شوف الشرح</a></div>
    <div class="facts">
      <div class="fact"><b>28</b><span>ميزة جوه البرنامج</span></div>
      <div class="fact"><b>5</b><span>أجهزة على نفس المحل</span></div>
      <div class="fact"><b>0</b><span>اشتراك شهري للمساعد</span></div>
    </div>
  </div>
  <figure class="shot"><img src="../img/guide/tables.jpg" alt="شاشة الطاولات"><figcaption>شاشة الطاولات — صورة من البرنامج</figcaption></figure>
</div></section>

<section class="sec" id="guide"><div class="wrap">
  <div class="sec-head"><div><p class="eyebrow">الشرح</p><h2>كل ميزة، وصورة من الشاشة</h2></div>
  <p>شرح قصير لكل حاجة في البرنامج، مع صورة من الشاشة الحقيقية.</p></div>
  <div class="rows">{''.join(rows)}</div>
  <div class="guide-all" style="margin-top:40px">{''.join(guide)}</div>
</div></section>

<section class="dl" id="download"><div class="wrap">
  <p class="eyebrow">التحميل</p><h2>نزّل النسخة اللي تناسب جهازك</h2>
  <p>خمس ملفات للإصدار 0.1.5.</p>
  <div class="table">{downloads_a()}</div>
</div></section>

<section class="sec" id="install"><div class="wrap">
  <div class="sec-head"><div><p class="eyebrow">التثبيت</p><h2>خطوات التثبيت</h2></div><p>دقيقتين وتكون شغّالة.</p></div>
  <div class="steps-grid">{steps_html()}</div>
</div></section>

<section class="sec" id="licence"><div class="wrap">
  <div class="sec-head"><div><p class="eyebrow">الترخيص</p><h2>الترخيص والتفعيل</h2></div><p>نسخة تجريبية صامتة، وبعد كده تفعيل بكود.</p></div>
  <div class="lic">{licence_html()}</div>
  <div class="codebox">XXXX-XXXX-XXXX-XXXX</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <div><div class="brand">Smart ResCafe <small>كاشير وإدارة كافيه</small></div>
    <p style="margin-top:10px">برنامج كاشير وإدارة كافيه، بيشتغل على جهازك من غير إنترنت.</p></div>
  <div style="text-align:left"><p>للاستفسار والتفعيل</p><span class="tel">{PHONE}</span></div>
</div></footer>
</body></html>"""


def page_b_full():
    cards = []
    for i, f in enumerate(FEATURES[:6]):
        cards.append(f"""<article class="card"><div class="tile">{icon(ICON_NAMES[i % len(ICON_NAMES)], 22)}</div>
          <h3>{f['title']}</h3><p>{f['what']}</p></article>""")
    guide = []
    for f in FEATURES:
        guide.append(f"""<details class="guide" id="g-{f['id']}"><summary><span class="num">{f['n']}</span><span class="ttl">{f['title']}</span></summary>
          <div class="guide-body"><p>{f['what']}</p><img src="../img/guide/{f['id']}.jpg" alt="{f['title']}" loading="lazy"></div></details>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/cairo.css"><style>{ns['CSS_B']}{CSS_EXTRA_B}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="logo"><span class="mark">SR</span> Smart ResCafe</div>
  <nav class="nav">{''.join(f'<a href="#{a}">{t}</a>' for a, t in zip(['program', 'features', 'guide', 'download', 'licence'], nav()))}</nav>
  <a class="btn solid" href="#download">{icon('download', 18)} حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap">
  <div class="hero-top">
    <div>
      <span class="tag"><i></i> الإصدار 0.1.5 — شغّال من غير إنترنت</span>
      <h1>الكاشير اللي بيشغّل الكافيه من أول أوردر لحد تقفيل الوردية</h1>
      <p class="lede">طاولات، منيو بتكلفة حقيقية، شاشة مطبخ، مخزون، ورديات، ودرج، وطابعة عربية. كله على جهازك، وبياناتك عندك.</p>
      <div class="actions"><a class="btn solid" href="#download">{icon('download', 18)} حمّل الآن</a><a class="btn ghost" href="#guide">شوف الشرح</a></div>
    </div>
    <div class="device"><img src="../img/guide/pos.jpg" alt="شاشة الكاشير"></div>
  </div>
  <div class="strip">
    <div><b>28</b><span>ميزة جوه البرنامج</span></div>
    <div><b>5</b><span>أجهزة على نفس المحل</span></div>
    <div><b>30</b><span>رسالة للمساعد كل يوم</span></div>
  </div>
</div></section>

<section class="sec" id="guide"><div class="wrap">
  <div class="sec-head"><p class="kicker">الشرح</p><h2>كل ميزة وصورتها</h2>
    <p>شرح قصير لكل حاجة، مع صورة من الشاشة الحقيقية.</p></div>
  <div class="cards">{''.join(cards)}</div>
  <div style="margin-top:26px">{''.join(guide)}</div>
</div></section>

<section class="sec" id="screens"><div class="wrap">
  <div class="sec-head"><p class="kicker">الشاشات</p><h2>شوف البرنامج قبل ما تنزّله</h2>
    <p>صور حقيقية من النسخة اللي هتنزّلها، مش رسومات.</p></div>
  <div class="screens">
    <figure><img src="../img/guide/tables.jpg" alt="الطاولات"><figcaption>الطاولات</figcaption></figure>
    <figure><img src="../img/guide/pos.jpg" alt="الكاشير"><figcaption>الكاشير</figcaption></figure>
    <figure><img src="../img/guide/kitchen.jpg" alt="المطبخ"><figcaption>المطبخ</figcaption></figure>
    <figure><img src="../img/guide/reports.jpg" alt="التقارير"><figcaption>التقارير</figcaption></figure>
  </div>
</div></section>

<section class="sec alt" id="download"><div class="wrap">
  <div class="sec-head"><p class="kicker">التحميل</p><h2>نزّل النسخة اللي تناسب جهازك</h2>
    <p>خمس ملفات للإصدار 0.1.5. التثبيت دقيقتين.</p></div>
  <div class="grid5">{downloads_b()}</div>
</div></section>

<section class="sec" id="install"><div class="wrap">
  <div class="sec-head"><p class="kicker">التثبيت</p><h2>خطوات التثبيت</h2><p>دقيقتين وتكون شغّالة.</p></div>
  <div class="steps-grid">{steps_html()}</div>
</div></section>

<section class="sec alt" id="licence"><div class="wrap">
  <div class="sec-head"><p class="kicker">الترخيص</p><h2>الترخيص والتفعيل</h2><p>نسخة تجريبية صامتة، وبعد كده تفعيل بكود.</p></div>
  <div class="lic">{licence_html()}</div>
  <div class="codebox">XXXX-XXXX-XXXX-XXXX</div>
</div></section>

<section class="sec" id="faq"><div class="wrap">
  <div class="sec-head"><p class="kicker">الأسئلة</p><h2>أسئلة بتتكرر</h2><p>لو سؤالك مش هنا، كلّمنا على الرقم اللي تحت.</p></div>
  <div class="faq">{faq_html()}</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <span>Smart ResCafe — كاشير وإدارة كافيه</span>
  <span>للتفعيل والاستفسار <span class="tel">{PHONE}</span></span>
</div></footer>
</body></html>"""


def page_c_full():
    items = []
    for f in FEATURES:
        items.append(f"""<div class="item"><div class="line"><h3>{f['title']}</h3><span class="dots"></span>
          <span class="n">{f['n']:02d}</span></div><p>{f['what']}</p></div>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/tajawal.css"><style>{ns['CSS_C']}{CSS_EXTRA_C}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="brand">Smart ResCafe <span>كاشير وإدارة كافيه</span></div>
  <nav class="nav">{''.join(f'<a href="#{a}">{t}</a>' for a, t in zip(['program', 'features', 'guide', 'download', 'licence'], nav()))}</nav>
  <a class="cta" href="#download">حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap">
  <p class="kicker">الإصدار 0.1.5</p>
  <h1>كاشير وإدارة كافيه<br>شغّال <em>من غير إنترنت</em></h1>
  <div class="hero-row">
    <p class="lede">أوردرات، طاولات، شاشة مطبخ، منيو بتكلفة حقيقية، مخزون، ورديات، ودرج، وتقارير، وطابعة عربية سليمة. كل حاجة على جهازك، وبياناتك تفضل عندك.</p>
    <div class="actions"><a class="btn" href="#download">حمّل الآن {icon('download', 18)}</a><a class="btn-line" href="#guide">شوف الشرح</a></div>
  </div>
  <div class="facts">
    <div><b>28 ميزة</b><span>من الطاولات لتقفيل الوردية</span></div>
    <div><b>5 أجهزة</b><span>على نفس المحل، وبيانات واحدة</span></div>
    <div><b>بدون اشتراك</b><span>الترخيص على الجهاز</span></div>
  </div>
</div></section>

<section class="sec" id="guide"><div class="wrap">
  <div class="sec-head"><h2>كل ميزة في البرنامج</h2><p>شرح قصير لكل حاجة، وصورة من الشاشة الحقيقية.</p></div>
  <div class="menu">{''.join(items)}</div>
</div></section>

<section class="dl" id="download"><div class="wrap">
  <div class="sec-head"><h2>التحميل</h2><p>خمس ملفات للإصدار 0.1.5.</p></div>
  <div class="dl-table">{downloads_c()}</div>
</div></section>

<section class="sec" id="install"><div class="wrap">
  <div class="sec-head"><h2>خطوات التثبيت</h2><p>دقيقتين وتكون شغّالة.</p></div>
  <div class="steps-grid">{steps_html()}</div>
</div></section>

<section class="sec" id="licence"><div class="wrap">
  <div class="sec-head"><h2>الترخيص والتفعيل</h2><p>نسخة تجريبية صامتة، وبعد كده تفعيل بكود.</p></div>
  <div class="lic">{licence_html()}</div>
  <div class="codebox">XXXX-XXXX-XXXX-XXXX</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <p>Smart ResCafe — برنامج كاشير وإدارة كافيه، بيشتغل على جهازك من غير إنترنت.<br>للتفعيل والاستفسار</p>
  <span class="tel">{PHONE}</span>
</div></footer>
</body></html>"""


def main():
    (OUT / "img").mkdir(parents=True, exist_ok=True)
    import shutil
    shutil.copytree(ROOT / "site" / "img", OUT / "img", dirs_exist_ok=True)
    for name, html in (("a", page_a_full()), ("b", page_b_full()), ("c", page_c_full())):
        d = OUT / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(html, encoding="utf-8")
        print("wrote", d / "index.html", len(html), "bytes")


if __name__ == "__main__":
    main()
