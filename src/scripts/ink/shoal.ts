/**
 * 成群小魚怎麼游：沒有固定隊形，每一尾只看身邊幾尾——太近就讓開、跟著同一個方向、別離群。
 * 甩幾下尾巴衝一段再滑一段；要轉彎得先轉頭，不會橫著平移。鯊魚靠近就各自閃開，過了再聚回來。
 */
import { clamp, noise, smooth, speckle } from '../ascii/noise';

const { atan2, cos, exp, hypot, max, min, PI, sin } = Math;

export interface Minnow {
  x: number; y: number;
  angle: number; speed: number;
  /** 每秒轉多少弧度 */
  turn: number;
  /** 多用力甩尾，0 是滑行 */
  effort: number;
  beat: number;
  /** 還要甩多久；負的是正在滑行 */
  kick: number;
  long: number;
  seed: number;
}
interface Threat { x: number; y: number; reach: number }

/** 從畫面外排好一小群；route 是牠們大致要走的線 */
export function makeShoal(count: number, scale: number, body: number, way: number, from: number, route: (x: number) => number, seed: number): Minnow[] {
  // 魚多就排得長、排得寬一點
  const room = Math.sqrt(count / 11);
  return Array.from({ length: count }, (_, n) => {
    const luck = (k: number) => speckle(seed * 31 + n, 90 + k);
    // 前後拉長、兩頭收尖的一群
    const along = (n + luck(0)) / count - 0.5;
    const x = from - way * (along + 0.5) * 210 * scale * room;
    return {
      x, y: route(from) + (luck(1) - 0.5) * 120 * scale * room * (1 - 2.6 * along * along),
      angle: way > 0 ? 0 : PI, speed: 70 * scale, turn: 0, effort: 0, beat: luck(2) * 6, kick: luck(3) * 0.6 - 0.4,
      long: body * (0.62 + 0.62 * luck(4) ** 1.4), seed: seed * 7 + n * 3.7,
    };
  });
}

export function swimShoal(shoal: Minnow[], seconds: number, time: number, scale: number, way: number, route: (x: number) => number, threats: Threat[]) {
  const steps = max(1, Math.ceil(seconds / 0.034));
  for (let k = 0; k < steps; k++) step(shoal, seconds / steps, time, scale, way, route, threats);
}

function step(shoal: Minnow[], dt: number, time: number, scale: number, way: number, route: (x: number) => number, threats: Threat[]) {
  const cruise = 74 * scale;
  let [middle, level] = [0, 0];
  for (const { x, y } of shoal) {
    middle += x / shoal.length;
    level += y / shoal.length;
  }
  for (const fish of shoal) {
    // 往前方那條線游，每尾有自己一點點主意
    const ahead = fish.x + way * 170 * scale;
    let dx = way;
    let dy = clamp((route(ahead) - fish.y) / (170 * scale), -0.8, 0.8) * 0.7 + (noise(time * 0.35, fish.seed, 2.7) - 0.5) * 0.9;
    // 前面太近就放慢、後面太近就快一點
    let room = 0;
    let [alongX, alongY, nearX, nearY, weight] = [0, 0, 0, 0, 0];
    for (const other of shoal) {
      if (other === fish) continue;
      const [ox, oy] = [other.x - fish.x, other.y - fish.y];
      const far = hypot(ox, oy) || 1;
      if (far > 130 * scale) continue;
      const w = 1 - far / (130 * scale);
      alongX += cos(other.angle) * w;
      alongY += sin(other.angle) * w;
      nearX += ox * w;
      nearY += oy * w;
      weight += w;
      const tight = max(0, 1 - far / (52 * scale));
      room -= ((ox * cos(fish.angle) + oy * sin(fish.angle)) / far) * tight;
      dx -= (ox / far) * tight * 3;
      dy -= (oy / far) * tight * 3;
    }
    if (weight) {
      dx += (alongX / weight) * 1.1 + (nearX / weight / (70 * scale)) * 0.55;
      dy += (alongY / weight) * 1.1 + (nearY / weight / (70 * scale)) * 1.1;
    }
    // 被衝散的往大家那邊游回去
    const [backX, backY] = [middle - fish.x, level - fish.y];
    const lost = hypot(backX, backY) || 1;
    const lonely = smooth(110 * scale, 260 * scale, lost) * 1.5;
    dx += (backX / lost) * lonely * 0.6;
    dy += (backY / lost) * lonely;
    let scare = 0;
    for (const { x, y, reach } of threats) {
      const [ox, oy] = [fish.x - x, fish.y - y];
      const far = hypot(ox, oy) || 1;
      const fear = 1 - smooth(reach * 0.45, reach, far);
      if (fear <= 0) continue;
      scare = max(scare, fear);
      // 從旁邊繞開，不往回退
      dx += (ox / far) * fear * (ox * way > 0 ? 3 : 1.4);
      dy += (oy / far) * fear * 4.5 + (oy < 0 ? -1 : 1) * 2.6 * fear * (1 - Math.abs(oy / far));
    }

    // 先轉頭才會改變方向；轉速也是慢慢加上去的
    const off = atan2(dy, dx) - fish.angle;
    const wanted = clamp(atan2(sin(off), cos(off)) * 3, -1.9 - 4 * scare, 1.9 + 4 * scare);
    fish.turn += (wanted - fish.turn) * (1 - exp(-dt * (6 + 8 * scare)));
    fish.angle += fish.turn * dt;

    // 甩尾衝一段、停下來滑一段；落後的多甩幾下
    fish.kick -= dt;
    // 群裡前後本來就有距離，離得太遠才追或等
    const gap = ((middle - fish.x) * way) / (100 * scale);
    const late = clamp(gap - clamp(gap, -0.8, 0.8), -1, 1);
    if (fish.kick < -0.34 + 0.2 * late - 0.3 * speckle(Math.floor(time * 3), fish.seed & 255) || (scare > 0.25 && fish.kick < 0)) fish.kick = 0.34 + 0.3 * speckle(Math.floor(time * 5), (fish.seed * 5) & 255);
    fish.effort += ((fish.kick > 0 ? 0.6 + 0.4 * scare : 0) - fish.effort) * (1 - exp(-dt * 9));
    const pace = cruise * (1 + 0.4 * late + 0.55 * clamp(room, -1, 1) + 1.5 * scare);
    fish.speed += (pace * (0.62 + 1.05 * fish.effort) - fish.speed) * (1 - exp(-dt * (2.2 + 4 * scare)));
    fish.beat += dt * (5 + 17 * fish.effort + 8 * scare);
    fish.x += cos(fish.angle) * fish.speed * dt;
    fish.y += sin(fish.angle) * fish.speed * dt;
  }
}

/** 身體跟著游過的弧線彎：每像素彎多少 */
export const curl = ({ turn, speed, long }: Minnow) => clamp(turn / max(20, speed), -0.9 / long, min(0.9 / long, 1));
