import { HUE } from './palette';
import type { Koi, Point } from './koi';
import type { Ripple } from './water';

/** 睡蓮：幾片圓葉和一兩朵花，漂在水面上。魚從下面游過，漣漪和魚會把它推開一點，再慢慢漂回來。 */
export interface Lily {
  /** 原本的位置 */
  home: Point;
  /** 被推離多遠，以及目前的速度 */
  off: Point;
  speed: Point;
  /** 現在畫在哪裡 */
  x: number;
  y: number;
  radius: number;
  /** 隨水起伏時往哪邊傾斜，受光面會跟著移動 */
  tilt: Point;
  /** 葉子缺口或花瓣的方向；facing 是沒有晃動時的方向 */
  angle: number;
  facing: number;
  seed: number;
  /** old 是快枯的葉子，偏黃褐 */
  kind: 'leaf' | 'old' | 'pink';
}

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
const TAU = Math.PI * 2;
/** 由亮到暗；葉面平滑，字元比魚的輕 */
const SHADE = ' ..::--=';
/** 葉脈順著方向用線條畫 */
const ray = (dx: number, dy: number) => (Math.abs(dy) < Math.abs(dx) * 0.4 ? '-' : Math.abs(dx) < Math.abs(dy) * 0.4 ? '|' : dx * dy > 0 ? '\\' : '/');

/**
 * 三叢，靠在畫面邊緣，有一部分漂出畫面外才自然。開花的在右下角，那裡沒有內容蓋住。
 * from 是從哪個角落算起（0 左上、1 右下），葉子是 [離角落多遠 x, y, 半徑, 缺口方向, 種類]。
 */
const GROUPS: { from: [number, number]; pads: [number, number, number, number, Lily['kind']][] }[] = [
  { from: [1, 1], pads: [[78, 98, 88, -2.04, 'leaf'], [228, 50, 60, -2.64, 'leaf'], [188, 186, 38, 2.64, 'leaf'], [322, 136, 28, 0.74, 'old'], [170, 92, 46, 2.94, 'pink']] },
  { from: [1, 0], pads: [[30, 24, 68, 2.3, 'leaf'], [14, 136, 36, 3.4, 'leaf']] },
  { from: [0, 1], pads: [[18, 70, 54, -0.36, 'leaf'], [112, 14, 38, -1.14, 'old'], [26, 162, 25, 0.54, 'leaf']] },
];

export function growLilies(width: number, height: number): Lily[] {
  const small = width < 700;
  const scale = small ? 0.62 : 1;
  return GROUPS.flatMap(({ from: [right, low], pads }, group) =>
    pads.map(([dx, dy, size, facing, kind], i): Lily => {
      const home = { x: right ? width - dx * scale : dx * scale, y: low ? height - dy * scale : dy * scale };
      const seed = group * 5.1 + i * 2.3 + 0.7;
      return { home, off: { x: 0, y: 0 }, speed: { x: 0, y: 0 }, ...home, radius: size * scale, tilt: { x: 0, y: 0 }, angle: facing, facing, seed, kind };
    }),
  );
}

export function drift(lilies: Lily[], dt: number, clock: number, school: Koi[], ripples: Ripple[], settle: boolean) {
  for (const lily of lilies) {
    const { home, off, speed, seed, radius } = lily;
    // 小片的輕，被推得比較遠
    const ease = 50 / (radius + 20);
    const push = (x: number, y: number, force: number) => {
      const [dx, dy] = [lily.x - x, lily.y - y];
      const d = Math.hypot(dx, dy) || 1;
      speed.x += (dx / d) * force * ease * dt;
      speed.y += (dy / d) * force * ease * dt;
    };
    for (const { x, y, age, strength } of ripples) {
      const front = Math.hypot(lily.x - x, lily.y - y) - age * 62;
      if (Math.abs(front) < 30) push(x, y, 34 * strength * (1 - age / 5));
    }
    for (const koi of school) {
      const head = koi.spine[0];
      if (Math.hypot(lily.x - head.x, lily.y - head.y) < radius + koi.length * 0.12) push(head.x, head.y, koi.speed * 0.5);
    }
    speed.x += (-off.x * 0.5 - speed.x * 0.9) * dt;
    speed.y += (-off.y * 0.5 - speed.y * 0.9) * dt;
    off.x += speed.x * dt;
    off.y += speed.y * dt;
    // 漂得很慢，每隔幾次才真的移動，沒動的格子就不用重畫
    if (!settle) continue;
    lily.x = home.x + off.x + Math.sin(clock * 0.16 + seed) * 7;
    lily.y = home.y + off.y + Math.sin(clock * 0.19 + seed * 1.7) * 7;
    lily.angle = lily.facing + Math.sin(clock * 0.07 + seed) * 0.16 + off.x * 0.012;
    lily.tilt.x = Math.sin(clock * 0.55 + seed * 3) * 0.13 + speed.x * 0.02;
    lily.tilt.y = Math.sin(clock * 0.43 + seed * 2) * 0.13 + speed.y * 0.02;
  }
}

/** 逐格走過圓形範圍；cellWidth、cellHeight 是一格的大小 */
function each(x: number, y: number, radius: number, cellWidth: number, cellHeight: number, visit: (px: number, py: number, dx: number, dy: number) => void) {
  for (let row = Math.floor((y - radius) / cellHeight); row <= (y + radius) / cellHeight; row++) {
    for (let column = Math.floor((x - radius) / cellWidth); column <= (x + radius) / cellWidth; column++) {
      const [px, py] = [(column + 0.5) * cellWidth, (row + 0.5) * cellHeight];
      visit(px, py, px - x, py - y);
    }
  }
}

const inNotch = (angle: number, r: number, radius: number) => Math.abs(angle) < 0.27 && r > radius * 0.1;
const turn = (angle: number) => ((((angle + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/** 葉子投在水底的影子，離葉子有一段距離才像浮著。要在魚之前畫 */
export function plotLilyShadow({ x, y, radius, angle, kind }: Lily, cellWidth: number, cellHeight: number, plot: Plot) {
  if (kind === 'pink') return;
  each(x + radius * 0.16 + 14, y + radius * 0.24 + 22, radius, cellWidth, cellHeight, (px, py, dx, dy) => {
    const r = Math.hypot(dx, dy);
    if (r < radius && !inNotch(turn(Math.atan2(dy, dx) - angle), r, radius)) plot(px, py, r > radius * 0.8 ? '.' : ':', HUE.shadow, r > radius * 0.8 ? 13 : 7);
  });
}

/** 光從左上方照下來，和魚一樣 */
const LIGHT = { x: -0.5, y: -0.62, z: 0.6 };
const light = (nx: number, ny: number) => Math.max(0, (nx * LIGHT.x + ny * LIGHT.y + LIGHT.z) / Math.sqrt(nx * nx + ny * ny + 1));

/** above 是疊在這片上面的葉子和花，會在它身上留下影子 */
export function plotLily(lily: Lily, above: Lily[], cellWidth: number, cellHeight: number, plot: Plot) {
  const { x, y, radius, angle, seed, kind, tilt } = lily;
  if (kind === 'pink') return plotFlower(lily, cellWidth, cellHeight, plot);
  const veins = radius > 45 ? 11 : 7;
  const hue = kind === 'old' ? HUE.withered : HUE.leaf;
  each(x, y, radius * 1.05 + 9, cellWidth, cellHeight, (px, py, dx, dy) => {
    const r = Math.hypot(dx, dy) || 1;
    const a = turn(Math.atan2(dy, dx) - angle);
    // 邊緣微微起伏，不是正圓
    const edge = radius * (1 + 0.02 * Math.sin(a * 3 + seed));
    if (inNotch(a, r, radius)) return;
    const [ox, oy] = [dx / r, dy / r];
    if (r > edge) {
      // 水貼著葉緣微微隆起，迎光的一側有一道反光的水線
      const gap = r - edge;
      const steep = Math.abs(ox) > Math.abs(oy) * 1.6;
      if (gap > 1 && gap < (steep ? 7 : 9) && ox * 0.5 + oy * 0.62 < 0.12) plot(px, py, steep ? '|' : Math.abs(oy) > Math.abs(ox) * 1.6 ? '-' : ox * oy > 0 ? '/' : '\\', HUE.foam, 1);
      return;
    }
    const out = r / edge;
    // 葉緣往上翹，像淺淺的盤子：靠近邊緣時表面朝向中心
    const cup = out ** 5 * 0.9;
    // 兩條葉脈之間微微鼓起
    const lane = (a / TAU) * veins + 0.5;
    const f = lane - Math.round(lane);
    const swell = -Math.sign(f) * Math.cos(f * Math.PI) * 0.5 * Math.min(1, out * 1.6);
    const lit = light(tilt.x - ox * cup - oy * swell, tilt.y - oy * cup + ox * swell);
    let bright = 0.1 + lit * 0.86 + lit ** 16 * 0.3;
    const vein = Math.abs(f) * (TAU / veins) * r < 3.4 && out > 0.18 && out < 0.86;
    if (vein) bright += 0.16;
    // 最外圈是葉子的厚度，迎光的一側亮、背光的一側暗
    if (r > edge - 6) bright = 0.62 - (ox * 0.5 + oy * 0.62) * 0.45;
    // 中間凹下去的葉心
    if (out < 0.14) bright -= 0.16;
    for (const other of above) {
      const reach = other.radius * 0.94;
      const [sx, sy] = [px - other.x - 7, py - other.y - 11];
      if (sx * sx + sy * sy < reach * reach) { bright -= 0.3; break; }
    }
    bright = Math.max(0, Math.min(1, bright));
    plot(px, py, vein ? ray(dx, dy) : SHADE[Math.round((1 - bright) * (SHADE.length - 1))], hue, Math.round(bright * 15));
  });
}

/** 花瓣由內而外：[長度, 錯開幾分之一片, 片數, 往上立起的程度] */
const PETALS = [[0.46, 0, 6, 0.95], [0.75, 0.5, 8, 0.6], [1, 0, 8, 0.25]];

/** 由上往下看的花：內層立起來、外層攤平，上層在下層留下影子 */
function plotFlower({ x, y, radius, angle }: Lily, cellWidth: number, cellHeight: number, plot: Plot) {
  each(x, y, radius, cellWidth, cellHeight, (px, py, dx, dy) => {
    const r = Math.hypot(dx, dy) || 1;
    if (r < radius * 0.17) return plot(px, py, 'o', HUE.gold, dx + dy < 0 ? 13 : 8);
    const a = Math.atan2(dy, dx) - angle;
    const [ox, oy] = [dx / r, dy / r];
    let over = 0;
    for (const [size, shift, count, rise] of PETALS) {
      const lane = (a / TAU) * count + shift;
      const f = (lane - Math.round(lane)) * 2;
      const reach = radius * size * (1 - 0.5 * Math.abs(f) ** 1.8);
      if (r > reach) { over = reach; continue; }
      // 花瓣像湯匙：兩側往內捲，越裡面的越直立
      const curl = -f * 0.75;
      const lit = light(-ox * rise - oy * curl, -oy * rise + ox * curl);
      let bright = 0.16 + lit * 0.9 + (r / reach) * 0.14;
      if (Math.abs(f) > 0.8) bright -= 0.24;
      if (over && r - over < 6) bright -= 0.24;
      bright = Math.max(0, Math.min(1, bright));
      return plot(px, py, bright > 0.75 ? '.' : bright > 0.45 ? '-' : ':', HUE.pink, Math.round(bright * 15));
    }
  });
}
