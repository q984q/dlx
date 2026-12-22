import { mastLayout, wishHeight } from '../core/advice';
import { autoAim } from '../core/autoaim';
import { LAYOUTS, mastLuminaires, mastSpots, suggestHeight, type Layout } from '../core/design';
import { nameMasts, readDlx } from '../core/dlx';
import { readPhotometry } from '../core/ies';
import { FIFA_GRID_ID } from '../core/lighting';
import { aimPolicy, NORMS, normOf, suggestNorm, type Criterion } from '../core/norms';
import type { Photometry } from '../core/photometry';
import type { SpillZone } from '../core/spill';
import { fenceOf, type Fence } from '../core/fence';
import { variantOf, withVariant } from '../core/variants';
import {
  typeOf,
  activeGrid,
  newId,
  standardGridCounts,
  type CalcGrid,
  type Limits,
  type Luminaire,
  type Mast,
  type Project,
  type ProjectInfo,
  type Rect,
} from '../core/project';
import { summarize } from '../core/photometry';
import { mastTwins, withTwins, type LampMove } from '../core/symmetry';
import { masts as pluralMasts, lamps, num } from '../ui/format';
import type { Vec3 } from '../core/vec';
import { saveProject } from './storage';
import { edit, endGesture, getState, outcomeOf, setState, subscribe } from './store';

/* ---------- открытие и сохранение ---------- */

export function showProject(project: Project, origin: string, key = newId('p')): void {
  stopAim();
  endGesture();
  const ready = project.normId ? project : { ...project, normId: suggestNorm(project, outcomeOf(project).results) };
  setState({
    project: ready,
    key,
    origin,
    past: [],
    future: [],
    selection: { kind: 'none' },
    dialog: null,
    view: getState().view === 'report' ? 'plan' : getState().view,
    notice: null,
  });
  explainScene(ready);
}

/** Похоже ли поле на футбольное: длина 85–125 м, ширина 40–95 м. */
const isFootball = (p: Project) => p.pitch.l >= 85 && p.pitch.l <= 125 && p.pitch.w >= 40 && p.pitch.w <= 95;

/**
 * Если расчёт даёт ноль, говорим почему: чаще всего в файле нет кривой силы света у прожекторов,
 * и тогда все точки чёрные — со стороны это выглядит как «расчёт не работает».
 */
function explainScene(project: Project): void {
  const { results } = outcomeOf(project);
  if (results.main.avg > 0) {
    if (!isFootball(project)) {
      notify('Сцена не похожа на футбольное поле: показываю как есть. Нормы и подбор прожекторов к таким размерам не относятся.');
    }
    return;
  }
  if (!project.luminaires.length) {
    notify('В проекте нет прожекторов: добавьте их на мачте в свойствах.', 'error');
    return;
  }
  const blind = project.luminaires.filter((l) => {
    const type = typeOf(project, l);
    return !type || summarize(type).peak <= 0;
  }).length;
  if (blind === project.luminaires.length) {
    notify(`Освещённость нулевая: у ${blind === 1 ? 'прожектора' : 'всех прожекторов'} нет кривой силы света. Добавьте файл .ies или .ldt в свойствах.`, 'error');
  } else if (blind > 0) {
    notify(`У ${lamps(blind)} из ${project.luminaires.length} нет кривой силы света — они не светят. Добавьте .ies или .ldt.`, 'error');
  } else {
    notify('Освещённость нулевая: прожекторы не попадают на поле. Проверьте прицеливание.', 'error');
  }
}

const extension = (name: string) => name.toLowerCase().split('.').pop() ?? '';

/** Разбирает файл с диска: проект DIALux, проект Светополя или фотометрию. */
export function parseProject(name: string, bytes: Uint8Array): Project {
  if (extension(name) === 'dlx') return readDlx(bytes).project;
  const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!isProject(data)) throw new Error('Это не проект Светополя.');
  return data;
}

function isProject(v: unknown): v is Project {
  const p = v as Partial<Project> | null;
  return !!p && p.version === 1 && Array.isArray(p.types) && Array.isArray(p.masts) && Array.isArray(p.luminaires) && Array.isArray(p.grids);
}

export async function openFiles(files: Iterable<File>): Promise<void> {
  const added: string[] = [];
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const kind = extension(file.name);
      if (kind === 'ies' || kind === 'ldt') {
        const photometry = readPhotometry(bytes, file.name);
        if (!getState().project) {
          notify('Сначала откройте или создайте проект, потом добавьте прожектор.', 'error');
          return;
        }
        addType(photometry);
        added.push(photometry.name);
      } else if (kind === 'dlx' || kind === 'json') {
        showProject(parseProject(file.name, bytes), file.name);
      } else {
        notify(`«${file.name}» не открывается: подходят .dlx, .json, .ies и .ldt.`, 'error');
      }
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'файл повреждён' : error instanceof Error ? error.message : String(error);
      notify(`«${file.name}»: ${reason}`, 'error');
    }
  }
  if (added.length) notify(added.length === 1 ? `Прожектор «${added[0]}» добавлен в проект.` : `Добавлено прожекторов: ${added.length}.`);
}

export const projectTitle = (p: Project, origin: string): string =>
  p.info.name || origin.replace(/(\.svetopole)?\.(dlx|json)$/i, '') || 'Без названия';

export function download(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  // Ссылка должна быть в документе: иначе Firefox сохраняет файл без имени.
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim();
export const fileBase = (): string => {
  const { project, origin } = getState();
  return project ? safeName(projectTitle(project, origin)) : 'Светополе';
};

export function saveToFile(): void {
  const { project } = getState();
  if (!project) return;
  download(`${fileBase()}.svetopole.json`, new Blob([JSON.stringify(project)], { type: 'application/json' }));
}

let noticeTimer = 0;
export function notify(text: string, tone: 'info' | 'error' = 'info', ms?: number): void {
  setState({ notice: { text, tone } });
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => setState({ notice: null }), ms ?? (tone === 'error' ? 9000 : 4000));
}

/** Сохраняет проект в браузере через полсекунды после последней правки. */
export function startAutosave(): () => void {
  let last: Project | null = null;
  let timer = 0;
  const save = () => {
    const { project, key, origin } = getState();
    if (!project) return;
    saveProject({ key, project, origin, updatedAt: Date.now() }).catch(() => {
      notify('Браузер не даёт сохранять проекты. Скачивайте файл проекта вручную.', 'error');
    });
  };
  return subscribe(() => {
    const { project, aiming, past } = getState();
    if (project === last || aiming !== null) return;
    last = project;
    clearTimeout(timer);
    // Только что открытый файл без правок не засоряет список проектов.
    if (past.length > 0) timer = window.setTimeout(save, 500);
  });
}

/* ---------- поле, нормы, сетка ---------- */

export const setInfo = (patch: Partial<ProjectInfo>): void =>
  edit((p) => ({ ...p, info: { ...p.info, ...patch } }), `info-${Object.keys(patch).join()}`);

export const setNorm = (normId: string): void => edit((p) => ({ ...p, normId }));
export const setCustom = (patch: Limits & { gr?: number }): void =>
  edit((p) => ({ ...p, custom: { ...p.custom, ...patch } }), `custom-${Object.keys(patch).join()}`);
export const setMaintenance = (maintenance: number): void => edit((p) => ({ ...p, maintenance }), 'maintenance');
export const setGrid = (gridId: string): void => edit((p) => ({ ...p, gridId }));
export const setSymmetric = (symmetric: boolean): void => edit((p) => ({ ...p, symmetric }));

/** Трибуны вдоль бровок: только показ и проверка расстановки опор, в расчёт не входят. */
export const setStands = (stands: Project['stands']): void => edit((p) => ({ ...p, stands }));

/** Ограда по периметру: высота, отступ, стороны и глухой забор. */
export const setFence = (patch: Partial<Fence>): void =>
  edit((p) => ({ ...p, fence: { ...fenceOf(p), ...patch, sides: { ...fenceOf(p).sides, ...patch.sides } } }), `fence-${Object.keys(patch).join()}`);

/** Высота плоскостей вертикальной освещённости: 1 м по FIFA и EN 12193, 1,5 м — если так задано проектом. */
export const setEvZ = (evZ: number): void => edit((p) => ({ ...p, evZ }));

/** Зона окружения по CIE 150: по ней проверяется засветка за границей участка. */
export const setSpillZone = (spillZone: SpillZone): void => edit((p) => ({ ...p, spillZone }));

/* ---------- варианты ---------- */

/** Снимок текущей установки: показатели считаются один раз, при сохранении. */
export function saveVariant(name?: string): void {
  const { project } = getState();
  if (!project) return;
  const { results } = outcomeOf(project);
  const variant = variantOf(project, results, name);
  edit((p) => ({ ...p, variants: withVariant(p.variants, variant) }));
  notify(`Вариант «${variant.name}» сохранён. Сравнение — в отчёте.`);
}

export const removeVariant = (id: string): void =>
  edit((p) => ({ ...p, variants: (p.variants ?? []).filter((v) => v.id !== id) }));

export const renameVariant = (id: string, name: string): void =>
  edit(
    (p) => ({ ...p, variants: (p.variants ?? []).map((v) => (v.id === id ? { ...v, name } : v)) }),
    `variant-${id}`,
  );

/** Подложка плана: растровый чертёж участка под моделью. */
export const setUnderlay = (underlay: Project['underlay']): void => edit((p) => ({ ...p, underlay }), 'underlay');

/** Сдвиг подложки при перетаскивании: от положения в начале жеста, чтобы округление не копилось. */
export function moveUnderlay(from: Project, dx: number, dy: number, tag: string): void {
  const start = from.underlay;
  if (!start) return;
  edit((p) => (p.underlay ? { ...p, underlay: { ...p.underlay, cx: round(start.cx + dx), cy: round(start.cy + dy) } } : p), tag);
}

/** Установка уже построена: высоту и места мачт не трогаем, доводим только светом. */
export const setHeightLocked = (heightLocked: boolean): void => edit((p) => ({ ...p, heightLocked }));

const same = (a: Rect, b: Rect) =>
  Math.abs(a.cx - b.cx) < 0.3 && Math.abs(a.cy - b.cy) < 0.3 && Math.abs(a.l - b.l) < 0.3 && Math.abs(a.w - b.w) < 0.3;

/** Меняет размеры поля; сетка по всему полю и территория следуют за ним. */
export function setPitch(l: number, w: number): void {
  edit((p) => {
    const pitch = { ...p.pitch, l, w };
    const grids = p.grids.map((g): CalcGrid => {
      if (!same(g.rect, p.pitch)) return g;
      const { dialux: _, ...rest } = g;
      return { ...rest, rect: { ...pitch }, ...(g.edge ? {} : standardGridCounts(l, w)) };
    });
    const ground = {
      ...p.ground,
      l: Math.max(4, p.ground.l + l - p.pitch.l),
      w: Math.max(4, p.ground.w + w - p.pitch.w),
    };
    return { ...p, pitch, ground, grids };
  }, 'pitch');
}

export function editGrid(id: string, patch: Partial<Pick<CalcGrid, 'nx' | 'ny' | 'z'>>): void {
  edit((p) => ({
    ...p,
    grids: p.grids.map((g) => {
      if (g.id !== id) return g;
      const { dialux: _, ...rest } = g;
      return { ...rest, ...patch };
    }),
  }), `grid-${id}`);
}

/* ---------- мачты ---------- */

const twinsOf = (p: Project, mast: Mast) => (p.symmetric ? mastTwins(p, mast) : []);

function placeMast(p: Project, id: string, x: number, y: number, h: number): Project {
  const mast = p.masts.find((m) => m.id === id);
  if (!mast) return p;
  const shift: Vec3 = [x - mast.x, y - mast.y, h - mast.h];
  return {
    ...p,
    masts: p.masts.map((m) => (m.id === id ? { ...m, x, y, h } : m)),
    luminaires: p.luminaires.map((l) =>
      l.mastId === id ? { ...l, pos: [l.pos[0] + shift[0], l.pos[1] + shift[1], l.pos[2] + shift[2]] as Vec3 } : l,
    ),
  };
}

/** Переставляет мачту; точки прицеливания остаются на поле. */
export function moveMast(id: string, x: number, y: number, h: number, tag?: string): void {
  edit((p) => {
    const mast = p.masts.find((m) => m.id === id);
    if (!mast) return p;
    const twins = twinsOf(p, mast);
    let next = placeMast(p, id, x, y, h);
    for (const t of twins) {
      const tx = p.pitch.cx + (x - p.pitch.cx) * t.mirror[0];
      const ty = p.pitch.cy + (y - p.pitch.cy) * t.mirror[1];
      next = placeMast(next, t.mast.id, round(tx), round(ty), h);
    }
    return next;
  }, tag ?? `mast-${id}`);
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export function addMast(): void {
  const { project } = getState();
  if (!project) return;
  const sample = project.masts[0];
  const typeId = project.luminaires[0]?.typeId ?? project.types[0]?.id;
  if (!typeId) return;
  const { pitch } = project;
  // Первое свободное место у середины бровки, дальше — рядом.
  let x = pitch.cx;
  const y = pitch.cy + pitch.w / 2 + 8;
  while (project.masts.some((m) => Math.hypot(m.x - x, m.y - y) < 4)) x += 8;
  const mast: Mast = { id: newId('m'), name: '', x, y, h: sample?.h ?? 20 };
  const count = project.luminaires.filter((l) => l.mastId === sample?.id).length || 6;
  edit((p) => {
    const masts = [...p.masts, mast];
    nameMasts(masts);
    return { ...p, masts: masts.map((m) => ({ ...m })), luminaires: [...p.luminaires, ...mastLuminaires(mast, p.pitch, typeId, count)] };
  });
  setState({ selection: { kind: 'mast', id: mast.id } });
}

export function removeMast(id: string): void {
  edit((p) => {
    const mast = p.masts.find((m) => m.id === id);
    if (!mast) return p;
    const gone = new Set([id, ...twinsOf(p, mast).map((t) => t.mast.id)]);
    if (gone.size >= p.masts.length) return p;
    const masts = p.masts.filter((m) => !gone.has(m.id)).map((m) => ({ ...m }));
    nameMasts(masts);
    return { ...p, masts, luminaires: p.luminaires.filter((l) => !gone.has(l.mastId)) };
  });
}

/** Добавляет или убирает прожекторы на мачте и на зеркальных ей. */
export function setLampCount(mastId: string, count: number): void {
  edit((p) => {
    const mast = p.masts.find((m) => m.id === mastId);
    const own = p.luminaires.filter((l) => l.mastId === mastId);
    if (!mast || count === own.length || count < 1) return p;
    const twins = twinsOf(p, mast);
    if (count < own.length) {
      const dropped = own.slice(count).map((l) => l.id);
      const gone = new Set((p.symmetric ? withTwins(p, dropped) : dropped.map((id) => ({ id }))).map((m) => m.id));
      return { ...p, luminaires: p.luminaires.filter((l) => !gone.has(l.id)) };
    }
    const sample = own[own.length - 1];
    const typeId = sample?.typeId ?? p.types[0]!.id;
    const fresh = mastLuminaires(mast, p.pitch, typeId, count).slice(own.length);
    const extra: Luminaire[] = fresh.map((l) => ({ ...l, ...(sample?.flux ? { flux: sample.flux } : {}) }));
    for (const t of twins) {
      for (const l of fresh) {
        const aim: Vec3 = [
          round(p.pitch.cx + (l.aim[0] - p.pitch.cx) * t.mirror[0]),
          round(p.pitch.cy + (l.aim[1] - p.pitch.cy) * t.mirror[1]),
          l.aim[2],
        ];
        extra.push({ ...l, id: newId('l'), mastId: t.mast.id, pos: [t.mast.x, t.mast.y, t.mast.h], aim, ...(sample?.flux ? { flux: sample.flux } : {}) });
      }
    }
    return { ...p, luminaires: [...p.luminaires, ...extra] };
  }, `count-${mastId}`);
}

/* ---------- прожекторы ---------- */

export const movesFor = (p: Project, ids: readonly string[]): LampMove[] =>
  p.symmetric ? withTwins(p, ids) : ids.map((id) => ({ id, mirror: [1, 1] as const }));

/** Сдвигает точки прицеливания; from — положение на начало перетаскивания. */
export function moveAims(from: Project, moves: LampMove[], dx: number, dy: number, tag: string): void {
  const start = new Map(from.luminaires.map((l) => [l.id, l.aim]));
  const mirrors = new Map(moves.map((m) => [m.id, m.mirror]));
  edit((p) => ({
    ...p,
    luminaires: p.luminaires.map((l) => {
      const mirror = mirrors.get(l.id);
      const aim = start.get(l.id);
      if (!mirror || !aim) return l;
      return { ...l, aim: [round(aim[0] + dx * mirror[0]), round(aim[1] + dy * mirror[1]), aim[2]] as Vec3 };
    }),
  }), tag);
}

export function patchLamps(ids: readonly string[], change: (l: Luminaire) => Luminaire, tag?: string): void {
  edit((p) => {
    const all = new Set(movesFor(p, ids).map((m) => m.id));
    return { ...p, luminaires: p.luminaires.map((l) => (all.has(l.id) ? change(l) : l)) };
  }, tag);
}

export function setAim(id: string, axis: 0 | 1 | 2, value: number): void {
  const { project } = getState();
  const lamp = project?.luminaires.find((l) => l.id === id);
  if (!project || !lamp) return;
  if (axis === 2) {
    patchLamps([id], (l) => ({ ...l, aim: [l.aim[0], l.aim[1], value] }), `aim-${id}-z`);
    return;
  }
  const d = value - lamp.aim[axis];
  moveAims(project, movesFor(project, [id]), axis === 0 ? d : 0, axis === 1 ? d : 0, `aim-${id}-${axis}`);
}

export function setLampFlux(ids: readonly string[], flux: number | undefined): void {
  patchLamps(ids, (l) => {
    const { flux: _, ...rest } = l;
    return flux ? { ...rest, flux } : rest;
  }, `flux-${ids.join()}`);
}

export const setLampType = (ids: readonly string[], typeId: string): void =>
  patchLamps(ids, (l) => {
    const { flux: _, ...rest } = l;
    return { ...rest, typeId };
  });

export function removeLamps(ids: readonly string[]): void {
  edit((p) => {
    const gone = new Set(movesFor(p, ids).map((m) => m.id));
    const luminaires = p.luminaires.filter((l) => !gone.has(l.id));
    return luminaires.length === 0 ? p : { ...p, luminaires };
  });
}

export function nudge(dx: number, dy: number): void {
  const { project, selection } = getState();
  if (!project) return;
  if (selection.kind === 'lamps') moveAims(project, movesFor(project, selection.ids), dx, dy, `nudge-${selection.ids.join()}`);
  if (selection.kind === 'mast') {
    const m = project.masts.find((q) => q.id === selection.id);
    if (m) moveMast(m.id, round(m.x + dx), round(m.y + dy), m.h);
  }
}

export function deleteSelected(): void {
  const { selection } = getState();
  if (selection.kind === 'lamps') removeLamps(selection.ids);
  if (selection.kind === 'mast') removeMast(selection.id);
}

export const addType = (t: Photometry): void => edit((p) => ({ ...p, types: [...p.types, t] }));
export const removeType = (id: string): void =>
  edit((p) => (p.luminaires.some((l) => l.typeId === id) ? p : { ...p, types: p.types.filter((t) => t.id !== id) }));

/* ---------- автонаведение ---------- */

let aimRun = 0;

export function stopAim(): void {
  aimRun++;
  if (getState().aiming !== null) setState({ aiming: null });
}

/** Наводит прожекторы под выбранную норму; каждый проход сразу виден на плане. */
export async function runAim(): Promise<void> {
  const { project } = getState();
  if (!project) return;
  const run = ++aimRun;
  const grid = activeGrid(project);
  const norm = normOf(project);
  const tag = `aim-run-${run}`;
  setState({ aiming: 0 });
  await frame();
  let scheme = '';
  for (const step of autoAim(project, grid, norm)) {
    if (run !== aimRun) return;
    if (step.scheme) scheme = step.scheme;
    edit((p) => ({ ...p, luminaires: step.luminaires }), tag);
    setState({ aiming: step.progress });
    await frame();
    await frame();
  }
  endGesture();
  if (run !== aimRun) return;
  setState({ aiming: null });
  const aimed = getState().project;
  if (aimed) notify(aimReport(aimed, scheme), 'info', 12000);
}

/**
 * Доводка установки до нормы за один щелчок. Наводка сама по себе не спасает низкую установку,
 * поэтому сначала мачты поднимаются до расчётной высоты, потом идёт наводка; если света всё равно
 * мало — добавляются прожекторы (свет и вертикаль растут пропорционально потоку) и наводка повторяется.
 */
export async function bringToNorm(): Promise<void> {
  const start = getState().project;
  if (!start || getState().aiming !== null) return;
  const wish = wishHeight(start, normOf(start));
  const tallest = Math.max(...start.masts.map((m) => m.h));
  const locked = !!start.heightLocked;
  let worked = false;
  let aimed = false;
  if (!locked && tallest + 0.5 < wish) {
    edit((p) => {
      let next = p;
      for (const m of p.masts) next = placeMast(next, m.id, m.x, m.y, wish);
      return next;
    }, 'lift');
    notify(`Мачты подняты с ${num(tallest, 0)} до ${num(wish, 0)} м: с такой высоты свет ложится на поле, а не уходит мимо.`);
    worked = true;
    aimed = true;
    await runAim();
  }
  // Два прохода добавки света: первый закрывает основной недобор, второй — остаток после наводки.
  for (let round = 0; round < 2; round++) {
    const project = getState().project;
    if (!project) return;
    const { results } = outcomeOf(project);
    const norm = normOf(project);
    const fifa = norm.grid === 'fifa';
    const eh = fifa ? results.fifa.eh : results.main;
    const required = norm.eh.avg ?? 0;
    // Добавляем свет только под недобор средней: вертикаль от потока почти не растёт —
    // её добирают высотой мачт и поперечными лучами, а не числом прожекторов.
    if (required === 0 || eh.avg >= required) break;
    const factors: number[] = [required / Math.max(eh.avg, 0.01)];
    if (factors.length === 0) break;
    // За один проход добавляем не больше чем в 1,6 раза: иначе поле уходит в пересвет.
    const factor = Math.min(1.6, Math.max(...factors));
    if (factor < 1.02) break;
    for (const m of project.masts) {
      const own = project.luminaires.filter((l) => l.mastId === m.id).length;
      if (own > 0) setLampCount(m.id, Math.min(200, Math.ceil(own * factor)));
    }
    notify(
      `Света не хватало в ${num(factor, 2)} раза: прожекторов на мачтах стало больше. Навожу заново.`,
    );
    worked = true;
    aimed = true;
    await runAim();
    if (getState().aiming !== null) return;
  }
  // Даже если света хватает, ровность и слепящее действие лечатся наводкой — она бесплатна.
  const check = getState().project;
  if (check && !aimed) {
    const { criteria } = outcomeOf(check);
    const aimable = criteria.some((c) => c.status === 'fail' && (c.id === 'u2' || c.id === 'u1' || c.id === 'gr' || c.id === 'maur' || c.group === 'Вертикальная освещённость'));
    if (aimable) {
      await runAim();
      if (getState().aiming !== null) return;
    }
  }

  // Пересвет после добавки: лишние прожекторы снимаем и наводим ещё раз.
  const now = getState().project;
  if (now) {
    const { results } = outcomeOf(now);
    const norm = normOf(now);
    const avg = norm.grid === 'fifa' ? results.fifa.eh.avg : results.main.avg;
    const required = norm.eh.avg ?? 0;
    if (required > 0 && avg > required * 1.3) {
      const factor = (required * 1.1) / avg;
      for (const m of now.masts) {
        const own = now.luminaires.filter((l) => l.mastId === m.id).length;
        if (own > 1) setLampCount(m.id, Math.max(1, Math.round(own * factor)));
      }
      notify(`Поле было пересвечено (${num(avg)} лк при норме ${num(required)}): лишние прожекторы сняты, навожу заново.`);
      worked = true;
      await runAim();
    }
  }
  if (!worked) {
    notify(
      locked
        ? 'Свет трогать не нужно: по средней всё в норме. Мачты зафиксированы, дальше — только прицелы.'
        : 'Установка уже на расчётной высоте и по свету проходит: менять нечего.',
      'info',
      9000,
    );
  }
  // Построенную установку поднять нельзя: если вертикаль или GR не сходятся, говорим прямо, что остаётся.
  const finish = getState().project;
  if (finish && locked) {
    const { criteria } = outcomeOf(finish);
    const fails = criteria.filter((c) => c.status === 'fail');
    const vertical = fails.some((c) => c.group === 'Вертикальная освещённость');
    const glare = fails.some((c) => c.group === 'Слепящее действие');
    if (vertical || glare) {
      const hints: string[] = [];
      if (glare) hints.push('слепящее действие убирают наклоном лучей ближе к полю');
      if (vertical) hints.push('вертикаль добирают прожекторами, наклонёнными поперёк поля');
      notify(
        `Мачты ${num(Math.max(...finish.masts.map((m) => m.h)), 0)} м не поднять: ${hints.join('; ')}. ` +
          'Если и это не выходит, честный путь — согласовать класс, который установка держит по факту: он показан в отчёте, блок «Классы и требования».',
        'info',
        16000,
      );
    }
  }
}

/** Короткая сводка проекта: сколько требований выполнено и что получилось. */
function tally(project: Project): { passed: number; total: number; failed: Criterion[]; avg: number; gr: number; u2: number } {
  const { criteria, results } = outcomeOf(project);
  const norm = normOf(project);
  const checked = criteria.filter((c) => c.status !== 'info');
  const fifa = norm.grid === 'fifa';
  return {
    passed: checked.filter((c) => c.status !== 'fail').length,
    total: checked.length,
    failed: checked.filter((c) => c.status === 'fail'),
    avg: fifa ? results.fifa.eh.avg : results.main.avg,
    gr: results.gr,
    u2: (fifa ? results.fifa.eh : results.main).u2,
  };
}

/** Поднимает все мачты до нужной высоты, сохраняя расстановку. */
function liftTo(h: number): void {
  edit((p) => {
    let next = p;
    for (const m of p.masts) next = placeMast(next, m.id, m.x, m.y, h);
    return next;
  }, 'lift');
}

/** Меняет число прожекторов на каждой мачте в заданное число раз. */
function scaleLamps(factor: number): void {
  const project = getState().project;
  if (!project) return;
  for (const m of project.masts) {
    const own = project.luminaires.filter((l) => l.mastId === m.id).length;
    if (own > 0) setLampCount(m.id, Math.max(1, Math.min(300, Math.round(own * factor))));
  }
}

/**
 * Исправить всё автоматически: программа сама перебирает доступные рычаги, пока требования
 * класса не сойдутся или пока улучшать нечего.
 *
 * Порядок как у проектировщика: высота (если объект не построен) → наводка → число прожекторов.
 * Слепящее действие лечится высотой и прицелами, а если объект уже стоит — уменьшением числа
 * прожекторов; недобор света — добавкой; пересвет — снятием. Каждый проход виден на плане,
 * в конце — честный отчёт: что было и что стало.
 */
export async function autoFix(): Promise<void> {
  const start = getState().project;
  if (!start || getState().aiming !== null) return;
  const norm = normOf(start);
  const locked = !!start.heightLocked;
  const required = norm.eh.avg ?? 0;
  const before = tally(start);
  let lastKey = '';
  let rounds = 0;
  let lifted = false;

  for (; rounds < 4; rounds++) {
    const project = getState().project;
    if (!project) return;
    const now = tally(project);
    if (now.failed.length === 0) break;
    const key = now.failed.map((c) => c.id).join();
    if (key === lastKey) break;
    lastKey = key;

    const vertical = now.failed.some((c) => c.group === 'Вертикальная освещённость');
    const glare = now.failed.some((c) => c.group === 'Слепящее действие');
    const wish = wishHeight(project, norm);
    const tallest = Math.max(...project.masts.map((m) => m.h));

    // 1. Высота: главный рычаг и для света, и для слепящего действия. Только если можно.
    if (!locked && !lifted && tallest + 0.5 < wish && (vertical || glare || (required > 0 && now.avg < required))) {
      liftTo(wish);
      lifted = true;
      notify(`Мачты подняты с ${num(tallest, 0)} до ${num(wish, 0)} м.`);
      await runAim();
      continue;
    }

    // 2. Число прожекторов: недобор, пересвет или слишком много источников на низких мачтах.
    let factor = 0;
    if (required > 0 && now.avg < required * 0.98) factor = Math.min(1.6, required / Math.max(now.avg, 0.01));
    else if (required > 0 && now.avg > required * 1.25) factor = (required * 1.1) / now.avg;
    else if (glare && locked) factor = 0.88;
    if (factor > 0.02 && factor !== 1) {
      scaleLamps(factor);
      notify(
        factor > 1
          ? `Света не хватало: прожекторов стало больше в ${num(factor, 2)} раза.`
          : `Прожекторов стало меньше в ${num(1 / factor, 2)} раза: меньше источников — меньше слепящего действия.`,
      );
      await runAim();
      continue;
    }

    // 3. Остаётся наводка: ровность, перепады, вертикаль.
    await runAim();
  }

  endGesture();
  const finish = getState().project;
  if (!finish) return;
  const after = tally(finish);
  const done = `${after.passed} из ${after.total}`;
  const was = `${before.passed} из ${before.total}`;
  if (after.failed.length === 0) {
    notify(
      `Готово: выполнены все требования класса (${done}). Было ${was}. ` +
        `Средняя ${num(after.avg)} лк, Eмин/Eср ${num(after.u2, 2)}, GR ${num(after.gr)}, мачты ${num(Math.max(...finish.masts.map((m) => m.h)), 0)} м.`,
      'info',
      16000,
    );
    return;
  }
  const missing = after.failed.slice(0, 4).map((c) => c.label).join(', ');
  const verticalFail = after.failed.some((c) => c.group === 'Вертикальная освещённость');
  const glareFail = after.failed.some((c) => c.group === 'Слепящее действие');
  const hints: string[] = [];
  if (verticalFail) hints.push('вертикаль добирают прожекторами, наклонёнными поперёк поля');
  if (glareFail) hints.push('слепящее действие — высотой мачт и наклоном лучей ближе к полю');
  const why = locked
    ? `Мачты зафиксированы: ${hints.length ? `${hints.join('; ')}, а наводкой это не лечится` : 'дальше нужна реконструкция'} — или честно согласовать класс по факту.`
    : 'Дальше упирается в геометрию: этим числом мачт и ламп больше не выжать — нужна другая раскладка, мачты выше или прожекторы мощнее.';
  notify(`Стало ${done} (было ${was}), не сходится: ${missing}. ${why}`, 'info', 18000);
}

/**
 * Перестройка установки под другую раскладку: мачты ставятся заново, прожекторы делятся поровну,
 * точки прицеливания подбирает наводка. Нужна, когда наводкой вертикальные плоскости не добрать:
 * свет поперёк поля дают только мачты вдоль бровок.
 */
export async function rebuildLayout(layout: Layout): Promise<void> {
  const { project } = getState();
  if (!project || getState().aiming !== null) return;
  const typeId = project.luminaires[0]?.typeId ?? project.types[0]?.id;
  if (!typeId) return;
  const { pitch } = project;
  const spots = mastSpots(layout, pitch.l, pitch.w, 6);
  const height = suggestHeight(layout, pitch.l, pitch.w, 6);
  const perMast = Math.max(1, Math.round(project.luminaires.length / spots.length));
  const masts: Mast[] = spots.map(([x, y]) => ({ id: newId('m'), name: '', x: pitch.cx + x, y: pitch.cy + y, h: height }));
  nameMasts(masts);
  const luminaires = masts.flatMap((m) => mastLuminaires(m, pitch, typeId, perMast));
  edit((p) => ({ ...p, masts, luminaires, symmetric: masts.length > 2 }), 'relayout');
  const name = LAYOUTS.find((l) => l.id === layout)?.name ?? layout;
  notify(`Установка перестроена: ${name}, ${masts.length} ${pluralMasts(masts.length)} по ${num(height, 0)} м. Навожу заново и добавляю свет, если его не хватает.`);
  await bringToNorm();
}

/**
 * Итог наведения словами проектировщика: какая схема взята за основу, сколько требований
 * класса выполнено и чего не хватает. Если вертикальные плоскости недостижимы при таком
 * числе мачт, это говорится прямо: наводкой их не исправить.
 */
function aimReport(project: Project, scheme: string): string {
  const { criteria } = outcomeOf(project);
  const checked = criteria.filter((c) => c.status !== 'info');
  const failed = checked.filter((c) => c.status === 'fail');
  const parts: string[] = [];
  parts.push(scheme ? `Наведено по схеме «${scheme}»` : 'Наведено');
  parts.push(`выполнено ${checked.length - failed.length} из ${checked.length} требований`);
  if (failed.length > 0) {
    parts.push(`не хватает: ${failed.slice(0, 3).map((c) => c.short).join(', ')}${failed.length > 3 ? '…' : ''}`);
  }
  const vertical = failed.some((c) => c.group === 'Вертикальная освещённость');
  if (vertical) {
    const layout = mastLayout(project);
    parts.push(
      layout === 'corners'
        ? 'вертикальные плоскости наводкой не добрать — нужны мачты вдоль бровок'
        : 'вертикали мало: поднимите мачты или добавьте прожекторы, наклонённые поперёк поля',
    );
  }
  // Луч круче предела политики: мачта низкая, иначе до дальнего угла не достать.
  const tilt = (aimPolicy(normOf(project)).tilt * Math.PI) / 180;
  const steep = project.luminaires.some((l) => {
    const mast = project.masts.find((m) => m.id === l.mastId);
    if (!mast) return false;
    return Math.hypot(l.aim[0] - mast.x, l.aim[1] - mast.y) > mast.h * Math.tan(tilt) * 1.02;
  });
  if (steep) parts.push('лучи круче предела наклона: при такой высоте мачт иначе не перекрыть поле, слепящее действие будет выше нормы');
  // У КФФ предел GR в регламенте не задан, но игровое поле не должно слепить: сверяем с 50 по УЕФА.
  if (!normOf(project).gr && outcomeOf(project).results.gr > 50) {
    parts.push(`GR ${num(outcomeOf(project).results.gr)} выше 50: регламент КФФ слепящее действие не ограничивает, но по руководству УЕФА для игровых полей предел 50`);
  }
  return `${parts.join(', ')}.`;
}

const frame = () => new Promise<void>((resolve) => {
  // В фоновой вкладке кадры не идут, поэтому есть запасной таймер.
  const timer = setTimeout(resolve, 120);
  requestAnimationFrame(() => {
    clearTimeout(timer);
    resolve();
  });
});

/** Номер сетки для показа: у норм с обмером FIFA своя сетка. */
export const gridLocked = (p: Project): boolean =>
  (NORMS.find((n) => n.id === p.normId)?.grid ?? 'project') === 'fifa' || p.gridId === FIFA_GRID_ID;
