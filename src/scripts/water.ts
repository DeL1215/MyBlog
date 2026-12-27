/**
 * 整個水面佈滿細密的橫向底紋，像織布一樣，隨著光慢慢流動；上面再浮著幾種線：
 * - 水流：粗的線像河道一樣蜿蜒，中間深、兩側淡，會慢慢改道。
 *   做法是把一排平行線左右推、上下推、再推一次；這種推法不會讓線相交或圍成圈。
 * - 水圈：幾處從中心一圈圈往外盪的粗線，慢慢出現、慢慢消失，再換地方。
 * - 葉子的水痕：貼著葉緣的圈，慢慢往外散、變淡。
 * - 漣漪：點水或偶爾落下的水滴，同心圓往外擴。
 * 顏色跟著位置和時間慢慢變：青、靛、苔綠，粗線靠光的那側帶一道水沫白。
 * 水流會繞開其他幾種線，不會疊在一起。
 */
import type { Point } from './koi';

/** 水圈的中心；size 是最外圈半徑，life 是總共維持幾秒 */
export interface Spring extends Point { age: number; life: number; size: number }
export interface Ripple extends Point { age: number; strength: number }
/** 葉子周圍多遠以內是水痕，水流到這裡為止 */
export const WAKE = 84;

const SPACING = 92;
const RING = 28;
const DROP_SPEED = 62;
const SPRING_RING = 42;

// 正弦查表，比 Math.sin 快很多，水面這種精度綽綽有餘
const SIZE = 2048;
const TABLE = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((i / SIZE) * Math.PI * 2));
const TURN = SIZE / (Math.PI * 2);
const sin = (v: number) => TABLE[(v * TURN) & (SIZE - 1)];
const cos = (v: number) => TABLE[(v * TURN + SIZE / 4) & (SIZE - 1)];

/** 回傳字元與深淺（0 最深）的編號 */
export type Paint = (glyph: string, tone: number, colour: Colour) => number;
type Colour = 'water' | 'indigo' | 'moss' | 'foam' | 'glint' | 'dusk';

export function makeWater(paint: Paint) {
  // 每種筆畫由深到淺先算好
  const brush = (colour: Colour) => {
    const [wave, flat, low, dot, up, down, side] = ['~', '-', '_', '.', '/', '\\', '|']
      .map((glyph) => Array.from({ length: 16 }, (_, tone) => paint(glyph, tone, colour)));
    return { wave, flat, low, dot, up, down, side };
  };
  type Brush = ReturnType<typeof brush>;
  const [teal, indigo, moss, foam, glint, dusk] = (['water', 'indigo', 'moss', 'foam', 'glint', 'dusk'] as const).map(brush);

  /** 底紋：每一列都是短短的橫線，亮暗沿著橫向拉長，像光碎在水面上 */
  function weave(x: number, y: number, t: number) {
    const drift = 1.7 * sin(y / 37 + t * 0.11) + 1.2 * sin(y / 13.7 - t * 0.07);
    const light = sin(x / 74 + drift + t * 0.1) + 0.75 * sin(x / 31 - y / 17 + drift * 0.6 - t * 0.13) + 0.6 * sin(y / 8.3 + x / 260 + t * 0.05);
    if (light > 1.75) return glint.wave[15];
    if (light > 1.15) return glint.flat[12];
    if (light > 0.45) return glint.flat[6];
    if (light > -0.4) return glint.flat[2];
    if (light > -1.2) return dusk.flat[5];
    return dusk.flat[11];
  }

  /** 這個位置的線用什麼顏色；交界處一格一格混過去，像水彩暈開 */
  function pick(x: number, y: number, t: number, shift: number) {
    const mood = sin(x / 270 + y / 350 + t * 0.05 + shift) + 0.7 * sin(y / 190 - x / 410 - t * 0.037 + shift * 1.7)
      + 0.3 * sin(x * 1.9 + y * 2.7);
    return mood > 0.5 ? indigo : mood < -0.55 ? moss : teal;
  }

  /** 粗線的一格：中間深、兩側淡，朝左上的那側受光 */
  function stroke(depth: number, lit: boolean, nx: number, ny: number, ink: Brush, light: number) {
    if (depth < 0.32) return along(nx, ny, ink, ink.wave, 3 + light);
    if (lit) return along(nx, ny, foam, foam.flat, depth < 0.7 ? 2 : 9);
    return depth < 0.68 ? along(nx, ny, ink, ink.flat, Math.min(13, 8 + light)) : ink.dot[12];
  }

  /** 依照線的走向選字元：橫的用 ~ 或 -，斜的用斜線，直的用直線 */
  function along(nx: number, ny: number, ink: Brush, level: number[], tone: number) {
    const [ax, ay] = [Math.abs(nx), Math.abs(ny)];
    if (ay > ax * 1.3) return level[tone];
    // 斜線的筆畫比較長，調淡一點，整條線的濃淡才一致
    return (ax > ay * 2.6 ? ink.side : nx * ny > 0 ? ink.up : ink.down)[Math.min(14, tone + 2)];
  }

  /** 圓圈上的一筆：依照切線方向選字元。d 是離線多遠，(nx, ny) 是法線 */
  function arc(d: number, nx: number, ny: number, ink: Brush, tone: number) {
    const [ax, ay] = [Math.abs(nx), Math.abs(ny)];
    if (Math.abs(d) > (ay > ax * 2 ? 5 : 3.2)) return 0;
    if (ay > ax * 2) return (d * ny < -2.5 ? ink.low : ink.flat)[tone];
    if (ax > ay * 3) return ink.side[tone];
    return (nx * ny > 0 ? ink.up : ink.down)[tone];
  }

  /**
   * 算出一格水面。x、y 是像素，t 是秒；away 是離最近葉子的距離，(nx, ny) 是從葉子往外的方向。
   */
  function lines(x: number, y: number, t: number, away: number, nx: number, ny: number, ripples: Ripple[], springs: Spring[]) {
    let clear = 0;

    if (away < WAKE) {
      // 圈從葉緣出發，越遠越淡；線斷斷續續才輕
      const k = away - ((t * 9) % RING);
      const d = k - Math.round(k / RING) * RING;
      const fade = away / WAKE;
      if (away < 12 || fade > 0.86 || sin(x / 95 + y / 120 + t * 0.12) < fade * 1.3 - 0.7) return 0;
      return arc(d, nx, ny, teal, 7 + Math.round(fade * 7));
    }

    for (const { x: cx, y: cy, age, strength } of ripples) {
      const [dx, dy] = [x - cx, y - cy];
      const front = age * DROP_SPEED;
      if (Math.abs(dx) > front + 24 || Math.abs(dy) > front + 24) continue;
      const r = Math.sqrt(dx * dx + dy * dy) || 1;
      const back = front - r;
      if (back < -24 || back > RING * 3.2) continue;
      const life = strength * (1 - age / 5);
      clear = Math.max(clear, Math.min(1, life * 3));
      // 最前面那圈最清楚，後面跟著兩圈
      const nth = Math.round(back / RING);
      if (nth < 0 || nth > 2) continue;
      const tone = Math.round(15 - life * (10 - nth * 2.5));
      if (tone > 14) continue;
      const mark = arc(back - nth * RING, -dx / r, -dy / r, foam, Math.max(2, tone));
      if (mark) return mark;
    }
    if (clear > 0.35) return 0;

    for (const { x: cx, y: cy, age, life, size } of springs) {
      const [dx, dy] = [x - cx, y - cy];
      const reach = size + 46;
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      // 稍微揉過的圓，才像水不像靶心
      const r = Math.sqrt(dx * dx + dy * dy) + 15 * sin(x / 76 + y / 190 + t * 0.15) + 12 * sin(y / 62 - x / 210 - t * 0.12);
      if (r > reach) continue;
      const show = Math.min(1, age / 7, (life - age) / 7);
      clear = Math.max(clear, show * Math.min(1, (reach - r) / 46));
      if (r > size) continue;
      // 越外圈越細越淡
      const force = show * (1 - (Math.max(0, r) / size) ** 2 * 0.75);
      const k = r - ((t * 5) % SPRING_RING);
      const ring = Math.round(k / SPRING_RING);
      const away = k - ring * SPRING_RING;
      const offset = Math.abs(away);
      const half = 14 * force;
      if (half < 3 || offset > half) continue;
      const lit = away * (dx * 0.6 + dy) < 0;
      return stroke(offset / half, lit, dx, dy, pick(x, y, t, cx), Math.round((1 - force) * 6));
    }

    // 水流：四次推移，同時記下每次的斜率，最後才知道線往哪走、離線多遠
    let u = y / 104 + t * 0.045;
    const x1 = x + 88 * sin(u);
    const x1y = (88 / 104) * cos(u);
    u = x1 / 158 + t * 0.06;
    const y1 = y + 104 * sin(u);
    let k = (104 / 158) * cos(u);
    const [y1x, y1y] = [k, 1 + k * x1y];
    u = y1 / 71 - t * 0.05;
    const x2 = x1 + 40 * sin(u);
    k = (40 / 71) * cos(u);
    const [x2x, x2y] = [1 + k * y1x, x1y + k * y1y];
    u = x2 / 93 - t * 0.04;
    k = (30 / 93) * cos(u);
    const [gx, gy] = [y1x + k * x2x, y1y + k * x2y];
    const steep = Math.sqrt(gx * gx + gy * gy) || 1;
    const flow = (y1 + 30 * sin(u)) / SPACING;
    const line = Math.round(flow);
    const offset = (Math.abs(line - flow) * SPACING) / steep;
    const lit = (flow - line) * (gx * 0.6 + gy) < 0;

    // 每條線自己有粗細變化，兩端收尖，像毛筆
    const swell = sin(x2 / 260 + line * 2.4 + t * 0.07) + 0.45 * sin(x2 / 118 - line * 1.7 - t * 0.05);
    const ink = swell + 0.55 - clear * 2.6;
    if (ink <= 0) return 0;
    // 線擠在一起的地方變細，彼此才留得出空隙
    const half = Math.min(7 + ink * 10, (SPACING * 0.36) / steep);
    if (offset > half) return 0;
    return stroke(offset / half, lit, gx, gy, pick(x, y, t, line * 0.5), ink < 0.5 ? 3 : 0);
  }

  return (...at: Parameters<typeof lines>) => lines(...at) || weave(at[0], at[1], at[2]);
}
