/** The «Документы» pane: what leaves the program and in what form. */
import { FileDown, FileText, Link2, Save, X } from 'lucide-react';

interface Props {
  hasProject: boolean;
  onClose: () => void;
  onReport: () => void;
  onSave: () => void;
  onShare: () => void;
}

export function DocsPanel({ hasProject, onClose, onReport, onSave, onShare }: Props) {
  return (
    <section className="pane">
      <header className="pane-head">
        <h2>Документы</h2>
        <button className="icon ghost" onClick={onClose} aria-label="Скрыть панель" title="Скрыть панель">
          <X size={15} />
        </button>
      </header>

      <div className="tool-list">
        <button className="tool-row" onClick={onReport} disabled={!hasProject} title="Открыть листы отчёта">
          <span className="tool-ico i"><FileText size={15} /></span>
          <span className="tool-text">
            <b>Отчёт</b>
            <small>расчёт, ведомость, электрика, смета, протокол</small>
          </span>
        </button>
        <button className="tool-row" onClick={onReport} disabled={!hasProject} title="Печать листов отчёта в PDF">
          <span className="tool-ico j"><FileDown size={15} /></span>
          <span className="tool-text">
            <b>Печать и PDF</b>
            <small>отчёт → «Печать / PDF» → «Сохранить как PDF»</small>
          </span>
        </button>
        <button className="tool-row" onClick={onSave} disabled={!hasProject} title="Сохранить проект в .json">
          <span className="tool-ico d"><Save size={15} /></span>
          <span className="tool-text">
            <b>Проект в .json</b>
            <small>файл для передачи и хранения</small>
          </span>
        </button>
        <button className="tool-row" onClick={onShare} disabled={!hasProject} title="Скопировать ссылку на проект">
          <span className="tool-ico e"><Link2 size={15} /></span>
          <span className="tool-text">
            <b>Ссылка на проект</b>
            <small>открывается без сервера</small>
          </span>
        </button>
      </div>

      <p className="pane-note">Ведомость, смета и протокол скачиваются в CSV на панели отчёта.</p>
    </section>
  );
}
