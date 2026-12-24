/** The «Все инструменты» pane: every action in one list, as in a document viewer. */
import { Box, FilePlus2, FileText, FolderOpen, Link2, Plus, Printer, Save, WandSparkles, X } from 'lucide-react';
import type { SavedProject } from '../project/library';

interface Props {
  examples: string[];
  library: SavedProject[];
  hasProject: boolean;
  onClose: () => void;
  onOpenFile: () => void;
  onOpenExample: (name: string) => void;
  onOpenSaved: (entry: SavedProject) => void;
  onNew: () => void;
  onRoom: () => void;
  onDesign: () => void;
  onSave: () => void;
  onShare: () => void;
  /** The drawing and the luminaire files DIALux imports. */
  onDialux: () => void;
  onReport: () => void;
}

export function ToolsPanel(props: Props) {
  const row = (icon: React.ReactNode, title: string, hint: string, onClick: () => void, disabled = false, hue = 'a') => (
    <button className="tool-row" onClick={onClick} disabled={disabled} title={hint}>
      <span className={`tool-ico ${hue}`}>{icon}</span>
      <span className="tool-text">
        <b>{title}</b>
        <small>{hint}</small>
      </span>
    </button>
  );

  return (
    <section className="pane">
      <header className="pane-head">
        <h2>Все инструменты</h2>
        <button className="icon ghost" onClick={props.onClose} aria-label="Скрыть панель" title="Скрыть панель">
          <X size={15} />
        </button>
      </header>

      <h3>Файл</h3>
      <div className="tool-list">
        {row(<FolderOpen size={15} />, 'Открыть файл', '.dlx, .json, IES / LDT, DXF', props.onOpenFile, false, 'b')}
        <label className="tool-select">
          <span className="tool-ico c"><FileText size={15} /></span>
          <span className="tool-text">
            <b>Открыть из списка</b>
            <select
              aria-label="Открыть из списка"
              value=""
              onChange={(e) => {
                const value = e.target.value;
                if (!value) return;
                if (value.startsWith('lib:')) {
                  const entry = props.library.find((p) => `lib:${p.id}` === value);
                  if (entry) props.onOpenSaved(entry);
                } else {
                  props.onOpenExample(value);
                }
              }}
            >
              <option value="">Мои проекты и примеры…</option>
              {props.library.length > 0 && (
                <optgroup label="Мои проекты (в браузере)">
                  {props.library.map((p) => (
                    <option key={p.id} value={`lib:${p.id}`}>
                      {p.name} · {new Date(p.at).toLocaleDateString('ru-RU')}
                    </option>
                  ))}
                </optgroup>
              )}
              {props.examples.length > 0 && (
                <optgroup label="Примеры">
                  {props.examples.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </span>
        </label>
        {row(<Save size={15} />, 'Скачать проект', 'файл .json на диск: переносит проект на другой компьютер', props.onSave, !props.hasProject, 'd')}
        {row(<Link2 size={15} />, 'Ссылка на проект', 'числа внутри ссылки, без сервера', props.onShare, !props.hasProject, 'e')}
        {row(<Box size={15} />, 'Для DIALux: .dxf и IES', 'план со слоями и светильники в архиве — их DIALux импортирует', props.onDialux, !props.hasProject, 'c')}
      </div>

      <h3>Проект</h3>
      <div className="tool-list">
        {row(<FilePlus2 size={15} />, 'Новая площадка', 'футбол, теннис, баскетбол…', props.onNew, false, 'f')}
        {row(<Box size={15} />, 'Новое помещение', 'офис, зал, склад, спортзал', props.onRoom, false, 'g')}
      </div>

      <h3>Расчёт и документы</h3>
      <div className="tool-list">
        {row(<WandSparkles size={15} />, 'Подобрать освещение', 'мачты, прожекторы и прицелы под норму', props.onDesign, !props.hasProject, 'h')}
        {row(<FileText size={15} />, 'Отчёт', 'листы A4: расчёт, ведомость, смета, протокол', props.onReport, !props.hasProject, 'i')}
        {row(<Printer size={15} />, 'Печать и PDF', 'открыть отчёт: кнопка печати → «Сохранить как PDF»', props.onReport, !props.hasProject, 'j')}
      </div>

      <p className="pane-note">
        <Plus size={13} /> Панель «Свойства» справа — мачты, светильники, прицелы и готовые объекты.
      </p>
    </section>
  );
}
