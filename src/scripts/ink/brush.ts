/** 水墨的筆觸：一張張可以重複查的毛刷紋理，和攤平的鯊魚 */
import { clamp, smooth, speckle } from '../ascii/noise';

const { abs, floor, max, min, round, sin, PI } = Math;

/** 照著 at 裡的位置在 to 之間內插 */
export function between(v: number, at: number[], to: number[]) {
  if (v <= at[0]) return to[0];
  for (let i = 1; i < at.length; i++) if (v < at[i]) return to[i - 1] + ((to[i] - to[i - 1]) * (v - at[i - 1])) / (at[i] - at[i - 1]);
  return to[to.length - 1];
}

const [ALONG, ACROSS] = [512, 64];
/** 毛刷紋理：順著筆是一絲一絲的，threads 是橫過筆有幾絲。u 每 1 換一次深淺，t 從 -1 到 1 */
export function bristles(seed: number, threads: number) {
  const table = new Float32Array(ALONG * ACROSS);
  // 一打開就要做幾十張，所以橫的先查好兩排再內插，不要每一點都重查
  const [now, next] = [new Float32Array(threads + 2), new Float32Array(threads + 2)];
  for (let i = 0; i < ALONG; i++) {
    const a = i >> 3;
    if (!(i & 7)) for (let b = 0; b < threads + 2; b++) {
      now[b] = speckle(a + seed * 17, b + seed * 5);
      next[b] = speckle(((a + 1) % (ALONG / 8)) + seed * 17, b + seed * 5);
    }
    const x = smooth(0, 1, i / 8 - a);
    for (let j = 0; j < ACROSS; j++) {
      const v = (j / ACROSS) * threads;
      const b = floor(v);
      const y = smooth(0, 1, v - b);
      table[i * ACROSS + j] = (now[b] * (1 - x) + next[b] * x) * (1 - y) + (now[b + 1] * (1 - x) + next[b + 1] * x) * y;
    }
  }
  return (u: number, t: number) => table[(floor(u * 8) & (ALONG - 1)) * ACROSS + min(ACROSS - 1, max(0, floor(((t + 1) / 2) * ACROSS)))];
}

/** 半寬，從吻端往後，以身長為 1：前半是大白鯊的頭和肩，腰腹以後不收成尾柄，直接放成一筆 */
export const AT = [0, 0.008, 0.025, 0.055, 0.1, 0.16, 0.23, 0.3, 0.38, 0.5, 0.65, 0.8, 1];
export const HALF = [0, 0.021, 0.038, 0.054, 0.069, 0.083, 0.094, 0.098, 0.095, 0.089, 0.081, 0.072, 0.06];
/** 脊椎分幾節 */
export const NODES = 160;

/** 把筆毛的紋路先算成一張表，之後每一點只要查，不用重算 */
export function tabulate(hair: (x: number, side: number) => number, longest: number) {
  const [across, along] = [180, Math.ceil(longest * 90) + 1];
  const table = new Float32Array(across * along);
  for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) table[i * across + j] = hair(i / 90, (j / (across - 1)) * 2 - 1);
  return (x: number, side: number) => table[Math.min(along - 1, Math.max(0, (x * 90 + 0.5) | 0)) * across + Math.min(across - 1, Math.max(0, ((side + 1) * 0.5 * (across - 1) + 0.5) | 0))];
}
/** 一隻鯊魚的筆毛：身體和拖在後面的那一段用同一把，紋路才會一路連過去。x 是離頭多遠，side 是橫向 -1 到 1 */
export function makeBrush(seed: number) {
  const [bold, fine] = [bristles(seed + 3, 13), bristles(seed + 2, 58)];
  return tabulate((x, side) => bold(x * 1.5, side) * 0.7 + fine(x * 2.4, side) * 0.3 + 0.1, 2.4);
}
/**
 * 這把筆每個地方吃了多少墨，0.24 是淡墨，1 是焦墨。x、side 和 makeBrush 一樣。
 * 一束一束的筆毛濃淡不同，行筆時筆會轉，所以濃的那幾束會從一側繞到另一側，和淡的交錯；大半是清淡的墨，只有肩膀頓筆和收筆的地方才積出焦墨。
 */
export function makeLoad(seed: number) {
  const [locks, hairs, pools] = [bristles(seed + 5, 5), bristles(seed + 6, 17), bristles(seed + 7, 3)];
  return tabulate((x, side) => {
    const turned = side * 0.78 + 0.22 * sin(x * 5.2 + seed);
    const pool = pools(x * 5 + 3, side);
    // 背脊上一道淡的，彎來彎去，兩側收邊的墨時濃時斷，身體才是圓的
    const back = 1 - smooth(0.06, 0.4, abs(side - 0.3 * sin(x * 7 + seed * 1.7)));
    const rim = smooth(0.62, 0.95, abs(side)) * smooth(0.25, 0.6, pool);
    const wet = locks(x * 2.6, turned) * 0.56 + hairs(x * 3.4, turned) * 0.22 + pool * 0.22;
    const rest = 0.07 * (1 - smooth(0.02, 0.14, x)) + 0.13 * smooth(0.16, 0.25, x) * (1 - smooth(0.3, 0.46, x)) + 0.09 * smooth(0.74, 0.88, x) * (1 - smooth(1, 1.15, x));
    const full = wet + rim * 0.14 - back * 0.13;
    return 0.24 + 0.34 * smooth(0.26, 0.62, full) + 0.42 * smooth(0.56, 0.74, full + rest);
  }, 2.4);
}

/** 攤平的鯊魚，拆成一點一點的墨：每一點跟著哪一節脊椎、沿身體和橫向偏多少像素、多濃 */
export interface Print { node: Uint8Array; along: Float32Array; across: Float32Array; tone: Float32Array; /** 身影外圍要留白的一圈 */ rim: number }

type Hair = ReturnType<typeof tabulate>;
/** thread、load 是這隻的筆毛和墨量。dry 是筆有多乾：近的看得到飛白，遠的太小，乾了會認不出形狀。pitch 是隔多遠取一點，比格子密一點就好 */
export function paintShark(length: number, seed: number, gap: number, dry: number, pitch: number, thread: Hair, load: Hair): Print {
  const [nx, nz] = [round((length * 1.1) / pitch), round((length * 0.58) / pitch)];
  const tones = new Float32Array(nx * nz);
  const roots = new Float32Array(nx * nz);
  const [hair, wet, fine, bold] = [bristles(seed, 26), bristles(seed + 1, 7), bristles(seed + 2, 58), bristles(seed + 3, 13)];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = (i / (nx - 1)) * 1.1;
    const z = (j / (nz - 1) - 0.5) * 0.58;
    const a = abs(z);
    // 身體最寬到這裡，再出去只有胸鰭那一段
    if (a > 0.105 && (x < 0.2 || x > 0.64)) continue;
    const g = hair(x * 7, z / 0.29);
    const pool = wet(x * 9, z / 0.29);
    const w = between(x, AT, HALF);
    let v = 0;
    let root = x;
    // 胸鰭：從肩膀長出來，頓筆壓下去往後撇，越到尖端越細、越乾
    const u = (a - 0.03) / 0.245;
    if (u > 0 && u < 1) {
      const lead = 0.215 + 0.235 * u ** 1.2;
      const chord = 0.165 * (1 - u) ** 0.8 + 0.014;
      const q = (x - lead) / chord;
      if (q > 0 && q < 1) {
        // 前緣一筆壓到底，後緣筆毛分岔
        const hairs = bold(u * 1.4 + 9, q * 1.9 - 0.95) * 0.65 + fine(u * 2 + 9, q * 1.7 - 0.85) * 0.35;
        const split = dry * (0.3 * q + 0.52 * smooth(0.35, 1, u) * (0.35 + 0.65 * q));
        // 前緣壓得重，往後一束濃一束淡
        const wet = smooth(0.32, 0.66, bold(u * 2.2 + 4, q * 1.5 - 0.75) * 0.6 + pool * 0.4 + 0.45 * (1 - smooth(0.05, 0.3, q)));
        v = (0.24 + 0.36 * wet + 0.36 * wet * (1 - smooth(0.12, 0.6, u))) * smooth(split - 0.05, split + 0.05, hairs + 0.1);
        root = 0.3;
      }
    }
    // 身體：一筆。頭重重頓下，焦墨和淡墨交錯著往尾巴走，墨少的地方先乾，拖出飛白
    const edge = w * (1 + 0.1 * (pool - 0.5));
    const r = a / max(1e-4, edge);
    if (r < 1) {
      const side = z / max(1e-4, edge);
      const full = load(x, side);
      let tone = full + (g - 0.5) * 0.2 * dry;
      const split = dry * (0.6 * smooth(0.3, 1.1, x) + 0.26 * (1 - full) * smooth(0.12, 0.34, x) - 0.3 * smooth(0.88, 0.97, r));
      tone *= smooth(split - 0.05, split + 0.05, thread(x, side));
      // 腰腹開始一絲一絲交給後面那一筆，紋路是同一把筆的，看不出接縫
      if (thread(x, side) < 1.2 * smooth(0.4, 0.62, x)) continue;
      v = max(clamp(tone, 0.07, 1), x > 0.22 && x < 0.42 ? v * 0.9 : 0);
      root = x;
    }
    // 背鰭：立著的薄片，一道濃墨，旁邊留一絲白
    const t = (x - 0.36) / 0.145;
    if (t > 0 && t < 1 && a < 0.04) {
      const off = z - 0.012 * t * t;
      if (abs(off) < 0.0095 * sin(PI * t ** 0.62) ** 0.8) v = 1;
      else if (off < 0 && off > -0.0228) v *= 0.25;
    }
    tones[i * nz + j] = clamp(v);
    roots[i * nz + j] = min(1, root);
  }
  // 身影往外擴一圈，那裡先留白，輪廓才不會和筆跡黏在一起
  const reach = round(gap / pitch);
  const near = new Uint8Array(tones.length);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (tones[i * nz + j] < 0.05) continue;
    if (i && j && i < nx - 1 && j < nz - 1 && tones[(i - 1) * nz + j] && tones[(i + 1) * nz + j] && tones[i * nz + j - 1] && tones[i * nz + j + 1]) {
      near[i * nz + j] = 1;
      continue;
    }
    for (let p = -reach; p <= reach; p++) for (let q = -reach; q <= reach; q++) {
      const [m, n] = [i + p, j + q];
      if (p * p + q * q <= reach * reach && m >= 0 && n >= 0 && m < nx && n < nz) near[m * nz + n] = 1;
    }
  }
  const blank: number[] = [];
  const solid: number[] = [];
  for (let k = 0; k < near.length; k++) if (near[k]) {
    if (tones[k] >= 0.05) solid.push(k);
    else if ((floor(k / nz) / (nx - 1)) * 1.1 < 0.36) blank.push(k);
  }
  const list = blank.concat(solid);
  const print: Print = { node: new Uint8Array(list.length), along: new Float32Array(list.length), across: new Float32Array(list.length), tone: new Float32Array(list.length), rim: blank.length };
  for (let n = 0; n < list.length; n++) {
    const k = list[n];
    const x = (floor(k / nz) / (nx - 1)) * 1.1;
    const node = round(roots[k] * (NODES - 1));
    print.node[n] = node;
    print.along[n] = (x - node / (NODES - 1)) * length;
    print.across[n] = ((k % nz) / (nz - 1) - 0.5) * 0.58 * length;
    print.tone[n] = tones[k];
  }
  return print;
}
