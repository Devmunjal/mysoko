-- Raise the stored Basic plan fee from the old ₹499 default to ₹3,999 and add the Express plan terms.
UPDATE app_config
SET data = jsonb_set(data, '{billing}', COALESCE(data->'billing', '{}'::jsonb)
           || jsonb_build_object('monthlyFeePaise', 399900)
           || jsonb_build_object('expressCommissionPct', COALESCE(data->'billing'->'expressCommissionPct', '10'::jsonb))
           || jsonb_build_object('expressCapPaise', COALESCE(data->'billing'->'expressCapPaise', '999900'::jsonb)))
WHERE COALESCE((data->'billing'->>'monthlyFeePaise')::int, 49900) = 49900;
