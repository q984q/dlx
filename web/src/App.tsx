import { Box, CircleCheck, CircleX, Columns2, FileText, Home, Link2, Map as MapIcon, MapPin, Maximize2, Menu, Minus, MousePointer2, Plus, Redo2, Save, Square, Table2, TriangleAlert, Undo2, WandSparkles, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lightFigures, projectGlare } from './calc/figures';
import type { GlareSurvey } from './calc/glare';
import { illuminanceFrom, stats, toSource } from './calc/illuminance';
import { blockerFor } from './calc/occlusion';
import { aimPoint } from './calc/orientation';
import { enclosure, gridStats, roomLight, withIndirect } from './calc/indoor';
import { mainGrid, planeValues } from './calc/planes';
import { shadowMap } from './calc/shadow';
import { SPORTS, sportById } from './calc/sports';
import { CUSTOM_ID, DEFAULT_CUSTOM, standardFor } from './calc/standards';
import { checkStandard } from './calc/check';
import { Inspector } from './components/Inspector';
import { PlaneDialog, type PlaneDraft } from './components/PlaneDialog';
import { TreeCard } from './components/TreeCard';
import { ModelCard } from './components/ModelCard';
import { TemplateCard } from './components/TemplateCard';
import { buildTemplate, type SiteTemplate } from './design/templates';
import { saveModel } from './render3d/modelStore';
import { addDecor } from './project/decor';
import { addPlane, movePlane, planeOf, updatePlane, type Corners } from './project/planes';
import { PlanView } from './components/PlanView';
import GroupCard from './components/GroupCard';
import PlaneCard from './components/PlaneCard';
import { ProjectPanel, type Display } from './components/ProjectPanel';
import { DocsPanel } from './components/DocsPanel';
import { ToolsPanel } from './components/ToolsPanel';
import type { GridResult } from './components/Report';
import { ValuesTable } from './components/ValuesTable';
import { Welcome } from './components/Welcome';
import { parseDlx } from './dlx/parseDlx';
import type { CustomNorm, Grid, LumType, Project } from './model';
import { parseIes } from './photometry/ies';
import { parseLdt } from './photometry/ldt';
import * as edit from './project/edit';
import { groupsOf } from './project/groups';
import { fieldOf } from './project/frame';
import { demoProject } from './project/demo';
import { DEFAULT_ROOM, roomProject } from './project/room';
import { buildPitch, buildRoom, type PitchPlan, type RoomPlan, type SitePlan } from './project/construct';
import { forgetProject, keepProject, projectFromLibrary, readLibrary, type SavedProject } from './project/library';
import { TYPICAL } from './design/library';
import type { Pick3D } from './render3d/stadium';
import { projectFromLink, shareLink } from './project/share';
import { fmt, niceScale, plural, short } from './render/colormap';
import { markingOf } from './render/markings';
import { buildTitle, VERSION } from './version';
import type { PlanScene } from './render/drawPlan';

/** Where the editor keeps the project between reloads. */
const AUTOSAVE = 'svet-pole:autosave';
/** The switch «двигать мачты вместе» lives in the browser, as a tool does. */
const LINK_MASTS = 'svet-polya:link-masts';

/**
 * The working window: the plan and the 3D picture stand side by side by default, so that a mast is
 * moved and the light is seen at once. A view on its own is one click away for a small screen.
 */
const PAGES = [
  ['both', 'План + 3D', Columns2],
  ['plan', 'План', MapIcon],
  ['3d', '3D', Box],
  ['table', 'Таблица', Table2],
] as const;

type Tab = (typeof PAGES)[number][0];

/** The panel on the right: one card at a time, the one the work needs now. */
const PANELS = [
  ['lum', 'Мачты'],
  ['tree', 'Дерево'],
  ['groups', 'Группы'],
  ['planes', 'Плоскости'],
  ['templates', 'Шаблоны'],
  ['models', '3D-модели'],
] as const;

type Panel = (typeof PANELS)[number][0];

const View3D = lazy(() => import('./components/View3D'));
const Report = lazy(() => import('./components/Report'));
const Designer = lazy(() => import('./components/Designer'));

interface Doc {
  past: Project[];
  now: Project;
  /** Undone steps, so Ctrl+Shift+Z can bring them back. */
  future: Project[];
}

/** A dense sampling of the grid's rectangle for false colours and isolines; coarse while a mast is dragged. */
function raster(project: Project, grid: Grid, coarse = false, add = 0) {
  const step = Math.max(grid.width, grid.height) / (coarse ? 60 : 170);
  const nx = Math.ceil(grid.width / step);
  const ny = Math.ceil(grid.height / step);
  const direct = planeValues(project, grid, 'h', nx, ny);
  return { grid, nx, ny, values: add ? withIndirect(direct, add) : direct };
}

const decodeText = (data: ArrayBuffer) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1251').decode(data);
  }
};

/** An IES or LDT file as a luminaire type. */
async function readType(name: string, blob: Blob, index: number): Promise<LumType> {
  const text = decodeText(await blob.arrayBuffer());
  const type = /\.ies$/i.test(name) ? parseIes(text, name) : parseLdt(text, name);
  return { ...type, id: `i${Date.now().toString(36)}-${index}` };
}

async function readTypes(list: FileList) {
  const types: LumType[] = [];
  const errors: string[] = [];
  for (const file of Array.from(list)) {
    try {
      types.push(await readType(file.name, file, types.length));
    } catch (e) {
      errors.push(`${file.name}: ${(e as Error).message}`);
    }
  }
  return { types, error: errors.join(' · ') };
}

export function App() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [original, setOriginal] = useState<Project | null>(null);
  const [loadCount, setLoadCount] = useState(0);
  /**
   * What the user has picked: a mast, one of its lamps, a plane, a stand, a block of a building or a
   * ready-made model. One object at a time — the panels on the right and the marks in the picture
   * follow it. A click on the plan, a click in the 3D picture and a line of the tree all land here.
   */
  const [selection, setSelection] = useState<{
    mast?: number;
    lum?: number;
    plane?: string;
    stand?: number;
    building?: number;
    decor?: string;
  }>({});
  /** The group of luminaires the panel tunes, picked in its list or on the plan. */
  const [group, setGroup] = useState<string | undefined>();
  const [gridId, setGridId] = useState('');
  const [tab, setTab] = useState<Tab>('both');
  /** How much of the working window the plan takes, %; the rest is the 3D picture. */
  const [split, setSplit] = useState(55);
  const [panel, setPanel] = useState<Panel>('lum');
  const [display, setDisplay] = useState<Display>({ heat: true, isolines: true, values: false, aims: false, shadows: false, labels: null, scaleMax: null });
  const [standardId, setStandardId] = useState('');
  const [custom, setCustom] = useState<CustomNorm>(DEFAULT_CUSTOM);
  const [reflectance, setReflectance] = useState(0.2);
  const [glareState, setGlare] = useState<{ of: Project; reflectance: number; result: GlareSurvey | null } | null>(null);
  const [placing, setPlacing] = useState(false);
  /** The plan is waiting for a rectangle: a new calculation plane is being drawn. */
  const [drawingPlane, setDrawingPlane] = useState(false);
  /** The window «Новая плоскость»: open with the rectangle drawn on the plan, or with empty fields. */
  const [planeNew, setPlaneNew] = useState<{ corners?: Corners } | null>(null);
  /**
   * «Двигать мачты вместе», as a document viewer keeps a tool: one drag shifts the whole layout and
   * the aim points stay where they were aimed. Remembered between sessions, because it is a way of
   * working, not a property of the project.
   */
  const [linked, setLinked] = useState(() => {
    try {
      return localStorage.getItem(LINK_MASTS) === '1';
    } catch {
      return false;
    }
  });
  const linkMasts = (v: boolean) => {
    setLinked(v);
    try {
      localStorage.setItem(LINK_MASTS, v ? '1' : '0');
    } catch {
      // Private browsing: the switch lasts until the page is closed.
    }
  };
  const [dragging, setDragging] = useState<'mast' | 'aim' | 'plane' | null>(null);
  const [designer, setDesigner] = useState<{ file?: File } | null>(null);
  const [notice, setNotice] = useState('');
  const [newMast, setNewMast] = useState({ z: 18, count: 6, typeId: '' });
  const [report, setReport] = useState(false);
  const [diff, setDiff] = useState(false);
  /** Left pane: the tool list, the project numbers or the documents, as in a viewer. */
  const [pane, setPane] = useState<'tools' | 'project' | 'docs'>('project');
  const [paneOpen, setPaneOpen] = useState(true);
  const [menu, setMenu] = useState(false);
  const [createMenu, setCreateMenu] = useState(false);
  /** Page zoom, as in a document viewer: 100 % fits the window, more scrolls. */
  const [zoom, setZoom] = useState(100);
  /** Size of the grey workspace around the sheet, so the sheet itself can be sized in pixels. */
  const [sheetBox, setSheetBox] = useState({ w: 0, h: 0 });
  const [error, setError] = useState('');
  const [examples, setExamples] = useState<string[]>([]);
  /** Projects kept in the browser, newest first. */
  const [library, setLibrary] = useState<SavedProject[]>(() => readLibrary());
  /** A question before the current project is replaced. */
  const [ask, setAsk] = useState<{ title: string; text: string; run: () => void } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Set once, so a full storage does not repeat the same warning on every keystroke. */
  const warned = useRef(false);
  /** 3D camera exposure of the opened project, so that later edits look brighter or darker. */
  const exposure = useRef(0);
  /** Measures the workspace as it appears and disappears (the report replaces it for a while). */
  const stageWatch = useRef<ResizeObserver | null>(null);
  const stageEl = useRef<HTMLDivElement | null>(null);
  const stageRef = useCallback((el: HTMLDivElement | null) => {
    stageWatch.current?.disconnect();
    stageEl.current = el;
    if (!el) return;
    const measure = () => setSheetBox({ w: el.clientWidth, h: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    stageWatch.current = observer;
    measure();
  }, []);

  const project = doc?.now ?? null;
  /** The link lives in the address bar; without clipboard rights it is shown in a field. */
  const share = useCallback(async () => {
    const now = docRef.current?.now;
    if (!now) return;
    const result = shareLink(now);
    if (!result.url) {
      setError(`Ссылку не сделать: ${result.reason}.`);
      return;
    }
    try {
      await navigator.clipboard.writeText(result.url);
      setNotice(`Ссылка на проект скопирована (${Math.round(result.length / 1000)} тыс. символов). Правки в ней не обновляются — для работы пришлите файл.`);
    } catch {
      window.prompt('Скопируйте ссылку:', result.url);
    }
  }, []);

  /** Back to the start screen: the open project stays in «Мои проекты». */
  const goHome = () => {
    setMenu(false);
    if (!project) return;
    const close = () => {
      if (docRef.current) keep(docRef.current.now);
      setDoc(null);
      setReport(false);
      setNotice('');
      setError('');
    };
    if (project !== original) {
      setAsk({ title: 'Закрыть проект', text: 'Несохранённые правки останутся в списке «Мои проекты», файл .json придётся сохранить из него.', run: close });
      return;
    }
    close();
  };

  /** A document viewer keeps the middle of the page in view, not its top-left corner. */
  const changeZoom = (next: number) => {
    setZoom(next);
    requestAnimationFrame(() => {
      const el = stageEl.current;
      if (!el) return;
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    });
  };
  const pageIndex = PAGES.findIndex(([id]) => id === tab);

  /** The project in the editor right now, readable from callbacks created once. */
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;

  /** Puts a project into «Мои проекты» and says so when the browser refused it. */
  const keep = useCallback((p: Project) => {
    const result = keepProject(p);
    setLibrary(result.library);
    if (!result.saved) {
      setError(`Проект «${p.name}» не сохранён в браузере: ${result.reason}. Скачайте файл .json, иначе работу не вернуть.`);
    }
    return result.library;
  }, []);

  const load = useCallback((p: Project) => {
    const before = docRef.current?.now;
    // The project that is being replaced stays in «Мои проекты»: a wrong click must not lose work.
    if (before && (before.name !== p.name || before.source !== p.source) && before.grids.length) {
      keep(before);
    }
    setDoc({ past: [], now: p, future: [] });
    setOriginal(p);
    setSelection({});
    setGroup(undefined);
    setGridId(p.grids[0]?.id ?? '');
    setPlacing(false);
    setReport(false);
    setDiff(false);
    setError('');
    setNotice('');
    setStandardId(p.standard ?? '');
    setCustom(p.custom ?? DEFAULT_CUSTOM);
    // A new luminaire in a room hangs from its ceiling, not from an 18-metre mast.
    if (p.room) setNewMast((m) => ({ ...m, z: Math.max(1, Math.round((p.room!.height - 0.1) * 10) / 10) }));
    setDisplay((d) => ({ ...d, scaleMax: null }));
    exposure.current = 0;
    setLoadCount((n) => n + 1);
  }, [keep]);

  /** A finished stadium in one click: the first visit gets a project with masts, light and a report. */
  const openDemo = useCallback(() => load(demoProject()), [load]);

  /** Drops a project from «Мои проекты» after a question, so that a click on the bin cannot lose it. */
  const forget = useCallback(
    (id: string) => {
      const entry = library.find((e) => e.id === id);
      setAsk({
        title: 'Убрать проект из списка?',
        text: `«${entry?.name ?? 'Проект'}» исчезнет из этого браузера. Если файл .json скачан, проект останется в нём.`,
        run: () => {
          const result = forgetProject(id);
          setLibrary(result.library);
          if (result.error) setError(result.error);
        },
      });
    },
    [library],
  );

  const apply = useCallback((fn: (p: Project) => Project) => {
    // A new change throws the undone steps away, as every editor does.
    setDoc((d) => d && { past: [...d.past.slice(-99), d.now], now: fn(d.now), future: [] });
  }, []);
  /**
   * The chosen norm is a property of the project: it goes into the file and into the autosave, so a
   * reload keeps the check that was on the screen, and the report cannot pick a norm of its own.
   */
  const chooseStandard = useCallback(
    (id: string) => {
      // A select that fires on its current value must not add an undo step that changes nothing.
      if (id === standardId) return;
      setStandardId(id);
      apply((p) => ({ ...p, standard: id || undefined, custom: id === CUSTOM_ID ? custom : undefined }));
    },
    [apply, custom, standardId],
  );

  /** Changes the project without a new undo step (used while dragging). */
  const amend = useCallback((fn: (p: Project) => Project) => {
    setDoc((d) => d && { past: d.past, now: fn(d.now), future: d.future });
  }, []);
  const checkpoint = () => setDoc((d) => d && { past: [...d.past.slice(-99), d.now], now: d.now, future: [] });
  const undo = useCallback(() => {
    setDoc((d) =>
      d?.past.length ? { past: d.past.slice(0, -1), now: d.past[d.past.length - 1], future: [d.now, ...d.future].slice(0, 100) } : d,
    );
  }, []);
  const redo = useCallback(() => {
    setDoc((d) =>
      d?.future.length ? { past: [...d.past.slice(-99), d.now], now: d.future[0], future: d.future.slice(1) } : d,
    );
  }, []);

  /** Opens a batch of files in one step: at most one project, plus any number of luminaire files. */
  const openFiles = async (files: { name: string; blob: Blob }[]) => {
    let opened: Project | undefined;
    let drawing: File | undefined;
    const types: LumType[] = [];
    const errors: string[] = [];
    for (const { name, blob } of files) {
      try {
        if (/\.(ies|ldt)$/i.test(name)) types.push(await readType(name, blob, types.length));
        else if (/\.dwg$/i.test(name)) errors.push(`${name}: DWG не читается — сохраните чертёж как DXF.`);
        else if (/\.dxf$/i.test(name)) drawing = new File([blob], name);
        else if (/\.json$/i.test(name)) {
          const data = JSON.parse(await blob.text()) as Project;
          if (data.format !== 'dlx-web/1') throw new Error('это не проект, сохранённый этим приложением.');
          opened = data;
        } else {
          opened = parseDlx(new Uint8Array(await blob.arrayBuffer()), name);
        }
      } catch (e) {
        errors.push(`${name}: ${(e as Error).message}`);
      }
    }
    if (opened) load(opened);
    if (types.length) {
      if (opened || project) apply((p) => ({ ...p, types: [...p.types, ...types] }));
      else load(edit.newProject(105, 68, types));
      setNewMast((m) => ({ ...m, typeId: types[types.length - 1].id }));
    }
    if (drawing) setDesigner({ file: drawing });
    setError(errors.join(' · '));
  };

  const openFileList = (list: FileList) => openFiles(Array.from(list, (f) => ({ name: f.name, blob: f })));

  /** Replaces the project only after a confirmation when there is something to lose. */
  const guarded = (what: string, run: () => void) => {
    const now = docRef.current?.now;
    const busy = !!now && (now.lums.length > 0 || (docRef.current?.past.length ?? 0) > 0);
    if (!busy) return run();
    setAsk({
      title: `${what}?`,
      text: `Текущий проект «${now!.name}» останется в списке «Мои проекты», его можно открыть снова.`,
      run,
    });
  };

  const openSaved = (entry: SavedProject) => {
    const parsed = projectFromLibrary(entry);
    if (parsed) load(parsed);
    else setError('Сохранённый проект повреждён — откройте файл .json.');
  };

  const openExample = async (name: string) => {
    guarded(`Открыть «${name}»`, () => {
      void (async () => {
        const response = await fetch(`examples/${encodeURIComponent(name)}`);
        if (response.ok) await openFiles([{ name, blob: await response.blob() }]);
        else setError(`Не удалось загрузить ${name}`);
      })();
    });
  };

  // Работа в редакторе переживает перезагрузку страницы: молча терять проект нельзя.
  useEffect(() => {
    // A link carries the project itself: #p=<сжатый проект>. It wins over the autosave.
    const shared = projectFromLink(location.hash);
    if (shared) {
      load(shared);
      setNotice(`Открыт проект из ссылки «${shared.name}». Его правки останутся у вас: ссылка не меняется.`);
      // The address is cleaned so that a reload opens the local copy, not the link again.
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    try {
      const saved = localStorage.getItem(AUTOSAVE);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Project;
      if (parsed?.format === 'dlx-web/1' && Array.isArray(parsed.lums) && parsed.grids?.length) {
        load(parsed);
        setNotice(`Продолжаем с сохранённого проекта «${parsed.name}». «Открыть», чтобы взять другой файл.`);
      }
    } catch {
      setNotice('Автосохранение не читается — начинаем с пустого проекта. Файл .json откройте через «Открыть».');
    }
    // Одного раза достаточно: дальше проектом управляет пользователь.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!doc) return;
    const timer = setTimeout(() => {
      try {
        const text = JSON.stringify(doc.now);
        // Больше трёх мегабайт браузер может не принять — тогда просто не сохраняем.
        if (text.length < 3_000_000) localStorage.setItem(AUTOSAVE, text);
        warned.current = false;
      } catch {
        // Хранилище переполнено или запрещено: расчёт не страдает, но молчать нельзя —
        // без автосохранения перезагрузка страницы уносит работу.
        if (!warned.current) {
          warned.current = true;
          setError('Браузер не сохраняет проект автоматически (место кончилось или хранение закрыто). Скачайте .json, пока работа не потерялась.');
        }
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [doc]);

  useEffect(() => {
    // The .dlx files lying next to the app are served only by the local dev and preview servers
    // (see vite.config.ts). A published build has none of them, and that is not a failure: the
    // start screen simply has no examples, and «Открыть» / «Создать» are there as usual.
    fetch('examples/index.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => Array.isArray(list) && setExamples(list))
      .catch(() => setExamples([]));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || designer) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        redo();
      }
      if (e.key === 'Escape') {
        setPlacing(false);
        setDrawingPlane(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, designer]);

  const grid = project?.grids.find((g) => g.id === gridId) ?? project?.grids[0];

  /** The pick as the 3D scene names it, for the outline around the chosen object. */
  const marked = useMemo<Pick3D | undefined>(() => {
    if (selection.lum !== undefined) return { kind: 'lum', id: selection.lum, mast: selection.mast ?? 0 };
    if (selection.mast !== undefined) return { kind: 'mast', id: selection.mast };
    if (selection.plane !== undefined) return { kind: 'plane', id: selection.plane };
    if (selection.stand !== undefined) return { kind: 'stand', id: selection.stand };
    if (selection.building !== undefined) return { kind: 'building', id: selection.building };
    if (selection.decor !== undefined) return { kind: 'decor', id: selection.decor };
    return undefined;
  }, [selection]);

  /**
   * A click on an object — on the plan, in the 3D picture or in the tree. Every object of the
   * project can be picked, not only the masts: a stand, a block of a building, a ready-made model or
   * a calculation plane. The panels follow the pick, and a click on the empty ground clears it.
   */
  const pickObject = (hit: Pick3D | null) => {
    if (!hit) {
      setSelection({});
      return;
    }
    if (hit.kind === 'lum') {
      setSelection({ mast: hit.mast, lum: hit.id });
      setPanel('lum');
      setGroup(project?.lums.find((l) => l.id === hit.id)?.group);
      return;
    }
    if (hit.kind === 'mast') {
      setSelection({ mast: hit.id });
      setPanel('lum');
      setGroup(project?.lums.find((l) => l.poleId === hit.id)?.group);
      return;
    }
    if (hit.kind === 'plane') {
      setSelection({ plane: hit.id });
      setGridId(hit.id);
      setPanel('planes');
      return;
    }
    // A stand, a block of a building or a model is edited by the cards of the left pane «Проект».
    if (hit.kind === 'stand') setSelection({ stand: hit.id });
    else if (hit.kind === 'building') setSelection({ building: hit.id });
    else setSelection({ decor: hit.id });
    setPane('project');
    setPaneOpen(true);
  };
  /** Light the walls send back in a room; zero everywhere else. */
  const indirect = useMemo(() => {
    const room = project ? enclosure(project) : undefined;
    return project && room ? (roomLight(project, room)?.indirect ?? 0) : 0;
  }, [project]);
  const values = useMemo(
    () => (project && grid ? withIndirect(planeValues(project, grid), indirect) : null),
    [project, grid, indirect],
  );
  const fine = useMemo(
    // While a mast or a plane is being dragged, the raster goes coarse: the fine one is drawn on release.
    () => (project && grid ? raster(project, grid, dragging === 'mast' || dragging === 'plane', indirect) : undefined),
    [project, grid, dragging, indirect],
  );
  const results = useMemo(
    () => new Map(project?.grids.map((g) => [g.id, gridStats(project, planeValues(project, g))]) ?? []),
    [project],
  );
  const figures = useMemo(
    () => (project ? lightFigures(project, standardFor(standardId, custom)) : null),
    [project, standardId, custom],
  );

  // Glare takes longer than the illuminance, so it follows once the project has settled.
  useEffect(() => {
    if (!project || dragging) return;
    // Glare is a figure for pitches; a room is judged by the light on its working plane.
    const timer = setTimeout(() => setGlare({ of: project, reflectance, result: project.room ? null : projectGlare(project, reflectance) }), 80);
    return () => clearTimeout(timer);
  }, [project, reflectance, dragging]);
  const glare = glareState && glareState.of === project && glareState.reflectance === reflectance ? glareState.result : null;
  /**
   * The norm in one line, always above the sheet: the same checks as the panel's card, so a mast
   * moved on the plan shows at once whether the fields still meet the class.
   */
  const summary = useMemo(() => {
    const std = standardFor(standardId, custom);
    if (!project || !std || !figures || !project.lums.length) return null;
    const checks = checkStandard(std, { ...figures, gr: glare?.max });
    if (!checks.length) return null;
    const failed = checks.filter((c) => c.ok === false).length;
    const waiting = checks.some((c) => c.ok === null);
    return {
      failed,
      text: failed ? `Не выполняется: ${failed} из ${checks.length}` : waiting ? 'Считаю ослеплённость…' : 'Норма выполняется',
      hint: `${std.name}: проверка по ${project.room ? 'рабочей плоскости' : 'основной площадке'}`,
      items: checks.filter((c) => c.id !== 'gr').slice(0, 3),
    };
  }, [project, figures, standardId, custom, glare]);

  const originalGrid = original?.grids.find((g) => g.id === grid?.id);
  const scaleMax = display.scaleMax ?? niceScale(fine ? stats(fine.values).max : 100);
  const masts = useMemo(() => (project ? edit.masts(project) : []), [project]);
  const groups = useMemo(() => (project ? groupsOf(project) : []), [project]);
  const sources = useMemo(() => {
    const types = new Map(project?.types.map((t) => [t.id, t]));
    return (project?.lums ?? []).flatMap((l) => (types.has(l.typeId) ? [toSource(l, types.get(l.typeId)!)] : []));
  }, [project]);

  const blocker = useMemo(() => (project ? blockerFor(fieldOf(project), project.stands, project.buildings) : undefined), [project]);

  /** Share of the direct light every cell loses to stands, canopies and buildings. */
  const shadow = useMemo(() => {
    if (!project || !grid || !display.shadows) return undefined;
    const step = Math.max(grid.width, grid.height) / 70;
    return shadowMap(project, grid, Math.max(2, Math.round(grid.width / step)), Math.max(2, Math.round(grid.height / step)));
  }, [project, grid, display.shadows]);

  const scene = useMemo<PlanScene>(
    () => ({
      field: project?.field,
      raster: fine,
      grid: grid && values ? { grid, values } : undefined,
      planes: project?.grids.map((g) => ({ grid: g, selected: g.id === grid?.id })),
      masts,
      stands: project?.stands,
      fence: project?.fence,
      buildings: project?.buildings,
      decor: project?.decor,
      // The picked stand, block or model is outlined on the plan, as the mast is marked by a ring.
      picked:
        selection.stand !== undefined
          ? { kind: 'stand' as const, index: selection.stand }
          : selection.building !== undefined
            ? { kind: 'building' as const, index: selection.building }
            : selection.decor !== undefined
              ? { kind: 'decor' as const, id: selection.decor }
              : undefined,
      room: project?.room,
      marking: project ? markingOf(project) : undefined,
      // A plane with its own underlay (a volleyball court on the floor of a hall) says so on the plan.
      planeMarking: grid?.marking ? { area: grid, marking: grid.marking } : undefined,
      shell: project?.shell,
      underlay: project?.underlay,
      ground: project ? edit.groundHeight(project) : 0,
      // Seventy tags would cover the pitch; the switch in the panel brings them back.
      labels: display.labels ?? (masts.length <= 12),
      selectedMast: selection.mast,
      selectedLum: selection.lum,
      // A lamp hung on a mast shares its point: the ring is drawn once, not six times.
      groups: groups.map((g) => ({
        id: g.id,
        color: g.color,
        points: [...new Map(g.lums.map((l) => [`${Math.round(l.pos[0] * 10)}:${Math.round(l.pos[1] * 10)}`, [l.pos[0], l.pos[1]] as [number, number]])).values()],
      })),
      selectedGroup: group,
      scaleMax,
      shadow,
      show: display,
    }),
    [project, fine, grid, values, masts, selection, groups, group, scaleMax, display, shadow],
  );

  const probe = (x: number, y: number) => {
    if (!project || !grid) return NaN;
    const z = grid.center[2];
    const sum = sources.reduce((total, s) => {
      const e = illuminanceFrom(s, x, y, z, [0, 0, 1]);
      return total + (e && blocker?.(s.x, s.y, s.z, x, y, z) ? 0 : e);
    }, 0);
    return sum * project.maintenance;
  };

  /** Puts a recommended design into the project as one undoable step. */
  const applyDesign = (next: Project, standard: string, norm?: CustomNorm) => {
    if (project) apply(() => next);
    else load(next);
    setStandardId(standard);
    if (norm) setCustom(norm);
    setGridId(mainGrid(next)?.id ?? '');
    setSelection({});
    setPlacing(false);
    setDisplay((d) => ({ ...d, scaleMax: null }));
    setTab('both');
    exposure.current = 0;
    setLoadCount((n) => n + 1);
    setDesigner(null);
    setError('');
    const power = next.lums.reduce((s, l) => s + l.power, 0) / 1000;
    setNotice(`Вариант применён: ${next.lums.length} ${plural(next.lums.length, 'прожектор', 'прожектора', 'прожекторов')}, ${fmt(power, 1)} кВт.`);
  };

  const place = (x: number, y: number) => {
    if (!project) return;
    const type = project.types.find((t) => t.id === newMast.typeId) ?? project.types[0];
    if (!type) return;
    // The mast is bound to the plane that is chosen now: it travels with that plane and goes with it.
    const added = edit.addMast(project, x, y, edit.groundHeight(project) + newMast.z, type, newMast.count, grid?.id);
    apply(() => added.project);
    setSelection({ mast: added.poleId });
    setPlacing(false);
  };

  const save = () => {
    if (!project) return;
    keep(project);
    // DIALux's numbers describe the file as it was, so an edited copy must not carry them.
    const copy = project === original ? project : { ...project, grids: project.grids.map(({ saved: _, ...g }) => g) };
    const data: Project = {
      ...copy,
      standard: standardId || undefined,
      custom: standardId === CUSTOM_ID ? custom : undefined,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.replace(/[\\/:*?"<>|]+/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  /** The drawing and the luminaire files DIALux imports: the only bridge between the two. */
  const toDialux = async () => {
    if (!project) return;
    const { dialuxPackage, downloadDialux } = await import('./export/dialux');
    const pkg = dialuxPackage(project);
    downloadDialux(pkg);
    setNotice(`Для DIALux: ${pkg.files.join(', ')} — в архиве «${pkg.fileName}», рядом README.txt с порядком импорта.`);
  };

  /** A plane out of the «Новая плоскость» window: sizes from the form, marking from its list. */
  const createPlane = (draft: PlaneDraft) => {
    if (!project) return;
    const made = addPlane(project, draft.shape, draft.name);
    const next = draft.marking ? updatePlane(made.project, made.grid.id, { marking: draft.marking }) : made.project;
    apply(() => next);
    setGridId(made.grid.id);
    setPlaneNew(null);
    setPanel('planes');
    setDisplay((d) => ({ ...d, scaleMax: null }));
    setNotice(`Плоскость «${draft.name}»: ${short(draft.shape.width)} × ${short(draft.shape.height)} м, ${made.grid.nx} × ${made.grid.ny} точек. Числа и разметку можно поправить в карточке «Плоскости».`);
  };

  /** Конструктор прислал готовый план площадки: мачты, прожекторы и норма уже в проекте. */
  const startPitchNow = (plan: PitchPlan) => {
    load(buildPitch(plan));
    focusPlan();
  };

  /** Конструктор прислал помещение: ряды светильников под потолком и норма. */
  const startRoomPlanNow = (plan: RoomPlan) => {
    load(buildRoom(plan));
    focusPlan();
  };

  const startPlan = (plan: SitePlan) =>
    guarded(plan.kind === 'pitch' ? 'Новая площадка' : 'Новое помещение', () =>
      plan.kind === 'pitch' ? startPitchNow(plan.pitch) : startRoomPlanNow(plan.room),
    );

  const startNewNow = (sportId = 'football') => {
    const sport = sportById(sportId) ?? SPORTS[0];
    // A pitch takes floodlights: when the open project was a room, its ceiling panels stay behind.
    const outdoor = project?.types.filter((t) => !t.id.startsWith('indoor-')) ?? [];
    const types = outdoor.length ? outdoor : TYPICAL.filter((t) => !t.id.startsWith('indoor-'));
    load({ ...edit.newProject(sport.length, sport.width, types), name: sport.name, sport: sport.id, marking: sport.id });
    focusPlan(); // an empty pitch is for placing masts
  };

  const startRoomNow = (room = DEFAULT_ROOM) => {
    // A room gets ceiling luminaires, not the floodlights of a pitch: keep the room's own types,
    // and start a brand-new room from the indoor models of the library.
    const fromRoom = project?.room ? project.types : [];
    const indoor = TYPICAL.filter((t) => t.id.startsWith('indoor-'));
    const types = fromRoom.length ? fromRoom : project?.types.filter((t) => t.id.startsWith('indoor-')) ?? [];
    load(roomProject(room, types.length ? types : indoor));
    focusPlan();
  };

  const startNew = (sportId = 'football') => guarded('Новая площадка', () => startNewNow(sportId));

  /** A ready-made object: its sizes, masts or ceiling luminaires, stands, surface and 3D model. */
  const createTemplate = (template: SiteTemplate, options: { behindStands?: boolean } = {}) =>
    guarded(`Создать «${template.name}»`, () => {
      load(buildTemplate(template, undefined, options));
      focusPlan();
      const model = template.model;
      if (!model) return;
      void (async () => {
        try {
          const response = await fetch(new URL(`models/${model.file}`, document.baseURI).href);
          if (!response.ok) {
            setNotice(
              `Модель «${model.name}» в этот набор не входит — объект создан без неё. Свою модель в формате glTF можно загрузить в карточке «3D-модели (glTF)».`,
            );
            return;
          }
          const stored = await saveModel(await response.arrayBuffer(), model.name);
          apply((p) => addDecor(p, { ...stored, scale: 1, licence: model.licence, credit: model.credit }).project);
        } catch (e) {
          setError(`Модель «${model.name}»: ${(e as Error).message}`);
        }
      })();
    });
  const startRoom = (room = DEFAULT_ROOM) => guarded('Новое помещение', () => startRoomNow(room));

  const reportResults = useMemo<GridResult[]>(() => {
    if (!report || !project) return [];
    return project.grids.map((g) => {
      const v = withIndirect(planeValues(project, g), indirect);
      const r = raster(project, g, false, indirect);
      return {
        id: g.id,
        values: v,
        stats: gridStats(project, planeValues(project, g)),
        scene: {
          ...scene,
          raster: r,
          grid: { grid: g, values: v },
          // Each sheet of the report shows the underlay of its own plane.
          planeMarking: g.marking ? { area: g, marking: g.marking } : undefined,
          scaleMax: display.scaleMax ?? niceScale(stats(r.values).max),
        },
      };
    });
  }, [report, project, scene, display.scaleMax, indirect]);
  const reportGlare = useMemo(
    () => (report && project ? glare ?? projectGlare(project, reflectance) : null),
    [report, project, reflectance],
  );

  const fileChooser = (
    <input
      ref={fileInput}
      type="file"
      accept=".dlx,.json,.ies,.ldt,.dxf"
      multiple
      hidden
      onChange={async (e) => {
        if (e.target.files) {
          const files = e.target.files;
          guarded('Открыть файл', () => void openFileList(files));
        }
        e.target.value = '';
      }}
    />
  );
  /** Brings the plan forward: in the working window it is already there, so nothing moves. */
  const focusPlan = () => setTab((t) => (t === 'both' ? t : 'plan'));

  /** Dragging the border between the plan and the 3D picture: the share is kept while the app runs. */
  const startSplit = (event: React.PointerEvent<HTMLDivElement>) => {
    const holder = event.currentTarget.parentElement;
    if (!holder) return;
    const rect = holder.getBoundingClientRect();
    const move = (e: PointerEvent) => {
      const share = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setSplit(Math.min(78, Math.max(22, share)));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    event.preventDefault();
  };

  const drop = {
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const files = e.dataTransfer.files;
      guarded('Открыть файл', () => void openFileList(files));
    },
  };

  return (
    <div className="app" {...drop}>
      {fileChooser}
      <header className="topbar">
        <div className="app-menu">
          <button className={menu ? 'app-btn on' : 'app-btn'} onClick={() => setMenu((v) => !v)} aria-expanded={menu} title="Меню">
            <Menu size={16} /> <span className="wide-only">Меню</span>
          </button>
          {menu && (
            <div className="drop" role="menu">
              <button role="menuitem" onClick={() => { setMenu(false); fileInput.current?.click(); }}>Открыть файл…</button>
              <button role="menuitem" onClick={() => { setMenu(false); save(); }} disabled={!project}>Скачать .json</button>
              <button role="menuitem" onClick={() => { setMenu(false); void share(); }} disabled={!project}>Ссылка на проект</button>
              <button role="menuitem" onClick={() => { setMenu(false); void toDialux(); }} disabled={!project} title="План .dxf и светильники .ies в архиве: их DIALux импортирует">
                Для DIALux: план .dxf + IES
              </button>
              <hr />
              <button role="menuitem" onClick={() => { setMenu(false); setPane('tools'); setPaneOpen(true); }}>Все инструменты</button>
              <button role="menuitem" onClick={() => { setMenu(false); setPane('project'); setPaneOpen(true); }}>Проект и нормы</button>
              <button role="menuitem" onClick={() => { setMenu(false); setPane('docs'); setPaneOpen(true); }}>Документы</button>
              <hr />
              <button role="menuitem" onClick={() => { setMenu(false); setDesigner({}); }} disabled={!project || !!project.room}>Подобрать освещение</button>
              <button role="menuitem" onClick={() => { setMenu(false); setReport(true); }} disabled={!project}>Отчёт</button>
            </div>
          )}
        </div>
        <button className="icon app-btn" onClick={goHome} title="На главную: проекты и примеры" aria-label="На главную" disabled={!project}>
          <Home size={16} />
        </button>
        {project ? (
          <div className="doc-tab" title={project === original ? 'Проект совпадает с сохранённым файлом' : 'Есть несохранённые правки'}>
            <FileText size={14} />
            <span>{project.name}</span>
            {project !== original && <i className="unsaved" aria-label="Не сохранено" />}
            <button className="icon ghost tab-close" onClick={goHome} aria-label="Закрыть документ" title="Закрыть документ">
              <X size={13} />
            </button>
          </div>
        ) : (
          <span className="doc-empty">Новый документ</span>
        )}
        <span className="topbar-grow" />
        {project && (
          <>
            <button className="icon app-btn" onClick={save} title="Скачать проект в файл .json" aria-label="Скачать .json">
              <Save size={16} />
            </button>
            <button className="app-btn" onClick={() => setReport(true)} disabled={!project.grids.length} title="Листы отчёта">
              <FileText size={15} /> Отчёт
            </button>
          </>
        )}
        {!project?.room && (
          <button className="primary app-btn" onClick={() => setDesigner({})} title="Подобрать освещение под норму">
            <WandSparkles size={15} /> <span className="wide-only">Подобрать</span>
          </button>
        )}
        <div className="create">
          <button className="app-btn create-btn" onClick={() => setCreateMenu((v) => !v)} aria-expanded={createMenu} title="Создать проект">
            <Plus size={15} /> Создать
          </button>
          {createMenu && (
            <div className="drop right" role="menu">
              <button role="menuitem" onClick={() => { setCreateMenu(false); startNew(project?.sport ?? 'football'); }}>Новая площадка</button>
              <button role="menuitem" onClick={() => { setCreateMenu(false); startRoom(project?.room ?? DEFAULT_ROOM); }}>Помещение</button>
              <hr />
              <button role="menuitem" onClick={() => { setCreateMenu(false); fileInput.current?.click(); }}>Из файла .dlx…</button>
            </div>
          )}
        </div>
      </header>
      {error && (
        <div className="error" role="alert">
          <TriangleAlert size={16} />
          <span>{error}</span>
          <button className="icon ghost" onClick={() => setError('')} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div className="notice" role="status">
          <CircleCheck size={16} />
          <span>{notice}</span>
          {!!doc?.past.length && (
            <button
              onClick={() => {
                undo();
                setNotice('');
              }}
            >
              <Undo2 size={14} /> Отменить
            </button>
          )}
          <button className="icon ghost" onClick={() => setNotice('')} aria-label="Закрыть">
            <X size={15} />
          </button>
        </div>
      )}

      {ask && (
        <div className="ask-back" role="dialog" aria-modal="true" aria-label={ask.title} onClick={() => setAsk(null)}>
          <div className="ask" onClick={(e) => e.stopPropagation()}>
            <h3>{ask.title}</h3>
            <p>{ask.text}</p>
            <div className="row">
              <button onClick={() => setAsk(null)}>Отмена</button>
              <button
                className="primary"
                onClick={() => {
                  const run = ask.run;
                  setAsk(null);
                  run();
                }}
              >
                Продолжить
              </button>
            </div>
          </div>
        </div>
      )}

      {!project ? (
        <Welcome
          examples={examples}
          onDesign={() => setDesigner({})}
          onOpen={() => fileInput.current?.click()}
          onCreate={startPlan}
          onDemo={openDemo}
          onExample={openExample}
          library={library}
          onOpenSaved={(entry) => guarded(`Открыть «${entry.name}»`, () => openSaved(entry))}
          onForget={forget}
        />
      ) : (
        <main className={paneOpen ? undefined : 'no-pane'}>
          {paneOpen && (
            <aside className="left pane-side">
              {pane === 'project' ? (
                <section className="pane">
                  <header className="pane-head">
                    <h2>Проект</h2>
                    <button className="icon ghost" onClick={() => setPaneOpen(false)} aria-label="Скрыть панель" title="Скрыть панель">
                      <X size={15} />
                    </button>
                  </header>
    <ProjectPanel
                  project={project}
                  grid={grid}
                  results={results}
                  dialux={originalGrid?.saved ? stats(originalGrid.saved) : undefined}
                  modified={project !== original}
                  scaleMax={scaleMax}
                  onGrid={setGridId}
                  standard={standardId}
                  onStandard={chooseStandard}
                  custom={custom}
                  onCustom={setCustom}
                  figures={figures}
                  glare={glare}
                  reflectance={reflectance}
                  onReflectance={setReflectance}
                  onDesign={() => setDesigner({})}
                  apply={apply}
                  onMaintenance={(maintenance) => apply((p) => ({ ...p, maintenance }))}
                  display={display}
                  onDisplay={setDisplay}
                />
                </section>
              ) : pane === 'tools' ? (
                <ToolsPanel
                  examples={examples}
                  library={library}
                  hasProject={!!project}
                  onClose={() => setPaneOpen(false)}
                  onOpenFile={() => fileInput.current?.click()}
                  onOpenExample={(name) => void openExample(name)}
                  onOpenSaved={(entry) => guarded(`Открыть «${entry.name}»`, () => openSaved(entry))}
                  onNew={() => startNew(project?.sport ?? 'football')}
                  onRoom={() => startRoom(project?.room ?? DEFAULT_ROOM)}
                  onDesign={() => setDesigner({})}
                  onSave={save}
                  onShare={() => void share()}
                  onDialux={() => void toDialux()}
                  onReport={() => setReport(true)}
                />
              ) : (
                <DocsPanel
                  hasProject={!!project}
                  onClose={() => setPaneOpen(false)}
                  onReport={() => setReport(true)}
                  onSave={save}
                  onShare={() => void share()}
                />
              )}
            </aside>
          )}
          <div className="center">
            <nav className="catbar">
              <div className="cats">
                {(
                  [
                    ['tools', 'Все инструменты'],
                    ['project', 'Проект'],
                    ['docs', 'Документы'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={paneOpen && pane === id ? 'cat on' : 'cat'}
                    onClick={() => {
                      if (paneOpen && pane === id) setPaneOpen(false);
                      else {
                        setPane(id);
                        setPaneOpen(true);
                      }
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="catbar-grow" />
              {summary && (
                <div className={summary.failed ? 'sheet-summary bad' : 'sheet-summary'} title={summary.hint}>
                  {summary.failed ? <CircleX size={14} /> : <CircleCheck size={14} />}
                  <b>{summary.text}</b>
                  {summary.items.map((c) => (
                    <span key={c.id} className={c.ok === false ? 'miss' : undefined}>
                      {c.label.replace(', лк', '')}: <b>{c.value}</b>
                    </span>
                  ))}
                </div>
              )}
              <span className="catbar-label">Вид</span>
              <div className="segmented pages">
                {PAGES.map(([id, label, Icon]) => (
                  <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
              <div className="pager">
                <span className="pager-sep" />
                <button className="icon" onClick={undo} disabled={!doc?.past.length} title="Отменить (Ctrl+Z)" aria-label="Отменить">
                  <Undo2 size={15} />
                </button>
                <button className="icon" onClick={redo} disabled={!doc?.future.length} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">
                  <Redo2 size={15} />
                </button>
              </div>
            </nav>
            <div className="stage">
              <div className="rail" role="toolbar" aria-label="Инструменты листа">
                <button
                  className={!placing && !drawingPlane ? 'on' : ''}
                  onClick={() => {
                    setPlacing(false);
                    setDrawingPlane(false);
                  }}
                  title="Выбор и перетаскивание"
                  aria-label="Выбор"
                >
                  <MousePointer2 size={16} />
                </button>
                <button
                  className={placing ? 'on' : ''}
                  onClick={() => {
                    setPlacing(true);
                    setDrawingPlane(false);
                    focusPlan();
                  }}
                  title={project?.room ? 'Поставить светильник на плане' : 'Поставить мачту на плане'}
                  aria-label={project?.room ? 'Светильник на плане' : 'Мачта на плане'}
                >
                  <MapPin size={16} />
                </button>
                <button
                  className={drawingPlane ? 'on' : ''}
                  onClick={() => {
                    setDrawingPlane((v) => !v);
                    setPlacing(false);
                    focusPlan();
                  }}
                  title="Нарисовать плоскость: потяните мышью по плану от угла к углу"
                  aria-label="Плоскость на плане"
                >
                  <Square size={16} />
                </button>
                <button
                  className={linked ? 'on' : ''}
                  onClick={() => linkMasts(!linked)}
                  aria-pressed={linked}
                  title={
                    linked
                      ? 'Мачты двигаются вместе: включено. Тяните любую — едут все, прицелы остаются на местах. Нажмите, чтобы двигать по одной'
                      : 'Двигать все мачты вместе: включите, чтобы сдвигать расстановку целиком, не теряя прицелов'
                  }
                  aria-label="Двигать мачты вместе"
                >
                  <Link2 size={16} />
                </button>
                <span className="rail-sep" />
                <button onClick={() => changeZoom(Math.min(200, zoom + 25))} title="Крупнее" aria-label="Крупнее">
                  <Plus size={16} />
                </button>
                <button onClick={() => changeZoom(Math.max(50, zoom - 25))} title="Мельче" aria-label="Мельче">
                  <Minus size={16} />
                </button>
                <button onClick={() => changeZoom(100)} title="Вписать лист в окно" aria-label="Вписать в окно">
                  <Maximize2 size={15} />
                </button>
              </div>
              <div
                className={tab === 'both' ? 'desk split' : 'desk'}
                ref={stageRef}
                style={tab === 'both' ? { gridTemplateColumns: `${split}% 7px minmax(0, 1fr)` } : undefined}
              >
                {(tab === 'plan' || tab === 'both') && (
                  <div className="paper-hold">
                    <div className={tab === 'both' ? 'paper fill' : 'paper'} style={tab === 'both' ? undefined : {
                      width: Math.max(160, sheetBox.w - 24) * (zoom / 100),
                      height: Math.max(160, sheetBox.h - 24) * (zoom / 100),
                    }}>
                <PlanView
                  scene={scene}
                  fitKey={`${loadCount}:${tab === 'both' ? `both${Math.round(split / 5)}` : 'one'}`}
                  placing={placing}
                  drawing={drawingPlane}
                  onDrawPlane={(corners) => {
                    // The rectangle is measured already; the window asks for the rest — its name,
                    // its height and which game is drawn on it — as DIALux does when a face is added.
                    setDrawingPlane(false);
                    setPlaneNew({ corners });
                  }}
                  onResizePlane={(id, shape) => amend((p) => updatePlane(p, id, shape))}
                  onMovePlane={(id, x, y) => amend((p) => movePlane(p, id, x, y))}
                  onNudgePlane={(id, dx, dy) =>
                    apply((p) => {
                      const plane = planeOf(p, id);
                      return plane ? movePlane(p, id, plane.center[0] + dx, plane.center[1] + dy) : p;
                    })
                  }
                  onSelectPlane={(id) => {
                    setGridId(id);
                    setSelection({ plane: id });
                    setPanel('planes');
                  }}
                  onPickObject={(hit) =>
                    pickObject(
                      hit.kind === 'decor'
                        ? { kind: 'decor', id: hit.id }
                        : { kind: hit.kind, id: hit.index },
                    )
                  }
                  onPlace={place}
                  onSelect={(mast, lum) => {
                    setSelection({ mast, lum });
                    // The right panel follows the pick: what is selected is what is being tuned.
                    setPanel('lum');
                  }}
                  onDragStart={(kind) => {
                    checkpoint();
                    setDragging(kind);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onDragAim={(lum, x, y) => amend((p) => edit.aimLum(p, lum, x, y))}
                  onDragMast={(mast, x, y) => amend((p) => edit.moveMast(p, mast, { x, y }))}
                  linked={linked}
                  onDragMasts={(to) => amend((p) => edit.moveMasts(p, to))}
                  onNudge={(kind, id, dx, dy) =>
                    apply((p) => {
                      if (kind === 'mast') {
                        const all = edit.masts(p);
                        const m = all.find((mm) => mm.id === id);
                        if (!m) return p;
                        // Arrows obey the same switch as the mouse: the layout moves as one.
                        if (linked && all.length > 1) {
                          return edit.moveMasts(p, all.map((mm) => ({ id: mm.id, x: mm.x + dx, y: mm.y + dy })));
                        }
                        return edit.moveMast(p, id, { x: m.x + dx, y: m.y + dy });
                      }
                      const l = p.lums.find((x) => x.id === id);
                      const target = l && aimPoint(l.pos, l.rot, edit.groundHeight(p));
                      return target ? edit.aimLum(p, id, target[0] + dx, target[1] + dy) : p;
                    })
                  }
                  probe={probe}
                />
              {!project.lums.length && !placing && (
                <div className="plan-empty">
                  <b>{project.room ? 'Пока ни одного светильника' : 'Пока ни одной мачты'}</b>
                  <p>
                    {project.room
                      ? 'Поставьте первый светильник на плане — он повиснет под потолком. Или нажмите «Подобрать»: программа расставит ряды.'
                      : 'Мачта — это столб со светильниками: щёлкните по полю, и они встанут туда. Или нажмите «Подобрать»: программа расставит мачты сама.'}
                  </p>
                  <div className="plan-empty-actions">
                    <button className="primary" onClick={() => setPlacing(true)}>
                      <MapPin size={15} /> {project.room ? 'Поставить светильник' : 'Поставить мачту'}
                    </button>
                    <button onClick={() => setDesigner({})}>
                      <WandSparkles size={15} /> Подобрать
                    </button>
                  </div>
                </div>
              )}
                    </div>
                  </div>
                )}
                {tab === 'both' && (
                  <div
                    className="split-bar"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Граница плана и 3D"
                    title="Потяните: шире план или шире 3D. Двойной щелчок — поровну"
                    onPointerDown={startSplit}
                    onDoubleClick={() => setSplit(55)}
                  />
                )}
                {(tab === '3d' || tab === 'both') && (
                  <div className="paper-hold">
                    <div className={tab === 'both' ? 'paper fill' : 'paper'} style={tab === 'both' ? undefined : {
                      width: Math.max(160, sheetBox.w - 24) * (zoom / 100),
                      height: Math.max(160, sheetBox.h - 24) * (zoom / 100),
                    }}>
                <Suspense fallback={<p className="muted pad">Загрузка 3D…</p>}>
                  <View3D
                    key={loadCount}
                    exposure={original?.lums.length ? exposure : undefined}
                    project={project}
                    grid={grid}
                    scaleMax={scaleMax}
                    aims={display.aims}
                    labels={display.labels ?? project.lums.length <= 12}
                    grLimit={standardFor(standardId, custom)?.gr ?? 50}
                    selectedMast={selection.mast}
                    selectedLum={selection.lum}
                    onPick={pickObject}
                    selected={marked}
                    stats={figures?.eh}
                  />
                </Suspense>
                    </div>
                  </div>
                )}
                {tab === 'table' && grid && values && (
                  <div className="paper-hold">
                    <div className="paper" style={{
                      width: Math.max(160, sheetBox.w - 24) * (zoom / 100),
                      height: Math.max(160, sheetBox.h - 24) * (zoom / 100),
                    }}>
                <div className="table-scroll">
                  <div className="table-top">
                    <p className="table-caption muted">
                      {grid.name} — {diff && originalGrid?.saved ? 'разница с расчётом DIALux' : 'горизонтальная освещённость'}, лк
                    </p>
                    {originalGrid?.saved && (
                      <label className="check">
                        <input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} />
                        разница с DIALux, лк
                      </label>
                    )}
                  </div>
                  <ValuesTable grid={grid} values={values} scaleMax={scaleMax} reference={diff ? originalGrid?.saved : undefined} />
                </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <aside className="right">
            <div className="right-tabs" role="tablist" aria-label="Панели справа">
              {PANELS.map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={panel === id}
                  className={panel === id ? 'on' : ''}
                  onClick={() => setPanel(id)}
                  title={
                    id === 'lum'
                      ? project.room
                        ? 'Новый светильник, список и данные выбранного'
                        : 'Новая мачта, список мачт и прожектор'
                      : id === 'groups'
                        ? 'Группы светильников: разбить схему, разложить фигурой, навести лучи'
                        : id === 'planes'
                          ? 'Расчётные плоскости: где и на какой высоте считать'
                          : id === 'templates'
                            ? 'Готовые объекты: школьный стадион, зал, коробка'
                            : '3D-модели: что уже загружено в браузер'
                  }
                >
                  {id === 'lum' ? (project.room ? 'Светильники' : 'Мачты') : label}
                </button>
              ))}
            </div>
            <div className="right-body">
            {panel === 'lum' && (
            <Inspector
              project={project}
              selectedMast={selection.mast}
              selectedLum={selection.lum}
              onSelect={(mast, lum) => {
                setSelection({ mast, lum });
                setPanel('lum');
                // Picking a mast also picks its group, so the panel is ready to tune that part.
                if (mast !== undefined) setGroup(project?.lums.find((l) => l.poleId === mast)?.group);
              }}
              apply={apply}
              placing={placing}
              onPlacing={(v) => {
                setPlacing(v);
                if (v) focusPlan();
              }}
              newMast={newMast}
              onNewMast={setNewMast}
              onImport={() => fileInput.current?.click()}
            />
            )}
            {panel === 'planes' && (
            <PlaneCard
              project={project}
              selected={grid?.id}
              onSelect={(id) => {
                setGridId(id);
                focusPlan();
              }}
              apply={apply}
              results={results}
              drawing={drawingPlane}
              onDrawing={(v) => {
                setDrawingPlane(v);
                if (v) {
                  setPlacing(false);
                  focusPlan();
                }
              }}
              onNew={() => setPlaneNew({})}
            />
            )}
            {panel === 'tree' && (
              <TreeCard
                project={project!}
                selection={selection}
                gridId={gridId}
                results={results ?? new Map()}
                onPickMast={(mast) => {
                  setSelection({ mast });
                  setPanel('lum');
                }}
                onPickPlane={(id) => {
                  setGridId(id);
                  setSelection({ plane: id });
                  setPanel('planes');
                }}
                onPickStand={(index) => pickObject({ kind: 'stand', id: index })}
                onPickBuilding={(index) => pickObject({ kind: 'building', id: index })}
                onPickDecor={(id) => pickObject({ kind: 'decor', id })}
              />
            )}
            {panel === 'groups' && (
              <GroupCard
                project={project}
                selected={group}
                onSelect={(id) => {
                  setGroup(id);
                  setPanel('groups');
                }}
                apply={apply}
              />
            )}
            {panel === 'templates' && <TemplateCard project={project} apply={apply} onCreate={createTemplate} />}
            {panel === 'models' && <ModelCard project={project} apply={apply} />}
            </div>
          </aside>
        </main>
      )}
      {project && (
        <footer className="statusbar">
          <i
            className={project === original ? 'state ok' : 'state'}
            title="Работа автосохраняется в браузере. В файл — кнопкой «Скачать .json» в шапке"
          />
          <span title="Работа автосохраняется в браузере. Файл .json обновляется кнопкой «Скачать .json» в шапке">
            {project === original ? 'Файл .json: без изменений' : 'Файл .json: есть правки'}
          </span>
          <span className="sep">·</span>
          <span>Вид: {PAGES[pageIndex][1]}</span>
          <span className="sep">·</span>
          <span className="muted">
            {project.room ? 'помещение' : 'площадка'} {project.lums.length ? `· ${project.lums.length} св.` : '· без светильников'}
          </span>
          {(tab === 'plan' || tab === 'both') && (
            <span className="status-hint muted">
              колесо — масштаб · {project.room ? 'тяните светильники' : 'тяните мачты и прицелы'}
            </span>
          )}
          <span className="grow" />
          <span className="version" title={buildTitle}>
            {VERSION}
          </span>
          <div className="zoom-cluster">
            <button className="icon" aria-label="Уменьшить масштаб" title="Уменьшить масштаб" onClick={() => changeZoom(Math.max(50, zoom - 25))}>
              <Minus size={13} />
            </button>
            <button className="pct" title="По размеру окна" onClick={() => changeZoom(100)}>
              {zoom} %
            </button>
            <button className="icon" aria-label="Увеличить масштаб" title="Увеличить масштаб" onClick={() => changeZoom(Math.min(200, zoom + 25))}>
              <Plus size={13} />
            </button>
          </div>
        </footer>
      )}
      {planeNew && project && (
        <PlaneDialog project={project} corners={planeNew.corners} onClose={() => setPlaneNew(null)} onCreate={createPlane} />
      )}
      {report && project && (
        <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Отчёт">
          <Suspense fallback={<p className="muted pad">Готовлю отчёт…</p>}>
            <Report
              project={project}
              results={reportResults}
              standard={standardId}
              glare={reportGlare}
              unchanged={project === original}
              onClose={() => setReport(false)}
              onTitles={(titles) => apply((p) => ({ ...p, titles }))}
            />
          </Suspense>
        </div>
      )}
      {designer && (
        <Suspense fallback={null}>
          <Designer
            project={project}
            drawingFile={designer.file}
            standard={standardId}
            custom={custom}
            reflectance={reflectance}
            readTypes={readTypes}
            onClose={() => setDesigner(null)}
            onApply={applyDesign}
          />
        </Suspense>
      )}
    </div>
  );
}
