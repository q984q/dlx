import { CircleDot, Crosshair, Grid3x3, Link2, Rows3, Spline, Ungroup } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Project } from '../model';
import {
  aimAll,
  aimGroup,
  attachToMast,
  clearGroups,
  detachLums,
  groupsOf,
  idsOf,
  layoutGroup,
  splitByCount,
  splitByMast,
  splitByRow,
  splitBySide,
  type LayoutKind,
} from '../project/groups';
import { masts } from '../project/edit';
import { More } from './More';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  /** The group whose lamps the panel tunes, if one was picked on the plan or in the list. */
  selected?: string;
  onSelect: (id?: string) => void;
  apply: (fn: (p: Project) => Project) => void;
}

/**
 * Groups of luminaires: split a scheme into parts, hang a part on a mast, lay it out in a row, a
 * ring, an arc or a grid, and aim the beams without moving a single lamp by hand.
 */
export default function GroupCard({ project, selected, onSelect, apply }: Props) {
  const groups = useMemo(() => groupsOf(project), [project]);
  const current = groups.find((g) => g.id === selected) ?? groups[0];
  const poles = useMemo(() => masts(project), [project]);
  /** How many lamps go into one group when the split is by packets. */
  const [size, setSize] = useState(4);
  /** Radius of the ring of lamps hung on a mast, m. */
  const [arm, setArm] = useState(1.2);
  const [axis, setAxis] = useState<'long' | 'short'>('long');
  /** Whether a figure is built around the group itself or around the lit area. */
  const [pivot, setPivot] = useState<'group' | 'area'>('group');
  const [step, setStep] = useState(0);
  const [radius, setRadius] = useState(0);
  const [degrees, setDegrees] = useState(180);
  const [cols, setCols] = useState(0);
  /** Aim the beams at their own share of the area right after the lamps are laid out. */
  const [thenAim, setThenAim] = useState(true);
  const [pick, setPick] = useState('');

  if (project.lums.length < 2) return null;

  // The nearest mast is the one a group most likely belongs on: offer it first.
  const nearest = current
    ? poles.reduce((best, m) => (Math.hypot(m.x - current.x, m.y - current.y) < Math.hypot(best.x - current.x, best.y - current.y) ? m : best), poles[0])
    : undefined;
  const target = pick ? poles.find((m) => String(m.id) === pick) : nearest;
  const split = (fn: (p: Project) => Project) =>
    apply((p) => {
      const next = fn(p);
      const first = groupsOf(next)[0];
      if (first) onSelect(first.id);
      return next;
    });

  const lay = (kind: LayoutKind) => {
    if (!current) return;
    apply((p) => {
      const area = p.field ?? p.grids[0];
      const centre = pivot === 'area' && area ? ([area.center[0], area.center[1]] as [number, number]) : undefined;
      const laid = layoutGroup(p, current.id, kind, { axis, step, radius, degrees, cols, center: centre });
      return thenAim ? aimGroup(laid, current.id) : laid;
    });
  };

  return (
    <section className="card">
      <div className="row spread">
        <h3>Группы светильников</h3>
        {groups.length > 0 && <span className="muted small">{groups.length}</span>}
      </div>

      <button
        title="Навести каждый светильник на его долю освещаемой площади — без ручной правки углов"
        onClick={() => apply((p) => aimAll(p))}
      >
        <Crosshair size={15} /> Настроить все лучи
      </button>

      <div className="row wrap">
        <button
          title={project.room ? 'Каждый ряд светильников — своя группа' : 'Каждая мачта со своими прожекторами — своя группа'}
          onClick={() => split((p) => (project.room ? splitByRow(p) : splitByMast(p)))}
        >
          <Rows3 size={15} /> {project.room ? 'По рядам' : 'По мачтам'}
        </button>
        {!project.room && (
          <button title="Четыре сектора площадки: по одному на угол" onClick={() => split((p) => splitBySide(p))}>
            <Grid3x3 size={15} /> По секторам
          </button>
        )}
        <button title={`Группы по ${size} светильников`} onClick={() => split((p) => splitByCount(p, size))}>
          <Ungroup size={15} /> По {size}
        </button>
      </div>
      <div className="row wrap small-row">
        <NumberField label="в группе" value={size} min={1} max={96} step={1} digits={0} onCommit={(v) => setSize(Math.round(v))} />
        {groups.length > 0 && (
          <button className="link" onClick={() => apply((p) => clearGroups(p))} title="Убрать все группы">
            сбросить группы
          </button>
        )}
      </div>

      {groups.length === 0 && (
        <p className="muted small">
          Групп пока нет: «{project.room ? 'По рядам' : 'По мачтам'}» разложит светильники по группам, чтобы включать их по частям.
        </p>
      )}

      {groups.length > 0 && (
        <div className="group-list">
          {groups.map((g) => (
            <button
              key={g.id}
              className={g.id === current?.id ? 'group-row active' : 'group-row'}
              onClick={() => onSelect(g.id)}
              title={`${g.lums.length} шт · X ${g.x.toFixed(1)} · Y ${g.y.toFixed(1)}`}
            >
              <i style={{ background: g.color }} />
              <span>{g.name}</span>
              <b>{g.lums.length}</b>
            </button>
          ))}
        </div>
      )}

      {current && (
        <>
          <h4 className="sub">{current.name}: раскладка</h4>
          <label className="field">
            <span>Фигура вокруг</span>
            <select value={pivot} onChange={(e) => setPivot(e.target.value as 'group' | 'area')}>
              <option value="group">группы</option>
              <option value="area">площадки</option>
            </select>
          </label>
          <div className="row wrap">
            <button title="В линию — в длину или поперёк площадки" onClick={() => lay('line')}>
              <Rows3 size={15} /> В линию
            </button>
            <button title="По кругу — ровный венец светильников" onClick={() => lay('circle')}>
              <CircleDot size={15} /> В круг
            </button>
            <button title="По дуге — часть круга" onClick={() => lay('arc')}>
              <Spline size={15} /> В дугу
            </button>
            <button title="Сеткой — ровные ряды и колонки" onClick={() => lay('grid')}>
              <Grid3x3 size={15} /> Сеткой
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={thenAim} onChange={(e) => setThenAim(e.target.checked)} />
            <span>сразу навести лучи</span>
          </label>

          <More title="Размеры фигуры">
            <div className="row wrap">
              <label className="field">
                <span>Линия</span>
                <select value={axis} onChange={(e) => setAxis(e.target.value as 'long' | 'short')}>
                  <option value="long">в длину</option>
                  <option value="short">поперёк</option>
                </select>
              </label>
              <NumberField label="шаг, м" value={step} min={0} max={200} step={0.5} digits={1} onCommit={setStep} />
              <NumberField label="радиус, м" value={radius} min={0} max={200} step={0.5} digits={1} onCommit={setRadius} />
              <NumberField label="дуга, °" value={degrees} min={1} max={360} step={15} digits={0} onCommit={setDegrees} />
              <NumberField label="колонок" value={cols} min={0} max={96} step={1} digits={0} onCommit={(v) => setCols(Math.round(v))} />
            </div>
            <p className="muted small">0 — размер подбирается по площади: шаг по длине, радиус по короткой стороне.</p>
          </More>

          <h4 className="sub">Крепление к мачтам</h4>
          {poles.length > 0 ? (
            <>
              <div className="row wrap">
                <label className="field">
                  <span>Мачта</span>
                  <select value={pick || (target ? String(target.id) : '')} onChange={(e) => setPick(e.target.value)}>
                    {poles.map((m) => (
                      <option key={m.id} value={m.id}>
                        {(project.room ? 'С' : 'М') + (m.id + 1)} · {m.lums.length} шт · {m.z.toFixed(0)} м
                      </option>
                    ))}
                  </select>
                </label>
                <NumberField label="вынос, м" value={arm} min={0.2} max={10} step={0.1} digits={1} onCommit={setArm} />
              </div>
              <div className="row wrap">
                <button
                  disabled={!target}
                  title="Повесить светильники группы на мачту: кольцом вокруг её верха, прицелы остаются на месте"
                  onClick={() =>
                    current &&
                    target &&
                    apply((p) => attachToMast(p, idsOf(p, current.id), target.id, arm))
                  }
                >
                  <Link2 size={15} /> Прикрепить к мачте
                </button>
                <button
                  title="Снять светильники с мачт: каждый станет отдельной точкой крепления и его можно расставить свободно"
                  onClick={() => current && apply((p) => detachLums(p, idsOf(p, current.id)))}
                >
                  <Ungroup size={15} /> Снять с мачт
                </button>
              </div>
            </>
          ) : (
            <p className="muted small">Сначала поставьте мачту на плане.</p>
          )}

          <div className="row wrap">
            <button
              title="Навести светильники этой группы на её долю площади"
              onClick={() => current && apply((p) => aimGroup(p, current.id))}
            >
              <Crosshair size={15} /> Лучи группы
            </button>
          </div>
        </>
      )}
      {!groups.length && (
        <p className="muted small">
          Разбейте светильники на группы, чтобы расставлять и наводить их частями: линией, кругом, дугой или сеткой.
        </p>
      )}
    </section>
  );
}
