/**
 * 鯊魚籠：從正上方看進水裡，全部用字拼。每一格就是一個底色加一個字，沒有別的圖。
 * 水是細點和蜿蜒的光紋；鯊魚是近乎全黑的身影，受光的一側字亮、另一側沉進黑裡。
 * 立體的形狀只用來決定每一格該放什麼字、多亮。
 */
import { clamp, cloudy, mix, noise, ridged, smooth, speckle, type Rgb } from '../ascii/noise';
import { fit, serve, type Pen, type Stage, type Tile } from '../ascii/print';
import { blood, CLEAR, poseFish, poseShark, startHunt } from './hunt';
import { bait, CAGE, diver, shark } from './models';
import { draw, makeView, unit, type Light, type Surface, type Vec } from './space';

const { sin, cos, abs, max, min, floor, ceil, round, exp, PI, atan2 } = Math;
/** 一格字分成幾點 */
const [FINE, TALL] = [3, 5];
const DOTS = FINE * TALL;
/** 光從左上斜斜照進來 */
const SUN = unit([-0.8, 0.44, -0.4]);
/** 由暗到亮的字 */
const INK = '  .\'/|/tctxocxaoehkaO08';
/** 水紋分幾批輪流更新 */
const PASSES = 24;

const PAINT = {
  day: { deep: [7, 47, 72], sea: [26, 100, 128], line: [118, 196, 214], ink: [226, 234, 234], black: [10, 15, 22], gloom: [4, 24, 38] },
  night: { deep: [3, 20, 34], sea: [13, 60, 82], line: [70, 146, 170], ink: [196, 212, 220], black: [4, 7, 12], gloom: [0, 6, 12] },
} satisfies Record<string, Record<string, Rgb>>;
const BACKS: Rgb[] = [[112, 120, 126], [122, 126, 128], [104, 116, 126]];
const [SUIT, BELLY]: Rgb[] = [[150, 166, 176], [226, 230, 226]];
serve(async ({ width, height, day, ratio }): Promise<Stage> => {
  const paint = PAINT[day ? 'day' : 'night'];
  const small = width < 700;
  const tile: [number, number] = small ? [7, 12] : [9, 15];
  const [columns, rows] = [ceil(width / tile[0]), ceil(height / tile[1])];
  const count = columns * rows;
  const [wide, high] = [columns * FINE, rows * TALL];
  /** 一公尺幾個 CSS 像素 */
  const metre = min(height / 8.2, width / (small ? 5.4 : 11.5));
  const view = makeView(wide, high, [(metre * FINE) / tile[0], (metre * TALL) / tile[1]]);

  // ---- 水：先鋪深淺，再把每一格的細字印上去 ----
  const [tw, th] = [round(tile[0] * ratio), round(tile[1] * ratio)];
  const water = new Float32Array(count * 3);
  const murk = new OffscreenCanvas(columns, rows);
  const tint = new ImageData(columns, rows);
  for (let at = 0; at < count; at++) {
    const [x, y] = [((at % columns) + 0.5) * tile[0], (floor(at / columns) + 0.5) * tile[1]];
    // 大片的深淺，像底下有更深的水；四角暗一點
    const open = smooth(0.26, 0.6, cloudy(x / 420 + 3.7, y / 340 + 1.2, 5, 3));
    const edge = Math.hypot(x / width - 0.45, (y / height - 0.42) * 0.9);
    const colour = mix(paint.deep, paint.sea, clamp(0.12 + 0.88 * open) * (1 - 0.5 * smooth(0.35, 0.8, edge)));
    for (let i = 0; i < 3; i++) tint.data[at * 4 + i] = water[at * 3 + i] = colour[i];
    tint.data[at * 4 + 3] = 255;
  }
  murk.getContext('2d')!.putImageData(tint, 0, 0);
  const plain = new OffscreenCanvas(columns * tw, rows * th);
  const plainPen = plain.getContext('2d')!;
  plainPen.imageSmoothingQuality = 'high';
  plainPen.drawImage(murk, 0, 0, plain.width, plain.height);
  /** 印好字的水 */
  const bed = new OffscreenCanvas(plain.width, plain.height);
  const bedPen = bed.getContext('2d')!;
  bedPen.drawImage(plain, 0, 0);
  fit(bedPen, tw);
  const css = ([r, g, b]: Rgb, alpha = 1) => `rgb(${round(r)} ${round(g)} ${round(b)} / ${round(alpha * 100)}%)`;
  type Stroke = [glyph: string, colour: string];
  // 水面的光折進水裡，聚成一條條蜿蜒的亮帶：越亮字越密，往兩側慢慢淡成細點
  const LEVELS = 20;
  const RIPPLES = Array.from({ length: LEVELS }, (_, i): Stroke => {
    const t = i / (LEVELS - 1);
    return ['..:::---~~~~~≈≈≈≈≈≈≈'[i], css(mix(paint.line, [226, 246, 246], t * 0.5), 0.26 + 0.6 * t)];
  });
  /** 起伏的高度；先把座標扭彎，亮帶才會蜿蜒，不是直的 */
  function swell(x: number, y: number, time: number) {
    const bx = noise(x / 330, y / 260, time * 0.045);
    const by = noise(x / 290 + 40, y / 270, time * 0.04 + 9);
    return noise((x + bx * 400) / 215 + time * 0.012, (y + by * 330) / 150, time * 0.05) + 0.22 * noise((x + by * 260) / 90, (y + bx * 220) / 66, time * 0.06 + 20);
  }
  function ripple(at: number, time: number) {
    const [x, y] = [(at % columns) * tile[0], floor(at / columns) * tile[1]];
    const here = swell(x, y, time);
    // 除以坡度換成離亮線幾個像素，平坦的地方才不會糊成一大塊
    const steep = Math.hypot(swell(x + 6, y, time) - here, swell(x, y + 6, time) - here) / 6 + 0.0007;
    const near = (level: number) => abs(here - level) / steep;
    const [strong, faint] = [near(0.61), min(near(0.4), near(0.82))];
    // 有些地方平靜，有些地方起伏
    const calm = 0.35 + 0.65 * smooth(0.25, 0.7, noise(x / 420 + 7, y / 340, time * 0.02));
    const glow = 0.62 * exp(-((strong / 9) ** 2)) + 0.34 * exp(-strong / 34) + 0.3 * exp(-((faint / 7) ** 2)) + 0.14 * exp(-faint / 26);
    return round(clamp(glow * calm) * (LEVELS - 1));
  }
  const waves = new Uint8Array(count);
  function print(at: number) {
    const [left, top] = [(at % columns) * tw, floor(at / columns) * th];
    const [glyph, colour] = RIPPLES[waves[at]];
    bedPen.fillStyle = colour;
    bedPen.fillText(glyph, left + tw / 2, top + th * 0.52);
  }
  for (let at = 0; at < count; at++) {
    waves[at] = ripple(at, 0);
    print(at);
  }
  /** 這一張有哪些格子的水紋變了 */
  const flowed = new Uint8Array(count);

  // ---- 形狀：先算出每一點上有什麼，再決定每一格的字 ----
  const body = new Float32Array(wide * high * 3);
  const depth = new Float32Array(wide * high).fill(1e9);
  /** 融進水色多少；身影周圍的暗暈；血的濃度和新鮮程度 */
  const sunk = new Float32Array(count);
  const halo = new Float32Array(count);
  const red = new Float32Array(count);
  const fresh = new Float32Array(count);
  const bubbles = new Map<number, Stroke>();
  /** 每一格上次畫的樣子，沒變就不重畫 */
  interface Look { back: string; glyph: string; ink: string }
  const looks: (Look | null)[] = new Array(count).fill(null);
  let touched = new Uint8Array(count);
  let before = new Uint8Array(count).fill(1);
  const colours = water.slice();

  let clock = 0;
  let sink = 0;
  function put(at: number, x: number, y: number, r: number, g: number, b: number) {
    const cell = floor(y / TALL) * columns + floor(x / FINE);
    body[at * 3] = r;
    body[at * 3 + 1] = g;
    body[at * 3 + 2] = b;
    touched[cell] = 1;
    sunk[cell] = sink;
  }
  /** 一側亮、一側暗；背上有陽光穿過水面、慢慢晃動的光紋 */
  const light: Light = (p, n) => {
    const lit = 0.16 + 1.02 * max(0, n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]);
    return lit * (0.88 + 0.42 * smooth(0.6, 0.95, ridged(p[0] * 0.9 + clock * 0.1, p[2] * 0.9, clock * 0.14, 2)));
  };
  const show = (surface: Surface, place: (x: number, y: number, z: number) => Vec) => draw({ view, depth, put }, surface, place, light);

  // ---- 籠子和繩子不會動，直接排好字 ----
  /** front 是蓋在潛水員前面的 */
  const wires = new Map<number, { glyph: string; ink: string; front: boolean }>();
  {
    const spot = (x: number, y: number, z: number) => {
      const [px, py] = view.project([x, y, z]);
      return [floor(px / FINE), floor(py / TALL)];
    };
    const mark = (column: number, row: number, glyph: string, strength: number, front = false) => {
      if (column < 0 || row < 0 || column >= columns || row >= rows) return;
      wires.set(row * columns + column, { glyph, ink: css(mix(paint.sea, [214, 232, 230], strength)), front });
    };
    const frame = (left: number, top: number, right: number, bottom: number, [flat, up, corner]: string, strength: number, front: boolean) => {
      for (let column = left; column <= right; column++) for (const row of [top, bottom]) mark(column, row, flat, strength, front);
      for (let row = top; row <= bottom; row++) for (const column of [left, right]) mark(column, row, up, strength, front);
      for (const column of [left, right]) for (const row of [top, bottom]) mark(column, row, corner, strength, front);
    };
    const a = CAGE.half;
    const [l0, t0] = spot(-a, CAGE.bottom, -a);
    const [r0, b0] = spot(a, CAGE.bottom, a);
    const [l1, t1] = spot(-a, CAGE.top, -a);
    const [r1, b1] = spot(a, CAGE.top, a);
    // 底板的格柵
    for (let row = t0; row <= b0; row++) for (let column = l0; column <= r0; column++) if ((column - l0) % 4 === 0) mark(column, row, '.', 0.26);
    frame(l0, t0, r0, b0, '-|+', 0.34, false);
    // 四面的欄杆從下層往外斜到上層
    const spokes = 6;
    for (let k = 0; k <= spokes; k++) for (let t = 0.2; t < 1; t += 0.2) {
      const mid = (from: number, to: number) => round(from + (to - from) * t);
      const [low, high] = [l0 + ((r0 - l0) * k) / spokes, l1 + ((r1 - l1) * k) / spokes];
      const lean = k < spokes / 2 ? ['\\', '/'] : k > spokes / 2 ? ['/', '\\'] : ['|', '|'];
      mark(mid(low, high), mid(t0, t1), lean[0], 0.36);
      mark(mid(low, high), mid(b0, b1), lean[1], 0.36);
      const [up, down] = [t0 + ((b0 - t0) * k) / spokes, t1 + ((b1 - t1) * k) / spokes];
      for (const [x0, x1] of [[l0, l1], [r0, r1]]) mark(mid(x0, x1), mid(up, down), k && k < spokes ? '-' : (k === 0) === (x0 === l0) ? '\\' : '/', 0.36);
    }
    frame(l1, t1, r1, b1, '=#@', 0.95, true);
    // 繩子從一角浮上去，彎出畫面
    let last = [r1, t1];
    for (let k = 1; k <= 260; k++) {
      const t = k / 260;
      const [column, row] = spot(a + 7.5 * t, CAGE.top + 2.6 * t, -a - 5.2 * t + 1.5 * sin(t * PI * 1.25));
      if (column === last[0] && row === last[1]) continue;
      if (column > r1) mark(column, row, row < last[1] ? '/' : row > last[1] ? '\\' : '-', 0.7, true);
      last = [column, row];
    }
  }

  const hunt = startHunt(small ? [2.5, 3.55] : [clamp(width / metre / 2 - 1.15, 2.8, 5.1), 3.2]);
  const sharks = hunt.pack.map((_, i) => shark(BACKS[i], BELLY, 20 + i * 13));
  const person = diver(SUIT);
  const [minnow, ...tail] = bait();
  /** 撕開的一塊：身體的一段，斷面是紅的 */
  const chunk = (from: number, to: number): Surface => {
    const [a, b] = [floor(from ** 0.8 * (minnow.along - 1)), ceil(to ** 0.8 * (minnow.along - 1))];
    const along = max(2, b - a + 1);
    return {
      along, across: minnow.across, points: minnow.points.slice(a * minnow.across * 3, (a + along) * minnow.across * 3), closed: true,
      skin: (u, v) => ((from > 0 && u < 0.3) || (to < 1 && u > 0.7) ? [150, 38, 38] : minnow.skin((a + u * (along - 1)) / (minnow.along - 1), v)),
    };
  };
  const chunks = new Map<number, Surface>();

  let facing = 0.4;
  let breath = 0;
  let pass = 0;
  function people(dt: number) {
    const { at } = hunt.nearest();
    let turn = atan2(at[0], at[2]) - facing;
    turn -= 2 * PI * round(turn / (2 * PI));
    facing += clamp(turn, -1, 1) * min(1, dt * 0.8);
    const [c, s] = [cos(facing), sin(facing)];
    const [bob, roll] = [0.05 * sin(clock * 0.8), 0.04 * sin(clock * 0.6)];
    const place = (x: number, y: number, z: number): Vec => {
      // 腿慢慢踢水
      const kick = y < -0.1 ? (y + 0.1) * 0.16 * sin(clock * 1.7 + (x > 0 ? PI : 0)) : 0;
      [x, y, z] = [x + y * roll, y + bob - 0.05, z + kick + 0.1];
      // 字比較粗，人放大一點才認得出來
      return [(x * c + z * s) * 1.16, y, (-x * s + z * c) * 1.16];
    };
    for (const part of person) show(part, place);
    // 三秒多吐一口氣
    const last = breath;
    breath = (breath + dt) % 3.4;
    if (breath < 0.9 && floor(breath * 7) !== floor(last * 7)) hunt.bubble(place(0, 0.85, 0.32));
  }

  /** 血像墨水滴進水裡，慢慢拉成絲再淡掉 */
  function ink() {
    for (const { at: where, age, wait, grow, seed, thick } of hunt.puffs()) {
      if (wait > 0) continue;
      const strength = thick * (0.13 + 0.36 * exp(-age * 1.2)) * min(1, age * 3) * (1 - age / CLEAR) ** 1.1;
      const [px, py, away] = view.project(where);
      const [x, y] = [px / FINE - 0.5, py / TALL - 0.5];
      const reach = grow * (0.16 + 1.05 * (1 - exp(-age * 0.55)));
      const [a, b] = [(reach * view.scale[0]) / away / FINE, (reach * view.scale[1]) / away / TALL];
      for (let row = max(0, ceil(y - b)); row <= min(rows - 1, y + b); row++) for (let column = max(0, ceil(x - a)); column <= min(columns - 1, x + a); column++) {
        const d = ((column - x) / a) ** 2 + ((row - y) / b) ** 2;
        if (d > 1) continue;
        // 絲狀的紋理，不是一整團
        const wisp = noise(column / 8 + seed, row / 5.4 - age * 0.18, seed + age * 0.22) * 0.55 + ridged(column / 13 + seed, row / 9, age * 0.12 + seed, 2) * 0.45;
        const alpha = strength * smooth(0.18, 1.05, (1 - d) * 0.9 + (wisp - 0.52) * 1.9);
        if (alpha < 0.006) continue;
        const at = row * columns + column;
        red[at] += alpha;
        fresh[at] = max(fresh[at], 1 - age / CLEAR);
        touched[at] = 1;
      }
    }
  }

  /** 由暗到亮的字色有幾階 */
  const TONES = 16;
  const near = (from: number[], to: number[], t: number): Rgb => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
  /** 邊緣的字順著輪廓走：mx、my 是實心的那些點偏向哪邊 */
  function edge(mx: number, my: number) {
    if (abs(mx) > abs(my) * 2.2) return mx > 0 ? '(' : ')';
    if (abs(my) > abs(mx) * 2.2) return my > 0 ? '_' : "'";
    return mx * my > 0 ? '/' : '\\';
  }
  /** 決定一格的底色和字；null 就是只有水 */
  function look(at: number): Look | null {
    const [column, row] = [at % columns, floor(at / columns)];
    const sea = [water[at * 3], water[at * 3 + 1], water[at * 3 + 2]];
    let [solid, r, g, b, mx, my] = [0, 0, 0, 0, 0, 0];
    for (let j = 0; j < TALL; j++) for (let i = 0; i < FINE; i++) {
      const from = (row * TALL + j) * wide + column * FINE + i;
      if (depth[from] > 1e8) continue;
      solid++;
      r += body[from * 3];
      g += body[from * 3 + 1];
      b += body[from * 3 + 2];
      mx += i - (FINE - 1) / 2;
      my += (j - (TALL - 1) / 2) * 0.6;
    }
    const wire = wires.get(at);
    const bubble = bubbles.get(at);
    const blooded = 1 - exp(-red[at] * 1.9);
    const dim = min(0.72, halo[at] * 0.8);
    if (!solid && !wire && !bubble && blooded < 0.03 && dim < 0.03) return null;

    let back = near(sea, paint.gloom, round(dim * 12) / 12);
    let glyph = '';
    let ink = '';
    if (solid > DOTS * 0.16) {
      const sinking = sunk[at];
      const most = max(r, g, b) || 1;
      const bright = clamp(((0.3 * r + 0.59 * g + 0.11 * b) / solid / 255) * 2.05 - 0.1);
      const cover = solid / DOTS;
      if (cover > 0.34) back = near(paint.black, sea, sinking * 0.62);
      const grain = (speckle(column, row) - 0.5) * 2.4;
      glyph = cover < 0.62 ? edge(mx, my) : INK[clamp(round(bright * (INK.length - 1) + grain), 0, INK.length - 1)];
      // 字的顏色：東西本身的色調，亮度分階，越深越融進水裡
      const tone = round((cover < 0.62 ? max(0.3, bright) : bright) * (TONES - 1)) / (TONES - 1);
      const own: Rgb = [(r / most) * 236 * 0.94, (g / most) * 236, (b / most) * 236];
      ink = css(near(near(paint.black, sea, 0.45), near(own, sea, sinking * 0.8), 0.18 + 0.82 * tone ** 0.8));
    }
    if (wire && (wire.front || !glyph)) {
      [glyph, ink] = [wire.glyph, wire.ink];
      if (!solid) back = near(back, paint.gloom, wire.front ? 0.5 : 0.22);
    }
    if (blooded >= 0.03) {
      const step = round(blooded * 10) / 10;
      const dye = blood((1 - fresh[at]) * CLEAR, day);
      back = near(back, near(dye, paint.black, 0.35), step * (solid ? 0.4 : 0.62));
      if (!solid && !wire?.front) [glyph, ink] = ['.:;+*x%#&@@'[round(blooded * 10)], css(near(dye, [255, 120, 110], 0.3), 0.35 + 0.65 * step)];
    }
    if (bubble) [glyph, ink] = bubble;
    colours[at * 3] = back[0];
    colours[at * 3 + 1] = back[1];
    colours[at * 3 + 2] = back[2];
    return { back: css(back), glyph, ink };
  }

  function strip(pen: Pen, at: number, length: number, { width: w, height: h }: Tile) {
    const top = floor(at / columns) * h;
    const left = (at % columns) * w;
    pen.drawImage(bed, left, top, w * length, h, left, top, w * length, h);
    for (let k = 0; k < length; k++) {
      const now = looks[at + k];
      if (!now) continue;
      const x = left + k * w;
      pen.fillStyle = now.back;
      pen.fillRect(x, top, w, h);
      // 暗暈裡的水紋還在，只是變暗
      const [glyph, ink] = now.glyph || now.ink ? [now.glyph, now.ink] : RIPPLES[waves[at + k] >> 1];
      if (!glyph || glyph === ' ') continue;
      pen.fillStyle = ink;
      pen.fillText(glyph, x + w / 2, top + h * 0.52);
    }
  }

  return {
    width: columns, height: rows, cell: [1, 1], tile, columns, rows, colours,
    style: { dark: false, lift: 0, paper: () => 1, ink: [1, 0] },
    look: () => null,
    paint: strip,
    tap(x, y) { hunt.drop(view.pick((x / tile[0]) * FINE, (y / tile[1]) * TALL, 0.6)); },
    step(seconds) {
      const dirty = before;
      for (let at = 0; at < count; at++) if (dirty[at]) {
        red[at] = fresh[at] = halo[at] = 0;
        const from = floor(at / columns) * TALL * wide + (at % columns) * FINE;
        for (let j = 0; j < TALL; j++) depth.fill(1e9, from + j * wide, from + j * wide + FINE);
      }
      bubbles.clear();
      clock += seconds;
      hunt.step(seconds);
      // 水流一次只更新一小部分
      if (seconds) {
        flowed.fill(0);
        pass = (pass + 1) % PASSES;
        for (let at = pass; at < count; at += PASSES) {
          const next = ripple(at, clock);
          if (next === waves[at]) continue;
          waves[at] = next;
          const [left, top] = [(at % columns) * tw, floor(at / columns) * th];
          bedPen.drawImage(plain, left, top, tw, th, left, top, tw, th);
          print(at);
          flowed[at] = 1;
        }
      }

      sink = 0.06;
      people(seconds);
      hunt.pack.forEach((one, i) => {
        sink = clamp(0.1 - one.at[1] * 0.12, 0, 0.5);
        const place = poseShark(one);
        for (const part of sharks[i]) show(part, place);
      });
      sink = 0;
      for (const one of hunt.fish()) {
        const place = poseFish(one, 0.55);
        if (one.whole) for (const part of [minnow, ...tail]) show(part, place);
        else {
          if (!chunks.has(one.from)) chunks.set(one.from, chunk(one.from, one.to));
          show(chunks.get(one.from)!, place);
        }
      }
      // 身影周圍暗一圈
      for (let at = 0; at < count; at++) {
        if (touched[at] !== 1) continue;
        const [column, row] = [at % columns, floor(at / columns)];
        for (let j = max(-2, -row); j <= min(2, rows - 1 - row); j++) for (let i = max(-3, -column); i <= min(3, columns - 1 - column); i++) {
          const to = at + j * columns + i;
          halo[to] += ((4 - abs(i)) * (3 - abs(j))) / 144;
          if (!touched[to]) touched[to] = 2;
        }
      }
      ink();
      for (const { at: where, age, life, kind } of hunt.specks()) {
        const [x, y] = view.project(where);
        if (x < 0 || y < 0 || x >= wide || y >= high) continue;
        const at = floor(y / TALL) * columns + floor(x / FINE);
        if (kind === 'flesh') red[at] += (1 - age / life) * 0.5, fresh[at] = 1;
        else bubbles.set(at, [age < life * 0.4 ? '.' : 'o', css(paint.line, 0.9 - (age / life) * 0.6)]);
        touched[at] = 1;
      }

      for (let at = 0; at < count; at++) if (dirty[at] || touched[at]) {
        const [old, now] = [looks[at], look(at)];
        dirty[at] = old?.back === now?.back && old?.glyph === now?.glyph && old?.ink === now?.ink ? 0 : 1;
        looks[at] = now;
        if (!now) for (let i = at * 3; i < at * 3 + 3; i++) colours[i] = water[i];
      }
      for (let at = 0; at < count; at++) dirty[at] |= flowed[at];
      before = touched;
      touched = new Uint8Array(count);
      return dirty;
    },
  };
});
