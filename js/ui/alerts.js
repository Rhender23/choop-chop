// The strip under the top bar and the buttons down the right side: how the village is doing, and what is shouting for you.
//   vitals   four gauges with their danger line marked; a gauge in crisis flashes and counts down to the end
//   score    tap it for where the points came from
//   trouble  the event going on now, with the time left; tap for what to do about it
//   calls    one button for each kind of urgent thing, with how many; tap to jump to the next one
// Also the card when the village falls.
import { VITALS, CRISIS } from '../core/vitals.js';
import { TROUBLE, payToll } from '../core/trouble.js';
import { PARTS, POINTS } from '../core/score.js';
import { DAY, AGES, ICON, RES_NAME } from '../core/config.js';
import { el, buzz } from './dom.js';
import { openPlay } from './play/overlay.js';

const BEST = 'choop-best';
export const clockText = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const ADVICE = {
  food: 'Meals are being missed, or the stores are nearly bare. More fields, fishers and berry pickers. A granary slows the rot. Nothing grows in winter.',
  happy: 'Mood follows full bellies, company, fun and a decent home. The worst of them drags the rest down.',
  fun: 'Work is dull, and the same campfire every night soon is too. Send people for a break, build a playground, tavern or bandstand, or hold a festival.',
  quality: 'Buildings wear out and homes fall behind the Age. Mend what shows a 🔧 and improve the homes.',
};
const TYPE = { fire: 'on fire', blight: 'blighted', repair: 'to mend', site: 'waiting for a builder', sick: 'sick', hungry: 'hungry', thirsty: 'thirsty', sad: 'fed up', bored: 'bored' };

export function createAlerts({ ui, g, store, say, center, audio, newGame, settings }) {
  const gauge = {}, bar = el('div', { id: 'vitals' });
  for (const V of VITALS) {
    const fill = el('i'), mark = el('u'), time = el('small'), b = el('button', { className: 'vt' }, [el('span', { textContent: V.icon }), el('em', {}, [fill, mark]), time]);
    mark.style.left = V.at * 100 + '%'; b.setAttribute('aria-label', V.name); b.onclick = () => { buzz(6); explain(V); };
    gauge[V.k] = { b, fill, time }; bar.append(b);
  }
  const scoreN = el('b', { textContent: '0' }), scoreB = el('button', { id: 'score' }, ['🏆 ', scoreN]); scoreB.onclick = () => { buzz(6); scoreCard(); };
  scoreB.setAttribute('aria-label', 'Score'); bar.append(scoreB);
  const side = el('div', { id: 'alerts' }), chip = el('button', { className: 'al trouble', hidden: true }, [el('span'), el('small')]); chip.onclick = () => { buzz(6); troubleCard(); };
  side.append(chip); document.body.append(bar, side);

  const best = () => { try { return JSON.parse(store.get(BEST) || 'null'); } catch (e) { return null; } };
  const pct = x => Math.round(100 * x) + '%';

  function explain(V) {
    const G = g(), c = G.crisis[V.k] || 0, o = openPlay({ title: `${V.icon} ${V.name}: ${pct(G.vitals[V.k])}`, ui });
    o.body.append(el('p', { className: 'play-text', textContent: ADVICE[V.k] }), el('p', { className: 'play-text' + (c > 0 ? ' danger' : ''), textContent: c > 0 && G.vitals[V.k] < V.at ? `Below ${pct(V.at)}. The village falls in ${clockText((1 - c) * CRISIS.days * DAY)} unless this comes up.` : `Keep it above ${pct(V.at)}. Below that, you have a day to put it right.` }));
  }
  const rows = tally => el('div', { className: 'tally' }, Object.entries(PARTS).filter(([k]) => tally[k]).map(([k, name]) => el('div', {}, [el('span', { textContent: name }), el('b', { textContent: tally[k].toLocaleString() })])));
  function scoreCard() {
    const G = g(), b = best(), o = openPlay({ title: `🏆 ${G.score.toLocaleString()} points`, sub: b ? `Best so far: ${b.score.toLocaleString()} (day ${b.day})` : null, ui });
    o.body.append(rows(G.tally), el('p', { className: 'play-text', textContent: `Every morning pays by how many live here and how happy they are. Beating trouble pays ${POINTS.beaten} and up. Losing people or buildings costs you.` }));
  }
  function troubleCard() {
    const G = g(), T = G.trouble; if (!T || ui.modal) return;
    const D = TROUBLE[T.id], was = ui.paused; ui.paused = true;   // time to read it
    const o = openPlay({ title: `${D.icon} ${D.name}`, ui, onClose: () => { ui.paused = was; } });
    o.body.append(el('p', { className: 'play-text', textContent: T.id === 'toll' ? `They want ${T.n} ${RES_NAME[T.res].toLowerCase()} ${ICON[T.res]}. ${D.how}` : D.how }));
    if (T.until) o.body.append(el('p', { className: 'play-text danger', textContent: `Time left: ${clockText(T.until - G.clock)}` }));
    const go = el('button', { className: 'pbtn primary', textContent: T.id === 'toll' ? `Pay ${T.n} ${ICON[T.res]}` : 'On it!' });
    go.onclick = () => { if (T.id === 'toll') { const r = payToll(G); if (!r.ok) { say(r.reason); return; } } else jump(null); o.close(); };
    o.body.append(go);
  }
  // Jump to the next thing of a kind (or whatever the trouble is).
  const turn = {};
  function jump(type) {
    const G = g(), T = G.trouble;
    if (!type) { if (T && T.id === 'raid') { const r = T.raiders.find(r => !r.off); if (r) center(r.x, r.y); return; } type = { fire: 'fire', blight: 'blight', fever: 'sick', storm: 'repair' }[T && T.id]; }
    const list = ui.calls.filter(c => c.type === type); if (!list.length) return;
    const c = list[turn[type] = ((turn[type] ?? -1) + 1) % list.length], o = c.b || c.v; center(o.x, o.y);
  }

  let btns = new Map(), over = null;
  function tray() {
    const by = new Map();
    const own = { fire: 'fire', blight: 'blight', fever: 'sick' }[(g().trouble || {}).id];   // the trouble button already stands for these
    for (const c of ui.calls) if (c.tone !== 'good' && c.type !== own) { const e = by.get(c.type) || { n: 0, icon: c.icon, bad: false }; e.n++; e.bad = e.bad || c.tone === 'bad'; by.set(c.type, e); }
    for (const [k, b] of btns) if (!by.has(k)) { b.remove(); btns.delete(k); }
    for (const [k, e] of by) {
      let b = btns.get(k);
      if (!b) { b = el('button', { className: 'al' }, [el('span', { textContent: e.icon }), el('small')]); b.onclick = () => { buzz(6); jump(k); }; btns.set(k, b); side.append(b); }
      b.classList.toggle('bad', e.bad); const n = String(e.n); if (b.lastChild.textContent !== n) { b.lastChild.textContent = n; b.setAttribute('aria-label', `${n} ${TYPE[k] || k}`); }
    }
  }
  function sync() {
    const G = g();
    for (const V of VITALS) {
      const { b, fill, time } = gauge[V.k], x = G.vitals[V.k], c = G.crisis[V.k] || 0, low = x < V.at, w = pct(x);
      if (fill.style.width !== w) fill.style.width = w;
      b.classList.toggle('low', low); b.classList.toggle('near', !low && x < V.at + 0.1);
      const t = low ? clockText((1 - c) * CRISIS.days * DAY) : ''; if (time.textContent !== t) time.textContent = t;
    }
    const s = G.score.toLocaleString(); if (scoreN.textContent !== s) scoreN.textContent = s;
    const T = G.trouble; chip.hidden = !T;
    if (T) {
      const t = T.until ? clockText(T.until - G.clock) : T.id === 'raid' ? `×${T.raiders.filter(r => !r.off).length}` : '!';
      if (chip.firstChild.textContent !== TROUBLE[T.id].icon) { chip.firstChild.textContent = TROUBLE[T.id].icon; chip.setAttribute('aria-label', TROUBLE[T.id].name); }
      if (chip.lastChild.textContent !== t) chip.lastChild.textContent = t;
      // The first time each kind turns up, its card opens by itself and the game waits.
      if (!G.tipsSeen['trouble-' + T.id] && !ui.modal && !ui.place && !document.body.classList.contains('sheet-open')) { G.tipsSeen['trouble-' + T.id] = true; troubleCard(); }
    }
    tray();
    if (G.over && over !== G) fallen(G);
    if (!G.over && over) { over = null; }
  }

  function fallen(G) {
    over = G; ui.modal = true; audio && audio.sfx && audio.sfx('fall');
    document.querySelectorAll('.play').forEach(x => x.remove());
    const b = best(), record = !b || G.score > b.score; if (record) store.set(BEST, JSON.stringify({ score: G.score, day: G.over.day }));
    const again = el('button', { className: 'pbtn primary', textContent: 'Start again' });
    const card = el('div', { className: 'play-card over', role: 'dialog' }, [
      el('b', { className: 'over-t', textContent: 'The village has fallen' }), el('p', { className: 'play-text', textContent: G.over.why }),
      el('div', { className: 'over-s', textContent: G.score.toLocaleString() }), el('small', { textContent: record ? '🏆 Your best yet!' : `Best: ${b.score.toLocaleString()}` }),
      el('p', { className: 'play-text', textContent: `${G.over.day} day${G.over.day === 1 ? '' : 's'} · ${AGES[G.over.age].name} Age · ${G.beaten} trouble${G.beaten === 1 ? '' : 's'} beaten` }), rows(G.tally), again]);
    const root = el('div', { className: 'play fallen' }, [card]); document.body.append(root);
    again.onclick = () => { root.remove(); ui.modal = false; ui.paused = false; over = null; newGame(); };
  }
  return { sync, scoreCard, best };
}
