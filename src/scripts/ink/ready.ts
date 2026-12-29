/** 開場要先畫好的東西，分給另外幾條執行緒同時做；開不起來就自己做 */
import { aside } from '../ascii/aside';
import { makeBrush, makeLoad, paintShark, type Print } from './brush';
import { makeTooth } from './paper';
import { makeGrain } from './soak';

export interface Jobs {
  tooth: { ask: Parameters<typeof makeTooth>; get: OffscreenCanvas | ImageBitmap };
  grain: { ask: number; get: ImageData };
  /** 每一隻：身長、紋路、留白、多乾、多密 */
  sharks: { ask: [length: number, seed: number, gap: number, dry: number, pitch: number][]; get: Print[] };
}
export type Job = keyof Jobs;
export interface Question<K extends Job = Job> { job: K; ask: Jobs[K]['ask'] }

const makers: { [K in Job]: (ask: Jobs[K]['ask']) => Jobs[K]['get'] } = {
  tooth: (ask) => makeTooth(...ask),
  grain: makeGrain,
  sharks: (all) => all.map((ask) => paintShark(...ask, makeBrush(ask[1]), makeLoad(ask[1]))),
};
export const make = <K extends Job>({ job, ask }: Question<K>) => makers[job](ask);

export const ready = <K extends Job>(job: K, ask: Jobs[K]['ask']) =>
  aside<Jobs[K]['get']>(new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' }), { job, ask }).catch(() => make({ job, ask }));
