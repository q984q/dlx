/**
 * «Новая плоскость» — the labelled window a calculation plane is made in.
 *
 * A rectangle dragged on the plan is not yet a plane: it has no name, no height, no game and no
 * idea of what it is for. DIALux asks for all of that in a dialogue with a label next to every
 * number, and so does this window — while the numbers drawn with the mouse are already in place.
 */
import { useMemo, useState } from 'react';
import { SquarePlus, X } from 'lucide-react';
import { standardById } from '../calc/standards';
import { SPORTS, sportById } from '../calc/sports';
import type { Project } from '../model';
import { MAX_PLANE, MIN_PLANE, planeName, sampleSize, type Corners, type PlaneShape } from '../project/planes';
import { fmt, short } from '../render/colormap';
import { MARKINGS, markingName, markingOfSport } from '../render/markings';
import { NumberField } from './NumberField';

export interface PlaneDraft {
  name: string;
  shape: PlaneShape;
  /** Underlay of the plane; absent means «as the object». */
  marking?: string;
}

interface Props {
  project: Project;
  /** A rectangle dragged on the plan: its size and place are already in the fields. */
  corners?: Corners;
  onClose: () => void;
  onCreate: (draft: PlaneDraft) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;

export function PlaneDialog({ project, corners, onClose, onCreate }: Props) {
  const field = project.field;
  const main = project.grids[0];

  /** What the plan already told us, or a plane of a sensible size in the middle of the object. */
  const start = useMemo(() => {
    if (corners) {
      const width = clamp(round(Math.abs(corners.x1 - corners.x0)), MIN_PLANE, MAX_PLANE);
      const height = clamp(round(Math.abs(corners.y1 - corners.y0)), MIN_PLANE, MAX_PLANE);
      return {
        x: round((corners.x0 + corners.x1) / 2),
        y: round((corners.y0 + corners.y1) / 2),
        width,
        height,
      };
    }
    const width = clamp(round(field?.width ?? main?.width ?? 20), MIN_PLANE, MAX_PLANE);
    const height = clamp(round(field?.height ?? main?.height ?? 10), MIN_PLANE, MAX_PLANE);
    return { x: field?.center[0] ?? main?.center[0] ?? 0, y: field?.center[1] ?? main?.center[1] ?? 0, width, height };
  }, [corners, field, main]);

  const [name, setName] = useState(() => planeName(project));
  const [width, setWidth] = useState(start.width);
  const [height, setHeight] = useState(start.height);
  const [x, setX] = useState(start.x);
  const [y, setY] = useState(start.y);
  const [z, setZ] = useState(field?.center[2] ?? main?.center[2] ?? 0);
  const [angle, setAngle] = useState(0);
  const [marking, setMarking] = useState('');

  const [nx, ny] = sampleSize(width, height);
  const game = marking ? markingName(marking) : `как у объекта${project.marking ? ` (${markingName(project.marking)})` : ''}`;
  const std = standardById(project.standard ?? '')?.name;

  const create = () =>
    onCreate({
      name: name.trim() || planeName(project),
      shape: { width, height, x, y, z, angle: (angle * Math.PI) / 180 },
      marking: marking || undefined,
    });

  return (
    <div className="output-backdrop" onClick={onClose}>
      <div
        className="output-dialog plane-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Новая плоскость"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>Новая плоскость</h2>
          <button className="icon ghost" onClick={onClose} aria-label="Закрыть" title="Закрыть">
            <X size={15} />
          </button>
        </header>
        <p className="muted small">
          Плоскость — поверхность, на которой проверяется освещённость. {corners ? 'Размер и место взяты из прямоугольника, нарисованного на плане: поправьте, если нужно.' : 'Впишите размеры и место числами.'}
          {std ? ` Норма проекта: ${std}.` : ''}
        </p>

        <div className="plane-form">
          <label className="field wide">
            <span title="Как плоскость называется в списке, на плане и в отчёте">Название</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Площадка, волейбол, трибуна…" autoFocus />
          </label>

          <label className="field wide">
            <span title="Размер из правил вида спорта: ширина и длина встанут сами">Размер из списка видов</span>
            <select
              value=""
              onChange={(e) => {
                const sport = sportById(e.target.value);
                if (!sport) return;
                setWidth(sport.length);
                setHeight(sport.width);
                setMarking(markingOfSport(sport.id));
                if (!name.trim() || name === planeName(project)) setName(sport.name);
              }}
            >
              <option value="">— выберите —</option>
              {SPORTS.map((sport) => (
                <option key={sport.id} value={sport.id}>
                  {sport.name}, {short(sport.length)} × {short(sport.width)} м
                </option>
              ))}
            </select>
          </label>

          <label className="field wide">
            <span title="Какие линии нарисовать внутри этой плоскости">Разметка плоскости</span>
            <select value={marking} onChange={(e) => setMarking(e.target.value)}>
              <option value="">как у объекта</option>
              {MARKINGS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          <h3 className="sub">Размер</h3>
          <NumberField label="длина, м" value={width} min={MIN_PLANE} max={MAX_PLANE} step={0.5} onCommit={setWidth} />
          <NumberField label="ширина, м" value={height} min={MIN_PLANE} max={MAX_PLANE} step={0.5} onCommit={setHeight} />
          <NumberField label="поворот, °" value={angle} min={-180} max={180} step={5} digits={0} onCommit={setAngle} />

          <h3 className="sub">Место</h3>
          <NumberField label="X центра, м" value={x} step={0.5} onCommit={setX} />
          <NumberField label="Y центра, м" value={y} step={0.5} onCommit={setY} />
          <NumberField label="высота, м" value={z} min={-20} max={200} step={0.1} onCommit={setZ} />
        </div>

        <p className="muted small plane-form-note">
          Сетка: {nx} × {ny} точек, шаг {short(width / nx)} × {short(height / ny)} м — её видно в таблице и на графике
          значений. Разметка: {game}. Точки считаются по фотометрии светильников проекта.
        </p>

        <footer>
          <span className="muted small">
            шаг сетки задаётся размером: {fmt(width * height, 1)} м²
          </span>
          <span className="grow" />
          <button onClick={onClose}>Отмена</button>
          <button className="primary" onClick={create}>
            <SquarePlus size={15} /> Создать плоскость
          </button>
        </footer>
      </div>
    </div>
  );
}
