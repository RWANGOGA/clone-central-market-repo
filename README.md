# Mu Katale

A Ugandan central-market grocery app. "Mu katale" means "in the market" in
Luganda, and prices are in Ugandan shillings.

Originally exported from Figma as *Interactive Grocery Mobile App (Community)*.
The original project is available at
https://www.figma.com/design/S1StqUnUeGL37S13E8w1HT/Interactive-Grocery-Mobile-App--Community-.

## Running it

```bash
docker start mk-postgres   # the development database, if it is not running
npm i                      # frontend dependencies
npm i --prefix api         # API dependencies
npm run dev                # starts BOTH: the app on :3000 and the API on :3001
```

Open http://localhost:3000. The app calls `/api` on its own port and Vite
forwards it to the API on `:3001`, so there is no CORS to configure locally.

On a machine that has never run this project, create the database container
first. It publishes 55432 to the host, which is where `DATABASE_URL` in
`api/.env.local` points:

```bash
docker run -d --name mk-postgres -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=mu_katale -p 55432:5432 postgres:16-alpine
```

`npm run dev` runs the two servers together, labels which is which, and stops
both on Ctrl+C. Start them separately with `npm run dev:api` and
`npm run dev:web` if you prefer.

**Start both, not one.** The app loads without the API, but every `/api`
request then fails, and Vite's proxy answers `500` because nothing is listening
on the target port. A console full of 500s with no other symptom almost always
means the API is not running.

## First run only: schema and data

Next.js reads `api/.env.local` by itself. The database scripts do not, so source
it before them — `drizzle-kit` and `tsx` otherwise report a missing connection
rather than a missing variable:

```bash
set -a; . api/.env.local; set +a
npm run db:push  --prefix api   # create the tables
npm run db:seed  --prefix api   # catalogue, stock, markets, staff login
```

A database that already exists needs neither command. `db:push` on a populated
schema can offer to truncate a table over a unique constraint that is in fact
already there; answer no and check with `psql` before letting it drop data the
app validates addresses against. The seed chain includes the staff account,
which comes from `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `ADMIN_NAME` and is created
as a `super` — the platform tier, not a market. On a development database, add
`SEED_MARKET_OWNERS=1` to give every market its own `owner` as well: without a
second, narrower account to compare against, the market boundary is invisible in
the console. Those owners all share `ADMIN_PASSWORD`, which is why the flag is
off by default and does not belong on a live database.

## Accounts are required to shop

Anyone can browse the catalogue, the map and the newsstand, but the basket and
checkout need a signed-in customer account. The API enforces this, not just the
screens: creating or reading a basket and placing an order answer `401` without
a customer session, and every basket is bound to the account that owns it. So
every order names a person, and staff see who is buying under **Customers**.

Tapping "add" while signed out opens sign-in with a short note; after signing in
(or creating an account) the shopper is returned to where they were with the
item already in their basket.

## When a sign-in ends

Customer and staff sessions end at the first of these:

| What happens | When the session ends |
|---|---|
| The last tab of the shop (or the console) is closed | On the next visit: any session left behind is ended before anything is shown |
| The browser is closed | Then: the cookies carry no expiry date, so the browser discards them |
| Nobody touches the page | After 30 minutes without a tap, key or scroll |
| However active the person is | 12 hours after signing in |

A reload, or a second tab opened while another is still open, keeps the session.

Closing a tab cannot be detected reliably, so it is handled on the next visit.
`src/app/lib/tabSession.ts` keeps a marker in `sessionStorage`, which dies with
its tab, and asks any other open tab over a `BroadcastChannel`. When no tab
answers, the visit is a fresh one and the previous session is ended on the
server.

The idle rule is enforced by the server (`api/src/lib/sessionPolicy.ts`), so it
holds even if the browser restores old cookies. Background polling (the order
desk, notifications, stock counts) does not count as activity. Once the person
has been idle for a minute, the shop sends `x-mk-idle: <seconds>` with each API
call, and the server credits activity only up to that point. An abandoned
console therefore still times out while it keeps polling. A returning person
cannot revive an idle session with a tap; they sign in again and land back on
the page they were on. The live order feed re-checks the session on every
heartbeat and closes when it ends.

To change the limits, edit `IDLE_MINUTES` and `MAX_HOURS` in
`api/src/lib/sessionPolicy.ts`.

## Deploying it

The shop is a static bundle and the API is a server, so they host separately:
GitHub Pages publishes the shop from `main` via
`.github/workflows/deploy-pages.yml`, Render runs the API from `render.yaml`, and
the Postgres data lives on Neon. `DEPLOYING.md` covers the order to do it in, the
two variables that tie the halves together, and the free-plan limits that matter
during a demo.

## Where customers are: region to village

Every order is traced to the customer's village (their LC1). The shop knows all
of Uganda's administrative units from the Electoral Commission's gazetteer:

| Level | Count | Examples |
|---|---|---|
| Region | 4 | Central Region |
| District | 136 | Kampala (capital city), Wakiso, Mbarara |
| County or municipality, plus the 10 cities | 332 | Kyadondo County, Mbarara City |
| Sub-county, town council or division | 2,191 | Kira Division, Kampala Central |
| Parish or ward | 10,717 | Bukesa, Kamukuzi Ward |
| Village or cell | 71,230 | Church Zone, Kisasizi |

How a customer gives their location:

- **Search.** Type a village, parish or sub-county and pick it. Every level
  above it fills in.
- **Step by step.** Each list holds only what lies under the choice above it.
  Changing a level clears everything below. Kampala goes straight from the city
  to its divisions; other districts have counties first. The lists follow the
  register, so a level a place does not have is never shown.
- **Use my location.** The phone's position is matched against sub-county and
  parish boundaries, so it usually lands on the right parish. The customer then
  picks the village from that parish's list. Villages have no published
  boundaries, so a village is never guessed.
- **Pick on the map.** Drill down on the coverage map and tap "Deliver to …".

Signup, checkout, saved addresses and a profile edit that moves the customer all
require the village, and the API checks it, not just the screens. An address
saved before this keeps working until the customer changes it. Each saved row
keeps the names it showed plus a `place_id`, the village's register id, e.g.
`village:kampala-kampala-central-bukesa/church-zone`. The server reads the chain
from that id and refuses names that disagree with it, so a hand-made request
cannot put a Kampala village in Northern Region.

Staff see the whole chain on each order under **Deliver to**, with a link to the
buyer's GPS pin when they shared one. Order search also matches village, parish,
sub-county and district names.

The data lives in `api/data/geo/uganda/`. It is compiled from
[uganda-locale](https://github.com/kakandemanwell/uganda) (CC BY 4.0), which is
built from the Electoral Commission's July 2022 gazetteer and processed UBOS
census boundaries. The API loads that one file into memory, so there is nothing
to seed. To refresh it when units change, see `api/data/geo/uganda/NOTICE.md`.
The licence requires credit, which the map shows.

## Maps

**Menu > Coverage map** draws Uganda from regions down to parishes on a real
map. Tap an area to go a level down, or search a place by name. The crosshair
button finds you. **Map / Satellite** switches the background; satellite helps a
rider spot a compound by its roof where the street has no name. At parish level
the villages are listed, and the map can hand one to checkout.

The order page shows the delivery parish shaded, with the buyer's pin on top if
they shared their location.

Street tiles come from OpenStreetMap's own servers by default. Their fair-use
policy suits a demo, not a busy shop. Before real traffic, set
`VITE_MAP_TILES_URL` and `VITE_MAP_TILES_ATTRIBUTION` at build time to a tile
provider you have an account with (MapTiler, Stadia, Thunderforest or your own
server). Satellite tiles are Esri World Imagery, which has its own terms for
commercial use.

## Staff area

`/staff` (or **Menu > Staff**) is the market's back office. After signing in,
the console opens on the order desk. Areas are grouped by when they are used,
and a shop assistant only sees what their role can act on:

| Group | Area | What it is for |
| --- | --- | --- |
| Today | **Orders** | The queue, filtered by status. One order shows the next step, the basket, money in and out, the deliverer and its timeline. Confirm goods, take cash on delivery, mark a mobile-money payment received, refuse a line, record a refund. |
| Today | **Stock** | Low-stock list, ledger health, every stock movement, and adjustments with a reason (delivery, waste, return, recount). |
| Shelf | **Catalogue** | Products with photo, farm, price and shelf count. Add or edit in a side sheet; withdraw and restore. Quick ± counts are ledger corrections. |
| Shelf | **Promo codes** | Create percentage or fixed codes with limits and an end date; pause and resume. |
| Buying | **Suppliers**, **Purchase orders** | Who the market buys from. Raise an order with lines and costs; receiving it brings the goods onto the shelf through the ledger. |
| Books | **Sales** | Sales booked, money kept after refunds, cash still to collect, discounts; sales by day, order pipeline, payments, best sellers, delivery areas, what will run out, CSV exports. |
| Books | **Customers**, **Activity** | Customer directory with money actually spent; the audit trail of every staff change. |
| Setup | **People**, **Markets**, **Staff accounts** | The delivery roster, the platform's markets (super admin), and sign-in accounts with roles. |

The bell in the header holds the market's notices: new orders, payments
received, customer cancellations and refunds due, and low stock. Every role can
change its own password from the account menu; doing so signs every device out.

Unpaid orders release their stock after 15 minutes. The API runs that sweep in
the background, at most once a minute, while the shop or the order desk is in
use, so no cron job is needed.

Accounts come from the environment, never the repository:

```bash
# api/.env.local, which is gitignored
ADMIN_EMAIL=you@market.ug
ADMIN_PASSWORD=a-password-of-at-least-10-characters

npm run db:seed:admin --prefix api
```

Adding a product never disturbs the ones already there: a create is an insert,
an edit is a targeted update, and a remove is a soft delete that keeps the row
so past orders still resolve.

## Running the API

The backend lives in `api/` and is independent of the frontend: its own
`package.json`, lockfile and `node_modules`. The root `package.json` declares no
npm workspaces, so the two installs never interfere.

```bash
npm install --prefix api
npm run db:push --prefix api   # create tables
npm run db:seed --prefix api   # load the 9 products
npm run dev --prefix api       # http://localhost:3000
```

See `api/README.md` for the endpoint reference.

The cart, the payment intents, the location register and the product
catalogue are all connected to this API. The catalogue is read live, so a
product added in the staff area appears in the shop; the figures compiled into
`src/app/App.tsx` are only the fallback for when the API is unreachable.