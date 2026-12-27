/** ASCII 背景：潛水員待在鯊魚籠裡，三隻大白鯊繞著他轉。點水裡會丟下一隻小魚 */
import { startAscii } from '../ascii/host';

export const startSharks = (canvas: HTMLCanvasElement, still: boolean) =>
  startAscii(canvas, still, new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), { tap: true });
