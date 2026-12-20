# Customer ordering — design notes for the next stage

Written 2026-12-20 before any code. Keeps the plan, the code anchors and the open questions in one
place so the work can continue across runs without re-reading the whole server.

## What the shop gets

1. A QR menu a customer opens on their phone, builds a cart from and submits.
2. The order lands in the shop's own database, shows up on the counter and kitchen screens, and
   raises an in-app notification on the shop machine.
3. More than one branch on one account, each with its own menu, prices, orders and QR.
4. A switch per feature — online ordering, remote access, notifications — so a shop can run
   online, LAN-only or single-device. Off must behave as if the feature does not exist.

Data boundary that does not move: menu, customers, prices, shifts, reports and history stay on the
shop machine. Only an order summary (branch, lines with quantities and the price the customer was
shown, total, note, optional phone) ever crosses the relay.

## Stage A — QR menu on the shop's own network

- Route `GET /m/<token>` and `GET /api/menu/<token>` served by `createServer` in
  `app/server/api.js`. The token is a per-branch random string stored in settings/branches.
- The customer page is one static HTML file (`app/server/customer.html`) with its own small CSS,
  phone-first, Arabic RTL, no login, no app chrome.
- Submit: `POST /api/menu/<token>/order`. The server re-prices every line from the local DB — the
  price the browser sent is never trusted, it is only used to detect "the price changed" and to
  reject a stale cart. Sold-out and archived items are rejected per line with an Arabic reason.
- The order is written as a normal `orders` row with `type='pickup'` (or `delivery`), a new
  `source='online'` column, `status='open'`, and `branch_id` from the token. Items go through the
  same code path the counter uses, so kitchen, stock and reports need no special case.
- Duplicate submit: the page sends a client-generated `client_ref`; the server stores it and
  returns the same order for a repeat instead of creating a second one.
- Notification: an in-app event. The renderer already polls; add `GET /api/notify?since=` returning
  new online orders, and a toast + badge in `app/renderer/js/app.js`. No OS notification in A.
- QR: printed from the designer (`app/renderer/js/...`, receipt designer) with the LAN address the
  beacon already knows (`app/core/lan.js` exposes the addresses).

Tunnel interaction: the customer route must stay outside the pairing gate in `createServer`
(the gate is the block starting `const viaTunnel = ...`), but only for `/m/` and
`/api/menu/`, and it carries its own token. Everything else keeps the gate.

## Stage B — the same page from outside, through the relay

- Relay routes (worker): `POST /api/order/<branchToken>` (customer submits), and the shop's
  existing phone-token channel collects with `GET /api/order/pull` + `POST /api/order/ack`.
- Storage: reuse `dash_kv` shape in a new table `order_mail` (id, branch, payload, at, acked_at)
  with a TTL sweep, so an unacked order is retried and never silently lost.
- Needs a schema change on the live worker: build and test against `relay/local.mjs` first, and ask
  before deploying (standing rule: tell main before touching the live worker schema).

## Stage C — branches

- `branches` table already exists and `orders.branch_id` is already in the schema
  (`app/core/schema.sql` line 63+). Add: per-branch ordering token, per-branch relay key, branch
  name shown on the phone dashboard, and a sidebar switcher.
- Existing installs: on upgrade, create one branch from the current shop name and point existing
  rows at it, so nothing looks empty.

## Stage D — feature switches

Settings, all default off except local use: `online_ordering`, `remote_access`, `notifications`.
Off = route answers 404 as if it never existed, UI hides the controls, data already collected is
kept but not shown. Enforced server-side in one place, not in the renderer.

## Tests to add with each stage

Order intake happy path; price changed between menu load and submit; sold-out item; archived item;
duplicate submit returns one order; wrong/expired branch token; feature off = route refused; branch
isolation (an order for branch A never appears in branch B); notification appears once and clears;
QR page renders with no session at all.

## Code anchors found 2026-12-20

- `app/server/api.js` — one `http.createServer` handler; `const p = url.pathname` at line 347;
  tunnel/pairing gate immediately after; public routes then the staff routes; static fallback last.
- `app/server/standalone.js` — dev harness that runs the same server plus the renderer over HTTP.
- `app/core/schema.sql` — `orders` already has `branch_id`; `order_items` follows it.
- `app/core/lan.js` — beacon + `lanAddresses()` for the QR address.
- `app/core/dashboard.js`, `app/core/tunnel.js` — the existing relay-side polling patterns to copy.
- `relay/worker.mjs`, `relay/core.mjs` (`dashRoute`), `relay/schema.sql` — where B hooks in.
