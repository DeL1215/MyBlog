/**
 * 兩個地球的靜態底圖：天空、兩顆星球、夾縫的紅光；白天再加上腳下的草地。
 * 夜晚是在太空裡看，白天是站在另一顆星球的地面上抬頭看。
 */
import { cellSize, SIDE, SUN, VIEW } from './globe';
import { clamp, cloudy, mix, noise, smooth, speckle, type Rgb } from '../ascii/noise';

const { abs, sin, cos, max, min, exp, floor, ceil, hypot, sqrt } = Math;

export interface Earth { side: 0 | 1; x: number; y: number }

/** 白天天上的一格要畫什麼字；null 就照明暗挑字 */
export type Mark = [glyph: string, colour: string] | null;

/** 地面上會動的一格 */
export interface Patch { at: number; column: number; row: number; kind: 'water' | 'grass' | 'blade' | 'flower' }

export interface Scene {
  width: number;
  height: number;
  day: boolean;
  small: boolean;
  /** 星球半徑 */
  radius: number;
  /** 兩顆星球中心連線的角度和方向 */
  angle: number;
  axis: [number, number];
  /** 夾縫一半的寬度，以半徑為 1 */
  gap: number;
  middle: [number, number];
  earths: [Earth, Earth];
  cell: [width: number, height: number];
  columns: number;
  rows: number;
  /** 每個像素的顏色 */
  colours: Float32Array;
  /** 每個像素是不是在星球上、是不是地面 */
  globe: Uint8Array;
  land: Uint8Array;
  marks: Mark[];
  /** 風吹過會動的草和水波 */
  field: Patch[];
  /** 白天隔在中間的空氣和雲，幾個像素一格：後面的光剩多少，空氣自己又加上多少顏色 */
  air: { wide: number; step: [number, number]; keep: Float32Array; light: Float32Array } | null;
  /** 抬頭看的人站在哪裡 */
  person: [number, number] | null;
}

/** 白天的天空，由上到地平線 */
const AIR: [number, Rgb][] = [[0, [104, 143, 172]], [0.38, [146, 180, 197]], [0.7, [196, 211, 211]], [1, [236, 219, 199]]];
/** 水面的地平線，以畫面高度為 1；手機的工具列比較高，整片往上移 */
const HORIZON = 0.895;
/** 遠方對岸和腳下的草地：高度、起伏、寬度、顏色 */
const LAND: [number, number, number, Rgb][] = [
  [HORIZON - 0.002, 0.014, 300, [168, 181, 184]],
  [0.957, 0.018, 520, [96, 118, 100]],
];

function arrange(width: number, height: number, day: boolean) {
  const small = width < 700;
  const radius = small ? min(width * 0.54, height * 0.265) : min(width * 0.238, height * 0.385);
  const angle = small ? -1.06 : -0.24;
  const axis: [number, number] = [cos(angle), sin(angle)];
  const gap = small ? 0.17 : 0.19;
  const middle: [number, number] = [width * 0.5, height * (small ? 0.5 : 0.49)];
  const earth = (side: 0 | 1): Earth => {
    const away = radius * (1 + gap) * (side ? 1 : -1);
    return { side, x: middle[0] + axis[0] * away, y: middle[1] + axis[1] * away };
  };
  return { width, height, day, small, radius, angle, axis, gap, middle, earths: [earth(0), earth(1)] as [Earth, Earth] };
}

/** 不用等圖畫好就知道的部分，顯示卡的程式靠這些就能先編 */
export type Layout = Pick<Scene, 'width' | 'height' | 'day' | 'small' | 'radius' | 'angle' | 'axis' | 'gap' | 'middle' | 'earths' | 'cell' | 'columns' | 'rows'> & { air: Pick<NonNullable<Scene['air']>, 'wide' | 'step'> | null };
export function lay(width: number, height: number, day: boolean): Layout {
  const cell = cellSize(width);
  // 天空變化很慢，幾個像素算一次就夠
  const step: [number, number] = [cell[0] / 2, cell[1] / 2];
  return { ...arrange(width, height, day), cell, columns: ceil(width / cell[0]), rows: ceil(height / cell[1]), air: day ? { wide: ceil(width / step[0]), step } : null };
}

/** globes 是烘好的地表圖，左右各一顆 */
export function paintScene(width: number, height: number, day: boolean, globes: ImageData): Scene {
  const layout = lay(width, height, day);
  const { small, radius, axis, gap, middle, earths, cell, columns, rows } = layout;
  const sun = day ? SUN.day : SUN.night;

  const lift = small ? 0.05 : 0;
  const horizon = HORIZON - lift;
  const air = (f: number) => {
    f = min(1, f / horizon);
    let i = 1;
    while (i < 3 && f > AIR[i][0]) i++;
    const [[a, from], [b, to]] = [AIR[i - 1], AIR[i]];
    return mix(from, to, clamp((f - a) / (b - a)));
  };
  const zoom = small ? 0.7 : 1;
  const puff = (x: number, y: number) => {
    const [u, v] = [x / zoom, y / zoom];
    const warp = cloudy(u / 210, v / 150, 60, 3) - 0.5;
    return cloudy(u / 250 + warp * 1.1, v / 118 + warp * 0.8, 20, 6);
  };
  /** 天上的雲：多厚、受光多少 */
  const cloud = (x: number, y: number): [number, number] => {
    const low = smooth(0.52, 0.9, y / height);
    const depth = puff(x, y);
    const edge = 0.63 - 0.09 * low;
    const thick = smooth(edge, edge + 0.13, depth);
    return thick ? [thick * (0.62 + 0.38 * low), clamp(0.52 + (depth - puff(x - 13, y - 19)) * 5.2)] : [0, 0];
  };

  const [stepX, stepY] = [cell[0] / 2, cell[1] / 2];
  const wide = ceil(width / stepX);
  const sky = new Float32Array(wide * ceil(height / stepY) * 3);
  const veil = new Float32Array(sky.length / 3);
  const veilColour = new Float32Array(sky.length);
  for (let at = 0; at < veil.length; at++) {
    const x = ((at % wide) + 0.5) * stepX;
    const y = (floor(at / wide) + 0.5) * stepY;
    const near = hypot(x - middle[0], y - middle[1]) / radius;
    let colour: Rgb;
    if (day) {
      const [thick, light] = cloud(x, y);
      const warm = exp(-((hypot((x - middle[0]) / 1.5, y - middle[1]) / radius / 0.95) ** 2));
      const white = mix(mix([205, 214, 220], [252, 249, 242], light), [250, 190, 150], warm * 0.55);
      veil[at] = thick;
      veilColour.set(white, at * 3);
      colour = mix(air(y / height), white, thick * 0.94);
    } else {
      colour = mix([7, 9, 18], [30, 34, 66], smooth(0.45, 0.8, cloudy(x / 330, y / 330, 5, 5)) * 0.8);
      colour = mix(colour, [70, 38, 46], smooth(0.5, 0.85, cloudy(x / 200 + 9, y / 200, 2, 4)) * 0.5 * exp(-near * 0.7));
    }
    sky.set(colour, at * 3);
  }

  const shoreline = floor(height * horizon);
  /** 對岸和草地的邊緣，在每個 x 的高度 */
  const [shore, bank] = LAND.map(([level, swell, span], k) => Float32Array.from({ length: day ? width : 0 }, (_, x) => {
    const wave = cloudy(x / (small ? span * 0.5 : span) + k * 5.7 + 1.3, k * 3.1 + 0.7, 9, k ? 3 : 5) - 0.38;
    // 人站的地方高一點
    const knoll = k ? 0.024 * exp(-(((x - width * 0.8) / (width * 0.13)) ** 2)) : 0;
    return height * (level - lift - swell * wave * 2.1 - knoll);
  }));
  /** 地面的顏色；上方的天空要先畫好，水面才有東西可以映 */
  const ground = (x: number, y: number): Rgb | null => {
    const deep = y - bank[x];
    if (deep >= 0) {
      const slope = (bank[min(width - 1, x + 10)] - bank[max(0, x - 10)]) / 20;
      const light = 1.1 + clamp(-slope * sun[0] * 0.8, -0.1, 0.14) - 0.42 * smooth(0, height * 0.075, deep) + (cloudy(x / 90, y / 26, 3, 3) - 0.5) * 0.3;
      return mix(LAND[1][3].map((v) => v * light) as Rgb, [240, 214, 170], exp(-deep / 9) * 0.26);
    }
    if (y >= shoreline) {
      // 貼著水面看過去，倒影被壓扁，近處的波紋比較大
      const near = (y - shoreline) / (height * 0.06);
      const ripple = (noise(x / 34, y / 2.6, 4) - 0.5) * (6 + 30 * near);
      const at = (max(0, floor(shoreline - 2 - (y - shoreline) * 7 - ripple)) * width + clamp((x + ripple) / (width - 1)) * (width - 1) | 0) * 3;
      const shine = noise(x / 46, y / 2.2, 8) > 0.66 ? 0.2 : 0;
      return mix(mix([colours[at], colours[at + 1], colours[at + 2]], [92, 128, 142], 0.2 + 0.24 * near), [255, 244, 226], shine);
    }
    return y >= shore[x] ? mix(LAND[0][3], [226, 221, 209], smooth(0, height * 0.02, y - shore[x]) * 0.5) : null;
  };

  const colours = new Float32Array(width * height * 3);
  const globe = new Uint8Array(width * height);
  const land = new Uint8Array(width * height);
  /** 正在算的這一點的顏色；放在陣列裡，才不會每改一次就多一塊要回收的記憶體 */
  const now = new Float64Array(3);
  const blend = (red: number, green: number, blue: number, t: number) => {
    now[0] += (red - now[0]) * t;
    now[1] += (green - now[1]) * t;
    now[2] += (blue - now[2]) * t;
  };
  const texel = SIDE / 2 / VIEW;
  const { data } = globes;
  /** 把地表圖的一點蓋上去，回傳蓋住多少。一張圖要叫幾十萬次，不用陣列解構 */
  const cover = (side: number, dx: number, dy: number) => {
    const u = dx * texel + SIDE / 2 - 0.5;
    const v = dy * texel + SIDE / 2 - 0.5;
    if (u < 0 || v < 0 || u >= SIDE - 1 || v >= SIDE - 1) return 0;
    const i = floor(u);
    const j = floor(v);
    const f = u - i;
    const h = v - j;
    let red = 0;
    let green = 0;
    let blue = 0;
    let alpha = 0;
    for (let k = 0; k < 4; k++) {
      const at = ((j + (k >> 1)) * SIDE * 2 + side * SIDE + i + (k & 1)) * 4;
      const part = (k & 1 ? f : 1 - f) * (k >> 1 ? h : 1 - h) * (data[at + 3] / 255);
      red += data[at] * part;
      green += data[at + 1] * part;
      blue += data[at + 2] * part;
      alpha += part;
    }
    now[0] = now[0] * (1 - alpha) + red;
    now[1] = now[1] * (1 - alpha) + green;
    now[2] = now[2] * (1 - alpha) + blue;
    return alpha;
  };

  const top = day ? floor(shore.reduce((low, v) => min(low, v))) - 1 : height;
  for (let y = 0, at = 0; y < height; y++) {
    const across = floor(y / stepY) * wide;
    const [hazeR, hazeG, hazeB] = air(y / height);
    for (let x = 0; x < width; x++, at++) {
      const hill = y >= top ? ground(x, y) : null;
      if (hill) {
        colours.set(hill, at * 3);
        land[at] = 1;
        continue;
      }
      const back = across + floor(x / stepX);
      now[0] = sky[back * 3];
      now[1] = sky[back * 3 + 1];
      now[2] = sky[back * 3 + 2];
      const fromX = x - middle[0];
      const fromY = y - middle[1];
      const u = (fromX * axis[0] + fromY * axis[1]) / radius;
      const v = (fromY * axis[0] - fromX * axis[1]) / radius;
      const earth = earths[u < 0 ? 0 : 1];
      const dx = (x - earth.x) / radius;
      const dy = (y - earth.y) / radius;
      const far = sqrt(dx * dx + dy * dy);
      // 星球外圍的一圈光
      if (far >= 1 && far < 1.15) {
        const glow = exp(-(far - 1) / 0.024) * (day ? 0.2 : 0.95 * smooth(-0.75, 0.7, dx * sun[0] + dy * sun[1]));
        if (earth.side) blend(250, 186, 146, glow);
        else if (day) blend(150, 200, 226, glow);
        else blend(120, 186, 240, glow);
      }
      const on = far < VIEW && cover(earth.side, dx, dy) > 0.35;
      if (on) globe[at] = 1;
      const near = sqrt(fromX * fromX + fromY * fromY) / radius;
      if (far < 1 && near < 1.6) {
        // 夾縫的火光照在地表上
        const gx = -fromX / radius;
        const gy = -fromY / radius;
        const deep = sqrt(1 - far * far);
        const gz = 0.42 - deep * 0.55;
        const fire = max(0, ((dx * gx + dy * gy + deep * gz) / sqrt(gx * gx + gy * gy + gz * gz)) * 0.6 + 0.4) * exp(-near * 2.5) * 0.39;
        now[0] += 255 * fire;
        now[1] += 138 * fire;
        now[2] += 62 * fire;
      } else if (far >= 1) {
        const thin = (u / (0.17 + 0.5 * abs(v))) ** 2 + (v / 1.05) ** 2;
        // 遠的地方淡到看不見，不用算
        if (thin < 16) {
          if (day) blend(247, 176, 132, exp(-thin) * 0.36);
          else blend(112, 28, 20, exp(-thin) * 0.62);
        }
      }
      const slit = (u / ((gap + 0.5 * v * v) * 0.62)) ** 2 + (v / 0.56) ** 2;
      const core = slit < 5 ? exp(-slit) : 0;
      if (core > 0.01) {
        blend(255, 150, 74, core * (day ? 0.16 : 0.3));
        blend(255, 236, 200, core ** 7 * exp(-((v / 0.5) ** 2)) * 0.22);
      }
      if (far < 1 && far > 0.93) blend(255, 196, 140, exp(-(1 - far) / 0.011) * exp(-((v / 0.8) ** 2)) * (day ? 0.45 : 0.95));
      if (day && on) {
        // 白天的星球：暗面融進天色，越靠近地平線空氣越厚；天上的雲比星球近
        const light = (0.3 * now[0] + 0.59 * now[1] + 0.11 * now[2]) / 255;
        blend(hazeR, hazeG, hazeB, clamp(clamp(0.5 - 0.54 * light) + 0.05 + 0.5 * smooth(0.62, horizon, y / height)));
        blend(veilColour[back * 3], veilColour[back * 3 + 1], veilColour[back * 3 + 2], veil[back] * 0.55);
      }
      colours[at * 3] = now[0];
      colours[at * 3 + 1] = now[1];
      colours[at * 3 + 2] = now[2];
    }
  }

  if (!day) scatterStars(colours, globe, width, height, small ? 150 : 420);

  const marks: Mark[] = [];
  const field: Patch[] = [];
  if (day) for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x = min(width - 1, floor((column + 0.5) * cell[0]));
    const y = min(height - 1, floor((row + 0.5) * cell[1]));
    if (land[y * width + x]) {
      const kind = y >= bank[x] ? 'grass' : y >= shoreline ? 'water' : null;
      if (kind) field.push({ at: marks.length, column, row, kind });
      marks.push(kind ? [' ', ''] : ['-', 'rgb(120 138 144 / 32%)']);
      continue;
    }
    const [thick, light] = cloud(x, y);
    if (thick > 0.05 && thick < 0.6) marks.push([' .:-=+*'[1 + floor(thick * 9.9)], 'rgb(255 253 246 / 78%)']);
    else if (thick >= 0.6 && light < 0.5) marks.push([light < 0.22 ? '=' : light < 0.36 ? '~' : '-', 'rgb(134 152 170 / 38%)']);
    else marks.push(null);
  }

  if (day) growBlades(marks, field, bank, columns, rows, cell);

  let between: Scene['air'] = null;
  if (day) {
    const keep = new Float32Array(veil.length);
    const light = new Float32Array(veilColour.length);
    for (let at = 0; at < keep.length; at++) {
      const y = ((floor(at / wide) + 0.5) * stepY) / height;
      const haze = 0.34 + 0.4 * smooth(0.5, horizon, y);
      const cover = veil[at] * 0.8;
      const sky = air(y);
      keep[at] = (1 - haze) * (1 - cover);
      for (let k = 0; k < 3; k++) light[at * 3 + k] = sky[k] * haze * (1 - cover) + veilColour[at * 3 + k] * cover;
    }
    between = { wide, step: [stepX, stepY], keep, light };
  }

  const stand = floor(width * 0.8);
  return { ...layout, cell, columns, rows, colours, globe, land, marks, field, air: between, person: day ? [stand, bank[stand]] : null };
}

/** 岸邊一叢一叢高低不同的草，有些頂端開著小花 */
function growBlades(marks: Mark[], field: Patch[], bank: Float32Array, columns: number, rows: number, cell: [number, number]) {
  for (let column = 0; column < columns; column++) {
    const x = min(bank.length - 1, floor((column + 0.5) * cell[0]));
    const root = min(rows - 1, floor(bank[x] / cell[1]));
    const clump = smooth(0.42, 0.72, noise(column / 9, 2.5, 7));
    const tall = floor(clump * 5.4 * speckle(column, 901) + speckle(column, 77) * 1.5);
    // 人的周圍留空，才看得清楚
    if (abs(x / bank.length - 0.8) < 0.025) continue;
    for (let up = 1; up <= tall; up++) {
      const flower = up === tall && tall > 1 && speckle(column, 313) > 0.7;
      const at = (root - up) * columns + column;
      const old = field.findIndex((patch) => patch.at === at);
      if (old >= 0) field.splice(old, 1);
      field.push({ at, column, row: root - up, kind: flower ? 'flower' : 'blade' });
      marks[at] = [' ', ''];
    }
  }
}

const PETALS = ['rgb(176 74 62)', 'rgb(250 244 228)', 'rgb(214 164 78)'];

/** 畫草和水波。平常靜止，只有那陣風（front 是吹到第幾欄）經過的地方會倒一下；回傳有變的格子 */
export function blow({ field, marks }: Scene, front = -99) {
  const changed: number[] = [];
  for (const { at, column, row, kind } of field) {
    const q = speckle(column, row);
    const gust = exp(-(((column - front) / 9) ** 2));
    const wind = noise(column / 15, row / 7, 3) + gust * 0.3;
    let [glyph, colour] = [' ', ''];
    if (kind === 'water') {
      const wave = noise(column / 7, row * 1.7, 5) + gust * 0.12;
      if (wave > 0.6) [glyph, colour] = [wave > 0.7 ? '~' : '-', 'rgb(255 250 238 / 62%)'];
      else if (wave < 0.36) [glyph, colour] = ['-', 'rgb(64 98 112 / 38%)'];
    } else if (kind === 'flower') [glyph, colour] = [q > 0.5 ? '*' : 'o', PETALS[floor(speckle(column, 5) * 3)]];
    else {
      const lean = wind + (q - 0.5) * 0.24;
      glyph = lean > 0.56 ? '/' : lean < 0.34 ? '\\' : kind === 'blade' ? '|' : q > 0.6 ? '"' : q > 0.3 ? "'" : ',';
      colour = kind === 'blade' ? (q > 0.6 ? 'rgb(112 134 100)' : 'rgb(56 80 66)') : wind > 0.55 ? 'rgb(206 214 170 / 72%)' : q > 0.7 ? 'rgb(150 168 132 / 70%)' : 'rgb(34 54 48 / 62%)';
    }
    const old = marks[at];
    if (old && old[0] === glyph && old[1] === colour) continue;
    marks[at] = [glyph, colour];
    changed.push(at);
  }
  return changed;
}

function scatterStars(colours: Float32Array, globe: Uint8Array, width: number, height: number, count: number) {
  for (let i = 0; i < count; i++) {
    const x = 1 + floor(Math.random() * (width - 2));
    const y = 1 + floor(Math.random() * (height - 2));
    if (globe[y * width + x]) continue;
    const bright = Math.random() ** 4 * 220 + 40;
    for (const [dx, dy] of bright > 170 ? [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] : [[0, 0]]) {
      const at = ((y + dy) * width + x + dx) * 3;
      for (let k = 0; k < 3; k++) colours[at + k] = max(colours[at + k], bright * (dx || dy ? 0.5 : 1));
    }
  }
}
