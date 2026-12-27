/** 兩個地球：把戰況接到畫字元的背景執行緒上 */
import { serve, type Mark, type Pen, type Tile } from '../ascii/print';
import { startBattle } from './battle';
import { SIDE } from './globe';
import { blow, paintScene } from './sky';

const SIGN = [...'STARK SOLU'];
/** 抬頭看天空的人 */
const PERSON = ['..hh..', '..hf..', '..hh..', '.cccc.', 'cccccc', 'cccccc', 'cccccc', 'cccccc', 'c.cc.c', 'f.pp.f', '..pp..', '..pp..', '..pp..', '..pp..', '..pp..', '..p.p.', '..p.p.', '..p.p.'];
const CLOTHES: Record<string, string> = { h: '#26343a', f: '#8d8078', c: '#2f3f46', p: '#223036' };

const { max, floor, round, abs } = Math;
const EMPTY: Mark = ['', ''];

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

serve(async ({ width, height, day, source }) => {
  const loading = globes.get(source) ?? loadGlobes(source);
  globes.set(source, loading);
  const map = await loading.catch((error) => { globes.delete(source); throw error; });
  const scene = paintScene(width, height, day, map);
  const battle = startBattle(scene);
  const { small, cell, columns, rows, land, person, globe, marks, colours: base } = scene;
  const { colours } = battle;
  const [w, h] = cell;
  let [breeze, blown] = [0, 0];
  blow(scene);

  function decorate(pen: Pen, tile: Tile) {
    if (person) {
      const dot = max(1, round((small ? 1.5 : 2) * tile.ratio));
      const left = round((person[0] / w) * tile.width) - 3 * dot;
      const bottom = (floor(person[1] / h) + 1) * tile.height;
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
      pen.fillRect(column * tile.width, row * tile.height, tile.width, tile.height);
      // 後面幾個字磨掉了
      pen.fillStyle = `rgb(${day ? '170 88 76' : '140 36 24'} / ${i > 5 ? 62 : 100}%)`;
      pen.fillText(letter, (column + 0.5) * tile.width, (row + 0.52) * tile.height);
    }
  }

  return {
    width, height, cell, tile: cell, columns, rows, colours, decorate,
    // 白天的字比底色深，夜晚的字比底色亮
    style: day ? { dark: true, lift: 0.16, paper: () => 1, ink: [0.64, 0] } : { dark: false, lift: 0, paper: (light) => (light > 0.75 ? 0.8 : 0.46), ink: [1.42, 10] },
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
        for (const at of blow(scene, gust ? (gust / 30) * (columns + 40) - 20 : undefined)) dirty[at] = 1;
      }
      return dirty;
    },
  };
});
