/**
 * «Вывод» — the window that picks which documents the report is made of, as in DIALux.
 *
 * The list is a tree of groups with a check box each; the choice is applied at once, so the sheets
 * behind the window change while the user watches them. Nothing here is saved into the project:
 * the same project is printed differently for a client and for an installer.
 */
import { Check, Square, SquareCheck, X } from 'lucide-react';
import { DEFAULT_PARTS, PARTS, PART_GROUPS, type PartId } from '../report/parts';

interface Props {
  parts: Set<PartId>;
  onChange: (parts: Set<PartId>) => void;
  onClose: () => void;
  /** Planes the report covers: the plan group prints a sheet per plane. */
  planes: number;
  /** Sheets the current choice prints, counted by the report itself. */
  sheets: number;
}

export function OutputDialog({ parts, onChange, onClose, planes, sheets }: Props) {
  const toggle = (id: PartId) => {
    const next = new Set(parts);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  const all = () => onChange(new Set(PARTS.map((p) => p.id)));
  const none = () => onChange(new Set<PartId>(['summary']));

  return (
    <div className="output-backdrop" onClick={onClose}>
      <div
        className="output-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Состав отчёта"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>Состав отчёта</h2>
          <button className="icon ghost" onClick={onClose} aria-label="Закрыть" title="Закрыть">
            <X size={15} />
          </button>
        </header>
        <p className="muted small">
          Отметьте, что печатать. План даёт лист на каждую расчётную плоскость, поэтому шесть
          отмеченных пунктов при двух плоскостях — это двенадцать листов.
        </p>

        <div className="output-list">
          {PART_GROUPS.map((group) => (
            <section key={group.id}>
              <h3>
                {group.title}
                <small>{group.note}</small>
              </h3>
              {PARTS.filter((p) => p.group === group.id).map((part) => {
                const on = parts.has(part.id);
                const locked = part.id === 'summary';
                return (
                  <label key={part.id} className={on ? 'output-row on' : 'output-row'} title={part.hint}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={locked}
                      onChange={() => toggle(part.id)}
                      aria-label={part.label}
                    />
                    {on ? <SquareCheck size={16} className="tick" /> : <Square size={16} className="tick" />}
                    <span className="output-text">
                      <b>{part.label}</b>
                      <small>{part.hint}</small>
                    </span>
                    {part.group === 'plan' && planes > 1 && <em>{planes} л.</em>}
                  </label>
                );
              })}
            </section>
          ))}
        </div>

        <footer>
          <button onClick={all} title="Отметить всё">
            <Check size={14} /> Всё
          </button>
          <button onClick={none} title="Оставить только резюме">
            Только резюме
          </button>
          <button onClick={() => onChange(new Set(DEFAULT_PARTS))} title="Как печаталось раньше">
            Как раньше
          </button>
          <span className="grow" />
          <span className="muted small">
            листов: <b>{sheets}</b>
          </span>
          <button className="primary" onClick={onClose}>
            Готово
          </button>
        </footer>
      </div>
    </div>
  );
}
