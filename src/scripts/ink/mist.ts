/**
 * 血：一滴朱砂掉進水裡。每一滴是幾千顆很細的色粉，跟著水裡的漩渦走，被拉長、摺起來。
 * 色粉分兩種：大半會慢慢滲開，像一片薄紗；其他排成幾條線，被水拉成細絲，疊在紗上面。
 * 濃淡不用另外算：剛落下時擠在一起所以濃，散開了自然就淡。鯊魚游過會把它拖走、推開。
 */
import { clamp, noise, smooth } from '../ascii/noise';

const { atan2, ceil, cos, exp, floor, hypot, max, min, PI, random, sin } = Math;

/** 帶著水走的東西：位置、速度（每秒像素）和影響多遠 */
export interface Pull { x: number; y: number; vx: number; vy: number; reach: number }
interface Bloom {
  x: number; y: number; age: number;
  /** 每顆色粉四個數：x、y，和剛咬下去時被甩出去的速度 */
  dust: Float32Array;
  /** 色粉最遠散到哪：左、上、右、下 */
  span: number[];
  /** 用漩渦圖的哪一塊、要不要左右反過來，每一滴才不會長得一樣 */
  shiftX: number; shiftY: number; flip: number;
}

/** 一滴從落下到完全看不見要幾秒 */
const LIFE = 11;
/** 同時最多幾滴；再多，最早的就散快一點 */
const MOST = 3;
/** 有多少色粉是排成細絲的，排成幾條 */
const [SILK, STRANDS] = [0.36, 7];
/** 漩渦圖一邊幾格；走出去就從另一邊反著回來 */
const TILE = 96;

/** wide、high 是朱紅的格數，stepX、stepY 是一格的 CSS 像素 */
export function makeMist(wide: number, high: number, stepX: number, stepY: number, size: number) {
  /** 每一格有多少血，每次重畫都從色粉重新數 */
  const thick = new Float32Array(wide * high);
  /** 小螢幕上的一滴不能跟著縮太小 */
  const scale = max(0.6, size);
  const blooms: Bloom[] = [];
  /** 要畫的色粉，四個一組：x、y、半徑、濃淡 */
  let dots = new Float32Array(0);
  let shown = 0;

  /** 兩張漩渦圖，慢慢從一張換到另一張，水才像活的。速度大約落在正負 1 之間 */
  const grain = 5 * scale;
  const swirls = [2.2, 47.6].map((seed) => {
    // 大小漩渦各轉一個角度，才不會看出橫平豎直的格子
    const push = (x: number, y: number) => noise((0.8 * x + 0.6 * y) / 13, (0.8 * y - 0.6 * x) / 13, seed) * 14 + noise((0.5 * x - 0.87 * y) / 8, (0.5 * y + 0.87 * x) / 8, seed + 9) * 6;
    const field = new Float32Array(TILE * TILE * 2);
    for (let j = 0, at = 0; j < TILE; j++) for (let i = 0; i < TILE; i++, at += 2) {
      field[at] = push(i, j + 0.5) - push(i, j - 0.5);
      field[at + 1] = push(i - 0.5, j) - push(i + 0.5, j);
    }
    return field;
  });
  const fold = (v: number) => {
    const at = ((v % (2 * TILE - 2)) + 2 * TILE - 2) % (2 * TILE - 2);
    return clamp(at < TILE - 1 ? at : 2 * TILE - 2 - at, 0, TILE - 1.001);
  };

  /** 鯊魚帶動的水每一大格算一次就好，同一格裡的色粉共用 */
  const wideCell = 26 * scale;
  const [cw, ch] = [ceil((wide * stepX) / wideCell) + 1, ceil((high * stepY) / wideCell) + 1];
  const [flowX, flowY, fresh] = [new Float32Array(cw * ch), new Float32Array(cw * ch), new Uint32Array(cw * ch)];
  let beat = 0;
  function drag(c: number, r: number, pulls: Pull[]) {
    const at = r * cw + c;
    if (fresh[at] === beat) return at;
    fresh[at] = beat;
    const [x, y] = [c * wideCell, r * wideCell];
    let [vx, vy, weight] = [0, 0, 0];
    for (const pull of pulls) {
      const [dx, dy] = [x - pull.x, y - pull.y];
      const far = (dx * dx + dy * dy) / (pull.reach * pull.reach);
      if (far > 3) continue;
      const w = exp(-far * 1.6);
      // 往前帶，也往兩旁擠開
      const push = (0.2 * hypot(pull.vx, pull.vy) * w) / (hypot(dx, dy) + 12 * size);
      vx += w * (pull.vx * 0.24 + dx * push);
      vy += w * (pull.vy * 0.24 + dy * push);
      weight += w;
    }
    const share = weight > 1 ? 1 / weight : 1;
    flowX[at] = vx * share;
    flowY[at] = vy * share;
    return at;
  }

  function drift(bloom: Bloom, seconds: number, pulls: Pull[]) {
    const { dust, age, shiftX, shiftY, flip } = bloom;
    const turn = 0.5 - 0.5 * cos(age * 0.95);
    const strong = (15 + 68 * exp(-age * 0.45)) * smooth(0, 0.35, age) * scale;
    const slow = exp(-seconds * 2.6);
    const [one, two] = swirls;
    // 附近沒有鯊魚就不用算牠帶動的水
    const [left, top, right, bottom] = bloom.span;
    const near = pulls.some((pull) => pull.x > left - pull.reach * 2 && pull.x < right + pull.reach * 2 && pull.y > top - pull.reach * 2 && pull.y < bottom + pull.reach * 2);
    const span = [Infinity, Infinity, -Infinity, -Infinity];
    const silk = floor(dust.length * SILK / 4) * 4;
    /** 薄紗每一步往旁邊滲多少 */
    const seep = 17 * scale * seconds ** 0.5;
    const crowd = 7 * scale;
    for (let n = 0; n < dust.length; n += 4) {
      const [x, y] = [dust[n], dust[n + 1]];
      const u = fold((flip * (x - bloom.x)) / grain + shiftX);
      const v = fold((y - bloom.y) / grain + shiftY);
      const [i, j] = [floor(u), floor(v)];
      const [s, t] = [u - i, v - j];
      const at = (j * TILE + i) * 2;
      const [a, b, c, d] = [(1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t];
      const mix = (field: Float32Array, k: number) => field[k] * a + field[k + 2] * b + field[k + TILE * 2] * c + field[k + TILE * 2 + 2] * d;
      const sx = mix(one, at) * (1 - turn) + mix(two, at) * turn;
      const sy = mix(one, at + 1) * (1 - turn) + mix(two, at + 1) * turn;
      // 鯊魚帶的水也要在大格之間內插，不然會看到一塊一塊的
      let [px, py] = [0, 0];
      if (near) {
        const [gx, gy] = [clamp(x / wideCell, 0, cw - 1.01), clamp(y / wideCell, 0, ch - 1.01)];
        const [p, q] = [floor(gx), floor(gy)];
        const [f, g] = [gx - p, gy - q];
        const [k00, k10, k01, k11] = [drag(p, q, pulls), drag(p + 1, q, pulls), drag(p, q + 1, pulls), drag(p + 1, q + 1, pulls)];
        px = (flowX[k00] * (1 - f) + flowX[k10] * f) * (1 - g) + (flowX[k01] * (1 - f) + flowX[k11] * f) * g;
        py = (flowY[k00] * (1 - f) + flowY[k10] * f) * (1 - g) + (flowY[k01] * (1 - f) + flowY[k11] * f) * g;
      }
      const loose = n < silk ? 0 : seep;
      // 擠在一起的會互相推開，不會縮成一顆球
      const cell = clamp(floor(y / stepY), 1, high - 2) * wide + clamp(floor(x / stepX), 1, wide - 2);
      if (thick[cell] > (n < silk ? 4 : 1.2)) {
        px += (thick[cell - 1] - thick[cell + 1]) * crowd;
        py += (thick[cell - wide] - thick[cell + wide]) * crowd;
      }
      dust[n] = x + (flip * sx * strong + dust[n + 2] + px) * seconds + (random() - 0.5) * loose;
      dust[n + 1] = y + (sy * strong + dust[n + 3] + py) * seconds + (random() - 0.5) * loose;
      dust[n + 2] *= slow;
      dust[n + 3] *= slow;
      if (x < span[0]) span[0] = x;
      if (y < span[1]) span[1] = y;
      if (x > span[2]) span[2] = x;
      if (y > span[3]) span[3] = y;
    }
    bloom.span = span;
  }

  return {
    /** 血在哪幾處，水紋會讓開一點 */
    blooms,
    /** 一滴落在 (x, y)；heading 是鯊魚咬過去的方向，血多半往那邊甩 */
    drop(x: number, y: number, heading: number) {
      // 一口氣丟很多隻時，每一滴少用一點色粉
      const count = blooms.length > 2 ? 1300 : 2800;
      const dust = new Float32Array(count * 4);
      const seed = random() * 90;
      const silk = floor(dust.length * SILK / 4) * 4;
      for (let n = 0; n < dust.length; n += 4) {
        let [a, far] = [random() * 2 * PI, random() ** 0.5];
        // 細絲一開始是穿過這一滴的幾條短弧線，被水帶開以後還是連著的
        if (n < silk) {
          const strand = floor(((n / silk) * STRANDS));
          const along = ((n / silk) * STRANDS - strand) * 2 - 1;
          const tilt = seed + strand * 2.4;
          const [u, v] = [along * 0.95, (noise(strand * 3.1, seed, 2) - 0.5) * 1.5 + 0.35 * along * along];
          const [ox, oy] = [cos(tilt) * u - sin(tilt) * v, sin(tilt) * u + cos(tilt) * v];
          [a, far] = [atan2(oy, ox), min(1, hypot(ox, oy))];
        }
        const r = 13 * scale * far;
        // 甩出去的快慢順著角度慢慢變，邊緣才會有長有短
        const lobe = noise(cos(a) * 1.6 + 5, sin(a) * 1.6 + 5, seed);
        const speed = 270 * scale * far * lobe * lobe;
        const ahead = 135 * scale * (0.2 + far * lobe);
        dust.set([x + cos(a) * r, y + sin(a) * r, cos(a) * speed + cos(heading) * ahead, sin(a) * speed + sin(heading) * ahead], n);
      }
      blooms.push({ x, y, age: 0, dust, span: [x, y, x, y], shiftX: random() * 190, shiftY: random() * 190, flip: random() < 0.5 ? -1 : 1 });
      if (blooms.length > 10) blooms.shift();
    },
    step(seconds: number, pulls: Pull[]) {
      if (!seconds) return;
      beat++;
      for (let n = blooms.length; n--;) {
        blooms[n].age += seconds * (blooms.length - n > MOST ? 3 : 1);
        if (blooms[n].age > LIFE) blooms.splice(n, 1);
        else drift(blooms[n], seconds, pulls);
      }
    },
    /** 某一點有多少血 */
    at: (x: number, y: number) => {
      const [i, j] = [floor(x / stepX), floor(y / stepY)];
      return i < 0 || j < 0 || i >= wide || j >= high ? 0 : 1 - exp(-thick[j * wide + i]);
    },
    /** 數一數每格有多少色粉，寫進 red，血裡面才有字元 */
    draw(red: Float32Array) {
      thick.fill(0);
      shown = 0;
      const need = blooms.reduce((sum, { dust }) => sum + dust.length, 0);
      if (dots.length < need) dots = new Float32Array(need);
      for (const { dust, age } of blooms) {
        const fade = 1 - smooth(3, LIFE, age);
        const silk = dust.length * SILK;
        // 紗的顆粒越來越大、越來越淡，看起來才是慢慢滲開；絲一直很細
        const veil = [(3.4 + 0.75 * age) * scale, max(0.03, 0.058 * fade), fade / 0.52];
        const thread = [(0.95 + 0.1 * age) * scale, 0.4 * (1 - smooth(3, 8.5, age)), 1];
        const each = ((2.4 * fade) / (stepX * stepY)) * scale * scale * (2800 * 4 / dust.length);
        for (let n = 0; n < dust.length; n += 4) {
          const [x, y] = [dust[n], dust[n + 1]];
          const [i, j] = [floor(x / stepX), floor(y / stepY)];
          if (i < 0 || j < 0 || i >= wide || j >= high) continue;
          thick[j * wide + i] += each;
          // 太淡的點畫不出來，顏色還會跑掉，所以快散光時改成一顆一顆少畫
          const look = n < silk ? thread : veil;
          if (look[1] < 0.01 || (n * 0.1545085) % 1 > look[2]) continue;
          dots[shown++] = x;
          dots[shown++] = y;
          dots[shown++] = look[0];
          dots[shown++] = look[1];
        }
      }
      if (shown) for (let at = 0; at < thick.length; at++) if (thick[at]) red[at] = 0.92 * (1 - exp(-0.75 * thick[at]));
    },
    /** 這一格要畫的色粉 */
    dots: () => dots.subarray(0, shown),
  };
}
