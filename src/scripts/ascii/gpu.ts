/**
 * 用顯示卡畫字元的共用零件：開畫布、放圖、編譯程式、把結果交出去。
 * 沒有顯示卡、或顯示卡中途不能用時 openGpu 會回傳 undefined，場景就換回用處理器畫。
 */
import type { Rgb } from './noise';

export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;
/** 蓋一張已經乘過透明度的圖，超出範圍就不蓋 */
export const LAY = `
vec3 lay(vec3 under, sampler2D sheet, ivec2 at) {
  if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, textureSize(sheet, 0)))) return under;
  vec4 over = texelFetch(sheet, at, 0);
  return under * (1. - over.a) + over.rgb;
}`;
const CORNERS = `${HEAD}
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }`;

/** 整個執行緒共用一張畫布；換深淺色或大小時只換裡面的東西 */
let shared: { canvas: OffscreenCanvas; gl: WebGL2RenderingContext } | undefined;
let refused = false;
let rubbish: (() => void)[] = [];
/** 第幾次開畫布；等編譯的時候可能又重開了，前一次就不用做完 */
let round = 0;
class Outdated extends Error {}

export type Gpu = NonNullable<ReturnType<typeof openGpu>>;
export interface Texture { unit: number; made: WebGLTexture; w: number; h: number }

export const unit = (colour: Rgb) => colour.map((v) => v / 255);

/** 之後都不再試顯示卡 */
export function refuse(error: unknown) {
  if (error instanceof Outdated) return;
  console.warn('改用處理器畫背景', error);
  refused = true;
}

/** largest 是會用到的最大一張圖的邊長 */
export function openGpu(width: number, height: number, largest: number) {
  if (refused) return;
  if (!shared) {
    const canvas = new OffscreenCanvas(1, 1);
    // 只有軟體模擬的顯示卡反而更慢，寧可不用
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true });
    if (!gl) {
      refused = true;
      return;
    }
    shared = { canvas, gl };
  }
  const { canvas, gl } = shared;
  if (Math.max(width, height, largest) > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) return;
  rubbish.forEach((clean) => clean());
  rubbish = [];
  const mine = ++round;
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  [canvas.width, canvas.height] = [width, height];
  gl.disable(gl.BLEND);
  gl.disable(gl.SCISSOR_TEST);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  let units = 0;
  /** 每張圖固定住在一個插槽，之後不用一直換 */
  function texture(w: number, h: number, format?: number, filter: number = gl.NEAREST): Texture {
    const slot = units++;
    const made = gl.createTexture()!;
    rubbish.push(() => gl.deleteTexture(made));
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    if (format) gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    return { unit: slot, made, w, h };
  }

  /** 讓別的事先做；回來時畫布已經重開過的話，就不用再做下去 */
  async function rest(time: number) {
    await new Promise((done) => setTimeout(done, time));
    if (mine !== round) throw new Outdated();
  }

  /** 先開始編、還沒要用的程式 */
  const early = new Map<string, WebGLProgram>();
  function compile(source: string, corners: string) {
    const made = gl.createProgram()!;
    rubbish.push(() => gl.deleteProgram(made));
    for (const [kind, code] of [[gl.VERTEX_SHADER, corners], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(made);
    return made;
  }

  return {
    gl,
    texture,
    /** 等一下會用到的程式一起先送去編，這邊繼續做別的。全部擠在一起會頓一下，所以只在還沒有別的場景在動時用 */
    ahead(...sources: [source: string, corners?: string][]) {
      for (const [source, corners = CORNERS] of sources) early.set(source + corners, compile(source, corners));
      gl.flush();
    },
    /** 把畫布變成圖，顏色先乘好透明度 */
    picture(from: OffscreenCanvas | ImageBitmap | ImageData) {
      const one = texture(from.width, from.height);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      return one;
    },
    upload({ unit: slot, w, h }: Texture, format: number, data: Float32Array | Uint8Array) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, data instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
    },
    /** 畫進這幾張圖 */
    frame(...onto: Texture[]) {
      const made = gl.createFramebuffer()!;
      rubbish.push(() => gl.deleteFramebuffer(made));
      gl.bindFramebuffer(gl.FRAMEBUFFER, made);
      onto.forEach((one, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, one.made, 0));
      gl.drawBuffers(onto.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer');
      return made;
    },
    /** slots 是程式裡每個圖的名字；corners 不給就是鋪滿整張。編譯要一點時間，等它在旁邊做完，整個瀏覽器才不會頓一下 */
    async program(source: string, slots: Record<string, Texture>, corners = CORNERS) {
      const made = early.get(source + corners) ?? compile(source, corners);
      early.delete(source + corners);
      while (parallel && !gl.isContextLost() && !gl.getProgramParameter(made, parallel.COMPLETION_STATUS_KHR)) {
        await rest(8);
      }
      if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made) ?? 'program');
      gl.useProgram(made);
      for (const [name, { unit: slot }] of Object.entries(slots)) gl.uniform1i(gl.getUniformLocation(made, name), slot);
      return { made, at: (name: string) => gl.getUniformLocation(made, name) };
    },
    /**
     * 顯示卡第一次用一支程式時還要準備一下，全部擠在同一格就會頓。
     * 所以先各試畫一個點，中間隔開 gap 毫秒；畫壞的地方下一格本來就會整張重畫。
     */
    async rehearse(gap: number, ...parts: [program: { made: WebGLProgram }, onto: WebGLFramebuffer | null, draw?: () => void][]) {
      for (const [{ made }, onto, draw] of parts) {
        await rest(gap);
        gl.viewport(0, 0, 1, 1);
        gl.useProgram(made);
        gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
        if (draw) draw();
        else gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.flush();
      }
    },
    /** 收掉時一起清理 */
    later: (clean: () => void) => { rubbish.push(clean); },
    /** 用現在的程式把 onto 整張畫滿 */
    fill(onto: WebGLFramebuffer | null) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    /** 每次都要先畫好再拿，拿走之後畫布就空了 */
    take(): ImageBitmap | undefined {
      if (!gl.isContextLost()) return canvas.transferToImageBitmap();
      // 顯示卡被收走了，之後都改用處理器
      refused = true;
      shared = undefined;
      rubbish = [];
    },
  };
}

/** 每個字先畫好排成一列，只取濃淡。瀏覽器畫亮字和暗字的粗細不一樣，所以要用接近的顏色畫 */
export function makeAtlas(glyphs: string[], [tw, th]: [number, number], font: string, colour: Rgb) {
  const sheet = new OffscreenCanvas(glyphs.length * tw, th);
  const pen = sheet.getContext('2d')!;
  pen.font = font;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = `rgb(${colour.join(' ')})`;
  glyphs.forEach((glyph, i) => {
    pen.save();
    pen.beginPath();
    pen.rect(i * tw, 0, tw, th);
    pen.clip();
    pen.fillText(glyph, (i + 0.5) * tw, th * 0.52);
    pen.restore();
  });
  return sheet;
}
