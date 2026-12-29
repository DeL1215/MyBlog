/** 看不見的畫布。背景執行緒只有 OffscreenCanvas，太舊的瀏覽器只有一般的 canvas，兩邊用同一套寫法 */
export type Sheet = OffscreenCanvas | HTMLCanvasElement;
/** 可以直接貼的圖 */
export type Picture = ImageBitmap | HTMLCanvasElement;

export function blank(width: number, height: number): Sheet {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement('canvas'), { width, height });
}
export const penOf = (sheet: Sheet, options?: CanvasRenderingContext2DSettings) => sheet.getContext('2d', options) as OffscreenCanvasRenderingContext2D;
/** 取下現在的樣子；OffscreenCanvas 取完會變回空白 */
export function snap(sheet: Sheet): Picture {
  if (!('transferToImageBitmap' in sheet)) return sheet;
  // 還沒畫過的要先拿一次筆，不然取不下來
  penOf(sheet);
  return sheet.transferToImageBitmap();
}
export const discard = (picture?: Picture) => { if (picture && 'close' in picture) picture.close(); };
