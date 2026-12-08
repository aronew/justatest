'use strict';
// All sound is synthesised with WebAudio, so there are no audio files to load.

const Sfx = (() => {
  let ac = null, master = null, noiseBuf = null, muted = false;
  let chargeOsc = null, chargeGain = null;

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = muted ? 0 : 0.55;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.18;
      master.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
  }

  function tone(type, f0, f1, dur, vol, delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, type, f0, f1, q = 1, delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  // Each hit in a combo rings one semitone higher, up to an octave.
  const comboPitch = combo => Math.pow(2, Math.min(Math.max(combo - 1, 0), 12) / 12);

  return {
    init,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.55;
      return muted;
    },

    swoosh(power) {
      const p = power / 3;
      noise(0.11 + p * 0.12, 0.10 + p * 0.10, 'bandpass', 500 + p * 300, 2600 - p * 900, 1.4);
    },

    hit(power, combo) {
      const p = power / 3, pitch = comboPitch(combo);
      noise(0.05 + p * 0.09, 0.28 + p * 0.25, 'bandpass', 2400 - p * 900, 500, 0.8);
      tone('sine', 190 - p * 50, 48, 0.09 + p * 0.12, 0.5 + p * 0.3);
      tone('square', 1500, 700, 0.018, 0.12);
      tone('triangle', 520 * pitch, 500 * pitch, 0.09, 0.16);
      tone('sine', 1040 * pitch, 1040 * pitch, 0.06, 0.07);
    },

    // The dry "tink" as the screen freezes on a killing blow.
    killFreeze() {
      tone('sine', 3200, 2900, 0.5, 0.16);
      tone('sine', 4800, 4500, 0.35, 0.07);
      tone('square', 180, 60, 0.05, 0.3);
      noise(0.04, 0.4, 'highpass', 3000, 2000);
    },

    // The release when the freeze ends and the target is launched.
    killBoom() {
      tone('sine', 150, 26, 0.9, 0.95);
      tone('sawtooth', 320, 40, 0.28, 0.35);
      noise(0.7, 0.6, 'lowpass', 5000, 120, 0.7);
      noise(0.25, 0.4, 'bandpass', 1800, 300, 0.6);
      noise(1.2, 0.12, 'lowpass', 700, 80, 0.5, 0.08);
    },

    heavy() {
      tone('sine', 130, 34, 0.45, 0.8);
      noise(0.3, 0.45, 'lowpass', 3800, 200, 0.7);
      tone('sawtooth', 240, 60, 0.12, 0.22);
    },

    bounce(speed) {
      const v = clamp(speed / 18, 0.2, 1);
      tone('sine', 110, 40, 0.16, 0.5 * v);
      noise(0.12, 0.3 * v, 'lowpass', 1400, 200);
    },

    ko(big = true) {
      const v = big ? 1 : 0.6;
      noise(big ? 1.1 : 0.6, 0.7 * v, 'lowpass', 7000, 90, 0.6);
      noise(0.5 * v, 0.35 * v, 'highpass', 5000, 1200, 0.7);
      tone('sawtooth', 660, 55, 0.9 * v, 0.22 * v);
      tone('sawtooth', 664, 52, 0.9 * v, 0.22 * v);
      tone('sine', 90, 24, 1.1 * v, 0.9 * v);
      if (big) tone('square', 1320, 440, 0.25, 0.08);
    },

    // enemy and wave sounds
    telegraph(type) {
      if (type === 'brute') { tone('sawtooth', 70, 150, 0.6, 0.2); tone('square', 220, 330, 0.12, 0.08); }
      else if (type === 'hopper') { tone('square', 990, 1480, 0.09, 0.07); }
      else { tone('square', 620, 880, 0.1, 0.08); }
    },
    slam() {
      tone('sine', 120, 28, 0.5, 0.9);
      noise(0.4, 0.5, 'lowpass', 2600, 150, 0.7);
      tone('sawtooth', 180, 50, 0.14, 0.25);
    },
    hurt(kb) {
      const v = clamp(kb / 12, 0.5, 1.2);
      noise(0.14, 0.5 * v, 'bandpass', 1400, 300, 0.8);
      tone('sine', 150, 40, 0.22, 0.7 * v);
      tone('sawtooth', 420, 140, 0.18, 0.16 * v);
    },
    clank() { tone('square', 900, 860, 0.05, 0.09); tone('square', 1350, 1300, 0.07, 0.06); noise(0.03, 0.2, 'highpass', 4000, 3000); },
    spawn() { tone('sine', 880, 220, 0.16, 0.1); noise(0.1, 0.08, 'bandpass', 1200, 500, 2); },
    waveStart() { tone('triangle', 330, 330, 0.12, 0.16); tone('triangle', 494, 494, 0.2, 0.16, 0.12); },
    waveClear() {
      tone('triangle', 523, 523, 0.14, 0.17); tone('triangle', 659, 659, 0.14, 0.17, 0.11);
      tone('triangle', 784, 784, 0.14, 0.17, 0.22); tone('triangle', 1047, 1047, 0.4, 0.17, 0.33);
    },
    gameOver() {
      tone('sawtooth', 330, 320, 0.3, 0.14, 0.5); tone('sawtooth', 262, 255, 0.3, 0.14, 0.8); tone('sawtooth', 196, 98, 0.9, 0.16, 1.1);
    },

    // tower sounds
    alert() { tone('square', 740, 1110, 0.07, 0.06); tone('square', 1110, 1480, 0.09, 0.05, 0.06); },
    splat(speed) {
      const v = clamp(speed / 12, 0.4, 1.2);
      tone('sine', 140, 36, 0.22, 0.75 * v);
      noise(0.16, 0.5 * v, 'lowpass', 2600, 240, 0.8);
      noise(0.05, 0.25 * v, 'highpass', 3000, 5000);
    },
    door() { noise(0.22, 0.12, 'bandpass', 400, 1600, 0.8); tone('sine', 180, 260, 0.18, 0.08); },
    shoot() { tone('square', 1200, 500, 0.1, 0.07); noise(0.08, 0.1, 'bandpass', 2400, 900, 2); },
    gate() { tone('sawtooth', 110, 60, 0.4, 0.22); noise(0.3, 0.35, 'lowpass', 1800, 200, 0.8); tone('square', 420, 380, 0.08, 0.08, 0.02); },
    breakWall() { noise(0.5, 0.6, 'lowpass', 3000, 160, 0.6); tone('sine', 110, 32, 0.45, 0.8); noise(0.2, 0.25, 'highpass', 2500, 1200, 0.7, 0.03); },
    propBreak() { noise(0.1, 0.22, 'highpass', 3400, 1800, 0.9); tone('triangle', 1500, 700, 0.07, 0.07); },
    pickup() { tone('triangle', 660, 660, 0.09, 0.14); tone('triangle', 990, 990, 0.16, 0.14, 0.07); },
    relic() {
      tone('triangle', 392, 392, 0.18, 0.16); tone('triangle', 523, 523, 0.18, 0.16, 0.12);
      tone('triangle', 659, 659, 0.18, 0.16, 0.24); tone('triangle', 784, 784, 0.6, 0.18, 0.36);
      tone('sine', 196, 196, 0.9, 0.2, 0.36);
    },
    shrine() { tone('sine', 440, 660, 0.5, 0.14); tone('sine', 660, 880, 0.6, 0.1, 0.15); tone('triangle', 1320, 1320, 0.5, 0.05, 0.3); },
    ward() { tone('triangle', 880, 220, 0.4, 0.2); noise(0.3, 0.2, 'bandpass', 2000, 600, 2); },
    bossRoar() { tone('sawtooth', 90, 46, 1.1, 0.35); tone('sawtooth', 93, 44, 1.1, 0.3); noise(0.9, 0.3, 'lowpass', 900, 120, 0.7); },
    // The spell: a rising chord as the circle opens, a glassy slice, ticks while it holds, a deep release.
    spellStart() {
      tone('sine', 220, 880, 0.34, 0.22); tone('triangle', 330, 1320, 0.34, 0.14); tone('sine', 55, 110, 0.4, 0.5);
      noise(0.36, 0.22, 'bandpass', 500, 5000, 2.5);
    },
    spellCut() {
      noise(0.16, 0.7, 'highpass', 7000, 1800, 0.8); tone('sawtooth', 2600, 300, 0.14, 0.2);
      tone('sine', 3520, 3300, 0.6, 0.12); tone('sine', 5280, 5000, 0.45, 0.06); tone('square', 140, 50, 0.08, 0.35);
    },
    spellTick(t) { tone('sine', 1800 + t * 1600, 2400 + t * 1800, 0.05, 0.1); noise(0.04, 0.2, 'highpass', 6000, 4000); },
    spellBurst(hit) {
      tone('sine', 170, 24, 1.0, hit ? 1 : 0.6); tone('sawtooth', 520, 50, 0.3, 0.3);
      noise(0.8, hit ? 0.7 : 0.4, 'lowpass', 7000, 120, 0.7); noise(0.3, 0.35, 'bandpass', 2600, 400, 0.6);
      tone('sine', 1760, 880, 0.5, 0.1, 0.03); tone('sine', 2640, 1320, 0.6, 0.07, 0.06);
    },
    mana() { tone('sine', 880, 1760, 0.09, 0.12); tone('sine', 1320, 2640, 0.12, 0.06, 0.03); },
    manaReady() { tone('sine', 660, 660, 0.1, 0.14); tone('sine', 990, 990, 0.12, 0.14, 0.08); tone('sine', 1320, 1320, 0.22, 0.14, 0.16); },

    guardBreak() {
      noise(0.35, 0.6, 'highpass', 2200, 900, 0.8); tone('square', 1568, 392, 0.3, 0.14);
      tone('sine', 160, 40, 0.5, 0.8); noise(0.5, 0.4, 'lowpass', 4000, 300, 0.7);
    },

    jump(second) {
      tone('sine', second ? 420 : 300, second ? 760 : 520, 0.08, 0.14);
      noise(0.06, 0.05, 'highpass', 1800, 3000);
    },
    dash() { noise(0.14, 0.16, 'bandpass', 900, 3200, 1.2); },
    land(speed) {
      const v = clamp(speed / 16, 0.15, 1);
      tone('sine', 90, 45, 0.07, 0.25 * v);
      noise(0.05, 0.1 * v, 'lowpass', 900, 300);
    },
    respawn() { tone('sine', 300, 900, 0.25, 0.12); tone('triangle', 600, 1800, 0.25, 0.06); },

    chargeStart() {
      if (!ac || chargeOsc) return;
      const t = ac.currentTime;
      chargeOsc = ac.createOscillator(); chargeGain = ac.createGain();
      chargeOsc.type = 'sawtooth';
      chargeOsc.frequency.setValueAtTime(70, t);
      chargeOsc.frequency.exponentialRampToValueAtTime(380, t + 0.8);
      chargeGain.gain.setValueAtTime(0.0001, t);
      chargeGain.gain.exponentialRampToValueAtTime(0.11, t + 0.5);
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      chargeOsc.connect(f); f.connect(chargeGain); chargeGain.connect(master);
      chargeOsc.start(t);
    },
    chargeStop() {
      if (!ac || !chargeOsc) return;
      const t = ac.currentTime;
      chargeGain.gain.cancelScheduledValues(t);
      chargeGain.gain.setValueAtTime(Math.max(0.0001, chargeGain.gain.value), t);
      chargeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      chargeOsc.stop(t + 0.07);
      chargeOsc = null; chargeGain = null;
    },
  };
})();
