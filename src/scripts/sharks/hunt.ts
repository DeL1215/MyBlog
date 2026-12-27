/** 鯊魚怎麼游：平常繞著籠子轉，有魚掉下來就衝過去撕碎，然後散開血霧 */
import { clamp, mix, noise } from '../ascii/noise';
import { CAGE } from './models';
import { add, cross, dot, minus, size, unit, type Vec } from './space';

const { sin, cos, abs, max, min, hypot, PI, exp } = Math;
const random = Math.random;
const spread = (r: number): Vec => [(random() - 0.5) * 2 * r, (random() - 0.5) * 2 * r, (random() - 0.5) * 2 * r];

export interface Shark {
  length: number;
  /** 鰓附近的位置、往哪裡游、多快 */
  at: Vec;
  way: Vec;
  speed: number;
  /** 尾巴擺到哪裡；轉彎多急；傾斜多少；甩頭多用力 */
  beat: number;
  turn: number;
  roll: number;
  shake: number;
  /** 各自習慣的深度 */
  level: number;
  prey: Fish | null;
}
/** 整隻的小魚，或被撕開的一塊（from 到 to 是身體的哪一段） */
export interface Fish { at: Vec; way: Vec; drift: Vec; age: number; whole: boolean; from: number; to: number; gone: boolean; spin: number }
export interface Puff { at: Vec; drift: Vec; age: number; wait: number; grow: number; seed: number; thick: number }
export interface Speck { at: Vec; drift: Vec; age: number; life: number; kind: 'flesh' | 'bubble' }

/** 血霧幾秒後完全散掉 */
export const CLEAR = 9;
const MOST_FISH = 5;
/** 三隻鯊魚各自習慣的深度 */
const LEVELS = [0.7, -1.2, -3.2];

export function startHunt(reach: [number, number]) {
  const [rx, rz] = reach;
  let clock = 0;
  const pack: Shark[] = [4.5, 3.9, 3.4].map((length, i) => {
    const angle = 0.5 + (i * 2 * PI) / 3;
    return {
      length, level: LEVELS[i], at: [cos(angle) * rx, LEVELS[i], sin(angle) * rz],
      way: unit([-sin(angle) * rx, 0, cos(angle) * rz]), speed: 1.1, beat: i * 2, turn: 0, roll: 0, shake: 0, prey: null,
    };
  });
  let fish: Fish[] = [];
  let puffs: Puff[] = [];
  let specks: Speck[] = [];

  const nose = (shark: Shark) => add(shark.at, shark.way, 0.27 * shark.length);
  const angleOf = ({ at }: Shark) => Math.atan2(at[2] / rz, at[0] / rx);

  function bleed(at: Vec, amount: number, drift: Vec) {
    for (let i = 0; i < amount; i++) puffs.push({ at: add(at, spread(0.16)), drift: add(spread(0.2), drift, 0.12 + random() * 0.14), age: 0, wait: i * 0.09, grow: 0.5 + random() * 0.5, seed: random() * 90, thick: 0.75 + random() * 0.25 });
    for (let i = 0; i < amount * 3; i++) specks.push({ at: add(at, spread(0.1)), drift: add(spread(1.3), drift, 0.2), age: 0, life: 1 + random() * 1.8, kind: 'flesh' });
    puffs = puffs.slice(-46);
  }

  function bite(shark: Shark, prey: Fish) {
    prey.gone = true;
    shark.prey = null;
    shark.shake = 1;
    const push: Vec = [shark.way[0] * shark.speed, shark.way[1] * shark.speed, shark.way[2] * shark.speed];
    bleed(prey.at, prey.whole ? 12 : 6, push);
    if (!prey.whole) return;
    // 撕成三塊，附近的鯊魚會搶
    for (const [from, to] of [[0, 0.32], [0.34, 0.64], [0.66, 1]]) {
      fish.push({ at: add(prey.at, spread(0.12)), way: unit(spread(1)), drift: add(spread(1.1), push, 0.28), age: 0, whole: false, from, to, gone: false, spin: (random() - 0.5) * 12 });
    }
  }

  function steer(shark: Shark, dt: number) {
    const { at, prey } = shark;
    const others = pack.filter((other) => other !== shark);
    let want: Vec;
    let [pace, nimble] = [1.1, 0.75];
    const away = hypot(at[0], at[2]);
    if (prey) {
      const to = minus(prey.at, nose(shark));
      want = unit(minus(prey.at, at));
      const far = size(to);
      // 對準了才全力衝刺，沒對準就先急轉；拖越久轉得越急，才不會一直繞圈
      const aim = dot(want, shark.way);
      [pace, nimble] = [aim > 0.8 ? 6.6 : 2.4 + 2.4 * max(0, aim), 2.9 + prey.age * 1.1];
      if (far < 0.5 || (far < 0.95 && dot(to, shark.way) < 0.2)) bite(shark, prey);
    } else {
      const [x, z] = [at[0] / rx, at[2] / rz];
      const off = hypot(x, z) || 1;
      const out = 1 - off + 0.05 * sin(clock * 0.23 + shark.level * 5);
      want = add([(-z / off) * rx, 0, (x / off) * rz], [(x / off) * rx, 0, (z / off) * rz], clamp(out * 2.2, -1.2, 1.2));
      want = unit([want[0], (shark.level + 0.3 * sin(clock * 0.31 + shark.length * 7) - at[1]) * 0.9, want[2]]);
      // 和前面那隻保持距離，才不會擠在一起
      const gap = min(...others.map((other) => (angleOf(other) - angleOf(shark) + 4 * PI) % (2 * PI)));
      pace = 0.95 + clamp((gap - 2.1) * 0.35, -0.4, 0.5);
      if (shark.shake > 0) [pace, nimble] = [1.5, 0.5];
    }
    for (const other of others) {
      const apart = minus(at, other.at);
      const near = size(apart);
      if (near < 2 && !prey) want = add(want, unit(apart), (2 - near) * 0.7);
    }
    // 不撞籠子
    if (away < 2.7 && at[1] > CAGE.bottom - 1) {
      const inward = -(want[0] * at[0] + want[2] * at[2]) / away;
      if (inward > -0.2) want = add(want, [at[0] / away, 0, at[2] / away], (2.7 - away) * 1.1 + max(0, inward) * 0.6);
    }
    want = unit(want);
    const right = cross(shark.way, [0, 1, 0]);
    const next = unit(add(shark.way, minus(want, shark.way), 1 - exp(-nimble * dt)));
    const turn = dt ? dot(minus(next, shark.way), right) / dt : 0;
    shark.turn += (turn - shark.turn) * min(1, dt * 5);
    shark.roll += (clamp(shark.turn * 0.32, -0.38, 0.38) - shark.roll) * min(1, dt * 3);
    shark.way = next;
    shark.speed += (pace - shark.speed) * (1 - exp(-(pace > shark.speed ? 4.5 : prey ? 5 : 1.1) * dt));
    shark.at = add(at, next, shark.speed * dt);
    const now = hypot(shark.at[0], shark.at[2]);
    if (now < 1.95) shark.at = [(shark.at[0] / now) * 1.95, shark.at[1], (shark.at[2] / now) * 1.95];
    // 頭和尾巴也不能掃進籠子：看哪裡最靠近，整隻往外推
    let [least, out]: [number, Vec] = [1.75, [0, 0, 0]];
    for (const along of [0.24, 0, -0.2, -0.4, -0.6]) {
      const [x, y, z] = add(shark.at, shark.way, along * shark.length);
      const near = hypot(x, z) || 1;
      if (near < least && y < CAGE.top + 0.5 && y > CAGE.bottom - 0.5) [least, out] = [near, [x / near, 0, z / near]];
    }
    // 胸鰭的尖端和中段也一樣
    for (const reach of [-0.29, -0.16, 0.16, 0.29]) {
      const [x, y, z] = add(add(shark.at, shark.way, -0.17 * shark.length), right, reach * shark.length);
      const near = max(abs(x), abs(z)) + 0.4;
      const away = hypot(shark.at[0], shark.at[2]) || 1;
      if (near < least && y < CAGE.top + 0.5 && y > CAGE.bottom - 0.5) [least, out] = [near, [shark.at[0] / away, 0, shark.at[2] / away]];
    }
    shark.at = add(shark.at, out, min(1.75 - least, dt * 8));
    shark.beat += dt * (1.5 + shark.speed * 1.5);
    shark.shake = max(0, shark.shake - dt * 1.1);
  }

  return {
    pack,
    fish: () => fish,
    puffs: () => puffs,
    specks: () => specks,
    /** 離籠子最近的鯊魚，潛水員會盯著牠 */
    nearest: () => pack.reduce((a, b) => (hypot(a.at[0], a.at[2]) - (a.prey ? 3 : 0) < hypot(b.at[0], b.at[2]) - (b.prey ? 3 : 0) ? a : b)),
    /** 丟一隻小魚 */
    drop(at: Vec) {
      if (fish.filter(({ whole }) => whole).length >= MOST_FISH) return;
      const away = hypot(at[0], at[2]) || 1;
      // 丟到籠子上的話，讓牠落在籠子外面
      if (away < 2.2) at = away < 0.1 ? [0, at[1], 2.2] : [(at[0] / away) * 2.2, at[1], (at[2] / away) * 2.2];
      const heading = random() * 2 * PI;
      fish.push({ at, way: [cos(heading), 0, sin(heading)], drift: [0, -1.1, 0], age: 0, whole: true, from: 0, to: 1, gone: false, spin: 0 });
      for (let i = 0; i < 12; i++) specks.push({ at: add(at, spread(0.2)), drift: [(random() - 0.5) * 0.5, 0.5 + random() * 0.7, (random() - 0.5) * 0.5], age: 0, life: 0.8 + random(), kind: 'bubble' });
    },
    bubble(at: Vec) {
      specks.push({ at: add(at, spread(0.06)), drift: [(random() - 0.5) * 0.2, 0.75 + random() * 0.4, (random() - 0.5) * 0.2], age: 0, life: 4 + random(), kind: 'bubble' });
    },
    step(dt: number) {
      clock += dt;
      for (const one of fish) {
        one.age += dt;
        const slow = exp(-dt * (one.whole ? 1.6 : 2.2));
        one.drift = [one.drift[0] * slow, one.drift[1] * slow - dt * 0.08, one.drift[2] * slow];
        if (one.whole && one.age > 0.4) {
          // 驚慌地亂竄
          const swerve = (noise(one.age * 2.3, one.at[0], 3) - 0.5) * 7 * dt;
          one.way = unit([one.way[0] * cos(swerve) - one.way[2] * sin(swerve), 0, one.way[0] * sin(swerve) + one.way[2] * cos(swerve)]);
          one.at = add(one.at, one.way, dt * 0.7);
        }
        one.at = add(one.at, one.drift, dt);
        const away = hypot(one.at[0], one.at[2]);
        if (away < 2) one.at = [(one.at[0] / away) * 2, one.at[1], (one.at[2] / away) * 2];
        if (one.age > (one.whole ? 14 : 5)) one.gone = true;
      }
      // 最近又有空的鯊魚去追；碎塊只有靠得夠近才值得搶
      for (const one of fish) {
        if (one.gone || one.age < (one.whole ? 0.25 : 0.15) || pack.some(({ prey }) => prey === one)) continue;
        const free = pack.filter(({ prey, shake }) => !prey && shake < 0.35).sort((a, b) => size(minus(a.at, one.at)) - size(minus(b.at, one.at)))[0];
        if (free && (one.whole || size(minus(free.at, one.at)) < 4.5)) free.prey = one;
      }
      for (const shark of pack) {
        if (shark.prey?.gone) shark.prey = null;
        steer(shark, dt);
      }
      fish = fish.filter(({ gone }) => !gone);
      for (const puff of puffs) {
        if ((puff.wait -= dt) > 0) continue;
        puff.age += dt;
        const slow = exp(-dt * 0.7);
        puff.drift = [puff.drift[0] * slow, puff.drift[1] * slow, puff.drift[2] * slow];
        // 鯊魚游過會把血霧攪開
        for (const { at, way, speed } of pack) {
          const near = size(minus(puff.at, at));
          if (near < 1.1) puff.drift = add(puff.drift, way, dt * speed * (1.1 - near) * 0.5);
        }
        puff.at = add(puff.at, puff.drift, dt);
      }
      puffs = puffs.filter(({ age }) => age < CLEAR);
      for (const speck of specks) {
        speck.age += dt;
        const slow = exp(-dt * (speck.kind === 'flesh' ? 1.9 : 0.2));
        speck.drift = [speck.drift[0] * slow, speck.drift[1] * slow - (speck.kind === 'flesh' ? dt * 0.12 : 0), speck.drift[2] * slow];
        speck.at = add(speck.at, speck.drift, dt);
      }
      specks = specks.filter(({ age, life }) => age < life).slice(-150);
    },
    clock: () => clock,
  };
}

/** 把模型上的點放到鯊魚身上：尾巴左右擺，轉彎時整條身體跟著彎 */
export function poseShark(shark: Shark) {
  const { at, way, length: L, beat, turn, speed, roll, shake } = shark;
  const flat = unit(cross(way, [0, 1, 0]));
  const above = cross(flat, way);
  const up = unit(add(above, flat, roll));
  const side = cross(way, up);
  const bend = clamp((turn / max(1.1, speed)) * 0.62, -0.2, 0.2);
  const swing = 0.055 + min(0.04, speed * 0.006);
  const sway = (x: number) => {
    const back = (x - 0.3) * L;
    const wave = (0.006 + swing * max(0, (x - 0.18) / 0.8) ** 2) * sin(x * 5 - beat) * L;
    const jerk = shake * 0.4 * max(0, 0.34 - x) * sin(beat * 2.6 + shake * 34) * L;
    return 0.5 * bend * back * abs(back) * (back > 0 ? 1 : 0.4) + wave + jerk;
  };
  return (x: number, y: number, z: number): Vec => {
    const lean = (sway(x + 0.01) - sway(x - 0.01)) / (0.02 * L);
    const along = (0.3 - x) * L + z * L * lean;
    const beside = sway(x) + z * L;
    return add(add(add(at, way, along), side, beside), up, y * L);
  };
}

export function poseFish({ at, way, age, whole, spin, from }: Fish, long: number) {
  const turn = spin * min(age, 1.4);
  const ahead = whole ? way : unit([way[0] * cos(turn) - way[2] * sin(turn), way[1] * 0.6, way[0] * sin(turn) + way[2] * cos(turn)]);
  const side = unit(cross(ahead, [0, 1, 0]));
  const up = cross(side, ahead);
  const middle = whole ? 0.4 : from + 0.16;
  const wag = whole ? 0.12 : 0;
  return (x: number, y: number, z: number): Vec =>
    add(add(add(at, ahead, (middle - x) * long), side, (z + wag * x * sin(x * 5 - age * 22)) * long), up, y * long);
}

/** 血的顏色：剛流出來深紅，散開後被水沖淡 */
export const blood = (age: number, day: boolean): [number, number, number] => mix(day ? [164, 44, 42] : [158, 40, 42], day ? [176, 98, 96] : [92, 34, 44], clamp(age / CLEAR) ** 0.7);
