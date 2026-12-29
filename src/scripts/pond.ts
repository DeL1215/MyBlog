/**
 * 池塘的水面：波紋、錦鯉、小魚苗、睡蓮和螢火蟲，全部換成字元畫成一張透明的圖。
 * 由下往上是：影子、魚、水面的波紋、睡蓮，晚上還有螢火蟲。波紋從魚身上流過，遇到葉子才繞開；點水面會灑飼料，附近的魚會游過來吃。
 * 在背景執行緒裡跑（pond-worker.ts），不碰網頁；要貼到哪裡由 backdrop.ts 決定。
 *
 * 省算力的做法：
 * - 字元先畫成小圖塊，之後直接貼像素，而且只重貼有變的格子。
 * - 魚每次都更新，水面分三批輪流更新（每一列約每秒七次，水很慢，看不出來）。
 * - 實體卡片底下完全不算；玻璃後面的模糊另外交出一張很小的圖。
 */
import { HUE, PALETTES } from './palette';
import { createKoi, plotKoi, plotShadow, swim, type Koi, type Point } from './koi';
import { addShoals, dart, plotShoal, type Shoal } from './fry';
import { float, plotCrumbShadow, plotPellet, scatter, type Pellet } from './feed';
import { addFireflies, hover, plotFirefly, type Firefly } from './firefly';
import { drift, growLilies, plotLily, plotLilyShadow, type Lily } from './lily';
import { blank, penOf, snap, type Picture, type Sheet } from './sheet';
import { makeWater, WAKE, type Ripple, type Spring } from './water';

const GLYPHS = " .:-=+*o%#@~(_/|\\)█▌●";
const CODE = Object.fromEntries([...GLYPHS].map((glyph, code) => [glyph, code]));
/** 每個顏色分幾階深淺，0 最深 */
const TONES = 16;
const HUES = PALETTES.light.length;
const FONT = "Consolas, Menlo, 'DejaVu Sans Mono', monospace";
/** 水面分幾批輪流更新 */
const PASSES = 3;
/** 格子上面蓋著什麼 */
const OPEN = 0;
const GLASS = 1;
const SOLID = 2;

const encode = (glyph: string, hue: number, tone: number) => (CODE[glyph] * HUES + hue) * TONES + tone;
const water = makeWater((glyph, tone, colour) => encode(glyph, HUE[colour], tone));

export type Theme = 'dark' | 'light';
/** 卡片在畫面上的位置（CSS 像素） */
export interface Card { left: number; top: number; right: number; bottom: number; glass: boolean }
export type Order =
  | { type: 'fit'; id: number; width: number; height: number; ratio: number; theme: Theme; cards: Card[] }
  | { type: 'dress'; id: number; theme: Theme }
  /** 往前走；0 秒就只是照著新的卡片位置重畫。cards 是卡片移動過才給 */
  | { type: 'step'; seconds: number; cards?: Card[] }
  | { type: 'tap'; x: number; y: number };
/** id 是照哪一次 fit 或 dress 畫的；frost 是玻璃後面要放大的模糊小圖 */
export interface Reply { id: number; image: Picture; frost: Picture; step: boolean; cost: number }

export function makePond(send: (reply: Reply, move: Transferable[]) => void) {
  let [width, height, id] = [0, 0, 0];
  let theme: Theme = 'light';
  /** 字元一直留在 art 上；送出去的是 copy */
  let art: Sheet = blank(1, 1);
  let copy: Sheet = blank(1, 1);
  let school: Koi[] = [];
  let shoals: Shoal[] = [];
  let fireflies: Firefly[] = [];
  let lilies: Lily[] = [];
  /** 每片睡蓮上面疊著哪幾片 */
  let overlaps: Lily[][] = [];
  let ripples: Ripple[] = [];
  let springs: Spring[] = [];
  let pellets: Pellet[] = [];
  let clock = 0;
  let started = false;
  let nextDrop = 2;
  let ratio = 0;
  let columns = 0;
  let rows = 0;
  let cellWidth = 6;
  let cellHeight = 10;
  let tileWidth = 0;
  let tileHeight = 0;
  let palette = PALETTES[theme];
  let tiles: Uint32Array[] = [];
  let shapes: Uint8Array[] = [];
  let image = new ImageData(1, 1);
  let pixels = new Uint32Array(image.data.buffer);
  /** 這一列每格離最近的葉子多遠，以及往外的方向 */
  let near = new Float32Array();
  let outX = new Float32Array();
  let outY = new Float32Array();
  /** 水面單獨存一份，沒輪到的列沿用上次的結果 */
  let pool = new Uint16Array();
  let pass = 0;
  let cover = new Uint8Array();
  let cards: Card[] = [];
  /** 下一次整張重算，不分批 */
  let whole = true;
  /** 玻璃後面的模糊：很小的一張圖，放大時自然變柔 */
  let frost: Sheet = blank(1, 1);
  let frostImage = new ImageData(1, 1);
  let tints: number[][] = [];
  /** 每個字元平均蓋住多少面積 */
  let ink: number[] = [];
  let haze = new Float32Array();
  let spread = new Float32Array();
  /** 記錄每格最後被哪條魚畫過，同一格不重複打光 */
  let stamps = new Uint32Array();
  let stamp = 0;
  /** 每格的字元、顏色、深淺合成一個數字；shown 是上一次畫出來的樣子 */
  let cells = new Uint16Array();
  let shown = new Uint16Array();

  function resize() {
    tileWidth = Math.round(6 * ratio);
    tileHeight = Math.round(10 * ratio);
    cellWidth = tileWidth / ratio;
    cellHeight = tileHeight / ratio;
    columns = Math.ceil(width / cellWidth);
    rows = Math.ceil(height / cellHeight);
    art = blank(columns * tileWidth, rows * tileHeight);
    copy = blank(art.width, art.height);
    image = new ImageData(art.width, art.height);
    pixels = new Uint32Array(image.data.buffer);
    near = new Float32Array(Math.ceil(columns / 2));
    outX = new Float32Array(near.length);
    outY = new Float32Array(near.length);
    pool = new Uint16Array(columns * rows);
    cover = new Uint8Array(columns * rows);
    stamps = new Uint32Array(columns * rows);
    haze = new Float32Array(Math.ceil(columns / 2) * rows * 4);
    spread = new Float32Array(haze.length);
    frost = blank(Math.ceil(columns / 2), rows);
    frostImage = new ImageData(frost.width, rows);
    cells = new Uint16Array(columns * rows);
    shown = new Uint16Array(columns * rows);
    makeTiles();
    measure();
    lilies = growLilies(width, height);
    overlaps = lilies.map((lily, i) => lilies.slice(i + 1).filter(({ home, radius }) => Math.hypot(home.x - lily.home.x, home.y - lily.home.y) < radius + lily.radius + 20));
  }

  /** 只換顏色，水和魚照常動 */
  function dress(next: Theme) {
    theme = next;
    palette = PALETTES[theme];
    tiles = [];
    tints = [];
    shown.fill(0xffff);
  }

  function makeTiles() {
    const pen = penOf(blank(tileWidth, tileHeight), { willReadFrequently: true });
    pen.font = `100px ${FONT}`;
    const size = (tileWidth / pen.measureText('0').width) * 100;
    pen.font = `${size}px ${FONT}`;
    pen.textBaseline = 'middle';
    tiles = [];
    tints = [];
    shapes = [...GLYPHS].map((glyph) => {
      pen.clearRect(0, 0, tileWidth, tileHeight);
      // 飼料的方塊和圓點自己畫，各種字型看起來才一樣
      if (glyph === '█') pen.fillRect(0, 0, tileWidth, tileHeight);
      else if (glyph === '▌') pen.fillRect(0, 0, Math.round(tileWidth / 2), tileHeight);
      else if (glyph === '●') {
        pen.beginPath();
        pen.arc(tileWidth / 2, tileHeight / 2, tileWidth / 2, 0, Math.PI * 2);
        pen.fill();
      } else pen.fillText(glyph, 0, tileHeight * 0.52);
      const { data } = pen.getImageData(0, 0, tileWidth, tileHeight);
      return Uint8Array.from({ length: tileWidth * tileHeight }, (_, i) => data[i * 4 + 3]);
    });
    ink = shapes.map((shape) => shape.reduce((sum, value) => sum + value, 0) / shape.length / 255);
  }

  /** 第一次用到某個組合時才做圖塊：同色的淡底，加上較深的字元 */
  function makeTile(cell: number) {
    const tone = (cell % TONES) / (TONES - 1);
    const { dark, light, fill, veil } = palette[Math.floor(cell / TONES) % HUES];
    const shape = shapes[Math.floor(cell / TONES / HUES)];
    const mix = (t: number) => dark.map((value, i) => Math.max(0, value + (light[i] - value) * t));
    const under = mix(tone);
    const ink = mix(fill > 0.5 ? tone * 0.5 - 0.42 : tone);
    const tile = Uint32Array.from(shape, (cover) => {
      const over = (cover / 255) * (veil ? veil * (0.2 + 0.8 * tone) : 1);
      const alpha = over + fill * (1 - over);
      if (!alpha) return 0;
      const [red, green, blue] = under.map((value, i) => Math.round((ink[i] * over + value * fill * (1 - over)) / alpha));
      return ((Math.round(alpha * 255) << 24) | (blue << 16) | (green << 8) | red) >>> 0;
    });
    tiles[cell] = tile;
    return tile;
  }

  /** 標出卡片蓋住哪些格子 */
  function measure() {
    cover.fill(OPEN);
    whole ||= cards.some(({ glass }) => !glass);
    for (const { left, top, right, bottom, glass } of cards) {
      // 實體卡片往內縮一點：四角是圓的，捲動時新的畫面也會晚一步到
      const [inset, margin] = glass ? [0, 0] : [5, 60];
      const firstRow = Math.max(0, Math.ceil((top + margin) / cellHeight));
      const lastRow = Math.min(rows, Math.floor((bottom - margin) / cellHeight));
      const first = Math.max(0, Math.ceil((left + inset) / cellWidth));
      const end = Math.min(columns, Math.floor((right - inset) / cellWidth));
      for (let row = firstRow; row < lastRow; row++) cover.fill(glass ? GLASS : SOLID, row * columns + first, row * columns + Math.max(first, end));
    }
  }

  function put(x: number, y: number, glyph: string, hue: number, tone: number) {
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return;
    cells[row * columns + column] = encode(glyph, hue, tone);
  }

  const hueOf = (cell: number) => Math.floor(cell / TONES) % HUES;
  const isKoi = (cell: number) => hueOf(cell) >= HUE.white && hueOf(cell) <= HUE.fin;

  /** 把魚身上的一格調暗 */
  function shade(x: number, y: number) {
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return;
    const at = row * columns + column;
    if (isKoi(cells[at])) cells[at] -= Math.min(cells[at] % TONES, 5);
  }

  /** 飼料的影子：落在魚身上時只把魚調暗 */
  function dim(x: number, y: number, glyph: string, hue: number, tone: number) {
    if (isKoi(cells[Math.floor(y / cellHeight) * columns + Math.floor(x / cellWidth)] ?? 0)) shade(x, y);
    else put(x, y, glyph, hue, tone);
  }

  /** 畫飼料：落在魚或葉子上時填滿整格，才不會從空隙露出水；濺起的水花只畫在水上 */
  function speck(x: number, y: number, glyph: string, hue: number, tone: number) {
    const at = Math.floor(y / cellHeight) * columns + Math.floor(x / cellWidth);
    const under = hueOf(cells[at] ?? 0);
    const body = (under >= HUE.white && under <= HUE.fin) || (under >= HUE.leaf && under <= HUE.withered);
    if (!body) put(x, y, glyph, hue, tone);
    else if (hue >= HUE.grain) put(x, y, '█', hue, tone);
  }

  /** 螢火蟲照亮魚或葉子的一格；那裡沒有東西就回傳 false */
  function warm(x: number, y: number, by: number) {
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return false;
    const at = row * columns + column;
    const hue = hueOf(cells[at]);
    if (!isKoi(cells[at]) && (hue < HUE.leaf || hue > HUE.withered)) return false;
    cells[at] += Math.min(TONES - 1 - (cells[at] % TONES), by);
    return true;
  }

  /** 水面的一筆畫在水裡的東西上：字元用波紋的，底色留著；受光的那側亮、線中間暗 */
  function submerge(cell: number, wave: number) {
    const glyph = Math.floor(wave / TONES / HUES);
    // 水面的底紋很淡，不必畫在魚身上
    if (glyph === CODE['.'] || hueOf(wave) >= HUE.glint) return cell;
    const hue = hueOf(cell);
    const tone = cell % TONES;
    const lit = hueOf(wave) === HUE.foam;
    if (hue === HUE.shadow) return (glyph * HUES + hue) * TONES + (lit ? 15 : 0);
    return (glyph * HUES + hue) * TONES + (lit ? Math.min(15, tone + 5) : Math.max(0, tone - 3));
  }

  function claim(x: number, y: number) {
    const column = Math.floor(x / cellWidth);
    const row = Math.floor(y / cellHeight);
    if (column < 0 || row < 0 || column >= columns || row >= rows) return false;
    const at = row * columns + column;
    if (stamps[at] === stamp || cover[at] === SOLID) return false;
    stamps[at] = stamp;
    return true;
  }

  /** 魚苗和螢火蟲要去的地方：盡量挑沒被卡片蓋住、離 others 遠的水面 */
  function spot(others: Point[] = shoals.map(({ goal }) => goal)): Point {
    let best = { x: width / 2, y: height / 2 };
    let most = -1;
    for (let i = 0; i < 40; i++) {
      const place = { x: width * (0.03 + Math.random() * 0.94), y: height * (0.04 + Math.random() * 0.92) };
      const around = [[-14, 0], [14, 0], [0, 14]].every(([dx, dy]) => {
        const [column, row] = [Math.floor((place.x + dx) / cellWidth), Math.floor((place.y + dy) / cellHeight)];
        return column < 0 || row < 0 || column >= columns || row >= rows || cover[row * columns + column] === OPEN;
      });
      const apart = Math.min(600, ...others.map((other) => Math.hypot(other.x - place.x, other.y - place.y)));
      if (around && apart > most) [most, best] = [apart, place];
    }
    return best;
  }

  /** 冒一圈漣漪。連點時太多圈疊在一起會整片閃動，所以同一處要隔一下，總數也有上限 */
  function splash({ x, y }: Point, strength: number) {
    if (ripples.length >= (strength > 1 ? 10 : 6) || ripples.some((other) => other.age < 1.1 && Math.hypot(other.x - x, other.y - y) < 160)) return;
    ripples.push({ x, y, age: 0, strength });
  }

  /** 冒出一個新水圈：挑沒被卡片蓋住、離其他水圈遠的地方 */
  function rise(age = 0) {
    const size = (125 + Math.random() * 75) * (width < 700 ? 0.65 : 1);
    let best = { x: 0, y: 0 };
    let most = -Infinity;
    for (let i = 0; i < 20; i++) {
      const [x, y] = [Math.random() * width, Math.random() * height];
      let open = 0;
      for (let j = 0; j < 24; j++) {
        const reach = size * (j % 2 ? 0.45 : 0.85);
        const column = Math.floor((x + Math.cos(j * 0.52) * reach) / cellWidth);
        const row = Math.floor((y + Math.sin(j * 0.52) * reach) / cellHeight);
        if (column >= 0 && row >= 0 && column < columns && row < rows && cover[row * columns + column] === OPEN) open++;
      }
      const apart = Math.min(500, ...springs.map((other) => Math.hypot(other.x - x, other.y - y) - other.size - size));
      const score = open / 24 + Math.min(0, apart) / 80 + apart / 2500;
      if (score > most) [most, best] = [score, { x, y }];
    }
    springs.push({ ...best, size, age, life: 32 + Math.random() * 20 });
  }

  /** 把半寬 half 的圓算進這一列的 near：水離它多遠、往哪個方向 */
  function hug(cx: number, cy: number, half: number, y: number) {
    const reach = WAKE + half;
    const dy = y - cy;
    if (Math.abs(dy) >= reach) return;
    const span = Math.sqrt(reach * reach - dy * dy);
    // 兩格共用一個距離，寬度差不多等於一格的高度，看不出差別
    const pair = cellWidth * 2;
    const end = Math.min(near.length, Math.ceil((cx + span) / pair));
    for (let i = Math.max(0, Math.floor((cx - span) / pair)); i < end; i++) {
      const dx = (i + 0.5) * pair - cx;
      const limit = near[i] + half;
      const far = dx * dx + dy * dy;
      if (far >= limit * limit) continue;
      const d = Math.sqrt(far) || 1;
      near[i] = d - half;
      outX[i] = dx / d;
      outY[i] = dy / d;
    }
  }

  /** 重算一列水面 */
  function flow(row: number) {
    const start = row * columns;
    const y = (row + 0.5) * cellHeight;
    near.fill(WAKE);
    for (const { x, y: cy, radius, kind } of lilies) if (kind !== 'pink') hug(x, cy, radius, y);
    for (let column = 0; column < columns; column++) {
      const on = cover[start + column];
      if (on === SOLID) { pool[start + column] = 0; continue; }
      // 玻璃後面是模糊的，兩格算一次就夠
      if (on === GLASS && column % 2) { pool[start + column] = pool[start + column - 1]; continue; }
      const i = column >> 1;
      // 兩格共用的距離補回左右半格；離葉子很遠的不用補
      const away = near[i] < WAKE ? Math.max(0, near[i] + outX[i] * cellWidth * (column % 2 ? 0.5 : -0.5)) : WAKE;
      pool[start + column] = water((column + 0.5) * cellWidth, y, clock, away, outX[i], outY[i], ripples, springs);
    }
  }

  function draw() {
    // 第一次就有幾圈正在盪，而且年齡不同，不會同時消失
    const wanted = Math.max(1, Math.min(4, Math.round((width * height) / 430000)));
    while (springs.length < wanted) rise(started ? 0 : 7 + springs.length * 6);
    started = true;
    for (let row = whole ? 0 : pass; row < rows; row += whole ? 1 : PASSES) flow(row);
    whole = false;
    pass = (pass + 1) % PASSES;

    cells.set(pool);
    // 影子全部先畫，魚才不會被別條魚的影子蓋到
    for (const lily of lilies) plotLilyShadow(lily, cellWidth, cellHeight, put);
    for (const koi of school) plotShadow(koi, 4, put);
    for (const shoal of shoals) plotShoal(shoal, put);
    for (const koi of school) {
      stamp++;
      plotKoi(koi, 4, put, claim);
    }
    // 魚在水裡：葉子的影子落在魚背上，水面的波紋從上面流過
    for (const lily of lilies) plotLilyShadow(lily, cellWidth, cellHeight, shade);
    for (let at = 0; at < cells.length; at++) if (pool[at] && cells[at] !== pool[at]) cells[at] = submerge(cells[at], pool[at]);
    for (const pellet of pellets) plotCrumbShadow(pellet, cellWidth, dim);
    // 睡蓮在水面上，蓋住從下面游過的魚
    for (const [i, lily] of lilies.entries()) plotLily(lily, overlaps[i], cellWidth, cellHeight, put);
    // 飼料蓋在魚和葉子上面
    for (const pellet of pellets) plotPellet(pellet, cellWidth, speck);
    if (theme === 'dark') for (const fly of fireflies) plotFirefly(fly, width < 700 ? 0.8 : 1, cellWidth, cellHeight, put, warm);

    const misty = cards.some(({ glass }) => glass);
    if (misty) haze.fill(0);
    let [first, end, top, bottom] = [columns, 0, rows, 0];
    for (let row = 0, at = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, at++) {
        let cell = cells[at];
        if (cover[at] === SOLID) cell = 0;
        else if (cell && misty) stain((row * frost.width + (column >> 1)) * 4, cell);
        if (cell === shown[at]) continue;
        shown[at] = cell;
        if (column < first) first = column;
        if (column >= end) end = column + 1;
        if (row < top) top = row;
        bottom = row + 1;
        const tile = tiles[cell] ?? makeTile(cell);
        let to = row * tileHeight * art.width + column * tileWidth;
        for (let from = 0; from < tile.length; from += tileWidth, to += art.width) {
          for (let i = 0; i < tileWidth; i++) pixels[to + i] = tile[from + i];
        }
      }
    }
    if (end) penOf(art).putImageData(image, 0, 0, first * tileWidth, top * tileHeight, (end - first) * tileWidth, (bottom - top) * tileHeight);
    if (misty) glaze();
  }

  /** 把一格的顏色疊進模糊用的小圖，兩格併成一點；顏色調飽和一點，透過玻璃才不會灰掉 */
  function stain(to: number, cell: number) {
    const { dark, light, fill, veil } = palette[Math.floor(cell / TONES) % HUES];
    const tint = (tints[cell] ??= (() => {
      const tone = (cell % TONES) / (TONES - 1);
      const colour = dark.map((value, i) => value + (light[i] - value) * tone);
      const grey = (colour[0] + colour[1] + colour[2]) / 3;
      const alpha = Math.min(1, fill + (1 - fill) * ink[Math.floor(cell / TONES / HUES)] * (veil ? veil * tone : 2.6)) / 2;
      return [...colour.map((value) => Math.max(0, Math.min(255, grey + (value - grey) * 1.45)) * alpha), alpha];
    })());
    for (let i = 0; i < 4; i++) haze[to + i] += tint[i];
  }

  /** 一個方向的柔化（vertical 為上下，否則左右）。整張都算，捲動時卡片移到哪裡都有得貼 */
  function soften(from: Float32Array, to: Float32Array, vertical: boolean) {
    for (let row = 0; row < rows; row++) {
      // 超出畫面上下緣時，沿用最邊的一列
      const step = (by: number) => (vertical ? (Math.max(0, Math.min(rows - 1, row + by)) - row) * frost.width : by) * 4;
      const [a, b, c, d] = [step(-2), step(-1), step(1), step(2)];
      for (let i = (row * frost.width + 2) * 4, end = (row * frost.width + frost.width - 2) * 4; i < end; i++) {
        to[i] = from[i] * 0.34 + (from[i + b] + from[i + c]) * 0.23 + (from[i + a] + from[i + d]) * 0.1;
      }
    }
  }

  /** 玻璃後面：整片用同樣的模糊，沒有厚薄差別 */
  function glaze() {
    soften(haze, spread, false);
    soften(spread, haze, true);
    const { data } = frostImage;
    for (let i = 0; i < haze.length; i += 4) {
      const alpha = haze[i + 3];
      data[i + 3] = alpha * 255;
      if (alpha) for (let j = 0; j < 3; j++) data[i + j] = haze[i + j] / alpha;
    }
    penOf(frost).putImageData(frostImage, 0, 0);
  }

  function stock() {
    const count = Math.max(4, Math.min(8, Math.round((width * height) / 215000)));
    school = createKoi(count, width, height, width < 700 ? 0.6 : 1);
    // 先游一段，一開始就有自然的姿態
    for (let i = 0; i < 300; i++) swim(school, 0.05, width, height);
    shoals = [];
    addShoals(shoals, Math.max(1, Math.min(3, Math.round((width * height) / 430000))), width < 700 ? 0.8 : 1, spot);
    fireflies = addFireflies(Math.max(6, Math.min(16, Math.round((width * height) / 105000))), spot);
  }

  function advance(dt: number) {
    clock += dt;
    for (const ripple of ripples) ripple.age += dt;
    ripples = ripples.filter(({ age }) => age < 5);
    for (const spring of springs) spring.age += dt;
    springs = springs.filter(({ age, life }) => age < life);
    // 偶爾自己冒一圈小漣漪
    if (clock > nextDrop) {
      ripples.push({ x: Math.random() * width, y: Math.random() * height, age: 0, strength: 0.9 });
      nextDrop = clock + 4 + Math.random() * 5;
    }
    swim(school, dt, width, height, pellets);
    pellets = float(pellets, dt, school, splash);
    dart(shoals, dt, clock, school, ripples, spot);
    hover(fireflies, dt, clock, spot);
    drift(lilies, dt, clock, school, ripples, pass === 0);
  }

  let stockedWidth = 0;
  /** 照視窗排格子；手機捲動時網址列收合只會改變高度，不必重新放魚 */
  function fit() {
    resize();
    springs = springs.filter(({ x, y }) => x < width && y < height);
    if (width !== stockedWidth) stock();
    stockedWidth = width;
  }

  function deliver(step: boolean, begin: number) {
    // 搬走的圖不能再畫，所以搬的是複本；在原地跑時直接交出去就好
    let image: Picture;
    if (typeof OffscreenCanvas !== 'undefined' && copy instanceof OffscreenCanvas) {
      penOf(copy).drawImage(art, 0, 0);
      image = snap(copy);
    } else image = snap(art);
    const mist = snap(frost);
    send({ id, image, frost: mist, step, cost: performance.now() - begin }, [image, mist].filter((one) => one instanceof ImageBitmap));
  }

  // 水面從不同的時刻開始，每次打開都不一樣
  clock = Math.random() * 400;
  nextDrop = clock + 2;

  return (order: Order) => {
    const begin = performance.now();
    if (order.type === 'tap') {
      splash(order, 1.7);
      scatter(pellets, order);
      return;
    }
    if (order.type === 'step') {
      if (order.cards) {
        cards = order.cards;
        measure();
      }
      if (order.seconds) advance(order.seconds);
      else whole = true;
    } else {
      id = order.id;
      if (order.type === 'fit') {
        ({ width, height, ratio, cards } = order);
        whole = true;
        dress(order.theme);
        fit();
      } else dress(order.theme);
    }
    draw();
    deliver(order.type === 'step', begin);
  };
}
