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
  for (let i = 0; i < ALONG; i++) for (let j = 0; j < ACROSS; j++) {
    const [u, v] = [i / 8, (j / ACROSS) * threads];
    const [a, b] = [floor(u), floor(v)];
    const [x, y] = [smooth(0, 1, u - a), smooth(0, 1, v - b)];
    const at = (p: number, q: number) => speckle(((a + p) % (ALONG / 8)) + seed * 17, b + q + seed * 5);
    table[i * ACROSS + j] = (at(0, 0) * (1 - x) + at(1, 0) * x) * (1 - y) + (at(0, 1) * (1 - x) + at(1, 1) * x) * y;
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
/** 側鋒：一邊吃滿墨，一邊帶過去 */
export const lean = (side: number) => 1 - smooth(-0.35, 0.8, side);

/** 攤平的鯊魚，拆成一點一點的墨：每一點跟著哪一節脊椎、沿身體和橫向偏多少像素、多濃 */
export interface Print { node: Uint8Array; along: Float32Array; across: Float32Array; tone: Float32Array; /** 身影外圍要留白的一圈 */ rim: number }

/** dry 是筆有多乾：近的看得到飛白，遠的太小，乾了會認不出形狀 */
export function paintShark(length: number, seed: number, gap: number, dry: number): Print {
  const pitch = length < 300 ? 0.9 : 1.25;
  const [nx, nz] = [round((length * 1.1) / pitch), round((length * 0.58) / pitch)];
  const tones = new Float32Array(nx * nz);
  const roots = new Float32Array(nx * nz);
  const [hair, wet, fine, bold] = [bristles(seed, 26), bristles(seed + 1, 7), bristles(seed + 2, 58), bristles(seed + 3, 13)];
  const thread = makeBrush(seed);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = (i / (nx - 1)) * 1.1;
    const z = (j / (nz - 1) - 0.5) * 0.58;
    const a = abs(z);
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
        v = (1.05 - 0.4 * q) * (0.86 + 0.28 * pool) * smooth(split - 0.05, split + 0.05, hairs + 0.1);
        root = 0.3;
      }
    }
    // 身體：側鋒一筆。一邊吃滿墨、一邊帶過去，頭重重頓下，往尾巴拖出一道道飛白
    const edge = w * (1 + 0.1 * (pool - 0.5));
    const r = a / max(1e-4, edge);
    if (r < 1) {
      const side = z / max(1e-4, edge);
      let tone = 0.36 + 0.62 * lean(side) + 0.5 * smooth(0.82, 0.96, r) * smooth(0.1, 0.4, pool) + 0.4 * (1 - smooth(0.02, 0.17, x));
      tone += (pool - 0.5) * 0.36 + (g - 0.5) * 0.2 * dry;
      const split = dry * (0.6 * smooth(0.3, 1.1, x) + 0.26 * smooth(-0.1, 0.85, side) * smooth(0.12, 0.34, x) - 0.3 * smooth(0.88, 0.97, r));
      tone *= smooth(split - 0.05, split + 0.05, thread(x, side));
      // 腰腹開始一絲一絲交給後面那一筆，紋路是同一把筆的，看不出接縫
      if (thread(x, side) < 1.2 * smooth(0.4, 0.62, x)) continue;
      v = max(clamp(tone, 0.07, 1), x > 0.22 && x < 0.42 ? v * 0.9 : 0);
      root = x;
    }
    // 背鰭：立著的薄片，一道濃墨，旁邊留一絲白
    for (const [x0, x1, thick] of [[0.36, 0.505, 0.0095]]) {
      const t = (x - x0) / (x1 - x0);
      if (t <= 0 || t >= 1) continue;
      const off = z - 0.012 * t * t;
      if (abs(off) < thick * sin(PI * t ** 0.62) ** 0.8) v = 1;
      else if (thick > 0.005 && off < 0 && off > -thick * 2.4) v *= 0.25;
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
  const picked = [...near.keys()].filter((k) => near[k]);
  const blank = picked.filter((k) => tones[k] < 0.05 && (floor(k / nz) / (nx - 1)) * 1.1 < 0.36);
  const list = [...blank, ...picked.filter((k) => tones[k] >= 0.05)];
  const print: Print = { node: new Uint8Array(list.length), along: new Float32Array(list.length), across: new Float32Array(list.length), tone: new Float32Array(list.length), rim: blank.length };
  for (const [n, k] of list.entries()) {
    const x = (floor(k / nz) / (nx - 1)) * 1.1;
    const node = round(roots[k] * (NODES - 1));
    print.node[n] = node;
    print.along[n] = (x - node / (NODES - 1)) * length;
    print.across[n] = ((k % nz) / (nz - 1) - 0.5) * 0.58 * length;
    print.tone[n] = tones[k];
  }
  return print;
}
