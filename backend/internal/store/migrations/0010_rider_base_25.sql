-- Rider base pay is ₹25 per order (up to 3 km), as agreed.
UPDATE app_config SET data = jsonb_set(data, '{rider,basePayPaise}', '2500'::jsonb) WHERE app = 'rider';
