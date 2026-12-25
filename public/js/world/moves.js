// How each weapon, skill and boss query looks. Nothing here decides damage:
// the server already has, and these functions only act it out.
import * as THREE from 'three';
import { createMonster, createWeapon } from './assets.js';
import { easeOut, wait } from './engine.js';

const up = (point, y) => point.clone().setY(y);
const solid = (color) => new THREE.MeshLambertMaterial({ color });
const glowing = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false, depthWrite: opacity === 1 });

// Shapes used by several moves. Made once and reused.
const shapes = {
  shaft: new THREE.CylinderGeometry(0.025, 0.025, 0.8, 6).rotateX(Math.PI / 2),
  tip: new THREE.ConeGeometry(0.07, 0.2, 6).rotateX(Math.PI / 2).translate(0, 0, 0.45),
  orb: new THREE.SphereGeometry(0.2, 14, 10),
  box: new THREE.BoxGeometry(0.34, 0.34, 0.34),
  boulder: new THREE.IcosahedronGeometry(1, 0),
  coin: new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14).rotateZ(Math.PI / 2),
  beam: new THREE.CylinderGeometry(1, 1, 9, 24, 1, true).translate(0, 4.5, 0),
  bolt: new THREE.ConeGeometry(0.13, 0.9, 5).rotateX(Math.PI / 2),
};
const colors = {
  wood: solid('#7a5230'), steel: solid('#cfd8de'), gold: solid('#f2bd3a'), crate: solid('#a06a3c'),
  stone: solid('#a8906c'), snow: solid('#f2f9ff'), needle: solid('#dff0a8'),
  blue: glowing('#7fd4ff'), violet: glowing('#a58cff'), mint: glowing('#8ff5e6'),
};

function arrow() {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(shapes.shaft, colors.wood), new THREE.Mesh(shapes.tip, colors.steel));
  return group;
}

// ---------- The player's weapons ----------

// `hit` shows the damage. It is called at the moment of impact.
export const weaponMoves = {
  async melee(battle, hit) {
    const { engine, sound, hero, monster, heroAt, monsterAt } = battle;
    await battle.dash(hero, heroAt, monsterAt, 1.3 + monster.height * 0.2);
    hero.playOnce('attack', 0.5);
    await wait(engine, 0.2);
    sound.play('swing');
    hit();
    await wait(engine, 0.26);
    await battle.dash(hero, hero.root.position.clone(), heroAt, 0);
    battle.face(hero, monsterAt);
  },
  async ranged(battle, hit) {
    const { engine, effects, sound, hero, monster, heroAt, monsterAt, player } = battle;
    const knives = player.weapon._id === 'throwing_knives';
    const models = knives ? await Promise.all([1, 2, 3].map(() => createWeapon('throwing_knives'))) : null;
    hero.playOnce('attack', 0.55);
    await wait(engine, 0.24);
    sound.play('bow');
    await effects.projectiles(knives ? 3 : 1, (i) => (knives ? models[i] : arrow()),
      () => up(heroAt, 1.1), (i) => up(monsterAt, monster.height * (0.45 + i * 0.12)),
      { seconds: 0.24, gap: 0.07, arc: 0.25, spin: knives ? 0.5 : 0, trail: { count: 1, colors: ['#ffffff'], speed: 0.2, up: 0, gravity: 0, life: 0.25, size: 0.14 },
        land: (i) => { if (i === 0) hit(); } });
    await wait(engine, 0.15);
  },
  async magic(battle, hit) {
    const { engine, effects, sound, hero, monster, heroAt, monsterAt, player } = battle;
    const storm = player.weapon._id === 'storm_staff';
    const tints = storm ? ['#7fb8ff', '#ffffff', '#ffe08a'] : ['#7ff0e2', '#d6fffa'];
    hero.playOnce('use', 0.6);
    sound.play('magic');
    await engine.tween(0.28, () => effects.burst(up(heroAt, 1.5), { count: 2, colors: tints, speed: 1.3, up: 0.5, gravity: -1, life: 0.35 }));
    await effects.projectiles(1, () => new THREE.Mesh(shapes.orb, storm ? colors.blue : colors.mint),
      () => up(heroAt, 1.4), () => up(monsterAt, monster.height * 0.55),
      { seconds: 0.3, arc: 0.5, trail: { count: 3, colors: tints, speed: 0.6, up: 0, gravity: 0, life: 0.4, size: 0.26 }, land: hit });
    effects.burst(up(monsterAt, monster.height * 0.55), { count: 40, colors: tints, speed: 5, gravity: 1 });
    await wait(engine, 0.15);
  },
};

// ---------- The player's skills ----------

function fireStream(battle, from, to, seconds, tints = ['#ff5a1f', '#ff9d2e', '#ffe08a']) {
  const aim = to.clone().sub(from).multiplyScalar(2.1);
  return battle.engine.tween(seconds, () => battle.effects.burst(from,
    { count: 7, colors: tints, speed: 1.5, up: 0.4, gravity: -1, life: 0.65, size: 0.7, glow: 0.6, aim, drag: 0.6 }));
}

export const skillMoves = {
  async power_strike(battle, hit) {
    const { engine, effects, sound, hero, heroAt, monsterAt, monster } = battle;
    const land = heroAt.clone().lerp(monsterAt, 1 - (1.3 + monster.height * 0.2) / heroAt.distanceTo(monsterAt));
    hero.playOnce('attack', 0.7);
    await engine.tween(0.42, (t) => hero.root.position.lerpVectors(heroAt, land, t).setY(Math.sin(t * Math.PI) * 2));
    sound.play('slam');
    effects.shockwave(land, '#ffc94a', 3.4);
    engine.shake(0.5);
    hit();
    await wait(engine, 0.3);
    await battle.dash(hero, hero.root.position.clone(), heroAt, 0);
    battle.face(hero, monsterAt);
  },
  async soul_drain(battle, hit) {
    const { engine, effects, sound, hero, heroAt, monsterAt, monster } = battle;
    hero.playOnce('use', 0.9);
    sound.play('magic');
    hit();
    const from = up(monsterAt, monster.height * 0.55);
    const aim = up(heroAt, 1).sub(from).multiplyScalar(1.7);
    await engine.tween(0.6, () => effects.burst(from,
      { count: 3, colors: ['#8dffb0', '#3fbf74', '#d6ffd9'], speed: 0.9, up: 0.6, gravity: 0, life: 0.65, size: 0.34, aim, drag: 0.2 }));
    sound.play('heal');
  },
  async whirlwind(battle, hit) {
    const { engine, effects, sound, hero, heroAt, monsterAt, monster } = battle;
    await battle.dash(hero, heroAt, monsterAt, 1.1 + monster.height * 0.2);
    const { y } = hero.root.rotation;
    let rings = 0;
    await engine.tween(0.6, (t) => {
      hero.root.rotation.y = y + t * Math.PI * 6;
      if (t * 3 >= rings) {
        rings += 1;
        sound.play('swing');
        effects.shockwave(hero.root.position, '#d3fbff', 2.2);
        effects.slash(up(monsterAt, monster.height * (0.3 + rings * 0.15)), '#d3fbff', 1.2);
        if (rings === 2) hit();
      }
    });
    hero.root.rotation.y = y;
    await battle.dash(hero, hero.root.position.clone(), heroAt, 0);
    battle.face(hero, monsterAt);
  },
  async dragon_breath(battle, hit) {
    const { engine, sound, hero, heroAt, monsterAt, monster } = battle;
    hero.playOnce('use', 1);
    sound.play('fire');
    engine.shake(0.3);
    wait(engine, 0.38).then(hit);
    await fireStream(battle, up(heroAt, 1.3), up(monsterAt, monster.height * 0.5), 0.8);
  },
  async rollback(battle, hit) {
    const { engine, effects, sound, hero, heroAt, monsterAt, monster } = battle;
    hero.playOnce('use', 0.9);
    sound.play('rollback');
    rewind(battle, heroAt);
    await wait(engine, 0.4);
    await effects.projectiles(1, () => new THREE.Mesh(shapes.bolt, colors.mint), () => up(heroAt, 1.2), () => up(monsterAt, monster.height * 0.5), { seconds: 0.22, land: hit });
    await wait(engine, 0.2);
  },
};

// Rings that close in instead of spreading out: time running backwards.
function rewind({ engine, effects }, at) {
  for (const delay of [0, 0.14, 0.28]) {
    wait(engine, delay + 0.01).then(() => effects.flare(new THREE.RingGeometry(0.85, 1, 40), up(at, 0.12 + delay * 3),
      { color: '#8ff5e6', seconds: 0.45, from: 2.6, to: 0.4 }));
  }
}

// ---------- The monsters' special attacks ----------

export const abilityMoves = {
  async 'Fire Breath'(battle, hit) {
    const { engine, sound, monster, heroAt, monsterAt } = battle;
    monster.playOnce('attack', 1);
    await wait(engine, 0.2);
    sound.play('fire');
    wait(engine, 0.4).then(hit);
    await fireStream(battle, up(monsterAt, monster.height * 0.62), up(heroAt, 0.9), 0.8);
  },
  'War Cry Slam': leap,
  'Bone Crush': leap,
  'Royal Slam': leap,
  'Ground Pound': leap,
  'Boulder Toss': thrown({ make: () => boulder(0.62, colors.stone), arc: 2, seconds: 0.55, dust: ['#c9b690', '#8f7c5c'], strong: true }),
  Avalanche: thrown({ make: (i) => boulder(0.25 + (i % 3) * 0.12, colors.snow), count: 14, above: true, gap: 0.04, dust: ['#ffffff', '#cfe8ff'], strong: true }),
  Snowball: thrown({ make: () => boulder(0.3, colors.snow), arc: 1.2, dust: ['#ffffff', '#cfe8ff'] }),
  'Needle Storm': thrown({ make: () => new THREE.Mesh(shapes.shaft, colors.needle), count: 12, gap: 0.03, seconds: 0.25, dust: ['#d8f0a0', '#7fae4a'] }),
  'Forbidden Index': thrown({ make: (i) => new THREE.Mesh(shapes.bolt, i % 2 ? colors.violet : colors.mint), count: 5, gap: 0.08, dust: ['#a58cff', '#8ff5e6'] }),
  'Spore Cloud': breath(['#9dffb0', '#c7b0ff', '#e8ffd0']),
  'Soul Scream': breath(['#c9b4ff', '#8fb8ff', '#ffffff']),
};

function boulder(size, material) {
  const stone = new THREE.Mesh(shapes.boulder, material);
  stone.scale.setScalar(size);
  return stone;
}

// Attacks that throw things: from the monster's hands, or from the sky.
function thrown({ make, count = 1, gap = 0, seconds = 0.4, arc = 0.4, above = false, strong = false, dust }) {
  return async (battle, hit) => {
    const { engine, effects, sound, monster, heroAt, monsterAt } = battle;
    const scattered = () => (Math.random() - 0.5) * (above ? 2.4 : 0.8);
    monster.playOnce('attack', 0.7);
    await wait(engine, 0.25);
    sound.play('bow');
    await effects.projectiles(count, make,
      () => (above ? new THREE.Vector3(heroAt.x + scattered(), 7, heroAt.z + scattered()) : up(monsterAt, monster.height * 0.7)),
      () => new THREE.Vector3(heroAt.x + scattered(), above ? 0.2 : 0.9, heroAt.z + scattered()),
      { seconds, gap, arc, spin: above || strong ? 0.2 : 0, land: (i) => {
        effects.burst(up(heroAt, 0.7), { count: strong && count === 1 ? 40 : 6, colors: dust, speed: 4, size: 0.3 });
        if (i !== Math.floor(count / 2)) return;
        if (strong) {
          sound.play('slam');
          engine.shake(0.6);
          effects.shockwave(heroAt, dust[0], 3);
        }
        hit();
      } });
    await wait(engine, 0.15);
  };
}

// Attacks that blow a cloud over the player.
function breath(tints) {
  return async (battle, hit) => {
    const { engine, sound, monster, heroAt, monsterAt } = battle;
    monster.playOnce('attack', 1);
    await wait(engine, 0.2);
    sound.play('magic');
    wait(engine, 0.4).then(hit);
    await fireStream(battle, up(monsterAt, monster.height * 0.62), up(heroAt, 0.9), 0.8, tints);
  };
}

async function leap(battle, hit) {
  const { engine, effects, sound, monster, heroAt, monsterAt } = battle;
  const land = heroAt.clone().lerp(monsterAt, 0.36);
  monster.playOnce('attack', 0.7);
  await engine.tween(0.45, (t) => monster.root.position.lerpVectors(monsterAt, land, t).setY(Math.sin(t * Math.PI) * 2.2));
  sound.play('slam');
  effects.shockwave(land, '#ffd9a0', 3.6);
  effects.burst(up(land, 0.2), { count: 40, colors: ['#c9b690', '#8f7c5c'], speed: 5, up: 2, glow: 0, size: 0.4 });
  engine.shake(0.6);
  hit();
  await wait(engine, 0.3);
  await battle.dash(monster, monster.root.position.clone(), monsterAt, 0);
  battle.face(monster, heroAt);
}

// ---------- The Query Lich ----------

// Each query has its own attack, built from the rows that really came back.
export const queryMoves = {
  // Every item you own circles the Lich, then flies at you.
  async count_items(battle, hit, query) {
    const { engine, effects, sound, heroAt, monsterAt } = battle;
    const total = Math.min(24, Math.max(3, parseInt(query.answer, 10) || 3));
    const crates = Array.from({ length: total }, () => new THREE.Mesh(shapes.box, colors.crate));
    engine.scene.add(...crates);
    const spot = (i, time) => new THREE.Vector3(monsterAt.x + Math.cos(i * 2.4 + time) * (1.4 + (i % 3) * 0.35),
      1 + (i % 6) * 0.45, monsterAt.z + Math.sin(i * 2.4 + time) * (1.4 + (i % 3) * 0.35));
    await engine.tween(0.7, (t) => crates.forEach((crate, i) => {
      crate.position.copy(spot(i, t * 5)).y *= easeOut(t);
      crate.rotation.set(t * 4 + i, t * 3, 0);
    }));
    crates.forEach((crate) => crate.removeFromParent());
    sound.play('slam');
    await effects.projectiles(total, () => new THREE.Mesh(shapes.box, colors.crate), (i) => spot(i, 5), () => up(heroAt, 0.9),
      { seconds: 0.3, gap: 0.35 / total, spin: 0.3, land: (i) => {
        effects.burst(up(heroAt, 0.9), { count: 5, colors: ['#a06a3c', '#d8a76a'], glow: 0, size: 0.2 });
        if (i === Math.floor(total / 2)) hit();
      } });
  },
  // The gold you have spent falls on your head.
  async sum_gold(battle, hit) {
    const { effects, sound, heroAt } = battle;
    const random = () => (Math.random() - 0.5) * 1.8;
    await effects.projectiles(30, () => new THREE.Mesh(shapes.coin, colors.gold),
      () => new THREE.Vector3(heroAt.x + random(), 7 + Math.random() * 2, heroAt.z + random()),
      () => new THREE.Vector3(heroAt.x + random(), 0.2, heroAt.z + random()),
      { seconds: 0.4, gap: 0.022, spin: 0.35, land: (i) => {
        if (i % 6 === 0) sound.play('coin');
        effects.burst(up(heroAt, 0.5), { count: 2, colors: ['#ffd36b', '#fff2b8'], size: 0.2 });
        if (i === 12) hit();
      } });
  },
  // A giant copy of your own weapon.
  async your_weapon(battle, hit, query) {
    const { engine, effects, sound, heroAt, monsterAt } = battle;
    const weapon = await createWeapon(query.weapon ?? 'staff');
    const ghostly = glowing('#a58cff', 0.75);
    weapon.traverse((part) => { if (part.isMesh) part.material = ghostly; });
    const pivot = new THREE.Group();
    pivot.add(weapon);
    pivot.position.copy(heroAt).lerp(monsterAt, 0.42).setY(0.3);
    pivot.rotation.y = Math.PI / 4;
    engine.scene.add(pivot);
    sound.play('magic');
    await engine.tween(0.4, (t) => {
      weapon.scale.setScalar(3.4 * easeOut(t) + 0.01);
      effects.burst(up(pivot.position, 2 + t * 2), { count: 2, colors: ['#a58cff', '#e2d9ff'], speed: 1.5, gravity: 0, life: 0.4 });
    });
    await engine.tween(0.2, (t) => { pivot.rotation.z = t * t * 1.45; });
    sound.play('slam');
    engine.shake(0.7);
    effects.shockwave(heroAt, '#a58cff', 3);
    hit();
    await engine.tween(0.3, (t) => { ghostly.opacity = 0.75 * (1 - t); });
    pivot.removeFromParent();
    ghostly.dispose();
  },
  // A pillar of light marked with your rank.
  async rank_players(battle, hit, query) {
    const { engine, effects, sound, heroAt } = battle;
    const material = Object.assign(glowing('#ffe9a0', 0.55), { side: THREE.DoubleSide });
    const beam = new THREE.Mesh(shapes.beam, material);
    beam.position.copy(heroAt);
    engine.scene.add(beam);
    effects.float(up(heroAt, 3.6), query.answer.replace('rank ', '#'), 'critical');
    sound.play('magic');
    await engine.tween(0.5, (t) => {
      beam.scale.set(1.3 - t * 1.15, 1, 1.3 - t * 1.15);
      effects.burst(up(heroAt, 0.2), { count: 2, colors: ['#ffe9a0'], speed: 1, up: 4, gravity: -2, life: 0.5, spread: 0.7 });
    });
    sound.play('critical');
    engine.shake(0.7);
    hit();
    effects.shockwave(heroAt, '#ffe9a0', 4);
    await engine.tween(0.35, (t) => {
      beam.scale.set(0.15 + easeOut(t) * 1.3, 1, 0.15 + easeOut(t) * 1.3);
      material.opacity = 0.8 * (1 - t);
    });
    beam.removeFromParent();
    material.dispose();
  },
  // One bolt for every row.
  async cross_join(battle, hit, query) {
    const { effects, sound, heroAt, monsterAt } = battle;
    const total = query.hits ?? 1;
    await effects.projectiles(total, (i) => new THREE.Mesh(shapes.bolt, i % 2 ? colors.violet : colors.mint),
      (i) => new THREE.Vector3(monsterAt.x + (i % 3) * 0.9 - 0.9, 2.2 + Math.floor(i / 3) * 0.9, monsterAt.z + (i % 3) * 0.9 - 0.9),
      () => up(heroAt, 0.9),
      { seconds: 0.3, gap: 0.13, trail: { count: 2, colors: ['#a58cff', '#8ff5e6'], speed: 0.4, up: 0, gravity: 0, life: 0.3, size: 0.2 }, land: (i) => {
        sound.play('hit');
        effects.burst(up(heroAt, 0.9), { count: 10, colors: ['#a58cff', '#8ff5e6'] });
        battle.engine.shake(0.15);
        if (i === total - 1) hit();
      } });
  },
  // The ghost of the monster you have beaten most often.
  async raise_fallen(battle, hit, query) {
    const { engine, effects, sound, heroAt, monsterAt } = battle;
    const ghost = await createMonster(query.ghost ?? 'skeleton');
    for (const material of ghost.materials) Object.assign(material, { transparent: true, opacity: 0.55 }).color.set('#8fb8ff');
    const from = monsterAt.clone().add(new THREE.Vector3(-1.9, 0, -0.6));
    ghost.root.position.copy(from);
    ghost.face(-1, 1);
    engine.scene.add(ghost.root);
    const animate = (dt) => ghost.update(dt);
    engine.updaters.add(animate);
    sound.play('encounter');
    effects.burst(up(from, 0.6), { count: 40, colors: ['#8fb8ff', '#ffffff'], up: 3, gravity: 1 });
    await wait(engine, 0.35);
    await battle.dash(ghost, from, heroAt, 0.8 + ghost.height * 0.25);
    ghost.playOnce('attack', 0.5);
    await wait(engine, 0.2);
    hit();
    await engine.tween(0.4, (t) => { for (const material of ghost.materials) material.opacity = 0.55 * (1 - t); });
    engine.updaters.delete(animate);
    ghost.dispose();
  },
  async rollback(battle) {
    battle.sound.play('rollback');
    rewind(battle, battle.monsterAt);
    await battle.engine.tween(0.7, (t) => battle.effects.burst(up(battle.monsterAt, 3.4 * (1 - t)),
      { count: 3, colors: ['#8ff5e6', '#ffffff'], speed: 1.6, up: 0, gravity: 0, life: 0.5, spread: 0.8 }));
  },
};
