-- DEMO: watch one buyer wait for another. Needs the demo data (npm run seed).
-- Open two terminals and connect each one:
--   docker compose exec postgres psql -U loot loot_ledger_simple
-- Then paste the steps in order. Everything is rolled back at the end.

-- STEP 1, both terminals: pick the same listing and two buyers who can pay.
SELECT listing_id AS listing, price, seller_id FROM active_market ORDER BY price, listing_id LIMIT 1 \gset
SELECT min(user_id) AS buyer1, max(user_id) AS buyer2 FROM wallets
WHERE user_id <> :seller_id AND gold >= :price \gset
\echo listing :listing costs :price, buyers are :buyer1 and :buyer2

-- STEP 2, terminal 1: buy it, but do not commit yet.
BEGIN;
SELECT buy_listing(:listing, :buyer1);

-- STEP 3, terminal 2: try to buy the same listing. This WAITS.
BEGIN;
SELECT buy_listing(:listing, :buyer2);

-- STEP 4, terminal 1: undo the purchase. Terminal 2 stops waiting and succeeds,
-- because the item is for sale again. With COMMIT here instead, terminal 2
-- would get "This item is no longer for sale".
ROLLBACK;

-- STEP 5, terminal 2: undo this purchase too.
ROLLBACK;
