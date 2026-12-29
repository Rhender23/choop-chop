// Entry point: wires the core simulation to the browser (drawing, input, menus, sound, saving).
import { SAVE_KEY, N, TH } from './core/config.js';
import { createGame, update } from './core/game.js';
import { serialize, deserialize } from './core/save.js';
import { createRenderer } from './ui/render.js';
import { createUI } from './ui/ui.js';
import { createInput } from './ui/input.js';
import { createAudio } from './ui/audio.js';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } },
};
const settings = Object.assign({ sound: true, volume: 0.7, speed: 1, hints: true, hintStep: 0 }, JSON.parse(store.get('choop-settings') || '{}'));
settings.persist = () => store.set('choop-settings', JSON.stringify({ sound: settings.sound, volume: settings.volume, speed: settings.speed, hints: settings.hints, hintStep: settings.hintStep }));

let game = null, loadedFrom = 'new';
function loadGame() {
  const s = store.get(SAVE_KEY);
  if (s) {
    try { loadedFrom = 'save'; return deserialize(s); }
    catch (e) {   // never lose a village: keep the save it could not read before a new one starts over it
      console.warn('Save could not be read', e);
      if (!store.get('choop-unread')) store.set('choop-unread', s);
    }
  }
  loadedFrom = 'new';
  return createGame({ seed: 1 + (Date.now() % 999983) });
}
game = loadGame();
const save = () => store.set(SAVE_KEY, serialize(game));

const canvas = document.getElementById('c');
const view = { W: 0, H: 0, dpr: 1, cam: { x: 0, y: N * TH / 2, z: 1 } };
function resize() {
  view.dpr = Math.min(window.devicePixelRatio || 1, 2.5); view.W = innerWidth; view.H = innerHeight;
  canvas.width = view.W * view.dpr; canvas.height = view.H * view.dpr;
  canvas.style.width = view.W + 'px'; canvas.style.height = view.H + 'px';
}
addEventListener('resize', resize); resize();
view.cam.z = view.W < 600 ? 0.85 : 1.1;
function lookHome() { const f = game.w.fire; view.cam.x = (f.x - f.y) * 32; view.cam.y = (f.x + f.y) * 16; }
lookHome();

const audio = createAudio();
audio.setOn(settings.sound); audio.setVolume(settings.volume);
const renderer = createRenderer(canvas);
const ui = createUI({
  getGame: () => game, view, settings, save, audio, heightOf: (b, age) => renderer.heightOf(b, age),
  newGame() {
    store.del(SAVE_KEY);
    game = createGame({ seed: 1 + (Date.now() % 999983) });
    audio.bind(game); ui.rebind(); lookHome(); save();
    ui.toast('A new village begins.');
  },
  // Save slots: the village as text, and swapping in a village from text (a slot, or an imported file).
  store, canvas, current: () => serialize(game),
  loadText(text) {
    const next = deserialize(text);   // throws on a bad file; the old village stays
    game = next; audio.bind(game); ui.rebind(); save();
  },
});
const input = createInput(canvas, view, ui);
audio.bind(game);
addEventListener('pointerdown', () => audio.start(), { once: true });

if (loadedFrom === 'save') setTimeout(() => ui.toast('Welcome back. Your village was restored.'), 400);

setInterval(save, 45000);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now); // first frame can arrive "before" start
  try {
    if (!ui.paused) for (let k = 0; k < settings.speed; k++) update(game, dt); // game speed: run the simulation more often, never in bigger steps
    input.tick(dt); ui.sync(); renderer.draw(game, view, ui, now);
  } catch (e) { console.error(e); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__choop = { get game() { return game; }, ui, view }; // handy for testing in the console
import('./core/state.js').then(st => { window.__choopAdd = (k, x, y) => st.completeBuilding(game, st.addBuilding(game, k, x, y, false)); });
