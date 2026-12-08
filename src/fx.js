'use strict';
// Visual effects. Everything luminous is drawn additively onto a separate glow
// layer, which the renderer blurs and adds back for bloom.
// Angles are screen-space radians (y points down). Times are in 60 Hz frames.

const SPR = {};
(() => {
  for (const k in COL) {
    const s = 128, cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, `rgba(${COL[k]},1)`);
    g.addColorStop(0.22, `rgba(${COL[k]},0.5)`);
    g.addColorStop(0.55, `rgba(${COL[k]},0.12)`);
    g.addColorStop(1, `rgba(${COL[k]},0)`);
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    SPR[k] = cv;
  }
})();

const FIRE = ['hot', 'yellow', 'orange', 'orange', 'red', 'red', 'crimson'];
const HOT = ['white', 'hot', 'yellow', 'orange'];

const FX = {
  sparks: [], embers: [], arcs: [], rings: [], lines: [], lights: [], bolts: [],
  ghosts: [], dust: [], glints: [], beams: [], trails: [],
  flash: 0, flashCol: 'white', dim: 0, dimHold: 0,
  trauma: 0, kickX: 0, kickY: 0,
  impact: null,

  reset() {
    for (const k of ['sparks', 'embers', 'arcs', 'rings', 'lines', 'lights', 'bolts', 'ghosts', 'dust', 'glints', 'beams'])
      this[k].length = 0;
    for (const t of this.trails) t.pts.length = 0;
    this.flash = 0; this.trauma = 0; this.kickX = this.kickY = 0; this.impact = null;
  },

  // ---- primitives -------------------------------------------------------

  spark(x, y, ang, speed, o = {}) {
    this.sparks.push({
      x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      life: 0, max: o.life || rand(10, 22), len: o.len || 2.2, w: o.w || 2,
      col: o.col || 'orange', grav: o.grav === undefined ? 0.25 : o.grav, drag: o.drag || 0.92,
    });
  },
  sparkBurst(x, y, ang, spread, n, s0, s1, o = {}) {
    for (let i = 0; i < n; i++) {
      this.spark(x, y, ang + rand(-spread, spread), rand(s0, s1),
        Object.assign({ col: pick(o.cols || FIRE), w: rand(1.2, 3) }, o));
    }
  },
  ember(x, y, vx, vy, o = {}) {
    this.embers.push({
      x, y, vx, vy, life: 0, max: o.life || rand(30, 70), r: o.r || rand(3, 8),
      col: o.col || pick(FIRE), rise: o.rise === undefined ? 0.05 : o.rise, seed: rand(TAU),
    });
  },
  emberBurst(x, y, n, speed, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), s = rand(speed * 0.2, speed);
      this.ember(x + rand(-10, 10), y + rand(-10, 10), Math.cos(a) * s, Math.sin(a) * s - rand(0, 2), o);
    }
  },
  // A crescent that sweeps from angle a0 to a1 around (x, y).
  arc(x, y, r, a0, a1, o = {}) {
    this.arcs.push({
      x, y, r, a0, a1, w: o.w || 22, sy: o.sy || 1, rot: o.rot || 0,
      col: o.col || 'red', life: 0, max: o.life || 12, follow: o.follow || null,
      ox: 0, oy: 0, core: o.core === undefined ? 0.45 : o.core, grow: o.grow || 0,
    });
    const a = this.arcs[this.arcs.length - 1];
    if (a.follow) { a.ox = x - a.follow.x; a.oy = y - a.follow.y; }
    return a;
  },
  ring(x, y, r0, r1, o = {}) {
    this.rings.push({
      x, y, r0, r1, w: o.w || 8, sy: o.sy || 1, rot: o.rot || 0,
      col: o.col || 'hot', life: 0, max: o.life || 16,
    });
  },
  line(x, y, ang, d0, d1, len, o = {}) {
    this.lines.push({ x, y, ang, d0, d1, len, w: o.w || 5, col: o.col || 'white', life: 0, max: o.life || 12 });
  },
  lineBurst(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = o.ang === undefined ? rand(TAU) : o.ang + rand(-o.spread, o.spread);
      const d0 = rand(o.d0 || 30, (o.d0 || 30) * 2.2);
      this.line(x, y, a, d0, d0 + rand(60, 220) * (o.scale || 1), rand(50, 190) * (o.scale || 1),
        { w: rand(2, 7), col: pick(o.cols || ['white', 'hot', 'red']), life: rand(8, 16) });
    }
  },
  light(x, y, r, col, life, alpha = 0.6) {
    this.lights.push({ x, y, r, col, life: 0, max: life, a: alpha });
  },
  glint(x, y, size, o = {}) {
    this.glints.push({ x, y, size, rot: o.rot === undefined ? rand(TAU) : o.rot, col: o.col || 'white', life: 0, max: o.life || 9 });
  },
  bolt(x0, y0, x1, y1, o = {}) {
    const pts = [[x0, y0]];
    const n = 7, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len, jag = o.jag || len * 0.16;
    for (let i = 1; i < n; i++) {
      const t = i / n, j = rand(-jag, jag);
      pts.push([x0 + dx * t + nx * j, y0 + dy * t + ny * j]);
    }
    pts.push([x1, y1]);
    this.bolts.push({ pts, col: o.col || 'red', w: o.w || 3, life: 0, max: o.life || 7 });
  },
  boltBurst(x, y, n, r0, r1, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(TAU), a2 = a + rand(-0.5, 0.5);
      const d0 = rand(r0 * 0.2, r0), d1 = rand(r0, r1);
      this.bolt(x + Math.cos(a) * d0, y + Math.sin(a) * d0, x + Math.cos(a2) * d1, y + Math.sin(a2) * d1, o);
    }
  },
  ghost(f, col, life = 10) {
    this.ghosts.push({ x: f.x, y: f.y, rot: f.rot, lean: f.lean, sx: f.sx, sy: f.sy, hw: f.hw, h: f.h, col, life: 0, max: life });
  },
  puff(x, y, vx, vy, r, o = {}) {
    this.dust.push({ x, y, vx, vy, r, life: 0, max: o.life || rand(18, 30), a: o.a || 0.22 });
  },
  beam(x, y, ang, len, w, o = {}) {
    this.beams.push({ x, y, ang, len, w, life: 0, max: o.life || 30, cols: o.cols || ['red', 'orange', 'hot', 'white'] });
  },
  newTrail(o = {}) {
    const t = { pts: [], maxAge: o.maxAge || 16, col: o.col || 'red', core: o.core || 'hot', head: null };
    this.trails.push(t);
    return t;
  },
  trailPoint(t, x, y, w) { t.pts.push({ x, y, w, age: 0 }); if (t.pts.length > 60) t.pts.shift(); },

  shake(amount, ang) {
    this.trauma = Math.min(1.4, this.trauma + amount);
    if (ang !== undefined) { this.kickX += Math.cos(ang) * amount * 26; this.kickY += Math.sin(ang) * amount * 26; }
  },
  flashScreen(a, col = 'white') { if (a > this.flash) { this.flash = a; this.flashCol = col; } },

  // ---- recipes ----------------------------------------------------------

  jumpDust(x, y, air) {
    if (air) {
      this.ring(x, y, 8, 46, { sy: 0.28, w: 5, col: 'white', life: 12 });
      for (let i = 0; i < 4; i++) this.puff(x + rand(-14, 14), y, rand(-1, 1), rand(0.5, 2), rand(7, 12));
    } else {
      for (let i = 0; i < 6; i++) this.puff(x + rand(-12, 12), y - 3, rand(-2.2, 2.2), rand(-0.9, 0), rand(8, 15));
    }
  },
  landDust(x, y, speed) {
    const n = clamp((speed / 3) | 0, 2, 9);
    for (let i = 0; i < n; i++) {
      const s = randSign();
      this.puff(x + s * rand(4, 18), y - 3, s * rand(1, 2.6 + speed * 0.12), rand(-0.7, 0), rand(8, 14 + speed * 0.4));
    }
  },
  dashStart(x, y, dir, grounded) {
    for (let i = 0; i < 5; i++) this.puff(x - dir * rand(0, 20), y - (grounded ? 4 : 40) + rand(-8, 8), -dir * rand(1, 4), rand(-0.6, 0.4), rand(8, 15));
    this.lineBurst(x, y - 46, 5, { ang: dir > 0 ? Math.PI : 0, spread: 0.12, d0: 10, scale: 0.8, cols: ['white', 'red'] });
  },

  // Swing effects play on the first active frame, hit or miss.
  swing(p, m, charge) {
    const f = p.facing, cy = p.y - 50;
    const A = a => (f > 0 ? a : Math.PI - a);          // mirror an angle for facing
    switch (m.name) {
      case 'jab1':
        this.arc(p.x + f * 20, cy - 4, 68, A(-1.1), A(0.8), { w: 19, col: 'red', life: 9, follow: p, sy: 0.55, rot: f * -0.15 });
        break;
      case 'jab2':
        this.arc(p.x + f * 22, cy + 4, 70, A(1.05), A(-0.85), { w: 19, col: 'orange', life: 9, follow: p, sy: 0.55, rot: f * 0.2 });
        break;
      case 'jab3':
        this.arc(p.x + f * 16, cy - 6, 78, A(1.25), A(-1.15), { w: 22, col: 'red', life: 11, follow: p, sy: 0.8 });
        this.sparkBurst(p.x + f * 60, cy, A(-0.5), 0.5, 5, 5, 11);
        break;
      case 'launcher': {
        // Rising flame crescent, low in front to straight overhead.
        this.arc(p.x + f * 6, p.y - 44, 104, A(1.15), A(-1.75), { w: 40, col: 'orange', life: 17, follow: p, grow: 26 });
        this.arc(p.x + f * 6, p.y - 44, 88, A(1.0), A(-1.6), { w: 20, col: 'red', life: 20, follow: p, grow: 34, core: 0 });
        for (let i = 0; i < 12; i++) {
          const a = A(lerp(0.9, -1.6, Math.random()));
          this.ember(p.x + f * 6 + Math.cos(a) * 100, p.y - 44 + Math.sin(a) * 100, Math.cos(a) * rand(0, 3), -rand(1, 5), { life: rand(18, 40) });
        }
        this.light(p.x + f * 40, p.y - 80, 190, 'orange', 14, 0.45);
        for (let i = 0; i < 4; i++) this.puff(p.x + rand(-16, 16), p.y - 3, rand(-2.5, 2.5), rand(-1, 0), rand(9, 15));
        break;
      }
      case 'smash': {
        const s = 1 + charge * 0.45;
        this.arc(p.x + f * 10, cy, 122 * s, A(-1.45), A(1.25), { w: 46 * s, col: 'red', life: 15, follow: p, sy: 0.62, rot: f * -0.12 });
        this.arc(p.x + f * 10, cy, 100 * s, A(-1.2), A(1.1), { w: 24 * s, col: 'crimson', life: 19, follow: p, sy: 0.62, rot: f * -0.12, core: 0, grow: 20 });
        this.sparkBurst(p.x + f * 80, cy, A(0), 0.9, 12 + (charge * 12 | 0), 6, 18 * s, { cols: ['hot', 'orange', 'red'] });
        this.lineBurst(p.x, cy, 6, { ang: A(Math.PI), spread: 0.18, d0: 20, cols: ['white', 'red'] });
        this.light(p.x + f * 70, cy, 240 * s, 'red', 16, 0.5);
        for (let i = 0; i < 6; i++) this.puff(p.x - f * rand(0, 30), p.y - 3, -f * rand(1, 5), rand(-1, 0), rand(10, 18));
        break;
      }
      case 'nair':
        this.arc(p.x, cy, 80, 0.3, 0.3 + f * TAU * 0.92, { w: 22, col: 'orange', life: 13, follow: p });
        this.arc(p.x, cy, 66, 3.2, 3.2 + f * TAU * 0.92, { w: 13, col: 'red', life: 15, follow: p, core: 0.2 });
        break;
      case 'uair':
        this.arc(p.x + f * 4, p.y - 70, 92, A(0.25), A(-2.6), { w: 28, col: 'orange', life: 12, follow: p });
        this.sparkBurst(p.x, p.y - 150, -Math.PI / 2, 0.7, 5, 4, 10);
        break;
    }
  },

  chargeTick(p, c) {
    const cx = p.x, cy = p.y - 48;
    const a = rand(TAU), d = rand(60, 150);
    // Motes converge on the fighter while a smash is charging.
    this.embers.push({
      x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, vx: -Math.cos(a) * d / 12, vy: -Math.sin(a) * d / 12,
      life: 0, max: 11, r: rand(3, 6), col: pick(['red', 'orange', 'hot']), rise: 0, seed: rand(TAU), nodrag: true,
    });
    if (c > 0.3 && Math.random() < c * 0.6) {
      const b = rand(TAU);
      this.bolt(cx + Math.cos(b) * 14, cy + Math.sin(b) * 30, cx + Math.cos(b) * rand(50, 100), cy + Math.sin(b) * rand(50, 100),
        { col: c > 0.9 ? 'hot' : 'red', w: 2, life: 4 });
    }
    this.light(cx, cy, 70 + c * 120, c >= 1 ? 'hot' : 'red', 3, 0.25 + c * 0.3);
    if (c >= 1 && !p.chargeFlashed) {
      p.chargeFlashed = true;
      this.ring(cx, cy, 20, 130, { col: 'hot', w: 6, life: 12 });
      this.glint(cx, cy, 90, { rot: 0 });
    }
  },

  // Hit effects. `ang` is the launch direction, `power` 0..3.
  hit(x, y, ang, power, m) {
    const back = ang + Math.PI;
    if (power === 0) {
      this.glint(x, y, 66);
      this.arc(x, y, 38, ang - 1.4 + rand(-0.5, 0.5), ang + 1.4 + rand(-0.5, 0.5), { w: 12, col: 'orange', life: 7 });
      this.sparkBurst(x, y, ang, 0.8, 11, 6, 16, { cols: ['white', 'hot', 'orange'] });
      this.ring(x, y, 6, 52, { w: 6, life: 9, col: 'hot' });
      this.light(x, y, 110, 'orange', 8, 0.55);
      this.shake(0.14, ang);
      return;
    }
    if (power === 1) {
      this.glint(x, y, 70);
      this.arc(x, y, 50, ang - 1.5, ang + 1.5, { w: 16, col: 'red', life: 9 });
      this.sparkBurst(x, y, ang, 0.8, 14, 6, 17, { cols: ['white', 'hot', 'orange', 'red'] });
      this.emberBurst(x, y, 6, 4);
      this.ring(x, y, 8, 66, { w: 7, life: 11, col: 'hot' });
      this.light(x, y, 130, 'red', 10, 0.55);
      this.shake(0.24, ang);
      return;
    }
    if (power === 2) {
      this.glint(x, y, 110);
      this.arc(x, y, 70, ang - 1.7, ang + 1.7, { w: 26, col: 'orange', life: 11 });
      this.sparkBurst(x, y, ang, 0.6, 22, 8, 24, { cols: ['white', 'hot', 'yellow', 'orange', 'red'] });
      this.sparkBurst(x, y, back, 1.2, 8, 3, 9);
      this.emberBurst(x, y, 16, 6);
      this.ring(x, y, 10, 100, { w: 10, life: 13, col: 'hot' });
      this.ring(x, y, 6, 60, { w: 5, life: 9, col: 'white' });
      this.lineBurst(x, y, 9, { ang, spread: 0.3, d0: 30, cols: ['white', 'hot', 'orange'] });
      this.light(x, y, 210, 'orange', 14, 0.6);
      this.flashScreen(0.1, 'orange');
      this.shake(0.42, ang);
      if (m && m.name === 'dive') this.ring(x, y, 10, 90, { w: 8, life: 12, col: 'red', sy: 0.4 });
      return;
    }
    // power 3: a smash that connects but does not kill
    this.glint(x, y, 170, { rot: 0.4 });
    this.arc(x, y, 96, ang - 1.8, ang + 1.8, { w: 38, col: 'red', life: 13 });
    this.arc(x, y, 70, back - 1.2, back + 1.2, { w: 18, col: 'crimson', life: 15, core: 0 });
    this.sparkBurst(x, y, ang, 0.55, 34, 10, 30, { cols: ['white', 'hot', 'yellow', 'orange', 'red'] });
    this.sparkBurst(x, y, 0, Math.PI, 14, 4, 13, { cols: ['red', 'crimson'] });
    this.emberBurst(x, y, 26, 8);
    this.ring(x, y, 12, 170, { w: 14, life: 16, col: 'hot' });
    this.ring(x, y, 8, 110, { w: 7, life: 12, col: 'red', rot: ang, sy: 0.45 });
    this.lineBurst(x, y, 16, { ang, spread: 0.42, d0: 40, scale: 1.3, cols: ['white', 'hot', 'red'] });
    this.boltBurst(x, y, 4, 30, 150, { col: 'red' });
    this.light(x, y, 330, 'red', 20, 0.7);
    this.flashScreen(0.22, 'hot');
    this.shake(0.7, ang);
  },

  // A killing blow: black-and-white impact frames first, then the effects hold
  // and crackle during the freeze, and killRelease fires when time resumes.
  killImpact(x, y, ang, frames) {
    const mk = () => {
      const spikes = [];
      const n = 34;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rand(-0.06, 0.06);
        let d = Math.cos(a - ang);                       // 1 along the launch line, -1 behind it
        let out = rand(95, 190) + Math.pow(Math.max(0, d), 6) * rand(260, 620) + Math.pow(Math.max(0, -d), 8) * rand(120, 300);
        spikes.push({ a, inner: rand(52, 84), out });
      }
      const shards = [];
      for (let i = 0; i < 20; i++) {
        const a = Math.random() < 0.55 ? ang + rand(-0.5, 0.5) : rand(TAU);
        shards.push({ a, d: rand(170, 520), len: rand(26, 130), w: rand(3, 13) });
      }
      return { spikes, shards };
    };
    this.impact = { x, y, ang, t: 0, max: frames, shapes: [mk(), mk(), mk()] };
  },
  killHold(x, y, ang) {
    // called every frame of the freeze after the impact frames end
    if (Math.random() < 0.7) this.boltBurst(x, y, 1, 30, rand(120, 260), { col: pick(['red', 'hot', 'pink']), life: 4, w: rand(2, 4) });
    if (Math.random() < 0.6) this.spark(x, y, rand(TAU), rand(4, 16), { col: pick(HOT), life: rand(8, 16), grav: 0 });
    this.light(x, y, rand(200, 280), 'red', 3, 0.45);
    this.light(x, y, rand(60, 110), 'hot', 3, 0.7);
  },
  // `k` scales the burst: 1 for a wave-ending kill, about half for a kill mid-fight.
  killRelease(x, y, ang, k = 1) {
    const back = ang + Math.PI, n = v => Math.max(1, Math.round(v * k));
    this.glint(x, y, 260 * k, { rot: ang, life: 14 });
    this.arc(x, y, 130 * k, ang - 1.9, ang + 1.9, { w: 52 * k, col: 'red', life: 18 });
    this.arc(x, y, 90 * k, back - 1.5, back + 1.5, { w: 26 * k, col: 'crimson', life: 20, core: 0.1 });
    this.sparkBurst(x, y, ang, 0.4, n(60), 12, 46 * (0.6 + 0.4 * k), { cols: ['white', 'hot', 'yellow', 'orange', 'red'], life: 26 });
    this.sparkBurst(x, y, 0, Math.PI, n(30), 5, 20, { cols: ['red', 'crimson', 'pink', 'teal'] });
    this.emberBurst(x, y, n(46), 11, { life: 70 });
    this.ring(x, y, 16, 300 * k, { w: 22 * k, life: 22, col: 'hot' });
    this.ring(x, y, 10, 210 * k, { w: 12, life: 16, col: 'red', rot: ang, sy: 0.4 });
    this.lineBurst(x, y, n(30), { ang, spread: 0.32, d0: 50, scale: 2 * k, cols: ['white', 'hot', 'red', 'teal'] });
    this.boltBurst(x, y, n(8), 40, 280 * k, { col: 'red', life: 9, w: 4 });
    this.light(x, y, 520 * k, 'red', 34, 0.8);
    if (k >= 1) {
      this.ring(x, y, 10, 150, { w: 6, life: 26, col: 'teal', rot: ang + 0.5, sy: 0.3 });
      this.lineBurst(x, y, 12, { d0: 60, scale: 1, cols: ['white', 'red'] });
      this.beam(x, y, ang, 900, 60, { life: 16 });
      this.light(x, y, 220, 'hot', 14, 0.6);
    }
    this.flashScreen(0.45 * k, 'hot');
    this.shake(1.2 * k, ang);
  },

  groundBounce(x, y, speed) {
    const s = clamp(speed / 14, 0.5, 1.6);
    this.ring(x, y, 12, 120 * s, { sy: 0.24, w: 9, col: 'hot', life: 14 });
    this.ring(x, y, 8, 70 * s, { sy: 0.24, w: 5, col: 'red', life: 18 });
    this.sparkBurst(x, y, -Math.PI / 2, 1.3, (10 * s) | 0, 4, 14 * s, { cols: ['hot', 'orange', 'red'] });
    this.landDust(x, y, speed * 1.4);
    this.light(x, y, 150 * s, 'orange', 10, 0.45);
    this.shake(0.22 * s, Math.PI / 2);
  },
  wallBounce(x, y, dir, speed) {
    const s = clamp(speed / 14, 0.5, 1.5);
    this.ring(x, y, 10, 90 * s, { sy: 1, rot: 0, w: 8, col: 'hot', life: 12 });
    this.sparkBurst(x, y, dir > 0 ? 0 : Math.PI, 1.2, 10, 4, 13 * s);
    this.shake(0.2 * s, dir > 0 ? Math.PI : 0);
  },
  diveLand(x, y) {
    this.ring(x, y, 16, 190, { sy: 0.22, w: 13, col: 'hot', life: 16 });
    this.ring(x, y, 10, 120, { sy: 0.22, w: 7, col: 'red', life: 22 });
    for (let i = 0; i < 16; i++) {
      const s = randSign();
      this.spark(x + s * rand(0, 50), y, -Math.PI / 2 + s * rand(0.1, 1.1), rand(6, 20), { col: pick(FIRE), life: rand(12, 24), w: rand(1.5, 3) });
    }
    this.emberBurst(x, y - 10, 14, 5);
    for (let i = 0; i < 10; i++) { const s = randSign(); this.puff(x + s * rand(0, 30), y - 4, s * rand(2, 7), rand(-1.4, 0), rand(12, 22)); }
    this.lineBurst(x, y, 7, { ang: -Math.PI / 2, spread: 0.9, d0: 20, scale: 0.9, cols: ['hot', 'orange'] });
    this.light(x, y - 10, 260, 'orange', 16, 0.6);
    this.flashScreen(0.08, 'orange');
    this.shake(0.5, Math.PI / 2);
  },
  // The column of light when someone crosses a blast line. `k` scales it down for
  // kills mid-fight; the player's own KO uses cold colours.
  koBlast(x, y, ang, k = 1, isPlayer = false) {
    const n = v => Math.max(1, Math.round(v * k));
    const cols = isPlayer ? ['violet', 'blue', 'cyan', 'white', 'white'] : ['crimson', 'red', 'orange', 'hot', 'white'];
    this.beam(x, y, ang, 1500 * (0.6 + 0.4 * k), 150 * k, { life: 30 + 14 * k, cols });
    if (k >= 1) {
      this.beam(x, y, ang + 0.05, 1300, 60, { life: 34, cols: ['teal', 'white'] });
      this.beam(x, y, ang - 0.06, 1200, 46, { life: 30, cols: ['pink', 'white'] });
    }
    this.sparkBurst(x, y, ang, 0.5, n(90), 8, 50, { cols: isPlayer ? ['white', 'cyan', 'blue', 'purple'] : ['white', 'hot', 'yellow', 'orange', 'red', 'teal', 'pink'], life: 34, grav: 0.08 });
    this.emberBurst(x + Math.cos(ang) * 120, y + Math.sin(ang) * 120, n(50), 14, { life: 80, col: isPlayer ? 'cyan' : undefined });
    for (let i = 0; i < (k >= 1 ? 4 : 2); i++) {
      const d = 90 + i * 120;
      this.ring(x + Math.cos(ang) * d, y + Math.sin(ang) * d, 20, (190 - i * 26) * k, { rot: ang, sy: 0.32, w: 12 - i * 2, col: isPlayer ? 'cyan' : (i % 2 ? 'red' : 'hot'), life: 20 + i * 5 });
    }
    this.lineBurst(x, y, n(34), { ang, spread: 0.5, d0: 60, scale: 2.6 * k, cols: isPlayer ? ['white', 'cyan', 'blue'] : ['white', 'hot', 'red', 'teal'] });
    this.light(x + Math.cos(ang) * 200, y + Math.sin(ang) * 200, 720 * k, isPlayer ? 'blue' : 'red', 44, 0.8);
    this.flashScreen(0.55 * k, isPlayer ? 'cyan' : 'hot');
    this.shake(1.3 * k, ang);
  },
  respawn(x, y, col = 'blue') {
    this.ring(x, y - 46, 120, 10, { w: 4, col, life: 18 });
    this.ring(x, y - 46, 10, 90, { w: 6, col: 'white', life: 14 });
    this.light(x, y - 46, 200, col, 18, 0.5);
    for (let i = 0; i < 10; i++) this.ember(x + rand(-30, 30), y - rand(0, 90), rand(-1, 1), rand(-2, 0), { col: pick([col, 'white']), life: rand(20, 40) });
  },

  // ---- enemies ----------------------------------------------------------

  // Called every frame while an enemy is about to drop in at (x, groundY).
  spawnMark(x, y, t, col) {
    if (t % 8 === 0) this.ring(x, y - 2, 70, 8, { sy: 0.28, w: 4, col, life: 12 });
    if (t % 3 === 0) this.spark(x + rand(-26, 26), y - rand(0, 300), Math.PI / 2, rand(6, 14), { col, grav: 0, life: 10, w: 2, len: 3 });
    this.light(x, y - 10, 110, col, 3, 0.35);
    if (t === 1) {
      this.ring(x, y - 300, 10, 80, { w: 6, col: 'white', life: 12 });
      this.light(x, y - 300, 200, col, 12, 0.6);
    }
  },
  // The warning flash when an enemy commits to an attack.
  telegraph(e) {
    const col = e.T.glow, y = e.y - e.h - 22;
    this.glint(e.x, y, e.type === 'brute' ? 78 : 50, { rot: 0, col, life: 14 });
    this.ring(e.x, e.y - e.h / 2, e.h * 0.9, 12, { w: 4, col, life: Math.min(22, e.T.atk.windup) });
    this.light(e.x, e.y - e.h / 2, e.h * 1.5, col, 12, 0.4);
  },
  enemySwing(e) {
    const f = e.facing, cy = e.y - 50, A = a => (f > 0 ? a : Math.PI - a);
    this.arc(e.x + f * 16, cy, 84, A(-1.2), A(1.15), { w: 24, col: 'blue', life: 11, follow: e, sy: 0.7 });
    this.arc(e.x + f * 16, cy, 70, A(-1.0), A(1.0), { w: 12, col: 'cyan', life: 13, follow: e, sy: 0.7, core: 0 });
    this.sparkBurst(e.x + f * 60, cy, A(0), 0.6, 5, 4, 10, { cols: ['white', 'cyan', 'blue'] });
  },
  bruteSlam(e, reach) {
    const x = e.x, y = e.y;
    this.ring(x, y, 20, reach, { sy: 0.24, w: 16, col: 'purple', life: 16 });
    this.ring(x, y, 12, reach * 0.7, { sy: 0.24, w: 8, col: 'white', life: 12 });
    this.ring(x, y, 10, reach * 1.1, { sy: 0.24, w: 6, col: 'violet', life: 22 });
    for (let i = 0; i < 22; i++) {
      const s = randSign(), d = rand(0, reach);
      this.spark(x + s * d, y, -Math.PI / 2 + s * rand(0, 0.5), rand(6, 22) * (1 - d / reach * 0.6), { col: pick(['white', 'purple', 'violet', 'pink']), life: rand(12, 24), w: rand(1.5, 3.5) });
    }
    for (let i = 0; i < 12; i++) { const s = randSign(); this.puff(x + s * rand(0, reach * 0.8), y - 4, s * rand(2, 7), rand(-1.6, 0), rand(12, 24)); }
    this.lineBurst(x, y, 10, { ang: -Math.PI / 2, spread: 1.1, d0: 20, scale: 1, cols: ['white', 'purple'] });
    this.light(x, y - 10, reach * 1.9, 'purple', 18, 0.65);
    this.flashScreen(0.07, 'purple');
    this.shake(0.55, Math.PI / 2);
  },
  // The player takes a hit: cold colours so it never reads as one of their own.
  playerHit(x, y, ang, kb, col = 'blue') {
    const k = clamp(kb / 12, 0.5, 1.6);
    this.glint(x, y, 90 * k, { col });
    this.arc(x, y, 56 * k, ang - 1.6, ang + 1.6, { w: 20 * k, col, life: 11 });
    this.sparkBurst(x, y, ang, 0.8, Math.round(16 * k), 6, 20 * k, { cols: ['white', 'cyan', col] });
    this.ring(x, y, 8, 90 * k, { w: 9, life: 12, col: 'white' });
    this.lineBurst(x, y, Math.round(8 * k), { ang, spread: 0.4, d0: 30, cols: ['white', col] });
    this.light(x, y, 200 * k, col, 14, 0.6);
    this.flashScreen(0.1 * k, col);
    this.shake(0.4 * k, ang);
  },
  armorHit(x, y, dir) {
    this.glint(x, y, 40, { col: 'purple', life: 7 });
    this.ring(x, y, 6, 34, { w: 4, life: 7, col: 'white' });
    this.sparkBurst(x, y, dir > 0 ? Math.PI : 0, 0.9, 6, 4, 11, { cols: ['white', 'purple'], life: 10 });
    this.shake(0.08);
  },
  chainMark(x, y) {
    this.ring(x, y, 10, 120, { w: 10, life: 14, col: 'teal' });
    this.glint(x, y, 120, { col: 'teal', life: 11 });
    this.sparkBurst(x, y, 0, Math.PI, 12, 5, 16, { cols: ['white', 'teal', 'hot'] });
  },
  dodge(p) {
    if (p.dodgeFx) return;
    p.dodgeFx = true;
    this.ring(p.x, p.y - 46, 20, 90, { w: 4, life: 12, col: 'white' });
    this.ghost(p, 'white', 14);
  },
  heal(x, y) {
    this.ring(x, y, 90, 12, { w: 5, life: 20, col: 'green' });
    this.light(x, y, 180, 'green', 24, 0.5);
    for (let i = 0; i < 16; i++) this.ember(x + rand(-36, 36), y + rand(-10, 50), rand(-0.6, 0.6), -rand(1, 3.5), { col: pick(['green', 'white']), life: rand(26, 50), rise: 0.08 });
  },

  // ---- the spell --------------------------------------------------------

  // The circle opens under the caster and the room goes dark.
  spellStart(p) {
    const x = p.x, y = p.y - 50;
    this.dimHold = 20;
    this.ring(x, p.y - 4, 40, 230, { sy: 0.26, w: 7, col: 'violet', life: 26 });
    this.ring(x, p.y - 4, 20, 170, { sy: 0.26, w: 4, col: 'cyan', life: 22 });
    this.ring(x, y, 320, 30, { w: 5, col: 'purple', life: 14 });
    this.glint(x, y, 170, { col: 'cyan', life: 12, rot: 0 });
    this.light(x, y, 300, 'violet', 30, 0.7);
    this.flashScreen(0.22, 'violet');
    for (let i = 0; i < 18; i++) { const a = rand(TAU); this.line(x, y, a, rand(300, 460), rand(30, 70), rand(60, 150), { w: rand(2, 5), col: pick(['violet', 'cyan', 'white']), life: rand(9, 15) }); }
  },
  // Power gathers: motes and lines fall inward while the circle tightens.
  spellCharge(p, t) {
    const x = p.x, y = p.y - 50;
    this.light(x, y, 150 + t * 120, 'violet', 3, 0.3 + t * 0.4);
    this.light(x, y, 50 + t * 40, 'cyan', 3, 0.5 + t * 0.4);
    for (let i = 0; i < 2; i++) { const a = rand(TAU), d = rand(120, 240); this.spark(x + Math.cos(a) * d, y + Math.sin(a) * d, a + Math.PI, d / 9, { col: pick(['cyan', 'white', 'purple']), grav: 0, life: 9, w: 2.5, drag: 1 }); }
    if (Math.random() < 0.6) { const a = rand(TAU); this.line(x, y, a, rand(180, 280), 30, rand(40, 110), { w: rand(2, 4), col: pick(['violet', 'cyan']), life: 8 }); }
    if (Math.random() < 0.35) this.bolt(x + rand(-60, 60), y + rand(-70, 60), x + rand(-18, 18), y + rand(-18, 18), { col: 'cyan', w: 2.5, life: 5 });
    if (Math.random() < 0.5) this.ember(x + rand(-90, 90), p.y, rand(-0.5, 0.5), -rand(2, 5), { col: pick(['violet', 'cyan', 'purple']), life: rand(16, 30), r: rand(2, 5) });
  },
  // The cut: one line across the room that stays open until it bursts.
  spellCut(R) {
    const ang = R.dir > 0 ? 0 : Math.PI, x1 = R.x + R.dir * R.len;
    this.dimHold = 40;
    this.flashScreen(0.6, 'white');
    this.shake(0.55, ang);
    this.beam(R.x - R.dir * 40, R.y, ang, R.len + 60, 46, { life: 13, cols: ['violet', 'purple', 'cyan', 'white'] });
    this.beam(R.x - R.dir * 60, R.y, ang, R.len + 90, 7, { life: 34, cols: ['violet', 'cyan', 'white'] });
    this.arc(R.x, R.y, 150, -1.25, 1.25, { col: 'cyan', w: 46, rot: ang, life: 13, grow: 3 });
    this.arc(R.x, R.y, 108, -1.05, 1.05, { col: 'white', w: 20, rot: ang, life: 10, grow: 2 });
    this.glint(R.x + R.dir * 30, R.y, 240, { col: 'white', life: 11, rot: 0 });
    this.glint(x1, R.y, 150, { col: 'cyan', life: 12 });
    this.ring(R.x, R.y, 30, 260, { w: 9, col: 'cyan', life: 14 });
    for (let d = 60; d < R.len; d += 70) {
      const x = R.x + R.dir * d;
      this.sparkBurst(x, R.y, -Math.PI / 2, 1.3, 3, 3, 11, { cols: ['cyan', 'white', 'purple'], grav: 0.05 });
      this.sparkBurst(x, R.y, Math.PI / 2, 1.3, 2, 3, 9, { cols: ['cyan', 'white', 'purple'], grav: 0.05 });
      this.light(x, R.y, 110, 'violet', 30, 0.35);
    }
  },
  // A slash drawn through a held target.
  spellMark(x, y, small) {
    const a = rand(-0.9, 0.9) + (Math.random() < 0.5 ? 0 : Math.PI);
    this.line(x, y, a, -150, -60, small ? 170 : 240, { w: small ? 3.5 : 6, col: 'white', life: 7 });
    this.line(x, y, a, -150, -60, small ? 170 : 240, { w: small ? 8 : 12, col: 'cyan', life: 9 });
    this.glint(x, y, small ? 70 : 120, { col: 'white', life: 7 });
    this.sparkBurst(x, y, a, 0.5, small ? 3 : 7, 5, 15, { cols: ['cyan', 'white', 'purple'], grav: 0.05 });
    if (!small) { this.ring(x, y, 10, 90, { w: 6, col: 'cyan', life: 10 }); this.light(x, y, 160, 'cyan', 12, 0.6); }
  },
  // The burst at one target.
  spellBurst(x, y, k) {
    this.ring(x, y, 20, 300 * k, { w: 16, col: 'white', life: 16 });
    this.ring(x, y, 10, 210 * k, { w: 10, col: 'cyan', life: 20 });
    this.ring(x, y, 10, 150 * k, { w: 8, col: 'violet', life: 26 });
    this.lineBurst(x, y, 16, { cols: ['white', 'cyan', 'violet'], scale: 1.4 * k, d0: 30 });
    this.boltBurst(x, y, 9, 40, 280 * k, { col: 'cyan', w: 3, life: 8 });
    this.sparkBurst(x, y, 0, Math.PI, 26, 6, 24, { cols: ['cyan', 'white', 'purple', 'violet'], grav: 0.1 });
    this.emberBurst(x, y, 16, 9, { col: 'violet' });
    this.emberBurst(x, y, 10, 7, { col: 'cyan' });
    this.light(x, y, 420 * k, 'cyan', 22, 0.9);
    this.glint(x, y, 300 * k, { col: 'white', life: 12 });
  },
  // The whole line lets go.
  spellRelease(R, hits) {
    const ang = R.dir > 0 ? 0 : Math.PI;
    this.dimHold = hits ? 8 : 0;
    this.flashScreen(hits ? 0.75 : 0.4, 'white');
    this.shake(hits ? 0.85 : 0.4, ang);
    this.beam(R.x - R.dir * 40, R.y, ang, R.len + 80, 90, { life: 16, cols: ['violet', 'purple', 'cyan', 'white'] });
    for (let d = 40; d < R.len; d += 90) {
      const x = R.x + R.dir * d;
      this.ring(x, R.y, 10, rand(90, 150), { w: 7, col: pick(['cyan', 'violet']), life: rand(12, 18) });
      this.sparkBurst(x, R.y, -Math.PI / 2, 1.5, 5, 5, 17, { cols: ['cyan', 'white', 'purple'], grav: 0.12 });
      this.ember(x, R.y, rand(-2, 2), -rand(2, 6), { col: pick(['violet', 'cyan']), life: rand(24, 46) });
      if (Math.random() < 0.6) this.bolt(x, R.y - rand(60, 170), x + rand(-40, 40), R.y + rand(40, 110), { col: 'cyan', w: 3, life: 7 });
    }
  },
  manaGet(x, y) {
    this.ring(x, y, 46, 8, { w: 5, col: 'cyan', life: 9 });
    this.light(x, y, 110, 'cyan', 10, 0.6);
    this.sparkBurst(x, y, -Math.PI / 2, 1.2, 5, 2, 7, { cols: ['cyan', 'white'], grav: -0.05 });
  },

  // ---- tower ------------------------------------------------------------

  wallKick(x, y, dir) {
    this.ring(x, y, 6, 54, { rot: 0, sx: 0.3, w: 6, col: 'white', life: 9 });
    this.sparkBurst(x, y, dir > 0 ? 0 : Math.PI, 0.9, 7, 3, 10, { cols: ['white', 'hot'] });
    for (let i = 0; i < 3; i++) this.puff(x, y + rand(-20, 20), dir * rand(0.5, 2), rand(-1, 1), rand(8, 14));
  },
  wallSlide(x, y, dir) {
    this.puff(x, y, dir * rand(0.2, 0.8), -rand(0.3, 1), rand(5, 9), { a: 0.25 });
    if (Math.random() < 0.5) this.spark(x, y, -Math.PI / 2 + dir * 0.4, rand(1, 3), { col: 'white', grav: 0.1, life: 8 });
  },

  // A launched body meets a wall, floor or ceiling. `ang` points away from the surface.
  splat(x, y, ang, s, col = 'hot') {
    const k = clamp(s / 11, 0.6, 1.5);
    this.ring(x, y, 10, 110 * k, { rot: ang, sy: 0.3, w: 10, col, life: 13 });
    this.ring(x, y, 6, 60 * k, { rot: ang, sy: 0.3, w: 5, col: 'white', life: 10 });
    this.sparkBurst(x, y, ang, 1.25, Math.round(14 * k), 5, 17 * k, { cols: ['white', 'hot', 'orange', col] });
    this.lineBurst(x, y, Math.round(5 * k), { ang, spread: 1.1, d0: 16, scale: 0.6 * k, cols: ['white', col] });
    for (let i = 0; i < 5; i++) this.puff(x + rand(-14, 14), y + rand(-14, 14), Math.cos(ang) * rand(1, 4) + rand(-1, 1), Math.sin(ang) * rand(1, 4) + rand(-1, 1), rand(10, 20));
    this.light(x, y, 190 * k, col === 'blue' ? 'blue' : 'orange', 11, 0.5);
    this.shake(0.26 * k, ang + Math.PI);
  },
  ceilBounce(x, y, speed) {
    const s = clamp(speed / 14, 0.5, 1.5);
    this.ring(x, y, 12, 100 * s, { sy: 0.24, w: 8, col: 'hot', life: 12 });
    this.sparkBurst(x, y, Math.PI / 2, 1.2, (9 * s) | 0, 4, 12 * s, { cols: ['hot', 'orange', 'white'] });
    for (let i = 0; i < 5; i++) this.puff(x + rand(-30, 30), y + 6, rand(-2, 2), rand(0.5, 2.5), rand(8, 16));
    this.shake(0.2 * s, -Math.PI / 2);
  },
  alert(e) {
    const y = e.y - e.h - 26;
    this.glint(e.x, y, 44, { rot: 0, col: 'white', life: 12 });
    this.line(e.x, y - 34, Math.PI / 2, 0, 0, 22, { w: 5, col: e.T.glow || 'white', life: 16 });
    this.light(e.x, y, 90, e.T.glow || 'white', 10, 0.4);
  },
  propBreak(x, y, kind) {
    const cols = kind === 'candle' ? ['hot', 'yellow', 'orange', 'white'] : ['white', 'hot', 'blue'];
    this.sparkBurst(x, y, -Math.PI / 2, 1.5, 10, 3, 11, { cols });
    this.ring(x, y, 6, 46, { w: 5, col: 'hot', life: 9 });
    for (let i = 0; i < 4; i++) this.puff(x + rand(-8, 8), y + rand(-6, 10), rand(-2, 2), rand(-2, 0), rand(8, 14));
    if (kind === 'candle') this.emberBurst(x, y - 10, 6, 3, { life: 30 });
    this.light(x, y, 110, 'orange', 8, 0.4);
  },
  lockBreak(x, y, col) {
    this.sparkBurst(x, y, 0, Math.PI, 9, 4, 15, { cols: ['white', 'hot', col] });
    for (let i = 0; i < 4; i++) this.puff(x + rand(-24, 24), y + rand(-24, 24), rand(-3, 3), rand(-3, 1), rand(14, 26), { a: 0.3 });
    this.ring(x, y, 10, 70, { w: 6, col, life: 12 });
    this.light(x, y, 150, col, 12, 0.5);
  },
  gateSlam(x, y) {
    this.sparkBurst(x, y, 0, Math.PI, 5, 3, 10, { cols: ['red', 'crimson', 'white'] });
    this.light(x, y, 130, 'red', 14, 0.5);
  },
  pickup(x, y, col, k = 1) {
    this.ring(x, y, 12, 150 * k, { w: 9, col, life: 20 });
    this.ring(x, y, 150 * k, 10, { w: 4, col: 'white', life: 16 });
    this.glint(x, y, 150 * k, { col: 'white', life: 14 });
    this.sparkBurst(x, y, -Math.PI / 2, Math.PI, Math.round(26 * k), 4, 16 * k, { cols: ['white', col], grav: 0.06, life: 30 });
    for (let i = 0; i < 14 * k; i++) this.ember(x + rand(-40, 40), y + rand(-30, 40), rand(-1, 1), -rand(1, 3), { col: pick([col, 'white']), life: rand(30, 60), rise: 0.06 });
    this.light(x, y, 320 * k, col, 26, 0.6);
  },
  bossSwing(e) {
    const f = e.facing, cy = e.y - 76, A = a => (f > 0 ? a : Math.PI - a), col = e.T.glow;
    this.arc(e.x + f * 30, cy, 190, A(-1.25), A(1.2), { w: 46, col, life: 13, follow: e, sy: 0.6 });
    this.arc(e.x + f * 30, cy, 160, A(-1.05), A(1.0), { w: 20, col: 'white', life: 15, follow: e, sy: 0.6, core: 0 });
    this.sparkBurst(e.x + f * 150, cy, A(0), 0.7, 12, 5, 16, { cols: ['white', col] });
    this.light(e.x + f * 120, cy, 300, col, 12, 0.5);
    this.shake(0.25);
  },
  dazed(e) {
    const a = G.frame * 0.2 + e.id;
    this.glint(e.x + Math.cos(a) * e.hw * 1.2, e.y - e.h - 18 + Math.sin(a * 2) * 6, 30, { col: 'yellow', life: 8 });
  },
  guardBreak(x, y) {
    this.ring(x, y, 20, 260, { w: 16, col: 'white', life: 18 });
    this.ring(x, y, 10, 170, { w: 8, col: 'yellow', life: 22 });
    this.glint(x, y, 260, { col: 'white', life: 14 });
    this.sparkBurst(x, y, 0, Math.PI, 40, 6, 26, { cols: ['white', 'yellow', 'hot'] });
    this.lineBurst(x, y, 16, { d0: 40, scale: 1.4, cols: ['white', 'yellow'] });
    this.boltBurst(x, y, 5, 60, 240, { col: 'yellow', w: 3, life: 9 });
    this.light(x, y, 500, 'yellow', 20, 0.7);
    this.flashScreen(0.3, 'white');
    this.shake(0.8);
  },

  // ---- update -----------------------------------------------------------

  update(dt) {
    const age = (list, fn) => {
      let j = 0;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        o.life += dt;
        if (o.life < o.max) { if (fn) fn(o); list[j++] = o; }
      }
      list.length = j;
    };
    age(this.sparks, s => {
      const d = Math.pow(s.drag, dt);
      s.vx *= d; s.vy = s.vy * d + s.grav * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    });
    age(this.embers, e => {
      if (!e.nodrag) { const d = Math.pow(0.93, dt); e.vx *= d; e.vy = e.vy * d - e.rise * dt; }
      e.x += (e.vx + (e.nodrag ? 0 : Math.sin(e.seed + e.life * 0.15) * 0.4)) * dt;
      e.y += e.vy * dt;
    });
    age(this.arcs, a => { if (a.follow) { a.x = a.follow.x + a.ox; a.y = a.follow.y + a.oy; } });
    age(this.rings); age(this.lines); age(this.lights); age(this.bolts); age(this.ghosts); age(this.glints); age(this.beams);
    age(this.dust, p => {
      p.vx *= Math.pow(0.9, dt); p.vy *= Math.pow(0.9, dt);
      p.x += p.vx * dt; p.y += (p.vy - 0.12) * dt;
    });
    for (const t of this.trails) {
      let j = 0;
      for (let i = 0; i < t.pts.length; i++) { const p = t.pts[i]; p.age += dt; if (p.age < t.maxAge) t.pts[j++] = p; }
      t.pts.length = j;
    }
    if (this.dimHold > 0) this.dimHold -= dt;
    this.dim = lerp(this.dim, this.dimHold > 0 ? 1 : 0, 1 - Math.pow(this.dimHold > 0 ? 0.7 : 0.86, dt));
    if (this.dim < 0.004) this.dim = 0;
    this.flash *= Math.pow(0.8, dt);
    if (this.flash < 0.004) this.flash = 0;
    this.trauma = Math.max(0, this.trauma - 0.035 * dt);
    const k = Math.pow(0.78, dt);
    this.kickX *= k; this.kickY *= k;
  },

  // ---- drawing ----------------------------------------------------------

  // Dust is the one effect that is not luminous; it goes on the scene layer.
  drawDust(c) {
    for (const p of this.dust) {
      const t = p.life / p.max;
      c.globalAlpha = p.a * (1 - t);
      c.fillStyle = '#9a9aa6';
      c.beginPath(); c.arc(p.x, p.y, p.r * (0.6 + t * 0.9), 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
  },

  // Expects an additive ('lighter') context already in world space.
  drawGlow(c) {
    const blob = (x, y, r, col, a) => { c.globalAlpha = a; c.drawImage(SPR[col], x - r, y - r, r * 2, r * 2); };

    for (const l of this.lights) {
      const t = l.life / l.max;
      blob(l.x, l.y, l.r * (0.8 + t * 0.3), l.col, l.a * (1 - t) * (1 - t));
    }

    for (const b of this.beams) {
      const t = b.life / b.max, fade = 1 - t * t;
      c.save(); c.translate(b.x, b.y); c.rotate(b.ang);
      const n = b.cols.length;
      for (let i = 0; i < n; i++) {
        const k = 1 - i / n;
        const w = b.w * k * (1 - t * 0.7) * (0.85 + Math.random() * 0.3);
        const len = b.len * (0.25 + 0.75 * easeOut(Math.min(1, t * 4)));
        c.globalAlpha = fade * (0.35 + 0.65 * (i / (n - 1 || 1)));
        c.fillStyle = `rgb(${COL[b.cols[i]]})`;
        c.beginPath();
        c.moveTo(-20, -w * 0.9); c.lineTo(len * 0.5, -w * 0.55); c.lineTo(len, 0);
        c.lineTo(len * 0.5, w * 0.55); c.lineTo(-20, w * 0.9);
        c.closePath(); c.fill();
      }
      c.restore();
    }

    for (const t of this.trails) this.drawTrail(c, t);

    for (const g of this.ghosts) {
      const t = g.life / g.max;
      c.save();
      c.globalAlpha = 0.5 * (1 - t);
      c.translate(g.x, g.y - g.h / 2); c.rotate(g.rot); c.translate(0, g.h / 2); c.rotate(g.lean); c.scale(g.sx, g.sy);
      c.fillStyle = `rgb(${COL[g.col]})`;
      capsulePath(c, g.hw, g.h); c.fill();
      c.restore();
    }

    for (const a of this.arcs) this.drawArc(c, a);

    for (const r of this.rings) {
      const t = r.life / r.max, rad = lerp(r.r0, r.r1, easeOut3(t));
      if (rad <= 0) continue;
      c.save(); c.translate(r.x, r.y); c.rotate(r.rot); c.scale(1, r.sy);
      c.globalAlpha = (1 - t);
      c.strokeStyle = `rgb(${COL[r.col]})`;
      c.lineWidth = Math.max(0.5, r.w * (1 - t));
      c.beginPath(); c.arc(0, 0, rad, 0, TAU); c.stroke();
      c.restore();
    }

    for (const l of this.lines) {
      const t = l.life / l.max, d = lerp(l.d0, l.d1, easeOut(t)), len = l.len * (1 - t * 0.6), w = l.w * (1 - t);
      const cs = Math.cos(l.ang), sn = Math.sin(l.ang);
      const x0 = l.x + cs * d, y0 = l.y + sn * d, x1 = l.x + cs * (d + len), y1 = l.y + sn * (d + len);
      c.globalAlpha = 1 - t;
      c.fillStyle = `rgb(${COL[l.col]})`;
      c.beginPath();
      c.moveTo(x0 - sn * w, y0 + cs * w); c.lineTo(x1, y1); c.lineTo(x0 + sn * w, y0 - cs * w);
      c.closePath(); c.fill();
    }

    c.lineCap = 'round';
    for (const s of this.sparks) {
      const t = s.life / s.max;
      const tx = s.x - s.vx * s.len, ty = s.y - s.vy * s.len;
      c.globalAlpha = 1 - t * t;
      c.strokeStyle = `rgb(${COL[s.col]})`;
      c.lineWidth = s.w * (1 - t * 0.6);
      c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(tx, ty); c.stroke();
      if (t < 0.5) {
        c.strokeStyle = '#fff'; c.lineWidth = s.w * 0.45;
        c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(lerp(s.x, tx, 0.5), lerp(s.y, ty, 0.5)); c.stroke();
      }
    }

    for (const e of this.embers) {
      const t = e.life / e.max;
      const flick = 0.7 + 0.3 * Math.sin(e.seed + e.life * 0.9);
      const r = e.r * (1 - t * 0.6);
      blob(e.x, e.y, r * 2.4, e.col, (1 - t) * flick);
      c.globalAlpha = (1 - t) * flick;
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(e.x, e.y, r * 0.3, 0, TAU); c.fill();
    }

    for (const g of this.glints) {
      const t = g.life / g.max, s = g.size * (0.4 + 0.6 * easeOut(Math.min(1, t * 3))) * (1 - t * 0.5);
      c.save(); c.translate(g.x, g.y); c.rotate(g.rot);
      c.globalAlpha = 1 - t;
      c.fillStyle = '#fff';
      for (let i = 0; i < 2; i++) {
        const L = i === 0 ? s : s * 0.55, T = s * 0.09;
        c.rotate(i * Math.PI / 4);
        c.beginPath();
        c.moveTo(-L, 0); c.lineTo(0, -T); c.lineTo(L, 0); c.lineTo(0, T); c.closePath(); c.fill();
        c.beginPath();
        c.moveTo(0, -L); c.lineTo(T, 0); c.lineTo(0, L); c.lineTo(-T, 0); c.closePath(); c.fill();
      }
      c.restore();
      blob(g.x, g.y, s * 0.7, g.col === 'white' ? 'hot' : g.col, (1 - t) * 0.9);
    }

    c.lineJoin = 'round';
    for (const b of this.bolts) {
      const t = b.life / b.max;
      if (Math.random() < 0.25) continue;                 // flicker
      c.globalAlpha = 1 - t;
      c.strokeStyle = `rgb(${COL[b.col]})`; c.lineWidth = b.w * 2.2;
      c.beginPath(); c.moveTo(b.pts[0][0], b.pts[0][1]);
      for (let i = 1; i < b.pts.length; i++) c.lineTo(b.pts[i][0], b.pts[i][1]);
      c.stroke();
      c.strokeStyle = '#fff'; c.lineWidth = b.w * 0.7; c.stroke();
    }
    c.globalAlpha = 1;
  },

  drawArc(c, a) {
    const t = a.life / a.max;
    const span = a.a1 - a.a0;
    const head = a.a0 + span * easeOut3(Math.min(1, t * 2.4));
    const tail = a.a0 + span * easeOut(clamp((t - 0.22) * 1.5, 0, 1));
    if (Math.abs(head - tail) < 0.02) return;
    const r = a.r + a.grow * t, alpha = 1 - t * t;
    const N = 20;
    const shape = (width, shrink) => {
      c.beginPath();
      for (let i = 0; i <= N; i++) {
        const ang = lerp(tail, head, i / N);
        c.lineTo(Math.cos(ang) * (r - shrink), Math.sin(ang) * (r - shrink));
      }
      for (let i = N; i >= 0; i--) {
        const u = i / N, ang = lerp(tail, head, u);
        const wv = width * Math.sin(Math.PI * Math.pow(u, 1.7));
        c.lineTo(Math.cos(ang) * (r - shrink - wv), Math.sin(ang) * (r - shrink - wv));
      }
      c.closePath(); c.fill();
    };
    c.save(); c.translate(a.x, a.y); c.rotate(a.rot); c.scale(1, a.sy);
    c.globalAlpha = alpha * 0.9;
    c.fillStyle = `rgb(${COL[a.col]})`;
    shape(a.w, 0);
    if (a.core > 0) {
      c.globalAlpha = alpha;
      c.fillStyle = `rgb(${COL.hot})`;
      shape(a.w * a.core * 1.5, a.w * 0.08);
      c.fillStyle = '#fff';
      shape(a.w * a.core, a.w * 0.12);
    }
    c.restore();
  },

  drawTrail(c, t) {
    const pts = t.head ? t.pts.concat([{ x: t.head.x, y: t.head.y, w: t.head.w, age: 0 }]) : t.pts;
    if (pts.length < 2) return;
    const strip = (scale, col, alpha) => {
      const L = [], R = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
        const w = p.w * scale * (1 - p.age / t.maxAge);
        L.push([p.x - dy * w, p.y + dx * w]); R.push([p.x + dy * w, p.y - dx * w]);
      }
      c.globalAlpha = alpha;
      c.fillStyle = `rgb(${COL[col]})`;
      c.beginPath();
      c.moveTo(L[0][0], L[0][1]);
      for (let i = 1; i < L.length; i++) c.lineTo(L[i][0], L[i][1]);
      for (let i = R.length - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
      c.closePath(); c.fill();
    };
    strip(1, t.col, 0.55);
    strip(0.6, 'orange', 0.6);
    strip(0.3, t.core, 0.9);
  },
};

function capsulePath(c, hw, h) {
  c.beginPath();
  c.moveTo(-hw, -h + hw);
  c.arc(0, -h + hw, hw, Math.PI, 0);
  c.lineTo(hw, -hw);
  c.arc(0, -hw, hw, 0, Math.PI);
  c.closePath();
}
