// The score: a running total of whole points and what each part of it came from. Everything that scores goes through
// add(), so the breakdown always sums to the total (which never drops below 0).
//   each dawn          10 for surviving, and 2 to 10 for each villager, by how happy the village is
//   building           4 per tile finished (lost again if it is taken down, burns or falls to bits); improving 10 x its new level
//   ages, newcomers, festivals, trouble beaten, calls answered: see POINTS
import { BUILD } from './config.js';

export const POINTS = { dawn: 10, each: 2, happy: 8, tile: 4, level: 10, age: 500, newcomer: 25, left: -40, festival: 60, beaten: 100, perDay: 10, failed: -75, call: 3 };
export const PARTS = { days: 'Days survived', people: 'Villagers', building: 'Building', ages: 'New ages', festivals: 'Festivals', trouble: 'Trouble beaten', calls: 'Calls answered' };

export function add(g, part, n) {
  n = Math.max(Math.round(n), -g.score);
  if (!n) return 0;
  g.score += n; g.tally[part] = (g.tally[part] || 0) + n;
  return n;
}
const tiles = b => b.w * b.h * (BUILD[b.k].decor ? 0 : POINTS.tile);

export function createScore(g) {
  const E = g.events;
  E.on('built', b => add(g, 'building', tiles(b)));
  E.on('upgraded', b => { if (b.k !== 'path') add(g, 'building', POINTS.level * (b.lvl || 0)); });
  E.on('takenDown', b => { if (b.done) add(g, 'building', -tiles(b) - levelPoints(b)); });
  E.on('collapsed', b => add(g, 'building', -tiles(b) - levelPoints(b)));
  E.on('age', a => add(g, 'ages', POINTS.age * a));
  E.on('arrived', () => add(g, 'people', POINTS.newcomer));
  E.on('trained', () => add(g, 'people', POINTS.newcomer));
  E.on('left', () => add(g, 'people', POINTS.left));
  E.on('festivalEnd', () => add(g, 'festivals', POINTS.festival * (g.age + 1)));
  E.on('seasonalEnd', () => add(g, 'festivals', POINTS.festival));
}
// Levels are given back too, so putting something up and taking it down again earns nothing.
const levelPoints = b => { let n = 0; if (b.k !== 'path') for (let l = 1; l <= (b.lvl || 0); l++) n += l * POINTS.level; return n; };
export function scoreDawn(g) {
  add(g, 'days', POINTS.dawn);
  add(g, 'people', g.villagers.length * (POINTS.each + POINTS.happy * (g.vitals ? g.vitals.happy : 0.5)));
}
