/** 鯊魚怎麼游：兩頭主角對著繞圈，水裡有小魚就一起衝過去搶；遠處幾隻各游各的。只算位置，不管畫面 */
import { clamp, noise } from '../ascii/noise';
import { dart, newDart, type Dart } from './dart';

const { abs, atan2, cos, exp, hypot, max, min, PI, random, sin } = Math;

export interface Point { x: number; y: number; /** 到這裡為止總共游了多遠 */ far: number; /** 這一段游得多快，1 是平常 */ pace: number }
/** size 1 是整隻，被咬過就剩一截 */
export interface Prey extends Dart { /** 從哪裡丟過來 */ fromX: number; fromY: number; /** 被咬剩的那截漂多快 */ dx: number; dy: number; size: number }
/** 濺開的墨點、魚的碎屑、落水的水紋 */
export interface Speck { x: number; y: number; dx: number; dy: number; size: number; age: number; life: number; red: boolean }
export interface Ripple { x: number; y: number; age: number; /** 往哪個方向落下來的 */ lean: number; seed: number }
/** 濺起來的水珠：age 是負的代表還在空中，落回水面點出一個小圈 */
export interface Drop { x: number; y: number; fromX: number; fromY: number; age: number; air: number; size: number }
/** 小圈多久散掉 */
export const DRIP = 1.3;
/** 一隻鯊魚繞的圈：way 是 1 順時針、-1 逆時針 */
export interface Orbit { cx: number; cy: number; rx: number; ry: number; way: number; start: number; length: number; lap: number; /** 額外的小鯊魚，會消失 */ extra: boolean; hunts: boolean }

const STEP = 5;
/** 一隻小魚要幾口才吃完：一頭先咬，另一頭搶走剩下的 */
const BITES = 2;
/** 丟出去到落水要幾秒；這段時間小魚的 age 是負的 */
export const FLIGHT = 0.8;
/** 水紋從落水到散完要幾秒 */
export const RIPPLE = 4.6;
/** 走過的路留多長，以身長計 */
export const TRAIL = 3.4;

export interface Swimmer { orbit: Orbit; path: Point[]; x: number; y: number; heading: number; far: number; pace: number; angle: number; /** 剛咬到時甩頭，1 慢慢變 0 */ shake: number; /** 咬完先往前衝，過一下才回頭 */ rest: number; speed: number; /** 現在決定怎麼轉、游多快 */ turn: number; ease: number; think: number }

/** 沿著身體取幾個點，各自有多寬（含胸鰭），以身長計 */
const BODY = [[0, 0.07], [0.12, 0.1], [0.24, 0.13], [0.34, 0.25], [0.44, 0.27], [0.54, 0.15], [0.66, 0.09], [0.78, 0.07], [0.9, 0.08], [1.03, 0.09]];

export function startSwim(width: number, height: number, orbits: Orbit[]) {
  let time = 0;
  const prey: Prey[] = [];
  /** 小魚挨了第一口的地方和鯊魚的方向，還沒交給畫面的 */
  const kills: { x: number; y: number; heading: number }[] = [];
  /** 血霧在哪；left 是還沒回來穿過去的主角 */
  let scent: { x: number; y: number; age: number; left: Swimmer[] } | undefined;
  const specks: Speck[] = [];
  const ripples: Ripple[] = [];
  const drops: Drop[] = [];
  const size = orbits[0].length / 540;

  const swimmers = orbits.map((orbit): Swimmer => {
    const { cx, cy, rx, ry, way, start } = orbit;
    const [x, y] = [cx + cos(start) * rx, cy + sin(start) * ry];
    return { orbit, path: [{ x, y, far: 0, pace: 1 }], x, y, heading: atan2(cos(start) * ry * way, -sin(start) * rx * way), far: 0, pace: 1, angle: start, shake: 0, rest: 0, speed: 0, turn: 0, ease: 1, think: 0 };
  });

  function bite(shark: Swimmer, fish: Prey) {
    shark.shake = 1;
    shark.rest = 0.75;
    const { x, y } = fish;
    // 小魚多的時候一口一條，少的時候才搶
    const last = fish.size <= 1 / BITES + 0.01 || prey.length > 2;
    // 第一口就沒命了，剩下的只是在搶；血從這一刻開始散
    if (fish.size === 1) kills.push({ x, y, heading: shark.heading });
    for (let i = 0; i < 13; i++) {
      const [a, speed] = [random() * 2 * PI, (30 + random() * 160) * size];
      specks.push({ x, y, dx: cos(a) * speed + cos(shark.heading) * 60 * size, dy: sin(a) * speed + sin(shark.heading) * 60 * size, size: (1.4 + random() ** 3 * 4.4) * max(0.6, size), age: 0, life: 1.4 + random() * 2.4, red: i % 3 > 0 });
    }
    if (last) prey.splice(prey.indexOf(fish), 1);
    else {
      // 剩下的半截被甩開一點，另一頭還有得搶
      fish.size -= 1 / BITES;
      const rival = swimmers.find((one) => one !== shark && one.orbit.hunts);
      const a = rival ? atan2(rival.y - y, rival.x - x) + (random() - 0.5) * 0.8 : shark.heading;
      fish.dx = cos(a) * 260 * size;
      fish.dy = sin(a) * 260 * size;
    }
  }

  /** 身體上離頭 behind 遠的地方現在在哪；負的是照現在的方向往前推 */
  function along({ path, far, x, y, heading }: Swimmer, behind: number) {
    if (behind <= 0) return { x: x - cos(heading) * behind, y: y - sin(heading) * behind };
    let k = min(path.length - 1, max(0, Math.floor((far - behind - path[0].far) / STEP)));
    while (k > 0 && path[k].far > far - behind) k--;
    return path[k];
  }

  /** 往前試幾種轉法和快慢，挑一個最接近想去的方向、又不會碰到別隻的 */
  function plan(shark: Swimmer, wish: number, tightest: number) {
    const { orbit: { length, hunts, extra }, x, y, heading, speed } = shark;
    const others = swimmers.filter((one) => one !== shark && !one.orbit.extra && (one.orbit.hunts || !hunts));
    const STEPS = 11;
    const pace = max(speed, 1);
    const ahead = (length * 1.35) / STEPS;
    // 別隻接下來會在哪
    const blocks = Array.from({ length: STEPS * 2 }, (_, n) => {
      const t = (n * ahead * 0.5) / pace;
      const near: { x: number; y: number; r: number }[] = [];
      for (const one of others) for (const [s, r] of BODY) {
        const spot = along(one, s * one.orbit.length - one.speed * t);
        // 怎麼游都碰不到的先丟掉，後面不用一個一個比
        const block = { x: spot.x, y: spot.y, r: r * one.orbit.length };
        if (hypot(block.x - x, block.y - y) < length * 1.35 + block.r + length * 0.45) near.push(block);
      }
      return near;
    });
    let best = Infinity;
    for (const ease of hunts ? [1, 0.4] : [1, 2.6, 0.4]) for (const k of [-1, -0.7, -0.4, -0.15, 0, 0.15, 0.4, 0.7, 1, wish]) {
      let cost = abs(k - wish) + abs(1 - ease) * 0.7;
      let [px, py, h] = [x, y, heading];
      // 已經比目前最好的差，後面只會更差，不用算完
      for (let n = 1; n <= STEPS && cost < best; n++) {
        h += ((k * ahead) / tightest) * (n > 7 ? 0 : 1);
        px += cos(h) * ahead;
        py += sin(h) * ahead;
        const late = 1.15 - n / STEPS;
        for (const block of blocks[min(blocks.length - 1, Math.round((n * 2) / ease))]) {
          // 頭過得去還不夠，胸鰭也要過得去
          const room = block.r + length * (hunts ? 0.25 : 0.45);
          const [dx, dy] = [block.x - px, block.y - py];
          if (abs(dx) < room && abs(dy) < room) {
            const close = 1 - hypot(dx, dy) / room;
            if (close > 0) cost += (0.6 + 5 * close) * late;
          }
        }
        const edge = length * (hunts ? -0.05 : 0.3);
        if (!extra) cost += (hunts ? 0.9 : 7) * late * (max(0, edge - px, px - width + edge, edge - py, py - height + edge) / length);
      }
      if (cost < best) [best, shark.turn, shark.ease] = [cost, k, ease];
    }
  }

  /** 主角離這隻配角多近，連同接下來一秒半會游到的地方；順便算出往哪躲 */
  function threat(shark: Swimmer) {
    let [near, ax, ay] = [Infinity, 0, 0];
    for (const one of swimmers) if (one !== shark && !one.orbit.extra) {
      const own = one.orbit.length;
      for (let s = one.orbit.hunts ? -(one.speed * 1.5) / own : 0; s <= 1; s += 0.14) {
        const p = along(one, s * own);
        const [dx, dy] = [shark.x - cos(shark.heading) * shark.orbit.length * 0.4 - p.x, shark.y - sin(shark.heading) * shark.orbit.length * 0.4 - p.y];
        const d = max(1, hypot(dx, dy) - own * 0.14 - shark.orbit.length * 0.5);
        near = min(near, d / shark.orbit.length);
        const w = 1 / (d * d);
        ax += (dx / (d + 40)) * w;
        ay += (dy / (d + 40)) * w;
      }
    }
    return { near, angle: atan2(ay, ax) };
  }

  /** 這一口輪到誰；兩頭輪流衝，另一頭在旁邊等 */
  let striker: Swimmer | undefined;
  /** 開場前先游的那一段沒有人看，想得粗一點，場景早一點打開 */
  let warming = true;

  function move(shark: Swimmer, seconds: number) {
    const { orbit: { cx, cy, rx, ry, way, length, lap, hunts, extra }, path } = shark;
    const now = atan2((shark.y - cy) / ry, (shark.x - cx) / rx);
    shark.angle = now;
    shark.rest = max(0, shark.rest - seconds);
    let target: Prey | undefined;
    const away = (thing: { x: number; y: number }, from: { x: number; y: number } = shark) => hypot(thing.x - from.x, thing.y - from.y);
    const rival = hunts ? swimmers.find((one) => one !== shark && one.orbit.hunts) : undefined;
    // 離另一頭比較近的讓給牠
    const cost = (fish: Prey) => away(fish) + (rival && prey.length > 2 && away(fish, rival) < away(fish) ? length : 0);
    if (hunts) for (const fish of prey) if (fish.age > 0.3 && (!target || cost(fish) < cost(target))) target = fish;
    // 小魚多就分頭吃，不用排隊
    const feast = prey.length > 2;
    if (target && (!striker || striker.rest)) striker = shark.rest ? rival : rival && !rival.rest && away(target, rival) < away(target) ? rival : shark;
    if (!prey.length) striker = undefined;
    const strikes = target && (striker === shark || !rival || feast);
    const wide = 1 + 0.16 * (noise(time * 0.07, cx * 0.1 + length, 0) - 0.5);
    let goal: { x: number; y: number } = { x: cx + cos(now + 0.55 * way) * rx * wide, y: cy + sin(now + 0.55 * way) * ry * wide };
    if (strikes) goal = target!;
    else if (target) {
      // 還沒輪到：貼著小魚外圍繞，隨時準備衝
      const a = atan2(shark.y - target.y, shark.x - target.x) + 0.7 * way;
      goal = { x: target.x + cos(a) * length * 0.8, y: target.y + sin(a) * length * 0.8 };
    }
    let scare = 0;
    if (!hunts && !extra) {
      const { near, angle } = threat(shark);
      scare = clamp(1.25 - near);
      const [bx, by] = [goal.x - shark.x, goal.y - shark.y];
      const run = hypot(bx, by) || 1;
      goal = { x: shark.x + (bx / run) * (1 - scare) * 200 + cos(angle) * scare * 400, y: shark.y + (by / run) * (1 - scare) * 200 + sin(angle) * scare * 400 };
      // 別被逼出畫面
      goal.x = clamp(goal.x, length * 0.5, width - length * 0.5);
      goal.y = clamp(goal.y, length * 0.5, height - length * 0.5);
    }
    // 配角平常慢慢游，主角靠近才加速讓開
    const hurry = strikes ? 3.4 : target ? 2.5 : hunts ? (scent?.left.includes(shark) ? 1.8 : 1) : 1.2 + 3.6 * scare;
    shark.pace += (hurry - shark.pace) * (1 - exp(-seconds * (hurry > shark.pace ? 2.4 : 0.8)));
    let calling = false;
    if (scent && hunts && !target && scent.age > 2.4 && scent.left.includes(shark)) {
      // 聞到血，輪流回來穿過血霧
      const other = scent.left.find((one) => one !== shark);
      calling = !other || away(scent) <= away(scent, other);
      if (calling) goal = scent;
      if (away(scent) < length * 0.14) scent.left = scent.left.filter((one) => one !== shark);
    }
    let even = 1;
    if (rival && !target && !calling) {
      // 兩頭主角慢慢回到圈子的兩端
      const ahead = ((rival.angle - now) * way + 4 * PI) % (2 * PI);
      even = 1 + clamp((ahead - PI) * 0.25, -0.3, 0.3);
    }
    const calm = (2 * PI * hypot(rx, ry) * Math.SQRT1_2) / lap;
    const full = calm * shark.pace * even * (1 + 0.08 * sin(time * 2.1 + length)) * shark.ease;
    shark.speed += (full - shark.speed) * (1 - exp(-seconds * 7));
    const speed = shark.speed;
    let turn = atan2(goal.y - shark.y, goal.x - shark.x) - shark.heading;
    turn = atan2(sin(turn), cos(turn));
    const tightest = length * (target || calling ? 0.33 : 0.4);
    if (strikes || calling) {
      // 剛咬完，或小魚在轉不到的內圈：先往前游開再回頭
      const side = turn < 0 ? -1 : 1;
      const [ox, oy] = [shark.x - sin(shark.heading) * side * tightest, shark.y + cos(shark.heading) * side * tightest];
      if (shark.rest || hypot(goal.x - ox, goal.y - oy) < tightest * 1.04) turn = 0;
    }
    const most = (speed * seconds) / tightest;
    shark.think -= seconds;
    if (shark.think <= 0) {
      shark.think = (hunts ? 0.1 : 0.16) * (warming ? 2 : 1);
      plan(shark, clamp(turn * (target || calling ? 3.5 : 1.6), -1, 1), tightest);
    }
    shark.heading += shark.turn * most;
    shark.x += cos(shark.heading) * speed * seconds;
    shark.y += sin(shark.heading) * speed * seconds;
    shark.far += speed * seconds;
    if (shark.far - path[path.length - 1].far >= STEP) path.push({ x: shark.x, y: shark.y, far: shark.far, pace: shark.pace });
    while (path.length > 2 && shark.far - path[1].far > length * TRAIL) path.shift();
    if (hunts && !shark.rest) for (const fish of prey) if (fish.age > 0.3 && away(fish) < length * 0.08 + speed * seconds) {
      bite(shark, fish);
      break;
    }
  }

  function tick(seconds: number) {
    time += seconds;
    if (scent && (scent.age += seconds) > 14) scent = undefined;
    for (const shark of swimmers) move(shark, seconds);
  }

  function step(seconds: number) {
    if (!seconds) return;
    for (let left = seconds; left > 0; left -= 0.025) tick(min(left, 0.025));
    for (const shark of swimmers) shark.shake = max(0, shark.shake - seconds / 1.1);
    const slow = exp(-seconds * 3.4);
    const hunters = swimmers.filter(({ orbit }) => orbit.hunts).map(({ x, y, orbit }) => ({ x, y, reach: orbit.length * 0.75 }));
    for (const fish of prey) {
      const flying = fish.age < 0;
      fish.age += seconds;
      if (fish.age < 0) continue;
      if (flying) {
        splash(fish);
        fish.speed = 60 * size;
      }
      if (fish.size === 1) {
        dart(fish, seconds, size, hunters, width, height);
        continue;
      }
      // 剩下的半截只會漂，慢慢打轉
      fish.angle += 0.5 * seconds;
      fish.x = clamp(fish.x + fish.dx * seconds, 0, width);
      fish.y = clamp(fish.y + fish.dy * seconds, 0, height);
    }
    for (const list of [specks, ripples, drops]) for (const thing of list) thing.age += seconds;
    for (const dot of specks) {
      dot.x += dot.dx * seconds;
      dot.y += dot.dy * seconds;
    }
    for (const thing of [...specks, ...prey]) {
      thing.dx *= slow;
      thing.dy *= slow;
    }
    const drop = <T>(list: T[], gone: (thing: T) => boolean) => { for (let i = list.length; i--;) if (gone(list[i])) list.splice(i, 1); };
    drop(specks, ({ age, life }) => age > life);
    drop(drops, ({ age }) => age > DRIP);
    drop(ripples, ({ age }) => age > RIPPLE);
  }

  // 先游一段，一打開每隻身後就有完整的一筆
  for (let i = 0; i < 3000 && swimmers.some(({ far, orbit }) => far < orbit.length * TRAIL); i++) tick(0.05);
  // 停在一頭在右下、一頭在左上的那一刻
  for (let i = 0; i < 1200 && abs(swimmers[0].angle - 0.45) > 0.05; i++) tick(0.05);
  warming = false;

  return {
    swimmers, prey, kills, specks, ripples, drops, step,
    clock: () => time,
    /** 這裡有一團血，主角等一下會回來 */
    smell(x: number, y: number) {
      scent = { x, y, age: 0, left: swimmers.filter(({ orbit }) => orbit.hunts) };
    },
    toss(x: number, y: number) {
      if (prey.length > 23) return;
      // 從畫面下方、看的人手邊拋出去
      const [fromX, fromY] = [x + (random() - 0.5) * 420 * size, y + 340 * max(0.7, size)];
      // 順著丟過去的方向入水
      prey.push({ ...newDart(x, y, atan2(y - fromY, x - fromX) + (random() - 0.5) * 0.5, -FLIGHT), fromX, fromY, dx: 0, dy: 0, size: 1 });
    },
  };

  /** 水花順著丟過來的方向往前倒：前面濺得遠，後面濺得近 */
  function splash({ x, y, fromX, fromY }: Prey) {
    const lean = atan2(y - fromY, x - fromX);
    ripples.push({ x, y, age: 0, lean, seed: Math.floor(random() * 200) });
    for (let i = 0; i < 7; i++) {
      const a = lean + ((i + 0.2 + random() * 0.6) / 7 - 0.5) * 2 * PI;
      const far = (62 + 52 * random() + 44 * cos(a - lean)) * max(0.65, size);
      const air = 0.28 + 0.3 * random();
      drops.push({ x: x + cos(a) * far, y: y + sin(a) * far, fromX: x, fromY: y, age: -air, air, size: (1.5 + 2.2 * random() ** 2) * max(0.7, size) });
    }
  }
}
