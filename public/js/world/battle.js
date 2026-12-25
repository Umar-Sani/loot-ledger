// A battle against one monster or a horde. The server decides what happens in
// each round; this file shows it. How each attack looks is in moves.js.
import * as THREE from 'three';
import { api } from '../api.js';
import { itemIcon } from '../icons.js';
import { actionButton, el, gold } from '../ui.js';
import { Arena, ENEMY_SPOTS, HERO_AT } from './arena.js';
import { createHero, createMonster } from './assets.js';
import { wait } from './engine.js';
import { abilityMoves, queryMoves, skillMoves, weaponMoves } from './moves.js';

const SPARKS = { goblin: ['#9bd84a', '#ffe08a'], wolf: ['#cfd6e6', '#ff6a5a'], skeleton: ['#f3ead2', '#c9b4ff'],
  orc: ['#ff9d4a', '#9bd84a'], dragon: ['#ff7a1f', '#ffd36b'], query_lich: ['#a58cff', '#8ff5e6'],
  snowling: ['#ffffff', '#a9dcff'], yeti_king: ['#ffffff', '#a9dcff'], golem: ['#e0c08a', '#a8906c'], cactoro: ['#bfe87a', '#ffffff'],
  ghost: ['#a9c8ff', '#ffffff'], wraith: ['#c9b4ff', '#8fb8ff'], mushnub: ['#ffb0c0', '#f6ead2'], mushroom_king: ['#ffb0c0', '#f6ead2'] };

export class Battle extends Arena {
  constructor(tools) {
    super(tools);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.95, 32),
      new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    // Click an enemy, or use the arrow keys, to choose it.
    this.engine.renderer.domElement.addEventListener('pointerdown', (event) => {
      if (!this.state) return;
      const distance = ({ at, actor }) => {
        const point = this.engine.toScreen(at.clone().setY(actor.height / 2));
        return Math.hypot(point.x - event.clientX, point.y - event.clientY);
      };
      const [nearest] = this.enemies.filter((enemy) => enemy.hp > 0).sort((a, b) => distance(a) - distance(b));
      if (nearest && distance(nearest) < 90) this.aim(this.enemies.indexOf(nearest));
    });
    window.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!this.state || !step) return;
      const { length } = this.enemies;
      let next = this.target;
      do next = (next + step + length) % length; while (this.enemies[next].hp === 0 && next !== this.target);
      this.aim(next);
    });
  }

  // Plays the whole battle, and resolves with its final state.
  // infos: what each enemy is, in the same order as battle.enemies.
  async run({ battle, infos, player, settings, area }) {
    const horde = infos.length > 1;
    const [actor, ...monsters] = await Promise.all([
      createHero(settings.hero, player), ...infos.map((info) => createMonster(info._id)), this.loadPotions()]);
    const hero = { actor, player, at: HERO_AT, name: player.name, hp: battle.playerHp, maxHp: battle.playerMaxHp };
    const enemies = infos.map((info, i) => ({ actor: monsters[i], info, at: ENEMY_SPOTS[infos.length][i],
      name: horde ? `${i + 1}. ${info.name}` : `${info.name}, level ${info.level}`,
      hp: battle.enemies[i].hp, maxHp: battle.enemies[i].maxHp }));
    await this.open({ fighters: [hero, ...enemies], area, view: horde ? 5 : infos[0].boss ? 4.6 : 3.7 });
    this.state = battle;
    for (const enemy of enemies) if (enemy.hp === 0) enemy.actor.root.visible = false;
    if (horde) this.engine.scene.add(this.ring);
    this.aim(0);
    try {
      return await new Promise((resolve) => {
        this.finish = resolve;
        this.showActions(battle);
      });
    } finally {
      this.state = null;
      this.ring.removeFromParent();
      this.close();
    }
  }

  // In a horde, every enemy has a row that can be clicked.
  enemyPanel() {
    this.rows = null; // forget the rows of the last horde
    if (this.enemies.length === 1) return super.enemyPanel();
    this.rows = this.enemies.map((enemy, i) => el('button', { type: 'button', class: 'enemy-row', onclick: () => this.aim(i) },
      el('strong', {}, enemy.name), enemy.bar));
    return el('div', { class: 'fighter enemy horde' }, this.rows);
  }

  // Chooses who the next attack is for. A defeated enemy passes it on to the next one.
  aim(index) {
    const living = this.enemies.findIndex((enemy) => enemy.hp > 0);
    this.target = this.enemies[index].hp > 0 ? index : Math.max(0, living);
    this.ring.position.copy(this.enemies[this.target].at).setY(0.05);
    this.rows?.forEach((row, i) => {
      row.setAttribute('aria-pressed', String(i === this.target));
      row.disabled = this.enemies[i].hp === 0;
    });
  }

  // ---------- Playing a round ----------

  async playRound({ action, block, itemId }) {
    const before = this.state;
    this.turnText.textContent = action === 'skill' ? `You use ${this.hero.player.skill?.name}` : 'You attack';
    this.sound.play('click');
    try {
      this.state = await api('POST', `/battles/${before._id}/turn`,
        { action, target: this.target, turnNo: before.turnNo, block: Boolean(block), itemId });
    } catch (error) {
      this.queued = null;
      this.extras = { block, itemId };
      if (error.status === 409) {
        // Played in another window: continue from the real state.
        const current = await api('GET', '/battles/active');
        if (!current || current._id !== before._id) {
          this.finish({ ...before, status: 'gone' });
          return;
        }
        this.state = current;
        await this.loadPotions();
        this.setHealth(this.hero, current.playerHp);
        this.enemies.forEach((enemy, i) => {
          this.setHealth(enemy, current.enemies[i].hp);
          enemy.actor.root.visible = enemy.hp > 0;
        });
        this.aim(this.target);
      }
      this.showActions(this.state);
      throw error;
    }
    if (itemId) this.potions = this.potions.filter((item) => item.id !== itemId);
    await this.act(this.state.turns.at(-1));
    if (this.state.status === 'active') {
      this.aim(this.target);
      this.showActions(this.state);
    } else this.showResult();
  }

  async act(turn) {
    const { engine, hero, enemies } = this;
    // 1. The player: potion, then the attack or skill.
    if (turn.potion) {
      this.turnText.textContent = `You drink ${turn.potion.name}`;
      hero.actor.playOnce('use', 0.6);
      this.heal(hero, turn.potion.healed);
      await wait(engine, 0.45);
    }
    const move = turn.action === 'skill' ? skillMoves[turn.skill] : weaponMoves[hero.player.weapon?.range];
    const fallen = [];
    await (move ?? weaponMoves.melee)(this.view(hero, enemies[turn.target]), () => {
      for (const hit of turn.hits) {
        const enemy = enemies[hit.enemy];
        this.land(enemy, hit, { colors: SPARKS[enemy.info._id] });
        if (hit.critical) this.turnText.textContent = 'Critical hit!';
        if (hit.dodged) this.turnText.textContent = `${enemy.info.name} dodges`;
        if (hit.blocked) this.turnText.textContent = `${enemy.info.name} blocked it`;
        if (enemy.hp === 0) fallen.push(this.defeat(enemy));
      }
    });
    if (turn.healed) {
      this.heal(hero, turn.healed);
      await wait(engine, 0.35);
    }
    await Promise.all(fallen);

    // 2. The enemies.
    for (const enemyMove of turn.moves) {
      await wait(engine, 0.12);
      await this.enemyMove(enemies[enemyMove.enemy], enemyMove);
    }
    if (turn.block && !turn.moves.some((enemyMove) => enemyMove.blocked) && this.state.status === 'active') {
      this.effects.float(hero.at.clone().setY(hero.actor.height + 0.5), 'Block not needed', 'note');
    }

    if (this.state.status === 'won') await this.celebrate();
    else if (this.state.status === 'lost') {
      this.sound.play('lose');
      await this.fall(hero);
      await wait(engine, 0.4);
    } else hero.actor.play('idle');
  }

  async enemyMove(enemy, move) {
    const { engine, hero } = this;
    const { actor, info } = enemy;
    if (move.type === 'heal') {
      this.turnText.textContent = `${info.name} drinks a potion`;
      actor.playOnce('use', 0.7);
      this.heal(enemy, move.healed);
      await wait(engine, 0.6);
      return;
    }
    this.turnText.textContent = move.ability ? `${info.name}: ${move.ability}` : `${info.name} attacks`;
    const view = this.view(hero, enemy);
    const hit = () => {
      this.land(hero, move, { strong: Boolean(move.ability) });
      if (move.blocked) this.turnText.textContent = 'You blocked it';
    };
    if (move.query) {
      await this.showQuery(move.query);
      actor.playOnce('use', 0.8);
      await queryMoves[move.query.id](view, hit, move.query);
      if (move.type === 'query' && move.healed !== undefined) {
        this.heal(enemy, move.healed);
        await wait(engine, 0.4);
      }
      this.console.hidden = true;
    } else await (abilityMoves[move.ability] ?? pounce)(view, hit);
  }

  // Shows the query that the server really ran, typed out, and then its answer.
  async showQuery(query) {
    const text = el('code');
    const answer = el('div', { class: 'console-answer' });
    this.console.replaceChildren(el('div', { class: 'console-title' }, `${query.name} (${query.database})`), el('pre', {}, text), answer);
    this.console.hidden = false;
    this.sound.play('query');
    let shown = 0;
    await this.engine.tween(0.8, (t) => {
      const wanted = Math.floor(t * query.text.length);
      if (wanted - shown < 4 && t < 1) return;
      shown = wanted;
      text.textContent = query.text.slice(0, shown);
      this.sound.play('key');
    });
    answer.append(el('strong', {}, query.answer), ` in ${query.milliseconds} ms. ${query.reason}.`,
      query.multiplier ? ` Damage x${query.multiplier}` : '');
    await wait(this.engine, 0.7);
  }

  // ---------- The end ----------

  async defeat(enemy) {
    await this.fall(enemy);
    this.effects.burst(enemy.at.clone().setY(0.8), { count: 40, colors: ['#ffffff', '#cbb8ff'], speed: 3, up: 2, gravity: -1, life: 1.2 });
    await this.engine.tween(0.3, (t) => enemy.actor.root.scale.setScalar(1 - t * 0.99));
    enemy.actor.root.visible = false;
  }

  async celebrate() {
    const { engine, effects, sound, hero } = this;
    this.turnText.textContent = this.enemies.length > 1 ? 'The horde is defeated' : `${this.enemies[0].info.name} is defeated`;
    sound.play('win');
    for (const { at } of this.enemies) {
      effects.burst(at.clone().setY(0.8), { count: 70 / this.enemies.length, colors: ['#ffd36b', '#ffb020', '#fff2b8'], speed: 5, up: 7, gravity: 13, life: 1.4, size: 0.26, glow: 0.4, drag: 0.4 });
      effects.shockwave(at, '#ffe08a', 3.4);
    }
    if (this.state.levelsGained) {
      sound.play('level');
      effects.burst(hero.at.clone().setY(0.3), { count: 80, colors: ['#ffe08a', '#8dffb0', '#9fd0ff'], speed: 2, up: 6, gravity: 3, life: 1.5, spread: 0.6 });
      effects.float(hero.at.clone().setY(2.6), 'Level up!', 'critical');
    }
    hero.actor.playOnce('cheer', 0.9);
    await wait(engine, 0.6);
  }

  showResult() {
    const { reward, status, settled, levelsGained, lootItems = [] } = this.state;
    const won = status === 'won';
    this.engine.speed = 1;
    this.queued = null;
    this.turnText.textContent = '';
    const by = this.enemies.length > 1 ? 'The horde' : this.enemies[0].info.name;
    this.actions.replaceChildren(el('div', { class: 'result' },
      el('h2', {}, won ? 'Victory' : `${by} defeated you`),
      won
        ? el('p', {}, `You earned ${gold(reward.gold)} and ${reward.xp} XP.`)
        : el('p', {}, 'You wake up in town and have lost nothing. Use Block and potions whenever they are ready, or improve your gear at the blacksmith.'),
      lootItems.length > 0 && el('ul', { class: 'loot' }, lootItems.map((item) => el('li', {}, itemIcon(item, 'small'), item.name))),
      levelsGained > 0 && el('p', { class: 'credit' }, 'You gained a level!'),
      won && !settled && el('p', { class: 'debit' }, 'Your reward is saved and will arrive within a minute.'),
      actionButton('Continue', () => this.finish(this.state))));
    this.actions.querySelector('button').focus();
  }
}

// The ordinary monster attack, and special attacks without their own animation.
async function pounce(battle, hit) {
  const { engine, monster, monsterAt, heroAt, sound } = battle;
  await battle.dash(monster, monsterAt, heroAt, 1.1 + monster.height * 0.3);
  monster.playOnce('attack', 0.5);
  await wait(engine, 0.2);
  sound.play('swing');
  hit();
  await wait(engine, 0.28);
  await battle.dash(monster, monster.root.position.clone(), monsterAt, 0);
  battle.face(monster, heroAt);
}
