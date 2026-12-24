import { CircleCheck, CircleX, Lightbulb, Ruler, TriangleAlert, WandSparkles, Zap } from 'lucide-react';
import { useState } from 'react';
import { checkStandard, type Figures } from '../calc/check';
import type { GlareSurvey } from '../calc/glare';
import type { Stats } from '../calc/illuminance';
import { CUSTOM_ID, standardFor } from '../calc/standards';
import { upkeep as upkeepOf, type Dirt } from '../calc/upkeep';
import type { CustomNorm, Grid, Project } from '../model';
import { groundHeight, masts as mastsOf, mastsBelowRoof } from '../project/edit';
import { fieldOf, pitchFrame } from '../project/frame';
import { DEFAULT_STAND_FORM, formFrom, mastsInStands, standsFrom } from '../project/stands';
import { fmt, formatLux, plural, short } from '../render/colormap';
import { MARKINGS, markingOf } from '../render/markings';
import CourtCard from './CourtCard';
import CustomNormFields from './CustomNormFields';
import EmergencyCard from './EmergencyCard';
import EnergyCard from './EnergyCard';
import RoomCard from './RoomCard';
import ShellCard from './ShellCard';
import { More } from './More';
import { NumberField } from './NumberField';
import { StandardSelect } from './StandardSelect';
import StandEditor from './StandEditor';

export interface Display {
  heat: boolean;
  isolines: boolean;
  values: boolean;
  aims: boolean;
  /** Where the direct light is cut by stands, canopies and buildings. */
  shadows: boolean;
  /** Name tags of the masts; `null` means they switch themselves off when there are many. */
  labels: boolean | null;
  scaleMax: number | null;
}

interface Props {
  project: Project;
  grid?: Grid;
  results: Map<string, Stats>;
  dialux?: Stats;
  modified: boolean;
  scaleMax: number;
  onGrid: (id: string) => void;
  standard: string;
  onStandard: (id: string) => void;
  /** The figures of a custom norm. */
  custom: CustomNorm;
  onCustom: (values: CustomNorm) => void;
  /** Main-grid figures the chosen standard is checked against. */
  figures: Omit<Figures, 'gr'> | null;
  glare: GlareSurvey | null;
  reflectance: number;
  onReflectance: (v: number) => void;
  onDesign: () => void;
  apply: (fn: (p: Project) => Project) => void;
  onMaintenance: (v: number) => void;
  display: Display;
  onDisplay: (d: Display) => void;
}

/** "Футбольное поле 1 Расчетный растр (PA)" → "PA". */
export const shortName = (grid: Grid) => grid.name.match(/\(([^()]+)\)\s*$/)?.[1] ?? grid.name;

interface MetricProps {
  label: string;
  value: number;
  /** DIALux's saved value for comparison. */
  reference?: number;
  /** Illuminance in lux, or a uniformity ratio. */
  ratio?: boolean;
  wide?: boolean;
}

function Metric({ label, value, reference, ratio, wide }: MetricProps) {
  const format = ratio ? (v: number) => fmt(v, 2) : formatLux;
  // Within 1 % (or rounding) counts as agreement.
  const agrees = reference !== undefined && Math.abs(value - reference) <= Math.max(0.01 * reference, ratio ? 0.01 : 0.5);
  return (
    <div className={wide ? 'metric wide' : 'metric'}>
      <span>{label}</span>
      <b>
        {format(value)}
        {!ratio && <small> лк</small>}
      </b>
      {reference !== undefined && <em className={agrees ? 'same' : ''}>DIALux {format(reference)}</em>}
    </div>
  );
}

export function ProjectPanel(p: Props) {
  const { project, grid, display, dialux } = p;
  const stats = grid && p.results.get(grid.id);
  const power = project.lums.reduce((s, l) => s + l.power, 0) / 1000;
  const masts = mastsOf(project);
  const level = groundHeight(project);
  const heights = [...new Set(masts.map((m) => +(m.z - level).toFixed(1)))];
  const std = standardFor(p.standard, p.custom);
  const checks = std && p.figures && project.lums.length ? checkStandard(std, { ...p.figures, gr: p.glare?.max }, project.maintenance) : null;
  const failed = checks?.filter((c) => c.ok === false).length ?? 0;

  return (
    <>
      <section className="card">
        <h2>{project.name}</h2>
        <p className="muted">
          {project.source || 'не из файла'}
          {project.savedAt && ` · сохранён ${new Date(project.savedAt).toLocaleDateString('ru-RU')}`}
        </p>
        <div className="chips">
          <span>
            <Lightbulb size={14} /> {project.lums.length} {project.room ? 'свет.' : 'прож.'}
          </span>
          <span><Zap size={14} /> {fmt(power, 1)} кВт</span>
          <span>
            <Ruler size={14} /> {masts.length} {project.room ? 'точек' : plural(masts.length, 'мачта', 'мачты', 'мачт')}
            {heights.length === 1 ? ` · ${short(heights[0])} м` : ''}
          </span>
        </div>
        {project.types.map((t) => {
          const count = project.lums.filter((l) => l.typeId === t.id).length;
          return count ? (
            <p key={t.id} className="muted">
              {count} × <b className="strong">{t.name}</b> — {Math.round(t.power)} Вт, {Math.round(t.flux).toLocaleString('ru-RU')} лм
            </p>
          ) : null;
        })}
        {project.warnings.map((w) => (
          <p key={w} className="alert">
            <TriangleAlert size={15} />
            <span>{w}</span>
          </p>
        ))}
      </section>

      <section className="card">
        <h3>Освещённость</h3>
        {project.grids.length > 1 && (
          <div className="segmented wrap">
            {project.grids.map((g) => (
              <button key={g.id} className={g.id === grid?.id ? 'active' : ''} onClick={() => p.onGrid(g.id)} title={g.name}>
                {shortName(g)} · {formatLux(p.results.get(g.id)?.avg ?? 0)}
              </button>
            ))}
          </div>
        )}
        {grid && stats && (
          <>
            <div className="metrics">
              <Metric wide label="Средняя Eср" value={stats.avg} reference={dialux?.avg} />
              <Metric ratio label="Eмин / Eср" value={stats.u0} reference={dialux?.u0} />
              <Metric ratio label="Eмин / Eмакс" value={stats.u1} reference={dialux?.u1} />
              <Metric label="Eмин" value={stats.min} reference={dialux?.min} />
              <Metric label="Eмакс" value={stats.max} reference={dialux?.max} />
            </div>
            <p
              className="muted small"
              title={`${grid.name}${dialux && p.modified ? ' · DIALux — значения до ваших правок' : ''}`}
            >
              {short(grid.width)}×{short(grid.height)} м · {grid.nx}×{grid.ny} точек · h {short(grid.center[2])} м
              {grid.metric === 'nodes' ? ' · узлы на кромках' : ' · точки в центрах ячеек'}
            </p>
            {p.figures?.judged?.basis === 'dense' && (
              <p className="muted small">
                Фактический минимум по растру 1 м — <b className="strong">{formatLux(p.figures.judged.min)} лк</b>, Eмин/Eср{' '}
                <b className="strong">{fmt(p.figures.judged.u0, 2)}</b>: по нему и вынесен вердикт. Сетка
                {grid.metric === 'nodes' ? ' стоит на кромках' : ' мерит центры ячеек'} и такой полосы между узлами не видит.
              </p>
            )}
            {p.figures?.judged?.basis === 'direct' && p.figures.direct && (
              <p className="muted small">
                Равномерность по прямому свету — <b className="strong">{fmt(p.figures.judged.u0, 2)}</b>; с отражённым{' '}
                {fmt(p.figures.eh.u0, 2)} — справочно, потому что отражённая добавка одна на все точки.
              </p>
            )}
          </>
        )}
      </section>

      {project.room && (
        <RoomCard
          project={project}
          standard={p.standard}
          filled={p.figures?.eh.avg ?? null}
          need={std?.eh ?? null}
          figures={p.figures}
          apply={p.apply}
        />
      )}

      <section className="card">
        <h3>Проверка по норме</h3>
        <StandardSelect optional value={p.standard} onChange={p.onStandard} room={!!project.room} sport={project.sport} />
        {!p.standard && (
          <p className="alert soft">
            <TriangleAlert size={15} />
            <span title="Пока норма не выбрана, расчёт идёт, но сравнивать его не с чем">
              Норма не выбрана — результаты считаются, но проверять их не с чем. Для площадки обычно EN 12193, для помещения EN 12464-1.
            </span>
          </p>
        )}
        {p.standard === CUSTOM_ID && (
          <CustomNormFields
            value={p.custom}
            onChange={(next) => {
              p.onCustom(next);
              p.apply((project) => ({ ...project, custom: next }));
            }}
          />
        )}
        {checks && (
          <>
            {checks.some((c) => c.ok === null) ? (
              <p className="muted small">Считаю ослеплённость…</p>
            ) : (
              <p className={failed ? 'result bad' : 'result ok'}>
                {failed ? <CircleX size={15} /> : <CircleCheck size={15} />}
                {failed
                  ? `Не выполняется: ${failed} из ${checks.length}`
                  : std?.checklist?.length
                    ? 'Проверяемые показатели выполняются'
                    : 'Норма выполняется'}
              </p>
            )}
            <ul className="checks">
              {checks.map((c) => (
                <li key={c.id}>
                  <span>
                    {c.label.replace(', лк', '')} <small>{c.need}</small>
                  </span>
                  <b>{c.value}</b>
                  {c.ok === null ? (
                    <i className="badge">…</i>
                  ) : c.ok ? (
                    <i className="badge ok" aria-label="выполняется"><CircleCheck size={13} /></i>
                  ) : (
                    <i className="badge bad" aria-label="не выполняется"><CircleX size={13} /></i>
                  )}
                </li>
              ))}
            </ul>
            {std!.checklist?.length ? (
              <ul className="checks">
                {std!.checklist.map((line) => (
                  <li key={line} title="Программа этого не считает: показатель подтверждают паспорт прожектора и протокол измерений">
                    <span>{line}</span>
                    <b>паспорт</b>
                  </li>
                ))}
              </ul>
            ) : null}
            {std!.maintenanceMin !== undefined && project.maintenance + 1e-9 < std!.maintenanceMin ? (
              <p className="alert soft">
                <TriangleAlert size={15} />
                <span>
                  КЭ {fmt(project.maintenance, 2)} ниже, чем требует документ для LED — {fmt(std!.maintenanceMin, 2)}.{' '}
                  <button className="link" onClick={() => p.onMaintenance(std!.maintenanceMin!)}>
                    поставить {fmt(std!.maintenanceMin, 2)}
                  </button>
                </span>
              </p>
            ) : null}
            <More title="Что проверяется">
              <p>
                {project.room
                  ? 'Поддерживаемые значения по рабочей плоскости. Ослеплённость — UGR по CIE 117.'
                  : 'Поддерживаемые значения по основной площадке.'}{' '}
                Цветопередачу Ra ≥ {std!.ra} проверяют по паспорту {project.room ? 'светильника' : 'прожектора'}.
                {!project.room && std!.note ? ` ${std!.note}` : ''}
              </p>
            </More>
          </>
        )}
        {!project.room && (
          <button className="primary wide" onClick={p.onDesign}>
            <WandSparkles size={15} /> Подобрать освещение
          </button>
        )}
        {!project.room && (
          <NumberField label="Отражение травы (для GR)" value={p.reflectance} min={0.05} max={0.9} step={0.05} onCommit={p.onReflectance} />
        )}
        {p.glare && (
          <p className="muted small" title="Формула CIE 112; с DIALux не сверялось">
            GR макс <b className="strong">{fmt(p.glare.max, 1)}</b> · наблюдатель ({Math.round(p.glare.at[0]) || 0};{' '}
            {Math.round(p.glare.at[1]) || 0}) · взгляд {p.glare.azimuth}°
          </p>
        )}
      </section>

      <EnergyCard project={project} stats={stats} apply={p.apply} />
      <EmergencyCard project={project} apply={p.apply} />
      <ShellCard project={project} apply={p.apply} />
      <CourtCard project={project} need={std?.eh ?? null} standard={std} apply={p.apply} />

      {!project.room && <StandsCard project={project} apply={p.apply} />}
      {!project.room && <BuildingsCard project={project} apply={p.apply} />}

      <section className="card">
        <h3>Отображение</h3>
        <label className="field">
          <span title="Разметка всего объекта. У отдельной плоскости может быть своя — в карточке «Плоскости»">Разметка объекта</span>
          <select value={markingOf(project)} onChange={(e) => p.apply((now) => ({ ...now, marking: e.target.value }))}>
            {MARKINGS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <NumberField label="Коэф. эксплуатации" value={project.maintenance} min={0.3} max={1} step={0.05} onCommit={p.onMaintenance} />
        <UpkeepCard project={project} onMaintenance={p.onMaintenance} />
        <NumberField
          label={display.scaleMax === null ? 'Шкала до, лк (авто)' : 'Шкала до, лк'}
          value={p.scaleMax}
          min={1}
          step={50}
          onCommit={(v) => p.onDisplay({ ...display, scaleMax: v })}
        />
        {display.scaleMax !== null && (
          <button className="link" onClick={() => p.onDisplay({ ...display, scaleMax: null })}>вернуть авто-шкалу</button>
        )}
        {(
          [
            ['heat', 'Псевдоцвета'],
            ['isolines', 'Изолинии'],
            ['values', 'Значения в точках'],
            ['aims', 'Все прицелы'],
            ['shadows', 'Тени от трибун'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="switch">
            <span>{label}</span>
            <input type="checkbox" checked={display[key]} onChange={(e) => p.onDisplay({ ...display, [key]: e.target.checked })} />
          </label>
        ))}
        <label className="switch">
          <span>Подписи мачт{display.labels === null ? ' (авто)' : ''}</span>
          <input
            type="checkbox"
            checked={display.labels ?? project.lums.length <= 12}
            onChange={(e) => p.onDisplay({ ...display, labels: e.target.checked })}
          />
        </label>
      </section>
    </>
  );
}

function BuildingsCard({ project, apply }: Pick<Props, 'project' | 'apply'>) {
  const list = project.buildings ?? [];
  if (!list.length) return null;
  const height = Math.max(0, ...list.map((b) => b.h));
  return (
    <section className="card">
      <h3>Постройки из чертежа</h3>
      <NumberField
        label="Высота, м"
        value={height}
        min={0}
        max={60}
        step={1}
        digits={0}
        onCommit={(v) => apply((p) => ({ ...p, buildings: (p.buildings ?? []).map((b) => ({ ...b, h: v })) }))}
      />
      <p className="muted small" title="При высоте больше нуля затеняют поле, как трибуны; ноль — не учитывать">
        {list.length} {plural(list.length, 'постройка', 'постройки', 'построек')}:{' '}
        {list
          .slice(0, 3)
          .map((b) => `${short(b.w)}×${short(b.d)}`)
          .join(', ')} м
        {list.length > 3 ? ' и другие' : ''}
      </p>
    </section>
  );
}

function StandsCard({ project, apply }: Pick<Props, 'project' | 'apply'>) {
  const field = fieldOf(project);
  if (!field) return null;
  const { length, width } = pitchFrame(field);
  const stands = project.stands ?? [];
  const form = formFrom(stands, length, width) ?? DEFAULT_STAND_FORM;
  const inside = mastsInStands(project);
  const hidden = mastsBelowRoof(project);

  return (
    <section className="card">
      <h3>Трибуны</h3>
      <StandEditor
        length={length}
        width={width}
        form={form}
        onChange={(next) => apply((p) => ({ ...p, stands: standsFrom(next, length, width) }))}
      />
      {!!hidden.length && (
        <p className="alert">
          <TriangleAlert size={15} />
          <span title="Поднимите мачту выше козырька на 1–2 м или включите «Мачты за трибунами» в готовых объектах">
            Мачты {hidden.map((m) => `М${m.id}`).join(', ')} ниже козырька (
            {hidden.map((m) => `${short(m.top)} м`).join(', ')}): крыша срезает свет
          </span>
        </p>
      )}
      {!!inside.length && (
        <p className="alert">
          <TriangleAlert size={15} />
          <span>
            Мачты {inside.map((n) => `М${n}`).join(', ')} стоят на трибунах — перенесите их
          </span>
        </p>
      )}
    </section>
  );
}

/** The maintenance factor with its parts: where the 0,8 comes from, and what changes it. */
function UpkeepCard({ project, onMaintenance }: { project: Project; onMaintenance: (v: number) => void }) {
  const [dirt, setDirt] = useState<Dirt>('normal');
  const [cleaning, setCleaning] = useState(project.room ? 12 : 24);
  const [rated, setRated] = useState(50_000);
  const hours = project.room ? 2_500 : 1_200;
  const result = upkeepOf({ hoursPerYear: hours, rated, cleaning, dirt, indoor: !!project.room, surfaces: 24 });
  const applied = Math.abs(result.mf - project.maintenance) < 0.005;
  return (
    <details className="upkeep">
      <summary>Из чего складывается коэффициент</summary>
      <div className="upkeep-fields">
        <label>
          <span>Где стоит</span>
          <select value={dirt} onChange={(e) => setDirt(e.target.value as Dirt)}>
            <option value="clean">чисто: зал, офис</option>
            <option value="normal">обычно: площадка, цех</option>
            <option value="dirty">пыльно: дорога, литьё</option>
          </select>
        </label>
        <label>
          <span>Чистка, мес</span>
          <input type="number" min={3} max={48} step={3} value={cleaning} onChange={(e) => setCleaning(Math.max(3, Number(e.target.value) || 3))} />
        </label>
        <label>
          <span>Срок службы, ч</span>
          <select value={rated} onChange={(e) => setRated(Number(e.target.value))}>
            <option value={25000}>25 000</option>
            <option value={50000}>50 000</option>
            <option value={100000}>100 000</option>
          </select>
        </label>
      </div>
      <table className="upkeep-table">
        <tbody>
          <tr><th>спад потока LLMF</th><td>{Math.round(result.llmf * 100)} %</td></tr>
          <tr><th>работающие лампы LSF</th><td>{Math.round(result.lsf * 100)} %</td></tr>
          <tr><th>загрязнение светильника LMF</th><td>{Math.round(result.lmf * 100)} %</td></tr>
          {project.room && <tr><th>поверхности помещения RSMF</th><td>{Math.round(result.rsmf * 100)} %</td></tr>}
          <tr className="total"><th>коэффициент</th><td>{fmt(result.mf, 2)}</td></tr>
        </tbody>
      </table>
      <p className="muted small">
        {Math.round(result.hours).toLocaleString('ru-RU')} ч горения между чистками (горит {hours.toLocaleString('ru-RU')} ч в год).
        Кривые спада — приближение по паспортному сроку: у производителя берите LLMF и LSF из его протокола.
      </p>
      <button className={applied ? '' : 'wide'} disabled={applied} onClick={() => onMaintenance(Math.round(result.mf * 100) / 100)}>
        {applied ? 'уже в расчёте' : `поставить ${fmt(result.mf, 2)} в расчёт`}
      </button>
    </details>
  );
}
