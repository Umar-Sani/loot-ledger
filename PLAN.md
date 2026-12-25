# LootLedger: Project Plan

A small web game. Players fight monsters in turn-based battles, win gold and items, and trade items with each other. The game is deliberately simple so the effort goes into the databases.

**Core idea:** PostgreSQL records *who owns what*. MongoDB records *what things are* and *what happened in battle*.

> This is the plan for version 1. The 3D world was added afterwards; the [README](README.md) describes the finished game.

## 1. Scope

**Included**
- Register, log in, one character per user
- 5 monsters and 20 item types
- Combat with three actions: Attack, Defend, Use Potion
- Inventory with one weapon slot and one armor slot
- Fixed-price marketplace: list, cancel, buy
- Leaderboard and analytics page

**Not included:** maps, movement, animation, multiplayer combat, guilds, crafting, chat, real money

**Only if time remains:** timed auctions, quests

## 2. Technology

| Part | Choice | Reason |
|---|---|---|
| SQL | PostgreSQL 17 in Docker | Not installed on this PC, but Docker is |
| NoSQL | MongoDB 9 | Already installed and running |
| Server | Node.js 22, Express | Already installed; one language throughout |
| Database access | `pg` and `mongodb` drivers, no ORM | Every query stays visible and explainable |
| Frontend | Plain HTML, CSS, JavaScript | No framework or build step to learn |
| Login | Server sessions, `bcryptjs` password hashes | Simple and safe enough for a local project |

## 3. PostgreSQL design

| Table | Main columns | Important rules |
|---|---|---|
| `users` | id, username, password_hash, created_at | username unique |
| `characters` | id, user_id, name, level, xp, max_hp, attack, defense, wins, losses | user_id unique |
| `wallets` | user_id, gold | `CHECK (gold >= 0)` |
| `item_instances` | id, template_id, owner_id, equipped_slot, acquired_at, consumed_at | unique (owner_id, equipped_slot) when equipped |
| `listings` | id, item_id, seller_id, price, status, created_at, closed_at | price > 0; only one active listing per item |
| `trades` | id, listing_id, item_id, buyer_id, seller_id, price, traded_at | listing_id unique; buyer is not seller |
| `gold_ledger` | id, user_id, delta, balance_after, reason, created_at | written only by a trigger |
| `battle_results` | battle_id, user_id, result, gold, xp, settled_at | battle_id is the primary key, so a battle counts once |

```mermaid
erDiagram
    users ||--o| characters : has
    users ||--|| wallets : has
    users ||--o{ item_instances : owns
    users ||--o{ gold_ledger : records
    users ||--o{ battle_results : earns
    users ||--o{ listings : sells
    users ||--o{ trades : "buys or sells"
    item_instances ||--o{ listings : "listed as"
    item_instances ||--o{ trades : "traded in"
    listings ||--o| trades : "results in"
```

Used potions are marked with `consumed_at` rather than deleted, so trade history stays valid.

**Other database objects**
- **Function `buy_listing(listing_id, buyer_id)`**: the whole purchase
- **Trigger on `wallets`**: writes every gold change, including starting gold, to `gold_ledger`
- **View `active_market`**: active listings with seller names
- **Materialized view `item_price_stats`**: average, lowest and highest price per item type
- **Role `analyst`**: read-only access to reporting data, with no access to password hashes

## 4. MongoDB design

**`item_templates`**: fields vary by item type
```js
{ _id: "iron_sword", name: "Iron Sword", type: "weapon", rarity: "common", damage: 8, critChance: 0.1 }
{ _id: "health_potion", name: "Health Potion", type: "potion", rarity: "common", heals: 40 }
```

**`monsters`**: abilities and loot are embedded
```js
{ _id: "goblin", name: "Goblin", level: 1, hp: 40, attack: 8, defense: 2,
  abilities: [{ name: "Stab", multiplier: 1.3, chance: 0.2 }],
  rewards: { xp: 30, goldMin: 10, goldMax: 20 },
  loot: [{ templateId: "health_potion", chance: 0.3 }] }
```

**`combat_logs`**: one document per battle, holding both its live state and its history
```js
{ _id: ObjectId, userId: 1, monsterId: "goblin", status: "active", // active | won | lost
  playerHp: 82, monsterHp: 15, turnNo: 2,
  turns: [{ n: 1, action: "attack", dealt: 12, taken: 8 }, { n: 2, action: "defend", dealt: 0, taken: 4 }],
  reward: null, settled: false, startedAt: ISODate }
```

Schema validation will require the essential fields. Battles are short, so the embedded `turns` array stays small.

## 5. The three important flows

### Buying an item (SQL transaction)
1. Lock the listing with `FOR UPDATE` and check that it is still active.
2. Reject the purchase if the buyer is the seller.
3. Lock the item, then lock both wallets in ascending user ID order. The fixed order prevents deadlocks.
4. Check the buyer's gold, move the gold, and transfer the item.
5. Mark the listing sold and insert the trade.
6. Commit. Any error undoes everything.

A second buyer waits at step 1, then sees that the listing is sold.

### Taking a battle turn (atomic document update)
The update only succeeds if `turnNo` is unchanged since it was read. A double-click therefore cannot play the same turn twice.

A potion is marked used in PostgreSQL before the battle is updated in MongoDB. If the second step fails, the app restores the potion. A server crash exactly between the two could still lose it: an accepted limitation to mention in the report.

### Paying battle rewards (across both databases)
No single transaction covers both databases, so the steps are safe to repeat:
1. MongoDB: mark the battle `won` and store the chosen reward.
2. PostgreSQL, in one transaction: insert into `battle_results`; if the row is new, add the gold, XP and loot.
3. MongoDB: set `settled: true`.

If the server stops partway, a startup check retries unfinished rewards. The `battle_id` primary key prevents double payment.

## 6. Game rules

- **New player:** level 1, 100 HP, 10 attack, 5 defense, 100 gold, a wooden sword and 2 health potions
- **Damage:** `max(1, attack + weapon damage - target defense)`, varied by up to 15%
- **Defend:** halves damage taken that turn
- **HP:** restored to full at the start of each battle
- **Level up:** needs `100 x level` XP; gives +10 HP, +2 attack, +1 defense
- **Losing:** no reward and no penalty
- Listed items cannot be equipped or used. Equipped items cannot be listed.
- The server calculates all damage, rewards and prices. The browser only sends the chosen action.

## 7. Screens and API

| Screen | API |
|---|---|
| Login / register | `POST /api/register`, `/api/login`, `/api/logout` |
| Character | `GET /api/me` |
| Battle | `GET /api/monsters`, `POST /api/battles`, `POST /api/battles/:id/turn` |
| Inventory | `GET /api/inventory`, `POST /api/items/:id/equip`, `/api/items/:id/unequip` |
| Marketplace | `GET /api/listings`, `POST /api/listings`, `POST /api/listings/:id/buy`, `DELETE /api/listings/:id` |
| Leaderboard and analytics | `GET /api/leaderboard`, `GET /api/analytics` |

## 8. Advanced database features

| Concept | Where it appears |
|---|---|
| ACID, row locking, isolation | `buy_listing` |
| Deadlock prevention | Fixed wallet lock order, plus a script showing a deadlock without it |
| Triggers and functions | `gold_ledger`, `buy_listing` |
| Window functions | `RANK()` leaderboard, moving average of item prices |
| Views and materialized views | `active_market`, `item_price_stats` |
| Partial and compound indexes | Active listings, trade history, combat logs |
| Query tuning | `EXPLAIN ANALYZE` and MongoDB `explain()`, before and after indexing |
| Aggregation pipelines | Deadliest monsters, average battle length, win rate by monster |
| Access control | `analyst` role |
| Cross-database consistency | Battle reward flow |

For tuning, a script will generate about 200,000 trades and 100,000 combat logs in **separate benchmark databases**, keeping the demo data clean.

## 9. Folder structure

```
Project/
  PLAN.md
  README.md              setup and run steps
  docker-compose.yml     PostgreSQL
  .env.example
  package.json
  db/
    sql/                 01_tables, 02_functions_triggers, 03_views, 04_indexes, 05_roles
    mongo/               validation, indexes, item and monster data
    demos/               race condition, deadlock, tuning, analytics
  server/                index, db connections, routes, game logic
  public/                HTML, CSS, JavaScript
  scripts/               setup, seed, benchmark data
  tests/
  docs/                  report material and screenshots
```

## 10. Build phases

| # | Build | Finished when |
|---|---|---|
| 1 | Project setup, both database connections | One command confirms both databases respond |
| 2 | SQL tables, trigger, function; MongoDB data | Bad data is rejected and a purchase works from plain SQL |
| 3 | Register, login, character, inventory | A new user sees their starter items and 100 gold |
| 4 | Battles and rewards | A win pays exactly once, even when retried |
| 5 | Marketplace | Two simultaneous buyers produce exactly one sale |
| 6 | Leaderboard, analytics, indexes, benchmarks | Before-and-after timings are recorded |
| 7 | Tests, README, report material, demo practice | The demo runs from a clean setup |

Phases 1 to 5 are the minimum complete project. If time runs short, cut from phase 6, but keep one indexing comparison and one aggregation.

## 11. Tests that matter

- 20 buyers request one listing together: exactly one succeeds
- A buyer without enough gold: nothing changes
- Two trades in opposite directions between the same players: no deadlock
- The same battle reward processed twice: paid once
- The same turn submitted twice: played once
- For every player, the `gold_ledger` total equals the wallet balance

## 12. Demo (about 5 minutes)

1. Win a battle, then show its document in MongoDB and its reward in PostgreSQL.
2. List the item won.
3. Have two browsers click Buy together: one succeeds, one sees "already sold".
4. Show the matching `trades` and `gold_ledger` rows.
5. Compare a slow query before and after its index.
6. Show the analytics page.

## 13. Likely viva questions

- **Why two databases?** Ownership and gold need strict transactions; items and battles have flexible, nested data.
- **Why not store gold in MongoDB?** It supports transactions, but foreign keys and relational constraints suit this data better.
- **What if two people buy the same item?** The row lock makes the second wait, then the status check rejects them.
- **What if one database fails mid-reward?** The reward is retried, and the primary key prevents double payment.
- **What links the databases?** `template_id` and `battle_id`. The app checks them because foreign keys cannot cross databases.

## 14. Risks

| Risk | Response |
|---|---|
| Scope grows | Nothing from "Not included" before phase 7 |
| Course requires MySQL, Oracle or SQL Server | Confirm before phase 2; functions, triggers and partial indexes would need rewriting |
| Docker unavailable on demo day | Test beforehand on the demo PC and keep a recorded backup demo |
| Code not understood | Review and explain each phase before starting the next |

## 15. Confirm with the instructor

- Is PostgreSQL allowed, or is a specific SQL database required?
- Are there required topics, report format or team roles?
- What is the deadline?
- What are the rules on AI assistance, and does its use need to be declared?
