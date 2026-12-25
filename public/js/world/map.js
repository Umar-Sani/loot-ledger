// The design of the world: what each area is like, and the town in the middle.
// Where everything else goes is decided by worldgen.js.
// x grows to the east (down-right on screen) and z to the south (down-left).

// Change this number and run "npm run setup" to get a different world.
export const SEED = 2026;
export const SIZE = 105; // the world runs from -105 to 105 in both directions
export const START = { x: 1, z: 6 };

// ground, path   colors (two shades of ground)
// tint           recolors the scenery; above 1 is brighter
// nature         [model, scale, collision radius], scattered `amount` times
// landmarks      [model, scale, collision radius, how many]
// pools          [kind, how many]
// monsters       two ordinary enemies; the boss lives at the end of the road
// respawn        seconds for the ordinary enemies, and for the boss
export const AREAS = {
  town: { name: 'Ledger Town', hint: 'A safe place to trade', ground: [[126, 168, 82], [116, 157, 76]], path: [204, 178, 134],
    amount: 14, nature: [['tree_single_A', 2.8, 0.5], ['tree_single_B', 2.8, 0.5]], motes: ['#fff3a6', '#d9ff9c'] },
  meadow: { name: 'Goblin Meadow', hint: 'Levels 1 to 4', ground: [[108, 162, 72], [94, 148, 64]], path: [190, 160, 112],
    amount: 125, nature: [['tree_single_A', 3.2, 0.5], ['tree_single_B', 3.2, 0.5], ['trees_B_medium', 2.4, 1.6], ['rock_single_D', 3, 0.5], ['rock_single_C', 3.4, 0.6]],
    landmarks: [['building_windmill_blue', 3.4, 2, 2]], motes: ['#fff3a6', '#d9ff9c'],
    monsters: ['goblin', 'wolf'], boss: 'goblin_king', respawn: [50, 240] },
  ruins: { name: 'Bone Ruins', hint: 'Levels 3 to 6', ground: [[126, 128, 104], [108, 112, 94]], path: [160, 148, 122],
    amount: 85, nature: [['tree_single_A_cut', 3.2, 0.4], ['rock_single_E', 4, 0.7], ['rock_single_C', 4.4, 0.7], ['rock_single_A', 5, 0.5]],
    landmarks: [['building_destroyed', 3.4, 2.3, 5], ['wall_straight', 2.4, 1.6, 9], ['flag_red', 9, 0.2, 3]], motes: ['#a9c8ff', '#c9b4ff'],
    monsters: ['skeleton', 'ghost'], boss: 'wraith', respawn: [75, 300] },
  marsh: { name: 'Mushroom Marsh', hint: 'Levels 3 to 6', ground: [[74, 104, 78], [60, 90, 72]], path: [128, 118, 88], tint: [0.62, 0.85, 0.8],
    amount: 150, nature: [['mushroom', 1.3, 0.4], ['mushroom', 2.1, 0.6], ['trees_B_medium', 2.6, 1.6], ['tree_single_B', 3.4, 0.5], ['tree_single_A_cut', 3.4, 0.4]],
    pools: ['water', 9], motes: ['#9dffb0', '#c7b0ff'],
    monsters: ['mushnub', 'frog'], boss: 'mushroom_king', respawn: [75, 300] },
  desert: { name: 'Sunscorch Desert', hint: 'Levels 5 to 8', ground: [[222, 190, 124], [211, 177, 111]], path: [186, 150, 98], tint: [1.5, 1.15, 0.8],
    amount: 105, nature: [['cactus', 1.5, 0.4], ['cactus', 2.1, 0.5], ['rock_single_C', 4, 0.7], ['rock_single_E', 5, 0.8]],
    landmarks: [['tent', 4.4, 1.2, 4], ['wall_straight', 2.4, 1.6, 4]], pools: ['water', 2], motes: ['#ffe2a3', '#fff4d6'],
    monsters: ['cactoro', 'sand_wasp'], boss: 'golem', respawn: [90, 360] },
  frost: { name: 'Frostfang Tundra', hint: 'Levels 6 to 10', ground: [[222, 232, 240], [206, 220, 232]], path: [178, 190, 204], tint: [1.5, 1.9, 2.3],
    amount: 135, nature: [['tree_single_A', 3.4, 0.5], ['tree_single_B', 3.4, 0.5], ['crystal', 1.4, 0.6], ['rock_single_C', 4, 0.7], ['mountain_B', 1.2, 1.2]],
    landmarks: [['crystal', 2.6, 1, 5]], pools: ['ice', 7], motes: ['#ffffff', '#d4ecff'],
    monsters: ['snowling', 'frost_wolf'], boss: 'yeti_king', respawn: [100, 420] },
  peak: { name: 'Dragon Peak', hint: 'Levels 5 to 8', ground: [[92, 80, 78], [76, 66, 67]], path: [124, 106, 96],
    amount: 105, nature: [['rock_single_E', 6, 1], ['rock_single_C', 6, 0.9], ['mountain_A', 1.7, 1.5], ['mountain_B', 1.5, 1.4], ['rock_single_D', 5, 0.8]],
    landmarks: [['tent', 4.4, 1.2, 3], ['flag_red', 9, 0.2, 5], ['weaponrack', 3.6, 0.5, 2]], pools: ['lava', 8], motes: ['#ff8a2a', '#ffd06b'],
    monsters: ['orc', 'demon'], boss: 'dragon', respawn: [120, 420] },
  archive: { name: 'The Forgotten Archive', hint: 'Levels 9 to 12. It knows everything about you', ground: [[62, 54, 88], [52, 46, 78]], path: [104, 92, 138],
    amount: 6, nature: [['rock_single_E', 4, 0.7], ['rock_single_C', 4.4, 0.7]], landmarks: [['tablet', 1, 1, 11]], motes: ['#8ff5e6', '#a08cff'],
    monsters: ['acolyte'], boss: 'query_lich', respawn: [150, 600] },
};

// ---------- The town, which is the same in every world ----------

// Where roads leave the town, so that they never run through a house.
export const GATES = [
  [[0, 0], [12, 1], [25, 0]],
  [[0, 0], [1, -12], [0, -25]],
  [[0, 0], [-9, -2], [-25, -2]],
  [[0, 0], [4, 8], [6.8, 16], [7, 25]],
];

// Places the player can use. `reach` is how close they must stand.
export const PLACES = [
  { id: 'market', label: 'Open the marketplace', name: 'Marketplace', x: 7.5, z: -6.2, reach: 3, sign: [7.5, 4.2, -9] },
  { id: 'board', label: 'Read the leaderboard', name: 'Leaderboard', x: -4.6, z: -3.6, reach: 2.6, sign: [-6.2, 3.4, -5.2] },
  { id: 'forge', label: 'Enhance your gear', name: 'Blacksmith', x: -7.2, z: 11.8, reach: 2.4, sign: [-10, 4.4, 12] },
];

// [model, x, z, scale, rotation in quarter turns, collision radius]
export const TOWN = [
  ['building_market_yellow', 7.5, -9, 3.4, 0, 2.7], ['building_castle_blue', -18, -10, 3, 1, 4],
  ['building_church_blue', -8, -14, 3.4, 0, 2.2], ['building_tavern_blue', -13, 3, 3.4, 1, 2.4],
  ['building_blacksmith_blue', -10, 12, 3.4, 1, 2.3], ['building_home_A_red', 15.5, -11, 3.6, 0, 1.9],
  ['building_home_B_yellow', 8, -17, 3.4, 0, 2], ['building_home_A_blue', 0.6, 16, 3.4, 2, 1.9],
  ['building_home_B_blue', 13, 13, 3.2, 3, 2], ['building_well_blue', 0, 0.5, 2.6, 0, 1.1],
  ['building_tower_A_blue', 19, 6, 2.6, 0, 1.4], ['building_tower_A_blue', 19, -6, 2.6, 0, 1.4],
  ['barrel', 3.9, -7.6, 3.4, 0, 0.4], ['crate_A_big', 4.1, -8.7, 3.4, 0.2, 0.45], ['sack', 11.2, -7.4, 3.4, 0, 0.4],
  ['crate_open', 11.3, -8.5, 3.4, 0, 0.45], ['barrel', -10.2, 5.6, 3.4, 0, 0.4], ['weaponrack', -7, 10, 3.6, 1, 0.5],
  ['wheelbarrow', -6.6, 13.6, 3.4, 0.4, 0.6], ['resource_lumber', -3.4, 17.4, 3.2, 0, 0.8], ['target', 15.4, 8.4, 3.6, 3, 0.5],
  ['flag_blue', 18.2, 3.4, 9, 0, 0.2], ['flag_blue', 18.2, -3.4, 9, 0, 0.2],
];
// The leaderboard, which scenery.js builds itself.
export const BOARD = { x: -6.2, z: -5.2, radius: 0.9 };
