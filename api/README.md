# Grocery API

Backend for the Interactive Grocery Mobile App. Next.js 15 route handlers over
SQLite via Drizzle ORM.

This folder is **fully independent** of the Vite frontend in `../`. It has its
own `package.json`, `node_modules` and lockfile. Nothing in the frontend imports
from here, and deleting this folder does not affect the frontend build.

## Stack

| Concern | Choice | Why |
| --- | --- | --- |
| Runtime | Next.js 15.5.27 (route handlers only) | `react: ^18.2.0` is still supported, so it matches the frontend's React 18.3.1 exactly |
| Database | SQLite via `@libsql/client` | Pure JS, no native build step, and swapping to a hosted Turso URL needs no code change |
| ORM | Drizzle 0.45 | Type-safe schema, SQL you can read |
| Validation | Zod 4 | Request bodies are parsed and typed at the boundary |

## Running it

```bash
npm install --prefix api   # once
npm run db:push   --prefix api   # create tables
npm run db:seed   --prefix api   # load the 9 products
npm run dev       --prefix api   # http://localhost:3001
```

`npm run dev` serves the API on `:3001`; the Vite app on `:3000` proxies `/api`
to it. A production build started with `npm run start` takes `PORT`, or `3000`
when none is set.

The two `db:` scripts read `DATABASE_URL` from the environment, not from
`.env.local` — Next.js loads that file for the server, `drizzle-kit` and `tsx`
do not. So source it first: `set -a; . api/.env.local; set +a`.

Other scripts:

```bash
npm run db:studio    --prefix api   # browse the database in a web UI
npm run db:reset     --prefix api   # drop, recreate and reseed
npm run build        --prefix api   # production build
npm run start        --prefix api   # serve the production build
```

There is no database file. Development uses the PostgreSQL container
`mk-postgres`, published on host port 55432, which is what `DATABASE_URL` in
`api/.env.local` points at. The root `README.md` has the container command.

## Endpoints

Base URL `http://localhost:3001` under `npm run dev`.

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/products` | `?search=`, `?includeInactive=true` |
| `GET` | `/api/products/:idOrSlug` | Accepts numeric id or slug |
| `POST` | `/api/customers` | Upsert by email, returns `201` new / `200` updated |
| `GET` | `/api/customers?email=` | Lookup by email |
| `POST` | `/api/cart` | Create a cart, optionally with `customerId` |
| `GET` | `/api/cart?cartId=` | Cart plus computed `itemCount` and `subtotal` |
| `POST` | `/api/cart/items` | `{ cartId, productId, quantity }`, merges duplicates |
| `PATCH` | `/api/cart` | `{ cartId, productId, quantity }`, `quantity: 0` removes the line |
| `POST` | `/api/orders` | `{ cartId, customerId, status? }`, converts the cart in a transaction |
| `GET` | `/api/orders?customerId=` or `?reference=` | List orders |
| `GET` | `/api/orders/:idOrRef` | Order with its line items |
| `PATCH` | `/api/orders/:idOrRef` | `{ status }`, one of `pending`/`paid`/`fulfilled`/`cancelled` |
| `GET` | `/api/assets/:file` | Serves product images out of `../src/assets` |

Errors return `{ "error": string }` with a meaningful status: `400` missing or
malformed params, `404` unknown record, `409` illegal state transition, `422`
failed validation.

## Worked example

```bash
API=http://localhost:3001

# Catalogue
curl -s "$API/api/products" | jq '.meta'
curl -s "$API/api/products/ginger" | jq '.data'

# Customer
curl -s -X POST "$API/api/customers" -H 'content-type: application/json' -d '{
  "email":"grace@example.com","fullName":"Grace Hopper",
  "address":"1 Compiler Ct","city":"Arlington","state":"VA","zipCode":"22202"
}' | jq '.data.id'

# Cart
curl -s -X POST "$API/api/cart" -H 'content-type: application/json' \
  -d '{"customerId":1}' | jq '.data.id'

curl -s -X POST "$API/api/cart/items" -H 'content-type: application/json' \
  -d '{"cartId":1,"productId":1,"quantity":2}' | jq '.data.subtotal'

# Checkout
curl -s -X POST "$API/api/orders" -H 'content-type: application/json' \
  -d '{"cartId":1,"customerId":1,"status":"paid"}' | jq '.data.reference'
```

## Currency

All money is **Ugandan shillings (UGX)** stored as whole numbers. The shilling
has no minor unit in common use, so every money column is `integer` and no
endpoint ever returns a fractional amount.

| Column | Type |
| --- | --- |
| `products.price_value` | `integer` |
| `orders.subtotal` / `shipping` / `tax` / `total` | `integer` |
| `order_items.price_value` / `line_total` | `integer` |

Both `products` and `orders` carry a `currency` column (default `UGX`) so a
future multi-currency store does not need a migration. Product responses expose
it as `currency` alongside `price`.

The catalogue was converted from the original USD figures in
`src/app/App.tsx` at **3,960 UGX per USD** (mid-market, 2026-10-03). Line totals
are `priceValue * quantity` on integers rather than a converted float, so
quantities never accumulate rounding drift and the line totals always sum
exactly to the cart subtotal.

Tax is still `8.25%`. That is the original US-style rate carried over; Uganda's
VAT is 18%, so change `TAX_RATE` in `api/src/app/api/orders/route.ts` if you
want local rates.

## The frontend cart

The cart is wired to this API. `src/app/lib/cartApi.ts` is the client, and
`src/app/App.tsx` holds the cart id in a ref and syncs on every mutation:

| Action | Call |
| --- | --- |
| Page load | `resolveCartId()` then `GET /api/cart?cartId=` |
| Add to basket | `POST /api/cart/items` |
| Change quantity | `PATCH /api/cart` |
| Completed purchase | `resetCart()`, which clears the lines and issues a new cart |

The cart id is kept in `localStorage` under `mu-katale.cartId`, so a refresh
restores the basket. `resolveCartId` recreates the cart if the stored one no
longer exists, which happens after `npm run db:reset`.

**Updates are optimistic.** The local `useState` cart updates first and the
request follows, so the interface never waits on the network. Every call in
`cartApi.ts` returns `null` instead of throwing when the API is unreachable, so
with the backend stopped the app still works as a purely local cart.

Cart lines are always rebuilt from the frontend's own catalogue via
`buildCartItem`, whether they come from a tap or from the API on reload. That
keeps names, prices and images identical to the product list. It also means the
frontend and the seed must agree on product ids and price labels, which the two
currently do.

The Vite dev server proxies `/api` to `http://localhost:3001` (see
`vite.config.ts`), so the browser sees a single origin and there is no CORS to
configure in development. A split deployment — the shop on GitHub Pages, this
API on Render — is handled in one place, `api/src/lib/webOrigins.ts`, driven by
the `WEB_ORIGINS` variable; `DEPLOYING.md` walks through it.

Orders are not wired up yet: `POST /api/orders` still needs a `customerId`, and
the checkout form is not yet creating a customer. A completed purchase empties
the cart rather than converting it into an order.

## Geography and payments

### Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/admin/login` | Start a session, sets an HttpOnly cookie |
| `POST` | `/api/admin/logout` | End the session |
| `GET` | `/api/admin/me` | Who am I, or 401 |
| `GET` | `/api/admin/products` | Full catalogue including withdrawn rows |
| `POST` | `/api/admin/products` | Add a product, optionally with an image |
| `PATCH` | `/api/admin/products/:idOrSlug` | Edit fields, price, unit or stock |
| `DELETE` | `/api/admin/products/:idOrSlug` | Withdraw, keeping the row |
| `GET` | `/api/inventory` | Live stock per product, with unit and state |
| `GET` | `/api/inventory?lowStock=true` | Only what is low or out |
| `GET` | `/api/inventory?summary=true` | Counts by state, for a dashboard |
| `GET` | `/api/admin/orders` | Order queue; `?q=`, `?status=`, `?region=`, `?from=`, `?to=`, `?limit=`, `?offset=` |
| `GET` | `/api/admin/events` | Live order feed, text/event-stream |
| `GET` | `/api/admin/orders/:idOrRef` | One order with items and payments |
| `PATCH` | `/api/admin/orders/:idOrRef` | Move fulfilment state; `{ status, note }` |
| `PATCH` | `/api/admin/inventory/products/:id` | Adjust stock: `{ delta, reason }` |
| `GET` | `/api/geo/hierarchy` | Regions with their districts, plus the count at every level |
| `GET` | `/api/geo/children?parent=` | The units directly under one id; no parent means the regions |
| `GET` | `/api/geo/place?id=` | One unit with its chain and lineage |
| `GET` | `/api/geo/search?q=&within=&level=` | Find a place by name at any level, villages included |
| `GET` | `/api/geo/validate?region=&district=&…` or `?placeId=` | Is this chain real, each level inside the one above |
| `POST` | `/api/geo/validate` | The same check for a JSON body |
| `GET` | `/api/geo/reverse?lat=&lng=` | Which parish (or sub-county, or district) a pin is in |
| `GET` | `/api/geo/outline?id=` | One unit's outline; a village is drawn as its parish |
| `GET` | `/api/geo/boundaries/:layer?within=` | Outlines: `regions`, `districts`, `cities`, `counties`, `subcounties`, `parishes` (the last three need `within`) |
| `GET` | `/api/payments/methods` | Channels and providers available in Uganda |
| `POST` | `/api/payments/intents` | Create an intent; the server prices it |
| `GET` | `/api/payments/intents/:reference` | Poll status |
| `PATCH` | `/api/payments/intents` | Report succeeded / failed / cancelled |

### Location register: region to village

`src/lib/gazetteer.ts` holds Uganda's administrative units in memory: 4 regions,
136 districts, 332 counties and municipalities (cities included), 2,191
sub-counties, town councils and divisions, 10,717 parishes and wards, and
71,230 villages and cells. It reads `data/geo/uganda/gazetteer.json.gz` (about
830 KB) once per process. That takes about a quarter of a second and roughly
75 MB of heap. The source and how to rebuild it are in
`data/geo/uganda/NOTICE.md`.

Units are addressed by the dataset's own ids, such as `district:wakiso` and
`village:kampala-kampala-central-bukesa/church-zone`. A village's id is its
parish's id plus its own name.

The chain is not a fixed six boxes. Kampala has no county tier, and a few
districts hold sub-counties directly beside their counties. `/api/geo/children`
returns whatever lies under a unit, with its level, and the client builds its
lists from that.

The five `regions` … `villages` tables in `src/db/schema.ts` are no longer read.
They stay only because `db:push` runs before every deploy and refuses a
destructive change; drop them by hand when convenient.

### Hierarchical integrity

Anything chosen at a level must belong to the level above it. Picking Central
Region and then a Northern district is rejected and names the level that
conflicts. It is never silently corrected, because guessing which one the
customer meant is how a delivery ends up in the wrong district.

`resolveNames` walks names from the region down:

- **A level needs its parent.** Naming a parish with no county chosen above it
  is refused with "choose a county first".
- **A tier the chain does not have is skipped,** such as Kampala's county.
- **A level may be left empty only if every level below it is empty too.**

`resolvePlace` starts from a `placeId` instead. The id is authoritative: the
chain is read from the register, and any names sent with it must agree.

`lib/locationGuard.ts` wraps both and adds one rule: `requireVillage`. Every
write that stores an address runs through it:

| Route | Village required |
| --- | --- |
| `POST /api/orders` | always |
| `POST /api/customers/signup` | always |
| `POST /api/customers/addresses` | always |
| `PATCH /api/customers/addresses/:id` | when the address moves |
| `PATCH /api/customers/me` | when the location changes |

An address saved before villages were required is left alone until the
customer changes it. Filling in a `placeId` for an old names-only row is not
treated as a move.

Orders copy the whole chain into indexed columns (`county`, `sub_county`,
`parish`, `village`, `place_id`, beside `region` and `district`), so "which
parishes ordered this week" needs no JSON. `?q=` on `/api/admin/orders` matches
those place names as well as reference, phone and name.

### "Use my location"

`/api/geo/reverse` tests the pin against district outlines, then that
district's sub-counties, then that sub-county's parishes
(`lib/geoOutlines.ts`; the ray-casting test is in `lib/geoReverse.ts`). The
answer is the deepest unit that contains the pin, usually a parish, with the
units below it in `next` for the customer to choose from. Villages have no
published outlines, so the village is always the customer's choice.

A pin outside every outline (open water, across a border) is a 404 with
`fallback: 'manual'`. The outlines are simplified for the web, so a pin within a
few metres of a border can land on either side; the customer sees the result
and can change it.

The pin itself is stored in `shippingAddress` (`lat`, `lng`, `accuracyM`) and
shown to staff as a link. **The street address is not geocoded.** That would
mean sending it to a third party, which is a product and privacy decision
rather than a code one.

### Payment channels

`mobile_money` covers MTN (077, 078, 079), Airtel (070, 075) and UTel (071).
`card` covers Visa and Mastercard. `wallet` covers anything on the Uganda
interbank and mobile money interoperability switch.

Mobile money is asynchronous: the customer approves a USSD prompt on the
handset, so an intent sits in `awaiting_approval` until it is settled. The
server detects the network from the number and refuses a mismatch, so a 070
cannot be charged to MTN. Card numbers are Luhn-checked, checked against the
claimed scheme, and only the last four digits are ever stored. The client
never sends an amount; the server prices the cart, adds delivery, and returns
the total.

**This is not yet a live gateway.** There is no PSP wired in, so settling an
intent is currently the customer confirming in the client. To go live, add the
provider of your choice (Paystack and Flutterwave both support Uganda mobile
money) behind `api/src/lib/payments.ts`, and replace the client-side settle with
a webhook. Nothing else needs to move: the response shape the client already
consumes is what a webhook would produce.

## Authorisation

Routes that change state need a staff session, with one deliberate exception.

Public, because a shopper needs them: carts, customer upsert, creating an order,
and `GET /api/products`, `GET /api/inventory`, which the shop reads.

Staff only: everything under `/api/admin`, plus stock adjustment and order
state changes.

The exception is settling a payment. Mobile money approval is asynchronous and,
until a real gateway is wired in, the browser that opened the intent reports
the outcome. Rather than leave that open, `POST /api/payments/intents` issues a
one-time token, returns it once, and stores only its SHA-256 in
`payments.settlement_token_hash`. `PATCH /api/payments/intents` requires that
token, compares it in constant time, and clears the hash on settlement so it
cannot be replayed. A reference alone is not enough.

Order status is fulfilment only:

```
pending    -> processing | cancelled
processing -> shipped | cancelled
shipped    -> delivered | cancelled
delivered  -> (terminal)
cancelled  -> (terminal)
```

Transitions are validated in `api/src/lib/orderFlow.ts` on the server, because
the UI is not the only thing that can call the API. Money lives on
`payments.status`, so a paid order that has not shipped is `processing` rather
than a separate state.

Every accepted transition appends to `order_status_events` in the same
transaction as the status change, so the timeline a customer sees cannot drift
from the order's real state. `adminEmail` is stored rather than joined, so the
trail survives an admin being removed.

### Live order feed

`GET /api/admin/events` streams Server-Sent Events. SSE rather than WebSockets
because it is one-way, which is all a dashboard needs, it streams from an
ordinary route handler, and it survives the Vite dev proxy. A comment
heartbeat every 25 seconds keeps intermediaries from dropping an idle
connection.

The registry behind it is process-local, so it works for one API instance.
A multi-instance or serverless deployment needs Redis or a database-backed
stream; the client polls every 30 seconds regardless, so the failure mode is
added latency rather than a broken screen.

## Staff accounts

Admin routes require a session. There is no default account and no credential
in the repository.

```bash
# add to api/.env.local, which is gitignored
ADMIN_EMAIL=you@market.ug
ADMIN_PASSWORD=a-password-of-at-least-10-characters
ADMIN_NAME=Your Name        # optional

npm run db:seed:admin --prefix api
```

The script refuses to run without a password of at least ten characters, and
prints those instructions rather than creating anything if the variables are
missing.

**How the session works.** Passwords are hashed with scrypt from node:crypto,
chosen over bcrypt or argon2 because it needs no native module and so cannot
break the install on a new machine. The cost parameters are stored inside the
hash, so they can be raised later without invalidating existing passwords.

Sign-in returns an opaque 256-bit token in an HttpOnly, SameSite=Strict cookie.
Only the token's SHA-256 is stored, so a copy of the database cannot be
replayed as a live session. A JWT was deliberately not used, because a signed
token cannot be revoked before it expires and a staff session should be
killable at once.

Two details that stop account enumeration: an unknown email still pays the cost
of a scrypt verification, and the failure message is identical whether the
address is unknown or the password is wrong. Eight failures for one address
inside fifteen minutes returns 429, tracked in the database so a restart does
not hand an attacker a fresh allowance.

**Existing products are never at risk.** Adding a product is an insert; editing
is a targeted update by id; removing is a soft delete that flips `active`.
Nothing here truncates or replaces the table. The row is retained on purpose
because `order_items` references products, and a hard delete would either
break those references or quietly rewrite what a past order said it contained.
A withdrawn product can be restored with PATCH `{ "active": true }`, and
admins can still see withdrawn products in order to restore them.

Price and its label are written together, so changing `priceValue` or `unit`
rewrites `priceLabel` in the same statement and the two cannot drift apart.

Images are uploaded as a base64 data URL, limited to 5 MB and to PNG, JPEG,
WebP, AVIF or SVG. The stored filename is generated rather than taken from the
client, so a crafted name cannot escape the uploads directory, and
`/api/assets/uploads/<file>` serves them through the same route that serves the
frontend bundle's images.

## Design notes

**Order totals** are computed server-side in `api/src/app/api/orders/route.ts`:
subtotal from cart lines, `23,720` flat shipping (free at `198,000`+), `8.25%` tax.
The frontend must never be trusted for these numbers.

**Cart conversion is transactional.** Order creation, line-item snapshotting and
the cart status flip to `converted` all happen in one `db.transaction`, so a
double-submit returns `409` instead of creating a duplicate order. Line items
snapshot `name` and `priceValue` at purchase time, so later catalogue edits do
not rewrite order history.

**Images are not duplicated.** `api/src/app/api/assets/[...path]/route.ts`
streams from `../src/assets` with an extension allowlist and a resolved-path
prefix check that rejects traversal attempts. This keeps a single 37MB copy of
the imagery instead of duplicating it into the API.

**Products store filenames, not URLs.** `imageFiles` holds the raw asset
filenames; `toProductDto` in `api/src/lib/http.ts` maps them to `/api/assets/...`
at the edge of the API, so the storage detail never leaks into the client.

## The frontend and this API

Wired up. Every screen reads this API through `src/app/lib/apiBase.ts`, whose
`apiUrl()` returns the path unchanged when `VITE_API_BASE` is not set — so
development still runs on one origin through Vite's proxy, and only a deployment
on two hosts needs the variable. `DEPLOYING.md` covers that case.

The product catalogue used to be a hardcoded array in `src/app/App.tsx`. A
re-export from Figma Make overwrites `src/app/`, so treat that directory as
generated and keep API work in `src/app/lib/`.