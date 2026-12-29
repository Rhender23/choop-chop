// What needs you right now, and what a tap on it does. One list feeds the icons over the village and the alert buttons
// at the side, so they always agree.
//   calls(g)      [{ id, type, icon, tone: 'bad' | 'warn' | 'good', b or v }], one for each building or villager, the most pressing
//   answer(g, c)  does it: { ok, say }
import { BUILD, ICON, PANTRY_ICON, PRI, DAY, KEY_NODE } from './config.js';
import { have, hub, record, seasonIndex } from './state.js';
import { action, command, hasAction } from './villagers.js';
import { wears, condOf, repairCost } from './vitals.js';
import { sendDousers, sendTend, nurse, BROTH } from './trouble.js';
import { ripe, collectReady, tapHarvest } from './handson.js';
import { stepCost } from './actions.js';
import { improve, advance } from './commands.js';
import { workFor } from './autonomy.js';
import { LEISURE } from './leisure.js';
import { add, POINTS } from './score.js';

export const SNACK = 4, TREAT = 8;
const FUN_PLACES = Object.keys(LEISURE).filter(k => k !== 'school');
const busy = (g, type, b) => g.villagers.some(v => v.act && v.act.type === type && v.act.b === b.id || v.stack.some(a => a.type === type && a.b === b.id));

function ofBuilding(g, b) {
  if (b.fire > 0) return ['fire', '🔥', 'bad'];
  if (b.blight) return busy(g, 'tend', b) ? null : ['blight', '🐛', 'bad'];
  if (!b.done) return !g.freeWill && !g.villagers.some(v => v.act && v.act.b === b.id) ? ['site', '🔨', 'warn'] : null;
  if (wears(b) && condOf(b) < 0.55 && !busy(g, 'repair', b)) return ['repair', '🔧', condOf(b) < 0.28 ? 'bad' : 'warn'];
  if (b.ready) return ['ready', b.ready.res === 'food' ? PANTRY_ICON[b.ready.kind] || ICON.food : ICON[b.ready.res], 'good'];
  if (ripe(g, b) && b.food >= 12) return ['ripe', BUILD[b.k].crop === 'food' ? '🥕' : ICON[BUILD[b.k].crop], 'good'];
  if (b === hub(g) && g.ready && g.adv === 0) return ['age', '⭐', 'good'];
  if (b.k !== 'path' && b.pending > (b.lvl || 0) && have(g, stepCost(b, b.pending)) && !busy(g, 'upgrade', b)) return ['improve', '⬆️', 'good'];
  return null;
}
function ofVillager(g, v) {
  if (v.inside || hasAction(v, 'leave')) return null;
  if (v.sick) return v.nursed ? null : ['sick', '🤒', 'bad'];
  if (v.act && v.act.type === 'sleep') return null;
  if (v.full < 0.25) return ['hungry', '🍽️', 'bad'];
  if (v.hyd < 0.25) return ['thirsty', '💧', 'bad'];
  if (v.mood < 0.3 && v.treatDay !== g.dawns) return ['sad', '😠', 'bad'];
  if (v.fun < 0.25 && !(v.act && (v.act.type === 'sit' || v.act.type === 'festival'))) return ['bored', '🥱', 'warn'];
  return null;
}
export function calls(g) {
  if (g.over) return [];
  const out = [], put = (r, o) => { if (r) out.push({ id: r[0] + ':' + (o.b || o.v).id, type: r[0], icon: r[1], tone: r[2], ...o }); };
  for (const b of g.buildings) put(ofBuilding(g, b), { b });
  for (const v of g.villagers) put(ofVillager(g, v), { v });
  return out;
}

// The nearest villager who can be spared.
const spare = (g, b) => g.villagers.filter(v => !v.inside && !v.sick && !(v.act && ['sleep', 'leave', 'douse', 'tend', 'repair', 'recover'].includes(v.act.type))).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
const NOBODY = { ok: false, say: 'Everyone is asleep or busy with something urgent.' };

export function sendRepair(g, b) {
  const wood = repairCost(b); if (g.res.wood < wood) return { ok: false, say: `Mending it takes ${wood} wood.` };
  const v = spare(g, b); if (!v) return NOBODY;
  command(g, v, action('repair', { b: b.id, key: 'repair' }));
  return { ok: true, say: `${v.name} is off to mend it (${wood} ${ICON.wood}).` };
}
// Time off: somewhere they weren't last, or the fire.
export function sendForFun(g, v) {
  const here = g.buildings.filter(b => b.done && FUN_PLACES.includes(b.k)), fresh = here.filter(b => LEISURE[b.k].key !== v.funAt), b = (fresh.length ? fresh : here)[0];
  command(g, v, action('sit', b ? { key: LEISURE[b.k].key, tavern: b.id, dur: 40 } : { key: 'fire', dur: 40 }));
  return { ok: true, say: `${v.name} is taking a break ${b ? 'at the ' + BUILD[b.k].name.toLowerCase() : 'by the fire'}.` };
}
const fetchIt = (g, v, keys) => {   // nothing in store: they go and get some themselves
  if (keys[0] === 'water') command(g, v, action('water', { key: 'water' }));
  else { const k = keys.find(k => !(k === 'berry' && seasonIndex(g) === 3) && g.w.R.some((r, i) => r === KEY_NODE[k] && g.w.A[i] > 0)); if (!k) return false; command(g, v, action('gather', { kind: KEY_NODE[k], key: k })); }
  v.act.src = 'auto'; v.act.pri = PRI.AUTO; return true;
};

const DO = {
  fire: (g, { b }) => { const vs = sendDousers(g, b); return vs.length ? { ok: true, say: g.res.water >= 5 ? `${vs.length} off to put it out!` : `${vs.length} on the way, but there is hardly any water!` } : { ok: false, say: 'Everyone is already on it.' }; },
  blight: (g, { b }) => { const v = sendTend(g, b); return v ? { ok: true, say: `${v.name} is off to clear it.` } : NOBODY; },
  repair: (g, { b }) => sendRepair(g, b),
  site: (g, { b }) => { const v = spare(g, b); if (!v) return NOBODY; command(g, v, action('build', { b: b.id, key: 'build' })); return { ok: true, say: `${v.name} is on the way to build it.` }; },
  ready: (g, { b }) => { const r = collectReady(g, b); return { ...r, say: r.reason }; },
  ripe: (g, { b }) => { const r = tapHarvest(g, b); return { ...r, say: r.reason }; },
  improve: (g, { b }) => { const r = improve(g, b); return { ok: r.ok, say: r.ok ? `${r.v.name} is on the way to improve it.` : r.reason }; },
  age: g => { const r = advance(g); return { ok: r.ok, say: r.reason }; },
  sick: (g, { v }) => { const r = nurse(g, v); return { ok: r.ok, say: r.ok ? `Broth and a rest for ${v.name}.` : r.reason }; },
  hungry: (g, { v }) => {
    if (g.res.food >= SNACK) { g.res.food -= SNACK; record(g, 'out', 'food', SNACK); v.full = Math.min(1, v.full + 0.35); v.missed = 0; return { ok: true, say: `${v.name} gets a bite to eat (${SNACK} ${ICON.food}).` }; }
    return fetchIt(g, v, ['berry', 'fish']) ? { ok: true, say: `Nothing in store: ${v.name} is off to find food.` } : { ok: false, say: 'There is nothing to eat anywhere.' };
  },
  thirsty: (g, { v }) => {
    if (g.res.water >= SNACK) { g.res.water -= SNACK; record(g, 'out', 'water', SNACK); v.hyd = Math.min(1, v.hyd + 0.35); return { ok: true, say: `${v.name} has a long drink.` }; }
    fetchIt(g, v, ['water']); return { ok: true, say: `${v.name} is off to fetch water.` };
  },
  sad: (g, { v }) => {
    if (g.res.food < TREAT) return { ok: false, say: `A treat takes ${TREAT} food.` };
    g.res.food -= TREAT; record(g, 'out', 'food', TREAT); v.mood = Math.min(1, v.mood + 0.25); v.full = Math.min(1, v.full + 0.2); v.sad = 0; v.treatDay = g.dawns;
    return { ok: true, say: `A treat for ${v.name} (${TREAT} ${ICON.food}). It won't last: see what is wrong.` };
  },
  bored: (g, { v }) => sendForFun(g, v),
};
export function answer(g, c) {
  const r = DO[c.type](g, c);
  if (r.ok) { r.pts = add(g, 'calls', c.tone === 'good' ? 1 : POINTS.call); }
  return r;
}
