// Trouble: hard events, one at a time, more often and worse as the days go by. Each says what is wrong, what puts it
// right, how long there is, and what it costs to fail. Beating one scores (score.js); failing one hurts the village.
//   fire      a building burns, and spreads to its neighbours. Villagers put it out with water.
//   blight    every field is diseased and can't be harvested until someone clears it. Fields left at the deadline die.
//   raid      raccoons get into the stores and eat until each one is chased off with a tap.
//   toll      the toll collector wants a share of what you have most of, by a deadline, or takes far more.
//   fever     villagers fall ill, work badly and pass it on. Each needs broth and a rest. Left too long, they leave.
//   storm     a warning first, then every building takes a beating: those in good repair take half.
//   cold      a cold snap: every home burns wood at each meal. No wood, and everyone suffers.
// g.trouble: { id, t, until, ... } or null. What it touches is kept on the thing itself (b.fire, b.blight, v.sick), so
// saving and loading need nothing special.
import { BUILD, DAY, PRI, MEAL_HOURS, N, ICON } from './config.js';
import { notice, hub, cap, record, hour, storeOf } from './state.js';
import { registerAction, go } from './actions.js';
import { action, interrupt, hasAction } from './villagers.js';
import { besideRect, inMap, idx, WATER } from './world.js';
import { wears, condOf, collapse, pressure } from './vitals.js';
import { add, POINTS } from './score.js';

const crops = g => g.buildings.filter(b => b.done && BUILD[b.k].crop);
const pop = g => g.villagers.length;
export const TROUBLE = {
  fire:   { icon: '🔥', name: 'Fire!', how: 'Tap the burning building to send villagers with water. It spreads if you wait.', ok: g => g.buildings.some(b => wears(b)) },
  blight: { icon: '🐛', name: 'Blight in the fields', days: 1, how: 'Tap each sick field to have it cleared. Nothing can be harvested until it is, and fields left too long die.', ok: g => crops(g).length > 0 },
  raid:   { icon: '🦝', name: 'Raccoon raid', how: 'They are eating your stores. Tap every raccoon to chase it off.', ok: g => g.res.food >= 20 },
  toll:   { icon: '📜', name: 'The toll collector', days: 1.25, how: 'Pay up in time, or the collector helps themselves to far more.', ok: g => ['wood', 'stone', 'gold', 'food'].some(r => g.res[r] >= 40) },
  fever:  { icon: '🤒', name: 'Fever', how: 'Tap each sick villager to give them broth (6 food and 6 water) and send them to rest. It spreads.', ok: g => pop(g) >= 3 },
  storm:  { icon: '⛈️', name: 'A storm is coming', days: 0.5, how: 'Mend your buildings before it hits: those in good repair take half the damage.', ok: g => g.buildings.filter(wears).length >= 2 },
  cold:   { icon: '🥶', name: 'Cold snap', days: 1.5, how: 'Every villager burns 2 wood at each meal. Keep the woodpile up.', ok: g => pop(g) >= 2 },
};
export const FIRST_DAY = 2.2;
export const BROTH = 6;
const gap = g => Math.max(0.6, 1.9 - g.dawns * 0.045);   // days of quiet between one trouble and the next

const nearest = (g, b, n, ok) => g.villagers.filter(v => !hasAction(v, 'leave') && !v.sick && ok(v)).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y)).slice(0, n);
// Everyone drops what they are doing for this, even sleep.
const URGENT = PRI.SLEEP + 0.5;
export function sendDousers(g, b, n = 3) {
  const vs = nearest(g, b, n, v => !(v.act && v.act.type === 'douse'));
  for (const v of vs) interrupt(g, v, action('douse', { b: b.id, pri: URGENT, src: 'schedule', key: 'douse' }));
  return vs;
}
export function sendTend(g, b) {
  const v = nearest(g, b, 1, v => !(v.act && ['tend', 'douse'].includes(v.act.type)))[0];
  if (v) interrupt(g, v, action('tend', { b: b.id, pri: PRI.PLAYER + 0.4, src: 'schedule', key: 'tend' }));
  return v;
}
export function nurse(g, v) {
  if (!v.sick || v.nursed) return { ok: false };
  if (g.res.food < BROTH || g.res.water < BROTH) return { ok: false, reason: `Broth takes ${BROTH} food and ${BROTH} water.` };
  g.res.food -= BROTH; g.res.water -= BROTH; record(g, 'out', 'food', BROTH); record(g, 'out', 'water', BROTH);
  v.nursed = true;
  interrupt(g, v, action('recover', { pri: PRI.PLAYER + 0.4, src: 'schedule', key: 'recover' }));
  return { ok: true };
}
export function payToll(g) {
  const T = g.trouble; if (!T || T.id !== 'toll') return { ok: false };
  if (g.res[T.res] < T.n) return { ok: false, reason: `Needs ${Math.ceil(T.n - g.res[T.res])} more ${T.res}.` };
  g.res[T.res] -= T.n; record(g, 'out', T.res, T.n); T.paid = true;
  return { ok: true };
}
export function shoo(g, id) {
  const T = g.trouble, r = T && T.id === 'raid' && T.raiders.find(r => r.id === id && !r.off); if (!r) return { ok: false };
  r.off = true; return { ok: true };
}

export function createTrouble(g) {
  const beside = b => (x, y) => besideRect(x, y, b.x, b.y, b.w, b.h);
  registerAction('douse', (g, v, a, dt) => {
    let b = g.bmap.get(a.b);
    if (!b || !(b.fire > 0)) { b = g.buildings.find(o => o.fire > 0); if (!b) return 1; a.b = b.id; a.tries = 0; v.path = []; }   // on to the next one
    const s = go(g, v, a, beside(b));
    if (s === 'fail') return 2;
    if (s !== 'arrived') { a.phase = 'go'; return 0; }
    a.phase = 'work'; a.t += dt;
    const wet = g.res.water >= 1;
    if (wet && a.t >= 2) { a.t = 0; g.res.water -= 1; record(g, 'out', 'water', 1); }
    b.fire = Math.max(0, b.fire - dt / (wet ? 14 : 50));
    return 0;
  });
  registerAction('tend', (g, v, a, dt) => {
    const b = g.bmap.get(a.b); if (!b || !b.blight) return 1;
    const s = go(g, v, a, beside(b));
    if (s === 'fail') return 2;
    if (s !== 'arrived') { a.phase = 'go'; return 0; }
    a.phase = 'work'; a.t += dt; if (a.t < 14) return 0;
    b.blight = false; return 1;
  });
  registerAction('recover', (g, v, a, dt) => {
    const f = g.w.fire, h = v.homeId && g.bmap.get(v.homeId);
    if (a.phase !== 'rest') { const s = go(g, v, a, h ? beside(h) : (x, y) => Math.max(Math.abs(x - f.x), Math.abs(y - f.y)) <= 2); if (s === 'walking') return 0; a.phase = 'rest'; a.t = 0; }
    a.t += dt; if (a.t < 35) return 0;
    v.sick = 0; v.nursed = false; v.energy = Math.min(1, v.energy + 0.3); return 1;
  });

  const start = {
    fire() { const list = g.buildings.filter(wears), n = 1 + (g.dawns > 15 ? 1 : 0); for (let i = 0; i < n; i++) g.rng.pick(list).fire = 0.2; },
    blight() { for (const b of crops(g)) b.blight = true; },
    raid(T) {
      T.raiders = []; const n = Math.min(16, 3 + Math.floor(g.dawns / 3)), at = foodStore();
      for (let i = 0; i < n; i++) { const a = g.rng() * 6.28, r = 7 + g.rng() * 4; T.raiders.push({ id: i + 1, type: 'raccoon', x: Math.max(0, Math.min(N - 1, at.x + Math.cos(a) * r)), y: Math.max(0, Math.min(N - 1, at.y + Math.sin(a) * r)), a, dir: 1, bite: 0 }); }
      T.eaten = 0;
    },
    toll(T) { const r = ['wood', 'stone', 'gold', 'food'].sort((a, b) => g.res[b] - g.res[a])[0]; T.res = r; T.n = Math.round(Math.max(40, Math.min(g.res[r] * 0.45 + 12 * g.dawns, Math.max(60, cap(g, r) * 0.8))) / 5) * 5; },
    fever() { const n = Math.max(1, Math.round(pop(g) * 0.3)); for (const v of [...g.villagers].sort(() => g.rng() - 0.5).slice(0, n)) { v.sick = 0.001; v.nursed = false; } },
    storm() {}, cold(T) { T.short = 0; },
  };
  const foodStore = () => { const at = g.buildings.filter(b => storeOf(g, b, 'food') > 0).sort((a, b) => storeOf(g, b, 'food') - storeOf(g, a, 'food'))[0]; return at || hub(g); };

  // Each returns nothing while it goes on, 'won' or a sentence saying what was lost.
  const run = {
    fire(T, dt) {
      const lit = g.buildings.filter(b => b.fire > 0);
      if (!lit.length) return T.burned ? `The fire is out, but it took ${T.burned} building${T.burned > 1 ? 's' : ''}.` : 'won';
      for (const b of lit) {
        b.fire = Math.min(1, b.fire + dt * pressure(g) / 70);
        b.cond = condOf(b) - dt * b.fire / 45;
        if (b.cond <= 0) { b.fire = 0; T.burned = (T.burned || 0) + 1; collapse(g, b, 'burned down'); continue; }
        if (b.fire > 0.45 && g.rng() < dt / 25) { const o = g.buildings.find(o => wears(o) && !(o.fire > 0) && Math.abs(o.x - b.x) <= 3 && Math.abs(o.y - b.y) <= 3); if (o) { o.fire = 0.15; notice(g, `🔥 The fire has spread to the ${BUILD[o.k].name.toLowerCase()}!`); } }
      }
      // Somebody notices on their own after a while; one pair of hands is rarely enough.
      if (g.freeWill && T.t > 10 && !g.villagers.some(v => v.act && v.act.type === 'douse')) sendDousers(g, lit[0], 1);
    },
    blight(T) {
      const bad = crops(g).filter(b => b.blight);
      if (!bad.length) return 'won';
      if (g.clock < T.until) return;
      for (const b of bad) { b.blight = false; b.food = 0; g.beautyDirty = true; if (!BUILD[b.k].orchard) collapse(g, b, 'was lost to the blight'); }
      return `The blight took ${bad.length} field${bad.length > 1 ? 's' : ''}.`;
    },
    raid(T, dt) {
      const at = foodStore(), tx = at.x + (at.w - 1) / 2, ty = at.y + (at.h - 1) / 2;
      for (const r of T.raiders) {
        const away = r.off || T.t > 75, gx = away ? tx + Math.cos(r.a) * 16 : tx + Math.cos(r.a) * 1.3, gy = away ? ty + Math.sin(r.a) * 16 : ty + Math.sin(r.a) * 1.3;
        const dx = gx - r.x, dy = gy - r.y, d = Math.hypot(dx, dy), sp = (away ? 4.5 : 1.5) * dt;
        r.tx = d > 0.1 ? 1 : null;
        if (d > sp) { r.x += dx / d * sp; r.y += dy / d * sp; r.dir = dx - dy > 0 ? 1 : -1; }
        else if (away) r.gone = true;
        else if ((r.bite += dt) >= 2.5) { r.bite = 0; const n = Math.min(3, Math.floor(g.res.food)); g.res.food -= n; T.eaten += n; if (n) record(g, 'out', 'food', n); }
      }
      T.raiders = T.raiders.filter(r => !r.gone);
      if (!T.raiders.length) return T.eaten > 30 + 5 * pop(g) ? `The raccoons are gone, and so is ${T.eaten} food.` : 'won';
    },
    toll(T) {
      if (T.paid) return 'won';
      if (g.clock < T.until) return;
      for (const r of ['wood', 'stone', 'gold', 'food']) { const n = Math.floor(g.res[r] * 0.5); g.res[r] -= n; if (n) record(g, 'out', r, n); }
      return 'The toll collector took half of everything.';
    },
    fever(T, dt) {
      const ill = g.villagers.filter(v => v.sick);
      if (!ill.length) return T.lost ? `The fever has passed. ${T.lost} left to be looked after elsewhere.` : 'won';
      for (const v of ill) {
        v.sick += dt / DAY;
        if (!v.nursed && g.rng() < dt * pressure(g) / 110) { const u = g.villagers.find(u => !u.sick && Math.hypot(u.x - v.x, u.y - v.y) < 1.6); if (u) { u.sick = 0.001; u.nursed = false; notice(g, `🤒 ${u.name} has caught the fever.`); } }
        if (v.nursed && !hasAction(v, 'recover')) v.nursed = false;
        if (v.sick > 1.2 && !v.nursed && !hasAction(v, 'leave')) { v.sick = 0; T.lost = (T.lost || 0) + 1; v.stack = []; v.queue = []; interrupt(g, v, action('leave', { pri: PRI.SLEEP + 1, src: 'schedule' })); }
      }
    },
    storm(T) {
      if (g.clock < T.until) return;
      let hit = 0, fell = 0;
      for (const b of g.buildings.filter(wears)) {
        const dmg = (0.22 + g.rng() * 0.2) * Math.min(1.5, pressure(g)) * (condOf(b) > 0.8 ? 0.5 : 1);
        b.cond = condOf(b) - dmg; if (b.cond < 0.5) hit++;
        if (b.cond <= 0) { fell++; collapse(g, b, 'blew down'); }
      }
      g.events.emit('thunder');
      return fell ? `The storm blew down ${fell} building${fell > 1 ? 's' : ''}.` : hit > g.buildings.filter(wears).length / 2 ? 'The storm left most of the village in a sorry state.' : 'won';
    },
    cold(T) {
      if (MEAL_HOURS.some(h => g.crossed.includes(h))) {
        const need = 2 * pop(g), burn = Math.min(need, Math.floor(g.res.wood)); g.res.wood -= burn; if (burn) record(g, 'out', 'wood', burn);
        if (burn < need) { T.short++; g.gloom = Math.min(0.4, (g.gloom || 0) + 0.12); for (const v of g.villagers) v.energy = Math.max(0, v.energy - 0.25); notice(g, '🥶 Not enough wood to keep warm!'); }
      }
      if (g.clock >= T.until) return T.short ? 'The cold snap is over. It was a miserable one.' : 'won';
    },
  };

  function begin() {
    const ids = Object.keys(TROUBLE).filter(id => id !== g.lastTrouble && TROUBLE[id].ok(g)); if (!ids.length) return;
    const id = g.rng.pick(ids), D = TROUBLE[id], T = g.trouble = { id, t: 0, until: D.days ? g.clock + D.days * DAY : 0 };
    start[id](T); g.lastTrouble = id;
    notice(g, `${D.icon} ${id === 'toll' ? `The toll collector wants ${T.n} ${ICON[T.res]}!` : D.name}`);
    g.events.emit('trouble', T);
  }
  return {
    begin,
    tick(dt) {
      const T = g.trouble;
      if (!T) {
        if (g.nextTrouble == null) g.nextTrouble = g.clock + (g.dawns ? 0.5 : FIRST_DAY) * DAY;
        const party = (g.festival && g.festival.phase !== 'planned') || (g.seasonal && g.seasonal.phase === 'on');
        if (g.clock >= g.nextTrouble && !party && hour(g) >= 6 && hour(g) < 21) { begin(); if (!g.trouble) g.nextTrouble = g.clock + 0.2 * DAY; }
        return;
      }
      T.t += dt;
      const r = run[T.id](T, dt); if (!r) return;
      g.trouble = null; g.nextTrouble = g.clock + gap(g) * (0.75 + 0.5 * g.rng()) * DAY;
      if (r === 'won') { const n = add(g, 'trouble', POINTS.beaten + POINTS.perDay * g.dawns); g.beaten = (g.beaten || 0) + 1; notice(g, `${TROUBLE[T.id].icon} You got through it! +${n}`); }
      else { add(g, 'trouble', POINTS.failed); g.gloom = Math.min(0.4, (g.gloom || 0) + 0.1); notice(g, `${TROUBLE[T.id].icon} ${r}`); }
      g.events.emit('troubleEnd', { id: T.id, won: r === 'won' });
    },
  };
}
