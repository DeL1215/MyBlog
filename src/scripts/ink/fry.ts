/**
 * 小魚的樣子：先有邊緣乾淨的剪影，再用小字元填滿，做法和朱紅的字一樣，所以這麼小隻也看得出輪廓。
 * 每個方向、每種彎法先畫好排成一大張，游的時候挑一格貼上去。
 */
import { clamp, type Rgb } from '../ascii/noise';
import { between } from './brush';
import { engrave } from './engrave';

const { ceil, cos, PI, round, sin } = Math;

/** 幾個方向、幾種彎法 */
const [WAYS, BENDS] = [48, 5];
/** 尾巴甩到最旁邊時偏多少（以身長計） */
export const SWAY = 0.24;
/** 從吻到尾柄的半寬：尖頭、圓肚、細尾柄 */
const [AT, HALF] = [[0, 0.03, 0.12, 0.3, 0.5, 0.68, 0.8], [0.012, 0.055, 0.108, 0.135, 0.1, 0.05, 0.026]];

/** 一尾要貼的樣子；x、y 是吻的位置，都是 CSS 像素 */
export interface Fry { x: number; y: number; angle: number; long: number; lean: number; alpha: number }
/** 從大張的哪一格、貼到畫面哪裡，都是實際像素 */
export interface Stamp { from: [number, number, number]; to: [number, number, number]; alpha: number }

export function makeFry(long: number, ratio: number, grain: [number, number], pick: (parts: number[]) => string) {
  /** 一格的邊長；魚身中段在正中央 */
  const cell = ceil(long * ratio * 1.4);
  const full = long * ratio;

  /** 沿著身體 s、往旁邊 side 的點；尾巴越後面甩得越開 */
  const spot = (s: number, side: number, lean: number): [number, number] => {
    const slope = 2.2 * lean * SWAY * s ** 1.2;
    const turn = 1 / Math.hypot(1, slope);
    return [(0.5 - s + side * slope * turn) * full, (lean * SWAY * s ** 2.2 + side * turn) * full];
  };
  function outline(pen: OffscreenCanvasRenderingContext2D, lean: number) {
    const trace = (points: [s: number, side: number][]) => {
      pen.beginPath();
      points.forEach(([s, side], i) => pen[i ? 'lineTo' : 'moveTo'](...spot(s, side, lean)));
      pen.closePath();
      pen.fill();
    };
    const body = Array.from({ length: 19 }, (_, i) => (i / 18) * 0.82);
    trace([...body.map((s): [number, number] => [s, between(s, AT, HALF)]), ...body.reverse().map((s): [number, number] => [s, -between(s, AT, HALF)])]);
    // 尾鰭分叉、胸鰭往後撇
    trace([[0.77, 0], [0.9, 0.075], [1.04, 0.15], [0.94, 0.02], [0.94, -0.02], [1.04, -0.15], [0.9, -0.075]]);
    for (const side of [-1, 1]) trace([[0.25, side * 0.11], [0.35, side * 0.2], [0.42, side * 0.215], [0.38, side * 0.11]]);
  }

  return {
    /** 深淺色各一張 */
    sheet(ink: Rgb, day: boolean) {
      const shape = new OffscreenCanvas(cell * WAYS, cell * BENDS);
      const pen = shape.getContext('2d', { willReadFrequently: true })!;
      for (let b = 0; b < BENDS; b++) for (let w = 0; w < WAYS; w++) {
        const angle = (w / WAYS) * 2 * PI;
        pen.setTransform(cos(angle), sin(angle), -sin(angle), cos(angle), (w + 0.5) * cell, (b + 0.5) * cell);
        outline(pen, (b / (BENDS - 1)) * 2 - 1);
      }
      pen.setTransform(1, 0, 0, 1, 0, 0);
      const { paste, letters } = engrave({ shape, grain, red: ink, day, pick, bleed: 0, weight: () => 0.6 });
      // 底下的墨很淡，只托住輪廓；看到的主要是字
      const both = new OffscreenCanvas(shape.width, shape.height);
      const over = both.getContext('2d', { willReadFrequently: true })!;
      over.globalAlpha = 0.42;
      over.drawImage(paste, 0, 0);
      over.globalAlpha = 1;
      for (let k = 0; k < 2; k++) over.drawImage(letters, 0, 0);
      return both;
    },
    stamp({ x, y, angle, long: wanted, lean, alpha }: Fry): Stamp {
      const w = ((round((angle / (2 * PI)) * WAYS) % WAYS) + WAYS) % WAYS;
      const b = round(((clamp(lean, -1, 1) + 1) / 2) * (BENDS - 1));
      const across = cell * (wanted / long);
      const [cx, cy] = [(x - cos(angle) * wanted * 0.5) * ratio, (y - sin(angle) * wanted * 0.5) * ratio];
      return { from: [w * cell, b * cell, cell], to: [cx - across / 2, cy - across / 2, across], alpha };
    },
  };
}
