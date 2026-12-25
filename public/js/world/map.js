// The design of the world: areas, roads, buildings and scattered nature.
// x grows to the east (down-right on screen) and z to the south (down-left).

export const BOUNDS = { minX: -30, maxX: 70, minZ: -80, maxZ: 28 };
export const START = { x: 1, z: 6 };

export const AREAS = {
  town: { name: 'Ledger Town', hint: 'A safe place to trade' },
  meadow: { name: 'Goblin Meadow', hint: 'Levels 1 to 2' },
  ruins: { name: 'Bone Ruins', hint: 'Level 3' },
  peak: { name: 'Dragon Peak', hint: 'Levels 5 to 8' },
  archive: { name: 'The Forgotten Archive', hint: 'Level 12. It knows everything about you' },
};

export function areaAt(x, z) {
  if (Math.hypot(x, z) < 21) return 'town';
  if (z < -40 && x < 21) return 'peak';
  if (x >= 33 && z < -61) return 'archive';
  if (x >= 21 && z < -27) return 'ruins';
  return 'meadow';
}

export const ROADS = [
  [[0, 0], [12, 1], [24, 0], [38, 1], [54, 2]],
  [[38, 1], [36, -12], [38, -26], [43, -41]],
  [[43, -41], [40.5, -52], [43, -63], [50, -69]],
  [[0, 0], [1, -12], [-1, -26], [-4, -42], [-9, -52], [-14, -66]],
];

// Places the player can use. `reach` is how close they must stand.
export const PLACES = [
  { id: 'market', label: 'Open the marketplace', name: 'Marketplace', x: 7.5, z: -6.2, reach: 3, sign: [7.5, 4.2, -9] },
  { id: 'board', label: 'Read the leaderboard', name: 'Leaderboard', x: -4.6, z: -3.6, reach: 2.6, sign: [-6.2, 3.4, -5.2] },
  { id: 'forge', label: 'Enhance your gear', name: 'Blacksmith', x: -7.2, z: 11.8, reach: 2.4, sign: [-10, 4.4, 12] },
];

// [model, x, z, scale, rotation in quarter turns, collision radius]
export const BUILDINGS = [
  ['building_market_yellow', 7.5, -9, 3.4, 0, 2.7],
  ['building_castle_blue', -18, -10, 3, 1, 4],
  ['building_church_blue', -8, -14, 3.4, 0, 2.2],
  ['building_tavern_blue', -13, 3, 3.4, 1, 2.4],
  ['building_blacksmith_blue', -10, 12, 3.4, 1, 2.3],
  ['building_home_A_red', 15.5, -11, 3.6, 0, 1.9],
  ['building_home_B_yellow', 8, -17, 3.4, 0, 2],
  ['building_home_A_blue', 1.5, 16, 3.4, 2, 1.9],
  ['building_home_B_blue', 12, 13, 3.2, 3, 2],
  ['building_well_blue', 0, 0.5, 2.6, 0, 1.1],
  ['building_tower_A_blue', 19, 6, 2.6, 0, 1.4],
  ['building_tower_A_blue', 19, -6, 2.6, 0, 1.4],
  ['building_destroyed', 34, -44, 3.4, 0, 2.3],
  ['building_destroyed', 52, -44, 3.4, 1, 2.3],
  ['building_destroyed', 46, -56, 3.4, 2, 2.3],
];

export const PROPS = [
  ['barrel', 3.9, -7.6, 3.4, 0, 0.4], ['crate_A_big', 4.1, -8.7, 3.4, 0.2, 0.45], ['sack', 11.2, -7.4, 3.4, 0, 0.4],
  ['crate_open', 11.3, -8.5, 3.4, 0, 0.45], ['barrel', -10.2, 5.6, 3.4, 0, 0.4], ['weaponrack', -7, 10, 3.6, 1, 0.5],
  ['wheelbarrow', -6.6, 13.6, 3.4, 0.4, 0.6], ['resource_lumber', 5.4, 17, 3.2, 0, 0.8], ['target', 15.4, 8.4, 3.6, 3, 0.5],
  ['flag_blue', 18.2, 3.4, 9, 0, 0.2], ['flag_blue', 18.2, -3.4, 9, 0, 0.2],
  ['flag_red', 22, -29, 9, 0, 0.2], ['flag_red', -3.4, -39, 9, 0, 0.2], ['flag_red', 1.6, -39, 9, 0, 0.2],
  ['tent', 8, -53, 4.4, 0, 1.2], ['tent', -26, -50, 4.4, 0.5, 1.2], ['weaponrack', 5, -52, 3.6, 0, 0.5],
  ['barrel', -24, -51, 3.4, 0, 0.4],
  ['wall_straight', 27, -45, 2.4, 1, 1.6], ['wall_straight', 45, -51, 2.4, 0, 1.6], ['wall_straight', 60, -42, 2.4, 1, 1.6],
  ['wall_straight', 39, -53, 2.4, 0.3, 1.6], ['wall_straight', 33.5, -31, 2.4, 0, 1.6], ['wall_straight', 45.5, -31, 2.4, 0, 1.6],
];

// Nature scattered at random, but always in the same places.
export const NATURE = {
  meadow: { count: 95, models: [['tree_single_A', 3.2, 0.5], ['tree_single_B', 3.2, 0.5], ['trees_B_medium', 2.4, 1.6],
    ['rock_single_D', 3, 0.5], ['rock_single_C', 3.4, 0.6]] },
  ruins: { count: 34, models: [['tree_single_A_cut', 3.2, 0.4], ['rock_single_E', 4, 0.7], ['rock_single_C', 4.4, 0.7],
    ['rock_single_A', 5, 0.5]] },
  peak: { count: 44, models: [['rock_single_E', 6, 1], ['rock_single_C', 6, 0.9], ['mountain_A', 1.7, 1.5],
    ['mountain_B', 1.5, 1.4], ['rock_single_D', 5, 0.8]] },
  archive: { count: 8, models: [['rock_single_E', 4, 0.7], ['rock_single_C', 4.4, 0.7]] },
  town: { count: 14, models: [['tree_single_A', 2.8, 0.5], ['tree_single_B', 2.8, 0.5]] },
};

// Stone tablets in the archive: [x, z, height]
export const ARCHIVE = [[38, -66, 2.6], [47, -64.5, 2.2], [55, -64, 2.8], [62, -67, 3.4], [44, -72, 3.2], [46, -78, 3.8],
  [54, -78, 4.2], [62, -75, 3.6], [36, -73, 2.4], [66, -71, 2.6]];

export const LAVA = [[-20, -70, 3.2], [-7, -75, 2.6], [-24, -61, 1.8], [2, -68, 2.2], [-3, -60, 1.4]];

export function distanceToRoad(x, z) {
  let nearest = Infinity;
  for (const road of ROADS) {
    for (let i = 1; i < road.length; i += 1) {
      const [[ax, az], [bx, bz]] = [road[i - 1], road[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
  }
  return nearest;
}
