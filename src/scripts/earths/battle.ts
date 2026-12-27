/**
 * 兩個地球上會動的東西：導彈、爆炸、地表的裂縫、閃電、碎石、飛船和逃生船。
 * 全部畫在一份像素上，畫過的格子記在 touched；下一次先還原成底圖再重畫，所以被打到的地方會自己復原。
 */
import { clamp, mix, noise, smooth, type Rgb } from '../ascii/noise';
import type { Earth, Scene } from './sky';

type Vec = [number, number, number];
type Spot = [number, number];
interface Shot { who: 0 | 1; from: Spot; to: Spot; bend: [Spot, Spot]; hit: Spot; age: number; speed: number; big: boolean; cut: number; stopped: number; fade: number }
interface Blast { earth: Earth | null; at: Spot; age: number; big: boolean; seed: number; ground?: Ground; settled?: boolean }
/** 爆炸點附近的地表：每個像素離中心多遠、紋理多粗；落地時算一次就好 */
interface Ground { reach: number; left: number; top: number; far: Float32Array; coarse: Float32Array; fine: Float32Array }
interface Crack { pixels: [at: number, body: number, edge: number, order: number][]; length: number; open: number; hold: number; heal: number; rest: number; age: number; seed: number }
interface Ship { path: [x: number, y: number, depth: number, side: number, along: number][]; along: number; length: number; who: 0 | 1; speed: number }
interface Escape { who: 0 | 1; from: Spot; bend: Spot; to: Spot; age: number; speed: number; ambush: number; seed: number; sign: [x: number, y: number, cos: number, sin: number] | null }

const { sin, cos, abs, max, min, exp, ceil, floor, hypot, PI, sqrt, atan2 } = Math;
const random = Math.random;
/** 集中在中間的亂數，-1 到 1 */
const centred = () => random() + random() - 1;
const chance = () => (random() > 0.5 ? 1 : 0);
const unit = (v: number[]) => { const l = hypot(...v); return v.map((a) => a / l) as Vec; };
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 火的顏色：0 是暗紅，1 是白熱 */
const ember = (t: number): Rgb =>
  t < 0.25 ? mix([60, 10, 8], [176, 48, 26], max(0, t * 4))
  : t < 0.55 ? mix([176, 48, 26], [246, 138, 58], (t - 0.25) / 0.3)
  : t < 0.8 ? mix([246, 138, 58], [255, 214, 138], (t - 0.55) / 0.25)
  : mix([255, 214, 138], [255, 250, 234], clamp((t - 0.8) / 0.2));

/** 傷痕幾秒後完全復原 */
const HEAL = 9;
const MOST_SHIPS = 3;
/** 裂縫和舊傷痕變化很慢，隔這麼多秒才重算一次 */
const SLOW = 0.25;

export function startBattle(scene: Scene) {
  const { width, height, day, small, radius: R, angle, axis, gap, middle, earths, cell: [cellWidth, cellHeight], columns, rows, globe, land, air } = scene;
  const base = scene.colours;
  const colours = base.slice();
  /** 底圖加上裂縫和舊傷痕；其他會動的東西都疊在它上面 */
  const still = base.slice();
  /** dab 現在畫在哪一層 */
  let layer = colours;
  const Z = small ? 0.62 : 1;
  let touched = new Uint8Array(columns * rows);
  let before = new Uint8Array(columns * rows);
  let marked = new Uint8Array(columns * rows);
  let clock = 0;
  let wait = SLOW;

  function dab(x: number, y: number, [r, g, b]: Rgb, alpha: number) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= width || y >= height || !(alpha > 0.01) || land[y * width + x]) return;
    if (alpha > 1) alpha = 1;
    if (air) {
      // 白天是從地面看上去的，所有東西都隔著一層空氣和雲
      const through = floor(y / air.step[1]) * air.wide + floor(x / air.step[0]);
      const keep = air.keep[through];
      r = r * keep + air.light[through * 3];
      g = g * keep + air.light[through * 3 + 1];
      b = b * keep + air.light[through * 3 + 2];
    }
    const at = (y * width + x) * 3;
    layer[at] += (r - layer[at]) * alpha;
    layer[at + 1] += (g - layer[at + 1]) * alpha;
    layer[at + 2] += (b - layer[at + 2]) * alpha;
    touched[floor(y / cellHeight) * columns + floor(x / cellWidth)] = 1;
  }
  /** 把 cells 標記的格子從一層複製到另一層 */
  function copyCells(cells: Uint8Array, from: Float32Array, to: Float32Array) {
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i]) continue;
      const x = (i % columns) * cellWidth;
      const y = floor(i / columns) * cellHeight;
      const end = min(width, x + cellWidth) * 3;
      for (let line = y; line < min(height, y + cellHeight); line++) {
        const row = line * width * 3;
        for (let k = row + x * 3; k < row + end; k++) to[k] = from[k];
      }
    }
  }
  /** 重算裂縫和舊傷痕那一層，有動到的格子記進 dirty */
  function settle(seconds: number, dirty: Uint8Array) {
    copyCells(marked, base, still);
    const quick = touched;
    layer = still;
    touched = new Uint8Array(marked.length);
    tear(seconds);
    for (const blast of blasts) {
      if (!blast.earth || blast.age < 2.2) continue;
      blast.settled = true;
      scorch(blast, blast.earth);
    }
    for (let i = 0; i < marked.length; i++) marked[i] |= touched[i];
    copyCells(marked, still, colours);
    for (let i = 0; i < marked.length; i++) dirty[i] |= marked[i];
    marked = touched;
    touched = quick;
    layer = colours;
  }
  function blob(cx: number, cy: number, size: number, colour: Rgb, alpha: number) {
    for (let y = floor(cy - size); y <= cy + size; y++) for (let x = floor(cx - size); x <= cx + size; x++) {
      const d = ((x - cx) ** 2 + (y - cy) ** 2) / (size * size);
      if (d < 1) dab(x, y, colour, alpha * (1 - d));
    }
  }
  /** 夾縫的座標換成畫面座標：u 橫越夾縫，v 沿著夾縫 */
  const across = (u: number, v: number): Spot => [middle[0] + axis[0] * u - axis[1] * v, middle[1] + axis[1] * u + axis[0] * v];

  // ---- 裂縫：每一道各自慢慢撕開、停一陣子、再從尖端癒合，然後換個位置和形狀 ----
  function split(found: Map<number, [number, number, number]>, earth: Earth, at: Vec, way: Vec, wide: number, length: number, order: number, depth: number) {
    const [fullWidth, full] = [wide, length];
    let [left, bend] = [0, 0];
    const step = 0.03;
    while (length > 0 && wide > 0.8) {
      const side = cross(at, way);
      if (left-- <= 0) {
        left = 1 + floor(random() * 4);
        bend = (random() - 0.5) * 1.5 - bend * 0.9;
        if (depth < 2 && random() < 0.22 && length < full * 0.94) {
          const turn = (0.55 + random() * 0.6) * (chance() ? 1 : -1);
          split(found, earth, at, unit(way.map((v, i) => v * cos(turn) + side[i] * sin(turn))), wide * (0.5 + random() * 0.25), length * (0.4 + random() * 0.4), order, depth + 1);
        }
      }
      const turn = bend + (random() - 0.5) * 0.35;
      const ahead = way.map((v, i) => v * cos(turn) + side[i] * sin(turn));
      const next = unit(at.map((v, i) => v + ahead[i] * step));
      if (next[2] > 0.04) for (let q = 0; q < 1; q += 0.25) {
        const X = earth.x + (at[0] + (next[0] - at[0]) * q) * R;
        const Y = earth.y + (at[1] + (next[1] - at[1]) * q) * R;
        const body = wide * (0.55 + 0.45 * next[2]) * (0.8 + 0.4 * random());
        const reach = body * 1.6 + 2.5 * (small ? 0.7 : 1);
        for (let y = max(0, floor(Y - reach)); y < min(height, Y + reach); y++) for (let x = max(0, floor(X - reach)); x < min(width, X + reach); x++) {
          const i = y * width + x;
          const d = hypot(x - X, y - Y);
          if (d >= reach || !globe[i]) continue;
          const old = found.get(i);
          if (!old) found.set(i, [1 - d / body, 1 - d / reach, order]);
          else {
            old[0] = max(old[0], 1 - d / body);
            old[1] = max(old[1], 1 - d / reach);
            old[2] = min(old[2], order);
          }
        }
      }
      const dot = ahead[0] * next[0] + ahead[1] * next[1] + ahead[2] * next[2];
      at = next;
      way = unit(ahead.map((v, i) => v - next[i] * dot));
      length -= step;
      order += step;
      wide = fullWidth * max(0, length / full) ** 0.75;
    }
  }
  function newCrack(earth: Earth): Crack {
    const face = earth.side ? -0.83 : 0.83;
    const at = unit([axis[0] * face + (random() - 0.5) * 0.26, axis[1] * face + (random() - 0.5) * 0.62, 0.56 + (random() - 0.5) * 0.24]);
    const one = unit(cross(at, [0, 1, 0.2]));
    const two = cross(at, one);
    const turn = random() * 2 * PI;
    const length = 0.24 + random() * 0.4;
    const found = new Map<number, [number, number, number]>();
    split(found, earth, at, one.map((v, i) => v * cos(turn) + two[i] * sin(turn)) as Vec, (4.6 + random() * 3.4) * (small ? 0.7 : 1), length, 0, 0);
    return { pixels: [...found].map(([i, [body, edge, order]]) => [i, body, edge, order]), length, open: 11 + random() * 10, hold: 5 + random() * 12, heal: 12 + random() * 9, rest: 1 + random() * 7, age: 0, seed: random() * 90 };
  }
  const cracks = Array.from({ length: 10 }, (_, k) => {
    const crack = newCrack(earths[k % 2]);
    crack.age = random() * (crack.open + crack.hold);
    return crack;
  });
  function tear(dt: number) {
    for (const [k, crack] of cracks.entries()) {
      crack.age += dt;
      const healing = crack.age - crack.open - crack.hold;
      if (healing > crack.heal + crack.rest) { cracks[k] = newCrack(earths[k % 2]); continue; }
      const open = healing > 0 ? 1 - smooth(0, 1, healing / crack.heal) : smooth(0, 1, crack.age / crack.open);
      if (!open) continue;
      const far = open * (crack.length + 0.2);
      const strength = min(1, open * 5);
      // 沿著裂縫閃動的火光，同一小段共用
      const flicker: number[] = [];
      for (const [i, body, edge, order] of crack.pixels) {
        if (far <= order) continue;
        const thin = 1 - min(1, (far - order) / 0.2);
        const [f, l] = [body - thin, edge - thin * 0.8];
        if (l <= 0) continue;
        if (f > 0) {
          const part = floor(order * 100);
          dab(i % width, i / width, ember(0.12 + f * 0.42 + ((flicker[part] ??= noise(part * 0.11 - clock * 0.28, crack.seed, clock * 0.1)) - 0.45) * 0.42), strength);
        }
        else dab(i % width, i / width, day ? [58, 40, 38] : [10, 6, 8], clamp(l * 1.6) * 0.85 * strength);
      }
    }
  }

  // ---- 夾縫：晃動的火光、被吸過去的碎石、閃電 ----
  function glow() {
    const beat = 0.5 + 0.5 * sin(clock * 2.1) * sin(clock * 0.83 + 1);
    for (let v = -0.62 * R; v < 0.62 * R; v += 2) {
      const wide = (0.06 + 0.3 * (v / R) ** 2) * R;
      const fall = exp(-((v / R / 0.4) ** 2)) * 1.5 * (0.55 + 0.6 * beat);
      for (let u = -wide; u < wide; u += 2) {
        const f = (noise(u / 9 + 50, v / 16 + clock * 1.7, clock * 1.3) - 0.58) * fall;
        if (f <= 0.05) continue;
        // 變化很慢，2×2 個像素算一次
        const [x, y] = across(u, v);
        const colour = ember(0.62 + f * 0.6);
        for (let k = 0; k < 4; k++) dab(x + (k & 1), y + (k >> 1), colour, f);
      }
    }
  }
  const rocks = Array.from({ length: small ? 26 : 46 }, () => {
    const y = centred() * 0.8;
    return { side: chance() ? 1 : -1, y, drift: y * (0.15 + random() * 0.35), start: gap + 0.55 * y * y + random() * 0.05, size: max(2, floor((2 + random() ** 3 * 13) * (small ? 0.7 : 1))), seed: random() * 90, age: random(), speed: 0.1 + random() * 0.16 };
  });
  function tumble(dt: number) {
    for (const rock of rocks) {
      rock.age = (rock.age + dt * rock.speed) % 1;
      const f = rock.age;
      const [x, y] = across(rock.side * (rock.start * (1 - f) + 0.004) * R, (rock.y + rock.drift * f * f) * R);
      const alpha = min(1, f * 6, (1 - f) * 5);
      for (let j = -rock.size; j <= rock.size; j++) for (let i = -rock.size; i <= rock.size; i++) {
        if (hypot(i, j) >= rock.size * (0.62 + 0.6 * noise((i / rock.size) * 1.3 + rock.seed, (j / rock.size) * 1.3, rock.seed + f * 2))) continue;
        const light = clamp(0.5 - (rock.side * (i * axis[0] + j * axis[1]) * 0.6) / rock.size);
        dab(x + i, y + j, mix(day ? [86, 66, 60] : [44, 32, 34], [255, 158, 84], light * 0.85), alpha);
      }
    }
  }
  let bolts: { path: Spot[]; age: number }[] = [];
  let nextBolt = 0.2;
  function crackle(dt: number) {
    if ((nextBolt -= dt) < 0) {
      nextBolt = 0.12 + random() * 0.7;
      const v = centred() * 0.62 * R;
      const wide = (gap + 0.55 * (v / R) ** 2) * R;
      const count = 10 + floor(wide / 5);
      const slant = (random() - 0.5) * 0.3 * R;
      bolts.push({ age: 0, path: Array.from({ length: count + 1 }, (_, i) => across((2 * i / count - 1) * (wide + R * 0.05), v + slant * (i / count - 0.5) + (random() - 0.5) * 26 * Z * sin((i / count) * PI))) });
    }
    bolts = bolts.filter((bolt) => (bolt.age += dt) < 0.3);
    for (const { path, age } of bolts) {
      const alpha = (1 - age / 0.3) * (random() > 0.25 ? 1 : 0.4);
      for (let j = 1; j < path.length; j++) {
        const [[ax, ay], [bx, by]] = [path[j - 1], path[j]];
        const length = hypot(bx - ax, by - ay);
        for (let q = 0; q < length; q += 1.5) blob(ax + ((bx - ax) * q) / length, ay + ((by - ay) * q) / length, 3.6 * Z + 1, day ? [250, 246, 255] : [214, 220, 255], alpha);
      }
    }
  }

  // ---- 導彈和爆炸 ----
  const TRAILS: { trail: Rgb; head: Rgb }[] = day
    ? [{ trail: [250, 252, 250], head: [28, 64, 104] }, { trail: [196, 84, 46], head: [134, 36, 20] }]
    : [{ trail: [118, 180, 236], head: [232, 246, 255] }, { trail: [255, 138, 78], head: [255, 238, 206] }];
  let shots: Shot[] = [];
  let blasts: Blast[] = [];
  const onSurface = (aim: number, spread: number): Spot => {
    const turn = aim + centred() * spread;
    const far = 0.25 + random() * 0.62;
    return [cos(turn) * far, sin(turn) * far];
  };
  function fire(who: 0 | 1) {
    const from = onSurface(angle + (who ? PI : 0), 1.25);
    const [home, away] = [earths[who], earths[who ? 0 : 1]];
    const hit = onSurface(angle + (who ? 0 : PI), 2.1);
    const start: Spot = [home.x + from[0] * R, home.y + from[1] * R];
    const end: Spot = [away.x + hit[0] * R, away.y + hit[1] * R];
    const curve = (random() - 0.5) * R * 0.9;
    const lift = (0.45 + random() * 0.5) * R;
    shots.push({
      who, from: start, to: end, hit, age: 0, speed: 1 / (2.5 + random() * 1.5), big: random() < 0.12,
      bend: [[start[0] + from[0] * lift - axis[1] * curve * 0.6, start[1] + from[1] * lift + axis[0] * curve * 0.6], [end[0] + hit[0] * lift - axis[1] * curve, end[1] + hit[1] * lift + axis[0] * curve]],
      // 偶爾有幾發在半空被攔下來
      cut: random() < 0.16 ? 0.42 + random() * 0.2 : 9, stopped: -1, fade: 0,
    });
  }
  function onCurve({ from, bend: [one, two], to }: Shot, t: number): Spot {
    const u = 1 - t;
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [a * from[0] + b * one[0] + c * two[0] + d * to[0], a * from[1] + b * one[1] + c * two[1] + d * to[1]];
  }
  function fly(dt: number) {
    shots = shots.filter((shot) => shot.fade < 1.1);
    for (const [i, shot] of shots.entries()) {
      shot.age += dt * shot.speed;
      const t = min(1, shot.age);
      // 起飛慢，越飛越快
      const now = t * t * (1.9 - 0.9 * t);
      const { trail, head } = TRAILS[shot.who];
      if (shot.stopped < 0 && (shot.age >= 1 || shot.age >= shot.cut)) {
        shot.stopped = now;
        const landed = shot.age >= 1;
        blasts.push({ earth: landed ? earths[shot.who ? 0 : 1] : null, at: landed ? shot.hit : onCurve(shot, now), age: 0, big: shot.big, seed: random() * 90 });
      }
      const over = shot.stopped >= 0;
      if (over) shot.fade += dt;
      const front = over ? shot.stopped : now;
      const strength = over ? max(0, 1 - shot.fade / 1.1) : 1;
      // 煙尾越舊越寬越淡
      const pieces = max(8, floor((0.42 * hypot(shot.to[0] - shot.from[0], shot.to[1] - shot.from[1]) * 1.25) / 3.2));
      for (let j = pieces; j >= 0; j--) {
        const old = j / pieces;
        const at = front - old * 0.42;
        if (at < 0) continue;
        const [x, y] = onCurve(shot, at);
        const sway = (noise(at * 30, i, shot.speed * 99) - 0.5) * 5 * old;
        blob(x + sway, y - sway, (2.6 + 4.4 * old) * (shot.big ? 1.4 : 1) * (small ? 0.8 : 1), mix(head, trail, min(1, old * 5)), (1 - old) ** 1.15 * 0.9 * strength);
      }
      if (over) continue;
      const [x, y] = onCurve(shot, front);
      blob(x, y, (shot.big ? 12 : 9) * Z, ember(0.66), 0.75);
      blob(x, y, shot.big ? 6 : 4.5, day ? head : [255, 255, 248], 1);
      if (shot.age < 0.13) blob(...shot.from, 16 * Z * (1 - shot.age * 5), ember(0.9), 1 - shot.age * 7);
    }
  }
  function survey(earth: Earth, at: Spot, seed: number, size: number): Ground {
    const reach = ceil((0.29 * size + 0.03) * R) + 6;
    const [left, top] = [floor(earth.x + at[0] * R) - reach, floor(earth.y + at[1] * R) - reach];
    const side = reach * 2 + 1;
    const [far, coarse, fine] = [new Float32Array(side * side).fill(9), new Float32Array(side * side), new Float32Array(side * side)];
    const depth = sqrt(max(0, 1 - at[0] ** 2 - at[1] ** 2));
    for (let j = 0, i = 0; j < side; j++) for (let k = 0; k < side; k++, i++) {
      const dx = (left + k - earth.x) / R;
      const dy = (top + j - earth.y) / R;
      const inside = 1 - dx * dx - dy * dy;
      if (inside <= 0) continue;
      const d = sqrt(max(0, 2 - 2 * (dx * at[0] + dy * at[1] + sqrt(inside) * depth)));
      if (d * R > reach) continue;
      far[i] = d;
      coarse[i] = noise(dx * 24 + seed, dy * 24, 3);
      fine[i] = noise(dx * 70 + seed, dy * 70, 8);
    }
    return { reach, left, top, far, coarse, fine };
  }
  function explode(dt: number) {
    blasts = blasts.filter((blast) => (blast.age += dt) < (blast.earth ? HEAL : 1.1));
    // 傷痕太多時，最舊的提早復原，才不會越積越多
    for (const blast of blasts.slice(0, -34)) blast.age = max(blast.age, HEAL - 3);
    for (const blast of blasts) {
      const { earth, at, age, big, seed } = blast;
      if (blast.settled) continue;
      if (!earth) {
        const size = (big ? 40 : 26) * Z * (1 - exp(-age * 5));
        if (size < 1) continue;
        for (let y = floor(at[1] - size * 1.1); y < at[1] + size * 1.1; y++) for (let x = floor(at[0] - size * 1.1); x < at[0] + size * 1.1; x++) {
          const d = hypot(x - at[0], y - at[1]) / size;
          if (d >= 1.1) continue;
          const ray = noise(atan2(y - at[1], x - at[0]) * 5 + 9, seed, 1) > 0.66 && d < 1 ? 0.8 * (1 - d * 0.6) : 0;
          const alpha = (exp(-d * d * 5) + exp(-(((d - 0.9) / 0.1) ** 2)) * 0.6 + ray) * (1 - age / 1.1) ** 1.4;
          if (alpha > 0.04) dab(x, y, ember(1 - d * 0.55 - age * 0.5), alpha);
        }
        continue;
      }
      scorch(blast, earth);
    }
  }
  /** 打在地表：餘燼、火球、衝擊波，都貼著球面彎 */
  function scorch(blast: Blast, earth: Earth) {
    const { at, age, big, seed } = blast;
    const size = big ? 1.05 : 0.62;
    const shock = (0.05 + 0.24 * (1 - exp(-age * 1.9))) * size;
    const ball = 0.085 * size * (1 - exp(-age * 7));
    const scar = 0.13 * size * (1 - exp(-age * 3));
    const reach = (age < 2.2 ? shock + 0.03 : scar * 1.2) * R + 4;
    const [X, Y] = [earth.x + at[0] * R, earth.y + at[1] * R];
    const ground = (blast.ground ??= survey(earth, at, seed, size));
    const side = ground.reach * 2 + 1;
    for (let y = max(0, floor(Y - reach)); y < min(height, Y + reach); y++) for (let x = max(0, floor(X - reach)); x < min(width, X + reach); x++) {
      const i = (y - ground.top) * side + x - ground.left;
      const d = ground.far[i];
      if (d > 8) continue;
      const coarse = ground.coarse[i];
      const fine = ground.fine[i];
      const rough = d * (1.35 - 0.7 * coarse);
      if (rough < scar) {
        const heat = (1 - rough / scar) ** 0.8 * (0.45 + 1.1 * fine);
        const hot = heat * exp(-age * 0.38);
        dab(x, y, hot > 0.16 ? ember(hot * 1.1) : day ? [74, 58, 52] : [16, 10, 10], clamp(heat * 2.4) * min(1, (HEAL - age) / 3));
      }
      if (age < 1.6 && rough < ball) dab(x, y, ember(1.25 - (rough / ball) * 0.5 - age * 0.55), clamp((1 - rough / ball) * 3) * (1 - age / 1.6) ** 0.6);
      if (age < 2.2) {
        const g = (d - shock * (0.9 + 0.2 * coarse)) / 0.013;
        if (abs(g) < 3) dab(x, y, day ? [255, 240, 214] : [255, 214, 170], exp(-g * g) * (0.25 + 0.75 * fine) * 0.75 * (1 - age / 2.2) ** 1.6);
      }
    }
    // 火光在空氣裡散開，周圍也跟著亮
    if (day && age < 1.8) blob(X, Y, (big ? 120 : 78) * Z, [255, 214, 170], 0.42 * (1 - age / 1.8) ** 1.5);
    if (age < 0.32) blob(X, Y, (big ? 58 : 32) * Z * (1 - age), [255, 248, 228], 0.95 * (1 - age / 0.32));
  }

  // ---- 飛船：升空、繞自己的星球一段，飛過去，繞對方一圈後降落 ----
  let ships: Ship[] = [];
  let nextShip = 0.4;
  function launch() {
    const who = chance();
    const spin = chance() ? 1 : -1;
    const facing = who ? PI : 0;
    const orbit = () => ({ far: 1.14 + random() * 0.12, flat: 0.24 + random() * 0.22, lean: angle + (random() - 0.5) * 0.7 });
    const ring = (earth: Earth, { flat, lean }: ReturnType<typeof orbit>, far: number, turn: number): [number, number, number, number] => {
      // 外側靠近星球一點，才不會飛出畫面
      const u = cos(turn) * (cos(turn) * (earth.side ? -1 : 1) < 0 ? far * 0.84 : far) * R;
      const v = sin(turn) * far * R * flat;
      return [earth.x + u * cos(lean) - v * sin(lean), earth.y + u * sin(lean) + v * cos(lean), sin(turn), earth.side];
    };
    const [one, two] = [orbit(), orbit()];
    const steps = Array.from({ length: 91 }, (_, i) => i / 90);
    const leave = steps.map((f) => ring(earths[who], one, 0.55 + (one.far - 0.55) * (1 - (1 - min(1, f * 2.6)) ** 2), facing + spin * (f - 1) * PI * 1.75));
    const arrive = steps.map((f) => ring(earths[who ? 0 : 1], two, two.far - (two.far - 0.5) * max(0, (f - 0.72) / 0.28) ** 2, facing + PI - spin * f * PI * 1.8));
    // 中間用曲線接起來，離開和到達的方向才順
    const [a, a0, b, b1] = [leave[90], leave[88], arrive[0], arrive[2]];
    const pull = max(hypot(b[0] - a[0], b[1] - a[1]), R * 0.35) * 1.15;
    const [out, into] = [hypot(a[0] - a0[0], a[1] - a0[1]) || 1, hypot(b1[0] - b[0], b1[1] - b[1]) || 1];
    const bridge = Array.from({ length: 39 }, (_, k): [number, number, number, number] => {
      const f = (k + 1) / 40;
      const [h1, h2, h3, h4] = [2 * f ** 3 - 3 * f ** 2 + 1, f ** 3 - 2 * f ** 2 + f, 3 * f ** 2 - 2 * f ** 3, f ** 3 - f ** 2];
      const along = (i: 0 | 1) => h1 * a[i] + (h2 * (a[i] - a0[i]) * pull) / out + h3 * b[i] + (h4 * (b1[i] - b[i]) * pull) / into;
      return [along(0), along(1), 0.4 * sin(f * PI), -1];
    });
    let length = 0;
    const points = [...leave, ...bridge, ...arrive];
    const path = points.map((point, i): Ship['path'][number] => {
      if (i) length += hypot(point[0] - points[i - 1][0], point[1] - points[i - 1][1]);
      return [...point, length];
    });
    ships.push({ path, along: 0, length, who, speed: (74 + random() * 34) * (small ? 0.6 : 1) * ((width / 1440) * 0.4 + 0.6) });
  }
  function along({ path }: Ship, distance: number) {
    let i = 1;
    while (i < path.length - 1 && path[i][4] < distance) i++;
    const [a, b] = [path[i - 1], path[i]];
    const f = clamp((distance - a[4]) / (b[4] - a[4] || 1));
    const [x, y, depth] = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f);
    const earth = earths[b[3]];
    return { x, y, depth, hidden: Boolean(earth) && depth < 0 && hypot(x - earth.x, y - earth.y) < R * 0.995 };
  }
  function sail(dt: number) {
    if ((nextShip -= dt) < 0) {
      if (ships.length < MOST_SHIPS) launch();
      nextShip = 3 + random() * 6;
    }
    ships = ships.filter((ship) => (ship.along += ship.speed * dt) < ship.length);
    for (const ship of ships) {
      const now = along(ship, ship.along);
      const next = along(ship, min(ship.length, ship.along + 5));
      const fade = min(1, ship.along / 40, (ship.length - ship.along) / 50);
      const length = hypot(next.x - now.x, next.y - now.y) || 1;
      const [c, s] = [(next.x - now.x) / length, (next.y - now.y) / length];
      const flame: Rgb = day ? (ship.who ? [196, 92, 48] : [40, 110, 170]) : ship.who ? [255, 170, 96] : [126, 206, 255];
      for (let j = 22; j > 0; j--) {
        const { x, y, hidden } = along(ship, max(0, ship.along - (9 + j * 2.4) * Z));
        if (!hidden) blob(x, y, (2.6 - 0.06 * j) * Z + 0.6, flame, (1 - j / 23) ** 1.4 * 0.75 * fade);
      }
      if (now.hidden) continue;
      const zoom = (1.08 + 0.22 * now.depth) * (small ? 0.72 : 1);
      const [long, wide] = [20 * zoom, 9 * zoom];
      for (let y = floor(now.y - long - 2); y < now.y + long + 2; y++) for (let x = floor(now.x - long - 2); x < now.x + long + 2; x++) {
        const f = ((x - now.x) * c + (y - now.y) * s) / long;
        const g = abs((y - now.y) * c - (x - now.x) * s) / wide;
        if (abs(f) > 1) continue;
        const body = 0.42 * (1 - max(0, f) ** 1.6);
        const hull = max(body, f < 0.15 && f > -0.85 ? 0.42 + 0.62 * (0.15 - f) : 0);
        if (g > hull + 0.16) continue;
        const colour: Rgb = g > hull ? (day ? [30, 36, 50] : [8, 10, 18])
          : f > 0.18 && f < 0.55 && g < 0.18 ? (day ? [40, 96, 138] : [70, 130, 176])
          : g < body ? (day ? [252, 250, 244] : [242, 245, 250])
          : day ? [206, 210, 212] : [176, 186, 202];
        dab(x, y, colour, fade * (g > hull ? 0.9 : 1));
      }
      blob(now.x - c * long, now.y - s * long, 4.6 * zoom, ship.who ? [255, 196, 120] : [190, 234, 255], 0.95 * fade);
    }
  }

  // ---- 逃生船：偶爾一艘，往畫面外逃 ----
  let escape: Escape | null = null;
  let nextEscape = 4.5;
  function flee(dt: number) {
    if (!escape) {
      if ((nextEscape -= dt) > 0) return;
      const who = chance();
      const way = who ? -1 : 1;
      const from: Spot = [earths[who].x + way * 0.18 * R, earths[who].y + (who ? -0.44 : day ? 0.24 : 0.44) * R];
      const to: Spot = [who ? -130 : width + 130, height * ((who ? (small ? 0.17 : 0.13) : day ? 0.63 : small ? 0.82 : 0.79) + (random() - 0.5) * 0.05)];
      escape = { who, from, to, bend: [from[0] + way * R * 0.55, to[1] + (from[1] - to[1]) * 0.12], age: 0, speed: 1 / (8.5 + random() * 2), ambush: 0.34 + random() * 0.3, seed: random() * 90, sign: null };
    }
    const ship = escape;
    ship.age += dt * ship.speed;
    if (ship.age >= 1) {
      escape = null;
      nextEscape = 24 + random() * 30;
      return;
    }
    const place = (age: number): Spot => {
      const f = age * (0.35 + 0.65 * age);
      const u = 1 - f;
      const on = (i: 0 | 1) => u * u * ship.from[i] + 2 * u * f * ship.bend[i] + f * f * ship.to[i];
      return [on(0), on(1) + sin(age * 21 + ship.seed) * 1.6];
    };
    const [X, Y] = place(ship.age);
    const [X2, Y2] = place(ship.age + 0.012);
    const length = hypot(X2 - X, Y2 - Y) || 1;
    const [c, s] = [(X2 - X) / length, (Y2 - Y) / length];
    const grow = 0.45 + 0.55 * min(1, ship.age * 5);
    const [long, wide] = [(small ? 40 : 52) * grow, (small ? 11 : 14) * grow];
    for (let j = 46; j > 0; j--) {
      const age = ship.age - j * 0.0042;
      if (age < 0) continue;
      const [x, y] = place(age);
      const old = j / 46;
      blob(x - c * long, y - s * long, (3.5 + 9 * old) * Z, day ? mix([255, 168, 92], [250, 240, 228], min(1, old * 1.7)) : mix([255, 206, 140], [96, 72, 78], min(1, old * 1.8)), (1 - old) ** 1.3 * (day ? 0.85 : 0.62));
    }
    for (let j = 0; j < 9; j++) blob(X - c * (long + j * 3.4 * Z), Y - s * (long + j * 3.4 * Z), (8 - j * 0.75) * Z * (0.85 + 0.3 * random()), ember(0.98 - j * 0.075), 0.9);
    for (let y = floor(Y - long); y < Y + long; y++) for (let x = floor(X - long - 4); x < X + long + 4; x++) {
      const f = ((x - X) * c + (y - Y) * s) / long;
      const g = ((y - Y) * c - (x - X) * s) / wide;
      if (abs(f) > 1) continue;
      const body = 0.62 * (f > 0.62 ? sqrt(max(0, 1 - ((f - 0.62) / 0.38) ** 2)) : 1);
      const hull = max(body, f < -0.52 ? 0.62 + (0.75 * (-0.52 - f)) / 0.48 : 0);
      if (abs(g) > hull + 0.14) continue;
      if (abs(g) > hull) { dab(x, y, day ? [36, 42, 56] : [10, 12, 20], 0.85); continue; }
      let colour = mix(day ? [136, 146, 160] : [92, 102, 122], day ? [255, 254, 250] : [236, 240, 248], clamp(0.72 - g * (c > 0 ? 1 : -1) * 0.75));
      if (f > 0.6 && f < 0.78 && abs(g) < 0.3) colour = day ? [42, 98, 140] : [120, 200, 240];
      if (f < -0.8) colour = [196, 72, 48];
      dab(x, y, colour, 1);
    }
    ship.sign = grow > 0.95 ? [X, Y, c, s] : null;
    // 有人不想讓它走：在旁邊炸開，但沒打中
    if (ship.age > ship.ambush) {
      ship.ambush = 9;
      blasts.push({ earth: null, at: [X + (ship.who ? 1 : -1) * (50 + random() * 40) * Z, Y + (chance() ? 1 : -1) * (38 + random() * 16) * Z], age: 0, big: true, seed: random() * 90 });
    }
  }

  // ---- 開火的節奏 ----
  let idle = 0.2;
  let turn: 0 | 1 = 0;
  function order(dt: number) {
    if ((idle -= dt) > 0) return;
    // 兩邊輪流還擊，一直不停
    idle = 0.3 + random() * 0.6;
    turn = turn ? 0 : 1;
    fire(random() < 0.8 ? turn : chance());
  }

  return {
    colours,
    /** 往前走 dt 秒，回傳哪些格子要重畫 */
    step(dt: number) {
      const dirty = before;
      copyCells(before, still, colours);
      clock += dt;
      order(dt);
      if ((wait += dt) >= SLOW) {
        settle(wait, dirty);
        wait = 0;
      }
      glow();
      tumble(dt);
      crackle(dt);
      explode(dt);
      fly(dt);
      sail(dt);
      flee(dt);
      for (let i = 0; i < dirty.length; i++) dirty[i] |= touched[i];
      before = touched;
      touched = new Uint8Array(before.length);
      return dirty;
    },
    /** 逃生船上的字要寫在哪裡 */
    sign: () => escape?.sign ?? null,
  };
}
