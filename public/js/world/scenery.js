// Draws the world that worldgen.js designed, and answers "can I walk here?".
import * as THREE from 'three';
import { loadScenery } from './assets.js';
import { AREAS, BOARD, SIZE } from './map.js';
import { createTablet } from './shapes.js';
import { hash, noise, seededRandom } from './worldgen.js';

const PIXELS = 1024; // of the ground picture
const SPAN = 2 * SIZE + 60;   // how much of the world the ground covers

function paintGround({ areaAt, distanceToRoad }) {
  const canvas = document.createElement('canvas');
  canvas.width = PIXELS;
  canvas.height = PIXELS;
  const context = canvas.getContext('2d');
  const image = context.createImageData(PIXELS, PIXELS);
  const { data } = image;
  const place = (pixel) => (pixel / PIXELS - 0.5) * SPAN;
  const BLOCK = 16;
  const reach = (BLOCK * SPAN) / PIXELS + 3;
  const around = [-6, 0, 6].flatMap((x) => [-6, 0, 6].map((z) => [x, z]));
  for (let top = 0; top < PIXELS; top += BLOCK) {
    for (let left = 0; left < PIXELS; left += BLOCK) {
      // Finding the area and the nearest road is slow, so most blocks do it only once:
      // the ones far from any road, and the ones with a single area around them.
      const [middleX, middleZ] = [place(left + BLOCK / 2), place(top + BLOCK / 2)];
      const mayHaveRoad = distanceToRoad(middleX, middleZ) < reach;
      const area = areaAt(middleX, middleZ);
      const oneArea = around.every(([x, z]) => areaAt(middleX + x, middleZ + z) === area);
      for (let row = top; row < top + BLOCK; row += 1) {
        for (let column = left; column < left + BLOCK; column += 1) {
          const x = place(column);
          const z = place(row);
          let here = area;
          if (!oneArea) {
            // Wobbling the position makes the borders between areas look natural.
            const wobble = (noise(x / 4, z / 4) - 0.5) * 7;
            here = areaAt(x + wobble, z + wobble);
          }
          const { ground, path } = AREAS[here];
          let color = ground[noise(x / 3, z / 3) > 0.5 ? 1 : 0];
          if (mayHaveRoad) {
            const edge = (noise(x / 1.5, z / 1.5) - 0.5) * 0.9;
            const fromCenter = Math.hypot(x, z);
            const plaza = fromCenter + edge < 8.5;
            if (plaza || distanceToRoad(x, z) + edge < 1.7) color = path;
            if (plaza && fromCenter % 1.6 < 0.12) color = [186, 160, 118]; // rings of paving
          }
          const shade = 0.96 + hash(column, row) * 0.08;
          const at = (row * PIXELS + column) * 4;
          data[at] = color[0] * shade;
          data[at + 1] = color[1] * shade;
          data[at + 2] = color[2] * shade;
          data[at + 3] = 255;
        }
      }
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN), new THREE.MeshLambertMaterial({ map: texture }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;

  // A small copy for the minimap: one pixel for each unit of the world.
  const map = document.createElement('canvas');
  map.width = SPAN;
  map.height = SPAN;
  map.getContext('2d').drawImage(canvas, 0, 0, SPAN, SPAN);
  return { ground, map };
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
const snow = new THREE.MeshLambertMaterial({ color: '#dfeef6' });
const isSnowy = ({ model, area }) => area === 'frost' && model.startsWith('tree');
async function addCopies(group, objects) {
  const [{ model, shadows }] = objects;
  const { parts, material } = await loadScenery(model);
  const squares = Map.groupBy(objects, ({ x, z }) => `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`);
  for (const copies of squares.values()) {
    for (const { geometry, matrix } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, isSnowy(objects[0]) ? snow : material, copies.length);
      copies.forEach(({ x, z, scale, turn, area }, i) => {
        mesh.setMatrixAt(i, matrixAt(x, z, scale, turn).multiply(matrix));
        if (!isSnowy(objects[0])) mesh.setColorAt(i, new THREE.Color(...(AREAS[area].tint ?? [1, 1, 1])));
      });
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false; // it never moves
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
}

// Forest and mountains all around, as a natural edge to the world.
function createBorder({ areaAt }) {
  const random = seededRandom(7);
  const border = [];
  for (let layer = 0; layer < 5; layer += 1) {
    const edge = SIZE + 3 + layer * 5;
    const add = (x, z) => {
      const area = areaAt(x, z);
      const rocky = ['peak', 'ruins', 'archive', 'desert'].includes(area);
      const models = rocky ? ['mountain_A', 'mountain_B', 'mountain_C'] : ['trees_A_large', 'trees_B_medium'];
      // Only the front row is close enough to need shadows.
      border.push({ model: models[Math.floor(random() * models.length)], area, shadows: layer === 0,
        x: x + (random() - 0.5) * 2, z: z + (random() - 0.5) * 2,
        scale: (rocky ? 3 : 2.9) * (0.9 + random() * 0.3), turn: Math.floor(random() * 4) });
    };
    for (let along = -edge; along <= edge; along += 5) {
      add(along, -edge);
      add(along, edge);
      if (Math.abs(along) < edge) { add(-edge, along); add(edge, along); }
    }
  }
  return border;
}

export async function buildWorld(world) {
  const group = new THREE.Group();
  const { ground, map } = paintGround(world);
  group.add(ground);

  // Buildings are separate objects, because they fade when the hero is behind them.
  const isBuilding = ({ model }) => model.startsWith('building_');
  const buildings = Promise.all(world.objects.filter(isBuilding).map(async ({ model, x, z, scale, turn }) => {
    const { parts, material } = await loadScenery(model);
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
    return { material: own, box: new THREE.Box3().setFromObject(building) };
  }));

  for (const { x, z, scale } of world.objects.filter(({ model }) => model === 'tablet')) {
    const tablet = createTablet(3 * scale);
    tablet.position.set(x, 0, z);
    group.add(tablet);
  }

  const others = world.objects.filter((object) => !isBuilding(object) && object.model !== 'tablet')
    .map((object) => ({ ...object, shadows: true }));
  const copies = Map.groupBy([...others, ...createBorder(world)], (object) => `${object.model} ${object.shadows} ${isSnowy(object)}`);
  await Promise.all([...copies.values()].map((objects) => addCopies(group, objects)));

  const lava = new THREE.MeshBasicMaterial({ map: paintLava(), toneMapped: false });
  const liquids = { lava: [lava, '#3a2b2b'], water: [new THREE.MeshLambertMaterial({ color: '#3f93a8' }), '#5d6b4c'],
    ice: [new THREE.MeshLambertMaterial({ color: '#a4dcf4', emissive: '#1d4a60' }), '#f2f8fc'] };
  for (const { kind, x, z, radius } of world.pools) {
    const [liquid, rim] = liquids[kind];
    for (const [material, size, y] of [[new THREE.MeshLambertMaterial({ color: rim }), radius + 0.5, 0.02], [liquid, radius, 0.04]]) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(size, 11), material);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, y, z);
      group.add(pool);
    }
  }
  const board = createBoard();
  group.add(board.object);
  return { group, lava, board, map, buildings: await buildings, colliders: world.solid };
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
  object.position.set(BOARD.x, 0, BOARD.z);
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
    const minimum = other.radius + radius;
    const [dx, dz] = [position.x - other.x, position.z - other.z];
    if (Math.abs(dx) >= minimum || Math.abs(dz) >= minimum) continue; // nearly all of them
    const distance = Math.hypot(dx, dz);
    if (distance >= minimum) continue;
    const push = distance > 0.001 ? (minimum - distance) / distance : 0;
    position.x += distance > 0.001 ? dx * push : minimum;
    position.z += dz * push;
  }
  position.x = THREE.MathUtils.clamp(position.x, -SIZE, SIZE);
  position.z = THREE.MathUtils.clamp(position.z, -SIZE, SIZE);
}
