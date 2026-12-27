/**
 * 把「兩個地球」的地表算成圖檔：node tools/bake-earths.mjs
 * 只有要改大陸、雲或顏色時才需要重跑，平常建置網站用不到。
 * 每張圖左半是我們的地球、右半是另一顆；白天和夜晚各一張。地形和雲都是算出來的，不是照片。
 */
import sharp from 'sharp';
import { clamp, cloudy, mix, ridged, smooth } from '../src/scripts/earths/noise.ts';
import { CLOUDS, SIDE, SUN, VIEW } from '../src/scripts/earths/globe.ts';

/** 各大陸的輪廓：經度、緯度輪流排 */
const LAND = [
  [-168, 66, -156, 71, -128, 70, -110, 68, -95, 72, -82, 68, -94, 60, -88, 56, -80, 52, -78, 58, -70, 61, -64, 59, -56, 52, -66, 48, -70, 43, -76, 37, -81, 31, -80, 25, -84, 30, -94, 29, -97, 22, -91, 18, -87, 21, -88, 16, -83, 11, -78, 8, -84, 9, -94, 16, -105, 20, -112, 30, -118, 34, -124, 42, -124, 49, -134, 58, -150, 60, -162, 55],
  [-78, 8, -72, 12, -62, 10, -51, 3, -44, -2, -35, -7, -39, -17, -48, -27, -57, -37, -65, -43, -68, -53, -74, -50, -72, -36, -70, -18, -79, -8, -80, 1],
  [-54, 60, -44, 60, -22, 70, -20, 80, -40, 83, -62, 80, -66, 76],
  [-9, 37, -9, 43, -2, 44, -4, 48, 3, 51, 8, 54, 11, 57, 6, 59, 6, 62, 14, 68, 26, 71, 40, 67, 56, 69, 70, 73, 90, 75, 104, 77, 114, 73, 140, 72, 160, 70, 179, 68, 178, 64, 164, 60, 161, 53, 156, 57, 155, 60, 142, 59, 136, 54, 141, 48, 130, 42, 127, 35, 122, 39, 121, 32, 117, 24, 109, 21, 106, 11, 101, 13, 104, 2, 98, 9, 97, 17, 90, 22, 80, 14, 77, 8, 73, 18, 67, 25, 57, 26, 50, 30, 56, 24, 59, 22, 52, 16, 44, 12, 39, 21, 34, 29, 36, 36, 28, 37, 27, 41, 41, 42, 30, 46, 23, 40, 22, 37, 13, 45, 18, 40, 12, 42, 3, 43, -1, 37],
  [-6, 36, 10, 37, 20, 31, 32, 31, 38, 20, 43, 12, 51, 12, 40, -3, 40, -15, 33, -26, 26, -34, 19, -34, 13, -20, 12, -6, 9, 4, -7, 5, -17, 14, -16, 24],
  [114, -22, 122, -17, 130, -12, 136, -12, 140, -17, 142, -11, 146, -19, 153, -27, 150, -37, 141, -38, 132, -32, 124, -33, 115, -34],
  [-5, 50, 1, 51, -2, 56, -5, 58],
  [130, 31, 137, 34, 141, 37, 142, 43, 145, 44, 140, 40, 135, 36],
  [96, 5, 104, -5, 115, -8, 105, -7],
  [109, 1, 117, 6, 118, 0, 114, -4],
  [131, -1, 141, -3, 150, -9, 140, -8],
  [44, -16, 50, -15, 47, -25],
  [173, -35, 178, -38, 168, -46],
  [120, 22, 122, 25, 121.5, 23],
  [120, 18, 125, 12, 126, 7, 122, 12],
];
/** 主要山脈：線的粗細，和經過的經緯度 */
const RANGES = [
  [26, [72, 36, 80, 32, 88, 28.5, 96, 29]],
  [34, [80, 36, 90, 34, 98, 33]],
  [14, [70, 40, 82, 43, 92, 48, 104, 51]],
  [14, [-150, 63, -135, 60, -122, 51, -114, 44, -107, 38, -105, 31, -100, 21]],
  [15, [-76, 6, -79, -3, -75, -13, -68, -20, -70, -32, -73, -46]],
  [9, [-5, 43, 6, 45, 14, 47, 24, 46]],
  [9, [42, 42, 52, 34, 58, 29]],
  [8, [38, 14, 37, 2, 35, -8, 30, -20, 29, -29]],
  [7, [146, -18, 150, -28, 148, -36]],
  [6, [58, 66, 59, 54]],
  [7, [132, -4, 141, -5, 148, -8]],
  [7, [138, 36, 141, 40]],
  [7, [8, 60, 14, 66, 20, 69]],
  [7, [120.8, 24, 121, 22.5]],
  [7, [168, -45, 172, -42]],
];

const { sin, cos, abs, max, floor, hypot, PI, sqrt, asin, atan2, pow } = Math;

// 大陸、淺海、山脈先畫成模糊的圖，再用雜訊把邊緣弄自然
const [mapWidth, mapHeight] = [1440, 720];
const points = (list) => list.reduce((text, v, i) => text + (i % 2 ? `${(90 - v) * 4} ` : `${(v + 180) * 4},`), '');
const continents = LAND.map((list) => `<polygon points="${points(list)}"/>`).join('') + `<rect y="${mapHeight - 60}" width="${mapWidth}" height="60"/>`;
const ranges = RANGES.map(([width, list]) => `<polyline points="${points(list)}" stroke-width="${width}"/>`).join('');
async function blurred(shapes, blur, style = 'fill="#fff"') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${mapWidth}" height="${mapHeight}"><filter id="b" filterUnits="userSpaceOnUse" x="0" y="0" width="${mapWidth}" height="${mapHeight}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}"/></filter><rect width="100%" height="100%"/><g ${style} filter="url(#b)">${shapes}</g></svg>`;
  return sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
}
const coast = await blurred(continents, 6);
const shelf = await blurred(continents, 26);
const peaks = await blurred(ranges, 7, 'fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"');

/** 讀一張經緯度圖，左右相接，點和點之間取平均 */
function read(map, width, height, u, v) {
  u = ((u % width) + width) % width;
  v = clamp(v, 0, height - 1.01);
  const [i, j] = [floor(u), floor(v)];
  const [f, g] = [u - i, v - j];
  const next = (i + 1) % width;
  return (map[j * width + i] * (1 - f) + map[j * width + next] * f) * (1 - g) + (map[(j + 1) * width + i] * (1 - f) + map[(j + 1) * width + next] * f) * g;
}

// 整顆星球攤平：陸地、高度、乾濕、淺海、城市、雲
const [width, height] = [2048, 1024];
const layer = () => new Float32Array(width * height);
const [land, relief, wet, shallow, city, cover] = [layer(), layer(), layer(), layer(), layer(), layer()];
for (let y = 0; y < height; y++) {
  const latitude = (0.5 - (y + 0.5) / height) * PI;
  for (let x = 0; x < width; x++) {
    const longitude = (((x + 0.5) / width) * 2 - 1) * PI;
    const [X, Y, Z] = [cos(latitude) * cos(longitude), sin(latitude), cos(latitude) * sin(longitude)];
    const i = y * width + x;
    const du = (cloudy(X * 9 + 5, Y * 9, Z * 9, 4) - 0.5) * 46;
    const dv = (cloudy(X * 9, Y * 9 + 9, Z * 9, 4) - 0.5) * 42;
    const u = ((x + 0.5) / width) * mapWidth;
    const v = ((y + 0.5) / height) * mapHeight;
    const at = (map, by) => read(map, mapWidth, mapHeight, u + du * by, v + dv * by) / 255;
    land[i] = at(coast, 1) - 0.5 + (cloudy(X * 22, Y * 22, Z * 22 + 3, 4) - 0.5) * 0.62;
    const rock = ridged(X * 15, Y * 15, Z * 15, 5);
    relief[i] = land[i] > 0 ? 0.1 + 0.22 * cloudy(X * 12, Y * 12, Z * 12, 5) + at(peaks, 0.5) * rock * 1.5 + 0.16 * rock * rock : 0;
    shallow[i] = at(shelf, 1);
    wet[i] = cloudy(X * 4 + 20, Y * 4, Z * 4, 4);
    city[i] = land[i] > 0.02 ? pow(max(0, cloudy(X * 70, Y * 70, Z * 70, 2) - 0.45) * 1.8, 2) * smooth(0.46, 0.64, cloudy(X * 7 + 40, Y * 7, Z * 7, 3)) : 0;
    const w1 = cloudy(X * 3 + 7, Y * 3, Z * 3, 3) - 0.5;
    const w2 = cloudy(X * 3, Y * 3 + 7, Z * 3, 3) - 0.5;
    cover[i] = cloudy(X * 4.2 + w1 * 3.4 + 9, Y * 8.5 + w2 * 2.4, Z * 4.2 + w1 * 3, 7) + 0.05 * cos(latitude * 6);
  }
}
const sample = (map, u, v) => read(map, width, height, u, v);

/** 兩顆星球：正對我們的經度、傾斜角度、顏色 */
const EARTHS = [
  { longitude: 2, tilt: 0.36, green: [54, 86, 44], cold: [78, 98, 54], sand: [196, 164, 112], rock: [122, 106, 84], deep: [8, 34, 74], reef: [34, 112, 136], lamp: [255, 208, 130], air: [142, 196, 238], shade: [214, 224, 235], cloud: [255, 255, 252] },
  { longitude: -1.45, tilt: -0.38, green: [128, 92, 56], cold: [96, 78, 60], sand: [206, 146, 88], rock: [108, 74, 58], deep: [36, 42, 58], reef: [96, 92, 92], lamp: [255, 150, 84], air: [244, 176, 138], shade: [222, 202, 190], cloud: [250, 234, 216] },
];

/** 球面上的一點是哪個經緯度 */
function place(earth, x, y, z) {
  const a = x * cos(earth.tilt) + y * sin(earth.tilt);
  const b = -x * sin(earth.tilt) + y * cos(earth.tilt);
  const latitude = asin(clamp(-b, -1, 1));
  return { latitude, u: ((atan2(a, z) + earth.longitude) / PI + 1) * 0.5 * width, v: (0.5 - latitude / PI) * height };
}

function surface(earth, day, sun, x, y, z) {
  const { latitude, u, v } = place(earth, x, y, z);
  const [h, w] = [sample(relief, u, v), sample(wet, u, v)];
  const isLand = smooth(-0.015, 0.015, sample(land, u, v));
  // 地形起伏改變受光
  const [c, s] = [cos(earth.tilt), sin(earth.tilt)];
  const hx = (sample(relief, u + 1.6, v) - sample(relief, u - 1.6, v)) * isLand * 1.9;
  const hy = (sample(relief, u, v + 1.6) - sample(relief, u, v - 1.6)) * isLand * 1.9;
  const [nx, ny] = [x - hx * c + hy * s, y - hx * s - hy * c];
  const facing = x * sun[0] + y * sun[1] + z * sun[2];
  const slope = (nx * sun[0] + ny * sun[1] + z * sun[2]) / hypot(nx, ny, z);

  const degrees = abs(latitude) * 57.3;
  const dry = smooth(12, 21, degrees) * (1 - smooth(31, 44, degrees));
  let ground = mix(earth.green, earth.cold, smooth(38, 58, degrees));
  ground = mix(ground, earth.sand, clamp(dry * (1.5 - w * 1.4) + (w < 0.42 ? 0.25 : 0)));
  ground = mix(ground, earth.rock, smooth(0.45, 0.8, h));
  ground = mix(ground, [238, 240, 240], max(smooth(1.15, 1.6, h) * 0.75, smooth(66, 74, degrees + (w - 0.5) * 14)));
  ground = ground.map((value) => value * (0.82 + 0.5 * (w - 0.5) + 0.25 * h));
  const sea = mix(earth.deep, earth.reef, smooth(0.02, 0.42, sample(shallow, u, v)) * 0.8);

  const light = smooth(-0.1, 0.32, facing) * 0.25 + 0.75 * max(0, slope);
  const lit = (day ? 0.34 + 0.86 * light : 0.018 + 1.12 * light) * 1.18;
  let colour = mix(sea, ground, isLand).map((value) => value * lit);
  const half = hypot(sun[0], sun[1], sun[2] + 1);
  const glint = pow(max(0, (x * sun[0] + y * sun[1] + z * (sun[2] + 1)) / half), 46) * 0.55;
  if (isLand < 0.5) colour = mix(colour, [255, 246, 226], glint * smooth(0, 0.3, facing));
  // 雲落在地表的影子
  const shadow = smooth(0.535, 0.7, sample(cover, u - 6, v - 7));
  colour = colour.map((value) => value * (1 - (day ? 0.13 : 0.3) * shadow));
  // 夜側的城市燈火
  if (!day) colour = mix(colour, earth.lamp, clamp(sample(city, u, v) * 2.6 * (1 - smooth(-0.12, 0.08, facing)) * (1 - smooth(0.535, 0.66, sample(cover, u, v)) * 0.7)));
  // 邊緣的大氣
  return mix(colour, earth.air, clamp(pow(1 - z, 3.2) * (day ? 0.72 : smooth(-0.3, 0.5, facing) * 0.95)));
}

for (const [name, day] of [['day', true], ['night', false]]) {
  const sun = SUN[name];
  const pixels = Buffer.alloc(SIDE * 2 * SIDE * 4);
  EARTHS.forEach((earth, k) => {
    for (let py = 0; py < SIDE; py++) for (let px = 0; px < SIDE; px++) {
      const x = ((px + 0.5) / SIDE * 2 - 1) * VIEW;
      const y = ((py + 0.5) / SIDE * 2 - 1) * VIEW;
      const far = x * x + y * y;
      let colour = far < 1 ? surface(earth, day, sun, x, y, sqrt(1 - far)) : null;
      let alpha = colour ? 1 : 0;
      // 雲浮在地表上方的一層薄殼，邊緣會探出星球的輪廓
      const [cx, cy] = [x / CLOUDS, y / CLOUDS];
      const inside = 1 - cx * cx - cy * cy;
      if (inside > 0) {
        const z = sqrt(inside);
        const { u, v } = place(earth, cx, cy, z);
        const thick = sample(cover, u, v);
        const amount = smooth(0.53, 0.67, thick) * smooth(0, 0.17, z) * 0.92;
        if (amount > 0) {
          const facing = cx * sun[0] + cy * sun[1] + z * sun[2];
          const light = smooth(-0.14, 0.34, facing) * 0.3 + 0.7 * max(0, facing);
          const white = mix(earth.shade, earth.cloud, clamp(0.78 + (thick - sample(cover, u - 4, v - 5)) * 1.5)).map((value) => value * (day ? 0.66 + 0.4 * light : 0.03 + 1.04 * light));
          colour = colour ? mix(colour, white, amount) : white;
          alpha = max(alpha, amount);
        }
      }
      if (!colour) continue;
      const at = (py * SIDE * 2 + k * SIDE + px) * 4;
      for (let i = 0; i < 3; i++) pixels[at + i] = clamp(colour[i], 0, 255);
      pixels[at + 3] = alpha * 255;
    }
  });
  const { size } = await sharp(pixels, { raw: { width: SIDE * 2, height: SIDE, channels: 4 } }).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(`src/scripts/earths/${name}.webp`);
  console.log(name, Math.round(size / 1024), 'KB');
}
