'use strict';
// Drawing. The scene goes straight to the visible canvas; glowing effects go to
// an offscreen layer that is added back sharp plus three blurred copies (bloom).

const Render = (() => {
  let cv, c, glowCv, g, blurs = [], bgCv, vigCv;
  const FONT = '"Anton", "Impact", "Haettenschweiler", "Arial Narrow Bold", "Arial Narrow", sans-serif';
  const SKIN = {
    player: { hi: '#ff958c', mid: '#e2332c', lo: '#6f0d13', rim: 'rgba(255,190,180,0.7)', eye: '#fff4e8' },
    dummy: { hi: '#93c3ff', mid: '#2e6fe2', lo: '#0f2760', rim: 'rgba(190,215,255,0.7)', eye: '#eaf4ff' },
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

    vigCv = make(W, H);
    const v = vigCv.getContext('2d');
    gr = v.createRadialGradient(W / 2, H / 2, 300, W / 2, H / 2, 800);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.72)');
    v.fillStyle = gr; v.fillRect(0, 0, W, H);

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
    const k = clamp(1 - (gy - y) / 420, 0, 1);
    c.fillStyle = `rgba(0,0,0,${0.5 * k})`;
    c.beginPath(); c.ellipse(x, gy + 3, 30 * (0.6 + 0.4 * k), 7 * (0.6 + 0.4 * k), 0, 0, TAU); c.fill();
  }

  function drawFighter(f, x, y, skin, flat) {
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
    c.beginPath(); c.ellipse(-f.hw * 0.42, -f.h * 0.6, 4, f.h * 0.26, 0, 0, TAU); c.fill();
    // visor slit shows facing
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.beginPath(); c.ellipse(f.facing * 7, -f.h * 0.74, 15, 7, 0, 0, TAU); c.fill();
    c.fillStyle = skin.eye;
    c.beginPath(); c.ellipse(f.facing * 10, -f.h * 0.74, 9, 3.2, 0, 0, TAU); c.fill();
    if (f.flash > 0) {
      c.globalAlpha = Math.min(1, f.flash / 6);
      c.fillStyle = '#fff';
      capsulePath(c, f.hw, f.h); c.fill();
      c.globalAlpha = 1;
    }
    c.restore();
  }

  function fighterPos(f, alpha) {
    let x = lerp(f.px, f.x, alpha), y = lerp(f.py, f.y, alpha);
    if (G.hitstop > 0 && !f.isPlayer && f.state === 'hit') x += Math.sin(performance.now() * 0.09) * Math.min(7, 2 + G.hitstop * 0.4);
    if (f.isPlayer && f.move && f.mphase === 'charge') x += rand(-1, 1) * Math.min(3, f.charge / 12);
    return [x, y];
  }

  // ---- impact frames ----------------------------------------------------

  function drawImpact(alpha) {
    const im = FX.impact, t = im.t / im.max;
    const inv = t > 0.62;
    const bg = inv ? '#060606' : '#f5f4ee', fg = inv ? '#f5f4ee' : '#050505';
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    world(c);
    if (!inv) {
      const gr = c.createRadialGradient(im.x, im.y, 200, im.x, im.y, 900);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.22)');
      c.fillStyle = gr; c.fillRect(im.x - 1500, im.y - 1500, 3000, 3000);
    }
    drawStage(inv ? '#2a2a2a' : '#cfcec8');

    const shape = im.shapes[Math.floor(im.t / 3) % im.shapes.length];
    const s = 0.7 + 0.45 * easeOut(Math.min(1, t * 1.6));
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

    const p = G.player, d = G.dummy;
    const [px, py] = fighterPos(p, alpha), [dx, dy] = fighterPos(d, alpha);
    drawFighter(d, dx, dy, null, inv ? '#060606' : '#f5f4ee');
    drawFighter(p, px, py, null, fg);
    if (inv) { c.lineWidth = 3; c.strokeStyle = '#ff2a2a'; c.save(); c.translate(dx, dy); capsulePath(c, d.hw, d.h); c.stroke(); c.restore(); }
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

  function drawHud() {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    const d = G.dummy, cb = G.combo;

    // dummy damage
    const pop = G.hud.dmgPop;
    const jx = pop > 0.05 ? rand(-1, 1) * pop * 7 : 0, jy = pop > 0.05 ? rand(-1, 1) * pop * 7 : 0;
    c.fillStyle = 'rgba(0,0,0,0.4)';
    c.beginPath(); c.roundRect ? c.roundRect(W / 2 - 110, 632, 220, 70, 10) : c.rect(W / 2 - 110, 632, 220, 70); c.fill();
    c.save(); c.translate(W / 2 - 78, 690); c.scale(0.5, 0.5);
    const gr = c.createLinearGradient(-22, 0, 22, 0);
    gr.addColorStop(0, SKIN.dummy.hi); gr.addColorStop(0.5, SKIN.dummy.mid); gr.addColorStop(1, SKIN.dummy.lo);
    c.fillStyle = gr; capsulePath(c, 22, 92); c.fill(); c.restore();
    text('DUMMY', W / 2 - 50, 650, 14, 'rgba(255,255,255,0.6)', { stroke: false, skew: 0 });
    text(`${Math.floor(d.damage)}%`, W / 2 + 88 + jx, 694 + jy, 50 * (1 + pop * 0.3), d.dead ? 'rgba(255,255,255,0.3)' : dmgColor(d.damage), { align: 'right' });

    // combo counter
    if (cb.count >= 2 && cb.show > 0) {
      const a = Math.min(1, cb.show / 20), s = 1 + cb.pop * 0.45;
      const hot = cb.count >= 10 ? '#ff4a3a' : cb.count >= 5 ? '#ffb24a' : '#ffffff';
      text(`${cb.count}`, W - 170, 210, 96 * s, hot, { align: 'right', alpha: a, rot: -0.05 });
      text('HITS', W - 160, 208, 34, hot, { alpha: a, rot: -0.05 });
      text(`${Math.round(cb.dmg)}% DAMAGE`, W - 62, 246, 22, 'rgba(255,255,255,0.85)', { align: 'right', alpha: a, rot: -0.05 });
    }

    // session stats
    text(`KOs  ${G.kos}`, 28, 44, 26, '#fff', { alpha: 0.9 });
    text(`BEST COMBO  ${cb.best} HITS  /  ${Math.round(cb.bestDmg)}%`, 28, 70, 16, 'rgba(255,255,255,0.7)', { stroke: false });

    if (G.koT > 0) {
      const t = 1 - G.koT / 80, s = 1 + 1.6 * Math.pow(1 - Math.min(1, t * 5), 2);
      text('K.O.', W / 2, 250, 150 * s, '#fff', { align: 'center', alpha: t < 0.75 ? 1 : (1 - t) * 4, stroke: 'rgba(200,18,48,0.95)' });
    }

    if (!Input.usedTouch) {
      const lines = [
        'MOVE  A D     JUMP  W / SPACE     DASH  SHIFT     DROP  S',
        'J  JAB x3     K  LAUNCHER     L  SMASH (hold to charge)',
        'IN THE AIR     J  SPIN     K  UP KICK     L  DIVE',
        'R  RESET DUMMY     1-4  SET DAMAGE     H  HITBOXES     M  MUTE',
      ];
      c.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
      c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < lines.length; i++) c.fillText(lines[i], 28, 642 + i * 18);
    }
    if (Sfx.muted) text('MUTED', W - 28, 44, 16, 'rgba(255,255,255,0.6)', { align: 'right', stroke: false });
  }

  function drawBoxes() {
    const p = G.player, d = G.dummy;
    c.lineWidth = 2;
    if (!d.dead) { c.strokeStyle = 'rgba(80,200,255,0.9)'; c.strokeRect(d.x - 24, d.y - 92, 48, 92); }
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
    const p = G.player, d = G.dummy;
    const tr = FX.trauma * FX.trauma;
    shakeX = (Math.random() * 2 - 1) * 22 * tr + FX.kickX;
    shakeY = (Math.random() * 2 - 1) * 22 * tr + FX.kickY;

    if (FX.impact) { drawImpact(alpha); c.setTransform(1, 0, 0, 1, 0, 0); return; }

    const [px, py] = fighterPos(p, alpha), [dx, dy] = fighterPos(d, alpha);
    p.trail.head = p.trailOn ? { x: px, y: py - 46, w: 26 } : null;
    d.trail.head = d.trailOn && !d.dead ? { x: dx, y: dy - 46, w: clamp(Math.hypot(d.vx, d.vy) * 1.5, 14, 44) } : null;

    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    drawBackdrop();
    world(c);
    drawStage();
    if (!d.dead) drawShadow(d, dx, dy);
    drawShadow(p, px, py);
    FX.drawDust(c);
    if (!d.dead && !(d.invuln > 0 && (G.frame & 2))) drawFighter(d, dx, dy, SKIN.dummy);
    drawFighter(p, px, py, SKIN.player);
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
    if (d.trailOn && !d.dead) { g.globalAlpha = 0.9; const r = 70; g.drawImage(SPR.hot, dx - r, dy - 46 - r, r * 2, r * 2); }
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
