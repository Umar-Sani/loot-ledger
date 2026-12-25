// Walking around: the hero, roaming monsters, places to use and the minimap.
import * as THREE from 'three';
import { el } from '../ui.js';
import { createMonster } from './assets.js';
import { BOUNDS, LAVA, PLACES, ROADS, START, areaAt } from './map.js';
import { resolveCollisions } from './scenery.js';

const HERO_SPEED = 6.4;
const KEYS = { w: [-1, -1], arrowup: [-1, -1], s: [1, 1], arrowdown: [1, 1],
  a: [-1, 1], arrowleft: [-1, 1], d: [1, -1], arrowright: [1, -1] };
const TO_CAMERA = new THREE.Vector3(1, 1.05, 1).normalize();

// Where the others in a horde walk, next to their leader.
const FORMATION = [[0, 0], [1.3, -0.9], [-1.3, -0.9], [0, -1.9]];

export class Explore {
  // events: { encounter(spawn), use(placeId), area(area), prompt(place), moved() }
  constructor({ engine, effects, sound, scenery, events }) {
    Object.assign(this, { engine, effects, sound, scenery, events });
    this.active = false;
    this.position = new THREE.Vector3(START.x, 0, START.z);
    this.keys = new Set();
    this.monsters = [];
    this.safe = 0;
    this.stepTime = 0;
    this.mapTime = 0;
    this.labels = document.getElementById('labels');
    this.map = document.getElementById('minimap').getContext('2d');
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 24),
      new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    engine.scene.add(this.marker);
    this.placeLabels = PLACES.map((place) => this.addLabel(place.name, 'place'));
    this.listen();
    engine.updaters.add((dt) => this.update(dt));
  }

  listen() {
    window.addEventListener('keydown', (event) => {
      if (!this.active || event.target.closest?.('input, select, textarea')) return;
      const key = event.key.toLowerCase();
      if (KEYS[key]) {
        this.keys.add(key);
        this.destination = null;
        event.preventDefault();
      } else if (key === 'e' && !event.repeat && this.nearby) this.events.use(this.nearby.id);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.key.toLowerCase()));
    window.addEventListener('blur', () => this.stop());

    const canvas = this.engine.renderer.domElement;
    let held = false;
    const go = (event, first) => {
      const point = this.engine.toGround(event.clientX, event.clientY);
      if (!point) return;
      this.destination = point;
      // Clicking a place walks there and opens it on arrival.
      this.goingTo = first ? PLACES.find((place) => Math.hypot(place.x - point.x, place.z - point.z) < 4) : null;
      if (this.goingTo) this.destination.set(this.goingTo.x, 0, this.goingTo.z);
      this.stuck = 0;
      this.marker.position.set(this.destination.x, 0.06, this.destination.z);
    };
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.active) return;
      held = true;
      go(event, true);
    });
    canvas.addEventListener('pointermove', (event) => { if (held && this.active) go(event, false); });
    window.addEventListener('pointerup', () => { held = false; });
  }

  stop() {
    this.keys.clear();
    this.destination = null;
    this.goingTo = null;
  }

  setActive(active) {
    this.active = active;
    if (!active) {
      this.stop();
      this.hero?.play('idle');
    }
  }

  setVisible(visible) {
    this.scenery.group.visible = visible;
    this.labels.hidden = !visible;
    if (this.hero) this.hero.root.visible = visible;
    for (const { actors } of this.monsters) for (const actor of actors) actor.root.visible = visible;
  }

  setHero(actor) {
    this.hero?.dispose();
    this.hero = actor;
    actor.root.position.copy(this.position);
    actor.root.rotation.y = Math.PI / 4;
    this.engine.scene.add(actor.root);
  }

  moveTo({ x, z }) {
    this.position.set(x, 0, z);
    resolveCollisions(this.position, this.scenery.colliders);
    this.hero?.root.position.copy(this.position);
    this.engine.focus.copy(this.position);
  }

  addLabel(text, kind) {
    const node = el('div', { class: `label ${kind}`, hidden: true }, text);
    this.labels.append(node);
    return node;
  }

  // Receives which monsters are alive from the server.
  setSpawns({ spawns, monsters }) {
    this.infos = new Map(monsters.map((info) => [info._id, info]));
    for (const spawn of spawns) {
      let monster = this.monsters.find((known) => known.spawn._id === spawn._id);
      if (!monster) {
        const info = this.infos.get(spawn.monsterId);
        const size = 1 + (spawn.helpers?.length ?? 0);
        monster = { spawn, info, actors: [], position: new THREE.Vector3(spawn.x, 0, spawn.z), rest: Math.random() * 3,
          label: this.addLabel(`${info.name}${size > 1 ? ` horde of ${size}` : ''}, level ${info.level}`, size > 1 ? 'monster horde' : 'monster') };
        this.monsters.push(monster);
      }
      monster.returnsAt = performance.now() + spawn.returnsInMs;
      if (spawn.returnsInMs > 0) this.hide(monster);
    }
  }

  hide(monster) {
    for (const actor of monster.actors) actor.dispose();
    monster.actors = [];
    monster.label.hidden = true;
  }

  async appear(monster, sparkle) {
    monster.loading = true;
    this.creating = true;
    try {
      const { spawn } = monster;
      const actors = await Promise.all([spawn.monsterId, ...(spawn.helpers ?? [])].map(createMonster));
      monster.position.set(spawn.x, 0, spawn.z);
      const turn = Math.random() * 6;
      const { visible } = this.scenery.group;
      for (const actor of actors) {
        actor.root.rotation.y = turn;
        actor.root.visible = visible;
        this.engine.scene.add(actor.root);
      }
      monster.actors = actors;
      this.placeHorde(monster);
      if (sparkle && visible) {
        this.effects.burst(monster.position.clone().setY(0.6), { count: 30, colors: ['#b9a7ff', '#ffffff'], up: 3, gravity: 3 });
      }
    } finally {
      monster.loading = false;
      this.creating = false;
    }
  }

  // The leader stands at the monster's position, and the others around it.
  placeHorde({ actors, position }) {
    const { y } = actors[0].root.rotation;
    actors.forEach(({ root }, i) => {
      const [side, behind] = FORMATION[i];
      root.position.set(position.x + Math.cos(y) * side + Math.sin(y) * behind, 0, position.z - Math.sin(y) * side + Math.cos(y) * behind);
    });
  }

  update(dt) {
    if (!this.scenery.group.visible) return;
    this.updateMonsters(dt);
    this.updateAtmosphere();
    if (!this.hero) return;
    this.hero.update(dt);
    if (this.active) {
      this.safe = Math.max(0, this.safe - dt);
      this.updateHero(dt);
      this.updatePlaces();
    }
    this.marker.visible = Boolean(this.active && this.destination);
    if (this.followHero) this.engine.focus.lerp(this.position, Math.min(1, dt * 6));
    this.fadeBuildings(dt);
    this.updateLabels();
    this.mapTime -= dt;
    if (this.mapTime < 0) {
      this.mapTime = 0.15;
      this.drawMap();
    }
  }

  updateHero(dt) {
    const direction = new THREE.Vector3();
    for (const key of this.keys) direction.add(new THREE.Vector3(KEYS[key][0], 0, KEYS[key][1]));
    let distance = Infinity;
    if (direction.lengthSq() === 0 && this.destination) {
      direction.subVectors(this.destination, this.position).setY(0);
      distance = direction.length();
      if (distance < 0.15) {
        this.destination = null;
        direction.set(0, 0, 0);
      }
    }
    if (direction.lengthSq() === 0) {
      this.hero.play('idle');
      return;
    }
    direction.normalize();
    const before = this.position.clone();
    this.position.addScaledVector(direction, Math.min(HERO_SPEED * dt, distance));
    resolveCollisions(this.position, this.scenery.colliders);
    // Give up on a destination that is behind a wall.
    const progress = this.position.distanceTo(before) / (HERO_SPEED * dt);
    if (this.destination && progress < 0.25) {
      this.stuck += dt;
      if (this.stuck > 0.35) this.destination = null;
    }
    this.hero.root.position.copy(this.position);
    this.hero.face(direction.x, direction.z, dt);
    this.hero.play('run');
    this.events.moved();
    this.stepTime -= dt;
    if (this.stepTime < 0) {
      this.stepTime = 0.3;
      this.sound.play('step');
      this.effects.burst(this.position.clone().setY(0.1),
        { count: 3, colors: ['#d8c9a3'], speed: 0.6, up: 0.6, gravity: 1, life: 0.45, size: 0.22, glow: 0 });
    }
    const area = areaAt(this.position.x, this.position.z);
    if (area !== this.area) {
      this.area = area;
      this.events.area(area);
    }
  }

  updatePlaces() {
    const nearby = PLACES.find((place) => Math.hypot(place.x - this.position.x, place.z - this.position.z) < place.reach) ?? null;
    if (nearby !== this.nearby) {
      this.nearby = nearby;
      this.events.prompt(nearby);
    }
    if (nearby && nearby === this.goingTo) {
      this.stop();
      this.events.use(nearby.id);
    }
  }

  updateMonsters(dt) {
    const now = performance.now();
    for (const monster of this.monsters) {
      const { actors, spawn, info, position } = monster;
      const [actor] = actors;
      const distance = position.distanceTo(this.position);
      if (!actor) {
        // Created when the hero comes near, one at a time, so that no frame has much to do.
        if (!monster.loading && !this.creating && distance < 45 && now >= monster.returnsAt) {
          this.appear(monster, monster.returnsAt > 0 && this.active).catch(() => { monster.returnsAt = now + 5000; });
        }
        continue;
      }
      // Far away monsters are not drawn or animated, to save work.
      for (const one of actors) one.root.visible = distance < 25;
      if (!actor.root.visible) continue;
      for (const one of actors) one.update(dt);

      const fromHome = Math.hypot(this.position.x - spawn.x, this.position.z - spawn.z);
      const chasing = this.active && this.safe === 0 && distance < 5.5 && fromHome < 10;
      if (chasing) {
        monster.goal = this.position;
      } else if (!monster.goal || monster.goal === this.position) {
        for (const one of actors) one.play('idle');
        monster.rest -= dt;
        if (monster.rest < 0) {
          const [angle, reach] = [Math.random() * Math.PI * 2, 1 + Math.random() * 3.5];
          monster.goal = new THREE.Vector3(spawn.x + Math.cos(angle) * reach, 0, spawn.z + Math.sin(angle) * reach);
          monster.walkTime = 5;
        } else monster.goal = null;
      }
      if (!monster.goal) continue;

      const direction = new THREE.Vector3().subVectors(monster.goal, position).setY(0);
      if (chasing && direction.length() < 1 + actor.height * 0.3) {
        this.events.encounter(monster);
        return;
      }
      monster.walkTime -= dt;
      if (!chasing && (direction.length() < 0.2 || monster.walkTime < 0)) {
        monster.goal = null;
        monster.rest = 1 + Math.random() * 4;
        continue;
      }
      direction.normalize();
      position.addScaledVector(direction, (chasing ? 3.9 : 1.2) * dt);
      resolveCollisions(position, this.scenery.colliders, 0.5);
      for (const one of actors) {
        one.face(direction.x, direction.z, dt);
        one.play(chasing ? 'run' : 'walk');
        one.current.setEffectiveTimeScale(info._id === 'wolf' && !chasing ? 1.4 : 1);
      }
      this.placeHorde(monster);
    }
  }

  // Embers over lava, fireflies in the meadow, and pale lights in the ruins.
  updateAtmosphere() {
    this.scenery.lava.color.setScalar(0.92 + Math.sin(performance.now() / 500) * 0.08);
    if (Math.random() > 0.35) return;
    const { focus } = this.engine;
    const at = new THREE.Vector3(focus.x + (Math.random() - 0.5) * 34, 0.5 + Math.random() * 2, focus.z + (Math.random() - 0.5) * 34);
    const area = areaAt(at.x, at.z);
    if (area === 'peak') {
      const [x, z, size] = LAVA[Math.floor(Math.random() * LAVA.length)];
      at.set(x + (Math.random() - 0.5) * size, 0.2, z + (Math.random() - 0.5) * size);
      this.effects.burst(at, { count: 2, colors: ['#ff8a2a', '#ffd06b'], speed: 0.5, up: 2, gravity: -0.6, life: 2, size: 0.16, drag: 0.4 });
    } else {
      this.effects.burst(at, { count: 1, colors: area === 'ruins' ? ['#a9c8ff', '#c9b4ff']
        : area === 'archive' ? ['#8ff5e6', '#a08cff'] : ['#fff3a6', '#d9ff9c'],
        speed: 0.5, up: 0.3, gravity: -0.15, life: 2.6, size: 0.14, drag: 0.2 });
    }
  }

  fadeBuildings(dt) {
    const ray = new THREE.Ray(this.position.clone().setY(0.9), TO_CAMERA);
    for (const { material, box } of this.scenery.buildings) {
      const wanted = ray.intersectsBox(box) ? 0.3 : 1;
      if (material.opacity === wanted) continue;
      material.opacity += Math.sign(wanted - material.opacity) * Math.min(dt * 4, Math.abs(wanted - material.opacity));
      const see = material.opacity < 1;
      if (material.transparent !== see) {
        material.transparent = see;
        material.needsUpdate = true;
      }
    }
  }

  updateLabels() {
    const at = new THREE.Vector3();
    const put = (node, x, y, z, reach) => {
      const near = Math.hypot(x - this.position.x, z - this.position.z) < reach;
      const hidden = !near || !this.active;
      if (node.hidden !== hidden) node.hidden = hidden; // changing the page is slow, so only when needed
      if (hidden) return;
      const screen = this.engine.toScreen(at.set(x, y, z));
      node.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -100%)`;
    };
    for (const monster of this.monsters) {
      if (monster.actors.length) put(monster.label, monster.position.x, monster.actors[0].height + 0.4, monster.position.z, 13);
    }
    PLACES.forEach((place, i) => put(this.placeLabels[i], ...place.sign, 16));
  }

  // The map is turned like the camera, so "up" matches the screen.
  drawMap() {
    const { map } = this;
    const size = 150;
    const scale = 1.35;
    map.setTransform(1, 0, 0, 1, 0, 0);
    map.clearRect(0, 0, size, size);
    map.translate(size / 2, size / 2);
    map.rotate(Math.PI / 4);
    map.scale(scale, scale);
    map.translate(-this.position.x, -this.position.z);
    map.fillStyle = '#5d8f45';
    map.fillRect(BOUNDS.minX, BOUNDS.minZ, BOUNDS.maxX - BOUNDS.minX, BOUNDS.maxZ - BOUNDS.minZ);
    map.fillStyle = '#7f8272';
    map.fillRect(21, BOUNDS.minZ, BOUNDS.maxX - 21, -27 - BOUNDS.minZ);
    map.fillStyle = '#5b4d4e';
    map.fillRect(BOUNDS.minX, BOUNDS.minZ, 21 - BOUNDS.minX, -40 - BOUNDS.minZ);
    map.fillStyle = '#4b4170';
    map.fillRect(33, BOUNDS.minZ, BOUNDS.maxX - 33, -61 - BOUNDS.minZ);
    map.fillStyle = '#d8bd86';
    map.beginPath();
    map.arc(0, 0, 8.5, 0, 7);
    map.fill();
    map.strokeStyle = '#d8bd86';
    map.lineWidth = 3;
    for (const road of ROADS) {
      map.beginPath();
      road.forEach(([x, z]) => map.lineTo(x, z));
      map.stroke();
    }
    const dot = (x, z, color, radius) => {
      map.fillStyle = color;
      map.beginPath();
      map.arc(x, z, radius, 0, 7);
      map.fill();
    };
    for (const place of PLACES) dot(place.x, place.z, '#ffe08a', 2.6);
    for (const monster of this.monsters) if (monster.actors.length) dot(monster.position.x, monster.position.z, '#d63c2b', 2.2);
    dot(this.position.x, this.position.z, '#17301f', 3.4);
    dot(this.position.x, this.position.z, '#fff', 2.4);
  }
}
