// Targeted checks, headless. Run: node test/run.mjs   (and node test/render-smoke.mjs for drawing, node test/bot.mjs for balance)
import { createGame, update, simulate } from '../js/core/game.js';
import { DAY, MEALS, BUILD, TIERS, AGES, NAMES, RATION_DAY } from '../js/core/config.js';
import { addBuilding, takeDown, storeOf, hour, farmFor } from '../js/core/state.js';
import { createVillager } from '../js/core/villagers.js';
import { serialize, deserialize } from '../js/core/save.js';
import { VITALS, WEAR_DAYS, MISSED_LIMIT, repairCost, measure } from '../js/core/vitals.js';
import { TROUBLE, payToll, shoo } from '../js/core/trouble.js';
import { calls, answer } from '../js/core/attend.js';
import { recipeFor, fieldShut } from '../js/core/actions.js';
import { stocked, calm, carefree, skipToFestival } from './helpers.mjs';

let pass = 0, fail = 0;
const check = (name, ok, more = '') => { if (ok) pass++; else fail++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  ' + more}`); };
const run = (g, s, each) => { for (let t = 0; t < s && !g.over; t += 0.1) { if (each) each(); update(g, 0.1); } };
const own = g => { let n = 0; for (const v of Object.values(g.tally)) n += v; return n; };
const sureTrouble = (g, id) => { const keep = {}; for (const k in TROUBLE) { keep[k] = TROUBLE[k].ok; if (k !== id) TROUBLE[k].ok = () => false; } g.troubles.begin(); for (const k in keep) TROUBLE[k].ok = keep[k]; return g.trouble; };

// ---- losing
for (const V of VITALS) {
  const g = calm(createGame({ seed: 3 })), h = addBuilding(g, 'house', g.w.fire.x + 3, g.w.fire.y + 3, true);
  run(g, DAY * 1.6, () => {
    carefree2(g); if (V.k === 'food') { g.res.food = 0; for (const v of g.villagers) { v.full = 0; v.missed = 0; } }
    if (V.k === 'fun') for (const v of g.villagers) v.fun = 0; if (V.k === 'happy') for (const v of g.villagers) { v.mood = 0; v.sad = 0; }
    if (V.k === 'quality') h.cond = 0.05;
  });
  check(`the village falls when ${V.name.toLowerCase()} stays below its line for a day`, g.over && g.over.why === V.fell, JSON.stringify(g.over) + JSON.stringify(g.vitals));
}
function carefree2(g) { for (const v of g.villagers) Object.assign(v, { full: 1, hyd: 1, fun: 1, mood: 1, sad: 0, missed: 0 }); for (const b of g.buildings) b.cond = 1; g.res.food = Math.max(g.res.food, 100); for (const v of g.villagers) v.homeId = g.buildings.find(b => b.k === 'house').id; }
{
  const g = calm(createGame({ seed: 3 })); g.over = { why: 'x', day: 1 }; const c = g.clock; update(g, 0.1); check('a fallen village stands still', g.clock === c);
  const h = calm(createGame({ seed: 3 })); h.crisis.fun = 0.5; for (let i = 0; i < 100; i++) update(h, 0.1); check('a crisis eases once the vital recovers', h.crisis.fun < 0.5, h.crisis.fun);
}
{
  const g = calm(createGame({ seed: 4 })), v = g.villagers[0]; v.missed = MISSED_LIMIT; run(g, 1);
  check('a villager who misses too many meals leaves', v.act && v.act.type === 'leave');
  const w = g.villagers[1]; w.mood = 0; w.sad = 1.01; run(g, 1); check('so does one who has been miserable for a day', w.act && w.act.type === 'leave');
}
// ---- food
{
  const g = createGame({ seed: 5 }); g.res.food = 8; g.villagers[2].full = 0.1; g.villagers[0].full = 0.9;
  g.manager.directors.find(d => d.name === 'Villagers').meal(g, 4);
  check('short rations go to the hungriest first', g.villagers[2].missed === 0 && g.villagers[0].missed === 1 && g.res.food === 0);
  const spoil = granary => { const g = calm(createGame({ seed: 5 })); addBuilding(g, 'house', 30, 30, true); if (granary) addBuilding(g, 'granary', 5, 5, true); g.res.food = 400; let at = 0; while (!at) { const f = g.res.food; update(g, 0.1); if (g.crossed.includes(5)) at = f - g.res.food; } return at; };
  const bare = spoil(false), kept = spoil(true); check('food spoils overnight, much less with a granary', bare > 100 && kept < 60 && kept > 0, `${bare} ${kept}`);
  const f = addBuilding(g, 'farm', 6, 6, true); f.food = 50; g.clock = DAY * 19; check('fields freeze in winter', /frozen/.test(fieldShut(g, f) || ''));
}
// ---- wear
{
  const g = calm(createGame({ seed: 6 })), b = addBuilding(g, 'store', 25, 25, true), full = storeOf(g, b, 'wood'); run(g, DAY, () => carefreeV(g));
  check('buildings wear out', b.cond < 1 && b.cond > 1 - 2 / WEAR_DAYS, b.cond);
  b.cond = 0.2; check('a wrecked store holds half', storeOf(g, b, 'wood') === full / 2);
  g.res.wood = 100; const cost = repairCost(b), c = calls(g).find(c => c.b === b); check('and shows an urgent repair icon', c && c.type === 'repair' && c.tone === 'bad');
  g.freeWill = false; const r = answer(g, c); run(g, 90, () => carefreeV(g));
  check('tapping it gets it mended, for wood', r.ok && b.cond > 0.9 && g.res.wood <= 100 - cost, `${r.say} ${b.cond} ${g.res.wood}`);
  b.cond = 0.5; g.res.wood = 0; takeDown(g, b); check('taking down a worn building gives back only what is still good', g.res.wood === BUILD.store.cost.wood / 2, g.res.wood);
  const h = addBuilding(g, 'house', 25, 25, true); h.cond = 0.0001; run(g, 1, () => carefreeV(g)); check('at nothing it falls down', !g.bmap.has(h.id));
}
function carefreeV(g) { for (const v of g.villagers) Object.assign(v, { full: 1, hyd: 1, fun: 1, mood: 1, sad: 0, missed: 0 }); g.crisis = {}; }
// ---- icons
{
  const g = calm(stocked(7)); g.tod = 0.3; const v = g.villagers[0]; v.fun = 0.1; let c = calls(g).find(c => c.v === v);
  check('a bored villager shows it, and a tap sends them for a break', c && c.type === 'bored' && answer(g, c).ok && v.act.type === 'sit');
  v.full = 0.1; c = calls(g).find(c => c.v === v); const f = g.res.food; check('a hungry one is fed from the stores', c.type === 'hungry' && answer(g, c).ok && v.full > 0.4 && g.res.food < f);
  v.fun = 1; const u = g.villagers[1]; u.mood = 0.1; c = calls(g).find(c => c.v === u); check('a fed-up one gets a treat, once a day', c.type === 'sad' && answer(g, c).ok && (u.mood = 0.1) && !calls(g).some(c => c.v === u && c.type === 'sad'));
  check('answering calls scores', g.tally.calls > 0);
}
// ---- trouble: each can be beaten, and each can be lost
const play = (id, act, setup) => { const g = calm(stocked(9)); g.tod = 0.2; const fx = g.w.fire.x, fy = g.w.fire.y; addBuilding(g, 'house', fx + 3, fy, true); addBuilding(g, 'store', fx - 4, fy, true); addBuilding(g, 'farm', fx, fy + 3, true).food = 50; if (setup) setup(g); const T = sureTrouble(g, id); let won = null; g.events.on('troubleEnd', e => { won = e.won; }); run(g, DAY * 2.2, () => { carefreeV(g); if (won == null && act) act(g, T); g.nextTrouble = 1e12; }); return { g, won }; };
const tapAll = g => { for (const c of calls(g)) if (['fire', 'blight', 'sick', 'repair'].includes(c.type)) answer(g, c); };
for (const [id, act] of [['fire', tapAll], ['blight', tapAll], ['raid', g => g.trouble.raiders.forEach(r => shoo(g, r.id))], ['toll', g => payToll(g)], ['fever', tapAll], ['storm', g => g.buildings.forEach(b => { if (g.trouble && g.trouble.until - g.clock > 1) b.cond = 1; })], ['cold', null]]) {
  const { g, won } = play(id, act); check(`${id} can be beaten, and scores`, won === true && g.tally.trouble >= 100, `${won} ${JSON.stringify(g.tally)}`);
}
for (const [id, setup] of [['fire', g => { g.freeWill = false; }], ['blight', null], ['raid', null], ['toll', null], ['fever', null], ['storm', g => g.buildings.forEach(b => { b.cond = 0.3; })], ['cold', g => { g.freeWill = false; g.res.wood = 0; }]]) {
  const { won } = play(id, id === 'storm' ? g => g.buildings.forEach(b => { if (g.trouble) b.cond = Math.min(b.cond, 0.3); }) : id === 'cold' ? g => { g.res.wood = 0; } : null, setup);
  check(`${id} is lost if nothing is done`, won !== true, won);
}
// ---- score
{
  const g = calm(stocked(8)); simulate(g, DAY); const b = addBuilding(g, 'store', 30, 30, false), s = g.score; b.prog = 1e9; const { completeBuilding } = await import('../js/core/state.js'); completeBuilding(g, b);
  const up = g.score - s; takeDown(g, b); check('building up and taking down earns nothing', up > 0 && g.score === s, `${up} ${g.score - s}`);
  check('the breakdown sums to the score', own(g) === g.score, `${own(g)} ${g.score}`);
}
// ---- saving
{
  const g = calm(stocked(8)); const h = addBuilding(g, 'house', 25, 25, true); run(g, 60); h.cond = 0.4; h.fire = 0.3; g.villagers[0].sick = 0.2; sureTrouble(g, 'toll'); g.crisis.fun = 0.3;
  const d = deserialize(serialize(g)), k = d.buildings.find(b => b.k === 'house');
  check('a save keeps condition, trouble, crises, moods and score', k.cond === 0.4 && k.fire === 0.3 && d.trouble.id === 'toll' && d.trouble.n === g.trouble.n && d.crisis.fun === 0.3 && d.villagers[0].sick === 0.2 && d.score === g.score && d.villagers[1].fun === g.villagers[1].fun);
  let threw = false; try { deserialize(JSON.stringify({ v: 5, seed: 1 })); } catch (e) { threw = true; } check('a file from another game is refused', threw);
}
// ---- what carried over still works
{
  check('meals are whole numbers', MEALS.every(m => Number.isInteger(m[1])));
  check('every name is different', new Set(NAMES).size === NAMES.length);
  const g = calm(stocked(4)), seen = [];
  for (let n = 0; n < 5; n++) { skipToFestival(g); for (let k = 0; k < 4000 && !(g.seasonal && g.seasonal.phase === 'on'); k++) { carefree(g); update(g, 0.25); } seen.push(g.seasonal && g.seasonal.id); for (let k = 0; k < 4000 && g.seasonal && g.seasonal.phase === 'on'; k++) { carefree(g); update(g, 0.25); } }
  check('all four seasonal festivals come round (no egg hunt in the first spring)', seen.filter(Boolean).join() === 'summer,halloween,christmas,easter', seen.join());
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
