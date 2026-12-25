-- TRIGGER 1: every change to a wallet writes a ledger row.
-- The code changing the gold can first say why:
--   SELECT set_config('app.gold_reason', 'battle', true);
CREATE OR REPLACE FUNCTION log_gold_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  change INTEGER;
BEGIN
  IF TG_OP = 'INSERT' THEN
    change := NEW.gold;             -- starting gold
  ELSE
    change := NEW.gold - OLD.gold;
  END IF;

  IF change <> 0 THEN
    INSERT INTO gold_ledger (user_id, delta, balance_after, reason)
    VALUES (NEW.user_id, change, NEW.gold,
            COALESCE(NULLIF(current_setting('app.gold_reason', true), ''), 'unspecified'));
  END IF;
  RETURN NULL;                      -- ignored for AFTER triggers
END $$;

CREATE OR REPLACE TRIGGER wallet_ledger
AFTER INSERT OR UPDATE OF gold ON wallets
FOR EACH ROW EXECUTE FUNCTION log_gold_change();


-- TRIGGER 2: the ledger is append-only. History cannot be edited.
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be changed or deleted', TG_TABLE_NAME;
END $$;

CREATE OR REPLACE TRIGGER ledger_append_only
BEFORE UPDATE OR DELETE ON gold_ledger
FOR EACH ROW EXECUTE FUNCTION forbid_change();


-- FUNCTION: buy an item. It runs inside one transaction, so either every
-- step happens or none does. Returns the new trade's id.
--
-- Error codes, which the server turns into messages for the player:
--   LL001 no such listing     LL002 no longer for sale
--   LL003 your own listing    LL004 not enough gold
CREATE OR REPLACE FUNCTION buy_listing(p_listing_id INTEGER, p_buyer_id INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  v_listing    listings%ROWTYPE;
  v_buyer_gold INTEGER;
  v_trade_id   INTEGER;
BEGIN
  -- 1. Lock the listing. A second buyer WAITS here until the first commits,
  --    and then reads the updated status.
  SELECT * INTO v_listing FROM listings WHERE id = p_listing_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found' USING ERRCODE = 'LL001';
  END IF;
  IF v_listing.status <> 'active' THEN
    RAISE EXCEPTION 'This item is no longer for sale' USING ERRCODE = 'LL002';
  END IF;
  IF v_listing.seller_id = p_buyer_id THEN
    RAISE EXCEPTION 'You cannot buy your own item' USING ERRCODE = 'LL003';
  END IF;

  -- 2. Lock the item.
  PERFORM 1 FROM item_instances WHERE id = v_listing.item_id FOR UPDATE;

  -- 3. Lock both wallets, always lowest user id first. If two players buy from
  --    each other at once, both lock in the same order, so no deadlock.
  PERFORM 1 FROM wallets
  WHERE user_id IN (p_buyer_id, v_listing.seller_id)
  ORDER BY user_id
  FOR UPDATE;

  -- 4. Check the buyer can pay.
  SELECT gold INTO v_buyer_gold FROM wallets WHERE user_id = p_buyer_id;
  IF v_buyer_gold IS NULL OR v_buyer_gold < v_listing.price THEN
    RAISE EXCEPTION 'You do not have enough gold' USING ERRCODE = 'LL004';
  END IF;

  -- 5. Move the gold. The trigger writes both ledger rows.
  PERFORM set_config('app.gold_reason', 'bought item #' || v_listing.item_id, true);
  UPDATE wallets SET gold = gold - v_listing.price WHERE user_id = p_buyer_id;
  PERFORM set_config('app.gold_reason', 'sold item #' || v_listing.item_id, true);
  UPDATE wallets SET gold = gold + v_listing.price WHERE user_id = v_listing.seller_id;
  PERFORM set_config('app.gold_reason', '', true);

  -- 6. Hand over the item, close the listing and record the trade.
  UPDATE item_instances SET owner_id = p_buyer_id, acquired_at = now()
  WHERE id = v_listing.item_id;

  UPDATE listings SET status = 'sold', closed_at = now() WHERE id = p_listing_id;

  INSERT INTO trades (listing_id, item_id, buyer_id, seller_id, price)
  VALUES (p_listing_id, v_listing.item_id, p_buyer_id, v_listing.seller_id, v_listing.price)
  RETURNING id INTO v_trade_id;

  RETURN v_trade_id;
END $$;


-- FUNCTION: enhance an item by one level. The gold and the item change together
-- or not at all. The server works out the cost, because rarities are in MongoDB.
-- p_expected_level is the level the player saw, so a double click pays once.
--
--   LL004 not enough gold     LL005 not your item     LL006 listed for sale
--   LL007 level has changed   LL008 already at the highest level
CREATE OR REPLACE FUNCTION enhance_item(
  p_item_id INTEGER, p_user_id INTEGER, p_expected_level INTEGER, p_cost INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  v_level INTEGER;
BEGIN
  -- Same order as buy_listing: first the item, then the wallet.
  SELECT enhancement INTO v_level FROM item_instances
  WHERE id = p_item_id AND owner_id = p_user_id AND consumed_at IS NULL FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You do not have that item' USING ERRCODE = 'LL005';
  END IF;
  IF EXISTS (SELECT 1 FROM listings WHERE item_id = p_item_id AND status = 'active') THEN
    RAISE EXCEPTION 'That item is listed for sale' USING ERRCODE = 'LL006';
  END IF;
  IF v_level <> p_expected_level THEN
    RAISE EXCEPTION 'That item was already enhanced' USING ERRCODE = 'LL007';
  END IF;
  IF v_level >= 5 THEN
    RAISE EXCEPTION 'That item is already at its highest level' USING ERRCODE = 'LL008';
  END IF;

  PERFORM set_config('app.gold_reason', 'enhanced item #' || p_item_id || ' to +' || v_level + 1, true);
  UPDATE wallets SET gold = gold - p_cost WHERE user_id = p_user_id AND gold >= p_cost;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You do not have enough gold' USING ERRCODE = 'LL004';
  END IF;
  PERFORM set_config('app.gold_reason', '', true);

  UPDATE item_instances SET enhancement = v_level + 1 WHERE id = p_item_id;
  INSERT INTO item_enhancements (item_id, user_id, new_level, cost)
  VALUES (p_item_id, p_user_id, v_level + 1, p_cost);
  RETURN v_level + 1;
END $$;
