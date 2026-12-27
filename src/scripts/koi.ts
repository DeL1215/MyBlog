import { HUE } from './palette';

/** 錦鯉：擺尾往前衝、再滑行；身體一節一節跟著頭走，彼此全身都會閃避。 */
export interface Point { x: number; y: number }
export interface Koi {
  spine: Point[];
  heading: number;
  length: number;
  /** 目前速度（像素／秒） */
  speed: number;
  /** 尾巴擺動的相位 */
  beat: number;
  /** 出力程度：1 是用力擺尾，0 是滑行 */
  effort: number;
  clock: number;
  /** 游速倍率，也影響擺尾和休息的節奏 */
  pace: number;
  seed: number;
  /** 正在慢慢游向的地方，到了或過一陣子就換 */
  goal: Point & { until: number };
}

export const JOINTS = 18;
const TAU = Math.PI * 2;
/** 每條魚的身長，由大到小差約四倍 */
const LENGTHS = [460, 150, 265, 125, 200, 310, 135, 172];
/** 每條魚的個性：平常游多快。大致小魚快、大魚慢，但各有例外 */
const PACES = [0.62, 1.45, 1.1, 1.9, 0.75, 0.85, 1.2, 1.6];
const turnTo = (from: number, to: number) => ((((to - from) % TAU) + TAU * 1.5) % TAU) - Math.PI;
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

/** 由上往下看的身形：頭鈍圓、胸前最寬、尾柄收細。[位置, 半寬／身長] */
const OUTLINE = [[0, 0.02], [0.02, 0.046], [0.06, 0.066], [0.13, 0.083], [0.24, 0.1], [0.36, 0.105], [0.5, 0.095], [0.66, 0.069], [0.8, 0.043], [0.92, 0.028], [1, 0.03]];

/** 身體在 t（0 頭、1 尾）的半寬 */
export function halfWidth(length: number, t: number) {
  let i = 1;
  while (i < OUTLINE.length - 1 && OUTLINE[i][0] < t) i++;
  const [[t0, w0], [t1, w1]] = [OUTLINE[i - 1], OUTLINE[i]];
  const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  return length * (w0 + (w1 - w0) * f * f * (3 - 2 * f));
}

/** 兩條魚身體之間最近的空隙；小於 0 就是疊到了。 */
export function clearance(a: Koi, b: Koi) {
  let best = { gap: Infinity, dx: 1, dy: 0 };
  const [first, second] = [a.spine[8], b.spine[8]];
  if (Math.hypot(first.x - second.x, first.y - second.y) > (a.length + b.length) * 0.75 + 120) return best;
  for (let i = 0; i < JOINTS; i++) {
    const wide = halfWidth(a.length, i / (JOINTS - 1));
    for (let j = 0; j < JOINTS; j++) {
      const dx = a.spine[i].x - b.spine[j].x;
      const dy = a.spine[i].y - b.spine[j].y;
      const away = Math.hypot(dx, dy) || 1;
      const gap = away - wide - halfWidth(b.length, j / (JOINTS - 1));
      if (gap < best.gap) best = { gap, dx: dx / away, dy: dy / away };
    }
  }
  return best;
}

export function createKoi(count: number, width: number, height: number, scale = 1): Koi[] {
  const school: Koi[] = [];
  for (const [i, base] of LENGTHS.slice(0, count).map((length, i) => [i, length] as const).sort((a, b) => b[1] - a[1])) {
    const length = base * scale;
    let best: Koi | undefined;
    let room = -Infinity;
    // 試幾個位置，留最空曠的那個
    for (let attempt = 0; attempt < 24; attempt++) {
      const heading = Math.random() * TAU;
      const [x, y] = [Math.random() * width, Math.random() * height];
      const koi: Koi = {
        heading, length, speed: 20, beat: i * 2, effort: 0.5, clock: i * 3.7, pace: PACES[i], seed: i * 7.3 + 1, goal: { x, y, until: 0 },
        spine: Array.from({ length: JOINTS }, (_, j) => ({ x: x - (Math.cos(heading) * length * j) / (JOINTS - 1), y: y - (Math.sin(heading) * length * j) / (JOINTS - 1) })),
      };
      const gap = Math.min(1e6, ...school.map((other) => clearance(koi, other).gap));
      if (gap > room) [room, best] = [gap, koi];
    }
    school.push(best!);
  }
  return school;
}

export function swim(school: Koi[], dt: number, width: number, height: number, food: Point[] = []) {
  for (const koi of school) {
    const head = koi.spine[0];
    const { length, seed, pace } = koi;
    koi.clock += dt;

    // 閒晃：幾個不同週期疊在一起，看不出重複
    let turn = Math.sin(koi.clock * 0.23 + seed) * 0.22 + Math.sin(koi.clock * 0.11 + seed * 2.1) * 0.2 + Math.sin(koi.clock * 0.61 + seed * 0.7) * 0.08;
    let urgency = 0;
    if (koi.clock > koi.goal.until || Math.hypot(koi.goal.x - head.x, koi.goal.y - head.y) < length * 0.5) {
      // 挑一個離其他魚目的地最遠的地方，魚群才會散開
      let room = -1;
      for (let i = 0; i < 5; i++) {
        const [x, y] = [width * (0.12 + Math.random() * 0.76), height * (0.12 + Math.random() * 0.76)];
        const free = Math.min(...school.map((other) => (other === koi ? 1e6 : Math.hypot(other.goal.x - x, other.goal.y - y))));
        if (free > room) {
          room = free;
          koi.goal = { x, y, until: koi.clock + 14 + Math.random() * 14 };
        }
      }
    }
    turn += turnTo(koi.heading, Math.atan2(koi.goal.y - head.y, koi.goal.x - head.x)) * 0.16;

    // 可以游出畫面一點點再繞回來
    const margin = length * 0.05;
    const out = Math.max(-margin - head.x, head.x - width - margin, -margin - head.y, head.y - height - margin);
    if (out > -length * 0.45) {
      const home = Math.atan2(height * (0.5 + 0.25 * Math.sin(seed * 3)) - head.y, width * (0.5 + 0.3 * Math.cos(seed * 5)) - head.x);
      turn += turnTo(koi.heading, home) * Math.min(1, (out + length * 0.45) / (length * 0.45));
    }

    // 往前看：前方有別條魚的身體，就往比較空的一側轉
    const [cos, sin] = [Math.cos(koi.heading), Math.sin(koi.heading)];
    const sight = length * 0.55 + 90;
    for (const other of school) {
      if (other === koi) continue;
      for (let j = 0; j < JOINTS; j += 2) {
        const dx = other.spine[j].x - head.x;
        const dy = other.spine[j].y - head.y;
        const forward = dx * cos + dy * sin;
        const aside = dy * cos - dx * sin;
        const lane = halfWidth(length, 0.3) + halfWidth(other.length, j / (JOINTS - 1)) + 44;
        if (forward < -length * 0.1 || forward > sight || Math.abs(aside) > lane) continue;
        const close = (1 - Math.max(0, forward) / sight) * (1 - Math.abs(aside) / lane / 2);
        turn -= (aside >= 0 ? 1 : -1) * close * 0.62;
        urgency = Math.max(urgency, close);
      }
    }

    // 快的魚看到前面有魚會先放慢，不會硬衝過去
    const brake = 1 - urgency * Math.min(0.6, pace * 0.35);

    // 附近有飼料就去追：越順路的越優先，不會為了剛錯過的一粒一直繞圈
    let chasing = false;
    let bait: Point | undefined;
    let least = 560;
    for (const crumb of food) {
      const away = Math.hypot(crumb.x - head.x, crumb.y - head.y);
      if (away >= 560) continue;
      const effort = away + Math.abs(turnTo(koi.heading, Math.atan2(crumb.y - head.y, crumb.x - head.x))) * length * 0.35;
      if (effort < least) [least, bait] = [effort, crumb];
    }
    if (bait) {
      chasing = true;
      turn += turnTo(koi.heading, Math.atan2(bait.y - head.y, bait.x - head.x)) * 1.5 * (1 - urgency);
      urgency = Math.max(urgency, 0.5);
    }

    // 擺尾幾下、滑行一段
    const rhythm = Math.sin(koi.clock * (0.4 + pace * 0.3) + seed);
    const wanted = Math.max(0.12, Math.min(1, 0.35 + rhythm * 0.55 + urgency * 0.3));
    koi.effort += (wanted - koi.effort) * Math.min(1, dt * 1.6);
    const cruise = 30 * pace;
    koi.speed += (cruise * (0.55 + koi.effort * 1.1) * (chasing ? 1.7 : 1) * brake - koi.speed) * Math.min(1, dt * (brake < 0.8 ? 2.4 : 0.9));
    koi.beat += dt * (1.1 + koi.effort * 3.4) * Math.sqrt((230 / length) * pace);

    // 大魚轉彎要緩，身體才不會折起來
    const limit = (koi.speed / (length * 0.3)) * (1 + urgency * 0.5);
    koi.heading += clamp(turn, limit) * dt;
    const nod = koi.heading + Math.sin(koi.beat) * 0.07 * (0.4 + koi.effort);
    head.x += Math.cos(nod) * koi.speed * dt;
    head.y += Math.sin(nod) * koi.speed * dt;
  }

  // 還是太近的話，兩條魚像被水推開一樣慢慢分開，小魚讓得比較多
  for (let i = 0; i < school.length; i++) {
    for (let j = i + 1; j < school.length; j++) {
      const [a, b] = [school[i], school[j]];
      const { gap, dx, dy } = clearance(a, b);
      if (gap > 58) continue;
      const push = Math.min(180, (58 - gap) * 3.2) * dt;
      const share = b.length / (a.length + b.length);
      for (const joint of a.spine) { joint.x += dx * push * share; joint.y += dy * push * share; }
      for (const joint of b.spine) { joint.x -= dx * push * (1 - share); joint.y -= dy * push * (1 - share); }
    }
  }

  for (const { spine, length } of school) {
    const gap = length / (JOINTS - 1);
    for (let j = 1; j < JOINTS; j++) {
      const [lead, joint] = [spine[j - 1], spine[j]];
      const d = Math.hypot(joint.x - lead.x, joint.y - lead.y) || 1;
      let angle = Math.atan2((joint.y - lead.y) / d, (joint.x - lead.x) / d);
      if (j > 1) {
        // 每一節最多彎一點，身體不會對折
        const straight = Math.atan2(lead.y - spine[j - 2].y, lead.x - spine[j - 2].x);
        angle = straight + clamp(turnTo(straight, angle), 0.2);
      }
      joint.x = lead.x + Math.cos(angle) * gap;
      joint.y = lead.y + Math.sin(angle) * gap;
    }
  }
}

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
/** 這一格還沒畫過、也看得到，才值得算；每次呼叫會把它記成畫過 */
type Claim = (x: number, y: number) => boolean;
/** 由亮到暗 */
const SHADE = '.:-=+*o%#@@';
/** 光從左上方照下來 */
const LIGHT = { x: -0.5, y: -0.62, z: 0.6 };

/** 身體上某一點的位置與方向，含擺尾 */
function bodyAt({ spine, length, beat, effort }: Koi, t: number) {
  const f = Math.min(JOINTS - 1.001, Math.max(0, t * (JOINTS - 1)));
  const i = Math.floor(f);
  const [a, b] = [spine[i], spine[i + 1]];
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const [dx, dy] = [(a.x - b.x) / d, (a.y - b.y) / d];
  // 波從頭傳到尾，越靠近尾巴擺得越大；滑行時幾乎不擺
  const sway = Math.sin(beat - t * 4.4) * length * (0.014 + 0.062 * effort) * t * t;
  return { x: a.x + (b.x - a.x) * (f - i) - dy * sway, y: a.y + (b.y - a.y) * (f - i) + dx * sway, dx, dy };
}

/** 花紋：紅白、黃金、三色、墨色。斑塊是 [位置, 左右, 長, 寬] 的橢圓。 */
const KINDS = [
  { base: HUE.white, patches: [[0.1, 0, 0.075, 0.75], [0.34, -0.25, 0.12, 0.95], [0.6, 0.3, 0.1, 1], [0.84, 0, 0.055, 1.2]], spots: [] },
  { base: HUE.gold, patches: [], spots: [] },
  { base: HUE.white, patches: [[0.12, 0.1, 0.07, 0.8], [0.42, 0.25, 0.15, 0.85], [0.76, -0.2, 0.09, 1]], spots: [[0.27, -0.6, 0.035, 0.32], [0.4, -0.45, 0.03, 0.3], [0.56, 0.5, 0.04, 0.35], [0.66, -0.3, 0.03, 0.4]] },
  { base: HUE.red, patches: [], spots: [] },
  { base: HUE.black, patches: [[0.3, 0.3, 0.09, 0.7], [0.62, -0.3, 0.08, 0.8]], spots: [] },
  { base: HUE.white, patches: [[0.09, 0, 0.055, 0.6]], spots: [] },
];
const kindOf = (koi: Koi) => KINDS[Math.round((koi.seed - 1) / 7.3) % KINDS.length];

function hueAt(koi: Koi, t: number, q: number) {
  const { base, patches, spots } = kindOf(koi);
  // 邊緣稍微不規則，才不像蓋上去的橢圓
  const rough = 1 + 0.16 * Math.sin(t * 46 + koi.seed) + 0.13 * Math.sin(q * 7 + t * 21);
  const covers = ([t0, q0, long, wide]: number[]) => ((t - t0) / long) ** 2 + ((q - q0) / wide) ** 2 < rough;
  if (spots.some(covers)) return HUE.black;
  if (patches.some(covers)) return HUE.red;
  return base;
}

/** 花紋不會變，每條魚只算一次，之後查表 */
const [LONG, WIDE] = [200, 32];
const skins = new Map<number, Uint8Array>();
function skinOf(koi: Koi) {
  let skin = skins.get(koi.seed);
  if (!skin) {
    skin = Uint8Array.from({ length: LONG * WIDE }, (_, i) => hueAt(koi, Math.floor(i / WIDE) / (LONG - 1), ((i % WIDE) / (WIDE - 1)) * 2 - 1));
    skins.set(koi.seed, skin);
  }
  return skin;
}

/** 投在水底的影子，往右下偏；越大的魚游得越高，影子離得越遠 */
export function plotShadow(koi: Koi, step: number, plot: Plot) {
  const { length } = koi;
  const [offX, offY] = [length * 0.08 + 12, length * 0.12 + 18];
  const slices = Math.ceil((length * 1.16) / step);
  for (let i = 0; i <= slices; i++) {
    const t = (i / slices) * 1.16;
    const p = bodyAt(koi, Math.min(1, t));
    const beyond = Math.max(0, t - 1) * length;
    const half = t <= 1 ? halfWidth(length, t) * 1.05 : beyond * 0.5;
    for (let s = -half; s <= half; s += step * 0.7) {
      const soft = Math.abs(s) > half * 0.72;
      plot(p.x - p.dy * s - p.dx * beyond + offX, p.y + p.dx * s - p.dy * beyond + offY, soft ? '.' : ':', HUE.shadow, soft ? 12 : 6);
    }
  }
}

/** 沿著身體取樣，把每一點要用的字元與深淺交給 plot。 */
export function plotKoi(koi: Koi, step: number, plot: Plot, claim: Claim) {
  const { length, effort } = koi;
  const { base } = kindOf(koi);
  const skin = skinOf(koi);
  const finHue = base === HUE.white ? HUE.fin : base;
  const small = length < 170;
  const slices = Math.ceil(length / step);

  // 胸鰭與腹鰭：圓扇形的薄膜，滑行時張開、用力時收起，外緣慢半拍
  for (const [root, size, wide] of [[0.23, 0.2, 0.5], [0.52, 0.11, 0.38]]) {
    const p = bodyAt(koi, root);
    const base = halfWidth(length, root) * 0.8;
    const ahead = Math.atan2(p.dy, p.dx);
    for (const side of [-1, 1]) {
      const fold = 2.05 + effort * 0.4 + Math.sin(koi.beat * 0.5 + root * 9 + side) * 0.14;
      const [x, y] = [p.x - p.dy * base * side, p.y + p.dx * base * side];
      for (let along = 0; along <= 1; along += (step * 0.8) / (length * size)) {
        for (let spread = -wide; spread <= wide; spread += Math.max(0.035, 3.6 / (length * size * along + 1))) {
          const rim = Math.sqrt(1 - (spread / wide) ** 2 * 0.55);
          const lag = Math.sin(koi.beat * 0.5 + root * 9 + side - along * 1.4) * 0.12 * along;
          const angle = ahead + side * (fold + spread + lag);
          const reach = length * size * along * rim;
          const ray = Math.floor((spread + 2) * 15) % 2 === 0;
          plot(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, ray ? '-' : ' ', finHue, along > 0.9 ? 15 : ray ? 11 : 13);
        }
      }
    }
  }

  // 嘴邊的兩對鬚
  if (!small) {
    const snout = bodyAt(koi, 0.015);
    const ahead = Math.atan2(snout.dy, snout.dx);
    for (const side of [-1, 1]) {
      for (const [open, reach] of [[0.5, 0.08], [1.05, 0.055]]) {
        for (let along = 0.2; along <= 1; along += 0.1) {
          const angle = ahead + side * (open + along * 0.35);
          plot(snout.x + Math.cos(angle) * length * reach * along, snout.y + Math.sin(angle) * length * reach * along, along > 0.85 ? '.' : '~', HUE.shadow, 0);
        }
      }
    }
  }

  // 尾鰭：上下兩葉，薄而長，越末端越慢，像布一樣拖著
  const [tail, before] = [bodyAt(koi, 1), bodyAt(koi, 0.92)];
  const back = Math.atan2(tail.y - before.y, tail.x - before.x);
  for (let along = 0; along <= 1; along += (step * 0.8) / (length * 0.27)) {
    for (let spread = -1; spread <= 1; spread += Math.max(0.05, 7 / (length * 0.27 * along + 1))) {
      const fork = 0.55 + 0.45 * Math.sqrt(Math.abs(spread));
      if (along > fork) continue;
      const bend = Math.sin(koi.beat - 4.6 - along * 1.5) * 0.42 * along * (0.35 + effort);
      const angle = back + spread * (0.2 + 0.32 * along) + bend;
      const reach = length * 0.27 * along;
      const ray = Math.floor((spread + 2) * 9) % 2 === 0;
      const rim = along > fork - 0.1;
      plot(tail.x + Math.cos(angle) * reach, tail.y + Math.sin(angle) * reach, ray ? '-' : ' ', finHue, rim ? 15 : ray ? 10 : 13);
    }
  }

  // 身體當成圓柱來打光：受光面亮、背光面暗，背脊旁有一道濕潤的高光
  for (let i = 0; i <= slices; i++) {
    const t = i / slices;
    const p = bodyAt(koi, t);
    const half = halfWidth(length, t);
    // 頭尾往下收，法線跟著往前後傾
    const pitch = t < 0.12 ? (0.12 - t) * 6 : t > 0.8 ? (0.8 - t) * 1.4 : 0;
    for (let s = -half; s <= half; s += step * 0.8) {
      if (!claim(p.x - p.dy * s, p.y + p.dx * s)) continue;
      const q = s / half;
      const edge = Math.abs(q);
      const up = Math.sqrt(Math.max(0, 1 - q * q * 0.92));
      const [nx, ny] = [-p.dy * q + p.dx * pitch * up, p.dx * q + p.dy * pitch * up];
      const size = Math.hypot(nx, ny, up) || 1;
      const lit = Math.max(0, (nx * LIGHT.x + ny * LIGHT.y + up * LIGHT.z) / size);

      let bright = 0.18 + 0.8 * lit + lit ** 18 * 0.35;
      if (!small && t > 0.21 && t < 0.93) {
        // 交錯的扇形鱗片，只畫後緣那道弧
        const around = Math.asin(q) * half;
        const lane = around / 13;
        const row = Math.round(lane);
        const along = (t * length) / 15 + (row % 2) * 0.5 + (lane - row) ** 2 * 1.4;
        if (along - Math.floor(along) < 0.34) bright -= 0.2;
      }
      // 鰓蓋後緣
      if (!small && Math.abs(t - 0.185 + q * q * 0.03) < 0.006 && edge > 0.25) bright -= 0.35;
      // 收起來的背鰭
      if (t > 0.32 && t < 0.68 && edge < (small ? 0.16 : 0.07)) bright -= 0.28;
      // 眼睛長在頭的兩側
      const eye = t > 0.062 && t < (small ? 0.1 : 0.084) && Math.abs(edge - 0.8) < 0.16;
      bright = Math.max(0, Math.min(1, bright));
      const glyph = eye ? '@' : SHADE[Math.round((1 - bright) * (SHADE.length - 1))];
      plot(p.x - p.dy * s, p.y + p.dx * s, glyph, eye ? HUE.black : skin[Math.round(t * (LONG - 1)) * WIDE + Math.round(((q + 1) / 2) * (WIDE - 1))], eye ? 0 : Math.round(bright * 15));
    }
  }
}
