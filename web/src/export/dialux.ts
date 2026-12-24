/**
 * A package for DIALux: the drawing of the scene and the lamps as files it imports.
 *
 * DIALux 4 keeps projects in `.dlx` — a closed binary that this app reads but cannot write; DIALux
 * evo's own format is closed too. What both take from the outside is DXF (the scene) and IES (the
 * luminaires), so the archive carries exactly those two, in metres and in cd/klm.
 */
import { strToU8, zipSync } from 'fflate';
import type { Project } from '../model';
import { sceneToDxf } from './dxfScene';
import { iesFiles } from './ies';
import { VERSION } from '../version';

export interface DialuxPackage {
  fileName: string;
  data: Uint8Array;
  /** Files inside, for the message the user sees. */
  files: string[];
}

/** Text shown in the README of the archive: what to do, in the order the work goes. */
export function dialuxReadme(project: Project, files: string[]): string {
  return [
    `Проект «${project.name}» — для DIALux`,
    `Сделано в «Свет поля», версия ${VERSION}.`,
    '',
    'Почему не .dlx',
    'Файл .dlx — закрытый двоичный формат DIALux 4. Эта программа его читает, но записать такой',
    'файл, который DIALux откроет как свой проект, невозможно: формат нигде не описан, а проверять',
    'запись не на чем. Поэтому в архиве лежит то, что DIALux импортирует сам:',
    '',
    '1. plan.dxf — план в метрах, слои:',
    '   KONTUR — площадка, MASTY — мачты (окружность и подпись «M1 h=12»),',
    '   SVETILNIKI — светильники с типом и мощностью,',
    '   PRICELY — куда смотрит каждый прибор (линия от мачты до точки прицела),',
    '   PLOSKOSTI — расчётные плоскости (прямоугольник и подпись с размером и высотой),',
    '   SETKA — расчётные точки плоскости, STENY — стены помещения, TRIBUNA — трибуны.',
    '   В DIALux: «Файл → Импорт → DXF» (в evo — вставить как чертёж сцены и попасть по нему',
    '   мачтами). Масштаб не спрашивают: файл в метрах.',
    '',
    '2. Светильники в папке ies — по файлу на тип, формат IESNA LM-63-2002.',
    '   В DIALux: «Файл → Импорт → Светильник» и выбрать .ies. Кривая силы света та же, что в',
    '   расчёте здесь, поэтому освещённость в DIALux сойдётся с нашим отчётом.',
    '',
    '3. Значения расчётных точек переносить не нужно: пересчитайте сцену в DIALux тем же',
    '   светильником. Расхождение будет только от того, как поставлены мачты, — а они в DXF',
    '   стоят там же, где в проекте.',
    '',
    `Файлов в архиве: ${files.length + 1} (plan.dxf и ${files.length} шт. .ies).`,
    '',
    'Обратно: .dlx из DIALux эта программа открывает — «Меню → Открыть файл…».',
  ].join('\n');
}

/** The archive the browser downloads: `plan.dxf`, `ies/*.ies` and a README. */
export function dialuxPackage(project: Project): DialuxPackage {
  const dxf = sceneToDxf(project);
  const lamps = iesFiles(project, `svet-pola ${VERSION}`);
  const names = ['plan.dxf', ...lamps.map((l) => `ies/${l.name}`), 'README.txt'];
  const files: Record<string, Uint8Array> = { 'plan.dxf': strToU8(dxf) };
  for (const lamp of lamps) files[`ies/${lamp.name}`] = strToU8(lamp.text);
  files['README.txt'] = strToU8(dialuxReadme(project, lamps.map((l) => l.name)));
  const data = zipSync(files, { level: 6 });
  const base = project.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'проект';
  return { fileName: `${base} — для DIALux.zip`, data, files: names };
}

/** Hands the archive to the browser as a download. */
export function downloadDialux(pkg: DialuxPackage) {
  const url = URL.createObjectURL(new Blob([pkg.data as unknown as BlobPart], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = pkg.fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
