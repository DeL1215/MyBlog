/**
 * ASCII 背景：一池水、幾條錦鯉和一群群小魚苗，水面上漂著睡蓮。
 * 由下往上是：水底的影子、魚、水面的波紋、睡蓮，晚上還有螢火蟲。波紋從魚身上流過，遇到葉子才繞開；點水面會灑飼料，附近的魚會游過來吃。
 * 系統設定「減少動態效果」時只畫一張靜止畫面。
 *
 * 省算力的做法：
 * - 字元先畫成小圖塊，之後直接貼像素，而且只重貼有變的格子。
 * - 魚每次都更新，水面分三批輪流更新（每一列約每秒七次，水很慢，看不出來）。
 * - 實體卡片底下完全不算；玻璃的模糊直接在這裡畫，不用瀏覽器昂貴的 backdrop-filter。
 * - 每秒只更新約二十次；分頁切走時瀏覽器會自動停下。
 */
import { HUE, PALETTES } from './palette';
import { createKoi, plotKoi, plotShadow, swim, type Koi, type Point } from './koi';
import { addShoals, dart, plotShoal, type Shoal } from './fry';
import { float, plotCrumbShadow, plotPellet, scatter, type Pellet } from './feed';
import { addFireflies, hover, plotFirefly, type Firefly } from './firefly';
import { drift, growLilies, plotLily, plotLilyShadow, type Lily } from './lily';
import { aside } from './ascii/aside';
import { paintLake } from './lake';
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

/** 一個背景場景。同一時間只有一個醒著，其他的完全不算 */
export interface Backdrop {
  show(): void | Promise<void>;
  /** 還沒輪到它，先準備好，切過來才不用等 */
  warm(): void | Promise<void>;
  hide(): void;
  pause(on: boolean): void;
}

export function startPond(canvas: HTMLCanvasElement, bed: HTMLCanvasElement, still: boolean): Backdrop {
  const context = canvas.getContext('2d')!;

  let awake = false;
  let paused = still;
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
  let frame = 0;
  let last = 0;
  /** 最近每格平均花多少毫秒；電腦跟不上時自動降低更新頻率 */
  let cost = 4;

  let ratio = 0;
  let columns = 0;
  let rows = 0;
  let cellWidth = 6;
  let cellHeight = 10;
  let tileWidth = 0;
  let tileHeight = 0;
  const root = document.documentElement;
  const pickTheme = (): 'dark' | 'light' => (root.dataset.theme === 'dark' ? 'dark' : 'light');
  const sizeNow = () => [innerWidth, innerHeight, devicePixelRatio].join();
  let palette = PALETTES[pickTheme()];
  /** 格子和魚是照多大的視窗排的 */
  let sized = '';
  /** 現在鋪著的湖底是哪一張 */
  let laid = '';
  const wanted = () => `${pickTheme()} ${sizeNow()}`;
  /** 湖底縮成很小的一張，放大後是模糊的，給玻璃卡片用 */
  const haziness = document.createElement('canvas');
  /** 畫過的湖底留著，切換深淺色時不用重畫 */
  let lakes: Partial<Record<'dark' | 'light', Promise<ImageBitmap>>> = {};
  let lakeSize = '';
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
  let panes: { x: number; y: number; width: number; height: number; radius: number }[] = [];
  /** 版面移動過，要重新量卡片位置並整張重算 */
  let moved = true;
  /** 玻璃後面的模糊：很小的一張圖，放大時自然變柔 */
  const frost = document.createElement('canvas');
  const frostPen = frost.getContext('2d')!;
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
    sized = sizeNow();
    ratio = Math.min(devicePixelRatio, 2);
    tileWidth = Math.round(6 * ratio);
    tileHeight = Math.round(10 * ratio);
    cellWidth = tileWidth / ratio;
    cellHeight = tileHeight / ratio;
    columns = Math.ceil(innerWidth / cellWidth);
    rows = Math.ceil(innerHeight / cellHeight);
    canvas.width = columns * tileWidth;
    canvas.height = rows * tileHeight;
    canvas.style.width = `${columns * cellWidth}px`;
    canvas.style.height = `${rows * cellHeight}px`;
    image = new ImageData(canvas.width, canvas.height);
    pixels = new Uint32Array(image.data.buffer);
    near = new Float32Array(Math.ceil(columns / 2));
    outX = new Float32Array(near.length);
    outY = new Float32Array(near.length);
    pool = new Uint16Array(columns * rows);
    cover = new Uint8Array(columns * rows);
    stamps = new Uint32Array(columns * rows);
    haze = new Float32Array(Math.ceil(columns / 2) * rows * 4);
    spread = new Float32Array(haze.length);
    frost.width = Math.ceil(columns / 2);
    frost.height = rows;
    frostImage = new ImageData(frost.width, rows);
    moved = true;
    cells = new Uint16Array(columns * rows);
    shown = new Uint16Array(columns * rows);
    makeTiles();
    lilies = growLilies(innerWidth, innerHeight);
    overlaps = lilies.map((lily, i) => lilies.slice(i + 1).filter(({ home, radius }) => Math.hypot(home.x - lily.home.x, home.y - lily.home.y) < radius + lily.radius + 20));
  }

  /** 拿一張現在這個大小的湖底；沒有就請另一條執行緒畫 */
  function lakeOf(theme: 'dark' | 'light') {
    if (lakeSize !== sizeNow()) {
      for (const old of Object.values(lakes)) old.then((lake) => lake.close(), () => {});
      [lakeSize, lakes] = [sizeNow(), {}];
    }
    const size = [theme, innerWidth, innerHeight, Math.min(devicePixelRatio, 2)] as const;
    return (lakes[theme] ??= aside<ImageBitmap>(new Worker(new URL('./lake-painter.ts', import.meta.url), { type: 'module' }), size)
      .catch(() => createImageBitmap(paintLake(...size))));
  }

  /** 鋪上湖底，字元的顏色也跟著換，整張重貼 */
  function lay(lake: ImageBitmap | ImageData) {
    laid = wanted();
    bed.width = lake.width;
    bed.height = lake.height;
    const under = bed.getContext('2d')!;
    if (lake instanceof ImageData) under.putImageData(lake, 0, 0);
    else under.drawImage(lake, 0, 0);
    haziness.width = Math.ceil(innerWidth / 36);
    haziness.height = Math.ceil(innerHeight / 36);
    const pen = haziness.getContext('2d')!;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(bed, 0, 0, haziness.width, haziness.height);
    palette = PALETTES[pickTheme()];
    tiles = [];
    tints = [];
    shown.fill(0xffff);
  }

  /** 湖底跟上現在的深淺色和大小；畫好之前舊的照舊 */
  async function relay() {
    while (laid !== wanted()) {
      const want = wanted();
      const lake = await lakeOf(pickTheme());
      if (want === wanted() && laid !== want) lay(lake);
    }
  }

  function makeTiles() {
    const sheet = document.createElement('canvas');
    sheet.width = tileWidth;
    sheet.height = tileHeight;
    const pen = sheet.getContext('2d', { willReadFrequently: true })!;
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

  /** 量出卡片蓋住哪些格子 */
  function measure() {
    moved = false;
    cover.fill(OPEN);
    panes = [];
    for (const card of document.querySelectorAll('.glass, .solid')) {
      const { left, top, right, bottom, width, height } = card.getBoundingClientRect();
      if (!width || bottom < 0 || top > innerHeight) continue;
      const glass = card.classList.contains('glass');
      if (glass) panes.push({ x: left * ratio, y: top * ratio, width: width * ratio, height: height * ratio, radius: Math.min(height / 2, parseFloat(getComputedStyle(card).borderTopLeftRadius)) * ratio });
      // 實體卡片四角是圓的，往內縮一點才不會露出空白
      const inset = glass ? 0 : 5;
      const firstRow = Math.max(0, Math.ceil((top + inset) / cellHeight));
      const lastRow = Math.min(rows, Math.floor((bottom - inset) / cellHeight));
      const first = Math.max(0, Math.ceil((left + inset) / cellWidth));
      const end = Math.min(columns, Math.floor((right - inset) / cellWidth));
      for (let row = firstRow; row < lastRow; row++) cover.fill(glass ? GLASS : SOLID, row * columns + first, row * columns + end);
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
    if (moved) measure();
    let best = { x: innerWidth / 2, y: innerHeight / 2 };
    let most = -1;
    for (let i = 0; i < 40; i++) {
      const place = { x: innerWidth * (0.03 + Math.random() * 0.94), y: innerHeight * (0.04 + Math.random() * 0.92) };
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
    const size = (125 + Math.random() * 75) * (innerWidth < 700 ? 0.65 : 1);
    let best = { x: 0, y: 0 };
    let most = -Infinity;
    for (let i = 0; i < 20; i++) {
      const [x, y] = [Math.random() * innerWidth, Math.random() * innerHeight];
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
    const all = moved || paused;
    if (moved) measure();
    // 第一次就有幾圈正在盪，而且年齡不同，不會同時消失
    const wanted = Math.max(1, Math.min(4, Math.round((innerWidth * innerHeight) / 430000)));
    while (springs.length < wanted) rise(started ? 0 : 7 + springs.length * 6);
    started = true;
    for (let row = all ? 0 : pass; row < rows; row += all ? 1 : PASSES) flow(row);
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
    if (palette === PALETTES.dark) for (const fly of fireflies) plotFirefly(fly, innerWidth < 700 ? 0.8 : 1, cellWidth, cellHeight, put, warm);

    if (panes.length) haze.fill(0);
    let [first, end, top, bottom] = [columns, 0, rows, 0];
    for (let row = 0, at = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, at++) {
        let cell = cells[at];
        if (cover[at] === SOLID) cell = 0;
        else if (cell && panes.length) stain((row * frost.width + (column >> 1)) * 4, cell);
        if (cell === shown[at]) continue;
        shown[at] = cell;
        if (column < first) first = column;
        if (column >= end) end = column + 1;
        if (row < top) top = row;
        bottom = row + 1;
        const tile = tiles[cell] ?? makeTile(cell);
        let to = row * tileHeight * canvas.width + column * tileWidth;
        for (let from = 0; from < tile.length; from += tileWidth, to += canvas.width) {
          for (let i = 0; i < tileWidth; i++) pixels[to + i] = tile[from + i];
        }
      }
    }
    if (end) context.putImageData(image, 0, 0, first * tileWidth, top * tileHeight, (end - first) * tileWidth, (bottom - top) * tileHeight);
    if (panes.length) glaze();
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

  /** 一個方向的柔化（vertical 為上下，否則左右）。連玻璃外圍 margin 格一起算，靠邊的地方才會和中間一樣 */
  function soften(from: Float32Array, to: Float32Array, vertical: boolean, margin: number) {
    for (const { x, y, width, height } of panes) {
      const left = Math.max(2, Math.floor(x / tileWidth / 2) - 1);
      const right = Math.min(frost.width - 2, Math.ceil((x + width) / tileWidth / 2) + 1);
      const last = Math.min(rows, Math.ceil((y + height) / tileHeight) + margin);
      for (let row = Math.max(0, Math.floor(y / tileHeight) - margin); row < last; row++) {
        // 超出畫面上下緣時，沿用最邊的一列
        const step = (by: number) => (vertical ? (Math.max(0, Math.min(rows - 1, row + by)) - row) * frost.width : by) * 4;
        const [a, b, c, d] = [step(-2), step(-1), step(1), step(2)];
        for (let i = (row * frost.width + left) * 4, end = (row * frost.width + right) * 4; i < end; i++) {
          to[i] = from[i] * 0.34 + (from[i + b] + from[i + c]) * 0.23 + (from[i + a] + from[i + d]) * 0.1;
        }
      }
    }
  }

  /** 玻璃：整片用同樣的模糊，沒有厚薄差別 */
  function glaze() {
    soften(haze, spread, false, 3);
    soften(spread, haze, true, 1);
    const { data } = frostImage;
    for (let i = 0; i < haze.length; i += 4) {
      const alpha = haze[i + 3];
      data[i + 3] = alpha * 255;
      if (alpha) for (let j = 0; j < 3; j++) data[i + j] = haze[i + j] / alpha;
    }
    frostPen.putImageData(frostImage, 0, 0);

    const pen = context;
    pen.imageSmoothingEnabled = true;
    for (const { x, y, width, height, radius } of panes) {
      pen.save();
      pen.beginPath();
      pen.roundRect(x, y, width, height, radius);
      pen.clip();
      pen.drawImage(haziness, 0, 0, innerWidth * ratio, innerHeight * ratio);
      pen.drawImage(frost, 0, 0, frost.width * 2 * tileWidth, canvas.height);
      pen.restore();
    }
  }

  function stock() {
    const [width, height] = [innerWidth, innerHeight];
    const count = Math.max(4, Math.min(8, Math.round((width * height) / 215000)));
    school = createKoi(count, width, height, width < 700 ? 0.6 : 1);
    // 先游一段，一開始就有自然的姿態
    for (let i = 0; i < 300; i++) swim(school, 0.05, width, height);
    shoals = [];
    addShoals(shoals, Math.max(1, Math.min(3, Math.round((width * height) / 430000))), width < 700 ? 0.8 : 1, spot);
    fireflies = addFireflies(Math.max(6, Math.min(16, Math.round((width * height) / 105000))), spot);
  }

  function tick(time: number) {
    frame = 0;
    if (!awake) return;
    // 每秒約二十次，魚游得慢，一格又有 6 像素寬，再快也看不太出來；
    // 電腦跟不上就再降一半。捲動時不等，立刻重畫
    if (!moved && !paused && time - last < (cost > 25 ? 85 : 45)) { request(); return; }
    const dt = Math.min(0.1, (time - last) / 1000);
    last = time;
    const begin = performance.now();
    if (!paused) {
      clock += dt;
      for (const ripple of ripples) ripple.age += dt;
      ripples = ripples.filter(({ age }) => age < 5);
      for (const spring of springs) spring.age += dt;
      springs = springs.filter(({ age, life }) => age < life);
      // 偶爾自己冒一圈小漣漪
      if (clock > nextDrop) {
        ripples.push({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, age: 0, strength: 0.9 });
        nextDrop = clock + 4 + Math.random() * 5;
      }
      swim(school, dt, innerWidth, innerHeight, pellets);
      pellets = float(pellets, dt, school, splash);
      dart(shoals, dt, clock, school, ripples, spot);
      hover(fireflies, dt, clock, spot);
      drift(lilies, dt, clock, school, ripples, pass === 0);
    }
    draw();
    cost += (performance.now() - begin - cost) * 0.1;
    if (!paused) request();
  }

  function request() {
    if (awake) frame ||= requestAnimationFrame(tick);
  }

  function shift() {
    moved = true;
    request();
  }

  let stockedWidth = 0;
  /** 照現在的視窗排格子；手機捲動時網址列收合只會改變高度，不必重新放魚 */
  function fit() {
    resize();
    springs = springs.filter(({ x, y }) => x < innerWidth && y < innerHeight);
    if (innerWidth !== stockedWidth) stock();
    stockedWidth = innerWidth;
  }
  addEventListener('resize', () => {
    if (!awake) return;
    fit();
    request();
    relay().then(shift);
  });
  addEventListener('scroll', shift, { passive: true });
  // 切換深淺色
  new MutationObserver(() => { if (awake && laid !== wanted()) relay().then(shift); }).observe(root, { attributeFilter: ['data-theme'] });
  new ResizeObserver(shift).observe(document.body);
  addEventListener('click', (event) => {
    if (!awake || paused || (event.target instanceof Element && event.target.closest('.glass, .solid, .controls'))) return;
    const at = { x: event.clientX, y: event.clientY };
    splash(at, 1.7);
    scatter(pellets, at);
  });

  /** 睡著時視窗大小或深淺色變過，就跟上。一次只做一點，正在動的場景才不會頓 */
  const rest = () => new Promise((done) => setTimeout(done, 30));
  let catching: Promise<void> | undefined;
  const behind = () => sized !== sizeNow() || laid !== wanted();
  function catchUp() {
    return (catching ??= (async () => {
      while (behind()) {
        await relay();
        if (sized !== sizeNow()) {
          await rest();
          fit();
        }
      }
      await rest();
      if (!awake) draw();
    })().finally(() => { catching = undefined; }));
  }

  // 水面從不同的時刻開始，每次打開都不一樣
  clock = Math.random() * 400;
  nextDrop = clock + 2;

  return {
    async show() {
      if (awake) return;
      if (!root.dataset.backdrop && !sized) {
        // 剛打開網頁，畫面上還沒有東西在動：直接畫，湖底才不會晚一步冒出來
        fit();
        const lake = paintLake(pickTheme(), innerWidth, innerHeight, ratio);
        lay(lake);
        lakeSize = sizeNow();
        lakes = { [pickTheme()]: createImageBitmap(lake) };
      }
      while (behind()) await catchUp();
      awake = true;
      shift();
      // 另一種深淺色的湖底也先畫好
      setTimeout(() => { if (awake) lakeOf(pickTheme() === 'dark' ? 'light' : 'dark'); }, 2500);
    },
    async warm() {
      if (!awake && behind()) await catchUp();
    },
    hide() { awake = false; },
    pause(on) {
      paused = on || still;
      request();
    },
  };
}
