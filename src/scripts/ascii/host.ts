/**
 * ASCII 場景在頁面這一側的部分：叫背景執行緒（print.ts）往前算，把算好的圖貼到畫面上。
 *
 * 省算力的做法：
 * - 重的運算都在背景執行緒，頁面的捲動和按鈕不會被拖慢。
 * - 每次只重畫有變的格子。收起內容時每秒約二十次，看內容時約十二次；電腦跟不上時再降。
 * - 被卡片擋住的格子反正是模糊的，只塗平均的顏色，露出來時才補上字。
 * - 還沒到下一張的時間就睡著，不跟著螢幕每秒空轉上百次。
 * - 玻璃後面的模糊直接用縮小的畫面放大，不用瀏覽器昂貴的 backdrop-filter。
 */
import type { Backdrop } from '../backdrop';
import type { Order, Reply } from './print';

const { min, max, round } = Math;

/** worker 是場景自己的背景執行緒；source 是它要下載的圖；tap 表示點背景有反應 */
export function startAscii(canvas: HTMLCanvasElement, still: boolean, worker: Worker, { source = () => '', tap = false }: { source?(day: boolean): string; tap?: boolean } = {}): Backdrop {
  const root = document.documentElement;
  const context = canvas.getContext('2d')!;
  const tell = (order: Order) => worker.postMessage(order);

  const [half, frost] = [document.createElement('canvas'), document.createElement('canvas')];
  let art: ImageBitmap | undefined;
  let size: [number, number] = [1, 1];
  let panes: DOMRect[] = [];
  let radius = 0;
  let awake = false;
  let paused = still;
  /** 卡片可能移動了、有新的圖要貼 */
  let [moved, fresh] = [true, false];
  /** 背景執行緒還在算，先不要再叫它 */
  let busy = false;
  let [frame, last, cost, builds, nap] = [0, 0, 4, 0, 0];
  let [width, height] = [0, 0];
  /** 現在這張圖是照哪種深淺色畫的 */
  let dressed: string | undefined;
  /** 畫面上這張圖是第幾次準備出來的 */
  let worn = -1;
  let building: Promise<void> | undefined;
  let settle: { done(): void; failed(error: Error): void } | undefined;

  /** 尺寸或深淺色變了就重畫底圖 */
  function build() {
    const resized = canvas.clientWidth !== width || canvas.clientHeight !== height;
    [width, height] = [canvas.clientWidth, canvas.clientHeight];
    settle?.done();
    if (!width || !height) return;
    dressed = root.dataset.theme;
    const day = dressed !== 'dark';
    // 只換深淺色時，換好之前舊的繼續動
    if (!art || resized) {
      busy = true;
      worn = -1;
    }
    measure();
    tell({ type: 'build', id: ++builds, width, height, day, ratio: min(devicePixelRatio, 2), rush: awake && !root.dataset.backdrop, source: new URL(source(day), location.href).href, other: new URL(source(!day), location.href).href });
    building = new Promise<void>((done, failed) => { settle = { done, failed }; });
    const mine = building;
    mine.catch(() => {}).then(() => { if (building === mine) building = undefined; });
    return mine;
  }

  worker.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
    if (data.id !== builds && ('error' in data || data.id !== worn)) {
      if ('image' in data) data.image.close();
      return;
    }
    if ('error' in data) {
      settle?.failed(new Error(data.error));
      return;
    }
    worn = data.id;
    art?.close();
    art = data.image;
    size = data.size;
    if (data.step) {
      busy = false;
      cost += (data.cost - cost) * 0.1;
    }
    fresh = true;
    if (data.id === builds) settle?.done();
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
    const [scaleX, scaleY] = [image.width / size[0], image.height / size[1]];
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
    clearTimeout(nap);
    if (!awake) return;
    const shifted = moved;
    if (moved) measure();
    if (art && (fresh || shifted)) show(art);
    if (paused) return;
    // 看內容時背景大半被卡片擋住，每秒 12 次就夠；收起內容才用全速
    const gap = cost > 30 ? 85 : root.dataset.view === 'pond' ? 45 : 78;
    if (!busy && time - last >= gap - 1) {
      busy = true;
      tell({ type: 'step', seconds: min(0.1, (time - last) / 1000) });
      last = time;
    }
    // 背景執行緒算好會來叫；時間還沒到就先睡著，計時器會晚一點，所以提早一點醒
    if (!busy) nap = window.setTimeout(request, max(0, last + gap - performance.now() - 16));
  }
  function request() {
    if (awake) frame ||= requestAnimationFrame(tick);
  }
  function shift() {
    moved = true;
    request();
  }

  /** 手上這張圖還能不能用 */
  const current = () => art && canvas.clientWidth === width && canvas.clientHeight === height;

  /** 睡著時變過就先丟掉，醒來再重畫 */
  function outdated() {
    art?.close();
    art = undefined;
    worn = -1;
    dressed = undefined;
    building = undefined;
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
    // 重新設成一樣的值也會通知，不要白做
    if (root.dataset.theme === dressed) return;
    if (awake) build()?.catch(() => {});
    else outdated();
  }).observe(root, { attributeFilter: ['data-theme'] });
  addEventListener('scroll', shift, { passive: true });
  if (tap) addEventListener('click', ({ target, clientX, clientY }) => {
    if (!awake || paused || (target instanceof Element && target.closest('.glass, .solid, .controls'))) return;
    tell({ type: 'tap', x: clientX, y: clientY });
  });

  return {
    async show() {
      awake = true;
      if (!current()) await (building ?? build());
      shift();
    },
    async warm() {
      if (awake || current()) return;
      await (building ?? build());
      // 先貼一次，切過來時就不用等畫布準備
      if (!awake && art) show(art);
    },
    hide() { awake = false; },
    pause(on) {
      paused = on || still;
      request();
    },
  };
}
