-- Hybrid partner pricing:
--   basic   = fixed monthly fee (default ₹3,999), 0% commission.
--   express = no monthly fee, commission % on food value (default 10%) capped per calendar month.
-- Delivery is the same for both; only tiffin/subscription deliveries are batched.

ALTER TABLE partners
    ADD COLUMN billing_plan TEXT NOT NULL DEFAULT 'basic' CHECK (billing_plan IN ('basic','express')),
    ADD COLUMN commission_cap_paise INT NOT NULL DEFAULT 999900 CHECK (commission_cap_paise >= 0), -- 0 = no cap
    ADD COLUMN plan_changed_at TIMESTAMPTZ;

ALTER TABLE partners ALTER COLUMN monthly_fee_paise SET DEFAULT 399900;
UPDATE partners SET monthly_fee_paise = 399900 WHERE monthly_fee_paise = 49900;

ALTER TABLE orders
    ADD COLUMN commission_pct NUMERIC(5,2) NOT NULL DEFAULT 0;  -- snapshot of the partner's rate when the order was placed

CREATE INDEX ON orders(partner_id, created_at);
