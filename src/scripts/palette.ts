/** 低彩度的池塘配色。每色從 dark（第 0 階）到 light，fill 是字元底下那層淡色的不透明度；有 veil 的是半透明的水面底紋，階數決定濃淡。 */
interface Ink { dark: number[]; light: number[]; fill: number; veil?: number }

export const HUE = { none: 0, water: 1, shadow: 2, white: 3, red: 4, black: 5, gold: 6, fin: 7, indigo: 8, moss: 9, foam: 10, leaf: 11, pink: 12, withered: 13, glint: 14, dusk: 15, ember: 16, halo: 17, haze: 18, mist: 19, gleam: 20 };

const DAY: Ink[] = [
  { dark: [0, 0, 0], light: [0, 0, 0], fill: 0 },
  { dark: [40, 100, 114], light: [96, 150, 158], fill: 0 },
  { dark: [5, 24, 36], light: [14, 42, 56], fill: 0.32 },
  // 魚：白、紅、黑、金、鰭。混了一點水色，看起來才在水面下
  { dark: [149, 141, 126], light: [240, 238, 228], fill: 0.84 },
  { dark: [109, 52, 38], light: [204, 119, 88], fill: 0.84 },
  { dark: [33, 40, 46], light: [106, 117, 126], fill: 0.84 },
  { dark: [116, 91, 48], light: [220, 190, 125], fill: 0.84 },
  { dark: [124, 117, 106], light: [217, 214, 203], fill: 0.36 },
  // 水波的其他顏色：深處偏靛、淺處偏苔綠，受光的一側是水沫白
  { dark: [62, 92, 148], light: [112, 148, 180], fill: 0 },
  { dark: [64, 116, 104], light: [116, 160, 146], fill: 0 },
  { dark: [250, 252, 244], light: [206, 226, 222], fill: 0 },
  // 睡蓮：葉子、花、快枯的葉子
  { dark: [36, 70, 56], light: [178, 202, 166], fill: 0.95 },
  { dark: [156, 98, 101], light: [253, 232, 223], fill: 0.97 },
  { dark: [81, 68, 45], light: [207, 191, 149], fill: 0.95 },
  // 水面底紋：受光的和背光的
  { dark: [255, 255, 250], light: [255, 255, 250], fill: 0, veil: 0.42 },
  { dark: [22, 112, 142], light: [22, 112, 142], fill: 0, veil: 0.3 },
  // 螢火蟲：蟲、由亮到暗三圈光暈、水面倒影（只有晚上用到）
  { dark: [150, 146, 84], light: [255, 250, 206], fill: 0.9 },
  { dark: [246, 220, 134], light: [246, 220, 134], fill: 0.62 },
  { dark: [230, 198, 112], light: [230, 198, 112], fill: 0.3 },
  { dark: [206, 184, 118], light: [206, 184, 118], fill: 0.12 },
  { dark: [104, 98, 70], light: [246, 226, 150], fill: 0 },
];

/** 夜晚的池塘：順序和 DAY 相同。水波是月光的銀藍，第 0 階最亮，越淡越沉進水裡 */
const NIGHT: Ink[] = [
  { dark: [0, 0, 0], light: [0, 0, 0], fill: 0 },
  { dark: [112, 130, 170], light: [36, 48, 76], fill: 0 },
  { dark: [2, 3, 7], light: [5, 7, 13], fill: 0.5 },
  { dark: [100, 100, 105], light: [221, 219, 215], fill: 0.88 },
  { dark: [107, 34, 26], light: [208, 95, 67], fill: 0.88 },
  { dark: [36, 44, 61], light: [124, 136, 160], fill: 0.88 },
  { dark: [103, 75, 37], light: [216, 176, 104], fill: 0.88 },
  { dark: [76, 82, 97], light: [173, 179, 192], fill: 0.3 },
  { dark: [118, 126, 200], light: [28, 32, 62], fill: 0 },
  { dark: [112, 152, 172], light: [24, 40, 54], fill: 0 },
  { dark: [228, 235, 248], light: [80, 92, 120], fill: 0 },
  { dark: [10, 30, 30], light: [104, 136, 122], fill: 0.95 },
  { dark: [104, 70, 92], light: [234, 210, 219], fill: 0.97 },
  { dark: [31, 27, 31], light: [129, 119, 103], fill: 0.95 },
  // 水面底紋：受光的和背光的
  { dark: [176, 194, 232], light: [176, 194, 232], fill: 0, veil: 0.5 },
  { dark: [2, 5, 16], light: [2, 5, 16], fill: 0, veil: 0.7 },
  // 螢火蟲：蟲、由亮到暗三圈光暈、水面倒影（只有晚上用到）
  { dark: [150, 146, 84], light: [255, 250, 206], fill: 0.9 },
  { dark: [246, 220, 134], light: [246, 220, 134], fill: 0.62 },
  { dark: [230, 198, 112], light: [230, 198, 112], fill: 0.3 },
  { dark: [206, 184, 118], light: [206, 184, 118], fill: 0.12 },
  { dark: [104, 98, 70], light: [246, 226, 150], fill: 0 },
];

export const PALETTES = { light: DAY, dark: NIGHT };
