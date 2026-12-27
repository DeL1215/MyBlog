/** 大白鯊、小魚和潛水員的形狀與顏色，還有籠子的大小 */
import { mix, noise, smooth, type Rgb } from '../ascii/noise';
import { curve, tube, type Surface } from './space';

const { sin, cos, abs, PI } = Math;

/** 身體各處的寬、背高、腹高，以身長為 1；0 是吻端，尾柄在 0.92 */
const AT = [0, 0.015, 0.04, 0.08, 0.13, 0.2, 0.28, 0.36, 0.46, 0.56, 0.66, 0.76, 0.84, 0.9, 0.95];
const WIDE = [0, 0.014, 0.028, 0.047, 0.065, 0.079, 0.088, 0.089, 0.081, 0.066, 0.048, 0.031, 0.019, 0.017, 0.005];
const BACK = [0, 0.015, 0.03, 0.046, 0.062, 0.08, 0.092, 0.096, 0.087, 0.07, 0.05, 0.032, 0.021, 0.018, 0.012];
const BELLY = [0, 0.01, 0.026, 0.044, 0.061, 0.079, 0.09, 0.09, 0.079, 0.061, 0.042, 0.026, 0.016, 0.014, 0.01];

/** 沿著身體的一圈一圈截面 */
function body(rings: number, round: number, end: number, fat: number, skin: Surface['skin']): Surface {
  const points = new Float32Array(rings * (round + 1) * 3);
  for (let j = 0; j < rings; j++) {
    // 頭部的圈比較密
    const x = end * (j / (rings - 1)) ** 1.25;
    const [w, t, b] = [WIDE, BACK, BELLY].map((shape) => curve(AT, shape, x) * fat);
    for (let k = 0; k <= round; k++) {
      const turn = (k / round) * 2 * PI;
      points.set([x, cos(turn) * (cos(turn) > 0 ? t : b), sin(turn) * w], (j * (round + 1) + k) * 3);
    }
  }
  return { along: rings, across: round + 1, points, grain: [rings * 6, round * 5], closed: true, skin: (u, v) => skin(end * u ** 1.25, v) };
}

interface Fin {
  /** 根部的前後緣、尖端的前後緣（沿著身長） */
  root: [number, number];
  tip: [number, number];
  /** 根部和尖端的高度與側向距離 */
  base: [number, number];
  end: [number, number];
  /** 前緣往前鼓多少、後緣往內凹多少 */
  bow?: number;
  hollow?: number;
}
/** 一片鰭：前緣是往後彎的弧線，後緣微微內凹 */
function fin({ root, tip, base, end, bow = 0.02, hollow = 0.015 }: Fin, skin: Surface['skin']): Surface {
  const [along, across] = [14, 7];
  const points = new Float32Array(along * across * 3);
  for (let j = 0; j < along; j++) for (let k = 0; k < across; k++) {
    const s = j / (along - 1);
    // 越靠近尖端，前緣往後掃得越快
    const front = root[0] + (tip[0] - root[0]) * s ** 1.35 - bow * sin(PI * s);
    const back = root[1] + (tip[1] - root[1]) * s ** 0.9 - hollow * sin(PI * s);
    const reach = s + 0.06 * sin(PI * s);
    points.set([front + ((back - front) * k) / (across - 1), base[0] + (end[0] - base[0]) * reach, base[1] + (end[1] - base[1]) * s], (j * across + k) * 3);
  }
  return { along, across, points, skin };
}

const GILLS = [0.198, 0.215, 0.232, 0.249, 0.268];

/** 大白鯊。seed 決定背上的斑駁和傷痕，每隻都不一樣 */
export function shark(back: Rgb, belly: Rgb, seed: number): Surface[] {
  const dark = mix(back, [10, 16, 24], 0.42);
  const pale = mix(back, belly, 0.34);
  const hide: Surface['skin'] = (x, v) => {
    const h = cos(v * 2 * PI);
    const side = sin(v * 2 * PI);
    // 背脊最深，往兩側慢慢變淺，再接到白肚子
    let colour = mix(pale, back, smooth(-0.1, 0.45, h));
    colour = mix(colour, dark, smooth(0.45, 1, h) * 0.8);
    colour = mix(colour, pale, (noise(x * 22, h * 3 + side, seed + 4) - 0.5) * 0.36 + (noise(x * 70, h * 9 + side * 3, seed) - 0.5) * 0.16);
    // 吻端顏色淺一點
    colour = mix(colour, pale, smooth(0.09, 0, x) * 0.45);
    const scar = abs(noise(x * 7 + side * 1.6, h * 2.2 + x * 9, seed + 11) - 0.5);
    if (scar < 0.01 && noise(x * 9, side * 2, seed + 20) > 0.6) colour = mix(colour, belly, 0.3);
    const line = -0.28 + (noise(x * 30, side > 0 ? 3 : 9, seed) - 0.5) * 0.3;
    colour = mix(belly, colour, smooth(line - 0.1, line + 0.1, h));
    if (h > -0.6 && h < 0.5) for (const gill of GILLS) if (abs(x - gill - 0.012 * (0.2 - h)) < 0.0035) colour = mix(colour, dark, 0.7);
    return ((x - 0.075) / 0.008) ** 2 + ((h - 0.2) / 0.16) ** 2 < 1 ? [8, 10, 12] : colour;
  };
  const upright: Surface['skin'] = (u, v) => mix(dark, back, 0.25 + 0.35 * smooth(0.5, 1, v) - 0.2 * u);
  // 胸鰭：前緣深、後緣淺，尖端最深
  const wing: Surface['skin'] = (u, v) => mix(mix(mix(back, dark, 0.35), pale, smooth(0.55, 1, v) * 0.55), dark, smooth(0.7, 1, u) * 0.6);
  // 背鰭和尾鰭是直立的薄片，從上面只看得到一道稜線；稍微有點厚度才不會消失
  const fins: Surface[] = [];
  for (const side of [-1, 1]) {
    fins.push(
      fin({ root: [0.265, 0.375], tip: [0.505, 0.525], base: [-0.03, side * 0.055], end: [-0.07, side * 0.245], bow: 0.026, hollow: 0.026 }, wing),
      fin({ root: [0.605, 0.65], tip: [0.668, 0.675], base: [-0.04, side * 0.025], end: [-0.05, side * 0.075], bow: 0.006, hollow: 0.006 }, wing),
      fin({ root: [0.37, 0.475], tip: [0.49, 0.52], base: [0.085, side * 0.011], end: [0.2, 0.012 + side * 0.006], hollow: 0.03 }, upright),
    );
  }
  // 尾鰭從正上方看是一片窄窄的刀：上葉長、下葉短，各往一邊斜一點
  for (const [end, y, lean] of [[1.09, 0.1, 0.055], [1.035, -0.07, -0.045]]) {
    const [along, across] = [12, 5];
    const points = new Float32Array(along * across * 3);
    for (let j = 0; j < along; j++) for (let k = 0; k < across; k++) {
      const t = j / (along - 1);
      const half = 0.016 * (1 - t) ** 0.55 * (0.75 + 0.6 * sin(PI * t)) + 0.0012;
      points.set([0.87 + (end - 0.87) * t, y * t, lean * t * t + half * ((k / (across - 1)) * 2 - 1)], (j * across + k) * 3);
    }
    fins.push({ along, across, points, skin: (u, v) => mix(back, dark, 0.35 + 0.4 * u + 0.25 * abs(v * 2 - 1)) });
  }
  return [body(44, 22, 0.95, 1, hide), ...fins];
}

/** 丟下去的小魚 */
export function bait(): Surface[] {
  const scales: Surface['skin'] = (x, v) => {
    const h = cos(v * 2 * PI);
    if ((x - 0.09) ** 2 / 0.0006 + (h - 0.4) ** 2 / 0.08 < 1) return [20, 24, 28];
    return mix([236, 240, 236], [150, 178, 184], smooth(0.55, 0.95, h) * (sin(x * 70) > 0 ? 1 : 0.5));
  };
  const tail: Surface['skin'] = () => [214, 218, 200];
  return [
    body(12, 8, 0.95, 1.5, scales),
    // 從上面看才看得到尾巴，所以往兩側張開
    fin({ root: [0.88, 0.95], tip: [1.12, 1.15], base: [0, 0], end: [0.07, 0.13] }, tail),
    fin({ root: [0.88, 0.95], tip: [1.12, 1.15], base: [0, 0], end: [0.07, -0.13] }, tail),
  ];
}

const flat = (r: number, g: number, b: number): Surface['skin'] => () => [r, g, b];

/** 籠子一半的寬和高 */
export const CAGE = { half: 1.12, top: 1.4, bottom: -1.45 };

/** 潛水員，臉朝前（z 是正的），身體微微前傾浮著，雙手扶著欄杆 */
export function diver(suit: Rgb): Surface[] {
  const rubber = flat(...suit);
  const panel = flat(...mix(suit, [120, 136, 150], 0.45));
  const parts = [
    tube([[0, 0.99, 0.02], [0, 0.96, 0.02], [0, 0.85, 0.03], [0, 0.7, 0], [0, 0.6, 0]], [0.03, 0.11, 0.155, 0.13, 0.08], rubber, 12),
    tube([[-0.13, 0.86, 0.15], [0, 0.88, 0.2], [0.13, 0.86, 0.15]], [0.045, 0.065, 0.045], flat(170, 246, 255), 8),
    tube([[-0.05, 0.75, 0.21], [0.05, 0.75, 0.21]], 0.045, flat(60, 66, 72), 6),
    tube([[0, 0.66, 0], [0, 0.56, 0], [0, 0.3, -0.04], [0, 0, -0.14], [0, -0.14, -0.2]], [0.1, 0.2, 0.2, 0.16, 0.12], panel, 12),
    // 氣瓶和背帶
    tube([[0, 0.8, -0.2], [0, 0.75, -0.21], [0, 0.68, -0.23], [0, 0.12, -0.36], [0, 0.04, -0.38]], [0.03, 0.05, 0.1, 0.1, 0.04], flat(250, 200, 70), 12),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      tube([[s * 0.16, 0.56, 0], [s * 0.26, 0.52, 0.02], [s * 0.42, 0.34, 0.2]], [0.08, 0.095, 0.07], rubber, 10),
      tube([[s * 0.42, 0.34, 0.2], [s * 0.4, 0.4, 0.44], [s * 0.36, 0.46, 0.66]], [0.07, 0.06, 0.045], rubber, 10),
      tube([[s * 0.36, 0.46, 0.64], [s * 0.35, 0.47, 0.74]], 0.05, flat(150, 152, 146), 6),
      tube([[s * 0.1, -0.1, -0.18], [s * 0.15, -0.42, -0.36], [s * 0.16, -0.72, -0.62]], [0.11, 0.085, 0.055], rubber, 10),
    );
    // 蛙鞋
    const [along, across] = [6, 4];
    const points = new Float32Array(along * across * 3);
    for (let j = 0; j < along; j++) for (let k = 0; k < across; k++) {
      const [u, v] = [j / (along - 1), k / (across - 1) - 0.5];
      points.set([s * (0.16 + 0.04 * u) + v * (0.1 + 0.11 * u), -0.74 - 0.22 * u, -0.62 - 0.5 * u], (j * across + k) * 3);
    }
    parts.push({ along, across, points, skin: (u, v) => (abs(v - 0.5) > 0.4 || u < 0.15 ? suit : mix(suit, [140, 152, 160], 0.4)) });
  }
  return parts;
}
