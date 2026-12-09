'use strict';
// Keyboard, gamepad and touch feed one set of actions. Presses are buffered for a
// few frames so an input made slightly early (or during hit-stop) still comes out.

const Input = (() => {
  const ACTIONS = ['left', 'right', 'down', 'jump', 'atk', 'launch', 'smash', 'dash', 'spell'];
  const held = {};
  const buf = { jump: 0, atk: 0, launch: 0, smash: 0, dash: 0, down: 0, spell: 0 };
  const src = { key: {}, pad: {}, touch: {} };
  const BUFFER_FRAMES = 10;             // the kit keeps a weapon press for 7 of its ticks: 10 frames at this game's pace
  for (const a of ACTIONS) held[a] = false;

  const KEYMAP = {
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    KeyS: 'down', ArrowDown: 'down',
    KeyW: 'jump', ArrowUp: 'jump', Space: 'jump',
    KeyJ: 'atk', KeyZ: 'atk',
    KeyK: 'launch', KeyX: 'launch',
    KeyL: 'smash', KeyC: 'smash',
    ShiftLeft: 'dash', ShiftRight: 'dash', KeyI: 'dash',
    KeyU: 'spell', KeyV: 'spell', KeyF: 'spell',
  };

  let onSystem = () => {};
  let usedTouch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  function set(source, action, down) {
    const was = held[action];
    src[source][action] = down;
    const now = !!(src.key[action] || src.pad[action] || src.touch[action]);
    held[action] = now;
    if (now && !was && action in buf) buf[action] = BUFFER_FRAMES;
  }

  function clearAll() {
    for (const s in src) for (const a of ACTIONS) src[s][a] = false;
    for (const a of ACTIONS) held[a] = false;
  }

  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const a = KEYMAP[e.code];
    if (a) {
      e.preventDefault();
      if (!e.repeat) set('key', a, true);
      return;
    }
    if (!e.repeat) onSystem(e.code);
  });
  window.addEventListener('keyup', e => {
    const a = KEYMAP[e.code];
    if (a) set('key', a, false);
  });
  window.addEventListener('blur', clearAll);

  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) return;
    const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    set('pad', 'left', ax < -0.4 || b(14));
    set('pad', 'right', ax > 0.4 || b(15));
    set('pad', 'down', ay > 0.6 || b(13));
    set('pad', 'jump', b(0));
    set('pad', 'atk', b(2));
    set('pad', 'launch', b(3));
    set('pad', 'smash', b(1));
    set('pad', 'dash', b(5) || b(7));
    set('pad', 'spell', b(4) || b(6));
  }

  function bindTouch(root) {
    root.querySelectorAll('[data-act]').forEach(el => {
      const act = el.dataset.act;
      const down = e => { e.preventDefault(); usedTouch = true; el.classList.add('on'); set('touch', act, true); };
      const up = e => { e.preventDefault(); el.classList.remove('on'); set('touch', act, false); };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('contextmenu', e => e.preventDefault());
    });
  }

  return {
    held, buf, set, clearAll, pollGamepad, bindTouch,
    get usedTouch() { return usedTouch; },
    setSystemHandler(fn) { onSystem = fn; },
    consume(action) { buf[action] = 0; },
    tickBuffers() { for (const k in buf) if (buf[k] > 0) buf[k]--; },
  };
})();
