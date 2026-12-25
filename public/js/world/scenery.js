// Turns the design in map.js into 3D objects, and answers "can I walk here?".
import * as THREE from 'three';
import { loadScenery } from './assets.js';
import { ARCHIVE, AREAS, BOUNDS, BUILDINGS, LAVA, NATURE, PLACES, PROPS, areaAt, distanceToRoad } from './map.js';

// Random numbers that are the same every time, so everyone sees the same world.
function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const smooth = (t) => t * t * (3 - 2 * t);
const hash = (x, z) => {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
// Soft random patches, used to break up flat colors.
function noise(x, z) {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [smooth(x - ix), smooth(z - iz)];
  const top = hash(ix, iz) * (1 - fx) + hash(ix + 1, iz) * fx;
  const bottom = hash(ix, iz + 1) * (1 - fx) + hash(ix + 1, iz + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

const GROUND = {
  town: [[126, 168, 82], [116, 157, 76]], meadow: [[108, 162, 72], [94, 148, 64]],
  ruins: [[126, 128, 104], [108, 112, 94]], archive: [[62, 54, 88], [52, 46, 78]], peak: [[92, 80, 78], [76, 66, 67]],
};
const ROAD = { town: [204, 178, 134], meadow: [190, 160, 112], ruins: [160, 148, 122], archive: [104, 92, 138], peak: [124, 106, 96] };

function paintGround() {
  const size = 1024;
  const span = 200;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const image = context.createImageData(size, size);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = (column / size - 0.5) * span + 20;
      const z = (row / size - 0.5) * span - 26;
      // Wobbling the position makes the borders between areas look natural.
      const wobble = (noise(x / 4, z / 4) - 0.5) * 7;
      const area = areaAt(x + wobble, z + wobble);
      const edge = (noise(x / 1.5, z / 1.5) - 0.5) * 0.9;
      const plaza = Math.hypot(x, z) + edge < 8.5;
      const onRoad = plaza || distanceToRoad(x, z) + edge < 1.7;
      let color = onRoad ? ROAD[area] : GROUND[area][noise(x / 3, z / 3) > 0.5 ? 1 : 0];
      if (plaza && (Math.abs(Math.hypot(x, z) % 1.6) < 0.12)) color = [186, 160, 118]; // rings of paving
      const shade = 0.96 + hash(column, row) * 0.08;
      const at = (row * size + column) * 4;
      image.data[at] = color[0] * shade;
      image.data[at + 1] = color[1] * shade;
      image.data[at + 2] = color[2] * shade;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(span, span),
    new THREE.MeshLambertMaterial({ map: texture }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(20, 0, -26);
  ground.receiveShadow = true;
  return ground;
}

// Glowing cracks between darker crust.
function paintLava() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const crack = Math.abs(noise(x / 14, y / 14) - 0.5) * 2;
      const heat = Math.max(0, 1 - crack * 2.2);
      context.fillStyle = `rgb(${165 + heat * 90}, ${38 + heat * 135}, ${18 + heat * 40})`;
      context.fillRect(x, y, 2, 2);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const matrixAt = (x, z, scale, turn) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn * Math.PI / 2),
  new THREE.Vector3(scale, scale, scale));

// Draws many copies of a model in one go, which is far faster than one by one.
// Copies are grouped into squares of the world, so squares off screen are skipped.
const SQUARE = 24;
async function addCopies(group, name, allMatrices, shadows = true) {
  const model = await loadScenery(name);
  const squares = Map.groupBy(allMatrices, ({ elements }) =>
    `${Math.floor(elements[12] / SQUARE)},${Math.floor(elements[14] / SQUARE)}`);
  for (const matrices of squares.values()) addSquare(group, model, matrices, shadows);
}

function addSquare(group, { parts, material }, matrices, shadows) {
  for (const { geometry, matrix } of parts) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((place, i) => mesh.setMatrixAt(i, place.clone().multiply(matrix)));
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.matrixAutoUpdate = false; // it never moves
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

export async function buildWorld(spawns) {
  const group = new THREE.Group();
  const colliders = [];
  const copies = new Map();
  const place = (name, x, z, scale, turn, radius) => {
    if (!copies.has(name)) copies.set(name, []);
    copies.get(name).push(matrixAt(x, z, scale, turn));
    if (radius) colliders.push({ x, z, radius });
  };
  group.add(paintGround());
  for (const prop of PROPS) place(...prop);

  // Buildings are separate objects, because they fade when the hero is behind them.
  const buildings = await Promise.all(BUILDINGS.map(async ([name, x, z, scale, turn, radius]) => {
    const { parts, material } = await loadScenery(name);
    const building = new THREE.Group();
    const own = material.clone();
    for (const { geometry, matrix } of parts) {
      const mesh = new THREE.Mesh(geometry, own);
      mesh.applyMatrix4(matrix);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      building.add(mesh);
    }
    building.applyMatrix4(matrixAt(x, z, scale, turn));
    group.add(building);
    colliders.push({ x, z, radius });
    return { building, material: own, box: new THREE.Box3().setFromObject(building) };
  }));

  const random = seededRandom(7);
  const isFree = (x, z, radius) => distanceToRoad(x, z) > radius + 2.4
    && spawns.every((spawn) => Math.hypot(spawn.x - x, spawn.z - z) > radius + 4.5)
    && PLACES.every((spot) => Math.hypot(spot.x - x, spot.z - z) > radius + 3)
    && LAVA.every(([lx, lz, size]) => Math.hypot(lx - x, lz - z) > radius + size)
    && colliders.every((other) => Math.hypot(other.x - x, other.z - z) > radius + other.radius + 0.9);
  for (const [area, { count, models }] of Object.entries(NATURE)) {
    let placed = 0;
    for (let attempt = 0; placed < count && attempt < count * 40; attempt += 1) {
      const x = BOUNDS.minX + random() * (BOUNDS.maxX - BOUNDS.minX);
      const z = BOUNDS.minZ + random() * (BOUNDS.maxZ - BOUNDS.minZ);
      const [name, scale, radius] = models[Math.floor(random() * models.length)];
      if (areaAt(x, z) !== area || !isFree(x, z, radius)) continue;
      if (area === 'town' && Math.hypot(x, z) < 11) continue;
      place(name, x, z, scale * (0.85 + random() * 0.35), random() * 4, radius);
      placed += 1;
    }
  }

  // Forest and mountains all around, as a natural edge to the world.
  const border = new Map();
  for (let layer = 0; layer < 5; layer += 1) {
    const out = 3 + layer * 5;
    const [left, right, top, bottom] = [BOUNDS.minX - out, BOUNDS.maxX + out, BOUNDS.minZ - out, BOUNDS.maxZ + out];
    const edge = (x, z) => {
      const [px, pz] = [x + (random() - 0.5) * 2, z + (random() - 0.5) * 2];
      const rocky = ['peak', 'ruins', 'archive'].includes(areaAt(x, z));
      const name = rocky ? ['mountain_A', 'mountain_B', 'mountain_C'][Math.floor(random() * 3)]
        : ['trees_A_large', 'trees_B_medium', 'trees_A_large'][Math.floor(random() * 3)];
      // The outer rows only fill the background, so they get no shadows.
      const list = layer ? border : copies;
      if (!list.has(name)) list.set(name, []);
      list.get(name).push(matrixAt(px, pz, (rocky ? 3 : 2.9) * (0.9 + random() * 0.3), Math.floor(random() * 4)));
    };
    for (let x = left; x <= right; x += 5) { edge(x, top); edge(x, bottom); }
    for (let z = top + 5; z < bottom; z += 5) { edge(left, z); edge(right, z); }
  }
  addArchive(group, colliders);
  await Promise.all([
    ...[...copies].map(([name, matrices]) => addCopies(group, name, matrices)),
    ...[...border].map(([name, matrices]) => addCopies(group, name, matrices, false))]);

  const lava = new THREE.MeshBasicMaterial({ map: paintLava(), toneMapped: false });
  const rim = new THREE.MeshLambertMaterial({ color: '#3a2b2b' });
  for (const [x, z, size] of LAVA) {
    for (const [material, radius, y] of [[rim, size + 0.5, 0.02], [lava, size, 0.04]]) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(radius, 9), material);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, y, z);
      group.add(pool);
    }
    colliders.push({ x, z, radius: size });
  }
  const board = createBoard();
  group.add(board.object);
  colliders.push({ x: board.object.position.x, z: board.object.position.z, radius: 0.9 });
  return { group, colliders, buildings, lava, board };
}

// Dark stone tablets with glowing rows, like tables in a database.
let tabletMaterials;
export function createTablet(height = 3) {
  if (!tabletMaterials) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#241d3d';
    context.fillRect(0, 0, 64, 128);
    for (let row = 0; row < 11; row += 1) {
      context.fillStyle = row ? '#7f6cff' : '#8ff5e6';
      context.fillRect(7, 8 + row * 11, 9, 4);
      context.fillRect(20, 8 + row * 11, 12 + ((row * 37) % 26), 4);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const stone = new THREE.MeshLambertMaterial({ color: '#2b2347' });
    const face = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    tabletMaterials = [face, stone, stone, stone, face, stone]; // the two sides facing the camera
  }
  const tablet = new THREE.Mesh(new THREE.BoxGeometry(1.5, height, 0.9), tabletMaterials);
  tablet.position.y = height / 2 - 0.1;
  tablet.castShadow = true;
  const group = new THREE.Group();
  group.add(tablet);
  return group;
}

function addArchive(group, colliders) {
  for (const [x, z, height] of ARCHIVE) {
    const tablet = createTablet(height);
    tablet.position.set(x, 0, z);
    group.add(tablet);
    colliders.push({ x, z, radius: 1 });
  }
}

// The leaderboard in town. It shows the real top players.
function createBoard() {
  const object = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: '#7a5230' });
  const add = (width, height, depth, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), wood);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    object.add(mesh);
  };
  add(0.18, 2.9, 0.18, -1.35, 1.45, 0);
  add(0.18, 2.9, 0.18, 1.35, 1.45, 0);
  add(2.9, 1.9, 0.12, 0, 1.75, 0);
  add(3.3, 0.16, 0.5, 0, 2.95, 0);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.56), new THREE.MeshBasicMaterial({ map: texture }));
  paper.position.set(0, 1.75, 0.08);
  object.add(paper);
  object.position.set(-6.2, 0, -5.2);
  object.rotation.y = Math.PI / 4; // towards the camera

  function write(players) {
    const context = canvas.getContext('2d');
    context.fillStyle = '#eef4e6';
    context.fillRect(0, 0, 512, 320);
    context.fillStyle = '#1d4430';
    context.fillRect(0, 0, 512, 62);
    context.fillStyle = '#fff';
    context.font = 'bold 36px Georgia, serif';
    context.fillText('Leaderboard', 22, 44);
    context.fillStyle = '#17301f';
    context.font = 'bold 32px "Segoe UI", sans-serif';
    players.slice(0, 5).forEach((player, i) => {
      context.fillText(`${player.rank}. ${player.name}`, 22, 104 + i * 48, 330);
      context.fillText(`Lv ${player.level}`, 400, 104 + i * 48);
    });
    texture.needsUpdate = true;
  }
  write([]);
  return { object, write };
}

// Pushes a position out of anything solid, so the hero slides along walls.
export function resolveCollisions(position, colliders, radius = 0.4) {
  for (const other of colliders) {
    const [dx, dz] = [position.x - other.x, position.z - other.z];
    const [distance, minimum] = [Math.hypot(dx, dz), other.radius + radius];
    if (distance >= minimum) continue;
    const push = distance > 0.001 ? (minimum - distance) / distance : 0;
    position.x += distance > 0.001 ? dx * push : minimum;
    position.z += dz * push;
  }
  position.x = THREE.MathUtils.clamp(position.x, BOUNDS.minX, BOUNDS.maxX);
  position.z = THREE.MathUtils.clamp(position.z, BOUNDS.minZ, BOUNDS.maxZ);
}

export { AREAS };
