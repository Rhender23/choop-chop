// Balance runs: how long a village lasts with different players at the helm. Prints one line a run.
//   node test/bot.mjs [style] [seeds] [days]      style: idle (does nothing) | auto (Free build, no taps) | good (Free build, and answers the calls every few seconds) | casual (looks in every 25 seconds)
import { createGame, update } from '../js/core/game.js';
import { DAY } from '../js/core/config.js';
import { calls, answer } from '../js/core/attend.js';
import { shoo, payToll } from '../js/core/trouble.js';
import { train, holdFestival } from '../js/core/commands.js';
import { affordableFestival } from '../js/core/festival.js';
import { RATION_DAY } from '../js/core/config.js';
const [style = 'good', seeds = '3', days = '30', loud] = process.argv.slice(2);
for (let seed = 1; seed <= +seeds; seed++) {
  const g = createGame({ seed: seed * 101 }), log = [], track = [];
  if (style !== 'idle') g.freeBuild = true;
  g.events.on('troubleEnd', e => log.push(e.id + (e.won ? '✓' : '✗')));
  let t = 0, d0 = -1;
  while (g.clock < +days * DAY && !g.over) {
    update(g, 0.1); t += 0.1;
    if ((style === 'good' && t >= 4) || (style === 'casual' && t >= 25)) {
      t = 0;
      for (const c of calls(g).slice(0, 3)) answer(g, c);
      const T = g.trouble;
      if (T && T.id === 'raid') { const r = T.raiders.find(r => !r.off); if (r) shoo(g, r.id); const q = T.raiders.find(r => !r.off); if (q) shoo(g, q.id); }
      if (T && T.id === 'toll') payToll(g);
      if (g.res.food > RATION_DAY * (g.villagers.length + 1) * 2.5) train(g);
      if (affordableFestival(g) && g.vitals.fun < 0.45) holdFestival(g);
    }
    if (g.dawns !== d0) { d0 = g.dawns; const V = g.vitals; if (d0 % 3 === 0) track.push(`d${d0} p${g.villagers.length} F${Math.round(g.res.food)} W${Math.round(g.res.wood)} w${Math.round(g.res.water)} [${['food', 'happy', 'fun', 'quality'].map(k => Math.round(V[k] * 100)).join(' ')}] s${Math.round(100 * g.social)}`); }
  }
  console.log(`${style} seed ${seed}: ${g.over ? `fell on day ${g.over.day}: ${g.over.why}` : `standing on day ${g.dawns}`} · score ${g.score} · age ${g.age} · ${g.villagers.length} villagers · ${log.join(' ')}`);
  if (loud) console.log('   ' + track.join('\n   ') + '\n   ' + JSON.stringify(g.tally));
}
