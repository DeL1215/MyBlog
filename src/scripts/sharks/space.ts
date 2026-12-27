/** 小型的立體繪圖：把格狀的曲面投影到畫面上，近的蓋住遠的。鏡頭在水裡，從正上方往下看 */
import { clamp, type Rgb } from '../ascii/noise';

const { sin, cos, max, min, floor, ceil, hypot, PI } = Math;
export type Vec = [number, number, number];

export const add = (a: Vec, b: Vec, t = 1): Vec => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
export const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: Vec) => hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => { const l = size(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 一片 across × along 的曲面，points 是每個點的位置（公尺，或以身長為 1） */
export interface Surface {
  along: number;
  across: number;
  points: Float32Array;
  /** 這一點的顏色；u 沿著長度、v 繞著截面，0 到 1 */
  skin(u: number, v: number): Rgb;
  /** 花紋存成多細的圖，預設 16×16 */
  grain?: [number, number];
  /** 花紋算一次就存起來 */
  paint?: Float32Array;
  /** 繞一圈封起來的；背對鏡頭的那一半不用畫 */
  closed?: boolean;
}

/** 沿著一條線的圓管，每個節點有自己的粗細 */
export function tube(line: Vec[], radii: number | number[], skin: Surface['skin'], across = 8): Surface {
  const points = new Float32Array(line.length * (across + 1) * 3);
  line.forEach((at, i) => {
    const way = unit(minus(line[min(line.length - 1, i + 1)], line[max(0, i - 1)]));
    const side = unit(cross(way, Math.abs(way[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const up = cross(side, way);
    const r = typeof radii === 'number' ? radii : radii[i];
    for (let k = 0; k <= across; k++) {
      const turn = (k / across) * 2 * PI;
      const p = add(add(at, up, cos(turn) * r), side, sin(turn) * r);
      points.set(p, (i * (across + 1) + k) * 3);
    }
  });
  return { along: line.length, across: across + 1, points, skin, closed: true };
}

export interface View {
  width: number;
  height: number;
  /** 投影到畫面：x、y 是取樣點，z 是離鏡頭多遠 */
  project(p: Vec): Vec;
  /** 畫面上的一點對應到水裡某個深度的哪裡 */
  pick(x: number, y: number, level: number): Vec;
  /** 距離 1 公尺時，一公尺佔幾個取樣點 */
  scale: [number, number];
}

/** 鏡頭離籠子多高 */
const AWAY = 12;
const EYE: Vec = [0, 1, 0];

export function makeView(width: number, height: number, metre: [number, number]): View {
  const scale: [number, number] = [metre[0] * AWAY, metre[1] * AWAY];
  const [cx, cy] = [width / 2, height * 0.5];
  return {
    width, height, scale,
    project([x, y, z]) {
      const away = max(1.5, AWAY - y);
      return [cx + (x * scale[0]) / away, cy + (z * scale[1]) / away, away];
    },
    pick(x, y, level) {
      const away = AWAY - level;
      return [((x - cx) / scale[0]) * away, level, ((y - cy) / scale[1]) * away];
    },
  };
}

export interface Canvas {
  view: View;
  /** 每個取樣點上最近的東西有多遠 */
  depth: Float32Array;
  put(at: number, x: number, y: number, r: number, g: number, b: number, away: number): void;
}

const room = { screen: new Float32Array(0), light: new Float32Array(0), front: new Float32Array(0) };

/** 光線：朝上的程度和位置決定多亮 */
export type Light = (p: Vec, normal: Vec) => number;

function bake({ skin }: Surface, fine: number, round: number) {
  const paint = new Float32Array(fine * round * 3);
  for (let u = 0; u < fine; u++) for (let v = 0; v < round; v++) paint.set(skin((u + 0.5) / fine, (v + 0.5) / round), (u * round + v) * 3);
  return paint;
}

/** place 把模型上的點放進水裡 */
export function draw({ view, depth, put }: Canvas, surface: Surface, place: (x: number, y: number, z: number) => Vec, light: Light) {
  const { along, across, points, closed } = surface;
  const [fine, round] = surface.grain ?? [16, 16];
  const paint = (surface.paint ??= bake(surface, fine, round));
  const count = along * across;
  if (room.screen.length < count * 3) room.screen = new Float32Array(count * 3), room.light = new Float32Array(count), room.front = new Float32Array(count);
  const { screen, light: lit, front } = room;
  const world: Vec[] = new Array(count);
  for (let i = 0; i < count; i++) {
    world[i] = place(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
    screen.set(view.project(world[i]), i * 3);
  }
  // 中間那一圈的法線朝外還是朝內，整片都一樣
  let outward = 1;
  if (closed) {
    const ring = (along >> 1) * across;
    const half = (across - 1) >> 1;
    const next = along > 2 ? ring + across : ring - across;
    const normal = cross(minus(world[next], world[ring]), minus(world[ring + 1], world[ring]));
    outward = Math.sign(dot(normal, minus(world[ring], world[ring + half]))) * (along > 2 ? 1 : -1) || 1;
  }
  for (let j = 0; j < along; j++) for (let k = 0; k < across; k++) {
    const i = j * across + k;
    let normal = unit(cross(
      minus(world[min(along - 1, j + 1) * across + k], world[max(0, j - 1) * across + k]),
      minus(world[j * across + min(across - 1, k + 1)], world[j * across + max(0, k - 1)]),
    ));
    const facing = dot(normal, EYE);
    front[i] = facing * outward;
    if (closed ? front[i] < -0.25 : false) continue;
    if (facing < 0) normal = [-normal[0], -normal[1], -normal[2]];
    lit[i] = light(world[i], normal);
  }
  const triangle = (a: number, b: number, c: number, uv: number[]) => {
    const [ax, ay, bx, by, cx, cy] = [screen[a * 3], screen[a * 3 + 1], screen[b * 3], screen[b * 3 + 1], screen[c * 3], screen[c * 3 + 1]];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-4) return;
    const [left, right] = [max(0, ceil(min(ax, bx, cx) - 0.5)), min(view.width - 1, floor(max(ax, bx, cx) + 0.5))];
    const [top, bottom] = [max(0, ceil(min(ay, by, cy) - 0.5)), min(view.height - 1, floor(max(ay, by, cy) + 0.5))];
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const p = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
      const q = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
      const r = 1 - p - q;
      if (p < -0.001 || q < -0.001 || r < -0.001) continue;
      const at = y * view.width + x;
      const away = p * screen[a * 3 + 2] + q * screen[b * 3 + 2] + r * screen[c * 3 + 2];
      if (away >= depth[at]) continue;
      depth[at] = away;
      const bright = p * lit[a] + q * lit[b] + r * lit[c];
      const u = min(fine - 1, max(0, floor((p * uv[0] + q * uv[2] + r * uv[4]) * fine)));
      const v = min(round - 1, max(0, floor((p * uv[1] + q * uv[3] + r * uv[5]) * round)));
      const from = (u * round + v) * 3;
      put(at, x, y, paint[from] * bright, paint[from + 1] * bright, paint[from + 2] * bright, away);
    }
  };
  for (let j = 0; j < along - 1; j++) for (let k = 0; k < across - 1; k++) {
    const a = j * across + k;
    if (closed && max(front[a], front[a + 1], front[a + across], front[a + across + 1]) < 0) continue;
    const [u0, u1, v0, v1] = [j / (along - 1), (j + 1) / (along - 1), k / (across - 1), (k + 1) / (across - 1)];
    triangle(a, a + 1, a + across, [u0, v0, u0, v1, u1, v0]);
    triangle(a + 1, a + across + 1, a + across, [u0, v1, u1, v1, u1, v0]);
  }
}

/** 沿著一串數字平滑地取值 */
export function curve(xs: number[], ys: number[], x: number) {
  let i = 1;
  while (i < xs.length - 1 && xs[i] < x) i++;
  const t = clamp((x - xs[i - 1]) / (xs[i] - xs[i - 1]));
  const slope = (k: number) => (k <= 0 || k >= xs.length - 1 ? 0 : (ys[k + 1] - ys[k - 1]) / (xs[k + 1] - xs[k - 1])) * (xs[i] - xs[i - 1]);
  const [m0, m1] = [i === 1 ? (ys[1] - ys[0]) * 1.4 : slope(i - 1), slope(i)];
  return (2 * t ** 3 - 3 * t ** 2 + 1) * ys[i - 1] + (t ** 3 - 2 * t ** 2 + t) * m0 + (3 * t ** 2 - 2 * t ** 3) * ys[i] + (t ** 3 - t ** 2) * m1;
}
