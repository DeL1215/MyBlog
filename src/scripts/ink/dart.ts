/**
 * 丟下水的小魚怎麼游：先順著衝勁往前滑，浮上來就嚇得亂竄，慢慢才定下來一甩一滑地游；鯊魚靠近又會慌起來。
 * 每次都是先彎身轉頭、再甩尾衝出去，所以不會橫著平移。
 */
import { clamp, smooth } from '../ascii/noise';

const { atan2, cos, exp, hypot, PI, random, sin } = Math;

export interface Dart {
  x: number; y: number;
  angle: number; speed: number;
  /** 每秒轉多少弧度 */
  turn: number;
  /** 想往哪個方向、多久以後再想一次 */
  wish: number; hold: number;
  /** 多用力甩尾，0 是滑行 */
  effort: number;
  beat: number;
  /** 多慌，0 到 1 */
  fear: number;
  age: number;
}
export interface Hunter { x: number; y: number; reach: number }

export const newDart = (x: number, y: number, angle: number, age: number): Dart => ({ x, y, angle, speed: 0, turn: 0, wish: angle, hold: 0.42, effort: 0, beat: random() * 6, fear: 1, age });

export function dart(fish: Dart, dt: number, size: number, hunters: Hunter[], width: number, height: number) {
  // 最近的那頭鯊魚
  let [near, fromX, fromY] = [0, 0, 0];
  for (const { x, y, reach } of hunters) {
    const fear = 1 - smooth(0.35, 1, hypot(fish.x - x, fish.y - y) / reach);
    if (fear > near) [near, fromX, fromY] = [fear, x, y];
  }
  // 剛落水最慌，三秒左右才定下來
  const wanted = Math.max(near, 1 - smooth(1.1, 3.4, fish.age));
  fish.fear += (wanted - fish.fear) * (1 - exp(-dt * (wanted > fish.fear ? 9 : 1.6)));
  const { fear } = fish;
  // 一直逃會累，越後面衝得越短
  const tired = 1 - 0.75 * smooth(2, 5.5, fish.age);

  fish.hold -= dt;
  if (fish.hold <= 0) {
    const side = random() < 0.5 ? -1 : 1;
    const panic = fear > 0.2;
    if (near > 0.1) fish.wish = atan2(fish.y - fromY, fish.x - fromX) + side * (0.3 + 0.8 * random());
    else fish.wish = fish.angle + side * (panic ? 0.7 + 1.5 * random() : 0.15 + 0.6 * random());
    // 快出畫面就往裡面轉
    const edge = 70 * size;
    if (fish.x < edge || fish.y < edge || fish.x > width - edge || fish.y > height - edge) fish.wish = atan2(height / 2 - fish.y, width / 2 - fish.x) + side * 0.5 * random();
    fish.hold = panic ? 0.2 + 0.34 * random() : 0.8 + 1.1 * random();
    fish.effort = panic ? 1 : 0.45;
    fish.speed += (panic ? (110 + 130 * random()) * fear * tired : 34 + 22 * random()) * size;
  }
  const off = atan2(sin(fish.wish - fish.angle), cos(fish.wish - fish.angle));
  const quick = 2.4 + 10 * fear;
  fish.turn += (clamp(off * 9, -quick, quick) - fish.turn) * (1 - exp(-dt * (6 + 14 * fear)));
  fish.angle = (fish.angle + fish.turn * dt) % (2 * PI);
  fish.effort *= exp(-dt * 2.4);
  fish.beat += dt * (4 + 32 * fish.effort);
  fish.speed = Math.min(300 * size, fish.speed) * exp(-dt * 2.3);
  const speed = fish.speed + 9 * size;
  fish.x = clamp(fish.x + cos(fish.angle) * speed * dt, 0, width);
  fish.y = clamp(fish.y + sin(fish.angle) * speed * dt, 0, height);
}

/** 身體現在彎多少，-1 到 1：甩尾，加上轉彎時整條彎過去 */
export const bend = ({ beat, effort, turn }: Dart) => sin(beat) * (0.14 + 0.5 * effort) + clamp(turn * 0.075, -0.75, 0.75);
