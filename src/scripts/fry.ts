import { HUE } from './palette';
import type { Koi, Point } from './koi';
import type { Ripple } from './water';

/** 小魚苗：成群跟著一個看不見的領頭點游，彼此保持一點距離；大魚靠近或水面有動靜就散開，再慢慢聚回來。 */
interface Fry extends Point {
  heading: number;
  speed: number;
  beat: number;
  length: number;
  hue: number;
  /** 受驚的程度，1 是剛被嚇到 */
  fright: number;
  seed: number;
}
export interface Shoal { lead: Point; goal: Point; until: number; fry: Fry[] }

type Plot = (x: number, y: number, glyph: string, hue: number, tone: number) => void;
const TAU = Math.PI * 2;
const turnTo = (from: number, to: number) => ((((to - from) % TAU) + TAU * 1.5) % TAU) - Math.PI;
/** 每群幾條、主要是什麼顏色 */
const SHOALS: [number, number, number][] = [[11, HUE.red, HUE.gold], [8, HUE.black, HUE.black], [7, HUE.gold, HUE.white]];

/** 一群一群放進 shoals；spot 會挑看得見水面、離已經放好的幾群遠的地方 */
export function addShoals(shoals: Shoal[], count: number, scale: number, spot: () => Point) {
  for (const [group, [size, main, other]] of SHOALS.slice(0, count).entries()) {
    const lead = spot();
    shoals.push({
      lead, goal: { ...lead }, until: 0,
      fry: Array.from({ length: size }, (_, i): Fry => ({
        x: lead.x + Math.cos(i * 2.4) * (12 + i * 5), y: lead.y + Math.sin(i * 2.4) * (12 + i * 5),
        heading: i, speed: 20, beat: i * 1.7, length: (20 + ((i * 7) % 4) * 4) * scale, hue: i % 4 === 3 ? other : main, fright: 0, seed: group * 11 + i * 1.9,
      })),
    });
  }
}

export function dart(shoals: Shoal[], dt: number, clock: number, school: Koi[], ripples: Ripple[], spot: () => Point) {
  for (const shoal of shoals) {
    const { lead, fry } = shoal;
    if (clock > shoal.until || Math.hypot(shoal.goal.x - lead.x, shoal.goal.y - lead.y) < 30) {
      shoal.goal = spot();
      shoal.until = clock + 25;
    }
    const far = Math.hypot(shoal.goal.x - lead.x, shoal.goal.y - lead.y) || 1;
    lead.x += ((shoal.goal.x - lead.x) / far) * 17 * dt;
    lead.y += ((shoal.goal.y - lead.y) / far) * 17 * dt;

    for (const one of fry) {
      // 每條繞著領頭點有自己的位置，慢慢換來換去
      const orbit = 26 + 20 * Math.sin(one.seed * 3.1 + clock * 0.13);
      let ax = (lead.x + Math.cos(one.seed * 2.4 + clock * 0.09) * orbit - one.x) / 60;
      let ay = (lead.y + Math.sin(one.seed * 2.4 + clock * 0.09) * orbit - one.y) / 60;
      const pull = Math.hypot(ax, ay);
      if (pull > 1.4) { ax *= 1.4 / pull; ay *= 1.4 / pull; }
      for (const other of fry) {
        if (other === one) continue;
        const [dx, dy] = [one.x - other.x, one.y - other.y];
        const d = Math.hypot(dx, dy) || 1;
        if (d < 26) { ax += (dx / d) * (1 - d / 26) * 1.8; ay += (dy / d) * (1 - d / 26) * 1.8; }
      }
      let fear = 0;
      const flee = (x: number, y: number, reach: number) => {
        const [dx, dy] = [one.x - x, one.y - y];
        const d = Math.hypot(dx, dy) || 1;
        if (d >= reach) return;
        const near = 1 - d / reach;
        ax += (dx / d) * near * 6;
        ay += (dy / d) * near * 6;
        fear = Math.max(fear, near);
      };
      for (const { spine, length } of school) for (const joint of [0, 5, 10]) flee(spine[joint].x, spine[joint].y, length * 0.16 + 46);
      for (const { x, y, age, strength } of ripples) if (age < 0.6 && strength > 1) flee(x, y, 170);
      one.fright = Math.max(fear, one.fright - dt * 0.7);

      const wish = Math.hypot(ax, ay);
      // 平常一頓一頓地游，受驚時衝刺
      const cruise = (10 + 26 * Math.min(1, wish)) * (0.75 + 0.35 * Math.sin(clock * 1.7 + one.seed * 4));
      one.speed += (cruise + one.fright * 95 - one.speed) * Math.min(1, dt * 4);
      const swing = turnTo(one.heading, Math.atan2(ay, ax));
      one.heading += Math.max(-1, Math.min(1, swing)) * Math.min(1, dt * (2 + one.fright * 6)) * Math.min(1, wish * 3);
      one.beat += dt * (5 + one.speed * 0.16);
      one.x += Math.cos(one.heading) * one.speed * dt;
      one.y += Math.sin(one.heading) * one.speed * dt;
    }
  }
}

/** 頭圓、身體一小段、尾巴細細地擺；底下有一點影子 */
export function plotShoal({ fry }: Shoal, plot: Plot) {
  const each = (one: Fry, visit: (x: number, y: number, t: number) => void) => {
    const [cos, sin] = [Math.cos(one.heading), Math.sin(one.heading)];
    const steps = Math.ceil(one.length / 3);
    // 從尾巴畫到頭，頭才會蓋在最上面
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const sway = Math.sin(one.beat - t * 3) * one.length * 0.16 * t * t;
      visit(one.x - cos * one.length * t - sin * sway, one.y - sin * one.length * t + cos * sway, t);
    }
  };
  for (const one of fry) each(one, (x, y) => plot(x + 9, y + 15, '.', HUE.shadow, 6));
  for (const one of fry) {
    each(one, (x, y, t) => {
      if (t > 0.72) plot(x, y, Math.abs(Math.cos(one.heading)) > 0.6 ? '~' : '|', HUE.fin, 12);
      else plot(x, y, t < 0.2 ? 'o' : '=', one.hue, t < 0.2 ? 9 : 13);
    });
  }
}
