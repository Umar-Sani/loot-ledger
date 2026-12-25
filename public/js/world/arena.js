// The stage for every fight, against monsters (battle.js) and players (duel.js):
// the arena, health bars, action buttons, and small animations they both use.
//
// A fighter is { actor, at, name, hp, maxHp, bar, player? }. `at` is where it stands.
import * as THREE from 'three';
import { api } from '../api.js';
import { itemIcon, symbol } from '../icons.js';
import { bar, el, showMessage } from '../ui.js';
import { loadScenery } from './assets.js';
import { easeOut, wait } from './engine.js';
import { createTablet } from './shapes.js';

const CENTER = new THREE.Vector3(400, 0, 0); // far away from the world
// A spot in the arena, as seen on screen: distance to the right, and to the back.
const spot = (right, back = 0) => CENTER.clone().add(new THREE.Vector3(right - back, 0, -right - back).multiplyScalar(Math.SQRT1_2));
export const HERO_AT = spot(-2.7);
export const ENEMY_SPOTS = {
  1: [spot(2.7)],
  2: [spot(2.5, 1.2), spot(3, -1.2)],
  3: [spot(2.2), spot(3.6, 1.8), spot(3.6, -1.8)],
  4: [spot(1.9, 1.2), spot(1.9, -1.3), spot(4.2, 1.6), spot(4.2, -1.9)],
};

const THEMES = {
  town: { floor: '#8db05a', edge: '#6c8a43', props: ['tree_single_A', 'tree_single_B'] },
  meadow: { floor: '#86b552', edge: '#5f8a3c', props: ['tree_single_A', 'tree_single_B', 'rock_single_D'] },
  ruins: { floor: '#8d907b', edge: '#66695a', props: ['tree_single_A_cut', 'rock_single_E', 'wall_straight'] },
  marsh: { floor: '#4f7a5c', edge: '#33543f', props: ['mushroom', 'tree_single_A_cut'] },
  desert: { floor: '#dcbb78', edge: '#b08f55', props: ['cactus', 'rock_single_E'] },
  frost: { floor: '#dfe9f1', edge: '#a9c0d2', props: ['crystal', 'mountain_B'] },
  peak: { floor: '#6a5a58', edge: '#46393a', props: ['mountain_A', 'rock_single_E', 'mountain_B'] },
  archive: { floor: '#43396a', edge: '#2c2549', props: ['tablet'] },
};
export const ARENA_SCENERY = [...new Set(Object.values(THEMES).flatMap((theme) => theme.props))].filter((name) => name !== 'tablet');

const rounds = (n) => `Ready in ${n} ${n === 1 ? 'round' : 'rounds'}`;

export class Arena {
  constructor({ engine, effects, sound }) {
    Object.assign(this, { engine, effects, sound, fighters: [], extras: {} });
    this.panel = document.getElementById('battle');
    engine.updaters.add((dt) => { for (const { actor } of this.fighters) actor.update(dt); });
    // Number keys press the buttons.
    window.addEventListener('keydown', (event) => {
      if (!this.fighters.length || event.repeat) return;
      this.actions.querySelectorAll('button')[Number(event.key) - 1]?.click();
    });
  }

  // fighters: the player first, then everyone on the other side.
  async open({ fighters, area, view }) {
    this.stage = await this.buildStage(area);
    this.engine.scene.add(this.stage);
    this.fighters = fighters;
    [this.hero, ...this.enemies] = fighters;
    for (const fighter of fighters) {
      const { actor, at } = fighter;
      actor.root.position.copy(at);
      this.face(actor, fighter === this.hero ? CENTER : HERO_AT);
      this.engine.scene.add(actor.root);
    }
    this.engine.focus.copy(CENTER).setY(1.1);
    this.engine.view = view + 4;
    this.engine.wantedView = view * (window.innerWidth < window.innerHeight ? 1.3 : 1); // wider on phones
    this.sound.battle = true;
    Object.assign(this, { busy: false, queued: null, extras: {} });
    this.drawPanel();
    this.panel.hidden = false;
  }

  close() {
    this.panel.hidden = true;
    this.sound.battle = false;
    this.engine.speed = 1;
    for (const { actor } of this.fighters) {
      this.dropShield(actor);
      actor.dispose();
    }
    this.fighters = [];
    this.stage.removeFromParent();
    this.stage.traverse((part) => { if (part.userData.own) { part.geometry.dispose(); part.material.dispose(); } });
  }

  async buildStage(area) {
    const theme = THEMES[area] ?? THEMES.meadow;
    const stage = new THREE.Group();
    for (const [radius, height, y, color] of [[7.4, 0.5, -0.25, theme.floor], [7.9, 0.9, -0.55, theme.edge], [5, 0.02, 0.01, theme.edge]]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, height, 40),
        new THREE.MeshLambertMaterial({ color, transparent: height < 0.1, opacity: height < 0.1 ? 0.35 : 1 }));
      disc.position.y = y;
      disc.receiveShadow = true;
      disc.userData.own = true;
      stage.add(disc);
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
      prop.scale.setScalar({ mountain: 1.3, wall: 1.6, rock: 4.5, tablet: 1, crystal: 1.7, cactus: 1.5, mushroom: 1.8 }[name.split('_')[0]] ?? 3);
      prop.position.set(Math.cos(angle) * 6.3, 0, Math.sin(angle) * 6.3);
      if (model) prop.rotation.y = i * 1.7;
      stage.add(prop);
    }
    stage.position.copy(CENTER);
    return stage;
  }

  // ---------- The panel ----------

  drawPanel() {
    for (const fighter of this.fighters) fighter.bar = bar(fighter.hp, fighter.maxHp, 'Health', fighter === this.hero ? '' : 'enemy');
    this.turnText = el('div', { class: 'turn-text', role: 'status' });
    this.console = el('div', { class: 'console', hidden: true });
    this.actions = el('div', { class: 'battle-actions' });
    this.panel.replaceChildren(
      el('div', { class: 'fighters' },
        el('div', { class: 'fighter' }, el('h2', {}, this.hero.name), this.hero.bar),
        this.enemyPanel()),
      this.turnText, this.console, this.actions);
  }

  enemyPanel() {
    const [enemy] = this.enemies;
    return el('div', { class: 'fighter enemy' }, el('h2', {}, enemy.name), enemy.bar);
  }

  // Changes the bar that is already there, so its width can glide.
  setHealth(fighter, hp) {
    fighter.hp = hp;
    fighter.bar.firstChild.textContent = `Health: ${hp} / ${fighter.maxHp}`;
    fighter.bar.querySelector('.bar > div').style.width = `${(100 * hp) / fighter.maxHp}%`;
  }

  async loadPotions() {
    const items = await api('GET', '/inventory').catch(() => []);
    this.potions = items.filter((item) => item.template.type === 'potion' && !item.listing_id);
  }

  // Attack and the skill play the round. Block and potions are switches: they go
  // along with it. `waits` has the rounds until each one is ready again.
  showActions({ skillWait, blockWait, potionWaits = {} }) {
    this.busy = false;
    this.turnText.textContent = 'Your turn';
    const chosenPotion = this.potions.find((item) => item.id === this.extras.itemId);
    const canDrink = chosenPotion && !potionWaits[chosenPotion.template._id] && this.hero.hp < this.hero.maxHp;
    this.extras = {
      block: Boolean(this.extras.block) && blockWait === 0,
      itemId: canDrink ? chosenPotion.id : undefined,
    };
    const { weapon, skill } = this.hero.player;
    const button = ({ key, icon, label, note, wait = 0, disabled = false, onclick, on }) => el('button',
      { type: 'button', disabled: disabled || wait > 0, 'data-key': key, title: note, 'aria-pressed': on && String(Boolean(on())), class: on && 'switch', onclick },
      icon, el('span', {}, el('strong', {}, label), el('small', {}, wait ? rounds(wait) : note)));
    // Identical potions share one button.
    const kinds = new Map();
    for (const item of this.potions) kinds.set(item.template._id, [...(kinds.get(item.template._id) ?? []), item]);

    this.actions.replaceChildren(
      button({ key: 'attack', icon: weapon && itemIcon(weapon, 'small'), label: 'Attack', note: weapon?.name ?? 'Bare hands', onclick: () => this.choose('attack') }),
      skill ? button({ key: 'skill', icon: itemIcon(skill, 'small'), label: skill.name, note: skill.description, wait: skillWait, onclick: () => this.choose('skill') }) : '',
      button({ key: 'block', icon: el('div', { class: 'icon small' }, symbol('shield')), label: 'Block', note: 'Stops one hit this round', wait: blockWait,
        on: () => this.extras.block, onclick: () => this.flip('block', { block: !this.extras.block }) }),
      ...[...kinds].map(([id, items]) => {
        const chosen = () => items.some((item) => item.id === this.extras.itemId);
        return button({ key: id, icon: itemIcon(items[0].template, 'small'), label: `+${items[0].template.heals} health`,
          note: `${items[0].template.name} (${items.length})`, wait: potionWaits[id], disabled: this.hero.hp >= this.hero.maxHp, on: chosen,
          onclick: () => this.flip(id, { itemId: chosen() ? undefined : items[0].id }) });
      }));

    // An attack pressed during the last animation is used now.
    const next = this.queued && [...this.actions.children].find((node) => node.dataset?.key === this.queued);
    this.queued = null;
    if (next && !next.disabled) next.click();
    else this.engine.speed = 1;
  }

  // Turns Block or a potion on or off for the coming round.
  flip(key, change) {
    if (this.busy) return;
    Object.assign(this.extras, change);
    this.sound.play('click');
    for (const node of this.actions.querySelectorAll('.switch')) {
      const on = node.dataset.key === 'block' ? this.extras.block
        : this.potions.some((item) => item.id === this.extras.itemId && item.template._id === node.dataset.key);
      node.setAttribute('aria-pressed', String(Boolean(on)));
    }
  }

  // Runs on every press, so there is always an instant reaction.
  choose(action) {
    if (this.busy) {
      this.queued = action;
      this.engine.speed = 2; // hurry through the current animation
    } else {
      this.busy = true;
      const { extras } = this;
      this.extras = {};
      this.playRound({ action, ...extras }).catch((error) => showMessage(error.message, true));
    }
    for (const node of this.actions.children) node.classList.toggle('chosen', node.dataset.key === action);
  }

  // ---------- Small pieces shared by the moves ----------

  // What a function in moves.js gets to see: who acts, and against whom.
  // For the player's moves "hero" attacks; for a monster's moves "monster" does.
  view(hero, monster) {
    const { engine, effects, sound } = this;
    return { engine, effects, sound, player: hero.player,
      hero: hero.actor, heroAt: hero.at, monster: monster.actor, monsterAt: monster.at,
      dash: (...args) => this.dash(...args), face: (...args) => this.face(...args) };
  }

  face(actor, point) {
    const { position } = actor.root;
    actor.face(point.x - position.x, point.z - position.z);
  }

  async dash(actor, from, to, stopBefore, seconds = 0.24) {
    const direction = to.clone().sub(from).setY(0);
    const start = from.clone();
    const end = to.clone().addScaledVector(direction.clone().normalize(), -stopBefore);
    actor.play('run', 0.08);
    actor.face(direction.x, direction.z);
    await this.engine.tween(seconds, (t) => actor.root.position.lerpVectors(start, end, easeOut(t)));
    actor.play('idle', 0.1);
  }

  // Shows the result of one hit: { dealt, critical, dodged, blocked }.
  land(fighter, { dealt, critical, dodged, blocked }, { strong = critical, colors } = {}) {
    const { actor, at } = fighter;
    const above = at.clone().setY(actor.height + 0.5);
    if (dodged) {
      this.sound.play('dodge');
      this.effects.float(above, 'Dodged', 'note');
      actor.playOnce('jump', 0.4);
      const aside = new THREE.Vector3(1, 0, 1).normalize();
      this.engine.tween(0.4, (t) => actor.root.position.copy(at).addScaledVector(aside, Math.sin(t * Math.PI) * 1.5));
      return;
    }
    if (blocked) {
      // This is the first moment that anyone can see the shield.
      this.sound.play('guard');
      this.effects.float(above, 'Blocked', 'note');
      this.effects.shockwave(at, '#8fc7ff', 2.4);
      actor.playOnce('guard', 0.5);
      this.raiseShield(actor);
      return;
    }
    const middle = at.clone().setY(actor.height * 0.6);
    this.sound.play(strong ? 'critical' : 'hit');
    actor.flash(strong ? '#ffb020' : '#ffffff');
    this.effects.slash(middle, strong ? '#ffc94a' : '#fff4cf', strong ? 1.5 : 1);
    this.effects.burst(middle, { count: strong ? 50 : 24, colors: colors ?? ['#ff6a5a', '#ffd0a0'], speed: strong ? 7 : 5 });
    this.effects.float(above, String(dealt), strong ? 'critical' : 'damage');
    this.engine.shake(strong ? 0.5 : 0.2);
    this.setHealth(fighter, fighter.hp - dealt);
    if (fighter.hp > 0) actor.playOnce('hit', 0.4);
    // Knocked back a little.
    const away = at.clone().sub(CENTER).setY(0).normalize();
    this.engine.tween(0.2, (t) => actor.root.position.copy(at).addScaledVector(away, Math.sin(t * Math.PI) * 0.35));
  }

  heal(fighter, amount) {
    const { actor, at } = fighter;
    this.sound.play('heal');
    this.effects.burst(at.clone().setY(1), { count: 40, colors: ['#8dffb0', '#d6ffd9', '#52d987'], speed: 1.6, up: 3, gravity: -1.5, life: 1, spread: 0.5 });
    this.effects.shockwave(at, '#8dffb0', 1.8);
    this.effects.float(at.clone().setY(actor.height + 0.5), `+${amount}`, 'heal');
    this.setHealth(fighter, Math.min(fighter.maxHp, fighter.hp + amount));
  }

  raiseShield(actor) {
    this.dropShield(actor);
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(actor.height * 0.72, 24, 16),
      new THREE.MeshBasicMaterial({ color: '#4aa8ff', transparent: true, opacity: 0.4, depthWrite: false }));
    bubble.position.y = actor.height * 0.54;
    actor.root.add(bubble);
    actor.bubble = bubble;
    this.engine.tween(0.55, (t) => {
      bubble.scale.setScalar(easeOut(Math.min(1, t * 3)) + 0.01);
      bubble.material.opacity = 0.4 * Math.min(1, 2 - t * 2);
    }).then(() => { if (actor.bubble === bubble) this.dropShield(actor); });
  }

  dropShield(actor) {
    if (!actor.bubble) return;
    actor.bubble.removeFromParent();
    actor.bubble.geometry.dispose();
    actor.bubble.material.dispose();
    actor.bubble = null;
  }

  async fall({ actor }) {
    actor.playOnce('death', 0.8, true);
    await wait(this.engine, 0.7);
  }
}
