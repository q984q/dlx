/**
 * Разметка площадки в метрах: начало в центре, ось x вдоль длинной стороны, y — поперёк.
 *
 * Разметка зависит от вида: у футбола штрафные и ворота, у баскетбола трёхочковая и щиты,
 * у волейбола и тенниса — сетка, у гандбола — дуги 6 и 9 м. Размеры взяты из правил
 * соревнований (FIBA, FIVB, ITF, IHF, FIFA) и от масштаба площадки не зависят: если человек
 * поменял длину на форме, линии пересчитываются от тех же точек отсчёта.
 */

export interface PitchMarks {
  /** Замкнутые и разомкнутые линии. */
  lines: [number, number][][];
  /** Штриховые линии: 9-метровая дуга в гандболе, полукруги штрафной в баскетболе. */
  dashed: [number, number][][];
  arcs: { x: number; y: number; r: number; from: number; to: number }[];
  spots: [number, number][];
  /** Ворота за линией; width = 0 — ворот нет. */
  goal: { width: number; depth: number; height: number };
  /** Сетка поперёк площадки: высота у стоек и по центру, длина вдоль линии. */
  net?: { height: number; centre: number; length: number };
  /** Кольца баскетбола: смещение по x, высота кольца, размеры и положение щита. */
  hoops?: { x: number; rim: number; board: number; boardWidth: number; boardHeight: number }[];
  /** Число полос стрижки газона; 0 — пол в зале. */
  stripes: number;
}

const rect = (L: number, W: number): [number, number][] => [
  [-L, -W],
  [L, -W],
  [L, W],
  [-L, W],
  [-L, -W],
];

const circle = (x: number, y: number, r: number) => ({ x, y, r, from: 0, to: 360 });

/* ---------- футбол ---------- */

function footballMarks(length: number, width: number, turf = true): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  const lines: [number, number][][] = [rect(L, W), [[0, -W], [0, W]]];
  const arcs: PitchMarks['arcs'] = [];
  const spots: [number, number][] = [[0, 0]];
  const box = (depth: number, half: number) => {
    for (const s of [-1, 1]) lines.push([[s * L, -half], [s * (L - depth), -half], [s * (L - depth), half], [s * L, half]]);
  };
  const corner = (r: number) => {
    arcs.push(
      { x: -L, y: -W, r, from: 0, to: 90 },
      { x: L, y: -W, r, from: 90, to: 180 },
      { x: L, y: W, r, from: 180, to: 270 },
      { x: -L, y: W, r, from: 270, to: 360 },
    );
  };

  if (length >= 75) {
    box(16.5, Math.min(W - 1.5, 20.16));
    box(5.5, Math.min(W - 3, 9.16));
    arcs.push(circle(0, 0, 9.15));
    const a = (Math.acos(5.5 / 9.15) * 180) / Math.PI;
    arcs.push({ x: L - 11, y: 0, r: 9.15, from: 180 - a, to: 180 + a }, { x: -L + 11, y: 0, r: 9.15, from: -a, to: a });
    spots.push([L - 11, 0], [-L + 11, 0]);
    corner(1);
    return { lines, dashed: [], arcs, spots, goal: { width: 7.32, depth: 2, height: 2.44 }, stripes: turf ? Math.round(length / 5.8) : 0 };
  }
  if (length >= 50) {
    box(10, Math.min(W - 3, 12));
    arcs.push(circle(0, 0, 6));
    spots.push([L - 8, 0], [-L + 8, 0]);
    corner(0.8);
    return { lines, dashed: [], arcs, spots, goal: { width: 5, depth: 1.6, height: 2 }, stripes: turf ? Math.round(length / 5) : 0 };
  }
  // Мини-футбол: штрафная из четвертей окружности от стоек ворот.
  const r = Math.min(6, L * 0.35);
  for (const s of [-1, 1]) {
    lines.push([[s * (L - r), -1.5], [s * (L - r), 1.5]]);
    const base = s === 1 ? 180 : 0;
    arcs.push(
      { x: s * L, y: 1.5, r, from: s === 1 ? 90 : 0, to: s === 1 ? base : 90 },
      { x: s * L, y: -1.5, r, from: s === 1 ? base : 270, to: s === 1 ? 270 : 360 },
    );
    spots.push([s * (L - r), 0]);
  }
  arcs.push(circle(0, 0, 3));
  corner(0.25);
  // Футзал играют в зале на паркете или тартане: полос стрижки нет.
  return { lines, dashed: [], arcs, spots, goal: { width: 3, depth: 1, height: 2 }, stripes: turf ? Math.round(length / 3) : 0 };
}

/* ---------- баскетбол ---------- */

/** FIBA: кольцо 3,05 м, щит 1,8 × 1,05 м, трёхочковая 6,75 м, штрафная 4,9 × 5,8 м. */
function basketballMarks(length: number, width: number): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  const lines: [number, number][][] = [rect(L, W), [[0, -W], [0, W]]];
  const dashed: [number, number][][] = [];
  const arcs: PitchMarks['arcs'] = [circle(0, 0, 1.8)];
  const spots: [number, number][] = [];

  const rimFromEnd = 1.575;
  const keyDepth = 5.8;
  const keyHalf = 2.45;
  const corner = 0.9;
  const arcR = 6.75;

  for (const s of [-1, 1]) {
    const end = s * L;
    // Штрафная: две боковые линии и линия штрафного броска.
    lines.push([[end, -keyHalf], [end - s * keyDepth, -keyHalf]]);
    lines.push([[end, keyHalf], [end - s * keyDepth, keyHalf]]);
    lines.push([[end - s * keyDepth, -keyHalf], [end - s * keyDepth, keyHalf]]);
    // Полукруг штрафной внутри штрафной — сплошной.
    arcs.push({ x: end - s * keyDepth, y: 0, r: 1.8, from: s === 1 ? -90 : 90, to: s === 1 ? 90 : 270 });
    // Полукруг штрафной за линией — пунктиром, как в правилах.
    dashed.push(arcPoints(end - s * keyDepth, 0, 1.8, s === 1 ? 90 : -90, s === 1 ? 270 : 90));
    // Трёхочковая: прямые от лицевой и дуга вокруг кольца.
    const basket = end - s * rimFromEnd;
    const dx = Math.sqrt(arcR * arcR - (W - corner) * (W - corner));
    const straightEnd = basket - s * dx;
    lines.push([[end, -(W - corner)], [straightEnd, -(W - corner)]]);
    lines.push([[end, W - corner], [straightEnd, W - corner]]);
    const b = (Math.atan2(W - corner, dx) * 180) / Math.PI;
    arcs.push({ x: basket, y: 0, r: arcR, from: s === 1 ? 180 - b : -b, to: s === 1 ? 180 + b : b });
    // Дуга под кольцом: там нельзя брать фол в нападении.
    arcs.push({ x: basket, y: 0, r: 1.25, from: s === 1 ? 90 : 270, to: s === 1 ? 270 : 90 });
  }

  const hoops = [-1, 1].map((s) => ({
    x: s * (L - rimFromEnd),
    rim: 3.05,
    board: s * (L - 1.2),
    boardWidth: 1.8,
    boardHeight: 1.05,
  }));
  return { lines, dashed, arcs, spots, goal: { width: 0, depth: 0, height: 0 }, hoops, stripes: 0 };
}

/** Точки дуги для штриховой линии: от угла a до угла b, по 0,35 м. */
function arcPoints(x: number, y: number, r: number, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const span = ((to - from) * Math.PI) / 180;
  const steps = Math.max(4, Math.round((Math.abs(span) * r) / 0.35));
  for (let i = 0; i <= steps; i++) {
    const a = ((from * Math.PI) / 180) + (span * i) / steps;
    out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
  }
  return out;
}

/* ---------- волейбол ---------- */

/** FIVB: площадка 18 × 9, линия нападения в 3 м от средней, сетка 2,43 м (мужчины). */
function volleyballMarks(length: number, width: number): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  const attack = Math.min(3, L * 0.4);
  const lines: [number, number][][] = [
    rect(L, W),
    [[0, -W], [0, W]],
    [[-attack, -W], [-attack, W]],
    [[attack, -W], [attack, W]],
  ];
  // Отметки зоны подачи за лицевыми: короткие штрихи в 0,2 м от угла.
  const spots: [number, number][] = [
    [L - 0.2, -W],
    [L - 0.2, W],
    [-L + 0.2, -W],
    [-L + 0.2, W],
  ];
  return {
    lines,
    dashed: [],
    arcs: [],
    spots,
    goal: { width: 0, depth: 0, height: 0 },
    net: { height: 2.43, centre: 2.43, length: width },
    stripes: 0,
  };
}

/* ---------- теннис ---------- */

/** ITF: корт 23,77 × 10,97 (парный), одиночные линии 8,23, линия подачи в 6,40 м от сетки. */
function tennisMarks(length: number, width: number): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  const single = Math.min(W, 4.115);
  const service = Math.min(6.4, L * 0.6);
  const lines: [number, number][][] = [
    rect(L, W),
    // Одиночные линии.
    [[-L, -single], [L, -single]],
    [[-L, single], [L, single]],
    // Линии подачи и центральная линия подачи.
    [[-service, -single], [-service, single]],
    [[service, -single], [service, single]],
    [[-service, 0], [service, 0]],
  ];
  return {
    lines,
    dashed: [],
    arcs: [],
    spots: [],
    goal: { width: 0, depth: 0, height: 0 },
    net: { height: 1.07, centre: 0.914, length: width },
    stripes: 0,
  };
}

/* ---------- гандбол ---------- */

/** IHF: 40 × 20, площадь вратаря 6 м, свободные броски 9 м (пунктир), 7-метровая отметка. */
function handballMarks(length: number, width: number): PitchMarks {
  const L = length / 2;
  const W = width / 2;
  const goalHalf = 1.5;
  const lines: [number, number][][] = [rect(L, W), [[0, -W], [0, W]]];
  const dashed: [number, number][][] = [];
  const arcs: PitchMarks['arcs'] = [];
  const spots: [number, number][] = [];

  for (const s of [-1, 1]) {
    const end = s * L;
    const area = Math.min(6, L * 0.5);
    const free = Math.min(9, L * 0.8);
    // Площадь вратаря: дуга 6 м от стоек и прямая между ними.
    lines.push([[end - s * area, -goalHalf], [end - s * area, goalHalf]]);
    const quarters: [number, number][] = s === 1 ? [[90, 180], [180, 270]] : [[0, 90], [270, 360]];
    arcs.push({ x: end, y: goalHalf, r: area, from: quarters[0]![0], to: quarters[0]![1] });
    arcs.push({ x: end, y: -goalHalf, r: area, from: quarters[1]![0], to: quarters[1]![1] });
    // Дуга свободных бросков 9 м — пунктиром. У боковой линии дуга обрывается:
    // на площадке 20 м шириной 9 м от стойки выходят за линию, и на реальном корте её тоже режут.
    const lim = (Math.asin(Math.min(1, (W - goalHalf) / free)) * 180) / Math.PI;
    const spans: [number, number][] =
      s === 1 ? [[180 - lim, 180], [180, 180 + lim]] : [[0, lim], [360 - lim, 360]];
    dashed.push(arcPoints(end, goalHalf, free, spans[0]![0], spans[0]![1]));
    dashed.push(arcPoints(end, -goalHalf, free, spans[1]![0], spans[1]![1]));
    dashed.push([[end - s * free, -goalHalf], [end - s * free, goalHalf]]);
    // 7-метровая отметка.
    spots.push([end - s * 7, 0]);
  }

  return {
    lines,
    dashed,
    arcs,
    spots,
    goal: { width: 3, depth: 1, height: 2 },
    stripes: 0,
  };
}

/**
 * Разметка по виду объекта. Незнакомый вид получает простую площадку: границу и среднюю линию.
 */
export function pitchMarks(length: number, width: number, sport = 'football'): PitchMarks {
  switch (sport) {
    case 'football':
      return footballMarks(length, width);
    case 'futsal':
      return footballMarks(length, width, false);
    case 'basketball':
    case 'basketball-open':
      return basketballMarks(length, width);
    case 'volleyball':
    case 'volleyball-open':
      return volleyballMarks(length, width);
    case 'tennis':
      return tennisMarks(length, width);
    case 'handball':
      return handballMarks(length, width);
    default: {
      const L = length / 2;
      const W = width / 2;
      return {
        lines: [rect(L, W), [[0, -W], [0, W]]],
        dashed: [],
        arcs: [],
        spots: [[0, 0]],
        goal: { width: 0, depth: 0, height: 0 },
        stripes: 0,
      };
    }
  }
}

/** Русское число с запятой: 3,05. */
const ru = (v: number, digits = 2): string => v.toFixed(digits).replace('.', ',').replace(/,?0+$/, '');

/** Снаряды и ключевые размеры разметки словами — для отчёта и подсказок. */
export function pitchKit(marks: PitchMarks, sport = ''): string {
  if (marks.hoops?.length) {
    return `кольца на ${ru(marks.hoops[0]!.rim)} м, щиты ${ru(marks.hoops[0]!.boardWidth, 1)} × ${ru(marks.hoops[0]!.boardHeight)} м, трёхочковая дуга 6,75 м, штрафная 4,9 × 5,8 м`;
  }
  if (marks.net) {
    const net =
      marks.net.height === marks.net.centre
        ? `сетка ${ru(marks.net.height)} м`
        : `сетка ${ru(marks.net.height)} м у стоек и ${ru(marks.net.centre, 3)} м по центру`;
    const extra =
      sport === 'volleyball' || sport === 'volleyball-open'
        ? ', линия нападения 3 м'
        : sport === 'tennis'
          ? ', линия подачи в 6,4 м от сетки'
          : '';
    return `${net}${extra}${marks.goal.width ? `, ворота ${ru(marks.goal.width, 1)} × ${ru(marks.goal.height, 1)} м` : ''}`;
  }
  if (sport === 'handball') {
    return `ворота ${ru(marks.goal.width, 1)} × ${ru(marks.goal.height, 1)} м, площадь вратаря 6 м, свободные броски 9 м пунктиром, 7-метровая отметка`;
  }
  if (sport === 'futsal') {
    return `ворота ${ru(marks.goal.width, 1)} × ${ru(marks.goal.height, 1)} м, штрафная из четвертей 6 м от стоек`;
  }
  if (marks.goal.width > 0) {
    return `ворота ${ru(marks.goal.width)} × ${ru(marks.goal.height)} м, штрафная 16,5 м, одиннадцатиметровая`;
  }
  return 'граница площадки и средняя линия';
}
