import { aimAngles } from './angles';
import { hallSpots, mastSpots, suggestHeight, type Layout } from './design';
import type { Results } from './lighting';
import { aimPolicy, check, NORMS, normTitle, suggestNorm, type Criterion, type Norm } from './norms';
import { summarize } from './photometry';
import { typeOf, type Project } from './project';
import { mastIssues } from './rules';
import { zoneOf } from './zones';
import { hallOf, mountHeight } from './hall';

/**
 * Рекомендации по проекту: что именно не сходится с нормой и что с этим делать.
 * Правила опираются на требования класса и на геометрию установки — высоту мачт,
 * раскладку, наклон лучей, — поэтому совет каждый раз конкретный: не «повысьте
 * равномерность», а «добавьте 12 прожекторов» или «поднимите мачты с 12 до 35 м».
 */

export type AdviceTone = 'ok' | 'warn' | 'fail';

export interface Advice {
  id: string;
  tone: AdviceTone;
  title: string;
  body: string;
}

/** Число по-русски: запятая в дробях, без хвостовых нулей. */
const rus = (v: number, digits = 0) => {
  if (!Number.isFinite(v)) return '—';
  const fixed = v.toFixed(digits);
  return (digits > 0 ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed).replace('.', ',');
};

/** Русское склонение: 1 прожектор, 2 прожектора, 5 прожекторов. */
const plural = (n: number, forms: [string, string, string]) => {
  const tail = Math.abs(n) % 100;
  const last = tail % 10;
  if (tail > 10 && tail < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  return last === 1 ? forms[0] : forms[2];
};
const lamps = (n: number) => plural(n, ['прожектор', 'прожектора', 'прожекторов']);
const lampsGen = (n: number) => plural(n, ['прожектора', 'прожекторов', 'прожекторов']);
const mastsWord = (n: number) => plural(n, ['мачта', 'мачты', 'мачт']);
const spotsWord = (n: number) => plural(n, ['точка установки', 'точки установки', 'точек установки']);
const pointsWord = (n: number) => plural(n, ['точка', 'точки', 'точек']);

/** Раскладка мачт — чтобы понять, как поднимать установку. */
function layoutOf(project: Project): Layout {
  const { pitch } = project;
  const n = project.masts.length;
  const outX = n > 0 && project.masts.every((m) => Math.abs(m.x - pitch.cx) > pitch.l / 2 + 0.5);
  const outY = n > 0 && project.masts.every((m) => Math.abs(m.y - pitch.cy) > pitch.w / 2 + 0.5);
  if (n <= 4) return outX && outY ? 'corners' : 'sides4';
  if (n <= 6) return 'sides6';
  return n <= 8 ? 'sides8' : 'mixed8';
}

const offsetOf = (project: Project): number => {
  const half = { x: project.pitch.l / 2, y: project.pitch.w / 2 };
  const out = project.masts.map((m) => Math.max(Math.abs(m.x - project.pitch.cx) - half.x, Math.abs(m.y - project.pitch.cy) - half.y));
  const avg = out.reduce((a, b) => a + b, 0) / Math.max(1, out.length);
  return Math.max(3, Math.round(avg * 10) / 10);
};

/** Нынешняя раскладка мачт — от неё зависят советы по высоте и перестройке. */
export const mastLayout = (project: Project): Layout => layoutOf(project);

/** Средний отступ мачт от бровки, м: по нему подбирается высота и перестраивается раскладка. */
export const mastOffset = (project: Project): number => offsetOf(project);

/**
 * Высота мачт, при которой лучи ложатся на поле ровнее всего. Для классов с вертикальными
 * плоскостями её приходится поднимать: поперёк поля свет идёт только с высоких мачт, иначе
 * вертикальная освещённость не добирается даже при большом потоке.
 */
export function wishHeight(project: Project, norm?: Norm): number {
  const layout = layoutOf(project);
  const offset = offsetOf(project);
  const base = suggestHeight(layout, project.pitch.l, project.pitch.w, offset);
  // В зале выше перекрытия прожектор не повесить: желаемая высота упирается в потолок или свод.
  const hall = hallOf(project);
  const ceiling = hall ? mountHeight(hall) : 50;
  if (!norm?.ev) return Math.min(base, ceiling);
  const spots = hall ? hallSpots(layout, project.pitch.l, project.pitch.w, offset) : mastSpots(layout, project.pitch.l, project.pitch.w, offset);
  const spot = spots[0]!;
  const reach = layout === 'corners' || layout === 'mixed8' ? Math.hypot(...spot) : Math.abs(spot[1]);
  const tall = Math.ceil((reach * Math.tan((40 * Math.PI) / 180)) / 5) * 5;
  return Math.min(ceiling, Math.max(base, tall));
}

export function advice(project: Project, norm: Norm, results: Results, criteria: Criterion[]): Advice[] {
  const out: Advice[] = [];
  const room = hallOf(project);
  const hall = room !== null;
  const fifa = norm.grid === 'fifa';
  const eh = fifa ? results.fifa.eh : results.main;
  const failed = (id: string) => criteria.find((c) => c.id === id)?.status === 'fail';
  const required = norm.eh.avg ?? 0;
  const count = project.luminaires.length;
  const area = project.pitch.l * project.pitch.w;
  const heights = project.masts.map((m) => m.h);
  const tallest = heights.length ? Math.max(...heights) : 0;
  const layout = layoutOf(project);
  const wantHeight = wishHeight(project, norm);
  // Установка построена: высоту и места мачт не трогаем, свет добираем прицелами и лампами.
  const locked = !!project.heightLocked;
  const corners = layout === 'corners';

  if (count === 0) {
    return [
      {
        id: 'empty',
        tone: 'fail',
        title: 'В проекте нет прожекторов',
        body: 'Добавьте прожекторы на мачты в свойствах проекта или нажмите «Подобрать» — иначе считать нечего и все точки поля будут тёмными.',
      },
    ];
  }

  if (locked) {
    const reach = criteria.filter((c) => c.status !== 'info');
    const passed = reach.filter((c) => c.status !== 'fail').length;
    // Честный класс — самый строгий из тех, что установка проходит целиком, а не «по средней».
    const best = [...NORMS]
      .sort((a, b) => (b.eh.avg ?? 0) - (a.eh.avg ?? 0))
      .find((n) => check(n, results).every((c) => c.status !== 'fail'));
    out.push({
      id: 'locked',
      tone: passed === reach.length ? 'ok' : 'warn',
      title: hall ? 'Высота подвеса зафиксирована — поднимать в советах не будем' : 'Высота мачт зафиксирована — подъёма в советах не будет',
      body:
        `${hall ? 'Подвесы остаются' : 'Мачты остаются'} ${rus(tallest, hall ? 1 : 0)} м, как на объекте. Ровность и слепящее действие доводим прицелами, нехватку света — ` +
        `более мощными лампами или добавкой прожекторов на эти же мачты.` +
        (best
          ? best.id === norm.id
            ? ' Такой свет полностью проходит выбранный класс — менять нечего.'
            : ` Целиком по факту проходит класс «${normTitle(best)}»: если ТЗ требует большего, нужна реконструкция, иначе честно согласовать этот класс.`
          : ' Целиком не проходит ни один класс — начинать стоит с прицелов и кривых силы света.'),
    });
  }

  const blind = project.luminaires.filter((l) => {
    const type = typeOf(project, l);
    return !type || summarize(type).peak <= 0;
  }).length;
  if (blind > 0) {
    out.push({
      id: 'blind',
      tone: 'warn',
      title: `У ${blind} ${lampsGen(blind)} нет кривой силы света`,
      body:
        'Такие прожекторы в расчёт не входят, и поле выглядит темнее, чем будет на самом деле. Загрузите файл IES или LDT ' +
        'в свойствах типа прожектора — расчёт сразу пересчитается.',
    });
  }

  const outside = project.luminaires.filter((l) => zoneOf(project.pitch, l.aim[0], l.aim[1]) === 'мимо поля').length;
  if (outside > 0) {
    out.push({
      id: 'outside',
      tone: 'warn',
      title: `${outside} ${lamps(outside)} ${outside === 1 ? 'светит' : 'светят'} мимо поля`,
      body:
        'Точка прицеливания лежит за границей поля: такой свет уходит в грунт или на трибуны и в норму не попадает. ' +
        'Проверьте прицелы на плане — таблица наведения показывает, какая зона у каждого прожектора.',
    });
  }

  // Норма может быть задана только через наименьшую (нормы РК): тогда про среднюю совета нет,
  // а тёмные места остаются без подсказки. Это отдельный совет.
  const minCriterion = criteria.find((c) => c.id === 'min');
  if (minCriterion && minCriterion.status === 'fail' && !(required > 0 && eh.avg < required)) {
    out.push({
      id: 'dark',
      tone: 'fail',
      title: `Тёмные места: наименьшая ${rus(minCriterion.value)} лк при норме ${rus(minCriterion.limit ?? 0)} лк`,
      body:
        `Тёмные точки — обычно углы и полосы вдоль бровок: туда свет с ${hall ? 'подвесов' : 'мачт'} падает косо. ` +
        (hall
          ? 'В зале ровнее всего помогает добавка точек установки вдоль стен и торцов и более широкие КСС: ' +
            'свет от перекрытия не достаёт в углы при четырёх точках.'
          : 'Помогают прицелы: крайние приборы направляют в углы, а не в центр. «Навести автоматически» перебирает узлы сетки именно по наименьшей.') +
        (failed('u2') ? '' : ''),
    });
  }

  if (required > 0 && eh.avg < required) {
    const factor = required / Math.max(eh.avg, 0.01);
    const need = Math.max(count + 1, Math.ceil(count * factor));
    const extra = need - count;
    out.push({
      id: 'average',
      tone: 'fail',
      title: `Не хватает средней: ${rus(eh.avg)} из ${rus(required)} лк`,
      body:
        `Нужно примерно в ${rus(factor, 2)} раза больше света: добавить ${extra} ${lamps(extra)} к нынешним ${count} ` +
        `или поставить лампы мощнее. ` +
        (hall
          ? `Прожекторы висят на ${rus(tallest, 1)} м — выше перекрытия их не поднять. Свет добирается числом и потоком: ` +
            `добавьте прожекторы на ${spotsWord(project.masts.length)} или возьмите приборы мощнее.`
          : locked
            ? `Мачты остаются ${rus(tallest)} м: при этой высоте каждый лишний прожектор добавляет и слепящего действия, поэтому после добавки проверьте GR.`
            : `Если мачты ниже ${rus(wantHeight)} м, часть света уходит мимо поля — подняв их, вы получите ту же среднюю меньшим числом прожекторов.`),
    });
  } else if (required > 0 && eh.avg > required * 1.6) {
    const spare = Math.floor(count * (1 - (required * 1.05) / eh.avg));
    out.push({
      id: 'overbright',
      tone: 'warn',
      title: `Пересвет: ${rus(eh.avg)} лк при норме ${rus(required)}`,
      body:
        `Поле светит на ${rus((eh.avg / required - 1) * 100)} % ярче нормы — это лишние ${rus(results.power / 1000, 1)} кВт ` +
        `и слепящее действие выше нужного. Можно снять примерно ${spare} ${lamps(spare)} или уменьшить поток и поправить прицелы.`,
    });
  }

  if (failed('u2') || failed('u1')) {
    const u2 = criteria.find((c) => c.id === 'u2');
    const u1 = criteria.find((c) => c.id === 'u1');
    const parts: string[] = [];
    if (u2 && u2.status === 'fail') parts.push(`Eмин/Eср ${rus(u2.value, 2)} при норме ${rus(u2.limit ?? 0, 2)}`);
    if (u1 && u1.status === 'fail') parts.push(`Eмин/Eмакс ${rus(u1.value, 2)} при норме ${rus(u1.limit ?? 0, 2)}`);
    out.push({
      id: 'uniformity',
      tone: 'fail',
      title: 'Поле не ровное',
      body:
        `${parts.join(', ')}. ` +
        (hall
          ? `Дело не в прицелах, а в высоте: с ${rus(tallest, 1)} м под перекрытием каждый прибор светит пятном. ` +
            `Ровнее всего в зале помогают ${spotsWord(project.masts.length + 2)} вместо ${rus(project.masts.length, 0)} ` +
            'и более широкие кривые силы света у приборов; «Навести автоматически» разведёт лучи по зонам, но пятна от низкого подвеса этим не убрать.'
          : `Проверьте прицелы: прожекторы мачты должны делить поле на зоны, а не собираться в пятно. ` +
            'Кнопка «Навести автоматически» подбирает схему наведения из библиотеки и уточняет точки. ' +
            (locked || tallest >= wantHeight
              ? `Мачты ${rus(tallest)} м — дело в прицелах: разведите лучи по зонам, тогда пятна сойдутся.`
              : corners
                ? `При ${project.masts.length} мачтах по углам ровнее всего получается с высоты от ${rus(wantHeight)} м.`
                : `С нынешних ${rus(tallest)} м свет ложится пятнами — на ${rus(wantHeight)} м поле выходит ровнее.`)),
    });
  }

  if (norm.gr !== undefined && results.gr > norm.gr) {
    const steep = project.luminaires.filter((l) => aimAngles(l).tilt > aimPolicy(norm).tilt).length;
    const reasons: string[] = [];
    if (locked) reasons.push(`мачты по факту ${rus(tallest)} м: снижают GR только наклон лучей круче к полю и отказ от прожекторов, светящих в сторону игроков`);
    else if (tallest < wantHeight) reasons.push(`мачты ${rus(tallest)} м ниже рекомендуемых ${rus(wantHeight)} м — лучи идут почти в горизонт`);
    if (steep > 0) reasons.push(`${steep} ${lamps(steep)} ${steep === 1 ? 'наклонён' : 'наклонены'} круче ${rus(aimPolicy(norm).tilt)}° от вертикали`);
    if (reasons.length === 0) reasons.push('лучи направлены в сторону, откуда смотрят игроки и зрители');
    out.push({
      id: 'glare',
      tone: 'fail',
      title: `Слепящее действие: GR ${rus(results.gr)} при пределе ${rus(norm.gr)}`,
      body:
        `Показатель считается по CIE 112 для глаз на высоте 1,75 м. Причины: ${reasons.join('; ')}. ` +
        (locked
          ? 'Поднимать мачты нельзя, поэтому сначала переведите лучи ближе к полю: при той же высоте это главный способ убрать слепящее действие.'
          : 'Подъём мачт и наклон лучей круче к полю снижают GR сильнее всего.'),
    });
  }

  // Тени от трибун: считаются по итогам расчёта, а не по геометрии.
  if (results.shade) {
    const shade = results.shade;
    const n = shade.length;
    let closed = 0;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      if (shade[i]! > 0.5) closed++;
      if (shade[i]! > worst) worst = shade[i]!;
    }
    if (closed > 0) {
      out.push({
        id: 'shadow',
        tone: 'warn',
        title: `Тени: ${closed} ${pointsWord(closed)} поля закрыто конструкциями`,
        body:
          `В худшей точке до поля доходит лишь ${rus((1 - worst) * 100)} % света: остальное съедают трибуна или глухой забор. ` +
          'Лечится высотой опор (прожектор должен смотреть поверх кромки), переносом мачты за препятствие или прожекторами, ' +
          'направленными в обход — наклоном к ближней части поля. Сетчатую ограду можно не трогать: она свет не держит.',
      });
    }
  }

  // Засветка за границей участка: CIE 150, зону выбирает проектировщик в свойствах проекта.
  // В зале засветки за участком нет: свет остаётся внутри помещения, проверять нечего.
  const spill = hall ? undefined : results.spill;
  if (spill && spill.over) {
    const digits = spill.limit < 10 ? 1 : 0;
    out.push({
      id: 'spill',
      tone: 'warn',
      title: `Засветка за участком: ${rus(spill.max, digits)} лк при пределе ${rus(spill.limit)}`,
      body:
        `В полосе ${rus(spill.distance ?? 5)} м от границы участка освещённость доходит до ${rus(spill.max, digits)} лк — это больше предела ` +
        `зоны ${spill.zone} по CIE 150 (${rus(spill.limit)} лк). Свет с мачт уходит на соседние участки и в окна домов. ` +
        'Лечится без перестройки: крайние прожекторы наклоняют внутрь поля, на мачты у границы ставят отсекающие козырьки, ' +
        'а если рядом жильё — экран по кромке. Регламент КФФ засветку не нормирует, поэтому предел выбран по зоне окружения.',
    });
  }

  // Правила расстановки опор: 5 м от поля, 25° от центра, не ниже 15 м.
  // В зале опор нет и правила про них не действуют.
  const issues = hall ? [] : mastIssues(project);
  if (issues.length > 0) {
    const first = issues[0]!;
    out.push({
      id: 'mast-rules',
      tone: 'warn',
      title: `Расстановка опор: ${issues.length} ${mastsWord(issues.length)} не по правилам`,
      body:
        `${first.name}: ${first.problems.join(', ')}. ` +
        'Правила простые: опоры — не ближе 5 м от поля, мачты — не ниже 15 м, а угол от центра поля до нижнего прожектора — не меньше 25°. ' +
        'Чем ниже опора, тем круче лучи и тем сильнее слепящее действие; зато каждая лишняя пара метров высоты стоит денег.',
    });
  }

  if (norm.ev) {
    const group = criteria.filter((c) => c.group === 'Вертикальная освещённость');
    const failing = group.filter((c) => c.status === 'fail');
    if (failing.length > 0) {
      const ratio = (c: Criterion) => c.value / Math.max(c.limit ?? 1, 0.001);
      const worst = [...failing].sort((a, b) => Number(b.unit === 'лк') - Number(a.unit === 'лк') || ratio(a) - ratio(b))[0]!;
      const unit = worst.unit ? ` ${worst.unit}` : '';
      const sides = layout === 'sides4' || layout === 'sides6' || layout === 'sides8';
      const hint = locked
        ? 'Мачты остаются как есть: вертикаль добирают прожекторы на этих же мачтах, наклонённые поперёк поля на противоположную бровку, — либо согласовывают класс, который установка держит по факту.'
        : sides
        ? 'Мачты уже вдоль бровок: добавьте на них прожекторы, наклонённые поперёк поля на противоположную бровку, — вертикаль даёт именно поперечный свет.'
        : `Угловые мачты (${project.masts.length} шт.) светят вдоль поля, поперёк — только край луча. Нужны мачты вдоль бровок (6 или 8) и высота от ${rus(wantHeight)} м.`;
      const short = worst.unit === 'лк' && worst.limit && worst.value > 0 ? worst.limit / worst.value : 0;
      const need = short > 1.15 ? ` Поперечного света не хватает примерно в ${rus(short, 1)} раза — столько же добавится прожекторов, направленных поперёк поля.` : '';
      out.push({
        id: 'vertical',
        tone: 'fail',
        title: `Вертикальная освещённость: не выполнено ${failing.length} из ${group.length}`,
        body:
          `${worst.label}: ${rus(worst.value, worst.digits)}${unit} при норме ${rus(worst.limit ?? 0, worst.digits)}${unit}. ` +
          `Вертикаль нужна телевидению и игре «в воздухе». ${hint}${need}`,
      });
    }
  }

  if (norm.maur) {
    const maur = criteria.find((c) => c.id === 'maur');
    if (maur && maur.status === 'fail') {
      out.push({
        id: 'maur',
        tone: 'fail',
        title: `Перепады между соседними точками: ${rus(maur.value)} при допуске ${rus(maur.limit ?? 0)}`,
        body: 'Резкие переходы яркости видны как полосы и мешают следить за мячом. Лечится той же разводкой прицелов по зонам и подъёмом мачт.',
      });
    }
  }

  // Правило «не круче 70° от вертикали» — из руководств FIFA и УЕФА для мачт на открытом поле.
  // В зале прибор висит под перекрытием, и наклон к дальнему краю там неизбежен и не нормируется.
  const steepCount = hall ? 0 : project.luminaires.filter((l) => aimAngles(l).tilt > aimPolicy(norm).tilt).length;
  if (steepCount > 0 && !(norm.gr !== undefined && results.gr > norm.gr)) {
    out.push({
      id: 'tilt',
      tone: 'warn',
      title: `${steepCount} ${lamps(steepCount)} ${steepCount === 1 ? 'наклонён' : 'наклонены'} круче ${rus(aimPolicy(norm).tilt)}° от вертикали`,
      body: 'Руководства FIFA и УЕФА советуют не выводить луч дальше 70° от вертикали: чем ближе к горизонту, тем больше слепящее действие. Проверьте, достаёт ли установка до дальнего угла поля при меньшем наклоне.',
    });
  }

  // Вертикаль зала по ВСН 1-73: 30 лк на 1…5 м проверяются по четырём плоскостям площадки.
  if (hall && norm.evHall && results.hallEv) {
    const low = [
      { where: 'на 1 м', value: results.hallEv.z1.avg },
      { where: 'на 5 м', value: results.hallEv.z5.avg },
    ].filter((x) => x.value < norm.evHall!);
    if (low.length > 0) {
      out.push({
        id: 'hall-vertical',
        tone: 'fail',
        title: `Вертикаль у стен ниже ВСН: ${low.map((x) => `${rus(x.value)} лк ${x.where}`).join(', ')} при норме ${rus(norm.evHall)} лк`,
        body:
          'ВСН 1-73 требует 30 лк на высоте 1–5 м: иначе мяч теряется на фоне стены. Вертикаль набирается не потоком вниз, ' +
          'а приборами, направленными на стену. Помогает добавка точек установки вдоль стен и более широкие КСС: ' +
          'при четырёх точках на 40 × 20 м вертикаль у торцов набирается с трудом.',
      });
    }
  }

  // Прожектор вплотную к остеклению: свет уходит в стекло, а на плане это выглядит нормой.
  const glass = room?.windows;
  if (hall && glass) {
    const g = project.ground;
    const near = project.luminaires.filter((l) => {
      if (l.pos[2] < glass.sill || l.pos[2] > glass.top) return false;
      const dx = Math.min(Math.abs(l.pos[0] - (g.cx - g.l / 2)), Math.abs(l.pos[0] - (g.cx + g.l / 2)));
      const dy = Math.min(Math.abs(l.pos[1] - (g.cy - g.w / 2)), Math.abs(l.pos[1] - (g.cy + g.w / 2)));
      return Math.min(dx, dy) < 0.5;
    }).length;
    if (near > 0) {
      out.push({
        id: 'hall-glass',
        tone: 'warn',
        title: `${near} ${lamps(near)} ${near === 1 ? 'стоит' : 'стоят'} вплотную к остеклению`,
        body:
          `Окна в зале занимают ${rus(glass.sill, 1)}–${rus(glass.top, 1)} м: прибор на этом уровне светит в стекло и в отражение, ` +
          'а часть потока уходит на улицу. Поднимите точку выше верха проёма или сдвиньте внутрь зала.',
      });
    }
  }

  const suggested = NORMS.find((n) => n.id === suggestNorm(project, results));
  if (suggested && suggested.id !== norm.id) {
    const other = normTitle(suggested);
    out.push({
      id: 'class',
      tone: 'warn',
      title: `Выбран ${normTitle(norm)}, а по свету установка проходит «${other}»`,
      body:
        norm.eh.avg === undefined
          ? `Норма задана через наименьшую освещённость, а по средней установка выходит на класс «${other}» того же вида. ` +
            'Это не ошибка: сравните, что требует техзадание, — средняя и наименьшая проверяются по-разному, и согласовывать лучше по протоколу.'
          : `По средней освещённости установка ближе к классу «${other}». Если класс в техзадании выше — не хватает света; если ниже — можно сэкономить на прожекторах.`,
    });
  }

  const failedCount = criteria.filter((c) => c.status === 'fail').length;
  if (failedCount === 0) {
    const margin = required > 0 ? (eh.avg / required - 1) * 100 : 0;
    out.push({
      id: 'pass',
      tone: 'ok',
      title: `Требования ${normTitle(norm)} выполнены`,
      body:
        `Средняя ${rus(eh.avg)} лк с запасом ${rus(margin)} %, равномерность Eмин/Eср ${rus(eh.u2, 2)}, ` +
        `удельная мощность ${rus(results.power / area, 2)} Вт/м². Перед сдачей стоит подтвердить расчёт замером.`,
    });
  }

  return out;
}
