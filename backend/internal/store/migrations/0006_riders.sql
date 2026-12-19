-- Delivery partners (riders): own Android app, phone-OTP login, live location, per-delivery payout, COD cash tracking.

CREATE TABLE riders (
    id              BIGSERIAL PRIMARY KEY,
    phone           TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL DEFAULT '',
    city            TEXT NOT NULL DEFAULT '',
    vehicle         TEXT NOT NULL DEFAULT 'bike' CHECK (vehicle IN ('bike','scooter','cycle','ev','other')),
    vehicle_no      TEXT NOT NULL DEFAULT '',
    photo_url       TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','blocked')),
    block_reason    TEXT NOT NULL DEFAULT '',
    is_online       BOOLEAN NOT NULL DEFAULT false,
    lat             DOUBLE PRECISION,
    lng             DOUBLE PRECISION,
    heading         DOUBLE PRECISION,
    speed           DOUBLE PRECISION,
    battery         INT,
    location_at     TIMESTAMPTZ,
    last_seen_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON riders(status, is_online);

ALTER TABLE orders
    ADD COLUMN rider_id            BIGINT REFERENCES riders(id) ON DELETE SET NULL,
    ADD COLUMN rider_assigned_at   TIMESTAMPTZ,
    ADD COLUMN picked_up_at        TIMESTAMPTZ,
    ADD COLUMN delivered_at        TIMESTAMPTZ,
    ADD COLUMN rider_payout_paise  INT NOT NULL DEFAULT 0,
    ADD COLUMN cod_collected_paise INT NOT NULL DEFAULT 0;
CREATE INDEX ON orders(rider_id, status);

-- Money between My Soko and a rider: payouts we make, and COD cash the rider hands in.
CREATE TABLE rider_settlements (
    id           BIGSERIAL PRIMARY KEY,
    rider_id     BIGINT NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('payout','cash_deposit')),
    amount_paise INT NOT NULL CHECK (amount_paise > 0),
    note         TEXT NOT NULL DEFAULT '',
    admin_id     BIGINT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON rider_settlements(rider_id, created_at DESC);

ALTER TABLE sessions DROP CONSTRAINT sessions_subject_type_check,
    ADD CONSTRAINT sessions_subject_type_check CHECK (subject_type IN ('user','partner','admin','rider'));
ALTER TABLE app_config DROP CONSTRAINT app_config_app_check,
    ADD CONSTRAINT app_config_app_check CHECK (app IN ('user','partner','rider'));
ALTER TABLE support_tickets DROP CONSTRAINT support_tickets_opener_type_check,
    ADD CONSTRAINT support_tickets_opener_type_check CHECK (opener_type IN ('user','partner','rider'));
ALTER TABLE support_messages DROP CONSTRAINT support_messages_sender_type_check,
    ADD CONSTRAINT support_messages_sender_type_check CHECK (sender_type IN ('user','partner','admin','rider'));
