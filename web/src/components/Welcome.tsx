import { Box, ChevronRight, Clock, FilePlus2, FileText, FolderOpen, Play, ShieldCheck, Trash2, Upload, WandSparkles } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { NewObjectDialog, type ObjectKind } from './NewObjectDialog';
import { stats } from '../calc/illuminance';
import { planeValues } from '../calc/planes';
import { niceScale } from '../render/colormap';
import { demoProject } from '../project/demo';
import type { Room } from '../model';
import type { SavedProject } from '../project/library';
import { buildTitle, VERSION } from '../version';
import { Logo } from './Logo';

const View3D = lazy(() => import('./View3D'));

interface Props {
  /** Projects kept in this browser, newest first: the first thing a returning person looks for. */
  library: SavedProject[];
  /** .dlx next to the app; a published build has none and the block stays hidden. */
  examples: string[];
  onDesign: () => void;
  onOpen: () => void;
  onNew: (sportId: string) => void;
  onRoom: (room?: Room) => void;
  /** A ready-made stadium, so that the first visit has something to look at. */
  onDemo: () => void;
  onExample: (name: string) => void;
  onOpenSaved: (entry: SavedProject) => void;
  onForget: (id: string) => void;
}

const size = (bytes: number) => (bytes > 1024 * 1024 ? `${Math.round(bytes / 1024 / 102.4) / 10} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`);

export function Welcome({ library, examples, onDesign, onOpen, onNew, onRoom, onDemo, onExample, onOpenSaved, onForget }: Props) {
  const demo = useMemo(demoProject, []);
  // The colour bar of the example ends where its own calculation ends, not on a made-up scale.
  const demoStats = useMemo(() => {
    const grid = demo.grids[0];
    return grid ? stats(planeValues(demo, grid)) : null;
  }, [demo]);
  // Окно выбора: площадка или помещение. Обе кнопки открывают его на своей вкладке.
  const [dialog, setDialog] = useState<ObjectKind | null>(null);
  return (
    <div className="welcome">
      <div className="welcome-scene" aria-hidden="true">
        <Suspense fallback={null}>
          <View3D
            project={demo}
            scaleMax={niceScale(demoStats?.max ?? 3000)}
            stats={demoStats ?? undefined}
            aims={false}
            backdrop
          />
        </Suspense>
      </div>
      <div className="welcome-card">
        <Logo size={44} />
        <h2>Свет на поле и в помещении — ещё до монтажа</h2>
        <p className="lead">Площадка или комната, норма EN 12193 и EN 12464-1, подбор света, расчёт и отчёт.</p>

        <div className="start-option">
          <button className="primary large" onClick={onDesign}>
            <WandSparkles size={17} /> Подобрать освещение
          </button>
          <p className="hint">Программа сама расставит мачты, выберет прожекторы и проверит норму расчётом</p>
        </div>

        <button className="link start-demo" onClick={onDemo}>
          <Play size={14} /> Посмотреть пример: стадион 105 × 68
        </button>

        <div className="start-row three">
          <div className="start-option">
            <button className="large" onClick={onOpen} title=".dlx из DIALux, .json этого приложения, IES/LDT, DXF">
              <Upload size={17} /> Открыть
            </button>
            <p className="hint">.dlx, .json, IES/LDT</p>
          </div>
          <div className="start-option">
            <button className="large" onClick={() => setDialog('pitch')} title="Вид спорта, размер поля, разметка и инвентарь — в окне выбора">
              <FilePlus2 size={17} /> Площадка
            </button>
            <p className="hint">футбол, волейбол, теннис…</p>
          </div>
          <div className="start-option">
            <button className="large" onClick={() => setDialog('room')} title="Комната, зал, склад: стены, потолок, ряды светильников">
              <Box size={17} /> Помещение
            </button>
            <p className="hint">офис, зал, склад…</p>
          </div>
        </div>

        {library.length > 0 && (
          <div className="library">
            <h3>
              <Clock size={13} /> Мои проекты
            </h3>
            {library.map((entry) => (
              <div key={entry.id} className="library-row">
                <button className="library-open" onClick={() => onOpenSaved(entry)} title="Открыть проект из браузера">
                  <FolderOpen size={15} />
                  <span>{entry.name}</span>
                  <small>
                    {new Date(entry.at).toLocaleDateString('ru-RU')} · {size(entry.size)}
                  </small>
                  <ChevronRight size={14} />
                </button>
                <button
                  className="icon ghost library-forget"
                  onClick={() => onForget(entry.id)}
                  aria-label={`Убрать «${entry.name}» из списка`}
                  title="Убрать из списка (файл .json, если он скачан, останется)"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        {examples.length > 0 && (
          <div className="examples">
            <h3>Примеры проектов</h3>
            {examples.map((name) => (
              <button key={name} onClick={() => onExample(name)}>
                <FileText size={16} />
                <span>{name.replace(/\.dlx$/i, '')}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        )}

        <p className="footnote" title="Проекты DIALux открываются как есть; файл можно перетащить прямо в окно">
          <ShieldCheck size={14} /> Файлы не загружаются на сервер: работа сохраняется в браузере, в файл — кнопкой «Скачать .json»
        </p>
        <p className="footnote version" title={buildTitle}>
          Версия {VERSION}
        </p>
      </div>
      {dialog && (
        <NewObjectDialog
          mode={dialog}
          onClose={() => setDialog(null)}
          onCreatePitch={(id) => {
            setDialog(null);
            onNew(id);
          }}
          onCreateRoom={(room) => {
            setDialog(null);
            onRoom(room);
          }}
        />
      )}
    </div>
  );
}
