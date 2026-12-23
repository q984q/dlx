/** Client report on A4 sheets; the browser's "Save as PDF" turns it into a file. */
import { ArrowLeft, Download, ListChecks, Minus, Plus, Printer, TriangleAlert } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { beamAngle, efficacy, peakIntensity } from '../calc/beam';
import { checkStandard, passes } from '../calc/check';
import { lightFigures } from '../calc/figures';
import { emergencySurvey, emergencyVerdict, PANIC_LUX, ROUTE_LUX } from '../calc/emergency';
import { energyOf, kwhText, usualHours } from '../calc/energy';
import type { GlareSurvey } from '../calc/glare';
import { stats as statsOf, type Stats } from '../calc/illuminance';
import { roomLight } from '../calc/indoor';
import { meanHeight, roofIsFlat, roofLabel, roofOf } from '../calc/roof';
import { aimPoint, orientationOf } from '../calc/orientation';
import { EV_HEIGHT, mainGrid, planeNormal, planeValues, VERTICAL, verticalStats } from '../calc/planes';
import { standardById, standardFor, type Standard } from '../calc/standards';
import { ugrSurvey } from '../calc/ugr';
import { isTypical } from '../design/library';
import type { Grid, Project, Vec3 } from '../model';
import { groundHeight, masts as mastsOf, type Mast } from '../project/edit';
import { fieldOf } from '../project/frame';
import { aimPlanImage } from '../render/aimPlan';
import { coord, fmt, formatLux, niceScale, plural, short } from '../render/colormap';
import { buildTitle, VERSION } from '../version';
import { drawPlan, fitView, standCorners, type PlanScene } from '../render/drawPlan';
import { renderStills, standIsBlocked } from '../render3d/stadium';
import { DEFAULT_PRICES, estimate as estimateOf, estimateCsv, type EstimateItem, type PriceKey } from '../report/estimate';
import { downloadCsv, mountingCsv, mountingRows } from '../report/mounting';
import { powerDesign } from '../report/power';
import { controlPoints, protocolCsv, protocolSummary, rasterDarkest } from '../report/protocol';
import { Logo } from './Logo';
import { PolarDiagram } from './PolarDiagram';
import { ValuesTable } from './ValuesTable';
import { OutputDialog } from './OutputDialog';
import { barsImage } from '../render/bars';
import { printed, readParts, writeParts, type PartId } from '../report/parts';
import './report.css';

export interface GridResult {
  id: string;
  values: Float64Array;
  stats: Stats;
  scene: PlanScene;
}

interface Props {
  project: Project;
  results: GridResult[];
  /** Chosen standard, '' when none was chosen. */
  standard: string;
  glare: GlareSurvey | null;
  /** Not edited since it was opened, so DIALux's saved values still describe it. */
  unchanged: boolean;
  onClose: () => void;
  /** Saves the titles into the project, so that they travel in the file and do not leak to the next one. */
  onTitles: (titles: { object: string; client: string; author: string }) => void;
}

interface Titles {
  object: string;
  client: string;
  author: string;
}

const STORAGE = 'svet-polya:report';
const PRICES = 'svet-polya:prices';

/** Unit prices the user typed in, remembered between sessions. */
function storedPrices(): Record<PriceKey, number> {
  try {
    return { ...DEFAULT_PRICES, ...(JSON.parse(localStorage.getItem(PRICES) ?? '{}') as Partial<Record<PriceKey, number>>) };
  } catch {
    return { ...DEFAULT_PRICES };
  }
}

/** Which editable price a line of the estimate is counted at. */
const priceKeyOf = (item: EstimateItem): PriceKey => (item.key.startsWith('lum:') ? 'lum' : (item.key as PriceKey));

function storedTitles(): Partial<Titles> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) ?? '{}');
  } catch {
    return {};
  }
}

/** The plan as an image as wide as the sheet's text column (182 mm), at most `maxHeight` mm tall. */
function planImage(scene: PlanScene, maxHeight: number, show = { heat: true, isolines: true }, gray = false) {
  // Masts far behind the pitch call for a taller picture, or the pitch comes out tiny.
  const view = fitView(scene, 1000, 1000);
  const extent = (points: number[]) => (Math.max(...points) - Math.min(...points)) * view.scale + 90;
  const corners = [scene.field, scene.grid?.grid].flatMap((a) =>
    a
      ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
          a.center[0] + (a.ax[0] * i * a.width + a.ay[0] * j * a.height) / 2,
          a.center[1] + (a.ax[1] * i * a.width + a.ay[1] * j * a.height) / 2,
        ])
      : [],
  );
  const stands = scene.field && scene.stands ? standCorners(scene.field, scene.stands).flat() : [];
  const shell = scene.shell
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [scene.shell!.center[0] + (i * scene.shell!.length) / 2, scene.shell!.center[1] + (j * scene.shell!.width) / 2])
    : [];
  const points = [...corners, ...scene.masts.map((m) => [m.x, m.y]), ...stands, ...shell];
  const natural = points.length ? (extent(points.map((p) => p[0])) + 60) / extent(points.map((p) => p[1])) : 1.6;
  const aspect = Math.min(1.75, Math.max(182 / maxHeight, natural));

  const [w, h] = [860, 860 / aspect];
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * 2.4);
  canvas.height = Math.round(h * 2.4);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2.4, 2.4);
  // Aim points have their own sheets; here they would hide the isolines.
  const sheetScene: PlanScene = {
    ...scene,
    selectedMast: undefined,
    selectedLum: undefined,
    show: { ...show, values: false, aims: false },
    paper: true,
    heatGray: gray,
  };
  drawPlan(ctx, w, h, fitView(sheetScene, w, h), sheetScene);
  return canvas.toDataURL('image/png');
}

/** False colours of one vertical plane over the pitch, on a scale shared by all four. */
function verticalImage(project: Project, grid: Grid, plane: (typeof VERTICAL)[number], scaleMax: number) {
  const step = Math.max(grid.width, grid.height) / 140;
  const [nx, ny] = [Math.ceil(grid.width / step), Math.ceil(grid.height / step)];
  const scene: PlanScene = {
    field: fieldOf(project),
    raster: { grid, nx, ny, values: planeValues(project, grid, plane, nx, ny) },
    masts: [],
    ground: groundHeight(project),
    scaleMax,
    show: { heat: true, isolines: true, values: false, aims: false },
    paper: true,
  };
  const [w, h] = [520, 350];
  const canvas = document.createElement('canvas');
  canvas.width = w * 2.4;
  canvas.height = h * 2.4;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2.4, 2.4);
  drawPlan(ctx, w, h, fitView({ field: scene.field, masts: [] }, w, h, 8), { ...scene, legend: true });
  return canvas.toDataURL('image/png');
}

/** How much of the average illuminance comes from the reflected light, in words. */
function shelfShare(project: Project, avg: number, indirect?: number) {
  if (!indirect || avg <= indirect) return 'не определён';
  return `${fmt((indirect / avg) * 100, 0)} %`;
}

/** Which way a vertical plane faces, as seen on the plan. */
const facing = ([x, y]: Vec3) => (Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'вправо' : 'влево') : y > 0 ? 'вверх' : 'вниз');

// Aiming sheets: two blocks side by side, one per mast (heights in millimetres).
// The sheet's text area is about 250 mm tall; the note under the blocks takes some of it.
const SHEET = 238;
const ROW = 4.1;
const PLAN = 74;

interface Block {
  mast: Mast;
  from: number;
  to: number;
}

function aimingPages(masts: Mast[]): Block[][] {
  const blocks: (Block & { height: number })[] = [];
  for (const mast of masts) {
    for (let from = 0; from < mast.lums.length; ) {
      // A mast with more rows than one sheet holds continues in the next block, without the plan.
      const head = from === 0 ? PLAN : 14;
      const rows = Math.min(mast.lums.length - from, Math.floor((SHEET - head) / ROW));
      blocks.push({ mast, from, to: from + rows, height: head + rows * ROW + 4 });
      from += rows;
    }
  }
  const pages: Block[][] = [];
  let used = Infinity;
  for (let k = 0; k < blocks.length; k += 2) {
    const pair = blocks.slice(k, k + 2);
    const height = Math.max(...pair.map((b) => b.height));
    if (used + height > SHEET) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(...pair);
    used += height;
  }
  return pages;
}

/** Rows of point values one sheet holds: three columns of sixty, the size of a readable table. */
const POINTS_PER_SHEET = 180;

/** Every sample of a plane with its place on the plan, in the order the grid stores them. */
function pointRows(grid: Grid, values: ArrayLike<number>) {
  return Array.from({ length: grid.nx * grid.ny }, (_, n) => {
    const i = n % grid.nx;
    const j = Math.floor(n / grid.nx);
    const u = -grid.width / 2 + ((i + 0.5) * grid.width) / grid.nx;
    const v = -grid.height / 2 + ((j + 0.5) * grid.height) / grid.ny;
    return {
      n: n + 1,
      x: grid.center[0] + grid.ax[0] * u + grid.ay[0] * v,
      y: grid.center[1] + grid.ax[1] * u + grid.ay[1] * v,
      e: values[n] ?? 0,
    };
  });
}

/** Splits a list into pages of `size` items. */
function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let k = 0; k < list.length; k += size) out.push(list.slice(k, k + size));
  return out;
}

export default function Report({ project, results, standard, glare, unchanged, onClose, onTitles }: Props) {
  const [titles, setTitles] = useState<Titles>(() => {
    const saved = storedTitles();
    return {
      // The project keeps its own titles; the performer is remembered across projects, being one person.
      object: project.titles?.object ?? project.name,
      client: project.titles?.client ?? '',
      author: project.titles?.author ?? saved.author ?? '',
    };
  });
  const [stills, setStills] = useState<string[] | null>(null);
  /** Which documents the report prints, chosen in the «Вывод» window (see report/parts). */
  const [parts, setParts] = useState<Set<PartId>>(readParts);
  const [output, setOutput] = useState(false);
  const chooseParts = (next: Set<PartId>) => {
    setParts(next);
    writeParts(next);
  };
  const [zoom, setZoom] = useState(1);
  /** Once the page is zoomed by hand, a window resize must not pull it back. */
  const zoomedByHand = useRef(false);

  /**
   * A title is typed letter by letter, and every letter of it would be an undo step and a recount of
   * the whole report. So the project gets the names when the field loses focus or the report closes.
   */
  const pendingTitles = useRef<Titles | null>(null);
  const commitTitles = useCallback(() => {
    const value = pendingTitles.current;
    if (!value) return;
    pendingTitles.current = null;
    onTitles(value);
  }, [onTitles]);
  useEffect(() => commitTitles, [commitTitles]);

  /** The field shows the letter at once; the project gets it on blur. */
  const setTitle = (key: keyof Titles, value: string) => {
    const next = { ...titles, [key]: value };
    setTitles(next);
    pendingTitles.current = next;
    if (key !== 'author') return;
    try {
      // The performer is the same person for every project, so it is remembered for the next one too.
      localStorage.setItem(STORAGE, JSON.stringify({ author: next.author }));
    } catch {
      // Private browsing without storage: the field simply is not remembered.
    }
  };

  /** A4 is 794 px wide at 96 dpi: the sheet is shown whole when the window allows. */
  const fitWidth = useCallback(() => {
    setZoom(Math.min(1, (window.innerWidth - 24) / 794));
    zoomedByHand.current = false;
  }, []);
  const stepZoom = (delta: number) => {
    zoomedByHand.current = true;
    setZoom((z) => Math.min(2, Math.max(0.4, Math.round((z + delta) * 10) / 10)));
  };
  useEffect(() => {
    fitWidth();
    const fit = () => {
      if (!zoomedByHand.current) fitWidth();
    };
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fitWidth]);

  useEffect(() => {
    // Rendering takes a moment, so the sheets appear first.
    const timer = setTimeout(async () => {
      await document.fonts.ready;
      try {
        setStills(
          renderStills(project, [
            { preset: 'overview', width: 1680, height: 1250, labels: project.lums.length <= 24 },
            { preset: standIsBlocked(project) ? 'player' : 'stand', width: 1600, height: 720, labels: false },
          ]),
        );
      } catch {
        setStills([]);
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [project]);

  // The browser proposes the document title as the file name of the PDF.
  useEffect(() => {
    const before = document.title;
    document.title = `Расчёт освещения — ${titles.object.replace(/[\\/:*?"<>|]+/g, ' ')}`;
    return () => {
      document.title = before;
    };
  }, [titles.object]);

  const [prices, setPrices] = useState<Record<PriceKey, number>>(storedPrices);
  useEffect(() => {
    try {
      localStorage.setItem(PRICES, JSON.stringify(prices));
    } catch {
      // Без памяти цены просто не переживут перезагрузку, на расчёт это не влияет.
    }
  }, [prices]);

  const electrical = useMemo(() => powerDesign(project), [project]);
  const cost = useMemo(() => estimateOf(project, electrical, prices), [project, electrical, prices]);
  const protocol = useMemo(() => {
    const mainId = mainGrid(project)?.id;
    const grid = project.grids.find((g) => g.id === mainId) ?? project.grids[0];
    const result = results.find((r) => r.id === grid?.id) ?? results[0];
    if (!grid || !result) return null;
    // Контрольные точки ставятся туда, где норма велит мерить, а «самая тёмная точка» берётся из
    // растра: сетка может перешагнуть тёмную полосу, и тогда акт доказывал бы не то.
    const raster = result.scene.raster;
    const darkest = raster ? rasterDarkest(grid, raster.nx, raster.ny, raster.values) : undefined;
    return {
      grid,
      points: controlPoints(grid, result.values, darkest),
      summary: protocolSummary(result.values, darkest?.lux),
      darkest,
    };
  }, [project, results]);

  const masts = useMemo(() => mastsOf(project), [project]);
  /**
   * The pictures of every plane, one per document. Only what is printed is drawn: a canvas is not
   * free, and six styles over five planes would be thirty of them behind a report nobody asked for.
   */
  const shots = useMemo(
    () =>
      results.map((r) => {
        const grid = project.grids.find((g) => g.id === r.id);
        // What the values table below the plan leaves of the sheet.
        const height = 212 - 4.4 * ((grid?.ny ?? 13) + 1);
        return {
          color: parts.has('color') ? planImage(r.scene, height) : '',
          isolines: parts.has('isolines') ? planImage(r.scene, height, { heat: false, isolines: true }) : '',
          gray: parts.has('gray') ? planImage(r.scene, height, { heat: true, isolines: false }, true) : '',
          bars:
            parts.has('bars') && grid
              ? barsImage(grid, r.values, { width: 640, height: 360, scaleMax: r.scene.scaleMax })
              : '',
        };
      }),
    [results, project, parts],
  );
  const ground = groundHeight(project);
  const aimPlans = useMemo(
    () => new Map(masts.map((m) => [m.id, aimPlanImage(project.field ?? project.grids[0], m, ground)])),
    [masts, project, ground],
  );

  const shell = project.shell;
  const shellLight = useMemo(() => (shell ? roomLight(project, { ...shell, plane: 0, kind: shell.name, roof: undefined }) : null), [project, shell]);

  const gridOf = (id: string) => project.grids.find((g) => g.id === id)!;
  const main = results.find((r) => r.id === mainGrid(project)?.id) ?? results[0];
  const power = project.lums.reduce((s, l) => s + l.power, 0) / 1000;
  const heights = [...new Set(masts.map((m) => short(m.z - ground)))];
  const types = project.types.filter((t) => project.lums.some((l) => l.typeId === t.id));
  const countOf = (typeId: string) => project.lums.filter((l) => l.typeId === typeId).length;
  // «22 декабря 2026 г.» плюс точка давали «г..» — год пишется без сокращения, точка ставится одна.
  const date = (() => {
    const now = new Date();
    const day = now.getDate();
    const month = now.toLocaleDateString('ru-RU', { month: 'long' });
    return `${day} ${month} ${now.getFullYear()}`;
  })();

  const chosen = standardFor(standard, project.custom);
  const ev = useMemo(
    () => (chosen?.ev ? verticalStats(project, gridOf(main.id)) : undefined),
    [project, chosen, main.id],
  );
  const ugr = useMemo(() => (project.room ? ugrSurvey(project, project.room) : null), [project]);
  const energy = energyOf(project, main.stats.avg, project.hoursPerYear ?? usualHours(project));
  const emergency = useMemo(() => emergencySurvey(project), [project]);
  // Вердикт листа считается тем же движком, что и панель: по фактическому минимуму растра на улице
  // и по прямому свету в помещении, а не по статистике сетки.
  const figures = useMemo(() => lightFigures(project, chosen), [project, chosen]);
  const judge = (std: Standard) =>
    checkStandard(
      std,
      {
        eh: figures?.eh ?? main.stats,
        direct: figures?.direct,
        judged: figures?.judged,
        reflected: figures?.reflected,
        ta: figures?.ta,
        ev: std.ev ? ev : undefined,
        gr: glare?.max,
        ugr: ugr?.max,
      },
      project.maintenance,
    );
  const classes = ['en3', 'en2', 'en1'].map((id) => standardById(id)!);
  // Without a chosen standard, the highest EN 12193 class the pitch meets.
  const best = [...classes].reverse().find((std) => passes(judge(std)));
  // A room is never judged by the pitch classes: without a chosen norm it falls back to an office.
  const fallbackRoom = standardById('in-office')!;
  const std = chosen ?? (project.room ? fallbackRoom : best ?? classes[0]);
  const noNormPitch = !chosen && !project.room;
  const noNormRoom = !chosen && !!project.room;
  const checks = judge(std);
  const met = passes(checks);
  const failed = checks.filter((c) => c.ok !== true);

  const vertical = useMemo(() => {
    if (!ev) return null;
    const grid = gridOf(main.id);
    const scale = niceScale(Math.max(...VERTICAL.map((p) => statsOf(planeValues(project, grid, p)).max)));
    const field = fieldOf(project)!;
    return VERTICAL.map((plane) => ({
      plane,
      facing: facing(planeNormal(field, plane)),
      stats: ev[plane],
      image: verticalImage(project, grid, plane, scale),
    }));
  }, [ev, project, main.id]);

  // How far the figures are from the values DIALux saved in the project file.
  const check = useMemo(() => {
    if (!unchanged) return null;
    let avg = 0;
    let point = 0;
    let found = false;
    for (const r of results) {
      const saved = project.grids.find((g) => g.id === r.id)?.saved;
      if (!saved) continue;
      found = true;
      const mean = saved.reduce((s, v) => s + v, 0) / saved.length;
      avg = Math.max(avg, Math.abs(r.stats.avg / mean - 1) * 100);
      r.values.forEach((v, k) => (point = Math.max(point, Math.abs(v - saved[k]))));
    }
    return found ? { avg, point } : null;
  }, [unchanged, results, project]);

  // Without WebGL there are no 3D pictures, and the sheets close up over their places.
  const pictures = !stills || stills.length > 0;
  // A room has no aim points to hang on a mast: its own sheet is the mounting one.
  const aiming = project.room ? [] : aimingPages(masts);
  // The installation sheet: 26 rows fit a page without squeezing.
  const mounting = mountingRows(project);
  const mountPages = Array.from({ length: Math.ceil(mounting.length / 26) }, (_, k) => mounting.slice(k * 26, k * 26 + 26));
  const secondView = standIsBlocked(project) ? 'Вид с поля' : 'Вид с трибуны';
  // Documents the «Вывод» window allows, counted exactly: the footer numbers the sheets with it.
  const planDocs = (['isolines', 'gray', 'color', 'bars'] as PartId[]).filter((id) => parts.has(id));
  const pointPagesOf = (grid: Grid) => (parts.has('points') ? Math.max(1, Math.ceil((grid.nx * grid.ny) / POINTS_PER_SHEET)) : 0);
  const total =
    1 + // the cover
    (printed(parts, 'summary') ? 1 : 0) +
    results.reduce((n, r) => n + planDocs.length + (parts.has('table') ? 1 : 0) + pointPagesOf(gridOf(r.id)), 0) +
    (vertical && parts.has('vertical') ? 1 : 0) +
    (parts.has('aiming') ? aiming.length : 0) +
    (parts.has('mounting') ? mountPages.length : 0) +
    (['equipment', 'power', 'estimate', 'act'] as PartId[]).filter((id) => parts.has(id)).length;
  let page = 0;
  /** `formal` draws the ГОСТ 2.301 frame and the corner stamp, as a drawing for the customer's file. */
  const sheet = (title: string, children: ReactNode, formal = false) => {
    page++;
    return (
      <section className={formal ? 'sheet formal' : 'sheet'} key={page}>
        <header>
          <Logo size={20} />
          <span>{titles.object}</span>
          <h2>{title}</h2>
        </header>
        <div className="body">{children}</div>
        {formal && (
          <div className="stamp">
            <b>{titles.object}</b>
            <span>Свет поля · {titles.author || 'исполнитель не указан'}</span>
            <span>Лист {page + 1} из {total}</span>
          </div>
        )}
        <footer>
          <span title={buildTitle}>
            Свет поля {VERSION} · {project.room ? 'расчёт освещения помещения' : 'расчёт наружного освещения'}
          </span>
          <span>{page + 1} / {total}</span>
        </footer>
      </section>
    );
  };

  const field = (key: keyof Titles, label: string) => (
    <label>
      <span>{label}</span>
      <input
        value={titles[key]}
        onChange={(e) => setTitle(key, e.target.value)}
        onBlur={commitTitles}
        onKeyDown={(e) => e.key === 'Enter' && commitTitles()}
        placeholder="не указано"
      />
    </label>
  );

  return (
    <div className="report">
      <div className="report-bar">
        <button onClick={onClose}>
          <ArrowLeft size={16} /> К проекту
        </button>
        {field('object', 'Объект')}
        {field('client', 'Заказчик')}
        {field('author', 'Исполнитель')}
        {mounting.length > 0 && (
          <button
            onClick={() => downloadCsv(`Монтажная ведомость — ${project.name}`, mountingCsv(project))}
            title="Скачать монтажную ведомость для Excel: координаты, высоты и углы каждого светильника"
          >
            <Download size={16} /> Ведомость
          </button>
        )}
        <button
          onClick={() => downloadCsv(`Смета — ${project.name}`, estimateCsv(project, cost))}
          title="Скачать смету для Excel"
        >
          <Download size={16} /> Смета
        </button>
        {protocol && (
          <button
            onClick={() => downloadCsv(`Протокол измерений — ${project.name}`, protocolCsv(project, protocol.grid, results.find((r) => r.id === protocol.grid.id)?.values ?? []))}
            title="Скачать протокол «факт / расчёт» для замеров на объекте"
          >
            <Download size={16} /> Протокол
          </button>
        )}
        <button
          onClick={() => setOutput(true)}
          title="Какие листы печатать: список документов с отметками, как окно вывода DIALux"
        >
          <ListChecks size={16} /> Состав
        </button>
        <button
          className="primary"
          onClick={() => window.print()}
          disabled={!stills}
          title="Откроется печать браузера: в списке принтеров выберите «Сохранить как PDF». Картинки уже готовы."
        >
          <Printer size={16} /> {stills ? 'Печать / PDF' : 'Готовлю картинки…'}
        </button>
        <span className="report-count">
          Листов: {total}
        </span>
        <div className="zoom-cluster" title="Масштаб листов на экране; на печать не влияет">
          <button aria-label="Уменьшить масштаб" onClick={() => stepZoom(-0.1)}>
            <Minus size={13} />
          </button>
          <button className="pct" title="По ширине окна" onClick={fitWidth}>
            {Math.round(zoom * 100)} %
          </button>
          <button aria-label="Увеличить масштаб" onClick={() => stepZoom(0.1)}>
            <Plus size={13} />
          </button>
        </div>
        {project.warnings.map((w) => (
          <p key={w} className="alert">
            <TriangleAlert size={15} />
            <span>
              <b>Проверьте до отправки заказчику (в PDF не попадёт):</b> {w}
            </span>
          </p>
        ))}
      </div>

      <div className="sheets" style={{ zoom }}>
        <section className="sheet cover">
          <div className="cover-head">
            <Logo size={34} />
            <span>Свет поля</span>
            <time>{date}</time>
          </div>
          <p className="cover-version muted" title={buildTitle}>
            версия {VERSION}
          </p>
          <p className="kicker">Проект освещения</p>
          <h1>{titles.object}</h1>
          {pictures && (
            <div className="hero">{stills?.[0] && <img src={stills[0]} alt={project.room ? 'Вид помещения' : 'Ночной вид поля'} />}</div>
          )}
          <div className="figures">
            <div>
              <b>{formatLux(main.stats.avg)}</b>
              <span>лк — средняя освещённость</span>
            </div>
            <div>
              <b>{fmt(main.stats.u0, 2)}</b>
              <span>равномерность Eмин/Eср</span>
            </div>
            <div>
              <b>{project.lums.length}</b>
              <span>
                {project.room
                  ? plural(project.lums.length, 'светильник', 'светильника', 'светильников')
                  : plural(project.lums.length, 'прожектор', 'прожектора', 'прожекторов')} · {fmt(power, 1)} кВт
              </span>
            </div>
            <div>
              <b>{masts.length}</b>
              <span>
                {project.shell
                  ? `${
                      (project.shell.roof ?? 'dome') === 'open'
                        ? plural(masts.length, 'крепление', 'крепления', 'креплений')
                        : plural(masts.length, 'подвес', 'подвеса', 'подвесов')
                    } · ${heights.join(' / ')} м`
                  : project.room
                    ? `${plural(masts.length, 'точка', 'точки', 'точек')} подвеса · ${heights.join(' / ')} м`
                    : `${plural(masts.length, 'мачта', 'мачты', 'мачт')} · ${heights.join(' / ')} м`}
              </span>
            </div>
          </div>
          <dl className="parties">
            {titles.client && (
              <div>
                <dt>Заказчик</dt>
                <dd>{titles.client}</dd>
              </div>
            )}
            {titles.author && (
              <div>
                <dt>Исполнитель</dt>
                <dd>{titles.author}</dd>
              </div>
            )}
          </dl>
          {pictures && (
            <p className="cover-note">
              Изображение построено по расчёту: яркость {project.room ? 'пола' : 'газона'} соответствует расчётной
              освещённости.{' '}
              {project.room ? 'Светильники показаны условно.' : project.shell ? 'Подвесы, купол и лучи показаны условно.' : 'Мачты и лучи показаны условно.'}
            </p>
          )}
        </section>

        {printed(parts, 'summary') &&
          sheet(
          'Результаты расчёта',
          // A column in which the picture gives way when the tables are long.
          <div className="summary">
            <div className={met ? 'verdict ok' : 'verdict bad'}>
              <b>
                {noNormPitch && !best
                  ? 'Не достигает требований класса III по EN 12193'
                  : met
                    ? `${std.checklist?.length ? 'Проверяемые показатели соответствуют' : 'Соответствует'}: ${std.name}`
                    : `Не соответствует: ${std.name}`}
              </b>
              <span>
                {std.about}.
                {noNormPitch && ' Норма не выбрана — показан высший выполняемый класс.'}
                {noNormRoom && ' Норма не выбрана — проверка показана для офиса 500 лк; выберите норму помещения в панели.'}
                {!met && ` Не выполняется: ${failed.map((c) => `${c.label.replace(', лк', '')} ${c.value} (норма ${c.need})`).join(', ')}.`}
              </span>
            </div>

            <h3>Проверка по норме: {std.name}</h3>
            <table className="data">
              <thead>
                <tr>
                  <th>Показатель, основная площадка</th>
                  <th>Норма</th>
                  <th>Расчёт</th>
                  <th>Итог</th>
                </tr>
              </thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td>{c.need}</td>
                    <td><b>{c.value}</b></td>
                    <td className={c.ok ? 'yes' : 'no'}>
                      {c.ok ? 'выполняется' : c.ok === false ? 'не выполняется' : 'не рассчитано'}
                      {c.basis === 'dense' && <small className="basis"> по растру 1 м</small>}
                      {c.basis === 'direct' && <small className="basis"> по прямому свету</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">
              {!project.room && std.id.startsWith('en') &&
                `Классы EN 12193: ${classes.map((c) => `${c.name.replace('EN 12193, ', '')} — ${passes(judge(c)) ? 'выполняется' : 'нет'}`).join(', ')}. `}
              Цветопередача Ra ≥ {std.ra} проверяется по паспорту {project.room ? 'светильника' : 'прожектора'}. {std.note} Пороги сверяются с действующей редакцией
              документа, на который ссылается договор.
            </p>
            {std.checklist?.length ? (
              <p className="note">
                <b>Проверяется по паспорту и протоколу измерений, не расчётом:</b>{' '}
                {std.checklist.map((line) => line.replace(/\.$/, '')).join('; ')}. Поэтому вердикт выше и называется
                «проверяемые показатели»: программа не выдаёт себя за поверку пульсации и цветопередачи.
              </p>
            ) : null}

            <h3>Горизонтальная освещённость</h3>
            <table className="data">
              <thead>
                <tr>
                  <th>Площадка</th>
                  <th>Размер, м</th>
                  <th>Eср, лк</th>
                  <th>Eмин по сетке, лк</th>
                  <th>Eмакс, лк</th>
                  <th>Eмин/Eср</th>
                  <th>Eмин/Eмакс</th>
                  <th>Eмин по растру, лк</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const g = gridOf(r.id);
                  return (
                    <tr key={r.id}>
                      <td>{g.name}</td>
                      <td>{short(g.width)} × {short(g.height)}</td>
                      <td><b>{formatLux(r.stats.avg)}</b></td>
                      <td>{formatLux(r.stats.min)}</td>
                      <td>{formatLux(r.stats.max)}</td>
                      <td>{fmt(r.stats.u0, 2)}</td>
                      <td>{fmt(r.stats.u1, 2)}</td>
                      {/* The grid can step over a dark spot; the dense raster finds it. */}
                      <td>{formatLux(statsOf(r.scene.raster?.values ?? r.values).min)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <p className="note">
              Вердикт по Eмин/Eср считается по фактическому минимуму — по растру с шагом 1 м, а не только в узлах
              сетки: между двумя узлами в 5,25 м освещённость проседает ещё на 5–15 %, и сетка, которая этого не видит,
              выдаёт «соответствует» полю, где у бровки вдвое темнее. Сетка EN 12193 ставит узлы на кромки площадки
              (для 105 м и 21 узла шаг 105/(21−1) = 5,25 м), поэтому её углы — настоящие углы поля. В помещении сетка
              EN 12464-1 мерит центры прямоугольников, а равномерность считается по прямому свету: отражённая добавка
              одна на все точки и завышает Eмин.
            </p>

            {pictures && (
              <>
                <div className="still">{stills?.[1] && <img src={stills[1]} alt={secondView} />}</div>
                <p className="note still-note">{secondView}</p>
              </>
            )}

            <h3>Как получены цифры</h3>
            <p className="note">
              Прямой свет по фотометрии светильников (кривым силы света), коэффициент эксплуатации {fmt(project.maintenance, 2)}.{' '}
              {project.shell && (project.shell.roof ?? 'dome') === 'open' ? (
                <>
                  Площадка огорожена стенами высотой {fmt(project.shell.height, 1)} м
                  {project.shell.glazing ? ` (окна — ${Math.round(project.shell.glazing * 100)} % площади стен)` : ''}
                  , прожекторы закреплены на стенах, опор на газоне нет. Учтён свет, отражённый от стен и
                  покрытия: его средняя величина {shellLight ? `${formatLux(shellLight.indirect)} лк ` : ''}распределена
                  по площадке, вклад в среднюю освещённость — {shelfShare(project, main.stats.avg, shellLight?.indirect)}.
                  Верх открыт, поэтому часть света уходит в небо; форма отражённых пятен не моделируется.
                </>
              ) : project.shell ? (
                <>
                  Поле стоит в замкнутой оболочке ({project.shell.name.toLowerCase()} {fmt(project.shell.length, 1)} ×{' '}
                  {fmt(project.shell.width, 1)} м, высота {fmt(project.shell.height, 1)} м), прочитанной из 3D-модели
                  проекта. Учтён и свет, отражённый от купола, стен и газона: его средняя величина{' '}
                  {shellLight ? `${formatLux(shellLight.indirect)} лк ` : ''}распределена по всему объёму, вклад в среднюю
                  освещённость поля — {shelfShare(project, main.stats.avg, shellLight?.indirect)}. Форму отражённых пятен на
                  куполе модель не воспроизводит.
                </>
              ) : project.room ? (
                <>
                  Помещение {project.room.length} × {project.room.width} × {project.room.height} м, рабочая плоскость{' '}
                  {project.room.plane} м.{' '}
                  {roofIsFlat(roofOf(project.room))
                    ? 'Потолок плоский.'
                    : `Крыша — ${roofLabel(project.room)}, средняя высота ${fmt(meanHeight(project.room), 1)} м; скаты учтены в отражённом свете.`}{' '}
                  Учтён и свет, отражённый от стен, потолка и пола: его средняя величина
                  распределена по всему помещению. Форма отражённых пятен и мебель не моделируются.
                  {ugr ? ` Ослеплённость UGR — ${fmt(ugr.max)} по CIE 117, худшее из положений наблюдателя (глаз 1,2 м, у стены лицом внутрь).` : ''}
                </>
              ) : (
                <>
                  {project.stands?.length ? 'Тени трибун и козырьков учтены; отражения и рельеф не учитываются.' : 'Отражения, тени и рельеф не учитываются.'}{' '}
                  Ослеплённость GR — расчётная оценка по CIE 112{glare ? ` (наибольшая ${fmt(glare.max, 1)})` : ''}.
                </>
              )}{' '}
              Сетка {main ? `${gridOf(main.id).nx} × ${gridOf(main.id).ny}` : '—'} проверена плотным растром: наименьшая
              освещённость между расчётными точками — {main ? formatLux(statsOf(main.scene.raster?.values ?? main.values).min) : '—'} лк,
              по точкам сетки — {main ? formatLux(main.stats.min) : '—'} лк. Если пятно света уже шага сетки, растр находит его
              раньше точек.
              Фактические значения после монтажа зависят от точности прицеливания, напряжения сети и чистоты оптики.
              Энергия: {fmt(energy.power / 1000, 2)} кВт установленной мощности, {fmt(energy.density, 1)} Вт/м²
              {energy.perLux === null ? '' : ` (${fmt(energy.perLux, 1)} Вт/м² на 100 лк)`} — {kwhText(energy.kwh)} кВт·ч в год
              при {kwhText(energy.hours)} ч горения, {kwhText(energy.cost)} в год по тарифу {fmt(energy.tariff, 0)} за кВт·ч
              {energy.leni === null ? '' : `; LENI ${fmt(energy.leni, 1)} кВт·ч/м² за год (EN 15193, без датчиков)`}.
              {emergency &&
                ` Аварийное освещение при потоке ${Math.round(emergency.share * 100)} %: путь эвакуации ${fmt(
                  emergency.route.min,
                  1,
                )} лк (норма ${ROUTE_LUX} лк), антипаника ${fmt(emergency.area.min, 1)} лк (норма ${fmt(
                  PANIC_LUX,
                  1,
                )} лк) — ${emergency.ok ? 'выполняется' : emergencyVerdict(emergency).toLowerCase()}.`}
              {check &&
                ` Значения сверены с расчётом DIALux, сохранённым в файле проекта: расхождение по средней освещённости — не более ${fmt(Math.max(0.1, check.avg), 1)} %, в отдельных точках — не более ${Math.max(1, Math.ceil(check.point))} лк.`}
            </p>
          </div>,
          )}

        {vertical && parts.has('vertical') &&
          sheet(
            'Вертикальная освещённость',
            <>
              <p className="note">
                Плоскости на высоте {short(EV_HEIGHT)} м над газоном, повёрнутые в четыре стороны: по ним судят о том, что увидит телекамера.
                Норма действует для каждого направления.
              </p>
              <div className="vertical-grid">
                {vertical.map((v) => (
                  <figure key={v.plane}>
                    <img src={v.image} alt={`Вертикальная освещённость, плоскости смотрят ${v.facing}`} />
                    <figcaption>Плоскости смотрят {v.facing} по плану</figcaption>
                  </figure>
                ))}
              </div>
              <table className="data">
                <thead>
                  <tr>
                    <th>Направление</th>
                    <th>Eв ср, лк</th>
                    <th>Eв мин, лк</th>
                    <th>Eв макс, лк</th>
                    <th>мин/макс</th>
                    <th>мин/ср</th>
                  </tr>
                </thead>
                <tbody>
                  {vertical.map((v) => (
                    <tr key={v.plane}>
                      <td>{v.facing}</td>
                      <td><b>{formatLux(v.stats.avg)}</b></td>
                      <td>{formatLux(v.stats.min)}</td>
                      <td>{formatLux(v.stats.max)}</td>
                      <td>{fmt(v.stats.u1, 2)}</td>
                      <td>{fmt(v.stats.u0, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>,
          )}

        {results.map((r, k) => {
          const grid = gridOf(r.id);
          const shot = shots[k];
          const stats = (
            <div className="stat-line">
              <span>Eср <b>{formatLux(r.stats.avg)} лк</b></span>
              <span>Eмин <b>{formatLux(r.stats.min)} лк</b></span>
              <span>Eмакс <b>{formatLux(r.stats.max)} лк</b></span>
              <span>Eмин/Eср <b>{fmt(r.stats.u0, 2)}</b></span>
              <span>Eмин/Eмакс <b>{fmt(r.stats.u1, 2)}</b></span>
            </div>
          );
          const where = `${grid.nx} × ${grid.ny} точек, высота ${short(grid.center[2])} м`;
          const points = pointRows(grid, r.values);
          const pointPages = chunks(points, POINTS_PER_SHEET);
          return (
            <Fragment key={grid.id}>
              {planDocs.includes('isolines') &&
                sheet(
                  `Изолинии (E): ${grid.name}`,
                  <>
                    <img className="plan-image" src={shot.isolines} alt={`Изолинии освещённости: ${grid.name}`} />
                    {stats}
                    <p className="note">
                      Линии равной освещённости через ступени шкалы, подписи — в люксах; {where}. Считано по той же
                      сетке, что и таблица.
                    </p>
                  </>,
                  true,
                )}
              {planDocs.includes('gray') &&
                sheet(
                  `Градации серого (E): ${grid.name}`,
                  <>
                    <img className="plan-image" src={shot.gray} alt={`Освещённость в оттенках серого: ${grid.name}`} />
                    {stats}
                    <p className="note">
                      Тёмное — мало света, светлое — много; шкала справа в люксах. Такой лист читается на чёрно-белом
                      принтере. {where}.
                    </p>
                  </>,
                  true,
                )}
              {planDocs.includes('color') &&
                sheet(
                  `Цветные градации (E): ${grid.name}`,
                  <>
                    <img className="plan-image" src={shot.color} alt={`План освещённости: ${grid.name}`} />
                    {stats}
                    <p className="note">Ложные цвета со шкалой в люксах и линиями равной освещённости; {where}.</p>
                  </>,
                  true,
                )}
              {planDocs.includes('bars') &&
                sheet(
                  `График значений (E): ${grid.name}`,
                  <>
                    <img className="plan-image" src={shot.bars} alt={`График значений по точкам: ${grid.name}`} />
                    {stats}
                    <p className="note">
                      Столбик над каждой точкой сетки: высота — освещённость, шкала до {formatLux(r.scene.scaleMax)} лк.
                      Провалы видно с первого взгляда, без поиска чисел в таблице. {where}.
                    </p>
                  </>,
                  true,
                )}
              {parts.has('table') &&
                sheet(
                  `Таблица (E): ${grid.name}`,
                  <>
                    <h3>Освещённость в расчётных точках, лк · {grid.nx} × {grid.ny}, высота {short(grid.center[2])} м</h3>
                    <div className={grid.nx > 25 ? 'grid-values denser' : grid.nx > 21 ? 'grid-values dense' : 'grid-values'}>
                      <ValuesTable grid={grid} values={r.values} scaleMax={r.scene.scaleMax} />
                    </div>
                    {stats}
                  </>,
                  true,
                )}
              {parts.has('points') &&
                pointPages.map((page, n) =>
                  sheet(
                    pointPages.length > 1
                      ? `Значения точек (E): ${grid.name} (${n + 1} из ${pointPages.length})`
                      : `Значения точек (E): ${grid.name}`,
                    <>
                      <div className="points-3">
                        {chunks(page, 60).map((column, c) => (
                          <table className="data points" key={c}>
                            <thead>
                              <tr>
                                <th>№</th>
                                <th>X, м</th>
                                <th>Y, м</th>
                                <th>E, лк</th>
                              </tr>
                            </thead>
                            <tbody>
                              {column.map((p) => (
                                <tr key={p.n}>
                                  <td>{p.n}</td>
                                  <td>{coord(p.x)}</td>
                                  <td>{coord(p.y)}</td>
                                  <td>{formatLux(p.e)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ))}
                      </div>
                      <p className="note">
                        Координаты от начала плана, метры; номер точки — тот же, что в таблице значений. Точки идут по
                        строкам сетки, слева направо. Высота плоскости {short(grid.center[2])} м.
                      </p>
                    </>,
                    true,
                  ),
                )}
            </Fragment>
          );
        })}

        {parts.has('equipment') &&
          sheet(
          'Оборудование',
          <>
            {types.map((t) => (
              <div key={t.id} className="product">
                <div>
                  <h3>{t.name}</h3>
                  {isTypical(t) && (
                    <p className="note">Типовая расчётная модель, а не конкретный товар: перед закупкой пересчитайте с IES/LDT производителя.</p>
                  )}
                  <table className="spec">
                    <tbody>
                      <tr><th>Количество</th><td>{countOf(t.id)} шт.</td></tr>
                      <tr><th>Мощность</th><td>{Math.round(t.power)} Вт</td></tr>
                      <tr>
                        <th>Световой поток</th>
                        <td>
                          {Math.round(t.flux).toLocaleString('ru-RU')} лм номинальный
                          {' · '}
                          {Math.round(t.flux * project.maintenance).toLocaleString('ru-RU')} лм с КЭ {fmt(project.maintenance, 2)}
                        </td>
                      </tr>
                      <tr><th>Световая отдача</th><td>{Math.round(efficacy(t))} лм/Вт</td></tr>
                      <tr><th>Угол луча (50 %)</th><td>{fmt(beamAngle(t.photometry, 0))}° × {fmt(beamAngle(t.photometry, 90))}°</td></tr>
                      <tr><th>Макс. сила света</th><td>{Math.round((peakIntensity(t.photometry) * t.flux) / 1000).toLocaleString('ru-RU')} кд</td></tr>
                    </tbody>
                  </table>
                </div>
                <figure>
                  <PolarDiagram photometry={t.photometry} />
                  <figcaption>
                    <i className="solid" /> C0 – C180 <i className="dashed" /> C90 – C270
                  </figcaption>
                </figure>
              </div>
            ))}

            <h3>{project.room ? 'Светильники на потолке' : 'Мачты'}</h3>
            <table className="data">
              <thead>
                <tr>
                  <th>{project.room ? 'Группа' : 'Мачта'}</th>
                  <th>X, м</th>
                  <th>Y, м</th>
                  <th>Высота подвеса, м</th>
                  <th>{project.room ? 'Светильников' : 'Прожекторов'}</th>
                  <th>Мощность, кВт</th>
                </tr>
              </thead>
              <tbody>
                {masts.map((m) => (
                  <tr key={m.id}>
                    <td>{project.room ? 'С' : 'М'}{m.id + 1}</td>
                    <td>{coord(m.x)}</td>
                    <td>{coord(m.y)}</td>
                    <td>{short(m.z - ground)}</td>
                    <td>{m.lums.length}</td>
                    <td>{fmt(m.lums.reduce((s, l) => s + l.power, 0) / 1000, 1)}</td>
                  </tr>
                ))}
                <tr className="total">
                  <td colSpan={4}>Всего</td>
                  <td>{project.lums.length}</td>
                  <td>{fmt(power, 1)}</td>
                </tr>
              </tbody>
            </table>

            {!!project.decor?.length && (
              <>
                <h3>Модели сцены</h3>
                <p className="note">
                  Готовые 3D-модели стоят на площадке для наглядности и в расчёт не входят: освещённость
                  считается по фотометрии светильников. Строку авторства сохраняйте при публикации — так
                  требуют лицензии CC BY.
                </p>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Модель</th>
                      <th>X, м</th>
                      <th>Y, м</th>
                      <th>Поворот</th>
                      <th>Лицензия и автор</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.decor.map((d) => (
                      <tr key={d.id}>
                        <td>{d.name}</td>
                        <td>{coord(d.x)}</td>
                        <td>{coord(d.y)}</td>
                        <td>{d.angle ? `${coord(d.angle)}°` : '—'}</td>
                        <td>{d.credit ?? d.licence ?? 'файл пользователя, условия не указаны'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </>,
        )}

        {parts.has('aiming') &&
          aiming.map((blocks, k) =>
          sheet(
            aiming.length > 1 ? `Прицеливание прожекторов (${k + 1} из ${aiming.length})` : 'Прицеливание прожекторов',
            <div className="aiming">
              {blocks.map(({ mast, from, to }) => (
                <div key={`${mast.id}-${from}`} className="aim-block">
                  <h4>
                    Мачта М{mast.id + 1} <span>X {coord(mast.x)} · Y {coord(mast.y)} · h {short(mast.z - ground)} м</span>
                  </h4>
                  {from === 0 && <img src={aimPlans.get(mast.id)} alt={`Точки прицеливания мачты М${mast.id + 1}`} />}
                  <table className="aims">
                    <thead>
                      <tr>
                        <th>№</th>
                        {types.length > 1 && <th>Тип</th>}
                        <th>X, м</th>
                        <th>Y, м</th>
                        <th>Наклон</th>
                        <th>Азимут</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mast.lums.slice(from, to).map((l, i) => {
                        const target = aimPoint(l.pos, l.rot, ground);
                        const aim = orientationOf(l.rot);
                        return (
                          <tr key={l.id}>
                            <td>{from + i + 1}</td>
                            {types.length > 1 && <td>{types.findIndex((t) => t.id === l.typeId) + 1}</td>}
                            <td>{target ? coord(target[0]) : '—'}</td>
                            <td>{target ? coord(target[1]) : '—'}</td>
                            <td>{fmt(aim.tilt, 1)}°</td>
                            <td>{fmt(aim.azimuth, 1)}°</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
              <p className="note span">
                X, Y — точка на поле, куда смотрит оптическая ось. Наклон — от вертикали вниз, азимут — в плане от оси X к оси Y.
                {types.length > 1 && ` Тип: ${types.map((t, i) => `${i + 1} — ${t.name}`).join(', ')}.`}
              </p>
            </div>,
          ),
        )}
        {parts.has('mounting') &&
          mountPages.map((rows, k) =>
          sheet(mountPages.length > 1 ? `Монтажная ведомость (${k + 1} из ${mountPages.length})` : 'Монтажная ведомость', (
            <>
              <table className="aims mount">
                <thead>
                  <tr>
                    <th>Группа</th>
                    <th>№</th>
                    <th>Тип</th>
                    <th>X, м</th>
                    <th>Y, м</th>
                    <th>Высота, м</th>
                    <th>Наклон</th>
                    <th>Азимут</th>
                    <th>Поворот</th>
                    <th>Прицел X, м</th>
                    <th>Прицел Y, м</th>
                    <th>Поток, лм</th>
                    <th>Мощность, Вт</th>
                    <th>Проверено</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.group}-${r.n}`}>
                      <td>{r.group}</td>
                      <td>{r.n}</td>
                      <td>{r.type}</td>
                      <td>{coord(r.x)}</td>
                      <td>{coord(r.y)}</td>
                      <td>{fmt(r.z, 2)}</td>
                      <td>{fmt(r.tilt, 1)}°</td>
                      <td>{fmt(r.azimuth, 1)}°</td>
                      <td>{fmt(r.spin, 1)}°</td>
                      <td>{r.aim ? coord(r.aim[0]) : '—'}</td>
                      <td>{r.aim ? coord(r.aim[1]) : '—'}</td>
                      <td>{Math.round(r.flux).toLocaleString('ru-RU')}</td>
                      <td>{Math.round(r.power)}</td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="note">
                Координаты и углы — те же, что в расчёте. Наклон — от вертикали вниз, азимут — в плане от оси X к оси Y,
                поворот — вокруг оптической оси. Прицел — точка на земле, куда смотрит ось. Поток и мощность — из
                протокола расчёта, с коэффициентом эксплуатации {fmt(project.maintenance, 2)}.
              </p>
            </>
          )),
        )}

        {parts.has('power') &&
          sheet(
          'Электрика: линии, защита, заземление',
          <>
            <p className="note">
              Расчёт по ПУЭ 7 и ГОСТ Р 50571 (IEC 60364): ток линии, автомат, кабель по длительно допустимому току и потере
              напряжения не более 5 %. Кабель — медь, ПВХ-изоляция, три нагруженные жилы, воздух 30 °C. Распределительный щит
              принят в точке {electrical.feeder.board}. Группировка, температура и способ прокладки меняют таблицу — перед
              закупкой её проверяет электрик.
            </p>
            <table className="data">
              <thead>
                <tr>
                  <th>Линия</th>
                  <th>Свет., шт</th>
                  <th>P, Вт</th>
                  <th>I, А</th>
                  <th>Автомат, А</th>
                  <th>Кабель</th>
                  <th>Длина, м</th>
                  <th>ΔU, %</th>
                </tr>
              </thead>
              <tbody>
                {electrical.circuits.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{c.count}</td>
                    <td>{Math.round(c.power)}</td>
                    <td>{fmt(c.current, 1)}</td>
                    <td>{c.breaker}</td>
                    <td>{c.cable}</td>
                    <td>{Math.round(c.length)}</td>
                    <td className={c.drop > 5 ? 'no' : 'yes'}>{fmt(c.drop, 1)}</td>
                  </tr>
                ))}
                <tr className="total">
                  <td>Ввод</td>
                  <td>{electrical.feeder.count}</td>
                  <td>{Math.round(electrical.feeder.power)}</td>
                  <td>{fmt(electrical.feeder.current, 1)}</td>
                  <td>{electrical.feeder.breaker}</td>
                  <td>{electrical.feeder.cable}</td>
                  <td>{Math.round(electrical.feeder.length)}</td>
                  <td>{fmt(electrical.feeder.drop, 1)}</td>
                </tr>
              </tbody>
            </table>

            <h3>Защита</h3>
            <p className="note">
              {electrical.rcd.group}.<br />
              {electrical.rcd.input}.<br />
              {electrical.spd}.
            </p>

            <h3>Заземление и молниезащита</h3>
            {electrical.earth ? (
              <p className="note">
                {electrical.earth.note} Расчётное сопротивление — {fmt(electrical.earth.resistance, 1)} Ом при норме{' '}
                {electrical.earth.required} Ом.
              </p>
            ) : (
              <p className="note">Помещение: заземление и молниезащита — от здания, отдельный расчёт не нужен.</p>
            )}
            {electrical.lightning && electrical.lightning.radius > 0 && (
              <p className="note">
                {electrical.lightning.note} Класс {electrical.lightning.class}, катящаяся сфера {electrical.lightning.sphere} м.
              </p>
            )}
            <p className="note">
              <b>Что проверить перед сдачей:</b> замер сопротивления заземления, ток утечки каждой группы, селективность УЗО,
              фактическое сечение кабеля по накладной. Лист описывает расчёт, а не заменяет проект ЭОМ с подписью электрика.
            </p>
          </>,
          true,
        )}

        {parts.has('estimate') &&
          sheet(
          'Смета',
          <>
            <table className="spec estimate">
              <thead>
                <tr>
                  <th>Наименование</th>
                  <th>Ед.</th>
                  <th>Кол-во</th>
                  <th>Цена, ₸</th>
                  <th>Стоимость, ₸</th>
                </tr>
              </thead>
              <tbody>
                {cost.items.map((item, k) => {
                  const key = priceKeyOf(item);
                  return (
                    <tr key={`${item.key}-${k}`}>
                      <td>{item.name}</td>
                      <td>{item.unit}</td>
                      <td>{fmt(item.qty, item.qty % 1 ? 1 : 0)}</td>
                      <td>
                        <PriceField
                          value={Math.round(prices[key])}
                          label={`Цена: ${item.name}`}
                          onCommit={(v) => setPrices({ ...prices, [key]: v })}
                        />
                      </td>
                      <td>{Math.round(item.qty * prices[key]).toLocaleString('ru-RU')}</td>
                    </tr>
                  );
                })}
                <tr>
                  <td>Материалы</td>
                  <td />
                  <td />
                  <td />
                  <td>{Math.round(cost.materials).toLocaleString('ru-RU')}</td>
                </tr>
                <tr>
                  <td>Работы</td>
                  <td />
                  <td />
                  <td />
                  <td>{Math.round(cost.works).toLocaleString('ru-RU')}</td>
                </tr>
                <tr>
                  <td>Проектирование и согласование</td>
                  <td>%</td>
                  <td>10</td>
                  <td />
                  <td>{Math.round(cost.design).toLocaleString('ru-RU')}</td>
                </tr>
                <tr>
                  <td>Пусконаладка и замеры</td>
                  <td>%</td>
                  <td>5</td>
                  <td />
                  <td>{Math.round(cost.commissioning).toLocaleString('ru-RU')}</td>
                </tr>
                <tr className="total">
                  <td>Всего без НДС</td>
                  <td />
                  <td />
                  <td />
                  <td>{Math.round(cost.total).toLocaleString('ru-RU')}</td>
                </tr>
                <tr className="total">
                  <td>На один светильник</td>
                  <td />
                  <td />
                  <td />
                  <td>{Math.round(cost.perLuminaire).toLocaleString('ru-RU')}</td>
                </tr>
              </tbody>
            </table>
            <p className="note">
              <b>Цены в таблице — ваши.</b> Числа, которые стоят в начале, — ориентировочные, для проверки порядка суммы;
              подставьте прайс поставщика, и они запомнятся в браузере и попадут в PDF. Количество взято из проекта и из
              листа электрики: мачты — по метрам, кабель — по линиям плюс ввод, автоматы — по числу линий. НДС и доставку
              добавьте отдельной строкой в своей смете: смета здесь — основа для коммерческого предложения, а не замена ему.
            </p>
          </>,
        )}

        {protocol && (
          parts.has('act') &&
          sheet(
            'Акт приёмки и протокол измерений',
            <>
              <p className="note">
                Объект: {titles.object} · Заказчик: {titles.client || '—'} · Исполнитель: {titles.author || '—'} · Дата:{' '}
                {date}. Площадка: {protocol.grid.name}. Коэффициент эксплуатации {fmt(project.maintenance, 2)}.
              </p>
              <h3>Сводка</h3>
              <table className="data">
                <thead>
                  <tr>
                    <th>Показатель</th>
                    <th>Расчёт</th>
                    <th>Измерено</th>
                    <th>Отклонение, %</th>
                  </tr>
                </thead>
                <tbody>
                  {protocol.summary.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label}</td>
                      <td><b>{row.calc}</b></td>
                      <td />
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
              <h3>Контрольные точки</h3>
              <table className="aims protocol">
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Где</th>
                    <th>X, м</th>
                    <th>Y, м</th>
                    <th>Расчёт, лк</th>
                    <th>Измерено, лк</th>
                  </tr>
                </thead>
                <tbody>
                  {protocol.points.map((point) => (
                    <tr key={point.n}>
                      <td>{point.n}</td>
                      <td>{point.where}</td>
                      <td>{coord(point.x)}</td>
                      <td>{coord(point.y)}</td>
                      <td>{formatLux(point.lux)}</td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="note">
                Измерения — аттестованным люксметром по ГОСТ 24940-2016, не раньше чем через 15 минут после включения и при
                номинальном напряжении сети. Колонку «Измерено» заполняет тот, кто мерил. Сводка считается по всем точкам
                сетки, контрольные точки — выборочные: углы, центр, середины сторон и самая тёмная точка. Углы взяты
                на самой кромке площадки, как велит EN 12193, а тёмная точка — из растра с шагом 1 м: сетка может
                перешагнуть тёмную полосу, и тогда акт подтверждал бы не тот минимум, по которому вынесен вердикт.
              </p>
              <div className="sign">
                <span>Смонтировал: ______________________ / ________________</span>
                <span>Проверил: ______________________ / ________________</span>
                <span>Заказчик: ______________________ / ________________</span>
                <span>Дата приёмки: «____» ____________ 20____ г.</span>
              </div>
            </>,
            true,
          )
        )}
      </div>
      {output && (
        <OutputDialog
          parts={parts}
          onChange={chooseParts}
          onClose={() => setOutput(false)}
          planes={results.length}
          sheets={total}
        />
      )}
    </div>
  );
}

/**
 * A price that reads as a number until it is clicked: «1 200 000», not «1200000». The grouped form is
 * what goes into the printed sheet, the plain one is what the browser edits (audit, finding 6).
 */
function PriceField({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  if (!editing) {
    return (
      <button className="link price-shown" onClick={() => { setDraft(String(value)); setEditing(true); }} title="Нажмите, чтобы изменить цену">
        {value.toLocaleString('ru-RU')}
      </button>
    );
  }
  const commit = () => {
    const v = Number(draft.replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(v) && v >= 0) onCommit(v);
    setEditing(false);
  };
  return (
    <input
      className="price"
      autoFocus
      value={draft}
      inputMode="numeric"
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
    />
  );
}
