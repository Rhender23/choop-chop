// The things that shout for you: a bubble with a picture over every building and villager that needs something
// (core/attend.js decides which), bouncing gently, with a red ring when it is urgent. Bubbles keep the same size on
// screen however far out you zoom, so they are always easy to hit. Also what trouble looks like on the map: flames,
// blighted fields, raccoons, and a sky that says a storm is on its way.
import { iso } from './kit.js';

const TONE = { bad: ['#fff', '#d8402f'], warn: ['#fff8e6', '#e0a030'], good: ['#f3ffe9', '#6da04f'] };
export const BUBBLE = 19;   // radius in screen pixels

// Where a call's bubble sits on screen: over the roof, or over the villager's head.
export function bubbleAt(g, view, c, heightOf) {
  const { cam, W, H } = view, z = cam.z;
  let p, up;
  if (c.b) { p = iso(c.b.x + (c.b.w - 1) / 2, c.b.y + (c.b.h - 1) / 2); up = (heightOf(c.b, g.age) + 8) * z + BUBBLE + 6; }
  else { p = iso(c.v.x, c.v.y); up = 34 * z + BUBBLE; }
  return [(p[0] - cam.x) * z + W / 2, (p[1] - cam.y) * z + H / 2 - up];
}

export function createAttention(ctx, heightOf) {
  function bubble(x, y, icon, tone, T, seed, r = BUBBLE) {
    const [fill, line] = TONE[tone], bad = tone === 'bad', yy = y - Math.abs(Math.sin(T * (bad ? 5 : 3) + seed)) * (bad ? 7 : 4);
    if (bad) { const q = (T * 1.2 + seed * 0.1) % 1; ctx.globalAlpha = 1 - q; ctx.strokeStyle = line; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, yy, r + q * 14, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.fillStyle = 'rgba(30,20,10,.22)'; ctx.beginPath(); ctx.arc(x, yy + 2.5, r + 1, 0, 7); ctx.fill();
    ctx.fillStyle = fill; ctx.strokeStyle = line; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, yy, r, Math.PI * 0.64, Math.PI * 2.36); ctx.lineTo(x, yy + r + 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.font = `${Math.round(r * 1.05)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#4a3b2a';
    ctx.fillText(icon, x, yy + 1); ctx.textBaseline = 'alphabetic';
  }
  return {
    // On the map, in world space, before the night falls over it.
    ground(g, T) {
      for (const b of g.buildings) {
        if (!b.blight) continue;
        for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) {
          const [x, y] = iso(b.x + i, b.y + j); ctx.fillStyle = 'rgba(92,74,40,.55)'; ctx.beginPath(); ctx.ellipse(x, y, 24, 11, 0, 0, 7); ctx.fill();
          for (let k = 0; k < 4; k++) { ctx.fillStyle = '#7d9a3a'; ctx.beginPath(); ctx.arc(x + Math.sin(T * 1.5 + k * 2 + i) * 12, y - 4 + Math.cos(T * 1.1 + k * 3 + j) * 5, 2, 0, 7); ctx.fill(); }
        }
      }
    },
    flames(g, T) {
      for (const b of g.buildings) {
        if (!(b.fire > 0)) continue;
        const [x, y] = iso(b.x + (b.w - 1) / 2, b.y + (b.h - 1) / 2), h = heightOf(b, g.age), n = 4 + Math.round(b.fire * 8), wd = 13 * (b.w + b.h);
        for (let k = 0; k < 4; k++) { const q = (T * 0.4 + k / 4) % 1; ctx.fillStyle = `rgba(60,54,50,${0.32 * (1 - q)})`; ctx.beginPath(); ctx.arc(x + Math.sin(k * 5 + q * 4) * 12, y - h * 0.8 - q * 60, 7 + q * 15, 0, 7); ctx.fill(); }
        for (let k = 0; k < n; k++) {
          const fx = x + (((k * 37) % 100) / 100 - 0.5) * wd, fy = y - ((k * 53) % 100) / 100 * h * 0.8, s = (8 + 11 * b.fire) * (0.8 + 0.25 * Math.sin(T * 11 + k * 2.3));
          for (const [c, m] of [['#e2512a', 1], ['#f59a2e', 0.68], ['#ffe08a', 0.36]]) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(fx - s * 0.5 * m, fy); ctx.quadraticCurveTo(fx - s * 0.55 * m, fy - s * 0.8 * m, fx + Math.sin(T * 9 + k) * 2, fy - s * 1.7 * m); ctx.quadraticCurveTo(fx + s * 0.55 * m, fy - s * 0.8 * m, fx + s * 0.5 * m, fy); ctx.closePath(); ctx.fill(); }
        }
      }
    },
    // The weather over everything, in screen space.
    sky(g, view, T) {
      const Q = g.trouble; if (!Q || (Q.id !== 'storm' && Q.id !== 'cold')) return;
      const { W, H } = view;
      if (Q.id === 'cold') { ctx.fillStyle = 'rgba(150,190,235,.16)'; ctx.fillRect(0, 0, W, H); return; }
      const left = Math.max(0, Q.until - g.clock), near = Math.max(0.25, 1 - left / 200);
      ctx.fillStyle = `rgba(40,48,66,${0.34 * near})`; ctx.fillRect(0, 0, W, H);
      if (left < 90) { ctx.strokeStyle = 'rgba(205,222,240,.42)'; ctx.lineWidth = 1.2; ctx.beginPath(); for (let k = 0; k < 90; k++) { const x = (k * 97 + T * 260) % (W + 60) - 30, y = (k * 61 + T * 900) % (H + 40) - 20; ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 15); } ctx.stroke(); }
    },
    bubbles(g, view, list, T) {
      const order = { good: 0, warn: 1, bad: 2 };
      for (const c of [...list].sort((a, b) => order[a.tone] - order[b.tone])) {
        const [x, y] = bubbleAt(g, view, c, heightOf); if (x < -30 || y < -30 || x > view.W + 30 || y > view.H + 40) continue;
        bubble(x, y, c.icon, c.tone, T, (c.b || c.v).id);
      }
      if (g.trouble && g.trouble.id === 'raid') for (const r of g.trouble.raiders) { if (r.off) continue; const p = iso(r.x, r.y), z = view.cam.z; bubble((p[0] - view.cam.x) * z + view.W / 2, (p[1] - view.cam.y) * z + view.H / 2 - 24 * z - 14, '❗', 'bad', T, r.id, 12); }
    },
  };
}
