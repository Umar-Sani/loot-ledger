# Practice tasks

Questions the way sir might ask them. Try each one first, then open the answer. These are for the simple version, after `git switch simple-version`.

**Before you start:** make the practice copy from section 4 of the [database guide](database-guide.md). In pgAdmin, right-click **Databases > Refresh**, then right-click **`practice_simple` > Query Tool**. Always check the database name at the top. The demo players must exist (`npm run seed`).

## Round 1: Explain

**1. Which table stores a player's gold, and why isn't it in the `users` table?**

<details><summary>Answer</summary>

`wallets`. `users` is for logging in, and gold changes all the time. In its own table, buying something locks only the wallet, and the trigger and the `CHECK (gold >= 0)` guard just that table.

</details>

**2. Where is the name of an item stored? Why can't I find it in PostgreSQL?**

<details><summary>Answer</summary>

In MongoDB, in `item_templates`. PostgreSQL stores only `template_id`, such as `iron_sword`. The name describes *every* iron sword, so it is stored once. Items also have different fields: damage, defense or heals.

</details>

**3. How does `gold_ledger` get its rows?**

<details><summary>Answer</summary>

The trigger `wallet_ledger` adds one after every change of `gold` in `wallets`. Nobody calls it, and the game never inserts into `gold_ledger` itself.

</details>

**4. Two players click Buy on the same item at the same moment. What happens?**

<details><summary>Answer</summary>

`buy_listing` locks the listing with `FOR UPDATE`. The second player waits until the first has finished, then sees that the item is sold and gets an error. Show it with `npm run demo:race`.

</details>

## Round 2: Read

**5. Show all active listings under 20 gold, cheapest first.**

<details><summary>Answer</summary>

```sql
SELECT id, item_id, price FROM listings WHERE status = 'active' AND price < 20 ORDER BY price;
```

</details>

**6. How many listings are there for each status?**

<details><summary>Answer</summary>

```sql
SELECT status, COUNT(*) FROM listings GROUP BY status;
```

</details>

**7. Show each player's name and the items they have equipped.**

<details><summary>Answer</summary>

```sql
SELECT c.name, i.equipped_slot, i.template_id
FROM characters c
JOIN item_instances i ON i.owner_id = c.user_id
WHERE i.equipped_slot IS NOT NULL
ORDER BY c.name;
```

</details>

**8. Which kind of item was sold most often, and for how much gold in total?**

<details><summary>Answer</summary>

```sql
SELECT i.template_id, COUNT(*) AS sold, SUM(t.price) AS total
FROM trades t
JOIN item_instances i ON i.id = t.item_id
GROUP BY i.template_id
ORDER BY sold DESC
LIMIT 1;
```

</details>

**9. Which active listings cost more than the average active listing?**

<details><summary>Answer</summary>

```sql
SELECT id, price FROM listings
WHERE status = 'active' AND price > (SELECT AVG(price) FROM listings WHERE status = 'active')
ORDER BY price DESC;
```

</details>

## Round 3: Change

**10. Give the player `demo_finn` a steel axe, and prove that they have it.**

<details><summary>Answer</summary>

```sql
INSERT INTO item_instances (owner_id, template_id)
VALUES ((SELECT id FROM users WHERE username = 'demo_finn'), 'steel_axe');
SELECT i.id, u.username, i.template_id
FROM item_instances i JOIN users u ON u.id = i.owner_id
WHERE u.username = 'demo_finn' AND i.template_id = 'steel_axe';
```

</details>

**11. Add 200 gold to `demo_finn`, and show where the database recorded it by itself.**

<details><summary>Answer</summary>

```sql
UPDATE wallets SET gold = gold + 200 WHERE user_id = (SELECT id FROM users WHERE username = 'demo_finn');
SELECT * FROM gold_ledger ORDER BY id DESC LIMIT 1;
```

The trigger recorded it. The reason is `unspecified`, because we did not set one.

</details>

**12. Add a column `country` to the accounts, with the default `Pakistan`.**

<details><summary>Answer</summary>

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'Pakistan';
SELECT username, country FROM users;
```

To keep it, put the `ALTER TABLE` line in `db/sql/01_tables.sql`, below `users`.

</details>

**13. Make a view `cheap_items` from task 5, and use it.**

<details><summary>Answer</summary>

```sql
CREATE OR REPLACE VIEW cheap_items AS
SELECT id, item_id, price FROM listings WHERE status = 'active' AND price < 20;
SELECT * FROM cheap_items ORDER BY price;
```

To keep it, put the view in `db/sql/03_views.sql` and run `npm run setup`.

</details>

**14. Trick question: what happens with `DELETE FROM users WHERE username = 'demo_finn';`?**

<details><summary>Answer</summary>

```sql fails
DELETE FROM users WHERE username = 'demo_finn';
```

It fails. The player's character, wallet and items refer to this user, and the foreign keys protect them.

</details>

## Round 4: MongoDB

These only read, so use `mongosh loot_ledger_simple`.

**15. Show the name and health of all monsters with more than 80 health.**

<details><summary>Answer</summary>

```js
db.monsters.find({ hp: { $gt: 80 } }, { name: 1, hp: 1, _id: 0 })
```

</details>

**16. How many battles have players lost?**

<details><summary>Answer</summary>

```js
db.combat_logs.countDocuments({ status: 'lost' })
```

</details>

**17. Which player has fought the most battles?**

<details><summary>Answer</summary>

```js
db.combat_logs.aggregate([
  { $group: { _id: '$userId', battles: { $sum: 1 } } },
  { $sort: { battles: -1 } },
  { $limit: 1 },
])
```

This gives the user's id. The name is in PostgreSQL: `SELECT username FROM users WHERE id = ...`

</details>

**18. Which monsters can drop a legendary item?** *(Hint: `$lookup`)*

<details><summary>Answer</summary>

```js
db.monsters.aggregate([
  { $lookup: { from: 'item_templates', localField: 'loot.templateId', foreignField: '_id', as: 'items' } },
  { $match: { 'items.rarity': 'legendary' } },
  { $project: { name: 1 } },
])
```

</details>
