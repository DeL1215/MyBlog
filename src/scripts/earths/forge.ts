/**
 * 用顯示卡畫戰場。處理器只列出「哪裡有什麼」，爆炸、煙、碎石、裂縫的每個像素和挑字都在這裡算。
 * 每一段的算法都和 brush.ts 相同；沒有顯示卡、或顯示卡中途不能用時，就換回那一種。
 *
 * 分四步：慢的那層（底圖、裂縫、舊傷痕）→ 會動的東西 → 每格量明暗並挑字 → 印成一張。
 */
import { HEAD, LAY, makeAtlas, openGpu, refuse, type Gpu, type Texture } from '../ascii/gpu';
import { noiseTable, type Rgb } from '../ascii/noise';
import { GLYPHS, sampleSpots, type Mark, type Stage } from '../ascii/print';
import { HEAL, scorchSize, type Brush, type Crack } from './brush';
import type { Layout, Scene } from './sky';

const { ceil, max } = Math;

/** 底圖上固定寫的字會用到 * ，其他場景不用 */
const LETTERS = [...GLYPHS, '*'];
/** 沒有固定的字，照明暗挑 */
const FREE = 255;

export interface Letter { index: number; column: number; row: number }
export interface Plate {
  /** 一格字的實際像素 */
  tile: [number, number];
  font: string;
  shapes: number[][];
  /** 逃生船有幾個字 */
  letters: number;
}
/** 跟深淺色有關的東西，換色時整套換掉 */
export interface Dress {
  scene: Scene;
  style: Stage['style'];
  /** 逃生船的字，每個字一格，連底色先畫好 */
  sign: OffscreenCanvas;
  person: OffscreenCanvas | null; personAt: [number, number];
}
export interface Forge extends Brush {
  /** 現在穿的這一套 */
  look: Look;
  /** 備好另一套，不影響現在的畫面 */
  tailor(dress: Dress): Promise<Look>;
  wear(look: Look): void;
  /** 底圖上的字變了 */
  relabel(): void;
  take(letters: Letter[]): ImageBitmap | undefined;
}

/** 一樣東西佔幾個數字 */
const SIZE = 16;
const [BLOB, ROCK, BURST, SCORCH, GLOW, SHIP, ESCAPE] = [0, 1, 2, 3, 4, 5, 6];

const vec = (colour: Rgb) => `vec3(${colour.map((v) => v.toFixed(1)).join()})`;
/** 白天和夜晚各一個顏色 */
const pair = (day: Rgb, night: Rgb) => `(DAY ? ${vec(day)} : ${vec(night)})`;

/** 和 noise.ts、brush.ts 同一套 */
const COMMON = (scene: Layout) => `
#define DAY ${scene.day}
const vec2 PAGE = vec2(${scene.width}., ${scene.height}.);
const float R = ${scene.radius.toFixed(4)};
const vec2 AXIS = vec2(${scene.axis.map((v) => v.toFixed(7)).join()});
const vec2 MIDDLE = vec2(${scene.middle.map((v) => v.toFixed(3)).join()});
uniform sampler2D table;
int order(int i) { return int(texelFetch(table, ivec2(i & 255, 0), 0).r); }
float value(int i) { return texelFetch(table, ivec2(256 + order(i), 0), 0).r; }
float noise(vec3 p) {
  vec3 whole = floor(p), f = p - whole;
  f = f * f * (3. - 2. * f);
  ivec3 i = ivec3(whole);
  int a = order(i.x), b = order(i.x + 1);
  int aa = order(a + (i.y & 255)), ab = order(a + ((i.y + 1) & 255)), ba = order(b + (i.y & 255)), bb = order(b + ((i.y + 1) & 255));
  vec2 z = vec2(0);
  for (int k = 0; k < 2; k++) {
    int depth = (i.z + k) & 255;
    z[k] = mix(mix(value(aa + depth), value(ba + depth), f.x), mix(value(ab + depth), value(bb + depth), f.x), f.y);
  }
  return mix(z.x, z.y, f.z);
}
vec3 ember(float t) {
  return t < .25 ? mix(vec3(60, 10, 8), vec3(176, 48, 26), max(0., t * 4.))
    : t < .55 ? mix(vec3(176, 48, 26), vec3(246, 138, 58), (t - .25) / .3)
    : t < .8 ? mix(vec3(246, 138, 58), vec3(255, 214, 138), (t - .55) / .25)
    : mix(vec3(255, 214, 138), vec3(255, 250, 234), clamp((t - .8) / .2, 0., 1.));
}
float one(float v) { return clamp(v, 0., 1.); }
/** 底數是負的時候 pow 沒有定義，這裡都不會是負的，只防誤差 */
float raise(float v, float by) { return pow(max(v, 0.), by); }
`;
/** 白天隔著的空氣和雲；顏色已經乘過透明度 */
const AIR = ({ air }: Layout) => air ? `
uniform sampler2D air;
vec4 through(vec4 c, vec2 p) {
  vec4 a = texelFetch(air, ivec2(floor(p / vec2(${air.step.map((v) => v.toFixed(2)).join()}))), 0);
  return vec4(c.rgb * a.a + a.rgb * c.a, c.a);
}` : 'vec4 through(vec4 c, vec2 p) { return c; }';

const itemCorners = (scene: Layout) => `${HEAD}
const vec2 PAGE = vec2(${scene.width}., ${scene.height}.);
layout(location = 0) in vec4 a; layout(location = 1) in vec4 b; layout(location = 2) in vec4 c; layout(location = 3) in vec4 d;
flat out vec4 A, B, C, D;
void main() {
  A = a; B = b; C = c; D = d;
  // a 是中心、半邊長、哪一種東西
  vec2 low = floor(a.xy - a.z), high = floor(a.xy + a.z) + 1.;
  gl_Position = vec4(mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1)) / PAGE * 2. - 1., 0., 1.);
}`;

const itemShader = (scene: Layout) => `${HEAD}${COMMON(scene)}${AIR(scene)}
uniform sampler2D land;
const vec2 EARTHS[2] = vec2[2](${scene.earths.map(({ x, y }) => `vec2(${x.toFixed(3)}, ${y.toFixed(3)})`).join()});
flat in vec4 A, B, C, D;
out vec4 result;
vec4 sum = vec4(0);
void dab(vec3 colour, float alpha) {
  if (!(alpha > .01)) return;
  alpha = min(alpha, 1.);
  sum = vec4(mix(sum.rgb, colour, alpha), sum.a + alpha * (1. - sum.a));
}
void blob(vec2 p) {
  vec2 away = p - A.xy;
  float d = dot(away, away) / (A.z * A.z);
  if (d < 1.) dab(B.rgb, B.a * (1. - d));
}
/** B：大小、樣子、在哪一側、走了多遠；C：透明度 */
void rock(vec2 p) {
  vec2 at = p - floor(A.xy);
  if (max(abs(at.x), abs(at.y)) > B.x || length(at) >= B.x * (.62 + .6 * noise(vec3(at / B.x * 1.3 + vec2(B.y, 0), B.y + B.w * 2.)))) return;
  float light = one(.5 - B.z * dot(at, AXIS) * .6 / B.x);
  dab(mix(${pair([86, 66, 60], [44, 32, 34])}, vec3(255, 158, 84), light * .85), C.x);
}
/** B：大小、過了多久、樣子 */
void burst(vec2 p) {
  vec2 at = p - A.xy;
  float d = length(at) / B.x;
  if (d >= 1.1) return;
  float ray = d < 1. && noise(vec3(atan(at.y, at.x) * 5. + 9., B.z, 1.)) > .66 ? .8 * (1. - d * .6) : 0.;
  float ring = (d - .9) / .1;
  float alpha = (exp(-d * d * 5.) + exp(-ring * ring) * .6 + ray) * raise(1. - B.y / 1.1, 1.4);
  if (alpha > .04) dab(ember(1. - d * .55 - B.y * .5), alpha);
}
/** B：落在星球上哪裡、過了多久、樣子；C：衝擊波、火球、焦痕多大、哪顆星球；D：最遠到哪 */
void scorch(vec2 p) {
  vec2 at = (p - EARTHS[int(C.w)]) / R;
  float inside = 1. - dot(at, at);
  if (inside <= 0.) return;
  float depth = sqrt(max(0., 1. - dot(B.xy, B.xy)));
  float d = sqrt(max(0., 2. - 2. * (dot(at, B.xy) + sqrt(inside) * depth)));
  if (d > D.x) return;
  float coarse = noise(vec3(at * 24. + vec2(B.w, 0), 3.)), fine = noise(vec3(at * 70. + vec2(B.w, 0), 8.));
  float rough = d * (1.35 - .7 * coarse), age = B.z;
  if (rough < C.z) {
    float heat = raise(1. - rough / C.z, .8) * (.45 + 1.1 * fine), hot = heat * exp(-age * .38);
    dab(hot > .16 ? ember(hot * 1.1) : ${pair([74, 58, 52], [16, 10, 10])}, one(heat * 2.4) * min(1., (${HEAL}. - age) / 3.));
  }
  if (age < 1.6 && rough < C.y) dab(ember(1.25 - rough / C.y * .5 - age * .55), one((1. - rough / C.y) * 3.) * raise(1. - age / 1.6, .6));
  if (age < 2.2) {
    float g = (d - C.x * (.9 + .2 * coarse)) / .013;
    if (abs(g) < 3.) dab(${pair([255, 240, 214], [255, 214, 170])}, exp(-g * g) * (.25 + .75 * fine) * .75 * raise(1. - age / 2.2, 1.6));
  }
}
/** B：時間、明滅 */
void glow(vec2 p) {
  vec2 away = p - MIDDLE;
  float u = dot(away, AXIS), v = dot(away, vec2(-AXIS.y, AXIS.x)), t = v / R;
  if (abs(t) > .62 || abs(u) > (.06 + .3 * t * t) * R) return;
  float f = (noise(vec3(u / 9. + 50., v / 16. + B.x * 1.7, B.x * 1.3)) - .58) * exp(-(t / .4) * (t / .4)) * 1.5 * (.55 + .6 * B.y);
  if (f > .05) dab(ember(.62 + f * .6), f);
}
/** B：船頭方向、多長、多寬；C：透明度 */
void ship(vec2 p) {
  vec2 at = p - A.xy;
  float f = dot(at, B.xy) / B.z, g = abs(at.y * B.x - at.x * B.y) / B.w;
  if (abs(f) > 1.) return;
  float body = .42 * (1. - raise(f, 1.6));
  float hull = max(body, f < .15 && f > -.85 ? .42 + .62 * (.15 - f) : 0.);
  if (g > hull + .16) return;
  vec3 colour = g > hull ? ${pair([30, 36, 50], [8, 10, 18])}
    : f > .18 && f < .55 && g < .18 ? ${pair([40, 96, 138], [70, 130, 176])}
    : g < body ? ${pair([252, 250, 244], [242, 245, 250])} : ${pair([206, 210, 212], [176, 186, 202])};
  dab(colour, C.x * (g > hull ? .9 : 1.));
}
void escape(vec2 p) {
  vec2 at = p - A.xy;
  float f = dot(at, B.xy) / B.z, g = (at.y * B.x - at.x * B.y) / B.w, nose = (f - .62) / .38;
  if (abs(f) > 1.) return;
  float body = .62 * (f > .62 ? sqrt(max(0., 1. - nose * nose)) : 1.);
  float hull = max(body, f < -.52 ? .62 + .75 * (-.52 - f) / .48 : 0.);
  if (abs(g) > hull + .14) return;
  if (abs(g) > hull) { dab(${pair([36, 42, 56], [10, 12, 20])}, .85); return; }
  vec3 colour = mix(${pair([136, 146, 160], [92, 102, 122])}, ${pair([255, 254, 250], [236, 240, 248])}, one(.72 - g * (B.x > 0. ? 1. : -1.) * .75));
  if (f > .6 && f < .78 && abs(g) < .3) colour = ${pair([42, 98, 140], [120, 200, 240])};
  if (f < -.8) colour = vec3(196, 72, 48);
  dab(colour, 1.);
}
void main() {
  vec2 p = floor(gl_FragCoord.xy);
  if (texelFetch(land, ivec2(p), 0).r > 0.) discard;
  int kind = int(A.w);
  if (kind == ${BLOB}) blob(p);
  else if (kind == ${ROCK}) rock(p);
  else if (kind == ${BURST}) burst(p);
  else if (kind == ${SCORCH}) scorch(p);
  else if (kind == ${GLOW}) glow(p);
  else if (kind == ${SHIP}) ship(p);
  else escape(p);
  if (sum.a == 0.) discard;
  result = through(sum, p);
}`;

/** 裂縫是一個一個像素點上去的；at 是像素位置，深淺在頂點就算好 */
const crackCorners = (scene: Layout) => `${HEAD}${COMMON(scene)}${AIR(scene)}
layout(location = 0) in vec4 spot;
uniform float far, strength, seed, clock;
flat out vec4 colour;
void main() {
  gl_PointSize = 1.;
  gl_Position = vec4(2., 2., 0., 1.);
  int i = int(spot.x);
  vec2 p = vec2(i % ${scene.width}, i / ${scene.width});
  float thin = 1. - min(1., (far - spot.w) / .2), f = spot.y - thin, l = spot.z - thin * .8;
  if (far <= spot.w || l <= 0.) return;
  float alpha = f > 0. ? strength : one(l * 1.6) * .85 * strength;
  if (alpha <= .01) return;
  vec3 c = f > 0. ? ember(.12 + f * .42 + (noise(vec3(floor(spot.w * 100.) * .11 - clock * .28, seed, clock * .1)) - .45) * .42) : ${pair([58, 40, 38], [10, 6, 8])};
  colour = through(vec4(c * alpha, alpha), p);
  gl_Position = vec4((p + .5) / PAGE * 2. - 1., 0., 1.);
}`;
const CRACK = `${HEAD}
flat in vec4 colour; out vec4 result;
void main() { result = colour; }`;

const COPY = `${HEAD}
uniform sampler2D from; out vec4 result;
void main() { result = vec4(texelFetch(from, ivec2(gl_FragCoord.xy), 0).rgb, 1.); }`;

/** 和 print.ts 的 drawCell、worker.ts 的 look 同一套規則 */
const pickShader = ({ shapes, letters }: Plate, { scene: { cell: [w, h], width, height, day, small }, style }: { scene: Layout; style: Dress['style'] }) => `${HEAD}
uniform sampler2D now, base, globe, marks, markInks;
uniform vec3 shapes[${shapes.length * 2}];
uniform ivec2 spots[30], letters[${letters}];
layout(location = 0) out vec4 paper;
layout(location = 1) out vec4 mark;
layout(location = 2) out vec4 ink;
float lum(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy), last = ivec2(${width - 1}, ${height - 1}), from = cell * ivec2(${w}, ${h});
  ivec2 centre = min(last, from + ivec2(${w >> 1}, ${h >> 1}));
  mark = ink = vec4(0);
  vec3 middle = texelFetch(now, centre, 0).rgb;
  for (int i = 0; i < ${letters}; i++) if (letters[i] == cell) mark.g = float(i + 1) / 255.;
  float wanted[6];
  vec3 mean = vec3(0);
  for (int k = 0; k < 6; k++) {
    float sum = 0.;
    for (int i = 0; i < 5; i++) {
      vec3 c = min(vec3(255), texelFetch(now, min(last, from + spots[k * 5 + i]), 0).rgb);
      mean += c;
      sum += lum(c);
    }
    wanted[k] = sum / 1275.;
  }
  mean /= 30.;
  float light = lum(mean) / 255.;
  paper = vec4(mix(mean, vec3(255), ${style.lift.toFixed(3)}) / 255. * ${day ? '1.' : '(light > .75 ? .8 : .46)'}, 1.);
${day ? `
  vec3 was = texelFetch(base, centre, 0).rgb;
  bool changed = abs(middle.r - was.r) + abs(middle.b - was.b) > 26.;
  int fixed_ = int(texelFetch(marks, cell, 0).r * 255. + .5);
  if (!changed && fixed_ != ${FREE}) { mark.r = float(fixed_) / 255.; ink = texelFetch(markInks, cell, 0); return; }
  if (!(changed || light < .42 || (texelFetch(globe, centre, 0).r > 0. && light < .8))) return;
  float darkest = 0.;
  for (int k = 0; k < 6; k++) darkest = max(darkest, wanted[k] = clamp(1. - pow(wanted[k], .8) * 1.04, 0., 1.));
  for (int k = 0; k < 6; k++) wanted[k] = darkest > 0. ? pow(wanted[k] / darkest, 1.8) * darkest : 0.;` : `
  if (light <= .055) return;
  float brightest = 0.;
  for (int k = 0; k < 6; k++) brightest = max(brightest, wanted[k]);
  for (int k = 0; k < 6; k++) wanted[k] = brightest > .02 ? clamp(pow(pow(wanted[k] / brightest, 2.2) * brightest, .72) * 1.06, 0., 1.) : 0.;`}
${day && small ? '' : `  // 分成十二階，每一階取的位置是照處理器那邊挑出來的字量的
  for (int k = 0; k < 6; k++) { float s = floor(wanted[k] * 11.99); wanted[k] = (s + ${day ? '.35' : '(s < 3. ? .05 : .65)'}) / 12.; }`}
  vec3 a = vec3(wanted[0], wanted[1], wanted[2]), b = vec3(wanted[3], wanted[4], wanted[5]);
  float least = 1e9; int best = 0;
  for (int i = 0; i < ${shapes.length}; i++) {
    vec3 p = shapes[i * 2] - a, q = shapes[i * 2 + 1] - b;
    float miss = dot(p, p) + dot(q, q);
    if (miss < least) { least = miss; best = i; }
  }
  mark.r = float(best) / 255.;
  ink = vec4((mean * ${style.ink[0].toFixed(3)} + ${style.ink[1].toFixed(1)}) / 255., 1.);
}`;

const PRINT = (person: boolean) => `${HEAD}
uniform sampler2D paper, mark, ink, atlas, sign, person;
uniform ivec2 page, tile, personAt;
out vec4 result;
${LAY}
void main() {
  ivec2 at = ivec2(int(gl_FragCoord.x), page.y - 1 - int(gl_FragCoord.y));
  ivec2 cell = at / tile, inside = at - cell * tile;
  ivec4 word = ivec4(texelFetch(mark, cell, 0) * 255. + .5);
  vec3 colour = texelFetch(paper, cell, 0).rgb;
  if (word.r > 0) {
    vec4 over = texelFetch(ink, cell, 0);
    colour = mix(colour, over.rgb, texelFetch(atlas, ivec2(word.r * tile.x + inside.x, inside.y), 0).a * over.a);
  }
  ${person ? 'colour = lay(colour, person, at - personAt);' : ''}
  if (word.g > 0) colour = texelFetch(sign, ivec2((word.g - 1) * tile.x + inside.x, inside.y), 0).rgb;
  result = vec4(colour, 1.);
}`;

/** 'rgb(1 2 3 / 40%)' 變成四個 0 到 255 的數字 */
function parse(colour: string) {
  const [r = 0, g = 0, b = 0, a = 100] = (colour.match(/[\d.]+/g) ?? []).map(Number);
  return [r, g, b, a * 2.55];
}

/** 照這一套畫要用的四支程式 */
const programsOf = (plate: Plate, dress: { scene: Layout; style: Dress['style'] }): [string, string?][] => [[itemShader(dress.scene), itemCorners(dress.scene)], [CRACK, crackCorners(dress.scene)], [pickShader(plate, dress)], [PRINT(dress.scene.day)]];

export type Look = Awaited<ReturnType<typeof sew>>;
/** 把一套底圖送進顯示卡，編好照這一套畫的程式 */
async function sew(gpu: Gpu, plate: Plate, dress: Dress, { table, now, paper, mark, ink }: Record<'table' | 'now' | 'paper' | 'mark' | 'ink', Texture>) {
  const { gl, texture, picture, upload, program } = gpu;
  const { tile: [tw, th], shapes } = plate;
  const { scene } = dress;
  const { width, height, day, columns, rows, cell, air } = scene;
  const base = texture(width, height, gl.RGB16F);
  upload(base, gl.RGB, scene.colours);
  const [land, globe] = [scene.land, scene.globe].map((from) => {
    const one = texture(width, height, gl.R8);
    upload(one, gl.RED, from.map((v) => v * 255));
    return one;
  });
  const sky: Record<string, Texture> = {};
  if (air) {
    sky.air = texture(air.wide, air.keep.length / air.wide, gl.RGBA32F);
    upload(sky.air, gl.RGBA, Float32Array.from({ length: air.keep.length * 4 }, (_, i) => (i % 4 === 3 ? air.keep[i >> 2] : air.light[(i >> 2) * 3 + (i % 4)])));
  }
  const marks = texture(columns, rows, gl.R8);
  const markInks = texture(columns, rows, gl.RGBA8);
  const [atlas, sign] = [makeAtlas(LETTERS, [tw, th], plate.font, day ? [70, 80, 84] : [170, 170, 170]), dress.sign].map(picture);
  const person = dress.person && picture(dress.person);

  const items = await program(itemShader(scene), { table, land, ...sky }, itemCorners(scene));
  const cracking = await program(CRACK, { table, ...sky }, crackCorners(scene));
  const picking = await program(pickShader(plate, dress), { now, ...(day ? { base, globe, marks, markInks } : {}) });
  gl.uniform3fv(picking.at('shapes'), shapes.flat());
  gl.uniform2iv(picking.at('spots'), sampleSpots(cell).flat(2));
  const printing = await program(PRINT(Boolean(person)), { paper, mark, ink, atlas, sign, ...(person ? { person } : {}) });
  gl.uniform2i(printing.at('page'), columns * tw, rows * th);
  gl.uniform2i(printing.at('tile'), tw, th);
  if (person) gl.uniform2i(printing.at('personAt'), ...dress.personAt);
  const [far, strength, seed, clock] = ['far', 'strength', 'seed', 'clock'].map(cracking.at);
  return { scene, base, marks, markInks, items, cracking, crackAt: { far, strength, seed, clock }, picking, lettersAt: picking.at('letters'), printing };
}

/** first 是不用等的部分，整套底圖畫好了才從 dressing 送來；rush 表示還沒有別的場景在動，可以全速做 */
export async function makeForge(plate: Plate, first: { scene: Layout; style: Dress['style'] }, dressing: Promise<Dress>, rush: boolean): Promise<Forge | undefined> {
  const { tile: [tw, th], letters } = plate;
  const { width, height, columns, rows, radius: R, middle } = first.scene;
  const [pageW, pageH] = [columns * tw, rows * th];
  const gpu = openGpu(pageW, pageH, max(width, height, LETTERS.length * tw));
  // 要能把帶小數的顏色疊起來
  if (!gpu?.gl.getExtension('EXT_color_buffer_float')) return;
  const { gl, texture, upload, frame, program, fill, later } = gpu;

  try {
    const table = texture(512, 1, gl.R32F);
    upload(table, gl.RED, noiseTable());
    const [still, now] = [texture(width, height, gl.RGBA16F), texture(width, height, gl.RGBA16F)];
    const [paper, mark, ink] = Array.from({ length: 3 }, () => texture(columns, rows, gl.RGBA8));
    const [toStill, toNow, toPick] = [frame(still), frame(now), frame(paper, mark, ink)];
    if (rush) gpu.ahead([COPY], ...programsOf(plate, first));
    const copying = await program(COPY, {});
    const copyFrom = copying.at('from');
    /** 一份清單在顯示卡裡怎麼排 */
    const layItems = () => {
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SIZE * 4, i * 16);
        gl.vertexAttribDivisor(i, 1);
      }
    };
    const layCrack = () => {
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    };
    /** 試畫用：一個大小是零的東西，排法和真的一樣 */
    const dummy = (lay: () => void, draw: () => void) => () => {
      const [shape, buffer] = [gl.createVertexArray()!, gl.createBuffer()!];
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, SIZE * 4, gl.STATIC_DRAW);
      lay();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      draw();
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      gl.deleteVertexArray(shape);
      gl.deleteBuffer(buffer);
    };
    async function tailor(dress: Dress, gap = 40) {
      const next = await sew(gpu!, plate, dress, { table, now, paper, mark, ink });
      await gpu!.rehearse(
        gap,
        [next.items, toNow, dummy(layItems, () => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1))],
        [next.cracking, toNow, dummy(layCrack, () => gl.drawArrays(gl.POINTS, 0, 1))],
        [next.picking, toPick],
        [next.printing, null],
      );
      return next;
    }
    let look = await tailor(await dressing, rush ? 0 : 40);

    /** 一份待畫清單；先列的先畫，後面的疊在上面 */
    function list() {
      let data = new Float32Array(SIZE * 1024);
      let count = 0;
      let room = 0;
      const [shape, buffer] = [gl.createVertexArray()!, gl.createBuffer()!];
      later(() => { gl.deleteVertexArray(shape); gl.deleteBuffer(buffer); });
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      layItems();
      gl.bindVertexArray(null);
      return {
        clear() { count = 0; },
        add(x: number, y: number, reach: number, kind: number, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0) {
          if ((count + 1) * SIZE > data.length) {
            const more = new Float32Array(data.length * 2);
            more.set(data);
            data = more;
          }
          const at = count++ * SIZE;
          data[at] = x; data[at + 1] = y; data[at + 2] = reach; data[at + 3] = kind;
          data[at + 4] = a; data[at + 5] = b; data[at + 6] = c; data[at + 7] = d;
          data[at + 8] = e; data[at + 9] = f; data[at + 10] = g; data[at + 11] = h;
          data[at + 12] = i;
        },
        draw() {
          if (!count) return;
          gl.useProgram(look.items.made);
          gl.bindVertexArray(shape);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          if (room < data.length) gl.bufferData(gl.ARRAY_BUFFER, (room = data.length) * 4, gl.DYNAMIC_DRAW);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * SIZE);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
          gl.bindVertexArray(null);
        },
      };
    }
    const [quick, slow] = [list(), list()];
    let onto = quick;
    let settled = false;
    /** 每道裂縫的點只送一次；換了新的裂縫就把舊的丟掉 */
    const sent = new Map<Crack, { shape: WebGLVertexArrayObject; buffer: WebGLBuffer }>();
    const drop = ({ shape, buffer }: { shape: WebGLVertexArrayObject; buffer: WebGLBuffer }) => { gl.deleteVertexArray(shape); gl.deleteBuffer(buffer); };
    later(() => sent.forEach(drop));
    let tears: [crack: Crack, open: number, clock: number][] = [];
    function send(crack: Crack) {
      const made = { shape: gl.createVertexArray()!, buffer: gl.createBuffer()! };
      gl.bindVertexArray(made.shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, made.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, crack.pixels, gl.STATIC_DRAW);
      layCrack();
      sent.set(crack, made);
      return made;
    }

    const copy = (from: { unit: number }, to: WebGLFramebuffer) => {
      gl.disable(gl.BLEND);
      gl.useProgram(copying.made);
      gl.uniform1i(copyFrom, from.unit);
      fill(to);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    };
    const relabel = () => {
      const { scene, marks, markInks } = look;
      if (!scene.day) return;
      const code = (one: Mark | null | undefined) => (one ? max(0, LETTERS.indexOf(one[0])) : FREE);
      upload(marks, gl.RED, Uint8Array.from({ length: columns * rows }, (_, at) => code(scene.marks[at])));
      const inks = new Uint8Array(columns * rows * 4);
      scene.marks.forEach((one, at) => { if (one) inks.set(parse(one[1]), at * 4); });
      upload(markInks, gl.RGBA, inks);
    };
    relabel();
    if (gl.getError()) throw new Error('webgl');

    const nothing = new Uint8Array(0);
    const forge: Forge = {
      relabel,
      look,
      tailor,
      wear(next) {
        look = next;
        settled = false;
        forge.finish();
      },
      fresh() { quick.clear(); },
      slowly(draw) {
        slow.clear();
        tears = [];
        onto = slow;
        draw();
        onto = quick;
        settled = false;
      },
      blob(x, y, size, [r, g, b], alpha) {
        if (alpha > 0.01 && size > 0) onto.add(x, y, size, BLOB, r, g, b, alpha);
      },
      crack(...tear) { tears.push(tear); },
      glow(clock, beat) { onto.add(middle[0], middle[1], R * 0.66, GLOW, clock, beat); },
      rock({ side, size, seed, age }, x, y, alpha) { onto.add(x, y, size + 1, ROCK, size, seed, side, age, alpha); },
      burst([x, y], size, age, seed) { onto.add(x, y, size * 1.1, BURST, size, age, seed); },
      scorch(blast, earth) {
        const { at: [u, v], age, seed } = blast;
        const { size, shock, ball, scar, reach } = scorchSize(blast, R);
        onto.add(earth.x + u * R, earth.y + v * R, reach, SCORCH, u, v, age, seed, shock, ball, scar, earth.side, (ceil((0.29 * size + 0.03) * R) + 6) / R);
      },
      ship([x, y, c, s], zoom, fade) { onto.add(x, y, 20 * zoom + 2, SHIP, c, s, 20 * zoom, 9 * zoom, fade); },
      escape([x, y, c, s], long, wide) { onto.add(x, y, long + 4, ESCAPE, c, s, long, wide); },
      finish() {
        gl.viewport(0, 0, width, height);
        if (!settled) {
          settled = true;
          copy(look.base, toStill);
          const { far, strength, seed, clock: time } = look.crackAt;
          gl.useProgram(look.cracking.made);
          const kept = new Set<Crack>();
          for (const [crack, open, clock] of tears) {
            kept.add(crack);
            gl.bindVertexArray((sent.get(crack) ?? send(crack)).shape);
            gl.uniform1f(far, open * (crack.length + 0.2));
            gl.uniform1f(strength, Math.min(1, open * 5));
            gl.uniform1f(seed, crack.seed);
            gl.uniform1f(time, clock);
            gl.drawArrays(gl.POINTS, 0, crack.pixels.length / 4);
          }
          gl.bindVertexArray(null);
          for (const [crack, made] of sent) if (!kept.has(crack)) { drop(made); sent.delete(crack); }
          slow.draw();
        }
        copy(still, toNow);
        quick.draw();
        gl.disable(gl.BLEND);
        return nothing;
      },
      take(spelled) {
        gl.viewport(0, 0, columns, rows);
        gl.useProgram(look.picking.made);
        const places = new Int32Array(letters * 2).fill(-1);
        for (const { index, column, row } of spelled) places.set([column, row], index * 2);
        gl.uniform2iv(look.lettersAt, places);
        fill(toPick);
        gl.viewport(0, 0, pageW, pageH);
        gl.useProgram(look.printing.made);
        fill(null);
        return gpu.take();
      },
    };
    return forge;
  } catch (error) {
    refuse(error);
  }
}
