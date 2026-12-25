# LootLedger

A turn-based RPG with a player marketplace, built with **PostgreSQL and MongoDB** for an Advanced Database Management Systems course.

Players fight monsters, win gold and items, and trade the items with each other. PostgreSQL records **who owns what**. MongoDB records **what things are** and **what happened in battle**.

| Battle | Gold ledger |
|---|---|
| ![Battle screen](docs/screenshots/battle.jpg) | ![Character screen with the gold ledger](docs/screenshots/character.jpg) |

> **This branch is the simple first version**, without the 3D world. It uses its own databases, named `loot_ledger_simple`, so it does not change the data of the 3D version on `main`.

## Run it

You need [Node.js 22+](https://nodejs.org), [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running) and [MongoDB](https://www.mongodb.com/try/download/community) (running on its default port, 27017).

```bash
npm install
npm run setup     # starts PostgreSQL in Docker, creates the tables and game data
npm run seed      # optional: adds demo players, battles and trades
npm start
```

Open <http://localhost:3000>. To log in as a demo player, use the names and password in [scripts/seed.js](scripts/seed.js).

To play as two people on one computer, open a second, private browser window. The two windows then have separate logins.

### Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the game |
| `npm test` | Runs all tests on separate test databases |
| `npm run check` | Confirms both databases respond |
| `npm run demo:race` | Ten players buy the same sword at once |
| `npm run demo:deadlock` | Causes a deadlock, then shows the fix |
| `npm run benchmark` | Compares queries with and without indexes |
| `npm run reset` | **Deletes all game data** and starts again |

The demo and benchmark commands use temporary databases and do not touch the game.

## How the databases are used

| PostgreSQL | MongoDB |
|---|---|
| `users`, `characters`, `wallets` | `item_templates`: weapons, armor and potions have different fields |
| `item_instances`: who owns each item | `monsters`: with embedded abilities and loot |
| `listings`, `trades` | `combat_logs`: one document per battle, with every turn embedded |
| `gold_ledger`, `battle_results` | |

They are linked by `template_id` (an item's description) and `battle_id` (a battle's result). Foreign keys cannot cross databases, so the application handles these links.

### Concepts to look at

| Concept | Where |
|---|---|
| Transactions, row locks, deadlock prevention | `buy_listing` in [02_functions_triggers.sql](db/sql/02_functions_triggers.sql) |
| Triggers | The gold ledger, in the same file |
| Constraints and partial unique indexes | [01_tables.sql](db/sql/01_tables.sql) |
| Views, materialized view, window functions | [03_views.sql](db/sql/03_views.sql) |
| Indexes and their effect | [04_indexes.sql](db/sql/04_indexes.sql), [benchmark results](docs/benchmark-results.md) |
| Roles and permissions | [05_roles.sql](db/sql/05_roles.sql) |
| MongoDB validation and indexes | [db/mongo/setup.js](db/mongo/setup.js) |
| Aggregation pipelines | [analytics.js](server/services/analytics.js) |
| Consistency across both databases | `settleBattle` in [battles.js](server/services/battles.js) |

## Folder structure

```
db/sql/        PostgreSQL tables, functions, triggers, views, indexes, roles
db/mongo/      MongoDB validation, indexes, items and monsters
db/demos/      queries to run during a presentation
server/        routes (web requests), services (database code), game (combat rules)
public/        the website: plain HTML, CSS and JavaScript
scripts/       setup, demo data, demos and benchmark
tests/         automated tests
docs/          study guide, demo script, benchmark results, screenshots
```

**New to the code?** Start with the [study guide](docs/study-guide.md), then practice with the [database guide](docs/database-guide.md) and the [practice tasks](docs/practice-tasks.md). To present it, follow the [demo script](docs/demo-script.md). The original design is in [PLAN.md](PLAN.md).

## Troubleshooting

| Problem | Fix |
|---|---|
| `failed to connect to the docker API` | Start Docker Desktop and wait until it is ready |
| `connect ECONNREFUSED 127.0.0.1:27017` | Start the MongoDB service |
| `password authentication failed` | `.env` was recreated but the old database remains. `docker compose down -v` **deletes all PostgreSQL game data**; run `npm run reset` afterwards |
| Port already in use | Change `PORT` or `PG_PORT` in `.env`; after changing `PG_PORT`, run `npm run setup` |

## Known limits

- It is designed to run on one computer for a course demo, not on the public internet: there is no HTTPS or limit on login attempts.
- Logins are kept in memory, so restarting the server logs everyone out.
- If the server crashes at the exact moment between using a potion and saving the turn, that potion is lost.
