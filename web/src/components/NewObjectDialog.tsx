/**
 * Конструктор объекта: окно, которое ведёт от «что строим» до готового проекта по шагам.
 *
 * Раньше здесь был один селект вида площадки и кнопка рядом: вид спорта выбирался, а размеры, норма,
 * число мачт, высота опор, покрытие и забор оставались загадкой — проект открывался пустым полем с
 * подписью «мачты ставите сами». Теперь шаги идут по порядку — объект, вид, размеры, норма, опоры,
 * итог, — и на выходе получается объект с мачтами, прожекторами и выбранной нормой.
 */
import { Box, Check, Flag, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CUSTOM, ROOM_STANDARDS, standardFor } from '../calc/standards';
import { SPORTS, sportById } from '../calc/sports';
import { TYPICAL } from '../design/library';
import type { DesignOption } from '../design/design';
import type { WorkerMessage } from '../design/worker';
import {
  bestOption,
  buildPitch,
  buildRoom,
  classChoices,
  defaultPitch,
  defaultRoom,
  estimate,
  FENCES,
  heightAdvice,
  lampAdvice,
  mastPoints,
  normFigures,
  pitchBase,
  pitchRequest,
  projectFromOption,
  roomFit,
  SURFACES,
  type PitchPlan,
  type RoomPlan,
} from '../project/construct';
import type { LumType, Project, Room } from '../model';
import { NumberField } from './NumberField';

export type ObjectKind = 'pitch' | 'room';

/** Готовые помещения: имя, размеры, назначение и норма, по которой их проверяют. */
const ROOMS: { id: string; name: string; what: string; room: Room; standard: string }[] = [
  { id: 'office', name: 'Офис', what: 'столы, бумаги, экран', room: { length: 12, width: 8, height: 3.2, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 }, standard: 'in-office' },
  { id: 'class', name: 'Класс', what: 'доска, парты', room: { length: 9, width: 6, height: 3, ceiling: 0.7, walls: 0.5, floor: 0.2, plane: 0.8 }, standard: 'in-class' },
  { id: 'hall', name: 'Спортзал', what: 'игровая площадка, высокий потолок', room: { length: 28, width: 15, height: 9, ceiling: 0.6, walls: 0.4, floor: 0.2, plane: 0.8 }, standard: 'in-gym' },
  { id: 'warehouse', name: 'Склад', what: 'стеллажи, погрузка', room: { length: 24, width: 12, height: 6, ceiling: 0.5, walls: 0.4, floor: 0.15, plane: 0.8 }, standard: 'in-warehouse' },
  { id: 'pool', name: 'Бассейн', what: 'ванна, дорожки', room: { length: 25, width: 12, height: 4, ceiling: 0.6, walls: 0.4, floor: 0.2, plane: 0 }, standard: 'in-pool' },
];

const STEPS = ['Объект', 'Вид', 'Размеры', 'Норма', 'Опоры', 'Итог'];

const number = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
const big = (v: number) => new Intl.NumberFormat('ru-RU').format(Math.round(v));

interface Props {
  /** Какую вкладку открыть: площадку или помещение. */
  mode: ObjectKind;
  /** Типовые светильники и прожекторы, которые есть в библиотеке приложения. */
  types?: LumType[];
  onClose: () => void;
  /** Открыть сразу на шаге: проверка рендера каждого шага без браузера. */
  initialStep?: number;
  /** Готовый проект: мачты с прицелами по норме или ряды светильников под потолком. */
  onCreate: (project: Project) => void;
}

export function NewObjectDialog({ mode, types = [], onClose, onCreate, initialStep = 0 }: Props) {
  const [kind, setKind] = useState<ObjectKind>(mode);
  const [step, setStep] = useState(initialStep);
  const [pitch, setPitch] = useState<PitchPlan>(() => defaultPitch('football', types));
  const [preset, setPreset] = useState(ROOMS[0].id);
  const [roomPlan, setRoomPlan] = useState<RoomPlan>(() => defaultRoom(ROOMS[0].room, ROOMS[0].standard, types));
  /** Подбор прицелов идёт в отдельном потоке: окно показывает, на каком он шаге. */
  const [busy, setBusy] = useState<{ done: number; total: number; label: string } | null>(null);
  const [note, setNote] = useState('');
  /** Готовый подбор: его прожекторы, прицелы и проверка по норме — то, что увидит человек. */
  const [fitted, setFitted] = useState<{ option: DesignOption; base: Project } | null>(null);
  /** Подбор на этом шаге уже пробовали: без флага неудача запускала бы его снова и снова. */
  const [attempted, setAttempted] = useState(false);
  const worker = useRef<Worker | null>(null);
  /** Ряды и подвес правил человек: тогда новый расчёт числа светильников их не трогает. */
  const rowsTouched = useRef(false);
  const stopWorker = () => {
    worker.current?.terminate();
    worker.current = null;
  };
  /** Закрытие окна гасит и подбор: брошенный поток продолжал бы считать в фоне. */
  const close = () => {
    stopWorker();
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stopWorker();
    };
    // close() держит только onClose: пересоздавать слушатель на каждый рендер незачем.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const pickKind = (next: ObjectKind) => {
    setKind(next);
    // Вид выбирается сразу: он и есть ответ на вопрос «что строим».
    setStep(1);
  };

  const pickSport = (id: string) => setPitch(defaultPitch(id, types));

  const pickPreset = (id: string) => {
    setPreset(id);
    const found = ROOMS.find((r) => r.id === id);
    if (found) {
      rowsTouched.current = false;
      setRoomPlan(defaultRoom(found.room, found.standard, types));
    }
  };

  /** Помещение: сменили норму, светильник или размеры — ряды пересчитываются под норму. */
  const changeRoom = (patch: Partial<RoomPlan>) =>
    setRoomPlan((p) => {
      const next = { ...p, ...patch };
      return rowsTouched.current ? next : { ...next, ...roomFit(next.room, next.standard, next.type) };
    });

  const setStandard = (id: string, custom?: typeof DEFAULT_CUSTOM) =>
    setPitch((p) => {
      const next = { ...p, standard: id, custom };
      return { ...next, perMast: lampAdvice(next) };
    });

  const setType = (type: LumType) =>
    setPitch((p) => {
      const next = { ...p, type };
      return { ...next, perMast: lampAdvice(next) };
    });

  const supports = pitch.masts;
  const adviseHeight = heightAdvice(pitch);
  const adviseLamps = lampAdvice(pitch);
  // Оценка «по потоку» — сколько прожекторов просит норма при этих мачтах; точное число даёт подбор.
  const advised = estimate({ ...pitch, perMast: adviseLamps });
  const figures = normFigures(pitch);

  const roomLamps = roomPlan.cols * roomPlan.rows;
  const roomArea = roomPlan.room.length * roomPlan.room.width;
  const roomLux = roomArea > 0 ? (roomLamps * roomPlan.type.flux * 0.8 * 0.5) / roomArea : 0;
  const needLux = standardFor(roomPlan.standard)?.eh.avg ?? 0;

  /**
   * Подбор прицелов для мачт конструктора — в отдельном потоке, иначе окно замёрзло бы на секунды.
   * Итогом подбора заполняется шаг «Итог»: число прожекторов, мощность и проверка по норме. Если
   * подбор не запустился, остаётся стартовая расстановка «по зонам» — объект всё равно создаётся.
   */
  const runDesign = (chosen: LumType[], retry: boolean, done: (option: DesignOption, base: Project) => void) => {
    const base = pitchBase(pitch);
    stopWorker();
    setNote('');
    setBusy({ done: 0, total: 1, label: 'Готовлю подбор…' });
    let w: Worker;
    try {
      w = new Worker(new URL('../design/worker.ts', import.meta.url), { type: 'module' });
    } catch {
      setBusy(null);
      setNote('Подбор не запустился в этом браузере — оставил стартовую расстановку.');
      return;
    }
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const message = e.data;
      if (message.type === 'progress') {
        setBusy({ done: message.done, total: message.total, label: message.label });
        return;
      }
      stopWorker();
      setBusy(null);
      if (message.type === 'error') {
        setNote(`${message.message} Оставил стартовую расстановку — прицелы можно поправить в проекте.`);
        return;
      }
      const best = bestOption(message.options);
      if (!best) {
        setNote('Подбор не нашёл варианта с этими мачтами — оставил стартовую расстановку.');
        return;
      }
      // Выбранный прожектор не дотянул до нормы — пробуем всю библиотеку прожекторов один раз.
      if (!best.ok && !retry) {
        runDesign(pitchChoices(types), true, done);
        return;
      }
      done(best, base);
    };
    w.onerror = (e) => {
      stopWorker();
      setBusy(null);
      setNote(`${e.message || 'Подбор не запустился.'} Оставил стартовую расстановку.`);
    };
    w.postMessage(pitchRequest(base, pitch, chosen));
  };

  /** Подбор для шага «Итог»: цифры и вердикт показываются до создания объекта. */
  const fitForSummary = () =>
    runDesign([pitch.type], false, (option, base) => setFitted({ option, base }));

  /** Создание объекта: помещение — сразу, площадка — из готового подбора или стартовой расстановки. */
  const create = () => {
    if (kind === 'room') {
      const presetName = ROOMS.find((r) => r.id === preset)?.name ?? 'Своё помещение';
      onCreate(buildRoom({ ...roomPlan, name: presetName }));
      return;
    }
    if (fitted) {
      onCreate(projectFromOption(fitted.base, fitted.option, pitch));
      return;
    }
    onCreate(buildPitch(pitch));
  };

  // Что-то поменяли после подбора — цифры прошлого варианта больше не про этот объект.
  useEffect(() => {
    setFitted(null);
    setAttempted(false);
  }, [pitch]);

  // Шаг «Итог» сам запускает подбор: человек видит настоящие цифры, а не оценку по потоку.
  // Одна попытка на набор ответов: если подбор не удался, кнопка «Создать» возьмёт стартовую
  // расстановку, а не будет крутить расчёт по кругу.
  useEffect(() => {
    if (step !== STEPS.length - 1 || kind !== 'pitch' || fitted || busy || attempted) return;
    setAttempted(true);
    fitForSummary();
    // fitForSummary читает текущие ответы шагов — пересоздавать его на каждый рендер незачем.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, kind, fitted, busy, attempted]);

  const last = step === STEPS.length - 1;
  const summary =
    kind === 'pitch'
      ? `${sportById(pitch.sport)?.name.split(',')[0] ?? 'Площадка'} ${number(pitch.length)} × ${number(pitch.width)} м · ${figures.lx} лк · ${supports} ${supports === 4 ? 'мачты' : 'мачт'}`
      : `${ROOMS.find((r) => r.id === preset)?.name ?? 'Помещение'} ${number(roomPlan.room.length)} × ${number(roomPlan.room.width)} × ${number(roomPlan.room.height)} м · ${needLux} лк`;

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Новый объект" onClick={close}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>Новый объект</h3>
          <button className="icon ghost" onClick={close} aria-label="Закрыть">
            <X size={16} />
          </button>
        </header>

        <ol className="steps" aria-label="Шаги конструктора">
          {STEPS.map((name, k) => (
            <li key={name}>
              <button
                className={k === step ? 'active' : k < step ? 'done' : ''}
                onClick={() => k < step && setStep(k)}
                disabled={k > step}
                aria-current={k === step}
              >
                <span>{k < step ? <Check size={11} /> : k + 1}</span>
                {name}
              </button>
            </li>
          ))}
        </ol>

        <div className="dialog-body">
          {step === 0 && (
            <div className="choice-grid two">
              <button className={kind === 'pitch' ? 'choice big active' : 'choice big'} onClick={() => pickKind('pitch')}>
                <Flag size={18} />
                <b>Площадка</b>
                <small>футбол, волейбол, теннис, баскетбол…</small>
                <small className="dim">размеры по правилам, мачты с прожекторами, забор</small>
              </button>
              <button className={kind === 'room' ? 'choice big active' : 'choice big'} onClick={() => pickKind('room')}>
                <Box size={18} />
                <b>Помещение</b>
                <small>офис, класс, зал, склад, бассейн</small>
                <small className="dim">стены, потолок, ряды светильников на потолке</small>
              </button>
            </div>
          )}

          {step === 1 && kind === 'pitch' && (
            <div className="choice-grid">
              {SPORTS.map((s) => (
                <button key={s.id} className={pitch.sport === s.id ? 'choice active' : 'choice'} onClick={() => pickSport(s.id)}>
                  <b>{s.name.split(',')[0]}</b>
                  <small>
                    {number(s.length)} × {number(s.width)} м
                  </small>
                  <small className="dim">
                    III {s.lx[0]} · II {s.lx[1]} · I {s.lx[2]} лк
                  </small>
                </button>
              ))}
            </div>
          )}

          {step === 1 && kind === 'room' && (
            <div className="choice-grid">
              {ROOMS.map((r) => (
                <button key={r.id} className={preset === r.id ? 'choice active' : 'choice'} onClick={() => pickPreset(r.id)}>
                  <b>{r.name}</b>
                  <small>
                    {number(r.room.length)} × {number(r.room.width)} × {number(r.room.height)} м
                  </small>
                  <small className="dim">{r.what}</small>
                </button>
              ))}
              <button className={preset === 'own' ? 'choice active' : 'choice'} onClick={() => setPreset('own')}>
                <b>Свой размер</b>
                <small>длина, ширина, высота</small>
                <small className="dim">от 2 до 200 м</small>
              </button>
            </div>
          )}

          {step === 2 && kind === 'pitch' && (
            <div className="dialog-form">
              <div className="dialog-fields">
                <NumberField label="Длина поля, м" value={pitch.length} min={2} max={200} step={0.5} onCommit={(length) => setPitch((p) => ({ ...p, length }))} />
                <NumberField label="Ширина поля, м" value={pitch.width} min={2} max={200} step={0.5} onCommit={(width) => setPitch((p) => ({ ...p, width }))} />
                <NumberField
                  label="Вынос опор, м"
                  value={pitch.runoff}
                  min={0.5}
                  max={30}
                  step={0.5}
                  onCommit={(runoff) => setPitch((p) => ({ ...p, runoff }))}
                />
              </div>
              <p className="muted small">
                Площадь {big(pitch.length * pitch.width)} м².{' '}
                <button
                  className="link"
                  onClick={() => {
                    const sport = sportById(pitch.sport);
                    if (sport) setPitch((p) => ({ ...p, length: sport.length, width: sport.width }));
                  }}
                >
                  Размеры по правилам вида
                </button>
              </p>
              <div className="dialog-block">
                <span className="dialog-label">Покрытие</span>
                <div className="chips">
                  {SURFACES.map((s) => (
                    <button key={s.id} className={pitch.surface === s.id ? 'chip active' : 'chip'} onClick={() => setPitch((p) => ({ ...p, surface: s.id }))}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="dialog-block">
                <span className="dialog-label">Забор по периметру</span>
                <div className="chips">
                  {FENCES.map((f) => (
                    <button
                      key={f.height}
                      className={pitch.fence === f.height ? 'chip active' : 'chip'}
                      title={f.about}
                      onClick={() => setPitch((p) => ({ ...p, fence: f.height }))}
                    >
                      {f.name}
                    </button>
                  ))}
                </div>
                <span className="muted small">{FENCES.find((f) => f.height === pitch.fence)?.about} · отступ {number(Math.max(1, pitch.runoff))} м</span>
              </div>
            </div>
          )}

          {step === 2 && kind === 'room' && (
            <div className="dialog-form">
              <div className="dialog-fields">
                <NumberField
                  label="Длина, м"
                  value={roomPlan.room.length}
                  min={2}
                  max={200}
                  step={0.5}
                  onCommit={(length) => {
                    setPreset('own');
                    changeRoom({ room: { ...roomPlan.room, length } });
                  }}
                />
                <NumberField
                  label="Ширина, м"
                  value={roomPlan.room.width}
                  min={2}
                  max={200}
                  step={0.5}
                  onCommit={(width) => {
                    setPreset('own');
                    changeRoom({ room: { ...roomPlan.room, width } });
                  }}
                />
                <NumberField
                  label="Высота, м"
                  value={roomPlan.room.height}
                  min={2}
                  max={40}
                  step={0.1}
                  onCommit={(height) => {
                    setPreset('own');
                    changeRoom({ room: { ...roomPlan.room, height }, height: Math.min(roomPlan.height, height - 0.1) });
                  }}
                />
                <NumberField
                  label="Рабочая плоскость, м"
                  value={roomPlan.room.plane}
                  min={0}
                  max={10}
                  step={0.1}
                  onCommit={(plane) => {
                    setPreset('own');
                    changeRoom({ room: { ...roomPlan.room, plane } });
                  }}
                />
              </div>
              <p className="muted small">Площадь пола {big(roomArea)} м². Норма проверяется на рабочей плоскости.</p>
            </div>
          )}

          {step === 3 && kind === 'pitch' && (
            <div className="dialog-form">
              <p className="muted small">Класс EN 12193 для «{sportById(pitch.sport)?.name.split(',')[0]}»: цифры — по приложению A, своя строка для каждого вида.</p>
              <div className="choice-grid">
                {classChoices(pitch.sport).map(({ cls, figures: fig, id }) => (
                  <button key={id} className={pitch.standard === id ? 'choice active' : 'choice'} onClick={() => setStandard(id)}>
                    <b>Класс {cls === 1 ? 'I' : cls === 2 ? 'II' : 'III'}</b>
                    <small>{fig.avg} лк в среднем</small>
                    <small className="dim">
                      U0 ≥ {number(fig.u0)} · GR ≤ {fig.gr} · Ra ≥ {fig.ra}
                    </small>
                  </button>
                ))}
                <button
                  className={pitch.standard === 'custom' ? 'choice active' : 'choice'}
                  onClick={() => setStandard('custom', { ...DEFAULT_CUSTOM, avg: figures.lx || DEFAULT_CUSTOM.avg })}
                >
                  <b>Свои люксы</b>
                  <small>сколько нужно по заданию</small>
                  <small className="dim">проверяется только заданное</small>
                </button>
              </div>
              {pitch.standard === 'custom' && (
                <div className="dialog-fields">
                  <NumberField
                    label="Средняя освещённость, лк"
                    value={pitch.custom?.avg ?? DEFAULT_CUSTOM.avg}
                    min={1}
                    max={5000}
                    step={10}
                    digits={0}
                    onCommit={(avg) => setStandard('custom', { ...(pitch.custom ?? DEFAULT_CUSTOM), avg })}
                  />
                  <NumberField
                    label="Равномерность U0 (мин/ср)"
                    value={pitch.custom?.u2 ?? 0.6}
                    min={0.1}
                    max={1}
                    step={0.05}
                    onCommit={(u2) => setStandard('custom', { ...(pitch.custom ?? DEFAULT_CUSTOM), u2 })}
                  />
                </div>
              )}
              <p className="muted small">
                {clsText(pitch.sport)} Проверка будет по расчёту: средняя, равномерность U0 = мин/ср, слепящее действие GR.
              </p>
            </div>
          )}

          {step === 3 && kind === 'room' && (
            <div className="dialog-form">
              <p className="muted small">Норма помещения по EN 12464-1: освещённость на рабочей плоскости и UGR.</p>
              <div className="choice-grid">
                {ROOM_STANDARDS.map((s) => (
                  <button key={s.id} className={roomPlan.standard === s.id ? 'choice active' : 'choice'} onClick={() => changeRoom({ standard: s.id })}>
                    <b>{s.name.split(',')[0]}</b>
                    <small>{s.eh.avg} лк на РП</small>
                    <small className="dim">
                      {s.about}
                      {s.ugr ? ` · UGR ≤ ${s.ugr}` : ''}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 4 && kind === 'pitch' && (
            <div className="dialog-form">
              <div className="dialog-block">
                <span className="dialog-label">Схема опор</span>
                <div className="chips">
                  {(
                    [
                      ['corners', 'По углам'],
                      ['sides', 'Вдоль боковых'],
                      ['perimeter', 'По периметру'],
                    ] as const
                  ).map(([id, name]) => (
                    <button
                      key={id}
                      className={pitch.scheme === id ? 'chip active' : 'chip'}
                      onClick={() => setPitch((p) => ({ ...p, scheme: id, masts: id === 'corners' ? 4 : p.masts }))}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="dialog-block">
                <span className="dialog-label">Сколько мачт</span>
                <div className="chips">
                  {(pitch.scheme === 'corners' ? [4] : [4, 6, 8]).map((n) => (
                    <button key={n} className={pitch.masts === n ? 'chip active' : 'chip'} onClick={() => setPitch((p) => ({ ...p, masts: n }))}>
                      {n}
                    </button>
                  ))}
                  <span className="muted small">{(mastPoints(pitch).length || 0) > 0 ? `${mastPoints(pitch).length} точки установки` : ''}</span>
                </div>
              </div>
              <div className="dialog-fields">
                <NumberField label="Высота опор, м" value={pitch.height} min={3} max={60} step={0.5} onCommit={(height) => setPitch((p) => ({ ...p, height }))} />
              </div>
              <div className="dialog-row">
                <button className="chip" onClick={() => setPitch((p) => ({ ...p, height: adviseHeight }))}>
                  Высота по правилу 25°: {number(adviseHeight)} м
                </button>
                <span className="muted small">По потоку ≈ {adviseLamps} на мачту</span>
              </div>
              <label className="field wide">
                <span>Прожектор</span>
                <select
                  value={pitch.type.id}
                  onChange={(e) => {
                    const found = pitchChoices(types).find((t) => t.id === e.target.value);
                    if (found) setType(found);
                  }}
                >
                  {pitchChoices(types).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {big(t.flux)} лм · {t.power} Вт
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted small">
                По потоку это {advised.count} прожекторов · {big(advised.flux)} лм · {number(advised.power / 1000)} кВт. Сколько их будет на самом деле и
                куда направлены — решит расчёт на шаге «Итог», там же будет проверка по норме.
              </p>
            </div>
          )}

          {step === 4 && kind === 'room' && (
            <div className="dialog-form">
              <div className="dialog-fields">
                <NumberField
                  label="Рядов"
                  value={roomPlan.rows}
                  min={1}
                  max={40}
                  step={1}
                  onCommit={(rows) => {
                    rowsTouched.current = true;
                    setRoomPlan((p) => ({ ...p, rows }));
                  }}
                />
                <NumberField
                  label="Светильников в ряду"
                  value={roomPlan.cols}
                  min={1}
                  max={60}
                  step={1}
                  onCommit={(cols) => {
                    rowsTouched.current = true;
                    setRoomPlan((p) => ({ ...p, cols }));
                  }}
                />
                <NumberField
                  label="Высота подвеса, м"
                  value={roomPlan.height}
                  min={0}
                  max={Math.max(0.5, roomPlan.room.height - 0.05)}
                  step={0.1}
                  onCommit={(height) => {
                    rowsTouched.current = true;
                    setRoomPlan((p) => ({ ...p, height }));
                  }}
                />
              </div>
              <div className="dialog-row">
                <button
                  className="chip"
                  onClick={() => {
                    rowsTouched.current = false;
                    setRoomPlan((p) => defaultRoom(p.room, p.standard, types));
                  }}
                >
                  Ряды под норму
                </button>
              </div>
              <label className="field wide">
                <span>Светильник</span>
                <select
                  value={roomPlan.type.id}
                  onChange={(e) => {
                    const found = roomChoices(types).find((t) => t.id === e.target.value);
                    if (found) changeRoom({ type: found });
                  }}
                >
                  {roomChoices(types).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {big(t.flux)} лм · {t.power} Вт
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted small">
                {roomLamps} светильников · {big(roomLamps * roomPlan.type.flux)} лм · {number((roomLamps * roomPlan.type.power) / 1000)} кВт · по потоку ≈ {big(roomLux)} лк при норме {needLux} лк
              </p>
            </div>
          )}

          {last && (
            <div className="dialog-form">
              <dl className="summary">
                {kind === 'pitch' ? (
                  <>
                    <dt>Объект</dt>
                    <dd>{sportById(pitch.sport)?.name ?? 'Площадка'}</dd>
                    <dt>Поле</dt>
                    <dd>
                      {number(pitch.length)} × {number(pitch.width)} м · {big(pitch.length * pitch.width)} м² · {SURFACES.find((s) => s.id === pitch.surface)?.name.toLowerCase()}
                    </dd>
                    <dt>Норма</dt>
                    <dd>
                      {pitch.standard === 'custom' ? 'своя' : `класс ${pitch.standard.split('-').pop()}`} — {figures.lx} лк, U0 ≥{' '}
                      {figures.u0 !== undefined ? number(figures.u0) : '—'}, GR ≤ {figures.gr ?? '—'}
                    </dd>
                    <dt>Опоры</dt>
                    <dd>
                      {pitch.masts} шт · {number(pitch.height)} м · вынос {number(pitch.runoff)} м ·{' '}
                      {fitted ? `на мачте ${Math.min(...fitted.option.masts.map((m) => m.count))}–${Math.max(...fitted.option.masts.map((m) => m.count))}` : `${pitch.perMast} × ${pitch.type.name}`}
                    </dd>
                    <dt>Свет</dt>
                    <dd>
                      {fitted ? (
                        <>
                          {fitted.option.lums.length} × {fitted.option.type.name} · {number(fitted.option.power)} кВт ·{' '}
                          <b className={fitted.option.ok ? 'ok' : 'bad'}>Eср {big(fitted.option.figures.eh?.avg ?? 0)} лк</b> при норме {figures.lx} лк
                        </>
                      ) : (
                        <>
                          ≈ {advised.count} прожекторов по потоку · {big(advised.flux)} лм · {number(advised.power / 1000)} кВт · ≈ {big(advised.lux)} лк
                        </>
                      )}
                    </dd>
                    <dt>Забор</dt>
                    <dd>{pitch.fence > 0 ? `${number(pitch.fence)} м, отступ ${number(Math.max(1, pitch.runoff))} м` : 'без забора'}</dd>
                  </>
                ) : (
                  <>
                    <dt>Объект</dt>
                    <dd>{ROOMS.find((r) => r.id === preset)?.name ?? 'Помещение'}</dd>
                    <dt>Размеры</dt>
                    <dd>
                      {number(roomPlan.room.length)} × {number(roomPlan.room.width)} × {number(roomPlan.room.height)} м · РП {number(roomPlan.room.plane)} м
                    </dd>
                    <dt>Норма</dt>
                    <dd>
                      {standardFor(roomPlan.standard)?.name ?? '—'}
                      {standardFor(roomPlan.standard)?.ugr ? ` · UGR ≤ ${standardFor(roomPlan.standard)?.ugr}` : ''}
                    </dd>
                    <dt>Светильники</dt>
                    <dd>
                      {roomPlan.rows} × {roomPlan.cols} = {roomLamps} шт · подвес {number(roomPlan.height)} м · {roomPlan.type.name}
                    </dd>
                    <dt>Свет</dt>
                    <dd>
                      {big(roomLamps * roomPlan.type.flux)} лм · {number((roomLamps * roomPlan.type.power) / 1000)} кВт · ≈ {big(roomLux)} лк по потоку
                    </dd>
                  </>
                )}
              </dl>
              {kind === 'pitch' && fitted && (
                <div className="dialog-checks">
                  {fitted.option.checks.map((c) => (
                    <span key={c.id} className={c.ok ? 'ok' : 'bad'} title={`норма: ${c.need}`}>
                      {c.ok ? <Check size={11} /> : <X size={11} />}
                      {c.label.replace(', лк', '')} <b>{c.value}</b>
                    </span>
                  ))}
                  <span className={fitted.option.even ? 'ok' : 'bad'}>
                    {fitted.option.even ? <Check size={11} /> : <X size={11} />} свет ровный
                  </span>
                </div>
              )}
              <p className="muted small">
                {kind === 'pitch'
                  ? fitted
                    ? 'Прицелы подобраны расчётом по норме: каждая мачта получает свой участок поля. Дальше всё можно менять — мачты, прожекторы, норму.'
                    : 'Прицелы программа расставит сама: каждая мачта получает свой участок поля. Дальше всё можно менять — мачты, прожекторы, норму.'
                  : 'Ряды светильников ставятся по потолку, норма проверяется на рабочей плоскости. Дальше всё можно менять — ряды, подвес, норму.'}
              </p>
            </div>
          )}
        </div>

        {busy && (
          <div className="dialog-progress" role="status">
            <b>{busy.label}</b>
            <div className="bar">
              <span style={{ width: `${Math.max(4, Math.round((busy.done / Math.max(1, busy.total)) * 100))}%` }} />
            </div>
          </div>
        )}
        {note && <p className="small dialog-note">{note}</p>}

        <footer>
          <span className="muted small">{summary}</span>
          <div className="actions">
            {step > 0 && <button onClick={() => setStep((s) => s - 1)}>Назад</button>}
            <button onClick={close}>Отмена</button>
            {!last ? (
              <button className="primary" onClick={() => setStep((s) => s + 1)} disabled={!!busy}>
                Далее
              </button>
            ) : (
              <button className="primary" onClick={() => create()} disabled={!!busy}>
                {busy ? 'Считаю прицелы…' : kind === 'pitch' ? 'Создать площадку' : 'Создать помещение'}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Подпись класса словами: что это за соревнования. */
function clsText(sport: string): string {
  const found = sportById(sport);
  return found ? `${found.name.split(',')[0]}: класс III — тренировки, класс II — клубные матчи, класс I — соревнования.` : '';
}

/** Прожекторы и светильники для выпадающих списков: из библиотеки, а без неё — типовые. */
function pitchChoices(types: LumType[]): LumType[] {
  const pool = types.filter((t) => !t.id.startsWith('indoor-'));
  return pool.length ? pool : TYPICAL.filter((t) => !t.id.startsWith('indoor-'));
}

function roomChoices(types: LumType[]): LumType[] {
  const pool = types.filter((t) => t.id.startsWith('indoor-'));
  return pool.length ? pool : TYPICAL.filter((t) => t.id.startsWith('indoor-'));
}
