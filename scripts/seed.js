// Fills the game with demo players, battles and trades, using the same code as
// the real game, so the rules and the ledger stay correct.
import { pool, query } from '../server/db/postgres.js';
import { mongoClient } from '../server/db/mongo.js';
import { register } from '../server/services/accounts.js';
import { startBattle, takeTurn } from '../server/services/battles.js';
import { getCharacter } from '../server/services/characters.js';
import { equipItem, getInventory } from '../server/services/inventory.js';
import { buyListing, createListing, searchListings } from '../server/services/market.js';

const PASSWORD = 'lootledger'; // for local demo accounts only
const PLAYERS = [['demo_aria', 'Aria'], ['demo_borin', 'Borin'], ['demo_celeste', 'Celeste'],
  ['demo_dax', 'Dax'], ['demo_elowen', 'Elowen'], ['demo_finn', 'Finn']];
const VALUE = { common: 15, uncommon: 40, rare: 110, legendary: 400 };

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const isPotion = (item) => item.template.type === 'potion' && !item.listing_id;

async function fight(userId, monsterIds) {
  let battle = await startBattle(userId, monsterIds);
  while (battle.status === 'active') {
    const hurt = battle.potionWait === 0 && battle.playerHp < battle.playerMaxHp * 0.45;
    const potion = hurt && (await getInventory(userId)).find(isPotion);
    const { skill } = await getCharacter(userId);
    battle = await takeTurn(userId, battle._id.toString(), {
      action: skill && battle.skillWait === 0 ? 'skill' : 'attack', turnNo: battle.turnNo,
      target: battle.enemies.findIndex((enemy) => enemy.hp > 0),
      block: battle.blockWait === 0, itemId: potion?.id });
  }
}

async function equipBest(userId) {
  for (const [type, stat] of [['weapon', 'damage'], ['armor', 'defense'], ['skill', 'power']]) {
    const best = (await getInventory(userId))
      .filter((item) => item.template.type === type && !item.listing_id)
      .sort((a, b) => b.template[stat] - a.template[stat])[0];
    if (best && !best.equipped_slot) await equipItem(userId, best.id);
  }
}

async function trade(userId) {
  const spare = (await getInventory(userId)).filter((item) => !item.equipped_slot && !item.listing_id);
  if (spare.length > 3) {
    const item = pick(spare);
    const price = Math.round(VALUE[item.template.rarity] * (0.7 + Math.random() * 0.6));
    await createListing(userId, { itemId: item.id, price });
  }
  const { gold } = await getCharacter(userId);
  const affordable = (await searchListings(userId, { sort: pick(['newest', 'cheapest']) })).listings
    .filter((l) => l.seller_id !== userId && l.price <= gold);
  if (affordable.length && Math.random() < 0.6) await buyListing(userId, pick(affordable).listing_id);
}

try {
  const { rowCount } = await query("SELECT 1 FROM users WHERE username LIKE 'demo\\_%' LIMIT 1");
  if (rowCount) {
    console.log('Demo players already exist. Run "npm run reset" first to start again.');
  } else {
    const ids = [];
    for (const [username, characterName] of PLAYERS) {
      ids.push(await register({ username, password: PASSWORD, characterName }));
    }
    for (let round = 0; round < 25; round += 1) {
      for (const userId of ids) {
        const { level } = await getCharacter(userId);
        const choices = ['goblin', 'wolf', 'skeleton', 'orc', 'dragon'].slice(0, Math.min(5, 1 + Math.ceil(level / 2)));
        const monsterId = pick(choices.slice(-2));
        // Every third fight is against a horde. Bosses fight alone.
        const size = round % 3 === 2 && monsterId !== 'dragon' ? pick([2, 3]) : 1;
        await fight(userId, Array(size).fill(monsterId));
        await equipBest(userId);
        await trade(userId);
      }
    }
    console.log(`Created ${ids.length} demo players: ${PLAYERS.map(([name]) => name).join(', ')}`);
    console.log('Their password is in scripts/seed.js');
  }
} finally {
  await pool.end();
  await mongoClient.close();
}
