# Deploy the licence relay from the Cloudflare dashboard

No wrangler, no API token, no build step. One file gets pasted into the dashboard editor, one
SQL file gets pasted into the database console, and two secrets get typed into a form.

You need: dashboard access to the account, and about ten minutes.

Files in this package:

| file | goes where |
| --- | --- |
| `smartrescafe-licence-worker.js` | pasted into the Worker editor |
| `schema.sql` | pasted into the D1 console |
| `DASHBOARD-DEPLOY.md` | this file |

## 0. The key pair (do this first)

Run this anywhere Node is available — it does not need to be the Cloudflare machine, but the
private half must not be saved to a file:

```bash
node gen-key.mjs
```

It prints two things:

- **stdout**: the private key as base64 PKCS#8 — one line, 64 characters. This is the value for
  the `LICENSE_SIGNING_KEY` secret in step 4. Nothing else ever needs it.
- **stderr**: the public key in PEM, plus its key name (like `ABCD-1234-EF56-7890`). Send these
  back: the public key gets baked into the app, and the key name is what we compare in step 6.

If `gen-key.mjs` is not in your package, any Ed25519 key works as long as you keep the two
halves straight: `openssl genpkey -algorithm ed25519 -out k.pem`, then the secret is
`openssl pkcs8 -topk8 -nocrypt -in k.pem -outform DER | base64 -w0`.

## 1. Create the database

1. Dashboard → **Storage & databases** → **D1 SQL Database** → **Create**.
2. Name it `smartrescafe-licences`, choose the nearest region, **Create**.
3. Open it → **Console** tab → paste the whole of `schema.sql` → **Run**.
   You should get "Query executed" and a `devices` table in the Tables tab.

## 2. Create the Worker

1. Dashboard → **Workers & Pages** → **Create** → **Worker**.
2. Name it `smartrescafe-licences` → **Deploy** (it deploys the starter template, that is fine).
3. **Edit code** → select everything in the editor and delete it → paste the whole of
   `smartrescafe-licence-worker.js` → **Deploy**.

The file has no imports and no build step; the admin page is inside it.

## 3. Bind the database to the Worker

1. Worker → **Settings** → **Bindings** → **Add binding** → **D1 database**.
2. Variable name: `DB` (exactly this).
3. Database: `smartrescafe-licences` → **Save and deploy**.

## 4. Add the two secrets

Worker → **Settings** → **Variables and Secrets** → **Add**:

1. Type **Secret**, name `ADMIN_TOKEN`, value: a long random password for the admin page
   (40+ characters). Save.
2. Type **Secret**, name `LICENSE_SIGNING_KEY`, value: the one-line base64 PKCS#8 from step 0.
   Save.

`LICENSE_SIGNING_KEY` also accepts the 32-byte seed as hex (64 characters) or a PEM whose
newlines were written as literal `\n`; the Worker detects the shape. **base64 PKCS#8 is the
shape to use** — it is one line of plain text, which is all the vault field carries.

## 4b. The owner dashboard (same worker, same database)

The worker also serves the owner's phone dashboard at `/d`. It needs one more table and the
same two secrets — no new binding, no second worker:

1. Re-paste `schema.sql` into the D1 console (it is idempotent; it adds `dash_kv`, which holds
   pairing codes, paired phones and requests in flight — never a shop's sales).
2. Re-paste the worker file and Deploy.

Then, in the app: Settings → «لوحة المالك» → «كود ربط جديد». Open `https://<worker>/d` on the
phone and type the six digits. The phone appears in the same screen and «فصل» revokes it.

## 5. Check it

Open `https://smartrescafe-licences.<your-subdomain>.workers.dev/health`.

Expected:

```json
{"ok":true,"product":"smartrescafe","service":"smartrescafe-licence-relay","key":"ABCD-1234-EF56-7890"}
```

- If `key` is missing or the response is an error, the `LICENSE_SIGNING_KEY` secret is missing
  or the binding `DB` is not attached.
- If `key` is present but different from the name printed in step 0, the wrong value went into
  the secret. Fix the secret; do not continue.

## 6. Check the admin page

Open `https://smartrescafe-licences.<your-subdomain>.workers.dev/admin`, paste `ADMIN_TOKEN`,
press تحديث. An empty device list is the expected result.

Then try the whole loop once, if you want proof: any device code works for a test, for example
`SRCF-AAAA-BBBB-CCCC-DDDD`. Open
`https://<worker>/api/licence/request` is a POST, so from a terminal:

```bash
curl -s -X POST https://<worker>/api/licence/request \
  -H 'content-type: application/json' \
  -d '{"product":"smartrescafe","device":"SRCF-AAAA-BBBB-CCCC-DDDD","shop":"test"}'
```

It answers `{"status":"pending"}`, and the code appears in the admin page, where موافقة approves
it and «ملف ترخيص» downloads a signed `.src` file.

## 7. What to send back

1. The Worker URL.
2. The **public key** PEM and its **key name** from step 0.

Nothing else — no private key, no ADMIN_TOKEN, no database id.

## What the app does with it

The app asks `POST /api/licence/check` on start and every six hours. An approved device gets a
signed licence, stored next to its database, and the window rolls forward silently inside the
last 30 days. A pending, revoked, unreachable or wrong-key relay never blocks a sale: the app
keeps whatever licence it already has, and the offline `.src` file path still works.

## Troubleshooting

| symptom | cause |
| --- | --- |
| `/health` returns `key` as `null` or a 500 | `LICENSE_SIGNING_KEY` not set, or not a valid Ed25519 key |
| every check answers `pending` | the device was never approved in `/admin` |
| the app says `key_mismatch` | the Worker signs with a key the app does not trust: compare `/health` with the app's licence screen |
| the admin page says `مفتاح الإدارة غلط` | `ADMIN_TOKEN` in the page does not match the secret |
| `D1_ERROR: no such table: devices` | the schema was not applied to the database that is bound as `DB` |
