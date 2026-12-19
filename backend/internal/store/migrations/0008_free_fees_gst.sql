-- Orders of ₹200+ pay no delivery fee and no platform fee; smaller orders pay ₹30 + ₹5.
-- 5% GST on food is now shown and charged as its own line (orders and tiffin passes).
ALTER TABLE orders ADD COLUMN gst_paise INT NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN gst_paise INT NOT NULL DEFAULT 0;

UPDATE app_config SET data = jsonb_set(data, '{delivery}', COALESCE(data->'delivery', '{}'::jsonb)
    || '{"slabs":[{"minPaise":0,"feePaise":3000},{"minPaise":20000,"feePaise":0}],"platformFeePaise":500,"platformFeeFreeAbovePaise":20000,"foodGstPct":5}'::jsonb)
 WHERE app = 'user';

-- Cash on delivery is off for now (online payment only). Admins can switch it back on in App settings.
UPDATE app_config SET data = jsonb_set(data, '{features,cod}', 'false'::jsonb) WHERE app = 'user';
