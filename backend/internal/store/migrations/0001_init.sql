-- MySoko initial schema. Money is stored in paise (integer).

CREATE TABLE users (
    id          BIGSERIAL PRIMARY KEY,
    phone       TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL DEFAULT '',
    avatar_url  TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
    block_reason TEXT NOT NULL DEFAULT '',
    last_seen_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE addresses (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label      TEXT NOT NULL DEFAULT 'Home',
    line1      TEXT NOT NULL,
    line2      TEXT NOT NULL DEFAULT '',
    landmark   TEXT NOT NULL DEFAULT '',
    city       TEXT NOT NULL,
    pincode    TEXT NOT NULL DEFAULT '',
    lat        DOUBLE PRECISION,
    lng        DOUBLE PRECISION,
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON addresses(user_id);

CREATE TABLE partners (
    id             BIGSERIAL PRIMARY KEY,
    phone          TEXT NOT NULL UNIQUE,
    owner_name     TEXT NOT NULL DEFAULT '',
    business_name  TEXT NOT NULL DEFAULT '',
    type           TEXT NOT NULL DEFAULT 'restaurant' CHECK (type IN ('restaurant','home_kitchen','store','grocery')),
    description    TEXT NOT NULL DEFAULT '',
    logo_url       TEXT NOT NULL DEFAULT '',
    cover_url      TEXT NOT NULL DEFAULT '',
    address        TEXT NOT NULL DEFAULT '',
    city           TEXT NOT NULL DEFAULT '',
    lat            DOUBLE PRECISION,
    lng            DOUBLE PRECISION,
    cuisines       TEXT NOT NULL DEFAULT '',
    is_pure_veg    BOOLEAN NOT NULL DEFAULT false,
    fssai          TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','blocked')),
    block_reason   TEXT NOT NULL DEFAULT '',
    is_open        BOOLEAN NOT NULL DEFAULT false,
    featured       BOOLEAN NOT NULL DEFAULT false,
    rating         NUMERIC(2,1) NOT NULL DEFAULT 4.2,
    commission_pct NUMERIC(5,2) NOT NULL DEFAULT 10,
    avg_prep_min   INT NOT NULL DEFAULT 25,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON partners(status, type);

CREATE TABLE admins (
    id            BIGSERIAL PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'ops' CHECK (role IN ('super','ops','support')),
    status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE otp_codes (
    id         BIGSERIAL PRIMARY KEY,
    phone      TEXT NOT NULL,
    app        TEXT NOT NULL,
    code_hash  TEXT NOT NULL,
    attempts   INT NOT NULL DEFAULT 0,
    consumed   BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON otp_codes(phone, app, created_at DESC);

CREATE TABLE sessions (
    id           TEXT PRIMARY KEY,
    subject_type TEXT NOT NULL CHECK (subject_type IN ('user','partner','admin')),
    subject_id   BIGINT NOT NULL,
    refresh_hash TEXT NOT NULL,
    user_agent   TEXT NOT NULL DEFAULT '',
    ip           TEXT NOT NULL DEFAULT '',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at   TIMESTAMPTZ NOT NULL,
    revoked_at   TIMESTAMPTZ
);
CREATE INDEX ON sessions(subject_type, subject_id);

CREATE TABLE categories (
    id        BIGSERIAL PRIMARY KEY,
    name      TEXT NOT NULL,
    icon_url  TEXT NOT NULL DEFAULT '',
    emoji     TEXT NOT NULL DEFAULT '',
    scope     TEXT NOT NULL DEFAULT 'food' CHECK (scope IN ('food','grocery','marketplace')),
    sort      INT NOT NULL DEFAULT 0,
    active    BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE menu_items (
    id          BIGSERIAL PRIMARY KEY,
    partner_id  BIGINT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    category_id BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_paise INT NOT NULL CHECK (price_paise >= 0),
    mrp_paise   INT NOT NULL DEFAULT 0,
    image_url   TEXT NOT NULL DEFAULT '',
    is_veg      BOOLEAN NOT NULL DEFAULT true,
    available   BOOLEAN NOT NULL DEFAULT true,
    bestseller  BOOLEAN NOT NULL DEFAULT false,
    kind        TEXT NOT NULL DEFAULT 'food' CHECK (kind IN ('food','grocery','product')),
    unit        TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON menu_items(partner_id);
CREATE INDEX ON menu_items(kind);

CREATE TABLE tiffin_plans (
    id             BIGSERIAL PRIMARY KEY,
    partner_id     BIGINT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    meal_type      TEXT NOT NULL DEFAULT 'lunch' CHECK (meal_type IN ('breakfast','lunch','dinner','lunch_dinner')),
    duration_days  INT NOT NULL CHECK (duration_days > 0),
    meals_per_day  INT NOT NULL DEFAULT 1 CHECK (meals_per_day > 0),
    price_paise    INT NOT NULL CHECK (price_paise >= 0),
    menu_preview   TEXT NOT NULL DEFAULT '',
    image_url      TEXT NOT NULL DEFAULT '',
    is_veg         BOOLEAN NOT NULL DEFAULT true,
    active         BOOLEAN NOT NULL DEFAULT true,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT NOT NULL REFERENCES users(id),
    plan_id         BIGINT NOT NULL REFERENCES tiffin_plans(id),
    partner_id      BIGINT NOT NULL REFERENCES partners(id),
    address         JSONB NOT NULL,
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled','completed')),
    meals_total     INT NOT NULL,
    meals_delivered INT NOT NULL DEFAULT 0,
    amount_paise    INT NOT NULL,
    payment_method  TEXT NOT NULL DEFAULT 'cod',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON subscriptions(user_id);
CREATE INDEX ON subscriptions(partner_id, status);

CREATE TABLE subscription_deliveries (
    id              BIGSERIAL PRIMARY KEY,
    subscription_id BIGINT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    date            DATE NOT NULL,
    slot            TEXT NOT NULL DEFAULT 'lunch',
    status          TEXT NOT NULL DEFAULT 'delivered' CHECK (status IN ('delivered','skipped')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (subscription_id, date, slot)
);

CREATE TABLE coupons (
    id                 BIGSERIAL PRIMARY KEY,
    code               TEXT NOT NULL UNIQUE,
    title              TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    discount_type      TEXT NOT NULL DEFAULT 'flat' CHECK (discount_type IN ('flat','percent')),
    value              INT NOT NULL CHECK (value > 0),
    max_discount_paise INT NOT NULL DEFAULT 0,
    min_order_paise    INT NOT NULL DEFAULT 0,
    usage_limit        INT NOT NULL DEFAULT 0,
    per_user_limit     INT NOT NULL DEFAULT 1,
    used_count         INT NOT NULL DEFAULT 0,
    first_order_only   BOOLEAN NOT NULL DEFAULT false,
    partner_id         BIGINT REFERENCES partners(id) ON DELETE CASCADE,
    valid_from         TIMESTAMPTZ NOT NULL DEFAULT now(),
    valid_to           TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days',
    active             BOOLEAN NOT NULL DEFAULT true,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
    id              BIGSERIAL PRIMARY KEY,
    code            TEXT NOT NULL UNIQUE,
    user_id         BIGINT NOT NULL REFERENCES users(id),
    partner_id      BIGINT NOT NULL REFERENCES partners(id),
    address         JSONB NOT NULL,
    status          TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','accepted','preparing','ready','out_for_delivery','delivered','cancelled','rejected')),
    subtotal_paise  INT NOT NULL,
    delivery_paise  INT NOT NULL DEFAULT 0,
    discount_paise  INT NOT NULL DEFAULT 0,
    total_paise     INT NOT NULL,
    coupon_code     TEXT NOT NULL DEFAULT '',
    payment_method  TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod','online')),
    payment_status  TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid','refunded')),
    notes           TEXT NOT NULL DEFAULT '',
    rider_name      TEXT NOT NULL DEFAULT '',
    rider_phone     TEXT NOT NULL DEFAULT '',
    rider_lat       DOUBLE PRECISION,
    rider_lng       DOUBLE PRECISION,
    rider_updated_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON orders(user_id, created_at DESC);
CREATE INDEX ON orders(partner_id, status);

CREATE TABLE order_items (
    id           BIGSERIAL PRIMARY KEY,
    order_id     BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id BIGINT REFERENCES menu_items(id) ON DELETE SET NULL,
    name         TEXT NOT NULL,
    price_paise  INT NOT NULL,
    qty          INT NOT NULL CHECK (qty > 0)
);
CREATE INDEX ON order_items(order_id);

CREATE TABLE order_events (
    id         BIGSERIAL PRIMARY KEY,
    order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status     TEXT NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    actor      TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON order_events(order_id);

CREATE TABLE coupon_redemptions (
    id         BIGSERIAL PRIMARY KEY,
    coupon_id  BIGINT NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
    user_id    BIGINT NOT NULL REFERENCES users(id),
    order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON coupon_redemptions(coupon_id, user_id);

CREATE TABLE banners (
    id           BIGSERIAL PRIMARY KEY,
    app          TEXT NOT NULL DEFAULT 'user' CHECK (app IN ('user','partner')),
    title        TEXT NOT NULL DEFAULT '',
    subtitle     TEXT NOT NULL DEFAULT '',
    image_url    TEXT NOT NULL DEFAULT '',
    bg_color     TEXT NOT NULL DEFAULT '',
    action_type  TEXT NOT NULL DEFAULT 'none' CHECK (action_type IN ('none','partner','recipe','coupon','url','tiffin')),
    action_value TEXT NOT NULL DEFAULT '',
    sort         INT NOT NULL DEFAULT 0,
    active       BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE app_config (
    app        TEXT PRIMARY KEY CHECK (app IN ('user','partner')),
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE recipes (
    id          BIGSERIAL PRIMARY KEY,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    story       TEXT NOT NULL DEFAULT '',
    cover_url   TEXT NOT NULL DEFAULT '',
    video_url   TEXT NOT NULL DEFAULT '',
    prep_min    INT NOT NULL DEFAULT 10,
    cook_min    INT NOT NULL DEFAULT 20,
    servings    INT NOT NULL DEFAULT 2,
    difficulty  TEXT NOT NULL DEFAULT 'easy' CHECK (difficulty IN ('easy','medium','hard')),
    is_veg      BOOLEAN NOT NULL DEFAULT true,
    tags        TEXT NOT NULL DEFAULT '',
    steps       JSONB NOT NULL DEFAULT '[]',
    published   BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE recipe_ingredients (
    id           BIGSERIAL PRIMARY KEY,
    recipe_id    BIGINT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    quantity     TEXT NOT NULL DEFAULT '',
    menu_item_id BIGINT REFERENCES menu_items(id) ON DELETE SET NULL,
    sort         INT NOT NULL DEFAULT 0
);
CREATE INDEX ON recipe_ingredients(recipe_id);

CREATE TABLE stories (
    id         BIGSERIAL PRIMARY KEY,
    title      TEXT NOT NULL,
    thumb_url  TEXT NOT NULL DEFAULT '',
    media_url  TEXT NOT NULL DEFAULT '',
    media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image','video')),
    caption    TEXT NOT NULL DEFAULT '',
    bg_color   TEXT NOT NULL DEFAULT '#FF6B35',
    recipe_id  BIGINT REFERENCES recipes(id) ON DELETE SET NULL,
    partner_id BIGINT REFERENCES partners(id) ON DELETE SET NULL,
    sort       INT NOT NULL DEFAULT 0,
    active     BOOLEAN NOT NULL DEFAULT true,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE support_tickets (
    id          BIGSERIAL PRIMARY KEY,
    opener_type TEXT NOT NULL CHECK (opener_type IN ('user','partner')),
    opener_id   BIGINT NOT NULL,
    order_id    BIGINT REFERENCES orders(id) ON DELETE SET NULL,
    subject     TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')),
    priority    TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON support_tickets(opener_type, opener_id);
CREATE INDEX ON support_tickets(status);

CREATE TABLE support_messages (
    id          BIGSERIAL PRIMARY KEY,
    ticket_id   BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('user','partner','admin')),
    sender_id   BIGINT NOT NULL,
    body        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON support_messages(ticket_id);

CREATE TABLE audit_logs (
    id         BIGSERIAL PRIMARY KEY,
    admin_id   BIGINT,
    action     TEXT NOT NULL,
    entity     TEXT NOT NULL,
    entity_id  TEXT NOT NULL DEFAULT '',
    meta       JSONB NOT NULL DEFAULT '{}',
    ip         TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
