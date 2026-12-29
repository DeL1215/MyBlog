/**
 * 在背景執行緒把一份彩色畫面換成字元，再把整張圖交給 host.ts 貼到畫面上。
 * 每個場景只要準備好一個 Stage（畫面本身和怎麼往前走），剩下的都在這裡。
 */
import { clamp } from './noise';

/** 卡片在畫面上的位置（CSS 像素） */
export interface Pane { left: number; top: number; right: number; bottom: number }
/** source 是這種深淺色要下載的圖，other 是另一種的 */
export interface Build { type: 'build'; id: number; width: number; height: number; day: boolean; ratio: number; source: string; other: string; /** 網頁剛打開、還沒有別的場景在動：不用怕吵到誰，越快越好 */ rush: boolean }
export type Order =
  | Build
  | { type: 'cover'; panes: Pane[]; radius: number }
  | { type: 'step'; seconds: number }
  | { type: 'tap'; x: number; y: number };
/** size 是整張圖的 CSS 像素，格子排滿所以會比畫面大一點點；step 是照著時間往前走的一格，其他是卡片移開後補畫的 */
export type Reply = { id: number; image: ImageBitmap; size: [number, number]; step: boolean; cost: number } | { id: number; error: string };

/** 一格要畫什麼字；null 就照明暗挑字，空字串就只有底色 */
export type Mark = [glyph: string, colour: string] | null;
export type Pen = OffscreenCanvasRenderingContext2D;
export interface Tile { width: number; height: number; ratio: number }

export interface Stage {
  /** colours 的寬高；不一定等於畫面的像素，cell 是一格字佔其中幾點，tile 是一格字的 CSS 像素 */
  width: number;
  height: number;
  cell: [number, number];
  tile: [number, number];
  columns: number;
  rows: number;
  colours: Float32Array;
  /** 字比底色深還是淺；底色往白色提多少、乘多少；字的顏色乘多少再加多少 */
  style: { dark: boolean; lift: number; paper(light: number): number; ink: [number, number] };
  /** 這一格要畫的字，null 照明暗挑 */
  look(at: number, centre: number, light: number): Mark;
  /** 不用字元拼的場景自己畫：同一列連續 length 格一起畫，比一格一格快很多。被卡片蓋住的格子仍然只塗 colours 的平均色 */
  paint?(pen: Pen, at: number, length: number, tile: Tile): void;
  /** 自己畫整張圖的場景要知道哪些格子被卡片蓋住；同一份陣列會一直更新 */
  cover?(hidden: Uint8Array): void;
  /** 往前走，回傳哪些格子要重畫 */
  step(seconds: number): Uint8Array;
  tap?(x: number, y: number): void;
  /** decorate 每次都把整張圖重畫，不用留著上一張，也不用先塗格子 */
  whole?: boolean;
  /** 用顯示卡畫的場景自己交出整張圖，decorate 就不會用到；交不出來表示顯示卡不能用了，會重新準備一次 */
  take?(): ImageBitmap | undefined;
  /** 只換深淺色：先備好，回傳「換上去」的動作，在那之前照舊的畫。沒有這個就整個重做 */
  dress?(order: Build): Promise<() => void>;
  /** 開始動了，可以先備好另一種深淺色 */
  foresee?(): void;
  /** 字元之外另外畫的東西 */
  decorate?(pen: Pen, tile: Tile): void;
}

const FONT = "Consolas, Menlo, 'DejaVu Sans Mono', monospace";
/** 把字調成剛好一格寬 */
export function fit(pen: Pen, width: number) {
  pen.font = `100px ${FONT}`;
  pen.font = `${(width / pen.measureText('0').width) * 100}px ${FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
}
export const GLYPHS = [...' .\'`,:;-~_=+^"!|/\\()[]{}<>ilrcvxzsnuoaeLJCYTFUOZXVSAGQ0869$&%#@MWB'];
/** 一格裡量明暗的六個位置 */
const PROBES = [[0.27, 0.2], [0.73, 0.16], [0.27, 0.5], [0.73, 0.5], [0.27, 0.84], [0.73, 0.8]];
const { min, max, ceil, floor, round } = Math;
const send = postMessage as unknown as (reply: Reply, transfer?: Transferable[]) => void;

/** 每個位置取五點，相對於格子左上角；不能超出格子，不然隔壁變了這格卻沒重畫，會留下殘影 */
export const sampleSpots = ([w, h]: [number, number]): [number, number][][] =>
  PROBES.map(([a, b]) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => [clamp(round(a * w + (i * 1.1 * w) / 6), 0, w - 1), clamp(round(b * h + (j * 1.4 * h) / 10), 0, h - 1)]));

/** 量出每個字在六個位置各有多濃，最濃的是 1 */
export function measureGlyphs() {
  const sheet = new OffscreenCanvas(60, 100);
  const pen = sheet.getContext('2d', { willReadFrequently: true })!;
  pen.font = `100px ${FONT}`;
  pen.font = `${(60 / pen.measureText('0').width) * 100}px ${FONT}`;
  pen.textBaseline = 'middle';
  const shapes = GLYPHS.map((glyph) => {
    pen.clearRect(0, 0, 60, 100);
    pen.fillText(glyph, 0, 52);
    const { data } = pen.getImageData(0, 0, 60, 100);
    return PROBES.map(([a, b]) => {
      let [sum, count] = [0, 0];
      for (let y = -17; y < 18; y += 2) for (let x = -15; x < 16; x += 2) {
        if (x * x + y * y >= 290) continue;
        const [px, py] = [floor(a * 60 + x), floor(b * 100 + y)];
        if (px >= 0 && px < 60 && py >= 0 && py < 100) sum += data[(py * 60 + px) * 4 + 3];
        count++;
      }
      return sum / count;
    });
  });
  const most = max(...shapes.flat());
  return shapes.map((shape) => shape.map((v) => v / most));
}

/** 回傳「挑最像的字」的函式 */
export function makePicker(scaled = measureGlyphs()) {
  /** 查過的直接記著，0 是還沒查過 */
  const known = new Uint8Array(12 ** 6);
  return (wanted: number[]) => {
    let key = 0;
    for (const v of wanted) key = key * 12 + floor(v * 11.99);
    if (!known[key]) {
      let least = Infinity;
      for (const [i, shape] of scaled.entries()) {
        const miss = shape.reduce((sum, v, k) => sum + (v - wanted[k]) ** 2, 0);
        if (miss < least) [least, known[key]] = [miss, i + 1];
      }
    }
    return GLYPHS[known[key] - 1];
  };
}

export function serve(prepare: (order: Build) => Promise<Stage>) {
  const pick = makePicker();
  /** 字元畫在 art 上一直留著；送出去的是 copy */
  const art = new OffscreenCanvas(1, 1);
  const pen = art.getContext('2d')!;
  const copy = new OffscreenCanvas(1, 1);
  let stage: Stage | undefined;
  let current = 0;
  let latest: Build | undefined;
  const tile: Tile = { width: 0, height: 0, ratio: 1 };
  let cards: { panes: Pane[]; radius: number } = { panes: [], radius: 0 };
  /** 每格取樣的位置 */
  let samples: [number, number][][] = [];
  /** 哪些格子被卡片蓋住、哪些還沒補上字 */
  let covered = new Uint8Array(0);
  let rough = new Uint8Array(0);

  const wanted = [0, 0, 0, 0, 0, 0];
  function drawCell({ width, height, cell: [w, h], columns, colours, style, look }: Stage, at: number) {
    const column = at % columns;
    const row = floor(at / columns);
    const [x, y] = [column * w, row * h];
    const [left, top] = [column * tile.width, row * tile.height];
    const centre = min(height - 1, y + (h >> 1)) * width + min(width - 1, x + (w >> 1));
    if (covered[at]) {
      rough[at] = 1;
      const shade = style.dark ? 0.95 : 0.24 + 0.76 * style.paper(0.4) ** 0.8;
      pen.fillStyle = `rgb(${colours[centre * 3] * shade} ${colours[centre * 3 + 1] * shade} ${colours[centre * 3 + 2] * shade})`;
      pen.fillRect(left, top, tile.width, tile.height);
      return;
    }
    rough[at] = 0;
    let [r, g, b] = [0, 0, 0];
    for (let k = 0; k < 6; k++) {
      let sum = 0;
      for (const [i, j] of samples[k]) {
        const from = (min(height - 1, max(0, y + j)) * width + min(width - 1, max(0, x + i))) * 3;
        const red = min(255, colours[from]);
        const green = min(255, colours[from + 1]);
        const blue = min(255, colours[from + 2]);
        r += red;
        g += green;
        b += blue;
        sum += 0.3 * red + 0.59 * green + 0.11 * blue;
      }
      wanted[k] = sum / 5 / 255;
    }
    r /= 30;
    g /= 30;
    b /= 30;
    const light = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    const write = (glyph: string, colour: string) => {
      pen.fillStyle = colour;
      pen.fillText(glyph, left + tile.width / 2, top + tile.height * 0.52);
    };
    const { lift, ink: [strength, extra] } = style;
    const paper = style.paper(light);
    pen.fillStyle = `rgb(${(r + (255 - r) * lift) * paper} ${(g + (255 - g) * lift) * paper} ${(b + (255 - b) * lift) * paper})`;
    pen.fillRect(left, top, tile.width, tile.height);

    const mark = look(at, centre, light);
    if (mark) {
      if (mark[0]) write(mark[0], mark[1]);
      return;
    }
    // 拉開同一格裡的對比，邊緣才銳利
    const brightest = max(...wanted);
    for (let k = 0; k < 6; k++) wanted[k] = style.dark ? clamp(1 - wanted[k] ** 0.8 * 1.04) : brightest > 0.02 ? clamp(((wanted[k] / brightest) ** 2.2 * brightest) ** 0.72 * 1.06) : 0;
    if (style.dark) {
      const darkest = max(...wanted);
      for (let k = 0; k < 6; k++) wanted[k] = darkest ? (wanted[k] / darkest) ** 1.8 * darkest : 0;
    }
    const glyph = pick(wanted);
    if (glyph !== ' ') write(glyph, `rgb(${r * strength + extra} ${g * strength + extra} ${b * strength + extra})`);
  }

  /** 重畫 wanted 說要畫的格子 */
  function drawAll(stage: Stage, wanted: (at: number) => unknown) {
    const { paint, columns, whole } = stage;
    if (whole) {
      rough.set(covered);
      return;
    }
    for (let at = 0; at < covered.length; at++) {
      if (!wanted(at)) continue;
      if (!paint || covered[at]) {
        drawCell(stage, at);
        continue;
      }
      const from = at;
      const last = (floor(at / columns) + 1) * columns - 1;
      while (at < last && !covered[at + 1] && wanted(at + 1)) at++;
      rough.fill(0, from, at + 1);
      paint(pen, from, at + 1 - from, tile);
    }
  }

  function deliver(step: boolean, cost: number) {
    if (stage!.take) {
      const image = stage!.take();
      if (image) send({ id: current, image, size: [stage!.columns * stage!.tile[0], stage!.rows * stage!.tile[1]], step, cost }, [image]);
      else begin(latest!);
      return;
    }
    if (!stage!.whole) copy.getContext('2d')!.drawImage(art, 0, 0);
    const image = (stage!.whole ? art : copy).transferToImageBitmap();
    send({ id: current, image, size: [stage!.columns * stage!.tile[0], stage!.rows * stage!.tile[1]], step, cost }, [image]);
  }

  /** 記下哪些格子被卡片蓋住 */
  function cover({ columns, rows, tile: [w, h] }: Stage) {
    const { panes, radius } = cards;
    covered.fill(0);
    // 往內縮一個圓角，邊緣的格子照常畫
    for (const { left, right, top, bottom } of panes) {
      const from = max(0, ceil((left + radius) / w));
      const to = min(columns, floor((right - radius) / w));
      if (to > from) for (let row = max(0, ceil((top + radius) / h)); row < min(rows, floor((bottom - radius) / h)); row++) covered.fill(1, row * columns + from, row * columns + to);
    }
  }

  async function build(order: Build) {
    current = order.id;
    latest = order;
    stage = undefined;
    const next = await prepare(order);
    // 準備的時候可能又切換了
    if (order.id !== current) return;
    const { columns, rows } = next;
    tile.ratio = order.ratio;
    tile.width = round(next.tile[0] * order.ratio);
    tile.height = round(next.tile[1] * order.ratio);
    [art.width, art.height] = next.take ? [1, 1] : [columns * tile.width, rows * tile.height];
    [copy.width, copy.height] = next.whole ? [1, 1] : [art.width, art.height];
    fit(pen, tile.width);
    samples = sampleSpots(next.cell);
    covered = new Uint8Array(columns * rows);
    rough = new Uint8Array(covered.length);
    next.cover?.(covered);
    next.step(0);
    cover(next);
    drawAll(next, () => true);
    if (!next.take) next.decorate?.(pen, tile);
    stage = next;
    deliver(true, 0);
  }

  /** 只是換深淺色，就把現在這個場景換色，動的東西都不用停 */
  function redress(order: Build, worn: Stage) {
    latest = order;
    worn.dress!(order).then((wear) => {
      if (stage !== worn || latest !== order) return;
      wear();
      current = order.id;
      deliver(true, 0);
    }).catch(() => { if (latest === order) begin(order); });
  }
  const begin = (order: Build) => { build(order).catch((error) => send({ id: order.id, error: String(error) })); };

  addEventListener('message', ({ data }: MessageEvent<Order>) => {
    if (data.type === 'build') {
      const same = latest && data.width === latest.width && data.height === latest.height && data.ratio === latest.ratio;
      if (same && stage?.dress) redress(data, stage);
      else begin(data);
    }
    else if (data.type === 'tap') stage?.tap?.(data.x, data.y);
    else if (data.type === 'step') {
      if (!stage) return;
      stage.foresee?.();
      const from = performance.now();
      const dirty = stage.step(data.seconds);
      drawAll(stage, (at) => dirty[at]);
      if (!stage.take) stage.decorate?.(pen, tile);
      deliver(true, performance.now() - from);
    } else {
      cards = data;
      if (!stage) return;
      cover(stage);
      // 顯示卡每次都整張畫，卡片底下的字本來就在
      if (stage.take) return;
      if (!rough.some((old, at) => old && !covered[at])) return;
      drawAll(stage, (at) => rough[at] && !covered[at]);
      if (!stage.take) stage.decorate?.(pen, tile);
      deliver(false, 0);
    }
  });
}
