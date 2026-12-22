import { Boxes, LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { TEMPLATES, templateById, templateSummary, type SiteTemplate } from '../design/templates';
import type { Project } from '../model';
import { SURFACES, surfaceOf, type SurfaceKind } from '../render3d/surfaces';

interface Props {
  project: Project;
  /** Builds the template's project and, where one exists, puts its 3D model on the site. */
  onCreate: (template: SiteTemplate) => void;
  apply: (fn: (p: Project) => Project) => void;
}

/** Ready-made objects: a standard area with its masts, stands, lighting class and 3D model. */
export function TemplateCard({ project, onCreate, apply }: Props) {
  const [picked, setPicked] = useState(TEMPLATES[0].id);
  const template = templateById(picked) ?? TEMPLATES[0];
  const summary = templateSummary(template);
  const surface = surfaceOf(project.surface);

  const groups: [string, SiteTemplate[]][] = [
    ['Площадки под открытым небом', TEMPLATES.filter((t) => t.kind === 'pitch')],
    ['Залы и арены', TEMPLATES.filter((t) => t.kind === 'hall')],
  ];

  return (
    <section className="card">
      <h3>
        <LayoutTemplate size={14} /> Готовые объекты и размеры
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
            <td>{summary.area}</td>
          </tr>
          <tr>
            <th>Норма</th>
            <td>{summary.standard}</td>
          </tr>
          <tr>
            <th>Свет</th>
            <td>{summary.masts}</td>
          </tr>
          {summary.even.need > 0 && (
            <tr>
              <th>Ровность</th>
              <td>
                Eмин / Еср {summary.even.value.toFixed(2)} · класс просит {summary.even.need.toFixed(2)}
                {summary.even.ok ? '' : ' — четыре мачты по углам так не вытягивают; кнопка «Подобрать освещение» добавит мачты и выровняет поле'}
              </td>
            </tr>
          )}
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

      <p className="muted small">{template.rule}</p>
      {template.note && <p className="muted small">{template.note}</p>}
      {template.model && (
        <p className="muted small">
          <Boxes size={12} /> Модель сцены: {template.model.name}, {template.model.size} · {template.model.licence}
        </p>
      )}

      <button onClick={() => onCreate(template)}>
        <LayoutTemplate size={15} /> Создать объект
      </button>

      <label className="field">
        <span>Покрытие в текущем проекте</span>
        <select value={surface.id} onChange={(e) => apply((p) => ({ ...p, surface: e.target.value as SurfaceKind }))}>
          {SURFACES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.what}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        Текстуры площадки лежат в программе файлами (public/textures, CC0): тайл газона 12 м, тартана
        8 м, льда 16, паркета 6, асфальта 10, бетона 8. Их можно взять и для других программ.
      </p>
    </section>
  );
}
