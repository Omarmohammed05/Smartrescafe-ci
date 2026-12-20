# Deploy the Smart ResCafe licence relay

You are deploying one Cloudflare Worker that issues Smart ResCafe licences, plus a D1
database and an admin page. Nothing here is secret except the two things you create below.

The app's build trusts exactly one public key. Whoever deploys generates the key pair here,
keeps the private half in a Worker secret, and hands back **only** the public half.

## 1. Key pair

```bash
node gen-key.mjs
```

- stderr prints the **PUBLIC** key (PEM) and its key name — this is what goes back to the app.
- stdout prints the **PRIVATE** key as base64 PKCS8. It goes only into the Worker secret in
  step 3. Do not save it to a file, do not commit it, do not paste it into chat.

## 2. Database

```bash
npm i -D wrangler
npx wrangler login
npx wrangler d1 create smartrescafe-licences
# paste the database_id it prints into wrangler.toml
npx wrangler d1 execute smartrescafe-licences --remote --file=schema.sql
```

## 3. Secrets

```bash
npx wrangler secret put ADMIN_TOKEN            # a long random password for the admin page
npx wrangler secret put LICENSE_SIGNING_KEY    # the base64 PKCS8 line from step 1
```

## 4. Deploy

```bash
npx wrangler deploy
```

It prints the worker URL, like `https://smartrescafe-licences.<account>.workers.dev`.

## 5. Check it

```bash
curl https://<worker-url>/health
# {"ok":true,"product":"smartrescafe","service":"smartrescafe-licence-relay","key":"ABCD-1234-EF56-7890"}
```

The `key` value must equal the key name printed in step 1. If it does not, the secret is wrong.

Open `https://<worker-url>/admin`, paste ADMIN_TOKEN, and you should see an empty device list.

## 6. What to send back

1. The worker URL.
2. The PUBLIC key PEM and its key name from step 1.

Nothing else. The app is then pointed at that URL, and its vendor public key is replaced with
that one file via `node tools/set-vendor-pubkey.mjs <public.pem>`.

## How it behaves

- A device asks once (`/api/licence/request`) and shows up in the admin page as `pending`.
- The owner approves with a number of days, or lifetime. Lifetime is only ever set by hand.
- Every check-in (the app does it on start and every six hours) returns a signed licence and
  rolls the window forward inside the last 30 days, so a working shop never sees an expiry.
- Revoking stops an online licence. A downloaded `.src` file keeps working, because that is
  the offline path the app promises.
- The admin page can also produce an offline `.src` file for a device, signed in the Worker,
  so nobody ever needs the private key on a laptop.
- If the relay is unreachable the app keeps whatever licence it already has and stays usable.

## Files

| file | what it is |
| --- | --- |
| `worker.mjs` | the Worker: device endpoints, admin API, admin page |
| `core.mjs` | shared payload, canonical form and decision table (also used by the app's tests) |
| `schema.sql` | the D1 table |
| `wrangler.toml` | binding and entry point; paste the database id |
| `gen-key.mjs` | generates the key pair and prints both halves where they belong |
| `local.mjs` | the same routes on Node with an in-memory table, for trying it before deploying |
| `README.md` | the Arabic version of this, plus the endpoint table |
