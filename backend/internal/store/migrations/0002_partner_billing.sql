-- Partners pay My Soko a monthly platform subscription. Unpaid partners can be blocked (manually or automatically).

ALTER TABLE partners
    ADD COLUMN monthly_fee_paise INT NOT NULL DEFAULT 49900,
    ADD COLUMN paid_until DATE NOT NULL DEFAULT (CURRENT_DATE + 30),
    ADD COLUMN blocked_for_dues BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE partner_payments (
    id           BIGSERIAL PRIMARY KEY,
    partner_id   BIGINT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    amount_paise INT NOT NULL CHECK (amount_paise >= 0),
    months       INT NOT NULL CHECK (months BETWEEN 1 AND 24),
    method       TEXT NOT NULL DEFAULT 'upi' CHECK (method IN ('upi','cash','bank','card','other')),
    reference    TEXT NOT NULL DEFAULT '',
    note         TEXT NOT NULL DEFAULT '',
    period_from  DATE NOT NULL,
    period_to    DATE NOT NULL,
    admin_id     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON partner_payments(partner_id, created_at DESC);
