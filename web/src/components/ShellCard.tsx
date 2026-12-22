import { Tent } from 'lucide-react';
import { useMemo } from 'react';
import { roomLight } from '../calc/indoor';
import type { Project, Shell } from '../model';
import { fmt, formatLux } from '../render/colormap';
import { NumberField } from './NumberField';

interface Props {
  project: Project;
  apply: (fn: (p: Project) => Project) => void;
}

/**
 * The tent or dome read from the drawing. Its size and the reflectances of its surfaces decide how
 * much light comes back from the shell; without them only the direct light would be counted.
 */
export default function ShellCard({ project, apply }: Props) {
  const shell = project.shell;
  const light = useMemo(() => (shell ? roomLight(project, { ...shell, plane: 0, kind: shell.name }) : null), [project, shell]);
  // Only an enclosure read from the drawing; walls made by hand have their own card.
  if (!shell || shell.profile.length === 0) return null;
  const set = (patch: Partial<Shell>) => apply((p) => ({ ...p, shell: { ...p.shell!, ...patch } }));

  return (
    <section className="card">
      <h3>
        <Tent size={15} /> {shell.name} из чертежа
      </h3>
      <p className="muted small">
        Замкнутая оболочка найдена в 3D-модели проекта: {fmt(shell.length, 1)} × {fmt(shell.width, 1)} м, высота{' '}
        {fmt(shell.height, 2)} м, центр [{fmt(shell.center[0], 1)}; {fmt(shell.center[1], 1)}]. Свет внутри неё
        отражается от пола, стен и купола, поэтому к прямому расчёту добавляется отражённый.
      </p>
      <div className="grid-2">
        <NumberField label="Длина, м" value={shell.length} min={2} max={400} step={0.1} digits={1} onCommit={(v) => set({ length: v })} />
        <NumberField label="Ширина, м" value={shell.width} min={2} max={400} step={0.1} digits={1} onCommit={(v) => set({ width: v })} />
        <NumberField label="Высота, м" value={shell.height} min={2} max={60} step={0.1} digits={1} onCommit={(v) => set({ height: v })} />
        <NumberField label="Уровень пола, м" value={shell.ground} min={-5} max={20} step={0.1} digits={2} onCommit={(v) => set({ ground: v })} />
      </div>
      <div className="grid-2">
        <NumberField label="ρ купола, %" value={shell.ceiling * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => set({ ceiling: v / 100 })} />
        <NumberField label="ρ стен, %" value={shell.walls * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => set({ walls: v / 100 })} />
        <NumberField label="ρ пола, %" value={shell.floor * 100} min={0} max={90} step={5} digits={0} onCommit={(v) => set({ floor: v / 100 })} />
        <div className="metric">
          <span>Поток на пол</span>
          <b>{light ? `${fmt(light.utilization * 100, 0)} %` : '—'}</b>
        </div>
      </div>
      <div className="metrics">
        <div className="metric">
          <span>Отражённый свет</span>
          <b>{light ? `${formatLux(light.indirect)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На пол прямой</span>
          <b>{light ? `${formatLux(light.floor)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На стены</span>
          <b>{light ? `${formatLux(light.walls)} лк` : '—'}</b>
        </div>
        <div className="metric">
          <span>На купол</span>
          <b>{light ? `${formatLux(light.ceiling)} лк` : '—'}</b>
        </div>
      </div>
      <p className="muted small">
        Отражённый свет считается как средняя по объёму величина: поток, упавший на пол, стены и купол,
        распределяется по всем поверхностям рядом отражений. Форму световых пятен на куполе модель не
        воспроизводит; для белой мембраны обычно берут ρ = 50–60 %, для травы — 20 %.
      </p>
      <p className="muted small">
        Автоподбор освещения ставит обычные мачты по земле — под куполом так не делают. Подвесы под
        оболочкой задаются вручную: точку подвеса и высоту можно поправить в списке «Мачты», там
        прожекторы показаны по одному.
      </p>
    </section>
  );
}
