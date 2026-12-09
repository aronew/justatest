'use strict';
// Drawing. The scene goes straight to the visible canvas; glowing effects go to
// an offscreen layer that is added back sharp plus three blurred copies (bloom).

const Render = (() => {
  let cv, c, glowCv, g, blurs = [], bgCv, vigCv, hurtCv;
  const FONT = '"Anton", "Impact", "Haettenschweiler", "Arial Narrow Bold", "Arial Narrow", sans-serif';
  const SKIN = {
    player: { hi: '#ff958c', mid: '#e2332c', lo: '#6f0d13', rim: 'rgba(255,190,180,0.7)', eye: '#fff4e8' },
    dummy: { hi: '#b9c4d6', mid: '#6d7c96', lo: '#2a3242', rim: 'rgba(215,225,240,0.7)', eye: '#f2f6ff' },
    grunt: { hi: '#93c3ff', mid: '#2e6fe2', lo: '#0f2760', rim: 'rgba(190,215,255,0.7)', eye: '#eaf4ff' },
    hopper: { hi: '#b8ffb0', mid: '#2fbf5a', lo: '#0c4a24', rim: 'rgba(200,255,205,0.7)', eye: '#f2fff0' },
    brute: { hi: '#d5b0ff', mid: '#7a3fd6', lo: '#2b1160', rim: 'rgba(225,200,255,0.7)', eye: '#ffe9a8' },
    charger: { hi: '#ffc98f', mid: '#e0782a', lo: '#5e2408', rim: 'rgba(255,222,185,0.7)', eye: '#fff2dc' },
    archer: { hi: '#fff0a8', mid: '#d9a520', lo: '#5a3c06', rim: 'rgba(255,244,190,0.7)', eye: '#fffbe6' },
    swooper: { hi: '#ffb3d0', mid: '#e0457f', lo: '#5c0f30', rim: 'rgba(255,200,222,0.7)', eye: '#ffffff' },
    warden: { hi: '#9a9cab', mid: '#3d3e4b', lo: '#101016', rim: 'rgba(255,96,84,0.85)', eye: '#ff4a3a' },
    bellkeeper: { hi: '#a6fff0', mid: '#1f9c8a', lo: '#06302c', rim: 'rgba(170,255,240,0.85)', eye: '#eafffb' },
  };
  // Tower looks, one per region.
  const TINT = [
    { bg0: '#34343f', bg1: '#17171d', wall: '#1c1d26', lit: 'rgba(214,218,240,0.55)', band: 'rgba(130,134,165,0.2)', dark: '#07070a', lamp: 'orange' },
    { bg0: '#2a3d42', bg1: '#121b1e', wall: '#17242a', lit: 'rgba(190,240,235,0.55)', band: 'rgba(110,165,170,0.2)', dark: '#05090a', lamp: 'teal' },
  ];
  const MAP = { x: 30, y: 92, cw: 10, ch: 6 };
  let edges = { sides: [], unders: [] };
  const PILLARS = [];
  let shakeX = 0, shakeY = 0;

  const make = (w, h) => { const e = document.createElement('canvas'); e.width = Math.ceil(w); e.height = Math.ceil(h); return e; };

  function init(canvas) {
    cv = canvas; c = cv.getContext('2d');
    glowCv = make(W, H); g = glowCv.getContext('2d');
    blurs = [make(W / 2, H / 2), make(W / 4, H / 4), make(W / 8, H / 8), make(W / 16, H / 16)];

    bgCv = make(W, H);
    const b = bgCv.getContext('2d');
    b.fillStyle = '#08080b'; b.fillRect(0, 0, W, H);
    let gr = b.createRadialGradient(W / 2, H * 0.52, 40, W / 2, H * 0.52, 760);
    gr.addColorStop(0, '#2b2b33'); gr.addColorStop(0.45, '#17171c'); gr.addColorStop(1, 'rgba(8,8,11,0)');
    b.fillStyle = gr; b.fillRect(0, 0, W, H);

    const vignette = (rgb, inner, a) => {
      const cvs = make(W, H), v = cvs.getContext('2d');
      const vg = v.createRadialGradient(W / 2, H / 2, inner, W / 2, H / 2, 800);
      vg.addColorStop(0, `rgba(${rgb},0)`); vg.addColorStop(1, `rgba(${rgb},${a})`);
      v.fillStyle = vg; v.fillRect(0, 0, W, H);
      return cvs;
    };
    vigCv = vignette('0,0,0', 300, 0.72);
    hurtCv = vignette('255,30,40', 240, 0.9);

    for (let i = 0; i < 14; i++) {
      PILLARS.push({ x: -900 + i * 230 + rand(-60, 60), w: rand(40, 120), h: rand(260, 900), shade: rand(0.5, 1) });
    }

    for (const t of TINT) {
      t.bg = make(W, H);
      const tb = t.bg.getContext('2d');
      tb.fillStyle = '#08080b'; tb.fillRect(0, 0, W, H);
      const tg = tb.createRadialGradient(W / 2, H * 0.5, 40, W / 2, H * 0.5, 820);
      tg.addColorStop(0, t.bg0); tg.addColorStop(0.5, t.bg1); tg.addColorStop(1, 'rgba(8,8,11,0)');
      tb.fillStyle = tg; tb.fillRect(0, 0, W, H);
      // masonry: two courses of blocks, staggered
      const m = make(128, 64), mc = m.getContext('2d');
      mc.fillStyle = t.wall; mc.fillRect(0, 0, 128, 64);
      mc.fillStyle = 'rgba(255,255,255,0.025)';
      mc.fillRect(2, 2, 62, 30); mc.fillRect(98, 34, 30, 30); mc.fillRect(0, 34, 30, 30);
      mc.fillStyle = 'rgba(0,0,0,0.34)';
      mc.fillRect(0, 0, 128, 2); mc.fillRect(0, 32, 128, 2);
      mc.fillRect(0, 0, 2, 32); mc.fillRect(64, 0, 2, 32); mc.fillRect(32, 32, 2, 32); mc.fillRect(96, 32, 2, 32);
      t.pat = c.createPattern(m, 'repeat');
    }
  }

  function world(ctx, parallax = 1) {
    const cam = G.cam;
    const z = lerp(1, cam.zoom + cam.punch, parallax);
    ctx.setTransform(z, 0, 0, z, W / 2 - (CENTER_X + (cam.x - CENTER_X) * parallax) * z + shakeX * parallax,
      H / 2 - (330 + (cam.y - 330) * parallax) * z + shakeY * parallax);
  }
  // World position to screen pixels (ignoring shake).
  function toScreen(x, y) {
    const z = G.cam.zoom + G.cam.punch;
    return [W / 2 + (x - G.cam.x) * z, H / 2 + (y - G.cam.y) * z];
  }

  // ---- scene ------------------------------------------------------------

  function drawBackdrop() {
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (Tiles.on && Tower.room.sky) {
      // a courtyard: night sky, a low moon, and the tower's far walls against it
      const sk = c.createLinearGradient(0, 0, 0, H);
      sk.addColorStop(0, '#0a0c18'); sk.addColorStop(0.6, '#1b2036'); sk.addColorStop(1, '#2c2a3a');
      c.fillStyle = sk; c.fillRect(0, 0, W, H);
      const mx = W * 0.72 - G.cam.x * 0.02, my = 150 - G.cam.y * 0.02;
      c.fillStyle = 'rgba(214,220,255,0.06)'; c.beginPath(); c.arc(mx, my, 150, 0, TAU); c.fill();
      c.fillStyle = 'rgba(214,220,255,0.1)'; c.beginPath(); c.arc(mx, my, 84, 0, TAU); c.fill();
      c.fillStyle = '#d9dcef'; c.beginPath(); c.arc(mx, my, 46, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 70; i++) { const tw = 0.5 + 0.5 * Math.sin(G.frame * 0.03 + i * 2.4); c.globalAlpha = 0.25 + 0.5 * tw * hash(i, 3, 1); c.fillRect(hash(i, 1, 1) * W, hash(i, 2, 1) * H * 0.8, 2, 2); }
      c.globalAlpha = 1;
      world(c, 0.3);
      for (const p of PILLARS) { c.fillStyle = `rgba(${10 + 6 * p.shade | 0},${11 + 6 * p.shade | 0},${20 + 8 * p.shade | 0},0.92)`; c.fillRect(p.x, 900 - p.h, p.w * 1.6, p.h + 900); c.fillRect(p.x - 8, 900 - p.h - 14, p.w * 1.6 + 16, 14); }
      return;
    }
    if (Tiles.on) {
      // far columns and beams, kept faint so they never read as walls
      c.drawImage(TINT[Tower.room.region].bg, 0, 0);
      world(c, 0.3);
      c.fillStyle = 'rgba(8,8,12,0.42)';
      for (const p of PILLARS) c.fillRect(p.x, -900, p.w * 0.8, 3600);
      for (let y = -600; y < 2000; y += 420) c.fillRect(-1200, y, 4800, 26);
      return;
    }
    c.drawImage(bgCv, 0, 0);
    world(c, 0.3);
    for (const p of PILLARS) {
      c.fillStyle = `rgba(${24 * p.shade | 0},${24 * p.shade | 0},${30 * p.shade | 0},0.75)`;
      c.fillRect(p.x, 760 - p.h, p.w, p.h + 600);
    }
  }

  // ---- tower rooms ------------------------------------------------------

  const hash = (x, y, k) => { const n = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453; return n - Math.floor(n); };
  function viewTiles() {
    const z = G.cam.zoom + G.cam.punch, hw = W / 2 / z + 70, hh = H / 2 / z + 70;
    return [Math.floor((G.cam.x - hw) / TILE), Math.floor((G.cam.x + hw) / TILE), Math.floor((G.cam.y - hh) / TILE), Math.floor((G.cam.y + hh) / TILE)];
  }
  function doorMid(d) {
    if (d.side === 'L') return [0, (d.ty + 2) * TILE];
    if (d.side === 'R') return [Tiles.pw, (d.ty + 2) * TILE];
    return [(d.tx + 2) * TILE, d.side === 'U' ? 0 : Tiles.ph];
  }
  // Everything beyond the room is rock, apart from the passages behind its doors.
  function drawOutside(fill, dark) {
    const M = 1400, pw = Tiles.pw, ph = Tiles.ph;
    c.fillStyle = fill;
    c.fillRect(-M, -M, M, ph + 2 * M); c.fillRect(pw, -M, M, ph + 2 * M);
    if (!Tower.room.sky) c.fillRect(0, -M, pw, M);
    c.fillRect(0, ph, pw, M);
    c.fillStyle = dark;
    for (const d of Tower.room.doors) {
      if (d.side === 'L') c.fillRect(-M, d.ty * TILE, M, 4 * TILE);
      else if (d.side === 'R') c.fillRect(pw, d.ty * TILE, M, 4 * TILE);
      else if (d.side === 'U') c.fillRect(d.tx * TILE, -M, 4 * TILE, M);
      else c.fillRect(d.tx * TILE, ph, 4 * TILE, M);
    }
  }
  function buildEdges() {
    Tiles.build();
    const sides = [], unders = [], w = Tiles.w, h = Tiles.h;
    const wall = (x, y) => { const t = Tiles.g[y * w + x]; return t === T.SOLID || t === T.SECRET || t === T.TRAP; };
    const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && Tiles.top(x, y) === null;
    for (let x = 0; x < w; x++) for (const d of [-1, 1]) {
      for (let y = 0; y < h; y++) {
        if (!(wall(x, y) && open(x + d, y))) continue;
        let y1 = y;
        while (y1 + 1 < h && wall(x, y1 + 1) && open(x + d, y1 + 1)) y1++;
        sides.push({ x, d, y0: y, y1 });
        y = y1;
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!(wall(x, y) && open(x, y + 1))) continue;
      let x1 = x;
      while (x1 + 1 < w && wall(x1 + 1, y) && open(x1 + 1, y + 1)) x1++;
      unders.push({ y, x0: x, x1 });
      x = x1;
    }
    edges = { sides, unders };
  }

  function drawRoom(flat) {
    if (Tiles.dirty) buildEdges();
    const tint = TINT[Tower.room.region], [c0, c1, r0, r1] = viewTiles();
    if (flat) {
      drawOutside(flat, flat);
      c.fillStyle = flat;
      for (const r of Tiles.runs) {
        if (r.y < r0 || r.y > r1 || r.x1 < c0 || r.x0 > c1) continue;
        const x = r.x0 * TILE, y = r.y * TILE, w = (r.x1 - r.x0 + 1) * TILE;
        if (r.t === T.ONEWAY || r.t === T.CRUMB) c.fillRect(x, y, w, r.t === T.CRUMB ? 16 : 6);
        else if (r.t === T.HALF) c.fillRect(x, y + 32, w, 32);
        else if (r.t === T.SPIKE) c.fillRect(x, y + 44, w, 20);
        else c.fillRect(x, y, w, TILE);
      }
      return;
    }
    drawOutside(tint.pat, tint.dark);
    for (const r of Tiles.runs) {
      if (r.y < r0 || r.y > r1 || r.x1 < c0 || r.x0 > c1) continue;
      const x = r.x0 * TILE, y = r.y * TILE, w = (r.x1 - r.x0 + 1) * TILE;
      switch (r.t) {
        case T.ONEWAY: {
          c.fillStyle = '#3d3e4b'; c.fillRect(x, y, w, 12);
          c.fillStyle = '#23242c'; c.fillRect(x, y + 8, w, 4);
          c.fillStyle = tint.lit; c.fillRect(x, y, w, 2);
          c.fillStyle = 'rgba(0,0,0,0.3)';
          for (let px = x + TILE; px < x + w; px += TILE) c.fillRect(px - 1, y + 2, 2, 10);
          break;
        }
        case T.CRUMB: {
          // a cracked slab; it shudders once something has stood on it
          for (const cr of Tower.rt.crumbs) {
            if (cr.y !== r.y || cr.x < r.x0 || cr.x > r.x1 || cr.state === 2) continue;
            const px = cr.x * TILE + (cr.state === 1 ? Math.sin(G.frame * 1.9 + cr.x) * 3 : 0), py = y + (cr.state === 1 ? Math.cos(G.frame * 2.3 + cr.x) * 2 : 0), pw = cr.n * TILE;
            c.fillStyle = '#4a4b58'; c.fillRect(px + 2, py, pw - 4, 18);
            c.fillStyle = '#2a2b34'; c.fillRect(px + 2, py + 13, pw - 4, 5);
            c.fillStyle = tint.lit; c.fillRect(px + 2, py, pw - 4, 2);
            c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 2; c.beginPath();
            for (let i = 0; i < cr.n; i++) { const qx = px + i * TILE + 14 + hash(cr.x + i, cr.y, 1) * 30; c.moveTo(qx, py + 2); c.lineTo(qx + 7, py + 9); c.lineTo(qx - 3, py + 17); }
            c.stroke();
          }
          break;
        }
        case T.HALF:
          c.fillStyle = tint.pat; c.fillRect(x, y + 32, w, 32);
          c.fillStyle = tint.lit; c.fillRect(x, y + 32, w, 2);
          c.fillStyle = tint.band; c.fillRect(x, y + 34, w, 6);
          break;
        case T.SPIKE: {
          c.fillStyle = tint.pat; c.fillRect(x, y + 46, w, 18);
          for (let px = x; px < x + w; px += 16) {
            c.fillStyle = '#9a9eb0';
            c.beginPath(); c.moveTo(px, y + 48); c.lineTo(px + 8, y + 12); c.lineTo(px + 16, y + 48); c.closePath(); c.fill();
            c.fillStyle = '#4b4e5d';
            c.beginPath(); c.moveTo(px + 8, y + 12); c.lineTo(px + 16, y + 48); c.lineTo(px + 8, y + 48); c.closePath(); c.fill();
            c.fillStyle = '#ff5a4a'; c.fillRect(px + 7, y + 12, 2, 6);
          }
          break;
        }
        case T.GATE: {
          c.fillStyle = '#0c0508'; c.fillRect(x, y, w, TILE);
          for (let px = x + 8; px < x + w; px += 21) {
            c.fillStyle = '#7d0f1c'; c.fillRect(px, y, 8, TILE);
            c.fillStyle = '#ff5a4a'; c.fillRect(px + 2, y, 2, TILE);
          }
          break;
        }
        default: {
          c.fillStyle = tint.pat; c.fillRect(x, y, w, TILE);
          for (let tx = r.x0; tx <= r.x1 && r.t !== T.SOLID && r.t !== T.TRAP; tx++) drawLockTile(r.t, tx, r.y);
        }
      }
    }
    c.fillStyle = 'rgba(0,0,0,0.36)';
    for (const u of edges.unders) if (u.y >= r0 && u.y <= r1) c.fillRect(u.x0 * TILE, (u.y + 1) * TILE - 8, (u.x1 - u.x0 + 1) * TILE, 8);
    c.fillStyle = 'rgba(160,166,200,0.15)';
    for (const sd of edges.sides) if (sd.x >= c0 && sd.x <= c1) c.fillRect(sd.x * TILE + (sd.d < 0 ? 0 : TILE - 3), sd.y0 * TILE, 3, (sd.y1 - sd.y0 + 1) * TILE);
    for (const t of Tiles.tops) {
      if (t.y < r0 || t.y > r1) continue;
      const x = t.x0 * TILE, w = (t.x1 - t.x0 + 1) * TILE;
      c.fillStyle = tint.band; c.fillRect(x, t.y * TILE + 2, w, 7);
      c.fillStyle = tint.lit; c.fillRect(x, t.y * TILE, w, 2);
    }
    if (Tower.rt.traps.length) drawTraps();
  }
  // Timed spikes: slotted blocks whose open faces sprout spikes.
  function drawTraps() {
    const reach = Tower.trapReach(), [c0, c1, r0, r1] = viewTiles();
    for (const [tx, ty] of Tower.rt.traps) {
      if (tx < c0 || tx > c1 || ty < r0 || ty > r1) continue;
      const x = tx * TILE, y = ty * TILE;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        if (Tiles.top(tx + dx, ty + dy) !== null || tx + dx < 0 || tx + dx >= Tiles.w) continue;
        c.save(); c.translate(x + 32, y + 32); c.rotate(dx ? dx * Math.PI / 2 : dy > 0 ? Math.PI : 0);
        c.fillStyle = '#101016'; c.fillRect(-28, -32, 56, 5);
        if (reach > 0) for (let i = -24; i < 24; i += 16) {
          const len = 30 * reach;
          c.fillStyle = '#9a9eb0'; c.beginPath(); c.moveTo(i, -30); c.lineTo(i + 8, -30 - len); c.lineTo(i + 16, -30); c.closePath(); c.fill();
          c.fillStyle = '#4b4e5d'; c.beginPath(); c.moveTo(i + 8, -30 - len); c.lineTo(i + 16, -30); c.lineTo(i + 8, -30); c.closePath(); c.fill();
          if (reach >= 1) { c.fillStyle = '#ff5a4a'; c.fillRect(i + 7, -30 - len, 2, 6); }
        }
        c.restore();
      }
    }
  }
  // Cracked walls, hidden walls and relic seals, drawn over the masonry.
  function drawLockTile(t, tx, ty) {
    const x = tx * TILE, y = ty * TILE;
    if (t === T.SEAL) {
      const col = Tower.sealCol(tx, ty);
      c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x, y, TILE, TILE);
      c.strokeStyle = rgba(col, 0.9); c.lineWidth = 3;
      c.strokeRect(x + 5, y + 5, TILE - 10, TILE - 10);
      c.beginPath(); c.moveTo(x + 32, y + 14); c.lineTo(x + 48, y + 32); c.lineTo(x + 32, y + 50); c.lineTo(x + 16, y + 32); c.closePath(); c.stroke();
      return;
    }
    if (t === T.BAR) {
      // an iron grille; on the side it opens from, a heavy bar lies across it
      const handle = Tower.barHandle(tx, ty);
      c.fillStyle = '#07080c'; c.fillRect(x, y, TILE, TILE);
      for (let px = x + 6; px < x + TILE; px += 20) {
        c.fillStyle = '#4a4d5c'; c.fillRect(px, y, 8, TILE);
        c.fillStyle = 'rgba(214,218,240,0.45)'; c.fillRect(px + 1, y, 2, TILE);
      }
      c.fillStyle = '#2b2c37'; c.fillRect(x, y + 28, TILE, 8);
      if (handle && ty % 2 === 0) {
        c.fillStyle = '#7a4a22'; c.fillRect(x - 4, y + 40, TILE + 8, 16);
        c.fillStyle = `rgb(${COL.yellow})`; c.fillRect(x - 4, y + 40, TILE + 8, 3); c.fillRect(x + 26, y + 36, 12, 24);
      }
      return;
    }
    const secret = t === T.SECRET;
    c.strokeStyle = secret ? 'rgba(0,0,0,0.5)' : 'rgba(255,214,150,0.9)';
    c.lineWidth = secret ? 1.5 : 2.5; c.lineJoin = 'round';
    for (let k = 0; k < (secret ? 1 : 2); k++) {
      c.beginPath();
      c.moveTo(x + 8 + hash(tx, ty, k) * 48, y + 2);
      c.lineTo(x + 12 + hash(tx, ty, k + 3) * 40, y + 22);
      c.lineTo(x + 8 + hash(tx, ty, k + 5) * 48, y + 40);
      c.lineTo(x + 14 + hash(tx, ty, k + 7) * 36, y + 62);
      c.stroke();
    }
  }

  function drawPedestal(x, y, w, h) {
    c.fillStyle = '#2b2c37'; c.fillRect(x - w / 2, y - h, w, h);
    c.fillStyle = '#3c3d4a'; c.fillRect(x - w / 2 - 5, y - h, w + 10, 6); c.fillRect(x - w / 2 - 5, y - 6, w + 10, 6);
    c.fillStyle = 'rgba(214,218,240,0.5)'; c.fillRect(x - w / 2 - 5, y - h, w + 10, 2);
  }
  function gem(x, y, r, col, rot = 0) {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = `rgb(${COL[col]})`;
    c.beginPath(); c.moveTo(0, -r * 1.3); c.lineTo(r * 0.8, 0); c.lineTo(0, r * 1.3); c.lineTo(-r * 0.8, 0); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath(); c.moveTo(0, -r * 1.3); c.lineTo(r * 0.8, 0); c.lineTo(0, -r * 0.1); c.closePath(); c.fill();
    c.restore();
  }
  const altarCol = a => (a.kind === 'relic' ? RELICS[Tower.room.grants].col : 'yellow');

  // Things that stand in the room: lamps, candles, urns, the shrine, waystone and altar, bolts.
  function drawRoomProps() {
    const rt = Tower.rt, room = Tower.room, f = G.frame;
    for (const l of rt.lamps) {
      if (l.veil !== undefined) continue;
      const sway = Math.sin(f * 0.02 + l.seed) * 5;
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(l.x, l.top); c.lineTo(l.x + sway, l.y - 14); c.stroke();
      c.fillStyle = '#2b2c37'; c.fillRect(l.x + sway - 9, l.y - 16, 18, 5); c.fillRect(l.x + sway - 7, l.y + 10, 14, 4);
      c.fillStyle = `rgb(${COL.hot})`; c.fillRect(l.x + sway - 5, l.y - 11, 10, 21);
    }
    for (const pr of rt.props) {
      if (!pr.alive || pr.veil !== undefined) continue;
      if (pr.kind === 'candle') {
        c.fillStyle = '#2b2c37'; c.fillRect(pr.x - 7, pr.y - 5, 14, 5); c.fillRect(pr.x - 2, pr.y - 30, 4, 26);
        c.fillStyle = '#d9d2c0'; c.fillRect(pr.x - 3, pr.y - 42, 6, 13);
        c.fillStyle = `rgb(${COL.hot})`;
        c.beginPath(); c.ellipse(pr.x, pr.y - 48 + Math.sin(f * 0.3 + pr.seed), 3, 6, 0, 0, TAU); c.fill();
      } else if (pr.kind === 'cache') {
        c.fillStyle = '#3a2f24'; c.fillRect(pr.x - 22, pr.y - 26, 44, 26);
        c.fillStyle = '#54432f'; c.fillRect(pr.x - 24, pr.y - 34, 48, 10);
        c.fillStyle = `rgb(${COL.yellow})`; c.fillRect(pr.x - 24, pr.y - 26, 48, 3); c.fillRect(pr.x - 4, pr.y - 28, 8, 9);
        c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(pr.x - 24, pr.y - 34, 48, 2);
      } else {
        c.fillStyle = '#343644';
        c.beginPath(); c.ellipse(pr.x, pr.y - 17, 15, 17, 0, 0, TAU); c.fill();
        c.fillRect(pr.x - 8, pr.y - 40, 16, 8);
        c.fillStyle = '#4a4d5e'; c.fillRect(pr.x - 11, pr.y - 43, 22, 5);
        c.fillStyle = 'rgba(214,218,240,0.35)';
        c.beginPath(); c.ellipse(pr.x - 6, pr.y - 20, 3, 9, 0.2, 0, TAU); c.fill();
      }
    }
    if (room.shrine) {
      const x = (room.shrine[0] + 0.5) * TILE, y = room.shrine[1] * TILE;
      drawPedestal(x, y, 46, 30);
      gem(x, y - 78 + Math.sin(f * 0.05) * 6, 16, 'green');
    }
    if (room.waystone) {
      const x = (room.waystone[0] + 0.5) * TILE, y = room.waystone[1] * TILE, lit = !!Tower.s.ways[room.id];
      c.fillStyle = '#2b2c37';
      c.beginPath(); c.moveTo(x - 20, y); c.lineTo(x - 13, y - 104); c.lineTo(x, y - 124); c.lineTo(x + 13, y - 104); c.lineTo(x + 20, y); c.closePath(); c.fill();
      c.strokeStyle = lit ? `rgb(${COL.cyan})` : 'rgba(255,255,255,0.25)'; c.lineWidth = 3;
      c.beginPath(); c.arc(x, y - 70, 9, 0, TAU); c.moveTo(x, y - 54); c.lineTo(x, y - 22); c.stroke();
    }
    if (rt.altar) {
      const a = rt.altar, col = altarCol(a), k = Math.min(1, a.t / 30);
      drawPedestal(a.x, a.y, 40, 24);
      gem(a.x, a.y - 30 - 34 * k + Math.sin(f * 0.06) * 5, a.kind === 'relic' ? 17 : 12, col, a.kind === 'relic' ? 0 : Math.sin(f * 0.03) * 0.3);
    }
    for (const s of G.shots) {
      c.fillStyle = '#fff';
      if (s.wave) {
        const d = Math.sign(s.vx);
        c.beginPath(); c.moveTo(s.x - d * 26, s.y); c.lineTo(s.x + d * 4, s.y - 58); c.lineTo(s.x + d * 16, s.y); c.closePath(); c.fill();
      } else if (s.storm) {
        const d = Math.sign(s.vx);
        c.beginPath(); c.ellipse(s.x, s.y, 12, 44, 0, 0, TAU); c.fill();
        c.fillStyle = `rgb(${COL.cyan})`;
        c.beginPath(); c.ellipse(s.x - d * 12, s.y, 8, 34, 0, 0, TAU); c.fill();
      } else {
        c.save(); c.translate(s.x, s.y); c.rotate(Math.atan2(s.vy, s.vx));
        c.beginPath(); c.ellipse(0, 0, 13, 4.5, 0, 0, TAU); c.fill();
        c.restore();
      }
    }
    for (const k of rt.pickups) { c.fillStyle = '#eaffee'; c.beginPath(); c.arc(k.x, k.y, 5, 0, TAU); c.fill(); }
  }

  // Mana motes, drawn on the glow layer in every mode.
  function drawOrbs(g) {
    for (const o of G.orbs) {
      const r = 34 + Math.sin(o.t * 0.4) * 6;
      g.globalAlpha = 0.9; g.drawImage(SPR.cyan, o.x - r, o.y - r, r * 2, r * 2);
      g.globalAlpha = 1; g.drawImage(SPR.white, o.x - 9, o.y - 9, 18, 18);
      g.globalAlpha = 0.5; g.drawImage(SPR.violet, o.x - o.vx * 1.6 - 20, o.y - o.vy * 1.6 - 20, 40, 40);
    }
    g.globalAlpha = 1;
  }

  function drawMana(p) {
    const x0 = W / 2 - 104, y = 708, w = 208, k = p.mana / SPELL.max, ready = p.mana >= SPELL.cost, pop = p.manaPop;
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(x0 - 2, y - 2, w + 4, 9);
    c.fillStyle = ready ? `rgb(${COL.cyan})` : 'rgba(120,150,230,0.75)'; c.fillRect(x0, y, w * k, 5);
    if (ready) { c.fillStyle = `rgba(255,255,255,${0.35 + 0.3 * Math.sin(G.frame * 0.18)})`; c.fillRect(x0, y, w * k, 5); }
    c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillRect(x0 + w * SPELL.cost / SPELL.max - 1, y - 2, 2, 9);
    if (pop > 0.02) { c.globalAlpha = pop; c.drawImage(SPR.cyan, W / 2 - 150 - pop * 40, y - 26 - pop * 10, 300 + pop * 80, 56 + pop * 20); c.globalAlpha = 1; }
    if (ready && !Input.usedTouch) plain('U  RIFT', x0 + w + 12, y + 7, 12, `rgba(${COL.cyan},${0.7 + 0.3 * Math.sin(G.frame * 0.18)})`);
    const b = document.getElementById('spellbtn');
    if (b && b.classList.contains('ready') !== ready) b.classList.toggle('ready', ready);
  }

  // The same things again on the glow layer.
  function drawRoomGlow() {
    const rt = Tower.rt, room = Tower.room, f = G.frame, tint = TINT[room.region];
    const blob = (x, y, r, col, a) => { g.globalAlpha = a; g.drawImage(SPR[col], x - r, y - r, r * 2, r * 2); };
    const [c0, c1, r0, r1] = viewTiles();
    if (!rt.gateOn) for (const d of room.doors) {
      if (d.locked) continue;
      const fresh = !Tower.s.visited[d.to], [x, y] = doorMid(d);
      blob(x, y, 210, fresh ? 'hot' : 'white', fresh ? 0.2 + 0.07 * Math.sin(f * 0.07) : 0.06);
    }
    for (const r of Tiles.runs) {
      if (r.t < T.SPIKE || r.t === T.SECRET || r.y < r0 || r.y > r1 || r.x1 < c0 || r.x0 > c1) continue;
      for (let tx = r.x0; tx <= r.x1; tx++) {
        const x = (tx + 0.5) * TILE, y = (r.y + 0.5) * TILE;
        if (r.t === T.SPIKE) blob(x, y - 14, 46, 'red', 0.2);
        else if (r.t === T.TRAP) { if (Tower.trapsOut()) blob(x, y, 70, 'red', 0.22); }
        else if (r.t === T.CRUMB) continue;
        else if (r.t === T.CRACK) blob(x, y, 60, 'orange', 0.2 + 0.08 * Math.sin(f * 0.09 + tx + r.y));
        else if (r.t === T.GATE) blob(x, y, 62, 'red', 0.42 + 0.1 * Math.sin(f * 0.2 + r.y));
        else if (r.t === T.SEAL) blob(x, y, 66, Tower.sealCol(tx, r.y), 0.36 + 0.12 * Math.sin(f * 0.06 + tx + r.y));
        else if (r.t === T.BAR && Tower.barHandle(tx, r.y)) blob(x, y, 54, 'yellow', 0.22 + 0.08 * Math.sin(f * 0.07 + r.y));
      }
    }
    for (const l of rt.lamps) {
      if (l.veil !== undefined) continue;
      const sway = Math.sin(f * 0.02 + l.seed) * 5, fl = 0.85 + 0.15 * Math.sin(f * 0.21 + l.seed * 7);
      blob(l.x + sway, l.y, 230, tint.lamp, 0.3 * fl); blob(l.x + sway, l.y, 34, 'hot', 0.9);
    }
    for (const pr of rt.props) {
      if (!pr.alive || pr.veil !== undefined || pr.kind !== 'candle') continue;
      const fl = 0.8 + 0.2 * Math.sin(f * 0.3 + pr.seed * 5);
      blob(pr.x, pr.y - 48, 90, 'orange', 0.3 * fl); blob(pr.x, pr.y - 48, 16, 'hot', 0.9);
    }
    if (room.shrine) {
      const x = (room.shrine[0] + 0.5) * TILE, y = room.shrine[1] * TILE - 78 + Math.sin(f * 0.05) * 6;
      blob(x, y, 210, 'green', rt.rested ? 0.32 : 0.5 + 0.12 * Math.sin(f * 0.08)); blob(x, y, 40, 'white', 0.8);
    }
    if (room.waystone) {
      const x = (room.waystone[0] + 0.5) * TILE, y = room.waystone[1] * TILE - 70;
      if (Tower.s.ways[room.id]) { blob(x, y, 180, 'cyan', 0.4 + 0.1 * Math.sin(f * 0.07)); blob(x, y, 30, 'white', 0.7); }
    }
    if (rt.altar) {
      const a = rt.altar, col = altarCol(a), y = a.y - 30 - 34 * Math.min(1, a.t / 30) + Math.sin(f * 0.06) * 5;
      blob(a.x, y, a.kind === 'relic' ? 260 : 190, col, 0.5 + 0.14 * Math.sin(f * 0.09)); blob(a.x, y, 44, 'white', 0.85);
    }
    for (const s of G.shots) {
      if (s.wave) { blob(s.x, s.y - 26, 90, s.col, 0.8); blob(s.x, s.y - 30, 40, 'white', 0.8); }
      else if (s.storm) { blob(s.x, s.y, 130, 'cyan', 0.9); blob(s.x, s.y, 60, 'white', 0.9); }
      else { blob(s.x, s.y, 54, s.col, 0.95); blob(s.x, s.y, 20, 'white', 1); }
    }
    for (const k of rt.pickups) { blob(k.x, k.y, 46, 'green', 0.9); blob(k.x, k.y, 14, 'white', 1); }
    for (const e of G.enemies) {
      if (!e.T.boss) continue;
      const hot = e.damage >= e.T.limit;
      blob(e.x, e.y - e.h * 0.55, hot ? 190 : 120, hot ? 'hot' : e.T.glow, e.broken > 0 ? 0.2 : hot ? 0.55 + 0.3 * Math.sin(f * 0.3) : 0.45);
    }
    g.globalAlpha = 1;
  }

  function drawStage(flat) {
    if (Tiles.on) { drawRoom(flat); return; }
    const { x0, x1, y } = STAGE;
    if (flat) {
      c.fillStyle = flat;
      c.fillRect(x0 - 8, y, x1 - x0 + 16, 10);
      for (const pl of PLATFORMS) c.fillRect(pl.x0, pl.y, pl.x1 - pl.x0, 6);
      return;
    }
    // rock underside
    let gr = c.createLinearGradient(0, y, 0, y + 210);
    gr.addColorStop(0, '#24242b'); gr.addColorStop(0.5, '#141418'); gr.addColorStop(1, '#09090c');
    c.fillStyle = gr;
    c.beginPath();
    c.moveTo(x0, y + 10); c.lineTo(x1, y + 10); c.lineTo(x1 - 14, STAGE.bottom);
    c.lineTo(x1 - 150, y + 132); c.lineTo(CENTER_X + 90, y + 188); c.lineTo(CENTER_X - 40, y + 208);
    c.lineTo(x0 + 170, y + 140); c.lineTo(x0 + 14, STAGE.bottom);
    c.closePath(); c.fill();
    // top slab
    gr = c.createLinearGradient(0, y, 0, y + 26);
    gr.addColorStop(0, '#4a4b57'); gr.addColorStop(0.18, '#33343d'); gr.addColorStop(1, '#1d1d23');
    c.fillStyle = gr;
    c.fillRect(x0 - 8, y, x1 - x0 + 16, 26);
    c.fillStyle = 'rgba(210,214,235,0.5)';
    c.fillRect(x0 - 8, y, x1 - x0 + 16, 2);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = x0 + 40; x < x1; x += 80) c.fillRect(x, y + 3, 2, 23);

    for (const pl of PLATFORMS) {
      gr = c.createLinearGradient(0, pl.y, 0, pl.y + 12);
      gr.addColorStop(0, '#4c4d5a'); gr.addColorStop(1, '#22232a');
      c.fillStyle = gr;
      c.fillRect(pl.x0, pl.y, pl.x1 - pl.x0, 12);
      c.fillStyle = 'rgba(210,214,235,0.55)';
      c.fillRect(pl.x0, pl.y, pl.x1 - pl.x0, 2);
    }
  }

  function groundBelow(x, y) {
    if (Tiles.on) return Tiles.groundBelow(x, y, 420);
    let best = null;
    for (const pl of PLATFORMS) if (x > pl.x0 && x < pl.x1 && pl.y >= y - 1 && (best === null || pl.y < best)) best = pl.y;
    if (best === null && x > STAGE.x0 - 10 && x < STAGE.x1 + 10 && STAGE.y >= y - 1) best = STAGE.y;
    return best;
  }

  function drawShadow(f, x, y) {
    const gy = groundBelow(x, y);
    if (gy === null) return;
    const k = clamp(1 - (gy - y) / 420, 0, 1) * (0.6 + 0.4 * clamp(1 - (gy - y) / 420, 0, 1));
    c.fillStyle = `rgba(0,0,0,${0.5 * k})`;
    c.beginPath(); c.ellipse(x, gy + 3, f.hw * 1.36 * (0.6 + 0.4 * k), 7 * (0.6 + 0.4 * k), 0, 0, TAU); c.fill();
  }

  function drawFighter(f, x, y, skin, flat) {
    const s = f.hw / 22;
    c.save();
    c.translate(x, y - f.h / 2); c.rotate(f.rot); c.translate(0, f.h / 2);
    c.rotate(f.lean); c.scale(f.sx, f.sy);
    capsulePath(c, f.hw, f.h);
    if (flat) { c.fillStyle = flat; c.fill(); c.restore(); return; }
    const gr = c.createLinearGradient(-f.hw, 0, f.hw, 0);
    gr.addColorStop(0, skin.hi); gr.addColorStop(0.45, skin.mid); gr.addColorStop(1, skin.lo);
    c.fillStyle = gr; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = skin.rim; c.stroke();
    // specular strip
    c.fillStyle = 'rgba(255,255,255,0.28)';
    c.beginPath(); c.ellipse(-f.hw * 0.42, -f.h * 0.6, 4 * s, f.h * 0.26, 0, 0, TAU); c.fill();
    // visor slit shows facing
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.beginPath(); c.ellipse(f.facing * 7 * s, -f.h * 0.74, 15 * s, 7 * s, 0, 0, TAU); c.fill();
    c.fillStyle = skin.eye;
    c.beginPath(); c.ellipse(f.facing * 10 * s, -f.h * 0.74, 9 * s, 3.2 * s, 0, 0, TAU); c.fill();
    if (f.type) drawExtras(f, skin);
    if (f.frozen > 0) { c.fillStyle = 'rgba(185,110,255,0.5)'; capsulePath(c, f.hw, f.h); c.fill(); }
    // An enemy winding up an attack pulses white, faster as the hit gets closer.
    let white = f.flash > 0 ? Math.min(1, f.flash / 6) : 0;
    if (f.tele > 0) white = Math.max(white, (0.25 + 0.55 * f.tele) * (0.5 + 0.5 * Math.sin(G.frame * (0.5 + f.tele * 0.9))));
    if (white > 0) {
      c.globalAlpha = white;
      c.fillStyle = '#fff';
      capsulePath(c, f.hw, f.h); c.fill();
      c.globalAlpha = 1;
    }
    c.restore();
  }

  // What sets the tower's enemies apart: a shield, a bow, wings, a boss's crown.
  function drawExtras(e, skin) {
    const fc = e.facing, h = e.h, hw = e.hw;
    switch (e.type) {
      case 'charger': {
        const up = e.hitstun <= 0 && e.state === 'idle' && !e.stunned && e.ai !== 'recover' && e.frozen <= 0;
        c.globalAlpha = up ? 1 : 0.4;
        c.fillStyle = '#ffe2b8'; c.strokeStyle = '#7a3a10'; c.lineWidth = 2;
        const x = fc * (hw + (up ? 6 : 0)), y0 = up ? -h * 0.86 : -h * 0.5;
        c.beginPath();
        c.moveTo(x - fc * 5, y0); c.lineTo(x + fc * 7, y0 + 8); c.lineTo(x + fc * 7, y0 + h * 0.52); c.lineTo(x - fc * 5, y0 + h * 0.64);
        c.closePath(); c.fill(); c.stroke();
        c.globalAlpha = 1;
        break;
      }
      case 'archer': {
        const x = fc * (hw + 6), y = -h * 0.52, pull = (e.tele || 0) * 12;
        c.strokeStyle = '#fff0a8'; c.lineWidth = 3;
        c.beginPath(); c.arc(x, y, 27, fc > 0 ? -1.15 : Math.PI - 1.15, fc > 0 ? 1.15 : Math.PI + 1.15); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.2;
        const sx = x + fc * 11, sy = 24.6;
        c.beginPath(); c.moveTo(sx, y - sy); c.lineTo(sx - fc * pull, y); c.lineTo(sx, y + sy); c.stroke();
        break;
      }
      case 'swooper': {
        const flap = e.asleep ? -1.2 : Math.sin(G.frame * 0.5 + e.id);
        c.fillStyle = skin.mid; c.strokeStyle = skin.rim; c.lineWidth = 1.5;
        for (const d of [-1, 1]) {
          c.beginPath();
          c.moveTo(d * hw * 0.7, -h * 0.7);
          if (e.asleep) { c.lineTo(d * (hw + 7), -h * 0.5); c.lineTo(d * (hw + 2), h * 0.1); }
          else { c.lineTo(d * (hw + 38), -h * 0.6 - 20 * flap); c.lineTo(d * (hw + 22), -h * 0.3 - 6 * flap); c.lineTo(d * (hw + 12), -h * 0.15); }
          c.lineTo(d * hw * 0.7, -h * 0.25);
          c.closePath(); c.fill(); c.stroke();
        }
        break;
      }
      case 'warden': {
        c.fillStyle = '#17171d'; c.strokeStyle = skin.rim; c.lineWidth = 2;
        for (const d of [-1, 1]) {
          c.beginPath(); c.moveTo(d * 14, -h + 6); c.lineTo(d * 44, -h - 34); c.lineTo(d * 34, -h + 20); c.closePath(); c.fill(); c.stroke();
        }
        c.fillStyle = '#17171d'; c.fillRect(-hw, -h * 0.34, hw * 2, 12);
        c.fillStyle = e.broken > 0 ? '#5a2320' : skin.eye;
        c.beginPath(); c.arc(0, -h * 0.48, 9 + (e.broken > 0 ? 0 : Math.sin(G.frame * 0.12) * 2), 0, TAU); c.fill();
        break;
      }
      case 'bellkeeper': {
        c.fillStyle = '#0b3a34'; c.strokeStyle = skin.rim; c.lineWidth = 2;
        c.beginPath(); c.moveTo(-hw - 16, -h + 16); c.lineTo(-hw * 0.5, -h - 22); c.lineTo(hw * 0.5, -h - 22); c.lineTo(hw + 16, -h + 16); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = e.broken > 0 ? '#1d4a44' : skin.eye;
        c.beginPath(); c.arc(fc * (hw + 12), -h * 0.42 + Math.sin(G.frame * 0.1) * 3, 8, 0, TAU); c.fill();
        c.strokeStyle = skin.rim; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(fc * hw * 0.8, -h * 0.6); c.lineTo(fc * (hw + 12), -h * 0.42); c.stroke();
        break;
      }
    }
  }

  function fighterPos(f, alpha) {
    let x = lerp(f.px, f.x, alpha), y = lerp(f.py, f.y, alpha);
    const reeling = f.isPlayer ? f.hitstun > 0 : f.state === 'hit';
    if (G.hitstop > 0 && reeling && f.flash > 0) x += Math.sin(performance.now() * 0.09 + f.id) * Math.min(7, 2 + G.hitstop * 0.4);
    if (f.isPlayer && f.move && f.mphase === 'charge') x += rand(-1, 1) * Math.min(3, f.charge / 12);
    return [x, y];
  }

  // ---- impact frames ----------------------------------------------------

  function drawImpact(alpha) {
    const im = FX.impact, t = im.t / im.max;
    const inv = im.max > 4 && t > 0.62;
    const bg = inv ? '#060606' : '#f5f4ee', fg = inv ? '#f5f4ee' : '#050505';
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    world(c);
    if (!inv) {
      const gr = c.createRadialGradient(im.x, im.y, 200, im.x, im.y, 900);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.22)');
      c.fillStyle = gr; c.fillRect(im.x - 1500, im.y - 1500, 3000, 3000);
    }
    drawStage(inv ? '#2a2a2a' : Tiles.on ? '#bdbcb5' : '#cfcec8');

    const shape = im.shapes[Math.floor(im.t / 3) % im.shapes.length];
    const s = (0.7 + 0.45 * easeOut(Math.min(1, t * 1.6))) * (im.max > 4 ? 1 : 0.7);
    c.save(); c.translate(im.x, im.y); c.scale(s, s);
    c.fillStyle = fg;
    c.beginPath();
    const n = shape.spikes.length, step = TAU / n;
    for (let i = 0; i < n; i++) {
      const sp = shape.spikes[i];
      c.lineTo(Math.cos(sp.a - step / 2) * sp.inner, Math.sin(sp.a - step / 2) * sp.inner);
      c.lineTo(Math.cos(sp.a) * sp.out, Math.sin(sp.a) * sp.out);
    }
    c.closePath(); c.fill();
    for (const sh of shape.shards) {
      const cs = Math.cos(sh.a), sn = Math.sin(sh.a);
      c.beginPath();
      c.moveTo(cs * sh.d - sn * sh.w, sn * sh.d + cs * sh.w);
      c.lineTo(cs * (sh.d + sh.len), sn * (sh.d + sh.len));
      c.lineTo(cs * sh.d + sn * sh.w, sn * sh.d - cs * sh.w);
      c.closePath(); c.fill();
    }
    if (inv) {
      c.strokeStyle = '#ff2a2a'; c.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        const a = im.ang + (i - 1) * 0.09, d0 = 90 + i * 30;
        c.beginPath(); c.moveTo(Math.cos(a) * d0, Math.sin(a) * d0); c.lineTo(Math.cos(a) * 760, Math.sin(a) * 760); c.stroke();
      }
    }
    c.restore();

    // Whoever was just struck shows in the background colour inside the burst.
    for (const e of G.enemies) {
      const [ex, ey] = fighterPos(e, alpha);
      const struck = (e.state === 'hit' || e.T.boss) && e.flash > 0;
      drawFighter(e, ex, ey, null, struck ? bg : fg);
      if (struck && inv) { c.lineWidth = 3; c.strokeStyle = '#ff2a2a'; c.save(); c.translate(ex, ey); capsulePath(c, e.hw, e.h); c.stroke(); c.restore(); }
    }
    const p = G.player;
    if (!p.dead) { const [px, py] = fighterPos(p, alpha); drawFighter(p, px, py, null, fg); }
  }

  // ---- HUD --------------------------------------------------------------

  function text(str, x, y, size, fill, o = {}) {
    c.save();
    c.translate(x, y);
    if (o.rot) c.rotate(o.rot);
    c.transform(1, 0, o.skew === undefined ? -0.16 : o.skew, 1, 0, 0);
    c.font = `${size}px ${FONT}`;
    c.textAlign = o.align || 'left';
    c.textBaseline = 'alphabetic';
    c.globalAlpha = o.alpha === undefined ? 1 : o.alpha;
    if (o.stroke !== false) {
      c.lineJoin = 'round'; c.lineWidth = Math.max(3, size * 0.14); c.strokeStyle = o.stroke || 'rgba(0,0,0,0.85)';
      c.strokeText(str, 0, 0);
    }
    c.fillStyle = fill; c.fillText(str, 0, 0);
    c.restore();
  }
  function plain(str, x, y, size, fill, align = 'left') {
    c.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    c.textAlign = align; c.fillStyle = fill; c.fillText(str, x, y);
  }

  function dmgColor(d) {
    const stops = [[0, [255, 255, 255]], [50, [255, 222, 110]], [100, [255, 140, 60]], [150, [255, 62, 50]], [220, [170, 8, 30]]];
    for (let i = 1; i < stops.length; i++) {
      if (d <= stops[i][0]) {
        const t = (d - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), a = stops[i - 1][1], b = stops[i][1];
        return `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;
      }
    }
    return 'rgb(170,8,30)';
  }

  function icon(x, y, skin, scale, alpha = 1) {
    c.save(); c.translate(x, y); c.scale(scale, scale); c.globalAlpha = alpha;
    const gr = c.createLinearGradient(-22, 0, 22, 0);
    gr.addColorStop(0, skin.hi); gr.addColorStop(0.5, skin.mid); gr.addColorStop(1, skin.lo);
    c.fillStyle = gr; capsulePath(c, 22, 92); c.fill(); c.restore();
  }

  // A damage readout: icon, label and a big percentage that jolts when it changes.
  function panel(x, label, skin, damage, pop, dead) {
    c.fillStyle = 'rgba(0,0,0,0.4)';
    c.beginPath(); c.roundRect ? c.roundRect(x - 110, 632, 220, 70, 10) : c.rect(x - 110, 632, 220, 70); c.fill();
    icon(x - 78, 690, skin, 0.5);
    text(label, x - 50, 650, 14, 'rgba(255,255,255,0.6)', { stroke: false, skew: 0 });
    const jx = pop > 0.05 ? rand(-1, 1) * pop * 7 : 0, jy = pop > 0.05 ? rand(-1, 1) * pop * 7 : 0;
    text(`${Math.floor(damage)}%`, x + 88 + jx, 694 + jy, 50 * (1 + pop * 0.3), dead ? 'rgba(255,255,255,0.3)' : dmgColor(damage), { align: 'right' });
  }

  // Small damage numbers that float above each enemy, in world space.
  function drawEnemyTags(alpha) {
    for (const e of G.enemies) {
      if (e.damage < 1 || e.T.passive || e.T.boss) continue;
      const [x, y] = fighterPos(e, alpha);
      text(`${Math.floor(e.damage)}%`, x, y - e.h - 12, 22, dmgColor(e.damage), { align: 'center', skew: -0.1 });
    }
  }

  // Arrows at the screen edge for enemies that are alive but out of view.
  function drawOffscreen() {
    for (const e of G.enemies) {
      if (!e.aggro) continue;
      const [sx, sy] = toScreen(e.x, e.y - e.h / 2);
      if (sx > -10 && sx < W + 10 && sy > -10 && sy < H + 10) continue;
      const x = clamp(sx, 26, W - 26), y = clamp(sy, 26, H - 26), a = Math.atan2(sy - y, sx - x);
      c.save(); c.translate(x, y); c.rotate(a);
      c.fillStyle = SKIN[e.T.skin].mid; c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -10); c.lineTo(-8, 10); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
  }

  // ---- tower HUD ---------------------------------------------------------

  function wrap(str, maxW) {
    const lines = [];
    let cur = '';
    for (const w of str.split(' ')) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && c.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function box(x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }

  // Visited rooms on the chunk grid, plus outlines of rooms seen through a door.
  function drawMinimap() {
    const s = Tower.s, cur = Tower.room, M = MAP;
    let x0 = 1e9, x1 = -1e9, y1 = -1e9, y0 = 1e9;
    for (const r of WORLD.rooms) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x + r.w); y0 = Math.min(y0, r.y); y1 = Math.max(y1, r.y + r.h); }
    const rect = r => [M.x + (r.x - x0) * M.cw, M.y + (y1 - r.y - r.h) * M.ch, r.w * M.cw, r.h * M.ch];
    // a room with a corner chunk left out is drawn chunk by chunk, so it shows as the L it is
    const parts = r => {
      if (!r.off) return [rect(r)];
      const out = [];
      for (let cx = 0; cx < r.w; cx++) for (let cy = 0; cy < r.h; cy++) if (!r.off.some(o => o[0] === cx && o[1] === cy)) out.push([M.x + (r.x + cx - x0) * M.cw, M.y + (y1 - r.y - cy - 1) * M.ch, M.cw, M.ch]);
      return out;
    };
    c.fillStyle = 'rgba(0,0,0,0.42)';
    box(M.x - 8, M.y - 8, (x1 - x0) * M.cw + 16, (y1 - y0) * M.ch + 16, 8); c.fill();
    const TYPE = { save: '120,255,150', boss: '255,56,46', 'fast-travel': '80,225,255', reward: '255,205,90', vault: '255,138,48' };
    const seen = new Map();
    for (const r of WORLD.rooms) {
      if (!s.visited[r.id]) continue;
      for (const d of r.doors) if (!s.visited[d.to]) seen.set(d.to, d.lock && d.lock.startsWith('seal') && !s.open[Tower.edge(r.id, d.to)] ? RELICS[d.lock.slice(5)].col : 'white');
    }
    c.lineWidth = 1;
    for (const [id, col] of seen) {
      c.strokeStyle = rgba(col, col === 'white' ? 0.3 : 0.75);
      for (const [x, y, w, h] of parts(WORLD.rooms[id])) c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }
    for (const r of WORLD.rooms) {
      if (!s.visited[r.id]) continue;
      const done = (r.type === 'arena' && s.arenas[r.id]) || (r.type === 'boss' && s.bosses[r.id]);
      c.fillStyle = TYPE[r.type] && !done ? `rgba(${TYPE[r.type]},0.8)` : 'rgba(205,210,230,0.5)';
      for (const [x, y, w, h] of parts(r)) c.fillRect(x + (r.off ? 0 : 1), y + (r.off ? 0 : 1), w - (r.off ? 0 : 2), h - (r.off ? 0 : 2));
    }
    c.fillStyle = '#fff';
    for (const [x, y, w, h] of parts(cur)) c.fillRect(x + (cur.off ? 0 : 1), y + (cur.off ? 0 : 1), w - (cur.off ? 0 : 2), h - (cur.off ? 0 : 2));
    c.strokeStyle = `rgba(255,56,46,${0.6 + 0.4 * Math.sin(G.frame * 0.15)})`; c.lineWidth = 2;
    if (!cur.off) { const [x, y, w, h] = rect(cur); c.strokeRect(x, y, w, h); }
    else for (const [x, y, w, h] of parts(cur)) {
      // outline only the outer edges of the L
      const cx = Math.round((x - M.x) / M.cw) + x0 - cur.x, cy = y1 - cur.y - 1 - Math.round((y - M.y) / M.ch);
      const on = (a, b) => a >= 0 && b >= 0 && a < cur.w && b < cur.h && !cur.off.some(o => o[0] === a && o[1] === b);
      c.beginPath();
      if (!on(cx - 1, cy)) { c.moveTo(x, y); c.lineTo(x, y + h); }
      if (!on(cx + 1, cy)) { c.moveTo(x + w, y); c.lineTo(x + w, y + h); }
      if (!on(cx, cy + 1)) { c.moveTo(x, y); c.lineTo(x + w, y); }
      if (!on(cx, cy - 1)) { c.moveTo(x, y + h); c.lineTo(x + w, y + h); }
      c.stroke();
    }
  }

  function drawBossBar(e) {
    const x = W / 2 - 270, w = 540, k = clamp(e.damage / e.T.limit, 0, 1), full = k >= 1, blink = 0.5 + 0.5 * Math.sin(G.frame * 0.3);
    text(e.T.title, W / 2, 44, 24, '#fff', { align: 'center' });
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(x - 3, 53, w + 6, 22);
    c.fillStyle = full ? `rgba(255,${200 + 55 * blink | 0},${120 + 100 * blink | 0},1)` : dmgColor(60 + k * 130);
    c.fillRect(x, 56, w * k, 16);
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(x, 56, w * k, 4);
    // guard
    const broken = e.broken > 0, pk = broken ? e.broken / 170 : clamp(e.poise / e.T.poise, 0, 1);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(x - 3, 78, w + 6, 9);
    c.fillStyle = broken ? `rgba(255,255,255,${0.6 + 0.4 * blink})` : `rgb(${COL.yellow})`;
    c.fillRect(x, 80, w * pk, 5);
    const note = full ? 'FINISH IT WITH A HEAVY HIT' : broken ? 'GUARD BROKEN.  LAUNCH IT INTO THE WALLS' : 'GUARD';
    text(note, W / 2, 106, 15, full || broken ? '#ffd75a' : 'rgba(255,255,255,0.55)', { align: 'center', skew: 0, alpha: full ? 0.6 + 0.4 * blink : 1 });
  }

  function choiceRects(n) {
    const w = 300, h = 236, gap = 28, x0 = W / 2 - (n * w + (n - 1) * gap) / 2;
    return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y: 250, w, h }));
  }
  function drawChoice() {
    const ch = G.choice, n = ch.opts.length, a = Math.min(1, ch.t / 14);
    c.fillStyle = `rgba(4,4,6,${0.78 * a})`; c.fillRect(0, 0, W, H);
    text(n > 1 ? 'CHOOSE A CHARM' : 'A CHARM', W / 2, 196, 64, '#fff', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.9)' });
    choiceRects(n).forEach((r, i) => {
      const id = ch.opts[i], C = CHARMS[id], sel = i === ch.sel, lift = sel ? -12 : 0;
      c.globalAlpha = a;
      c.fillStyle = sel ? 'rgba(26,26,36,0.97)' : 'rgba(14,14,20,0.94)';
      box(r.x, r.y + lift, r.w, r.h, 12); c.fill();
      c.lineWidth = sel ? 4 : 1.5; c.strokeStyle = sel ? `rgb(${COL[C.col]})` : 'rgba(255,255,255,0.22)'; c.stroke();
      c.globalAlpha = a * (sel ? 1 : 0.55);
      c.drawImage(SPR[C.col], r.x + r.w / 2 - 70, r.y + lift - 6, 140, 140);
      gem(r.x + r.w / 2, r.y + lift + 62, 15, C.col, sel ? Math.sin(G.frame * 0.06) * 0.25 : 0);
      c.globalAlpha = 1;
      text(C.name, r.x + r.w / 2, r.y + lift + 136, 32, `rgb(${COL[C.col]})`, { align: 'center', alpha: a * (sel ? 1 : 0.7) });
      c.font = '600 15px system-ui, -apple-system, "Segoe UI", sans-serif';
      wrap(C.text, r.w - 44).forEach((ln, k) => plain(ln, r.x + r.w / 2, r.y + lift + 166 + k * 21, 15, `rgba(255,255,255,${(sel ? 0.92 : 0.6) * a})`, 'center'));
    });
    if (ch.t > 24) text(n > 1 ? (Input.usedTouch ? 'TAP A CHARM TO TAKE IT' : 'A / D  CHOOSE          J  TAKE') : (Input.usedTouch ? 'TAP TO TAKE IT' : 'J  TAKE'),
      W / 2, 548, 22, 'rgba(255,255,255,0.85)', { align: 'center', skew: 0, alpha: 0.6 + 0.4 * Math.sin(G.frame * 0.12) });
  }

  function drawTowerHud(p) {
    const s = Tower.s, rt = Tower.rt, R = REGIONS[Tower.region];
    text(R.name, 28, 46, 30, '#fff', { alpha: 0.95 });
    plain(`${s.kos} KOs     ${s.deaths} FALLS     ${s.charms.length} CHARMS${s.secrets ? `     ${s.secrets} HIDDEN` : ''}${s.won ? '     TOWER CLEARED' : ''}`, 28, 70, 13, 'rgba(255,255,255,0.65)');
    drawMinimap();

    panel(W / 2, 'YOU', SKIN.player, p.damage, G.hud.pPop, p.dead);
    s.relics.forEach((id, i) => gem(W / 2 - 134 - i * 30, 668, 11, RELICS[id].col));
    s.charms.forEach((id, i) => {
      const x = W / 2 + 130 + (i % 8) * 20, y = 656 + ((i / 8) | 0) * 22;
      c.fillStyle = `rgb(${COL[CHARMS[id].col]})`; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 2; c.stroke();
    });
    if (Charm.has('ward')) plain(Charm.t.ward > 0 ? `WARD ${Math.ceil(Charm.t.ward / 60)}s` : 'WARD READY', W / 2, 624, 12, Charm.t.ward > 0 ? 'rgba(255,255,255,0.4)' : `rgb(${COL.purple})`, 'center');

    if (rt && rt.boss && rt.boss.e && !rt.boss.e.dead) drawBossBar(rt.boss.e);
    if (rt && Tower.room.type === 'vault' && !s.arenas[Tower.room.id] && Game.remaining() > 0) plain(`VAULT GARRISON     ${Game.remaining()} LEFT`, W / 2, 40, 14, 'rgba(255,255,255,0.75)', 'center');
    if (Tower.hintT > 0) text(Tower.hint, W / 2, 596, 20, '#fff', { align: 'center', skew: 0, alpha: Math.min(1, Tower.hintT / 10) });
    if (G.callout.t > 0) {
      const t = 1 - G.callout.t / 80, sc = 1 + 1.4 * Math.pow(1 - Math.min(1, t * 5), 2);
      text(G.callout.text, W / 2, 320, 84 * sc, '#ffd75a', { align: 'center', alpha: t < 0.75 ? 1 : (1 - t) * 4, stroke: 'rgba(200,18,48,0.95)' });
    }
  }

  function drawHud() {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    const p = G.player, cb = G.combo, tower = G.mode === 'tower', waves = G.mode === 'waves' || tower;

    if (G.hud.hurt > 0.02) { c.globalAlpha = Math.min(1, G.hud.hurt * 0.6); c.drawImage(hurtCv, 0, 0); c.globalAlpha = 1; }
    drawOffscreen();

    drawMana(p);
    if (tower) drawTowerHud(p);
    else if (waves) {
      panel(W / 2, 'YOU', SKIN.player, p.damage, G.hud.pPop, p.dead);
      for (let i = 0; i < 3; i++) icon(W / 2 + 132 + i * 22, 694, SKIN.player, 0.3, i < p.stocks ? 1 : 0.18);
    } else {
      const d = G.enemies[0];
      panel(W / 2, 'DUMMY', SKIN.dummy, d ? d.damage : 0, G.hud.dmgPop, !d);
    }

    // combo counter
    if (cb.count >= 2 && cb.show > 0) {
      const a = Math.min(1, cb.show / 20), s = 1 + cb.pop * 0.45;
      const hot = cb.count >= 10 ? '#ff4a3a' : cb.count >= 5 ? '#ffb24a' : '#ffffff';
      text(`${cb.count}`, W - 170, 210, 96 * s, hot, { align: 'right', alpha: a, rot: -0.05 });
      text('HITS', W - 160, 208, 34, hot, { alpha: a, rot: -0.05 });
      text(`${Math.round(cb.dmg)}% DAMAGE`, W - 62, 246, 22, 'rgba(255,255,255,0.85)', { align: 'right', alpha: a, rot: -0.05 });
    }

    // session stats
    if (tower) { /* drawn by drawTowerHud */ } else if (waves) {
      text(`WAVE ${Math.max(1, G.wave.n)}`, 28, 46, 30, '#fff', { alpha: 0.95 });
      plain(`${Game.remaining()} LEFT     ${G.kos} KOs     BEST WAVE ${G.bestWave}`, 28, 70, 13, 'rgba(255,255,255,0.65)');
    } else {
      text(`KOs  ${G.kos}`, 28, 44, 26, '#fff', { alpha: 0.9 });
      plain(`BEST COMBO  ${cb.best} HITS  /  ${Math.round(cb.bestDmg)}%     TRAINING`, 28, 68, 13, 'rgba(255,255,255,0.65)');
    }

    // wave banner
    const bn = G.banner;
    if (bn.t > 0 && !G.over) {
      const t = 1 - bn.t / bn.max;
      const a = t < 0.08 ? t / 0.08 : t > 0.8 ? (1 - t) / 0.2 : 1;
      const s = 1 + 0.9 * Math.pow(1 - Math.min(1, t * 6), 2);
      text(bn.text, W / 2, 190, 92 * s, '#fff', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.9)' });
      if (bn.sub) text(bn.sub, W / 2, 228, 22, 'rgba(255,255,255,0.9)', { align: 'center', alpha: a, skew: 0 });
    }

    // knockout callouts
    if (G.koT > 0 && !G.over) {
      const t = 1 - G.koT / 80, s = 1 + 1.6 * Math.pow(1 - Math.min(1, t * 5), 2), a = t < 0.75 ? 1 : (1 - t) * 4;
      if (!waves) text('K.O.', W / 2, 250, 150 * s, '#fff', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.95)' });
      else if (tower && Tower.rt && Tower.rt.boss && Tower.rt.boss.state === 'dead') text('FELLED', W / 2, 300, 120 * s, '#fff', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.95)' });
      else if (G.multi.n >= 2) {
        const label = G.multi.n === 2 ? 'DOUBLE K.O.' : G.multi.n === 3 ? 'TRIPLE K.O.' : `${G.multi.n}x K.O.`;
        text(label, W / 2, 300, 70 * s, '#ffd75a', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.95)' });
      }
    }

    if (G.over) {
      const a = clamp(G.over.t / 40, 0, 1);
      c.fillStyle = `rgba(4,4,6,${0.72 * a})`; c.fillRect(0, 0, W, H);
      text('DEFEATED', W / 2, 300, 130, '#fff', { align: 'center', alpha: a, stroke: 'rgba(200,18,48,0.95)' });
      text(`REACHED WAVE ${G.wave.n}     ${G.kos} KOs     BEST COMBO ${cb.best}`, W / 2, 356, 28, '#ffd75a', { align: 'center', alpha: a });
      if (G.over.t > 50) text(Input.usedTouch ? 'TAP JAB TO GO AGAIN' : 'PRESS J OR SPACE TO GO AGAIN', W / 2, 420, 24, 'rgba(255,255,255,0.85)', { align: 'center', alpha: 0.6 + 0.4 * Math.sin(G.frame * 0.12), skew: 0 });
    } else if (G.choice) {
      drawChoice();
    } else if (G.paused && tower) {
      const s = Tower.s;
      c.fillStyle = 'rgba(4,4,6,0.8)'; c.fillRect(0, 0, W, H);
      text('PAUSED', W / 2, 150, 84, '#fff', { align: 'center' });
      let y = 200;
      for (const id of s.relics) { text(RELICS[id].name, W / 2 - 14, y, 20, `rgb(${COL[RELICS[id].col]})`, { align: 'right', skew: 0 }); plain(RELICS[id].text, W / 2 + 6, y - 2, 13, 'rgba(255,255,255,0.8)'); y += 26; }
      for (const id of s.charms) { text(CHARMS[id].name, W / 2 - 14, y, 18, `rgb(${COL[CHARMS[id].col]})`, { align: 'right', skew: 0 }); plain(CHARMS[id].text, W / 2 + 6, y - 2, 13, 'rgba(255,255,255,0.8)'); y += 24; }
      if (!s.relics.length && !s.charms.length) plain('NO CHARMS YET.  CLEAR A VAULT TO EARN ONE', W / 2, y, 14, 'rgba(255,255,255,0.6)', 'center');
      text(Input.usedTouch ? 'PAUSE TO RESUME          RESTART  ABANDON THIS CLIMB' : 'P  RESUME          N  ABANDON THIS CLIMB AND START OVER          T  DOJO',
        W / 2, 640, 20, 'rgba(255,255,255,0.8)', { align: 'center', skew: 0 });
    } else if (G.paused) {
      c.fillStyle = 'rgba(4,4,6,0.6)'; c.fillRect(0, 0, W, H);
      text('PAUSED', W / 2, 340, 110, '#fff', { align: 'center' });
      text('P TO RESUME', W / 2, 390, 22, 'rgba(255,255,255,0.8)', { align: 'center', skew: 0 });
    }

    const early = tower ? Object.keys(Tower.s.visited).length <= 2 : G.mode === 'training' || G.wave.n <= 1;
    if (!Input.usedTouch && !G.over && !G.choice && !(G.paused && tower) && early) {
      const lines = [
        'MOVE  A D     JUMP  W / SPACE (hold = higher)     DASH  SHIFT     DROP  S',
        'J  JAB x3     K  LAUNCHER     L  SMASH (hold)     U  RIFT SPELL',
        tower ? 'THROW THEM INTO WALLS, CEILINGS, SPIKES AND EACH OTHER' : 'IN THE AIR     J  SPIN     K  UP KICK     L  DIVE',
        tower ? 'T  DOJO     P  PAUSE AND CHARMS     M  MUTE' : G.mode === 'waves' ? 'T  TOWER     R  RESTART     P  PAUSE     M  MUTE' : 'T  ARENA WAVES     R  RESET DUMMY     1-4  SET DAMAGE     H  HITBOXES     M  MUTE',
      ];
      for (let i = 0; i < lines.length; i++) plain(lines[i], 28, 642 + i * 18, 12, 'rgba(255,255,255,0.5)');
    }
    if (Sfx.muted) plain('MUTED', W - 28, 40, 13, 'rgba(255,255,255,0.6)', 'right');
  }

  function drawBoxes() {
    const p = G.player;
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(80,200,255,0.9)';
    for (const e of G.enemies) c.strokeRect(e.x - e.hw - 2, e.y - e.h, e.hw * 2 + 4, e.h);
    c.strokeStyle = 'rgba(120,255,140,0.7)'; c.strokeRect(p.x - p.hw, p.y - p.h, p.hw * 2, p.h);
    if (G.lastBox) {
      const b = G.lastBox;
      c.fillStyle = 'rgba(255,60,60,0.3)'; c.strokeStyle = 'rgba(255,90,90,1)';
      c.fillRect(b.x - b.hw, b.y - b.hh, b.hw * 2, b.hh * 2); c.strokeRect(b.x - b.hw, b.y - b.hh, b.hw * 2, b.hh * 2);
    }
    if (Tiles.on) return;
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.setLineDash([12, 10]);
    c.strokeRect(BLAST.left, BLAST.top, BLAST.right - BLAST.left, BLAST.bottom - BLAST.top);
    c.setLineDash([]);
  }

  // ---- frame ------------------------------------------------------------

  function frame(alpha) {
    const p = G.player;
    const tr = FX.trauma * FX.trauma;
    shakeX = (Math.random() * 2 - 1) * 22 * tr + FX.kickX;
    shakeY = (Math.random() * 2 - 1) * 22 * tr + FX.kickY;

    if (FX.impact) { drawImpact(alpha); c.setTransform(1, 0, 0, 1, 0, 0); return; }

    const [px, py] = fighterPos(p, alpha);
    p.trail.head = p.trailOn && !p.dead ? { x: px, y: py - 46, w: 26 } : null;
    const pos = G.enemies.map(e => fighterPos(e, alpha));
    G.enemies.forEach((e, i) => {
      e.trail.head = e.trailOn ? { x: pos[i][0], y: pos[i][1] - e.h / 2, w: clamp(Math.hypot(e.vx, e.vy) * 1.5, 14, 44) * (e.hw / 22) } : null;
    });

    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    drawBackdrop();
    world(c);
    drawStage();
    if (Tiles.on) drawRoomProps();
    if (FX.dim > 0) {                      // a cast darkens the room; the fighters and the glow stay bright
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = `rgba(8,4,22,${0.72 * FX.dim})`; c.fillRect(0, 0, W, H);
      c.restore();
    }
    G.enemies.forEach((e, i) => { if (!e.asleep) drawShadow(e, pos[i][0], pos[i][1]); });
    if (!p.dead) drawShadow(p, px, py);
    FX.drawDust(c);
    G.enemies.forEach((e, i) => {
      if (e.invuln > 0 && (G.frame & 2)) return;
      drawFighter(e, pos[i][0], pos[i][1], SKIN[e.T.skin]);
    });
    if (!p.dead) {
      // Blink while protected after a hit or a respawn.
      if (p.invuln > 0 && p.hitstun <= 0) c.globalAlpha = (G.frame & 4) ? 0.45 : 0.9;
      drawFighter(p, px, py, SKIN.player);
      c.globalAlpha = 1;
    }
    drawEnemyTags(alpha);
    if (G.showBoxes) drawBoxes();

    // glow layer
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    world(g);
    if (Tiles.on) drawRoomGlow();
    drawOrbs(g);
    FX.drawGlow(g);
    // launched fighters burn hot at the core of their trail
    G.enemies.forEach((e, i) => {
      if (!e.trailOn) return;
      const r = 70 * (e.hw / 22);
      g.globalAlpha = 0.9; g.drawImage(SPR.hot, pos[i][0] - r, pos[i][1] - e.h / 2 - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;

    // bloom: successive half-size copies blur the glow layer cheaply
    let src = glowCv;
    for (const bcv of blurs) {
      const bx = bcv.getContext('2d');
      bx.globalCompositeOperation = 'copy';
      bx.imageSmoothingEnabled = true;
      bx.drawImage(src, 0, 0, bcv.width, bcv.height);
      src = bcv;
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'lighter';
    c.imageSmoothingEnabled = true;
    c.globalAlpha = 1; c.drawImage(glowCv, 0, 0);
    c.globalAlpha = 0.75; c.drawImage(blurs[1], 0, 0, W, H);
    c.globalAlpha = 0.7; c.drawImage(blurs[2], 0, 0, W, H);
    c.globalAlpha = 0.6; c.drawImage(blurs[3], 0, 0, W, H);

    if (FX.flash > 0) {
      c.globalAlpha = Math.min(1, FX.flash);
      c.fillStyle = `rgb(${COL[FX.flashCol]})`;
      c.fillRect(0, 0, W, H);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.drawImage(vigCv, 0, 0);
    if (Tiles.on && Tower.fade > 0) { c.fillStyle = `rgba(0,0,0,${Math.min(1, Tower.fade)})`; c.fillRect(0, 0, W, H); }
    drawHud();
  }

  return { init, frame, choiceRects };
})();
