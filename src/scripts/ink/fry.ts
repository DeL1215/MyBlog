/**
 * 小魚就是一行字：><(((o>。每個字都看得清楚，一個一個排在脊椎上，身體一彎字就跟著轉。
 * 同時也是一筆：頭墨濕而重，往尾巴越來越乾，拖出飛白；底下一層淡墨微微滲開。
 * 每種彎法先畫好排成一列，游的時候挑一格，轉到要的方向貼上去。
 */
import { clamp, noise, smooth, speckle, type Rgb } from '../ascii/noise';
import { fit } from '../ascii/print';
import { wear } from './engrave';

const { ceil, cos, PI, round, sin } = Math;

/** 幾種彎法；圖存成兩倍大，拋在空中放大時也清楚 */
const [BENDS, SHARP] = [13, 2];
/** 尾巴甩到最旁邊時偏多少（以身長計） */
export const SWAY = 0.24;
/** 從吻到尾：哪個字、在身體哪裡、括號那麼高的字是多高（以身長計） */
const LETTERS: [glyph: string, at: number, size: number][] = [
  ['>', 0.06, 0.44], ['o', 0.2, 0.42], ['(', 0.34, 0.44], ['(', 0.46, 0.42], ['(', 0.57, 0.34], ['<', 0.7, 0.46], ['>', 0.9, 0.74],
];

/** 淡墨的身形：在身體哪裡、半寬 */
const WASH = [[0.01, 0.01], [0.08, 0.09], [0.2, 0.15], [0.34, 0.175], [0.48, 0.155], [0.62, 0.1], [0.75, 0.035], [0.8, 0.035], [0.98, 0.15]];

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
    /** 深淺色各一張 */
    sheet(ink: Rgb) {
      const [w, h] = [cell * BENDS, cell];
      const layer = () => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
      const [wash, pen] = [layer(), layer()];
      fit(pen, 100);
      const { font } = pen;
      pen.font = `bold ${font}`;
      [pen.textAlign, pen.textBaseline] = ['center', 'middle'];
      const tint = (alpha: number) => `rgb(${ink.join(' ')} / ${alpha})`;
      for (let b = 0; b < BENDS; b++) {
        const lean = (b / (BENDS - 1)) * 2 - 1;
        const left = b * cell;
        const spot = (s: number): [number, number, number] => [left + cell / 2 + (0.5 - s) * full, cell / 2 + lean * SWAY * s ** 2.2 * full, -2.2 * lean * SWAY * s ** 1.2];
        // 淡墨的身形：頭頓下去墨最飽，往尾巴帶過去越來越淡
        const load = wash.createLinearGradient(left + cell / 2 + full / 2, 0, left + cell / 2 - full / 2, 0);
        load.addColorStop(0, tint(0.66));
        load.addColorStop(0.35, tint(0.42));
        load.addColorStop(1, tint(0.16));
        wash.fillStyle = load;
        wash.beginPath();
        for (const side of [1, -1]) for (let k = 0; k < WASH.length; k++) {
          const [at, half] = WASH[side > 0 ? k : WASH.length - 1 - k];
          const [x, y] = spot(at);
          wash.lineTo(x, y + side * half * full);
        }
        wash.fill();
        for (const [n, [glyph, at, size]] of LETTERS.entries()) {
          const [x, y, slope] = spot(at);
          const turn = Math.atan(slope);
          const zoom = (size * full) / 190;
          pen.setTransform(cos(turn) * zoom, sin(turn) * zoom, -sin(turn) * zoom, cos(turn) * zoom, x, y);
          pen.fillStyle = tint(1 - 0.07 * n);
          pen.fillText(glyph, 0, 0);
        }
        // 收筆：幾根筆毛順著尾巴甩出去
        pen.setTransform(1, 0, 0, 1, 0, 0);
        pen.lineCap = 'round';
        for (let n = 0; n < 9; n++) {
          const side = (n / 8) * 2 - 1;
          const [x, y] = spot(0.66 + 0.06 * speckle(n, 3));
          const [tx, ty] = spot(0.98 + 0.13 * speckle(n, 5));
          pen.strokeStyle = tint(0.2 + 0.45 * speckle(n, 7));
          pen.lineWidth = (0.012 + 0.02 * speckle(n, 9)) * full;
          pen.beginPath();
          pen.moveTo(x, y + side * 0.05 * full);
          pen.quadraticCurveTo((x + tx) / 2, (y + ty) / 2 + side * 0.03 * full, tx, ty + side * 0.17 * full);
          pen.stroke();
        }
      }
      // 邊緣咬出參差；越往尾巴筆越乾，順著筆拖出飛白
      wear(pen.canvas, ratio, 6.1, (x, y) => {
        const back = 1 - ((x * ratio) % cell) / cell;
        return 1 - (0.25 + 0.6 * back) * smooth(0.5, 0.72, noise(x / 11, y / 1.7, 3.4)) * smooth(0.25, 0.7, back);
      });
      // 淡墨滲進紙裡：縮小再放大，邊就軟了
      const soft = new OffscreenCanvas(ceil(w / (3 * ratio)), ceil(h / (3 * ratio)));
      const thin = soft.getContext('2d')!;
      thin.imageSmoothingQuality = 'high';
      thin.drawImage(wash.canvas, 0, 0, soft.width, soft.height);
      const both = new OffscreenCanvas(w, h);
      const out = both.getContext('2d')!;
      out.imageSmoothingQuality = 'high';
      out.drawImage(soft, 0, 0, w, h);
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
