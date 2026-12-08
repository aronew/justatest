'use strict';
// Shared constants and small math helpers.

const W = 1280, H = 720;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const randSign = () => (Math.random() < 0.5 ? -1 : 1);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const easeOut = t => 1 - (1 - t) * (1 - t);
const easeOut3 = t => 1 - Math.pow(1 - t, 3);
const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));

// Arena layout. Fighters are positioned by the centre of their feet.
const STAGE = { x0: 240, x1: 1040, y: 520, bottom: 600, soft: false };
const PLATFORMS = [
  { x0: 310, x1: 510, y: 372, soft: true },
  { x0: 770, x1: 970, y: 372, soft: true },
];
const CENTER_X = (STAGE.x0 + STAGE.x1) / 2;
// Crossing any of these edges is a KO.
const BLAST = { left: -230, right: 1510, top: -430, bottom: 1000 };

// Colours as "r,g,b" so alpha can be applied per draw.
const COL = {
  white: '255,255,255',
  hot: '255,238,190',
  yellow: '255,205,90',
  orange: '255,138,48',
  red: '255,56,46',
  crimson: '205,18,48',
  teal: '60,245,200',
  pink: '255,95,160',
  blue: '90,160,255',
  cyan: '80,225,255',
  green: '120,255,150',
  purple: '185,110,255',
  violet: '120,60,220',
};
const rgba = (k, a) => `rgba(${COL[k]},${a})`;
