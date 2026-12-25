-- Reports to run during the demo. Run them all with:
--   docker compose exec -T postgres psql -U loot loot_ledger_simple < db/demos/reports.sql
-- (PowerShell: Get-Content db/demos/reports.sql | docker compose exec -T postgres psql -U loot loot_ledger_simple)

\echo 'Leaderboard (view with a window function)'
SELECT * FROM leaderboard ORDER BY rank LIMIT 5;

\echo 'Each sale next to the average of that item''s last 5 sales (window function)'
SELECT i.template_id, t.price,
       ROUND(AVG(t.price) OVER (PARTITION BY i.template_id ORDER BY t.traded_at, t.id
             ROWS BETWEEN 4 PRECEDING AND CURRENT ROW), 1) AS average_of_last_5
FROM trades t JOIN item_instances i ON i.id = t.item_id
ORDER BY i.template_id, t.traded_at LIMIT 15;

\echo 'Proof: wallets that do not match their ledger (should be 0 rows)'
SELECT w.user_id, w.gold, SUM(g.delta) AS ledger_total
FROM wallets w LEFT JOIN gold_ledger g USING (user_id)
GROUP BY w.user_id, w.gold
HAVING w.gold <> COALESCE(SUM(g.delta), 0);

\echo 'The analyst role can read trades...'
SET ROLE analyst;
SELECT count(*) AS trades FROM trades;
\echo '...but not password hashes (an error is expected here)'
SELECT password_hash FROM users;
RESET ROLE;
