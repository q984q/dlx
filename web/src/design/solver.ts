/**
 * Chooses how many luminaire groups to put on each candidate aim so that every surface meets
 * its requirement with as few groups as possible.
 *
 * A candidate (column) is what one group of luminaires adds to all judged points. First a
 * continuous fit finds which columns are useful and roughly how many are needed; then whole
 * groups are placed and moved about until the requirements hold, and removed while they still do.
 */

export interface Surface {
  /** Positions in a column and how many grid points each of them stands for. */
  index: Int32Array;
  weight: Float64Array;
  /** Required average and minimum, lx (0 = none). */
  avg: number;
  min: number;
  /** Required minimum / maximum and minimum / average (0 = none). */
  u1: number;
  u2: number;
}

export interface Problem {
  /** Values per column. */
  size: number;
  count: number;
  /** count × size values, column after column. */
  data: Float32Array;
  surfaces: Surface[];
  /** For each column, the columns that differ by a small change of aim. */
  neighbours: Int32Array[];
}

export interface Fit {
  /** Fractional number of groups per column. */
  x: Float64Array;
  total: number;
  /** Penalty of the continuous solution; large when the requirements cannot be reached. */
  penalty: number;
}

export interface Solution {
  /** Whole number of groups per column. */
  counts: Int32Array;
  total: number;
  feasible: boolean;
  penalty: number;
}

/** Safety margins, so that the figures still pass after rounding and on the real positions. */
const AVG_MARGIN = 1.02;
const RATIO_MARGIN = 1.015;

const random = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

function addColumn(problem: Problem, e: Float64Array, column: number, times: number) {
  const { data, size } = problem;
  const from = column * size;
  for (let i = 0; i < size; i++) e[i] += times * data[from + i];
}

/** Zero exactly when every requirement holds; otherwise grows with how badly they are missed. */
export function penalty(problem: Problem, e: Float64Array): number {
  let total = 0;
  for (const s of problem.surfaces) {
    const { index, weight } = s;
    let sum = 0;
    let points = 0;
    let min = Infinity;
    let max = 0;
    for (let k = 0; k < index.length; k++) {
      const v = e[index[k]];
      sum += weight[k] * v;
      points += weight[k];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const avg = sum / points;
    const target = s.avg * AVG_MARGIN;
    const floor = Math.max(s.u2 * RATIO_MARGIN * Math.max(avg, target), s.min * AVG_MARGIN, 1);
    const u1 = s.u1 * RATIO_MARGIN;
    const ceiling = u1 ? Math.max(floor, min) / u1 : Infinity;
    let squares = 0;
    for (let k = 0; k < index.length; k++) {
      const v = e[index[k]];
      if (v < floor) squares += weight[k] * ((floor - v) / floor) ** 2;
      else if (v > ceiling) squares += weight[k] * ((v - ceiling) / ceiling) ** 2;
    }
    total += (100 * squares) / points;
    if (avg < target) total += 20 * (1 - avg / target) + 1e-3;
    const exact = Math.max(s.u2 * RATIO_MARGIN * avg, s.min);
    if (min < exact) total += 5 * (1 - min / exact) + 1e-3;
    if (u1 && min < u1 * max) total += 5 * (1 - min / (u1 * max)) + 1e-3;
  }
  return total;
}

/**
 * Non-negative least squares towards a moving target: each value is pulled to the nearest one
 * that would satisfy the requirements (multiplicative updates).
 */
export function fit(problem: Problem, iterations = 260): Fit {
  const { data, size, count, surfaces } = problem;
  const x = new Float64Array(count);
  // Start with all columns equal, at roughly the required level.
  const all = new Float64Array(size);
  for (let j = 0; j < count; j++) addColumn(problem, all, j, 1);
  let start = 0;
  for (const s of surfaces) {
    let sum = 0;
    let points = 0;
    s.index.forEach((i, k) => {
      sum += s.weight[k] * all[i];
      points += s.weight[k];
    });
    if (sum > 0) start = Math.max(start, (s.avg * points) / sum);
  }
  x.fill(start);

  const e = new Float64Array(size);
  const omega = new Float64Array(size);
  const goal = new Float64Array(size);
  const up = new Float64Array(size);
  const down = new Float64Array(size);
  const live = Array.from({ length: count }, (_, j) => j);
  let sparsity = 0;

  for (let step = 0; step < iterations; step++) {
    e.fill(0);
    for (const j of live) addColumn(problem, e, j, x[j]);
    for (const s of surfaces) {
      const { index, weight } = s;
      let sum = 0;
      let points = 0;
      let min = Infinity;
      for (let k = 0; k < index.length; k++) {
        sum += weight[k] * e[index[k]];
        points += weight[k];
        min = Math.min(min, e[index[k]]);
      }
      const avg = sum / points;
      const target = s.avg * AVG_MARGIN * 1.01;
      const floor = Math.max(s.u2 * 1.05 * Math.max(avg, target), s.min * 1.05, 0.05 * target);
      const u1 = s.u1 * 1.05;
      const ceiling = u1 ? Math.max(floor, min) / u1 : Infinity;
      const lift = avg > 0 ? Math.max(1, target / avg) : 1;
      for (let k = 0; k < index.length; k++) {
        const i = index[k];
        goal[i] = Math.min(ceiling, Math.max(floor, e[i] * lift));
        omega[i] = weight[k] / (points * floor * floor);
      }
    }
    for (let i = 0; i < size; i++) {
      up[i] = omega[i] * goal[i];
      down[i] = omega[i] * e[i];
    }
    let scale = 0;
    for (const j of live) {
      const from = j * size;
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i++) {
        a += data[from + i] * up[i];
        b += data[from + i] * down[i];
      }
      scale += b;
      x[j] *= a / (b + sparsity || 1);
    }
    // A small cost per group makes the solution use the columns that give the most useful light.
    if (step === 40) sparsity = (0.012 * scale) / live.length;
    if (step % 40 === 39) {
      const largest = live.reduce((m, j) => Math.max(m, x[j]), 0);
      for (let k = live.length - 1; k >= 0; k--) {
        if (x[live[k]] < largest * 1e-3) {
          x[live[k]] = 0;
          live[k] = live[live.length - 1];
          live.pop();
        }
      }
    }
  }
  e.fill(0);
  let total = 0;
  for (const j of live) {
    addColumn(problem, e, j, x[j]);
    total += x[j];
  }
  return { x, total, penalty: penalty(problem, e) };
}

/** For every value, the columns that light it most: where to move a group to brighten a dark spot. */
function brightest(problem: Problem, keep = 12): Int32Array[] {
  const { data, size, count } = problem;
  return Array.from({ length: size }, (_, i) => {
    const best: number[] = [];
    const value = (j: number) => data[j * size + i];
    for (let j = 0; j < count; j++) {
      if (best.length < keep) {
        best.push(j);
        best.sort((a, b) => value(b) - value(a));
      } else if (value(j) > value(best[keep - 1])) {
        let k = keep - 1;
        while (k > 0 && value(best[k - 1]) < value(j)) {
          best[k] = best[k - 1];
          k--;
        }
        best[k] = j;
      }
    }
    return Int32Array.from(best);
  });
}

class Search {
  readonly counts: Int32Array;
  total = 0;
  private readonly e: Float64Array;
  private readonly trial: Float64Array;
  private readonly lighters: Int32Array[];
  private readonly next = random(12345);
  value = Infinity;

  constructor(private readonly problem: Problem) {
    this.counts = new Int32Array(problem.count);
    this.e = new Float64Array(problem.size);
    this.trial = new Float64Array(problem.size);
    this.lighters = brightest(problem);
    this.value = penalty(problem, this.e);
  }

  private put(column: number, times: number) {
    this.counts[column] += times;
    this.total += times;
    addColumn(this.problem, this.e, column, times);
  }

  private used(): number[] {
    const out: number[] = [];
    this.counts.forEach((n, j) => n > 0 && out.push(j));
    return out;
  }

  /** Penalty after moving one group from column `from` to `to` (−1 = none). */
  private trialValue(from: number, to: number): number {
    const { data, size } = this.problem;
    const trial = this.trial;
    trial.set(this.e);
    if (from >= 0) {
      const o = from * size;
      for (let i = 0; i < size; i++) trial[i] -= data[o + i];
    }
    if (to >= 0) {
      const o = to * size;
      for (let i = 0; i < size; i++) trial[i] += data[o + i];
    }
    return penalty(this.problem, trial);
  }

  private apply(from: number, to: number, value: number) {
    if (from >= 0) this.put(from, -1);
    if (to >= 0) this.put(to, 1);
    this.value = value;
  }

  /** The value in each surface that is furthest below what it should be. */
  private darkest(): number[] {
    return this.problem.surfaces.map((s) => s.index.reduce((low, i) => (this.e[i] < this.e[low] ? i : low), s.index[0]));
  }

  /** Adds the group that helps most. */
  add() {
    let best = 0;
    let value = Infinity;
    for (let j = 0; j < this.problem.count; j++) {
      const v = this.trialValue(-1, j);
      if (v < value) [best, value] = [j, v];
    }
    // Once everything passes, any column that keeps it passing is as good as another.
    this.apply(-1, best, value);
  }

  /** Removes the group that is missed least. */
  remove() {
    let best = -1;
    let value = Infinity;
    for (const j of this.used()) {
      const v = this.trialValue(j, -1);
      if (v < value) [best, value] = [j, v];
    }
    if (best >= 0) this.apply(best, -1, value);
  }

  /** Moves groups one at a time while that lowers the penalty. */
  improve(passes = 40) {
    const { count, neighbours } = this.problem;
    for (let pass = 0; pass < passes && this.value > 0; pass++) {
      let moved = false;
      for (const from of this.used()) {
        if (!this.counts[from]) continue;
        const candidates = [...neighbours[from]];
        for (const i of this.darkest()) candidates.push(...this.lighters[i]);
        for (let k = 0; k < 10; k++) candidates.push(Math.floor(this.next() * count));
        for (const to of candidates) {
          if (to === from) continue;
          const v = this.trialValue(from, to);
          if (v < this.value - 1e-9) {
            this.apply(from, to, v);
            moved = true;
            break;
          }
        }
        if (!this.value) break;
      }
      if (!moved) break;
    }
  }

  /** Shakes a stuck solution: moves a few random groups somewhere else and improves again. */
  shake(rounds: number) {
    for (let round = 0; round < rounds && this.value > 0; round++) {
      const before = { counts: this.counts.slice(), value: this.value };
      for (let k = 0; k < 2 + (round % 3); k++) {
        const used = this.used();
        if (!used.length) break;
        const from = used[Math.floor(this.next() * used.length)];
        const near = this.problem.neighbours[from];
        const to = near.length && this.next() < 0.7 ? near[Math.floor(this.next() * near.length)] : Math.floor(this.next() * this.problem.count);
        this.apply(from, to, this.trialValue(from, to));
      }
      this.improve(12);
      if (this.value >= before.value) this.restore(before.counts);
    }
  }

  restore(counts: Int32Array) {
    this.counts.fill(0);
    this.e.fill(0);
    this.total = 0;
    counts.forEach((n, j) => n && this.put(j, n));
    this.value = penalty(this.problem, this.e);
  }

  /** Places `n` groups that together come closest to the continuous solution. */
  approximate(x: Float64Array, n: number) {
    const { data, size, count } = this.problem;
    const wanted = new Float64Array(size);
    let sum = 0;
    for (let j = 0; j < count; j++) {
      if (!x[j]) continue;
      addColumn(this.problem, wanted, j, x[j]);
      sum += x[j];
    }
    if (sum) for (let i = 0; i < size; i++) wanted[i] *= n / sum;
    const weight = new Float64Array(size);
    for (const s of this.problem.surfaces) {
      s.index.forEach((i, k) => (weight[i] = s.weight[k] / (s.avg * s.avg)));
    }
    const candidates: number[] = [];
    x.forEach((v, j) => v > 0 && candidates.push(j));
    for (let unit = 0; unit < n && candidates.length; unit++) {
      let best = candidates[0];
      let value = Infinity;
      for (const j of candidates) {
        const o = j * size;
        let change = 0;
        for (let i = 0; i < size; i++) change += weight[i] * data[o + i] * (data[o + i] - 2 * (wanted[i] - this.e[i]));
        if (change < value) [best, value] = [j, change];
      }
      this.put(best, 1);
    }
    this.value = penalty(this.problem, this.e);
  }

  solution(): Solution {
    return { counts: this.counts.slice(), total: this.total, feasible: this.value === 0, penalty: this.value };
  }

  /** Whether every surface is at least as bright on average as required. */
  brightEnough(): boolean {
    return this.problem.surfaces.every((s) => {
      let sum = 0;
      let points = 0;
      s.index.forEach((i, k) => {
        sum += s.weight[k] * this.e[i];
        points += s.weight[k];
      });
      return sum >= s.avg * points;
    });
  }
}

/** Whole groups per column: the fewest found that meet every requirement, else the closest miss. */
export function solve(problem: Problem, start: Fit, maxGroups: number): Solution {
  const search = new Search(problem);
  const guess = Math.max(1, Math.min(maxGroups, Math.round(start.total)));
  search.approximate(start.x, guess);
  search.improve();
  search.shake(12);

  if (search.value > 0) {
    // More groups until it passes, or until more of them no longer help.
    const note = () => ({ ...search.solution(), bright: search.brightEnough() });
    const first = note();
    const tried = [first];
    let record = search.value;
    let stale = 0;
    while (search.total < maxGroups && stale < 6 + guess / 10) {
      search.add();
      search.improve();
      search.shake(6);
      tried.push(note());
      if (search.value === 0) break;
      stale = search.value < record * 0.95 ? 0 : stale + 1;
      record = Math.min(record, search.value);
    }
    if (search.value > 0) {
      // Nothing passes. Show about the smallest number that is bright enough, evened out a little;
      // the continuous fit may have started far above it.
      search.restore(first.counts);
      while (search.total > 1 && search.brightEnough() && search.value > 0) {
        search.remove();
        search.improve(6);
        tried.push(note());
      }
      tried.sort((a, b) => a.total - b.total);
      const bright = tried.filter((t) => t.bright);
      if (!bright.length) return tried.reduce((a, b) => (b.penalty < a.penalty ? b : a));
      const near = bright.filter((t) => t.total <= bright[0].total * 1.3);
      const lowest = Math.min(...near.map((t) => t.penalty));
      return near.find((t) => t.penalty <= lowest * 1.15)!;
    }
  }

  // Fewer groups while everything still passes.
  let passing = search.solution();
  while (search.total > 1) {
    search.remove();
    search.improve();
    // Fewer tries for large counts, where each one costs much more.
    search.shake(Math.max(5, Math.min(20, Math.round(800 / search.total))));
    if (search.value > 0) break;
    passing = search.solution();
  }
  return passing;
}
