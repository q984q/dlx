/**
 * Конструктор объекта: окно, которое ведёт от «что строим» до готового проекта по шагам.
 *
 * Раньше здесь был один селект вида площадки и кнопка рядом: вид спорта выбирался, а размеры, норма,
 * число мачт, высота опор, покрытие и забор оставались загадкой — проект открывался пустым полем с
 * подписью «мачты ставите сами». Теперь шаги идут по порядку — объект, вид, размеры, норма, опоры,
 * итог, — и на выходе получается объект с мачтами, прожекторами и выбранной нормой.
 */
import { Box, Check, Flag, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ROOM_STANDARDS, standardFor } from '../calc/standards';
import { SPORTS, sportById } from '../calc/sports';
import { TYPICAL } from '../design/library';
import {
  classChoices,
  defaultPitch,
  defaultRoom,
  estimate,
  FENCES,
  heightAdvice,
  lampAdvice,
  mastPoints,
  normFigures,
  SURFACES,
  type PitchPlan,
  type RoomPlan,
  type SitePlan,
} from '../project/construct';
import type { LumType, Room } from '../model';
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
  /** Готовый проект конструктора: площадка или помещение. */
  onCreate: (plan: SitePlan) => void;
}

export function NewObjectDialog({ mode, types = [], onClose, onCreate, initialStep = 0 }: Props) {
  const [kind, setKind] = useState<ObjectKind>(mode);
  const [step, setStep] = useState(initialStep);
  const [pitch, setPitch] = useState<PitchPlan>(() => defaultPitch('football', types));
  const [preset, setPreset] = useState(ROOMS[0].id);
  const [roomPlan, setRoomPlan] = useState<RoomPlan>(() => defaultRoom(ROOMS[0].room, ROOMS[0].standard, types));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
    if (found) setRoomPlan(defaultRoom(found.room, found.standard, types));
  };

  const setStandard = (id: string) =>
    setPitch((p) => {
      const next = { ...p, standard: id };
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
  const plan = estimate(pitch);
  const figures = normFigures(pitch);

  const roomLamps = roomPlan.cols * roomPlan.rows;
  const roomArea = roomPlan.room.length * roomPlan.room.width;
  const roomLux = roomArea > 0 ? (roomLamps * roomPlan.type.flux * 0.8 * 0.5) / roomArea : 0;
  const needLux = standardFor(roomPlan.standard)?.eh.avg ?? 0;

  const last = step === STEPS.length - 1;
  const summary =
    kind === 'pitch'
      ? `${sportById(pitch.sport)?.name.split(',')[0] ?? 'Площадка'} ${number(pitch.length)} × ${number(pitch.width)} м · ${figures.lx} лк · ${supports} ${supports === 4 ? 'мачты' : 'мачт'}`
      : `${ROOMS.find((r) => r.id === preset)?.name ?? 'Помещение'} ${number(roomPlan.room.length)} × ${number(roomPlan.room.width)} × ${number(roomPlan.room.height)} м · ${needLux} лк`;

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Новый объект" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <header>
          <h3>Новый объект</h3>
          <button className="icon ghost" onClick={onClose} aria-label="Закрыть">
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
                <button className="link" onClick={() => pickSport(pitch.sport)}>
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
                  onCommit={(length) => setRoomPlan((p) => ({ ...p, room: { ...p.room, length } }))}
                />
                <NumberField
                  label="Ширина, м"
                  value={roomPlan.room.width}
                  min={2}
                  max={200}
                  step={0.5}
                  onCommit={(width) => setRoomPlan((p) => ({ ...p, room: { ...p.room, width } }))}
                />
                <NumberField
                  label="Высота, м"
                  value={roomPlan.room.height}
                  min={2}
                  max={40}
                  step={0.1}
                  onCommit={(height) => setRoomPlan((p) => ({ ...p, room: { ...p.room, height }, height: Math.min(p.height, height - 0.1) }))}
                />
                <NumberField
                  label="Рабочая плоскость, м"
                  value={roomPlan.room.plane}
                  min={0}
                  max={10}
                  step={0.1}
                  onCommit={(plane) => setRoomPlan((p) => ({ ...p, room: { ...p.room, plane } }))}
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
              </div>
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
                  <button key={s.id} className={roomPlan.standard === s.id ? 'choice active' : 'choice'} onClick={() => setRoomPlan((p) => ({ ...p, standard: s.id }))}>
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
                <NumberField
                  label="Прожекторов на мачту"
                  value={pitch.perMast}
                  min={1}
                  max={24}
                  step={1}
                  onCommit={(perMast) => setPitch((p) => ({ ...p, perMast }))}
                />
              </div>
              <div className="dialog-row">
                <button className="chip" onClick={() => setPitch((p) => ({ ...p, height: adviseHeight }))}>
                  Высота по правилу 25°: {number(adviseHeight)} м
                </button>
                <button className="chip" onClick={() => setPitch((p) => ({ ...p, perMast: adviseLamps }))}>
                  По потоку: {adviseLamps} на мачту
                </button>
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
                {plan.count} прожекторов · {big(plan.flux)} лм · {number(plan.power / 1000)} кВт · по потоку ≈ {big(plan.lux)} лк при норме {figures.lx} лк
              </p>
            </div>
          )}

          {step === 4 && kind === 'room' && (
            <div className="dialog-form">
              <div className="dialog-fields">
                <NumberField label="Рядов" value={roomPlan.rows} min={1} max={40} step={1} onCommit={(rows) => setRoomPlan((p) => ({ ...p, rows }))} />
                <NumberField label="Светильников в ряду" value={roomPlan.cols} min={1} max={60} step={1} onCommit={(cols) => setRoomPlan((p) => ({ ...p, cols }))} />
                <NumberField
                  label="Высота подвеса, м"
                  value={roomPlan.height}
                  min={0}
                  max={40}
                  step={0.1}
                  onCommit={(height) => setRoomPlan((p) => ({ ...p, height }))}
                />
              </div>
              <div className="dialog-row">
                <button className="chip" onClick={() => setRoomPlan((p) => defaultRoom(p.room, p.standard, types))}>
                  Обычная расстановка
                </button>
              </div>
              <label className="field wide">
                <span>Светильник</span>
                <select
                  value={roomPlan.type.id}
                  onChange={(e) => {
                    const found = roomChoices(types).find((t) => t.id === e.target.value);
                    if (found) setRoomPlan((p) => ({ ...p, type: found }));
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
                      класс {pitch.standard.split('-').pop()} — {figures.lx} лк, U0 ≥ {figures.u0 !== undefined ? number(figures.u0) : '—'}, GR ≤ {figures.gr ?? '—'}
                    </dd>
                    <dt>Опоры</dt>
                    <dd>
                      {pitch.masts} шт · {number(pitch.height)} м · вынос {number(pitch.runoff)} м · {pitch.perMast} × {pitch.type.name}
                    </dd>
                    <dt>Свет</dt>
                    <dd>
                      {plan.count} прожекторов · {big(plan.flux)} лм · {number(plan.power / 1000)} кВт · ≈ {big(plan.lux)} лк по потоку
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
              <p className="muted small">
                Прицелы прожекторов программа расставит сама: каждая мачта получает свой участок поля. Дальше всё можно менять — мачты, светильники, норму.
              </p>
            </div>
          )}
        </div>

        <footer>
          <span className="muted small">{summary}</span>
          <div className="actions">
            {step > 0 && <button onClick={() => setStep((s) => s - 1)}>Назад</button>}
            <button onClick={onClose}>Отмена</button>
            {!last ? (
              <button className="primary" onClick={() => setStep((s) => s + 1)}>
                Далее
              </button>
            ) : (
              <button
                className="primary"
                onClick={() => {
                  if (kind === 'pitch') onCreate({ kind: 'pitch', pitch });
                  else onCreate({ kind: 'room', room: roomPlan });
                }}
              >
                {kind === 'pitch' ? 'Создать площадку' : 'Создать помещение'}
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
