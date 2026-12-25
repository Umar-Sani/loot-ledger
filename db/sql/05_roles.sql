-- A read-only role for reports. It has no access to users, so no password hashes.
DO $$
BEGIN
  CREATE ROLE analyst NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;  -- roles are shared by all databases, so it may already exist
END $$;

GRANT USAGE ON SCHEMA public TO analyst;
GRANT SELECT ON characters, item_instances, listings, trades, gold_ledger, battle_results,
                item_enhancements,
                active_market, leaderboard, item_price_stats TO analyst;
