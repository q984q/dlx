import { useSyncExternalStore } from 'react';
import { Solver, FIFA_GRID_ID, fifaGrid, type Results } from '../core/lighting';
import { check, normOf, type Criterion, type Norm } from '../core/norms';
import { activeGrid, type CalcGrid, type Project, luminaireFlux, typeOf } from '../core/project';
import { emptySpill } from '../core/spill';
import { TOOLS_ALL_ON, toolsOf, type Tools } from '../core/tools';

export type View = 'plan' | 'scene' | 'report';
export type Selection = { kind: 'none' } | { kind: 'mast'; id: string } | { kind: 'lamps'; ids: string[] };
export type Dialog = 'projects' | 'new' | 'share' | null;

export interface Layers {
  map: boolean;
  lines: boolean;
  values: boolean;
  rays: boolean;
}

export interface State {
  project: Project | null;
  /** Ключ сохранения в браузере. */
  key: string;
  /** Имя файла, из которого открыт проект. */
  origin: string;
  past: Project[];
  future: Project[];
  view: View;
  layers: Layers;
  selection: Selection;
  dialog: Dialog;
  /** Идёт автонаведение: доля выполненной работы. */
  aiming: number | null;
  /** Показ клиенту: без свойств и правок, только поле и цифры. */
  present: boolean;
  /** Отметка времени: просьба сохранить снимок объёмного вида. */
  snapshot: number | null;
  /** Проект открыт из файла для клиента: выхода в правку нет. */
  client: boolean;
  /** Что инструмент делает с подложкой плана: ничего, двигает её или калибрует по двум точкам. */
  underlayTool: 'off' | 'move' | 'calibrate';
  /** Точки калибровки подложки на плане, м: их ставят щелчками. */
  calib: [number, number][];
  /** Какие инструменты включены: выключенный убирает свой раздел из панели свойств. */
  tools: Tools;
  /** В какой системе показывать координаты мачт: от центра поля или от угла подложки. */
  coords: 'model' | 'drawing';
  notice: { text: string; tone: 'info' | 'error' } | null;
}

/** Набор инструментов помнят по браузеру, а не по проекту: это привычка, а не данные объекта. */
const TOOLS_KEY = 'svetopole.tools';

function readTools(): Tools {
  try {
    if (typeof localStorage === 'undefined') return { ...TOOLS_ALL_ON };
    const raw = localStorage.getItem(TOOLS_KEY);
    return toolsOf(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...TOOLS_ALL_ON };
  }
}

export function setTools(tools: Tools): void {
  setState({ tools });
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TOOLS_KEY, JSON.stringify(tools));
  } catch {
    // Приватный режим и переполненное хранилище не повод ломать панель.
  }
}

let state: State = {
  project: null,
  key: '',
  origin: '',
  past: [],
  future: [],
  view: 'plan',
  layers: { map: true, lines: true, values: true, rays: true },
  selection: { kind: 'none' },
  dialog: 'projects',
  aiming: null,
  present: false,
  snapshot: null,
  client: false,
  underlayTool: 'off',
  calib: [],
  tools: readTools(),
  coords: 'model',
  notice: null,
};


const listeners = new Set<() => void>();

export const getState = (): State => state;

export function setState(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

/* ---------- правки с отменой ---------- */

let gesture: string | null = null;
const LIMIT = 200;

/**
 * Меняет проект и запоминает прежнее состояние. Правки с одинаковым tag подряд
 * (перетаскивание, набор числа) отменяются одним шагом.
 */
export function edit(change: (p: Project) => Project, tag?: string): void {
  const { project, past, aiming } = state;
  // Пока идёт наведение, проект меняет только оно само.
  if (!project || (aiming !== null && !tag?.startsWith('aim-run-'))) return;
  const next = change(project);
  if (next === project) return;
  const joined = tag !== undefined && tag === gesture;
  gesture = tag ?? null;
  setState({
    project: next,
    past: joined ? past : [...past.slice(-LIMIT + 1), project],
    future: [],
    selection: cleanSelection(next, state.selection),
  });
}

/** Завершает серию правок: следующая начнёт новый шаг отмены. */
export function endGesture(): void {
  gesture = null;
}

function cleanSelection(p: Project, s: Selection): Selection {
  if (s.kind === 'mast') return p.masts.some((m) => m.id === s.id) ? s : { kind: 'none' };
  if (s.kind === 'lamps') {
    const alive = new Set(p.luminaires.map((l) => l.id));
    const ids = s.ids.filter((id) => alive.has(id));
    return ids.length === s.ids.length ? s : ids.length ? { kind: 'lamps', ids } : { kind: 'none' };
  }
  return s;
}

export function undo(): void {
  const { past, future, project } = state;
  const previous = past[past.length - 1];
  if (!previous || !project || state.aiming !== null) return;
  gesture = null;
  setState({
    project: previous,
    past: past.slice(0, -1),
    future: [project, ...future],
    selection: cleanSelection(previous, state.selection),
  });
}

export function redo(): void {
  const { past, future, project } = state;
  const next = future[0];
  if (!next || !project || state.aiming !== null) return;
  gesture = null;
  setState({
    project: next,
    past: [...past, project],
    future: future.slice(1),
    selection: cleanSelection(next, state.selection),
  });
}

/* ---------- результаты ---------- */

export interface Outcome {
  results: Results;
  norm: Norm;
  criteria: Criterion[];
  /** Сетка, точки которой показаны на плане: проектная или 96 точек FIFA. */
  shown: CalcGrid;
  shownValues: Float64Array;
}

const solver = new Solver();
let outcomeFor: Project | null = null;
let outcome: Outcome | null = null;

/** Пустые результаты: ими подменяем расчёт, если он сорвался, чтобы интерфейс не пропадал. */
function emptyResults(project: Project): Results {
  const fifa = fifaGrid(project.pitch);
  const n = fifa.nx * fifa.ny;
  const zero = { avg: 0, min: 0, max: 0, u1: 0, u2: 0 };
  return {
    values: new Float64Array(0),
    main: zero,
    fifa: { nx: fifa.nx, ny: fifa.ny, planes: Array.from({ length: 5 }, () => new Float64Array(n)), eh: zero, ev: [zero, zero, zero, zero] },
    observers: [],
    gr: 0,
    shade: null,
    spill: emptySpill(project),
    power: project.luminaires.reduce((sum, l) => sum + (typeOf(project, l)?.power ?? 0), 0),
    flux: project.luminaires.reduce((sum, l) => sum + luminaireFlux(l, typeOf(project, l)), 0),
  };
}

let failedFor: Project | null = null;

export function outcomeOf(project: Project): Outcome {
  if (outcome && outcomeFor === project) return outcome;
  let grid: CalcGrid;
  let results: Results;
  try {
    grid = activeGrid(project);
    results = solver.solve(project, grid);
  } catch (error) {
    // Сорванный расчёт не должен оставлять пустой экран: показываем причину и нулевые значения.
    if (failedFor !== project) {
      failedFor = project;
      setState({ notice: { text: `Расчёт не удался: ${error instanceof Error ? error.message : String(error)}. Проверьте сетку и прожекторы.`, tone: 'error' } });
    }
    grid = fifaGrid(project.pitch);
    results = emptyResults(project);
  }
  const norm = normOf(project);
  const byFifa = norm.grid === 'fifa' || project.gridId === FIFA_GRID_ID;
  outcomeFor = project;
  outcome = {
    results,
    norm,
    criteria: check(norm, results),
    shown: byFifa ? fifaGrid(project.pitch) : grid,
    shownValues: byFifa ? results.fifa.planes[0]! : results.values,
  };
  return outcome;
}

/** Результаты текущего проекта; пересчитываются только при его изменении. */
export function useOutcome(): Outcome | null {
  const project = useStore((s) => s.project);
  return project ? outcomeOf(project) : null;
}
