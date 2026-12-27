/**
 * ASCII 背景：兩個快撞上的地球一直互相發射導彈。
 * 先有一份真實的彩色畫面（sky.ts 的底圖加上 battle.ts 會動的東西），再把每一格換成明暗形狀最像的字。
 *
 * 省算力的做法：
 * - 地表先烘成圖檔（tools/bake-earths.mjs），切到這個場景才下載。
 * - 運算都在背景執行緒（worker.ts），這裡只負責把算好的圖貼上去。
 * - 每次只重畫有變的格子，收起內容時每秒約二十次，看內容時約十二次；電腦跟不上時再降。
 * - 被卡片擋住的格子反正是模糊的，只塗平均的顏色，露出來時才補上字。
 * - 玻璃後面的模糊直接用縮小的畫面放大，不用瀏覽器昂貴的 backdrop-filter。
 */
import type { Backdrop } from '../backdrop';
import dayGlobes from './day.webp?url';
import { cellSize } from './globe';
import nightGlobes from './night.webp?url';
import type { Order, Reply } from './worker';

const { min, max, ceil, round } = Math;

export function startEarths(canvas: HTMLCanvasElement, still: boolean): Backdrop {
  const root = document.documentElement;
  const context = canvas.getContext('2d')!;
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const tell = (order: Order) => worker.postMessage(order);

  const [half, frost] = [document.createElement('canvas'), document.createElement('canvas')];
  let art: ImageBitmap | undefined;
  let panes: DOMRect[] = [];
  let radius = 0;
  let awake = false;
  let paused = still;
  /** 卡片可能移動了、有新的圖要貼 */
  let [moved, fresh] = [true, false];
  /** 背景執行緒還在算，先不要再叫它 */
  let busy = false;
  let [frame, last, cost, builds] = [0, 0, 4, 0];
  let [width, height] = [0, 0];
  let settle: { done(): void; failed(error: Error): void } | undefined;

  /** 尺寸或深淺色變了就重畫底圖 */
  function build() {
    [width, height] = [canvas.clientWidth, canvas.clientHeight];
    settle?.done();
    if (!width || !height) return;
    const day = root.dataset.theme !== 'dark';
    busy = true;
    measure();
    tell({ type: 'build', id: ++builds, width, height, day, ratio: min(devicePixelRatio, 2), source: new URL(day ? dayGlobes : nightGlobes, location.href).href });
    return new Promise<void>((done, failed) => { settle = { done, failed }; });
  }

  worker.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
    if (data.id !== builds) {
      if ('image' in data) data.image.close();
      return;
    }
    if ('error' in data) {
      settle?.failed(new Error(data.error));
      return;
    }
    art?.close();
    art = data.image;
    if (data.step) {
      busy = false;
      cost += (data.cost - cost) * 0.1;
    }
    fresh = true;
    canvas.classList.add('ready');
    settle?.done();
    request();
  });
  worker.addEventListener('error', () => settle?.failed(new Error('worker')));

  function measure() {
    moved = false;
    const cards = [...document.querySelectorAll('.glass')];
    panes = cards.map((card) => card.getBoundingClientRect()).filter((pane) => pane.width && pane.bottom > 0 && pane.top < innerHeight);
    if (panes.length) radius = parseFloat(getComputedStyle(cards[0]).borderTopLeftRadius);
    tell({ type: 'cover', radius, panes: panes.map(({ left, top, right, bottom }) => ({ left, top, right, bottom })) });
  }

  /** 把字元畫面貼上去，玻璃卡片的位置換成模糊的 */
  function show(image: ImageBitmap) {
    fresh = false;
    if (canvas.width !== image.width || canvas.height !== image.height) {
      [canvas.width, canvas.height] = [image.width, image.height];
      [half.width, half.height] = [max(1, round(image.width / 8)), max(1, round(image.height / 8))];
      [frost.width, frost.height] = [max(1, round(width / 30)), max(1, round(height / 30))];
    }
    context.drawImage(image, 0, 0);
    if (!panes.length) return;
    for (const [from, to] of [[image, half], [half, frost]] as const) {
      const small = to.getContext('2d')!;
      small.imageSmoothingQuality = 'high';
      small.drawImage(from, 0, 0, to.width, to.height);
    }
    // 畫布的格子是整數像素，比畫面略大一點點，照比例換算
    const [w, h] = cellSize(width);
    const [scaleX, scaleY] = [image.width / (ceil(width / w) * w), image.height / (ceil(height / h) * h)];
    context.save();
    context.beginPath();
    for (const pane of panes) context.roundRect(pane.x * scaleX, pane.y * scaleY, pane.width * scaleX, pane.height * scaleY, radius * scaleX);
    context.clip();
    context.imageSmoothingQuality = 'high';
    context.drawImage(frost, 0, 0, canvas.width, canvas.height);
    context.restore();
  }

  function tick(time: number) {
    frame = 0;
    if (!awake) return;
    const shifted = moved;
    if (moved) measure();
    if (art && (fresh || shifted)) show(art);
    if (paused) return;
    // 看內容時背景大半被卡片擋住，每秒 12 次就夠；收起內容才用全速
    if (!busy && time - last >= (cost > 30 ? 85 : root.dataset.view === 'pond' ? 45 : 78)) {
      busy = true;
      tell({ type: 'step', seconds: min(0.1, (time - last) / 1000) });
      last = time;
    }
    request();
  }
  function request() {
    if (awake) frame ||= requestAnimationFrame(tick);
  }
  function shift() {
    moved = true;
    request();
  }

  /** 睡著時變過就先丟掉，醒來再重畫 */
  function outdated() {
    art?.close();
    art = undefined;
  }
  let wait = 0;
  // 畫布用 lvh，手機網址列收合時尺寸不變，不必重畫
  new ResizeObserver(() => {
    if (!awake || (canvas.clientWidth === width && canvas.clientHeight === height)) return;
    clearTimeout(wait);
    wait = window.setTimeout(() => { if (awake) build()?.catch(() => {}); }, 120);
  }).observe(canvas);
  new ResizeObserver(shift).observe(document.body);
  new MutationObserver(() => {
    if (awake) build()?.catch(() => {});
    else outdated();
  }).observe(root, { attributeFilter: ['data-theme'] });
  addEventListener('scroll', shift, { passive: true });

  return {
    async show() {
      awake = true;
      if (art && canvas.clientWidth === width && canvas.clientHeight === height) shift();
      else await build();
    },
    hide() { awake = false; },
    pause(on) {
      paused = on || still;
      request();
    },
  };
}
