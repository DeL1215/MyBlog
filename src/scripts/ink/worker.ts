/**
 * 水墨鯊魚：從正上方看進水裡。水是線描的墨線和留白；顏色只有墨和朱紅。
 * 一隻鯊魚就是一筆：頭是起筆的濃墨，毛絲順著身體往後掃，散進水紋裡收掉。墨留在原地乾掉，不會飄。
 * 兩頭主角用濃墨，遠處的用淡墨，近濃遠淡就是深度。
 *
 * 畫面分兩層：底下是暈開的淡墨（一格一點，放大後自然是糊的），上面是照濃淡挑的字。
 */
import { aside } from '../ascii/aside';
import { clamp, cloudy, mix, noise, smooth, speckle, type Rgb } from '../ascii/noise';
import { fit, makePicker, measureGlyphs, serve, type Stage } from '../ascii/print';
import { AT, between, bristles, HALF, makeBrush, makeLoad, NODES, paintShark, tabulate, type Print } from './brush';
import { makeWater, type Push } from './water';
import { makeTooth } from './paper';
import { makePress } from './press';
import { STROKES } from './strokes';
import { GRAIN, makeGrain, soak } from './soak';
import { makeMist, type Pull } from './mist';
import { engrave, wear } from './engrave';
import { makeFry, SWAY, type Fry, type Stamp } from './fry';
import { curl, makeShoal, swimShoal, type Minnow } from './shoal';
import { DRIP, FLIGHT, RIPPLE, startSwim, type Orbit, type Swimmer } from './swim';

const { abs, ceil, cos, exp, floor, hypot, max, min, PI, round, sin, sqrt } = Math;
/** 一格字分成幾點 */
const [FINE, TALL] = [4, 6];
/** 墨分六色 */
const SHADES = 6;
const PAINT = {
  day: { paper: [237, 233, 222], ink: [17, 19, 23], red: [188, 42, 32], wash: 1 },
  night: { paper: [19, 21, 25], ink: [226, 228, 226], red: [206, 62, 48], wash: 0.52 },
} satisfies Record<string, { paper: Rgb; ink: Rgb; red: Rgb; wash: number }>;
/** 從腰腹放出去的那一筆，到筆尖為止（以身長計）：多濃、多乾、半寬。它就是身體的後半段，跟著一起擺 */
const ALONG = [0.38, 0.5, 0.65, 0.78, 0.9, 0.98, 1.08, 1.25, 1.5, 1.8, 2.1, 2.3];
const TONE = [1, 1, 1, 1, 1, 1, 0.92, 0.84, 0.78, 0.7, 0.55, 0.28];
const DRY = [0.04, 0.1, 0.18, 0.2, 0.14, 0.12, 0.26, 0.44, 0.54, 0.6, 0.66, 0.78];
const WIDE = [0.095, 0.089, 0.077, 0.056, 0.029, 0.027, 0.026, 0.033, 0.031, 0.023, 0.012, 0.004];
/** 尾鰭的兩葉（以身長計）：哪一側、尖端在多後面、張開多寬。長的那葉在轉彎的外側 */
const LOBES = [
  { side: -1, tip: 1.2, reach: 0.138 },
  { side: 1, tip: 1.1, reach: 0.082 },
];
/** 尾柄最細的地方，和尾鰭後緣的缺口 */
const [STALK, NOTCH] = [0.89, 1.02];

/** 夜晚的配角濃一點 */
const NIGHT = 1.4;
/** 顏色從純墨到純朱紅分幾階 */
const MIXES = 5;

interface Spine { x: Float32Array; y: Float32Array; dx: Float32Array; dy: Float32Array }
const makeSpine = (): Spine => ({ x: new Float32Array(NODES), y: new Float32Array(NODES), dx: new Float32Array(NODES), dy: new Float32Array(NODES) });

serve(async ({ width, height, day, ratio }): Promise<Stage> => {
  const paintOf = (day: boolean) => PAINT[day ? 'day' : 'night'];
  const paint = paintOf(day);
  const small = width < 700;
  const tile: [number, number] = small ? [5, 9] : [7, 12];
  const [columns, rows] = [ceil(width / tile[0]), ceil(height / tile[1])];
  const count = columns * rows;
  const [wide, high] = [columns * FINE, rows * TALL];
  /** CSS 像素換成點 */
  const [sx, sy] = [FINE / tile[0], TALL / tile[1]];

  const length = small ? width * 0.54 : min(height * 0.55, width * 0.4);
  const size = length / 540;
  const [rx, ry] = [width * (small ? 0.32 : 0.36), height * (small ? 0.31 : 0.31)];
  const [cx, cy] = [width / 2, height * 0.48];
  const hero = { cx, cy, rx, ry, way: 1, length, lap: 27, hunts: true, extra: false };
  /** 配角：圓心、圈子大小、身長、濃淡。前三隻一直留在畫面裡，最後一隻小的會慢慢浮現又沉下去 */
  const far = ([
    [0.47, 0.44, 0.17, 0.13, 0.42, 0.56, -1, 0.2],
    [0.54, 0.52, 0.18, 0.14, 0.46, 0.48, -1, 2.3],
    [0.5, 0.48, 0.2, 0.15, 0.5, 0.67, -1, 4.4],
    [0.82, 0.16, 0.1, 0.07, 0.3, 0.43, 1, 2],
  ] as const).map(([x, y, w, h, scale, strength, way, start]) => ({ strength, orbit: { cx: x * width, cy: y * height, rx: w * width, ry: h * height, way, start, length: length * scale, lap: 30 + 26 * (1 - scale), hunts: false, extra: scale < 0.4 } satisfies Orbit }));
  const swim = startSwim(width, height, [{ ...hero, start: -0.3 }, { ...hero, start: PI - 0.3 }, ...far.map(({ orbit }) => orbit)]);

  const toothOf = (day: boolean): Parameters<typeof makeTooth> => [ceil(width * ratio), ceil(height * ratio), ratio, paintOf(day).paper];
  const tooth = makeTooth(...toothOf(day));
  const { pool, draw: drawWater } = makeWater({ columns, rows, tile, fine: FINE, tall: TALL, size });

  // ---- 兩層畫布 ----
  const [tw, th] = [round(tile[0] * ratio), round(tile[1] * ratio)];
  let glyphs = new OffscreenCanvas(1, 1);
  let pen = glyphs.getContext('2d')!;
  fit(pen, tw);
  pen.font = `bold ${pen.font}`;
  const shapes = measureGlyphs();
  const pick = makePicker(shapes);
  const ink = new Float32Array(wide * high);
  /** 朱紅比較糊，用一半細的格子就夠 */
  const red = new Float32Array((wide * high) / 4);
  /** 水變得慢，每秒重畫八次就夠，中間沿用這一張 */
  const waterInk = new Float32Array(wide * high);
  const waterWet = new Float32Array(count);
  let waterAt = -1;
  /** 朱紅的字和印章用的小字元 */
  const grain: [number, number] = [round((small ? 3 : 4) * ratio), round((small ? 5 : 7) * ratio)];
  const mist = makeMist(wide / 2, high / 2, 2 / sx, 2 / sy, size, { red: paint.red, ink: paint.ink, day, ratio, grain, pick });
  const cells = new Float32Array(count);
  const redCells = new Float32Array(count);
  /** 淡墨有多濕，一格一點 */
  const shadow = new Float32Array(count);
  const spare = new Float32Array(count);
  const spareRed = new Float32Array(count);

  /** 每游一像素擺尾多少，和身體各處擺幅多大：游得快自然擺得快 */
  const beats = (a: number, b: number, lap: number) => (2.3 * lap) / (2 * PI * hypot(a, b) * Math.SQRT1_2);
  const swing = (s: number) => 0.006 + 0.05 * s ** 2.2;

  /** 現在畫面上的是哪一種深淺色 */
  let worn = day;

  // ---- 身體往後延伸的那一筆 ----
  const [coarse, damp] = [tabulate(bristles(31, 13), 8), tabulate(bristles(32, 4), 4.7)];
  function sweep({ path, far, pace, orbit: { length, lap, rx: a, ry: b } }: Swimmer, strength: number, shark: Shark) {
    const { thread, load } = shark;
    const gap = 1.7;
    const beat = beats(a, b, lap);
    // 游得快，這一筆就拉得長、也比較乾
    const quick = clamp((pace - 1) / 2.4);
    const stretch = 1 + 0.35 * quick;
    let old: { x: number; y: number } | undefined;
    // 尾巴這一段的中線，從後往前
    const tail: { x: number; y: number; d: number }[] = [];
    for (let k = 1; k < path.length - 1; k++) {
      const point = path[k];
      const d = (far - point.far) / length;
      const s = d < 1 ? d : 1 + (d - 1) / stretch;
      if (s > 2.3) continue;
      if (s < 0.38) break;
      // 和身體同一道波，從頭一路擺到筆尖
      const [tx, ty] = [path[k + 1].x - path[k - 1].x, path[k + 1].y - path[k - 1].y];
      const run = hypot(tx, ty) || 1;
      const sway = length * sin(d * 5.2 - far * beat) * swing(min(d, 1.15));
      const now = { x: point.x + (ty / run) * sway * -1, y: point.y + (tx / run) * sway };
      if (d > 0.8 && d < 1.3) tail.push({ ...now, d });
      if (old) {
        const [dx, dy] = [now.x - old.x, now.y - old.y];
        const long = hypot(dx, dy);
        if (!long) continue;
        const [nx, ny] = [-dy / long, dx / long];
        const tone = between(s, ALONG, TONE) * strength;
        const dry = between(s, ALONG, DRY) + 0.1 * quick * smooth(0.9, 1.4, s);
        const half = max(1.2, between(s, ALONG, WIDE) * length);
        const steps = max(1, ceil(long / gap));
        const sides = max(1, ceil((half * 2) / gap));
        for (let j = 0; j <= sides; j++) {
          const t = (j / sides) * 2 - 1;
          // 兩側和身體同一邊：t 是從尾往頭量，要反過來
          const full = load(s, -t);
          const v = tone * full * (0.84 + 0.32 * damp(s * 2, t)) * smooth(-0.05, 0.05, thread(s, -t) - dry - 0.2 * (1 - full));
          if (v < 0.03) continue;
          const off = t * half;
          for (let i = 0; i < steps; i++) {
            const px = floor((old.x + (dx * i) / steps + nx * off) * sx);
            const py = floor((old.y + (dy * i) / steps + ny * off) * sy);
            if (px < 0 || py < 0 || px >= wide || py >= high) continue;
            const at = py * wide + px;
            if (ink[at] < v) ink[at] = v;
          }
        }
      }
      old = now;
    }
    if (tail.length > 3) flukes(tail, length, strength, shark);
  }
  /**
   * 尾鰭：畫在身體自己的中線上，身體怎麼彎它就怎麼彎。
   * 前緣從尾柄最細的地方順著張開到尖端，後緣凹進去留一個缺口，長筆從缺口接著流出去。
   */
  function flukes(tail: { x: number; y: number; d: number }[], length: number, strength: number, shark: Shark) {
    const { thread, load } = shark;
    const place = (d: number): [number, number] => {
      let k = 1;
      while (k < tail.length - 1 && tail[k].d > d) k++;
      const [a, b] = [tail[k - 1], tail[k]];
      const f = clamp((a.d - d) / (a.d - b.d || 1));
      return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
    };
    for (const { side, tip, reach } of LOBES) {
      const steps = ceil((tip - STALK) * length * 0.85);
      for (let k = 0; k <= steps; k++) {
        const d = STALK + ((tip - STALK) * k) / steps;
        const [x, y] = place(d);
        // 方向取前後一小段的平均，邊線才會順
        const [hx, hy] = place(d - 0.07);
        const [bx, by] = place(d + 0.07);
        const run = hypot(hx - bx, hy - by) || 1;
        const [nx, ny] = [(-(hy - by) / run) * side, ((hx - bx) / run) * side];
        const outer = 0.029 + (reach - 0.029) * ((d - STALK) / (tip - STALK)) ** 1.3;
        const inner = d < NOTCH ? 0 : reach * ((d - NOTCH) / (tip - NOTCH)) ** 0.92;
        const sides = max(1, ceil((outer - inner) * length * 0.85));
        for (let j = 0; j <= sides; j++) {
          // q 從後緣到前緣：前緣壓得重，後緣一絲一絲散開
          const q = j / sides;
          const off = (inner + (outer - inner) * q) * length;
          const dry = 0.5 * smooth(NOTCH - 0.02, tip, d) * (1 - smooth(0.1, 0.75, q));
          const v = strength * max(load(d, -side * q), 0.7 * smooth(0.72, 0.95, q)) * smooth(-0.05, 0.05, thread(d, -side * q) - dry);
          if (v < 0.03) continue;
          const px = floor((x + nx * off) * sx);
          const py = floor((y + ny * off) * sy);
          if (px < 0 || py < 0 || px >= wide || py >= high) continue;
          const at = py * wide + px;
          if (ink[at] < v) ink[at] = v;
        }
      }
    }
  }

  // ---- 鯊魚 ----
  /** 身體蓋在掃墨上：筆乾的地方透出底下的毛絲，兩者才是同一筆；rim 是只留一點墨的細縫，讓輪廓看得清楚 */
  function stamp({ node, along, across, tone, rim }: Print, { x, y, dx, dy }: Spine, strength: number, quiet: number, stain?: Float32Array) {
    for (let k = 0; k < node.length; k++) {
      const n = node[k];
      const px = floor((x[n] + dx[n] * along[k] - dy[n] * across[k]) * sx);
      const py = floor((y[n] + dy[n] * along[k] + dx[n] * across[k]) * sy);
      if (px < 0 || py < 0 || px >= wide || py >= high) continue;
      const at = py * wide + px;
      if (k < rim) {
        if (ink[at] > quiet) ink[at] = quiet;
      } else {
        ink[at] = max(tone[k] * strength, min(ink[at], 0.62 * strength));
        // 剛穿過血霧，墨裡還帶著紅
        if (stain && stain[n] > 0.02) {
          const spot = (py >> 1) * (wide >> 1) + (px >> 1);
          red[spot] = max(red[spot], stain[n] * 0.62 * ink[at] * smooth(0.35, 0.65, coarse(n / 22, clamp(across[k] / (length * 0.2), -1, 1))));
        }
      }
    }
  }
  /** 量出每一節的方向：從頭指向尾 */
  function direct({ x, y, dx, dy }: Spine) {
    for (let i = 0; i < NODES; i++) {
      const [a, b] = [max(0, i - 2), min(NODES - 1, i + 2)];
      const long = hypot(x[b] - x[a], y[b] - y[a]) || 1;
      dx[i] = (x[b] - x[a]) / long;
      dy[i] = (y[b] - y[a]) / long;
    }
  }
  const sharks = swim.swimmers.map((swimmer, i) => {
    const near = swimmer.orbit.hunts;
    const strength = near ? 1 : far[i - 2].strength * (day ? 1 : NIGHT);
    return { swimmer, near, strength, shown: 1, stain: new Float32Array(NODES), spine: makeSpine(), thread: makeBrush(7 + i * 13), load: makeLoad(7 + i * 13), print: paintShark(swimmer.orbit.length, 7 + i * 13, near ? 6 * max(0.62, size) : 4, near ? 1 : 0.7, 0.715 / sx) };
  });
  type Shark = (typeof sharks)[number];
  /** 身體沿著頭游過的路，再加上擺尾和咬到時的甩頭 */
  function pose(shark: Shark) {
    const { swimmer, spine } = shark;
    const { path, far, shake, orbit: { length, lap, rx: a0, ry: b0 } } = swimmer;
    const beat = far * beats(a0, b0, lap);
    const time = swim.clock();
    let k = path.length - 1;
    for (let i = 0; i < NODES; i++) {
      const s = i / (NODES - 1);
      const want = far - s * length;
      while (k > 0 && path[k].far > want) k--;
      const a = path[k];
      const b = path[k + 1] ?? swimmer;
      const f = clamp((want - a.far) / max(1e-3, b.far - a.far));
      const long = hypot(b.x - a.x, b.y - a.y) || 1;
      const sway = length * (sin(s * 5.2 - beat) * swing(s) + shake ** 1.5 * sin(time * 24) * 0.045 * max(0, 1 - s / 0.42));
      spine.x[i] = a.x + (b.x - a.x) * f - ((b.y - a.y) / long) * sway;
      spine.y[i] = a.y + (b.y - a.y) * f + ((b.x - a.x) / long) * sway;
    }
    direct(spine);
  }

  // ---- 小東西 ----
  /** 五圈水紋各自的提按，繞一圈取 120 點 */
  const lifts = Float32Array.from({ length: 600 }, (_, i) => {
    const [n, a] = [floor(i / 120), ((i % 120) / 120) * 2 * PI];
    return noise(cos(a) * 1.5 + 5 + n * 3, sin(a) * 1.5 + 5 + n * 5, 3.3);
  });
  function dab(field: Float32Array, x: number, y: number, r: number, v: number) {
    const [x0, x1, y0, y1] = [max(0, floor((x - r) * sx)), min(wide - 1, ceil((x + r) * sx)), max(0, floor((y - r) * sy)), min(high - 1, ceil((y + r) * sy))];
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const far = hypot((i + 0.5) / sx - x, (j + 0.5) / sy - y) / r;
      const value = v * (1 - smooth(0.6, 1.15, far));
      if (field[j * wide + i] < value) field[j * wide + i] = value;
    }
  }

  /** 在空中的小魚離眼睛近、比較大，用一般的字畫就看得出來 */
  function drawFish(x: number, y: number, angle: number, long: number, tone: number, wiggle: number) {
    for (let k = 0; k <= 8; k++) {
      const s = k / 8;
      const off = sin(s * 4 - wiggle) * long * 0.09 * s;
      const r = long * (s < 0.72 ? 0.17 * sin(PI * min(1, s * 1.1 + 0.16)) : 0.05 + (s - 0.72) * 0.42);
      dab(ink, x - cos(angle) * long * s - sin(angle) * off, y - sin(angle) * long * s + cos(angle) * off, max(0.9, r), tone);
    }
  }
  /** 水裡的小魚：身長、姿勢的大張圖、這一格要貼哪幾尾 */
  const fryLong = 30 * max(0.74, size);
  const fry = makeFry(fryLong, ratio, [round((small ? 3 : 4) * ratio), round((small ? 5 : 6) * ratio)], pick);
  let shoals: Stamp[] = [];
  function placeFry(fish: Fry) {
    const { x, y, angle, long } = fish;
    const [mx, my] = [x - cos(angle) * long * 0.5, y - sin(angle) * long * 0.5];
    // 游到鯊魚底下就看不到
    let seen = 1;
    for (const { near, spine, swimmer } of sharks) if (near) for (let i = 0; i < NODES; i += 5) {
      const half = between(i / (NODES - 1), AT, HALF) * swimmer.orbit.length;
      seen = min(seen, smooth(half * 0.7, half + 5, hypot(mx - spine.x[i], my - spine.y[i])));
    }
    if (seen < 0.02) return;
    shoals.push(fry.stamp({ ...fish, alpha: fish.alpha * seen }));
    // 身邊的水紋退淡，輪廓才不會黏在一起
    const r = long * 0.62;
    const [x0, x1, y0, y1] = [max(0, floor((mx - r) * sx)), min(wide - 1, ceil((mx + r) * sx)), max(0, floor((my - r) * sy)), min(high - 1, ceil((my + r) * sy))];
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) ink[j * wide + i] *= 1 - 0.8 * (1 - smooth(0.55, 1, hypot((i + 0.5) / sx - mx, (j + 0.5) / sy - my) / r));
  }
  function blur(field: Float32Array, reachX: number, reachY: number) {
    for (const [from, to, lines, length, line, step, r] of [[field, spare, rows, columns, columns, 1, reachX], [spare, field, columns, rows, 1, columns, reachY]] as const) {
      for (let a = 0; a < lines; a++) {
        let sum = 0;
        for (let b = -r; b <= r; b++) sum += from[a * line + clamp(b, 0, length - 1) * step];
        for (let b = 0; b < length; b++) {
          to[a * line + b * step] = sum / (2 * r + 1);
          sum += from[a * line + min(length - 1, b + r + 1) * step] - from[a * line + max(0, b - r) * step];
        }
      }
    }
  }

  // ---- 底下那層墨 ----
  const washSheet = new OffscreenCanvas(columns, rows);
  const washPen = washSheet.getContext('2d')!;
  const washData = washPen.createImageData(columns, rows);
  const mixesOf = ({ ink, red }: { ink: Rgb; red: Rgb }) => Array.from({ length: MIXES }, (_, i) => mix(ink, red, (i / (MIXES - 1)) ** 0.7));
  const mixes = mixesOf(paint);
  const colours = mixes.map(([r, g, b]) => Array.from({ length: SHADES + 1 }, (_, i) => `rgb(${r} ${g} ${b} / ${i / SHADES})`));
  /** 每格現在該寫什麼、已經寫了什麼 */
  const wantedText = new Array<string>(count).fill('');
  const wantedShade = new Uint8Array(count);
  const text = new Array<string>(count).fill('');
  const shade = new Uint8Array(count);
  let hidden: Uint8Array = new Uint8Array(count);
  const dirty = new Uint8Array(count);

  const parts = [0, 0, 0, 0, 0, 0];
  const reds = [0, 0, 0, 0, 0, 0];
  /** 這一格什麼都沒有 */
  function empty(column: number, row: number) {
    for (let j = 0; j < TALL; j++) for (let at = (row * TALL + j) * wide + column * FINE, end = at + FINE; at < end; at++) if (ink[at] > 0.05) return false;
    for (let j = 0; j < 3; j++) {
      const at = (row * 3 + j) * (wide / 2) + column * 2;
      if (red[at] || red[at + 1]) return false;
    }
    return true;
  }
  function read(field: Float32Array, column: number, row: number) {
    let most = 0;
    for (let k = 0; k < 6; k++) {
      const from = (row * TALL + (k >> 1) * 2) * wide + column * FINE + (k & 1) * 2;
      const v = (field[from] + field[from + 1] + field[from + wide] + field[from + wide + 1]) / 4;
      parts[k] = v;
      if (v > most) most = v;
    }
    return most;
  }

  /** 字就浮在小魚死掉的地方；只有會被卡片、工具列、畫面邊緣或別的字擋住時，才挪到最近看得到的位置 */
  function berth(x: number, y: number): [number, number] {
    const { edge } = mist;
    let least = Infinity;
    let spot: [number, number] = [x, y];
    for (let far = 0; far <= 8; far++) for (let k = 0; k < (far ? 12 : 1); k++) {
      const [px, py] = [clamp(x + cos((k * PI) / 6) * far * edge * 0.25, edge * 0.55, width - edge * 0.55), clamp(y + sin((k * PI) / 6) * far * edge * 0.25, edge * 0.55, height - edge * 0.6)];
      // 被卡片蓋住多少
      let [under, all] = [0, 0];
      for (let row = floor((py - edge / 2) / tile[1]); row <= (py + edge / 2) / tile[1]; row += 2) for (let column = floor((px - edge / 2) / tile[0]); column <= (px + edge / 2) / tile[0]; column += 2) {
        if (row < 0 || column < 0 || row >= rows || column >= columns) continue;
        all++;
        under += hidden[row * columns + column];
      }
      let cost = hypot(px - x, py - y) / edge + (12 * under) / max(1, all);
      for (const word of mist.words) cost += 5 * clamp(1.05 - hypot(word.x - px, word.y - py) / edge);
      if (py > height - edge / 2 - 62 && abs(px - width / 2) < edge / 2 + 120) cost += 5;
      if (cost < least) [least, spot] = [cost, [px, py]];
    }
    return spot;
  }

  /** 鯊魚身邊的水跟著牠走；穿過血霧的那一段身體會染紅 */
  function stir(seconds: number) {
    const pulls: Pull[] = [];
    for (const { near, spine, swimmer, stain } of sharks) if (near) {
      for (let i = 0; i < NODES; i += 8) pulls.push({ x: spine.x[i], y: spine.y[i], vx: -spine.dx[i] * swimmer.speed, vy: -spine.dy[i] * swimmer.speed, reach: (between(i / (NODES - 1), AT, HALF) + 0.07) * length });
      for (let i = 0; i < NODES; i++) stain[i] = max(stain[i] * exp(-seconds / 1.5), 0.8 * mist.at(spine.x[i], spine.y[i]));
    }
    for (const { x, y } of swim.kills.splice(0)) mist.die(...berth(x, y), x, y);
    mist.step(seconds, pulls, swim.clock());
    // 字開始散了才引鯊魚回來穿過去，之前讓它好好待著
    for (const word of mist.words) if (word.loose) {
      word.loose = false;
      swim.smell(word.x, word.y);
    }
  }

  /** 偶爾有一群小魚遠遠游過：墨比丟下去的小魚淡一半，鯊魚靠近就讓開。只是背景，不會被吃 */
  const ROUND = 52;
  /** 場景打開前會先游一段，從打開那一刻起算，八秒後來第一群 */
  const opened = swim.clock() + 8 - ROUND;
  const school: { x: number; y: number }[] = [];
  /** 每次打開都從不同的一群開始 */
  const visit = floor(Math.random() * 256);
  let shoal: Minnow[] = [];
  let shoalTurn = 0;
  function drawSchool(time: number, seconds: number) {
    school.length = 0;
    const turn = floor((time - opened) / ROUND);
    if (turn < 1) return;
    const luck = (k: number) => speckle(turn + visit, 60 + k);
    const scale = max(0.62, size);
    const way = luck(1) < 0.5 ? -1 : 1;
    // 走中間那片留白，路線微微彎
    const tilt = (luck(2) - 0.5) * height * 0.3;
    const route = (x: number) => cy + tilt * (x / width - 0.5) * 2 + sin((x / width) * 3.4 + luck(4) * 6) * height * 0.06;
    const threats = [];
    for (const { near, spine, swimmer } of sharks) if (near) for (let i = 0; i < NODES; i += 22) threats.push({ x: spine.x[i], y: spine.y[i], reach: swimmer.orbit.length * 0.2 + 50 * scale });
    if (turn !== shoalTurn) {
      // 進來的那一側有鯊魚就等牠游開
      const door = way > 0 ? 0 : width;
      if (threats.some(({ x, y, reach }) => hypot(x - door, y - route(door)) < reach * 1.5)) return;
      shoalTurn = turn;
      shoal = makeShoal((small ? 4 : 5) + floor(luck(3) * (small ? 8 : 14)), scale, fryLong, way, way > 0 ? -50 * scale : width + 50 * scale, route, turn + visit);
    }
    if (!shoal.length) return;
    if (seconds) {
      swimShoal(shoal, seconds, time, scale, way, route, threats);
      const gone = 60 * scale;
      shoal = shoal.filter(({ x, y }) => (way > 0 ? x < width + gone : x > -gone) && y > -gone * 3 && y < height + gone * 3);
    }
    for (const fish of shoal) {
      const { x, y, angle, long, effort, beat, seed } = fish;
      placeFry({ x, y, angle, long, lean: (sin(4 - beat) * (0.05 + 0.13 * effort) + (curl(fish) * long) / 2) / SWAY, alpha: 0.5 + 0.1 * speckle(seed & 255, 54) });
      school.push({ x: x - cos(angle) * long * 0.4, y: y - sin(angle) * long * 0.4 });
    }
  }

  // 一種東西一個函式：全部寫在 render 裡會太大，每次有新東西出現，瀏覽器都要整個重新編譯
  function drawSplashes() {
    // 落水的同心圓：一圈接一圈往外走，每一圈都是有粗細、有斷筆的墨線
    for (const { x, y, age } of swim.ripples) for (let n = 0; n < 5; n++) {
      const t = age - 0.2 - n * 0.34;
      if (t <= 0) continue;
      const r = 104 * max(0.62, size) * t ** 0.72;
      const fade = (1 - smooth(0.25, 1, age / RIPPLE)) * smooth(0, 0.15, t) * (1 - n * 0.11);
      const steps = ceil((2 * PI * max(4, r)) / 1.8);
      for (let q = 0; q < steps; q++) {
        const lift = lifts[n * 120 + floor((q / steps) * 120)];
        const v = 0.9 * fade * smooth(0.28, 0.48, lift);
        if (v < 0.06) continue;
        const [ox, oy] = [cos((q / steps) * 2 * PI), sin((q / steps) * 2 * PI)];
        for (let d = 0; d <= 3.4 * fade * smooth(0.35, 0.8, lift); d += 1.7) {
          const [px, py] = [floor((x + ox * (r - d)) * sx), floor((y + oy * (r - d)) * sy)];
          if (px < 0 || py < 0 || px >= wide - 1 || py >= high) continue;
          const at = py * wide + px;
          if (ink[at] < v) ink[at] = v;
          if (ink[at + 1] < v) ink[at + 1] = v;
        }
      }
    }
    // 皇冠一樣的水花：從落點往外撇的短筆，起筆重、收筆尖
    for (const { x, y, age, lean, seed } of swim.ripples) if (age < 0.75) {
      const count = small ? 9 : 13;
      for (let n = 0; n < count; n++) {
        const luck = (k: number) => speckle(seed + n, 30 + k);
        const a = lean + ((n + 0.7 * luck(0)) / count) * 2 * PI;
        const reach = (44 + 44 * luck(1) + 44 * max(0, cos(a - lean))) * max(0.62, size);
        const p = clamp(age / (0.46 + 0.24 * luck(2)));
        const [head, foot] = [reach * (1 - (1 - p) ** 2.4), reach * p ** 1.7];
        const thick = (2 + 3 * luck(3)) * max(0.7, size) * (1 - 0.6 * p);
        for (let d = foot; d <= head; d += 1.6) dab(ink, x + cos(a) * d, y + sin(a) * d, max(0.8, thick * (1 - 0.75 * ((d - foot) / max(1, head - foot)))), 0.95 * (1 - smooth(0.7, 1, p)));
      }
    }
    // 水珠飛出去、落回水面，各點出一個小圈
    for (const { x, y, fromX, fromY, age, air, size: r } of swim.drops) {
      if (age < 0) {
        const t = 1 + age / air;
        dab(ink, fromX + (x - fromX) * t, fromY + (y - fromY) * t - sin(t * PI) * 16 * size, r * (1 + 0.5 * sin(t * PI)), 0.92);
        continue;
      }
      const wide = (4 + 22 * (1 - exp(-age * 2.4))) * max(0.62, size);
      const v = 0.9 * (1 - smooth(0.2, 1, age / DRIP));
      for (let q = 0, steps = ceil((2 * PI * wide) / 1.8); q < steps; q++) {
        const a = (q / steps) * 2 * PI;
        const lift = lifts[((floor(x) % 5) * 120 + floor((q / steps) * 120)) % 600];
        if (lift > 0.36) dab(ink, x + cos(a) * wide, y + sin(a) * wide, 0.9, v * smooth(0.36, 0.55, lift));
      }
    }
  }
  function drawTrails() {
    // 游過的地方留下一片淡墨，變得慢，跟著水一起更新就好：身邊最濕，越後面越寬越淡，最後乾掉
    for (const { near, shown, strength, swimmer: { path, far, orbit: { length, way } } } of sharks) {
      let last = Infinity;
      for (let k = path.length; k--;) {
        const { x, y, far: at } = path[k];
        const d = (far - at) / length;
        if (d > 2.4) break;
        if (last - at < length * 0.05) continue;
        last = at;
        const uneven = noise(x / (90 * size), y / (90 * size), 4.6);
        // 只往外側化開，內側留白，輪廓才乾淨
        const ahead = path[min(path.length - 1, k + 1)];
        const behind = path[max(0, k - 1)];
        const run = hypot(ahead.x - behind.x, ahead.y - behind.y) || 1;
        const aside = (way * length * (0.045 + 0.03 * d)) / run;
        pool(waterWet, x + (ahead.y - behind.y) * aside, y - (ahead.x - behind.x) * aside, length * (0.1 + 0.04 * d) * (0.35 + 1.3 * uneven), (near ? 1 : 0.62 * strength * shown) * (1 - smooth(0.2, 2.2, d)) * (0.6 + 0.7 * uneven) * smooth(-0.05, 0.12, d));
      }
    }
  }
  /** 這一格才有的淡墨：空中小魚的影子、落水暈開的墨 */
  function drawWakes() {
    shadow.set(waterWet);
    // 魚群底下一層很淡的墨，一尾一尾才連成一群
    for (const { x, y } of school) pool(shadow, x, y, 30 * max(0.62, size), 0.14);
    // 小魚還在空中：影子在落點，越接近水面越小越濃
    for (const { x, y, age } of swim.prey) if (age < 0) {
      const t = 1 + age / FLIGHT;
      pool(shadow, x, y, (62 - 34 * t) * max(0.62, size), 0.2 + 0.6 * t * t);
    }
    // 落水的地方暈開一灘墨，慢慢變大變淡
    for (const { x, y, age, lean } of swim.ripples) {
      const wide = (22 + 74 * (1 - exp(-age * 1.5))) * max(0.62, size);
      pool(shadow, x + cos(lean) * wide * 0.25, y + sin(lean) * wide * 0.25, wide, 0.95 * smooth(0, 0.08, age) * (1 - smooth(0.3, 3.2, age)));
    }
  }
  function drawFlights(time: number) {
    // 還在空中的小魚：離眼睛近所以大，越掉越快、越來越小；翻身帶出一道乾筆，落水後才淡掉
    for (const { x, y, fromX, fromY, angle, age } of swim.prey) if (age < 0.4) {
      const t = min(1, 1 + age / FLIGHT);
      const place = (t: number): [number, number] => [fromX + (x - fromX) * t, fromY + (y - fromY) * t ** 0.92 - sin(t * PI) * 78 * max(0.6, size)];
      const shown = 0.8 * (1 - smooth(0, 0.4, age)) * smooth(0.06, 0.3, t);
      const start = max(0, t - 0.36 + 0.36 * smooth(0, 0.4, age));
      const steps = small ? 40 : 70;
      for (let k = 0; k <= steps; k++) {
        const f = k / steps;
        // 筆跡從魚尾後面才開始，魚的樣子才看得出來
        if (age < 0 && f > 0.72) break;
        const [px, py] = place(start + (t - start) * f);
        const hair = lifts[(floor(angle * 90) + k * 5) % 600];
        // 兩絲分岔的筆毛，越舊的那頭越細越斷
        for (const side of [-1, 1]) if (hair + 0.3 * f > (side < 0 ? 0.36 : 0.5)) dab(ink, px + side * 2.6 * size * f, py + side * 1.2 * size * f, max(0.7, 2.6 * max(0.62, size) * f ** 1.2), shown * f * 0.75);
      }
      if (age >= 0) continue;
      const [px, py] = place(t);
      const long = 28 * max(0.62, size) * (1.15 + 2.3 * (1 - t ** 1.5));
      drawFish(px, py, angle + 5.2 * (1 - t) ** 1.5, long, 0.95 * smooth(0, 0.12, t), time * 26);
    }
  }

  function render(seconds: number) {
    const time = swim.clock();
    red.fill(0);
    shoals = [];
    const pushes: Push[] = [];
    for (const shark of sharks) {
      pose(shark);
      const { length } = shark.swimmer.orbit;
      for (let i = 0; i < NODES; i += 7) pushes.push({ x: shark.spine.x[i], y: shark.spine.y[i], half: (between(i / (NODES - 1), AT, HALF) * 1.12 + 0.012) * length, near: length * (shark.near ? 0.3 : 0.2), strength: shark.near ? 1 : 0.75 });
    }
    // 印章底下留白
    pushes.push({ x: small ? 54 : 120, y: height - (small ? 121 : 101), half: small ? 36 : 54, near: 36, strength: 0.8, calm: true });
    stir(seconds);
    for (const word of mist.words) {
      const room = mist.room(word);
      if (room > 0.02) pushes.push({ x: word.x, y: word.y, half: mist.edge * 0.5 * room, near: 60 * size * room + 1, strength: 0.8 * room, calm: true });
    }
    if (!seconds || time - waterAt > 0.115) {
      waterAt = time;
      waterInk.fill(0);
      waterWet.fill(0);
      // 水比鯊魚退一階，濃的才顯得濃
      drawWater(waterInk, waterWet, time, pushes, swim.ripples, (worn ? 0.78 : 0.7) * (small ? 0.78 : 1));
      drawTrails();
    }
    ink.set(waterInk);
    mist.draw(red);
    // 配角慢慢浮沉：浮上來墨濃，沉下去變淡，但一直看得到。額外的那隻小鯊魚才會慢慢浮現又沉下去，靠近主角也會沉
    for (const shark of sharks) if (!shark.near) {
      let gap = Infinity;
      for (const { near, spine } of sharks) if (near) for (let i = 0; i < NODES; i += 14) for (let j = 0; j < NODES; j += 32) gap = min(gap, hypot(spine.x[i] - shark.spine.x[j], spine.y[i] - shark.spine.y[j]));
      const room = shark.swimmer.orbit.length * 0.25 + length * 0.2;
      const wanted = shark.swimmer.orbit.extra ? smooth(room, room + length * 0.16, gap) * smooth(-0.25, 0.35, sin(time * 0.11 + 1)) : 0.84 + 0.24 * sin(time * 0.21 + shark.strength * 60);
      shark.shown += (wanted - shark.shown) * (seconds ? 1 - exp(-seconds * (wanted < shark.shown ? 1.6 : 0.5)) : 1);
    }
    drawSchool(time, seconds);
    for (const shark of sharks) if (!shark.near) {
      if (!shark.shown) continue;
      sweep(shark.swimmer, shark.strength * 0.9 * shark.shown, shark);
      stamp(shark.print, shark.spine, shark.strength * shark.shown, 0.03);
    }
    drawSplashes();
    for (const { x, y, angle, age, size: left } of swim.prey) if (age >= 0) {
      // 落水先沉下去、被水壓扁一點，再浮上來游
      const sunk = left < 1 ? 0 : smooth(0, 0.12, age) * (1 - smooth(0.25, 0.7, age));
      placeFry({ x, y, angle, long: fryLong * (0.35 + 0.65 * left) * (1 - 0.22 * sunk), lean: 0.62 * sin(time * (left < 1 ? 3 : 14)), alpha: 1 - 0.5 * sunk });
    }
    const heroes = sharks.filter(({ near }) => near);
    drawWakes();
    if (!press) {
      blur(shadow, 3, 2);
      blur(shadow, 2, 1);
    }
    for (const shark of heroes) sweep(shark.swimmer, 1, shark);
    for (const { print, spine, stain } of heroes) stamp(print, spine, 1, 0.03, stain);
    // 紅字底下的墨退淡，字才讀得出來
    mist.clear(ink);
    drawFlights(time);
    for (const { x, y, size: r, age, life, red: bloody } of swim.specks) {
      const v = 0.95 * (1 - smooth(0.35, 1, age / life));
      if (bloody) {
        const [px, py] = [floor((x * sx) / 2), floor((y * sy) / 2)];
        if (px > 0 && py > 0 && px < wide / 2 - 1 && py < high / 2 - 1) for (const at of [0, 1, r > 3 ? wide / 2 : 0, r > 3 ? wide / 2 + 1 : 0]) red[py * (wide / 2) + px + at] = max(red[py * (wide / 2) + px + at], v);
      } else dab(ink, x, y, r, v);
    }

    if (press) {
      press.draw(ink, red, shadow);
      return;
    }
    dirty.fill(0);
    for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
      // 大半是留白，沒有墨也沒有紅就不用量形狀
      if (empty(column, row)) {
        cells[at] = redCells[at] = 0;
        wantedText[at] = '';
        wantedShade[at] = 0;
        if (hidden[at] && text[at]) dirty[at] = 1;
        continue;
      }
      let blood = 0;
      let bloodSum = 0;
      for (let n = 0; n < 6; n++) {
        const v = red[(row * 3 + (n >> 1)) * (wide / 2) + column * 2 + (n & 1)];
        reds[n] = v;
        bloodSum += v;
        if (v > blood) blood = v;
      }
      redCells[at] = bloodSum / 6;
      const dark = read(ink, column, row);
      cells[at] = (parts[0] + parts[1] + parts[2] + parts[3] + parts[4] + parts[5]) / 6;
      // 墨和朱紅混在同一個字裡：形狀看兩者較濃的，顏色看各佔多少
      const mixed = blood > 0.05 ? round((blood / (blood + dark * 0.7)) * (MIXES - 1)) : 0;
      if (mixed) for (let n = 0; n < 6; n++) parts[n] = max(parts[n], reds[n]);
      const most = mixed ? max(dark, blood) : dark;
      let glyph = '';
      let level = 0;
      if (most > 0.07) {
        const strength = min(1, most * 1.08) ** 1.35;
        for (let n = 0; n < 6; n++) {
          const v = parts[n] / most;
          parts[n] = min(1, v * sqrt(v) * strength);
        }
        glyph = pick(parts);
        if (glyph === ' ') glyph = '.';
        level = min(SHADES, ceil(most * 1.05 * SHADES)) + mixed * 8;
      }
      wantedText[at] = glyph;
      wantedShade[at] = level;
      if (hidden[at] && (glyph !== text[at] || level !== shade[at])) dirty[at] = 1;
    }
    washInk();
  }

  const halo = new Float32Array(count);
  function washInk() {
    const { paper, ink: [ir, ig, ib], red: [rr, rg, rb], wash } = paint;
    halo.set(cells);
    blur(halo, 4, 2);
    blur(halo, 3, 2);
    spareRed.set(redCells);
    blur(spareRed, 2, 1);
    for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
      const spot = (((row * th) & (GRAIN - 1)) * GRAIN + ((column * tw) & (GRAIN - 1))) * 4 + 2;
      const v = soak(cells[at] && cells[at] ** 2, halo[at], shadow[at], fibre.data[spot] / 255) * wash;
      const b = min(0.5, spareRed[at] * 0.45);
      const keep = 1 - v;
      const from = at * 4;
      washData.data[from] = (paper[0] * keep + ir * (1 - keep)) * (1 - b) + rr * b;
      washData.data[from + 1] = (paper[1] * keep + ig * (1 - keep)) * (1 - b) + rg * b;
      washData.data[from + 2] = (paper[2] * keep + ib * (1 - keep)) * (1 - b) + rb * b;
      washData.data[from + 3] = 255;
    }
    washPen.putImageData(washData, 0, 0);
  }

  // ---- 左下角的印章 ----
  /** 白文印：紅底、「丹」和一圈細框留白，邊角磨損，右下蓋得輕。只畫一次 */
  function makeSeal(day: boolean) {
    const [w, h] = [grain[0] * 24, grain[1] * 14];
    const shape = new OffscreenCanvas(w, h);
    const carve = shape.getContext('2d', { willReadFrequently: true })!;
    const inset = w * 0.02;
    carve.beginPath();
    carve.roundRect(inset, inset, w - inset * 2, h - inset * 2, w * 0.07);
    carve.fill();
    carve.globalCompositeOperation = 'destination-out';
    carve.lineWidth = w * 0.026;
    carve.beginPath();
    carve.roundRect(w * 0.095, h * 0.095, w * 0.81, h * 0.81, w * 0.03);
    carve.stroke();
    carve.translate(w / 2, h / 2);
    carve.scale((h * 0.74) / 1000, (h * 0.74) / 1000);
    carve.fill(new Path2D(STROKES.丹));
    // 石頭的崩口多半在邊上，中間只有零星幾點
    wear(shape, ratio, 3.7, (x, y) => {
      const rim = 1 - smooth(0, 0.16, min(x, y, w / ratio - x, h / ratio - y) / (w / ratio));
      return 1 - smooth(0.86 - 0.24 * rim, 0.93 - 0.24 * rim, noise(x / 4.2 + 9, y / 4.2, 1.9));
    });
    const { paste, letters } = engrave({ shape, grain, red: paintOf(day).red, day, pick, bleed: 0, weight: (x, y) => 0.84 + 1.5 * (cloudy(x * 3.4 + 3, y * 3.1, 4.4, 3) - 0.5) + 0.36 * (0.5 - (x + y) / 2) });
    paste.getContext('2d')!.globalCompositeOperation = 'source-over';
    paste.getContext('2d')!.drawImage(letters, 0, 0);
    return paste;
  }
  const seal = makeSeal(day);

  const sealAt: [number, number] = [round((small ? 18 : 72) * ratio), round((height - (small ? 154 : 150)) * ratio)];
  const fibre = makeGrain(ratio);
  const poses = fry.sheet(paint.ink, day);
  const press = await makePress({ grain: fibre, sticker: mist.side, stray: 34 * max(0.6, size) * ratio, columns, rows, tile: [tw, th], wide, high, mixes: MIXES, shades: SHADES, shapes, font: pen.font, sealAt }, { ...paint, colours: mixes, tooth, seal, fry: poses });
  /** 深淺兩套紙和顏色，換色時直接換上去 */
  const wardrobe = new Map<boolean, Promise<() => void>>();
  if (press) wardrobe.set(day, Promise.resolve(press.tailor({ ...paint, colours: mixes, tooth, seal, fry: poses })));
  function prepare(day: boolean) {
    const old = wardrobe.get(day);
    if (old) return old;
    const next = aside<ImageBitmap>(new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' }), toothOf(day))
      .then((tooth) => press!.tailor({ ...paintOf(day), colours: mixesOf(paintOf(day)), tooth, seal: makeSeal(day), fry: fry.sheet(paintOf(day).ink, day) }));
    wardrobe.set(day, next);
    next.catch(() => wardrobe.delete(day));
    return next;
  }
  if (!press) {
    const { font } = pen;
    glyphs = new OffscreenCanvas(columns * tw, rows * th);
    pen = glyphs.getContext('2d')!;
    [pen.font, pen.textAlign, pen.textBaseline] = [font, 'center', 'middle'];
  }

  return {
    width: columns, height: rows, cell: [1, 1], tile, columns, rows,
    colours: new Float32Array(0),
    style: { dark: true, lift: 0, paper: () => 1, ink: [1, 0] },
    look: () => null,
    whole: true,
    take: press && (() => press.take(mist.sheets(), shoals)),
    foresee: press && (() => { if (wardrobe.size < 2) prepare(!day).catch(() => {}); }),
    dress: press && (async (order) => {
      const wear = await prepare(order.day);
      return () => {
        wear();
        if (order.day === worn) return;
        worn = order.day;
        waterAt = -1;
        mist.recolour(paintOf(worn).red, paintOf(worn).ink, worn);
        for (const shark of sharks) if (!shark.near) shark.strength *= worn ? 1 / NIGHT : NIGHT;
      };
    }),
    cover(cells) { hidden = cells; },
    step(seconds) {
      swim.step(seconds);
      render(seconds);
      return dirty;
    },
    tap: (x, y) => swim.toss(x, y),
    decorate(page) {
      for (let at = 0; at < count; at++) {
        if (hidden[at] || (wantedText[at] === text[at] && wantedShade[at] === shade[at])) continue;
        const [left, top] = [(at % columns) * tw, floor(at / columns) * th];
        if (text[at]) pen.clearRect(left, top, tw, th);
        text[at] = wantedText[at];
        shade[at] = wantedShade[at];
        if (!text[at]) continue;
        pen.fillStyle = colours[shade[at] >> 3][shade[at] & 7];
        pen.fillText(text[at], left + tw / 2, top + th * 0.52);
      }
      page.imageSmoothingEnabled = true;
      page.imageSmoothingQuality = 'medium';
      page.drawImage(washSheet, 0, 0, columns * tw, rows * th);
      page.drawImage(glyphs, 0, 0);
      for (const { from: [u, v, cell], to: [left, top, across], alpha } of shoals) {
        page.globalAlpha = alpha;
        page.drawImage(poses, u, v, cell, cell, left, top, across, across);
      }
      page.globalAlpha = 1;
      for (const { sheet, left, top } of mist.sheets()) page.drawImage(sheet, left, top);
      page.drawImage(tooth, 0, 0);
      page.drawImage(seal, ...sealAt);
    },
  };
});
