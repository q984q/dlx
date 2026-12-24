import { Boxes, LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { TEMPLATES, templateById, templateSummary, type SiteTemplate } from '../design/templates';
import type { Project } from '../model';
import { fmt } from '../render/colormap';
import { SURFACES, surfaceOf, type SurfaceKind } from '../render3d/surfaces';
import { More } from './More';

interface Props {
  project: Project;
  /** Builds the template's project and, where one exists, puts its 3D model on the site. */
  onCreate: (template: SiteTemplate, options?: { behindStands?: boolean }) => void;
  apply: (fn: (p: Project) => Project) => void;
}

const ok = (good: boolean) => (good ? 'tag ok' : 'tag bad');

/** Ready-made objects: a standard area with its masts, stands, lighting class and 3D model. */
export function TemplateCard({ project, onCreate, apply }: Props) {
  const [picked, setPicked] = useState(TEMPLATES[0].id);
  const [behind, setBehind] = useState(false);
  const template = templateById(picked) ?? TEMPLATES[0];
  const summary = templateSummary(template, { behindStands: behind });
  const surface = surfaceOf(project.surface);

  const groups: [string, SiteTemplate[]][] = [
    ['Площадки под открытым небом', TEMPLATES.filter((t) => t.kind === 'pitch')],
    ['Залы и арены', TEMPLATES.filter((t) => t.kind === 'hall')],
  ];

  return (
    <section className="card">
      <h3>
        <LayoutTemplate size={14} /> Готовые объекты
      </h3>

      <label className="field">
        <span>Объект</span>
        <select value={picked} onChange={(e) => setPicked(e.target.value)}>
          {groups.map(([title, list]) => (
            <optgroup key={title} label={title}>
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <table className="template-spec">
        <tbody>
          <tr>
            <th>Размер</th>
            <td>
              {summary.area} · {summary.scheme}
            </td>
          </tr>
          <tr>
            <th>Свет</th>
            <td>
              {summary.masts}
              {summary.gr.value !== undefined && (
                <small>
                  GR {Math.round(summary.gr.value)} / {summary.gr.limit}{' '}
                  <span className={ok(summary.gr.ok)}>{summary.gr.ok ? 'ок' : 'выше'}</span> · с центра{' '}
                  {Math.round(summary.angle.value)}°
                  {summary.angle.ok ? '' : ' — низко'}
                </small>
              )}
            </td>
          </tr>
          {summary.even.need > 0 && (
            <tr>
              <th>Ровность</th>
              <td
                title={
                  summary.even.ok
                    ? 'Класс выполняется: равномерность считается по кромкам сетки EN 12193 и растру 1 м'
                    : 'Схема не держит равномерность класса: тёмные полосы у кромок. Считается так же, как в отчёте, — по краевой сетке и растру 1 м'
                }
              >
                {fmt(summary.even.value, 2)} / {fmt(summary.even.need, 2)}{' '}
                <span className={ok(summary.even.ok)}>{summary.even.ok ? 'ок' : 'ниже'}</span>
              </td>
            </tr>
          )}
          <tr>
            <th>Норма</th>
            <td>{summary.standard}</td>
          </tr>
          <tr>
            <th>Трибуны</th>
            <td>{summary.stands}</td>
          </tr>
          <tr>
            <th>Покрытие</th>
            <td>{surfaceOf(template.surface).name}</td>
          </tr>
        </tbody>
      </table>

      <More title="Правило и как светят">
        <p>{template.rule}</p>
        {template.practice && <p>{template.practice}</p>}
        {template.note && <p>{template.note}</p>}
        {template.model && (
          <p>
            <Boxes size={11} /> {template.model.name}, {template.model.size} · {template.model.licence}
          </p>
        )}
        <p>
          Покрытие — рисунок в 3D и на плане: газон, тартан, лёд, паркет, асфальт, бетон. Плитка
          каждого покрытия своего размера, поэтому разметка поля ложится на швы без растяжения.
        </p>
      </More>

      {template.stands && template.kind === 'pitch' && (
        <label className="check" title="Мачта уходит за трибуну и поднимается выше козырька — иначе свет режет крыша">
          <input type="checkbox" checked={behind} onChange={(e) => setBehind(e.target.checked)} />
          <span>
            Мачты за трибунами{' '}
            <small>
              {summary.behind ? `за трибунами ${summary.behind}${summary.raised ? ', выше козырька' : ''}` : 'перед трибунами'}
            </small>
          </span>
        </label>
      )}

      <button onClick={() => onCreate(template, { behindStands: behind })}>
        <LayoutTemplate size={15} /> Создать объект
      </button>

      <label className="field">
        <span title="Как выглядит покрытие в 3D и на плане: газон, тартан, лёд, паркет, асфальт, бетон">Покрытие проекта</span>
        <select value={surface.id} onChange={(e) => apply((p) => ({ ...p, surface: e.target.value as SurfaceKind }))}>
          {SURFACES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.what}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
