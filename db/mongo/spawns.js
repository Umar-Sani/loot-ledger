// Where monsters live. The world is generated from a seed by the same file that
// the browser uses to draw it, so the monsters always fit the scenery.
// To get a different world, change SEED in public/js/world/map.js and run "npm run setup".
import { generateWorld } from '../../public/js/world/worldgen.js';

export const { spawns } = generateWorld();
