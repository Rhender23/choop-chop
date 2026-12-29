// Saving and loading. Only plain data is stored; actions are not, so villagers
// simply re-decide what to do after a load. Unfinished buildings keep their progress.
import { dutySave, dutyLoad } from './duty.js';
import { UPGRADES, BUILD, zeroRes } from './config.js';
import { createGame, ensureRoad } from './game.js';
import { addBuilding, removeBuilding } from './state.js';
import { createVillager } from './villagers.js';
import { applyUpgrade } from './commands.js';

export const VERSION = 1, GAME = 'choop-chop';
const b64 = arr => { let s = ''; const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
const unb64 = (str, Type) => { const s = atob(str), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Type(u.buffer); };

export function serialize(g) {
  return JSON.stringify({
    game: GAME, v: VERSION, seed: g.seed, clock: g.clock, tod: g.tod, res: g.res, age: g.age, adv: g.adv,
    culture: g.culture || 0, lastFestival: g.lastFestival || 0, caught: g.caught || {}, spent: g.spent || {}, fishBack: g.fishBack || [], flag: g.flag || null, pets: g.pets || {}, workLog: g.workLog || null, recruits: g.recruits || [], seasonalDone: g.seasonalDone, xmasTree: g.xmasTree || null, tipsSeen: g.tipsSeen || {}, lastCelebration: g.lastCelebration || 0, pantry: g.pantry || {}, festival: g.festival && g.festival.phase === 'planned' ? g.festival : null, owned: Object.keys(g.owned), unlocked: Object.keys(g.unlocked || {}), rally: g.rally, focus: g.focus, freeWill: g.freeWill, freeBuild: !!g.freeBuild, nameI: g.nameI, rng: g.rng.state(), dawns: g.dawns, today: g.today, yday: g.yday,
    score: g.score, tally: g.tally, crisis: g.crisis, gloom: g.gloom, trouble: g.trouble, nextTrouble: g.nextTrouble, lastTrouble: g.lastTrouble, beaten: g.beaten, over: g.over,
    R: b64(g.w.R), A: b64(g.w.A), G: b64(g.w.G),
    B: g.buildings.map(b => ({ id: b.id, k: b.k, x: b.x, y: b.y, rot: b.rot || 0, done: b.done, prog: b.prog, food: b.food, water: b.water, lvl: b.lvl, wear: b.wear || 0, hw: b.hw || 0, stage: b.stage || 0, waiting: !!b.waiting, season: b.season, decor: b.decor, furn: b.furn, beds: b.beds, bedFloors: b.bedFloors, bedsOff: b.bedsOff || 0, animals: b.animals, brick: b.brick || undefined, art: b.art || undefined, quilts: b.quilts || undefined, ready: b.ready || undefined, cond: b.cond, fire: b.fire || undefined, blight: b.blight || undefined })),
    V: g.villagers.map(v => ({ name: v.name, x: Math.round(v.x), y: Math.round(v.y), col: v.col, energy: v.energy, full: v.full, hyd: v.hyd, comp: v.comp, tav: v.tav, ate: v.ate, missed: v.missed, fun: v.fun, mood: v.mood, sad: v.sad, sick: v.sick, treatDay: v.treatDay, funAt: v.funAt, skin: v.skin, hair: v.hair, role: v.role, jobAt: v.job && g.bmap.get(v.job) ? [g.bmap.get(v.job).x, g.bmap.get(v.job).y] : null, carry: v.carry, carryRes: v.carryRes, carryKind: v.carryKind, duty: dutySave(g, v) })),
  });
}

function finishLoad(g, d) {
  for (const raw of d.owned || []) { const id = raw, u = UPGRADES.find(x => x.id === id); if (u && !g.owned[id]) { g.owned[id] = true; applyUpgrade(g, u); } }
  g.manager.arbitrate(g);
  return g;
}

export function deserialize(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  if (!(d.game === GAME && d.v >= 1 && d.v <= VERSION)) throw new Error('Not a Choop Chop village');
  const g = createGame({ seed: d.seed });
  for (const b of [...g.buildings]) removeBuilding(g, b);
  Object.assign(g, { clock: d.clock, tod: d.tod, res: { ...zeroRes(), water: 60, ...d.res }, age: d.age, adv: d.adv, culture: d.culture || 0, lastFestival: d.lastFestival ?? d.dawns ?? 0, fishBack: d.fishBack || [], flag: d.flag || null, pets: d.pets || {}, caught: d.caught || {}, spent: d.spent || {}, workLog: d.workLog || null, seasonalDone: d.seasonalDone ?? -1, xmasTree: d.xmasTree || null, tipsSeen: d.tipsSeen || {}, lastCelebration: d.lastCelebration ?? d.clock ?? 0, pantry: d.pantry || {}, festival: d.festival || null, rally: d.rally, focus: d.focus || 0, freeWill: d.freeWill !== false, freeBuild: !!d.freeBuild, nameI: d.nameI || 0, dawns: d.dawns || 0, today: d.today || { in: {}, out: {} }, yday: d.yday || null });
  Object.assign(g, { score: d.score || 0, tally: d.tally || {}, crisis: d.crisis || {}, gloom: d.gloom || 0, trouble: d.trouble || null, nextTrouble: d.nextTrouble ?? null, lastTrouble: d.lastTrouble || null, beaten: d.beaten || 0, over: d.over || null });
  g.recruits = d.recruits || [];
  if (d.rng) g.rng.setState(d.rng);
  g.w.R.set(unb64(d.R, Uint8Array)); g.w.A.set(unb64(d.A, Int16Array)); g.w.G.set(unb64(d.G, Float32Array));
  const idMap = new Map();
  for (const s of d.B) { if (!BUILD[s.k]) continue; const b = addBuilding(g, s.k, s.x, s.y, s.done, s.rot || 0); b.prog = s.prog; b.food = s.food; if (s.water != null) b.water = s.water; b.lvl = s.lvl || 0; b.wear = s.wear || 0; if (s.hw) b.hw = s.hw; if (s.stage) { b.stage = s.stage; b.time = BUILD[s.k].stages[s.stage].time; if (s.done) b.prog = b.time; } if (s.waiting) b.waiting = true; if (s.season != null) b.season = s.season; if (s.decor) b.decor = s.decor; if (s.furn) b.furn = s.furn; if (s.beds) b.beds = s.beds; if (s.bedFloors) b.bedFloors = s.bedFloors; if (s.bedsOff) b.bedsOff = s.bedsOff; if (s.animals != null) b.animals = s.animals; if (s.brick) b.brick = true; if (s.art) b.art = s.art; if (s.quilts) b.quilts = s.quilts; if (s.ready) b.ready = s.ready; if (s.cond != null) b.cond = s.cond; if (s.fire) b.fire = s.fire; if (s.blight) b.blight = true; if (s.ruin) { b.done = true; b.prog = b.time; } idMap.set(s.id, b.id); }
  if (g.rally && g.rally.type === 'farm') g.rally.id = idMap.get(g.rally.id);
  g.villagers = [];
  for (const s of d.V) createVillager(g, s.x, s.y, { name: s.name, col: s.col, energy: s.energy, full: s.full, hyd: s.hyd ?? 0.85, comp: s.comp ?? 36, tav: s.tav || 0, ate: s.ate ?? 1, missed: s.missed || 0, fun: s.fun ?? 0.7, mood: s.mood ?? 0.65, sad: s.sad || 0, sick: s.sick || 0, treatDay: s.treatDay, funAt: s.funAt, ...(s.skin ? { skin: s.skin, hair: s.hair } : {}), role: s.role || null, jobAt: s.jobAt || null, carry: s.carry, carryRes: s.carryRes, carryKind: s.carryKind });
  g.villagers.forEach((v, i) => dutyLoad(g, v, d.V[i].duty));
  for (const v of g.villagers) { if (v.jobAt) { const id = g.w.occ[v.jobAt[1] * 40 + v.jobAt[0]]; v.job = id > 0 ? id : null; if (!v.job) v.role = null; } delete v.jobAt; }
  g.nameI = d.nameI || g.villagers.length;
  g.unlocked = {}; for (const k of d.unlocked || []) g.unlocked[k] = true;
  ensureRoad(g);
  return finishLoad(g, d);
}
