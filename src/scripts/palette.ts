/** 低彩度的池塘配色。每色從 dark（第 0 階）到 light，fill 是字元底下那層淡色的不透明度。 */
interface Ink { dark: number[]; light: number[]; fill: number }

export const HUE = { none: 0, water: 1, shadow: 2, white: 3, red: 4, black: 5, gold: 6, fin: 7, indigo: 8, moss: 9, foam: 10 };

const DAY: Ink[] = [
  { dark: [0, 0, 0], light: [0, 0, 0], fill: 0 },
  { dark: [24, 66, 70], light: [128, 164, 165], fill: 0 },
  { dark: [38, 78, 82], light: [84, 122, 125], fill: 0.26 },
  { dark: [150, 138, 122], light: [252, 246, 236], fill: 0.86 },
  { dark: [104, 42, 26], light: [208, 116, 84], fill: 0.86 },
  { dark: [22, 26, 32], light: [104, 112, 120], fill: 0.86 },
  { dark: [112, 82, 38], light: [226, 192, 124], fill: 0.86 },
  { dark: [122, 112, 100], light: [226, 220, 208], fill: 0.42 },
  // 水波的其他顏色：深處偏靛、淺處偏苔綠，受光的一側是水沫白
  { dark: [38, 52, 104], light: [126, 142, 182], fill: 0 },
  { dark: [54, 86, 44], light: [138, 162, 124], fill: 0 },
  { dark: [250, 252, 244], light: [226, 238, 232], fill: 0 },
];

/** 夜晚的池塘：順序和 DAY 相同。水波是月光的銀藍，第 0 階最亮，越淡越沉進水裡 */
const NIGHT: Ink[] = [
  { dark: [0, 0, 0], light: [0, 0, 0], fill: 0 },
  { dark: [134, 150, 184], light: [32, 41, 62], fill: 0 },
  { dark: [2, 3, 7], light: [6, 8, 15], fill: 0.45 },
  { dark: [108, 106, 108], light: [242, 238, 230], fill: 0.9 },
  { dark: [112, 36, 24], light: [222, 104, 72], fill: 0.9 },
  { dark: [38, 44, 58], light: [136, 146, 168], fill: 0.9 },
  { dark: [108, 78, 36], light: [232, 190, 112], fill: 0.9 },
  { dark: [82, 86, 98], light: [190, 194, 204], fill: 0.34 },
  { dark: [118, 126, 200], light: [31, 35, 66], fill: 0 },
  { dark: [112, 152, 172], light: [27, 44, 58], fill: 0 },
  { dark: [228, 235, 248], light: [80, 92, 120], fill: 0 },
];

export const PALETTES = { light: DAY, dark: NIGHT };
