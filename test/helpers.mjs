// Shared by the checks. Nothing here is part of the game.
import { createGame } from '../js/core/game.js';
import { SEASON, DAY, RES } from '../js/core/config.js';
import { seasonNo, dayOfSeason, clockAt } from '../js/core/state.js';
import { SEASONAL, FESTIVAL_DAY } from '../js/core/seasons.js';

// A village with full stores, and one with trouble switched off so a check can look at one thing at a time.
export function stocked(seed = 8, n = 1000) { const g = createGame({ seed }); for (const r of RES) g.res[r] = n; return g; }
export const calm = g => { g.nextTrouble = 1e12; return g; };
// Keep a village going whatever happens to it.
export function carefree(g) { g.over = null; g.crisis = {}; for (const v of g.villagers) Object.assign(v, { full: 1, hyd: 1, fun: 1, mood: 1, sad: 0, missed: 0 }); for (const b of g.buildings) if (b.done) b.cond = 1; }
// Jump to just before the next seasonal festival.
export function skipToFestival(g) {
  const per = SEASON / DAY, sk = seasonNo(g), F = g.seasonal;
  const past = g.seasonalDone === sk || dayOfSeason(g) > FESTIVAL_DAY || (F && (F.phase === 'on' || F.phase === 'after'));
  const s = past ? sk + 1 : sk, def = SEASONAL[s % 4];
  g.clock = def.id === 'easter' ? clockAt(s * per + FESTIVAL_DAY - 1, 22.5) : clockAt(s * per + FESTIVAL_DAY, def.from - 0.5);
  g.tod = ((g.clock / DAY + 0.2) % 1 + 1) % 1; g.seasonal = null; g.xmasTree = null;
  return def.name;
}
