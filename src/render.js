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
  };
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
    c.drawImage(bgCv, 0, 0);
    world(c, 0.3);
    for (const p of PILLARS) {
      c.fillStyle = `rgba(${24 * p.shade | 0},${24 * p.shade | 0},${30 * p.shade | 0},0.75)`;
      c.fillRect(p.x, 760 - p.h, p.w, p.h + 600);
    }
  }

  function drawStage(flat) {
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
    drawStage(inv ? '#2a2a2a' : '#cfcec8');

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
      const struck = e.state === 'hit' && e.flash > 0;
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
      if (e.damage < 1 || e.T.passive) continue;
      const [x, y] = fighterPos(e, alpha);
      text(`${Math.floor(e.damage)}%`, x, y - e.h - 12, 22, dmgColor(e.damage), { align: 'center', skew: -0.1 });
    }
  }

  // Arrows at the screen edge for enemies that are alive but out of view.
  function drawOffscreen() {
    for (const e of G.enemies) {
      const [sx, sy] = toScreen(e.x, e.y - e.h / 2);
      if (sx > -10 && sx < W + 10 && sy > -10 && sy < H + 10) continue;
      const x = clamp(sx, 26, W - 26), y = clamp(sy, 26, H - 26), a = Math.atan2(sy - y, sx - x);
      c.save(); c.translate(x, y); c.rotate(a);
      c.fillStyle = SKIN[e.T.skin].mid; c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -10); c.lineTo(-8, 10); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
  }

  function drawHud() {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    const p = G.player, cb = G.combo, waves = G.mode === 'waves';

    if (G.hud.hurt > 0.02) { c.globalAlpha = Math.min(1, G.hud.hurt * 0.6); c.drawImage(hurtCv, 0, 0); c.globalAlpha = 1; }
    drawOffscreen();

    if (waves) {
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
    if (waves) {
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
    } else if (G.paused) {
      c.fillStyle = 'rgba(4,4,6,0.6)'; c.fillRect(0, 0, W, H);
      text('PAUSED', W / 2, 340, 110, '#fff', { align: 'center' });
      text('P TO RESUME', W / 2, 390, 22, 'rgba(255,255,255,0.8)', { align: 'center', skew: 0 });
    }

    if (!Input.usedTouch && !G.over && (!waves || G.wave.n <= 1)) {
      const lines = [
        'MOVE  A D     JUMP  W / SPACE     DASH  SHIFT (dodges attacks)     DROP  S',
        'J  JAB x3     K  LAUNCHER     L  SMASH (hold to charge)',
        'IN THE AIR     J  SPIN     K  UP KICK     L  DIVE',
        waves ? 'T  TRAINING MODE     R  RESTART     P  PAUSE     M  MUTE' : 'T  WAVES MODE     R  RESET DUMMY     1-4  SET DAMAGE     H  HITBOXES     M  MUTE',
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
    G.enemies.forEach((e, i) => drawShadow(e, pos[i][0], pos[i][1]));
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
    drawHud();
  }

  return { init, frame };
})();
