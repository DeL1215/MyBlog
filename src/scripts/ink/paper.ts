/**
 * 一般的生宣：米白、細細的紙紋、淡淡的簾紋，偶爾一根短纖維。
 * 整張蓋在墨的上面，墨蓋過的地方，凹下去沒吃到墨的小坑會透出紙色。
 */
import { clamp, cloudy, noise, smooth, speckle, type Rgb } from '../ascii/noise';

const { abs, ceil, cos, PI, round, sin } = Math;

export function makeTooth(width: number, height: number, ratio: number, [r, g, b]: Rgb) {
  const day = r > 128;
  // 一塊可以無縫接起來的紙
  const edge = round(420 * ratio);
  const felt = new OffscreenCanvas(edge, edge);
  const pen = felt.getContext('2d', { willReadFrequently: true })!;
  pen.fillStyle = '#777';
  pen.fillRect(0, 0, edge, edge);
  pen.lineCap = 'round';
  for (let i = 0; i < 15000; i++) {
    const [x, y] = [speckle(i, 1) * edge, speckle(i, 2) * edge];
    const a = speckle(i, 3) * 2 * PI;
    const long = (1.5 + 3.5 * speckle(i, 4) ** 2) * ratio;
    const bend = (speckle(i, 5) - 0.5) * 0.8;
    const [dx, dy] = [cos(a) * long, sin(a) * long];
    pen.strokeStyle = i % 2 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(0, 0, 0, 0.13)';
    pen.lineWidth = (0.5 + 0.8 * speckle(i, 6)) * ratio;
    for (const ox of [-edge, 0, edge]) for (const oy of [-edge, 0, edge]) {
      if (x + ox < -long * 2 || x + ox > edge + long * 2 || y + oy < -long * 2 || y + oy > edge + long * 2) continue;
      pen.beginPath();
      pen.moveTo(x + ox, y + oy);
      pen.quadraticCurveTo(x + ox + dx / 2 - dy * bend, y + oy + dy / 2 + dx * bend, x + ox + dx, y + oy + dy);
      pen.stroke();
    }
  }
  const from = pen.getImageData(0, 0, edge, edge).data;
  const thick = (x: number, y: number) => from[(((y + edge) % edge) * edge + ((x + edge) % edge)) * 4] / 255;
  const lit = pen.createImageData(edge, edge);
  for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) {
    const light = clamp((thick(x + 1, y + 1) - thick(x - 1, y - 1)) * 1.5, -1, 1);
    const pit = smooth(0.42, 0.26, thick(x, y));
    // 亮面和小坑都是紙色，暗面是暖灰
    const shade = light < 0 ? -light * (day ? 0.15 : 0.2) : 0;
    const paper = (light > 0 ? light * (day ? 0.2 : 0.055) : 0) + pit * 0.2;
    const all = shade + paper || 1;
    const lift = day ? 14 : 34;
    const at = (y * edge + x) * 4;
    lit.data[at] = ((r + lift) * paper + (day ? 104 : 6) * shade) / all;
    lit.data[at + 1] = ((g + lift) * paper + (day ? 94 : 7) * shade) / all;
    lit.data[at + 2] = ((b + lift) * paper + (day ? 76 : 9) * shade) / all;
    lit.data[at + 3] = 255 * clamp(shade + paper);
  }
  pen.putImageData(lit, 0, 0);
  // 雲花：紙漿厚薄不勻，大片大片淡淡的深淺
  const [w, h] = [ceil(width / (10 * ratio)), ceil(height / (10 * ratio))];
  const cloud = new OffscreenCanvas(w, h);
  const soft = cloud.getContext('2d')!;
  const haze = soft.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = cloudy(x / 11, y / 9, 6.2, 4) - 0.5;
    haze.data.set(v < 0 ? (day ? [150, 134, 104, 0] : [0, 0, 0, 0]) : [255, 255, 250, 0], (y * w + x) * 4);
    haze.data[(y * w + x) * 4 + 3] = 255 * clamp(abs(v) * (v < 0 ? 0.17 : day ? 0.42 : 0.07), 0, 0.1);
  }
  soft.putImageData(haze, 0, 0);
  const sheet = new OffscreenCanvas(width, height);
  const out = sheet.getContext('2d')!;
  out.imageSmoothingQuality = 'high';
  out.drawImage(cloud, 0, 0, width, height);
  out.fillStyle = out.createPattern(felt, 'repeat')!;
  out.fillRect(0, 0, width, height);
  // 簾紋：抄紙的竹簾留下的細橫線，有深有淺；隔一段一條直的編線
  const gap = 4 * ratio;
  // 深色底上整條橫線會像螢幕的掃描線，所以斷成一段一段，大半淡到看不見。深淺先算成一小張圖再拉開，比一條開一個漸層省
  const lines = ceil(height / gap);
  const broken = new OffscreenCanvas(64, lines);
  if (!day) {
    const map = broken.getContext('2d', { willReadFrequently: true })!;
    const row = map.createImageData(64, lines);
    for (let k = 0; k < lines; k++) for (let i = 0; i < 64; i++) {
      const deep = (0.45 + 0.55 * speckle(k, 41)) * 0.062 * smooth(0.42, 0.78, noise((i / 63) * 12.6 + speckle(k, 43), k / 7, 2.7));
      row.data.set([210, 214, 222, 255 * deep], (k * 64 + i) * 4);
    }
    map.putImageData(row, 0, 0);
  }
  for (let k = 0; k < lines; k++) {
    if (!day) {
      out.drawImage(broken, 0, k, 64, 1, 0, round(k * gap), width, ratio);
      continue;
    }
    out.fillStyle = `rgba(128, 112, 80, ${(0.45 + 0.55 * speckle(k, 41)) * 0.125})`;
    out.fillRect(0, round(k * gap), width, ratio);
  }
  out.fillStyle = day ? 'rgba(128, 112, 80, 0.05)' : 'rgba(210, 214, 222, 0.014)';
  for (let x = 38 * ratio; x < width; x += 76 * ratio) out.fillRect(round(x), 0, ratio, height);
  // 零星的短纖維
  out.lineCap = 'round';
  const few = (width * height) / (ratio * ratio) / 8500;
  for (let i = 0; i < few; i++) {
    const [x, y, a] = [speckle(i, 21) * width, speckle(i, 22) * height, speckle(i, 23) * 2 * PI];
    const long = (5 + 11 * speckle(i, 24)) * ratio;
    const [dx, dy, bend] = [cos(a) * long, sin(a) * long, speckle(i, 25) - 0.5];
    out.strokeStyle = day ? 'rgba(122, 100, 64, 0.34)' : 'rgba(206, 206, 206, 0.12)';
    out.lineWidth = 0.6 * ratio;
    out.beginPath();
    out.moveTo(x, y);
    out.quadraticCurveTo(x + dx / 2 - dy * bend, y + dy / 2 + dx * bend, x + dx, y + dy);
    out.stroke();
  }
  return sheet;
}
