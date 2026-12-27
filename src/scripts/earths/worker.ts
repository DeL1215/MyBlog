/**
 * 在背景執行緒算戰況、把畫面換成字元，再把整張圖交給 index.ts 貼到畫面上。
 * 重的部分都在這裡，頁面的捲動和按鈕才不會被拖慢。
 */
import { startBattle } from './battle';
import { SIDE } from './globe';
import { clamp } from './noise';
import { blow, paintScene, type Scene } from './sky';

/** 卡片在畫面上的位置（CSS 像素） */
export interface Pane { left: number; top: number; right: number; bottom: number }
export type Order =
  | { type: 'build'; id: number; width: number; height: number; day: boolean; ratio: number; source: string }
  | { type: 'cover'; panes: Pane[]; radius: number }
  | { type: 'step'; seconds: number };
/** step 是照著時間往前走的一格；其他是卡片移開後補畫的 */
export type Reply = { id: number; image: ImageBitmap; step: boolean; cost: number } | { id: number; error: string };

const FONT = "Consolas, Menlo, 'DejaVu Sans Mono', monospace";
const GLYPHS = [...' .\'`,:;-~_=+^"!|/\\()[]{}<>ilrcvxzsnuoaeLJCYTFUOZXVSAGQ0869$&%#@MWB'];
/** 一格裡量明暗的六個位置 */
const PROBES = [[0.27, 0.2], [0.73, 0.16], [0.27, 0.5], [0.73, 0.5], [0.27, 0.84], [0.73, 0.8]];
const SIGN = [...'STARK SOLU'];
/** 抬頭看天空的人 */
const PERSON = ['..hh..', '..hf..', '..hh..', '.cccc.', 'cccccc', 'cccccc', 'cccccc', 'cccccc', 'c.cc.c', 'f.pp.f', '..pp..', '..pp..', '..pp..', '..pp..', '..pp..', '..p.p.', '..p.p.', '..p.p.'];
const CLOTHES: Record<string, string> = { h: '#26343a', f: '#8d8078', c: '#2f3f46', p: '#223036' };

const { min, max, ceil, floor, round, abs } = Math;
const send = postMessage as unknown as (reply: Reply, transfer?: Transferable[]) => void;

const globes = new Map<string, Promise<ImageData>>();
async function loadGlobes(source: string) {
  const answer = await fetch(source);
  if (!answer.ok) throw new Error(`${source} ${answer.status}`);
  const image = await createImageBitmap(await answer.blob());
  const sheet = new OffscreenCanvas(SIDE * 2, SIDE);
  const pen = sheet.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, sheet.width, sheet.height);
}

/** 量出每個字在六個位置各有多濃，回傳「挑最像的字」的函式 */
function makePicker() {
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
  const scaled = shapes.map((shape) => shape.map((v) => v / most));
  const known = new Map<number, string>();
  return (wanted: number[]) => {
    let key = 0;
    for (const v of wanted) key = key * 12 + floor(v * 11.99);
    let glyph = known.get(key);
    if (glyph === undefined) {
      let least = Infinity;
      for (const [i, shape] of scaled.entries()) {
        const miss = shape.reduce((sum, v, k) => sum + (v - wanted[k]) ** 2, 0);
        if (miss < least) [least, glyph] = [miss, GLYPHS[i]];
      }
      known.set(key, glyph!);
    }
    return glyph!;
  };
}

const pick = makePicker();
/** 字元畫在 art 上一直留著；送出去的是 copy */
const art = new OffscreenCanvas(1, 1);
const pen = art.getContext('2d')!;
const copy = new OffscreenCanvas(1, 1);
let scene: Scene | undefined;
let battle: ReturnType<typeof startBattle>;
let [tileWidth, tileHeight, ratio] = [0, 0, 1];
let [current, breeze, blown] = [0, 0, 0];
let cards: { panes: Pane[]; radius: number } = { panes: [], radius: 0 };

/** 每格取樣的位置，相對於格子左上角 */
let samples: [number, number][][] = [];
/** 哪些格子被卡片蓋住、哪些還沒補上字 */
let covered = new Uint8Array(0);
let rough = new Uint8Array(0);

const wanted = [0, 0, 0, 0, 0, 0];
function drawCell({ width, height, day, cell: [w, h], columns, colours: base, globe, marks }: Scene, at: number) {
  const { colours } = battle;
  const column = at % columns;
  const row = floor(at / columns);
  const [x, y] = [column * w, row * h];
  if (covered[at]) {
    rough[at] = 1;
    const from = (min(height - 1, y + (h >> 1)) * width + min(width - 1, x + (w >> 1))) * 3;
    const shade = day ? 0.95 : 0.7;
    pen.fillStyle = `rgb(${colours[from] * shade} ${colours[from + 1] * shade} ${colours[from + 2] * shade})`;
    pen.fillRect(column * tileWidth, row * tileHeight, tileWidth, tileHeight);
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
  const centre = min(height - 1, y + (h >> 1)) * width + min(width - 1, x + (w >> 1));
  const [left, top] = [column * tileWidth, row * tileHeight];
  const write = (glyph: string, colour: string) => {
    pen.fillStyle = colour;
    pen.fillText(glyph, left + tileWidth / 2, top + tileHeight * 0.52);
  };
  const paper = day ? 0 : light > 0.75 ? 0.8 : 0.46;
  pen.fillStyle = day ? `rgb(${r + (255 - r) * 0.16} ${g + (255 - g) * 0.16} ${b + (255 - b) * 0.16})` : `rgb(${r * paper} ${g * paper} ${b * paper})`;
  pen.fillRect(left, top, tileWidth, tileHeight);

  const changed = abs(colours[centre * 3] - base[centre * 3]) + abs(colours[centre * 3 + 2] - base[centre * 3 + 2]) > 26;
  const mark = day && !changed ? marks[at] : null;
  if (mark) { write(...mark); return; }
  if (day ? !(changed || light < 0.42 || (globe[centre] && light < 0.8)) : light <= 0.055) return;
  // 拉開同一格裡的對比，邊緣才銳利。白天的字比底色深，夜晚的字比底色亮
  const brightest = max(...wanted);
  for (let k = 0; k < 6; k++) wanted[k] = day ? clamp(1 - wanted[k] ** 0.8 * 1.04) : brightest > 0.02 ? clamp(((wanted[k] / brightest) ** 2.2 * brightest) ** 0.72 * 1.06) : 0;
  if (day) {
    const darkest = max(...wanted);
    for (let k = 0; k < 6; k++) wanted[k] = darkest ? (wanted[k] / darkest) ** 1.8 * darkest : 0;
  }
  const glyph = pick(wanted);
  if (glyph !== ' ') write(glyph, day ? `rgb(${r * 0.64} ${g * 0.64} ${b * 0.66})` : `rgb(${r * 1.42 + 10} ${g * 1.42 + 10} ${b * 1.42 + 10})`);
}

/** 不照明暗挑字的部分：抬頭看的人，和逃生船上的字 */
function decorate({ day, small, cell: [w, h], columns, rows, land, width, person }: Scene) {
  if (person) {
    const dot = max(1, round((small ? 1.5 : 2) * ratio));
    const left = round((person[0] / w) * tileWidth) - 3 * dot;
    const bottom = (floor(person[1] / h) + 1) * tileHeight;
    pen.fillStyle = '#4c605c';
    for (let i = 0; i < 9; i++) pen.fillRect(left + round((2 + i * 1.5) * dot), bottom + (floor(i / 4) - 1) * dot, round(dot * 1.5), dot);
    for (const [j, line] of PERSON.entries()) for (const [i, part] of [...line].entries()) {
      if (part === '.') continue;
      pen.fillStyle = CLOTHES[part];
      pen.fillRect(left + i * dot, bottom - (PERSON.length - j) * dot, dot, dot);
    }
  }
  const sign = battle.sign();
  if (!sign) return;
  const [x, y, c, s] = sign;
  // 船幾乎水平時排成一行，斜著飛才跟著斜
  const slope = abs(s / (c || 1)) * SIGN.length * w < h * 1.6 ? 0 : s / (c || 1);
  const first = round((x - c * 6 * (small ? 0.62 : 1)) / w - SIGN.length / 2);
  for (const [i, letter] of SIGN.entries()) {
    const column = first + i;
    const row = floor((y + ((column + 0.5) * w - x) * slope) / h);
    if (letter === ' ' || column < 0 || row < 0 || column >= columns || row >= rows || land[row * h * width + column * w]) continue;
    pen.fillStyle = day ? '#e2e6e4' : '#d4dae6';
    pen.fillRect(column * tileWidth, row * tileHeight, tileWidth, tileHeight);
    // 後面幾個字磨掉了
    pen.fillStyle = `rgb(${day ? '170 88 76' : '140 36 24'} / ${i > 5 ? 62 : 100}%)`;
    pen.fillText(letter, (column + 0.5) * tileWidth, (row + 0.52) * tileHeight);
  }
}

function deliver(step: boolean, cost: number) {
  copy.getContext('2d')!.drawImage(art, 0, 0);
  const image = copy.transferToImageBitmap();
  send({ id: current, image, step, cost }, [image]);
}

/** 記下哪些格子被卡片蓋住 */
function cover({ columns, rows, cell: [w, h] }: Scene) {
  const { panes, radius } = cards;
  covered.fill(0);
  // 往內縮一個圓角，邊緣的格子照常畫
  for (const { left, right, top, bottom } of panes) {
    const from = max(0, ceil((left + radius) / w));
    const to = min(columns, floor((right - radius) / w));
    if (to > from) for (let row = max(0, ceil((top + radius) / h)); row < min(rows, floor((bottom - radius) / h)); row++) covered.fill(1, row * columns + from, row * columns + to);
  }
}

async function build({ id, width, height, day, ratio: sharpness, source }: Extract<Order, { type: 'build' }>) {
  current = id;
  scene = undefined;
  const loading = globes.get(source) ?? loadGlobes(source);
  globes.set(source, loading);
  const map = await loading.catch((error) => { globes.delete(source); throw error; });
  // 等圖的時候可能又切換了
  if (id !== current) return;
  const area = paintScene(width, height, day, map);
  battle = startBattle(area);
  ratio = sharpness;
  tileWidth = round(area.cell[0] * ratio);
  tileHeight = round(area.cell[1] * ratio);
  art.width = copy.width = area.columns * tileWidth;
  art.height = copy.height = area.rows * tileHeight;
  pen.font = `100px ${FONT}`;
  pen.font = `${(tileWidth / pen.measureText('0').width) * 100}px ${FONT}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  samples = PROBES.map(([a, b]) => [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => [round(a * area.cell[0] + i * 1.1), round(b * area.cell[1] + j * 1.4)]));
  covered = new Uint8Array(area.columns * area.rows);
  rough = new Uint8Array(covered.length);
  battle.step(0);
  blow(area);
  cover(area);
  for (let at = 0; at < covered.length; at++) drawCell(area, at);
  decorate(area);
  scene = area;
  deliver(true, 0);
}

function step(area: Scene, seconds: number) {
  const begin = performance.now();
  const dirty = battle.step(seconds);
  // 地面平常不動，每 18 秒有一陣 5 秒的微風由左往右吹過
  breeze = (breeze + seconds) % 18;
  const gust = breeze > 13 ? floor((breeze - 13) * 6) + 1 : 0;
  if (gust !== blown) {
    blown = gust;
    for (const at of blow(area, gust ? (gust / 30) * (area.columns + 40) - 20 : undefined)) dirty[at] = 1;
  }
  for (let at = 0; at < dirty.length; at++) if (dirty[at]) drawCell(area, at);
  decorate(area);
  deliver(true, performance.now() - begin);
}

addEventListener('message', ({ data }: MessageEvent<Order>) => {
  if (data.type === 'build') build(data).catch((error) => send({ id: data.id, error: String(error) }));
  else if (data.type === 'step') { if (scene) step(scene, data.seconds); }
  else {
    cards = data;
    if (!scene) return;
    cover(scene);
    let shown = false;
    for (let at = 0; at < rough.length; at++) if (rough[at] && !covered[at]) { drawCell(scene, at); shown = true; }
    if (!shown) return;
    decorate(scene);
    deliver(false, 0);
  }
});
