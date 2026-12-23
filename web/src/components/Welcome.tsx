import { Box, ChevronRight, FilePlus2, FileText, ShieldCheck, Upload, WandSparkles } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { SPORTS } from '../calc/sports';
import { demoProject } from '../project/demo';
import { buildTitle, VERSION } from '../version';
import { Logo } from './Logo';

const View3D = lazy(() => import('./View3D'));

interface Props {
  examples: string[];
  onDesign: () => void;
  onOpen: () => void;
  onNew: (sportId: string) => void;
  onRoom: () => void;
  onExample: (name: string) => void;
}

export function Welcome({ examples, onDesign, onOpen, onNew, onRoom, onExample }: Props) {
  const demo = useMemo(demoProject, []);
  const [sport, setSport] = useState(SPORTS[0].id);
  return (
    <div className="welcome">
      <div className="welcome-scene" aria-hidden="true">
        <Suspense fallback={null}>
          <View3D project={demo} scaleMax={3000} aims={false} backdrop />
        </Suspense>
      </div>
      <div className="welcome-card">
        <Logo size={44} />
        <h2>
          Свет на поле и в помещении — ещё до монтажа
        </h2>
        <p className="lead">Площадка или комната, норма EN 12193 и EN 12464-1, подбор света, расчёт и отчёт.</p>
        <button className="primary large" onClick={onDesign}>
          <WandSparkles size={17} /> Подобрать освещение
        </button>
        <div className="row">
          <button className="large" onClick={onOpen}>
            <Upload size={17} /> Открыть файл .dlx
          </button>
          <button className="large" onClick={onRoom}>
            <Box size={17} /> Новое помещение
          </button>
        </div>
        <div className="new-object">
          <select value={sport} onChange={(e) => setSport(e.target.value)} aria-label="Вид площадки">
            {SPORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button className="large" onClick={() => onNew(sport)}>
            <FilePlus2 size={17} /> Новая площадка
          </button>
        </div>
        {examples.length > 0 && (
          <div className="examples">
            <h3>Ваши проекты</h3>
            {examples.map((name) => (
              <button key={name} onClick={() => onExample(name)}>
                <FileText size={16} />
                <span>{name.replace(/\.dlx$/i, '')}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        )}
        <p className="footnote" title="Проекты DIALux открываются как есть; файлы можно перетащить прямо в окно">
          <ShieldCheck size={14} /> Файлы не покидают браузер
        </p>
        <p className="footnote version" title={buildTitle}>
          Версия {VERSION}
        </p>
      </div>
    </div>
  );
}
