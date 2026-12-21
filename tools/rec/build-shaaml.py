import json, html, pathlib
F = json.load(open('/tmp/features.json'))
OUT = pathlib.Path('site-new/index.html')

ICONS = {
 'tables':'<rect x="3" y="4" width="7" height="6" rx="1.4"/><rect x="14" y="4" width="7" height="6" rx="1.4"/><rect x="3" y="14" width="7" height="6" rx="1.4"/><rect x="14" y="14" width="7" height="6" rx="1.4"/>',
 'pos':'<circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17.5" cy="19.5" r="1.4"/><path d="M3 4h2.4l2.1 10.2h10.9L20.5 7H6.2"/>',
 'orders':'<path d="M7 3h10v18l-5-2.5L7 21z"/><path d="M10 8h4M10 12h4"/>',
 'menu':'<path d="M5 5h14M5 10h14M5 15h9"/><circle cx="18" cy="17.5" r="2.4"/>',
 'kitchen':'<path d="M7 11a3.6 3.6 0 1 1 1-7 3.6 3.6 0 0 1 8 0 3.6 3.6 0 1 1 1 7z"/><path d="M7 11v7h10v-7"/><path d="M9.5 18.5h5"/>',
 'stock':'<path d="M3.5 8L12 4l8.5 4v8L12 20l-8.5-4z"/><path d="M3.5 8L12 12l8.5-4M12 12v8"/>',
 'recipe':'<path d="M8 3h8v5a4 4 0 0 1-8 0z"/><path d="M12 12v5"/><rect x="7" y="17" width="10" height="4" rx="1.2"/>',
 'purchases':'<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 16h4"/>',
 'profit':'<path d="M4 18l5-6 4 3 6-8"/><path d="M15 7h4v4"/>',
 'reports':'<path d="M4 20V5M4 20h16"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="14" width="3" height="4"/>',
 'invoices':'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',
 'callcenter':'<path d="M6 3h3l1.6 4-2 1.4a11 11 0 0 0 5 5L15 11l4 1.6V16a2 2 0 0 1-2.2 2A15 15 0 0 1 4 5.2 2 2 0 0 1 6 3z"/>',
 'customers':'<circle cx="9" cy="9" r="3.2"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><circle cx="17.5" cy="10.5" r="2.2"/><path d="M15 20a4.6 4.6 0 0 1 6.2-3"/>',
 'reservations':'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M9 14h3v3"/>',
 'delivery':'<rect x="2.5" y="8" width="11" height="8" rx="1.4"/><path d="M13.5 11h4l3 3v2h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17.5" cy="18" r="1.6"/>',
 'staff':'<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>',
 'roles':'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M8.5 12h7"/>',
 'audit':'<path d="M12 3l7 3v5.6c0 4.4-2.9 7.4-7 8.9-4.1-1.5-7-4.5-7-8.9V6z"/><path d="M9.2 12l2 2 3.6-3.8"/>',
 'edit':'<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M14.5 5.5l4 4"/>',
 'settings':'<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.4M12 18.6V21M4.2 7.5l2 1.2M17.8 15.3l2 1.2M4.2 16.5l2-1.2M17.8 8.7l2-1.2"/>',
 'branches':'<circle cx="6" cy="7" r="2.4"/><circle cx="18" cy="7" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M8.2 8.2L11 16M15.8 8.2L13 16M8.4 7h7.2"/>',
 'online':'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 4 5.3 4 8.5s-1.4 6.1-4 8.5c-2.6-2.4-4-5.3-4-8.5s1.4-6.1 4-8.5z"/>',
 'tracking':'<path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
 'assistant':'<path d="M12 3l1.8 4.6L18.5 9.4 13.8 11.2 12 15.8l-1.8-4.6L5.5 9.4l4.7-1.8z"/><path d="M18 16l.9 2.2 2.1.8-2.1.9L18 22l-.9-2.1-2.1-.9 2.1-.8z"/>',
 'dashboard':'<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9h17"/><path d="M8 13h3M8 16.5h6"/>',
 'devices':'<rect x="3" y="5" width="12" height="9" rx="1.6"/><rect x="16.5" y="9" width="4.5" height="10" rx="1.4"/><path d="M7 18h5"/>',
 'receipt':'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h4"/>',
 'license':'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/><circle cx="17" cy="14" r="1.4"/>',
}

KEY = {'tables':'grid','pos':'cart','orders':'doc','kitchen':'chef','menu':'receipt','stock':'box','profit':'chart','reports':'chart',
       'customers':'users','callcenter':'phone','reservations':'clock','delivery':'box','staff':'users','roles':'shield',
       'audit':'shield','settings':'grid','printers':'doc','receipt-designer':'receipt','devices':'grid','license':'tag',
       'purchases':'doc','suppliers':'box','shifts':'clock','branches':'grid','online':'phone','remote':'phone','assistant':'shield','backup':'box'}

def icon(fid):
    body = ICONS.get(fid, ICONS['tables'])
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'

cards = '\n'.join(f'''      <article class="card">
        <span class="ico">{icon(f["id"])}</span>
        <h3>{html.escape(f["title"])}</h3>
        <p>{html.escape(f["what"])}</p>
      </article>''' for f in F)

FAQS = [
 ('إيه اللي البرنامج بيعمله بالظبط؟','كافيه كامل على جهاز واحد: طاولات وكاشير ومطبخ ومنيو ومخزون ومشتريات وعملاء وتوصيل وحجوزات وتقارير وورديات، وكله محفوظ على جهازك.'),
 ('محتاج إنترنت؟','لأ. البرنامج بيشتغل على جهاز الكافيه من غير إنترنت. النت بيتحتاج بس للطلبات الأونلاين وللوحة الموبايل.'),
 ('بيشتغل على كام جهاز؟','جهاز واحد أساسي، وأجهزة تانية على نفس الشبكة، والموبايل بيتابع من بره بكود ربط.'),
 ('الطابعة الحراري بتشتغل معاه؟','أي طابعة حرارية على الشبكة، وبيطبع عربي بنظامين: صفحة الكود ١٢٥٦ أو صورة، حسب الطابعة.'),
 ('أقدر أعدّل أي حاجة؟','أي صنف أو طاولة أو عميل أو موظف بيتعدل من شاشته، وكليك يمين على أي عنصر بيفتح كل أوامره.'),
 ('فين بياناتي؟','على جهاز الكافيه نفسه. مفيش سيرفر بيخزن بياناتك.'),
 ('ينفع أرجّع نسخة احتياطية؟','آه، نسخة واحدة بترجّع كل حاجة، ولو اتحطت على جهاز تاني بيفضل محتاج تفعيل.'),
]

faq = '\n'.join(f'''      <details class="faq"><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>''' for q, a in FAQS)

FILES = [('Windows 10 / 11','SmartResCafe-Setup-0.1.5.exe','٦٤ بت، ٨٥ ميجا'),
         ('Apple Silicon','SmartResCafe-0.1.5-arm64.dmg','M1 و M2 و M3، ٩٩ ميجا'),
         ('Intel Mac','SmartResCafe-0.1.5-x64.dmg','ماك إنتل، ١٠٣ ميجا'),
         ('AppImage','SmartResCafe-0.1.5.AppImage','أي توزيعة لينكس، ١٠٧ ميجا'),
         ('Debian / Ubuntu','SmartResCafe-0.1.5.deb','٦٤ بت، ٨٩ ميجا')]
dl = '\n'.join(f'''        <a class="dlrow" href="/download/{html.escape(fn)}">
          <span class="dlname">{html.escape(os_name)}</span>
          <span class="dlfile"><bdi dir="ltr">{html.escape(fn)}</bdi></span>
          <span class="dlnote">{html.escape(note)}</span>
          <span class="dlgo">تحميل</span>
        </a>''' for os_name, fn, note in FILES)

HTML = f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Smart ResCafe — نظام إدارة كافيه</title>
<link rel="stylesheet" href="fonts/almarai.css">
<style>
  :root{{
    --bg:#fafafa; --card:#fff; --line:#ececec; --ink:#18181b; --dim:#6b7280;
    --accent:#FFC21A; --accent-ink:#231a00; --dark:#111114;
    --r:18px; --w:1200px;
  }}
  *{{box-sizing:border-box}}
  html,body{{margin:0;background:var(--bg);color:var(--ink);font-family:Almarai,system-ui,sans-serif}}
  a{{color:inherit;text-decoration:none}}
  .wrap{{max-width:var(--w);margin:0 auto;padding:0 24px}}
  /* top bar */
  .top{{position:sticky;top:0;z-index:20;background:rgba(250,250,250,.9);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}}
  .topin{{display:flex;align-items:center;gap:28px;height:68px}}
  .brand{{display:flex;align-items:center;gap:10px;font-weight:800;font-size:17px}}
  .brand i{{width:30px;height:30px;border-radius:9px;background:var(--accent);display:grid;place-items:center;font-style:normal;font-size:14px;color:var(--accent-ink);font-weight:800}}
  .nav{{display:flex;gap:22px;font-size:14.5px;color:#3f3f46}}
  .spacer{{flex:1}}
  .btn{{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 20px;border-radius:12px;font-weight:700;font-size:14.5px;border:1px solid transparent}}
  .btn.solid{{background:var(--accent);color:var(--accent-ink)}}
  .btn.ghost{{background:#fff;border-color:var(--line);color:var(--ink)}}
  /* hero */
  .hero{{padding:64px 0 40px;text-align:center}}
  .eyebrow{{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--dim);background:#fff;border:1px solid var(--line);border-radius:999px;padding:6px 14px}}
  .eyebrow b{{width:6px;height:6px;border-radius:50%;background:var(--accent)}}
  h1{{font-size:58px;line-height:1.18;font-weight:800;letter-spacing:-.01em;margin:22px auto 0;max-width:900px}}
  h1 em{{font-style:normal;background:linear-gradient(transparent 62%, var(--accent) 62%);padding:0 4px}}
  .sub{{color:var(--dim);font-size:17px;line-height:1.8;max-width:640px;margin:18px auto 0}}
  .cta{{display:flex;gap:12px;justify-content:center;margin-top:28px}}
  .stage{{margin:44px auto 0;background:#fff;border:1px solid var(--line);border-radius:24px;padding:14px;position:relative}}
  .browser{{border:1px solid var(--line);border-radius:16px;overflow:hidden;background:#0f1220}}
  .bar{{display:flex;gap:6px;padding:10px 12px;background:#fff;border-bottom:1px solid var(--line)}}
  .bar i{{width:9px;height:9px;border-radius:50%;background:#e4e4e7;display:block}}
  .browser img{{display:block;width:100%}}
  .chips{{position:absolute;inset-inline-start:26px;bottom:26px;display:flex;gap:10px}}
  .chip{{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;font-size:13px;color:var(--dim);box-shadow:0 6px 20px rgba(0,0,0,.04)}}
  .chip b{{display:block;color:var(--ink);font-size:16px}}
  /* sections */
  section{{padding:76px 0}}
  .eyebrow.center{{margin:0 auto}}
  h2{{font-size:38px;font-weight:800;margin:16px 0 0;letter-spacing:-.01em;text-align:center}}
  .lead{{color:var(--dim);text-align:center;max-width:620px;margin:14px auto 0;line-height:1.8}}
  .panel{{background:#fff;border:1px solid var(--line);border-radius:24px;padding:18px;margin-top:36px}}
  .video{{aspect-ratio:16/9;border-radius:16px;background:#f4f4f5;display:grid;place-items:center;color:var(--dim);font-size:14px}}
  .video.poster{{background-size:cover;background-position:center;position:relative}}
  .video.poster span{{width:76px;height:76px;background:rgba(255,255,255,.94);border:0;font-size:22px}}
  .video.poster em{{position:absolute;inset-inline-start:18px;bottom:16px;background:rgba(17,17,20,.82);color:#fff;font-style:normal;font-size:13px;padding:7px 12px;border-radius:9px}}
  .video span{{width:64px;height:64px;border-radius:50%;background:#fff;border:1px solid var(--line);display:grid;place-items:center;font-size:20px;color:var(--ink)}}
  .about{{display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:center}}
  .about p{{color:var(--dim);line-height:1.9;font-size:16px}}
  .phones{{display:flex;gap:18px;justify-content:center}}
  .phones img{{width:200px;border-radius:26px;border:1px solid var(--line);background:#fff;padding:8px}}
  .grid3{{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:36px}}
  .card{{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:18px 20px 16px}}
  .ico{{width:34px;height:34px;border-radius:10px;background:#fff7e0;color:#8a6a00;display:grid;place-items:center;border:1px solid #ffe9a8}}
  .ico svg{{width:19px;height:19px}}
  .card h3{{font-size:16.5px;margin:10px 0 4px;font-weight:800}}
  .card p{{margin:0;color:var(--dim);font-size:13.5px;line-height:1.7}}
  .steps{{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-top:36px}}
  .step{{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px}}
  .step b{{display:block;font-size:13px;color:var(--dim);margin-bottom:8px}}
  .step span{{font-size:14.5px;line-height:1.7}}
  .dl{{background:#fff;border:1px solid var(--line);border-radius:20px;overflow:hidden;margin-top:36px}}
  .dlrow{{display:grid;grid-template-columns:1.1fr 1.4fr .9fr auto;gap:16px;align-items:center;padding:16px 20px;border-bottom:1px solid var(--line);font-size:14px}}
  .dlrow:last-child{{border-bottom:0}}
  .dlname{{font-weight:800}}
  .dlfile{{color:var(--dim);font-size:13px;direction:ltr;text-align:start}}
  .dlnote{{color:var(--dim);font-size:13px}}
  .dlgo{{background:var(--accent);color:var(--accent-ink);border-radius:10px;padding:9px 16px;font-weight:800;font-size:13px}}
  .faqwrap{{background:#fff;border:1px solid var(--line);border-radius:22px;padding:8px 24px;margin-top:36px}}
  .faq{{border-bottom:1px solid var(--line);padding:18px 0}}
  .faq:last-child{{border-bottom:0}}
  .faq summary{{cursor:pointer;font-weight:700;font-size:16px;list-style:none}}
  .faq summary::-webkit-details-marker{{display:none}}
  .faq p{{color:var(--dim);line-height:1.9;margin:10px 0 0;font-size:14.5px}}
  footer{{background:var(--dark);color:#e4e4e7;border-radius:26px;margin:0 24px 32px;padding:56px 0}}
  .fin{{max-width:var(--w);margin:0 auto;padding:0 32px;display:grid;grid-template-columns:1.2fr 1fr;gap:40px;align-items:start}}
  .fin h3{{font-size:26px;margin:0 0 12px;color:#fff}}
  .fin p{{color:#a1a1aa;line-height:1.9;margin:0}}
  .fin .num{{font-size:22px;font-weight:800;color:var(--accent);direction:ltr;display:inline-block;margin-top:14px}}
  .footnote{{max-width:var(--w);margin:34px auto 0;padding:0 32px;color:#71717a;font-size:13px;display:flex;justify-content:space-between}}
  @media (max-width:900px){{
    h1{{font-size:34px}} h2{{font-size:26px}} .nav{{display:none}}
    .about{{grid-template-columns:1fr;gap:28px}} .grid3{{grid-template-columns:1fr}} .steps{{grid-template-columns:1fr}}
    .dlrow{{grid-template-columns:1fr auto;gap:6px}} .dlfile,.dlnote{{font-size:12px}}
    .fin{{grid-template-columns:1fr}} .chips{{display:none}} section{{padding:52px 0}}
  }}
</style>
</head>
<body>
<header class="top"><div class="wrap topin">
  <a class="brand" href="#"><i>R</i> Smart ResCafe</a>
  <nav class="nav">
    <a href="#features">المميزات</a><a href="#about">عن البرنامج</a><a href="#install">التركيب</a><a href="#faq">الأسئلة الشائعة</a>
  </nav>
  <span class="spacer"></span>
  <a class="btn ghost" href="#download">تحميل</a>
  <a class="btn solid" href="#download">ابدأ الآن</a>
</div></header>

<section class="hero"><div class="wrap">
  <span class="eyebrow"><b></b> نسخة 0.1.5 — ويندوز · ماك · لينكس</span>
  <h1>الكافيه كله على شاشة واحدة، <em>من أول أوردر لحد تقفيل الوردية</em></h1>
  <p class="sub">طاولات وكاشير ومطبخ ومنيو ومخزون ومشتريات وعملاء وتوصيل وحجوزات وتقارير، شغال على جهاز الكافيه من غير إنترنت.</p>
  <div class="cta"><a class="btn solid" href="#download">حمّل البرنامج</a><a class="btn ghost" href="#features">شوف المميزات</a></div>
  <div class="stage">
    <div class="browser"><div class="bar"><i></i><i></i><i></i></div><img src="img/home.jpg" alt="شاشة البرنامج"></div>
    <div class="chips"><span class="chip"><b>28</b> ميزة جوه البرنامج</span><span class="chip"><b>13</b> طاولة و3 مناطق</span><span class="chip"><b>0</b> سيرفر</span></div>
  </div>
</div></section>

<section><div class="wrap">
  <div class="panel"><div class="video poster" style="background-image:url(img/poster.jpg)"><span>▶</span><em>فيديو البرنامج · ٢:٢٦</em></div></div>
</div></section>

<section id="about"><div class="wrap about">
  <div class="phones"><img src="img/phone.jpg" alt=""><img src="img/remote.jpg" alt=""></div>
  <div>
    <span class="eyebrow"><b></b> نبذة عن البرنامج</span>
    <h2 style="text-align:start">مبني لكافيه بيشتغل كل يوم، مش لشركة كبيرة</h2>
    <p>البرنامج بيبدأ من الطاولة وينتهي بتقرير اليوم: الأوردر بيتفتح، الكاشير بيحسب، المطبخ بيستلم، والمخزون بينقص من الوصفة. كل ده على جهاز واحد، وبياناتك بتفضل عندك.</p>
    <p style="margin-top:14px">لو الكافيه اتقفل، البرنامج بيفتح تاني بنفس البيانات من غير إنترنت، والموبايل بيطمنك على اليوم من بره بكود ربط.</p>
  </div>
</div></section>

<section id="features"><div class="wrap">
  <div style="text-align:center"><span class="eyebrow center"><b></b> المميزات</span></div>
  <h2>ثمانية وعشرين حاجة جوه البرنامج</h2>
  <p class="lead">كل واحدة شاشة كاملة بتحل مشكلة في شغل الكافيه اليومي.</p>
  <div class="grid3">
{cards}
  </div>
</div></section>

<section id="install"><div class="wrap">
  <div style="text-align:center"><span class="eyebrow center"><b></b> التركيب</span></div>
  <h2>من التحميل لأول أوردر في عشر دقايق</h2>
  <div class="steps">
    <div class="step"><b>١</b><span>نزّل الملف اللي يناسب جهازك من تحت.</span></div>
    <div class="step"><b>٢</b><span>ثبّته وافتحه، واسمح له يفتح على الشبكة.</span></div>
    <div class="step"><b>٣</b><span>سمّي الكافيه، وحط الأصناف والطاولات.</span></div>
    <div class="step"><b>٤</b><span>اربط الطابعة الحرارية واطبع فاتورة تجريبية.</span></div>
    <div class="step"><b>٥</b><span>افتح وردية، وابدأ تبيع.</span></div>
  </div>
</div></section>

<section id="download"><div class="wrap">
  <div style="text-align:center"><span class="eyebrow center"><b></b> التحميل</span></div>
  <h2>نزّل نسخة 0.1.5</h2>
  <div class="dl">
{dl}
  </div>
</div></section>

<section id="faq"><div class="wrap">
  <div style="text-align:center"><span class="eyebrow center"><b></b> الأسئلة الشائعة</span></div>
  <h2>أسئلة بتتكرر</h2>
  <div class="faqwrap">
{faq}
  </div>
</div></section>

<footer><div class="fin">
  <div>
    <h3>عايز تجربه على كافيهك؟</h3>
    <p>كلمنا على الرقم ده ونجهزه معاك، من أول الأصناف لحد أول وردية.</p>
    <span class="num">01097860960</span>
  </div>
  <div>
    <p>البرنامج بيشتغل على ويندوز وماك ولينكس، وبياناتك بتفضل على جهازك.</p>
  </div>
</div>
<div class="footnote"><span>Smart ResCafe 0.1.5</span><span>كل الحقوق محفوظة 2026</span></div>
</footer>
</body></html>'''
OUT.write_text(HTML, encoding='utf-8')
print('wrote', OUT, len(HTML))
