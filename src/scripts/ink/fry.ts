/**
 * 小魚和鯊魚是同一枝筆畫的：從上往下看，一片有濃有淡的墨，再用深淺不同的小字元堆出來。
 * 字比鯊魚身上的小一號，所以胸鰭、鰓、分岔的尾巴都還看得清楚。
 * 每種彎法先畫好排成一列，游的時候挑一格，轉到要的方向貼上去。
 */
import { clamp, noise, smooth, speckle, type Rgb } from '../ascii/noise';
import { fit } from '../ascii/print';
import { between } from './brush';
import { wear } from './engrave';

const { abs, ceil, cos, floor, max, PI, round, sin } = Math;

/** 幾種彎法；圖存成兩倍大，拋在空中放大時也清楚 */
const [BENDS, SHARP] = [13, 2];
/** 尾巴甩到最旁邊時偏多少（以身長計） */
export const SWAY = 0.24;
/** 一個字多寬、多高（以身長計） */
const GRAIN = [0.106, 0.166];
/** 半寬，從吻到尾柄，以身長計 */
const AT = [0, 0.03, 0.1, 0.2, 0.32, 0.45, 0.58, 0.7, 0.78];
const HALF = [0.012, 0.05, 0.095, 0.125, 0.132, 0.115, 0.082, 0.045, 0.028];
/** 胸鰭、腹鰭、尾鰭：沿身體的位置和橫向，以身長計；尾鰭一長一短 */
const FINS = [
  [[0.25, 0.09], [0.36, 0.2], [0.47, 0.265], [0.44, 0.17], [0.4, 0.1]],
  [[0.25, -0.09], [0.35, -0.19], [0.45, -0.24], [0.43, -0.16], [0.4, -0.1]],
  [[0.56, 0.07], [0.64, 0.135], [0.67, 0.12], [0.65, 0.05]],
  [[0.56, -0.07], [0.63, -0.125], [0.66, -0.11], [0.65, -0.05]],
  [[0.74, 0.03], [0.86, 0.1], [1.02, 0.215], [0.95, 0.09], [0.9, 0.005], [0.93, -0.07], [0.98, -0.165], [0.85, -0.085], [0.74, -0.03]],
];

/** 一尾要貼的樣子；x、y 是吻的位置，都是 CSS 像素 */
export interface Fry { x: number; y: number; angle: number; long: number; lean: number; alpha: number }
/** 大張的第幾格、貼在畫面哪裡（中心、邊長，實際像素）、轉多少 */
export interface Stamp { bend: number; to: [x: number, y: number, size: number]; angle: number; alpha: number }

export function makeFry(long: number, ratio: number) {
  /** 一格的邊長；魚身中段在正中央，怎麼轉都不會超出去 */
  const cell = ceil(long * ratio * SHARP * 1.5);
  const full = long * ratio * SHARP;

  return {
    cell,
    width: cell * BENDS,
    /** 深淺色各一張；pick 挑出最像那一格明暗的字 */
    sheet(ink: Rgb, pick: (parts: number[]) => string) {
      const [w, h] = [cell * BENDS, cell];
      const layer = () => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
      const [body, wash, pen] = [layer(), layer(), layer()];
      const tint = (alpha: number) => `rgb(${ink.join(' ')} / ${alpha})`;
      const leans = Array.from({ length: BENDS }, (_, b) => (b / (BENDS - 1)) * 2 - 1);
      const middle = (s: number, lean: number) => lean * SWAY * max(0, s) ** 2.2;
      for (const [b, lean] of leans.entries()) {
        const spot = (s: number, side: number): [number, number] => [b * cell + cell / 2 + (0.5 - s) * full, cell / 2 + (middle(s, lean) + side) * full];
        body.beginPath();
        for (let k = 0; k <= 24; k++) body.lineTo(...spot((k / 24) * 0.78, between((k / 24) * 0.78, AT, HALF)));
        for (let k = 24; k >= 0; k--) body.lineTo(...spot((k / 24) * 0.78, -between((k / 24) * 0.78, AT, HALF)));
        body.fill();
        for (const fin of FINS) {
          body.beginPath();
          // 鰭的邊是弧的，不是尖角
          for (const [k, [s, side]] of fin.entries()) {
            const [from, to] = [spot(s, side), fin[k + 1] && spot((s + fin[k + 1][0]) / 2, (side + fin[k + 1][1]) / 2)];
            if (!k) body.moveTo(...from);
            else if (to) body.quadraticCurveTo(...from, ...to);
            else body.lineTo(...from);
          }
          body.fill();
        }
      }
      // 邊緣咬出一點參差
      wear(body.canvas, ratio, 6.1, () => 1);
      const solid = body.getImageData(0, 0, w, h).data;

      /** 這一點的墨多濃：頭和肩頓筆，兩側收邊，背脊透光，往尾巴越來越乾 */
      const tone = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return 0;
        const filled = solid[(floor(y) * w + floor(x)) * 4 + 3] / 255;
        if (!filled) return 0;
        const b = floor(x / cell);
        const s = 0.5 - (x - b * cell - cell / 2) / full;
        const off = (y - cell / 2) / full - middle(s, leans[b]);
        const half = between(s, AT, HALF);
        const side = off / half;
        // 鰭和尾巴是淡墨，順著鰭骨有一絲一絲的
        if (abs(side) > 1.08 || s > 0.78) return filled * (0.34 + 0.34 * noise(s * 9 - abs(off) * 14, off * 44, 2.7));
        const back = 1 - smooth(0.12, 0.62, abs(side + 0.16 * sin(s * 8)));
        const load = 0.93 - 0.3 * smooth(0.3, 0.8, s) - 0.6 * back * smooth(0.12, 0.3, s) + 0.24 * (noise(s * 6, side * 2.2, 8.2) - 0.5);
        // 鰓後面留一道白
        const gill = 1 - smooth(0.008, 0.026, abs(s - 0.2 - 0.045 * (1 - side * side)));
        return filled * clamp(load - 0.5 * gill * smooth(0.15, 0.5, abs(side)), 0.16, 1);
      };

      // 底下的淡墨：和字用同一份濃淡
      const image = wash.createImageData(w, h);
      for (let y = 0, at = 0; y < h; y++) for (let x = 0; x < w; x++, at += 4) {
        const v = solid[at + 3] && tone(x, y);
        if (!v) continue;
        [image.data[at], image.data[at + 1], image.data[at + 2]] = ink;
        image.data[at + 3] = 255 * (0.16 + 0.46 * v ** 1.5);
      }
      wash.putImageData(image, 0, 0);

      const [gx, gy] = GRAIN.map((part) => part * full);
      fit(pen, gx);
      pen.font = `bold ${pen.font}`;
      for (let b = 0; b < BENDS; b++) for (let j = 0; j < cell / gy; j++) for (let i = 0; i < cell / gx; i++) {
        const [x, y] = [b * cell + i * gx, j * gy];
        const parts = Array.from({ length: 6 }, (_, n) => tone(x + ((n & 1) * 0.46 + 0.27) * gx, y + ((n >> 1) * 0.32 + 0.18) * gy));
        const most = max(...parts);
        if (most < 0.08) continue;
        pen.fillStyle = tint(0.55 + 0.45 * most);
        pen.fillText(pick(parts), x + gx / 2, y + gy * 0.52);
      }
      // 字不超出身形，輪廓才清楚
      pen.globalCompositeOperation = 'destination-in';
      pen.drawImage(body.canvas, 0, 0);
      pen.globalCompositeOperation = 'source-over';
      // 收筆：幾根筆毛順著尾巴甩出去
      pen.lineCap = 'round';
      for (const [b, lean] of leans.entries()) for (let n = 0; n < 6; n++) {
        const side = (n / 5) * 2 - 1;
        const to = 1 + 0.14 * speckle(n, 5);
        const place = (s: number, off: number): [number, number] => [b * cell + cell / 2 + (0.5 - s) * full, cell / 2 + (middle(s, lean) + off) * full];
        pen.strokeStyle = tint(0.16 + 0.3 * speckle(n, 7));
        pen.lineWidth = (0.01 + 0.012 * speckle(n, 9)) * full;
        pen.beginPath();
        pen.moveTo(...place(0.86, side * 0.07));
        pen.lineTo(...place(to, side * 0.19));
        pen.stroke();
      }

      // 淡墨滲進紙裡：縮小再放大，邊就軟了；和鯊魚一樣外面有一圈暈
      const soft = new OffscreenCanvas(ceil(w / (4 * ratio)), ceil(h / (4 * ratio)));
      const thin = soft.getContext('2d')!;
      thin.imageSmoothingQuality = 'high';
      thin.drawImage(wash.canvas, 0, 0, soft.width, soft.height);
      const both = new OffscreenCanvas(w, h);
      const out = both.getContext('2d')!;
      out.imageSmoothingQuality = 'high';
      out.globalAlpha = 0.6;
      out.drawImage(soft, 0, 0, w, h);
      out.drawImage(wash.canvas, 0, 0);
      out.globalAlpha = 1;
      out.drawImage(pen.canvas, 0, 0);
      return both;
    },
    stamp({ x, y, angle, long: wanted, lean, alpha }: Fry): Stamp {
      return {
        bend: round(((clamp(lean, -1, 1) + 1) / 2) * (BENDS - 1)),
        to: [(x - cos(angle) * wanted * 0.5) * ratio, (y - sin(angle) * wanted * 0.5) * ratio, (cell / SHARP) * (wanted / long)],
        angle: angle % (2 * PI), alpha,
      };
    },
  };
}
