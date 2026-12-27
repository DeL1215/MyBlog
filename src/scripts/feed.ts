import { HUE } from './palette';
import type { Koi, Point } from './koi';

/** 飼料：點水面灑下幾粒，慢慢漂開。魚嘴碰到就吃掉，沒吃完的會沉下去。from 是點的位置，wait 是還有幾秒才落到水面，size 由小到大是 0、1、2 */
export interface Pellet extends Point { from: Point; dx: number; dy: number; wait: number; age: number; hue: number; tone: number; size: number }

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
/** 一次灑幾粒、灑開的範圍、水面上最多幾粒 */
const HANDFUL = 9;
const REACH = 62;
const MOST = 72;
/** 從多高撒下來、落多久 */
const DROP = 58;
const FALL = 0.42;
/** 金色的一般飼料，混著橘色和偏紅的孔雀魚飼料 */
const MIX = [HUE.grain, HUE.grain, HUE.grain, HUE.grain, HUE.apricot, HUE.apricot, HUE.guppy, HUE.guppy, HUE.guppy];
/** 漂幾秒開始沉、幾秒沉完 */
const FLOAT = 14;
const SINK = 2;

/** 每次灑的位置、大小、顏色和先後都是隨機的，中間密、外圍疏 */
export function scatter(pellets: Pellet[], { x, y }: Point) {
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
    pellets.push({ from: { x, y }, x: x + spot.x, y: y + spot.y, dx: spot.x * 0.05 + Math.random() * 3 - 1.5, dy: spot.y * 0.05 + Math.random() * 3 - 1.5, wait: FALL + Math.random() * 0.22, age: 0, hue: MIX[Math.floor(Math.random() * MIX.length)], tone: 12 + Math.floor(Math.random() * 4), size: Math.floor(Math.random() * 3) });
  }
  // 太多時讓最早的先沉，不會突然消失
  for (const old of pellets.slice(0, Math.max(0, pellets.length - MOST))) old.age = Math.max(old.age, FLOAT + 0.8);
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

/** 影子落在下面的水裡；還在空中時，影子先在水面上等它 */
export function plotCrumbShadow(pellet: Pellet, cellWidth: number, plot: Plot) {
  const { x, y, wait, size } = pellet;
  if (wait > FALL) return;
  const { gx, gy } = flight(pellet);
  if (wait > 0) return plot(gx, gy, ' ', HUE.shadow, 8);
  for (let i = 0; i < Math.min(2, size + 1); i++) plot(x + 8 + i * cellWidth, y + 12, ' ', HUE.shadow, 8);
}

/** 從手上（點的位置上方）往外撒：gx、gy 是正下方的水面，lift 是離水面多高 */
function flight({ x, y, from, wait }: Pellet) {
  const t = Math.min(1, 1 - wait / FALL);
  return { gx: from.x + (x - from.x) * t, gy: from.y + (y - from.y) * t, lift: DROP * (1 - t * t) };
}

/** 大顆一格半、中顆一格、小顆是實心圓點；剛落水時兩旁濺起一點水 */
export function plotPellet(pellet: Pellet, cellWidth: number, plot: Plot) {
  const { x, y, wait, age, hue, tone, size } = pellet;
  if (wait > FALL) return;
  if (wait > 0) {
    const { gx, gy, lift } = flight(pellet);
    return plot(gx, gy - lift, size ? '█' : '●', hue, tone);
  }
  const left = 1 - Math.max(0, age - FLOAT) / SINK;
  if (left < 0.4) return plot(x, y, '.', HUE.shadow, 8);
  const shade = Math.round(tone * left);
  plot(x, y, size ? '█' : '●', hue, shade);
  if (size > 1) plot(x + cellWidth, y, '▌', hue, Math.max(0, shade - 5));
  if (age < 0.22) {
    plot(x - cellWidth, y, '(', HUE.foam, 4);
    plot(x + cellWidth * (size > 1 ? 2 : 1), y, ')', HUE.foam, 4);
  }
}
