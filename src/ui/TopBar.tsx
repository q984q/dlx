import { projectTitle, saveToFile, setInfo } from '../state/actions';
import { redo, setState, undo, useStore, type View } from '../state/store';
import { Icon } from './Icon';

const VIEWS: { id: View; name: string }[] = [
  { id: 'plan', name: 'План' },
  { id: 'scene', name: '3D' },
  { id: 'report', name: 'Отчёт' },
];

export function TopBar() {
  const project = useStore((s) => s.project)!;
  const origin = useStore((s) => s.origin);
  const view = useStore((s) => s.view);
  const present = useStore((s) => s.present);
  const canUndo = useStore((s) => s.past.length > 0 && s.aiming === null);
  const canRedo = useStore((s) => s.future.length > 0 && s.aiming === null);
  const viewing = useStore((s) => s.client);

  if (present) {
    return (
      <header className="topbar is-present">
        <div className="brand">
          <Mark />
          <span className="present-title">{projectTitle(project, origin)}</span>
        </div>
        <nav className="tabs" aria-label="Вид">
          {VIEWS.filter((v) => v.id !== 'report').map((v) => (
            <button key={v.id} aria-current={view === v.id ? 'page' : undefined} onClick={() => setState({ view: v.id })}>
              {v.name}
            </button>
          ))}
          <button aria-current={view === 'report' ? 'page' : undefined} onClick={() => setState({ view: 'report' })}>
            Отчёт
          </button>
        </nav>
        <button className="icon-button" onClick={toggleFullscreen} title="Во весь экран" aria-label="Во весь экран">
          <Icon name="fit" />
        </button>
        {!viewing && (
          <button className="button" onClick={() => setState({ present: false })}>
            Выйти
          </button>
        )}
      </header>
    );
  }

  return (
    <header className="topbar">
      <button className="brand" onClick={() => setState({ dialog: 'projects' })} title="Проекты">
        <Mark />
        <span>Проекты</span>
      </button>
      <input
        className="title-input"
        aria-label="Название проекта"
        value={project.info.name}
        placeholder={projectTitle(project, origin)}
        onChange={(e) => setInfo({ name: e.currentTarget.value })}
      />
      <div className="topbar-group">
        <button className="icon-button" disabled={!canUndo} onClick={undo} title="Отменить (Ctrl+Z)" aria-label="Отменить">
          <Icon name="undo" />
        </button>
        <button className="icon-button" disabled={!canRedo} onClick={redo} title="Вернуть (Ctrl+Shift+Z)" aria-label="Вернуть">
          <Icon name="redo" />
        </button>
      </div>
      <nav className="tabs" aria-label="Вид">
        {VIEWS.map((v) => (
          <button key={v.id} aria-current={view === v.id ? 'page' : undefined} onClick={() => setState({ view: v.id })}>
            {v.name}
          </button>
        ))}
      </nav>
      <button className="button share-button" onClick={() => setState({ dialog: 'share' })} title="Показать клиенту">
        <Icon name="share" />
        <span>Клиенту</span>
      </button>
      <button className="button save-button" onClick={saveToFile} title="Скачать файл проекта">
        <Icon name="download" />
        <span>Скачать проект</span>
      </button>
    </header>
  );
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** Знак: прожектор и его луч на поле. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 6 22 21H2z" fill="var(--lamp)" opacity="0.4" />
      <circle cx="5" cy="6" r="3.4" fill="var(--lamp)" />
    </svg>
  );
}
