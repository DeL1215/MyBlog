import { HUE } from './palette';
import type { Point } from './koi';

/** 夜晚的螢火蟲：飄在水面上，各自一明一滅。全暗的時候才悄悄換地方，所以看不到牠們飛遠。 */
export interface Firefly extends Point { home: Point; seed: number; age: number; glow: number; dark: number; light: number }

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
/** 慢慢亮起來要幾秒、慢慢暗下去要幾秒 */
const RISE = 0.7;
const FALL = 1.9;
/** 光暈由亮到暗，最低要多亮才畫 */
const HALO: [number, number][] = [[0.62, HUE.halo], [0.34, HUE.haze], [0.13, HUE.mist]];

const rest = () => ({ glow: 0.5 + Math.random() * 1.6, dark: 1.2 + Math.random() * 4 });

export function addFireflies(count: number, spot: (others: Point[]) => Point) {
  const flies: Firefly[] = [];
  for (let i = 0; i < count; i++) {
    const home = spot(flies.map((fly) => fly.home));
    // 一開始就有亮有暗
    flies.push({ ...home, home, seed: Math.random() * 100, age: (i * 1.3) % 4, light: 0, ...rest() });
    shine(flies[i]);
  }
  return flies;
}

function shine(fly: Firefly) {
  const { age, glow } = fly;
  const up = Math.min(1, age / RISE);
  const down = Math.max(0, Math.min(1, 1 - (age - RISE - glow) / FALL));
  fly.light = up * up * (3 - 2 * up) * down * down;
}

export function hover(flies: Firefly[], dt: number, clock: number, spot: (others: Point[]) => Point) {
  for (const fly of flies) {
    fly.age += dt;
    if (fly.age > RISE + fly.glow + FALL + fly.dark) {
      Object.assign(fly, rest(), { age: 0 });
      if (Math.random() < 0.6) fly.home = spot(flies.filter((other) => other !== fly).map(({ home }) => home));
    }
    shine(fly);
    const { seed, home } = fly;
    fly.x = home.x + 34 * Math.sin(clock * 0.31 + seed) + 13 * Math.sin(clock * 0.83 + seed * 2.3);
    fly.y = home.y + 22 * Math.sin(clock * 0.27 + seed * 1.7) + 9 * Math.sin(clock * 1.1 + seed * 0.6);
  }
}

/** warm 會照亮原本就在那裡的魚或葉子，照不到東西才畫光暈 */
export function plotFirefly({ x, y, light }: Firefly, scale: number, cellWidth: number, cellHeight: number, plot: Plot, warm: (x: number, y: number, by: number) => boolean) {
  if (light < 0.06) return;
  const reach = 42 * scale;
  for (let dy = -Math.ceil(reach / cellHeight); dy <= reach / cellHeight; dy++) {
    for (let dx = -Math.ceil(reach / cellWidth); dx <= reach / cellWidth; dx++) {
      const [px, py] = [x + dx * cellWidth, y + dy * cellHeight];
      // 用格子中心算距離，光暈才會圓
      const [cx, cy] = [(Math.floor(px / cellWidth) + 0.5) * cellWidth, (Math.floor(py / cellHeight) + 0.5) * cellHeight];
      const far = 1 - Math.hypot(cx - x, cy - y) / reach;
      if (far <= 0) continue;
      const power = light * far ** 1.3;
      const hue = HALO.find(([least]) => power > least)?.[1];
      if (hue && !warm(px, py, Math.round(power * 9))) plot(px, py, ' ', hue, 15);
    }
  }
  // 水面上的倒影：下方兩三道短短的橫線
  for (const [below, half] of [[52, 1], [66, 2], [80, 1]]) {
    for (let i = -half; i <= half; i++) {
      if (light > 0.35) plot(x + i * cellWidth, y + below * scale, '-', HUE.gleam, Math.round(light * (120 - below) / 5));
    }
  }
  plot(x, y, light > 0.45 ? '*' : '+', HUE.ember, Math.round(light * 15));
}
