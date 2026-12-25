# Study guide

Read the code in this order. After each step, try to answer the questions without looking.

## 1. Tables: `db/sql/01_tables.sql`

- Why is `wallets.gold` protected by a `CHECK`, when the code already checks it? *The database is the last line of defense, whatever the code does.*
- How is "only one active listing per item" enforced? *With a partial unique index: `UNIQUE (item_id) WHERE status = 'active'`. Old listings are ignored.*
- Why are used potions marked with `consumed_at` instead of deleted? *Trades refer to them, so deleting them would break the history.*

## 2. Buying an item: `db/sql/02_functions_triggers.sql`

This is the most important code in the project. `buy_listing` does this:

1. Locks the listing with `FOR UPDATE`. A second buyer waits here.
2. Checks it is still active and does not belong to the buyer.
3. Locks the item, then both wallets, lowest user ID first.
4. Checks the buyer's gold.
5. Moves the gold and the item, closes the listing and records the trade.

- **What if two people click Buy together?** The second waits for the first to commit, then sees the listing is sold.
- **What if an error happens halfway?** The whole transaction is undone.
- **Why lock wallets in a fixed order?** If A buys from B while B buys from A, each could hold one wallet and wait for the other: a deadlock. With the same order, one simply waits. Run `npm run demo:deadlock` to see both.
- **Which isolation level is used?** PostgreSQL's default, Read Committed. With `FOR UPDATE`, the waiting buyer reads the newest version of the row, which is what we need here.
- **Why a trigger for the ledger?** Every gold change is recorded, even if some code forgets to.

## 3. MongoDB: `db/mongo/`

- **Why not SQL for items?** Weapons have damage, armor has defense and potions heal. One SQL table would have many empty columns.
- **Why embed turns inside a battle?** They are always read together and a battle is short. Data that grows without limit should not be embedded.
- **Is anything allowed, then?** No. The `$jsonSchema` rules refuse a weapon without damage, for example.

## 4. A battle turn: `takeTurn` in `server/services/battles.js`

The update asks for the battle *with the turn number we read*. After a double-click, the first request changes the number and the second finds nothing to update. This is **optimistic concurrency**: nobody waits, and conflicts are detected.

- **How is this different from buying?** Buying uses **pessimistic** locking: lock first, then act.

## 5. Paying rewards across two databases: `settleBattle`

No transaction covers both databases here, so the order matters:

1. MongoDB saves the result and reward, with `settled: false`.
2. PostgreSQL pays it in one transaction, storing `battle_id` as a primary key.
3. MongoDB is marked `settled: true`.

- **What if the server crashes after step 1?** The next check finds the unsettled battle and pays it.
- **And after step 2?** It is tried again, but the primary key already exists, so nothing is paid twice.
- **What is this called?** The operation is *idempotent* (safe to repeat), and the databases are *eventually consistent*.

## 6. The open world: `server/services/world.js`

- **Why is only part of the world in the database?** The land, trees and houses are the same for everyone and never change, so code creates them from one seed (`public/js/world/worldgen.js`). The same seed always gives the same map. Monsters' homes, defeated monsters and each player's position and settings are data, so they are in MongoDB.
- **How do the spawn points get into MongoDB?** `npm run setup` runs the generator and saves its spawn points. The browser runs the same generator to draw the map, so both agree.
- **How does a monster come back?** Winning adds a `defeated_spawns` document with an `expiresAt` time. A **TTL index** deletes it after that time. MongoDB only cleans up about once a minute, so the code also compares the time itself.
- **What stops one win from being recorded twice?** A unique index on `(userId, spawnId)`.
- **Why is each player's world separate?** `defeated_spawns` stores the `userId`, so your victory does not take the monster from someone else.
- **Can a player cheat by editing the browser code?** They could start a fight from far away, but the server calculates all damage, loot and gold.

You do not need to know the 3D code for the database part. If asked: the server decides the result of each turn, and `public/js/world/battle.js` acts it out.

## 7. Enhancing an item: `enhance_item` in `db/sql/02_functions_triggers.sql`

It locks the item, checks its owner and level, takes the gold, raises the level and records it in `item_enhancements`, all in one transaction.

- **What if the player double-clicks?** The request says which level the item had on screen. The second request finds a higher level and is refused, so nobody pays twice. `UNIQUE (item_id, new_level)` guards the same rule in the table.
- **Where is the price decided?** On the server, in `server/game/enhance.js`. The browser only shows it.
- **Why is the level in PostgreSQL and not in MongoDB?** The template describes every Iron Sword. The level belongs to one sword, which has one owner.

## 8. The boss that runs queries: `server/services/boss-queries.js`

Each attack is a real query about the player, and its result sets the damage.

- **Could the player change the query?** No. The queries are fixed in the code, and the player's ID is a `$1` parameter.
- **What if a query contained a mistake that changes data?** It runs in a `READ ONLY` transaction, as the `analyst` role, which may only read. That is two separate protections.
- **What if a query is slow?** `statement_timeout` stops it after 2 seconds.
- **What does its ROLLBACK attack do?** It is a MongoDB aggregation that finds the boss's best health in the last turns of this battle. The name is a joke: no transaction is undone.

## 9. The marketplace search: `searchListings` in `server/services/market.js`

- **How is user input kept safe?** Values are `$1` parameters. The sort order cannot be a parameter, so it is chosen from a fixed list in the code.
- **Where do item names come from?** MongoDB. The search first finds matching item types there, then finds their listings in PostgreSQL.

## 10. Speed: `db/sql/04_indexes.sql`

Compare it with `docs/benchmark-results.md`.

- **Why not index every column?** Each index takes space and slows down inserts and updates.
- **Why `(buyer_id, traded_at DESC)` together?** The index finds the buyer's trades and already has them in date order, so no sorting is needed.
- **View or materialized view?** A view runs its query each time. A materialized view stores the result: faster, but out of date until refreshed.

## 11. Duels between players: `server/services/duels.js`

A duel is one document in the `duels` collection. It holds both fighters, their choices for this round and all past rounds.

1. A player challenges another: `status: 'invited'`.
2. The other accepts. Both players' stats are copied into the document: `status: 'active'`.
3. Each choice is saved on its own. When both are in, the round is calculated and `turnNo` goes up by one.
4. When someone falls, leaves or takes too long: `status: 'finished'`.

- **What if both choose at the same moment?** Both requests may try to play the round. Each update asks for the `turnNo` it read, so only one succeeds. This is the same optimistic concurrency as in a battle turn.
- **What stops a player from being in two duels?** A partial unique index on `players`. That field is a list, so MongoDB checks each player in it.
- **How do the choices stay secret?** `viewOf` only tells you *that* your opponent has chosen, never *what*.
- **Why copy the stats?** The duel stays fair when someone changes gear halfway, and the document still shows how the fight happened.
- **Why is PostgreSQL not changed?** Nothing is at stake, so no gold or items move.
- **What happens to invitations nobody answers?** A TTL index deletes them after about two minutes. It is also partial, so finished duels are kept.

## Terms to know

| Term | Meaning |
|---|---|
| ACID | Atomic, Consistent, Isolated, Durable: the guarantees of a transaction |
| Row lock | Stops others from changing a row until the transaction ends |
| Deadlock | Two transactions each waiting for the other |
| Window function | Calculates across related rows without merging them into one |
| Aggregation pipeline | MongoDB steps such as `$match`, `$group` and `$sort`, run in order |
| Parameterized query | `$1` placeholders keep user input separate from SQL, preventing SQL injection |

## Practice

1. Follow `db/demos/two_terminals.sql` and watch one buyer wait.
2. Remove `FOR UPDATE` from step 1 of `buy_listing`, run `npm test`, and see what fails. Restore it afterwards.
3. Add a new item to `db/mongo/items.js`, run `npm run setup`, and give it to yourself with an SQL `INSERT`. Update the item count in `tests/schema.test.js` too.
