/** 換深淺色時，另一種顏色的底圖在這條執行緒畫好，戰場不用停下來等 */
import { answer } from '../ascii/aside';
import { loadGlobes } from './globe';
import { blow, paintScene } from './sky';

export interface Request { width: number; height: number; day: boolean; source: string }

answer<Request>(async ({ width, height, day, source }) => {
  const scene = paintScene(width, height, day, await loadGlobes(source));
  blow(scene);
  const { colours, globe, land, air } = scene;
  return [scene, [colours, globe, land, ...(air ? [air.keep, air.light] : [])].map(({ buffer }) => buffer as ArrayBuffer)];
});
