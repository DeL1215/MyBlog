import { HUE } from './palette';
import type { Koi, Point } from './koi';

/** 飼料：點水面灑下幾粒，慢慢漂開。魚嘴碰到就吃掉，沒吃完的會沉下去。wait 是還有幾秒才落到水面，size 由小到大是 0、1、2 */
export interface Pellet extends Point { dx: number; dy: number; wait: number; age: number; tone: number; size: number }

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
/** 一次灑幾粒、灑開的範圍、水面上最多幾粒 */
const HANDFUL = 9;
const REACH = 62;
const MOST = 45;
/** 漂幾秒開始沉、幾秒沉完 */
const FLOAT = 14;
const SINK = 2;

/** 每次灑的位置、大小和先後都是隨機的，中間密、外圍疏 */
export function scatter(pellets: Pellet[], { x, y }: Point) {
  // 滿了就先不灑，等魚吃掉；硬擠掉舊的會一直閃
  if (pellets.length + HANDFUL > MOST) return;
  const handful: Point[] = [];
  for (let i = 0; i < HANDFUL; i++) {
    let spot = { x: 0, y: 0 };
    // 太靠近別粒就換個位置，試幾次就好
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const far = Math.random() ** 0.7 * REACH;
      spot = { x: Math.cos(angle) * far, y: Math.sin(angle) * far };
      if (handful.every((other) => Math.hypot(other.x - spot.x, other.y - spot.y) > 16)) break;
    }
    handful.push(spot);
    pellets.push({ x: x + spot.x, y: y + spot.y, dx: spot.x * 0.05 + Math.random() * 3 - 1.5, dy: spot.y * 0.05 + Math.random() * 3 - 1.5, wait: Math.random() * 0.5, age: 0, tone: 13 + Math.floor(Math.random() * 3), size: Math.floor(Math.random() * 3) });
  }
}

/** 漂動、被吃掉、沉下去，回傳還在水面上的 */
export function float(pellets: Pellet[], dt: number, school: Koi[], splash: (at: Point, strength: number) => void) {
  return pellets.filter((pellet) => {
    if ((pellet.wait -= dt) > 0) return true;
    pellet.age += dt;
    pellet.x += pellet.dx * dt;
    pellet.y += pellet.dy * dt;
    const eaten = school.some(({ spine: [head], length }) => Math.hypot(head.x - pellet.x, head.y - pellet.y) < 8 + length * 0.05);
    if (eaten) splash(pellet, 0.6);
    return !eaten && pellet.age < FLOAT + SINK;
  });
}

/** 飼料浮在水面，影子落在下面的水裡；小顆的太輕，沒有影子 */
export function plotCrumbShadow({ x, y, wait, size }: Pellet, cellWidth: number, plot: Plot) {
  if (wait > 0) return;
  for (let i = 0; i < size; i++) plot(x + 8 + i * cellWidth, y + 12, ' ', HUE.shadow, 8);
}

/** 大顆佔左右兩格，左邊受光、右邊暗一點；中顆一格；小顆是一個實心圓點 */
export function plotPellet({ x, y, wait, age, tone, size }: Pellet, cellWidth: number, plot: Plot, speck: (x: number, y: number, tone: number) => void) {
  if (wait > 0) return;
  const left = 1 - Math.max(0, age - FLOAT) / SINK;
  if (left < 0.4) return plot(x, y, '.', HUE.shadow, 8);
  if (!size) return speck(x, y, Math.round(tone * left));
  plot(x, y, ' ', HUE.gold, Math.round(tone * left));
  if (size > 1) plot(x + cellWidth, y, ' ', HUE.gold, Math.round((tone - 6) * left));
}
