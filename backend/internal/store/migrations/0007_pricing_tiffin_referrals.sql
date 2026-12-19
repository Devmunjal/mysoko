-- Pricing v2 (Hisar launch plan, see UNIT_ECONOMICS.md), tiffin batches for riders,
-- tiffin pass skip/pause/cancel with refunds, targeted coupons and referrals.

-- ---------- partner plans: standard (15%, no fee) / pro (monthly fee + 10%) ----------
ALTER TABLE partners DROP CONSTRAINT IF EXISTS partners_billing_plan_check;
UPDATE partners SET billing_plan = 'standard', commission_pct = 15, commission_cap_paise = 0, monthly_fee_paise = 250000;
ALTER TABLE partners ALTER COLUMN billing_plan SET DEFAULT 'standard';
ALTER TABLE partners ADD CONSTRAINT partners_billing_plan_check CHECK (billing_plan IN ('standard','pro'));
ALTER TABLE partners ALTER COLUMN commission_pct SET DEFAULT 15;
ALTER TABLE partners ALTER COLUMN commission_cap_paise SET DEFAULT 0;
ALTER TABLE partners ALTER COLUMN monthly_fee_paise SET DEFAULT 250000;

-- ---------- customer fees and rider pay on orders ----------
ALTER TABLE orders
    ADD COLUMN platform_fee_paise INT NOT NULL DEFAULT 0,
    ADD COLUMN distance_m INT,
    ADD COLUMN rider_pay JSONB NOT NULL DEFAULT '{}';

-- ---------- tiffin passes ----------
ALTER TABLE subscriptions
    ADD COLUMN food_paise INT NOT NULL DEFAULT 0,
    ADD COLUMN delivery_paise INT NOT NULL DEFAULT 0,
    ADD COLUMN commission_pct NUMERIC(5,2) NOT NULL DEFAULT 12,
    ADD COLUMN pause_from DATE,
    ADD COLUMN pause_until DATE,
    ADD COLUMN pause_days_used INT NOT NULL DEFAULT 0,
    ADD COLUMN cancelled_at TIMESTAMPTZ,
    ADD COLUMN refund_paise INT NOT NULL DEFAULT 0;
UPDATE subscriptions SET food_paise = amount_paise WHERE food_paise = 0;
UPDATE subscriptions SET status = 'active' WHERE status = 'paused'; -- pausing is now a date range, not a status

-- who closed the slot: partner/rider delivered it, customer skipped, kitchen closed, or cancelled
ALTER TABLE subscription_deliveries
    ADD COLUMN source TEXT NOT NULL DEFAULT 'partner',
    ADD COLUMN batch_id BIGINT;

CREATE TABLE tiffin_batches (
    id           BIGSERIAL PRIMARY KEY,
    partner_id   BIGINT NOT NULL REFERENCES partners(id),
    date         DATE NOT NULL,
    slot         TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner')),
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','picked','done','cancelled')),
    rider_id     BIGINT REFERENCES riders(id),
    rider_name   TEXT NOT NULL DEFAULT '',
    rider_phone  TEXT NOT NULL DEFAULT '',
    pickup_paise INT NOT NULL DEFAULT 0,
    assigned_at  TIMESTAMPTZ,
    picked_at    TIMESTAMPTZ,
    done_at      TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON tiffin_batches(status, date);
CREATE INDEX ON tiffin_batches(rider_id, status);
CREATE INDEX ON tiffin_batches(partner_id, date);

CREATE TABLE tiffin_batch_drops (
    id              BIGSERIAL PRIMARY KEY,
    batch_id        BIGINT NOT NULL REFERENCES tiffin_batches(id) ON DELETE CASCADE,
    subscription_id BIGINT NOT NULL REFERENCES subscriptions(id),
    date            DATE NOT NULL,
    slot            TEXT NOT NULL,
    seq             INT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','failed')),
    payout_paise    INT NOT NULL DEFAULT 0,
    note            TEXT NOT NULL DEFAULT '',
    done_at         TIMESTAMPTZ,
    UNIQUE (subscription_id, date, slot)
);
CREATE INDEX ON tiffin_batch_drops(batch_id, seq);

-- Everything a rider has earned, in one place (orders + tiffin pickups + tiffin drops).
CREATE VIEW rider_earning_lines AS
    SELECT rider_id, delivered_at AS at, rider_payout_paise AS pay_paise, cod_collected_paise AS cod_paise, 'order' AS kind, id AS ref_id
      FROM orders WHERE status = 'delivered' AND rider_id IS NOT NULL
    UNION ALL
    SELECT rider_id, picked_at, pickup_paise, 0, 'tiffin_pickup', id
      FROM tiffin_batches WHERE rider_id IS NOT NULL AND picked_at IS NOT NULL
    UNION ALL
    SELECT b.rider_id, d.done_at, d.payout_paise, 0, 'tiffin_drop', d.id
      FROM tiffin_batch_drops d JOIN tiffin_batches b ON b.id = d.batch_id
     WHERE d.status = 'delivered' AND b.rider_id IS NOT NULL;

-- ---------- refunds (tiffin pass cancellations) ----------
CREATE TABLE refunds (
    id                BIGSERIAL PRIMARY KEY,
    purpose           TEXT NOT NULL CHECK (purpose IN ('order','subscription')),
    ref_id            BIGINT NOT NULL,
    user_id           BIGINT REFERENCES users(id),
    payment_id        BIGINT REFERENCES payments(id),
    amount_paise      INT NOT NULL CHECK (amount_paise > 0),
    status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','failed')),
    gateway_refund_id TEXT NOT NULL DEFAULT '',
    note              TEXT NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at      TIMESTAMPTZ
);
CREATE INDEX ON refunds(status, created_at DESC);
CREATE INDEX ON refunds(purpose, ref_id);

-- ---------- targeted coupons ----------
ALTER TABLE coupons
    ADD COLUMN audience_phones TEXT[] NOT NULL DEFAULT '{}', -- only these customers (empty = everyone)
    ADD COLUMN cities TEXT[] NOT NULL DEFAULT '{}',          -- only stores in these cities (empty = all)
    ADD COLUMN inactive_days INT NOT NULL DEFAULT 0;          -- only customers with no order in the last N days (0 = off)

UPDATE coupons SET title = '₹50 off your first order', description = 'Flat ₹50 off on your first order of ₹199 or more',
       discount_type = 'flat', value = 5000, max_discount_paise = 0, min_order_paise = 19900
 WHERE code = 'SOKO50' AND discount_type = 'percent' AND value = 50;
UPDATE banners SET title = 'Pehla order ₹50 OFF' WHERE title = 'Pehla order 50% OFF';

-- ---------- referrals ----------
ALTER TABLE users
    ADD COLUMN referral_code TEXT UNIQUE,
    ADD COLUMN referred_by BIGINT REFERENCES users(id),
    ADD COLUMN referred_at TIMESTAMPTZ,
    ADD COLUMN referral_rewarded_at TIMESTAMPTZ;
CREATE INDEX ON users(referred_by);

-- ---------- stored settings (fresh databases get these from the seed) ----------
UPDATE app_config SET data = data
    || jsonb_build_object('billing', (COALESCE(data->'billing', '{}'::jsonb) - 'monthlyFeePaise' - 'expressCommissionPct' - 'expressCapPaise')
        || '{"standardCommissionPct":15,"proFeePaise":250000,"proCommissionPct":10,"proMinOrders":200,"tiffinCommissionPct":12,"switchEveryDays":30}'::jsonb)
    || jsonb_build_object('rider', (COALESCE(data->'rider', '{}'::jsonb) - 'payoutPerDeliveryPaise')
        || '{"basePayPaise":3000,"baseKm":3,"perKmPaise":600,"peakBonusPaise":500,"peakStartHour":19,"peakEndHour":22,"dailyTarget":15,"dailyBonusPaise":5000,"codCashLimitPaise":200000,"tiffinPickupPaise":2000,"tiffinDropPaise":1000,"maxBatchDrops":15}'::jsonb)
    || jsonb_build_object('delivery', (COALESCE(data->'delivery', '{}'::jsonb) - 'feePaise' - 'freeAbovePaise')
        || '{"slabs":[{"minPaise":0,"feePaise":3000},{"minPaise":24900,"feePaise":2000},{"minPaise":50000,"feePaise":1000}],"platformFeePaise":500}'::jsonb)
    || '{"tiffin":{"deliveryPerMealPaise":1500,"allowCod":false,"maxBreakDays":15,"cancelFeePct":5,"cutoffs":{"breakfast":"21:00","lunch":"09:00","dinner":"15:00"}},
         "referral":{"enabled":true,"referrerRewardPaise":3000,"friendRewardPaise":3000,"minOrderPaise":14900,"validDays":30,"maxPerMonth":20}}'::jsonb;
