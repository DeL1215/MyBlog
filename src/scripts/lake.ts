/**
 * 湖底是一疊剪紙，池塘是開放的：一道蜿蜒的水從左上流向右下，兩端都流出畫面。
 * 整個畫面都是水，分成六個大階，越往水流中間越深，每階是幾張貼在一起的薄紙，
 * 主要靠顏色分出層次，影子很淡。切口不描邊，紙面靠近切口的地方柔柔地亮起來，像微微翹起。
 */
type Colour = [number, number, number];

/** 由最淺到最深，三、四張一階。只用一個素雅的灰藍，靠深淺分層 */
const SHEETS: Record<'light' | 'dark', Colour[]> = {
  light: [[187, 216, 216], [185, 214, 214], [183, 212, 213], [176, 206, 208], [173, 203, 205], [170, 201, 203], [166, 198, 200], [156, 188, 192], [151, 185, 189], [147, 181, 186], [135, 170, 177], [130, 166, 173], [126, 162, 170], [121, 158, 166], [107, 146, 157], [102, 141, 152], [96, 137, 148], [80, 123, 137], [73, 117, 131], [64, 109, 125]],
  dark: [[48, 69, 99], [45, 66, 95], [42, 62, 91], [36, 54, 82], [34, 51, 78], [31, 48, 75], [29, 45, 71], [25, 39, 63], [23, 36, 60], [21, 34, 57], [17, 29, 50], [16, 27, 47], [14, 25, 45], [13, 23, 42], [10, 19, 36], [9, 18, 34], [8, 16, 31], [5, 11, 24], [4, 9, 20], [3, 7, 17]],
};
/** 每張紙的切口在多深的地方 */
const CUTS = [14, 30, 48, 100, 114, 132, 156, 212, 228, 250, 306, 322, 342, 368, 424, 442, 466, 520, 552];
/** 換階的切口，影子比階內的長一點 */
const TERRACES = [2, 6, 9, 13, 16];
/** 先算粗格子，中間用內插，曲線一樣平滑但快很多 */
const GRID = 8;
/** 紙面從離切口多遠開始亮起來 */
const CURL = 44;

const { sin, max, min } = Math;

/** 這一點有多深 */
function depthAt(x: number, y: number, width: number, height: number, scale: number) {
  // 先把整張紙揉彎，再量離中線多遠，直的對角線就成了來回轉折的河道
  const [u, v] = [x / scale, y / scale];
  const across = u + 128 * sin(v / 132 + 0.9) + 58 * sin(v / 66 + u / 190 + 2.2);
  const down = v + 112 * sin(u / 178 + 3.6) + 50 * sin(u / 80 - v / 160 + 0.7);
  const [wide, tall] = [width / scale, height / scale];
  // 河道稍微偏向右上，左下的淺灘就寬一些
  const aside = across / wide - down / tall - 0.13;
  const reach = (wide * tall) / Math.hypot(wide, tall);
  // 沿路有深潭也有淺灘，水流才會時寬時窄
  const pools = 62 * sin(u / 150 + v / 118 + 1.2) * sin(v / 172 - u / 236 + 0.4);
  return reach * (0.98 - Math.sqrt(aside * aside + 0.006)) + pools;
}
/** 每張紙自己的一點起伏，兩張之間時近時遠 */
const wobble = (nth: number, u: number, v: number) => 13 * sin(u / 83 + v / 121 + nth * 0.8) + 8 * sin(v / 57 - u / 140 + nth * 1.5);
/** 畫面小的時候，切口跟著收緊 */
const tightness = (width: number, height: number, scale: number) => min(1, (width * height) / Math.hypot(width, height) / scale / 740);
const scaleOf = (width: number) => (width < 700 ? 0.55 : 1);

export function paintLake(theme: 'light' | 'dark', width: number, height: number, ratio: number) {
  const sheets = SHEETS[theme];
  const scale = scaleOf(width);
  const shadow = theme === 'light' ? 0.09 : 0.3;
  const glow = theme === 'light' ? 0.1 : 0.03;
  const size = (scale + 1) / 2;
  const casts = CUTS.map((_, nth) => (TERRACES.includes(nth) ? 16 : 7) * size);
  const curl = CURL * size;
  const facings = new Float64Array(CUTS.length);
  const [wide, tall] = [Math.round(width * ratio), Math.round(height * ratio)];
  const image = new ImageData(wide, tall);
  const pixels = new Uint32Array(image.data.buffer);
  const pack = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  const plain = sheets.map((sheet) => pack(...sheet));

  const [across, down] = [Math.ceil(width / GRID) + 1, Math.ceil(height / GRID) + 1];
  const count = CUTS.length;
  const tight = tightness(width, height, scale);
  const fields = CUTS.map(() => new Float32Array(across * down));
  for (let i = 0; i < across * down; i++) {
    const [x, y] = [(i % across) * GRID, Math.floor(i / across) * GRID];
    const depth = depthAt(x, y, width, height, scale);
    for (let nth = 0; nth < count; nth++) fields[nth][i] = (depth - CUTS[nth] * tight + wobble(nth, x / scale, y / scale)) * scale;
  }

  const step = 1 / (ratio * GRID);
  for (let gy = 0; gy < down - 1; gy++) {
    const [top, bottom] = [Math.round(gy * GRID * ratio), min(tall, Math.round((gy + 1) * GRID * ratio))];
    for (let gx = 0; gx < across - 1; gx++) {
      const [left, right] = [Math.round(gx * GRID * ratio), min(wide, Math.round((gx + 1) * GRID * ratio))];
      const i = gy * across + gx;
      // 整格都在切口和影子之外的紙不用逐點算
      let first = 0;
      const lowest = (nth: number) => min(fields[nth][i], fields[nth][i + 1], fields[nth][i + across], fields[nth][i + across + 1]);
      const highest = (nth: number) => max(fields[nth][i], fields[nth][i + 1], fields[nth][i + across], fields[nth][i + across + 1]);
      while (first < count && lowest(first) >= casts[first]) first++;
      if (first === count || highest(first) <= -curl) {
        for (let y = top; y < bottom; y++) pixels.fill(plain[first], y * wide + left, y * wide + right);
        continue;
      }
      // 影子往右下落：左上方的切口影子重，右下方的只有一點
      for (let nth = first; nth < count; nth++) {
        const sx = fields[nth][i + 1] - fields[nth][i];
        const sy = fields[nth][i + across] - fields[nth][i];
        facings[nth] = max(0, (sx * 0.55 + sy * 0.83) / (Math.sqrt(sx * sx + sy * sy) || 1));
      }
      for (let y = top; y < bottom; y++) {
        const fy = y * step - gy;
        for (let x = left; x < right; x++) {
          const fx = x * step - gx;
          let nth = first;
          let gap = 99;
          let next = -99;
          let dim = 1;
          for (; nth < count; nth++) {
            const field = fields[nth];
            const a = field[i] + (field[i + 1] - field[i]) * fx;
            const b = field[i + across] + (field[i + across + 1] - field[i + across]) * fx;
            const value = a + (b - a) * fy;
            if (value < 0) { next = value; break; }
            gap = value;
            const far = 1 - value / (casts[nth] * (0.35 + 0.65 * facings[nth]));
            if (far > 0) dim *= 1 - shadow * (0.35 + 0.65 * facings[nth]) * far * far;
          }
          let [r, g, b] = [sheets[nth][0], sheets[nth][1], sheets[nth][2]];
          if (next > -curl) {
            const lift = glow * (1 + next / curl) ** 2;
            r += (255 - r) * lift; g += (255 - g) * lift; b += (255 - b) * lift;
          }
          // 影子帶著水的藍，不是灰的
          r *= dim; g *= (dim * 2 + 1) / 3; b *= (dim + 2) / 3;
          // 切口反鋸齒：和上面那張紙混一點
          const mix = 0.5 - gap * ratio * 0.7;
          if (nth && mix > 0) {
            const above = sheets[nth - 1];
            r += (above[0] - r) * mix; g += (above[1] - g) * mix; b += (above[2] - b) * mix;
          }
          pixels[y * wide + x] = pack(r, g, b);
        }
      }
    }
  }
  return image;
}
