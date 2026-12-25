# Demo script (about 6 minutes)

**Before you start:** Docker Desktop and MongoDB are running, `npm run setup` and `npm run seed` are done, and `npm start` is running. Open one normal and one private browser window, and log in as two different demo players. Keep a terminal open in the project folder.

| Time | Do | Say |
|---|---|---|
| 0:00 | Walk around the town, then press Esc to show Stats | "PostgreSQL records who owns what. MongoDB records what things are and what happened in battle." |
| 0:30 | Walk east and beat a Goblin | "Each turn is added to one MongoDB document. The reward is paid in PostgreSQL." |
| 1:15 | Open the menu, then Ledger | "A trigger writes every gold change. The ledger cannot be edited." |
| 1:45 | At the marketplace, sell an item in window 1 and buy it in window 2 | "The gold, item and trade change in one transaction." |
| 2:30 | Run `npm run demo:race` | "Ten people buy one sword at once. One succeeds, and no gold is lost or created." |
| 3:15 | Run `npm run demo:deadlock` | "This is what goes wrong without a fixed locking order, and how we fixed it." |
| 4:00 | Open `docs/benchmark-results.md` | "The same queries before and after adding indexes." |
| 4:30 | Read the leaderboard in town, then its Statistics tab | "Window functions in PostgreSQL, aggregation pipelines in MongoDB." |
| 5:00 | Fight the Query Lich, along the road past the ruins. Press Defend when a query is announced | "This boss attacks with real queries. They run read-only, as a limited role, and the result decides the damage." |

**For the boss:** any player can start the fight, but it takes about level 12 and good gear to win. Losing costs nothing, so it is safe to show.

**If asked for more:** the defeated Goblin returns after 45 seconds, using a TTL index in MongoDB; `db/demos/two_terminals.sql` shows a buyer waiting on a lock, and `db/demos/reports.sql` and `reports.mongodb.js` have queries to run live.

**Backup plan:** record the demo beforehand in case Docker does not start on the day.
