// Generates the world from a seed: the same seed always gives the same world.
// The server uses it to fill the spawn_points collection, and the browser to draw
// the scenery, so both always agree. Only calculations, no drawing.
import { AREAS, BOARD, GATES, PLACES, SEED, SIZE, TOWN } from './map.js';

const WILD = ['ruins', 'marsh', 'desert', 'frost', 'peak']; // the five areas around the meadow
const TOWN_EDGE = 21;

// Random numbers that are the same every time.
export function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Noise: random values that change smoothly from place to place.
const smooth = (t) => t * t * (3 - 2 * t);
// A random value for a pair of whole numbers. Only whole-number arithmetic, so it
// is fast, and gives the same answer in every browser and on the server.
export function hash(x, z) {
  let value = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, z) {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [smooth(x - ix), smooth(z - iz)];
  const top = hash(ix, iz) * (1 - fx) + hash(ix + 1, iz) * fx;
  const bottom = hash(ix, iz + 1) * (1 - fx) + hash(ix + 1, iz + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

const round = (value) => Math.round(value * 10) / 10;
const at = (angle, distance) => [Math.cos(angle) * distance, Math.sin(angle) * distance];
// The shortest way from one direction to another, from -PI to PI.
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function generateWorld(seed = SEED) {
  const random = seededRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];

  // 1. Areas. The town is in the middle, the meadow around it, and the five wild
  //    areas around that in a random order. The archive hides in a random corner.
  const shuffled = WILD.map((area) => [random(), area]).sort(([a], [b]) => a - b).map(([, area]) => area);
  const start = random() * Math.PI * 2;
  const sectors = shuffled.map((area, i) => ({ area, angle: start + (i + (random() - 0.5) * 0.2) * (Math.PI * 2 / WILD.length) }));
  const archive = { x: pick([-1, 1]) * 84, z: pick([-1, 1]) * 84 };
  const shift = random() * 1000; // so that every seed has different borders

  function areaAt(x, z) {
    const distance = Math.hypot(x, z);
    if (distance < TOWN_EDGE) return 'town';
    const wobble = noise(x / 14 + shift, z / 14) - 0.5;
    if (Math.hypot(x - archive.x, z - archive.z) + wobble * 6 < 24) return 'archive';
    if (distance + wobble * 18 < 48) return 'meadow';
    const angle = Math.atan2(z, x) + (noise(x / 18, z / 18 + shift) - 0.5) * 0.4;
    const gap = (sector) => Math.abs(turnTo(angle, sector.angle));
    return sectors.reduce((best, sector) => (gap(sector) < gap(best) ? sector : best)).area;
  }

  // 2. Roads: from the nearest town gate to the boss of each wild area.
  const roads = [...GATES];
  const bosses = {};
  const corner = Math.atan2(archive.z, archive.x);
  for (const { area, angle } of sectors) {
    // Bosses stand a little to the side, away from the archive.
    const goal = angle + (turnTo(angle, corner) > 0 ? -0.18 : 0.18);
    const direction = (gate) => Math.atan2(gate.at(-1)[1], gate.at(-1)[0]);
    const gate = GATES.reduce((best, next) =>
      (Math.abs(turnTo(direction(next), goal)) < Math.abs(turnTo(direction(best), goal)) ? next : best));
    const [from, turn] = [direction(gate), turnTo(direction(gate), goal)];
    const road = [gate.at(-1)];
    for (let step = 1; step <= 7; step += 1) {
      const t = step / 7;
      road.push(at(from + turn * smooth(Math.min(1, t * 1.4)) + (step < 7 ? (random() - 0.5) * 0.12 : 0), 25 + t * 65));
    }
    roads.push(road);
    bosses[area] = road.at(-1);
  }
  // The archive's road starts from the nearest other road.
  const joint = roads.slice(GATES.length).flatMap((road) => road.slice(3, 6)).reduce((best, point) =>
    (Math.hypot(point[0] - archive.x, point[1] - archive.z) < Math.hypot(best[0] - archive.x, best[1] - archive.z) ? point : best));
  roads.push([joint, [archive.x * 0.78 + random() * 4, archive.z * 0.78 - random() * 4], [archive.x, archive.z]]);
  bosses.archive = [archive.x, archive.z];

  function distanceToRoad(x, z) {
    let nearest = Infinity;
    for (const road of roads) {
      for (let i = 1; i < road.length; i += 1) {
        const [[ax, az], [bx, bz]] = [road[i - 1], road[i]];
        const [dx, dz] = [bx - ax, bz - az];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, z - az - t * dz));
      }
    }
    return nearest;
  }

  // Finds a random spot in an area that passes a test. Gives up after many tries.
  function findSpot(area, test, tries = 400) {
    const box = area === 'archive' ? { x: archive.x, z: archive.z, size: 21 } : { x: 0, z: 0, size: area === 'town' ? TOWN_EDGE : SIZE };
    for (let i = 0; i < tries; i += 1) {
      const x = round(box.x + (random() - 0.5) * 2 * box.size);
      const z = round(box.z + (random() - 0.5) * 2 * box.size);
      if (areaAt(x, z) === area && test(x, z)) return { x, z };
    }
    return null;
  }

  const lair = findSpot('meadow', (x, z) => Math.hypot(x, z) > 36 && distanceToRoad(x, z) > 8);
  bosses.meadow = [lair.x, lair.z];

  // 3. Monsters: a boss, some single enemies and some hordes in every area.
  const spawns = [];
  for (const [area, { monsters, boss, respawn }] of Object.entries(AREAS)) {
    if (!monsters) continue;
    const counts = {};
    const add = (monsterId, { x, z }, respawnSeconds, helpers) => {
      const name = helpers ? 'horde' : monsterId;
      counts[name] = (counts[name] ?? 0) + 1;
      spawns.push({ _id: `${area}_${name}_${counts[name]}`, area, monsterId, ...(helpers && { helpers }),
        x: round(x), z: round(z), respawnSeconds });
    };
    const [x, z] = bosses[area];
    add(boss, { x, z }, respawn[1]);
    const [singles, hordes] = { meadow: [9, 2], archive: [2, 0] }[area] ?? [6, 3];
    for (let i = 0; i < singles + hordes; i += 1) {
      const spot = findSpot(area, (px, pz) => Math.hypot(px, pz) > 31 && Math.max(Math.abs(px), Math.abs(pz)) < SIZE - 7
        && spawns.every((other) => Math.hypot(other.x - px, other.z - pz) > (other.monsterId === AREAS[other.area].boss ? 16 : 11)));
      if (!spot) continue;
      const monsterId = monsters[i % monsters.length];
      if (i < singles) add(monsterId, spot, respawn[0]);
      // `helpers` are the others in a horde. Only hordes have this field.
      else add(monsterId, spot, respawn[0] * 2, Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(monsters)));
    }
  }

  // 4. Scenery. Everything solid is a circle, and between any two circles there is
  //    enough room to walk, so no part of the world can be closed off.
  const objects = TOWN.map(([model, x, z, scale, turn, radius]) => ({ model, area: 'town', x, z, scale, turn, radius }));
  const pools = [];
  const solid = [...objects, BOARD];
  const isFree = (radius) => (x, z) => distanceToRoad(x, z) > radius + 2.4
    && Math.max(Math.abs(x), Math.abs(z)) < SIZE - radius
    && spawns.every((spawn) => Math.hypot(spawn.x - x, spawn.z - z) > radius + 4.5)
    && PLACES.every((spot) => Math.hypot(spot.x - x, spot.z - z) > radius + 3)
    && solid.every((other) => Math.hypot(other.x - x, other.z - z) > radius + other.radius + 1)
    && Math.hypot(x, z) > 11;
  const scatter = (area, [model, scale, radius], variation) => {
    const spot = findSpot(area, isFree(radius), 60);
    if (!spot) return;
    const object = { model, area, ...spot, scale: scale * (1 - variation / 2 + random() * variation), turn: random() * 4, radius };
    objects.push(object);
    solid.push(object);
  };
  for (const [area, { landmarks = [], pools: [kind, poolCount] = [], nature, amount }] of Object.entries(AREAS)) {
    for (let i = 0; i < (poolCount ?? 0); i += 1) {
      const radius = 1.6 + random() * 2.2;
      const spot = findSpot(area, isFree(radius + 0.5));
      if (spot) pools.push({ kind, area, ...spot, radius });
      if (spot) solid.push(pools.at(-1));
    }
    for (const [model, scale, radius, howMany] of landmarks) {
      for (let i = 0; i < howMany; i += 1) scatter(area, [model, scale, radius], 0.1);
    }
    for (let i = 0; i < amount; i += 1) scatter(area, pick(nature), 0.35);
  }

  return { areaAt, roads, distanceToRoad, spawns, objects, pools, solid };
}
