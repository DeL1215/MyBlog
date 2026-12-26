/**
 * 首頁作品輪播：每隔幾秒往下一件，首尾相接，一直往同一個方向滑。
 * 滑鼠或焦點停在上面時先不動，自己操作過就不再自動播放。
 */
const WAIT = 6000;

export function startReel(section: HTMLElement) {
  const reel = section.querySelector<HTMLElement>('.reel');
  const buttons = section.querySelector<HTMLElement>('.steps');
  if (!reel || !buttons) return;

  const items = [...reel.children] as HTMLElement[];
  const count = items.length;
  if (count < 2) return;

  // 前後各接一份一樣的作品。滑進複製的那一份後，悄悄移回原本的位置，看起來就沒有盡頭
  const copy = () => items.map((item) => {
    const clone = item.cloneNode(true) as HTMLElement;
    clone.setAttribute('aria-hidden', 'true');
    clone.querySelectorAll('a').forEach((link) => { link.tabIndex = -1; });
    return clone;
  });
  const before = copy();
  const after = copy();
  reel.prepend(...before);
  reel.append(...after);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let auto = true;
  let hover = false;
  let visible = false;
  let width = 0;
  let index = 0;
  let settle = 0;

  const jump = (left: number) => reel.scrollTo({ left, behavior: 'instant' });

  // 移回中間那一份，畫面看起來不變
  const recenter = () => {
    const now = Math.round(reel.scrollLeft / width);
    const shift = now < count ? count : now >= count * 2 ? -count : 0;
    if (shift) jump(reel.scrollLeft + shift * width);
    return shift;
  };

  const step = (direction: number) => {
    index += recenter() + direction;
    reel.scrollTo({ left: index * width, behavior: still.matches ? 'instant' : 'smooth' });
  };

  reel.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      if (buttons.hidden) return;
      recenter();
      index = Math.round(reel.scrollLeft / width);
    }, 140);
  }, { passive: true });

  // 全部放得下就不需要輪播；視窗大小改變時停在同一件作品
  const fit = () => {
    const gap = parseFloat(getComputedStyle(reel).columnGap) || 0;
    width = items[0].getBoundingClientRect().width + gap;
    const fits = count * width - gap <= reel.clientWidth + 4;
    for (const clone of [...before, ...after]) clone.style.display = fits ? 'none' : '';
    if (buttons.hidden !== fits || !index) index = fits ? 0 : count;
    buttons.hidden = fits;
    jump(index * width);
  };
  new ResizeObserver(fit).observe(reel);
  fit();

  buttons.querySelectorAll('button').forEach((button, order) => {
    button.addEventListener('click', () => { auto = false; step(order ? 1 : -1); });
  });
  for (const type of ['touchstart', 'wheel'] as const) {
    reel.addEventListener(type, (event) => {
      if (event instanceof WheelEvent && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      auto = false;
    }, { passive: true });
  }
  section.addEventListener('pointerenter', (event) => { hover = event.pointerType === 'mouse'; });
  section.addEventListener('pointerleave', () => { hover = false; });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }, { threshold: 0.4 }).observe(section);

  setInterval(() => {
    if (auto && visible && !hover && !buttons.hidden && !still.matches && !document.hidden && !section.matches(':has(:focus-visible)')) step(1);
  }, WAIT);
}
