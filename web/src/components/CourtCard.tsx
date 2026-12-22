import { Fence, Lightbulb, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { enclosure, roomLight } from '../calc/indoor';
import type { Standard } from '../calc/standards';
import { fitWalls, type WallFit } from '../design/walls';
import { TYPICAL } from '../design/library';
import type { Project, Shell } from '../model';
import { DEFAULT_WALLS, placeOnWalls, usualWalls, withWalls, withoutWalls, wallsOf } from '../project/court';
import { fmt, formatLux, short } from '../render/colormap';
import { More } from './More';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  /** The norm the project is checked against. */
  need?: { avg: number; u2?: number } | null;
  standard?: Standard;
  apply: (fn: (p: Project) => Project) => void;
}

const ROOFS = [
  ['open', 'Открыто сверху (двор)'],
  ['flat', 'Навес / плоская крыша'],
  ['dome', 'Светопрозрачный купол'],
] as const;

/**
 * Walls around a school court: the size, the height, the windows, and the floodlights that hang on
 * them. A yard has no room for masts, so the lights go on the walls and the walls hold the light in.
 */
export default function CourtCard({ project, need, standard, apply }: Props) {
  const wall = wallsOf(project) ?? project.shell;
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<WallFit | null>(null);
  const [pick, setPick] = useState('');
  const [shape, setShape] = useState<{ long: number; short: number; height: number; spread: number; aim: 'near' | 'across' }>({ long: 0, short: 0, height: 0, spread: 0.6, aim: 'near' });

  const light = useMemo(() => {
    const room = wall ? enclosure(project) : undefined;
    return room ? roomLight(project, room) : null;
  }, [project, wall]);

  // A room has its own ceiling and walls; an imported dome has its own card.
  if (project.room || (project.shell && project.shell.profile.length > 0)) return null;

  const catalogue = [...project.types, ...TYPICAL.filter((t) => !project.types.some((p) => p.id === t.id))];
  const type = catalogue.find((t) => t.id === pick) ?? project.types[project.types.length - 1] ?? catalogue[0];
  const usual = wall && type ? usualWalls(project, type) : null;
  const long = shape.long || usual?.long || 4;
  const shortSide = shape.long || shape.short ? shape.short : (usual?.short ?? 0);
  const height = shape.height || Math.min(wall?.height ?? 4, 6);
  const spread = shape.spread;
  const aim = shape.aim;
  const onGround = wall ? project.lums.filter((l) => l.pos[2] - wall.ground > wall.height + 0.3).length : 0;

  const setWall = (patch: Partial<Shell>) => apply((p) => ({ ...p, shell: { ...p.shell!, ...patch } }));

  const spread_ = () => {
    if (!type) return;
    apply((p) => placeOnWalls(p, { long, short: shortSide, height, type, spread, aim }));
    setPick(type.id);
  };

  const fit = () => {
    if (!type || !need) return;
    setBusy(true);
    // Let the button show its state before the search blocks the thread.
    setTimeout(() => {
      const fit = fitWalls(project, { type, need, heights: [height, Math.max(2, height * 0.75)] });
      setBusy(false);
      if (!fit) return;
      setReport(fit);
      apply(() => fit.project);
      setShape({ long: fit.place.long, short: fit.place.short, height: fit.place.height, spread: fit.place.spread ?? 0.6, aim: fit.place.aim ?? 'near' });
      setPick(type.id);
    }, 30);
  };

  if (!wall) {
    return (
      <section className="card">
        <h3>
          <Fence size={15} /> Стены вокруг площадки
        </h3>
        <More title="Как это считается">
          <p>
            Школьный двор часто огорожен: прожекторы ставят на стены, мачт на газоне нет, а стены
            возвращают часть света обратно. Считается так же, как купол.
          </p>
        </More>
        <button className="primary" onClick={() => apply((p) => withWalls(p, DEFAULT_WALLS))}>
          <Fence size={15} /> Оградить площадку стенами
        </button>
      </section>
    );
  }

  return (
    <section className="card">
      <h3>
        <Fence size={15} /> {wall.name} вокруг площадки
      </h3>
      <div className="grid-2">
        <NumberField
          label="Отступ от поля, м"
          value={Math.max(0, (wall.width - (project.field?.height ?? 20)) / 2)}
          min={0}
          max={30}
          step={0.5}
          digits={1}
          onCommit={(v) =>
            apply((p) =>
              withWalls(p, {
                setback: v,
                height: wall.height,
                roof: wall.roof ?? 'open',
                glazing: wall.glazing ?? 0,
                walls: wall.walls,
                ceiling: wall.ceiling,
                floor: wall.floor,
              }),
            )
          }
        />
        <NumberField label="Высота стен, м" value={wall.height} min={1} max={20} step={0.1} digits={1} onCommit={(v) => setWall({ height: v })} />
      </div>
      <label className="field">
        <span>Верх площадки</span>
        <select value={wall.roof ?? 'open'} onChange={(e) => setWall({ roof: e.target.value as Shell['roof'] })} aria-label="Верх площадки">
          {ROOFS.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid-2">
        <NumberField label="Окна, % стен" value={(wall.glazing ?? 0) * 100} min={0} max={95} step={5} digits={0} onCommit={(v) => setWall({ glazing: v / 100 })} />
        <NumberField label="ρ стен, %" value={wall.walls * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setWall({ walls: v / 100 })} />
        <NumberField label="ρ верха, %" value={wall.ceiling * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setWall({ ceiling: v / 100 })} />
        <NumberField label="ρ покрытия, %" value={wall.floor * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => setWall({ floor: v / 100 })} />
      </div>
      <p className="muted small" title="Окна — вылет света наружу: в отражении участвует только глухая часть стен. При открытом верхе свет уходит в небо">
        {wall.roof === 'open' ? 'Верх открыт: часть света уходит в небо' : 'Свет держат стены и верх'}
      </p>

      <div className="metrics">
        <div className="metric">
          <span>Отражённый свет</span>
          <b>{light ? `${formatLux(light.indirect)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На покрытие</span>
          <b>{light ? `${formatLux(light.floor)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На стены</span>
          <b>{light ? `${formatLux(light.walls)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На верх</span>
          <b>{light ? (light.ceiling ? `${formatLux(light.ceiling)} лк` : 'открыт') : '—'}</b>
        </div>
      </div>

      <h4 className="sub">
        <Lightbulb size={14} /> Светильники на стенах
      </h4>
      <div className="row spread">
        <span className="muted small">
          {project.lums.length ? `${project.lums.length} шт. · ${fmt(project.lums.reduce((s, l) => s + l.power, 0) / 1000, 1)} кВт` : 'ни одного'}
          {onGround > 0 && ` · ${onGround} вне стен`}
        </span>
      </div>
      <select value={type?.id ?? ''} onChange={(e) => setPick(e.target.value)} aria-label="Светильник на стены">
        <option value="">— выберите светильник —</option>
        {project.types.length > 0 && (
          <optgroup label="Из проекта">
            {project.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {Math.round(t.flux).toLocaleString('ru-RU')} лм
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Типовые (расчётная модель, не товар)">
          {TYPICAL.filter((t) => !project.types.some((p) => p.id === t.id)).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} — {Math.round(t.flux).toLocaleString('ru-RU')} лм
            </option>
          ))}
        </optgroup>
      </select>
      <div className="row">
        {([
          // A sensible number for the side, so the first click already lights the pitch: four or
          // five on a long fence, two or three behind the goals.
          ['all', 'По всему периметру', Math.max(2, long), Math.max(2, shortSide)],
          ['long', 'Только по длинным', Math.max(2, long), 0],
          ['short', 'Только за воротами', 0, Math.max(2, shortSide)],
        ] as const).map(([id, label, l, sh]) => {
          const on = id === 'all' ? shortSide > 0 && long > 0 : id === 'long' ? shortSide === 0 && long > 0 : long === 0;
          return (
            <button
              key={id}
              className={on ? 'primary' : undefined}
              title={`Светильники на заборе: ${label.toLowerCase()}`}
              onClick={() => apply((p) => placeOnWalls(p, { long: l, short: sh, height, type: type!, spread, aim }))}
              disabled={!type}
            >
              {on ? '● ' : '○ '}
              {label}
            </button>
          );
        })}
      </div>
      <div className="grid-2">
        <NumberField label="На длинную стену" value={long} min={0} max={16} step={1} digits={0} onCommit={(v) => setShape({ ...shape, long: v, short: shortSide, height, spread, aim })} />
        <NumberField label="На короткую стену" value={shortSide} min={0} max={8} step={1} digits={0} onCommit={(v) => setShape({ ...shape, long, short: v, height, spread, aim })} />
        <NumberField label="Высота, м" value={height} min={1.5} max={wall.height} step={0.1} digits={2} onCommit={(v) => setShape({ ...shape, long, short: shortSide, height: v, spread, aim })} />
        <NumberField label="Дальность прицела" value={spread} min={0.1} max={1} step={0.05} digits={2} onCommit={(v) => setShape({ ...shape, long, short: shortSide, height, spread: v, aim })} />
      </div>
      <label className="field">
        <span>Куда светит</span>
        <select value={aim} onChange={(e) => setShape({ ...shape, long, short: shortSide, height, spread, aim: e.target.value as 'near' | 'across' })} aria-label="Прицел прожекторов на стенах">
          <option value="near">на свою половину — широкая заливка</option>
          <option value="across">на противоположную половину</option>
        </select>
      </label>
      <div className="row">
        <button className="primary" onClick={spread_} disabled={!type}>
          <Lightbulb size={15} /> Расставить на стены
        </button>
        <button onClick={fit} disabled={!type || !need || busy} title={need ? 'Подобрать число прожекторов под норму' : 'Сначала выберите норму'}>
          <Wand2 size={15} /> {busy ? 'Считаю…' : 'Подобрать под норму'}
        </button>
      </div>
      <More title="Как ставить">
        <p>
          Прожекторы крепятся к стене изнутри на заданной высоте; короткие стены можно оставить без них.
          «Дальность прицела» — как далеко от стены падает центр пятна: 0 — у стены, 1 — у
          противоположной. Для площадки 40 × 20 м ровнее всего заливка «на свою половину» с дальностью
          0,6–0,75: свет двух стен перекрывается в середине.
        </p>
      </More>
      {report && (
        <div className={report.met ? 'advice' : 'advice bad'}>
          <p>
            {report.met ? 'Норма выполняется' : 'Норму не выполнить'}: {report.count} шт., {fmt(report.power, 1)} кВт, Eср{' '}
            {formatLux(report.avg)} лк, мин/ср {fmt(report.u0, 2)}
            {need ? ` / ${formatLux(need.avg)} лк` : ''}
            {standard ? ` (${standard.name})` : ''}
          </p>
          <More title="Раскладка и запас">
            <p>
              По {report.place.long} на длинную стену и {report.place.short} на короткую, высота{' '}
              {short(report.place.height)} м
              {report.place.aim === 'near' ? ', заливка на свою половину' : ', прицел на противоположную половину'}.
              {need && report.met && report.avg > need.avg * 1.3 &&
                ` Запас — плата за равномерность: на ширине ${short(
                  project.field?.height ?? wall.width,
                )} м при стенах ${short(report.place.height)} м ровность ${fmt(need.u2 ?? 0, 1)} иначе не набирается. Поднимите стены — прожекторов нужно меньше.`}
              {!report.met &&
                ' Попробуйте стены повыше, светильник пошире лучом или добавьте прожекторы на короткие стены.'}
            </p>
          </More>
        </div>
      )}
      <button className="link" onClick={() => apply(withoutWalls)}>
        убрать стены и считать как открытое поле
      </button>
    </section>
  );
}
