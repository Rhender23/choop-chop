// What keeps the village alive. Four vitals, each 0..1, and each one read off the villagers and buildings themselves:
//   food      how full everyone is, and how many days of meals are in store
//   happy     the average villager's mood (see mood() below)
//   fun       the average villager's fun: it fades, and only time off, good company and festivals bring it back
//   quality   the state of repair of the buildings, and how good the homes are for the Age
// A vital under its own line (at) starts a crisis clock. If the clock fills before the vital recovers, the village falls. It
// also falls when fewer than two villagers are left.
//
// Under the vitals:
//   buildings wear (b.cond, 1 new .. 0 fallen down); repairs cost wood. Under half they work slower, under a quarter
//     they hold half as much; at 0 they collapse.
//   food spoils every dawn, less with a granary. Fields are frozen and berry bushes bare in winter.
//   villagers who miss MISSED_LIMIT meals in a row leave, and so do those who stay miserable for a day.
import { BUILD, DAY, FESTIVAL, WAKE, N, PRI } from './config.js';
import { notice, removeBuilding, seasonIndex, storeOf } from './state.js';
import { action, interrupt, hasAction } from './villagers.js';
import { record } from './state.js';
import { registerAction, go } from './actions.js';
import { besideRect } from './world.js';
import { scoreDawn } from './score.js';
import { RATION_DAY } from './config.js';

export const VITALS = [
  { k: 'food', icon: '🍎', name: 'Food', at: 0.42, fell: 'The village starved.', low: 'The village is starving' },
  { k: 'happy', icon: '🙂', name: 'Happiness', at: 0.38, fell: 'Nobody could bear it here any longer.', low: 'The village is miserable' },
  { k: 'fun', icon: '🎈', name: 'Fun', at: 0.24, fell: 'Everyone died of boredom, more or less, and moved to the city.', low: 'The village is bored stiff' },
  { k: 'quality', icon: '🏚️', name: 'Quality', at: 0.36, fell: 'The village fell to bits around everyone\'s ears.', low: 'The village is falling apart',
    bareFell: 'With nowhere to live, everyone gave up and went home.', bareLow: 'Everyone is sleeping rough. They need homes' },
];
export const CRISIS = { days: 1, heal: 0.5 };   // under its line for `days` in all and it is over; the clock runs back at half speed
export const MISSED_LIMIT = 5;          // meals missed in a row (three a day) before a villager leaves
export const SAD = { at: 0.2, days: 1 };
export const WEAR_DAYS = 9;            // days for a neglected building to go from new to rubble
export const SPOIL = { bare: 0.3, granary: 0.12 };
export const EXPECT = [0, 1, 3, 5];     // the home level villagers expect, by Age

// How the pressure builds: 1 on the first day, 2 by day 16, 2.5 at most.
export const pressure = g => 1 + Math.min(1.5, g.dawns / 16);

// Fun per second at each kind of time off, and how much of it that place can ever give. The same place twice running
// gives half as much, so a village needs more than a campfire.
const FUN = {
  fire: [1 / 80, 0.55], learn: [1 / 90, 0.55], read: [1 / 80, 0.7], church: [1 / 90, 0.6], bathe: [1 / 60, 0.75], play: [1 / 45, 0.85],
  music: [1 / 40, 0.9], tavern: [1 / 45, 0.9], theater: [1 / 35, 1],
};
const PARTY = new Set(['festival', 'egghunt', 'swim', 'trick', 'carol']);
const FADE_DAYS = 2.5;                  // days for a full measure of fun to fade away

export const wears = b => { const d = BUILD[b.k]; return b.done && !d.decor && !d.crop && !d.fixed && !d.walk; };
export const condOf = b => b.cond ?? 1;
export const repairCost = b => { const c = BUILD[b.k].cost || {}; return Math.max(2, Math.round(((c.wood || 0) + (c.stone || 0)) * 0.25 * (1 - condOf(b)))); };
const clamp01 = x => Math.max(0, Math.min(1, x));
const avg = (list, f) => (list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : 0);

export function homeQuality(g, v) {
  const b = v.homeId && g.bmap.get(v.homeId);
  if (!b || !b.done || !BUILD[b.k].home) return 0;
  const lvl = b.k === 'house' ? b.lvl || 0 : 1 + (b.lvl || 0);
  return clamp01(0.5 + 0.14 * (lvl - EXPECT[g.age])) * condOf(b);
}
// Where a villager's mood is heading: what they have, less how badly their worst need is doing, less gloom and fever.
export function moodTarget(g, v) {
  const fed = Math.min(1, v.full / 0.6), drunk = Math.min(1, v.hyd / 0.6), social = v.social ?? 0.4, home = homeQuality(g, v);
  const worst = Math.min(fed, drunk, social / 0.6, v.fun / 0.5);
  return clamp01(0.3 * fed + 0.1 * drunk + 0.2 * social + 0.25 * v.fun + 0.25 * home - 0.3 * (1 - Math.min(1, worst / 0.6)) - (g.gloom || 0) - (v.sick ? 0.2 : 0));
}

export function measure(g) {
  const vs = g.villagers, days = g.res.food / Math.max(1, RATION_DAY * vs.length), built = g.buildings.filter(wears);
  return {
    food: clamp01(0.65 * avg(vs, v => v.full) + 0.35 * Math.min(1, days / 2.5)),
    happy: avg(vs, v => v.mood),
    fun: avg(vs, v => v.fun),
    // Before anything is built there is nothing to fall apart: a couple of days' grace, then sleeping rough counts.
    quality: built.length ? clamp01(0.6 * avg(built, condOf) + 0.8 * avg(vs, v => homeQuality(g, v))) : clamp01(0.75 - 0.17 * g.clock / DAY),
  };
}

export function createVitals(g) {
  let t = 0;
  // Mending: walk over, pay the wood, work a while, good as new.
  registerAction('repair', (g, v, a, dt) => {
    const b = g.bmap.get(a.b);
    if (!b || !wears(b) || condOf(b) > 0.97) return 1;
    if (a.phase === 'start') { a.phase = 'go'; a.tries = 0; }
    if (a.phase === 'go') {
      const s = go(g, v, a, (x, y) => besideRect(x, y, b.x, b.y, b.w, b.h));
      if (s === 'fail') return 2;
      if (s !== 'arrived') return 0;
      const wood = repairCost(b);
      if (g.res.wood < wood) { v.why = `Waiting for ${wood} wood to mend the ${BUILD[b.k].name.toLowerCase()}.`; return 2; }
      g.res.wood -= wood; record(g, 'out', 'wood', wood); a.phase = 'work'; a.t = 0; a.dur = 4 + 8 * (1 - condOf(b));
    }
    a.t += dt;
    if (a.t < a.dur) return 0;
    b.cond = 1; g.events.emit('repaired', b);
    return 1;
  });
  g.events.on('built', b => { b.cond = 1; });
  g.events.on('festivalEnd', () => { g.gloom = 0; });
  g.events.on('seasonalEnd', () => { g.gloom = 0; });

  function leave(v, why, say) {
    if (hasAction(v, 'leave')) return;
    v.act = null; v.stack = []; v.queue = []; v.path = []; v.inside = false; v.job = null; v.role = null; v.duty = null;
    interrupt(g, v, action('leave', { pri: PRI.SLEEP + 1, src: 'schedule', why }));
    notice(g, say);
  }
  function dawn() {
    const granary = g.buildings.some(b => b.k === 'granary' && b.done && condOf(b) > 0.25);
    const lost = Math.floor(g.res.food * (granary ? SPOIL.granary : SPOIL.bare));
    if (lost > 0) { g.res.food -= lost; record(g, 'out', 'food', lost); g.spoiled = lost; if (lost >= 10 && !g.tipsSeen.spoil) { g.tipsSeen.spoil = true; notice(g, `${lost} food spoiled overnight. A granary keeps far more of it.`); } }
    scoreDawn(g);
  }
  function step(dt) {
    const press = pressure(g), d = dt / DAY;
    g.gloom = Math.max(0, (g.gloom || 0) - 0.2 * d);
    for (const v of g.villagers) {
      const a = v.act, key = a && (a.type === 'sit' && a.phase === 'wait' ? a.key : null), f = key && FUN[key], asleep = a && a.type === 'sleep' && a.phase === 'sleep';
      if (a && PARTY.has(a.type)) v.fun = Math.min(1, v.fun + dt / 70);
      else if (f) {
        if (v.funAt !== key) { v.funBefore = v.funAt; v.funAt = key; v.funN = 0; }
        const stale = (v.funN = (v.funN || 0) + dt) > 45 ? 0.5 : 1;   // the novelty wears off
        if (v.fun < f[1]) v.fun = Math.min(f[1], v.fun + f[0] * stale * dt);
      } else if (!asleep) v.fun = Math.max(0, v.fun - d * press / FADE_DAYS);
      v.mood += (moodTarget(g, v) - v.mood) * Math.min(1, d * 2.5);
      v.sad = v.mood < SAD.at ? (v.sad || 0) + d : Math.max(0, (v.sad || 0) - d);
      if ((v.missed || 0) >= MISSED_LIMIT) leave(v, 'Leaving to find food elsewhere.', `${v.name} has gone hungry too long and is leaving.`);
      else if (v.sad >= SAD.days) leave(v, 'Leaving: it was no fun here.', `${v.name} has had enough and is leaving.`);
    }
    for (const b of g.buildings) {
      if (!wears(b)) continue;
      const busy = BUILD[b.k].craft && g.villagers.some(v => v.job === b.id) ? 1.4 : 1;
      b.cond = condOf(b) - d * press * busy / WEAR_DAYS;
      if (b.cond <= 0) collapse(g, b);
    }
    const V = g.vitals = measure(g);
    for (const x of VITALS) {
      const bare = x.bareLow && !g.buildings.some(b => wears(b) && BUILD[b.k].home), low = V[x.k] < x.at, was = g.crisis[x.k] || 0;
      if (low && was === 0) { notice(g, `${x.icon} ${bare ? x.bareLow : x.low}! Put it right within a day, or the village falls.`); g.events.emit('crisis', x.k); }
      g.crisis[x.k] = low ? was + d / CRISIS.days : Math.max(0, was - d * CRISIS.heal / CRISIS.days);
      if (g.crisis[x.k] >= 1) return fall(bare ? x.bareFell : x.fell);
    }
    if (g.villagers.length < 2) fall(g.villagers.length ? 'One villager cannot keep a village going.' : 'Everybody left.');
  }
  function fall(why) {
    if (g.over) return;
    g.over = { why, day: g.dawns, pop: g.villagers.length, age: g.age, score: g.score };
    g.events.emit('over', g.over);
  }
  g.vitals = measure(g);
  return {
    tick(dt) {
      if (g.crossed.includes(WAKE)) dawn();
      t += dt; if (t < 0.5) return;
      step(t); t = 0;
    },
  };
}

// A building gives way (worn out, or burned down): whoever was inside is out, and nothing comes back.
export function collapse(g, b, how = 'fell down') {
  for (const v of g.villagers) { if (v.act && (v.act.bed === b.id || v.act.b === b.id || v.act.tavern === b.id)) { v.inside = false; v.act = null; v.path = []; } if (v.job === b.id) { v.job = null; v.role = null; } if (v.homeId === b.id) v.homeId = null; }
  removeBuilding(g, b);
  g.gloom = Math.min(0.4, (g.gloom || 0) + 0.08);
  notice(g, `The ${BUILD[b.k].name.toLowerCase()} ${how}!`);
  g.events.emit('collapsed', b);
}
export const frozen = g => seasonIndex(g) === 3;
