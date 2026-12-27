/**
 * 首頁作品：從最新的開始，按箭頭或左右滑看其他的，首尾相接。不會自己播放，讀到一半才不會被換走。
 */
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

  // 全部放得下就不需要箭頭；視窗大小改變時停在同一件作品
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
    button.addEventListener('click', () => step(order ? 1 : -1));
  });
}
