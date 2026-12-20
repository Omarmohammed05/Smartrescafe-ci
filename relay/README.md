# سيرفر التراخيص (licence relay)

عامل Cloudflare واحد + قاعدة D1 + صفحة إدارة. الجهاز بيسأل السيرفر بكوده، صاحب المحل بيوافق
من الصفحة، وبعد كده كل مرة الجهاز يسأل بيرجع له ملف ترخيص موقّع بنفس مفتاح البرنامج،
والمدة بتتجدد لوحدها. ملف الترخيص اليدوي (offline) شغال زي ما هو كخطة بديلة.

## الشكل

| المسار | مين بيستخدمه | بيعمل إيه |
| --- | --- | --- |
| `POST /api/licence/request` | البرنامج | بيسجل الجهاز بكوده وحالته `pending` |
| `POST /api/licence/check` | البرنامج | لو الجهاز متوافق: بيرجع ملف ترخيص موقّع + بيجدد المدة |
| `GET /admin` | صاحب المحل | صفحة الإدارة (محمية بـ `ADMIN_TOKEN`) |
| `GET /api/admin/devices` | الصفحة | كل الأجهزة وحالتها |
| `POST /api/admin/approve` | الصفحة | موافقة بعدد أيام أو «مدى الحياة» |
| `POST /api/admin/issue` | الصفحة | يصدر **ملف ترخيص offline** لجهاز، موقّع في الـ Worker (بيتنزل `.src`) |
| `POST /api/admin/revoke` | الصفحة | إلغاء الترخيص |
| `GET /health` | أي حد | بيرجع اسم المفتاح اللي السيرفر بيوقّع بيه |

الحالات اللي الجهاز بيشوفها: `pending` / `active` / `expired` / `revoked`.
الجهاز بيسأل كل ٦ ساعات، ولو السيرفر مش موجود بيفضل شغال بالترخيص اللي معاه (مفيش قفل بسبب الشبكة).

## النشر

```bash
cd relay
npm i -D wrangler
npx wrangler login
npx wrangler d1 create smartrescafe-licences          # حط الـ id في wrangler.toml
npx wrangler d1 execute smartrescafe-licences --remote --file=schema.sql
npx wrangler secret put ADMIN_TOKEN                   # كلمة سر صفحة الإدارة
node key-to-secret.mjs | npx wrangler secret put LICENSE_SIGNING_KEY
npx wrangler deploy
```

بعد النشر، الرابط اللي هيطلع (شكله `https://smartrescafe-licences.<account>.workers.dev`)
بيتحط في البرنامج من شاشة الترخيص → «عنوان سيرفر التراخيص» → حفظ، وبعدها «اسأل السيرفر دلوقتي».

## المفاتيح: مين بيعملها وفين بتتحط

المفتاح بيتولد على ناحية Cloudflare، ومش بيعدي على أي شات ولا أي وكيل تاني:

```bash
node gen-key.mjs
```

- بيطبع **المفتاح العام** (PEM) — ده اللي يترجع للبرنامج، ويتحط في ملف واحد بس:
  `app/core/vendor-pub.pem` عن طريق `node tools/set-vendor-pubkey.mjs <public.pem>`.
  الأمر ده بيكتب الملف ويطبع «اسم المفتاح».
- بيطبع **المفتاح الخاص** (base64 PKCS8) على stdout — ده اللي بيتحط في السر:
  `npx wrangler secret put LICENSE_SIGNING_KEY`. ممنوع يتكتب في ملف أو يتcommit.

اسم المفتاح: أول ١٦ حرف من SHA-256 للمفتاح العام الخام، بشكل `ABCD-1234-EF56-7890`.
الـ Worker بيطبعه من `/health` ومن كل رد `check`، والبرنامج بيحسبه من المفتاح اللي جواه.
لو الاتنين مش زي بعض، البرنامج بيرفض الترخيص بحالة `key_mismatch` بدل ما كل جهاز يفشل
برسالة «توقيع مش صحيح».

## الأمان

- المفتاح الخاص للتوقيع بيتخزن كـ **secret** في Cloudflare، مش في الريبو ولا في أي ملف بيتبني.
  اللي في البرنامج هو المفتاح العام بس.
- `LICENSE_SIGNING_KEY` لازم يبقى نفس المفتاح اللي `app/core/vendor-pub.pem` بيطابقه، وإلا الترخيص
  هيرجع `bad_signature`.
- `ADMIN_TOKEN` طويل وعشوائي، وبيتبعت في هيدر `x-admin-token` أو `?token=`.

## تجربة محلية قبل النشر

```bash
SRCF_RELAY_KEY=vendor/vendor-private.pem SRCF_ADMIN_TOKEN=admin node relay/local.mjs
```

ده بيشغّل نفس المسارات على `http://127.0.0.1:4199` بقاعدة في الذاكرة، فتقدر تجرب دورة الجهاز كاملة
من غير ما تلمس Cloudflare. نفس الهارنس هو اللي الاختبارات بتستخدمه.
