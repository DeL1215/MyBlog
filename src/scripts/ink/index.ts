/** ASCII 背景：水墨鯊魚。一隻鯊魚就是一筆，兩頭主角會搶食；點水裡會丟下一隻小魚 */
import { startAscii } from '../ascii/host';

export const startInk = (canvas: HTMLCanvasElement, still: boolean) =>
  startAscii(canvas, still, new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), { tap: true });
