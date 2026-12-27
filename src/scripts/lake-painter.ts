/** 湖底是一張很大的圖，在這條執行緒畫好，池塘和頁面都不用停下來等 */
import { answer } from './ascii/aside';
import { paintLake } from './lake';

answer<Parameters<typeof paintLake>>(async (size) => {
  const lake = await createImageBitmap(paintLake(...size));
  return [lake, [lake]];
});
