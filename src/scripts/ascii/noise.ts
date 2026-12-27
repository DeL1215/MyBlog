/** ASCII 場景共用的數學：烘圖工具（tools/bake-earths.mjs）和網頁都用這一份，亂數固定，算出來才會一樣 */
export type Rgb = [number, number, number];

export const clamp = (v: number, low = 0, high = 1) => (v < low ? low : v > high ? high : v);

/** 從 a 到 b 平滑地由 0 變 1 */
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

let seed = 7;
const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const order = new Uint8Array(512);
const value = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  order[i] = i;
  value[i] = next();
}
for (let i = 255; i; i--) {
  const j = Math.floor(next() * (i + 1));
  [order[i], order[j]] = [order[j], order[i]];
}
order.copyWithin(256, 0, 256);

/** 雜訊用的兩張表，前 256 個是次序、後 256 個是數值；顯示卡照著算才會一樣 */
export const noiseTable = () => Float32Array.from({ length: 512 }, (_, i) => (i < 256 ? order[i] : value[i - 256]));

/** 每一格固定的亂數 */
export const speckle = (column: number, row: number) => value[order[order[column & 255] + (row & 255)]];

/** 三維雜訊，0 到 1 */
export function noise(x: number, y: number, z: number) {
  // 每一格畫面要叫上千次，不用陣列解構，省掉回收記憶體的時間
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  x -= i;
  y -= j;
  z -= k;
  const u = x * x * (3 - 2 * x);
  const v = y * y * (3 - 2 * y);
  const w = z * z * (3 - 2 * z);
  const a = order[i & 255];
  const b = order[(i + 1) & 255];
  const aa = order[a + (j & 255)];
  const ab = order[a + ((j + 1) & 255)];
  const ba = order[b + (j & 255)];
  const bb = order[b + ((j + 1) & 255)];
  const near = k & 255;
  const far = (k + 1) & 255;
  const layer = (depth: number) => {
    const top = value[order[aa + depth]] * (1 - u) + value[order[ba + depth]] * u;
    const bottom = value[order[ab + depth]] * (1 - u) + value[order[bb + depth]] * u;
    return top + (bottom - top) * v;
  };
  const front = layer(near);
  return front + (layer(far) - front) * w;
}

/** 疊幾層粗細不同的雜訊，像雲 */
export function cloudy(x: number, y: number, z: number, octaves: number) {
  let [sum, size, total] = [0, 0.5, 0];
  for (; octaves--; size *= 0.5, x *= 2.03, y *= 2.03, z *= 2.03) {
    sum += size * noise(x, y, z);
    total += size;
  }
  return sum / total;
}

/** 有稜線的雜訊，像山脈 */
export function ridged(x: number, y: number, z: number, octaves: number) {
  let [sum, size, total] = [0, 0.5, 0];
  for (; octaves--; size *= 0.5, x *= 2.07, y *= 2.07, z *= 2.07) {
    sum += size * (1 - Math.abs(noise(x, y, z) * 2 - 1));
    total += size;
  }
  return sum / total;
}
