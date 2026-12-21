#!/usr/bin/env python3
"""Builds the three design directions for the Smart ResCafe page.

Each direction is a self-contained page under site-redesign/<dir>/index.html:
top bar, hero, one feature section, the downloads and a footer. The 28 features,
the five files, the phone number and the no-price rule are identical in all three
so the comparison is about design, not content.
"""
import json
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "site-redesign"
FEATURES = json.load(open("/tmp/features.json"))

PHONE = "01097860960"
DOWNLOADS = [
    ("Windows 10 / 11", "SmartResCafe-Setup-0.1.5.exe", "86 MB", "x64"),
    ("Linux — AppImage", "SmartResCafe-0.1.5.AppImage", "107 MB", "x64"),
    ("Linux — Debian / Ubuntu", "SmartResCafe-0.1.5.deb", "85 MB", "x64"),
    ("macOS — Apple Silicon", "SmartResCafe-0.1.5-arm64.dmg", "99 MB", "M1–M4"),
    ("macOS — Intel", "SmartResCafe-0.1.5-x64.dmg", "103 MB", "Intel"),
]

ICONS = {
    "grid": '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
    "receipt": '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    "kitchen": '<path d="M12 3c2 3 4 5 4 8a4 4 0 0 1-8 0c0-3 2-5 4-8z"/><path d="M6 21h12"/>',
    "box": '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    "chart": '<path d="M4 20V9M10 20V4M16 20v-7M22 20H2"/>',
    "printer": '<path d="M7 9V3h10v6"/><path d="M5 9h14a2 2 0 0 1 2 2v6h-4v4H7v-4H3v-6a2 2 0 0 1 2-2z"/>',
    "users": '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><path d="M17 6a3 3 0 0 1 0 6M18 15c2 .6 3 2.2 3 5"/>',
    "phone": '<path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M10 18h4"/>',
    "clock": '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    "shield": '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    "wifi-off": '<path d="M3 4l18 16"/><path d="M5 10a13 13 0 0 1 4-2M15 8a13 13 0 0 1 4 2"/><path d="M8 14a8 8 0 0 1 3-1.5M13 13a8 8 0 0 1 3 1"/><circle cx="12" cy="18" r="1"/>',
    "download": '<path d="M12 4v11"/><path d="M8 12l4 4 4-4"/><path d="M4 20h16"/>',
    "arrow": '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
    "spark": '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    "table": '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M3 17l2 4M21 17l-2 4"/>',
}

FEATURE_ICONS = ["table", "receipt", "grid", "box", "kitchen", "chart", "spark", "printer"]


def icon(name, size=24, cls=""):
    return (f'<svg class="ic {cls}" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" '
            f'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" '
            f'aria-hidden="true">{ICONS[name]}</svg>')


def nav():
    return ["البرنامج", "المميزات", "الشرح", "التحميل", "الأسئلة"]


# ---------------------------------------------------------------- direction A
CSS_A = """
:root{
  --paper:#FBF8F2; --ink:#16202B; --ink-2:#4A5563; --rule:#DED5C6; --accent:#B4531A; --accent-ink:#8E3F12;
  --max:1180px; --s1:8px; --s2:16px; --s3:24px; --s4:40px; --s5:64px; --s6:96px;
}
*{box-sizing:border-box}
html,body{margin:0}
body{background:var(--paper); color:var(--ink); font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;
  font-size:17px; line-height:1.75; -webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.wrap{max-width:var(--max); margin:0 auto; padding:0 32px}
.ic{flex:none}

/* top bar */
.bar{position:sticky; top:0; z-index:20; background:var(--paper); border-bottom:1px solid var(--rule)}
.bar-in{display:flex; align-items:center; gap:40px; height:68px}
.brand{display:flex; align-items:baseline; gap:10px; font-weight:600; font-size:19px; letter-spacing:-.01em}
.brand small{font-weight:400; font-size:13px; color:var(--ink-2)}
.nav{display:flex; gap:28px; margin-inline-start:auto; font-size:15px; color:var(--ink-2)}
.nav a:hover{color:var(--ink)}
.cta{display:inline-flex; align-items:center; gap:10px; background:var(--accent); color:#fff;
  padding:11px 20px; border-radius:6px; font-size:15px; font-weight:500}
.cta:hover{background:var(--accent-ink)}

/* hero */
.hero{padding:var(--s6) 0 var(--s5); border-bottom:1px solid var(--rule)}
.hero-grid{display:grid; grid-template-columns:1fr 1fr; gap:56px; align-items:center}
.eyebrow{font-size:13px; letter-spacing:.09em; color:var(--accent); font-weight:500; margin:0 0 18px}
h1{font-size:56px; line-height:1.14; letter-spacing:-.015em; font-weight:600; margin:0 0 22px}
.lede{font-size:19px; line-height:1.8; color:var(--ink-2); margin:0 0 32px; max-width:34ch}
.actions{display:flex; align-items:center; gap:24px}
.link{font-size:15px; color:var(--ink); border-bottom:1px solid var(--rule); padding-bottom:2px}
.facts{display:flex; gap:32px; margin-top:44px; padding-top:22px; border-top:1px solid var(--rule)}
.fact b{display:block; font-size:22px; font-weight:600}
.fact span{font-size:13.5px; color:var(--ink-2)}
.shot{border:1px solid var(--rule); background:#fff; padding:10px}
.shot img{display:block; width:100%; height:auto; aspect-ratio:16/10; object-fit:cover; object-position:top center}
.shot figcaption{font-size:13px; color:var(--ink-2); padding:10px 2px 0}

/* features */
.sec{padding:var(--s6) 0; border-bottom:1px solid var(--rule)}
.sec-head{display:flex; align-items:flex-end; justify-content:space-between; gap:48px; margin-bottom:var(--s4)}
h2{font-size:34px; line-height:1.25; letter-spacing:-.01em; font-weight:600; margin:0}
.sec-head p{margin:0; max-width:40ch; color:var(--ink-2); font-size:16px}
.rows{display:grid; grid-template-columns:1fr 1fr; column-gap:64px; grid-auto-rows:1fr}
.row{display:grid; grid-template-columns:44px 1fr; gap:0 16px; padding:20px 0; border-top:1px solid var(--rule); align-items:start; min-height:104px}
.row .n{font-size:14px; color:var(--accent); font-weight:500; padding-top:3px}
.row h3{margin:0 0 4px; font-size:17.5px; font-weight:600}
.row p{margin:0; font-size:15px; color:var(--ink-2); line-height:1.7}
.row .ic{color:var(--accent); margin-top:2px}
.row-head{display:flex; align-items:center; gap:10px}

/* downloads */
.dl{padding:var(--s6) 0; border-bottom:1px solid var(--rule)}
.dl h2{margin-bottom:10px}
.dl > .wrap > p{margin:0 0 40px; color:var(--ink-2)}
.table{border-top:1px solid var(--ink)}
.trow{display:grid; grid-template-columns:1.1fr 1.6fr 90px 40px; gap:16px; align-items:center;
  padding:20px 4px; border-bottom:1px solid var(--rule)}
.trow:hover{background:#F4EFE5}
.trow .plat{font-weight:500}
.trow .file{font-size:14px; color:var(--ink-2); direction:ltr; text-align:left}
.trow .size{font-size:14px; color:var(--ink-2); text-align:left; direction:ltr}
.trow .go{color:var(--accent); display:flex; justify-content:flex-end}

/* footer */
.foot{padding:48px 0 64px}
.foot-in{display:flex; justify-content:space-between; gap:40px; align-items:flex-start}
.foot p{margin:0; font-size:14.5px; color:var(--ink-2); max-width:46ch}
.foot .tel{font-size:19px; font-weight:600; direction:ltr}
"""


def page_a():
    feats = FEATURES[:8]
    rows = []
    for i, f in enumerate(feats):
        rows.append(f"""<div class="row"><div class="n">{f['n']:02d}</div><div>
          <div class="row-head">{icon(FEATURE_ICONS[i % len(FEATURE_ICONS)], 20)}<h3>{f['title']}</h3></div>
          <p>{f['what']}</p></div></div>""")
    dl = []
    for plat, fname, size, arch in DOWNLOADS:
        dl.append(f"""<a class="trow" href="/download/{fname}"><span class="plat">{plat} <span style="color:var(--ink-2);font-size:13px">{arch}</span></span>
          <span class="file">{fname}</span><span class="size">{size}</span><span class="go">{icon('download', 18)}</span></a>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/plex.css"><style>{CSS_A}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="brand">Smart ResCafe <small>كاشير وإدارة كافيه</small></div>
  <nav class="nav">{''.join(f'<a href="#">{x}</a>' for x in nav())}</nav>
  <a class="cta" href="#download">{icon('download', 18)} حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap hero-grid">
  <div>
    <p class="eyebrow">الإصدار 0.1.5</p>
    <h1>كاشير وإدارة كافيه<br>شغّال من غير إنترنت</h1>
    <p class="lede">أوردرات، طاولات، شاشة مطبخ، منيو بتكلفة حقيقية، مخزون، ورديات، ودرج، وتقارير، وطابعة عربية سليمة. كل حاجة على جهازك، وبياناتك تفضل عندك.</p>
    <div class="actions"><a class="cta" href="#download">{icon('download', 18)} حمّل الآن</a>
      <a class="link" href="#guide">شوف الشرح</a></div>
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
</div></section>

<section class="dl" id="download"><div class="wrap">
  <p class="eyebrow">التحميل</p><h2>نزّل النسخة اللي تناسب جهازك</h2>
  <p>اختار نظام التشغيل. الملفات كلها من الإصدار 0.1.5.</p>
  <div class="table">{''.join(dl)}</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <div><div class="brand">Smart ResCafe <small>كاشير وإدارة كافيه</small></div>
    <p style="margin-top:10px">برنامج كاشير وإدارة كافيه، بيشتغل على جهازك من غير إنترنت.</p></div>
  <div style="text-align:left"><p>للاستفسار والتفعيل</p><span class="tel">{PHONE}</span></div>
</div></footer>
</body></html>"""


# ---------------------------------------------------------------- direction B
CSS_B = """
:root{
  --bg:#0B0F14; --panel:#111823; --panel-2:#0E141C; --line:#1E2A38; --text:#E9EDF2; --dim:#93A1B1;
  --accent:#FFC400; --accent-ink:#0B0F14; --max:1200px;
}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg)}
body{color:var(--text); font-family:'Cairo',system-ui,sans-serif; font-size:16px; line-height:1.7; -webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.wrap{max-width:var(--max);margin:0 auto;padding:0 36px}
.ic{flex:none}

.bar{position:sticky;top:0;z-index:20;background:rgba(11,15,20,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.bar-in{display:flex;align-items:center;gap:36px;height:72px}
.logo{display:flex;align-items:center;gap:12px;font-weight:700;font-size:18px}
.logo .mark{width:34px;height:34px;border-radius:9px;background:var(--accent);color:var(--accent-ink);
  display:grid;place-items:center;font-weight:700;font-size:16px}
.nav{display:flex;gap:26px;margin-inline-start:auto;font-size:15px;color:var(--dim)}
.nav a:hover{color:var(--text)}
.btn{display:inline-flex;align-items:center;gap:10px;height:46px;padding:0 22px;border-radius:10px;font-weight:600;font-size:15px}
.btn.solid{background:var(--accent);color:var(--accent-ink)}
.btn.ghost{border:1px solid var(--line);color:var(--text)}

.hero{padding:84px 0 0;background:
  radial-gradient(900px 380px at 78% -10%, rgba(255,196,0,.10), transparent 70%)}
.hero-top{display:grid;grid-template-columns:1.02fr .98fr;gap:56px;align-items:center}
.tag{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:999px;
  padding:6px 14px;font-size:13px;color:var(--dim);margin-bottom:22px}
.tag i{width:6px;height:6px;border-radius:50%;background:var(--accent);display:block}
h1{font-size:56px;line-height:1.12;font-weight:700;margin:0 0 20px;letter-spacing:-.01em}
.lede{color:var(--dim);font-size:17.5px;line-height:1.8;margin:0 0 30px;max-width:36ch}
.actions{display:flex;gap:14px;align-items:center}
.device{border:1px solid var(--line);border-radius:16px;background:var(--panel);padding:12px;position:relative}
.device img{display:block;width:100%;border-radius:10px;aspect-ratio:16/10;object-fit:cover;object-position:top center}
.strip{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);border-top:1px solid var(--line);margin-top:72px}
.strip div{background:var(--bg);padding:26px 0}
.strip b{display:block;font-size:24px;font-weight:700}
.strip span{color:var(--dim);font-size:14px}

.sec{padding:96px 0;border-top:1px solid var(--line);background:var(--panel-2)}
.sec.alt{background:var(--bg)}
.sec-head{max-width:56ch;margin-bottom:44px}
.kicker{color:var(--accent);font-size:13px;font-weight:600;letter-spacing:.04em;margin:0 0 12px}
h2{font-size:38px;line-height:1.22;margin:0 0 12px;font-weight:700}
.sec-head p{margin:0;color:var(--dim)}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:26px 24px}
.card:hover{border-color:#2B3B4F}
.tile{width:42px;height:42px;border-radius:11px;background:rgba(255,196,0,.10);color:var(--accent);
  display:grid;place-items:center;margin-bottom:18px}
.card h3{margin:0 0 8px;font-size:17px;font-weight:600}
.card p{margin:0;color:var(--dim);font-size:14.5px;line-height:1.75}

.dl{padding:96px 0;border-top:1px solid var(--line)}
.grid5{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.file{border:1px solid var(--line);border-radius:14px;background:var(--panel);padding:22px;display:block}
.file:hover{border-color:var(--accent)}
.file .os{display:flex;align-items:center;justify-content:space-between;font-weight:600;margin-bottom:6px}
.file .nm{color:var(--dim);font-size:13px;direction:ltr;text-align:left;margin-bottom:14px;word-break:break-all}
.file .sz{display:flex;align-items:center;justify-content:space-between;color:var(--accent);font-size:14px}
.file.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.file.primary .nm,.file.primary .sz{color:#4A3A00}

.foot{padding:44px 0 64px;border-top:1px solid var(--line)}
.foot-in{display:flex;justify-content:space-between;align-items:center;gap:32px;color:var(--dim);font-size:14px}
.foot .tel{color:var(--text);font-size:18px;font-weight:600;direction:ltr}
"""


def page_b():
    feats = FEATURES[:6]
    cards = []
    for i, f in enumerate(feats):
        cards.append(f"""<article class="card"><div class="tile">{icon(FEATURE_ICONS[i % len(FEATURE_ICONS)], 22)}</div>
          <h3>{f['title']}</h3><p>{f['what']}</p></article>""")
    files = []
    for i, (plat, fname, size, arch) in enumerate(DOWNLOADS):
        cls = "file primary" if i == 0 else "file"
        files.append(f"""<a class="{cls}" href="/download/{fname}">
          <div class="os"><span>{plat}</span><span style="font-size:12px;opacity:.7">{arch}</span></div>
          <div class="nm">{fname}</div><div class="sz"><span>{size}</span>{icon('download', 18)}</div></a>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/cairo.css"><style>{CSS_B}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="logo"><span class="mark">SR</span> Smart ResCafe</div>
  <nav class="nav">{''.join(f'<a href="#">{x}</a>' for x in nav())}</nav>
  <a class="btn solid" href="#download">{icon('download', 18)} حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap">
  <div class="hero-top">
    <div>
      <span class="tag"><i></i> الإصدار 0.1.5 — شغّال من غير إنترنت</span>
      <h1>الكاشير اللي بيشغّل الكافيه من أول أوردر لحد تقفيل الوردية</h1>
      <p class="lede">طاولات، منيو بتكلفة حقيقية، شاشة مطبخ، مخزون، ورديات، ودرج، وطابعة عربية. كله على جهازك، وبياناتك عندك.</p>
      <div class="actions"><a class="btn solid" href="#download">{icon('download', 18)} حمّل الآن</a>
        <a class="btn ghost" href="#guide">شوف الشرح</a></div>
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
    <p>شرح قصير لكل حاجة، مع صورة من الشاشة الحقيقية. دوس على أي ميزة تفتح التفاصيل.</p></div>
  <div class="cards">{''.join(cards)}</div>
</div></section>

<section class="dl" id="download"><div class="wrap">
  <div class="sec-head"><p class="kicker">التحميل</p><h2>نزّل النسخة اللي تناسب جهازك</h2>
    <p>خمس ملفات للإصدار 0.1.5. التثبيت دقيقتين، ومش محتاج نت بعد كده.</p></div>
  <div class="grid5">{''.join(files)}</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <span>Smart ResCafe — كاشير وإدارة كافيه</span>
  <span>للتفعيل والاستفسار <span class="tel">{PHONE}</span></span>
</div></footer>
</body></html>"""


# ---------------------------------------------------------------- direction C
CSS_C = """
:root{
  --white:#fff; --ink:#101010; --ink-2:#6B6B6B; --rule:#E4E4E4; --green:#0B5D3B; --green-2:#08462D;
  --max:1120px;
}
*{box-sizing:border-box}
html,body{margin:0}
body{background:var(--white);color:var(--ink);font-family:'Tajawal',system-ui,sans-serif;font-size:17px;line-height:1.8;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.wrap{max-width:var(--max);margin:0 auto;padding:0 32px}
.ic{flex:none}

.bar{position:sticky;top:0;z-index:20;background:var(--white);border-bottom:1px solid var(--rule)}
.bar-in{display:flex;align-items:center;gap:40px;height:60px}
.brand{font-weight:700;font-size:16px;letter-spacing:.01em}
.brand span{font-weight:400;color:var(--ink-2);font-size:13px;margin-inline-start:10px}
.nav{display:flex;gap:30px;margin-inline-start:auto;font-size:15px;color:var(--ink-2)}
.nav a:hover{color:var(--ink)}
.cta{font-size:15px;font-weight:500;color:var(--green);border-bottom:1.5px solid var(--green);padding-bottom:1px}

.hero{padding:104px 0 72px;border-bottom:1px solid var(--rule)}
.hero .kicker{font-size:13px;letter-spacing:.14em;color:var(--ink-2);margin:0 0 34px;display:flex;align-items:center;gap:14px}
.hero .kicker::before{content:"";display:block;width:56px;height:2px;background:var(--green)}
h1{font-size:80px;line-height:1.04;letter-spacing:-.025em;font-weight:700;margin:0 0 34px;max-width:16ch}
h1 em{font-style:normal;color:var(--green)}
.hero-row{display:flex;gap:64px;align-items:flex-end;justify-content:space-between}
.lede{font-size:19px;line-height:1.85;color:var(--ink-2);margin:0;max-width:44ch}
.actions{display:flex;gap:28px;align-items:center;white-space:nowrap}
.btn{display:inline-flex;align-items:center;gap:10px;height:50px;padding:0 26px;border-radius:2px;
  background:var(--green);color:#fff;font-weight:500;font-size:15.5px}
.btn:hover{background:var(--green-2)}
.btn-line{font-size:15px;border-bottom:1px solid var(--ink);padding-bottom:2px}

.facts{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid var(--rule);margin-top:64px}
.facts div{padding:26px 0}
.facts div+div{border-inline-start:1px solid var(--rule);padding-inline-start:32px}
.facts b{display:block;font-size:15px;font-weight:700}
.facts span{color:var(--ink-2);font-size:14.5px}

.sec{padding:88px 0;border-bottom:1px solid var(--rule)}
.sec-head{display:flex;justify-content:space-between;align-items:baseline;gap:40px;margin-bottom:20px}
h2{font-size:36px;line-height:1.2;letter-spacing:-.015em;margin:0;font-weight:700}
.sec-head p{margin:0;color:var(--ink-2);font-size:15px}
.menu{display:grid;grid-template-columns:1fr 1fr;column-gap:72px;margin-top:36px}
.item{padding:16px 0;border-bottom:1px solid var(--rule)}
.item .line{display:flex;align-items:baseline;gap:10px}
.item h3{margin:0;font-size:18px;font-weight:700;white-space:nowrap}
.item .dots{flex:1;height:1px;border-bottom:1px dotted #C4C4C4;align-self:center;margin:0 10px}
.item .n{font-size:13px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.item p{margin:5px 0 0;color:var(--ink-2);font-size:14.5px;line-height:1.65}

.dl{padding:88px 0;border-bottom:1px solid var(--rule)}
.dl-table{margin-top:34px;border-top:1px solid var(--ink)}
.dl-row{display:grid;grid-template-columns:1.1fr .95fr 84px 28px;gap:18px;align-items:center;
  padding:18px 2px;border-bottom:1px solid var(--rule)}
.dl-row:hover{background:#FAFAFA}
.dl-row .p{font-weight:700}
.dl-row .p small{display:block;font-weight:400;color:var(--ink-2);font-size:13px}
.dl-row .f{font-size:14px;color:var(--ink-2);direction:ltr;text-align:left}
.dl-row .s{font-size:14px;color:var(--ink-2);direction:ltr;text-align:left}
.dl-row .c{display:flex;justify-content:flex-end;color:var(--green)}

.foot{padding:44px 0 72px}
.foot-in{display:flex;justify-content:space-between;align-items:baseline;gap:40px}
.foot p{margin:0;font-size:14.5px;color:var(--ink-2)}
.foot .tel{font-size:22px;font-weight:700;color:var(--ink);direction:ltr}
"""


def page_c():
    items = []
    for f in FEATURES:
        items.append(f"""<div class="item"><div class="line"><h3>{f['title']}</h3><span class="dots"></span>
          <span class="n">{f['n']:02d}</span></div><p>{f['what']}</p></div>""")
    rows = []
    for plat, fname, size, arch in DOWNLOADS:
        rows.append(f"""<a class="dl-row" href="/download/{fname}"><span class="p">{plat}<small>{arch}</small></span>
          <span class="f">{fname}</span><span class="s">{size}</span><span class="c">{icon('arrow', 20)}</span></a>""")
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart ResCafe — كاشير وإدارة كافيه</title>
<link rel="stylesheet" href="../fonts/tajawal.css"><style>{CSS_C}</style></head><body>
<header class="bar"><div class="wrap bar-in">
  <div class="brand">Smart ResCafe <span>كاشير وإدارة كافيه</span></div>
  <nav class="nav">{''.join(f'<a href="#">{x}</a>' for x in nav())}</nav>
  <a class="cta" href="#download">حمّل البرنامج</a>
</div></header>

<section class="hero"><div class="wrap">
  <p class="kicker">الإصدار 0.1.5</p>
  <h1>كاشير وإدارة كافيه<br>شغّال <em>من غير إنترنت</em></h1>
  <div class="hero-row">
    <p class="lede">أوردرات، طاولات، شاشة مطبخ، منيو بتكلفة حقيقية، مخزون، ورديات، ودرج، وتقارير، وطابعة عربية سليمة. كل حاجة على جهازك، وبياناتك تفضل عندك.</p>
    <div class="actions"><a class="btn" href="#download">حمّل الآن {icon('download', 18)}</a>
      <a class="btn-line" href="#guide">شوف الشرح</a></div>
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
  <div class="dl-table">{''.join(rows)}</div>
</div></section>

<footer class="foot"><div class="wrap foot-in">
  <p>Smart ResCafe — برنامج كاشير وإدارة كافيه، بيشتغل على جهازك من غير إنترنت.<br>للتفعيل والاستفسار</p>
  <span class="tel">{PHONE}</span>
</div></footer>
</body></html>"""


def main():
    (OUT / "img").mkdir(parents=True, exist_ok=True)
    src_img = ROOT / "site" / "img"
    shutil.copytree(src_img, OUT / "img", dirs_exist_ok=True)
    for name, html in (("a", page_a()), ("b", page_b()), ("c", page_c())):
        d = OUT / name
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(html, encoding="utf-8")
        print("wrote", d / "index.html", len(html), "bytes")


if __name__ == "__main__":
    main()
