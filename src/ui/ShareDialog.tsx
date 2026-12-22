import { useEffect, useRef, useState } from 'react';
import { download, projectTitle } from '../state/actions';
import { setState, useStore } from '../state/store';
import { canMakeFile, clientFile, shareTrims, shareUrl } from '../share';
import { Icon } from './Icon';

/** Окно «показать клиенту»: во весь экран, ссылка, файл и снимок. */
export function ShareDialog() {
  const project = useStore((s) => s.project);
  const origin = useStore((s) => s.origin);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const link = project ? shareUrl(project, origin) : '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setState({ dialog: null });
    window.addEventListener('keydown', onKey);
    box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!project) return null;
  const title = projectTitle(project, origin);

  const show = () => setState({ dialog: null, present: true, view: 'scene' });

  const makeFile = async () => {
    setBusy(true);
    setNote('');
    try {
      const file = await clientFile({ project, origin });
      if (file) download(`${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Светополе'}.html`, file);
      else setNote('Не удалось собрать файл. Скачайте svetopole.html и нажмите кнопку в нём.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Буфер обмена закрыт: ссылку можно выделить вручную.
      box.current?.querySelector<HTMLInputElement>('input')?.select();
      setNote('Скопируйте ссылку из поля выше.');
    }
  };

  return (
    <div className="modal-scrim" onClick={(e) => e.target === e.currentTarget && setState({ dialog: null })}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="share-title" ref={box}>
        <header className="modal-head">
          <h2 id="share-title">Показать клиенту</h2>
          <button className="icon-button" onClick={() => setState({ dialog: null })} aria-label="Закрыть">
            <Icon name="cross" />
          </button>
        </header>

        <section className="share-row">
          <Icon name="eye" size={22} />
          <div>
            <strong>Во весь экран</strong>
            <p>Поле в объёмном виде без панелей правки: вращать мышью, смотреть с трибуны и глазами игрока.</p>
          </div>
          <button className="button is-primary" onClick={show}>
            Показать
          </button>
        </section>

        <section className="share-row">
          <Icon name="link" size={22} />
          <div>
            <strong>Ссылка</strong>
            <p>Открывается сразу в объёмном виде с этим проектом. Работает, пока сайт доступен по адресу ниже.</p>
            <input className="share-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Ссылка для клиента" />
            {shareTrims(project) && (
              <p className="note is-warning">Подложка плана слишком тяжёлая для ссылки: в ссылке её не будет. Она останется в проекте и в файле для клиента.</p>
            )}
          </div>
          <button className="button" onClick={copy}>
            {copied ? 'Скопировано' : 'Копировать'}
          </button>
        </section>

        <section className="share-row">
          <Icon name="download" size={22} />
          <div>
            <strong>Файл для клиента</strong>
            <p>
              Один HTML-файл: открывается двойным щелчком, без интернета и установки. Внутри — та же программа и этот проект, сразу в объёмном виде.
            </p>
          </div>
          <button className="button" onClick={makeFile} disabled={!canMakeFile() || busy}>
            {busy ? 'Собираю…' : 'Скачать .html'}
          </button>
        </section>

        <section className="share-row">
          <Icon name="camera" size={22} />
          <div>
            <strong>Снимок</strong>
            <p>Картинка текущего вида в полном разрешении — для презентации или письма.</p>
          </div>
          <button className="button" onClick={() => setState({ view: 'scene', dialog: null, snapshot: Date.now() })}>
            Сделать
          </button>
        </section>

        {note && <p className="notice is-error">{note}</p>}
      </div>
    </div>
  );
}
