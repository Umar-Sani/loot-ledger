# LootLedger

An isometric 3D RPG with a player marketplace, built with **PostgreSQL and MongoDB** for an Advanced Database Management Systems course.

Players walk around a generated open world, fight monsters and hordes in turn-based battles, duel each other, win gold and items, and trade the items at the marketplace in town. PostgreSQL records **who owns what**. MongoDB records **what things are** and **what happened in battle**.

![The desert, one of seven areas](docs/screenshots/world.jpg)

![Fighting the Query Lich, whose attacks are real SQL queries](docs/screenshots/boss.jpg)

| A horde | A duel between two players |
|---|---|
| ![Two Sand Wasps](docs/screenshots/horde.jpg) | ![Aria and Borin in a duel](docs/screenshots/duel.jpg) |

| Inventory | Marketplace |
|---|---|
| ![The inventory](docs/screenshots/inventory.jpg) | ![The marketplace](docs/screenshots/market.jpg) |

**Controls:** move with WASD, the arrow keys or the mouse. Press E to use the marketplace, blacksmith or leaderboard, I for your inventory and Esc for the menu. Walk up to a monster to fight it.

## Fighting

- **Block and potions are extras.** Switch them on together with an attack: they do not use up your turn. Block stops one hit completely, lasts one round and takes 3 rounds to recharge. Each kind of potion also takes 3 rounds, without holding up the others. You never see what the enemy will do next, so choosing the moment is the skill.
- **Hordes** are groups of 2 to 4 weaker enemies. Click one to choose your target.
- **Seven areas**, each with its own monsters and a boss. The map is generated from one seed, so it is the same for every player.
- **Duels:** challenge another player from the menu. You both choose in secret, and then the round plays out. No gold or items are at stake.
- **Weapons:** melee weapons do 10% more damage. Ranged weapons cannot be dodged and hit flying enemies harder. Magic ignores half of the enemy's defense.
- **Skills** are strong attacks that need a few turns to recharge. The Ancient Dragon and the Query Lich each drop their own skill the first time you beat them.
- **Enemies** can dodge, raise their guard or drink potions, depending on the monster.
- **The blacksmith** in town improves weapons and armor up to +5, for gold.
- **The Query Lich** (level 12, in the archive along the road past the ruins) attacks with real queries about you: how many items you carry, your rank, the weapon in your hand. The query, its answer and its time appear on screen, and the answer sets the damage.

## Run it

You need [Node.js 22+](https://nodejs.org), [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running) and [MongoDB](https://www.mongodb.com/try/download/community) (running on its default port, 27017).

```bash
npm install
npm run setup     # starts PostgreSQL in Docker, creates the tables and game data
npm run seed      # optional: adds demo players, battles and trades
npm start
```

Open <http://localhost:3000>. To log in as a demo player, use the names and password in [scripts/seed.js](scripts/seed.js). The player `Top` there is level 50 with the best gear, for trying the bosses.

To play as two people on one computer, open <http://localhost:3000> in one window and <http://127.0.0.1:3000> in another. It is the same game, but the browser keeps a separate login for each address. (A private window works too.) Place the windows side by side, because browsers pause hidden tabs. You do not see each other walking around; players meet through duels, the marketplace and the leaderboard.

### Commands

| Command | What it does |
|---|---|
| `npm start` | Starts the game |
| `npm test` | Runs all tests on separate test databases |
| `npm run password -- <username>` | Sets a new password for a player who forgot theirs |
| `npm run check` | Confirms both databases respond |
| `npm run demo:race` | Ten players buy the same sword at once |
| `npm run demo:deadlock` | Causes a deadlock, then shows the fix |
| `npm run benchmark` | Compares queries with and without indexes |
| `npm run reset` | **Deletes all game data** and starts again |

The demo and benchmark commands use temporary databases and do not touch the game.

## How the databases are used

| PostgreSQL | MongoDB |
|---|---|
| `users`, `characters`, `wallets` | `item_templates`: weapons, armor, potions and skills have different fields |
| `item_instances`: who owns each item | `monsters`: with embedded abilities, tricks and loot |
| `listings`, `trades` | `combat_logs`: one document per battle, with every turn embedded |
| `gold_ledger`, `battle_results`, `item_enhancements` | `spawn_points`: where each monster lives |
| | `defeated_spawns`: monsters waiting to return, removed by a TTL index |
| | `player_state`: position and settings |
| | `duels`: one document per duel, with both fighters and every round |

They are linked by `template_id` (an item's description) and `battle_id` (a battle's result). Foreign keys cannot cross databases, so the application handles these links.

### Concepts to look at

| Concept | Where |
|---|---|
| Transactions, row locks, deadlock prevention | `buy_listing` in [02_functions_triggers.sql](db/sql/02_functions_triggers.sql) |
| Preventing double payment | `enhance_item`, in the same file |
| Read-only queries with a limited role and a time limit | `runBossQuery` in [boss-queries.js](server/services/boss-queries.js) |
| Triggers | The gold ledger, in the same file |
| Constraints and partial unique indexes | [01_tables.sql](db/sql/01_tables.sql) |
| Views, materialized view, window functions | [03_views.sql](db/sql/03_views.sql) |
| Indexes and their effect | [04_indexes.sql](db/sql/04_indexes.sql), [benchmark results](docs/benchmark-results.md) |
| Roles and permissions | [05_roles.sql](db/sql/05_roles.sql) |
| Search, filters and pages | `searchListings` in [market.js](server/services/market.js) |
| MongoDB validation, unique and TTL indexes | [db/mongo/setup.js](db/mongo/setup.js) |
| Aggregation pipelines | [analytics.js](server/services/analytics.js) |
| Two players changing one document safely | `choose` and `moveOn` in [duels.js](server/services/duels.js) |
| Consistency across both databases | `settleBattle` in [battles.js](server/services/battles.js) |

## Folder structure

```
db/sql/        PostgreSQL tables, functions, triggers, views, indexes, roles
db/mongo/      MongoDB validation, indexes, items, monsters and spawn points
db/demos/      queries to run during a presentation
server/        routes (web requests), services (database code), game (combat rules)
public/        the game in the browser: plain HTML, CSS and JavaScript
  js/world/    the 3D world and battles, drawn with Three.js
  js/views/    the panels: marketplace, blacksmith, inventory, stats, settings
  assets/      3D models
scripts/       setup, demo data, demos and benchmark
tests/         automated tests
docs/          study guide, demo script, benchmark results, screenshots
```

**New to the code?** Start with the [study guide](docs/study-guide.md), then practice with the [database guide](docs/database-guide.md) and the [practice tasks](docs/practice-tasks.md). To present it, follow the [demo script](docs/demo-script.md). The original design is in [PLAN.md](PLAN.md).

## Troubleshooting

| Problem | Fix |
|---|---|
| The game is slow | It lowers its resolution by itself. If that is not enough: Menu, then Settings, then Graphics quality: Low |
| `failed to connect to the docker API` | Start Docker Desktop and wait until it is ready |
| `connect ECONNREFUSED 127.0.0.1:27017` | Start the MongoDB service |
| `password authentication failed` | `.env` was recreated but the old database remains. `docker compose down -v` **deletes all PostgreSQL game data**; run `npm run reset` afterwards |
| Port already in use | Change `PORT` or `PG_PORT` in `.env`; after changing `PG_PORT`, run `npm run setup` |

## Known limits

- It is designed to run on one computer for a course demo, not on the public internet: there is no HTTPS or limit on login attempts.
- Logins are kept in memory, so restarting the server logs everyone out.
- The server checks every fight and trade, but it trusts the browser about where the hero is standing.
- Who is online is also kept in memory, so duels need all players on the same server.
- If the server crashes at the exact moment between using a potion and saving the turn, that potion is lost.

## Credits

The 3D models are by [Kay Lousberg (KayKit)](https://kaylousberg.itch.io) and [Quaternius](https://quaternius.com), free to use under CC0. The list is in [CREDITS.txt](public/assets/CREDITS.txt). The 3D engine is [Three.js](https://threejs.org).
