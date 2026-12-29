/**
 * 建置完以後，把中文字型縮到只剩網站真的用到的字，寫新文章也會自動補上。
 * 平常開發時還是用 @fontsource 的完整字型，不經過這裡。
 *
 * 每種字型分兩份：先下載一定會用到的（黑體看首頁，明體看標題），其他頁面才出現的字放第二份，用到才下載。
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { create } from 'fontkitten';
import subsetFont from 'subset-font';

const FAMILIES = [
  { family: 'Chocolate Classical Sans', name: 'chocolate-classical-sans', weight: 400, first: (page, home) => (home ? page : '') },
  // 用明體的地方：標題、粗體、作品名稱、名次
  { family: 'Noto Serif TC', name: 'noto-serif-tc', weight: 700, first: (page) => [...page.matchAll(/<(h[1-3]|strong)\b[^>]*>(.*?)<\/\1>|<(\w+)[^>]*class="(?:name|rank|level)[" ][^>]*>(.*?)<\/\3>/gs)].map((hit) => hit[2] ?? hit[4]).join('') },
];
const ASCII = Array.from({ length: 95 }, (_, n) => String.fromCharCode(32 + n)).join('');

const decode = (html) => html.replace(/&#x([\da-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const points = (text) => new Set([...text].map((one) => one.codePointAt(0)).filter((point) => point >= 32));
/** 這個字型檔裡有哪些字 */
const inside = (font) => new Set(create(font).characterSet);
/** 連號的寫成一段 */
const rangeOf = (list) => {
  const runs = [];
  for (const point of [...list].sort((a, b) => a - b)) {
    if (runs.length && runs.at(-1)[1] === point - 1) runs.at(-1)[1] = point;
    else runs.push([point, point]);
  }
  return runs.map(([from, to]) => `U+${from.toString(16)}${to > from ? `-${to.toString(16)}` : ''}`).join(',');
};

/** @fontsource 把字型切成一百多份。照瀏覽器的規則，找出每個字現在是哪一份畫的 */
async function slicesOf({ name, weight }) {
  const folder = new URL(`../node_modules/@fontsource/${name}/`, import.meta.url);
  const css = await readFile(new URL(`${weight}.css`, folder), 'utf8');
  const slices = [...css.matchAll(/@font-face\s*{(.*?)}/gs)].map(([, face]) => ({
    file: face.match(/files\/([^)"']+\.woff2)/)[1],
    ranges: face.match(/unicode-range:\s*([^;]+)/)[1].split(',').map((part) => part.trim().slice(2).split('-').map((hex) => parseInt(hex, 16))),
  }));
  // 後面寫的優先
  slices.reverse();
  const whole = `${name}-chinese-traditional-${weight}-normal.woff2`;
  const held = inside(await readFile(new URL(`files/${whole}`, folder)));
  return {
    folder,
    /** 編了號的那些大多也在 whole 裡，改從 whole 拿，才能縮成一個檔案；whole 沒有英文和一些標點，那些照舊 */
    source(point) {
      const slice = slices.find(({ ranges }) => ranges.some(([from, to = from]) => point >= from && point <= to));
      return slice && (/-\d+\.woff2$/.test(slice.file) && held.has(point) ? whole : slice.file);
    },
  };
}

async function build(dir, log) {
  const files = (await readdir(dir, { recursive: true })).map((file) => file.replaceAll('\\', '/'));
  const read = (file) => readFile(dir + file, 'utf8');
  const pages = await Promise.all(files.filter((file) => file.endsWith('.html')).map(async (file) => ({ file, html: await read(file) })));
  // 按鈕的字有些是程式換上去的
  const scripts = (await Promise.all(files.filter((file) => file.endsWith('.js')).map(read))).join('').replace(/[^\u2000-\uffff]/g, '');
  const all = points(ASCII + scripts + pages.map(({ html }) => decode(html)).join(''));

  const faces = [];
  const preload = [];
  let total = 0;
  await mkdir(`${dir}_astro`, { recursive: true });
  for (const one of FAMILIES) {
    const { folder, source } = await slicesOf(one);
    const first = points(ASCII + pages.map(({ file, html }) => one.first(decode(html), file === 'index.html').replace(/<[^>]*>/g, '')).join(''));
    /** 哪一份、從哪個檔案來 → 有哪些字 */
    const groups = new Map();
    for (const point of all) {
      const file = source(point);
      if (!file) continue;
      const key = `${first.has(point) ? 0 : 1} ${file}`;
      groups.set(key, [...(groups.get(key) ?? []), point]);
    }
    for (const [key, list] of [...groups].sort()) {
      const [tier, file] = key.split(' ');
      const font = await subsetFont(await readFile(new URL(`files/${file}`, folder)), String.fromCodePoint(...list), { targetFormat: 'woff2' });
      const got = inside(font);
      const lost = list.filter((point) => !got.has(point) && point !== 0xfeff);
      if (lost.length) throw new Error(`slim-fonts：${file} 少了 ${String.fromCodePoint(...lost)}`);
      const url = `_astro/${one.name}.${createHash('sha256').update(font).digest('hex').slice(0, 8)}.woff2`;
      await writeFile(dir + url, font);
      total += font.length;
      faces.push({ ...one, url, range: rangeOf(list) });
      if (tier === '0' && list.length > 20) preload.push(url);
    }
  }

  // 拿掉原本那兩百多段字型清單和檔案
  let removed = 0;
  let base = '';
  for (const file of files.filter((file) => file.endsWith('.css'))) {
    const css = await read(file);
    const slim = css.replace(/@font-face\s*{[^}]*}/g, (face) => {
      if (!FAMILIES.some(({ family }) => face.includes(family))) return face;
      removed++;
      base ||= face.match(/url\(["']?([^)"']*)_astro\//)?.[1] ?? '';
      return '';
    });
    if (slim !== css) await writeFile(dir + file, slim);
  }
  if (!removed || !base) throw new Error('slim-fonts：CSS 裡找不到原本的字型，可能是 @fontsource 或建置方式變了');
  for (const file of files) if (FAMILIES.some(({ name }) => file.startsWith(`_astro/${name}-`)) && existsSync(dir + file)) await rm(dir + file);

  const head = preload.map((url) => `<link rel="preload" href="${base}${url}" as="font" type="font/woff2" crossorigin>`).join('')
    + `<style>${faces.map(({ family, weight, url, range }) => `@font-face{font-family:'${family}';font-weight:${weight};font-display:swap;src:url(${base}${url}) format('woff2');unicode-range:${range}}`).join('')}</style>`;
  for (const { file, html } of pages) if (html.includes('rel="stylesheet"')) await writeFile(dir + file, html.replace(/<link rel="stylesheet"/, `${head}$&`));
  log.info(`${all.size} 個字，${faces.length} 個檔案共 ${Math.round(total / 1024)} KB`);
}

export default function slimFonts() {
  return {
    name: 'slim-fonts',
    hooks: { 'astro:build:done': ({ dir, logger }) => build(fileURLToPath(dir).replaceAll('\\', '/'), logger) },
  };
}
