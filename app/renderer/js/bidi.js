// Digit runs inside Arabic text.
//
// Arabic lays text out right-to-left, and the bidi algorithm treats a run like
// "0100 555 7788" as several number runs inside an RTL line: the groups come out in the
// opposite order and the phone reads "7788 555 0100". The same happens to a date, an
// invoice number or a price with spaces in it. The fix is to isolate each run and lay it
// out left-to-right, which is what the receipt does and what the audit log and the edit
// history now do too.
//
// Loaded as a plain script in the renderer (window.Bidi) and required by the tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Bidi = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const LRI = '\u2066'; // left-to-right isolate
  const PDI = '\u2069'; // pop directional isolate
  // one or more digit groups: 12, 12.5, 2026-12-20, 10:30, 0100 555 7788
  const RUN = /[0-9]+(?:[.,:\/-][0-9]+)*(?: [0-9]+(?:[.,:\/-][0-9]+)*)*/g;

  function isolate(text) {
    const s = text == null ? '' : String(text);
    if (!/[0-9]/.test(s)) return s;
    return s.replace(RUN, (m) => LRI + m + PDI);
  }

  return { isolate, RUN, LRI, PDI };
}));
