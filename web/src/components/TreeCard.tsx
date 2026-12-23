/**
 * «Дерево проекта» — the whole object in one list, as DIALux shows it.
 *
 * The plan is good for placing things and poor for finding them: a mast behind a stand or a plane
 * hidden under another is one line here. Every line is a way in — a click selects the mast or the
 * plane, and the panels on the right follow the pick.
 */
import { useState } from 'react';
import { Box, ChevronDown, ChevronRight, Grid3x3, Lightbulb, Rows3 } from 'lucide-react';
import type { Project } from '../model';
import type { Stats } from '../calc/illuminance';
import { masts } from '../project/edit';
import { planeOf, planeAngle } from '../project/planes';
import { formatLux, short } from '../render/colormap';
import { markingName } from '../render/markings';

interface Props {
  project: Project;
  /** The object the plan or the 3D picture has selected. */
  selection: { mast?: number; lum?: number; plane?: string; stand?: number; building?: number; decor?: string };
  /** The plane the numbers work with. */
  gridId?: string;
  onPickMast: (mast: number, lum?: number) => void;
  onPickPlane: (id: string) => void;
  /** A stand, a block of a building, a ready-made model: everything is picked by a click. */
  onPickStand: (index: number) => void;
  onPickBuilding: (index: number) => void;
  onPickDecor: (id: string) => void;
  /** Illuminance of every plane, so the lines say what each one is worth. */
  results: Map<string, Stats>;
}

type Group = 'lums' | 'masts' | 'planes' | 'scene';

export function TreeCard({ project, selection, gridId, onPickMast, onPickPlane, onPickStand, onPickBuilding, onPickDecor, results }: Props) {
  const [open, setOpen] = useState<Set<Group>>(() => new Set<Group>(['masts', 'planes']));
  const poles = masts(project);
  const lampTypes = project.types
    .map((type) => ({ type, count: project.lums.filter((l) => l.typeId === type.id).length }))
    .filter((t) => t.count > 0);

  const toggle = (group: Group) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const branch = (group: Group, icon: React.ReactNode, title: string, count: number, children: React.ReactNode) => {
    const shown = open.has(group);
    return (
      <div className="tree-branch">
        <button className="tree-row" onClick={() => toggle(group)} aria-expanded={shown}>
          {shown ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {icon}
          <span className="tree-title">{title}</span>
          <b className="tree-count">{count}</b>
        </button>
        {shown && <div className="tree-children">{children}</div>}
      </div>
    );
  };

  return (
    <section className="card">
      <div className="row spread">
        <h3>Дерево проекта</h3>
        <span className="muted small">{project.room ? 'помещение' : 'площадка'}</span>
      </div>
      <p className="muted small">
        Всё, что есть в объекте, одним списком: щёлкните строку — мачта или плоскость выберется на плане.
        Так же устроено дерево проекта в DIALux.
      </p>

      <div className="tree">
        <div className="tree-root" title={project.name}>
          <Box size={14} />
          <span>{project.name}</span>
        </div>

        {branch(
          'lums',
          <Lightbulb size={13} />,
          'Светильники',
          project.lums.length,
          lampTypes.map(({ type, count }) => (
            <div className="tree-row static" key={type.id} title={`${type.name}: ${count} шт.`}>
              <span className="tree-dot" />
              <span className="tree-title">{type.name}</span>
              <em>{count} шт.</em>
            </div>
          )),
        )}

        {branch(
          'masts',
          <Rows3 size={13} />,
          'Мачты',
          poles.length,
          // Masts stand under the plane they are bound to: a plane moves and its masts go with it.
          [
            ...project.grids.map((grid) => ({
              key: grid.id,
              name: grid.name,
              list: poles.filter((m) => m.lums[0]?.plane === grid.id),
            })),
            { key: 'none', name: 'не привязаны', list: poles.filter((m) => !m.lums[0]?.plane) },
          ]
            .filter((group) => group.list.length)
            .map((group) => (
              <div key={group.key}>
                <div className="tree-row static" title="Мачты этого поля едут вместе с ним и уходят вместе с ним">
                  <span className="tree-dot" />
                  <span className="tree-title muted">{group.name}</span>
                  <em>{group.list.length}</em>
                </div>
                {group.list.map((mast) => (
                  <button
                    key={mast.id}
                    className={selection.mast === mast.id ? 'tree-row active' : 'tree-row'}
                    onClick={() => onPickMast(mast.id)}
                    title={`Мачта М${poles.indexOf(mast) + 1}: X ${short(mast.x)}, Y ${short(mast.y)}, высота ${short(mast.z)} м${
                      mast.fixed ? ' — закреплена: двигаются только приборы' : ''
                    }`}
                  >
                    <span className="tree-dot" />
                    <span className="tree-title">М{poles.indexOf(mast) + 1}</span>
                    <em>
                      {short(mast.z)} м · {mast.lums.length} св.{mast.fixed ? ' · замок' : ''}
                    </em>
                  </button>
                ))}
              </div>
            )),
        )}

        {branch(
          'planes',
          <Grid3x3 size={13} />,
          'Плоскости',
          project.grids.length,
          project.grids.map((grid) => (
            <button
              key={grid.id}
              className={
                grid.id === selection.plane || (selection.plane === undefined && grid.id === planeOf(project, gridId)?.id)
                  ? 'tree-row active'
                  : 'tree-row'
              }
              onClick={() => onPickPlane(grid.id)}
              title={`${grid.name}: ${grid.nx} × ${grid.ny} точек, высота ${short(grid.center[2])} м`}
            >
              <span className="tree-dot" />
              <span className="tree-title">
                {grid.name}
                <small>
                  {short(grid.width)} × {short(grid.height)} м
                  {grid.marking ? ` · ${markingName(grid.marking).split(' ')[0].toLowerCase()}` : ''}
                  {planeAngle(grid) ? ` · ${Math.round((planeAngle(grid) * 180) / Math.PI)}°` : ''}
                </small>
              </span>
              <em>{formatLux(results.get(grid.id)?.avg ?? 0)} лк</em>
            </button>
          )),
        )}

        {(project.stands?.length || project.buildings?.length || project.shell || project.room || project.decor?.length) && (
          <div className="tree-branch">
            <div className="tree-row static">
              <span className="tree-dot" />
              <span className="tree-title">Сцена</span>
              <b className="tree-count">
                {(project.stands?.length ?? 0) +
                  (project.buildings?.length ?? 0) +
                  (project.shell ? 1 : 0) +
                  (project.room ? 1 : 0) +
                  (project.decor?.length ?? 0)}
              </b>
            </div>
            <div className="tree-children">
              {project.room && (
                <div className="tree-row static">
                  <span className="tree-dot" />
                  <span className="tree-title">Помещение {short(project.room.length)} × {short(project.room.width)} × {short(project.room.height)} м</span>
                </div>
              )}
              {project.shell && (
                <div className="tree-row static">
                  <span className="tree-dot" />
                  <span className="tree-title">{project.shell.name}</span>
                  <em>{short(project.shell.length)} × {short(project.shell.width)} м</em>
                </div>
              )}
              {project.buildings?.map((block, k) => (
                <button
                  key={`b${k}`}
                  className={selection.building === k ? 'tree-row active' : 'tree-row'}
                  onClick={() => onPickBuilding(k)}
                  title={`Блок ${k + 1}: ${short(block.w)} × ${short(block.d)} м, высота ${short(block.h)} м`}
                >
                  <span className="tree-dot" />
                  <span className="tree-title">Блок {k + 1}</span>
                  <em>{short(block.h)} м</em>
                </button>
              ))}
              {project.stands?.map((stand, k) => (
                <button
                  key={`${stand.side}-${k}`}
                  className={selection.stand === k ? 'tree-row active' : 'tree-row'}
                  onClick={() => onPickStand(k)}
                  title="Трибуна: ряды, козырёк и место — в карточке «Проект»"
                >
                  <span className="tree-dot" />
                  <span className="tree-title">Трибуна {stand.side === 'north' ? 'север' : stand.side === 'south' ? 'юг' : stand.side === 'east' ? 'восток' : 'запад'}</span>
                  <em>{stand.rows} ряд.</em>
                </button>
              ))}
              {project.decor?.map((model) => (
                <button
                  key={model.id}
                  className={selection.decor === model.id ? 'tree-row active' : 'tree-row'}
                  onClick={() => onPickDecor(model.id)}
                  title="Готовая 3D-модель: убрать или поставить — в карточке «3D-модели»"
                >
                  <span className="tree-dot" />
                  <span className="tree-title">{model.name}</span>
                  <em>3D</em>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
