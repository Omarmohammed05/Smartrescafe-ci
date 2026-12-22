// Serves the Smart ResCafe installers from smartrescafe.pages.dev.
// A Pages static asset is capped at 25 MiB, so the installers are streamed from the
// release that holds them and handed to the browser from this domain, with range
// support so a download can resume, and content-disposition so it saves as a file.

const VERSION = 'v0.1.15';
const REPO = 'Omarmohammed05/Smartrescafe-ci';

const FILES = {
  'SmartResCafe-0.1.15-arm64.dmg': 'application/x-apple-diskimage',
  'SmartResCafe-0.1.15-x64.dmg': 'application/x-apple-diskimage',
  'SmartResCafe-Setup-0.1.15.exe': 'application/vnd.microsoft.portable-executable',
  'SmartResCafe-0.1.15.AppImage': 'application/octet-stream',
  'SmartResCafe-0.1.15.deb': 'application/vnd.debian.binary-package',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const name = decodeURIComponent(url.pathname.replace(/^\/download\//, ''));

    if (url.pathname.startsWith('/download/')) {
      if (!FILES[name]) {
        return new Response('الملف مش موجود', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      // The release is in the URL: an asset that was not on the release yet when a browser asked
      // gets a fresh cache key once it is, instead of a 404 held for a day by the edge.
      const origin = `https://github.com/${REPO}/releases/download/${VERSION}/${encodeURIComponent(name)}?rel=${VERSION}&d=3`;
      const range = request.headers.get('range');
      const upstream = await fetch(origin, {
        headers: Object.assign({ 'user-agent': 'SmartResCafe-Site/1.0 (+https://smartrescafe.pages.dev)', accept: 'application/octet-stream' }, range ? { range } : {}),
        redirect: 'follow',
      });
      if (upstream.status !== 200 && upstream.status !== 206) {
        // a failure is never worth remembering
        return new Response('تعذّر تحميل الملف', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
      }
      const headers = new Headers();
      headers.set('content-type', FILES[name]);
      headers.set('content-disposition', `attachment; filename="${name}"`);
      headers.set('accept-ranges', 'bytes');
      headers.set('cache-control', 'public, max-age=3600');
      for (const h of ['content-length', 'content-range', 'etag', 'last-modified']) {
        const v = upstream.headers.get(h);
        if (v) headers.set(h, v);
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    }

    return env.ASSETS.fetch(request);
  },
};
