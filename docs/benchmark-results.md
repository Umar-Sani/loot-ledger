# Index benchmark

Dataset: 200,000 trades, 200,500 listings (500 active) and 100,000 battles.
Each time is the median of 7 runs. PostgreSQL times come from `EXPLAIN ANALYZE`.
MongoDB times are measured from Node.js, so they include the trip to the server.

Created by `npm run benchmark`. Running it again replaces this file, and times vary between computers.

| Query | Before (ms) | After (ms) | Times faster | Before: how | After: how |
|---|---|---|---|---|---|
| A player's latest 20 purchases | 31.99 | 0.15 | 212 | Seq Scan | Index Scan |
| Newest 50 active listings | 0.53 | 0.12 | 4 | Bitmap Heap Scan, Bitmap Index Scan | Index Scan |
| Sales history of one item | 23.08 | 0.18 | 128 | Seq Scan | Bitmap Heap Scan, Bitmap Index Scan |
| A player's latest 10 battles | 81.91 | 3.66 | 22 | COLLSCAN, 100,000 documents read | IXSCAN, 10 documents read |

"Seq Scan" and "COLLSCAN" mean the database read everything. "Index Scan", "Bitmap" scans and "IXSCAN" mean it used an index to go straight to the matching data.

The active listings query was already quick "before" because the unique index that allows only one active listing per item also skips sold listings. The extra index only saves sorting them by date.

The queries are in `scripts/benchmark.js` and the indexes in `db/sql/04_indexes.sql` and `db/mongo/setup.js`.
