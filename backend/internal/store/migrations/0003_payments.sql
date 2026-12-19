-- Online payments (Razorpay). Orders/subscriptions paid online wait in payment_pending until the gateway confirms.

ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
    CHECK (status IN ('payment_pending','placed','accepted','preparing','ready','out_for_delivery','delivered','cancelled','rejected'));

ALTER TABLE subscriptions DROP CONSTRAINT subscriptions_status_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
    CHECK (status IN ('payment_pending','active','paused','cancelled','completed'));
ALTER TABLE subscriptions ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending';

ALTER TABLE partner_payments DROP CONSTRAINT partner_payments_method_check;
ALTER TABLE partner_payments ADD CONSTRAINT partner_payments_method_check
    CHECK (method IN ('upi','cash','bank','card','other','razorpay'));

CREATE TABLE payments (
    id             BIGSERIAL PRIMARY KEY,
    purpose        TEXT NOT NULL CHECK (purpose IN ('order','subscription','partner_fee')),
    ref_id         BIGINT NOT NULL,
    payer_type     TEXT NOT NULL CHECK (payer_type IN ('user','partner')),
    payer_id       BIGINT NOT NULL,
    amount_paise   INT NOT NULL CHECK (amount_paise > 0),
    gateway        TEXT NOT NULL DEFAULT 'razorpay',
    gateway_ref    TEXT NOT NULL DEFAULT '',
    gateway_payment_id TEXT NOT NULL DEFAULT '',
    checkout_url   TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed','expired')),
    meta           JSONB NOT NULL DEFAULT '{}',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at        TIMESTAMPTZ
);
CREATE INDEX ON payments(purpose, ref_id);
CREATE UNIQUE INDEX ON payments(gateway, gateway_ref) WHERE gateway_ref <> '';
