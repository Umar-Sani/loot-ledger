// The battle screen. The server decides what happens in each turn; this file
// shows it. How each attack looks is in moves.js.
import * as THREE from 'three';
import { api } from '../api.js';
import { itemIcon, symbol } from '../icons.js';
import { actionButton, bar, el, gold, showMessage } from '../ui.js';
import { createHero, createMonster, loadScenery } from './assets.js';
import { easeOut, wait } from './engine.js';
import { abilityMoves, queryMoves, skillMoves, weaponMoves } from './moves.js';
import { createTablet } from './scenery.js';

const CENTER = new THREE.Vector3(400, 0, 0); // far away from the world
const HERO_AT = CENTER.clone().add(new THREE.Vector3(-1.9, 0, 1.9));
const MONSTER_AT = CENTER.clone().add(new THREE.Vector3(1.9, 0, -1.9));
const THEMES = {
  town: { floor: '#8db05a', edge: '#6c8a43', props: ['tree_single_A', 'tree_single_B'] },
  meadow: { floor: '#86b552', edge: '#5f8a3c', props: ['tree_single_A', 'tree_single_B', 'rock_single_D'] },
  ruins: { floor: '#8d907b', edge: '#66695a', props: ['tree_single_A_cut', 'rock_single_E', 'wall_straight'] },
  peak: { floor: '#6a5a58', edge: '#46393a', props: ['mountain_A', 'rock_single_E', 'mountain_B'] },
  archive: { floor: '#43396a', edge: '#2c2549', props: ['tablet'] },
};
export const ARENA_SCENERY = [...new Set(Object.values(THEMES).flatMap((theme) => theme.props))].filter((name) => name !== 'tablet');
const SPARKS = { goblin: ['#9bd84a', '#ffe08a'], wolf: ['#cfd6e6', '#ff6a5a'], skeleton: ['#f3ead2', '#c9b4ff'],
  orc: ['#ff9d4a', '#9bd84a'], dragon: ['#ff7a1f', '#ffd36b'], query_lich: ['#a58cff', '#8ff5e6'] };

// What the monster will do next, in words that help the player choose.
const INTENTS = {
  attack: () => ['Next: a normal attack', ''],
  heal: () => ['Next: drinks a potion', 'calm'],
  guard: () => ['Next: raises its guard', 'calm'],
  ability: (intent) => [`Next: ${intent.name}! Defend to strike back`, 'danger'],
  query: (intent) => (intent.id === 'rollback' ? ['Next: ROLLBACK. It will heal', 'calm']
    : [`Next: ${intent.name}! Defend to strike back`, 'danger']),
};

export class Battle {
  constructor({ engine, effects, sound }) {
    Object.assign(this, { engine, effects, sound, heroAt: HERO_AT, monsterAt: MONSTER_AT });
    this.panel = document.getElementById('battle');
    engine.updaters.add((dt) => {
      this.hero?.update(dt);
      this.monster?.update(dt);
    });
    // Number keys press the buttons.
    window.addEventListener('keydown', (event) => {
      if (this.panel.hidden || event.repeat) return;
      this.panel.querySelectorAll('.battle-actions button')[Number(event.key) - 1]?.click();
    });
  }

  // Plays the whole battle, and resolves with its final state.
  async run({ battle, info, player, settings, area }) {
    Object.assign(this, { info, player, state: battle, busy: false, queued: null });
    const [hero, monster, arena] = await Promise.all([
      createHero(settings.hero, player), createMonster(info._id), this.buildArena(area), this.loadPotions()]);
    Object.assign(this, { hero, monster, arena });
    hero.root.position.copy(HERO_AT);
    monster.root.position.copy(MONSTER_AT);
    hero.root.rotation.y = Math.atan2(1, -1);
    monster.root.rotation.y = Math.atan2(-1, 1);
    this.engine.scene.add(arena, hero.root, monster.root);
    this.engine.focus.copy(CENTER).setY(1.1);
    this.engine.view = 8;
    const narrow = window.innerWidth < window.innerHeight ? 1.3 : 1; // phones
    this.engine.wantedView = (info.boss ? 4.6 : 3.7) * narrow;

    this.sound.battle = true;
    this.drawPanel();
    this.panel.hidden = false;
    if (battle.monsterState?.guarding) this.raiseShield(monster);
    try {
      return await new Promise((resolve) => {
        this.finish = resolve;
        this.showActions();
      });
    } finally {
      this.panel.hidden = true;
      this.sound.battle = false;
      this.engine.speed = 1;
      this.dropShield(hero);
      this.dropShield(monster);
      hero.dispose();
      monster.dispose();
      arena.removeFromParent();
      arena.traverse((part) => { if (part.userData.own) { part.geometry.dispose(); part.material.dispose(); } });
      this.hero = null;
      this.monster = null;
    }
  }

  async buildArena(area) {
    const theme = THEMES[area] ?? THEMES.meadow;
    const arena = new THREE.Group();
    for (const [radius, height, y, color] of [[7.4, 0.5, -0.25, theme.floor], [7.9, 0.9, -0.55, theme.edge], [5, 0.02, 0.01, theme.edge]]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, height, 40),
        new THREE.MeshLambertMaterial({ color, transparent: height < 0.1, opacity: height < 0.1 ? 0.35 : 1 }));
      disc.position.y = y;
      disc.receiveShadow = true;
      disc.userData.own = true;
      arena.add(disc);
    }
    // Scenery only along the back edge, so nothing hides the fighters.
    const models = await Promise.all(theme.props.map((name) => (name === 'tablet' ? null : loadScenery(name))));
    for (let i = 0; i < 9; i += 1) {
      const angle = Math.PI * (0.8 + (i / 8) * 0.9);
      const model = models[i % models.length];
      const prop = model ? new THREE.Group() : createTablet(2.4 + (i % 3) * 0.7);
      for (const { geometry, matrix } of model?.parts ?? []) {
        const mesh = new THREE.Mesh(geometry, model.material);
        mesh.applyMatrix4(matrix);
        mesh.castShadow = true;
        prop.add(mesh);
      }
      const name = theme.props[i % models.length];
      prop.scale.setScalar({ mountain: 1.3, wall: 1.6, rock: 4.5, tablet: 1 }[name.split('_')[0]] ?? 3);
      prop.position.set(Math.cos(angle) * 6.3, 0, Math.sin(angle) * 6.3);
      if (model) prop.rotation.y = i * 1.7;
      arena.add(prop);
    }
    arena.position.copy(CENTER);
    return arena;
  }

  // ---------- The panel ----------

  drawPanel() {
    const fighter = (name, max, kind = '') => {
      const health = bar(max, max, 'Health', kind);
      return { box: el('div', { class: `fighter ${kind}` }, el('h2', {}, name), health), health };
    };
    this.heroPanel = fighter(this.player.name, this.state.playerMaxHp);
    this.monsterPanel = fighter(`${this.info.name}, level ${this.info.level}`, this.state.monsterMaxHp, 'enemy');
    this.intent = el('div', { class: 'intent' });
    this.monsterPanel.box.append(this.intent);
    this.turnText = el('div', { class: 'turn-text', role: 'status' });
    this.console = el('div', { class: 'console', hidden: true });
    this.actions = el('div', { class: 'battle-actions' });
    this.panel.replaceChildren(el('div', { class: 'fighters' }, this.heroPanel.box, this.monsterPanel.box),
      this.turnText, this.console, this.actions);
    this.setHealth();
  }

  // Changes the bars that are already there, so their width can glide.
  setHealth(playerHp = this.state.playerHp, monsterHp = this.state.monsterHp) {
    for (const [{ health }, value, max] of [[this.heroPanel, playerHp, this.state.playerMaxHp], [this.monsterPanel, monsterHp, this.state.monsterMaxHp]]) {
      health.firstChild.textContent = `Health: ${value} / ${max}`;
      health.querySelector('.bar > div').style.width = `${(100 * value) / max}%`;
    }
  }

  async loadPotions() {
    const items = await api('GET', '/inventory').catch(() => []);
    this.potions = items.filter((item) => item.template.type === 'potion' && !item.listing_id);
  }

  showActions() {
    this.busy = false;
    this.turnText.textContent = 'Your turn';
    const [text, kind] = INTENTS[this.state.intent?.type ?? 'attack'](this.state.intent);
    this.intent.textContent = text;
    this.intent.className = `intent ${kind}`;

    const { weapon, skill } = this.player;
    const wait = this.state.skillCooldown ?? 0;
    const button = (key, icon, label, note, action, itemId, disabled = false) => el('button',
      { type: 'button', disabled, 'data-key': key, title: note, onclick: () => this.choose(key, action, itemId) },
      icon, el('span', {}, el('strong', {}, label), el('small', {}, note)));
    // Identical potions share one button.
    const kinds = new Map();
    for (const item of this.potions) kinds.set(item.template._id, [...(kinds.get(item.template._id) ?? []), item]);
    this.actions.replaceChildren(
      button('attack', weapon && itemIcon(weapon, 'small'), 'Attack', weapon ? weapon.name : 'Bare hands', 'attack'),
      button('defend', el('div', { class: 'icon small' }, symbol('shield')), 'Defend', kind === 'danger' ? 'Blocks 75%, strikes back' : 'Blocks 40%', 'defend'),
      skill ? button('skill', itemIcon(skill, 'small'), skill.name, wait ? `Ready in ${wait} ${wait === 1 ? 'turn' : 'turns'}` : skill.description, 'skill', undefined, wait > 0) : '',
      ...[...kinds].map(([id, items]) => button(id, itemIcon(items[0].template, 'small'), `+${items[0].template.heals} health`,
        `${items[0].template.name} (${items.length})`, 'potion', items[0].id, this.state.playerHp >= this.state.playerMaxHp)));

    // A button pressed during the last animation is used now.
    const next = this.queued && [...this.actions.children].find((node) => node.dataset?.key === this.queued);
    this.queued = null;
    if (next && !next.disabled) next.click();
    else this.engine.speed = 1;
  }

  // Runs on every press, so there is always an instant reaction.
  choose(key, action, itemId) {
    if (this.busy) {
      this.queued = key;
      this.engine.speed = 2; // hurry through the current animation
    } else {
      this.busy = true;
      this.takeTurn(action, itemId).catch((error) => showMessage(error.message, true));
    }
    for (const node of this.actions.children) node.classList.toggle('chosen', node.dataset.key === key);
  }

  // ---------- Playing a turn ----------

  async takeTurn(action, itemId) {
    const before = this.state;
    this.turnText.textContent = { attack: 'You attack', defend: 'You raise your guard', skill: `You use ${this.player.skill?.name}`, potion: 'You drink a potion' }[action];
    if (action === 'defend') {
      this.hero.play('guard');
      this.raiseShield(this.hero);
    }
    this.sound.play({ defend: 'guard' }[action] ?? 'click');
    try {
      this.state = await api('POST', `/battles/${before._id}/turn`, { action, turnNo: before.turnNo, itemId });
    } catch (error) {
      this.dropShield(this.hero);
      this.hero.play('idle');
      this.queued = null;
      if (error.status === 409) {
        // Played in another window: continue from the real state.
        const current = await api('GET', '/battles/active');
        if (!current || current._id !== before._id) {
          this.finish({ ...before, status: 'gone' });
          return;
        }
        this.state = current;
        await this.loadPotions();
        this.setHealth();
      }
      this.showActions();
      throw error;
    }
    if (action === 'potion') this.potions = this.potions.filter((item) => item.id !== itemId);
    this.intent.textContent = '';
    this.intent.className = 'intent';
    await this.act(this.state.turns.at(-1), before);
    if (this.state.status === 'active') this.showActions();
    else this.showResult();
  }

  async act(turn, before) {
    const { engine, hero, monster } = this;
    let { playerHp, monsterHp } = before;

    // 1. The player.
    if (turn.action === 'attack' || turn.action === 'skill') {
      const move = turn.action === 'skill' ? skillMoves[turn.skill] : weaponMoves[this.player.weapon?.range];
      const hit = () => {
        this.dropShield(monster);
        if (turn.dodged) {
          this.dodge(monster);
          return;
        }
        monsterHp -= turn.dealt;
        this.hit(monster, MONSTER_AT, turn.dealt, turn.critical, SPARKS[this.info._id]);
        if (turn.blocked) this.effects.float(MONSTER_AT.clone().setY(monster.height + 1), 'Blocked', 'note');
        this.setHealth(playerHp, monsterHp);
        if (monsterHp > 0) monster.playOnce('hit', 0.4);
      };
      if (turn.critical) this.turnText.textContent = 'Critical hit!';
      await (move ?? weaponMoves.melee)(this, hit);
    } else if (turn.action === 'potion') {
      hero.playOnce('use', 0.7);
      await wait(engine, 0.3);
    } else await wait(engine, 0.15);
    if (turn.healed) {
      playerHp += turn.healed;
      this.heal(hero, HERO_AT, turn.healed);
      this.setHealth(playerHp, monsterHp);
      await wait(engine, 0.35);
    }

    // 2. The monster.
    if (monsterHp > 0) {
      await wait(engine, 0.12);
      await this.monsterMove(turn, playerHp, monsterHp);
    }
    this.dropShield(hero);
    if (this.state.status === 'won') await this.defeatMonster();
    else if (this.state.status === 'lost') {
      hero.playOnce('death', 0.9, true);
      this.sound.play('lose');
      await wait(engine, 1.1);
    } else hero.play('idle');
  }

  async monsterMove(turn, playerHp, monsterHp) {
    const { engine, monster, info, hero } = this;
    if (turn.move === 'guard') {
      this.turnText.textContent = `${info.name} raises its guard`;
      this.sound.play('guard');
      monster.playOnce('guard', 0.7);
      this.raiseShield(monster);
      await wait(engine, 0.45);
      return;
    }
    if (turn.move === 'heal') {
      this.turnText.textContent = `${info.name} drinks a potion`;
      monster.playOnce('use', 0.7);
      this.heal(monster, MONSTER_AT, turn.monsterHealed);
      this.setHealth(playerHp, monsterHp + turn.monsterHealed);
      await wait(engine, 0.6);
      return;
    }

    this.turnText.textContent = turn.ability ? `${info.name}: ${turn.ability}` : `${info.name} attacks`;
    let health = playerHp;
    const hit = () => {
      health -= turn.taken;
      this.hit(hero, HERO_AT, turn.taken, Boolean(turn.ability), turn.countered ? ['#8fc7ff', '#ffffff'] : ['#ff6a5a', '#ffd0a0']);
      this.setHealth(health, monsterHp);
      if (health > 0 && turn.action !== 'defend') hero.playOnce('hit', 0.4);
    };
    if (turn.query) {
      await this.showQuery(turn.query);
      monster.playOnce('use', 0.8);
      await queryMoves[turn.query.id](this, hit, turn.query);
      if (turn.query.id === 'rollback') {
        this.heal(monster, MONSTER_AT, turn.monsterHealed);
        this.setHealth(playerHp, turn.monsterHp);
        await wait(engine, 0.4);
      }
    } else await (abilityMoves[turn.ability] ?? pounce)(this, hit);

    this.console.hidden = true;
    if (turn.countered) await this.counter(turn);
  }

  // The reward for defending.
  async counter(turn) {
    const { engine, hero, monster } = this;
    this.turnText.textContent = turn.perfect ? 'Perfect guard! You strike back' : 'You strike back';
    this.dropShield(hero);
    if (turn.perfect) this.effects.shockwave(HERO_AT, '#8fc7ff', 3);
    await this.dash(hero, HERO_AT, MONSTER_AT, 1.3 + monster.height * 0.2, 0.16);
    hero.playOnce('attack', 0.4);
    await wait(engine, 0.14);
    this.sound.play('swing');
    this.hit(monster, MONSTER_AT, turn.countered, turn.perfect, ['#8fc7ff', '#ffffff']);
    this.setHealth(turn.playerHp, turn.monsterHp);
    await wait(engine, 0.22);
    await this.dash(hero, hero.root.position.clone(), HERO_AT, 0, 0.18);
    hero.face(1, -1);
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

  // ---------- Small pieces shared by the moves ----------

  async dash(actor, from, to, stopBefore, seconds = 0.24) {
    const direction = to.clone().sub(from).setY(0);
    const start = from.clone();
    const end = to.clone().addScaledVector(direction.clone().normalize(), -stopBefore);
    actor.play('run', 0.08);
    actor.face(direction.x, direction.z);
    await this.engine.tween(seconds, (t) => actor.root.position.lerpVectors(start, end, easeOut(t)));
    actor.play('idle', 0.1);
  }

  hit(actor, at, amount, strong, colors) {
    const middle = at.clone().setY(actor.height * 0.6);
    this.sound.play(strong ? 'critical' : 'hit');
    actor.flash(strong ? '#ffb020' : '#ffffff');
    this.effects.slash(middle, strong ? '#ffc94a' : '#fff4cf', strong ? 1.5 : 1);
    this.effects.burst(middle, { count: strong ? 50 : 24, colors, speed: strong ? 7 : 5 });
    this.effects.float(at.clone().setY(actor.height + 0.5), String(amount), strong ? 'critical' : 'damage');
    this.engine.shake(strong ? 0.5 : 0.2);
    // Knocked back a little.
    const away = at.clone().sub(CENTER).setY(0).normalize();
    this.engine.tween(0.2, (t) => actor.root.position.copy(at).addScaledVector(away, Math.sin(t * Math.PI) * 0.35));
  }

  dodge(actor) {
    this.sound.play('dodge');
    this.turnText.textContent = `${this.info.name} dodges`;
    this.effects.float(MONSTER_AT.clone().setY(actor.height + 0.5), 'Dodged', 'note');
    actor.playOnce('jump', 0.4);
    const aside = new THREE.Vector3(1, 0, 1).normalize();
    this.engine.tween(0.4, (t) => actor.root.position.copy(MONSTER_AT).addScaledVector(aside, Math.sin(t * Math.PI) * 1.5));
  }

  heal(actor, at, amount) {
    this.sound.play('heal');
    this.effects.burst(at.clone().setY(1), { count: 40, colors: ['#8dffb0', '#d6ffd9', '#52d987'], speed: 1.6, up: 3, gravity: -1.5, life: 1, spread: 0.5 });
    this.effects.shockwave(at, '#8dffb0', 1.8);
    this.effects.float(at.clone().setY(actor.height + 0.5), `+${amount}`, 'heal');
  }

  raiseShield(actor) {
    this.dropShield(actor);
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(actor.height * 0.72, 24, 16),
      new THREE.MeshBasicMaterial({ color: '#4aa8ff', transparent: true, opacity: 0.32, depthWrite: false }));
    bubble.position.y = actor.height * 0.54;
    actor.root.add(bubble);
    actor.bubble = bubble;
    this.engine.tween(0.25, (t) => bubble.scale.setScalar(easeOut(t) + 0.01));
  }

  dropShield(actor) {
    if (!actor?.bubble) return;
    actor.bubble.removeFromParent();
    actor.bubble.geometry.dispose();
    actor.bubble.material.dispose();
    actor.bubble = null;
  }

  // ---------- The end ----------

  async defeatMonster() {
    const { engine, effects, sound, monster } = this;
    this.turnText.textContent = `${this.info.name} is defeated`;
    monster.playOnce('death', 0.8, true);
    await wait(engine, 0.7);
    sound.play('win');
    if (this.state.levelsGained) sound.play('level');
    const at = MONSTER_AT.clone().setY(0.8);
    effects.burst(at, { count: 70, colors: ['#ffd36b', '#ffb020', '#fff2b8'], speed: 5, up: 7, gravity: 13, life: 1.4, size: 0.26, glow: 0.4, drag: 0.4 });
    effects.burst(at, { count: 40, colors: ['#ffffff', '#cbb8ff'], speed: 3, up: 2, gravity: -1, life: 1.2 });
    effects.shockwave(MONSTER_AT, '#ffe08a', 3.4);
    await engine.tween(0.35, (t) => monster.root.scale.setScalar(1 - t));
    if (this.state.levelsGained) {
      effects.burst(HERO_AT.clone().setY(0.3), { count: 80, colors: ['#ffe08a', '#8dffb0', '#9fd0ff'], speed: 2, up: 6, gravity: 3, life: 1.5, spread: 0.6 });
      effects.float(HERO_AT.clone().setY(2.6), 'Level up!', 'critical');
    }
    this.hero.playOnce('cheer', 0.9);
    await wait(engine, 0.4);
  }

  showResult() {
    const { reward, status, settled, levelsGained, lootItems = [] } = this.state;
    const won = status === 'won';
    this.engine.speed = 1;
    this.queued = null;
    this.turnText.textContent = '';
    this.intent.textContent = '';
    this.actions.replaceChildren(el('div', { class: 'result' },
      el('h2', {}, won ? 'Victory' : `${this.info.name} defeated you`),
      won
        ? el('p', {}, `You earned ${gold(reward.gold)} and ${reward.xp} XP.`)
        : el('p', {}, 'You wake up in town and have lost nothing. Defend when a special attack is coming, or improve your gear at the blacksmith.'),
      lootItems.length > 0 && el('ul', { class: 'loot' }, lootItems.map((item) => el('li', {}, itemIcon(item, 'small'), item.name))),
      levelsGained > 0 && el('p', { class: 'credit' }, 'You gained a level!'),
      won && !settled && el('p', { class: 'debit' }, 'Your reward is saved and will arrive within a minute.'),
      actionButton('Continue', () => this.finish(this.state))));
    this.actions.querySelector('button').focus();
  }
}

// The ordinary monster attack, and special attacks without their own animation.
async function pounce(battle, hit) {
  const { engine, monster, sound } = battle;
  await battle.dash(monster, MONSTER_AT, HERO_AT, 1.1 + monster.height * 0.3);
  monster.playOnce('attack', 0.5);
  await wait(engine, 0.2);
  sound.play('swing');
  hit();
  await wait(engine, 0.28);
  await battle.dash(monster, monster.root.position.clone(), MONSTER_AT, 0);
  monster.face(-1, 1);
}
