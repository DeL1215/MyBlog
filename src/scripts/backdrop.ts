/**
 * 池塘在網頁這一側的部分：叫背景執行緒往前算，把算好的圖貼上去。
 * 最下面是剪紙的湖底（lake-bed.ts），上面是字元畫的水、魚和睡蓮（pond.ts），各有自己的執行緒，網頁的捲動和按鈕不會被拖慢。
 *
 * - 玻璃卡片後面的模糊在這裡貼，捲動時同一格就跟上，也不用瀏覽器昂貴的 backdrop-filter。
 * - 每秒只更新約二十次；分頁切走時瀏覽器會自動停下。
 * - 太舊、不能在背景畫圖的瀏覽器，同一套程式就在網頁裡跑。
 * 系統設定「減少動態效果」時只畫一張靜止畫面。
 */
import type { BedOrder, BedReply, Look } from './lake-bed';
import type { Card, Order, Reply, Theme } from './pond';
import { discard, type Picture } from './sheet';

/** 一個背景場景。同一時間只有一個醒著，其他的完全不算 */
export interface Backdrop {
  show(): void | Promise<void>;
  /** 還沒輪到它，先準備好，切過來才不用等 */
  warm(): void | Promise<void>;
  hide(): void;
  pause(on: boolean): void;
}

type Asked<Orders> = Orders extends { id: number } ? Omit<Orders, 'id'> : never;

/** 和一條執行緒來回：tell 只交代，ask 會等它回答。hear 收沒有人在等的回答 */
function connect<Orders extends object, Answer extends { id: number }>(worker: Worker | undefined, local: () => Promise<(send: (answer: Answer) => void) => (order: Orders) => unknown>, hear?: (answer: Answer) => void) {
  const waiting = new Map<number, { done(answer: Answer): void; failed(error: Error): void }>();
  let count = 0;
  const receive = (answer: Answer) => {
    const asked = waiting.get(answer.id);
    // 同一個 id 只有第一個是回答，後面的是照著它繼續畫的
    if (!asked) hear?.(answer);
    else {
      waiting.delete(answer.id);
      asked.done(answer);
    }
  };
  let tell: (order: Orders, move?: Transferable[]) => void;
  if (worker) {
    worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => receive(data));
    worker.addEventListener('error', (event) => {
      for (const { failed } of waiting.values()) failed(new Error(event.message || 'worker'));
      waiting.clear();
    });
    tell = (order, move = []) => worker.postMessage(order, move);
  } else {
    const take = local().then((make) => make(receive));
    tell = (order) => { take.then((run) => run(order)); };
  }
  return {
    tell,
    ask: (order: Asked<Orders>) => new Promise<Answer>((done, failed) => {
      waiting.set(++count, { done, failed });
      tell({ ...order, id: count } as unknown as Orders);
    }),
  };
}

export function startPond(canvas: HTMLCanvasElement, bed: HTMLCanvasElement, still: boolean): Backdrop {
  const context = canvas.getContext('2d')!;
  const root = document.documentElement;
  const apart = typeof OffscreenCanvas !== 'undefined' && 'transferControlToOffscreen' in bed;

  let awake = false;
  let paused = still;
  /** 現在貼著的水面和玻璃後面的模糊；worn 是照第幾次的大小和顏色畫的 */
  let art: Picture | undefined;
  let frost: Picture | undefined;
  let haziness: Picture | undefined;
  let worn = 0;
  /** 背景執行緒還在算，先不要再叫它 */
  let busy = false;
  /** 卡片可能移動了、背景執行緒知道卡片在哪了、有新的圖要貼 */
  let [moved, told, fresh] = [true, false, false];
  let cards: Card[] = [];
  let radius = 0;
  let [frame, nap, last] = [0, 0, 0];
  /** 最近每格平均花多少毫秒；電腦跟不上時自動降低更新頻率 */
  let cost = 4;

  const lake = connect<BedOrder, BedReply>(apart ? new Worker(new URL('./lake-worker.ts', import.meta.url), { type: 'module' }) : undefined, async () => (await import('./lake-bed')).makeBed);
  const pond = connect<Order, Reply>(apart ? new Worker(new URL('./pond-worker.ts', import.meta.url), { type: 'module' }) : undefined, async () => (await import('./pond')).makePond, (reply) => {
    busy = false;
    cost += (reply.cost - cost) * 0.1;
    // 大小或顏色正在換，這張是另一種的
    if (reply.id === worn) wear(reply);
    else [reply.image, reply.frost].forEach(discard);
    request();
  });
  if (apart) {
    const sheet = bed.transferControlToOffscreen();
    lake.tell({ type: 'canvas', canvas: sheet }, [sheet]);
  } else lake.tell({ type: 'canvas', canvas: bed });

  function wear({ id, image, frost: mist }: Reply) {
    if (art !== image) discard(art);
    if (frost !== mist) discard(frost);
    [art, frost, worn, fresh] = [image, mist, id, true];
  }

  /** 量卡片在哪 */
  function measure() {
    [moved, told] = [false, false];
    cards = [];
    for (const card of document.querySelectorAll('.glass, .solid')) {
      const { left, top, right, bottom, width, height } = card.getBoundingClientRect();
      if (!width || bottom < 0 || top > innerHeight) continue;
      const glass = card.classList.contains('glass');
      if (glass) radius = Math.min(height / 2, parseFloat(getComputedStyle(card).borderTopLeftRadius));
      cards.push({ left, top, right, bottom, glass });
    }
  }

  /** 貼上水面，玻璃卡片的位置換成模糊的 */
  function show() {
    if (!art) return;
    fresh = false;
    const ratio = Math.min(devicePixelRatio, 2);
    if (canvas.width !== art.width || canvas.height !== art.height) {
      [canvas.width, canvas.height] = [art.width, art.height];
      canvas.style.width = `${art.width / ratio}px`;
      canvas.style.height = `${art.height / ratio}px`;
    } else context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(art, 0, 0);
    if (!haziness || !frost) return;
    for (const { left, top, right, bottom, glass } of cards) {
      if (!glass) continue;
      context.save();
      context.beginPath();
      context.roundRect(left * ratio, top * ratio, (right - left) * ratio, (bottom - top) * ratio, radius * ratio);
      context.clip();
      context.drawImage(haziness, 0, 0, innerWidth * ratio, innerHeight * ratio);
      // 小圖的一點是兩格寬、一格高
      context.drawImage(frost, 0, 0, frost.width * 2 * Math.round(6 * ratio), canvas.height);
      context.restore();
    }
  }

  function tick(time: number) {
    frame = 0;
    clearTimeout(nap);
    if (!awake) return;
    const shifted = moved;
    if (moved) measure();
    if (fresh || shifted) show();
    // 每秒約二十次，魚游得慢，一格又有 6 像素寬，再快也看不太出來；電腦跟不上就再降一半
    const gap = cost > 25 ? 85 : 45;
    // 實體卡片底下沒有畫，露出來時要馬上補
    const due = paused ? !told : time - last >= gap - 1 || (!told && cards.some(({ glass }) => !glass));
    if (!busy && due) {
      busy = true;
      pond.tell({ type: 'step', seconds: paused ? 0 : Math.max(0.001, Math.min(0.1, (time - last) / 1000)), cards: told ? undefined : cards });
      [told, last] = [true, time];
    }
    // 算好會來叫；時間還沒到就先睡著，不跟著螢幕空轉。計時器會晚一點，所以提早一點醒
    if (!busy && !paused) nap = window.setTimeout(request, Math.max(0, last + gap - performance.now() - 16));
  }
  function request() {
    if (awake) frame ||= requestAnimationFrame(tick);
  }
  function shift() {
    moved = true;
    request();
  }

  /** 水面排成多大、用什麼顏色、鋪著哪張湖底 */
  let [sized, dyed, laid] = ['', '', ''];
  const lookNow = (): Look => ({ theme: root.dataset.theme === 'dark' ? 'dark' : 'light', width: innerWidth, height: innerHeight, ratio: Math.min(devicePixelRatio, 2) });
  const sizeOf = ({ width, height, ratio }: Look) => [width, height, ratio].join();
  const nameOf = (look: Look) => `${look.theme} ${sizeOf(look)}`;
  const behind = () => laid !== nameOf(lookNow());

  /** 跟上現在的大小和深淺色。水面和湖底一起換，換好之前舊的繼續動 */
  let catching: Promise<void> | undefined;
  function catchUp() {
    return (catching ??= (async () => {
      /** 畫好了、等湖底一起換上去的水面 */
      let held: Reply | undefined;
      const hold = (next?: Reply) => {
        if (held) [held.image, held.frost].forEach(discard);
        held = next;
      };
      while (behind()) {
        const look = lookNow();
        const prepared = lake.ask({ type: 'prepare', look });
        prepared.catch(() => {});
        if (sized !== sizeOf(look)) {
          measure();
          const theme = laid ? (dyed as Theme) : look.theme;
          hold(await pond.ask({ type: 'fit', width: look.width, height: look.height, ratio: look.ratio, theme, cards }));
          [sized, dyed] = [sizeOf(look), theme];
          if (sized !== sizeOf(lookNow())) continue;
          // 視窗變大時先換上，露出來的地方才不會空著
          if (laid) {
            wear(held!);
            held = undefined;
            show();
          }
        }
        await prepared;
        if (nameOf(look) !== nameOf(lookNow())) continue;
        if (dyed !== look.theme) {
          hold(await pond.ask({ type: 'dress', theme: look.theme }));
          dyed = look.theme;
          if (nameOf(look) !== nameOf(lookNow())) continue;
        }
        const { haziness: next } = await lake.ask({ type: 'lay', look });
        discard(haziness);
        [haziness, laid] = [next, nameOf(look)];
        if (held) wear(held);
        held = undefined;
        show();
      }
    })().finally(() => { catching = undefined; }));
  }

  const follow = () => { if (awake && behind()) catchUp().then(shift, () => {}); };
  addEventListener('resize', follow);
  addEventListener('scroll', shift, { passive: true });
  new MutationObserver(follow).observe(root, { attributeFilter: ['data-theme'] });
  new ResizeObserver(shift).observe(document.body);
  addEventListener('click', ({ target, clientX, clientY }) => {
    if (!awake || paused || (target instanceof Element && target.closest('.glass, .solid, .controls'))) return;
    pond.tell({ type: 'tap', x: clientX, y: clientY });
  });

  return {
    async show() {
      if (awake) return;
      while (behind()) await catchUp();
      awake = true;
      shift();
      // 另一種深淺色的湖底也先畫好
      setTimeout(() => {
        const look = lookNow();
        if (awake) lake.ask({ type: 'prepare', look: { ...look, theme: look.theme === 'dark' ? 'light' : 'dark' } }).catch(() => {});
      }, 2500);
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
