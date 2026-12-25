-- What is for sale right now.
CREATE OR REPLACE VIEW active_market AS
SELECT l.id AS listing_id, l.item_id, i.template_id, l.price,
       l.seller_id, u.username AS seller_name, l.created_at
FROM listings l
JOIN item_instances i ON i.id = l.item_id
JOIN users u          ON u.id = l.seller_id
WHERE l.status = 'active';

-- Window function: players with equal results share the same rank.
CREATE OR REPLACE VIEW leaderboard AS
SELECT RANK() OVER (ORDER BY level DESC, xp DESC, wins DESC) AS rank,
       user_id, name, level, xp, wins, losses
FROM characters;

-- Materialized: the result is stored, so reading it is fast but it can be out
-- of date until REFRESH MATERIALIZED VIEW runs.
CREATE MATERIALIZED VIEW IF NOT EXISTS item_price_stats AS
SELECT i.template_id,
       COUNT(*)::INTEGER      AS times_sold,
       ROUND(AVG(t.price), 1)::FLOAT AS average_price,
       MIN(t.price)           AS lowest_price,
       MAX(t.price)           AS highest_price
FROM trades t
JOIN item_instances i ON i.id = t.item_id
GROUP BY i.template_id;

-- Needed by REFRESH ... CONCURRENTLY, which lets people read during a refresh.
CREATE UNIQUE INDEX IF NOT EXISTS item_price_stats_key ON item_price_stats (template_id);
