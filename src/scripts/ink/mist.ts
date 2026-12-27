/**
 * 朱紅：小魚死掉後，字馬上從死掉的地方往外暈開，不到一秒就完整；剛滲出來是墨色，很快轉紅，
 * 跟著水輕輕晃。停一下，再由筆畫自己暈開、變薄、散成霧。
 * 字和霧是同一灘墨：停完的那一刻，字原封不動交給會流動的霧，所以只會越來越淡，不會忽明忽暗。
 * 血霧是一格一格會流動的濃度。鯊魚游過會把它拖走、推開。
 */
import { clamp, noise, smooth } from '../ascii/noise';

const { ceil, exp, floor, hypot, max, min, random, sin } = Math;

/** 帶著水走的東西：位置、速度（每秒像素）和影響多遠 */
export interface Pull { x: number; y: number; vx: number; vy: number; reach: number }
interface Word {
  mask: Float32Array; left: number; top: number; wide: number; high: number; x: number; y: number;
  age: number;
  /** 每一處要多久才開始滲 */
  delay: Float32Array;
  /** 現在看起來的樣子，已經跟著水晃過 */
  shown: Float32Array;
  /** 整個字都浮出來以後過了幾秒 */
  ripe: number;
  /** 已經開始散了 */
  loose: boolean;
}

/** 小魚死掉時隨機浮出的字；筆畫太多的用字元拼不清楚 */
const WORDS = [...'死亡空血'];
const BRUSH = "DFKai-SB, BiauKai, 'Kaiti TC', STKaiti, KaiTi, 'Noto Serif TC', 'Noto Serif CJK TC', serif";
/** 字完整浮出來後停幾秒，散開的水流持續多久 */
const [HOLD, BLOOM] = [2.8, 7];
const SOAK = 0.45;
/** 霧的濃度換成畫面上的濃淡 */
const THICK = 1.15;

/** wide、high 是霧的格數，stepX、stepY 是一格的 CSS 像素 */
export function makeMist(wide: number, high: number, stepX: number, stepY: number, size: number) {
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
  const edge = max(92, 112 * size);
  const words: Word[] = [];
  let bag: string[] = [];
  let box: [number, number, number, number] | undefined;

  /** 用毛筆字的字型畫一個字，邊緣和筆畫裡留一點飛白 */
  function brush(x: number, y: number, fromX: number, fromY: number) {
    if (!bag.length) bag = WORDS.map((word) => ({ word, key: random() })).sort((a, b) => a.key - b.key).map(({ word }) => word);
    const [w, h] = [ceil(edge / stepX), ceil(edge / stepY)];
    const sheet = new OffscreenCanvas(w * 2, h * 2);
    const pen = sheet.getContext('2d', { willReadFrequently: true })!;
    pen.scale((w * 2) / edge, (h * 2) / edge);
    pen.translate(edge / 2, edge / 2);
    pen.rotate((random() - 0.5) * 0.26);
    pen.font = `bold ${edge * 0.98}px ${BRUSH}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(bag.pop()!, 0, edge * 0.03);
    const { data } = pen.getImageData(0, 0, w * 2, h * 2);
    const mask = new Float32Array(w * h);
    const seed = random() * 50;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const from = (j * 2 * w * 2 + i * 2) * 4 + 3;
      const solid = (data[from] + data[from + 4] + data[from + w * 8] + data[from + w * 8 + 4]) / 1020;
      // 毛絲順著右下的筆勢
      const hair = noise((i * stepX + j * stepY) / (60 * size) + seed, (i * stepX - j * stepY) / (6 * size), seed);
      mask[j * w + i] = 0.95 * min(1, solid * 1.35) * (0.9 + 0.1 * smooth(0.2, 0.45, hair));
    }
    const px = clamp(x, edge * 0.5, wide * stepX - edge * 0.5);
    const py = clamp(y, edge * 0.5, high * stepY - edge * 0.62);
    const [left, top] = [floor(px / stepX - w / 2), floor(py / stepY - h / 2)];
    // 從咬下去的地方往外滲，再加一點不規則，邊緣像紙在吃墨
    const delay = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const far = hypot((left + i) * stepX - fromX, (top + j) * stepY - fromY) - hypot(px - fromX, py - fromY);
      delay[j * w + i] = clamp(0.4 + far / edge, 0, 1) * 0.22 + noise(i / 4, j / 4, seed) * 0.2;
    }
    words.push({ delay, shown: new Float32Array(w * h), ripe: 0, loose: false, mask, wide: w, high: h, left, top, x: px, y: py, age: 0 });
  }

  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    const now = box ?? [wide, high, 0, 0];
    box = [max(0, min(now[0], floor(x0))), max(0, min(now[1], floor(y0))), min(wide - 1, max(now[2], ceil(x1))), min(high - 1, max(now[3], ceil(y1)))];
  };

  function flow(seconds: number, pulls: Pull[]) {
    if (!box) return;
    const [x0, y0, x1, y1] = [max(1, box[0] - 5), max(1, box[1] - 5), min(wide - 2, box[2] + 5), min(high - 2, box[3] + 5)];
    const [c0, r0, c1, r1] = [x0 >> 2, y0 >> 2, min(cw - 1, (x1 >> 2) + 1), min(ch - 1, (y1 >> 2) + 1)];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const at = r * cw + c;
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

  /** 照時間往外滲，再照水的晃動擺一擺 */
  function soak(word: Word, seconds: number, time: number) {
    const { mask, delay, shown, age, wide: w, high: h } = word;
    if (age > 0.75) word.ripe += seconds;
    // 剛浮出來晃得多，快停時幾乎不動
    const sway = 1.1 - 0.9 * smooth(0, 1.6, word.ripe);
    const wet = (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= w || j >= h) return 0;
      const at = j * w + i;
      return mask[at] && mask[at] * smooth(delay[at], delay[at] + SOAK, age);
    };
    for (let j = 0, at = 0; j < h; j++) {
      const u0 = sway * (sin(j * 0.32 + time * 1.5) + 0.5 * sin(j * 0.13 - time * 0.9));
      for (let i = 0; i < w; i++, at++) {
        const u = i + u0;
        const v = j + sway * 0.6 * sin(i * 0.27 + time * 1.2);
        const [a, b] = [floor(u), floor(v)];
        const [s, t] = [u - a, v - b];
        shown[at] = (wet(a, b) * (1 - s) + wet(a + 1, b) * s) * (1 - t) + (wet(a, b + 1) * (1 - s) + wet(a + 1, b + 1) * s) * t;
      }
    }
  }

  return {
    die: brush,
    edge,
    words,
    /** 字還佔著多少地方，1 是整個，0 是已經散掉；水紋照這個讓開 */
    room: ({ age, ripe }: Word) => smooth(0, 0.8, age) * (1 - smooth(HOLD + 1, HOLD + BLOOM, ripe)),
    step(seconds: number, pulls: Pull[], time: number) {
      if (!seconds) return;
      flow(seconds, pulls);
      for (let n = words.length; n--;) {
        const word = words[n];
        word.age += seconds;
        if (word.ripe >= HOLD) word.ripe += seconds;
        else {
          soak(word, seconds, time);
          if (word.ripe >= HOLD) {
            word.loose = true;
            for (let j = 0; j < word.high; j++) for (let i = 0; i < word.wide; i++) {
              const [x, y] = [word.left + i, word.top + j];
              if (x > 0 && y > 0 && x < wide - 1 && y < high - 1) mist[y * wide + x] = max(mist[y * wide + x], -Math.log(1 - word.shown[j * word.wide + i]) / THICK);
            }
            grow(max(1, word.left), max(1, word.top), min(wide - 2, word.left + word.wide), min(high - 2, word.top + word.high));
          }
        }
        if (word.ripe > HOLD + BLOOM) words.splice(n, 1);
      }
    },
    /** 某一點有多少血 */
    at: (x: number, y: number) => {
      const [i, j] = [floor(x / stepX), floor(y / stepY)];
      return i < 0 || j < 0 || i >= wide || j >= high ? 0 : 1 - exp(-mist[j * wide + i]);
    },
    /** 字被身體壓住的地方，把墨調淡一點 */
    glow(ink: Float32Array) {
      for (const { ripe, shown, left, top, wide: w, high: h } of words) if (ripe < HOLD) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const v = shown[j * w + i];
        const [x, y] = [left + i, top + j];
        if (v < 0.02 || x < 0 || y < 0 || x >= wide || y >= high) continue;
        for (const k of [0, 1, wide * 2, wide * 2 + 1]) ink[y * wide * 4 + x * 2 + k] *= 1 - 0.65 * v;
      }
    },
    /** 把霧和字畫進 red；剛浮出來的字還是墨色，畫進 ink（格子細一倍） */
    draw(red: Float32Array, ink: Float32Array) {
      if (box) for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) {
        const m = mist[j * wide + i];
        if (m) red[j * wide + i] = 1 - exp(-m * THICK);
      }
      for (const { ripe, age, shown, left, top, wide: w, high: h } of words) if (ripe < HOLD) {
        const dark = 0.75 * (1 - smooth(0.2, 0.9, age));
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const v = shown[j * w + i];
          const [x, y] = [left + i, top + j];
          if (v < 0.02 || x < 0 || y < 0 || x >= wide || y >= high) continue;
          const at = y * wide + x;
          if (red[at] < v) red[at] = v;
          if (dark) for (const k of [0, 1, wide * 2, wide * 2 + 1]) ink[y * wide * 4 + x * 2 + k] = max(ink[y * wide * 4 + x * 2 + k], v * dark);
        }
      }
    },
  };
}
