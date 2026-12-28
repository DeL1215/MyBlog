/**
 * 朱紅：小魚死掉後，字馬上從死掉的地方往外寫開，不到一秒就完整；剛滲出來是墨色，很快轉紅。
 * 停一下，再一個字元一個字元鬆開、飄走；鬆開的那一處把紅交給會流動的霧，所以只會越來越散，不會忽明忽暗。
 * 血霧是一格一格會流動的濃度。鯊魚游過會把它拖走、推開。
 */
import { clamp, noise, smooth, type Rgb } from '../ascii/noise';
import { engrave, wear } from './engrave';
import { STROKES } from './strokes';

const { ceil, exp, floor, hypot, max, min, random, round, sin } = Math;

/** 帶著水走的東西：位置、速度（每秒像素）和影響多遠 */
export interface Pull { x: number; y: number; vx: number; vy: number; reach: number }
/** 貼在畫面上的一張小圖 */
export interface Sticker { sheet: OffscreenCanvas; left: number; top: number }
interface Word {
  x: number; y: number; age: number;
  /** 整個字都浮出來以後過了幾秒 */
  ripe: number;
  /** 已經開始散了 */
  loose: boolean;
  /** 寫好的字：印泥、字元，和這一刻看起來的樣子 */
  paste: OffscreenCanvas; letters: OffscreenCanvas; whole: OffscreenCanvas; view: OffscreenCanvas;
  /** 每個小字元：多久開始浮、多久開始散、往哪裡飄 */
  delay: Float32Array; melt: Float32Array; driftX: Float32Array; driftY: Float32Array;
  /** 有筆畫的是哪些小字元 */
  cells: number[];
  /** 字和它周圍一圈：底下的墨要退多少 */
  under: [at: number, much: number][];
  /** 散開時要交給霧的紅：哪一格、多少、什麼時候 */
  spill: { at: number; amount: number; when: number }[];
}

/** 小魚死掉時隨機浮出的字；用小字元寫，筆畫多一點也看得懂 */
const WORDS = ['死', '亡', '歿', '滅', '吞'] as const;
/** 字完整浮出來後停幾秒，散開的水流持續多久 */
const [HOLD, BLOOM] = [1.2, 7];
const SOAK = 0.32;
/** 一個字元從鬆開到看不見要幾秒 */
const MELT = 1.1;
/** 字的四周多留一點，飄開才不會被切掉 */
const PAD = 0.2;
/** 霧的濃度換成畫面上的濃淡 */
const THICK = 1.15;

/** 字怎麼寫：深淺色、一個小字元多大、怎麼挑字 */
export interface Script { red: Rgb; ink: Rgb; day: boolean; ratio: number; grain: [number, number]; pick: (parts: number[]) => string }

/** wide、high 是霧的格數，stepX、stepY 是一格的 CSS 像素 */
export function makeMist(wide: number, high: number, stepX: number, stepY: number, size: number, script: Script) {
  let mist = new Float32Array(wide * high);
  let next = new Float32Array(wide * high);
  /** 水流每 4×4 格記一次 */
  const [cw, ch] = [ceil(wide / 4) + 1, ceil(high / 4) + 1];
  const [driftX, driftY, flowX, flowY, thin] = Array.from({ length: 5 }, () => new Float32Array(cw * ch));
  const eddy = (x: number, y: number) => noise(x / (120 * size), y / (120 * size), 2.2) * 120 + noise(x / (48 * size), y / (48 * size), 6.1) * 40;
  for (let j = 0, at = 0; j < ch; j++) for (let i = 0; i < cw; i++, at++) {
    const [x, y] = [i * 4 * stepX, j * 4 * stepY];
    driftX[at] = ((eddy(x, y + 4) - eddy(x, y - 4)) / 8) * 11 * size;
    driftY[at] = (-(eddy(x + 4, y) - eddy(x - 4, y)) / 8) * 11 * size;
  }
  /** 一個字多大 */
  const edge = max(42, 112 * size);
  const words: Word[] = [];
  let bag: (typeof WORDS)[number][] = [];
  let box: [number, number, number, number] | undefined;

  const [gx, gy] = script.grain;
  /** 一張字的邊長，實際像素，剛好放得下整數個字元 */
  const side = [gx, gy].map((step) => ceil((edge * (1 + 2 * PAD) * script.ratio) / step) * step);
  const [across, down] = [side[0] / gx, side[1] / gy];

  /** 寫一個字：起筆重、收筆乾，撇捺帶一點飛白 */
  function write(x: number, y: number, fromX: number, fromY: number) {
    if (!bag.length) bag = WORDS.map((word) => ({ word, key: random() })).sort((a, b) => a.key - b.key).map(({ word }) => word);
    const { ratio, red, day, pick } = script;
    const [w, h] = side;
    const shape = new OffscreenCanvas(w, h);
    const pen = shape.getContext('2d', { willReadFrequently: true })!;
    pen.translate(w / 2, h / 2);
    // 往右上斜一點，像行書的筆勢
    pen.transform(1, -0.07, -0.1, 1.04, 0, 0);
    pen.rotate((random() - 0.5) * 0.14);
    pen.scale((edge * ratio) / 1000, (edge * ratio) / 1000);
    const word = new Path2D(STROKES[bag.pop()!]);
    pen.fill(word);
    pen.lineWidth = 12;
    pen.lineJoin = 'round';
    pen.stroke(word);
    const seed = random() * 50;
    wear(shape, ratio, seed, (px, py) => {
      const hair = noise((px + py) / 34 + seed, (px - py) / 2.6, seed);
      return 1 - 0.7 * smooth(0.62, 0.8, hair) * smooth(0.46, 0.66, noise(px / 26, py / 26, seed + 4));
    });
    const { paste, letters } = engrave({ shape, grain: script.grain, red, day, pick, bleed: 0.2, weight: (u, v) => 0.95 - 0.35 * (u + v) / 2 + 0.7 * (noise(u * 5, v * 5, seed + 8) - 0.5) });
    const [cx, cy] = [clamp(x, edge * 0.5, wide * stepX - edge * 0.5), clamp(y, edge * 0.5, high * stepY - edge * 0.62)];
    const [left, top] = [cx - w / ratio / 2, cy - h / ratio / 2];

    const field = () => new Float32Array(across * down);
    const [delay, melt, driftX, driftY] = [field(), field(), field(), field()];
    // 散開從右下的收筆開始，往起筆的地方退
    const when = (u: number, v: number) => (1 - (u + v) / 2) * 1.1 + noise(u * 6, v * 6, seed + 2) * 1.2;
    for (let j = 0, at = 0; j < down; j++) for (let i = 0; i < across; i++, at++) {
      const [u, v] = [(i + 0.5) / across, (j + 0.5) / down];
      const far = hypot(left + (u * w) / ratio - fromX, top + (v * h) / ratio - fromY) - hypot(cx - fromX, cy - fromY);
      delay[at] = clamp(0.45 + far / edge) * 0.32 + noise(i / 3, j / 3, seed) * 0.1;
      melt[at] = when(u, v);
      driftX[at] = ((u - 0.5) * 26 + (noise(u * 4, v * 4, seed + 11) - 0.5) * 44) * ratio;
      driftY[at] = ((v - 0.5) * 20 + (noise(u * 4, v * 4, seed + 17) - 0.5) * 44) * ratio;
    }
    const { data } = pen.getImageData(0, 0, w, h);
    const spill: Word['spill'] = [];
    for (let j = floor(top / stepY); j <= (top + h / ratio) / stepY; j++) for (let i = floor(left / stepX); i <= (left + w / ratio) / stepX; i++) {
      if (i < 1 || j < 1 || i > wide - 2 || j > high - 2) continue;
      let sum = 0;
      for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const [px, py] = [floor(((i + a) * stepX - left) * ratio), floor(((j + b) * stepY - top) * ratio)];
        if (px >= 0 && py >= 0 && px < w && py < h) sum += data[(py * w + px) * 4 + 3] / 1020;
      }
      if (sum > 0.05) spill.push({ at: j * wide + i, amount: (1.5 * sum) / THICK, when: when((((i + 0.5) * stepX - left) * ratio) / w, (((j + 0.5) * stepY - top) * ratio) / h) });
    }
    const under = new Map<number, number>();
    for (const { at, amount } of spill) for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) {
      const near = at + q * wide + p;
      const much = min(1, amount) * (1 - 0.3 * hypot(p, q));
      if (near >= 0 && near < wide * high && much > (under.get(near) ?? 0)) under.set(near, much);
    }
    // 空白的地方不用畫，省掉大半
    const inked = (i: number, j: number) => {
      for (let y = max(0, j * gy); y < min(h, (j + 1) * gy); y += 2) for (let x = max(0, i * gx); x < min(w, (i + 1) * gx); x += 2) if (data[(y * w + x) * 4 + 3] > 12) return true;
      return false;
    };
    const solid = delay.map((_, at) => +inked(at % across, floor(at / across)));
    const cells = [...delay.keys()].filter((at) => [-across, -1, 0, 1, across].some((step) => solid[at + step]));
    const whole = new OffscreenCanvas(w, h);
    const both = whole.getContext('2d', { willReadFrequently: true })!;
    both.drawImage(paste, 0, 0);
    both.drawImage(letters, 0, 0);
    words.push({ whole, cells, under: [...under], x: cx, y: cy, age: 0, ripe: 0, loose: false, paste, letters, view: new OffscreenCanvas(w, h), delay, melt, driftX, driftY, spill });
  }

  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    const now = box ?? [wide, high, 0, 0];
    box = [max(0, min(now[0], floor(x0))), max(0, min(now[1], floor(y0))), min(wide - 1, max(now[2], ceil(x1))), min(high - 1, max(now[3], ceil(y1)))];
  };

  /** 哪些 4×4 的地方附近有血，沒有的整塊跳過 */
  const busy = new Uint8Array(cw * ch);
  function flow(seconds: number, pulls: Pull[]) {
    if (!box) return;
    const [x0, y0, x1, y1] = [max(1, box[0] - 5), max(1, box[1] - 5), min(wide - 2, box[2] + 5), min(high - 2, box[3] + 5)];
    const [c0, r0, c1, r1] = [x0 >> 2, y0 >> 2, min(cw - 1, (x1 >> 2) + 1), min(ch - 1, (y1 >> 2) + 1)];
    busy.fill(0);
    for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) if (mist[j * wide + i]) busy[(j >> 2) * cw + (i >> 2)] = 2;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (busy[r * cw + c] === 2) {
      for (let q = max(0, r - 2); q <= min(ch - 1, r + 3); q++) for (let p = max(0, c - 2); p <= min(cw - 1, c + 3); p++) busy[q * cw + p] ||= 1;
    }
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const at = r * cw + c;
      if (!busy[at]) continue;
      const [x, y] = [c * 4 * stepX, r * 4 * stepY];
      let [vx, vy, weight] = [0, 0, 0];
      for (const pull of pulls) {
        const [dx, dy] = [x - pull.x, y - pull.y];
        const far = (dx * dx + dy * dy) / (pull.reach * pull.reach);
        if (far > 3) continue;
        const w = exp(-far * 1.6);
        // 往前帶，也往兩旁擠開
        const push = (0.22 * hypot(pull.vx, pull.vy) * w) / (hypot(dx, dy) + 12 * size);
        vx += w * (pull.vx * 0.3 + dx * push);
        vy += w * (pull.vy * 0.3 + dy * push);
        weight += w;
      }
      const share = weight > 1 ? 1 / weight : 1;
      flowX[at] = driftX[at] + vx * share;
      flowY[at] = driftY[at] + vy * share;
      thin[at] = 0;
      for (const { x: wx, y: wy, ripe } of words) {
        const t = ripe - HOLD;
        if (t <= 0) continue;
        const [dx, dy] = [x - wx, y - wy];
        // 慢慢開始散，再慢慢停；散開多少就變薄多少
        const burst = 0.5 * smooth(0, 1.6, t) * exp(-max(0, t - 1.2) * 0.55) * exp(-(dx * dx + dy * dy) / (150 * size) ** 2);
        flowX[at] += dx * burst;
        flowY[at] += dy * burst;
        thin[at] += burst;
      }
    }
    const keep = exp(-seconds / 12);
    const spread = min(0.2, seconds * 1.3);
    box = undefined;
    let [a0, b0, a1, b1] = [wide, high, 0, 0];
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const [c, r] = [i >> 2, j >> 2];
      if (!busy[r * cw + c]) {
        i |= 3;
        continue;
      }
      const [fc, fr] = [(i & 3) / 4, (j & 3) / 4];
      const from = r * cw + c;
      const vx = (flowX[from] * (1 - fc) + flowX[min(from + 1, r * cw + cw - 1)] * fc) * (1 - fr) + (flowX[from + cw] * (1 - fc) + flowX[from + cw + 1] * fc) * fr;
      const vy = (flowY[from] * (1 - fc) + flowY[min(from + 1, r * cw + cw - 1)] * fc) * (1 - fr) + (flowY[from + cw] * (1 - fc) + flowY[from + cw + 1] * fc) * fr;
      const u = clamp(i - (vx * seconds) / stepX, 0, wide - 1.001);
      const v = clamp(j - (vy * seconds) / stepY, 0, high - 1.001);
      const [p, q] = [floor(u), floor(v)];
      const [s, t] = [u - p, v - q];
      const k = q * wide + p;
      const here = (mist[k] * (1 - s) + mist[k + 1] * s) * (1 - t) + (mist[k + wide] * (1 - s) + mist[k + wide + 1] * s) * t;
      const at = j * wide + i;
      const around = (mist[at - 1] + mist[at + 1] + mist[at - wide] + mist[at + wide]) / 4;
      const value = (here + (around - mist[at]) * spread) * keep * (1 - min(0.5, thin[from] * 1.1 * seconds));
      next[at] = value > 0.012 ? value : 0;
      if (next[at]) {
        if (i < a0) a0 = i;
        if (i > a1) a1 = i;
        if (j < b0) b0 = j;
        if (j > b1) b1 = j;
      }
    }
    // 舊的那張清乾淨再交換
    for (let j = max(0, y0 - 1); j <= min(high - 1, y1 + 1); j++) mist.fill(0, j * wide + max(0, x0 - 1), j * wide + min(wide, x1 + 2));
    [mist, next] = [next, mist];
    if (a1 >= a0) box = [a0, b0, a1, b1];
  }

  /** 照時間把每個小字元擺上去：浮出來、停著、再飄走 */
  function show({ whole, cells, paste, letters, view, delay, melt, driftX, driftY, age, ripe }: Word, time: number) {
    // 每格都要送進顯示卡，放在記憶體裡畫比較省
    const pen = view.getContext('2d', { willReadFrequently: true })!;
    pen.globalCompositeOperation = 'source-over';
    pen.clearRect(0, 0, view.width, view.height);
    const loose = ripe - HOLD;
    // 剛浮出來時一排一排跟著水晃，很快停住
    const sway = (1 - smooth(0.3, 1.5, age)) * 2.2 * script.ratio;
    for (const at of cells) {
      const gone = loose > 0 ? clamp((loose - melt[at]) / MELT) : 0;
      const level = age > 1 ? 1 : smooth(delay[at], delay[at] + SOAK, age);
      if (level < 0.02 || gone === 1) continue;
      const [i, j] = [at % across, floor(at / across)];
      const [x, y, away] = [i * gx, j * gy, gone * gone];
      const shift = sway && sway * sin(j * 0.7 + time * 4);
      if (!gone) {
        pen.globalAlpha = level;
        pen.drawImage(whole, x, y, gx, gy, x + shift, y, gx, gy);
        continue;
      }
      // 印泥先在原地化掉，剩下的字元才飄走
      if (gone < 0.55) {
        pen.globalAlpha = level * (1 - smooth(0, 0.55, gone));
        pen.drawImage(paste, x, y, gx, gy, x, y, gx, gy);
      }
      pen.globalAlpha = level * (1 - smooth(0.35, 1, gone));
      pen.drawImage(letters, x, y, gx, gy, x + driftX[at] * away, y + driftY[at] * away, gx, gy);
    }
    const dark = 0.8 * (1 - smooth(0.15, 0.75, age));
    if (dark < 0.02) return;
    pen.globalCompositeOperation = 'source-atop';
    pen.globalAlpha = dark;
    pen.fillStyle = `rgb(${script.ink.join(' ')})`;
    pen.fillRect(0, 0, view.width, view.height);
  }

  return {
    die: write,
    edge,
    side,
    words,
    /** 換深淺色；已經浮在水上的字維持原本的顏色，散掉就沒了 */
    recolour(red: Rgb, ink: Rgb, day: boolean) { Object.assign(script, { red, ink, day }); },
    /** 字還佔著多少地方，1 是整個，0 是已經散掉；水紋照這個讓開 */
    room: ({ age, ripe }: Word) => smooth(0, 0.5, age) * (1 - smooth(HOLD + 1, HOLD + BLOOM, ripe)),
    step(seconds: number, pulls: Pull[], time: number) {
      if (!seconds) return;
      flow(seconds, pulls);
      for (let n = words.length; n--;) {
        const word = words[n];
        word.age += seconds;
        if (word.age > 0.75) word.ripe += seconds;
        const loose = word.ripe - HOLD;
        if (loose > 0) {
          if (loose <= seconds) word.loose = true;
          // 字元鬆開多少，就交多少紅給霧
          for (const { at, amount, when } of word.spill) {
            const [was, now] = [clamp((loose - seconds - when) / MELT), clamp((loose - when) / MELT)];
            if (now > was) mist[at] += amount * (now - was);
          }
          grow(max(1, (word.x - edge * 0.75) / stepX), max(1, (word.y - edge * 0.75) / stepY), min(wide - 2, (word.x + edge * 0.75) / stepX), min(high - 2, (word.y + edge * 0.75) / stepY));
        }
        // 停著不動的時候不用重畫
        if (word.ripe < HOLD + 3.5 && (word.age < 1.7 || loose > 0)) show(word, time);
        if (word.ripe > HOLD + BLOOM) words.splice(n, 1);
      }
    },
    /** 某一點有多少血 */
    at: (x: number, y: number) => {
      const [i, j] = [floor(x / stepX), floor(y / stepY)];
      return i < 0 || j < 0 || i >= wide || j >= high ? 0 : 1 - exp(-mist[j * wide + i]);
    },
    /** 現在還看得到的字，和要擺在畫面的哪裡（實際像素） */
    sheets: () => words.filter(({ ripe }) => ripe < HOLD + 3.5).map(({ view, x, y }): Sticker => ({ sheet: view, left: round(x * script.ratio - side[0] / 2), top: round(y * script.ratio - side[1] / 2) })),
    /** 字底下的墨退淡；字散了墨再慢慢回來。墨的格子比霧細一倍 */
    clear(ink: Float32Array) {
      for (const { age, ripe, under } of words) {
        const much = 0.72 * smooth(0, 0.35, age) * (1 - smooth(HOLD + 0.4, HOLD + 2.6, ripe));
        if (much > 0.02) for (const [at, near] of under) {
          const from = floor(at / wide) * wide * 4 + (at % wide) * 2;
          for (const k of [0, 1, wide * 2, wide * 2 + 1]) ink[from + k] *= 1 - much * near;
        }
      }
    },
    /** 把霧畫進 red */
    draw(red: Float32Array) {
      if (box) for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) {
        const m = mist[j * wide + i];
        if (m) red[j * wide + i] = 1 - exp(-m * THICK);
      }
    },
  };
}
