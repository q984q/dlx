/**
 * The installation sheet: exactly what a fitter needs to put the light up the way it was calculated —
 * coordinates, mounting height, tilt, azimuth, spin and the point on the ground the optical axis hits.
 * Nothing here is rounded for looks: the same numbers the calculation used.
 */
import type { Project } from '../model';
import { aimPoint, orientationOf } from '../calc/orientation';
import { groundHeight, masts } from '../project/edit';

export interface MountRow {
  /** Group on site: М1 for a mast, С1 for a ceiling luminaire. */
  group: string;
  /** Number inside the group. */
  n: number;
  /** 1-based index of the type in the project. */
  type: number;
  x: number;
  y: number;
  z: number;
  tilt: number;
  azimuth: number;
  spin: number;
  /** Point on the ground the optical axis hits, m. */
  aim: [number, number] | null;
  flux: number;
  power: number;
}

export function mountingRows(project: Project): MountRow[] {
  const ground = groundHeight(project);
  const prefix = project.room ? 'С' : 'М';
  return masts(project).flatMap((mast) =>
    mast.lums.map((lum, k) => {
      const aim = orientationOf(lum.rot);
      const target = aimPoint(lum.pos, lum.rot, ground);
      return {
        group: `${prefix}${mast.id + 1}`,
        n: k + 1,
        type: project.types.findIndex((t) => t.id === lum.typeId) + 1,
        x: lum.pos[0],
        y: lum.pos[1],
        z: lum.pos[2],
        tilt: aim.tilt,
        azimuth: aim.azimuth,
        spin: aim.spin,
        aim: target ? [target[0], target[1]] : null,
        flux: lum.flux,
        power: lum.power,
      };
    }),
  );
}

const num = (v: number, digits = 2) => v.toFixed(digits).replace('.', ',');

/** The same sheet as a file for Excel: semicolons and commas, as Russian Excel expects. */
export function mountingCsv(project: Project, date = new Date()): string {
  const ground = groundHeight(project);
  const lines = [
    `Проект;${project.name}`,
    `Файл;${project.source || '—'}`,
    `Дата;${date.toLocaleDateString('ru-RU')}`,
    `Коэффициент эксплуатации;${num(project.maintenance)}`,
    `Отметка земли, м;${num(ground)}`,
    '',
    'Группа;№;Тип;X, м;Y, м;Высота установки, м;Наклон от вертикали, °;Азимут, °;Поворот, °;Прицел X, м;Прицел Y, м;Поток, лм;Мощность, Вт',
    ...mountingRows(project).map((r) =>
      [
        r.group,
        r.n,
        r.type,
        num(r.x),
        num(r.y),
        num(r.z),
        num(r.tilt, 1),
        num(r.azimuth, 1),
        num(r.spin, 1),
        r.aim ? num(r.aim[0]) : '',
        r.aim ? num(r.aim[1]) : '',
        Math.round(r.flux),
        Math.round(r.power),
      ].join(';'),
    ),
  ];
  return lines.join('\r\n');
}

/** Hands the spreadsheet to the browser as a download. */
export function downloadCsv(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([`\ufeff${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
