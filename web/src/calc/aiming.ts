/**
 * Как прожекторы должны стоять и куда смотреть — проверка по правилам, а не на глаз.
 *
 * Числа взяты из пособия FIFA/Philips «Руководство по искусственному освещению футбольных полей»
 * и практики монтажа; каждое правило подписано в `docs/Углы лучей и наводка.md`. Модуль ничего не
 * меняет в проекте: он отвечает на вопрос «эта опора поставлена и наведена по правилам или нет».
 */
import { beamAngle } from './beam';
import { AIM_REACH, BIG_FIELD, GOAL_WEDGE, MAX_TILT, MIN_ELEVATION, MIN_MAST, SAFE_BAND, SMALL_BAND } from './limits';
import { aimPoint, orientationOf } from './orientation';
import type { Luminaire, LumType, Project } from '../model';
import { groundHeight, masts } from '../project/edit';
import { fieldOf, pitchFrame } from '../project/frame';
import { markingOf } from '../render/markings';

// Пределы живут в `calc/limits`: их же берёт автоматическая наводка в `project/edit`.
export { AIM_REACH, BIG_FIELD, GOAL_WEDGE, MAX_TILT, MIN_ELEVATION, MIN_MAST, SAFE_BAND, SMALL_BAND };

const RAD = Math.PI / 180;
/** Углы печатаются с десятой долей: «65°» при фактических 64,8° читается как нулевой запас. */
const one = (v: number) => v.toFixed(1).replace('.', ',');
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export type AdviceId = 'tilt' | 'elevation' | 'height' | 'band' | 'wedge' | 'reach' | 'quadrant';

export interface Advice {
  id: AdviceId;
  ok: boolean;
  /**
   * Правило практики, а не нормы: FIFA задаёт только уклон оси (70°) и слепящее действие, всё
   * остальное — рекомендации пособия и монтажной практики. Такие строки показываются жёлтым, а не
   * красным: их нарушение — повод подумать, а не брак проекта.
   */
  soft?: boolean;
  /** Что получилось и по какому правилу — с числами, чтобы это можно было проверить рулеткой. */
  text: string;
}

/** Угол наклона оптической оси прибора к вертикали, градусы. */
export const tiltOf = (lum: Luminaire): number => orientationOf(lum.rot).tilt;

/** Самая дальняя точка прицеливания прибора: от него до пересечения оси с землёй, м. */
export function throwOf(project: Project, lum: Luminaire): number | undefined {
  const target = aimPoint(lum.pos, lum.rot, groundHeight(project));
  if (!target) return undefined;
  return Math.hypot(target[0] - lum.pos[0], target[1] - lum.pos[1], target[2] - lum.pos[2]);
}

/**
 * Пятно луча на земле при отвесном падении: `∅ = 2 · d · tg(θ/2)`. Наклон вытягивает круг в
 * эллипс, поэтому число — оценка «сколько поля накрывает один прибор», а не точная граница.
 */
export const footprint = (beam: number, distance: number): number => 2 * distance * Math.tan((beam / 2) * RAD);

/** Угол, которым накрывается полоса шириной `cell` с расстояния `distance`: `θ = 2 · atg(cell / 2d)`. */
export const beamFor = (cell: number, distance: number): number => 2 * Math.atan(cell / (2 * Math.max(distance, 0.01))) / RAD;

/** Полуширина и полувысота поля в координатах поля — по ним считаются полосы вокруг кромки. */
function frameSize(project: Project) {
  const field = fieldOf(project);
  if (!field) return undefined;
  const frame = pitchFrame(field);
  return { frame, halfLength: frame.length / 2, halfWidth: frame.width / 2, ground: frame.ground };
}

/** Расстояние от точки до прямоугольника поля: 0 внутри, дальше — до ближайшей кромки, м. */
export function distanceToField(project: Project, x: number, y: number): number | undefined {
  const size = frameSize(project);
  if (!size) return undefined;
  const [u, v] = size.frame.local(x, y);
  const du = Math.max(0, Math.abs(u) - size.halfLength);
  const dv = Math.max(0, Math.abs(v) - size.halfWidth);
  return Math.hypot(du, dv);
}

/**
 * Опора в 10°-клине за линией ворот: вратарь смотрит в сторону углового флажка, и опора в этом
 * клине закрывает ему поле. Клину соответствует `|v| < (|u| − L/2) · tg 10°` за воротами.
 */
export function inGoalWedge(project: Project, x: number, y: number): boolean {
  const size = frameSize(project);
  if (!size) return false;
  const [u, v] = size.frame.local(x, y);
  const behind = Math.abs(u) - size.halfLength;
  return behind > 0 && Math.abs(v) < behind * Math.tan(GOAL_WEDGE * RAD);
}

/**
 * Проверка одной мачты: место, высота, наклон приборов и дальность прицеливания. Каждая строка —
 * с числом, чтобы её можно было сверить с проектом и с рулеткой на объекте.
 */
export function mastAdvice(project: Project, poleId: number): Advice[] {
  const mast = masts(project).find((m) => m.id === poleId);
  if (!mast) return [];
  const out: Advice[] = [];
  const ground = groundHeight(project);
  const size = frameSize(project);
  const room = Boolean(project.room);
  // Правила стадиона — про ворота и большую кромку: у тенниса и баскетбола своя практика.
  const sport = markingOf(project);
  const goalSport = sport === 'football' || sport === 'futsal' || sport === 'rugby' || sport === 'field-hockey';
  const band = size && size.frame.length >= BIG_FIELD ? SAFE_BAND : SMALL_BAND;

  // 1. Наклон осей: самый «лежащий» прибор задаёт вердикт для мачты.
  const tilt = Math.max(...mast.lums.map(tiltOf));
  out.push({
    id: 'tilt',
    soft: false,
    ok: tilt <= MAX_TILT + 1e-9,
    text:
      tilt <= MAX_TILT
        ? `Уклон оси ${one(tilt)}° — не больше ${MAX_TILT}° (запас ${one(MAX_TILT - tilt)}°)`
        : `Уклон оси ${one(tilt)}° — больше ${MAX_TILT}°: луч уходит в горизонт и слепит`,
  });

  if (size && !room) {
    const [u, v] = size.frame.local(mast.x, mast.y);
    const distance = Math.hypot(u, v);

    // 2. Высота против удаления: линия от центра поля к нижнему прибору не ниже 25°. Правило
    //    пособия для соревновательных объектов: у низких мачт тренировочных полей оно недостижимо,
    //    и о них говорит строка про 15 м, а не двойной упрёк.
    const low = Math.min(...mast.lums.map((l) => l.pos[2]));
    const elevation = distance > 0.01 ? Math.atan2(low - ground, distance) / RAD : 90;
    const need = distance * Math.tan(MIN_ELEVATION * RAD);
    if (mast.z >= MIN_MAST) out.push({
      id: 'elevation',
      soft: true,
      ok: elevation >= MIN_ELEVATION - 1e-9,
      text:
        elevation >= MIN_ELEVATION
          ? `От центра поля ${one(elevation)}° (норма ≥ ${MIN_ELEVATION}°): высота ${one(low)} м при удалении ${distance.toFixed(0)} м`
          : `От центра поля ${one(elevation)}° — меньше ${MIN_ELEVATION}°: для этого удаления нужно не ниже ${one(need)} м`,
    });

    // 3. Полоса вокруг поля: 5 м у большого поля, 3 м у малой площадки.
    const toField = distanceToField(project, mast.x, mast.y)!;
    out.push({
      id: 'band',
      soft: true,
      ok: toField >= band - 1e-9,
      text:
        toField < 0.01
          ? 'Опора стоит на поле — выносите за кромку'
          : toField < band
            ? `До кромки ${toField.toFixed(1)} м — практика ≥ ${band} м`
            : `До кромки ${toField.toFixed(1)} м (практика ≥ ${band} м)`,
    });

    // 4. Клин за воротами: обзор вратаря. Только у игры с воротами — на беговой дорожке его нет.
    if (goalSport && inGoalWedge(project, mast.x, mast.y)) {
      out.push({
        id: 'wedge',
        soft: true,
        ok: false,
        text: `Опора в ${GOAL_WEDGE}°-клине за линией ворот — закройте обзор вратарю`,
      });
    }

    // 5. Практика: мачты ниже 15 м не рекомендуются.
    out.push({
      id: 'height',
      soft: true,
      ok: mast.z >= MIN_MAST,
      text: mast.z >= MIN_MAST ? `Высота ${mast.z.toFixed(1)} м — не ниже ${MIN_MAST} м` : `Высота ${mast.z.toFixed(1)} м ниже ${MIN_MAST} м: практика не рекомендует`,
    });

    // 6. Прицел не дальше двух высот: иначе луч ложится скользом и слепит.
    const reach = Math.max(
      ...mast.lums.map((l) => {
        const target = aimPoint(l.pos, l.rot, ground);
        return target ? Math.hypot(target[0] - l.pos[0], target[1] - l.pos[1]) : 0;
      }),
    );
    const allowed = AIM_REACH * Math.max(0.1, mast.z - ground);
    out.push({
      id: 'reach',
      soft: true,
      ok: reach <= allowed + 1e-9,
      text:
        reach <= allowed
          ? `Дальность прицела ${reach.toFixed(0)} м — не больше ${allowed.toFixed(0)} м (2 высоты)`
          : `Дальность прицела ${reach.toFixed(0)} м — больше ${allowed.toFixed(0)} м (2 высоты): луч ложится скользом`,
    });

    // 7. Свой квадрант: прожекторы мачты светят в её четверть поля, а не через всё поле.
    const own = mast.lums.filter((l) => {
      const target = aimPoint(l.pos, l.rot, ground);
      if (!target) return false;
      const [tu, tv] = size.frame.local(target[0], target[1]);
      return Math.abs(tu) <= size.halfLength && Math.abs(tv) <= size.halfWidth && Math.sign(tu) === Math.sign(u || 1);
    }).length;
    out.push({
      id: 'quadrant',
      soft: true,
      ok: own >= Math.ceil(mast.lums.length / 2),
      text: `${own} из ${mast.lums.length} приборов светят в свою половину поля — правило «каждая мачта освещает ближний квадрант»`,
    });
  }

  return out;
}

/** Пятно луча прибора на его точке прицеливания: сколько поля накрывает один прибор, м. */
export function footprintOf(project: Project, lum: Luminaire, types: LumType[]): { beam: number; label: string } | undefined {
  const type = types.find((t) => t.id === lum.typeId);
  const distance = throwOf(project, lum);
  if (!type || distance === undefined) return undefined;
  const beam = beamAngle(type.photometry, 0);
  return { beam, label: `Луч ${Math.round(beam)}° на ${distance.toFixed(0)} м — пятно ∅ ${footprint(beam, distance).toFixed(0)} м` };
}

/** Сводка по всем опорам: сколько из них проходит каждое правило — для карточки «Проект». */
export function projectAdvice(project: Project): { id: AdviceId; failed: number; total: number }[] {
  const rows = new Map<AdviceId, { failed: number; total: number }>();
  for (const mast of masts(project)) {
    for (const item of mastAdvice(project, mast.id)) {
      const row = rows.get(item.id) ?? { failed: 0, total: 0 };
      row.total += 1;
      if (!item.ok) row.failed += 1;
      rows.set(item.id, row);
    }
  }
  return [...rows].map(([id, row]) => ({ id, ...row }));
}

/** Запас по наклону до предела, градусы: удобно, когда тянешь прицел мышью. */
export const tiltRoom = (lum: Luminaire): number => clamp(MAX_TILT - tiltOf(lum), -90, 90);
