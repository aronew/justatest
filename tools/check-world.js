#!/usr/bin/env node
// Proves the built world can be played: loads the game in a headless browser and, for every
// room, runs a movement search with the real player physics (walks, jumps, double jumps, dashes,
// drops, wall kicks) from each door. Every other door, the door you came in by, the room's shrine,
// waystone, altar and boss spot, and the ground every enemy pack stands on must be reachable, and
// there must be no place you can get into but not out of. All locks are treated as open, crumbling
// platforms as already fallen and timed spikes as always out, so no route depends on either;
// hidden pockets stay walled up. Chests and the charms behind seals must be reachable too.
//
//   node tools/check-world.js            every room
//   node tools/check-world.js 3 5 17     only these rooms
//
// Needs Playwright (npm i playwright). Exits with 1 if anything is out of reach.
const path = require('path');
const { chromium } = require('playwright');
const ids = process.argv.slice(2).map(Number);
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
  pg.on('pageerror', e => console.log('PAGEERR ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 5).join('\n')));
  await pg.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await pg.waitForTimeout(300);
  await pg.evaluate(() => {
    LAB.manual('tower');
    const Tw = LAB.Tower, G = LAB.G, p = G.player;
    for (const room of WORLD.rooms) { Tw.s.dead[room.id] = 1; Tw.s.arenas[room.id] = 1; Tw.s.bosses[room.id] = 1; Tw.s.taken['a' + room.id] = Tw.s.taken['b' + room.id] = Tw.s.taken['r' + room.id] = 1; for (const d of room.doors) Tw.s.open[Tw.edge(room.id, d.to)] = 1; (room.gates || []).forEach((gt, k) => { Tw.s.open['g' + room.id + '.' + k] = 1; }); }
    Tw.save = () => {};
    let exitDoor = null, spiked = false;
    Tw.travel = d => { exitDoor = d; };
    Tw.spikeHit = () => { spiked = true; };
    Tw.trapPhase = () => 60;
    const strip = () => { for (const cr of Tw.rt.crumbs) for (let i = 0; i < cr.n; i++) Tiles.set(cr.x + i, cr.y, T.AIR); Tw.rt.crumbs = []; };
    const ACT = ['left', 'right', 'down', 'jump', 'dash'];
    const JUMPS = [[0], [0, 22], [0, 38], [0, 9], [], [0, 30]];
    const scripts = [];
    for (const dir of [-1, 1]) { scripts.push({ dir, until: 9 }); scripts.push({ dir, until: 60 }); scripts.push({ dir, dash: 0, until: 30 }); }
    scripts.push({ dir: 0, down: true });
    for (const j of JUMPS) for (const dm of ['L', 'R', '0', 'lateL', 'lateR', 'earlyL', 'earlyR', 'midL', 'midR', 'longL', 'longR']) {
      if (!j.length) continue;
      const dir = dm.endsWith('L') ? -1 : dm.endsWith('R') ? 1 : 0;
      const from = dm.startsWith('late') ? 16 : 0, until = dm.startsWith('early') ? 14 : dm.startsWith('mid') ? 26 : dm.startsWith('long') ? 40 : 999;
      scripts.push({ dir, from, until, jumps: j });
      if (dir && !dm.startsWith('early')) { scripts.push({ dir, from, until, jumps: j, dash: j[j.length - 1] + 20 }); }
    }
    for (const dir of [-1, 1]) for (const dj of [false, true]) scripts.push({ dir, kick: true, dj });      // climb by wall kicks
    const key = () => Math.floor(p.x / 32) + ',' + Math.round(p.y / 8);
    const place = n => {
      if (p.move) endMove(p);
      Input.clearAll(); for (const k in Input.buf) Input.buf[k] = 0;
      Object.assign(p, { x: n.x, y: n.y - 0.5, px: n.x, py: n.y, vx: 0, vy: 0, grounded: false, ground: null, dashT: 0, dashCd: 0, airDash: true, dropT: 0, coyote: 0, hitstun: 0, landLag: 0, damage: 0, invuln: 0, dead: false, jumpHeld: false, tumble: false, facing: 1 });
      G.hitstop = 0; G.enemies.length = 0; exitDoor = null; spiked = false;
      for (let i = 0; i < 3; i++) Game.step();
    };
    window.searchRoom = id => {
      const room = WORLD.rooms[id], t0 = performance.now();
      Tw.room = null; Tw.enter(id, { x: 100, y: 100 }); strip();
      Tw.rt.altar = null; Tw.rt.boss = null; Tw.rt.spawners = [];
      const nodes = new Map(), edges = new Map(), exits = new Map(), queue = [];
      const add = () => { const k = key(); if (!nodes.has(k)) { nodes.set(k, { x: p.x, y: p.y }); queue.push(k); } return k; };
      const starts = {};
      for (const d of room.doors) {
        Tw.enter(id, { door: d, vx: 0, vy: 0 }); strip(); Tw.rt.altar = null; Tw.rt.boss = null; Tw.rt.spawners = [];
        Input.clearAll(); exitDoor = null;
        for (let i = 0; i < 90 && !(p.grounded && i > 5); i++) Game.step();
        starts[d.side + d.to] = add();
      }
      if (room.spawn) { place({ x: (room.spawn[0] + 0.5) * 64, y: room.spawn[1] * 64 }); starts.spawn = add(); }
      let trials = 0;
      while (queue.length) {
        const k = queue.shift(), n = nodes.get(k), out = new Set(), ex = new Set();
        for (const sc of scripts) {
          place(n);
          if (!p.grounded) break;
          if (sc.down && !(p.ground && p.ground.soft)) continue;
          trials++; FX.reset();
          let still = 0, kd = sc.dir, kj = false;
          for (let f = 0; f < (sc.kick ? 260 : 170); f++) {
            const dirOn = sc.kick || (f >= (sc.from || 0) && f < (sc.until === undefined ? 999 : sc.until));
            let jh = !!sc.jumps && sc.jumps.some(jf => f >= jf && f < jf + 26);      // held through the float
            if (sc.jumps && sc.jumps.includes(f + 1)) jh = false;                // release before the next press
            if (sc.kick) {
              // jump toward a wall, then kick off every wall touched, steering at the far side each time
              const touch = !p.grounded && p.wallT > 0 && p.wallLock <= 0 && f > 8;
              const want = f === 0 || (sc.dj && f === 16) || touch;
              if (touch && !kj) kd = -p.wallDir;
              jh = want && !kj; kj = jh || (kj && !want && p.vy < 0);
              if (!jh && kj) jh = true;
            }
            Input.set('key', 'left', dirOn && (sc.kick ? kd : sc.dir) < 0); Input.set('key', 'right', dirOn && (sc.kick ? kd : sc.dir) > 0);
            Input.set('key', 'jump', jh);
            Input.set('key', 'dash', sc.dash !== undefined && f >= sc.dash && f < sc.dash + 2);
            Input.set('key', 'down', !!sc.down && f < 3);
            Game.step();
            if (exitDoor) { ex.add(exitDoor.side + exitDoor.to); break; }
            if (spiked || !isFinite(p.x + p.y)) break;
            if (p.grounded && f > 3 && Math.abs(p.vx) < 0.6) { if (++still >= 3 && f >= Math.min(sc.until || 0, 60)) { out.add(add()); break; } } else still = 0;
          }
        }
        edges.set(k, out); exits.set(k, ex);
      }
      // reachability from each start
      const res = {};
      const marks = {};
      if (room.shrine) marks.shrine = room.shrine; if (room.waystone) marks.waystone = room.waystone; if (room.altar) marks.altar = room.altar; if (room.boss) marks.bossSpot = room.boss;
      (room.chests || []).forEach((ch, i) => { marks['chest' + i] = ch; });
      (room.mobs || []).forEach((m, i) => { marks['pack' + i + '@' + m.x + ',' + m.y] = [m.x, m.y]; });      // enemies must stand where you can get at them
      for (const [name, k0] of Object.entries(starts)) {
        const seen = new Set([k0]), st = [k0], got = new Set();
        while (st.length) { const k = st.pop(); for (const e of exits.get(k) || []) got.add(e); for (const o of edges.get(k) || []) if (!seen.has(o)) { seen.add(o); st.push(o); } }
        for (const [m, pos] of Object.entries(marks)) {
          const mx = (pos[0] + 0.5) * 64, my = pos[1] * 64;
          for (const k of seen) { const n = nodes.get(k); if (Math.abs(n.x - mx) < (m.startsWith('pack') ? 200 : 50) && Math.abs(n.y - my) < 90) { got.add(m); break; } }
        }
        res[name] = [...got].sort();
      }
      // places you can get into but not out of
      const all = new Set(); for (const k0 of Object.values(starts)) { const st = [k0]; all.add(k0); while (st.length) { const k = st.pop(); for (const o of edges.get(k) || []) if (!all.has(o)) { all.add(o); st.push(o); } } }
      const canLeave = new Set(); for (const k of all) if ((exits.get(k) || new Set()).size) canLeave.add(k);
      for (let grew = true; grew;) { grew = false; for (const k of all) if (!canLeave.has(k)) for (const o of edges.get(k) || []) if (canLeave.has(o)) { canLeave.add(k); grew = true; break; } }
      const stuck = [...new Set([...all].filter(k => !canLeave.has(k)).map(k => { const n = nodes.get(k); return Math.floor(n.x / 64) + ',' + Math.floor(n.y / 64); }))];
      return { id, type: room.type, size: room.w + 'x' + room.h, nodes: nodes.size, trials, ms: Math.round(performance.now() - t0), res, stuck, want: room.doors.map(d => d.side + d.to).concat(Object.keys(marks)).sort() };
    };
  });
  const n = await pg.evaluate(() => WORLD.rooms.length);
  let bad = 0;
  for (const id of (ids.length ? ids : Array.from({ length: n }, (_, i) => i))) {
    const r = await pg.evaluate(i => window.searchRoom(i), id);
    const lines = [];
    if (r.stuck.length) { lines.push(`   CAN GET IN BUT NOT OUT at tiles ${r.stuck.slice(0, 12).join(' ')}`); bad++; }
    for (const [from, got] of Object.entries(r.res)) {
      const miss = r.want.filter(w => !got.includes(w));
      if (miss.length) { lines.push(`   from ${from}: CANNOT REACH ${miss.join(' ')}`); bad++; }
    }
    console.log(`room ${r.id} ${r.type} ${r.size}: ${r.nodes} nodes, ${r.trials} trials, ${r.ms} ms${lines.length ? '\n' + lines.join('\n') : '  ok'}`);
  }
  console.log(bad ? `${bad} problems` : 'every door reachable from every door');
  await b.close();
  process.exit(bad ? 1 : 0);
})();
