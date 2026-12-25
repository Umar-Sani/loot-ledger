// The battle arena. The server decides what happens in each turn;
// this file only acts it out.
import * as THREE from 'three';
import { api } from '../api.js';
import { actionButton, bar, el, gold } from '../ui.js';
import { createHero, createMonster, loadScenery } from './assets.js';
import { easeOut, wait } from './engine.js';

const CENTER = new THREE.Vector3(400, 0, 0); // far away from the world
const HERO_AT = CENTER.clone().add(new THREE.Vector3(-1.9, 0, 1.9));
const MONSTER_AT = CENTER.clone().add(new THREE.Vector3(1.9, 0, -1.9));
const THEMES = {
  town: { floor: '#8db05a', edge: '#6c8a43', props: ['tree_single_A', 'tree_single_B'] },
  meadow: { floor: '#86b552', edge: '#5f8a3c', props: ['tree_single_A', 'tree_single_B', 'rock_single_D'] },
  ruins: { floor: '#8d907b', edge: '#66695a', props: ['tree_single_A_cut', 'rock_single_E', 'wall_straight'] },
  peak: { floor: '#6a5a58', edge: '#46393a', props: ['mountain_A', 'rock_single_E', 'mountain_B'] },
};
const SPARKS = { goblin: ['#9bd84a', '#ffe08a'], wolf: ['#cfd6e6', '#ff6a5a'], skeleton: ['#f3ead2', '#c9b4ff'],
  orc: ['#ff9d4a', '#9bd84a'], dragon: ['#ff7a1f', '#ffd36b'] };

export class Battle {
  constructor({ engine, effects, sound }) {
    Object.assign(this, { engine, effects, sound });
    this.panel = document.getElementById('battle');
    engine.updaters.add((dt) => {
      this.hero?.update(dt);
      this.monster?.update(dt);
    });
  }

  // Plays the whole battle, and resolves with its final state.
  async run({ battle, info, player, settings, area }) {
    this.info = info;
    this.state = battle;
    const [hero, monster, arena] = await Promise.all([
      createHero(settings.hero, player), createMonster(info._id), this.buildArena(area)]);
    Object.assign(this, { hero, monster, arena });
    hero.root.position.copy(HERO_AT);
    monster.root.position.copy(MONSTER_AT);
    hero.root.rotation.y = Math.atan2(1, -1);
    monster.root.rotation.y = Math.atan2(-1, 1);
    this.engine.scene.add(arena, hero.root, monster.root);
    this.engine.focus.copy(CENTER).setY(1.1);
    this.engine.view = 9;
    this.engine.wantedView = Math.max(4.4, info._id === 'dragon' ? 5.4 : 0);

    this.sound.battle = true;
    this.drawPanel(player);
    this.panel.hidden = false;
    this.setHealth();
    try {
      return await new Promise((resolve) => {
        this.finish = resolve;
        this.showActions();
      });
    } finally {
      this.panel.hidden = true;
      this.sound.battle = false;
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
    const models = await Promise.all(theme.props.map(loadScenery));
    for (let i = 0; i < 9; i += 1) {
      const angle = Math.PI * (0.8 + (i / 8) * 0.9);
      const { parts, material } = models[i % models.length];
      const prop = new THREE.Group();
      for (const { geometry, matrix } of parts) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.applyMatrix4(matrix);
        mesh.castShadow = true;
        prop.add(mesh);
      }
      const name = theme.props[i % models.length];
      prop.scale.setScalar(name.startsWith('mountain') ? 1.3 : name.startsWith('wall') ? 1.6 : name.startsWith('rock') ? 4.5 : 3);
      prop.position.set(Math.cos(angle) * 6.3, 0, Math.sin(angle) * 6.3);
      prop.rotation.y = i * 1.7;
      arena.add(prop);
    }
    arena.position.copy(CENTER);
    return arena;
  }

  drawPanel(player) {
    this.heroHealth = el('div', { class: 'fighter' });
    this.monsterHealth = el('div', { class: 'fighter right' });
    this.heroName = player.name;
    this.turnText = el('div', { class: 'turn-text', role: 'status' });
    this.actions = el('div', { class: 'battle-actions' });
    this.panel.replaceChildren(el('div', { class: 'fighters' }, this.heroHealth, this.monsterHealth), this.turnText, this.actions);
  }

  setHealth(playerHp = this.state.playerHp, monsterHp = this.state.monsterHp) {
    this.heroHealth.replaceChildren(el('h2', {}, this.heroName), bar(playerHp, this.state.playerMaxHp, 'Health'));
    this.monsterHealth.replaceChildren(el('h2', {}, `${this.info.name}, level ${this.info.level}`),
      bar(monsterHp, this.state.monsterMaxHp, 'Health', 'enemy'));
  }

  async showActions() {
    const potions = (await api('GET', '/inventory').catch(() => []))
      .filter((item) => item.template.type === 'potion' && !item.listing_id);
    this.turnText.textContent = 'Your turn';
    const act = (label, action, itemId, attributes) =>
      actionButton(label, () => this.takeTurn(action, itemId), attributes);
    // Identical potions share one button.
    const kinds = new Map();
    for (const item of potions) {
      const kind = kinds.get(item.template._id) ?? { ...item, count: 0 };
      kinds.set(item.template._id, { ...kind, count: kind.count + 1 });
    }
    this.actions.replaceChildren(
      act('Attack', 'attack'), act('Defend', 'defend', undefined, { class: 'quiet' }),
      ...[...kinds.values()].map((item) =>
        act(`${item.template.name} +${item.template.heals} HP (${item.count})`, 'potion', item.id, { class: 'quiet' })));
  }

  async takeTurn(action, itemId) {
    const before = this.state;
    for (const button of this.actions.children) button.disabled = true;
    try {
      this.state = await api('POST', `/battles/${before._id}/turn`, { action, turnNo: before.turnNo, itemId });
    } catch (error) {
      if (error.status === 409) {
        // Played in another window: continue from the real state.
        const current = await api('GET', '/battles/active');
        if (!current || current._id !== before._id) {
          this.finish({ ...before, status: 'gone' });
          return;
        }
        this.state = current;
        this.setHealth();
      }
      this.showActions();
      throw error;
    }
    this.actions.replaceChildren();
    await this.act(this.state.turns.at(-1), before);
    if (this.state.status === 'active') this.showActions();
    else this.showResult();
  }

  async act(turn, before) {
    const { engine, effects, sound, hero, monster, info } = this;
    const heroMiddle = HERO_AT.clone().setY(1);
    let playerHp = before.playerHp;

    if (turn.action === 'attack') {
      this.turnText.textContent = turn.critical ? 'Critical hit!' : 'You attack';
      await this.dash(hero, HERO_AT, MONSTER_AT, 1.3 + monster.height * 0.22);
      hero.playOnce('attack', 0.6);
      await wait(engine, 0.26);
      sound.play('swing');
      this.hit(monster, MONSTER_AT, turn.dealt, turn.critical, SPARKS[info._id]);
      this.setHealth(playerHp);
      if (this.state.monsterHp > 0) monster.playOnce('hit', 0.5);
      await wait(engine, 0.35);
      await this.dash(hero, hero.root.position.clone(), HERO_AT, 0);
      hero.face(1, -1);
    } else if (turn.action === 'defend') {
      this.turnText.textContent = 'You raise your guard';
      sound.play('guard');
      hero.play('guard');
      this.shield();
      await wait(engine, 0.5);
    } else {
      playerHp += turn.healed;
      this.turnText.textContent = `You use ${turn.potion}`;
      hero.playOnce('use', 0.9);
      await wait(engine, 0.45);
      sound.play('heal');
      effects.burst(heroMiddle, { count: 45, colors: ['#8dffb0', '#d6ffd9', '#52d987'], speed: 1.6, up: 3, gravity: -1.5, life: 1.1, spread: 0.5 });
      effects.shockwave(HERO_AT, '#8dffb0', 1.8);
      effects.float(HERO_AT.clone().setY(2.3), `+${turn.healed}`, 'heal');
      this.setHealth(playerHp);
      await wait(engine, 0.6);
    }

    if (this.state.monsterHp <= 0) {
      await this.defeatMonster();
      return;
    }
    await wait(engine, 0.35);
    this.turnText.textContent = turn.ability ? `${info.name} uses ${turn.ability}` : `${info.name} attacks`;
    await this.monsterAttack(turn);
    this.removeShield();
    if (this.state.status === 'lost') {
      hero.playOnce('death', 1, true);
      sound.play('lose');
      await wait(engine, 1.3);
    } else await wait(engine, 0.3);
  }

  async dash(actor, from, to, stopBefore) {
    const direction = to.clone().sub(from).setY(0);
    const start = from.clone();
    const end = to.clone().addScaledVector(direction.clone().normalize(), -stopBefore);
    actor.play('run', 0.08);
    actor.face(direction.x, direction.z);
    await this.engine.tween(0.3, (t) => actor.root.position.lerpVectors(start, end, easeOut(t)));
    actor.play('idle', 0.1);
  }

  hit(actor, at, amount, critical, colors) {
    const middle = at.clone().setY(actor.height * 0.6);
    this.sound.play(critical ? 'critical' : 'hit');
    actor.flash(critical ? '#ffb020' : '#ffffff');
    this.effects.slash(middle, critical ? '#ffc94a' : '#fff4cf', critical ? 1.5 : 1);
    this.effects.burst(middle, { count: critical ? 60 : 26, colors, speed: critical ? 7 : 5 });
    this.effects.float(at.clone().setY(actor.height + 0.5), String(amount), critical ? 'critical' : 'damage');
    this.engine.shake(critical ? 0.55 : 0.22);
    // Knocked back a little.
    const away = at.clone().sub(CENTER).setY(0).normalize();
    this.engine.tween(0.25, (t) => actor.root.position.copy(at).addScaledVector(away, Math.sin(t * Math.PI) * 0.35));
  }

  async monsterAttack(turn) {
    const { engine, effects, sound, monster, info } = this;
    const strong = Boolean(turn.ability);
    const strike = () => {
      this.hit(this.hero, HERO_AT, turn.taken, strong, turn.action === 'defend' ? ['#8fc7ff', '#ffffff'] : ['#ff6a5a', '#ffd0a0']);
      this.setHealth();
      if (this.state.playerHp > 0) this.hero.playOnce('hit', 0.45);
    };

    if (turn.ability === 'Fire Breath') {
      monster.playOnce('attack', 1.1);
      await wait(engine, 0.3);
      sound.play('fire');
      const mouth = MONSTER_AT.clone().setY(monster.height * 0.62);
      const aim = HERO_AT.clone().setY(0.9).sub(mouth).multiplyScalar(2.1);
      let struck = false;
      await engine.tween(0.95, (t) => {
        effects.burst(mouth, { count: 7, colors: ['#ff5a1f', '#ff9d2e', '#ffe08a'], speed: 1.5, up: 0.4, gravity: -1, life: 0.65, size: 0.55, aim, drag: 0.6 });
        if (t > 0.5 && !struck) {
          struck = true;
          strike();
        }
      });
      return;
    }

    if (turn.ability === 'War Cry Slam' || turn.ability === 'Bone Crush') {
      // Leaps into the air and lands beside the hero.
      const land = HERO_AT.clone().lerp(MONSTER_AT, 0.36);
      monster.playOnce('attack', 0.8);
      await engine.tween(0.55, (t) => {
        monster.root.position.lerpVectors(MONSTER_AT, land, t);
        monster.root.position.y = Math.sin(t * Math.PI) * 2.2;
      });
      sound.play('slam');
      effects.shockwave(land, '#ffd9a0', 3.6);
      effects.burst(land.clone().setY(0.2), { count: 40, colors: ['#c9b690', '#8f7c5c'], speed: 5, up: 2, glow: 0, size: 0.4 });
      engine.shake(0.6);
      strike();
    } else {
      await this.dash(monster, MONSTER_AT, HERO_AT, 1.1 + monster.height * 0.3);
      monster.playOnce('attack', 0.6);
      await wait(engine, 0.24);
      sound.play('swing');
      strike();
    }
    await wait(engine, 0.4);
    await this.dash(monster, monster.root.position.clone(), MONSTER_AT, 0);
    monster.face(-1, 1);
  }

  shield() {
    this.removeShield();
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 16),
      new THREE.MeshBasicMaterial({ color: '#7fc4ff', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.bubble.position.copy(HERO_AT).setY(0.95);
    this.engine.scene.add(this.bubble);
    const { bubble } = this;
    this.engine.tween(0.3, (t) => bubble.scale.setScalar(easeOut(t)));
  }

  removeShield() {
    if (!this.bubble) return;
    this.bubble.removeFromParent();
    this.bubble.geometry.dispose();
    this.bubble.material.dispose();
    this.bubble = null;
  }

  async defeatMonster() {
    const { engine, effects, sound, monster } = this;
    this.turnText.textContent = `${this.info.name} is defeated`;
    monster.playOnce('death', 0.9, true);
    await wait(engine, 0.85);
    sound.play('win');
    if (this.state.levelsGained) sound.play('level');
    const at = MONSTER_AT.clone().setY(0.8);
    effects.burst(at, { count: 70, colors: ['#ffd36b', '#ffb020', '#fff2b8'], speed: 5, up: 7, gravity: 13, life: 1.4, size: 0.26, glow: 0.4, drag: 0.4 });
    effects.burst(at, { count: 40, colors: ['#ffffff', '#cbb8ff'], speed: 3, up: 2, gravity: -1, life: 1.2 });
    effects.shockwave(MONSTER_AT, '#ffe08a', 3.4);
    await engine.tween(0.45, (t) => monster.root.scale.setScalar(1 - t));
    if (this.state.levelsGained) {
      effects.burst(HERO_AT.clone().setY(0.3), { count: 80, colors: ['#ffe08a', '#8dffb0', '#9fd0ff'], speed: 2, up: 6, gravity: 3, life: 1.5, spread: 0.6 });
      effects.float(HERO_AT.clone().setY(2.6), 'Level up!', 'critical');
    }
    this.hero.playOnce('cheer', 1);
    await wait(engine, 0.7);
  }

  showResult() {
    const { reward, status, settled, levelsGained, lootNames = [] } = this.state;
    const won = status === 'won';
    this.turnText.textContent = '';
    this.actions.replaceChildren(el('div', { class: 'result' },
      el('h2', {}, won ? 'Victory' : `${this.info.name} defeated you`),
      won
        ? el('p', {}, `You earned ${gold(reward.gold)} and ${reward.xp} XP.`)
        : el('p', {}, 'You wake up in town and have lost nothing. Try better gear or bring more potions.'),
      won && lootNames.length > 0 && el('ul', { class: 'loot' }, lootNames.map((name) => el('li', {}, name))),
      levelsGained > 0 && el('p', { class: 'credit' }, 'You gained a level!'),
      won && !settled && el('p', { class: 'debit' }, 'Your reward is saved and will arrive within a minute.'),
      actionButton('Continue', () => this.finish(this.state))));
    this.actions.querySelector('button').focus();
  }
}
