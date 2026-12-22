import type { Results, Stats } from './lighting';
import type { Limits, Project } from './project';
import { SPORTS, SPORT_DEFAULT, type Sport } from './sports';

/** Требования одного класса или категории. */
export interface Norm {
  id: string;
  family: string;
  name: string;
  /** Для каких матчей. */
  scope: string;
  /** По какой сетке проверяется: 96 точек на высоте 1 м или сетка проекта на уровне поля. */
  grid: 'fifa' | 'project';
  eh: Limits;
  /** Требование к каждой из четырёх вертикальных плоскостей. */
  ev?: Limits;
  /** Наименьшая вертикальная освещённость на 1…5 м от пола в зале, лк (ВСН 1-73). */
  evHall?: number;
  /** Наибольший допустимый GR. */
  gr?: number;
  /** Перепад между соседними точками и допустимое число нарушений. */
  maur?: { ratio: number; failures: number };
  source: string;
  url: string;
  /** Оговорка о том, как применяется норма. */
  note?: string;
  /** Как наводить прожекторы под этот класс; незаданное берётся из политики семейства. */
  aim?: AimPolicy;
  /** Вид объекта, к которому относится норма; у футбола не задаётся — это умолчание. */
  sport?: string;
}

/**
 * Как наводить прожекторы под норму. Всё, что раньше было подобрано на глаз в оптимизаторе,
 * лежит здесь, рядом с самими требованиями: у каждого семейства норм своя политика, у класса
 * можно её переопределить.
 */
export interface AimPolicy {
  /** Предельный угол луча от вертикали, градусы: круче наводить нельзя, слепит. */
  tilt: number;
  /** Вес средней освещённости в каждой плоскости: главное требование нормы. */
  avg: number;
  /** Вес минимальной освещённости. */
  min: number;
  /** Вес равномерности Eмин/Eср и Eмин/Eмакс. */
  uniformity: number;
  /** Вес требований к горизонтальной плоскости целиком. */
  eh: number;
  /**
   * Вес требований к каждой вертикальной плоскости. Небольшой: при четырёх мачтах вертикаль
   * наводкой почти не добрать, а гоняться за ней за счёт горизонтали — значит сделать поле рябым.
   */
  ev: number;
  /** Вес слепящего действия (GR). */
  gr: number;
  /** Вес перепадов между соседними точками (MAUR). */
  maur: number;
  /** Запас, с которым наводим: 0,05 — на 5 % строже нормы. */
  margin: number;
  /** Доля средней сверх нормы, которая считается пересветом и портит оценку. */
  waste: number;
  /** Вес ровности, когда требования уже выполнены: по нему оптимизатор не стоит на месте. */
  even: number;
}

/** Политика по умолчанию: требования выполняются с запасом 5 %, пересвет не поощряется. */
export const DEFAULT_AIM: AimPolicy = {
  tilt: 70,
  avg: 3.5,
  min: 2.5,
  uniformity: 1,
  eh: 1,
  ev: 0.15,
  gr: 2.5,
  maur: 0.5,
  margin: 0.05,
  waste: 0.05,
  even: 0.05,
};

const KFF = {
  family: 'КФФ',
  // У КФФ вертикальные требования обязательны для телевизионных категорий, поэтому вес высокий.
  aim: DEFAULT_AIM,
  grid: 'fifa' as const,
  source: 'Регламент КФФ по инфраструктуре стадионов, издание 2026 г., статья 18',
  url: 'https://kff.kz/ru/documents/certification',
  note: 'Регламент не называет сетку обмера: взяты 96 точек на высоте 1 м, как у FIFA и УЕФА. Слепящее действие в нём не ограничено.',
};
const UEFA = {
  family: 'УЕФА',
  grid: 'fifa' as const,
  gr: 50,
  aim: DEFAULT_AIM,
  source: 'UEFA Stadium Lighting Guide 2023, разделы 3 и 4',
  url: 'https://documents.uefa.com/r/UEFA-Stadium-Lighting-Guide-2023-2023-Online',
};
const FIFA = {
  family: 'FIFA',
  grid: 'fifa' as const,
  gr: 50,
  aim: DEFAULT_AIM,
  source: 'FIFA Lighting Guide 2020, разделы 1.5–1.9',
  url: 'https://digitalhub.fifa.com/m/75486e34dc4aa39f/original/guide-the-artificial-lighting-for-football-pitches-552751.pdf',
};
const EN = {
  family: 'EN 12193',
  grid: 'project' as const,
  // EN 12193 не нормирует вертикальную освещённость и не ограничивает угол наклона.
  aim: { ...DEFAULT_AIM, tilt: 75, ev: 0, maur: 0, gr: 0.8 },
  source: 'EN 12193:2018, футбол на открытом воздухе',
  url: 'https://www.licht.de/de/lichtanwendungen/bereich/11-sport-und-freizeit/207-normentabellen',
};
const SP = {
  family: 'СП 440',
  grid: 'project' as const,
  gr: 55,
  // СП 440 для футбола задаёт только горизонтальную освещённость и равномерность.
  aim: { ...DEFAULT_AIM, ev: 0, maur: 0, gr: 0.8 },
  source: 'СП 440.1325800.2023 (РФ), таблица 5.3',
  url: 'https://protect.gost.ru/sp/details/4680c31f-49e5-40fd-b3df-9aa5eb7be8b5',
};

const FOOTBALL_NORMS: readonly Norm[] = [
  {
    ...KFF,
    id: 'kff-2',
    name: 'Категория 2',
    scope: 'Вторая лига, молодёжные команды клубов',
    eh: { avg: 800, u1: 0.4, u2: 0.5 },
    ev: { avg: 350, u1: 0.35, u2: 0.45 },
  },
  {
    ...KFF,
    id: 'kff-3',
    name: 'Категория 3',
    scope: 'Первая лига, чемпионат РК среди женщин',
    eh: { avg: 1200, u1: 0.4, u2: 0.6 },
    ev: { avg: 750, u1: 0.4, u2: 0.45 },
  },
  {
    ...KFF,
    id: 'kff-4',
    name: 'Категории 4 и 5',
    scope: 'Премьер-Лига, сборные, еврокубки',
    eh: { avg: 1400, u1: 0.5, u2: 0.7 },
    ev: { avg: 1200, u1: 0.4, u2: 0.5 },
  },
  {
    ...UEFA,
    id: 'uefa-d',
    name: 'Уровень D',
    scope: 'Первые раунды еврокубков, женская Лига чемпионов',
    eh: { avg: 800, u1: 0.4, u2: 0.6 },
    ev: { avg: 350, min: 200 },
  },
  {
    ...UEFA,
    id: 'uefa-c',
    name: 'Уровень C',
    scope: 'Третий квалификационный раунд еврокубков',
    eh: { avg: 1200, u1: 0.4, u2: 0.6 },
    ev: { avg: 700, min: 350, u1: 0.35, u2: 0.45 },
    maur: { ratio: 0.5, failures: 30 },
  },
  {
    ...UEFA,
    id: 'uefa-b',
    name: 'Уровень B',
    scope: 'Отбор Евро, Лига наций, Лига Европы',
    eh: { avg: 1400, u1: 0.5, u2: 0.7 },
    ev: { avg: 1000, min: 600, u1: 0.4, u2: 0.5 },
    maur: { ratio: 0.6, failures: 30 },
  },
  {
    ...UEFA,
    id: 'uefa-a',
    name: 'Уровень A',
    scope: 'Лига чемпионов до полуфинала',
    eh: { avg: 1500, u1: 0.5, u2: 0.7 },
    ev: { avg: 1250, min: 700, u1: 0.4, u2: 0.5 },
    maur: { ratio: 0.6, failures: 20 },
  },
  {
    ...UEFA,
    id: 'uefa-elite',
    name: 'Элитный уровень A',
    scope: 'Финалы Лиги чемпионов и Евро',
    eh: { avg: 2000, u1: 0.5, u2: 0.7 },
    ev: { avg: 1500, min: 1000, u1: 0.5, u2: 0.6 },
    maur: { ratio: 0.6, failures: 10 },
  },
  {
    ...FIFA,
    id: 'fifa-d',
    name: 'Стандарт D',
    scope: 'Групповые матчи U-17 и женских U-20',
    eh: { avg: 1000, u1: 0.4, u2: 0.6 },
    ev: { avg: 400, min: 250, u1: 0.35, u2: 0.45 },
  },
  {
    ...FIFA,
    id: 'fifa-c',
    name: 'Стандарт C',
    scope: 'Финалы U-17 и женских U-20',
    eh: { avg: 1250, min: 800, u1: 0.4, u2: 0.6 },
    ev: { avg: 700, min: 350, u1: 0.35, u2: 0.45 },
    maur: { ratio: 0.5, failures: 30 },
  },
  {
    ...FIFA,
    id: 'fifa-b',
    name: 'Стандарт B',
    scope: 'Клубный ЧМ, U-20, Олимпиада',
    eh: { avg: 2000, min: 1200, u1: 0.5, u2: 0.7 },
    ev: { avg: 1000, min: 650, u1: 0.4, u2: 0.5 },
    maur: { ratio: 0.6, failures: 30 },
  },
  {
    ...FIFA,
    id: 'fifa-a',
    name: 'Стандарт A',
    scope: 'Чемпионат мира',
    eh: { avg: 2500, min: 1500, u1: 0.5, u2: 0.7 },
    ev: { avg: 1500, min: 1000, u1: 0.5, u2: 0.6 },
    maur: { ratio: 0.6, failures: 10 },
  },
  { ...EN, id: 'en-3', name: 'Класс III', scope: 'Тренировки, любительские игры', eh: { avg: 75, u2: 0.5 }, gr: 55 },
  { ...EN, id: 'en-2', name: 'Класс II', scope: 'Региональные и клубные матчи', eh: { avg: 200, u2: 0.6 }, gr: 50 },
  { ...EN, id: 'en-1', name: 'Класс I', scope: 'Национальные и международные без ТВ', eh: { avg: 500, u2: 0.7 }, gr: 50 },
  { ...SP, id: 'sp-3', name: 'Класс III', scope: 'Местные соревнования, обучение', eh: { avg: 100, u2: 0.5 } },
  { ...SP, id: 'sp-2', name: 'Класс II', scope: 'Региональные соревнования, тренировки', eh: { avg: 200, u2: 0.6 } },
  { ...SP, id: 'sp-1', name: 'Класс I', scope: 'Всероссийские и международные', eh: { avg: 500, u2: 0.7 } },
];

/**
 * Классы видов спорта, у которых в базе нет своей федерации: три класса EN 12193 по площадке.
 * Вертикальные плоскости и перепады стандарт для них не задаёт, поэтому в политике наведения
 * их вес нулевой: оптимизатор гонится только за горизонталью и равномерностью.
 */
const sportNorms = (sport: Sport): Norm[] =>
  sport.classes.map((c) => ({
    id: `${sport.id}-${c.id}`,
    family: sport.family,
    name: c.name,
    scope: c.scope,
    sport: sport.id,
    grid: 'project' as const,
    eh: { avg: c.eh, u2: c.u2 },
    ...(c.gr ? { gr: c.gr } : {}),
    source: sport.source,
    url: '',
    ...(sport.note ? { note: sport.note } : {}),
    aim: { ...DEFAULT_AIM, ev: 0, maur: 0, gr: c.gr ? 2.5 : 0.8 },
  }));

/**
 * Казахстанские требования к залам.
 *
 * Общие нормы освещения РК на спортивные сооружения не распространяются: в СНиП РК 2.04-05-2002*
 * (и в пришедших ему на смену СН РК 2.04-01-2011 / СП РК 2.04-104-2012) в разделе «Область
 * применения» прямо сказано, что нормы не распространяются на проектирование освещения
 * спортивных сооружений. Для спортсооружений в РК продолжают применять ВСН 1-73: для игровых
 * залов там задана наименьшая освещённость 300 лк на полу, а вертикаль 30 лк на высоте 1–5 м.
 *
 * ВСН 1-73 нормирует наименьшую освещённость, а не среднюю, и не задаёт равномерность и GR.
 * Поэтому здесь стоит только то, что в документе есть: Eмин ≥ 300 лк. Всё остальное в
 * интерфейсе выводится справочно и подписано как справочное.
 */
const KZ: Pick<Norm, 'family' | 'source' | 'url'> = {
  family: 'СН РК / ВСН 1-73',
  source: 'ВСН 1-73 «Нормы электрического освещения спортивных сооружений», табл. 1, п. 1 (300 лк на полу для игровых залов); область применения — СНиП РК 2.04-05-2002*, разд. 1',
  url: 'https://3400084.ru/te%D1%81h-info/sportivnoe-osveschenie/',
};

const kzNorms = (sport: Sport): Norm[] =>
  sport.place !== 'hall'
    ? []
    : [
        {
          ...KZ,
          id: `${sport.id}-kz`,
          name: 'Зал по нормам РК',
          scope: 'Физкультура, тренировки и соревнования местного масштаба в зале',
          sport: sport.id,
          grid: 'project',
          eh: { min: 300 },
          evHall: 30,
          note:
            'СН РК и СП РК на спортивные сооружения не распространяются — это написано в области применения. ' +
            'Зал проверяется по ВСН 1-73: наименьшая освещённость на полу 300 лк для игровых залов, вертикаль 30 лк на высоте 1–5 м ' +
            '(проверяется по четырём плоскостям площадки на 1 и 5 м). Равномерность и слепящее действие ВСН не задаёт: значения Eмин/Eср и GR показываются справочно. ' +
            'Перед сдачей сверьте с официальным текстом и с заданием на проектирование.',
          aim: { ...DEFAULT_AIM, ev: 0, maur: 0, gr: 0, avg: 0.4, min: 1.2, uniformity: 0.5 },
        },
      ];

export const NORMS: readonly Norm[] = [...FOOTBALL_NORMS, ...SPORTS.flatMap(sportNorms), ...SPORTS.flatMap(kzNorms)];

/** Классы, собранные по семействам: так их выбирают кнопками, а не выпадающим списком. */
export interface NormFamily {
  family: string;
  norms: Norm[];
}

export const NORM_FAMILIES: readonly NormFamily[] = [...new Set(NORMS.map((n) => n.family))].map((family) => ({
  family,
  norms: NORMS.filter((n) => n.family === family),
}));

/** Нормы одного вида объекта: футбол — пять семейств, остальные виды — своя таблица классов. */
export const normsFor = (sport?: string): Norm[] => NORMS.filter((n) => (n.sport ?? SPORT_DEFAULT) === (sport ?? SPORT_DEFAULT));

/** Семейства норм одного вида — для выбора класса кнопками. */
export function normFamilies(sport?: string): NormFamily[] {
  const list = normsFor(sport);
  return [...new Set(list.map((n) => n.family))].map((family) => ({
    family,
    norms: list.filter((n) => n.family === family),
  }));
}

export const CUSTOM_ID = 'custom';

export function normOf(project: Project): Norm {
  const found = NORMS.find((n) => n.id === project.normId);
  if (found) return found;
  const { gr, ...eh } = project.custom;
  return {
    id: CUSTOM_ID,
    family: 'Свои требования',
    name: 'Техзадание',
    scope: 'Значения задаёте вы',
    grid: 'project',
    eh,
    ...(gr ? { gr } : {}),
    source: 'Требования заказчика',
    url: '',
    aim: DEFAULT_AIM,
  };
}

/** Политика наведения: своя у класса, иначе общая. */
export const aimPolicy = (n: Norm): AimPolicy => n.aim ?? DEFAULT_AIM;

export const normTitle = (n: Norm): string =>
  n.id === CUSTOM_ID ? n.family : `${n.family}, ${n.name[0]!.toLowerCase()}${n.name.slice(1)}`;

/** Требования класса одной строкой: «Eср ≥ 1400 лк · Eмин/Eср ≥ 0,7 · Eв ≥ 1200 лк · GR ≤ 50». */
export function normNeeds(n: Norm): string {
  const fmt = (v: number, digits: number) =>
    digits === 0 ? String(Math.round(v)) : v.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  const parts: string[] = [];
  if (n.eh.avg) parts.push(`Eср ≥ ${fmt(n.eh.avg, 0)} лк`);
  if (n.eh.min) parts.push(`Eмин ≥ ${fmt(n.eh.min, 0)} лк`);
  if (n.eh.u2) parts.push(`Eмин/Eср ≥ ${fmt(n.eh.u2, 2)}`);
  if (n.eh.u1) parts.push(`Eмин/Eмакс ≥ ${fmt(n.eh.u1, 2)}`);
  if (n.ev?.avg) parts.push(`Eв ≥ ${fmt(n.ev.avg, 0)} лк`);
  if (n.gr) parts.push(`GR ≤ ${fmt(n.gr, 0)}`);
  return parts.join(' · ');
}

/** Самый строгий класс, до которого проект дотягивается по средней освещённости. */
/**
 * Какой класс установка проходит по средней. Раньше здесь были жёстко прописаны футбольные
 * классы, и в зале программа советовала «футбол, класс I», хотя человек считает футзал или
 * баскетбол. Теперь сравниваются только классы того же вида, а классы по нормам РК (они
 * заданы через наименьшую, а не среднюю) в сравнение не идут.
 */
export function suggestNorm(project: Project, r: Results): string {
  const sport = project.sport ?? 'football';
  const measure = (n: Norm) => (n.grid === 'fifa' ? r.fifa.eh.avg : r.main.avg);
  const pool = NORMS.filter((n) => n.eh.avg !== undefined && !n.id.endsWith('-kz'));
  const same = pool.filter((n) => (n.sport ?? 'football') === sport);
  const list = same.length ? same : pool;
  const fits = list
    .filter((n) => measure(n) >= (n.eh.avg ?? 0))
    .sort((a, b) => (b.eh.avg ?? 0) - (a.eh.avg ?? 0));
  if (fits.length) return fits[0]!.id;
  const weakest = [...list].sort((a, b) => (a.eh.avg ?? 0) - (b.eh.avg ?? 0))[0];
  return weakest?.id ?? project.normId;
}

export type Status = 'pass' | 'near' | 'fail' | 'info';

export interface Criterion {
  id: string;
  /** Полное название для протокола. */
  label: string;
  /** Короткое — для табло. */
  short: string;
  value: number;
  limit?: number;
  /** min — «не меньше», max — «не больше». */
  kind: 'min' | 'max';
  unit: 'лк' | '';
  digits: number;
  status: Status;
  group: 'Горизонтальная освещённость' | 'Вертикальная освещённость' | 'Слепящее действие';
}

export const lxDigits = (v: number): number => (v >= 100 ? 0 : 1);
const roundTo = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Сравнивает округлённое значение: в протоколе не должно быть «0,700 из 0,700 — не проходит». */
function judge(value: number, limit: number | undefined, kind: 'min' | 'max', digits: number): Status {
  if (limit === undefined) return 'info';
  const v = roundTo(value, digits);
  if (kind === 'min') return v < limit ? 'fail' : v < limit * 1.03 ? 'near' : 'pass';
  return v > limit ? 'fail' : v > limit - 1 ? 'near' : 'pass';
}

const PLANES = ['0°', '90°', '180°', '270°'];

/** Проверка проекта по выбранному классу. */
export function check(norm: Norm, r: Results): Criterion[] {
  const out: Criterion[] = [];
  const push = (c: Omit<Criterion, 'status'>) =>
    out.push({ ...c, status: judge(c.value, c.limit, c.kind, c.digits) });

  const eh = norm.grid === 'fifa' ? r.fifa.eh : r.main;
  const group = 'Горизонтальная освещённость' as const;
  push({ id: 'avg', label: 'Средняя, Eср', short: 'Eср', value: eh.avg, limit: norm.eh.avg, kind: 'min', unit: 'лк', digits: lxDigits(eh.avg), group });
  push({ id: 'min', label: 'Минимальная, Eмин', short: 'Eмин', value: eh.min, limit: norm.eh.min, kind: 'min', unit: 'лк', digits: lxDigits(eh.min), group });
  push({ id: 'u2', label: 'Равномерность Eмин/Eср', short: 'Eмин/Eср', value: eh.u2, limit: norm.eh.u2, kind: 'min', unit: '', digits: 3, group });
  push({ id: 'u1', label: 'Равномерность Eмин/Eмакс', short: 'Eмин/Eмакс', value: eh.u1, limit: norm.eh.u1, kind: 'min', unit: '', digits: 3, group });

  if (norm.maur) {
    const value = maurFailures(r, norm.maur.ratio);
    push({
      id: 'maur',
      label: `Точек с перепадом к соседним сильнее ${String(norm.maur.ratio).replace('.', ',')}`,
      short: 'Перепады',
      value,
      limit: norm.maur.failures,
      kind: 'max',
      unit: '',
      digits: 0,
      group,
    });
  }

  if (norm.evHall && r.hallEv) {
    const vertical = { kind: 'min', group: 'Вертикальная освещённость' } as const;
    // Считаем среднюю по худшей из четырёх плоскостей: минимум в отдельной точке обращённой
    // от прожекторов плоскости всегда нулевой, и проверять по нему нечего.
    push({ ...vertical, id: 'evhall1', label: 'Худшая плоскость, 1 м от пола', short: 'Eв 1 м', value: r.hallEv.z1.avg, limit: norm.evHall, unit: 'лк', digits: lxDigits(r.hallEv.z1.avg) });
    push({ ...vertical, id: 'evhall5', label: 'Худшая плоскость, 5 м от пола', short: 'Eв 5 м', value: r.hallEv.z5.avg, limit: norm.evHall, unit: 'лк', digits: lxDigits(r.hallEv.z5.avg) });
  }

  if (norm.ev) {
    const ev = norm.ev;
    r.fifa.ev.forEach((s, i) => {
      const vertical = { kind: 'min', group: 'Вертикальная освещённость' } as const;
      const plane = PLANES[i]!;
      push({ ...vertical, id: `ev${i}`, label: `Средняя, плоскость ${plane}`, short: `Eв ${plane}`, value: s.avg, limit: ev.avg, unit: 'лк', digits: lxDigits(s.avg) });
      if (ev.min) push({ ...vertical, id: `ev${i}min`, label: `Минимальная, ${plane}`, short: `Eв мин ${plane}`, value: s.min, limit: ev.min, unit: 'лк', digits: lxDigits(s.min) });
      push({ ...vertical, id: `ev${i}u2`, label: `Eмин/Eср, ${plane}`, short: `U2 ${plane}`, value: s.u2, limit: ev.u2, unit: '', digits: 3 });
      push({ ...vertical, id: `ev${i}u1`, label: `Eмин/Eмакс, ${plane}`, short: `U1 ${plane}`, value: s.u1, limit: ev.u1, unit: '', digits: 3 });
    });
  }

  push({ id: 'gr', label: 'Показатель GR, наибольший', short: 'GR', value: r.gr, limit: norm.gr, kind: 'max', unit: '', digits: 0, group: 'Слепящее действие' });
  return out;
}

/** Худшая из четырёх вертикальных плоскостей по средней освещённости. */
export function worstVertical(r: Results): Stats {
  return r.fifa.ev.reduce((a, b) => (b.avg < a.avg ? b : a));
}

/**
 * Число точек, где хотя бы один из четырёх соседей темнее ratio·E или светлее (2 − ratio)·E.
 * Руководство УЕФА 2023 велит складывать нарушения по всем 96 точкам каждой из пяти плоскостей.
 */
export function maurFailures(r: Results, ratio: number): number {
  const { nx, ny, planes } = r.fifa;
  let failures = 0;
  for (const e of planes) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v = e[j * nx + i]!;
        const bad = (a: number, b: number) => {
          if (a < 0 || b < 0 || a >= nx || b >= ny) return false;
          const w = e[b * nx + a]!;
          return w < v * ratio || w > v * (2 - ratio);
        };
        if (bad(i - 1, j) || bad(i + 1, j) || bad(i, j - 1) || bad(i, j + 1)) failures++;
      }
    }
  }
  return failures;
}
