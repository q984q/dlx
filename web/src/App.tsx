import { Box, ChevronLeft, ChevronRight, CircleCheck, FilePlus2, FileText, FolderOpen, Link2, Map as MapIcon, Minus, Plus, Redo2, Save, Table2, TriangleAlert, Undo2, WandSparkles, X } from 'lucide-react';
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
import { Inspector } from './components/Inspector';
import { Logo } from './components/Logo';
import { ModelCard } from './components/ModelCard';
import { TemplateCard } from './components/TemplateCard';
import { buildTemplate, type SiteTemplate } from './design/templates';
import { saveModel } from './render3d/modelStore';
import { addDecor } from './project/decor';
import { PlanView } from './components/PlanView';
import { ProjectPanel, type Display } from './components/ProjectPanel';
import type { GridResult } from './components/Report';
import { ValuesTable } from './components/ValuesTable';
import { Welcome } from './components/Welcome';
import { parseDlx } from './dlx/parseDlx';
import type { CustomNorm, Grid, LumType, Project } from './model';
import { parseIes } from './photometry/ies';
import { parseLdt } from './photometry/ldt';
import * as edit from './project/edit';
import { fieldOf } from './project/frame';
import { DEFAULT_ROOM, roomProject } from './project/room';
import { keepProject, projectFromLibrary, readLibrary, type SavedProject } from './project/library';
import { TYPICAL } from './design/library';
import { projectFromLink, shareLink } from './project/share';
import { fmt, niceScale, plural } from './render/colormap';
import type { PlanScene } from './render/drawPlan';

/** Where the editor keeps the project between reloads. */
const AUTOSAVE = 'svet-pole:autosave';

const PAGES = [
  ['3d', '3D', Box],
  ['plan', 'План', MapIcon],
  ['table', 'Таблица', Table2],
] as const;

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
  const [selection, setSelection] = useState<{ mast?: number; lum?: number }>({});
  const [gridId, setGridId] = useState('');
  const [tab, setTab] = useState<'plan' | '3d' | 'table'>('3d');
  const [display, setDisplay] = useState<Display>({ heat: true, isolines: true, values: false, aims: false, shadows: false, labels: null, scaleMax: null });
  const [standardId, setStandardId] = useState('');
  const [custom, setCustom] = useState<CustomNorm>(DEFAULT_CUSTOM);
  const [reflectance, setReflectance] = useState(0.2);
  const [glareState, setGlare] = useState<{ of: Project; reflectance: number; result: GlareSurvey | null } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [dragging, setDragging] = useState<'mast' | 'aim' | null>(null);
  const [designer, setDesigner] = useState<{ file?: File } | null>(null);
  const [notice, setNotice] = useState('');
  const [newMast, setNewMast] = useState({ z: 18, count: 6, typeId: '' });
  const [report, setReport] = useState(false);
  const [diff, setDiff] = useState(false);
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
  const turnPage = (step: number) => {
    const next = PAGES[pageIndex + step];
    if (next) setTab(next[0]);
  };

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

  const apply = useCallback((fn: (p: Project) => Project) => {
    // A new change throws the undone steps away, as every editor does.
    setDoc((d) => d && { past: [...d.past.slice(-99), d.now], now: fn(d.now), future: [] });
  }, []);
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
        else if (/\.(dxf|dwg)$/i.test(name)) drawing = new File([blob], name);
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
    fetch('examples/index.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((list) => Array.isArray(list) && setExamples(list))
      .catch(() => setError('Список примеров не загрузился — откройте файл .dlx или .json кнопкой «Открыть».'));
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
      if (e.key === 'Escape') setPlacing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, designer]);

  const grid = project?.grids.find((g) => g.id === gridId) ?? project?.grids[0];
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
    () => (project && grid ? raster(project, grid, dragging === 'mast', indirect) : undefined),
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

  const originalGrid = original?.grids.find((g) => g.id === grid?.id);
  const scaleMax = display.scaleMax ?? niceScale(fine ? stats(fine.values).max : 100);
  const masts = useMemo(() => (project ? edit.masts(project) : []), [project]);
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
      masts,
      stands: project?.stands,
      buildings: project?.buildings,
      room: project?.room,
      shell: project?.shell,
      underlay: project?.underlay,
      ground: project ? edit.groundHeight(project) : 0,
      // Seventy tags would cover the pitch; the switch in the panel brings them back.
      labels: display.labels ?? (masts.length <= 12),
      selectedMast: selection.mast,
      selectedLum: selection.lum,
      scaleMax,
      shadow,
      show: display,
    }),
    [project, fine, grid, values, masts, selection, scaleMax, display, shadow],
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
    setTab('3d');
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
    const added = edit.addMast(project, x, y, edit.groundHeight(project) + newMast.z, type, newMast.count);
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

  const startNewNow = (sportId = 'football') => {
    const sport = sportById(sportId) ?? SPORTS[0];
    // A pitch takes floodlights: when the open project was a room, its ceiling panels stay behind.
    const outdoor = project?.types.filter((t) => !t.id.startsWith('indoor-')) ?? [];
    const types = outdoor.length ? outdoor : TYPICAL.filter((t) => !t.id.startsWith('indoor-'));
    load({ ...edit.newProject(sport.length, sport.width, types), name: sport.name, sport: sport.id });
    setTab('plan'); // an empty pitch is for placing masts
  };

  const startRoomNow = (room = DEFAULT_ROOM) => {
    // A room gets ceiling luminaires, not the floodlights of a pitch: keep the room's own types,
    // and start a brand-new room from the indoor models of the library.
    const fromRoom = project?.room ? project.types : [];
    const indoor = TYPICAL.filter((t) => t.id.startsWith('indoor-'));
    const types = fromRoom.length ? fromRoom : project?.types.filter((t) => t.id.startsWith('indoor-')) ?? [];
    load(roomProject(room, types.length ? types : indoor));
    setTab('plan');
  };

  const startNew = (sportId = 'football') => guarded('Новая площадка', () => startNewNow(sportId));

  /** A ready-made object: its sizes, masts or ceiling luminaires, stands, surface and 3D model. */
  const createTemplate = (template: SiteTemplate, options: { behindStands?: boolean } = {}) =>
    guarded(`Создать «${template.name}»`, () => {
      load(buildTemplate(template, undefined, options));
      setTab('plan');
      const model = template.model;
      if (!model) return;
      void (async () => {
        try {
          const response = await fetch(new URL(`models/${model.file}`, document.baseURI).href);
          if (!response.ok) {
            setNotice(`Модель «${model.name}» не входит в поставку: скачайте набор командой node web/scripts/models.mjs fetch vinish`);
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
        scene: { ...scene, raster: r, grid: { grid: g, values: v }, scaleMax: display.scaleMax ?? niceScale(stats(r.values).max) },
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
      accept=".dlx,.json,.ies,.ldt,.dxf,.dwg"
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
  const drop = {
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const files = e.dataTransfer.files;
      guarded('Открыть файл', () => void openFileList(files));
    },
  };

  if (report && project) {
    return (
      <Suspense fallback={<p className="muted pad">Готовлю отчёт…</p>}>
        <Report
          project={project}
          results={reportResults}
          standard={standardId}
          glare={reportGlare}
          unchanged={project === original}
          onClose={() => setReport(false)}
        />
      </Suspense>
    );
  }

  return (
    <div className="app" {...drop}>
      {fileChooser}
      <header className="topbar">
        <div className="brand">
          <Logo />
          <div>
            <h1>Свет поля</h1>
            <span>освещение площадок и помещений</span>
          </div>
        </div>
        {project && (
          <div className="doc-tab" title={project === original ? 'Проект совпадает с сохранённым файлом' : 'Есть несохранённые правки'}>
            <FileText size={14} />
            <span>{project.name}</span>
            {project !== original && <i className="unsaved" aria-label="Не сохранено" />}
          </div>
        )}
        <div className="actions">
          {!project?.room && (
            <button className="primary recommend" onClick={() => setDesigner({})}>
              <WandSparkles size={16} /> Подобрать освещение
            </button>
          )}
          <span className="divider" />
          <button onClick={() => fileInput.current?.click()} title="Открыть файл">
            <FolderOpen size={16} /> <span className="wide-only">Открыть</span>
          </button>
          {(examples.length > 0 || library.length > 0) && (
            <select
              value=""
              onChange={(e) => {
                const value = e.target.value;
                if (!value) return;
                if (value.startsWith('lib:')) {
                  const entry = library.find((p) => `lib:${p.id}` === value);
                  if (entry) guarded(`Открыть «${entry.name}»`, () => openSaved(entry));
                } else {
                  void openExample(value);
                }
              }}
              aria-label="Открыть из списка"
            >
              <option value="">Открыть из списка…</option>
              {library.length > 0 && (
                <optgroup label="Мои проекты (в браузере)">
                  {library.map((p) => (
                    <option key={p.id} value={`lib:${p.id}`}>
                      {p.name} · {new Date(p.at).toLocaleDateString('ru-RU')}
                    </option>
                  ))}
                </optgroup>
              )}
              {examples.length > 0 && (
                <optgroup label="Из репозитория">
                  {examples.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </optgroup>
              )}
            </select>
          )}
          <button onClick={() => startNew(project?.sport ?? 'football')} title="Новая площадка того же вида">
            <FilePlus2 size={16} /> <span className="wide-only">Новая площадка</span>
          </button>
          <button onClick={() => startRoom(project?.room ?? DEFAULT_ROOM)} title="Новое помещение">
            <Box size={16} /> <span className="wide-only">Помещение</span>
          </button>
          {project && (
            <>
              <span className="divider" />
              <button onClick={save} title="Сохранить проект в .json">
                <Save size={16} /> <span className="wide-only">Сохранить</span>
              </button>
              <button
                className="icon"
                title="Ссылка на проект: числа внутри ссылки, без сервера"
                aria-label="Скопировать ссылку"
                onClick={async () => {
                  const result = shareLink(project);
                  if (!result.url) {
                    setError(`Ссылку не сделать: ${result.reason}.`);
                    return;
                  }
                  try {
                    await navigator.clipboard.writeText(result.url);
                    setNotice(`Ссылка на проект скопирована (${Math.round(result.length / 1000)} тыс. символов). Правки в ней не обновляются — для работы пришлите файл.`);
                  } catch {
                    // Without the clipboard permission the link is shown in a field to copy by hand.
                    window.prompt('Скопируйте ссылку:', result.url);
                  }
                }}
              >
                <Link2 size={16} />
              </button>
              <button onClick={() => setReport(true)} disabled={!project.grids.length}>
                <FileText size={16} /> Отчёт
              </button>
            </>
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
          onNew={startNew}
          onRoom={() => startRoom()}
          onExample={openExample}
        />
      ) : (
        <main>
          <aside className="left">
            <ProjectPanel
              project={project}
              grid={grid}
              results={results}
              dialux={originalGrid?.saved ? stats(originalGrid.saved) : undefined}
              modified={project !== original}
              scaleMax={scaleMax}
              onGrid={setGridId}
              standard={standardId}
              onStandard={setStandardId}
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
          </aside>
          <div className="center">
            <nav className="toolbar">
              <div className="segmented pages">
                {PAGES.map(([id, label, Icon]) => (
                  <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
              {tab === 'table' && originalGrid?.saved && (
                <label className="check">
                  <input type="checkbox" checked={diff} onChange={(e) => setDiff(e.target.checked)} />
                  разница с DIALux, лк
                </label>
              )}
              {tab === 'plan' && (
                <span className="nav-hint">
                  Колесо — масштаб · {project?.room ? 'тяните светильники' : 'тяните мачты и крестики прицелов'}
                </span>
              )}
              <div className="pager">
                <button className="icon" onClick={undo} disabled={!doc?.past.length} title="Отменить (Ctrl+Z)" aria-label="Отменить">
                  <Undo2 size={15} />
                </button>
                <button className="icon" onClick={redo} disabled={!doc?.future.length} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">
                  <Redo2 size={15} />
                </button>
                <span className="pager-sep" />
                <button className="icon" onClick={() => turnPage(-1)} disabled={pageIndex <= 0} title="Предыдущая страница" aria-label="Предыдущая страница">
                  <ChevronLeft size={15} />
                </button>
                <span className="page-count">Стр. {pageIndex + 1} из {PAGES.length}</span>
                <button className="icon" onClick={() => turnPage(1)} disabled={pageIndex >= PAGES.length - 1} title="Следующая страница" aria-label="Следующая страница">
                  <ChevronRight size={15} />
                </button>
              </div>
            </nav>
            <div className="stage" ref={stageRef}>
              <div className="paper-hold">
                <div
                  className="paper"
                  style={{
                    width: Math.max(160, sheetBox.w - 24) * (zoom / 100),
                    height: Math.max(160, sheetBox.h - 24) * (zoom / 100),
                  }}
                >
              {tab === 'plan' && (
                <PlanView
                  scene={scene}
                  fitKey={`${loadCount}`}
                  placing={placing}
                  onPlace={place}
                  onSelect={(mast, lum) => setSelection({ mast, lum })}
                  onDragStart={(kind) => {
                    checkpoint();
                    setDragging(kind);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onDragAim={(lum, x, y) => amend((p) => edit.aimLum(p, lum, x, y))}
                  onDragMast={(mast, x, y) => amend((p) => edit.moveMast(p, mast, { x, y }))}
                  onNudge={(kind, id, dx, dy) =>
                    apply((p) => {
                      if (kind === 'mast') {
                        const m = edit.masts(p).find((mm) => mm.id === id);
                        return m ? edit.moveMast(p, id, { x: m.x + dx, y: m.y + dy }) : p;
                      }
                      const l = p.lums.find((x) => x.id === id);
                      const target = l && aimPoint(l.pos, l.rot, edit.groundHeight(p));
                      return target ? edit.aimLum(p, id, target[0] + dx, target[1] + dy) : p;
                    })
                  }
                  probe={probe}
                />
              )}
              {tab === '3d' && (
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
                  />
                </Suspense>
              )}
              {tab === 'table' && grid && values && (
                <div className="table-scroll">
                  <p className="table-caption muted">
                    {grid.name} — {diff && originalGrid?.saved ? 'разница с расчётом DIALux' : 'горизонтальная освещённость'}, лк
                  </p>
                  <ValuesTable grid={grid} values={values} scaleMax={scaleMax} reference={diff ? originalGrid?.saved : undefined} />
                </div>
              )}
                </div>
              </div>
            </div>
          </div>
          <aside className="right">
            <Inspector
              project={project}
              selectedMast={selection.mast}
              selectedLum={selection.lum}
              onSelect={(mast, lum) => setSelection({ mast, lum })}
              apply={apply}
              placing={placing}
              onPlacing={(v) => {
                setPlacing(v);
                if (v) setTab('plan');
              }}
              newMast={newMast}
              onNewMast={setNewMast}
              onImport={() => fileInput.current?.click()}
            />
            <TemplateCard project={project} apply={apply} onCreate={createTemplate} />
            <ModelCard project={project} apply={apply} />
          </aside>
        </main>
      )}
      {project && (
        <footer className="statusbar">
          <i className={project === original ? 'state ok' : 'state'} title={project === original ? 'Совпадает с сохранённым файлом' : 'Есть несохранённые правки'} />
          <span>{project === original ? 'Сохранено' : 'Есть правки'}</span>
          <span className="sep">·</span>
          <span>
            Стр. {pageIndex + 1} из {PAGES.length} — {PAGES[pageIndex][1]}
          </span>
          <span className="sep">·</span>
          <span className="muted">
            {project.room ? 'помещение' : 'площадка'} {project.lums.length ? `· ${project.lums.length} св.` : '· без светильников'}
          </span>
          <span className="grow" />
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
