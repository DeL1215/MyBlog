/** 把湖底畫在最下面那張畫布上。畫一張要一陣子，所以在自己的執行緒裡跑，水和網頁都不用等 */
import { paintLake } from './lake';
import type { Theme } from './pond';
import { blank, penOf, snap, type Picture, type Sheet } from './sheet';

export interface Look { theme: Theme; width: number; height: number; ratio: number }
export type BedOrder =
  | { type: 'canvas'; canvas: Sheet }
  /** 先畫好放著 */
  | { type: 'prepare'; id: number; look: Look }
  /** 鋪上去 */
  | { type: 'lay'; id: number; look: Look };
/** haziness 是湖底縮成很小的一張，放大後是模糊的，給玻璃卡片用 */
export interface BedReply { id: number; haziness?: Picture }

export function makeBed(send: (reply: BedReply, move: Transferable[]) => void) {
  let bed: Sheet;
  /** 畫過的留著，切換深淺色時不用重畫 */
  let lakes: Partial<Record<Theme, Promise<ImageBitmap>>> = {};
  let size = '';

  function lakeOf({ theme, width, height, ratio }: Look) {
    const now = [width, height, ratio].join();
    if (size !== now) {
      for (const old of Object.values(lakes)) old.then((lake) => lake.close(), () => {});
      [size, lakes] = [now, {}];
    }
    return (lakes[theme] ??= createImageBitmap(paintLake(theme, width, height, ratio)));
  }

  return async (order: BedOrder) => {
    if (order.type === 'canvas') {
      bed = order.canvas;
      return;
    }
    const lake = await lakeOf(order.look);
    if (order.type === 'prepare') {
      send({ id: order.id }, []);
      return;
    }
    [bed.width, bed.height] = [lake.width, lake.height];
    penOf(bed).drawImage(lake, 0, 0);
    const small = blank(Math.ceil(order.look.width / 36), Math.ceil(order.look.height / 36));
    const pen = penOf(small);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(lake, 0, 0, small.width, small.height);
    const haziness = snap(small);
    send({ id: order.id, haziness }, haziness instanceof ImageBitmap ? [haziness] : []);
  };
}
