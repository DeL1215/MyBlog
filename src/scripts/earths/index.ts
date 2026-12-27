/** ASCII 背景：兩個快撞上的地球一直互相發射導彈。地表先烘成圖檔（tools/bake-earths.mjs），切到這個場景才下載 */
import { startAscii } from '../ascii/host';
import dayGlobes from './day.webp?url';
import nightGlobes from './night.webp?url';

export const startEarths = (canvas: HTMLCanvasElement, still: boolean) =>
  startAscii(canvas, still, new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), { source: (day) => (day ? dayGlobes : nightGlobes) });
