import { contour, niceLevels, type Loop } from '../core/contour';
import { Field, HORIZONTAL } from '../core/lighting';
import type { Project, Rect } from '../core/project';

/** Подробная карта освещённости территории: значения в узлах и готовые контуры уровней. */
export class MapField {
  private field: Field | null = null;
  private key = '';
  private scaled = 0;
  rect: Rect = { cx: 0, cy: 0, l: 1, w: 1 };
  nx = 0;
  ny = 0;
  levels: number[] = [];
  loops: Loop[][] = [];
  max = 0;

  /** Обновляет карту под проект; z — высота расчётной плоскости. Возвращает true, если картина изменилась. */
  update(project: Project, z: number, detail = 9000): boolean {
    const rect = project.ground;
    const key = JSON.stringify([rect, z, detail]);
    if (key !== this.key) {
      this.key = key;
      this.rect = rect;
      const step = Math.max(0.4, Math.sqrt((rect.l * rect.w) / detail));
      this.nx = Math.max(8, Math.round(rect.l / step) + 1);
      this.ny = Math.max(8, Math.round(rect.w / step) + 1);
      const points = new Float64Array(this.nx * this.ny * 3);
      let k = 0;
      for (let j = 0; j < this.ny; j++) {
        for (let i = 0; i < this.nx; i++) {
          points[k++] = rect.cx - rect.l / 2 + (i / (this.nx - 1)) * rect.l;
          points[k++] = rect.cy - rect.w / 2 + (j / (this.ny - 1)) * rect.w;
          points[k++] = z;
        }
      }
      this.field = new Field(points, [HORIZONTAL]);
      this.scaled = 0;
    }
    const changed = this.field!.update(project);
    if (!changed && this.scaled === project.maintenance) return false;
    this.scaled = project.maintenance;
    const { sum } = this.field!;
    let max = 0;
    for (let i = 0; i < sum.length; i++) if (sum[i]! > max) max = sum[i]!;
    this.max = max * project.maintenance;
    this.levels = niceLevels(this.max);
    this.loops = this.levels.map((v) => contour(sum, this.nx, this.ny, v / project.maintenance));
    return true;
  }

  /** Освещённость в узлах, лк, без коэффициента эксплуатации. */
  get values(): Float64Array {
    return this.field!.sum;
  }

  /** Освещённость в произвольной точке территории, лк, или null за её пределами. */
  sample(x: number, y: number): number | null {
    const { cx, cy, l, w } = this.rect;
    const u = ((x - cx) / l + 0.5) * (this.nx - 1);
    const v = ((y - cy) / w + 0.5) * (this.ny - 1);
    if (!this.field || u < 0 || v < 0 || u > this.nx - 1 || v > this.ny - 1) return null;
    const i = Math.min(this.nx - 2, Math.floor(u));
    const j = Math.min(this.ny - 2, Math.floor(v));
    const fu = u - i;
    const fv = v - j;
    const s = this.field.sum;
    const at = (a: number, b: number) => s[b * this.nx + a]!;
    const e = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
    return Math.max(0, e) * this.scaled;
  }

  /** Номер полосы: 0 — ниже первого уровня. */
  bandOf(lux: number): number {
    let i = 0;
    while (i < this.levels.length && lux >= this.levels[i]!) i++;
    return i;
  }
}
