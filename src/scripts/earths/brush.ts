/**
 * 用處理器畫戰場：全部畫在一份像素上，畫過的格子記在 touched；下一次先還原成底圖再重畫，所以被打到的地方會自己復原。
 * 有顯示卡時改用 forge.ts，畫出來一樣。
 */
import { clamp, mix, noise, type Rgb } from '../ascii/noise';
import type { Earth, Scene } from './sky';

export type Spot = [number, number];
export interface Blast { earth: Earth | null; at: Spot; age: number; big: boolean; seed: number; settled?: boolean }
/** pixels 每四個數字一點：第幾個像素、裂口多深、邊緣多深、離起點多遠 */
export interface Crack { pixels: Float32Array; length: number; open: number; hold: number; heal: number; rest: number; age: number; seed: number }
export interface Rock { side: number; size: number; seed: number; age: number }
/** 船在哪裡、船頭朝哪（cos、sin） */
export type Heading = [x: number, y: number, cos: number, sin: number];

/** 戰場上會用到的筆；battle.ts 只決定畫什麼 */
export interface Brush {
  /** 開始新的一格畫面 */
  fresh(): void;
  /** 裂縫和舊傷痕變化很慢，另外畫在底下那一層，不用每次重畫 */
  slowly(draw: () => void): void;
  blob(x: number, y: number, size: number, colour: Rgb, alpha: number): void;
  crack(crack: Crack, open: number, clock: number): void;
  glow(clock: number, beat: number): void;
  rock(rock: Rock, x: number, y: number, alpha: number): void;
  burst(at: Spot, size: number, age: number, seed: number): void;
  scorch(blast: Blast, earth: Earth): void;
  ship(at: Heading, zoom: number, fade: number): void;
  escape(at: Heading, long: number, wide: number): void;
  /** 畫完了，回傳哪些格子要重畫 */
  finish(): Uint8Array;
}

/** 傷痕幾秒後完全復原 */
export const HEAL = 9;

const { abs, max, min, exp, ceil, floor, hypot, sqrt, atan2 } = Math;

/** 火的顏色：0 是暗紅，1 是白熱 */
export const ember = (t: number): Rgb =>
  t < 0.25 ? mix([60, 10, 8], [176, 48, 26], max(0, t * 4))
  : t < 0.55 ? mix([176, 48, 26], [246, 138, 58], (t - 0.25) / 0.3)
  : t < 0.8 ? mix([246, 138, 58], [255, 214, 138], (t - 0.55) / 0.25)
  : mix([255, 214, 138], [255, 250, 234], clamp((t - 0.8) / 0.2));

/** 打在地表的痕跡現在多大 */
export function scorchSize({ age, big }: Blast, radius: number) {
  const size = big ? 1.05 : 0.62;
  const shock = (0.05 + 0.24 * (1 - exp(-age * 1.9))) * size;
  const scar = 0.13 * size * (1 - exp(-age * 3));
  return { size, shock, scar, ball: 0.085 * size * (1 - exp(-age * 7)), reach: (age < 2.2 ? shock + 0.03 : scar * 1.2) * radius + 4 };
}

/** 爆炸點附近的地表：每個像素離中心多遠、紋理多粗；落地時算一次就好 */
interface Ground { reach: number; left: number; top: number; far: Float32Array; coarse: Float32Array; fine: Float32Array }

export function makeBrush(scene: Scene): Brush & { colours: Float32Array } {
  const { width, height, day, radius: R, axis, middle, cell: [cellWidth, cellHeight], columns, rows, land, air } = scene;
  const base = scene.colours;
  const colours = base.slice();
  /** 底圖加上裂縫和舊傷痕；其他會動的東西都疊在它上面 */
  const still = base.slice();
  /** dab 現在畫在哪一層 */
  let layer = colours;
  let touched = new Uint8Array(columns * rows);
  let before = new Uint8Array(columns * rows);
  let marked = new Uint8Array(columns * rows);
  const grounds = new WeakMap<Blast, Ground>();

  function dab(x: number, y: number, [r, g, b]: Rgb, alpha: number) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= width || y >= height || !(alpha > 0.01) || land[y * width + x]) return;
    if (alpha > 1) alpha = 1;
    if (air) {
      // 白天是從地面看上去的，所有東西都隔著一層空氣和雲
      const through = floor(y / air.step[1]) * air.wide + floor(x / air.step[0]);
      const keep = air.keep[through];
      r = r * keep + air.light[through * 3];
      g = g * keep + air.light[through * 3 + 1];
      b = b * keep + air.light[through * 3 + 2];
    }
    const at = (y * width + x) * 3;
    layer[at] += (r - layer[at]) * alpha;
    layer[at + 1] += (g - layer[at + 1]) * alpha;
    layer[at + 2] += (b - layer[at + 2]) * alpha;
    touched[floor(y / cellHeight) * columns + floor(x / cellWidth)] = 1;
  }
  /** 把 cells 標記的格子從一層複製到另一層 */
  function copyCells(cells: Uint8Array, from: Float32Array, to: Float32Array) {
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i]) continue;
      const x = (i % columns) * cellWidth;
      const y = floor(i / columns) * cellHeight;
      const end = min(width, x + cellWidth) * 3;
      for (let line = y; line < min(height, y + cellHeight); line++) {
        const row = line * width * 3;
        for (let k = row + x * 3; k < row + end; k++) to[k] = from[k];
      }
    }
  }
  function survey(earth: Earth, at: Spot, seed: number, size: number): Ground {
    const reach = ceil((0.29 * size + 0.03) * R) + 6;
    const [left, top] = [floor(earth.x + at[0] * R) - reach, floor(earth.y + at[1] * R) - reach];
    const side = reach * 2 + 1;
    const [far, coarse, fine] = [new Float32Array(side * side).fill(9), new Float32Array(side * side), new Float32Array(side * side)];
    const depth = sqrt(max(0, 1 - at[0] ** 2 - at[1] ** 2));
    for (let j = 0, i = 0; j < side; j++) for (let k = 0; k < side; k++, i++) {
      const dx = (left + k - earth.x) / R;
      const dy = (top + j - earth.y) / R;
      const inside = 1 - dx * dx - dy * dy;
      if (inside <= 0) continue;
      const d = sqrt(max(0, 2 - 2 * (dx * at[0] + dy * at[1] + sqrt(inside) * depth)));
      if (d * R > reach) continue;
      far[i] = d;
      coarse[i] = noise(dx * 24 + seed, dy * 24, 3);
      fine[i] = noise(dx * 70 + seed, dy * 70, 8);
    }
    return { reach, left, top, far, coarse, fine };
  }

  return {
    colours,
    fresh() {
      copyCells(before, still, colours);
    },
    slowly(draw) {
      copyCells(marked, base, still);
      const quick = touched;
      layer = still;
      touched = new Uint8Array(marked.length);
      draw();
      for (let i = 0; i < marked.length; i++) marked[i] |= touched[i];
      copyCells(marked, still, colours);
      for (let i = 0; i < marked.length; i++) before[i] |= marked[i];
      marked = touched;
      touched = quick;
      layer = colours;
    },
    blob(cx, cy, size, colour, alpha) {
      for (let y = floor(cy - size); y <= cy + size; y++) for (let x = floor(cx - size); x <= cx + size; x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (size * size);
        if (d < 1) dab(x, y, colour, alpha * (1 - d));
      }
    },
    crack({ pixels, length, seed }, open, clock) {
      const far = open * (length + 0.2);
      const strength = min(1, open * 5);
      // 沿著裂縫閃動的火光，同一小段共用
      const flicker: number[] = [];
      for (let k = 0; k < pixels.length; k += 4) {
        const order = pixels[k + 3];
        if (far <= order) continue;
        const thin = 1 - min(1, (far - order) / 0.2);
        const [f, l] = [pixels[k + 1] - thin, pixels[k + 2] - thin * 0.8];
        if (l <= 0) continue;
        const [x, y] = [pixels[k] % width, pixels[k] / width];
        if (f > 0) {
          const part = floor(order * 100);
          dab(x, y, ember(0.12 + f * 0.42 + ((flicker[part] ??= noise(part * 0.11 - clock * 0.28, seed, clock * 0.1)) - 0.45) * 0.42), strength);
        }
        else dab(x, y, day ? [58, 40, 38] : [10, 6, 8], clamp(l * 1.6) * 0.85 * strength);
      }
    },
    glow(clock, beat) {
      for (let v = -0.62 * R; v < 0.62 * R; v += 2) {
        const wide = (0.06 + 0.3 * (v / R) ** 2) * R;
        const fall = exp(-((v / R / 0.4) ** 2)) * 1.5 * (0.55 + 0.6 * beat);
        for (let u = -wide; u < wide; u += 2) {
          const f = (noise(u / 9 + 50, v / 16 + clock * 1.7, clock * 1.3) - 0.58) * fall;
          if (f <= 0.05) continue;
          // 變化很慢，2×2 個像素算一次
          const [x, y] = [middle[0] + axis[0] * u - axis[1] * v, middle[1] + axis[1] * u + axis[0] * v];
          const colour = ember(0.62 + f * 0.6);
          for (let k = 0; k < 4; k++) dab(x + (k & 1), y + (k >> 1), colour, f);
        }
      }
    },
    rock({ side, size, seed, age }, x, y, alpha) {
      for (let j = -size; j <= size; j++) for (let i = -size; i <= size; i++) {
        if (hypot(i, j) >= size * (0.62 + 0.6 * noise((i / size) * 1.3 + seed, (j / size) * 1.3, seed + age * 2))) continue;
        const light = clamp(0.5 - (side * (i * axis[0] + j * axis[1]) * 0.6) / size);
        dab(x + i, y + j, mix(day ? [86, 66, 60] : [44, 32, 34], [255, 158, 84], light * 0.85), alpha);
      }
    },
    burst(at, size, age, seed) {
      for (let y = floor(at[1] - size * 1.1); y < at[1] + size * 1.1; y++) for (let x = floor(at[0] - size * 1.1); x < at[0] + size * 1.1; x++) {
        const d = hypot(x - at[0], y - at[1]) / size;
        if (d >= 1.1) continue;
        const ray = noise(atan2(y - at[1], x - at[0]) * 5 + 9, seed, 1) > 0.66 && d < 1 ? 0.8 * (1 - d * 0.6) : 0;
        const alpha = (exp(-d * d * 5) + exp(-(((d - 0.9) / 0.1) ** 2)) * 0.6 + ray) * (1 - age / 1.1) ** 1.4;
        if (alpha > 0.04) dab(x, y, ember(1 - d * 0.55 - age * 0.5), alpha);
      }
    },
    scorch(blast, earth) {
      const { at, age, seed } = blast;
      const { size, shock, ball, scar, reach } = scorchSize(blast, R);
      const [X, Y] = [earth.x + at[0] * R, earth.y + at[1] * R];
      let ground = grounds.get(blast);
      if (!ground) grounds.set(blast, (ground = survey(earth, at, seed, size)));
      const side = ground.reach * 2 + 1;
      for (let y = max(0, floor(Y - reach)); y < min(height, Y + reach); y++) for (let x = max(0, floor(X - reach)); x < min(width, X + reach); x++) {
        const i = (y - ground.top) * side + x - ground.left;
        const d = ground.far[i];
        if (d > 8) continue;
        const coarse = ground.coarse[i];
        const fine = ground.fine[i];
        const rough = d * (1.35 - 0.7 * coarse);
        if (rough < scar) {
          const heat = (1 - rough / scar) ** 0.8 * (0.45 + 1.1 * fine);
          const hot = heat * exp(-age * 0.38);
          dab(x, y, hot > 0.16 ? ember(hot * 1.1) : day ? [74, 58, 52] : [16, 10, 10], clamp(heat * 2.4) * min(1, (HEAL - age) / 3));
        }
        if (age < 1.6 && rough < ball) dab(x, y, ember(1.25 - (rough / ball) * 0.5 - age * 0.55), clamp((1 - rough / ball) * 3) * (1 - age / 1.6) ** 0.6);
        if (age < 2.2) {
          const g = (d - shock * (0.9 + 0.2 * coarse)) / 0.013;
          if (abs(g) < 3) dab(x, y, day ? [255, 240, 214] : [255, 214, 170], exp(-g * g) * (0.25 + 0.75 * fine) * 0.75 * (1 - age / 2.2) ** 1.6);
        }
      }
    },
    ship([X, Y, c, s], zoom, fade) {
      const [long, wide] = [20 * zoom, 9 * zoom];
      for (let y = floor(Y - long - 2); y < Y + long + 2; y++) for (let x = floor(X - long - 2); x < X + long + 2; x++) {
        const f = ((x - X) * c + (y - Y) * s) / long;
        const g = abs((y - Y) * c - (x - X) * s) / wide;
        if (abs(f) > 1) continue;
        const body = 0.42 * (1 - max(0, f) ** 1.6);
        const hull = max(body, f < 0.15 && f > -0.85 ? 0.42 + 0.62 * (0.15 - f) : 0);
        if (g > hull + 0.16) continue;
        const colour: Rgb = g > hull ? (day ? [30, 36, 50] : [8, 10, 18])
          : f > 0.18 && f < 0.55 && g < 0.18 ? (day ? [40, 96, 138] : [70, 130, 176])
          : g < body ? (day ? [252, 250, 244] : [242, 245, 250])
          : day ? [206, 210, 212] : [176, 186, 202];
        dab(x, y, colour, fade * (g > hull ? 0.9 : 1));
      }
    },
    escape([X, Y, c, s], long, wide) {
      for (let y = floor(Y - long); y < Y + long; y++) for (let x = floor(X - long - 4); x < X + long + 4; x++) {
        const f = ((x - X) * c + (y - Y) * s) / long;
        const g = ((y - Y) * c - (x - X) * s) / wide;
        if (abs(f) > 1) continue;
        const body = 0.62 * (f > 0.62 ? sqrt(max(0, 1 - ((f - 0.62) / 0.38) ** 2)) : 1);
        const hull = max(body, f < -0.52 ? 0.62 + (0.75 * (-0.52 - f)) / 0.48 : 0);
        if (abs(g) > hull + 0.14) continue;
        if (abs(g) > hull) { dab(x, y, day ? [36, 42, 56] : [10, 12, 20], 0.85); continue; }
        let colour = mix(day ? [136, 146, 160] : [92, 102, 122], day ? [255, 254, 250] : [236, 240, 248], clamp(0.72 - g * (c > 0 ? 1 : -1) * 0.75));
        if (f > 0.6 && f < 0.78 && abs(g) < 0.3) colour = day ? [42, 98, 140] : [120, 200, 240];
        if (f < -0.8) colour = [196, 72, 48];
        dab(x, y, colour, 1);
      }
    },
    finish() {
      const dirty = before;
      for (let i = 0; i < dirty.length; i++) dirty[i] |= touched[i];
      before = touched;
      touched = new Uint8Array(before.length);
      return dirty;
    },
  };
}
