/**
 * 用顯示卡把墨和朱紅印成字。處理器只交出濃度圖，挑字、暈染、疊紙都在這裡一次做完。
 * 畫出來和 worker.ts 裡處理器的畫法一樣；沒有顯示卡、或顯示卡中途不能用時，就換回那一種。
 *
 * 分四步：每格量濃淡並挑字 → 暈開 → 算出底色 → 底色、字、紙、印章疊成一張。
 */
import type { Rgb } from '../ascii/noise';
import { HEAD, LAY, makeAtlas, openGpu, refuse, unit } from '../ascii/gpu';
import { GLYPHS } from '../ascii/print';

const { max } = Math;

export interface Sheet {
  columns: number; rows: number;
  /** 一格字的實際像素 */
  tile: [number, number];
  /** 一格分成幾點；朱紅和底下的影子各是另外的格數 */
  wide: number; high: number;
  paper: Rgb; ink: Rgb; red: Rgb; wash: number;
  /** 墨到朱紅每一階的顏色 */
  colours: Rgb[]; shades: number;
  /** 每個字在六個位置的濃淡 */
  shapes: number[][];
  font: string;
  tooth: OffscreenCanvas; seal: OffscreenCanvas; sealAt: [number, number];
}
export interface Press { draw(ink: Float32Array, red: Float32Array, shadow: Float32Array): void; take(): ImageBitmap | undefined }

/** 和處理器那邊同一套規則：六個位置的濃淡拉開對比，找最像的字 */
const pickShader = (glyphs: number, mixes: number, shades: number) => `${HEAD}
uniform sampler2D ink, red, shadow;
uniform vec3 shapes[${glyphs * 2}];
layout(location = 0) out vec4 tone;
layout(location = 1) out vec4 mark;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float parts[6], reds[6];
  float dark = 0., blood = 0., sum = 0., bloodSum = 0., peak = 0.;
  for (int k = 0; k < 6; k++) {
    ivec2 half_ = cell * ivec2(2, 3) + ivec2(k & 1, k >> 1);
    ivec2 at = half_ * 2;
    vec4 v = vec4(texelFetch(ink, at, 0).r, texelFetch(ink, at + ivec2(1, 0), 0).r, texelFetch(ink, at + ivec2(0, 1), 0).r, texelFetch(ink, at + ivec2(1, 1), 0).r);
    peak = max(peak, max(max(v.x, v.y), max(v.z, v.w)));
    parts[k] = dot(v, vec4(.25));
    reds[k] = texelFetch(red, half_, 0).r;
    dark = max(dark, parts[k]); sum += parts[k];
    blood = max(blood, reds[k]); bloodSum += reds[k];
  }
  float under = texelFetch(shadow, cell, 0).r * 4.;
  mark = vec4(0.);
  if (peak <= .05 && blood == 0.) { tone = vec4(0., 0., under, 1.); return; }
  tone = vec4(sum / 6., bloodSum / 6., under, 1.);
  float mixed = blood > .05 ? floor(blood / (blood + dark * .7) * ${mixes - 1}. + .5) : 0.;
  float most = mixed > 0. ? max(dark, blood) : dark;
  if (most <= .07) return;
  float strength = pow(min(1., most * 1.08), 1.35);
  for (int k = 0; k < 6; k++) {
    float v = (mixed > 0. ? max(parts[k], reds[k]) : parts[k]) / most;
    parts[k] = (floor(min(1., v * sqrt(v) * strength) * 11.99) + .5) / 12.;
  }
  vec3 a = vec3(parts[0], parts[1], parts[2]), b = vec3(parts[3], parts[4], parts[5]);
  float least = 1e9; int best = 1;
  for (int i = 0; i < ${glyphs}; i++) {
    vec3 p = shapes[i * 2] - a, q = shapes[i * 2 + 1] - b;
    float miss = dot(p, p) + dot(q, q);
    if (miss < least) { least = miss; best = i; }
  }
  mark = vec4(float(max(best, 1)), min(${shades}., ceil(most * 1.05 * ${shades}.)), mixed, 0.) / 255.;
}`;

/** 墨、朱紅、影子各暈各的寬度，一次算完 */
const BLUR = `${HEAD}
uniform sampler2D from; uniform ivec2 way; uniform ivec3 reach;
out vec4 result;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy), last = textureSize(from, 0) - 1;
  vec3 sum = vec3(0.);
  for (int i = -4; i <= 4; i++) {
    vec3 on = vec3(lessThanEqual(ivec3(abs(i)), reach));
    sum += on * texelFetch(from, clamp(cell + way * i, ivec2(0), last), 0).rgb;
  }
  result = vec4(sum / vec3(reach * 2 + 1), 1.);
}`;

const WASH = `${HEAD}
uniform sampler2D tone, soft; uniform vec3 paper, ink, red; uniform float wash;
out vec4 result;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float here = texelFetch(tone, cell, 0).r;
  vec3 far = texelFetch(soft, cell, 0).rgb;
  float v = min(.62, (pow(here, 1.6) * .4 + far.r * .12 + far.b / 4.) * wash);
  result = vec4(mix(mix(paper, ink, v), red, min(.5, far.g * .42)), 1.);
}`;

const printShader = (mixes: number, shades: number) => `${HEAD}
uniform sampler2D mark, base, atlas, tooth, seal;
uniform ivec2 page, tile, sealAt; uniform vec3 colours[${mixes}];
out vec4 result;
${LAY}
void main() {
  ivec2 at = ivec2(int(gl_FragCoord.x), page.y - 1 - int(gl_FragCoord.y));
  vec3 colour = texture(base, (vec2(at) + .5) / vec2(page)).rgb;
  ivec2 cell = at / tile;
  ivec4 word = ivec4(texelFetch(mark, cell, 0) * 255. + .5);
  if (word.r > 0) {
    float cover = texelFetch(atlas, ivec2(word.r * tile.x + at.x % tile.x, at.y % tile.y), 0).a;
    colour = mix(colour, colours[word.b], cover * float(word.g) / ${shades}.);
  }
  colour = lay(colour, tooth, at);
  result = vec4(lay(colour, seal, at - sealAt), 1.);
}`;

export async function makePress(sheet: Sheet): Promise<Press | undefined> {
  const { columns, rows, tile: [tw, th], wide, high, colours, shades, shapes } = sheet;
  const [pageW, pageH] = [columns * tw, rows * th];
  const gpu = openGpu(pageW, pageH, max(wide, high, GLYPHS.length * tw));
  if (!gpu) return;
  const { gl, texture, picture, frame, program, upload, fill } = gpu;

  try {
    const [inkMap, redMap, shadowMap] = ([[wide, high], [wide / 2, high / 2], [columns, rows]] as const).map(([w, h]) => texture(w, h, gl.R32F));
    const [tone, mark, spare, soft] = Array.from({ length: 4 }, () => texture(columns, rows, gl.RGBA8));
    const base = texture(columns, rows, gl.RGBA8, gl.LINEAR);
    const [atlas, tooth, seal] = [makeAtlas(GLYPHS, [tw, th], sheet.font, sheet.ink), sheet.tooth, sheet.seal].map(picture);
    const [toPick, toSpare, toSoft, toBase] = [frame(tone, mark), frame(spare), frame(soft), frame(base)];

    const picking = await program(pickShader(GLYPHS.length, colours.length, shades), { ink: inkMap, red: redMap, shadow: shadowMap });
    gl.uniform3fv(picking.at('shapes'), shapes.flat());
    const blurring = await program(BLUR, {});
    const washing = await program(WASH, { tone, soft });
    for (const name of ['paper', 'ink', 'red'] as const) gl.uniform3fv(washing.at(name), unit(sheet[name]));
    gl.uniform1f(washing.at('wash'), sheet.wash);
    const printing = await program(printShader(colours.length, shades), { mark, base, atlas, tooth, seal });
    gl.uniform2i(printing.at('page'), pageW, pageH);
    gl.uniform2i(printing.at('tile'), tw, th);
    gl.uniform2i(printing.at('sealAt'), ...sheet.sealAt);
    gl.uniform3fv(printing.at('colours'), colours.flatMap(unit));
    const [from, way, reach] = ['from', 'way', 'reach'].map(blurring.at);

    if (gl.getError()) throw new Error('webgl');
    return {
      draw(ink, red, shadow) {
        upload(inkMap, gl.RED, ink);
        upload(redMap, gl.RED, red);
        upload(shadowMap, gl.RED, shadow);
      },
      take() {
        gl.viewport(0, 0, columns, rows);
        gl.useProgram(picking.made);
        fill(toPick);
        gl.useProgram(blurring.made);
        // 墨暈兩次，朱紅一次，影子兩次；每次先橫後直
        for (const [source, x, y] of [[tone, [4, 2, 3], [2, 1, 2]], [soft, [3, 0, 2], [2, 0, 1]]] as const) {
          gl.uniform1i(from, source.unit);
          gl.uniform2i(way, 1, 0);
          gl.uniform3iv(reach, x);
          fill(toSpare);
          gl.uniform1i(from, spare.unit);
          gl.uniform2i(way, 0, 1);
          gl.uniform3iv(reach, y);
          fill(toSoft);
        }
        gl.useProgram(washing.made);
        fill(toBase);
        gl.viewport(0, 0, pageW, pageH);
        gl.useProgram(printing.made);
        fill(null);
        return gpu.take();
      },
    };
  } catch (error) {
    refuse(error);
  }
}
