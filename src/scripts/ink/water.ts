/**
 * 海：湧浪朝同一個方向推過來。每一道浪是一大筆側鋒，浪頭吃飽了墨，順著浪脊拖過去；
 * 筆毛分岔的地方露出紙，就是浪花。四周的浪大、墨重，中間的水平靜，只剩淡墨，留給鯊魚。
 * 每道浪沿著浪脊有起有落，長起來、推一段、再平掉。鯊魚把水推開，浪就在身體旁邊彎過去。
 */
import { cloudy, noise, smooth } from '../ascii/noise';
import { bristles } from './brush';

const { ceil, floor, hypot, max, min, PI, sin } = Math;

/** 浪往哪裡推；浪脊和它垂直 */
const [AHEAD_X, AHEAD_Y] = [0.17, 0.985];

/** 推開水的東西：沿著脊椎的點，half 是那一點的半寬，near 是往外影響多遠 */
export interface Push { x: number; y: number; half: number; near: number; strength: number; /** 這裡要留白：字浮出來的地方 */ calm?: boolean }
export interface Ring { x: number; y: number; age: number }

export function makeWater({ columns, rows, tile, fine, tall, size }: { columns: number; rows: number; tile: [number, number]; fine: number; tall: number; size: number }) {
  const count = columns * rows;
  const [tw, th] = tile;
  const wide = columns * fine;
  const field = () => new Float32Array(count);
  /** bend 讓浪脊彎，room 是離鯊魚和字多遠 */
  const [calm, bend, stir, room, close, awayX, awayY, heave] = [field(), field(), field(), field(), field(), field(), field(), field()];
  const phone = size < 0.6;
  const scale = phone ? 0.66 : max(0.8, size);
  /** 兩道浪隔多遠、一個弧多寬、弧多深、每秒推多遠 */
  const [gap, arc, bow, pace] = [236 * scale, 640 * scale, 74 * scale, 17 * scale];
  const [coarse, thin] = [bristles(61, 7), bristles(67, 21)];
  for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
    const [x, y] = [(column + 0.5) * tw, (row + 0.5) * th];
    bend[at] = (cloudy(x / (520 * scale), y / (520 * scale), 1.3, 2) - 0.5) * 190 * scale;
    // 中間平靜、四周有浪
    calm[at] = 0.5 + 0.5 * smooth(0.5, 1, hypot((x / (columns * tw) - 0.5) / 0.5, (y / (rows * th) - 0.44) / 0.5));
    stir[at] = (noise(x / (120 * scale), y / (120 * scale), 6.2) - 0.5) * 12 * scale;
  }

  /** 在每格一點的淡墨圖上點一灘 */
  function pool(wet: Float32Array, x: number, y: number, r: number, v: number) {
    if (v < 0.03) return;
    for (let row = max(0, floor((y - r) / th)); row <= min(rows - 1, (y + r) / th); row++) for (let column = max(0, floor((x - r) / tw)); column <= min(columns - 1, (x + r) / tw); column++) {
      const value = v * (1 - smooth(0.35, 1, hypot((column + 0.5) * tw - x, (row + 0.5) * th - y) / r));
      const at = row * columns + column;
      if (wet[at] < value) wet[at] = value;
    }
  }

  /** 第 n 道浪在這裡往前鼓多少：前後兩道的弧錯開半個 */
  function bulge(n: number, c: number) {
    const u = c / arc + (n & 1) * 0.5 + 0.3 * sin(c / (arc * 1.7) + n * 2.3);
    const round = 0.5 + 0.5 * sin(u * PI * 2);
    // 前緣圓、交接處收，但不折
    return bow * (round * (1.6 - 0.6 * round) - 0.6);
  }
  /** 第 n 道浪在這裡有多高 */
  const rise = (n: number, c: number, time: number) => smooth(0.42, 0.72, noise(c / (400 * scale) + n * 7.31, n * 3.17, time * 0.045 + n * 0.37));

  /** 一道浪沿著浪脊每隔幾像素的樣子：往前鼓多少、多高、筆壓、是不是頓筆。整道先算好，每一格直接查 */
  const [NEAR, KINDS] = [6, 4];
  const from0 = -rows * th * AHEAD_X - 220 * scale;
  const spots = ceil((columns * tw + rows * th * AHEAD_X + 440 * scale) / NEAR) + 2;
  const spare: Float32Array[] = [];
  const waves = new Map<number, Float32Array>();
  function wave(n: number, time: number) {
    const known = waves.get(n);
    if (known) return known;
    const made = spare.pop() ?? new Float32Array(spots * KINDS);
    for (let k = 0; k < spots; k++) {
      const c = from0 + k * NEAR;
      made[k * KINDS] = bulge(n, c);
      made[k * KINDS + 1] = rise(n, c, time);
      made[k * KINDS + 2] = 0.45 + 0.75 * noise(c / (130 * scale), n * 5.1, 2.7);
      made[k * KINDS + 3] = smooth(0.58, 0.76, noise(c / (190 * scale) + 40, n * 4.3, 9.1));
    }
    waves.set(n, made);
    return made;
  }

  /** 把鯊魚、字、漣漪對水的影響記到每一格 */
  function press(pushes: Push[], rings: Ring[]) {
    close.fill(1);
    room.fill(1);
    awayX.fill(0);
    awayY.fill(0);
    heave.fill(0);
    for (const { x, y, half, near, strength, calm } of pushes) {
      const reach = half + near;
      for (let row = max(0, floor((y - reach) / th)); row <= min(rows - 1, (y + reach) / th); row++) for (let column = max(0, floor((x - reach) / tw)); column <= min(columns - 1, (x + reach) / tw); column++) {
        const [dx, dy] = [(column + 0.5) * tw - x, (row + 0.5) * th - y];
        const far = hypot(dx, dy) || 1;
        const left = (far - half) / near;
        const at = row * columns + column;
        if (left >= close[at]) continue;
        close[at] = left;
        const back = half * (1 - smooth(-0.1, 1, left)) * strength;
        awayX[at] = (dx / far) * back;
        awayY[at] = (dy / far) * back;
        // 身體旁邊留一圈白，輪廓才乾淨
        room[at] = calm ? smooth(0.1, 0.9, left) : 1 - strength + strength * smooth(0.04, 0.6, left);
      }
    }
    // 小魚落水的漣漪：一圈起伏往外走
    for (const { x, y, age } of rings) {
      const front = (12 + 120 * (1 - Math.exp(-age * 0.9))) * scale;
      const swell = 30 * scale * (1 - smooth(0.8, 2.4, age));
      const reach = front + 60 * scale;
      for (let row = max(0, floor((y - reach) / th)); row <= min(rows - 1, (y + reach) / th); row++) for (let column = max(0, floor((x - reach) / tw)); column <= min(columns - 1, (x + reach) / tw); column++) {
        const d = (hypot((column + 0.5) * tw - x, (row + 0.5) * th - y) - front) / (26 * scale);
        heave[row * columns + column] += swell * Math.exp(-d * d) * sin(d * 2.4 + 1.5);
      }
    }
  }

  function draw(ink: Float32Array, wet: Float32Array, time: number, pushes: Push[], rings: Ring[], deep: number) {
    press(pushes, rings);
    const moved = time * pace;
    spare.push(...waves.values());
    waves.clear();
    for (let row = 0, at = 0; row < rows; row++) for (let column = 0; column < columns; column++, at++) {
      const free = room[at];
      if (free < 0.03) continue;
      const [x, y] = [(column + 0.5) * tw - awayX[at], (row + 0.5) * th - awayY[at]];
      const s = x * AHEAD_X + y * AHEAD_Y + bend[at] + stir[at] + heave[at] - moved;
      const c = x * AHEAD_Y - y * AHEAD_X;
      const first = floor((s - bow) / gap);
      const spot = max(0, min(spots - 2.001, (c - from0) / NEAR));
      const [k, part] = [floor(spot) * KINDS, spot % 1];
      for (let n = first; n <= first + 2; n++) {
        const line = wave(n, time);
        const top = line[k] + (line[k + KINDS] - line[k]) * part;
        /** 在浪頭後面多遠；負的是還沒到浪頭 */
        const behind = n * gap + top - s;
        if (behind < -th || behind > gap * 0.9) continue;
        const high = (line[k + 1] + (line[k + KINDS + 1] - line[k + 1]) * part) * free * calm[at];
        if (high < 0.04) continue;
        // 浪背的淡墨：貼著浪頭最濃，往後化開
        const wash = 0.92 * high * smooth(-6, 5, behind) * (1 - smooth(0.08, 0.74, behind / gap));
        if (wet[at] < wash) wet[at] = wash;
        const lean = (line[k + KINDS] - line[k]) / NEAR;
        // 筆壓順著浪脊起伏
        const weight = line[k + 2];
        const rest = line[k + 3];
        const body = (12 + 150 * high ** 1.4 * weight) * scale;
        if (behind > body + th) continue;
        for (let j = 0; j < tall; j += 2) for (let i = 0; i < fine; i += 2) {
          const [dx, dy] = [((i + 1) / fine - 0.5) * tw, ((j + 1) / tall - 0.5) * th];
          const along = dx * AHEAD_Y - dy * AHEAD_X;
          const q = behind - dx * AHEAD_X - dy * AHEAD_Y + along * lean;
          if (q < 0) continue;
          const p = q / body;
          if (p > 1) continue;
          const run = (c + along) / (330 * scale) + n * 3.7;
          const hair = coarse(run, p * 2 - 1) * 0.8 + thin(run * 1.5, p * 2 - 1) * 0.2;
          // 浪頭那一側吃飽了墨，往後筆毛一束一束分開，白的地方就是浪花
          const lip = (0.5 + 0.5 * rest) * (1 - smooth(0.08, 0.2 + 0.1 * rest, p)) * smooth(0.1, 0.45, high);
          const dry = (0.62 + 0.3 * rest) * (1 - p) ** 0.8 * smooth(0.47 + 0.14 * p, 0.55 + 0.14 * p, hair);
          const v = deep * high ** 0.8 * max(lip, dry);
          if (v < 0.05) continue;
          const from = (row * tall + j) * wide + column * fine + i;
          if (ink[from] < v) ink[from] = v;
          if (ink[from + 1] < v) ink[from + 1] = v;
          if (ink[from + wide] < v) ink[from + wide] = v;
          if (ink[from + wide + 1] < v) ink[from + wide + 1] = v;
        }
      }
    }
  }

  return { pool, draw };
}
