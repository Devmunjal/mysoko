-- Longer tiffin passes get a percentage off the kitchen's price (funded by the kitchen; commission and GST
-- are on the discounted food value). Default: 14+ days → 3%, 26+ days → 5%.
ALTER TABLE subscriptions ADD COLUMN offer_paise INT NOT NULL DEFAULT 0;

UPDATE app_config SET data = jsonb_set(data, '{tiffin}', COALESCE(data->'tiffin', '{}'::jsonb)
    || '{"longPassOffers":[{"minDays":14,"pct":3},{"minDays":26,"pct":5}]}'::jsonb)
 WHERE app = 'user';
