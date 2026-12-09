'use strict';
// Room builder for the tower. Rooms are cut out of solid stone to the shape the kit's level
// notes measure in its reference:
//
//   - every storey (a row of 24 x 13 chunks) gets a floor walk and a ceiling walk. Floors run
//     flat for a few tiles and then change level, mostly by one tile, on 1:2 stairs (a half
//     tile, then a full one); bigger changes are ledges, with a one-way lip where a single
//     jump would not do. Ceilings alternate between low corridors (4 or 5 tiles of clearance,
//     the commonest in the reference) and vaulted chambers;
//   - side doors are 4 tall and sit on a flat apron whose height is agreed with the room on
//     the other side; ceiling and floor doors are 4 wide;
//   - chambers hold solid terraces with one sheer side, twin piers bridged by a one-way,
//     floating slabs, wall lips and hanging pillars. Two thirds of the reference's one-ways
//     bridge a gap between two solids and a quarter hang off one wall, so that is how they
//     are placed here; hardly any float free;
//   - storeys are joined through the slab between them by a chimney (4 or 5 wide, one-way
//     rungs every 3 tiles, walls close enough to kick up) or a wider well with alternating lips;
//   - spikes come as single tiles and short lines, flush or in a sunken pit, in under half of
//     the rooms; some rooms have crumbling 3 x 1 platforms across a wide pit or up to a slab,
//     some have timed spikes in a floor or on a sheer wall, and about half of the plain rooms
//     hide a small pocket behind a breakable wall;
//   - a room with nothing built over it may be a courtyard: its top storey has no roof, the
//     passages there run through low buildings with flat roofs, and the sky is a way out for
//     anything launched hard enough;
//   - packs hold 1 to 5 (mostly 1 to 3), stand on flat ground and never within 7 tiles of a door.
//   - the end of a storey beyond its last door or climb is a side branch: walled up, or ending
//     in a stash (a chest, a vault's altar, or a charm behind a relic seal) with a pack on the way.
//
// tools/check-world.js proves each room with the game's own physics; build-world.js re-rolls
// the ones that fail.
//
// Rows are top-down strings: '#' solid, '.' air, '=' one-way, '^' spikes, '/' '\' half steps,
// 'c' crumbling platform, 't' timed spikes.

const CW = 24, CH = 13;
const DOOR_X = 10;                      // ceiling and floor doors open local columns 10..13
const FLOOR_HI = 7, FLOOR_LO = 11;      // local rows a storey's floor top may take

function buildRoom(wr, rnd, opt) {
  const w = wr.w, h = wr.h, TW = w * CW, TH = h * CH;
  const g = Array.from({ length: TH }, () => Array(TW).fill('#'));
  const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p, rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const weighted = es => { let x = rnd() * es.reduce((s, e) => s + e[1], 0); for (const e of es) { x -= e[1]; if (x <= 0) return e[0]; } return es[es.length - 1][0]; };
  const inb = (x, y) => x >= 0 && y >= 0 && x < TW && y < TH;
  const get = (x, y) => (inb(x, y) ? g[y][x] : '#');
  const set = (x, y, c) => { if (inb(x, y)) g[y][x] = c; };
  const fill = (x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c); };
  const air = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (get(x, y) !== '.') return false; return true; };
  const type = wr.type, boss = type === 'boss';
  const calm = ['save', 'fast-travel', 'boss', 'reward'].includes(type), gentle = calm || type === 'start';
  // a room is an open hall, a warren of low passages, or a mix of both
  const style = calm ? 'hall' : weighted([['mixed', 50], ['hall', 30], ['crypt', 20]]);
  // which rooms get spikes, crumbling platforms, timed spikes and a hidden pocket is shared out over the whole world
  const flags = gentle ? {} : opt.flags(wr.id);
  const sky = !calm && opt.sky(wr.id) && !wr.doors.some(d => d.side === 'U');

  const doors = wr.doors.map(d => ({ side: d.side, to: d.to, lock: d.lock || null, cx: d.chunk[0], cy: h - 1 - d.chunk[1], level: boss ? FLOOR_LO : opt.doorLevel(wr.id, d.to) }));

  // ---- storeys -------------------------------------------------------------------
  const S = [];
  for (let cy = 0; cy < h; cy++) {
    S.push({ cy, y0: cy * CH, wl: boss ? 1 : pick([1, 1, 2, 2, 3]), wr: boss ? 1 : pick([1, 1, 2, 2, 3]),
      F: new Array(TW).fill(0), Cl: new Array(TW).fill(0), resF: new Array(TW).fill(false), resA: new Array(TW).fill(false), anchors: [], segs: [] });
  }
  const reserve = (arr, a, b) => { for (let x = Math.max(0, a); x <= Math.min(TW - 1, b); x++) arr[x] = true; };

  // a hidden pocket takes the end of a storey that has no door
  let secret = null;
  if (flags.secret) {
    const ends = [];
    for (const s of S) for (const side of ['L', 'R']) if (!doors.some(d => d.cy === s.cy && d.side === side)) ends.push([s, side]);
    if (ends.length) {
      const [s, side] = pick(ends), pw = w >= 2 ? rint(4, 6) : 4;
      secret = { s, side, pw, ph: rint(4, 5) };
      if (side === 'L') s.wl = pw + 2; else s.wr = pw + 2;
    }
  }

  // ---- anchors: stretches of floor that must stay flat ----------------------------
  const anchor = (s, a, b, level) => s.anchors.push({ a: Math.max(0, a), b: Math.min(TW - 1, b), level });
  for (const d of doors) {
    const s = S[d.cy];
    if (d.side === 'L') anchor(s, 0, s.wl + 3, s.y0 + d.level);
    else if (d.side === 'R') anchor(s, TW - 1 - s.wr - 3, TW - 1, s.y0 + d.level);
    else anchor(s, d.cx * CW + DOOR_X - 1, d.cx * CW + DOOR_X + 4, null);
  }
  if (secret) { const s = secret.s; if (secret.side === 'L') anchor(s, 0, s.wl + 3, null); else anchor(s, TW - 1 - s.wr - 3, TW - 1, null); }

  // climbs between stacked storeys
  const shafts = [];
  const takenBy = s => { const t = new Array(TW).fill(false); for (const a of s.anchors) reserve(t, a.a - 1, a.b + 1); return t; };
  for (let cy = 0; cy + 1 < h; cy++) {
    const up = S[cy], lo = S[cy + 1];
    const cols = [rint(0, w - 1)];
    for (let cx = 0; cx < w; cx++) if (!cols.includes(cx) && chance(0.35)) cols.push(cx);
    cols.forEach((cx, n) => {
      // a chimney to kick up, a wider well, or an atrium where the two storeys become one tall hall
      let kind = weighted([['chimney', 35], ['well', 15], ['atrium', w >= 2 ? 60 : 30]]);
      let sw = kind === 'atrium' ? (w >= 2 ? rint(12, 20) : rint(8, 10)) : kind === 'well' ? rint(7, 8) : pick([4, 4, 4, 5]);
      const tu = takenBy(up), tl = takenBy(lo);
      const runs = (x0, x1, len) => { const ok = []; for (let a = x0; a + len - 1 <= x1; a++) { let f = true; for (let x = a - 1; x <= a + len && f; x++) if (tu[x] || tl[x]) f = false; if (f) ok.push(a); } return ok; };
      const lim0 = Math.max(up.wl, lo.wl) + 2, lim1 = TW - 1 - Math.max(up.wr, lo.wr) - 2;
      let ok = kind === 'atrium' ? runs(lim0, lim1, sw) : runs(Math.max(cx * CW + 1, lim0), Math.min(cx * CW + CW - 2, lim1), sw);
      if (!ok.length && kind !== 'chimney') { kind = 'chimney'; sw = 4; ok = runs(Math.max(cx * CW + 1, lim0), Math.min(cx * CW + CW - 2, lim1), sw); }
      if (!ok.length && n === 0) ok = runs(lim0, lim1, sw);
      if (!ok.length && n === 0) {
        // nowhere free: run the climb in line with a ceiling door above it or a floor door below it
        const d = doors.find(o => (o.side === 'U' && cy === 0) || (o.side === 'D' && cy + 1 === h - 1));
        if (!d) throw new Error('no place for a climb');
        ok = [d.cx * CW + DOOR_X];
      }
      if (!ok.length) return;
      const a = pick(ok);
      shafts.push({ up, lo, a, sw, kind });
      anchor(up, a - 1, a + sw, null); anchor(lo, a - 1, a + sw, null);
    });
  }

  // ---- ends of a storey that lead nowhere ---------------------------------------------
  // A storey's doors and climbs mark the stretch a route passes along. What lies beyond is a
  // side branch. A short one is an alcove; a longer one is either walled up or must be worth
  // the walk, so it ends in a stash: a chest, a vault's altar, or a charm behind a relic seal.
  const branches = [];
  let sideEnds = 0;
  if (!gentle) for (const s of S) {
    const pts = [];
    for (const d of doors) if (d.cy === s.cy) pts.push(...(d.side === 'L' ? [0] : d.side === 'R' ? [TW - 1] : [d.cx * CW + DOOR_X, d.cx * CW + DOOR_X + 3]));
    for (const sh of shafts) if (sh.up === s || sh.lo === s) pts.push(sh.a, sh.a + sh.sw - 1);
    if (!pts.length) continue;
    const lo = Math.min(...pts), hi = Math.max(...pts);
    s.thru = [lo, hi];
    for (const side of ['L', 'R']) {
      if (secret && secret.s === s && secret.side === side) continue;
      const L = side === 'L', end = L ? s.wl : TW - 1 - s.wr, len = L ? lo - end : end - hi;
      if (len < 8) continue;
      const wall = len < 20 && chance(0.5), back = rint(4, 6);
      const gate = opt.gate ? opt.gate(wr.id, sideEnds++) : null;
      if (wall && !gate) { if (L) s.wl = lo - back; else s.wr = TW - 1 - hi - back; continue; }
      anchor(s, L ? end : end - 7, L ? end + 7 : end, null);
      reserve(s.resA, L ? end : end - 7, L ? end + 7 : end);
      branches.push({ s, L, end, gate, gx: L ? end + 5 : end - 5, from: L ? lo : hi });
      if (L) s.thru[0] = end; else s.thru[1] = end;
    }
  }

  // a room with crumbling platforms keeps a flat stretch for their pit
  let crumbleAt = null;
  if (flags.crumble) {
    const ok = [];
    for (const s of S) { const t = takenBy(s); for (let a = s.wl + 1; a + 10 <= TW - 2 - s.wr; a++) { let f = true; for (let x = a; x <= a + 10 && f; x++) if (t[x]) f = false; if (f) ok.push([s, a]); } }
    if (ok.length) { const [s, a] = pick(ok); crumbleAt = { s, a: a + 1 }; anchor(s, a, a + 10, null); }
  }

  // ---- floor walk ------------------------------------------------------------------
  const runLen = () => (calm ? 999 : weighted([[rint(3, 6), 55], [rint(7, 11), 30], [rint(12, 16), 15]]));
  for (const s of S) {
    const lo = s.y0 + (style === 'hall' ? 9 : FLOOR_HI), hi = s.y0 + FLOOR_LO;
    // merge anchors that touch
    const A = s.anchors.slice().sort((p, q) => p.a - q.a), M = [];
    for (const a of A) {
      const m = M[M.length - 1];
      if (m && a.a <= m.b + 1) {
        if (m.level !== null && a.level !== null && m.level !== a.level) throw new Error('door aprons collide');
        m.b = Math.max(m.b, a.b); if (m.level === null) m.level = a.level;
      } else M.push({ ...a });
    }
    for (const m of M) { reserve(s.resF, m.a, m.b); }
    if (crumbleAt && crumbleAt.s === s) for (let x = crumbleAt.a; x <= crumbleAt.a + 8; x++) s.resF[x] = false;
    const fixed = M.filter(m => m.level !== null);
    let lvl = fixed.length ? fixed[0].level : s.y0 + (boss ? FLOOR_LO : style === 'hall' ? pick([10, 11, 11]) : pick([9, 10, 10, 11, 11]));
    let x = 0;
    s.steps = [];
    const stepTo = (nx, nl) => { if (nl !== lvl) s.steps.push({ x: nx, from: lvl, to: nl }); lvl = nl; };
    const stretch = (end, target) => {              // free floor up to (not including) column `end`
      while (x < end) {
        const steer = target !== null && target !== lvl && end - x <= 4 * Math.abs(target - lvl) + 12;
        let len = Math.min(steer ? rint(3, 4) : runLen(), end - x);
        if (x < s.wl + 3) len = Math.max(len, Math.min(end - x, s.wl + 3 - x));          // no step hidden in or beside the side wall
        if (TW - s.wr - 3 - (x + len) < 0) len = end - x;
        for (let i = 0; i < len; i++) s.F[x + i] = lvl;
        x += len;
        if (x >= end) break;
        const left = end - x;
        let nl;
        if (target !== null && left <= 4 * Math.abs(target - lvl) + 7) nl = lvl + Math.sign(target - lvl) * (Math.abs(target - lvl) > 2 && left < 9 ? 2 : 1);
        else if (calm) nl = lvl;
        else {
          let d = weighted([[1, 27], [-1, 27], [2, 12], [-2, 12], [3, 11], [-3, 11]]);
          if (lvl + d < lo || lvl + d > hi) d = -d;
          nl = Math.max(lo, Math.min(hi, lvl + d));
        }
        if (target !== null && left < 4) nl = lvl;   // no steps right at an anchor
        stepTo(x, nl);
      }
    };
    M.forEach((m, i) => {
      const nextFixed = M.slice(i).find(o => o.level !== null);
      stretch(m.a, nextFixed ? nextFixed.level : null);
      if (m.level !== null) stepTo(m.a, m.level);
      for (; x <= m.b; x++) s.F[x] = lvl;
    });
    stretch(TW, null);
  }

  // ---- ceiling walk ----------------------------------------------------------------
  for (const s of S) {
    const xL = s.wl, xR = TW - 1 - s.wr, top = s.cy === 0;
    // alternate chambers and corridors
    let x = xL, cham = style === 'hall' || chance(style === 'crypt' ? 0.35 : 0.6);
    while (x <= xR) {
      let len = style === 'hall' ? 999 : style === 'crypt' ? (cham ? rint(7, 11) : rint(6, 12)) : cham ? rint(9, 18) : rint(4, 9);
      if (xR - (x + len) + 1 < 5) len = xR - x + 1;
      s.segs.push({ a: x, b: x + len - 1, cham });
      x += len; cham = !cham;
    }
    for (const sg of s.segs) {
      if (sky && top && sg.cham) { for (let i = sg.a; i <= sg.b; i++) s.Cl[i] = 0; continue; }       // open to the sky
      if (sg.cham) {
        const T = boss || style === 'hall' ? 1 : top ? pick([1, 1, 2, 2, 3]) : pick([1, 1, 2]);
        for (let i = sg.a; i <= sg.b; i++) s.Cl[i] = Math.min(s.y0 + T, s.F[i] - 5);
        // vaulted ends, and arches across a long chamber
        const len = sg.b - sg.a + 1, spans = !boss && len >= 16 && chance(0.4) ? Math.floor(len / 8) : 1;
        for (let k = 0; k < spans; k++) {
          const a = sg.a + Math.round(k * len / spans), b = sg.a + Math.round((k + 1) * len / spans) - 1;
          const n = boss ? 3 : pick([0, 1, 2, 2, 3]);
          for (let i = 0; i < n * 2 && a + i < b - i; i++) for (const c of [a + i, b - i]) s.Cl[c] = Math.min(s.Cl[c] + n - (i >> 1), s.F[c] - 5);
        }
      } else {
        const c = pick([4, 4, 5, 5]);
        for (let i = sg.a; i <= sg.b; i++) {
          let f = s.F[i];
          for (let k = -2; k <= 2; k++) if (i + k >= sg.a - 1 && i + k <= sg.b + 1 && i + k >= 0 && i + k < TW) f = Math.min(f, s.F[i + k]);
          s.Cl[i] = Math.max(s.y0 + 1, f - c);
        }
      }
    }
    for (let i = xL; i <= xR; i++) fill(i, sky && top ? s.Cl[i] : Math.max(s.y0 + 1, s.Cl[i]), i, s.F[i] - 1, '.');
    if (sky && top) for (const sg of s.segs) {
      // a passage under the open sky is a building: two to four courses over it, then a flat roof
      if (sg.cham) continue;
      let roof = TH; for (let i = sg.a; i <= sg.b; i++) roof = Math.min(roof, s.Cl[i]);
      roof = Math.max(3, roof - rint(2, 4));
      for (let i = sg.a; i <= sg.b; i++) fill(i, 0, i, roof - 1, '.');
    }
    for (let i = 0; i < TW; i++) if (i < xL || i > xR) s.Cl[i] = s.F[i];
  }

  // ---- stairs, ledges and lips where the floor changes level ------------------------
  for (const s of S) for (const st of s.steps) {
    const d = Math.abs(st.to - st.from), up = st.to < st.from;       // rows count down, so a smaller row is higher
    const dir = up ? -1 : 1, x0 = up ? st.x - 1 : st.x, low = Math.max(st.from, st.to);      // x0: the low side's column next to the step
    const need = 2 * d - 1;
    let room = true;
    for (let i = 0; i < need + 1 && room; i++) { const c = x0 + dir * i; if (c < s.wl || c > TW - 1 - s.wr || s.resF[c] || s.F[c] !== low || get(c, low - 1) !== '.') room = false; }
    if (room && chance(d === 1 ? 0.8 : d === 2 ? 0.55 : 0.4)) {
      for (let i = 1; i <= need; i++) {
        const c = x0 + dir * (i - 1), halves = 2 * d - i, full = halves >> 1;
        if (full) fill(c, low - full, c, low - 1, '#');
        if (halves & 1) set(c, low - full - 1, up ? '/' : '\\');
      }
      reserve(s.resF, Math.min(x0, x0 + dir * need) - 1, Math.max(x0, x0 + dir * need) + 1);
      reserve(s.resA, Math.min(x0, x0 + dir * need), Math.max(x0, x0 + dir * need));
    } else {
      if (d >= 3) {
        // a one-way lip two tiles up the face
        let ok = true;
        for (let i = 0; i < 3 && ok; i++) { const c = x0 + dir * i; if (c < s.wl || c > TW - 1 - s.wr || s.resA[c] || !air(c, low - 5, c, low - 1)) ok = false; }
        if (ok) { for (let i = 0; i < 3; i++) set(x0 + dir * i, low - 2, '='); reserve(s.resA, Math.min(x0, x0 + dir * 2) - 1, Math.max(x0, x0 + dir * 2) + 1); }
      }
      reserve(s.resF, st.x - 2, st.x + 1);
    }
  }

  // ---- doors -----------------------------------------------------------------------
  const outDoors = [];
  // a ladder of rungs between two rows of one column band, with chimney walls where it hangs in the open
  const ladder = (s, x0, x1, topRow, floorRow, kind) => {
    const rungs = [], well = kind === 'well', atrium = kind === 'atrium';
    for (let r = topRow + (atrium ? 2 : 3); floorRow - r >= 2; r += 3) rungs.push(r);
    const last = rungs.length ? rungs[rungs.length - 1] : topRow;
    if (floorRow - last >= 4) rungs.push(floorRow - 2);
    if (atrium) {
      // a bridge just under the balconies, then platforms zigzagging down the middle
      const mid = (x0 + x1 + 1) >> 1, wide = x1 - x0 + 1;
      rungs.forEach((r, k) => {
        if (k === 0) { for (let c = x0; c <= x1; c++) if (wide <= 11 || c < mid - 1 || c > mid + 1) set(c, r, '='); }
        else for (let i = 0; i < 4; i++) set(k % 2 ? mid + i : mid - 4 + i, r, '#');     // thin stone slabs: go round them, not through
      });
      reserve(s.resA, x0 - 1, x1 + 1);
      return;
    }
    let wallTo = -1;
    for (const r of rungs) if (floorRow - r >= 4) wallTo = r;
    if (wallTo >= 0) {
      const thick = chance(0.35) ? 2 : 1;
      for (let k = 1; k <= thick; k++) for (const c of [x0 - k, x1 + k]) for (let y = s.y0 + 1; y <= wallTo - (k - 1); y++) if (get(c, y) === '.') set(c, y, '#');
    }
    let side = chance(0.5);
    rungs.forEach(r => {
      const walled = r <= wallTo;
      if (well) { for (let i = 0; i < 3; i++) if (get(side ? x1 - i : x0 + i, r) === '.') set(side ? x1 - i : x0 + i, r, '='); side = !side; }
      else for (let c = x0 - (walled || x1 - x0 > 3 ? 0 : 1); c <= x1; c++) if (get(c, r) === '.') set(c, r, '=');
    });
    reserve(s.resA, x0 - 3, x1 + 3); reserve(s.resF, x0 - 2, x1 + 2);
  };
  for (const d of doors) {
    const s = S[d.cy], lv = s.y0 + d.level;
    if (d.side === 'L' || d.side === 'R') {
      const L = d.side === 'L';
      fill(L ? 0 : TW - s.wr, lv - 4, L ? s.wl - 1 : TW - 1, lv - 1, '.');
      reserve(s.resA, L ? 0 : TW - 1 - s.wr - 6, L ? s.wl + 6 : TW - 1);
      outDoors.push({ side: d.side, to: d.to, lock: d.lock, tx: L ? 0 : TW - 1, ty: lv - 4 });
    } else if (d.side === 'U') {
      const x = d.cx * CW + DOOR_X, f = s.F[x];
      fill(x, 0, x + 3, f - 1, '.');
      ladder(s, x, x + 3, -1, f, 'chimney');
      outDoors.push({ side: 'U', to: d.to, lock: d.lock, tx: x, ty: 0 });
    } else {
      const x = d.cx * CW + DOOR_X;
      fill(x, s.F[x], x + 3, TH - 1, '.');
      reserve(s.resA, x - 2, x + 5);
      outDoors.push({ side: 'D', to: d.to, lock: d.lock, tx: x, ty: TH - 1 });
    }
  }

  // ---- climbs ----------------------------------------------------------------------
  for (const sh of shafts) {
    const { up, lo, a, sw } = sh, b = a + sw - 1, cap = up.F[a], fl = lo.F[a];
    fill(a, cap, b, fl - 1, '.');
    if (sh.kind !== 'atrium') for (let x = a; x <= b; x++) set(x, cap, '=');
    ladder(lo, a, b, cap, fl, sh.kind);
    reserve(up.resA, a - 2, b + 2);
  }

  // ---- what fills the chambers and corridors -----------------------------------------
  const freeSpan = (s, len, a, b, floorToo, airToo) => {
    const ok = [];
    for (let x = a; x + len - 1 <= b; x++) { let f = true; for (let i = -1; i <= len && f; i++) if ((floorToo && s.resF[x + i]) || (airToo && s.resA[x + i])) f = false; if (f) ok.push(x); }
    return ok.length ? pick(ok) : -1;
  };
  const flatFloor = (s, a, b) => { const f = s.F[a]; for (let x = a; x <= b; x++) if (s.F[x] !== f || get(x, f) !== '#' || get(x, f - 1) !== '.') return false; return true; };
  const headroom = (s, a, b, row) => { for (let x = a; x <= b; x++) if (s.Cl[x] > row) return false; return true; };     // air from `row` down to the floor
  const pois = {}, crumbs = [];
  // hazards go in first, so that a room that has them shows them
  const spot = (len, chamberOnly, airToo) => {
    const ok = [];
    for (const s of S) for (const sg of s.segs) {
      if (chamberOnly && !sg.cham) continue;
      for (let x = sg.a; x + len - 1 <= sg.b; x++) {
        if (s.thru && (x < s.thru[0] - 1 || x + len - 1 > s.thru[1] + 1)) continue;      // not in an alcove that leads nowhere
        let f = flatFloor(s, x, x + len - 1);
        for (let i = -1; i <= len && f; i++) if (s.resF[x + i] || (airToo && s.resA[x + i])) f = false;
        if (f) ok.push([s, x]);
      }
    }
    return ok.length ? pick(ok) : null;
  };
  if (crumbleAt && flatFloor(crumbleAt.s, crumbleAt.a, crumbleAt.a + 8)) {
    // a wide spiked pit with two crumbling platforms across it
    const { s, a } = crumbleAt, f = s.F[a], dep = f + 2 <= s.y0 + CH - 1 ? 2 : 1;
    for (let x = a + 1; x <= a + 7; x++) { fill(x, f, x, f + dep - 1, '.'); set(x, f + dep, '^'); }
    for (const c0 of [a + 1, a + 5]) { for (let i = 0; i < 3; i++) set(c0 + i, f, 'c'); crumbs.push([c0, f]); }
    reserve(s.resF, a - 1, a + 9); reserve(s.resA, a, a + 8);
  }
  if (flags.traps) for (let k = rint(1, 3); k > 0; k--) {
    const at = spot(4, false, false);
    if (!at) break;
    const [s, a] = at;
    set(a + 1, s.F[a], 't'); set(a + 2, s.F[a], 't');
    reserve(s.resF, a - 1, a + 4);
  }
  if (flags.spikes) for (let k = rint(2, 4) + (w * h > 3 ? 2 : 0); k > 0; k--) {
    // half of them single tiles, half lines; a line of two or more may sit in a sunken pit
    const wd = pick([1, 1, 1, 2, 3, 3, 4]), at = spot(wd + 2, false, false);
    if (!at) continue;
    const [s, a] = at, f = s.F[a], sunk = wd >= 2 && f + 1 <= s.y0 + CH - 1 && chance(0.5);
    for (let x = a + 1; x <= a + wd; x++) { if (sunk) { set(x, f, '.'); set(x, f + 1, '^'); } else set(x, f, '^'); }
    reserve(s.resF, a - 1, a + wd + 2);
  }
  for (const s of S) for (const sg of s.segs) {
    const len = sg.b - sg.a + 1;
    if (boss) continue;
    if (calm) {
      // one broad dais in the middle of a quiet room carries its shrine, waystone or altar
      if (s.cy === h - 1 && !pois.centre) {
        const mid = TW >> 1, a = mid - 5, b = mid + 4;
        if (flatFloor(s, a - 1, b + 1) && !s.resF.slice(a, b + 1).some(Boolean)) { fill(a, s.F[a] - 1, b, s.F[a] - 1, '#'); pois.centre = [mid, s.F[mid] - 1]; reserve(s.resF, a - 1, b + 1); }
      }
      continue;
    }
    if (!sg.cham) continue;                // corridors stay clear
    const n = Math.max(1, Math.round(len / 6 + rnd() - 0.5));
    for (let k = 0; k < n; k++) {
      const what = weighted([['terrace', 3], ['twin', type === 'start' ? 0 : 2], ['slab', 2.5], ['lip', 2], ['pillar', 2]]);
      if (what === 'terrace') {
        const hgt = type === 'start' ? 2 : pick([2, 3, 3, 4, 4]), bl = rint(3, 8), total = bl + 4;
        const a = freeSpan(s, total, sg.a, sg.b, true, true);
        if (a < 0 || !flatFloor(s, a, a + total - 1)) continue;
        const f = s.F[a];
        if (!headroom(s, a, a + total - 1, f - hgt - 4)) continue;
        const lipLeft = chance(0.5), b0 = lipLeft ? a + 3 : a + 1, b1 = b0 + bl - 1;
        fill(b0, f - hgt, b1, f - 1, '#');
        if (hgt >= 3) for (let i = 0; i < 3; i++) set(lipLeft ? b0 - 1 - i : b1 + 1 + i, f - 2, '=');
        if (flags.traps && hgt >= 3 && chance(0.6)) fill(lipLeft ? b1 : b0, f - hgt + 1, lipLeft ? b1 : b0, f - 1, 't');     // timed spikes down the sheer side
        reserve(s.resF, a - 1, a + total); reserve(s.resA, a - 1, a + total);
      } else if (what === 'twin') {
        const hgt = pick([3, 3, 4]), pw = rint(2, 3), gap = rint(3, 4), total = 3 + pw * 2 + gap + 1;
        const a = freeSpan(s, total, sg.a, sg.b, true, true);
        if (a < 0 || !flatFloor(s, a, a + total - 1)) continue;
        const f = s.F[a];
        if (!headroom(s, a, a + total - 1, f - hgt - 4)) continue;
        const p0 = a + 3, g0 = p0 + pw, p1 = g0 + gap;
        fill(p0, f - hgt, p0 + pw - 1, f - 1, '#'); fill(p1, f - hgt, p1 + pw - 1, f - 1, '#');
        for (let x = g0; x < p1; x++) set(x, f - hgt, '=');                    // the bridge between the piers
        for (let i = 0; i < 3; i++) set(a + i, f - 2, '=');
        if (flags.spikes && chance(0.6)) for (let x = g0; x < p1; x++) set(x, f, '^');
        reserve(s.resF, a - 1, a + total); reserve(s.resA, a - 1, a + total);
      } else if (what === 'slab') {
        const sl = weighted([[rint(3, 5), 5], [rint(6, 10), 4]]), a = freeSpan(s, sl, sg.a + 1, sg.b - 1, false, true);
        if (a < 0) continue;
        let f = TH; for (let x = a - 1; x <= a + sl; x++) f = Math.min(f, s.F[x]);
        const row = f - pick([4, 4, 5]);
        if (!headroom(s, a - 1, a + sl, row - 3) || !air(a - 1, row - 3, a + sl, f - 1)) continue;
        fill(a, row, a + sl - 1, row, '#');
        // crumbling steps up to it, where the room has them
        if (flags.crumble && chance(0.7)) {
          const left = chance(0.5), c0 = left ? a - 4 : a + sl + 1;
          if (c0 > s.wl && c0 + 2 < TW - 1 - s.wr && !s.resA.slice(c0 - 1, c0 + 4).some(Boolean) && air(c0, f - 6, c0 + 2, f - 1) && s.F[c0] === f && s.F[c0 + 2] === f) {
            for (let i = 0; i < 3; i++) set(c0 + i, f - 2, 'c');
            crumbs.push([c0, f - 2]); reserve(s.resA, c0 - 1, c0 + 3);
          }
        }
        reserve(s.resA, a - 1, a + sl); reserve(s.resF, a, a + sl - 1);
      } else if (what === 'lip') {
        // one-way lips up a sheer wall at the end of the chamber
        const ends = [];
        for (const [c, dir] of [[sg.a, 1], [sg.b, -1]]) {
          const f = s.F[c];
          let wall = true; for (let r = f - 7; r <= f - 1; r++) if (get(c - dir, r) !== '#') wall = false;
          const ll = rint(3, 4), x0 = dir > 0 ? c : c - ll + 1;
          if (wall && !s.resA.slice(x0, x0 + ll).some(Boolean) && air(x0, f - 6, x0 + ll - 1, f - 1) && flatFloor(s, x0, x0 + ll - 1)) ends.push([x0, ll, f]);
        }
        if (!ends.length) continue;
        const [x0, ll, f] = pick(ends);
        for (let i = 0; i < ll; i++) set(x0 + i, f - 3, '=');
        if (air(x0, f - 9, x0 + ll - 1, f - 4) && chance(0.6)) for (let i = 0; i < ll; i++) set(x0 + i, f - 6, '=');
        reserve(s.resA, x0 - 1, x0 + ll); reserve(s.resF, x0, x0 + ll - 1);
      } else if (what === 'pillar') {
        const x = freeSpan(s, 1, sg.a + 2, sg.b - 2, true, true);
        if (x < 0) continue;
        const f = s.F[x];
        if (chance(0.65)) { if (f - 5 - s.Cl[x] < 1 || s.Cl[x] === 0 || !air(x, s.Cl[x], x, f - 1)) continue; fill(x, s.Cl[x], x, f - 5, '#'); reserve(s.resA, x - 1, x + 1); }
        else { if (!flatFloor(s, x - 1, x + 1) || !headroom(s, x - 1, x + 1, f - 6)) continue; fill(x, f - 2, x, f - 1, '#'); reserve(s.resA, x - 1, x + 1); reserve(s.resF, x - 2, x + 2); }
      }
    }
  }

  // ---- the hidden pocket ------------------------------------------------------------
  const room = { id: wr.id, region: wr.biome, type, x: wr.x, y: wr.y, w, h, rows: null, doors: outDoors, mobs: [], props: [], lamps: [], secrets: [] };
  if (secret) {
    const { s, side, pw, ph } = secret, L = side === 'L';
    const wallX = L ? pw + 1 : TW - 2 - pw, f = s.F[L ? s.wl : TW - 1 - s.wr];
    const p0 = L ? 1 : wallX + 1, p1 = L ? pw : TW - 2;
    if (f - ph >= s.y0 + 1 && air(L ? wallX + 1 : wallX - 1, f - 4, L ? wallX + 1 : wallX - 1, f - 1)) {
      fill(p0, f - ph, p1, f - 1, '.');
      fill(wallX, f - 4, wallX, f - 1, '.');
      for (let x = p0; x <= p1; x++) s.F[x] = f;
      room.secrets.push({ cells: [0, 1, 2, 3].map(i => [wallX, f - 4 + i]), cache: [L ? p0 + 1 : p1 - 1, f] });
      room.props.push({ x: L ? p0 + 3 : p1 - 3, y: f, kind: 'urn' });
      secret.box = [p0, f - ph, p1, f - 1];
    }
  }

  // ---- stashes at the ends of the branches, and the seals in front of some ------------
  for (const br of branches) {
    const { s, L, end, gx } = br, x = L ? end + 2 : end - 2, f = s.F[x];
    if (get(x, f) !== '#' || !air(x - 1, f - 3, x + 1, f - 1)) throw new Error('no floor for a stash');
    const st = { x, y: f };
    if (br.gate) {
      // a doorway four tiles tall in a wall across the passage, filled by the seal
      const gf = s.F[gx];
      if (gf !== f) throw new Error('stash floor not flat');
      fill(gx, s.y0, gx, gf - 5, '#');
      const cells = [];
      for (let y = gf - 4; y <= gf - 1; y++) { if (get(gx, y) !== '.') throw new Error('seal blocked'); cells.push([gx, y]); }
      // nothing else may lead in
      const seen = new Set(), todo = [[x, f - 1]];
      while (todo.length) {
        const [cx, cy] = todo.pop(), k = cx + ',' + cy;
        if (!inb(cx, cy) || seen.has(k) || g[cy][cx] === '#' || cx === gx) continue;
        if (L ? cx > gx : cx < gx) throw new Error('seal can be walked round');
        seen.add(k); todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
      }
      (room.gates = room.gates || []).push({ cells, lock: br.gate });
      st.gate = room.gates.length - 1;
    }
    br.at = st;
    (room.stashes = room.stashes || []).push(st);
  }

  // ---- checks on the shell -----------------------------------------------------------
  for (let y = 0; y < TH; y++) for (const x of [0, TW - 1]) {
    const door = outDoors.some(d => (d.side === 'L' ? x === 0 : d.side === 'R' && x === TW - 1) && y >= d.ty && y < d.ty + 4);
    if ((get(x, y) === '.') !== door) throw new Error('side wall broken');
  }
  for (let x = 0; x < TW; x++) {
    if (!sky && (get(x, 0) === '.') !== outDoors.some(d => d.side === 'U' && x >= d.tx && x < d.tx + 4)) throw new Error('roof broken');
    if ((get(x, TH - 1) === '.') !== outDoors.some(d => d.side === 'D' && x >= d.tx && x < d.tx + 4)) throw new Error('floor broken');
  }

  // ---- places to stand, and what stands there -----------------------------------------
  const open = (x, y) => get(x, y) === '.';
  const inSecret = (x, y) => secret && secret.box && x >= secret.box[0] - 1 && x <= secret.box[2] + 1 && y >= secret.box[1] && y <= secret.box[3] + 1;
  const stand = [];                      // [x, floor row, tile, clearance] with at least three clear tiles above
  for (let y = 3; y < TH; y++) for (let x = 1; x < TW - 1; x++) {
    const t = g[y][x];
    if ((t === '#' || t === '=') && open(x, y - 1) && open(x, y - 2) && open(x, y - 3) && !inSecret(x, y)) { let c = 3; while (c < 12 && open(x, y - c - 1)) c++; stand.push([x, y, t, c]); }
  }
  const solidRun = s => { let n = 1; for (const dx of [-1, 1]) for (let i = 1; i < 6; i++) { if (get(s[0] + dx * i, s[1]) === '#' && open(s[0] + dx * i, s[1] - 1)) n++; else break; } return n; };
  const doorDist = s => {
    let best = 99;
    for (const d of outDoors) {
      const dx = d.side === 'L' ? s[0] : d.side === 'R' ? TW - 1 - s[0] : Math.abs(s[0] - (d.tx + 1.5));
      const dy = d.side === 'L' || d.side === 'R' ? Math.abs(s[1] - (d.ty + 4)) : d.side === 'U' ? s[1] : TH - 1 - s[1];
      best = Math.min(best, dx + (dy > 5 ? dy : 0));
    }
    return best;
  };
  const ground = stand.filter(s => s[2] === '#' && solidRun(s) >= 3);
  const nearest = (fx, fy) => { let best = null; for (const s of ground) { const d = Math.abs(s[0] - TW * fx) + Math.abs(s[1] - TH * fy) * 2; if (!best || d < best.d) best = { d, s }; } return best ? [best.s[0], best.s[1]] : [TW >> 1, TH - 2]; };

  const centre = pois.centre || nearest(0.5, 0.9);
  if (type === 'save') room.shrine = centre;
  if (type === 'fast-travel') room.waystone = centre;
  if (type === 'reward') room.altar = centre;
  if (boss) { room.boss = nearest(0.68, 0.9); room.altar = nearest(0.5, 0.9); }
  if (type === 'start') { const far = doors.some(d => d.side === 'L') && !doors.some(d => d.side === 'R'); room.spawn = nearest(far ? 0.8 : 0.2, 0.9); }

  const onStorey = (s, st) => s[1] - 1 >= st.y0 && s[1] - 1 < st.y0 + CH;
  const sealed = s => branches.some(br => br.gate && onStorey(s, br.s) && (br.L ? s[0] <= br.gx + 1 : s[0] >= br.gx - 1));
  const inBranch = (s, br) => onStorey(s, br.s) && (br.L ? s[0] < br.from - 2 : s[0] > br.from + 2);
  if (!calm) {
    for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
      const here = s => s[0] >= cx * CW && s[0] < (cx + 1) * CW && s[1] - 1 >= cy * CH && s[1] - 1 < (cy + 1) * CH;
      let mine = ground.filter(s => here(s) && doorDist(s) >= 7 && solidRun(s) >= 4 && !sealed(s));
      const roomy = mine.filter(s => s[3] >= 6);
      if (roomy.length >= 3) mine = roomy;
      if (!mine.length) continue;
      if (type === 'start' && room.spawn && Math.abs(cx * CW + 12 - room.spawn[0]) < 14) continue;
      const packs = type === 'start' ? 1 : (chance(0.7) ? 1 : 0) + (chance(0.12) ? 1 : 0);
      for (let k = 0; k < packs; k++) {
        const s = pick(mine);
        if (room.mobs.some(m => Math.abs(m.x - s[0]) < 6 && Math.abs(m.y - s[1]) < 4)) continue;
        // the kit's slots per spawner: 1 (72), 2 (37), 3 (36), 4 (10), 5 (3), as far as the ledge has room
        const size = type === 'start' ? 1 : Math.min(weighted([[1, 72], [2, 37], [3, 36], [4, 10], [5, 3]]), Math.max(1, solidRun(s) >> 1));
        let brutes = 0;
        const types = Array.from({ length: size }, () => opt.role(weighted(opt.mobMix))).map(t => (t === 'brute' && brutes++ ? 'grunt' : t));
        room.mobs.push({ x: s[0], y: s[1], types: type === 'start' ? ['grunt'] : types, ambush: type !== 'start' && chance(0.42) });
      }
    }
  }
  // no room stands empty
  if (!calm && type !== 'start' && !room.mobs.length) {
    const mine = ground.filter(s => doorDist(s) >= 7 && solidRun(s) >= 4 && !sealed(s));
    if (mine.length) { const s = pick(mine); room.mobs.push({ x: s[0], y: s[1], types: Array.from({ length: rint(1, 2) }, () => opt.role(weighted(opt.mobMix))), ambush: false }); }
  }
  // an open stash has a pack standing between it and the way in
  for (const br of branches) {
    if (br.gate || room.mobs.some(m => inBranch([m.x, m.y], br))) continue;
    const mine = ground.filter(s => inBranch(s, br) && solidRun(s) >= 4 && Math.abs(s[0] - br.at.x) >= 4 && doorDist(s) >= 7 && !room.mobs.some(m => Math.abs(m.x - s[0]) < 6 && Math.abs(m.y - s[1]) < 4));
    if (!mine.length) continue;
    const s = pick(mine);
    let brutes = 0;
    const types = Array.from({ length: Math.min(rint(2, 3), Math.max(1, solidRun(s) >> 1)) }, () => opt.role(weighted(opt.mobMix))).map(t => (t === 'brute' && brutes++ ? 'grunt' : t));
    room.mobs.push({ x: s[0], y: s[1], types, ambush: false, guard: true });
  }
  // candles and urns on the floors, lamps hanging in the vaults
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    const mine = stand.filter(s => s[2] === '#' && s[0] >= cx * CW && s[0] < (cx + 1) * CW && s[1] - 1 >= cy * CH && s[1] - 1 < (cy + 1) * CH && doorDist(s) >= 3);
    const n = calm ? rint(1, 2) : rint(1, 3);
    for (let k = 0; k < n && mine.length; k++) {
      const s = pick(mine);
      if (room.props.some(p => Math.abs(p.x - s[0]) < 2 && p.y === s[1])) continue;
      if ([room.shrine, room.waystone, room.altar, room.boss, room.spawn, ...(room.stashes || []).map(o => [o.x, o.y])].some(p => p && Math.abs(p[0] - s[0]) < 2 && p[1] === s[1])) continue;
      room.props.push({ x: s[0], y: s[1], kind: chance(0.5) ? 'candle' : 'urn' });
    }
    for (let k = 0; k < 2; k++) {
      const x = cx * CW + rint(3, CW - 4);
      let y = cy * CH; while (y < cy * CH + 6 && get(x, y) === '#') y++;
      if (y > cy * CH && y < cy * CH + 6 && air(x, y, x, y + 4) && !room.lamps.some(l => Math.abs(l[0] - x) < 5 && Math.abs(l[1] - y) < 5)) room.lamps.push([x, y + 1]);
    }
  }
  if (sideEnds) room.sideEnds = sideEnds;
  if (!room.secrets.length) delete room.secrets;
  if (sky) room.sky = true;

  room.rows = g.map(r => r.join(''));
  return room;
}

module.exports = { buildRoom, CW, CH };
