/**
 * 朱紅的字和印章：先有一片邊緣磨損的形狀，再用小字元填滿。
 * 形狀決定筆畫清不清楚，字元決定質感，所以遠看是書法、近看是字。
 */
import { clamp, noise, smooth, type Rgb } from '../ascii/noise';
import { fit } from '../ascii/print';

const { ceil, floor, min, round } = Math;

export interface Engraving {
  /** 只看透明度的形狀 */
  shape: OffscreenCanvas;
  /** 一個小字元的實際像素 */
  grain: [number, number];
  red: Rgb; day: boolean;
  pick: (parts: number[]) => string;
  /** 每一處墨多厚，0 到 1；x、y 從 0 到 1 */
  weight: (x: number, y: number) => number;
  /** 外圍滲出去的紅有多濃 */
  bleed: number;
}

/** 邊緣咬掉一點、中間掉幾塊，像真的蓋上去或寫上去。keep 回傳那一點留多少 */
export function wear(shape: OffscreenCanvas, ratio: number, seed: number, keep: (x: number, y: number) => number) {
  const pen = shape.getContext('2d', { willReadFrequently: true })!;
  const { width, height } = shape;
  // 縮小再放大，邊緣有一點軟，才咬得出參差
  const soft = new OffscreenCanvas(ceil(width / (2 * ratio)), ceil(height / (2 * ratio)));
  soft.getContext('2d', { willReadFrequently: true })!.drawImage(shape, 0, 0, soft.width, soft.height);
  // 前面寫字、刻字留下的傾斜和挖空都要還原
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalCompositeOperation = 'source-over';
  pen.clearRect(0, 0, width, height);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(soft, 0, 0, width, height);
  const image = pen.getImageData(0, 0, width, height);
  for (let y = 0, at = 3; y < height; y++) for (let x = 0; x < width; x++, at += 4) {
    const solid = image.data[at] / 255;
    if (!solid) continue;
    const rough = noise(x / (2.6 * ratio), y / (2.6 * ratio), seed) - 0.5;
    image.data[at] = 255 * smooth(0.36, 0.6, solid + rough * 0.34) * keep(x / ratio, y / ratio);
  }
  pen.putImageData(image, 0, 0);
}

/** 回傳印泥和字元兩層：平常疊在一起，散開時各走各的 */
export function engrave({ shape, grain: [gx, gy], red, day, pick, weight, bleed }: Engraving) {
  const { width, height } = shape;
  const [across, down] = [ceil(width / gx), ceil(height / gy)];
  const from = shape.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
  // 印泥：厚薄慢慢變，不是一格一格的
  const paste = new OffscreenCanvas(width, height);
  const press = paste.getContext('2d', { willReadFrequently: true })!;
  const thick = new OffscreenCanvas(across, down);
  const map = thick.getContext('2d', { willReadFrequently: true })!;
  const print = new OffscreenCanvas(width, height);
  const pen = print.getContext('2d', { willReadFrequently: true })!;
  fit(pen, gx);
  pen.font = `bold ${pen.font}`;
  for (let row = 0; row < down; row++) for (let column = 0; column < across; column++) {
    const heavy = clamp(weight((column + 0.5) / across, (row + 0.5) / down), 0.1, 1);
    map.fillStyle = `rgb(${red.join(' ')} / ${0.34 + 0.42 * heavy})`;
    map.fillRect(column, row, 1, 1);
    const parts = Array.from({ length: 6 }, (_, n) => {
      const x = min(width - 1, floor((column + ((n & 1) + 0.5) / 2) * gx));
      const y = min(height - 1, floor((row + ((n >> 1) + 0.5) / 3) * gy));
      return (from[(y * width + x) * 4 + 3] / 255) * (0.5 + 0.45 * heavy);
    });
    if (parts.every((v) => v < 0.06)) continue;
    pen.fillStyle = `rgb(${red.map((v) => round(day ? v * (0.8 - 0.3 * heavy) : min(255, v * 1.2 + 22))).join(' ')} / ${0.66 + 0.34 * heavy})`;
    pen.fillText(pick(parts), (column + 0.5) * gx, (row + 0.52) * gy);
  }
  press.imageSmoothingQuality = 'high';
  press.drawImage(thick, 0, 0, across * gx, down * gy);
  for (const one of [press, pen]) {
    one.globalCompositeOperation = 'destination-in';
    one.drawImage(shape, 0, 0);
  }
  if (bleed) {
    const tiny = new OffscreenCanvas(ceil(width / (gx * 1.5)), ceil(height / (gx * 1.5)));
    const halo = tiny.getContext('2d', { willReadFrequently: true })!;
    halo.drawImage(shape, 0, 0, tiny.width, tiny.height);
    halo.globalCompositeOperation = 'source-in';
    halo.fillStyle = `rgb(${red.join(' ')})`;
    halo.fillRect(0, 0, tiny.width, tiny.height);
    press.globalCompositeOperation = 'destination-over';
    press.globalAlpha = bleed;
    press.drawImage(tiny, 0, 0, width, height);
  }
  return { paste, letters: print };
}
