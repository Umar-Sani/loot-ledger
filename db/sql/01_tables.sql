-- PostgreSQL records WHO OWNS WHAT: accounts, gold, items and trades.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      TEXT NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{3,20}$'),
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- "Umar" and "umar" count as the same name.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (lower(username));

CREATE TABLE IF NOT EXISTS characters (
  id      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users (id),   -- one character per user
  name    TEXT    NOT NULL CHECK (length(name) BETWEEN 3 AND 20),
  level   INTEGER NOT NULL DEFAULT 1   CHECK (level >= 1),
  xp      INTEGER NOT NULL DEFAULT 0   CHECK (xp >= 0),    -- progress inside the current level
  max_hp  INTEGER NOT NULL DEFAULT 100 CHECK (max_hp > 0),
  attack  INTEGER NOT NULL DEFAULT 10  CHECK (attack >= 0),
  defense INTEGER NOT NULL DEFAULT 5   CHECK (defense >= 0),
  wins    INTEGER NOT NULL DEFAULT 0   CHECK (wins >= 0),
  losses  INTEGER NOT NULL DEFAULT 0   CHECK (losses >= 0)
);

CREATE TABLE IF NOT EXISTS wallets (
  user_id INTEGER PRIMARY KEY REFERENCES users (id),
  gold    INTEGER NOT NULL CHECK (gold >= 0)               -- nobody can go into debt
);

CREATE TABLE IF NOT EXISTS item_instances (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  template_id   TEXT    NOT NULL,                          -- _id in MongoDB's item_templates
  owner_id      INTEGER NOT NULL REFERENCES users (id),
  equipped_slot TEXT CHECK (equipped_slot IN ('weapon', 'armor')),
  acquired_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at   TIMESTAMPTZ,                               -- used potions stay, so history stays valid
  CHECK (consumed_at IS NULL OR equipped_slot IS NULL)
);
-- Added in version 3. Written so that it also upgrades a database made earlier.
ALTER TABLE item_instances ADD COLUMN IF NOT EXISTS
  enhancement INTEGER NOT NULL DEFAULT 0 CHECK (enhancement BETWEEN 0 AND 5);
ALTER TABLE item_instances DROP CONSTRAINT IF EXISTS item_instances_equipped_slot_check;
ALTER TABLE item_instances ADD CONSTRAINT item_instances_equipped_slot_check
  CHECK (equipped_slot IN ('weapon', 'armor', 'skill'));

-- At most one equipped weapon, one armor and one skill per player.
CREATE UNIQUE INDEX IF NOT EXISTS item_one_per_slot
  ON item_instances (owner_id, equipped_slot) WHERE equipped_slot IS NOT NULL;

CREATE TABLE IF NOT EXISTS listings (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES item_instances (id),
  seller_id  INTEGER NOT NULL REFERENCES users (id),
  price      INTEGER NOT NULL CHECK (price BETWEEN 1 AND 1000000),
  status     TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at  TIMESTAMPTZ,
  CHECK ((status = 'active') = (closed_at IS NULL))
);
-- An item can be listed many times over its life, but only once at a time.
CREATE UNIQUE INDEX IF NOT EXISTS listing_one_active_per_item
  ON listings (item_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS trades (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id INTEGER NOT NULL UNIQUE REFERENCES listings (id),  -- a listing sells once
  item_id    INTEGER NOT NULL REFERENCES item_instances (id),
  buyer_id   INTEGER NOT NULL REFERENCES users (id),
  seller_id  INTEGER NOT NULL REFERENCES users (id),
  price      INTEGER NOT NULL CHECK (price > 0),
  traded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (buyer_id <> seller_id)
);

CREATE TABLE IF NOT EXISTS gold_ledger (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users (id),
  delta         INTEGER NOT NULL CHECK (delta <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason        TEXT    NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS battle_results (
  battle_id  TEXT PRIMARY KEY CHECK (battle_id ~ '^[0-9a-f]{24}$'),  -- _id in MongoDB's combat_logs
  user_id    INTEGER NOT NULL REFERENCES users (id),
  result     TEXT    NOT NULL CHECK (result IN ('won', 'lost')),
  gold       INTEGER NOT NULL CHECK (gold >= 0),
  xp         INTEGER NOT NULL CHECK (xp >= 0),
  settled_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The history of every enhancement bought from the blacksmith.
CREATE TABLE IF NOT EXISTS item_enhancements (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id    INTEGER NOT NULL REFERENCES item_instances (id),
  user_id    INTEGER NOT NULL REFERENCES users (id),
  new_level  INTEGER NOT NULL CHECK (new_level BETWEEN 1 AND 5),
  cost       INTEGER NOT NULL CHECK (cost > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_id, new_level)                              -- an item reaches each level once
);
