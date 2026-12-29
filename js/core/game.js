// Creates a village and advances it in time. This is the only entry point the
// browser layer (or a test) needs: createGame(), update(g, dt), plus commands.js.
import { recruitTick } from './recruit.js';
import { welcome } from './commands.js';
import { DAY, ADVANCE_TIME, AGES, WAKE } from './config.js';
import { zeroRes } from './config.js';
import { createWorld, C, layRoad } from './world.js';
import { makeRng } from './rng.js';
import { makeBus, addBuilding, notice, hour } from './state.js';
import { computeBeauty } from './beauty.js';
import { createVillager } from './villagers.js';
import { stepVillager } from './actions.js';
import { autonomyTick } from './autonomy.js';
import { createManager } from './manager.js';
import { makeDirectors } from './directors.js';
import { createLand } from './land.js';
import { createMerchant } from './merchant.js';
import { createFestivals } from './festival.js';
import { createCritters } from './critters.js';
import { createSeasons } from './seasons.js';
import { createScore } from './score.js';
import { createVitals } from './vitals.js';
import { createTrouble } from './trouble.js';

export const START = { ...zeroRes(), wood: 50, food: 80, water: 50 };   // wood for a hut, not a storehouse

// New games: a map, a campfire and three villagers. No town center (you place it).
export function createGame({ seed = 0, rngSeed } = {}) {
  const g = {
    seed, w: createWorld(seed), rng: makeRng(rngSeed ?? seed * 7919 + 17),
    clock: 0, tod: 0.2, res: { ...START },
    age: 0, adv: 0, owned: {}, mods: { gather: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 }, carry: 8, farmFood: 100, farmRate: 1, speed: 2.4, craft: {} },
    buildings: [], bmap: new Map(), villagers: [], nextId: 1, nameI: 0,
    rally: null, focus: 0, freeWill: true, freeBuild: false, ready: false,
    unlocked: {}, pantry: {}, caught: {}, spent: {}, seasonalDone: -1, lastCelebration: 0,   // every season has its festival, the first spring too (on its second day)
    score: 0, tally: {}, crisis: {}, gloom: 0, trouble: null, nextTrouble: null, lastTrouble: null, beaten: 0, over: null, tipsSeen: {},
    culture: 0, lastFestival: 0, festival: null, events: makeBus(), crossed: [], dawns: 0, today: { in: {}, out: {} }, yday: null, beauty: null, beautyDirty: true, beautyT: 0,
  };
  addBuilding(g, 'campfire', g.w.fire.x, g.w.fire.y, true);
  ensureRoad(g);
  for (const [x, y] of [[C - 1, C + 1], [C, C + 3], [C + 2, C + 3]]) createVillager(g, x, y);
  g.manager = createManager(makeDirectors());
  g.land = createLand(g);
  g.merchant = createMerchant(g);
  g.festivals = createFestivals(g);
  g.nightlife = createCritters(g);
  g.seasons = createSeasons(g);
  createScore(g);
  g.vital = createVitals(g);
  g.troubles = createTrouble(g);
  g.events.on('delivered', d => { const wf = g.manager.directors.find(x => x.name === 'Villagers'); if (wf && d.v) wf.logDelivery(g, d.v, d.res, d.n); });
  g.manager.arbitrate(g);
  return g;
}

// The merchant road runs from the campfire to the nearest map edge. Re-laid after a load so older saves get one too.
export function ensureRoad(g) {
  g.w.road.fill(0); g.w.roadEnd = null;
  layRoad(g.w, g.w.fire.x, g.w.fire.y);
}

export function update(g, dt) {
  if (g.over) return;   // the village has fallen
  dt = Math.max(0, Math.min(dt, 0.1));
  const h0 = Math.floor(hour(g));
  g.clock += dt;
  g.tod = (g.tod + dt / DAY) % 1;
  const h1 = Math.floor(hour(g));
  g.crossed = h1 !== h0 ? [h1] : [];  // whole hours that began this step (directors react to these)
  if (h1 !== h0 && h1 === WAKE) { g.dawns++; g.yday = g.today; g.today = { in: {}, out: {} }; }
  if (g.adv > 0) {
    g.adv -= dt;
    if (g.adv <= 0) { g.adv = 0; g.age++; g.events.emit('age', g.age); notice(g, `${AGES[g.age].name} Age reached. New buildings and upgrades are available.`); }
  }
  g.land.tick(dt);
  g.merchant.tick(dt);
  g.festivals.tick(dt);
  g.nightlife.tick(dt);
  g.seasons.tick(dt);
  g.manager.tick(g, dt);
  recruitTick(g, dt, welcome);
  g.vital.tick(dt);
  g.troubles.tick(dt);
  for (const v of g.villagers) { autonomyTick(g, v, dt); stepVillager(g, v, dt); }
  if (g.villagers.some(v => v.gone)) { for (const v of g.villagers) if (v.gone) g.events.emit('left', v); g.villagers = g.villagers.filter(v => !v.gone); }
  g.beautyT -= dt;
  if (g.beautyDirty && g.beautyT <= 0) { computeBeauty(g); g.beautyT = 2; }
}

// Run the simulation forward quickly (tests, catch-up).
export function simulate(g, seconds, step = 0.05) { for (let t = 0; t < seconds; t += step) update(g, step); }
