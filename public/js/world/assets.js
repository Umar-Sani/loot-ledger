// Loads the 3D models once and hands out copies.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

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
  death: 'Death_A', guard: 'Idle_B', use: 'Use_Item', cheer: 'Interact' };
const BRUTE_CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Run', attack: 'Weapon', hit: 'HitReact', death: 'Death' };

const CREATURES = {
  goblin: { file: 'monsters/goblin.gltf', height: 1.35, clips: BRUTE_CLIPS },
  wolf: { file: 'monsters/wolf.gltf', height: 1.35,
    clips: { idle: 'Idle', walk: 'Walk', run: 'Gallop', attack: 'Attack', hit: 'Idle_HitReact1', death: 'Death' } },
  skeleton: { file: 'monsters/skeleton.glb', height: 1.8, clips: RIG_CLIPS, weapon: 'Skeleton_Blade' },
  orc: { file: 'monsters/orc.gltf', height: 2.4, clips: BRUTE_CLIPS },
  dragon: { file: 'monsters/dragon.gltf', height: 3.4,
    clips: { idle: 'Flying_Idle', walk: 'Fast_Flying', run: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', death: 'Death' } },
};

const WEAPONS = { wooden_sword: 'sword_1handed', rusty_dagger: 'dagger', iron_sword: 'sword_1handed',
  hunting_bow: 'bow_withString', steel_axe: 'axe_1handed', silver_rapier: 'sword_1handed',
  orcish_cleaver: 'axe_2handed', dragon_blade: 'sword_2handed_color' };

async function rigClips() {
  return (await Promise.all(RIG_FILES.map(load))).flatMap((file) => file.animations);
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
    const box = new THREE.Box3().setFromObject(model, true);
    model.scale.multiplyScalar(height / (box.max.y - box.min.y));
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
    for (const material of this.materials) material.dispose();
  }
}

async function attach(model, slotName, file) {
  const slot = model.getObjectByName(slotName);
  if (slot) slot.add((await load(`weapons/${file}.gltf`)).scene.clone());
}

export async function createHero(hero, { weapon, armor } = {}) {
  const [file, clips] = await Promise.all([load(`characters/${hero}.glb`), rigClips()]);
  const model = clone(file.scene);
  // GLTFLoader removes dots from names: "handslot.r" becomes "handslotr".
  if (WEAPONS[weapon?._id]) await attach(model, 'handslotr', WEAPONS[weapon._id]);
  if (armor) await attach(model, 'handslotl', 'shield_round');
  return new Actor(model, clips, RIG_CLIPS, 1.75);
}

export async function createMonster(id) {
  const { file, height, clips: names, weapon } = CREATURES[id];
  const source = await load(file);
  const clips = names === RIG_CLIPS ? await rigClips() : source.animations;
  const model = clone(source.scene);
  if (weapon) await attach(model, 'handslotr', weapon);
  return new Actor(model, clips, names, height);
}

// All scenery uses the same picture, so it can also share one material.
let sceneryMaterial;
export async function loadScenery(name) {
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
  const files = [...RIG_FILES, 'characters/Knight.glb', ...Object.values(CREATURES).map((creature) => creature.file)];
  let done = 0;
  return Promise.all(files.map((file) => load(file).then(() => onProgress((done += 1) / files.length))));
}
