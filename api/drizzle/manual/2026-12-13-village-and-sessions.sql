-- Brings a live database up to main as of 2026-12-13.
-- Safe to run more than once: every statement checks first.
-- Run it in the Neon SQL Editor (or psql) on the production branch.

BEGIN;

-- Location register: every address and order traced to the village.
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS county   text,
  ADD COLUMN IF NOT EXISTS place_id text;

ALTER TABLE customer_addresses
  ADD COLUMN IF NOT EXISTS county   text,
  ADD COLUMN IF NOT EXISTS place_id text;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS county     text,
  ADD COLUMN IF NOT EXISTS sub_county text,
  ADD COLUMN IF NOT EXISTS parish     text,
  ADD COLUMN IF NOT EXISTS village    text,
  ADD COLUMN IF NOT EXISTS place_id   text;

CREATE INDEX IF NOT EXISTS idx_orders_district ON orders (district);
CREATE INDEX IF NOT EXISTS idx_orders_place    ON orders (place_id);

-- Session timeouts: last activity by the person, for the 30-minute idle rule.
ALTER TABLE customer_sessions ADD COLUMN IF NOT EXISTS last_seen_at text;
ALTER TABLE admin_sessions    ADD COLUMN IF NOT EXISTS last_seen_at text;

COMMIT;

-- Check: should list 13 rows.
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('customers', 'county'), ('customers', 'place_id'),
    ('customer_addresses', 'county'), ('customer_addresses', 'place_id'),
    ('orders', 'county'), ('orders', 'sub_county'), ('orders', 'parish'),
    ('orders', 'village'), ('orders', 'place_id'),
    ('customer_sessions', 'last_seen_at'), ('admin_sessions', 'last_seen_at'),
    ('orders', 'district'), ('orders', 'region')
  )
ORDER BY table_name, column_name;
