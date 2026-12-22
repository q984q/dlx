import { lazy, Suspense, useEffect, useState } from 'react';
import examples from 'virtual:examples';
import { deleteSelected, notify, nudge, openFiles, saveToFile, showProject, startAutosave } from './state/actions';
import { listProjects } from './state/storage';
import { getState, redo, setState, subscribe, undo, useStore } from './state/store';
import { PlanView } from './plan/PlanView';
import { Inspector } from './ui/Inspector';
import { NewProject } from './ui/NewProject';
import { Scoreboard } from './ui/Scoreboard';
import { ShareDialog } from './ui/ShareDialog';
import { StartScreen } from './ui/StartScreen';
import { TopBar } from './ui/TopBar';
import { readClientFile, readShared } from './share';

const SceneView = lazy(() => import('./scene/SceneView'));
const ReportView = lazy(() => import('./report/ReportView'));

export function App() {
  const hasProject = useStore((s) => s.project !== null);
  const dialog = useStore((s) => s.dialog);
  const view = useStore((s) => s.view);
  const present = useStore((s) => s.present);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void restore().finally(() => setReady(true));
    const stops = [startAutosave(), rememberOpen(), listenKeys()];
    return () => stops.forEach((stop) => stop());
  }, []);

  if (!ready) return null;
  return (
    <>
      {dialog === 'new' ? (
        <NewProject />
      ) : dialog === 'projects' || !hasProject ? (
        <StartScreen />
      ) : (
        <div className={`workspace is-${view}${present ? ' is-present' : ''}`}>
          <TopBar />
          <Scoreboard />
          <main className="workspace-main">
            <Suspense fallback={<p className="loading">Загрузка…</p>}>{view === 'plan' ? <PlanView /> : view === 'scene' ? <SceneView /> : <ReportView />}</Suspense>
          </main>
          {view !== 'report' && !present && <Inspector />}
        </div>
      )}
      {dialog === 'share' && <ShareDialog />}
      <DropZone />
      <Notice />
    </>
  );
}

function Notice() {
  const notice = useStore((s) => s.notice);
  return (
    <div className="notice-host" role="status" aria-live="polite">
      {notice && (
        <p className={`notice is-${notice.tone}`}>
          {notice.text}
          <button className="link" onClick={() => setState({ notice: null })}>
            Закрыть
          </button>
        </p>
      )}
    </div>
  );
}

function DropZone() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const withFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onOver = (e: DragEvent) => {
      if (!withFiles(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!withFiles(e)) return;
      e.preventDefault();
      setOver(false);
      void openFiles([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  return over ? <div className="dropzone">Отпустите файл .dlx, .json, .ies или .ldt</div> : null;
}

/* ---------- клавиатура ---------- */

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && t.closest('input:not([type=checkbox]), select, textarea') !== null;

function listenKeys(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const { project, dialog, view, present } = getState();
    if (!project || dialog) return;
    if (present) {
      if (e.key === 'Escape' && !getState().client) setState({ present: false });
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyS') {
      e.preventDefault();
      saveToFile();
      return;
    }
    if (isTyping(e.target)) return;
    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.code === 'KeyY') {
      e.preventDefault();
      redo();
    } else if (view === 'report') {
      return;
    } else if (e.key === 'Escape') setState({ selection: { kind: 'none' } });
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    else if (e.key.startsWith('Arrow') && getState().selection.kind !== 'none' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      const d = e.shiftKey ? 5 : 0.5;
      nudge(e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0, e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0);
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

/* ---------- возврат к проекту после обновления страницы ---------- */

const OPEN = 'svetopole.open';

function rememberOpen(): () => void {
  let last = '';
  return subscribe(() => {
    const { project, key, origin, dialog } = getState();
    const next = project && !dialog ? JSON.stringify({ key, origin }) : '';
    if (next === last) return;
    last = next;
    try {
      sessionStorage.setItem(OPEN, next);
    } catch {
      // Хранилище закрыто настройками браузера: просто не запоминаем.
    }
  });
}

async function restore(): Promise<void> {
  // Файл для клиента и ссылка несут проект с собой: их показываем сразу в объёмном виде.
  const client = readClientFile();
  const shared = client ?? readShared();
  if (shared) {
    showProject(shared.project, shared.origin);
    setState({ present: true, client: client !== null, view: 'scene' });
    return;
  }
  if (getState().project) return;
  try {
    const text = sessionStorage.getItem(OPEN);
    if (!text) return;
    const { key, origin } = JSON.parse(text) as { key: string; origin: string };
    const saved = (await listProjects()).find((p) => p.key === key);
    const example = examples.find((e) => e.file === origin);
    if (saved) showProject(saved.project, saved.origin, saved.key);
    else if (example) showProject(example.project, example.file, key);
  } catch {
    notify('Не удалось вернуть открытый проект.', 'error');
  }
}
