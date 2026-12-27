/**
 * 水紋：像古畫裡的水，一條條粗細不同、斷斷續續的墨線順著池子轉，中間大片留白。
 * 做法是在水面上鋪一張高低圖，把同樣高度的地方連成線；鯊魚把高低圖往外推，線就貼著身體繞過去。
 * 主角是幾組 S 形的水：一筆重的帶著幾根細的，起筆收攏、中段張開。
 * 每一組順著水流慢慢漂，寫出來、停一陣子、墨乾掉，再換個地方重寫。
 */
import { clamp, cloudy, noise, smooth, speckle } from '../ascii/noise';
import { between, bristles } from './brush';

const { ceil, cos, floor, hypot, max, min, PI, sin } = Math;

/** 一組水裡的每一根：離主筆多遠、從哪裡起筆、到哪裡收、多粗、多濃 */
const STRANDS = [
  { off: 0, start: 0, end: 1.08, half: 9, tone: 0.95 },
  { off: 1, start: 0.07, end: 0.9, half: 2.9, tone: 0.72 },
  { off: 1.75, start: 0.2, end: 0.74, half: 1.7, tone: 0.56 },
  { off: -0.9, start: 0.16, end: 1.08, half: 2.1, tone: 0.62 },
];
/** 幾組水離池心多遠：外圈和內圈輪著放 */
const RINGS = [1.16, 0.6, 1.1, 1.24, 0.68, 1.2, 0.95];

/** 推開水的東西：沿著脊椎的點，half 是那一點的半寬，near 是往外影響多遠 */
export interface Push { x: number; y: number; half: number; near: number; strength: number; /** 這裡要留白：字浮出來的地方 */ calm?: boolean }
export interface Ring { x: number; y: number; age: number }

export function makeWater({ columns, rows, tile, fine, tall, cx, cy, rx, ry, size }: { columns: number; rows: number; tile: [number, number]; fine: number; tall: number; cx: number; cy: number; rx: number; ry: number; size: number }) {
  const count = columns * rows;
  const [tw, th] = tile;
  const wide = columns * fine;
  const field = () => new Float32Array(count);
  /** 兩張彎曲圖和兩張留白圖慢慢輪替，水紋就會緩緩改變，不用每次重算 */
  const [base, bendA, bendB, showA, showB, flow, show, height, close] = [field(), field(), field(), field(), field(), field(), field(), field(), field()];
  const [awayX, awayY, pushed, lift] = [field(), field(), field(), field()];
  const scale = max(0.8, size);
  const [coarse, thin] = [bristles(61, 6), bristles(67, 17)];
  const spacing = 74 * scale;
  // 手機畫面小：組數少一點、筆也細一點，才留得住白
  const phone = size < 0.6;
  const groups = phone ? RINGS.slice(0, 5) : RINGS;
  const slim = phone ? 0.55 : 1;
  for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
    const [x, y] = [(column + 0.5) * tw, (row + 0.5) * th];
    base[at] = hypot((x - cx) / rx, (y - cy) / ry) * ((rx + ry) / 2);
    const bend = (z: number) => (cloudy(x / (430 * scale), y / (430 * scale), z, 2) - 0.5) * 420 * scale + (noise(x / (110 * scale), y / (110 * scale), z + 9) - 0.5) * 34 * scale;
    bendA[at] = bend(1.3);
    bendB[at] = bend(5.7) * 0.55;
    lift[at] = noise(x / (95 * scale), y / (95 * scale), 12.6);
    showA[at] = noise(x / (300 * scale), y / (230 * scale), 3.1);
    showB[at] = noise(x / (260 * scale), y / (210 * scale), 8.4);
  }
  const sample = (from: Float32Array, x: number, y: number) => {
    const u = clamp(x / tw - 0.5, 0, columns - 1.001);
    const v = clamp(y / th - 0.5, 0, rows - 1.001);
    const [i, j] = [floor(u), floor(v)];
    const [a, b] = [u - i, v - j];
    const at = j * columns + i;
    return (from[at] * (1 - a) + from[at + 1] * a) * (1 - b) + (from[at + columns] * (1 - a) + from[at + columns + 1] * a) * b;
  };

  return function drawWater(ink: Float32Array, time: number, pushes: Push[], rings: Ring[]) {
    const [turnA, turnB] = [cos(time * 0.05), sin(time * 0.05)];
    for (let at = 0; at < count; at++) {
      flow[at] = base[at] + bendA[at] + bendB[at] * turnB;
      show[at] = 0.5 + (showA[at] - 0.5) * (0.75 + 0.25 * turnA) + (showB[at] - 0.5) * 0.7 * turnB;
    }
    // 每一格離哪隻鯊魚最近
    close.fill(1);
    pushed.fill(0);
    awayX.fill(0);
    awayY.fill(0);
    for (const { x, y, half, near, strength, calm } of pushes) {
      const reach = half + near;
      for (let row = max(0, floor((y - reach) / th)); row <= min(rows - 1, (y + reach) / th); row++) for (let column = max(0, floor((x - reach) / tw)); column <= min(columns - 1, (x + reach) / tw); column++) {
        const [dx, dy] = [(column + 0.5) * tw - x, (row + 0.5) * th - y];
        const far = hypot(dx, dy) || 1;
        const left = (far - half) / near;
        const at = row * columns + column;
        if (left >= close[at]) continue;
        close[at] = left;
        // 身體外面的水是從脊椎那裡被推出來的，越遠推得越少
        const back = half * (1 - smooth(-0.1, 1, left)) * strength;
        awayX[at] = (dx / far) * back;
        awayY[at] = (dy / far) * back;
        pushed[at] = strength;
        if (calm) show[at] *= smooth(0.1, 0.9, left);
      }
    }
    for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
      const [x, y] = [(column + 0.5) * tw, (row + 0.5) * th];
      height[at] = pushed[at] ? sample(flow, x - awayX[at], y - awayY[at]) : flow[at];
      if (pushed[at]) show[at] += 0.12 * pushed[at] * (1 - smooth(0, 0.9, max(0, close[at])));
    }
    // 小魚落水的漣漪：一圈起伏往外走
    for (const { x, y, age } of rings) {
      const front = (12 + 120 * (1 - Math.exp(-age * 0.9))) * scale;
      const swell = 34 * scale * (1 - smooth(0.8, 2.4, age));
      const reach = front + 60 * scale;
      for (let row = max(0, floor((y - reach) / th)); row <= min(rows - 1, (y + reach) / th); row++) for (let column = max(0, floor((x - reach) / tw)); column <= min(columns - 1, (x + reach) / tw); column++) {
        const d = (hypot((column + 0.5) * tw - x, (row + 0.5) * th - y) - front) / (26 * scale);
        height[row * columns + column] += swell * Math.exp(-d * d) * sin(d * 2.4 + 1.5);
      }
    }
    for (let row = 1; row < rows - 1; row++) for (let column = 1; column < columns - 1; column++) {
      const at = row * columns + column;
      const seen = 0.75 * smooth(0.66, 0.86, show[at]) * (1 - smooth(1.15, 1.4, base[at] / ((rx + ry) / 2)));
      if (seen < 0.04) continue;
      const slopeX = (height[at + 1] - height[at - 1]) / (2 * tw);
      const slopeY = (height[at + columns] - height[at - columns]) / (2 * th);
      const slope = hypot(slopeX, slopeY);
      // 太平的地方線會糊成一團，直接留白
      if (slope < 0.28) continue;
      for (let j = 0; j < tall; j += 2) for (let i = 0; i < fine; i += 2) {
        const h = (height[at] + slopeX * ((i + 1) / fine - 0.5) * tw + slopeY * ((j + 1) / tall - 0.5) * th) / spacing;
        const line = floor(h);
        // 每條線自己的輕重，順著線又有提按
        const weight = speckle(line & 255, 77);
        const far = (Math.abs(h - line - 0.5) * spacing) / slope;
        const press = between(seen, [0, 0.5, 1], [0.3, 0.8, 1.1]) * (0.75 + 3 * weight ** 2) * (0.35 + 1.5 * smooth(0.25, 0.75, lift[at]));
        const v = (0.34 + 0.5 * weight) * (0.35 + 0.65 * seen) * (0.65 + 0.5 * lift[at]) * (1 - smooth(press * 0.7 * scale, press * 0.7 * scale + 2.1, far));
        if (v < 0.05) continue;
        const from = (row * tall + j) * wide + column * fine + i;
        for (const k of [from, from + 1, from + wide, from + wide + 1]) if (ink[k] < v) ink[k] = v;
      }
    }
    groups.forEach((ring, n) => {
      // 每組錯開時間，畫面上隨時有剛起筆的、也有快乾掉的
      const life = 30 + 5 * n;
      const age = time / life + 0.3 + n * 0.37;
      const turn = floor(age);
      const p = age - turn;
      const luck = (k: number) => speckle(turn * 7 + n, 90 + k);
      const wrote = 1.1 * smooth(-0.02, 0.24, p);
      const dried = smooth(0.7, 1, p);
      const from = ((n + 0.7 * luck(1)) / groups.length) * 2 * PI + turn * 1.3 + p * 0.3;
      const span = (0.85 + 0.4 * luck(2)) / (0.45 + 0.55 * ring);
      const bend = (0.1 + 0.07 * luck(3)) * (luck(4) < 0.5 ? -1 : 1) * (0.35 + 0.65 * ring);
      // 內圈離鯊魚近，筆要輕，不跟牠們搶
      const inner = ring < 0.9;
      const fresh = smooth(0.02, 0.4, wrote);
      const steps = ceil(((rx + ry) / 2) * span * ring * 0.2);
      for (const { off, start, end, half, tone } of STRANDS) {
        let old: [number, number] | undefined;
        for (let k = 0; k <= steps * 1.1; k++) {
          const whole = k / steps;
          if (whole > wrote || whole > end) break;
          if (whole < start) continue;
          const f = (whole - start) / (end - start);
          const a = from + span * whole;
          const r = ring + bend * sin(2 * PI * whole) * (0.7 + 0.6 * whole);
          // 細的那幾根在 S 的兩個肚子張開，在頭尾和腰身收攏
          const open = off * scale * slim * 25 * (0.3 + 0.7 * sin(PI * clamp(whole)) * (0.7 + 0.3 * Math.abs(sin(2 * PI * whole))));
          let [x, y] = [cx + cos(a) * (rx * r + open), cy + sin(a) * (ry * r + open)];
          const room = clamp(sample(close, x, y));
          const [pushX, pushY] = [sample(awayX, x, y), sample(awayY, x, y)];
          x += pushX;
          y += pushY;
          if (old) {
            const [dx, dy] = [x - old[0], y - old[1]];
            const long = hypot(dx, dy) || 1;
            // 頭尾都收成細絲淡進紙裡；正在寫的時候，筆尖那一段也是細的
            const tip = smooth(0, 0.22, wrote - whole);
            const ends = smooth(0, 0.2, f) * smooth(0, 0.3, 1 - f);
            const wideness = scale * slim * (inner && half > 4 ? 4.2 : half) * between(f, [0, 0.1, 0.27, 0.4, 0.54, 0.7, 0.88, 1], [0.04, 0.3, 1, 0.7, 0.45, 0.95, 0.28, 0.04]) * (0.15 + 0.85 * tip);
            // 重的那筆有飛白；墨快乾的時候一絲一絲斷掉
            const split = (half > 4 ? 0.12 + 0.42 * (1 - ends) : 0) + 0.6 * dried;
            const sides = ceil(wideness * 2);
            const walk = ceil(long);
            // 鯊魚靠近時重的先讓開，細的貼著身體繞過去
            const pale = tone * fresh * (inner ? 0.7 : 1) * (half > 4 ? smooth(0.3, 0.9, room) : smooth(0, 0.35, room)) * (0.16 + 0.84 * ends) * (0.3 + 0.7 * tip) * (1 - smooth(0.4, 1, dried));
            for (let j = 0; j <= sides; j++) {
              const t = (j / max(1, sides)) * 2 - 1;
              const hair = coarse(f * 3 + n * 11, t) * 0.6 + thin(f * 6 + n * 11, t) * 0.4;
              const v = pale * smooth(split - 0.06, split + 0.06, hair + 0.06);
              if (v < 0.05) continue;
              for (let i = 0; i < walk; i++) {
                const px = floor(((old[0] + (dx * i) / walk - (dy / long) * t * wideness) / tw) * fine);
                const py = floor(((old[1] + (dy * i) / walk + (dx / long) * t * wideness) / th) * tall);
                if (px < 0 || py < 0 || px >= wide || py >= rows * tall) continue;
                const at = py * wide + px;
                if (ink[at] < v) ink[at] = v;
              }
            }
          }
          old = [x, y];
        }
      }
    });
  };
}
