/**
 * 墨怎麼滲進紙裡：紙每一處吃墨的快慢不同，暈開的邊緣才會參差；淡墨乾掉時會在邊上積出一圈水漬。
 * 顯示卡和處理器兩種畫法共用這裡的數字。
 */
import { clamp, smooth, speckle } from '../ascii/noise';

const { floor, max, min, round } = Math;

/** 紋理的邊長，要是 2 的次方 */
export const GRAIN = 512;

/** 可以無縫接起來的紙紋：紅、綠是墨往哪裡偏，藍是那一處多會吃墨 */
export function makeGrain(ratio: number) {
  const layer = (seed: number, across: number, down: number) => {
    const [nx, ny] = [across, down].map((size) => max(2, round(GRAIN / (size * ratio))));
    return (x: number, y: number) => {
      const [u, v] = [(x / GRAIN) * nx, (y / GRAIN) * ny];
      const [i, j] = [floor(u), floor(v)];
      const [s, t] = [smooth(0, 1, u - i), smooth(0, 1, v - j)];
      const at = (p: number, q: number) => speckle(((i + p) % nx) + seed * 31, ((j + q) % ny) + seed * 17);
      return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
    };
  };
  const [leanX, fineX, leanY, fineY, blot, fleck, thread, cross] = [layer(1, 46, 46), layer(2, 9, 9), layer(3, 46, 46), layer(4, 9, 9), layer(5, 30, 30), layer(8, 7, 7), layer(6, 14, 3), layer(7, 3, 14)];
  const data = new Uint8ClampedArray(GRAIN * GRAIN * 4);
  for (let y = 0, at = 0; y < GRAIN; y++) for (let x = 0; x < GRAIN; x++, at += 4) {
    data[at] = 255 * (leanX(x, y) * 0.62 + fineX(x, y) * 0.38);
    data[at + 1] = 255 * (leanY(x, y) * 0.62 + fineY(x, y) * 0.38);
    data[at + 2] = 255 * (blot(x, y) * 0.52 + fleck(x, y) * 0.28 + thread(x, y) * 0.1 + cross(x, y) * 0.1);
    data[at + 3] = 255;
  }
  return new ImageData(data, GRAIN, GRAIN);
}

/** 底下那層墨有多濃。core 是字本身的墨、halo 是滲出來的、wet 是淡墨、grain 是紙多會吃墨 */
export function soak(core: number, halo: number, wet: number, grain: number) {
  const edge = wet + (grain - 0.5) * 0.2;
  const inside = wet > 0.01 ? smooth(0.08, 0.27, edge) : 0;
  const pale = inside * (0.01 + 0.16 * wet * wet + 0.024 * (1 - smooth(0.18, 0.34, edge)));
  return min(0.93, core * 0.62 + halo * (0.06 + 0.24 * grain) + clamp(pale));
}
/** 和上面同一條式子，給顯示卡用 */
export const SOAK = `
float soak(float core, float halo, float wet, float grain) {
  float edge = wet + (grain - .5) * .2;
  float inside = wet > .01 ? smoothstep(.08, .27, edge) : 0.;
  float pale = inside * (.01 + .16 * wet * wet + .024 * (1. - smoothstep(.18, .34, edge)));
  return min(.93, core * .62 + halo * (.06 + .24 * grain) + pale);
}`;
