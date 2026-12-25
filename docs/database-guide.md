# Database guide for the viva

This guide is about *doing*: starting the servers, finding things, writing queries and making changes. The [study guide](study-guide.md) explains the *why*.

Run all commands in PowerShell, inside the `loot-ledger` folder.

## 1. Start the database servers

There are two database servers, and they start in different ways.

| | PostgreSQL (SQL) | MongoDB (NoSQL) |
|---|---|---|
| Runs in | A Docker container | A Windows service |
| Start | Open Docker Desktop, then `docker compose up -d --wait` | Starts with Windows |
| Check | `docker compose ps` shows "healthy" | `Get-Service MongoDB` shows "Running" |
| Port | 5433 | 27017 |
| Stop | `docker compose stop` | Leave it running |

If MongoDB is stopped, open PowerShell as administrator and run `net start MongoDB`.

To check both at once, run `npm run check`. Then start the game with `npm start`.

**What to say:** "`docker-compose.yml` describes the PostgreSQL server: the version, the port, the user and a volume. The data is in the volume, so it is still there after the container stops."

**Never run these on the day:** `npm run reset` and `docker compose down -v`. Both delete the data.

## 2. Open the databases

### PostgreSQL

```powershell
docker compose exec postgres psql -U loot loot_ledger
```

`loot` is the user and `loot_ledger` is the database. Inside `psql`:

| Type | To see |
|---|---|
| `\dt` | All tables |
| `\d wallets` | One table: columns, constraints, indexes, triggers |
| `\dv` and `\dm` | Views, and materialized views |
| `\df` | Functions |
| `\sf buy_listing` | The code of a function |
| `\d+ leaderboard` | The query inside a view |
| `\x` | Switches wide results to one column per line |
| `\q` | Quit |

End every SQL statement with `;`. If the prompt becomes `loot_ledger-#`, it is still waiting for the `;`. If a long result shows `:` or `(END)`, press `q`.

### PostgreSQL with a mouse: pgAdmin 4

pgAdmin does for PostgreSQL what Compass does for MongoDB. Install the Windows version, open it, right-click **Servers**, then **Register > Server**:

| Field | Value |
|---|---|
| Name (General tab) | `LootLedger` |
| Host | `127.0.0.1` |
| Port | `5433` |
| Maintenance database | `loot_ledger` |
| Username | `loot` |
| Password | The text after `PG_PASSWORD=` in the file `.env` |

| To do this | Click |
|---|---|
| See the rows of a table | **Schemas > public > Tables**, right-click one, **View/Edit Data > All Rows** |
| Run a query | Right-click the database, **Query Tool**, then F5 |
| Draw all tables and their links | Right-click the database, **ERD For Database** |

The Query Tool saves an `UPDATE` or `DELETE` immediately, so check the database name at the top first.

### MongoDB

```powershell
mongosh loot_ledger
```

| Type | To see |
|---|---|
| `show collections` | All collections |
| `db.monsters.findOne()` | One document, to see its fields |
| `db.duels.getIndexes()` | Indexes |
| `db.getCollectionInfos({ name: 'monsters' })` | The validation rules |
| `exit` | Quit |

To show it with a mouse instead, open **MongoDB Compass** and connect to `mongodb://localhost:27017`.

## 3. What is where

### PostgreSQL: who owns what

```mermaid
erDiagram
  users ||--|| characters : "has one"
  users ||--|| wallets : "has one"
  users ||--o{ item_instances : owns
  users ||--o{ gold_ledger : "has history"
  users ||--o{ battle_results : fought
  users ||--o{ listings : sells
  item_instances ||--o{ listings : "is offered in"
  listings ||--o| trades : "ends in"
  item_instances ||--o{ item_enhancements : "was improved by"
```

| Table | One row is | Filled by |
|---|---|---|
| `users` | An account. The password is a bcrypt hash | Registering |
| `characters` | A hero: level, health, attack, wins | Registering, battles |
| `wallets` | One player's gold | Battles, trades, blacksmith |
| `item_instances` | One real item with one owner | Loot, starting items |
| `listings` | An item put up for sale | Marketplace |
| `trades` | A completed sale | `buy_listing` |
| `gold_ledger` | One change of gold | A trigger, never the code |
| `battle_results` | One paid battle | `settleBattle` |
| `item_enhancements` | One upgrade | `enhance_item` |

| Other object | Name | File in `db/sql/` |
|---|---|---|
| Functions | `buy_listing`, `enhance_item` | `02_functions_triggers.sql` |
| Triggers | `wallet_ledger`, `ledger_append_only` | `02_functions_triggers.sql` |
| Views | `active_market`, `leaderboard` | `03_views.sql` |
| Materialized view | `item_price_stats` | `03_views.sql` |
| Indexes | `item_owner_idx` and others | `04_indexes.sql` |
| Role | `analyst` | `05_roles.sql` |

### MongoDB: what things are, and what happened

| Collection | One document is | File |
|---|---|---|
| `item_templates` | A kind of item, such as "Iron Sword" | `db/mongo/items.js` |
| `monsters` | A kind of monster, with its abilities and loot inside | `db/mongo/monsters.js` |
| `spawn_points` | A place where monsters live | `db/mongo/spawns.js` |
| `combat_logs` | One battle, with all its turns inside | Written by the game |
| `duels` | One duel between two players | Written by the game |
| `defeated_spawns` | A monster waiting to come back | Written by the game |
| `player_state` | A player's position and settings | Written by the game |

The validation rules and indexes are in `db/mongo/setup.js`.

**The link between them:** `item_instances.template_id` in PostgreSQL holds the `_id` from `item_templates` in MongoDB. The join is done in `server/services/templates.js`, because no query can cover both databases.

### Which code runs which query

| In the game | File in `server/services/` |
|---|---|
| Register, log in | `accounts.js` |
| Inventory, equip | `inventory.js` |
| Marketplace | `market.js` |
| Blacksmith | `inventory.js` |
| Battles and rewards | `battles.js` |
| Duels | `duels.js` |
| Leaderboard, Statistics | `analytics.js` |
| The Query Lich | `boss-queries.js` |

## 4. How a change reaches the database

This is the part to understand best. **A file is only text. Nothing changes in the database until the file is run.**

| What you change | Where | How to apply it |
|---|---|---|
| A question (`SELECT`, `find`) | Just type it | Nothing to apply, it only reads |
| A query used by the game | `server/services/*.js` | Save, then restart: `Ctrl+C`, `npm start` |
| A function, trigger or view | `db/sql/02` or `03` | Save, then `npm run setup` |
| A new table or index | `db/sql/01` or `04` | Save, then `npm run setup` |
| A **column** in an existing table | `db/sql/01` | Add an `ALTER TABLE` line, then `npm run setup` |
| A **materialized view** | `db/sql/03` | `DROP` it first, then `npm run setup` |
| Items or monsters | `db/mongo/items.js`, `monsters.js` | Save, then `npm run setup` |
| MongoDB rules or indexes | `db/mongo/setup.js` | Save, then `npm run setup` |

`npm run setup` runs all the SQL files in order and then the MongoDB setup. It is safe to repeat and keeps the players' data.

Two things to remember:

1. **`CREATE TABLE IF NOT EXISTS` skips a table that exists.** Adding a column inside it does nothing to your database. Use `ALTER TABLE`, as the file already does for `enhancement`.
2. **The files win.** If you change a function, a view or a monster by hand, the next `npm run setup` puts back the version from the file. So for a lasting change, edit the file.

If sir says "just change it here", typing the statement into `psql` works immediately. Then say: "To keep it, I would also put it in the file."

### Try things safely

Make a practice copy (stop the game first), and break anything you like in it:

```powershell
docker compose exec postgres psql -U loot postgres -c "CREATE DATABASE practice TEMPLATE loot_ledger"
docker compose exec postgres psql -U loot practice
```

To start again, run the first command with `"DROP DATABASE practice"`, then make it again.

In the real database, put a change between `BEGIN` and `ROLLBACK` to see its effect and then undo it:

```sql
BEGIN;
UPDATE wallets SET gold = gold + 500 WHERE user_id = 1;
SELECT * FROM gold_ledger WHERE user_id = 1 ORDER BY id DESC LIMIT 1;
ROLLBACK;
```

The trigger wrote a ledger row by itself, and `ROLLBACK` undid both. Write `COMMIT` instead to keep a change. **Always write the `WHERE` first:** an `UPDATE` without it changes every row.

## 5. CRUD: create, read, update, delete

These are the four basic things anyone does with data. Try them in the `practice` databases: section 4 shows how to make the PostgreSQL copy, and section 9 the MongoDB one.

| | PostgreSQL | MongoDB |
|---|---|---|
| **C**reate | `INSERT INTO` | `insertOne`, `insertMany` |
| **R**ead | `SELECT` | `find`, `findOne`, `aggregate` |
| **U**pdate | `UPDATE ... SET` | `updateOne`, `updateMany` |
| **D**elete | `DELETE FROM` | `deleteOne`, `deleteMany` |

### In SQL

**Create.** Give player 1 a sword. `RETURNING id` shows the id that PostgreSQL chose.

```sql
INSERT INTO item_instances (owner_id, template_id) VALUES (1, 'iron_sword') RETURNING id;
```

In the next three, replace `200` with that id.

**Read**

```sql
SELECT id, owner_id, template_id, enhancement FROM item_instances WHERE id = 200;
```

**Update**

```sql
UPDATE item_instances SET enhancement = 2 WHERE id = 200;
```

**Delete**

```sql
DELETE FROM item_instances WHERE id = 200;
```

PostgreSQL answers `UPDATE 1` or `DELETE 1`: the number of rows it changed. `0` means that nothing matched the `WHERE`.

**A foreign key can block a delete.** This must fail, because other rows still point to this player:

```sql fails
DELETE FROM users WHERE id = 1;
```

### In MongoDB

**Create**

```js
db.item_templates.insertMany([
  { _id: 'apple', name: 'Apple', type: 'potion', rarity: 'common', heals: 5 },
  { _id: 'cheese', name: 'Cheese', type: 'potion', rarity: 'common', heals: 10 },
])
```

**Read**

```js
db.item_templates.find({ heals: { $lte: 10 } })
```

**Update**

```js
db.item_templates.updateOne({ _id: 'apple' }, { $set: { heals: 8 } })
```

**Delete**

```js
db.item_templates.deleteMany({ _id: { $in: ['apple', 'cheese'] } })
```

MongoDB has no foreign keys. It would also let you delete an item that players own, so the application has to be careful.

### Where the game does it

| | PostgreSQL | MongoDB |
|---|---|---|
| **C** | Registering: `register` in `accounts.js` | Starting a battle: `startBattle` in `battles.js` |
| **R** | Searching the market: `searchListings` in `market.js` | Your open duel: `getLobby` in `duels.js` |
| **U** | Equipping an item: `equipItem` in `inventory.js` | Every battle turn: `takeTurn` in `battles.js` |
| **D** | Never | Declining a duel: `leave` in `duels.js` |

**Why does the game never delete anything in SQL?** Other tables refer to those rows, and the history must stay complete. The game marks a row instead: a used potion gets a `consumed_at` time, and a cancelled listing gets the status `cancelled`. This is called a **soft delete**.

## 6. SQL queries to practice

Cover the answer, try it, then compare.

**1. Players above level 5, highest first**

```sql
SELECT name, level FROM characters WHERE level > 5 ORDER BY level DESC;
```

**2. Each player with their gold (join)**

```sql
SELECT c.name, w.gold
FROM characters c
JOIN wallets w ON w.user_id = c.user_id
ORDER BY w.gold DESC;
```

**3. How many items each player has, including players with none (left join)**

```sql
SELECT u.username, COUNT(i.id) AS items
FROM users u
LEFT JOIN item_instances i ON i.owner_id = u.id AND i.consumed_at IS NULL
GROUP BY u.username
ORDER BY items DESC;
```

**4. Players who sold more than 10 items (`HAVING` filters groups, `WHERE` filters rows)**

```sql
SELECT u.username, COUNT(*) AS sold, SUM(t.price) AS earned
FROM trades t
JOIN users u ON u.id = t.seller_id
GROUP BY u.username
HAVING COUNT(*) > 10
ORDER BY earned DESC;
```

**5. Who bought what from whom (the same table joined twice)**

```sql
SELECT buyer.username AS buyer, seller.username AS seller, i.template_id, t.price
FROM trades t
JOIN users buyer  ON buyer.id = t.buyer_id
JOIN users seller ON seller.id = t.seller_id
JOIN item_instances i ON i.id = t.item_id
ORDER BY t.traded_at DESC
LIMIT 10;
```

**6. Players richer than average (subquery)**

```sql
SELECT c.name, w.gold
FROM characters c JOIN wallets w USING (user_id)
WHERE w.gold > (SELECT AVG(gold) FROM wallets);
```

**7. Players who never bought anything (`NOT EXISTS`)**

```sql
SELECT u.username FROM users u
WHERE NOT EXISTS (SELECT 1 FROM trades t WHERE t.buyer_id = u.id);
```

**8. Each player's most expensive purchase (window function inside a CTE)**

```sql
WITH ranked AS (
  SELECT buyer_id, item_id, price,
         ROW_NUMBER() OVER (PARTITION BY buyer_id ORDER BY price DESC) AS place
  FROM trades
)
SELECT u.username, i.template_id, r.price
FROM ranked r
JOIN users u ON u.id = r.buyer_id
JOIN item_instances i ON i.id = r.item_id
WHERE r.place = 1;
```

**9. Win rate of each player**

```sql
SELECT name, wins, losses,
       ROUND(100.0 * wins / NULLIF(wins + losses, 0), 1) AS win_rate
FROM characters
ORDER BY win_rate DESC NULLS LAST;
```

`NULLIF` avoids dividing by zero for players who have never fought.

**10. Does every wallet match its ledger? (0 rows means yes)**

```sql
SELECT w.user_id, w.gold, SUM(g.delta) AS ledger
FROM wallets w JOIN gold_ledger g USING (user_id)
GROUP BY w.user_id, w.gold
HAVING w.gold <> SUM(g.delta);
```

**11. Is an index used?**

```sql
EXPLAIN ANALYZE SELECT * FROM gold_ledger WHERE user_id = 1 ORDER BY id DESC LIMIT 10;
```

Look for `Index Scan` (it used the index) or `Seq Scan` (it read the whole table). On a small table PostgreSQL may choose `Seq Scan`, because that is faster.

## 7. SQL changes to practice

Do these in the `practice` database.

**A. Add a column with a rule**

```sql
ALTER TABLE characters ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT 'Novice'
  CHECK (title IN ('Novice', 'Knight', 'Legend'));
UPDATE characters SET title = 'Legend' WHERE level >= 20;
SELECT name, level, title FROM characters ORDER BY level DESC;
```

*To keep it:* put the `ALTER TABLE` line in `01_tables.sql`, below `characters`.

**B. Add a table.** Players can save favourite listings.

```sql
CREATE TABLE IF NOT EXISTS favourites (
  user_id    INTEGER NOT NULL REFERENCES users (id),
  listing_id INTEGER NOT NULL REFERENCES listings (id),
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id)
);
INSERT INTO favourites (user_id, listing_id) VALUES (1, (SELECT MIN(id) FROM listings));
SELECT * FROM favourites;
```

The primary key has two columns, so a player can save each listing only once.

**C. Add a view**

```sql
CREATE OR REPLACE VIEW rich_list AS
SELECT RANK() OVER (ORDER BY w.gold DESC) AS place, c.name, w.gold
FROM characters c JOIN wallets w USING (user_id);
SELECT * FROM rich_list LIMIT 5;
```

`CREATE OR REPLACE VIEW` can only add columns at the end. To remove or reorder them, run `DROP VIEW rich_list;` first.

**D. Add a function that gives gold**

```sql
CREATE OR REPLACE FUNCTION give_gold(p_user_id INTEGER, p_amount INTEGER, p_reason TEXT)
RETURNS INTEGER
LANGUAGE plpgsql AS $$
DECLARE
  v_gold INTEGER;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'The amount must be positive';
  END IF;
  PERFORM set_config('app.gold_reason', p_reason, true);
  UPDATE wallets SET gold = gold + p_amount WHERE user_id = p_user_id RETURNING gold INTO v_gold;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No such player';
  END IF;
  RETURN v_gold;
END $$;
SELECT give_gold(1, 50, 'prize');
SELECT delta, balance_after, reason FROM gold_ledger ORDER BY id DESC LIMIT 1;
```

**E. Add a trigger.** A level can never go down.

```sql
CREATE OR REPLACE FUNCTION forbid_level_loss() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.level < OLD.level THEN
    RAISE EXCEPTION 'A level cannot go down';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER level_only_up
BEFORE UPDATE OF level ON characters
FOR EACH ROW EXECUTE FUNCTION forbid_level_loss();
```

Test it. This must fail:

```sql fails
UPDATE characters SET level = 1 WHERE user_id = 1;
```

A `BEFORE` trigger returns `NEW` to let the change through.

**F. Change an existing function.** The marketplace keeps 10% of each sale. In `buy_listing`, in `02_functions_triggers.sql`, find:

```
UPDATE wallets SET gold = gold + v_listing.price WHERE user_id = v_listing.seller_id;
```

and change `v_listing.price` in that line to `v_listing.price * 90 / 100`. Run `npm run setup`. The game does not need a restart, because the function lives in the database.

**G. Add an index**

```sql
CREATE INDEX IF NOT EXISTS character_level_idx ON characters (level DESC);
```

**H. Change a materialized view**

```sql
SELECT * FROM item_price_stats ORDER BY times_sold DESC LIMIT 3;
REFRESH MATERIALIZED VIEW item_price_stats;
```

`REFRESH` updates its *data*. To change its *query*, edit `03_views.sql`, run `DROP MATERIALIZED VIEW item_price_stats;` in `psql`, and then `npm run setup`.

**I. Undo a change**

```sql
DROP VIEW rich_list;
DROP TABLE favourites;
DROP TRIGGER level_only_up ON characters;
ALTER TABLE characters DROP COLUMN title;
```

**J. Change a query in the game.** In `server/services/analytics.js`, `getLeaderboard` ends with `LIMIT 20`. Change it to `LIMIT 3`, save, restart the game and open the leaderboard.

### Show that the rules work

Each of these must fail. They are safe to show in the real database:

```sql fails
UPDATE wallets SET gold = -1 WHERE user_id = 1;
```

```sql fails
DELETE FROM gold_ledger;
```

```sql fails
INSERT INTO users (username, password_hash) VALUES ('TOP', 'x');
```

They are stopped by a `CHECK`, a trigger, and a unique index on `lower(username)`.

## 8. MongoDB queries to practice

**1. Monsters above level 5, only some fields**

```js
db.monsters.find({ level: { $gt: 5 } }, { name: 1, level: 1, hp: 1, _id: 0 }).sort({ level: -1 })
```

**2. Legendary weapons (two conditions)**

```js
db.item_templates.find({ type: 'weapon', rarity: 'legendary' })
```

**3. Monsters that drop a health potion (searching inside an array)**

```js
db.monsters.find({ 'loot.templateId': 'health_potion' }, { name: 1 })
```

**4. Only monsters that can fly (not every document has this field)**

```js
db.monsters.find({ 'tricks.flying': { $exists: true } }, { name: 1 })
```

**5. How many items of each type**

```js
db.item_templates.aggregate([
  { $group: { _id: '$type', count: { $sum: 1 } } },
  { $sort: { count: -1 } },
])
```

`$group` is like `GROUP BY`, `$match` like `WHERE`, `$project` like the column list, and `$lookup` like a `LEFT JOIN`.

**6. Battles won against each monster, with its name**

```js
db.combat_logs.aggregate([
  { $match: { status: 'won' } },
  { $group: { _id: '$monsterId', wins: { $sum: 1 } } },
  { $lookup: { from: 'monsters', localField: '_id', foreignField: '_id', as: 'monster' } },
  { $project: { wins: 1, name: { $first: '$monster.name' } } },
  { $sort: { wins: -1 } },
])
```

**7. Which move is used most (`$unwind` makes one document per turn)**

```js
db.combat_logs.aggregate([
  { $unwind: '$turns' },
  { $group: { _id: '$turns.action', used: { $sum: 1 }, averageDamage: { $avg: '$turns.dealt' } } },
  { $sort: { used: -1 } },
])
```

**8. The last battle of player 1**

```js
db.combat_logs.find({ userId: 1 }).sort({ startedAt: -1 }).limit(1)
```

## 9. MongoDB changes to practice

First make a practice copy. In `mongosh loot_ledger`, paste:

```js copy
for (const name of db.getCollectionNames()) {
  db[name].aggregate([{ $out: { db: 'practice', coll: name } }]);
}
```

Then type `use practice`. The copy has the documents, but not the rules or indexes.

**A. Change one document**

```js
db.monsters.updateOne({ _id: 'goblin' }, { $set: { hp: 55 } })
```

`$set` changes only that field. The game shows it in the next battle, but `npm run setup` puts the file's value back. *To keep it:* change `hp` in `monsters.js`.

**B. Add a field to many documents, with no `ALTER TABLE`**

```js
db.monsters.updateMany({ level: { $gte: 8 } }, { $set: { elite: true } })
```

**C. Add an item**

```js
db.item_templates.insertOne({ _id: 'fire_sword', name: 'Fire Sword', type: 'weapon', rarity: 'rare', range: 'melee', damage: 20, critChance: 0.1 })
```

*To keep it:* add this line to `items.js`, then run `npm run setup`:

```
weapon('fire_sword', 'Fire Sword', 'rare', 'melee', 20, 0.1),
```

To give one to player 1, use PostgreSQL, because ownership is there:

```sql
INSERT INTO item_instances (owner_id, template_id) VALUES (1, 'fire_sword');
```

**D. Add to an array inside a document**

```js
db.monsters.updateOne({ _id: 'goblin' }, { $push: { loot: { templateId: 'fire_sword', chance: 0.05 } } })
```

**E. Increase a number, and delete a document**

```js
db.monsters.updateOne({ _id: 'goblin' }, { $inc: { attack: 2 } })
db.item_templates.deleteOne({ _id: 'fire_sword' })
```

**F. Add an index and see it used**

```js
db.combat_logs.createIndex({ monsterId: 1 })
db.combat_logs.find({ monsterId: 'goblin' }).explain().queryPlanner.winningPlan
```

`IXSCAN` means it used an index, and `COLLSCAN` means it read everything.

**G. Show that the rules work.** This must fail in `loot_ledger`, because a weapon needs `damage`:

```js fails
db.item_templates.insertOne({ _id: 'broken', name: 'Broken', type: 'weapon', rarity: 'common' })
```

## 10. Questions he may ask

- **Where is the database stored?** PostgreSQL's data is in the Docker volume `loot-ledger_pgdata`. MongoDB's is in its own data folder on this computer.
- **How does the game connect?** With the settings in `.env`, through `server/db/postgres.js` and `server/db/mongo.js`. PostgreSQL uses a pool, so connections are reused.
- **Why two databases?** Gold and items need strict rules and transactions. Items, monsters and battles have different shapes and are read as a whole.
- **What is the difference between a view and a table?** A view stores a query, not data. A materialized view stores the result as well.
- **What is the difference between a function and a trigger?** You call a function. A trigger runs by itself when a table changes.
- **Is `buy_listing` a trigger?** No, it is a function: the game calls it when someone buys. Its two `UPDATE wallets` lines set off the trigger `wallet_ledger`, and PostgreSQL runs that by itself.
- **What does `set_config('app.gold_reason', ...)` do?** It leaves a note with the reason. A trigger cannot be given values, so it reads the note and saves it in `gold_ledger`.
- **Which normal form are the tables in?** Third. Each fact is stored once: the username is only in `users`, and other tables use `user_id`.
- **Is anything stored twice on purpose?** Yes. `wallets.gold` could be calculated from the ledger, but reading it is much faster. The trigger keeps them equal.
- **What if a query gives an error inside a transaction?** PostgreSQL refuses everything until you type `ROLLBACK`.

## 11. If something goes wrong

| You see | Do |
|---|---|
| `failed to connect to the docker API` | Docker Desktop is not ready. Wait a minute |
| `service "postgres" is not running` | `docker compose up -d --wait` |
| `current transaction is aborted` | Type `ROLLBACK;` |
| The prompt shows `-#` or `'#` and nothing happens | Type `;` or close the `'`. `Ctrl+C` starts over |
| `relation "..." does not exist` | Check the name with `\dt`, and the database name in the prompt |
| `cannot drop columns from view` | `DROP VIEW` first, then create it again |
| `is being accessed by other users` | Stop the game, close other `psql` windows, and disconnect pgAdmin |
| The game does not show your change | Did you run `npm run setup`, or restart the game? Look in the table in section 4 |

## A practice plan

1. Stop everything, then start both servers from memory.
2. Say what each table and collection holds, without looking.
3. Write queries 1 to 7 in section 6, and 1 to 5 in section 8.
4. In `practice`, do the CRUD examples in section 5, then changes A to F in section 7.
5. Do the [practice tasks](practice-tasks.md), which are questions the way sir would ask them.
6. Ask a friend for a random change. First say **which file** and **how it is applied**, then do it.
