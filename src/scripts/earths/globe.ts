/** 地表圖檔的尺寸和光線方向，烘圖工具和網頁要一致 */

/** 圖檔裡一顆星球佔的正方形邊長 */
export const SIDE = 848;
/** 正方形的半邊是星球半徑的幾倍，多出來的留給探出去的雲 */
export const VIEW = 1.06;
/** 雲層的高度，以星球半徑為 1 */
export const CLOUDS = 1.05;

const unit = (x: number, y: number, z: number) => [x, y, z].map((v) => v / Math.hypot(x, y, z));
/** 太陽在左上方 */
export const SUN = { day: unit(-0.45, -0.55, 0.72), night: unit(-0.62, -0.6, 0.42) };

/** 一格字的大小（CSS 像素），手機小一點 */
export const cellSize = (width: number): [number, number] => (width < 700 ? [5, 8] : [6, 10]);
