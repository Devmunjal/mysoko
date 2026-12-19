# My Soko

Hyperlocal food, tiffin and grocery delivery for small towns (Etawah, Auraiya, Mainpuri, Dibiyapur…).

| Folder | What it is | Tech |
|---|---|---|
| `backend/` | API for every app, PostgreSQL, payments, background jobs | Go 1.27, pgx, PostgreSQL 17 |
| `admin/` | Admin panel: everything is managed from here | React + Vite |
| `partner-web/` | Partner website for restaurants, kitchens and stores (like Zomato for Business) | React + Vite |
| `apps/user/` | **My Soko** customer app | Expo (React Native) |
| `apps/partner/` | **My Soko Partner** app for restaurants, kitchens and stores | Expo |
| `apps/rider/` | **My Soko Rider** delivery app (**Android only**) | Expo |

Each app has its own login, its own API namespace (`/api/v1/user`, `/partner`, `/rider`, `/admin`) and its own role in the token. A token from one app is rejected by the others. The mobile number is the identity: phone + OTP for customers, partners and riders; email + password for admins.

---

## Run it locally

Prerequisites: Docker, Go 1.27+, Node 22+.

```bash
# 1. Database
docker compose up -d db

# 2. API
cd backend
cp .env.example .env
#    set JWT_SECRET (openssl rand -base64 48) and ADMIN_PASSWORD
#    for local testing also set DEV_OTP=123456 and PAYMENTS_MOCK=true
./scripts/run-dev.sh                 # http://localhost:8080

# 3. Admin panel      →  http://localhost:5173
cd admin && npm install && npm run dev

# 4. Partner website  →  http://localhost:5174
cd partner-web && npm install && npm run dev
```

On first start the API creates the tables, the first super admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) and, with `SEED_DEMO=true`, demo data:

- 6 partners, phones `9000000001` to `9000000006`. Pizza Point (`9000000002`) is on the Pro plan; the rest are on Standard.
- Menus, groceries (including milk and curd), 4 tiffin plans, 3 recipes with linked ingredients, stories, banners.
- Coupons `SOKO50` and `TIFFIN20`.

With `DEV_OTP=123456`, any phone number logs in with OTP **123456**. This only works outside production.

> **Port 8080 busy?** Run with `ADDR=:8090 PUBLIC_BASE_URL=http://localhost:8090 ./scripts/run-dev.sh`. Then set `VITE_API_URL=http://localhost:8090` in `admin/.env` and `partner-web/.env`.

### Mobile apps

```bash
cd apps/user                 # or apps/partner, apps/rider
cp .env.example .env         # EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:8080
npm install --legacy-peer-deps
npx expo start               # scan the QR code with Expo Go
```

- On a real phone, use your computer's **LAN IP**, not `localhost`. On the Android emulator, use `http://10.0.2.2:8080`.
- **Rider app:** it is Android-only. Live location while the screen is off uses an Android foreground service, and that **needs a development or store build**, not Expo Go:
  - local build: `npx expo run:android`
  - cloud build: `eas build -p android`

  In Expo Go the rider can still go online, but location is shared only while the app is open.
- **Maps:** Android builds need `GOOGLE_MAPS_API_KEY` set in each app's `.env`.

---

## What lives where

**Admin panel**
- **Look & features:** logo, splash, colours (presets), font size, dark mode, home sections (drag to reorder), feature switches, delivery fee, cities, maintenance mode, minimum app version. There is a tab for each of the 3 apps. Changes go live without an app update.
- **People:**
  - Customers: block, unblock, log out of all devices.
  - Partners: approve, reject, block, block for dues, record payments.
  - Riders: approve, block, record COD cash handed in, record payouts.
- **Live rider map:** every online rider on a map (free / on delivery / no GPS signal), plus orders still waiting for a rider. From here you can assign or re-assign a rider.
- **Plans & commission:** monthly statement per partner, and switching a partner between plans.
- **Operations:** orders (status override, assign rider), tiffin subscriptions, online payments, support inbox.
- **Catalogue & marketing:** menu, tiffin plans, categories, recipes (with ingredients linked to grocery items), coupons, banners, stories.
- **Admin team:** roles `super`, `ops` and `support`, plus an audit log.

**Delivery flow:** customer orders → kitchen accepts → the order appears for online riders in that city → a rider accepts (they can carry up to 3 orders at once) → kitchen marks it ready → rider picks it up → the customer sees the rider moving live → rider delivers and collects COD cash. Kitchens can still deliver with their own staff if no rider takes the order.

**Tiffin flow:** a customer buys a prepaid pass. The price shown already includes delivery (₹15/meal, kept separately inside for rider pay and commission), plus GST. Before each meal's cutoff (lunch 9:00, dinner 15:00, breakfast 21:00 the evening before) they can skip that meal, pause for a few days or cancel. Skipped and paused meals are not lost; the pass simply runs longer. Cancelling refunds unused meals minus 5% to the original payment. After the cutoff the kitchen taps "Rider bulao": that slot's tiffins are split into route-ordered batches. A rider accepts a batch, picks everything up, and marks each stop delivered.

**Pricing:** the full breakdown and the Hisar launch plan are in [UNIT_ECONOMICS.md](UNIT_ECONOMICS.md).

| Who | Default |
|---|---|
| Partner, Standard plan | 15% commission, delivery included, no fee |
| Partner, Pro plan (200+ orders/month) | ₹2,500/month + 10%; if the fee is unpaid, the order is charged 15% |
| Tiffin | 12% commission on every meal. Long passes get an offer off the kitchen's price: 3% for 14+ days, 5% for 26+ days |
| Customer | 5% GST on food. Under ₹200: ₹30 delivery + ₹5 platform fee. ₹200+: no delivery fee, no platform fee. Online payment only (COD is switched off; turn it on in admin) |
| Rider | ₹25 up to 3 km, +₹6 for each extra km, +₹5 at 7–10 pm, +₹50 on the 15th order of the day. Tiffin: ₹20 per pickup + ₹10 per drop. Base, km, peak and tiffin pay can be set per city (Admin → Rider app → City-wise rider pay) |
| Referral | ₹30 + ₹30 coupons when the friend's first order is delivered |

Every number is edited in **Admin → App look & features**, with no code change:
- **Customer app tab:** fees, tiffin rules, referrals.
- **Partner app tab:** plans.
- **Rider app tab:** pay.

Targeted offers are set up in **Admin → Offers & coupons**. A coupon can be limited to a list of phone numbers, to certain cities, or to customers who haven't ordered in N days.

Money is stored in paise everywhere. In the coupon form, a *flat* discount value is in paise (5000 = ₹50).

---

## Tests

```bash
cd backend
go vet ./... && go test ./...
API=http://localhost:8080 ./scripts/smoke.sh   # needs DEV_OTP=123456, PAYMENTS_MOCK=true and the demo data
```

The smoke test drives the whole system end to end:
- logins, orders, coupons, role isolation, blocking
- payments, dues auto-block
- plans and commission
- rider accept → pickup → live location → deliver → cash settlement

It creates test data, so run it on a dev database. `docker compose down -v` resets the database.

---

## Before going live

Set these in `backend/.env` on the server. The API refuses to start in production if any of the first group are unsafe.

| Setting | Why |
|---|---|
| `APP_ENV=production` | turns on the production safety checks below |
| `JWT_SECRET` (32+ random chars) | signs login tokens |
| `ADMIN_PASSWORD` (12+ chars) | first super admin |
| `DEV_OTP` **empty**, `PAYMENTS_MOCK=false` | dev shortcuts must be off |
| `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | real OTP SMS. Needs a DLT-approved template in India |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | online payments. Webhook URL is `<PUBLIC_BASE_URL>/api/v1/payments/razorpay/webhook`, event `payment_link.paid` |
| `PUBLIC_BASE_URL`, `PARTNER_WEB_URL`, `ALLOWED_ORIGINS` | your real HTTPS domains |
| `TRUST_PROXY=true` | only when running behind your own nginx / Caddy |
| `GOOGLE_MAPS_API_KEY` (in each app's `.env`) | maps in the Android apps |

Also:
- **HTTPS:** put the API, admin and partner website behind HTTPS.
- **Backups:** back up the Postgres volume and `UPLOAD_DIR`.
- **Map tiles:** the admin live map uses OpenStreetMap tiles, which is fine for testing. Their usage policy does not allow heavy production use, so switch to a tile provider (MapTiler, Stadia, Mapbox…) in `admin/src/pages/LiveMap.tsx`.
- **API container:** `docker compose up -d` runs the API from `backend/Dockerfile` (distroless, non-root).
