import { useMemo } from 'react';
import { Copy, MousePointerClick, SquarePlus, Trash2 } from 'lucide-react';
import type { Project } from '../model';
import type { Stats } from '../calc/illuminance';
import { formatLux, short } from '../render/colormap';
import { SPORTS, sportById } from '../calc/sports';
import { MARKINGS, markingName, markingOfSport } from '../render/markings';
import { duplicatePlane, planeAngle, planeOf, removePlane, updatePlane } from '../project/planes';
import { mastsOnPlane } from '../project/edit';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  /** The plane the plan and the numbers work with. */
  selected?: string;
  onSelect: (id: string) => void;
  apply: (fn: (p: Project) => Project) => void;
  /** Illuminance of every plane, so the list shows what each one is worth. */
  results: Map<string, Stats>;
  /** True while the plan waits for a rectangle to be dragged. */
  drawing: boolean;
  onDrawing: (v: boolean) => void;
  /** Opens the labelled window «Новая плоскость». */
  onNew: () => void;
}

/**
 * Calculation planes: the surfaces the light is judged on. A project can carry several — a pitch,
 * a training area beside it, a vertical plane for the spectators — and each is sampled, averaged and
 * shown on its own. Sizes, turn and height are numbers here; the rectangle itself can be dragged on
 * the plan.
 */
export default function PlaneCard({ project, selected, onSelect, apply, results, drawing, onDrawing, onNew }: Props) {
  const current = planeOf(project, selected);
  const turn = current ? (planeAngle(current) * 180) / Math.PI : 0;
  const countless = useMemo(() => project.grids.length < 2, [project.grids.length]);

  return (
    <section className="card">
      <div className="row spread">
        <h3>Плоскости</h3>
        <span className="muted small">
          {project.grids.length} {project.grids.length === 1 ? 'плоскость' : project.grids.length < 5 ? 'плоскости' : 'плоскостей'}
        </span>
      </div>
      <p className="muted small">
        Освещённость считается на плоскости. Нарисуйте прямоугольник на плане или впишите размеры числами — плоскостей в проекте может быть сколько угодно. Углы выбранной плоскости тянутся мышью.
      </p>

      <button
        className={drawing ? 'primary' : undefined}
        onClick={() => onDrawing(!drawing)}
        title="Потяните мышью по плану: от угла к углу, затем окно спросит название и высоту"
      >
        <MousePointerClick size={15} /> {drawing ? 'Отменить рисование' : 'Нарисовать плоскость'}
      </button>
      <button onClick={onNew} title="Окно с названием, размером, высотой и разметкой плоскости">
        <SquarePlus size={15} /> Новая плоскость…
      </button>
      {drawing && <div className="muted small">Потяните мышью по плану от одного угла к другому. Shift — шаг 10 см.</div>}

      <div className="group-list">
        {project.grids.map((g) => (
          <button
            key={g.id}
            className={g.id === current?.id ? 'plane-row active' : 'plane-row'}
            onClick={() => onSelect(g.id)}
            title={`${g.name} · ${formatLux(results.get(g.id)?.avg ?? 0)} лк`}
          >
            <i style={{ background: g.id === current?.id ? 'var(--accent)' : 'rgba(120,160,230,0.7)' }} />
            <span className="plane-title">
              <span>{g.name}</span>
              <small>
                {short(g.width)} × {short(g.height)} м
                {g.marking ? ` · ${markingName(g.marking).split(' ')[0].toLowerCase()}` : ''}
              </small>
            </span>
            <b>{formatLux(results.get(g.id)?.avg ?? 0)} лк</b>
          </button>
        ))}
      </div>

      {current && (
        <>
          <h4 className="sub">Размеры и место</h4>
          <label className="plane-size">
            <span className="muted small">размер из списка</span>
            <select
              value=""
              aria-label="Типовой размер площадки"
              onChange={(e) => {
                // A court from the rules of the sport: the size only, the place and the turn stay.
                const sport = sportById(e.target.value);
                // A size from the rule book comes with its own lines: volleyball 18 × 9 is drawn
                // as a volleyball court, not as a pitch squeezed into 18 m.
                if (sport) apply((p) => updatePlane(p, current.id, { width: sport.length, height: sport.width, marking: markingOfSport(sport.id) }));
              }}
            >
              <option value="">— выберите —</option>
              {SPORTS.map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}, м
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span title="Какой спорт нарисован на этой плоскости. «Как у объекта» — линии площадки проекта">Разметка плоскости</span>
            <select
              value={current.marking ?? ''}
              onChange={(e) => apply((p) => updatePlane(p, current.id, { marking: e.target.value }))}
            >
              <option value="">как у объекта</option>
              {MARKINGS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <div className="row wrap small-row">
            <NumberField label="длина, м" value={current.width} min={0.5} max={500} step={0.5} onCommit={(v) => apply((p) => updatePlane(p, current.id, { width: v }))} />
            <NumberField label="ширина, м" value={current.height} min={0.5} max={500} step={0.5} onCommit={(v) => apply((p) => updatePlane(p, current.id, { height: v }))} />
            <NumberField label="поворот, °" value={turn} min={-180} max={180} step={5} digits={0} onCommit={(v) => apply((p) => updatePlane(p, current.id, { angle: (v * Math.PI) / 180 }))} />
          </div>
          <p className="muted small">
            Длина и ширина меняются от центра плоскости: привязанные мачты остаются на своих местах. X и Y двигают её вместе с
            мачтами, поворот идёт вокруг того же центра и уводит их с собой, высота мачт не меняется.
          </p>
          <div className="row wrap small-row">
            <NumberField label="X центра, м" value={current.center[0]} step={0.5} onCommit={(v) => apply((p) => updatePlane(p, current.id, { x: v }))} />
            <NumberField label="Y центра, м" value={current.center[1]} step={0.5} onCommit={(v) => apply((p) => updatePlane(p, current.id, { y: v }))} />
            <NumberField label="высота, м" value={current.center[2]} min={-20} max={200} step={0.1} onCommit={(v) => apply((p) => updatePlane(p, current.id, { z: v }))} />
          </div>
          <p className="muted small">
            {current.nx} × {current.ny} точек · шаг {short(current.width / current.nx)} × {short(current.height / current.ny)} м
            {current.saved ? ' · значения DIALux' : ''}
          </p>
          {(() => {
            const bound = mastsOnPlane(project, current.id);
            if (!bound.length) return <p className="muted small">Мачт на этой плоскости нет: она судится светом соседних.</p>;
            return (
              <p className="muted small" title="Мачта, привязанная к плоскости, едет вместе с ней и уходит вместе с ней">
                Мачт на плоскости: {bound.length} — двигаются, поворачиваются и удаляются вместе с ней.
              </p>
            );
          })()}
          <div className="row wrap">
            <button
              title="Ещё одна такая же плоскость рядом"
              onClick={() => {
                const copy = duplicatePlane(project, current.id);
                apply(() => copy.project);
                if (copy.grid) onSelect(copy.grid.id);
              }}
            >
              <Copy size={14} /> Дублировать
            </button>
            <button className="ghost" disabled={countless} onClick={() => apply((p) => removePlane(p, current.id))} title={countless ? 'Последнюю плоскость убрать нельзя' : 'Убрать плоскость вместе с привязанными к ней мачтами'}>
              <Trash2 size={14} /> Удалить
            </button>
          </div>
        </>
      )}
    </section>
  );
}
