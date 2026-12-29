/**
 * 用顯示卡把墨和朱紅印成字。處理器只交出濃度圖，挑字、暈染、疊紙都在這裡一次做完。
 * 畫出來和 worker.ts 裡處理器的畫法一樣；沒有顯示卡、或顯示卡中途不能用時，就換回那一種。
 *
 * 分四步：每格量濃淡並挑字 → 暈開 → 收成一張小圖 → 墨順著紙紋滲開，再疊上字、紙、印章。
 */
import type { Rgb } from '../ascii/noise';
import { HEAD, LAY, makeAtlas, openGpu, refuse, unit } from '../ascii/gpu';
import { GLYPHS } from '../ascii/print';
import type { Stamp } from './fry';
import { GRAIN, SOAK } from './soak';

const { max } = Math;

export interface Sheet {
  columns: number; rows: number;
  /** 一格字的實際像素 */
  tile: [number, number];
  /** 一格分成幾點；朱紅和底下的影子各是另外的格數 */
  wide: number; high: number;
  /** 墨到朱紅分幾階、濃淡分幾階 */
  mixes: number; shades: number;
  /** 每個字在六個位置的濃淡 */
  shapes: number[][];
  font: string;
  sealAt: [number, number];
  /** 紙哪裡會吃墨，和墨最多往旁邊偏幾像素 */
  grain: Promise<ImageData>; stray: number;
  /** 其他圖裡最長的一邊 */
  longest: number;
}
/** 跟深淺色有關的東西，換色時整套換掉 */
export interface Dress {
  /** deep 是血裡面字元的顏色 */
  paper: Rgb; ink: Rgb; red: Rgb; deep: Rgb; wash: number;
  /** 墨到朱紅每一階的顏色 */
  colours: Rgb[];
  tooth: OffscreenCanvas | ImageBitmap; seal: OffscreenCanvas;
  /** 小魚的各種姿勢 */
  fry: OffscreenCanvas;
}
export interface Press {
  /** 把一套送進顯示卡，回傳「換上去」的動作 */
  tailor(dress: Dress): () => void;
  draw(ink: Float32Array, red: Float32Array, shadow: Float32Array): void; take(fish: Stamp[], dots: Float32Array): ImageBitmap | undefined;
}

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
  float under = texelFetch(shadow, cell, 0).r;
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

/** 把濃淡、暈開的墨、淡墨、朱紅收成一張小圖，最後一步放大來用 */
const GATHER = `${HEAD}
uniform sampler2D tone, soft;
out vec4 result;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  result = vec4(pow(texelFetch(tone, cell, 0).r, 2.), texelFetch(soft, cell, 0).rbg);
}`;

const printShader = (mixes: number, shades: number) => `${HEAD}
uniform sampler2D mark, base, atlas, tooth, seal, grain;
uniform vec3 paper, ink, red; uniform float wash, stray;
uniform ivec2 page, tile, sealAt; uniform vec3 colours[${mixes}];
out vec4 result;
${LAY}${SOAK}
void main() {
  ivec2 at = ivec2(int(gl_FragCoord.x), page.y - 1 - int(gl_FragCoord.y));
  vec3 fibre = texelFetch(grain, at & ${GRAIN - 1}, 0).rgb;
  vec2 off = (fibre.rg - .5) * stray;
  vec4 far = texture(base, (vec2(at) + .5 + off) / vec2(page));
  float core = texture(base, (vec2(at) + .5 + off * .3) / vec2(page)).r;
  vec3 colour = mix(mix(paper, ink, soak(core, far.g, far.b, fibre.b) * wash), red, min(.5, far.a * (.3 + .3 * fibre.b)));
  ivec2 cell = at / tile;
  ivec4 word = ivec4(texelFetch(mark, cell, 0) * 255. + .5);
  if (word.r > 0) {
    float cover = texelFetch(atlas, ivec2(word.r * tile.x + at.x % tile.x, at.y % tile.y), 0).a;
    colour = mix(colour, colours[word.b], cover * float(word.g) / ${shades}.);
  }
  colour = lay(colour, tooth, at);
  result = vec4(lay(colour, seal, at - sealAt), 1.);
}`;

/** 貼一尾小魚：從一列彎法裡挑一格，轉到要的方向 */
const SWIM = `${HEAD}
uniform sampler2D fry, tooth; uniform ivec2 page; uniform vec3 to, how; uniform float alpha;
out vec4 result;
void main() {
  vec2 at = vec2(gl_FragCoord.x, float(page.y) - gl_FragCoord.y), on = (at - to.xy) / to.z, size = vec2(textureSize(fry, 0));
  vec2 spot = vec2(how.x * on.x + how.y * on.y, how.x * on.y - how.y * on.x) + .5;
  if (any(lessThan(spot, vec2(.01))) || any(greaterThan(spot, vec2(.99)))) discard;
  vec4 fish = texture(fry, vec2((how.z + spot.x) * size.y / size.x, spot.y)) * alpha, over = texelFetch(tooth, ivec2(at), 0);
  result = vec4(fish.rgb * (1. - over.a) + over.rgb * fish.a, fish.a);
}`;

/** 朱砂的色粉：很多又小又淡的圓點，疊起來才濃 */
const BEAD = `${HEAD}
uniform vec2 page;
layout(location = 0) in vec4 dot_;
flat out float wide, faint;
void main() {
  wide = dot_.z; faint = dot_.w;
  gl_PointSize = 4. * wide;
  gl_Position = vec4(dot_.x / page.x * 2. - 1., 1. - dot_.y / page.y * 2., 0., 1.);
}`;
const THREAD = `${HEAD}
uniform sampler2D tooth, mark, atlas; uniform vec3 red, deep; uniform int high; uniform ivec2 tile;
flat in float wide, faint;
out vec4 result;
void main() {
  float far = length(gl_PointCoord - .5) * 4.;
  if (far > 2.) discard;
  float cover = faint * exp(-far * far * 1.6);
  ivec2 at = ivec2(int(gl_FragCoord.x), high - 1 - int(gl_FragCoord.y));
  // 字元的地方墨比較濃，血裡面才看得到字
  ivec4 word = ivec4(texelFetch(mark, at / tile, 0) * 255. + .5);
  float glyph = word.r > 0 && word.b > 0 ? texelFetch(atlas, ivec2(word.r * tile.x + at.x % tile.x, at.y % tile.y), 0).a : 0.;
  cover = min(1., cover * mix(.55, 2.2, glyph));
  vec4 over = texelFetch(tooth, at, 0);
  result = vec4(mix(red, deep, glyph) * (1. - over.a) + over.rgb, 1.) * cover;
}`;

export async function makePress(sheet: Sheet, dressing: Promise<Dress>, rush: boolean): Promise<Press | undefined> {
  const { columns, rows, tile: [tw, th], wide, high, mixes, shades, shapes } = sheet;
  const [pageW, pageH] = [columns * tw, rows * th];
  const gpu = openGpu(pageW, pageH, max(wide, high, GLYPHS.length * tw, sheet.longest));
  if (!gpu) return;
  const { gl, texture, picture, frame, program, upload, fill } = gpu;

  try {
    const [inkMap, redMap, shadowMap] = ([[wide, high], [wide / 2, high / 2], [columns, rows]] as const).map(([w, h]) => texture(w, h, gl.R32F));
    const [tone, mark, spare, soft] = Array.from({ length: 4 }, () => texture(columns, rows, gl.RGBA8));
    const base = texture(columns, rows, gl.RGBA8, gl.LINEAR);
    const [toPick, toSpare, toSoft, toBase] = [frame(tone, mark), frame(spare), frame(soft), frame(base)];

    const sources = [pickShader(GLYPHS.length, mixes, shades), BLUR, GATHER, printShader(mixes, shades), SWIM];
    if (rush) gpu.ahead(...sources.map((source): [string] => [source]), [THREAD, BEAD]);
    const picking = await program(sources[0], { ink: inkMap, red: redMap, shadow: shadowMap });
    gl.uniform3fv(picking.at('shapes'), shapes.flat());
    const blurring = await program(BLUR, {});
    const gathering = await program(GATHER, { tone, soft });
    const grain = await sheet.grain;
    const printing = await program(sources[3], { mark, base, grain: picture(grain) });
    gl.uniform1f(printing.at('stray'), sheet.stray);
    gl.uniform2i(printing.at('page'), pageW, pageH);
    gl.uniform2i(printing.at('tile'), tw, th);
    gl.uniform2i(printing.at('sealAt'), ...sheet.sealAt);
    const swimming = await program(SWIM, {});
    gl.uniform2i(swimming.at('page'), pageW, pageH);
    const [put, how, faint] = ['to', 'how', 'alpha'].map(swimming.at);
    const threading = await program(THREAD, { mark }, BEAD);
    gl.uniform2i(threading.at('tile'), tw, th);
    gl.uniform2f(threading.at('page'), pageW, pageH);
    gl.uniform1i(threading.at('high'), pageH);
    const [beads, strip] = [gl.createBuffer()!, gl.createVertexArray()!];
    gpu.later(() => {
      gl.deleteBuffer(beads);
      gl.deleteVertexArray(strip);
    });
    gl.bindVertexArray(strip);
    gl.bindBuffer(gl.ARRAY_BUFFER, beads);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const [from, way, reach] = ['from', 'way', 'reach'].map(blurring.at);

    const tailor = (dress: Dress) => {
      const sheets = { atlas: picture(makeAtlas(GLYPHS, [tw, th], sheet.font, dress.ink)), tooth: picture(dress.tooth), seal: picture(dress.seal) };
      const fry = picture(dress.fry);
      for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
      return () => {
        gl.useProgram(printing.made);
        for (const name of ['paper', 'ink', 'red'] as const) gl.uniform3fv(printing.at(name), unit(dress[name]));
        gl.uniform1f(printing.at('wash'), dress.wash);
        gl.uniform3fv(printing.at('colours'), dress.colours.flatMap(unit));
        for (const [name, { unit: slot }] of Object.entries(sheets)) gl.uniform1i(printing.at(name), slot);
        gl.useProgram(swimming.made);
        gl.uniform1i(swimming.at('tooth'), sheets.tooth.unit);
        gl.uniform1i(swimming.at('fry'), fry.unit);
        gl.useProgram(threading.made);
        gl.uniform1i(threading.at('tooth'), sheets.tooth.unit);
        gl.uniform1i(threading.at('atlas'), sheets.atlas.unit);
        gl.uniform3fv(threading.at('red'), unit(dress.red));
        gl.uniform3fv(threading.at('deep'), unit(dress.deep));
      };
    };
    tailor(await dressing)();
    await gpu.rehearse(rush ? 0 : 40, [picking, toPick], [blurring, toSpare], [gathering, toBase], [printing, null], [swimming, null], [threading, null]);
    if (gl.getError()) throw new Error('webgl');
    return {
      tailor,
      draw(ink, red, shadow) {
        upload(inkMap, gl.RED, ink);
        upload(redMap, gl.RED, red);
        upload(shadowMap, gl.RED, shadow);
      },
      take(fish, dots) {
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
        gl.useProgram(gathering.made);
        fill(toBase);
        gl.viewport(0, 0, pageW, pageH);
        gl.useProgram(printing.made);
        fill(null);
        if (fish.length) {
          gl.useProgram(swimming.made);
          gl.enable(gl.BLEND);
          for (const { bend, to, angle, alpha } of fish) {
            const [left, top, size] = [Math.floor(to[0] - to[2] / 2), Math.floor(to[1] - to[2] / 2), Math.ceil(to[2]) + 1];
            gl.uniform3f(put, ...to);
            gl.uniform3f(how, Math.cos(angle), Math.sin(angle), bend);
            gl.uniform1f(faint, alpha);
            gl.viewport(left, pageH - top - size, size, size);
            fill(null);
          }
          gl.disable(gl.BLEND);
        }
        if (dots.length) {
          gl.useProgram(threading.made);
          gl.viewport(0, 0, pageW, pageH);
          gl.enable(gl.BLEND);
          gl.bindVertexArray(strip);
          gl.bindBuffer(gl.ARRAY_BUFFER, beads);
          gl.bufferData(gl.ARRAY_BUFFER, dots, gl.STREAM_DRAW);
          gl.drawArrays(gl.POINTS, 0, dots.length / 4);
          gl.bindVertexArray(null);
          gl.disable(gl.BLEND);
        }
        return gpu.take();
      },
    };
  } catch (error) {
    refuse(error);
  }
}
