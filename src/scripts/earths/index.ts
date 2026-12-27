/**
 * ASCII 背景：兩個快撞上的地球互相發射導彈。
 * 先有一份真實的彩色畫面（sky.ts 的底圖加上 battle.ts 會動的東西），再把每一格換成明暗形狀最像的字。
 *
 * 省算力的做法：
 * - 地表先烘成圖檔（tools/bake-earths.mjs），切到這個場景才下載。
 * - 每次只重畫有變的格子，每秒約二十次；電腦跟不上時再降一半。
 * - 玻璃後面的模糊直接用縮小的畫面放大，不用瀏覽器昂貴的 backdrop-filter。
 */
import type { Backdrop } from '../backdrop';
import { startBattle } from './battle';
import dayGlobes from './day.webp?url';
import { SIDE } from './globe';
import nightGlobes from './night.webp?url';
import { clamp } from './noise';
import { blow, paintScene, type Scene } from './sky';

const FONT = "Consolas, Menlo, 'DejaVu Sans Mono', monospace";
const GLYPHS = [...' .\'`,:;-~_=+^"!|/\\()[]{}<>ilrcvxzsnuoaeLJCYTFUOZXVSAGQ0869$&%#@MWB'];
/** 一格裡量明暗的六個位置 */
const PROBES = [[0.27, 0.2], [0.73, 0.16], [0.27, 0.5], [0.73, 0.5], [0.27, 0.84], [0.73, 0.8]];
const SIGN = [...'STARK SOLU'];
/** 抬頭看天空的人 */
const PERSON = ['..hh..', '..hf..', '..hh..', '.cccc.', 'cccccc', 'cccccc', 'cccccc', 'cccccc', 'c.cc.c', 'f.pp.f', '..pp..', '..pp..', '..pp..', '..pp..', '..pp..', '..p.p.', '..p.p.', '..p.p.'];
const CLOTHES: Record<string, string> = { h: '#26343a', f: '#8d8078', c: '#2f3f46', p: '#223036' };

const { min, max, floor, round, abs } = Math;

async function loadGlobes(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const sheet = new OffscreenCanvas(SIDE * 2, SIDE);
  const pen = sheet.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, sheet.width, sheet.height);
}

/** 量出每個字在六個位置各有多濃，回傳「挑最像的字」的函式 */
function makePicker() {
  const sheet = document.createElement('canvas');
  [sheet.width, sheet.height] = [60, 100];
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

export async function startEarths(canvas: HTMLCanvasElement, still: boolean): Promise<Backdrop> {
  const root = document.documentElement;
  const context = canvas.getContext('2d')!;
  const pick = makePicker();
  const globes: Partial<Record<'day' | 'night', ImageData>> = {};
  const now = () => (root.dataset.theme === 'dark' ? 'night' : 'day');
  const load = async (time: 'day' | 'night') => (globes[time] ??= await loadGlobes(time === 'day' ? dayGlobes : nightGlobes));

  /** 字元畫在這張，再連同玻璃的模糊一起貼到畫面上 */
  const art = document.createElement('canvas');
  const pen = art.getContext('2d')!;
  const [half, frost] = [document.createElement('canvas'), document.createElement('canvas')];
  let scene: Scene | undefined;
  let battle: ReturnType<typeof startBattle>;
  let [tileWidth, tileHeight, ratio] = [0, 0, 1];
  let panes: DOMRect[] = [];
  let radius = 0;
  let awake = false;
  let paused = still;
  let moved = true;
  let frame = 0;
  let last = 0;
  let cost = 4;
  let breeze = 0;
  let blown = 0;

  /** 尺寸或深淺色變了就重畫底圖 */
  async function build() {
    const time = now();
    const map = await load(time);
    // 等圖的時候可能又切換了
    const [width, height] = [canvas.clientWidth, canvas.clientHeight];
    if (time !== now() || !width || !height) return;
    scene = paintScene(width, height, time === 'day', map);
    battle = startBattle(scene);
    ratio = min(devicePixelRatio, 2);
    tileWidth = round(scene.cell[0] * ratio);
    tileHeight = round(scene.cell[1] * ratio);
    art.width = canvas.width = scene.columns * tileWidth;
    art.height = canvas.height = scene.rows * tileHeight;
    half.width = max(1, round(canvas.width / 8));
    half.height = max(1, round(canvas.height / 8));
    frost.width = max(1, round(width / 30));
    frost.height = max(1, round(height / 30));
    pen.font = `100px ${FONT}`;
    pen.font = `${(tileWidth / pen.measureText('0').width) * 100}px ${FONT}`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    battle.step(0);
    blow(scene);
    for (let at = 0; at < scene.columns * scene.rows; at++) drawCell(scene, at);
    decorate(scene);
    moved = true;
    canvas.classList.add('ready');
    request();
  }

  const wanted = [0, 0, 0, 0, 0, 0];
  function drawCell({ width, height, day, cell: [w, h], columns, colours: base, globe, marks }: Scene, at: number) {
    const { colours } = battle;
    const column = at % columns;
    const row = floor(at / columns);
    const [x, y] = [column * w, row * h];
    let [r, g, b] = [0, 0, 0];
    for (let k = 0; k < 6; k++) {
      let sum = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const px = min(width - 1, max(0, round(x + PROBES[k][0] * w + i * 1.1)));
        const py = min(height - 1, max(0, round(y + PROBES[k][1] * h + j * 1.4)));
        const from = (py * width + px) * 3;
        const [red, green, blue] = [min(255, colours[from]), min(255, colours[from + 1]), min(255, colours[from + 2])];
        r += red;
        g += green;
        b += blue;
        sum += 0.3 * red + 0.59 * green + 0.11 * blue;
      }
      wanted[k] = sum / 9 / 255;
    }
    r /= 54;
    g /= 54;
    b /= 54;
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

  function measure() {
    moved = false;
    const cards = [...document.querySelectorAll('.glass')];
    panes = cards.map((card) => card.getBoundingClientRect()).filter(({ width, bottom, top }) => width && bottom > 0 && top < innerHeight);
    if (panes.length) radius = parseFloat(getComputedStyle(cards[0]).borderTopLeftRadius);
  }

  /** 把字元畫面貼上去，玻璃卡片的位置換成模糊的 */
  function show({ cell: [w, h] }: Scene) {
    if (moved) measure();
    context.drawImage(art, 0, 0);
    if (!panes.length) return;
    for (const [from, to] of [[art, half], [half, frost]]) {
      const small = to.getContext('2d')!;
      small.imageSmoothingQuality = 'high';
      small.drawImage(from, 0, 0, to.width, to.height);
    }
    const [scaleX, scaleY] = [tileWidth / w, tileHeight / h];
    context.save();
    context.beginPath();
    for (const { x, y, width, height } of panes) context.roundRect(x * scaleX, y * scaleY, width * scaleX, height * scaleY, radius * scaleX);
    context.clip();
    context.imageSmoothingQuality = 'high';
    context.drawImage(frost, 0, 0, canvas.width, canvas.height);
    context.restore();
  }

  function tick(time: number) {
    frame = 0;
    if (!awake || !scene) return;
    const due = !paused && time - last >= (cost > 25 ? 85 : 45);
    if (due) {
      const begin = performance.now();
      const passed = min(0.1, (time - last) / 1000);
      const dirty = battle.step(passed);
      // 地面平常不動，每 18 秒有一陣 5 秒的微風由左往右吹過
      breeze = (breeze + passed) % 18;
      const gust = breeze > 13 ? floor((breeze - 13) * 6) + 1 : 0;
      if (gust !== blown) {
        blown = gust;
        for (const at of blow(scene, gust ? (gust / 30) * (scene.columns + 40) - 20 : undefined)) dirty[at] = 1;
      }
      last = time;
      for (let at = 0; at < dirty.length; at++) if (dirty[at]) drawCell(scene, at);
      decorate(scene);
      show(scene);
      cost += (performance.now() - begin - cost) * 0.1;
    } else if (moved) show(scene);
    if (!paused) request();
  }
  function request() {
    if (awake) frame ||= requestAnimationFrame(tick);
  }
  function shift() {
    moved = true;
    request();
  }

  let wait = 0;
  function rebuild() {
    if (!awake) { scene = undefined; return; }
    clearTimeout(wait);
    wait = window.setTimeout(build, 120);
  }
  // 畫布用 lvh，手機網址列收合時尺寸不變，不必重畫
  new ResizeObserver(() => {
    if (scene && canvas.clientWidth === scene.width && canvas.clientHeight === scene.height) return;
    rebuild();
  }).observe(canvas);
  new ResizeObserver(shift).observe(document.body);
  new MutationObserver(() => {
    if (awake) build();
    else scene = undefined;
  }).observe(root, { attributeFilter: ['data-theme'] });
  addEventListener('scroll', shift, { passive: true });
  addEventListener('click', ({ target, clientX, clientY }) => {
    if (!awake || paused || !scene || (target instanceof Element && target.closest('.glass, .solid, .controls'))) return;
    battle.tap(clientX, clientY);
  });

  await load(now());
  return {
    async show() {
      awake = true;
      if (scene) shift();
      else await build();
    },
    hide() { awake = false; },
    pause(on) {
      paused = on || still;
      request();
    },
    act() { if (scene && !paused) battle.salvo(); },
  };
}
