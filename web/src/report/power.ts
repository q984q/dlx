/**
 * The electrical side of a lighting installation: what current each line carries, which cable and
 * breaker it needs, how much voltage it loses on the way, what protection against leakage and
 * lightning is required, and how many earth electrodes that takes.
 *
 * The arithmetic is the usual one from ПУЭ 7 and ГОСТ Р 50571 (IEC 60364):
 *   I = P / (√3·U·cos φ) for three phases,  I = P / (U·cos φ) for one;
 *   ΔU = √3·I·L·(ρ/S·cos φ + x·sin φ)  and the same without √3 but twice the length for one phase;
 *   the cable is chosen so that its ampacity is not below the breaker, and the breaker not below
 *   the design current, with the voltage drop inside 5 %.
 * Cable ampacities are for copper, PVC insulation, three loaded cores, 30 °C air. Soil, grouping and
 * higher temperatures lower them — the sheet says so, and the numbers here are the starting point
 * for a licensed electrician, not a stamped drawing.
 */
import type { Project } from '../model';
import { groundHeight, masts } from '../project/edit';

export interface PowerOptions {
  /** Line voltage of the three-phase supply, V. */
  voltage?: number;
  /** Power factor of the LED drivers. */
  cosPhi?: number;
  /** Cable from the incoming switchboard to the distribution board, m. */
  feed?: number;
  /** Soil resistivity for the earthing calculation, Ω·m. */
  soil?: number;
  /** Rolling sphere radius of the lightning protection class, m (45 for class III). */
  sphere?: number;
  /** Highest voltage drop allowed, % of the nominal. */
  maxDrop?: number;
}

export interface Circuit {
  /** М3, С5 — the group on the mounting sheet. */
  name: string;
  /** Luminaires on the line and their total power, W. */
  count: number;
  power: number;
  /** Design current, A. */
  current: number;
  /** 3 for a three-phase line, 1 for a single-phase one. */
  phases: number;
  breaker: number;
  /** Nominal cross-section of one core, mm². */
  section: number;
  cable: string;
  /** Cable route, m. */
  length: number;
  drop: number;
}

export interface Earth {
  /** Rods 3 m long, 16 mm in diameter. */
  rods: number;
  /** Resistance of the whole earthing device, Ω. */
  resistance: number;
  /** What ПУЭ asks for, Ω. */
  required: number;
  note: string;
}

export interface Lightning {
  /** The class and the sphere it is checked with. */
  class: string;
  sphere: number;
  /** Radius the masts protect at ground level, m. */
  radius: number;
  /** The protected point farthest from every mast, m. */
  farthest: number;
  covered: boolean;
  note: string;
}

export interface PowerDesign {
  circuits: Circuit[];
  totalPower: number;
  /** Total current of the installation, A. */
  current: number;
  feeder: Circuit & { board: string };
  /** Where the board stands, in world metres. */
  boardAt: [number, number];
  rcd: { group: string; input: string };
  spd: string;
  earth: Earth | null;
  lightning: Lightning | null;
  warnings: string[];
}

/** Ampacity of copper cables with PVC insulation, three loaded cores in 30 °C air, A. */
export const AMPACITY: { s: number; a: number }[] = [
  { s: 1.5, a: 17.5 },
  { s: 2.5, a: 24 },
  { s: 4, a: 32 },
  { s: 6, a: 41 },
  { s: 10, a: 57 },
  { s: 16, a: 76 },
  { s: 25, a: 101 },
  { s: 35, a: 125 },
  { s: 50, a: 150 },
  { s: 70, a: 186 },
];

const BREAKERS = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160];
const RHO = 0.0185; // Ω·mm²/m, copper at 20 °C
const X = 0.08; // Ω/km, reactance of a cable
const CABLE_NAME = (s: number, phases: number) =>
  `ВВГнг(А)-LS ${phases === 3 ? '5' : '3'}×${String(s).replace('.', ',')}`;

const dropPercent = (current: number, length: number, section: number, phases: number, cos: number) => {
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const r = (RHO / section) * cos + (X / 1000) * sin; // Ω per metre
  const volts = phases === 3 ? Math.sqrt(3) * current * length * r : 2 * current * length * r;
  return (volts / (phases === 3 ? 400 : 230)) * 100;
};

/**
 * The smallest breaker that carries the current and the smallest cable that carries the breaker.
 * Outside, a cable thinner than 2,5 мм² is not used even when the current would allow it: the
 * mechanical strength and the terminals of the floodlights come first, not the copper price.
 */
function line(name: string, count: number, power: number, phases: number, length: number, cos: number, maxDrop: number, minSection = 2.5) {
  const current = phases === 3 ? power / (Math.sqrt(3) * 400 * cos) : power / (230 * cos);
  const breaker = BREAKERS.find((b) => b >= current) ?? BREAKERS[BREAKERS.length - 1];
  const over = breaker < current * 1.05;
  let chosen = AMPACITY[AMPACITY.length - 1];
  for (const c of AMPACITY) {
    if (c.a < breaker || c.s < minSection) continue;
    if (dropPercent(current, length, c.s, phases, cos) <= maxDrop) {
      chosen = c;
      break;
    }
  }
  const drop = dropPercent(current, length, chosen.s, phases, cos);
  const circuit: Circuit = {
    name,
    count,
    power,
    current,
    phases,
    breaker,
    section: chosen.s,
    cable: CABLE_NAME(chosen.s, phases),
    length,
    drop,
  };
  return { circuit, over, capacityShort: chosen.a < breaker };
}

/** Centre of the board: outside the nearest corner of the ground the light stands on. */
function boardPoint(project: Project): [number, number] {
  const area = project.room
    ? { cx: 0, cy: 0, w: project.room.length, h: project.room.width }
    : (() => {
        const field = project.field ?? project.grids[0];
        return { cx: field?.center[0] ?? 0, cy: field?.center[1] ?? 0, w: field?.width ?? 100, h: field?.height ?? 64 };
      })();
  const standing = masts(project);
  const mx = standing.length ? standing.reduce((s, m) => s + m.x, 0) / standing.length : area.cx;
  const my = standing.length ? standing.reduce((s, m) => s + m.y, 0) / standing.length : area.cy;
  const cornerX = area.cx + (mx >= area.cx ? 1 : -1) * (area.w / 2 + 4);
  const cornerY = area.cy + (my >= area.cy ? 1 : -1) * (area.h / 2 + 4);
  return [Math.round(cornerX * 10) / 10, Math.round(cornerY * 10) / 10];
}

/** Resistance of one vertical rod (Dwight's formula) and of a row of them with a utilisation factor. */
export function earthing(soil: number, rods: number, length = 3, diameter = 0.016): number {
  const one = (soil / (2 * Math.PI * length)) * Math.log((4 * length) / diameter);
  const use = rods <= 1 ? 1 : rods === 2 ? 0.85 : rods <= 4 ? 0.75 : 0.7;
  return one / (rods * use);
}

/** How many rods bring the resistance down to the required value, in a row with the usual spacing. */
export function rodsFor(soil: number, required: number): { rods: number; resistance: number } {
  for (let n = 1; n <= 30; n++) {
    const resistance = earthing(soil, n);
    if (resistance <= required) return { rods: n, resistance };
  }
  return { rods: 30, resistance: earthing(soil, 30) };
}

/** Radius a mast of height h protects at ground level with a rolling sphere of radius r. */
export const protectionRadius = (h: number, sphere: number) => (h >= sphere ? 0 : Math.sqrt(2 * sphere * h - h * h));

export function powerDesign(project: Project, options: PowerOptions = {}): PowerDesign {
  const cos = options.cosPhi ?? 0.92;
  const maxDrop = options.maxDrop ?? 5;
  const feed = options.feed ?? 30;
  const soil = options.soil ?? 100;
  const sphere = options.sphere ?? 45;
  const warnings: string[] = [];
  const boardAt = boardPoint(project);
  const ground = groundHeight(project);
  const circuits: Circuit[] = [];

  for (const mast of masts(project)) {
    if (!mast.lums.length) continue;
    const power = mast.lums.reduce((s, l) => s + l.power, 0);
    const length = Math.hypot(mast.x - boardAt[0], mast.y - boardAt[1]) + Math.max(1, mast.z - ground) + 5;
    const result = line(`${project.room ? 'С' : 'М'}${mast.id + 1}`, mast.lums.length, power, 3, Math.round(length), cos, maxDrop);
    circuits.push(result.circuit);
    if (result.capacityShort) warnings.push(`${result.circuit.name}: кабель ${result.circuit.cable} не держит автомат ${result.circuit.breaker} А — нужен расчёт с учётом прокладки.`);
    if (result.circuit.drop > maxDrop) warnings.push(`${result.circuit.name}: потеря напряжения ${result.circuit.drop.toFixed(1)} % — больше ${maxDrop} %, нужен кабель толще или щит ближе.`);
  }

  if (!circuits.length) warnings.push('Нет ни одного светильника — считать нечего.');
  const totalPower = circuits.reduce((s, c) => s + c.power, 0);
  const current = totalPower / (Math.sqrt(3) * 400 * cos);
  const mainBreaker = BREAKERS.find((b) => b >= current) ?? BREAKERS[BREAKERS.length - 1];
  let feederSection = AMPACITY[AMPACITY.length - 1];
  for (const c of AMPACITY) {
    if (c.s >= (project.room ? 4 : 6) && c.a >= mainBreaker && dropPercent(current, feed, c.s, 3, cos) <= maxDrop) {
      feederSection = c;
      break;
    }
  }
  if (feederSection.a < mainBreaker) warnings.push('Вводной кабель не держит вводной автомат — проверьте сечение по условиям прокладки.');
  const feeder: Circuit = {
    name: 'Ввод',
    count: project.lums.length,
    power: totalPower,
    current,
    phases: 3,
    breaker: mainBreaker,
    section: feederSection.s,
    cable: CABLE_NAME(feederSection.s, 3),
    length: feed,
    drop: dropPercent(current, feed, feederSection.s, 3, cos),
  };

  const outdoor = !project.room;
  const rcd = {
    group: outdoor
      ? 'УЗО 30 мА, тип А — на каждую группу (ПУЭ 7.1.7.1: сети наружного освещения)'
      : 'УЗО 30 мА, тип А — на группы розеток и на линии, где возможен контакт человека',
    input: 'УЗО 100 мА, тип S (селективное) на вводе + автомат на каждой линии',
  };
  const spd = outdoor
    ? 'УЗИП класса II (тип 2, 20/40 кА) на вводе: мачты выше 10 м ловят импульс, без УЗИП он уходит в светильники'
    : 'УЗИП типа 2 или 3 на вводе в помещение — требование ГОСТ Р 50571.4.443 для наружных линий';

  let earth: Earth | null = null;
  let lightning: Lightning | null = null;
  if (outdoor) {
    const required = soil > 100 ? 30 : 10;
    const { rods, resistance } = rodsFor(soil, required);
    earth = {
      rods,
      resistance,
      required,
      note: `Заземляющее устройство: ${rods} ${rods === 1 ? 'стержень' : rods < 5 ? 'стержня' : 'стержней'} по 3 м (Ø16 мм) в ряд, ${(soil <= 100 ? 3 : 6)} м между ними, соединённые полосой 40×4 мм. Норма ПУЭ 1.7.101 — не более ${required} Ом при ρ = ${soil} Ом·м.`,
    };
    const standing = masts(project);
    const heights = standing.map((m) => m.z - ground);
    const radius = heights.length ? Math.min(...heights.map((h) => protectionRadius(h, sphere))) : 0;
    // The worst point of the whole area, not just its corners: four masts stand AT the corners, so the
    // corners are the nearest ground to a mast and the centre of the pitch is the farthest point. An
    // earlier version measured the corners and called a pitch covered whose centre was 54 m away
    // against a 38 m radius (audit, finding 6).
    const area = project.field ?? project.grids[0];
    const samples: [number, number][] = [];
    if (area) {
      const nx = 12;
      const ny = 8;
      for (let i = 0; i <= nx; i++) {
        for (let j = 0; j <= ny; j++) {
          samples.push([
            area.center[0] + ((i / nx - 0.5) * area.width) * area.ax[0] + ((j / ny - 0.5) * area.height) * area.ay[0],
            area.center[1] + ((i / nx - 0.5) * area.width) * area.ax[1] + ((j / ny - 0.5) * area.height) * area.ay[1],
          ]);
        }
      }
    }
    if (standing.length && samples.length) {
      let farthest = 0;
      let worstAt: [number, number] = samples[0];
      for (const [x, y] of samples) {
        const d = Math.min(...standing.map((m) => Math.hypot(m.x - x, m.y - y)));
        if (d > farthest) {
          farthest = d;
          worstAt = [x, y];
        }
      }
      const covered = farthest <= radius;
      const at = `точка (${worstAt[0].toFixed(1).replace('.', ',')}; ${worstAt[1].toFixed(1).replace('.', ',')})`;
      lightning = {
        class: 'III (РД 34.21.122 / IEC 62305)',
        sphere,
        radius,
        farthest,
        covered,
        note: covered
          ? `Мачты работают молниеприёмниками: при высоте ${[...new Set(heights.map((h) => h.toFixed(1)))].map((h) => h.replace('.', ',')).join(' / ')} м каждая держит зону радиусом ${radius.toFixed(1).replace('.', ',')} м по методу катящейся сферы ${sphere} м, а самая дальняя точка площадки — ${at} — в ${farthest.toFixed(1).replace('.', ',')} м. На каждой мачте нужен стержень выше светильников не менее 0,5 м и отдельный токоотвод к заземлителю.`
          : `Мачты не накрывают всю площадку: радиус защиты ${radius.toFixed(1).replace('.', ',')} м, а ${at} лежит в ${farthest.toFixed(1).replace('.', ',')} м от ближайшей мачты. Нужны отдельные молниеприёмники (или мачты выше) по РД 34.21.122 / IEC 62305.`,
      };
      if (!covered) warnings.push('Молниезащита не закрывает всю площадку — посчитайте отдельные молниеприёмники.');
    } else {
      lightning = {
        class: 'III (РД 34.21.122 / IEC 62305)',
        sphere,
        radius: 0,
        farthest: 0,
        covered: false,
        note: 'Мачт нет — молниезащита не проверяется.',
      };
    }
    if (earth) earth.note += ' Грунт принят однородным: перед сдачей нужен замер сопротивления и проект электрика.';
  }

  if (current > 0 && circuits.some((c) => c.phases === 3 && c.power > 0)) {
    const groups = circuits.length;
    if (groups > 0 && current > 0) {
      const spread = Math.abs(circuits[0].current - circuits[circuits.length - 1].current);
      if (spread > 0.5 * circuits[0].current && circuits.length > 2) {
        warnings.push('Группы сильно различаются по мощности — распределите светильники по фазам равномернее.');
      }
    }
  }

  return { circuits, totalPower, current, feeder: { ...feeder, board: `X ${boardAt[0].toFixed(1).replace('.', ',')} · Y ${boardAt[1].toFixed(1).replace('.', ',')}` }, boardAt, rcd, spd, earth, lightning, warnings };
}
