-- PostgreSQL indexes primary keys and UNIQUE columns itself, but not foreign keys.

-- A player's inventory.
CREATE INDEX IF NOT EXISTS item_owner_idx ON item_instances (owner_id) WHERE consumed_at IS NULL;

-- Market page, newest first. Partial: sold listings take no space in it.
CREATE INDEX IF NOT EXISTS listing_active_idx ON listings (created_at DESC) WHERE status = 'active';

-- Market sorted by price, in either direction.
CREATE INDEX IF NOT EXISTS listing_price_idx ON listings (price, id) WHERE status = 'active';

-- One seller's own listings.
CREATE INDEX IF NOT EXISTS listing_seller_idx ON listings (seller_id) WHERE status = 'active';

-- Trade and gold history for one player, newest first (compound indexes).
CREATE INDEX IF NOT EXISTS trade_buyer_idx  ON trades (buyer_id, traded_at DESC);
CREATE INDEX IF NOT EXISTS trade_seller_idx ON trades (seller_id, traded_at DESC);
CREATE INDEX IF NOT EXISTS trade_item_idx   ON trades (item_id);
CREATE INDEX IF NOT EXISTS ledger_user_idx  ON gold_ledger (user_id, id DESC);
