import { useEffect, useRef, useState } from 'react';
import examples from 'virtual:examples';
import { luminaireFlux, typeOf, type Project } from '../core/project';
import { notify, openFiles, projectTitle, showProject } from '../state/actions';
import { deleteProject, listProjects, type SavedProject } from '../state/storage';
import { setState, useStore } from '../state/store';
import { date, lamps, num, short } from './format';
import { Icon } from './Icon';
import { Thumb } from './Thumb';
import { Mark } from './TopBar';

export function StartScreen() {
  const current = useStore((s) => s.project);
  const input = useRef<HTMLInputElement>(null);
  const [saved, setSaved] = useState<SavedProject[]>([]);
  useEffect(() => {
    listProjects().then(setSaved, () => setSaved([]));
  }, []);

  const remove = (key: string) => {
    deleteProject(key).then(
      () => setSaved((list) => list.filter((p) => p.key !== key)),
      () => notify('Не удалось удалить проект.', 'error'),
    );
  };

  return (
    <main className="start">
      <div className="start-side">
        <h1>
          <Mark size={40} />
          Светополе
        </h1>
        <p>Расчёт прожекторного освещения футбольных полей. Всё считается в браузере, файлы никуда не отправляются.</p>
        <button className="button is-primary is-large" onClick={() => input.current?.click()}>
          <Icon name="folder" />
          Открыть файл
        </button>
        <p className="note">Проект DIALux 4 (.dlx) или файл Светополя (.json). Можно перетащить прямо в окно.</p>
        <button className="button is-large" onClick={() => setState({ dialog: 'new' })}>
          <Icon name="plus" />
          Новый проект
        </button>
        <p className="note">Размер поля, мачты и норма. Прожекторы программа подберёт и наведёт сама.</p>
        {current && (
          <button className="button is-large" onClick={() => setState({ dialog: null })}>
            <Icon name="back" />
            Вернуться к проекту
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept=".dlx,.json"
          hidden
          onChange={(e) => {
            if (e.currentTarget.files) void openFiles([...e.currentTarget.files]);
            e.currentTarget.value = '';
          }}
        />
      </div>
      <div className="start-lists">
        {saved.length > 0 && (
          <section>
            <h2>Сохранено в этом браузере</h2>
            <ul className="cards">
              {saved.map((p) => (
                <Card
                  key={p.key}
                  project={p.project}
                  origin={p.origin}
                  note={date(p.updatedAt)}
                  onOpen={() => showProject(p.project, p.origin, p.key)}
                  onDelete={() => remove(p.key)}
                />
              ))}
            </ul>
          </section>
        )}
        {examples.length > 0 && (
          <section>
            <h2>Проекты DIALux из репозитория</h2>
            <ul className="cards">
              {examples.map((e) => (
                <Card key={e.file} project={e.project} origin={e.file} onOpen={() => showProject(e.project, e.file)} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}

function Card({ project, origin, note, onOpen, onDelete }: { project: Project; origin: string; note?: string; onOpen: () => void; onDelete?: () => void }) {
  const [asking, setAsking] = useState(false);
  const power = project.luminaires.reduce((s, l) => s + (typeOf(project, l)?.power ?? 0), 0);
  const flux = project.luminaires.reduce((s, l) => s + luminaireFlux(l, typeOf(project, l)), 0);
  const title = projectTitle(project, origin);
  return (
    <li className="card">
      <button className="card-open" onClick={onOpen}>
        <Thumb project={project} />
        <strong>{title}</strong>
        <span>
          {short(project.pitch.l)} × {short(project.pitch.w)} м, {lamps(project.luminaires.length)}
        </span>
        <span title={`Световой поток ${num(flux / 1e6, 1)} Млм`}>
          {num(power / 1000, 1)} кВт{note ? `, ${note}` : ''}
        </span>
      </button>
      {onDelete &&
        (asking ? (
          <div className="card-confirm">
            <button className="button is-small is-danger" onClick={onDelete} autoFocus>
              Удалить навсегда
            </button>
            <button className="button is-small" onClick={() => setAsking(false)}>
              Оставить
            </button>
          </div>
        ) : (
          <button className="icon-button card-delete" onClick={() => setAsking(true)} aria-label={`Удалить «${title}»`} title="Удалить">
            <Icon name="trash" size={16} />
          </button>
        ))}
    </li>
  );
}
