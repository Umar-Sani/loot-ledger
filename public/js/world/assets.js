// Loads the 3D models once and hands out copies.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { isShape, makeShape } from './shapes.js';

THREE.Cache.enabled = true; // many scenery models share one picture
const loader = new GLTFLoader();
const cache = new Map();

function load(path) {
  if (!cache.has(path)) {
    const loading = loader.loadAsync(`assets/${path}`);
    loading.catch(() => cache.delete(path)); // so a failed download can be tried again
    cache.set(path, loading);
  }
  return cache.get(path);
}

export const HEROES = ['Knight', 'Barbarian', 'Mage', 'Ranger', 'Rogue'];

// The heroes and the skeleton share one skeleton rig, so they share animations.
const RIG_FILES = ['characters/Rig_Medium_General.glb', 'characters/Rig_Medium_MovementBasic.glb'];
const RIG_CLIPS = { idle: 'Idle_A', walk: 'Walking_A', run: 'Running_A', attack: 'Throw', hit: 'Hit_A',
  death: 'Death_A', guard: 'Idle_B', use: 'Use_Item', cheer: 'Interact', jump: 'Jump_Full_Short' };
const BRUTE_CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Run', attack: 'Weapon', hit: 'HitReact', death: 'Death',
  guard: 'Duck', jump: 'Jump', use: 'Wave' };
const WOLF_CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Gallop', attack: 'Attack', hit: 'Idle_HitReact1', death: 'Death' };
const DRAGON_CLIPS = { idle: 'Flying_Idle', walk: 'Fast_Flying', run: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', death: 'Death' };

// tint recolors a model (numbers above 1 make it brighter), and paint gives it one
// plain color. ghostly makes it see-through.
const CREATURES = {
  goblin: { file: 'monsters/goblin.gltf', height: 1.35, clips: BRUTE_CLIPS },
  wolf: { file: 'monsters/wolf.gltf', height: 1.35, clips: WOLF_CLIPS },
  skeleton: { file: 'monsters/skeleton.glb', height: 1.8, clips: RIG_CLIPS, weapon: 'Skeleton_Blade' },
  orc: { file: 'monsters/orc.gltf', height: 2.4, clips: BRUTE_CLIPS },
  // These share the models above, with their own size, colors and extras.
  goblin_king: { file: 'monsters/goblin.gltf', height: 2.4, clips: BRUTE_CLIPS, tint: [1.5, 1.15, 0.55], decorate: wearCrown },
  frost_wolf: { file: 'monsters/wolf.gltf', height: 1.55, clips: WOLF_CLIPS, tint: [1.1, 1.7, 2.4] },
  ghost: { file: 'monsters/skeleton.glb', height: 1.7, clips: RIG_CLIPS, tint: [0.7, 1.1, 1.7], ghostly: true },
  wraith: { file: 'monsters/skeleton.glb', height: 2.7, clips: RIG_CLIPS, weapon: 'axe_2handed', tint: [0.9, 0.5, 1.5], ghostly: true },
  mushnub: { file: 'monsters/goblin.gltf', height: 1.2, clips: BRUTE_CLIPS, tint: [1.7, 1, 1.1], decorate: wearMushroom },
  frog: { file: 'monsters/goblin.gltf', height: 1.5, clips: BRUTE_CLIPS, paint: '#3fae8c' },
  mushroom_king: { file: 'monsters/orc.gltf', height: 2.7, clips: BRUTE_CLIPS, tint: [1.5, 0.8, 1.1], decorate: wearMushroom },
  cactoro: { file: 'monsters/orc.gltf', height: 1.8, clips: BRUTE_CLIPS, paint: '#5fa04e' },
  sand_wasp: { file: 'monsters/dragon.gltf', height: 1.5, clips: DRAGON_CLIPS, tint: [1.8, 1.4, 0.4] },
  golem: { file: 'monsters/orc.gltf', height: 3.2, clips: BRUTE_CLIPS, paint: '#c2a06c' },
  snowling: { file: 'monsters/orc.gltf', height: 1.6, clips: BRUTE_CLIPS, paint: '#e3f1fa' },
  yeti_king: { file: 'monsters/orc.gltf', height: 3.3, clips: BRUTE_CLIPS, paint: '#dcecf8', decorate: wearCrown },
  demon: { file: 'monsters/dragon.gltf', height: 2, clips: DRAGON_CLIPS, tint: [1.7, 0.4, 0.35] },
  acolyte: { file: 'monsters/skeleton.glb', height: 1.8, clips: RIG_CLIPS, weapon: 'staff', tint: '#a996ff' },
  query_lich: { file: 'monsters/skeleton.glb', height: 3.1, clips: RIG_CLIPS, weapon: 'staff', tint: '#a996ff', decorate: orbitTablets },
  dragon: { file: 'monsters/dragon.gltf', height: 3.4, clips: DRAGON_CLIPS },
};

// [model, size, tint]
const WEAPONS = {
  wooden_sword: ['sword_1handed', 0.9, '#c98f55'], rusty_dagger: ['dagger', 1, '#c98a6a'], iron_sword: ['sword_1handed'],
  silver_rapier: ['sword_1handed', 1.15, '#d5e6ff'], steel_axe: ['axe_1handed'], orcish_cleaver: ['axe_2handed'],
  dragon_blade: ['sword_2handed_color', 1, '#ff9a6a'], primary_key: ['sword_2handed_color', 1.1, '#b7a2ff'],
  throwing_knives: ['dagger', 0.8], hunting_bow: ['bow_withString'], elven_longbow: ['bow_withString', 1.25, '#a8f0c0'],
  apprentice_staff: ['staff'], storm_staff: ['staff', 1.15, '#8fc4ff'],
};

async function rigClips() {
  return (await Promise.all(RIG_FILES.map(load))).flatMap((file) => file.animations);
}

// Measuring an animated model is slow, so each kind is measured once.
const heights = new WeakMap();
function naturalHeight(model, clips) {
  const key = model.userData.source ?? clips;
  if (!heights.has(key)) {
    const box = new THREE.Box3().setFromObject(model, true);
    heights.set(key, box.max.y - box.min.y);
  }
  return heights.get(key);
}

// One animated character. Its feet are at the origin of `root`.
export class Actor {
  constructor(model, clips, names, height) {
    this.model = model;
    this.root = new THREE.Group();
    this.root.add(model);
    this.height = height;
    this.materials = [];
    model.traverse((part) => {
      if (!part.isMesh) return;
      part.castShadow = true;
      part.frustumCulled = false; // animated parts can move outside their original bounds
      // A copy, so one character can flash alone. Lambert shading is much faster than
      // the default on older graphics chips, and suits these flat colors.
      const { map, color, vertexColors, side } = part.material;
      part.material = new THREE.MeshLambertMaterial({ map, color, vertexColors, side });
      this.materials.push(part.material);
    });
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const [name, clipName] of Object.entries(names)) {
      const clip = clips.find((candidate) => candidate.name === clipName);
      if (clip) this.actions[name] = this.mixer.clipAction(clip);
    }
    this.play('idle', 0);
    this.mixer.update(Math.random() * 2);
    model.updateMatrixWorld(true);
    model.scale.multiplyScalar(height / naturalHeight(model, clips));
    this.glow = 0;
  }

  play(name, fade = 0.18) {
    const next = this.actions[name] ?? this.actions.idle;
    if (this.current === next) return;
    next.reset().setLoop(THREE.LoopRepeat).setEffectiveTimeScale(1).fadeIn(fade).play();
    this.current?.fadeOut(fade);
    this.current = next;
  }

  // Plays an animation one time in the given number of seconds.
  playOnce(name, seconds, hold = false) {
    const next = this.actions[name];
    if (!next) return;
    next.reset().setLoop(THREE.LoopOnce).setEffectiveTimeScale(next.getClip().duration / seconds).fadeIn(0.08).play();
    next.clampWhenFinished = true;
    if (this.current !== next) this.current?.fadeOut(0.08);
    this.current = next;
    if (!hold) {
      const finished = ({ action }) => {
        if (action !== next) return;
        this.mixer.removeEventListener('finished', finished);
        if (this.current === next) this.play('idle');
      };
      this.mixer.addEventListener('finished', finished);
    }
  }

  flash(color) {
    this.glow = 1;
    for (const material of this.materials) material.emissive?.set(color);
  }

  // Turns towards a direction, a little each frame.
  face(x, z, dt = 1) {
    const difference = Math.atan2(x, z) - this.root.rotation.y;
    this.root.rotation.y += Math.atan2(Math.sin(difference), Math.cos(difference)) * Math.min(1, dt * 12);
  }

  update(dt) {
    this.mixer.update(dt);
    this.decoration?.(dt);
    if (this.glow > 0) {
      this.glow = Math.max(0, this.glow - dt * 4);
      for (const material of this.materials) {
        material.emissiveIntensity = this.glow * 0.9;
        if (this.glow === 0) material.emissive?.set('#000');
      }
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.mixer.stopAllAction();
    this.disposeDecoration?.();
    for (const material of this.materials) material.dispose();
  }
}

// A copy of a weapon model, for a hand or for flying through the air.
export async function createWeapon(id) {
  const [file, size = 1, tint] = WEAPONS[id] ?? [id];
  const weapon = (await load(`weapons/${file}.gltf`)).scene.clone();
  weapon.scale.multiplyScalar(size);
  if (tint) {
    weapon.traverse((part) => {
      if (!part.isMesh) return;
      part.material = part.material.clone();
      part.material.color.set(tint);
    });
  }
  return weapon;
}

async function attach(model, slotName, id) {
  model.getObjectByName(slotName)?.add(await createWeapon(id));
}

// A clone that remembers its original, so that its measured height can be reused.
function copyOf(scene) {
  const model = clone(scene);
  model.userData = { source: scene };
  return model;
}

// Hats float just above the head, because every model has a different skeleton.
const wearing = (object, height) => (actor) => {
  object.position.y = height(actor.height);
  actor.root.add(object);
  let time = 0;
  actor.decoration = (dt) => {
    time += dt;
    object.position.y = height(actor.height) + Math.sin(time * 3) * 0.04;
    object.rotation.y = Math.sin(time) * 0.3;
  };
};
function wearMushroom(actor) {
  const { parts: [{ geometry }], material } = makeShape('cap');
  const cap = new THREE.Mesh(geometry, material);
  cap.castShadow = true;
  cap.scale.setScalar(actor.height * 0.62);
  wearing(cap, (height) => height * 0.93)(actor);
}
function wearCrown(actor) {
  const { parts: [{ geometry }], material } = makeShape('crown');
  const crown = new THREE.Mesh(geometry, material);
  crown.scale.setScalar(actor.height * 0.4);
  wearing(crown, (height) => height * 1.04)(actor);
}

// SQL keywords that circle around the Query Lich.
function orbitTablets(actor) {
  const ring = new THREE.Group();
  const words = ['SELECT', 'JOIN', 'WHERE', 'GROUP BY', '$match', 'COMMIT'];
  const sprites = words.map((word, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    context.font = 'bold 40px Consolas, monospace';
    context.textAlign = 'center';
    context.fillStyle = i % 2 ? '#8ff5e6' : '#c3b4ff';
    context.fillText(word, 128, 45);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), toneMapped: false, depthWrite: false }));
    sprite.scale.set(1.5, 0.375, 1);
    ring.add(sprite);
    return sprite;
  });
  actor.root.add(ring);
  let time = 0;
  actor.decoration = (dt) => {
    time += dt;
    sprites.forEach((sprite, i) => {
      const angle = time * 0.7 + (i / sprites.length) * Math.PI * 2;
      sprite.position.set(Math.cos(angle) * 1.7, 1.7 + Math.sin(time * 1.4 + i * 2) * 0.5, Math.sin(angle) * 1.7);
    });
  };
  actor.disposeDecoration = () => {
    for (const { material } of sprites) {
      material.map.dispose();
      material.dispose();
    }
  };
}

export async function createHero(hero, { weapon, armor } = {}) {
  const [file, clips] = await Promise.all([load(`characters/${hero}.glb`), rigClips()]);
  const model = copyOf(file.scene);
  // GLTFLoader removes dots from names: "handslot.r" becomes "handslotr".
  if (WEAPONS[weapon?._id]) await attach(model, 'handslotr', weapon._id);
  // Bows and staffs need both hands, so there is no room for the shield.
  if (armor && (weapon?.range ?? 'melee') === 'melee') await attach(model, 'handslotl', 'shield_round');
  return new Actor(model, clips, RIG_CLIPS, 1.75);
}

export async function createMonster(id) {
  const { file, height, clips: names, weapon, tint, paint, ghostly, decorate } = CREATURES[id];
  const source = await load(file);
  const clips = names === RIG_CLIPS ? await rigClips() : source.animations;
  const model = copyOf(source.scene);
  if (weapon) await attach(model, 'handslotr', weapon);
  const actor = new Actor(model, clips, names, height);
  if (tint) for (const material of actor.materials) material.color.multiply(Array.isArray(tint) ? new THREE.Color(...tint) : new THREE.Color(tint));
  if (paint) {
    for (const material of actor.materials) {
      Object.assign(material, { map: null, vertexColors: false });
      material.color.set(paint);
    }
  }
  if (ghostly) for (const material of actor.materials) Object.assign(material, { transparent: true, opacity: 0.6 });
  decorate?.(actor);
  return actor;
}

// Prepares everything a battle needs while the title screen is showing. The first
// time something is drawn is slow, so it is drawn once here, out of sight.
export async function warmUp(engine, sceneryNames) {
  const actors = await Promise.all(Object.keys(CREATURES).map(createMonster));
  const stage = new THREE.Group();
  stage.position.set(800, 0, 0);
  for (const actor of actors) stage.add(actor.root);
  for (const name of sceneryNames) {
    const { parts, material } = await loadScenery(name);
    for (const { geometry } of parts) stage.add(Object.assign(new THREE.Mesh(geometry, material), { frustumCulled: false }));
  }
  await Promise.all(Object.keys(WEAPONS).map(async (id) => {
    const weapon = await createWeapon(id);
    weapon.traverse((part) => { part.frustumCulled = false; });
    stage.add(weapon);
  }));
  engine.scene.add(stage);
  await engine.renderer.compileAsync(engine.scene, engine.camera);
  await engine.tween(0.05);
  stage.visible = false; // kept, because deleting it would also delete the prepared shaders
}

// All scenery uses the same picture, so it can also share one material.
let sceneryMaterial;
export async function loadScenery(name) {
  if (isShape(name)) return makeShape(name);
  const { scene } = await load(`world/${name}.gltf`);
  scene.updateMatrixWorld(true);
  const parts = [];
  scene.traverse((part) => {
    if (!part.isMesh) return;
    sceneryMaterial ??= new THREE.MeshLambertMaterial({ map: part.material.map });
    parts.push({ geometry: part.geometry, matrix: part.matrixWorld.clone() });
  });
  return { parts, material: sceneryMaterial };
}

export function preload(onProgress) {
  const files = [...RIG_FILES, 'characters/Knight.glb', ...new Set(Object.values(CREATURES).map((creature) => creature.file))];
  let done = 0;
  return Promise.all(files.map((file) => load(file).then(() => onProgress((done += 1) / files.length))));
}
