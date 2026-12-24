/**
 * The lighting recommendation dialog: what to light, to which norm and with what, then the
 * calculated options to choose from.
 */
import { ArrowLeft, CircleCheck, CircleX, PencilRuler, TriangleAlert, Upload, WandSparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { beamAngle } from '../calc/beam';
import { checkStandard, describeStandard } from '../calc/check';
import { mainGrid, planeValues } from '../calc/planes';
import { CUSTOM_ID, DEFAULT_CUSTOM, standardFor } from '../calc/standards';
import { figuresFor } from '../calc/figures';
import type { DesignOption, DesignRequest } from '../design/design';
import { SPORTS } from '../calc/sports';
import { layouts, SCHEME_NAMES, type SchemeId } from '../design/layouts';
import { isTypical, lampsByFlux, TYPICAL } from '../design/library';
import type { WorkerMessage } from '../design/worker';
import { parseDxf, type Drawing } from '../drawing/dxf';
import { findPitches, footprints, underlay, type PitchCandidate } from '../drawing/findPitch';
import type { CustomNorm, LumType, Project } from '../model';
import { groundHeight, masts as mastsOf, newProject } from '../project/edit';
import { fieldOf, pitchFrame } from '../project/frame';
import { DEFAULT_STAND_FORM, formFrom, standsFrom, type StandForm } from '../project/stands';
import { fmt, niceScale, plural, short } from '../render/colormap';
import { drawPlan, fitView, type PlanScene } from '../render/drawPlan';
import CustomNormFields from './CustomNormFields';
import { NumberField } from './NumberField';
import StandEditor from './StandEditor';
import { StandardSelect } from './StandardSelect';
import './designer.css';

interface Props {
  /** The open project: its pitch, stands, masts and floodlights can be reused. */
  project: Project | null;
  /** A drawing opened in the app, to start from. */
  drawingFile?: File;
  standard: string;
  /** The figures of a custom norm, if that is what the project uses. */
  custom?: CustomNorm;
  reflectance: number;
  /** Reads IES / LDT files into luminaire types. */
  readTypes: (files: FileList) => Promise<{ types: LumType[]; error: string }>;
  onClose: () => void;
  onApply: (project: Project, standard: string, custom?: CustomNorm) => void;
}

type FieldSource = 'current' | 'size' | 'drawing';
type Phase = { step: 'setup' } | { step: 'running'; done: number; total: number; label: string } | { step: 'results'; options: DesignOption[] };

const PRESETS: [number, number, string][] = [
  [105, 68, 'большое поле'],
  [100, 64, ''],
  [90, 60, ''],
  [60, 40, 'мини'],
  [42, 22, 'мини'],
];

const lampCount = (n: number) => `${n} ${plural(n, 'прожектор', 'прожектора', 'прожекторов')}`;
const mastCount = (n: number) => `${n} ${plural(n, 'мачта', 'мачты', 'мачт')}`;
const unique = (values: number[]) => [...new Set(values)];
/** With more lamps than this from the project's own floodlights, stronger ones are offered too. */
const MANY = 200;

/** Small plan of a design with its illuminance in false colours, on a scale shared by all options. */
function Thumb({ project, scaleMax }: { project: Project; scaleMax: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const grid = mainGrid(project)!;
    const [nx, ny] = [72, 47];
    const values = planeValues(project, grid, 'h', nx, ny);
    const scene: PlanScene = {
      field: project.field,
      raster: { grid, nx, ny, values },
      masts: mastsOf(project),
      stands: project.stands,
      fence: project.fence,
      ground: groundHeight(project),
      scaleMax,
      show: { heat: true, isolines: false, values: false, aims: false },
      labels: false,
      legend: false,
    };
    const [w, h] = [el.clientWidth, el.clientHeight];
    const ratio = window.devicePixelRatio || 1;
    el.width = w * ratio;
    el.height = h * ratio;
    const ctx = el.getContext('2d')!;
    ctx.scale(ratio, ratio);
    drawPlan(ctx, w, h, fitView(scene, w, h, 10), scene);
  }, [project, scaleMax]);
  return <canvas ref={canvas} className="thumb" />;
}

/** The drawing with the recognised pitch outlined. */
function DrawingPreview({ lines, length, width }: { lines: number[]; length: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const [w, h] = [el.clientWidth, el.clientHeight];
    const ratio = window.devicePixelRatio || 1;
    el.width = w * ratio;
    el.height = h * ratio;
    const ctx = el.getContext('2d')!;
    ctx.scale(ratio, ratio);
    const scale = Math.min(w / (length * 1.5), h / (width * 1.5));
    const x = (v: number) => w / 2 + v * scale;
    const y = (v: number) => h / 2 - v * scale;
    ctx.fillStyle = 'rgba(46, 160, 90, 0.22)';
    ctx.fillRect(x(-length / 2), y(width / 2), length * scale, width * scale);
    ctx.strokeStyle = '#43d69b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x(-length / 2), y(width / 2), length * scale, width * scale);
    ctx.strokeStyle = 'rgba(226, 233, 248, 0.6)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let k = 0; k < lines.length; k += 4) {
      ctx.moveTo(x(lines[k]), y(lines[k + 1]));
      ctx.lineTo(x(lines[k + 2]), y(lines[k + 3]));
    }
    ctx.stroke();
  }, [lines, length, width]);
  return <canvas ref={canvas} className="drawing-preview" />;
}

const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <section className="step">
    <h3>
      <i>{n}</i>
      {title}
    </h3>
    {children}
  </section>
);

export default function Designer({ project, drawingFile, standard, custom, reflectance, readTypes, onClose, onApply }: Props) {
  const field = project ? fieldOf(project) : undefined;
  const frame = field ? pitchFrame(field) : undefined;
  const currentMasts = project && frame ? mastsOf(project) : [];
  const usedTypes = project?.types ?? [];
  const realTypes = usedTypes.filter((t) => !isTypical(t));

  const [source, setSource] = useState<FieldSource>(drawingFile ? 'drawing' : field ? 'current' : 'size');
  const [size, setSize] = useState({ length: 105, width: 68 });
  const [drawing, setDrawing] = useState<{ name: string; data: Drawing; found: PitchCandidate[] } | null>(null);
  const [chosen, setChosen] = useState(0);
  const [standardId, setStandardId] = useState(standard || 'en2');
  const [norm, setNorm] = useState<CustomNorm>(custom ?? project?.custom ?? DEFAULT_CUSTOM);
  // The project's own stands stay as they are until the user changes the form.
  const [keepStands, setKeepStands] = useState(!!project?.stands?.length);
  // No stands unless the project has them: a grandstand is a decision, not a default.
  const [form, setForm] = useState<StandForm>(
    () =>
      formFrom(project?.stands, field ? pitchFrame(field).length : undefined, field ? pitchFrame(field).width : undefined) ?? {
        ...DEFAULT_STAND_FORM,
        sides: [],
      },
  );
  const [scheme, setScheme] = useState<'auto' | SchemeId>('auto');
  const [fixedHeight, setFixedHeight] = useState<number | null>(null);
  // Masts placed by hand, in pitch coordinates; null until the user asks for them.
  const [ownMasts, setOwnMasts] = useState<{ u: number; v: number; h: number }[] | null>(null);
  const [maxTilt, setMaxTilt] = useState(65);
  const [extra, setExtra] = useState<LumType[]>([]);
  const [choice, setPicked] = useState<Set<string> | null>(null);
  const [phase, setPhase] = useState<Phase>({ step: 'setup' });
  const [base, setBase] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const worker = useRef<Worker | null>(null);
  const dxfInput = useRef<HTMLInputElement>(null);
  const typeInput = useRef<HTMLInputElement>(null);

  const types = [...realTypes, ...extra, ...TYPICAL];
  const std = standardFor(standardId, norm) ?? standardFor('en2', norm)!;
  const candidate = drawing?.found[chosen];
  const lines = useMemo(() => (drawing && candidate ? underlay(drawing.data, candidate) : []), [drawing, candidate]);
  const solids = useMemo(() => (drawing && candidate ? footprints(drawing.data, candidate) : []), [drawing, candidate]);
  const [blockHeight, setBlockHeight] = useState(0);
  const dims =
    source === 'current' && frame
      ? { length: frame.length, width: frame.width }
      : source === 'drawing' && candidate
        ? { length: Math.round(candidate.length * 10) / 10, width: Math.round(candidate.width * 10) / 10 }
        : size;
  const full = dims.length >= 60;
  /** How many of the project's own floodlights the pitch would take, judging by the best of them. */
  const ownNeeded = realTypes.length
    ? Math.round(Math.min(...realTypes.map((t) => lampsByFlux(std, dims.length * dims.width, t, project!.maintenance))))
    : 0;
  // Until the user ticks something: the project's own floodlights, joined by the typical ones when
  // they would not do, or the typical ones alone.
  const picked =
    choice ?? new Set([...realTypes, ...extra, ...(!realTypes.length || ownNeeded > MANY ? TYPICAL : [])].map((t) => t.id));
  const keepMasts = source === 'current' && currentMasts.length > 0;
  /** Where the masts go unless the user says otherwise: the project's own, or four corners. */
  const seedMasts = () => {
    if (project && frame && currentMasts.length) {
      const ground = groundHeight(project);
      return currentMasts.map((m) => {
        const [u, v] = frame.local(m.x, m.y);
        return { u: Math.round(u * 10) / 10, v: Math.round(v * 10) / 10, h: Math.round((m.z - ground) * 10) / 10 };
      });
    }
    const plan = layouts(dims.length, dims.width, [], undefined).find((l) => l.id === 'c4');
    return (plan?.masts ?? []).map((m) => ({ u: Math.round(m.u * 10) / 10, v: Math.round(m.v * 10) / 10, h: m.h }));
  };
  const activeScheme = scheme === 'current' && !keepMasts ? 'auto' : scheme;
  const standingProject = source === 'current' && project?.stands?.length ? project.stands : undefined;
  const useProjectStands = keepStands && !!standingProject;
  const stands = useProjectStands ? standingProject! : standsFrom(form, dims.length, dims.width);

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openDrawing = async (file: File) => {
    setError('');
    try {
      if (/\.dwg$/i.test(file.name)) throw new Error('Это DWG. Сохраните чертёж в формате DXF («Сохранить как» → DXF).');
      const data = parseDxf(new TextDecoder('windows-1251').decode(await file.arrayBuffer()));
      const found = findPitches(data);
      if (!found.length) {
        throw new Error('Футбольное поле в чертеже не найдено: его контур должен быть прямоугольником из линий. Можно задать размеры вручную.');
      }
      setDrawing({ name: file.name, data, found });
      setChosen(0);
    } catch (e) {
      setDrawing(null);
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (!drawingFile) return;
    stop();
    setPhase({ step: 'setup' });
    setSource('drawing');
    void openDrawing(drawingFile);
  }, [drawingFile]);

  const addTypes = async (files: FileList) => {
    const read = await readTypes(files);
    setExtra((list) => [...list, ...read.types]);
    setPicked(new Set([...picked, ...read.types.map((t) => t.id)]));
    setError(read.error);
  };

  /** The project the recommendation goes into. */
  const makeBase = (): Project => {
    let out: Project;
    if (source === 'current' && project) out = project;
    else {
      out = newProject(dims.length, dims.width, usedTypes);
      // A grid id of its own, so that nothing saved for the previous pitch is compared with it.
      const id = `g${Date.now().toString(36)}`;
      out = { ...out, grids: out.grids.map((g) => ({ ...g, id })), name: `Поле ${short(dims.length)} × ${short(dims.width)} м` };
      if (source === 'drawing' && drawing) {
        out = {
          ...out,
          name: drawing.name.replace(/\.dxf$/i, ''),
          source: drawing.name,
          underlay: lines,
          buildings: solids.map((b) => ({ ...b, h: blockHeight })),
        };
      }
    }
    return { ...out, stands };
  };

  const run = () => {
    const chosenTypes = types.filter((t) => picked.has(t.id));
    const next = makeBase();
    setBase(next);
    setError('');
    stop();
    const w = new Worker(new URL('../design/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      if (m.type === 'progress') setPhase({ step: 'running', done: m.done, total: m.total, label: m.label });
      else {
        stop();
        if (m.type === 'error') {
          setError(m.message);
          setPhase({ step: 'setup' });
        } else setPhase({ step: 'results', options: m.options });
      }
    };
    w.onerror = (e) => {
      stop();
      setError(e.message || 'Расчёт не запустился.');
      setPhase({ step: 'setup' });
    };
    const request: DesignRequest = {
      // Lamps are replaced by the design, so only the current masts need them.
      base: next,
      standard: standardId,
      custom: standardId === CUSTOM_ID ? norm : undefined,
      scheme: activeScheme,
      masts: activeScheme === 'custom' ? (ownMasts ?? seedMasts()) : undefined,
      types: chosenTypes,
      maxTilt,
      height: activeScheme !== 'current' && activeScheme !== 'custom' && fixedHeight !== null ? fixedHeight : undefined,
      reflectance,
    };
    setPhase({ step: 'running', done: 0, total: 1, label: 'Готовлю расчёт…' });
    w.postMessage(request);
  };

  const resultProject = (option: DesignOption): Project => ({
    ...base!,
    types: base!.types.some((t) => t.id === option.type.id) ? base!.types : [...base!.types, option.type],
    lums: option.lums,
    standard: standardId,
    custom: standardId === CUSTOM_ID ? norm : undefined,
    warnings: [],
  });

  const results = phase.step === 'results' ? phase.options : [];
  const previews = useMemo(() => results.map(resultProject), [phase]);
  /** What the project has now, for comparison, when the pitch is the same. */
  const now = useMemo(() => {
    if (phase.step !== 'results' || source !== 'current' || !project?.lums.length) return null;
    const figures = figuresFor({ ...project, stands: base!.stands }, std, reflectance);
    return {
      power: project.lums.reduce((s, l) => s + l.power, 0) / 1000,
      lums: project.lums.length,
      checks: checkStandard(std, figures),
    };
  }, [phase]);

  const setup = (
    <>
      <div className="steps">
        <Step n={1} title="Поле">
          <div className="segmented wrap">
            {field && (
              <button className={source === 'current' ? 'active' : ''} onClick={() => setSource('current')}>
                Из проекта
              </button>
            )}
            <button className={source === 'size' ? 'active' : ''} onClick={() => setSource('size')}>
              Задать размеры
            </button>
            <button className={source === 'drawing' ? 'active' : ''} onClick={() => setSource('drawing')}>
              Из чертежа DXF
            </button>
          </div>
          {source === 'current' && frame && (
            <p className="muted">
              {field!.name}: {short(frame.length)} × {short(frame.width)} м
            </p>
          )}
          {source === 'size' && (
            <>
              <select
                value={SPORTS.find((s) => s.length === size.length && s.width === size.width)?.id ?? ''}
                onChange={(e) => {
                  const sport = SPORTS.find((s) => s.id === e.target.value);
                  if (sport) setSize({ length: sport.length, width: sport.width });
                }}
                aria-label="Вид площадки"
              >
                <option value="">Свой размер</option>
                {SPORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="row">
                <NumberField label="Длина, м" value={size.length} min={5} max={125} step={0.5} onCommit={(length) => setSize({ ...size, length })} />
                <NumberField label="Ширина, м" value={size.width} min={5} max={90} step={0.5} onCommit={(width) => setSize({ ...size, width })} />
              </div>
              <div className="row">
                {PRESETS.map(([l, w, note]) => (
                  <button key={l} className={size.length === l && size.width === w ? 'chip on' : 'chip'} onClick={() => setSize({ length: l, width: w })}>
                    {l} × {w}
                    {note && <small> {note}</small>}
                  </button>
                ))}
              </div>
            </>
          )}
          {source === 'drawing' && (
            <>
              <input
                ref={dxfInput}
                type="file"
                accept=".dxf"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await openDrawing(file);
                }}
              />
              <button className="wide" onClick={() => dxfInput.current?.click()}>
                <PencilRuler size={15} /> {drawing ? drawing.name : 'Выбрать чертёж (.dxf)'}
              </button>
              {drawing && candidate && (
                <>
                  {drawing.found.map((c, k) => (
                    <label key={k} className="choice">
                      <input type="radio" name="pitch" checked={chosen === k} onChange={() => setChosen(k)} />
                      <span>
                        <b>
                          {fmt(c.length, 1)} × {fmt(c.width, 1)} м
                        </b>
                        <small>
                          {c.marks.length ? c.marks.join(', ') : 'только контур'} · единицы чертежа:{' '}
                          {c.unit === 0.001 ? 'мм' : c.unit === 0.01 ? 'см' : c.unit === 1 ? 'м' : `${c.unit} м`}
                        </small>
                      </span>
                    </label>
                  ))}
                  <DrawingPreview lines={lines} length={dims.length} width={dims.width} />
                  {solids.length > 0 && (
                    <div className="row spread">
                      <span className="muted small">
                        Постройки в чертеже: {solids.length} (до {short(Math.max(...solids.map((b) => Math.max(b.w, b.d))))} м в плане)
                      </span>
                      <NumberField label="высота, м" value={blockHeight} min={0} max={60} step={1} digits={0} onCommit={setBlockHeight} />
                    </div>
                  )}
                  {solids.length > 0 && (
                    <p className="muted small">0 — не учитывать. Иначе постройки затеняют поле, как и трибуны.</p>
                  )}
                </>
              )}
              {!drawing && <p className="muted small">Поле найдётся по контуру и разметке. DWG сначала сохраните как DXF.</p>}
            </>
          )}
        </Step>

        <Step n={2} title="Норма">
          <StandardSelect value={standardId} onChange={setStandardId} />
          {standardId === CUSTOM_ID && <CustomNormFields value={norm} onChange={setNorm} />}
          <p className="muted small">{describeStandard(std)}</p>
          {std.note && <p className="muted small">{std.note}</p>}
        </Step>

        <Step n={3} title="Трибуны">
          {standingProject && (
            <div className="segmented wrap">
              <button className={useProjectStands ? 'active' : ''} onClick={() => setKeepStands(true)}>
                Как в проекте
              </button>
              <button
                className={!useProjectStands ? 'active' : ''}
                onClick={() => {
                  setKeepStands(false);
                  setForm(formFrom(standingProject, dims.length, dims.width) ?? form);
                }}
              >
                Задать размеры
              </button>
            </div>
          )}
          {useProjectStands ? (
            <p className="muted small">Трибуны из проекта: {describeStands(standingProject!)}. Чтобы изменить — «Задать размеры».</p>
          ) : (
            <StandEditor length={dims.length} width={dims.width} form={form} onChange={(next) => { setForm(next); setKeepStands(false); }} />
          )}
        </Step>

        <Step n={4} title="Мачты">
          {project?.shell && (
            <p className="advice">
              Площадка огорожена ({(project.shell.roof ?? 'open') === 'open' ? 'стены' : project.shell.name}, h{' '}
              {short(project.shell.height)} м): схемы с мачтами поставят опоры внутри двора. Для школьной площадки
              подойдёт «Подобрать под норму» в карточке стен — прожекторы на стенах, без опор.
            </p>
          )}
          <select value={activeScheme} onChange={(e) => setScheme(e.target.value as 'auto' | SchemeId)} aria-label="Схема мачт">
            <option value="auto">Подобрать схему автоматически</option>
            {(['c4', 's4', 's6', 'c4s2', 'm8', 's8'] as const)
              .filter((id) => full || (id !== 'm8' && id !== 's8'))
              .map((id) => (
                <option key={id} value={id}>
                  {SCHEME_NAMES[id]}
                </option>
              ))}
            <option value="custom">Свои мачты — задать точки</option>
            {keepMasts && (
              <option value="current">
                Оставить мои {mastCount(currentMasts.length)} (
                {unique(currentMasts.map((m) => +(m.z - groundHeight(project!)).toFixed(1))).map(short).join(', ')} м)
              </option>
            )}
          </select>
          {activeScheme === 'custom' && (
            <MastTable masts={ownMasts ?? seedMasts()} onChange={setOwnMasts} onReset={() => setOwnMasts(null)} />
          )}
          {activeScheme !== 'current' && activeScheme !== 'custom' && (
            <div className="row spread">
              <label className="check">
                <input type="checkbox" checked={fixedHeight !== null} onChange={(e) => setFixedHeight(e.target.checked ? (full ? 30 : 12) : null)} />
                задать высоту
              </label>
              {fixedHeight !== null ? (
                <NumberField label="Высота, м" value={fixedHeight} min={5} max={70} step={1} onCommit={setFixedHeight} />
              ) : (
                <span className="muted small">по правилу 25° от центра</span>
              )}
            </div>
          )}
          <NumberField label="Наклон прожектора не больше, °" value={maxTilt} min={45} max={75} step={1} digits={0} onCommit={setMaxTilt} />
        </Step>

        <Step n={5} title="Прожекторы">
          <div className="type-list">
            {types.map((t) => (
              <label key={t.id} className="choice">
                <input
                  type="checkbox"
                  checked={picked.has(t.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(t.id);
                    else next.delete(t.id);
                    setPicked(next);
                  }}
                />
                <span>
                  <b>{t.name}</b>
                  <small>
                    {isTypical(t) ? 'типовой, не конкретная модель' : `${Math.round(t.power)} Вт`} ·{' '}
                    {Math.round(t.flux).toLocaleString('ru-RU')} лм · луч {fmt(beamAngle(t.photometry, 0))}°
                  </small>
                </span>
              </label>
            ))}
          </div>
          {ownNeeded > MANY && (
            <p className="muted small">
              Ваших прожекторов ({realTypes.map((t) => t.name).join(', ')}) для этой нормы понадобилось бы около {ownNeeded} шт.
              {types.some((t) => isTypical(t) && picked.has(t.id))
                ? ' Поэтому подбор смотрит и мощные типовые.'
                : ' Отметьте более мощные, иначе вариантов может не быть.'}
            </p>
          )}
          <input
            ref={typeInput}
            type="file"
            accept=".ies,.ldt"
            multiple
            hidden
            onChange={async (e) => {
              if (e.target.files?.length) await addTypes(e.target.files);
              e.target.value = '';
            }}
          />
          <button className="link" onClick={() => typeInput.current?.click()}>
            <Upload size={14} /> добавить IES / LDT производителя
          </button>
        </Step>
      </div>
      <footer>
        {error && (
          <p className="alert" role="alert">
            <TriangleAlert size={15} />
            <span>{error}</span>
          </p>
        )}
        <span className="spacer" />
        <button onClick={onClose}>Отмена</button>
        {!types.some((t) => picked.has(t.id)) && <span className="muted small">отметьте прожектор в шаге 5</span>}
        {source === 'drawing' && !candidate && <span className="muted small">на чертеже не нашлось поле</span>}
        <button
          className="primary large"
          onClick={run}
          disabled={!types.some((t) => picked.has(t.id)) || (source === 'drawing' && !candidate)}
          title="Расставит мачты и прожекторы по введённым шагам и проверит расчёт по норме"
        >
          <WandSparkles size={17} /> Подобрать
        </button>
      </footer>
    </>
  );

  const running = phase.step === 'running' && (
    <div className="running">
      <WandSparkles size={36} />
      <p>{phase.label}</p>
      <progress value={phase.done} max={phase.total} />
      <button
        onClick={() => {
          stop();
          setPhase({ step: 'setup' });
        }}
      >
        Отменить расчёт
      </button>
    </div>
  );

  const passing = results.filter((o) => o.ok).length;
  const ground = base ? groundHeight(base) : 0;
  /** Why nothing passed, when the reason is clear. */
  const tooLow =
    activeScheme === 'current' && currentMasts.length && frame
      ? Math.max(...currentMasts.map((m) => Math.max(full ? 15 : 8, Math.abs(frame.local(m.x, m.y)[1]) * Math.tan((25 * Math.PI) / 180))))
      : 0;
  const lowest = activeScheme === 'current' && currentMasts.length ? Math.min(...currentMasts.map((m) => m.z - ground)) : Infinity;
  const ways = [
    activeScheme !== 'auto' && 'разрешите подбирать схему мачт автоматически',
    !types.some((t) => isTypical(t) && picked.has(t.id)) && 'отметьте более мощные прожекторы',
    fixedHeight !== null && activeScheme !== 'current' && 'снимите заданную высоту мачт',
    stands.length > 0 && 'уменьшите козырьки, высоту или число рядов трибун',
  ].filter(Boolean);
  const advice = ways.length
    ? `Что попробовать: ${ways.join('; ')}.`
    : 'Что попробовать: увеличить наклон прожектора или добавить IES / LDT прожектора с другим лучом.';

  const found = phase.step === 'results' && (
    <>
      <div className="results">
        <p className={passing ? 'verdict ok' : 'verdict bad'}>
          {passing ? <CircleCheck size={18} /> : <CircleX size={18} />}
          <span>
            {passing
              ? `Норма «${std.name}» выполняется. Первый вариант — самый экономичный с учётом мощности, числа и высоты мачт.`
              : `Ни один вариант не прошёл норму «${std.name}» целиком.`}{' '}
            {!passing && lowest < tooLow - 0.5 && `Мачты высотой ${short(lowest)} м слишком низкие: нужно не меньше ${Math.ceil(tooLow)} м. `}
            {!passing && advice}
          </span>
        </p>
        {now && (
          <p className="current muted">
            Сейчас в проекте: {lampCount(now.lums)}, {fmt(now.power, 1)} кВт —{' '}
            {now.checks.every((c) => c.ok)
              ? 'норма выполняется'
              : `не выполняется: ${now.checks.filter((c) => !c.ok).map((c) => `${c.label.replace(', лк', '')} ${c.value}`).join(', ')}`}
          </p>
        )}
        {results.map((option, k) => {
          const change = now ? Math.round((option.power / now.power - 1) * 100) : 0;
          return (
            <article key={k} className={k === 0 && option.ok ? 'option best' : 'option'}>
              <Thumb project={previews[k]} scaleMax={niceScale(2 * std.eh.avg)} />
              <div>
                <h4>
                  {option.name}
                  {k === 0 && option.ok && <span className="badge ok">рекомендуется</span>}
                  {!option.ok && <span className="badge bad">норма не выполнена</span>}
                </h4>
                <p>
                  <b>
                    {option.lums.length} × {option.type.name}
                  </b>{' '}
                  · {fmt(option.power, 1)} кВт
                  {now && change !== 0 && <span className={change < 0 ? 'less' : 'more'}> ({change > 0 ? '+' : ''}{change} % к нынешним)</span>}
                </p>
                <p className="muted">
                  {mastCount(option.masts.length)} высотой {unique(option.masts.map((m) => +(m.z - ground).toFixed(1))).map(short).join(' и ')} м ·
                  на мачте {unique(option.masts.map((m) => m.count)).sort((a, b) => a - b).join(' и ')}
                </p>
                <ul>
                  {option.checks.map((c) => (
                    <li key={c.id} className={c.ok ? 'ok' : 'bad'} title={`норма ${c.need}`}>
                      {c.ok ? <CircleCheck size={12} /> : <CircleX size={12} />}
                      {c.label.replace(', лк', '')} <b>{c.value}</b>
                    </li>
                  ))}
                  {option.ok && !option.even && (
                    <li className="warn" title="Норма в расчётных точках выполняется, но между ними есть более тёмные или слишком яркие участки">
                      <TriangleAlert size={12} />
                      свет пятнами
                    </li>
                  )}
                </ul>
              </div>
              <button className={k === 0 ? 'primary' : ''} onClick={() => onApply(previews[k], standardId, standardId === CUSTOM_ID ? norm : undefined)}>
                Применить
              </button>
            </article>
          );
        })}
        {results.some((o) => isTypical(o.type)) && (
          <p className="muted small">
            «Типовой» прожектор — расчётная модель с типичным лучом и потоком, а не товар из каталога. Перед заказом добавьте IES/LDT
            выбранной модели и повторите подбор.
          </p>
        )}
      </div>
      <footer>
        <button onClick={() => setPhase({ step: 'setup' })}>
          <ArrowLeft size={15} /> Изменить условия
        </button>
        <span className="spacer" />
        <span className="muted small">«Применить» можно отменить: Ctrl+Z</span>
      </footer>
    </>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && phase.step !== 'running' && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Подбор освещения">
        <header>
          <WandSparkles size={18} />
          <div>
            <h2>Подбор освещения</h2>
            <p className="muted small">
              Программа расставит мачты зеркально, выберет прожекторы и прицелы и проверит норму расчётом.
              Шаги ниже уже заполнены — можно сразу нажать «Подобрать».
            </p>
          </div>
          <button className="icon ghost" onClick={onClose} aria-label="Закрыть">
            <X size={17} />
          </button>
        </header>
        {phase.step === 'setup' && setup}
        {running}
        {found}
      </div>
    </div>
  );
}

/** «2 стороны, 8 рядов, верх 4,4 м» for the stands a project already has. */
function describeStands(stands: Project['stands'] & {}): string {
  const rows = [...new Set(stands.map((s) => s.rows))];
  const tops = stands.map((s) => s.front + s.rows * s.rise);
  const low = Math.min(...tops);
  const high = Math.max(...tops);
  const sideText = `${stands.length} ${plural(stands.length, 'сторона', 'стороны', 'сторон')}`;
  const rowsText = rows.length === 1 ? `${rows[0]} ${plural(rows[0], 'ряд', 'ряда', 'рядов')}` : 'разное число рядов';
  return `${sideText}, ${rowsText}, верх ${high - low < 0.05 ? `${short(high)} м` : `${short(low)}–${short(high)} м`}`;
}

/** Masts placed by hand: X and Y on the pitch, mounting height. */
function MastTable({
  masts,
  onChange,
  onReset,
}: {
  masts: { u: number; v: number; h: number }[];
  onChange: (masts: { u: number; v: number; h: number }[]) => void;
  onReset: () => void;
}) {
  const set = (k: number, patch: Partial<{ u: number; v: number; h: number }>) =>
    onChange(masts.map((m, i) => (i === k ? { ...m, ...patch } : m)));
  return (
    <div className="mast-table">
      <div className="mast-line head">
        <span>№</span>
        <span>X, м</span>
        <span>Y, м</span>
        <span>Высота, м</span>
        <span />
      </div>
      {masts.map((m, k) => (
        <div className="mast-line" key={k}>
          <span className="muted">{k + 1}</span>
          <NumberField value={m.u} step={1} min={-120} max={120} digits={1} onCommit={(v) => set(k, { u: v })} />
          <NumberField value={m.v} step={1} min={-120} max={120} digits={1} onCommit={(v) => set(k, { v: v })} />
          <NumberField value={m.h} step={1} min={5} max={70} digits={1} onCommit={(v) => set(k, { h: v })} />
          <button className="icon" title="Убрать мачту" onClick={() => onChange(masts.filter((_, i) => i !== k))}>
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="row spread">
        <button onClick={() => onChange([...masts, { u: 0, v: 0, h: masts[0]?.h ?? 20 }])}>+ мачта</button>
        <button className="link" onClick={onReset}>вернуть предложенные точки</button>
      </div>
      <p className="muted small">
        X — вдоль поля, Y — поперёк, от центра поля. Мачта с отрицательным Y стоит с одной стороны, с
        положительным — с другой; программа сама ставит прожекторы и прицелы под эти точки.
      </p>
    </div>
  );
}
