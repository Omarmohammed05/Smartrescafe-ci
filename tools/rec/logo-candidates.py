#!/usr/bin/env python3
"""Builds the three logo candidates and one review sheet for each.

Each candidate is a rounded-square tile in the app's yellow with one white
cup-and-saucer symbol, plus a wordmark set in Cairo. The sheet shows the mark at
512 and at its true 64 px, on a light and on a dark background, with the lockup.
"""
import pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent.parent / "logos"
OUT.mkdir(parents=True, exist_ok=True)

YELLOW = "#FFC400"
DARK = "#0B0F14"
LIGHT = "#F2F2F2"

MARKS = {
    # 1. one continuous line: tapered cup, handle ring, single saucer line
    "c1": """
      <rect width="512" height="512" rx="112" fill="{y}"/>
      <g fill="none" stroke="#fff" stroke-width="30" stroke-linecap="round" stroke-linejoin="round">
        <path d="M150 196h176l-20 104a52 52 0 0 1-51 42h-34a52 52 0 0 1-51-42z"/>
        <path d="M336 232h18a52 52 0 0 1 0 104h-16"/>
        <path d="M132 386h216"/>
      </g>""",
    # 2. solid silhouette cut by one diagonal, saucer as a solid bar
    "c2": """
      <rect width="512" height="512" rx="112" fill="{y}"/>
      <path d="M138 188h236l-26 128a60 60 0 0 1-59 50h-66a60 60 0 0 1-59-50z" fill="#fff"/>
      <g stroke="{y}" stroke-width="26" stroke-linecap="round">
        <path d="M120 248 L392 208"/>
      </g>
      <circle cx="392" cy="292" r="46" fill="none" stroke="#fff" stroke-width="26"/>
      <rect x="128" y="392" width="256" height="30" rx="15" fill="#fff"/>""",
    # 3. geometric: half-disc bowl, square handle, one drop above
    "c3": """
      <rect width="512" height="512" rx="112" fill="{y}"/>
      <path d="M142 252h228a114 114 0 0 1-228 0z" fill="#fff"/>
      <rect x="378" y="262" width="26" height="86" rx="13" fill="#fff"/>
      <rect x="128" y="396" width="256" height="28" rx="14" fill="#fff"/>
      <circle cx="256" cy="182" r="20" fill="#fff"/>""",
}


def sheet(name, title, note):
    mark = MARKS[name].replace("{y}", YELLOW)
    svg = f'<svg viewBox="0 0 512 512" width="{{w}}" height="{{w}}" xmlns="http://www.w3.org/2000/svg">{mark}</svg>'
    return f"""<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>{title}</title>
<link rel="stylesheet" href="fonts/cairo.css">
<style>
  *{{box-sizing:border-box}} body{{margin:0;font-family:'Cairo',sans-serif;background:#fff;color:#101010}}
  .head{{padding:34px 48px 18px}}
  .head h1{{margin:0;font-size:26px;font-weight:700}}
  .head p{{margin:6px 0 0;font-size:15px;color:#6B6B6B}}
  .row{{display:flex;gap:40px;padding:40px 48px;align-items:center}}
  .light{{background:{LIGHT}}} .dark{{background:{DARK};color:#fff}}
  .cell{{display:flex;flex-direction:column;align-items:center;gap:10px}}
  .cap{{font-size:12.5px;color:#7A7A7A}} .dark .cap{{color:#8C97A5}}
  .lock{{display:flex;align-items:center;gap:14px;margin-inline-start:auto}}
  .word{{font-weight:700;font-size:34px;letter-spacing:-.02em}}
  .word small{{display:block;font-weight:400;font-size:13px;letter-spacing:0;opacity:.6}}
</style></head><body>
  <div class="head"><h1>{title}</h1><p>{note}</p></div>

  <div class="row light">
    <div class="cell">{svg.format(w=512)}<span class="cap">512 px</span></div>
    <div class="cell">{svg.format(w=64)}<span class="cap">64 px</span></div>
    <div class="lock">{svg.format(w=56)}<div class="word">Smart ResCafe<small>كاشير وإدارة كافيه</small></div></div>
  </div>

  <div class="row dark">
    <div class="cell">{svg.format(w=512)}<span class="cap">512 px</span></div>
    <div class="cell">{svg.format(w=64)}<span class="cap">64 px</span></div>
    <div class="lock">{svg.format(w=56)}<div class="word">Smart ResCafe<small>كاشير وإدارة كافيه</small></div></div>
  </div>
</body></html>"""


TITLES = {
    "c1": ("١ — كوب بخط واحد", "حرف واحد متصل: كوب مستقيم بحلقة مقبض وخط صينية واحد. أهدأ التلاتة وأقربها لشكل أيقونة نظام."),
    "c2": ("٢ — كوب مقسوم", "سيلويت ممتلئ يقطعه خط مائل واحد، والصينية شريط ممتلئ. أقوى التلاتة في الحجم الصغير."),
    "c3": ("٣ — كوب هندسي", "نص دايرة على خط، مقبض مستطيل، ونقطة فوق. أكثر واحد فيه شخصية، وأقل واحد في التفاصيل."),
}

for name, (title, note) in TITLES.items():
    p = OUT / f"sheet-{name}.html"
    p.write_text(sheet(name, title, note), encoding="utf-8")
    print("wrote", p)
