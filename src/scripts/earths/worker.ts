/** 兩個地球：把戰況接到畫字元的背景執行緒上 */
import { fit, measureGlyphs, serve, type Mark, type Pen, type Stage, type Tile } from '../ascii/print';
import { startBattle } from './battle';
import { makeBrush } from './brush';
import { makeForge, type Letter } from './forge';
import { SIDE } from './globe';
import { blow, paintScene } from './sky';

const SIGN = [...'STARK SOLU'];
/** 抬頭看天空的人 */
const PERSON = ['..hh..', '..hf..', '..hh..', '.cccc.', 'cccccc', 'cccccc', 'cccccc', 'cccccc', 'c.cc.c', 'f.pp.f', '..pp..', '..pp..', '..pp..', '..pp..', '..pp..', '..p.p.', '..p.p.', '..p.p.'];
const CLOTHES: Record<string, string> = { h: '#26343a', f: '#8d8078', c: '#2f3f46', p: '#223036' };

const { max, floor, round, abs } = Math;
const EMPTY: Mark = ['', ''];

const shapes = measureGlyphs();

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

serve(async ({ width, height, day, source, ratio }) => {
  const loading = globes.get(source) ?? loadGlobes(source);
  globes.set(source, loading);
  const map = await loading.catch((error) => { globes.delete(source); throw error; });
  const scene = paintScene(width, height, day, map);
  const { small, cell, columns, rows, land, person, globe, marks, colours: base } = scene;
  const [w, h] = cell;
  let [breeze, blown] = [0, 0];
  blow(scene);

  /** 抬頭看的人，畫在 (left, bottom) 上方；dot 是一點多大 */
  function drawPerson(pen: Pen, left: number, bottom: number, dot: number) {
    pen.fillStyle = '#4c605c';
    for (let i = 0; i < 9; i++) pen.fillRect(left + round((2 + i * 1.5) * dot), bottom + (floor(i / 4) - 1) * dot, round(dot * 1.5), dot);
    for (const [j, line] of PERSON.entries()) for (const [i, part] of [...line].entries()) {
      if (part === '.') continue;
      pen.fillStyle = CLOTHES[part];
      pen.fillRect(left + i * dot, bottom - (PERSON.length - j) * dot, dot, dot);
    }
  }
  const dotSize = (tile: Tile) => max(1, round((small ? 1.5 : 2) * tile.ratio));
  const standing = (tile: Tile): [number, number] => [round((person![0] / w) * tile.width) - 3 * dotSize(tile), (floor(person![1] / h) + 1) * tile.height];
  /** 船身上的一個字，連底色填滿一格 */
  function drawLetter(pen: Pen, index: number, column: number, row: number, tile: Tile) {
    pen.fillStyle = day ? '#e2e6e4' : '#d4dae6';
    pen.fillRect(column * tile.width, row * tile.height, tile.width, tile.height);
    // 後面幾個字磨掉了
    pen.fillStyle = `rgb(${day ? '170 88 76' : '140 36 24'} / ${index > 5 ? 62 : 100}%)`;
    pen.fillText(SIGN[index], (column + 0.5) * tile.width, (row + 0.52) * tile.height);
  }
  /** 逃生船上的字各落在哪一格 */
  function spell() {
    const letters: Letter[] = [];
    const sign = battle.sign();
    if (!sign) return letters;
    const [x, y, c, s] = sign;
    // 船幾乎水平時排成一行，斜著飛才跟著斜
    const slope = abs(s / (c || 1)) * SIGN.length * w < h * 1.6 ? 0 : s / (c || 1);
    const first = round((x - c * 6 * (small ? 0.62 : 1)) / w - SIGN.length / 2);
    for (const [index, letter] of SIGN.entries()) {
      const column = first + index;
      const row = floor((y + ((column + 0.5) * w - x) * slope) / h);
      if (letter === ' ' || column < 0 || row < 0 || column >= columns || row >= rows || land[row * h * width + column * w]) continue;
      letters.push({ index, column, row });
    }
    return letters;
  }

  // 白天的字比底色深，夜晚的字比底色亮
  const style: Stage['style'] = day ? { dark: true, lift: 0.16, paper: () => 1, ink: [0.64, 0] } : { dark: false, lift: 0, paper: (light) => (light > 0.75 ? 0.8 : 0.46), ink: [1.42, 10] };

  /** 有顯示卡就把人和船上的字先畫成小圖，其他都交給它 */
  function openForge() {
    const tile: Tile = { width: round(w * ratio), height: round(h * ratio), ratio };
    const sign = new OffscreenCanvas(tile.width * SIGN.length, tile.height);
    const pen = sign.getContext('2d')!;
    fit(pen, tile.width);
    SIGN.forEach((_, i) => drawLetter(pen, i, i, 0, tile));
    let [figure, personAt]: [OffscreenCanvas | null, [number, number]] = [null, [0, 0]];
    if (person) {
      const dot = dotSize(tile);
      const [left, bottom] = standing(tile);
      figure = new OffscreenCanvas(dot * 18, dot * (PERSON.length + 3));
      drawPerson(figure.getContext('2d')!, 0, PERSON.length * dot, dot);
      personAt = [left, bottom - PERSON.length * dot];
    }
    return makeForge({ scene, tile: [tile.width, tile.height], font: pen.font, shapes, style, sign, letters: SIGN.length, person: figure, personAt });
  }
  const forge = await openForge();
  const brush = forge ?? makeBrush(scene);
  const colours = 'colours' in brush ? (brush.colours as Float32Array) : base;
  const battle = startBattle(scene, brush);

  function decorate(pen: Pen, tile: Tile) {
    if (person) drawPerson(pen, ...standing(tile), dotSize(tile));
    for (const { index, column, row } of spell()) drawLetter(pen, index, column, row, tile);
  }

  return {
    width, height, cell, tile: cell, columns, rows, colours, decorate,
    style,
    whole: Boolean(forge),
    take: forge && (() => forge.take(spell())),
    look(at, centre, light) {
      if (!day) return light <= 0.055 ? EMPTY : null;
      const changed = abs(colours[centre * 3] - base[centre * 3]) + abs(colours[centre * 3 + 2] - base[centre * 3 + 2]) > 26;
      if (!changed && marks[at]) return marks[at];
      return changed || light < 0.42 || (globe[centre] && light < 0.8) ? null : EMPTY;
    },
    step(seconds) {
      const dirty = battle.step(seconds);
      // 地面平常不動，每 18 秒有一陣 5 秒的微風由左往右吹過
      breeze = (breeze + seconds) % 18;
      const gust = breeze > 13 ? floor((breeze - 13) * 6) + 1 : 0;
      if (gust !== blown) {
        blown = gust;
        const swayed = blow(scene, gust ? (gust / 30) * (columns + 40) - 20 : undefined);
        if (forge) forge.relabel();
        else for (const at of swayed) dirty[at] = 1;
      }
      return dirty;
    },
  };
});
