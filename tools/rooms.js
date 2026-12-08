'use strict';
// Room builder for the tower. Rooms are cut out of solid stone, the way the kit's level
// notes describe its reference: a hall per chunk (24 x 13 tiles) with a two-tile floor and a
// thick frame, bays divided by hanging lintels, vaulted corners, plinths and wall steps,
// spike pits no wider than a jump, and one-way platforms for about a fifth of the ledges.
// Chunks stacked in one room are joined through the slab between them by a rung shaft
// (a 4 or 5 wide chimney with one-way rungs, which also takes wall kicks), a stairwell
// against a wall, or an open well with stepped platforms. Every climb rises 3 tiles a step
// or less, so the double jump is never needed just to pass, and tools/check-world.js proves
// the result with the game's own physics.
//
// Rows are top-down strings: '#' solid, '.' air, '=' one-way, '^' spikes.

const CW = 24, CH = 13;
const FLOOR = 11;                       // local row of the floor's top tile in every chunk
const DOOR_TOP = 7;                     // side doors open local rows 7..10
const DOOR_X = 10;                      // ceiling and floor doors open local columns 10..13

function buildRoom(wr, rnd, opt) {
  const w = wr.w, h = wr.h, TW = w * CW, TH = h * CH;
  const g = Array.from({ length: TH }, () => Array(TW).fill('#'));
  const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p, rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const weighted = es => { let x = rnd() * es.reduce((s, e) => s + e[1], 0); for (const e of es) { x -= e[1]; if (x <= 0) return e[0]; } return es[es.length - 1][0]; };
  const inb = (x, y) => x >= 0 && y >= 0 && x < TW && y < TH;
  const get = (x, y) => (inb(x, y) ? g[y][x] : '#');
  const set = (x, y, c) => { if (inb(x, y)) g[y][x] = c; };
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  const calm = ['save', 'fast-travel', 'boss', 'reward'].includes(wr.type);

  // ---- doors -------------------------------------------------------------------
  const doors = wr.doors.map(d => ({ side: d.side, to: d.to, lock: d.lock || null, cx: d.chunk[0], cy: h - 1 - d.chunk[1] }));
  const doorAt = (cx, cy, side) => doors.some(d => d.cx === cx && d.cy === cy && d.side === side);

  // ---- halls -------------------------------------------------------------------
  const C = [];
  for (let cy = 0; cy < h; cy++) {
    C.push([]);
    for (let cx = 0; cx < w; cx++) {
      const c = { cx, cy, x0: cx * CW, y0: cy * CH, wl: cx === 0 ? pick([1, 1, 2, 2, 3]) : 0, wr: cx === w - 1 ? pick([1, 1, 2, 2, 3]) : 0,
        floorRes: Array(CW).fill(false), airRes: Array(CW).fill(false), low: false };
      const hasU = doorAt(cx, cy, 'U');
      if (cy > 0) c.T = pick([1, 1, 2]);                                   // the slab under the chunk above
      else if (hasU || calm || wr.type === 'start') c.T = pick([1, 2]);
      else if (h === 1 && chance(0.2)) { c.T = rint(5, 6); c.low = true; }   // a low crypt passage
      else c.T = pick([1, 1, 2, 2, 3, 4]);
      if (wr.type === 'boss') c.T = 1;
      fill(c.x0 + c.wl, c.y0 + c.T, c.x0 + CW - 1 - c.wr, c.y0 + FLOOR - 1, '.');
      C[cy].push(c);
    }
  }
  const reserve = (c, arr, a, b) => { for (let x = Math.max(0, a); x <= Math.min(CW - 1, b); x++) c[arr][x] = true; };

  // vaulted corners where a hall meets the room's side walls
  for (const row of C) for (const c of row) {
    if (c.low) continue;
    for (const side of [-1, 1]) {
      if (side < 0 ? c.cx !== 0 : c.cx !== w - 1) continue;
      const n = wr.type === 'boss' ? 3 : pick([0, 1, 2, 2, 3]);
      for (let k = 0; k < n; k++) for (let i = 0; i < (n - k) * 2; i++) set(side < 0 ? c.x0 + c.wl + i : c.x0 + CW - 1 - c.wr - i, c.y0 + c.T + k, '#');
    }
  }

  // bays: a lintel hangs where two chunks of the hall meet
  for (const row of C) for (let cx = 0; cx + 1 < w; cx++) {
    const a = row[cx], b = row[cx + 1];
    if (wr.type === 'boss' || chance(0.4)) continue;
    const wd = pick([2, 2, 3, 4, 6]), clear = pick([4, 4, 5, 6]), top = Math.min(a.T, b.T), bottom = FLOOR - 1 - clear;
    if (bottom < top) continue;
    const x = b.x0 - (wd >> 1);
    fill(x, a.y0 + top, x + wd - 1, a.y0 + bottom, '#');
    reserve(a, 'floorRes', CW - 2 - (wd >> 1), CW - 1); reserve(b, 'floorRes', 0, wd - (wd >> 1) + 1);
    reserve(a, 'airRes', CW - 2 - (wd >> 1), CW - 1); reserve(b, 'airRes', 0, wd - (wd >> 1) + 1);
  }

  // ---- doors of the room ---------------------------------------------------------
  const outDoors = [];
  for (const d of doors) {
    const c = C[d.cy][d.cx];
    if (d.side === 'L' || d.side === 'R') {
      const L = d.side === 'L';
      fill(L ? 0 : TW - c.wr, c.y0 + DOOR_TOP, L ? c.wl - 1 : TW - 1, c.y0 + FLOOR - 1, '.');
      reserve(c, 'floorRes', L ? 0 : CW - 8, L ? 7 : CW - 1);
      outDoors.push({ side: d.side, to: d.to, lock: d.lock, tx: L ? 0 : TW - 1, ty: c.y0 + DOOR_TOP });
    } else if (d.side === 'U') {
      const x = c.x0 + DOOR_X;
      fill(x, 0, x + 3, c.T - 1, '.');
      // a ladder of rungs under the hatch, with pilasters beside it often enough to make a chimney
      fill(x, c.y0 + c.T, x + 3, c.y0 + FLOOR - 1, '.');
      for (const [r, grow] of [[2, 0], [5, 1], [8, 1]]) for (let i = -grow; i < 4 + grow; i++) if (get(x + i, c.y0 + r) === '.') set(x + i, c.y0 + r, '=');
      if (chance(0.55)) { const dep = pick([3, 4, 4]); fill(x - 2, c.y0 + c.T, x - 1, c.y0 + dep, '#'); fill(x + 4, c.y0 + c.T, x + 5, c.y0 + dep, '#'); }
      reserve(c, 'floorRes', DOOR_X - 3, DOOR_X + 6); reserve(c, 'airRes', DOOR_X - 3, DOOR_X + 6);
      outDoors.push({ side: 'U', to: d.to, lock: d.lock, tx: x, ty: 0 });
    } else {
      const x = c.x0 + DOOR_X;
      fill(x, c.y0 + FLOOR, x + 3, TH - 1, '.');
      reserve(c, 'floorRes', DOOR_X - 3, DOOR_X + 6);
      outDoors.push({ side: 'D', to: d.to, lock: d.lock, tx: x, ty: TH - 1 });
    }
  }

  // ---- climbs between stacked chunks ---------------------------------------------
  const freeRunOf = (A, B, len, lo, hi) => { const ok = []; for (let a = lo; a + len - 1 <= hi; a++) { let f = true; for (let i = -1; i <= len && f; i++) if (A[a + i] || B[a + i]) f = false; if (f) ok.push(a); } return ok.length ? pick(ok) : -1; };
  let lastSide = chance(0.5) ? -1 : 1;
  for (let cy = 0; cy + 1 < h; cy++) {
    const cols = [rint(0, w - 1)];
    for (let cx = 0; cx < w; cx++) if (!cols.includes(cx) && chance(0.35)) cols.push(cx);
    for (const cx of cols) {
      const up = C[cy][cx], lo = C[cy + 1][cx], yl = lo.y0, yu = up.y0;
      const wallL = cx === 0 && !doorAt(cx, cy, 'L') && !doorAt(cx, cy + 1, 'L'), wallR = cx === w - 1 && !doorAt(cx, cy, 'R') && !doorAt(cx, cy + 1, 'R');
      let kind = w >= 2 && chance(0.3) ? 'well' : (wallL || wallR) && chance(0.45) ? 'stairs' : 'shaft';
      const L = wallL && (!wallR || chance(0.5)), la = L ? lo.wl : CW - lo.wr - 11, lb = L ? lo.wl + 10 : CW - lo.wr - 1;
      const wd = rint(9, 11), wa = kind === 'well' ? freeRunOf(up.floorRes, lo.floorRes, wd, 4, CW - 5) : -1;
      if (kind === 'stairs' && (lo.floorRes.slice(la, lb + 1).some(Boolean) || up.floorRes.slice(la, lb + 1).some(Boolean))) kind = 'shaft';
      if (kind === 'well' && wa < 0) kind = 'shaft';
      if (kind === 'stairs') {
        const base = L ? lo.x0 + lo.wl : lo.x0 + CW - lo.wr - 1, s = L ? 1 : -1;
        const span = (a, b) => [Math.min(base + s * a, base + s * b), Math.max(base + s * a, base + s * b)];
        // open the corner, set three solid steps into it, and cut the slab above the top two
        let [a, b] = span(0, 9); fill(a, yl + lo.T, b, yl + FLOOR - 1, '.');
        [8, 5, 2].forEach((top, k) => { const [p, q] = span(6 - k * 3, 8 - k * 3); fill(p, yl + top, q, yl + FLOOR - 1, '#'); });
        [a, b] = span(0, 4); fill(a, yu + FLOOR, b, yl + lo.T - 1, '.');
        for (let x = a; x <= b; x++) { set(x, yl, '='); set(x, yu + FLOOR, '='); }
        reserve(lo, 'floorRes', la, lb); reserve(lo, 'airRes', la, lb); reserve(up, 'floorRes', la, lb);
      } else if (kind === 'well') {
        const a0 = wa, x0 = lo.x0 + a0, x1 = x0 + wd - 1;
        fill(x0, yu + FLOOR, x1, yl + lo.T - 1, '.');
        fill(x0, yl + lo.T, x1, yl + FLOOR - 1, '.');
        let side = chance(0.5) ? 0 : 1;
        for (const r of [8, 5, 2, -1]) {
          const len = r === -1 ? 4 : rint(4, 5), x = side ? x1 - len + 1 : x0;
          for (let i = 0; i < len; i++) set(x + i, yl + r, '=');
          side = 1 - side;
        }
        reserve(lo, 'floorRes', a0 - 1, a0 + wd); reserve(lo, 'airRes', a0 - 2, a0 + wd + 1); reserve(up, 'floorRes', a0 - 3, a0 + wd + 2);
      } else {
        const sw = pick([4, 4, 5]);
        let side = -lastSide;
        if (doorAt(cx, cy + 1, 'L') || doorAt(cx, cy, 'L')) side = 1; else if (doorAt(cx, cy + 1, 'R') || doorAt(cx, cy, 'R')) side = -1;
        lastSide = side;
        let a0 = side < 0 ? rint(4, 6) : rint(14, 20 - sw);
        // keep clear of a hatch ladder or a floor door in either chunk
        const clash = c => c.floorRes.slice(Math.max(0, a0 - 1), a0 + sw + 1).some(Boolean) && (doorAt(c.cx, c.cy, 'U') || doorAt(c.cx, c.cy, 'D'));
        if (clash(up) || clash(lo)) a0 = side < 0 ? 3 : 20 - sw;
        const x0 = lo.x0 + a0, x1 = x0 + sw - 1;
        fill(x0, yu + FLOOR, x1, yl + lo.T - 1, '.');
        fill(x0, yl + lo.T, x1, yl + FLOOR - 1, '.');
        for (const r of [8, 5, 2, 0]) for (let x = x0; x <= x1; x++) set(x, yl + r, '=');
        for (let x = x0; x <= x1; x++) set(x, yu + FLOOR, '=');
        if (chance(0.6)) {                       // chimney walls hanging under the slab
          const dep = pick([3, 4, 6]);
          for (const x of [x0 - 1, x1 + 1]) if (get(x, yl + lo.T) === '.') fill(x, yl + lo.T, x, yl + dep, '#');
          if (chance(0.5)) for (const x of [x0 - 2, x1 + 2]) if (get(x, yl + lo.T) === '.') fill(x, yl + lo.T, x, yl + dep - 1, '#');
        }
        reserve(lo, 'floorRes', a0 - 2, a0 + sw + 1); reserve(lo, 'airRes', a0 - 3, a0 + sw + 2); reserve(up, 'floorRes', a0 - 2, a0 + sw + 1);
      }
    }
  }

  // ---- masses and ledges in each hall ---------------------------------------------
  const freeRun = (arr, len, lo, hi) => { const ok = []; for (let a = lo; a + len - 1 <= hi; a++) { let f = true; for (let i = -1; i <= len && f; i++) if (arr[a + i]) f = false; if (f) ok.push(a); } return ok.length ? pick(ok) : -1; };
  const plainFloor = (c, a, b) => { for (let x = a; x <= b; x++) if (get(c.x0 + x, c.y0 + FLOOR) !== '#' || get(c.x0 + x, c.y0 + FLOOR - 1) !== '.') return false; return true; };
  const pois = {};
  for (const row of C) for (const c of row) {
    const y0 = c.y0, lo = c.wl + 1, hi = CW - c.wr - 2;
    if (wr.type === 'boss') continue;
    if (calm) {
      // one broad dais in the middle of a quiet room carries its shrine, waystone or altar
      if (c.cx === (w >> 1) && c.cy === h - 1 && !doors.some(d => d.side === 'D')) {
        const mid = w % 2 ? 12 : 0, a = c.x0 + mid - 5, b = c.x0 + mid + 4;
        if (plainFloor(c, Math.max(0, mid - 6), Math.min(CW - 1, mid + 5)) || w % 2 === 0) { fill(a, y0 + FLOOR - 1, b, y0 + FLOOR - 1, '#'); pois.centre = [c.x0 + mid, y0 + FLOOR - 1]; }
      }
      continue;
    }
    const n = wr.type === 'start' ? 1 : pick([1, 2, 2, 3, 3]);
    for (let k = 0; k < n; k++) {
      const what = weighted([['dais', 3], ['pit', wr.type === 'start' || c.low ? 0 : 2], ['step', 2.5], ['oneway', c.low ? 0 : 3], ['hang', c.low ? 0 : 3]]);
      if (what === 'dais') {
        const hgt = c.T <= 4 ? pick([1, 1, 2]) : 1, len = rint(4, 9), a = freeRun(c.floorRes, len + 4, lo, hi);
        if (a < 0 || !plainFloor(c, a, a + len + 3)) continue;
        fill(c.x0 + a + 2, y0 + FLOOR - hgt, c.x0 + a + len + 1, y0 + FLOOR - 1, '#');
        if (hgt === 2) { fill(c.x0 + a, y0 + FLOOR - 1, c.x0 + a + 1, y0 + FLOOR - 1, '#'); fill(c.x0 + a + len + 2, y0 + FLOOR - 1, c.x0 + a + len + 3, y0 + FLOOR - 1, '#'); }
        reserve(c, 'floorRes', a - 1, a + len + 4); reserve(c, 'airRes', a, a + len + 3);
      } else if (what === 'pit') {
        const wd = pick([3, 3, 4]), a = freeRun(c.floorRes, wd + 4, lo, hi);
        if (a < 0 || !plainFloor(c, a, a + wd + 3)) continue;
        fill(c.x0 + a + 2, y0 + FLOOR, c.x0 + a + wd + 1, y0 + FLOOR, '^');     // spikes set into the floor
        reserve(c, 'floorRes', a - 1, a + wd + 4);
      } else if (what === 'step') {
        // a plinth against a side wall, sometimes with a second tier
        const sides = [];
        if (c.cx === 0 && !doorAt(c.cx, c.cy, 'L')) sides.push(-1);
        if (c.cx === w - 1 && !doorAt(c.cx, c.cy, 'R')) sides.push(1);
        if (!sides.length) continue;
        const s = pick(sides), len = rint(3, 6), a = s < 0 ? c.wl : CW - c.wr - len;
        if (c.floorRes.slice(a, a + len).some(Boolean) || !plainFloor(c, a, a + len - 1)) continue;
        if (c.T > 4) continue;
        fill(c.x0 + a, y0 + 8, c.x0 + a + len - 1, y0 + FLOOR - 1, '#');
        fill(c.x0 + a, y0 + Math.max(c.T, 5), c.x0 + a + len - 1, y0 + 7, '.');
        if (c.T <= 2 && len >= 4 && chance(0.5)) { const l2 = rint(2, len - 2), b = s < 0 ? a : a + len - l2; fill(c.x0 + b, y0 + 5, c.x0 + b + l2 - 1, y0 + 7, '#'); fill(c.x0 + b, y0 + c.T, c.x0 + b + l2 - 1, y0 + 4, '.'); }
        reserve(c, 'floorRes', a - 2, a + len + 1); reserve(c, 'airRes', a - 1, a + len);
      } else if (what === 'oneway') {
        const len = rint(3, 6), a = freeRun(c.airRes, len, lo + 1, hi - 1);
        if (a < 0 || c.T > 4) continue;
        let ok = true; for (let i = 0; i < len && ok; i++) for (let r = 5; r <= 10 && ok; r++) if (get(c.x0 + a + i, y0 + r) !== '.') ok = false;
        if (!ok) continue;
        for (let i = 0; i < len; i++) set(c.x0 + a + i, y0 + 8, '=');
        if (c.T <= 2 && chance(0.45)) { const l2 = rint(3, 4), b = clampi(a + pick([-3, -2, len - 1, len]), lo, hi - l2 + 1); let o2 = true; for (let i = 0; i < l2 && o2; i++) for (let r = c.T; r <= 7 && o2; r++) if (get(c.x0 + b + i, y0 + r) !== '.' || c.airRes[b + i]) o2 = false; if (o2) { for (let i = 0; i < l2; i++) set(c.x0 + b + i, y0 + 5, '='); reserve(c, 'airRes', b, b + l2 - 1); } }
        reserve(c, 'airRes', a, a + len - 1); reserve(c, 'floorRes', a, a + len - 1);
      } else {
        const wd = rint(2, 8), a = freeRun(c.airRes, wd, lo + 1, hi - 1), dep = rint(c.T + 1, 6);
        if (a < 0 || c.T > 4) continue;
        let ok = true; for (let i = 0; i < wd && ok; i++) for (let r = c.T; r <= FLOOR - 1 && ok; r++) if (get(c.x0 + a + i, y0 + r) !== '.') ok = false;
        if (!ok) continue;
        fill(c.x0 + a, y0 + c.T, c.x0 + a + wd - 1, y0 + dep, '#');
        reserve(c, 'airRes', a - 1, a + wd); reserve(c, 'floorRes', a, a + wd - 1);
      }
    }
  }

  // ---- places to stand, and what stands there ---------------------------------------
  const open = (x, y) => { const t = get(x, y); return t === '.'; };
  const stand = [];                      // [x, floor row] with three clear tiles above
  for (let y = 3; y < TH; y++) for (let x = 1; x < TW - 1; x++) {
    const t = g[y][x];
    if ((t === '#' || t === '=') && open(x, y - 1) && open(x, y - 2) && open(x, y - 3)) stand.push([x, y, t]);
  }
  const chunkOf = s => C[Math.floor((s[1] - 1) / CH)][Math.floor(s[0] / CW)];
  const local = s => s[0] % CW;
  const solidRun = s => { let n = 1; for (const dx of [-1, 1]) for (let i = 1; i < 6; i++) { if (get(s[0] + dx * i, s[1]) === '#' && open(s[0] + dx * i, s[1] - 1)) n++; else break; } return n; };
  const nearDoor = (s, r) => outDoors.some(d => (d.side === 'L' && s[0] < r && Math.abs(s[1] - (d.ty + 4)) < 4) || (d.side === 'R' && s[0] > TW - 1 - r && Math.abs(s[1] - (d.ty + 4)) < 4) || ((d.side === 'U' || d.side === 'D') && Math.abs(s[0] - (d.tx + 1.5)) < 4));
  const ground = stand.filter(s => s[2] === '#' && solidRun(s) >= 3);
  const nearest = (fx, fy) => { let best = null; for (const s of ground) { const d = Math.abs(s[0] - TW * fx) + Math.abs(s[1] - TH * fy) * 2; if (!best || d < best.d) best = { d, s }; } return best ? [best.s[0], best.s[1]] : [TW >> 1, TH - 2]; };

  const room = { id: wr.id, region: wr.biome, type: wr.type, x: wr.x, y: wr.y, w, h, rows: null, doors: outDoors, mobs: [], props: [], lamps: [] };
  const centre = pois.centre || nearest(0.5, 0.9);
  if (wr.type === 'save') room.shrine = centre;
  if (wr.type === 'fast-travel') room.waystone = centre;
  if (wr.type === 'reward') room.altar = centre;
  if (wr.type === 'boss') { room.boss = nearest(0.68, 0.9); room.altar = nearest(0.5, 0.9); }
  if (wr.type === 'start') { const far = doors.some(d => d.side === 'L') && !doors.some(d => d.side === 'R'); room.spawn = nearest(far ? 0.8 : 0.2, 0.9); }

  if (!calm) {
    for (const row of C) for (const c of row) {
      const mine = ground.filter(s => chunkOf(s) === c && !nearDoor(s, 7) && solidRun(s) >= 4 && !c.airRes[local(s)]);
      if (!mine.length) continue;
      if (wr.type === 'start' && (room.spawn && Math.abs(c.x0 + 12 - room.spawn[0]) < 14)) continue;
      const packs = wr.type === 'start' ? 1 : (chance(0.85) ? 1 : 0) + (chance(0.22) ? 1 : 0);
      for (let k = 0; k < packs; k++) {
        const s = pick(mine);
        if (room.mobs.some(m => Math.abs(m.x - s[0]) < 6 && Math.abs(m.y - s[1]) < 4)) continue;
        const size = wr.type === 'start' ? 1 : weighted([[1, 76], [2, 37], [3, 51]]);
        let brutes = 0;
        const types = Array.from({ length: size }, () => opt.role(weighted(opt.mobMix))).map(t => (t === 'brute' && brutes++ ? 'grunt' : t));
        room.mobs.push({ x: s[0], y: s[1], types: wr.type === 'start' ? ['grunt'] : types, ambush: wr.type !== 'start' && chance(0.3) });
      }
    }
  }
  // candles and urns on the floors, lamps hanging in the vaults
  for (const row of C) for (const c of row) {
    const mine = stand.filter(s => chunkOf(s) === c && s[2] === '#' && !nearDoor(s, 3));
    const n = calm ? rint(1, 2) : rint(1, 3);
    for (let k = 0; k < n && mine.length; k++) {
      const s = pick(mine);
      if (room.props.some(p => Math.abs(p.x - s[0]) < 2 && p.y === s[1])) continue;
      if ([room.shrine, room.waystone, room.altar, room.boss, room.spawn].some(p => p && Math.abs(p[0] - s[0]) < 2 && p[1] === s[1])) continue;
      room.props.push({ x: s[0], y: s[1], kind: chance(0.5) ? 'candle' : 'urn' });
    }
    for (let k = 0; k < 2; k++) {
      const x = c.x0 + rint(c.wl + 2, CW - c.wr - 3);
      let y = c.y0; while (y < c.y0 + 6 && get(x, y) === '#') y++;
      if (y > c.y0 && y < c.y0 + 6 && open(x, y) && open(x, y + 1) && open(x, y + 2) && open(x, y + 3) && !room.lamps.some(l => Math.abs(l[0] - x) < 5 && Math.abs(l[1] - y) < 5)) room.lamps.push([x, y + 1]);
    }
  }

  room.rows = g.map(r => r.join(''));
  return room;
}

function clampi(v, a, b) { return Math.max(a, Math.min(b, v)); }

module.exports = { buildRoom, CW, CH };
