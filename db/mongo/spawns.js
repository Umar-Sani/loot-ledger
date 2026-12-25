// Where monsters live in the world. x grows to the east and z to the south,
// and the town is at 0, 0. The scenery itself is in public/js/world/map.js.
const group = (area, monsterId, respawnSeconds, points) => points.map(([x, z], i) => (
  { _id: `${area}_${monsterId}_${i + 1}`, area, monsterId, x, z, respawnSeconds }));

// `helpers` are the other enemies in a horde. Only hordes have this field.
const horde = (area, helpers, respawnSeconds, [x, z]) => ({
  _id: `${area}_horde_${helpers.join('_')}`, area, monsterId: helpers[0], helpers, x, z, respawnSeconds });

export const spawns = [
  horde('meadow', ['goblin', 'goblin'], 90, [26, 14]),
  horde('meadow', ['wolf', 'goblin', 'goblin'], 120, [50, -20]),
  horde('ruins', ['skeleton', 'skeleton'], 150, [62, -38]),
  ...group('meadow', 'goblin', 45, [[30, -4], [36, 8], [45, -9], [52, 4]]),
  ...group('meadow', 'wolf', 60, [[42, 18], [57, -12], [60, 14]]),
  ...group('ruins', 'skeleton', 75, [[30, -38], [40, -46], [50, -36], [56, -50]]),
  ...group('peak', 'orc', 120, [[4, -48], [-10, -54], [-22, -46]]),
  ...group('peak', 'dragon', 300, [[-14, -72]]),
  ...group('archive', 'query_lich', 600, [[52, -71]]),
];
