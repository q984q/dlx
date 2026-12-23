import { Boxes, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Project } from '../model';
import { addDecor, moveDecor, removeDecor } from '../project/decor';
import { putModel, saveModel } from '../render3d/modelStore';
import { More } from './More';
import { NumberField } from './NumberField';

interface SetModel {
  file: string;
  name: string;
  scale: number;
  size?: string;
}
interface ModelSet {
  title: string;
  licence: string;
  credit: string;
  models: SetModel[];
}

/** The models that ship with the program, described in public/models/manifest.json. */
const useModelSets = (): { sets: ModelSet[]; failed: boolean } => {
  const [sets, setSets] = useState<ModelSet[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetch(new URL('models/manifest.json', document.baseURI).href)
      .then((r) => (r.ok ? (r.json() as Promise<{ sets: ModelSet[] }>) : Promise.reject(new Error(String(r.status)))))
      .then((json) => alive && setSets(json.sets ?? []))
      // A missing list of models must not look like an empty one: the card says so instead.
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  return { sets, failed };
};

interface Props {
  project: Project;
  apply: (fn: (p: Project) => Project) => void;
}

/**
 * Ready-made models of the site — a grandstand, a floodlight tower, a video screen — loaded from a
 * .glb file and placed in metres. The models are the picture; the light stays the calculation.
 */
export function ModelCard({ project, apply }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const decor = project.decor ?? [];
  const { sets, failed } = useModelSets();

  const fromSet = async (set: ModelSet, model: SetModel) => {
    setError('');
    setBusy(true);
    try {
      const response = await fetch(new URL(`models/${model.file}`, document.baseURI).href);
      if (!response.ok) throw new Error(`файл не отдался (${response.status})`);
      const stored = await saveModel(await response.arrayBuffer(), model.name);
      apply((p) => addDecor(p, { ...stored, scale: model.scale, licence: set.licence, credit: set.credit }).project);
    } catch (e) {
      setError(`«${model.name}»: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      if (/\.gltf$/i.test(file.name)) {
        throw new Error('нужен .glb — один файл; .gltf тянет за собой .bin и текстуры, которые браузер не получит из одного файла');
      }
      const stored = await putModel(file);
      apply((p) => addDecor(p, { key: stored.key, name: stored.name }).project);
    } catch (e) {
      setError(`«${file.name}»: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h3>
        <Boxes size={14} /> 3D-модели (glTF)
      </h3>
      <input
        ref={input}
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        hidden
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button onClick={() => input.current?.click()} disabled={busy}>
        <Upload size={15} /> {busy ? 'Читаю файл…' : 'Загрузить .glb'}
      </button>
      {error && <p className="advice">{error}</p>}
      {failed && (
        <p className="muted small">
          Набор готовых моделей не загрузился — на расчёт это не влияет. Свой .glb можно загрузить кнопкой выше.
        </p>
      )}
      {sets.map((set) => (
        <div key={set.title} className="model-set">
          <p className="set-title" title={set.credit}>
            {set.title} <span className="muted">· {set.licence}</span>
          </p>
          <div className="set-list">
            {set.models.map((m) => (
              <button key={m.file} className="set-item" disabled={busy} onClick={() => void fromSet(set, m)} title={`${m.size ?? ''} · ${set.credit}`}>
                <Plus size={13} />
                <span>{m.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {!decor.length && (
        <More title="Что даёт модель">
          <p>
            Модель стоит в метрах и поворачивается мышью. Свет считается по фотометрии светильников, а не по
            её виду: тень в расчёте даёт только «Постройка» на вкладке слева. Автор указан в подсказке к
            названию набора и попадает в отчёт.
          </p>
        </More>
      )}
      {decor.map((d) => (
        <div key={d.id} className="decor">
          <div className="row spread">
            <b title={d.name}>{d.name}</b>
            <button
              className="icon"
              title="Убрать модель со сцены (файл останется в браузере)"
              aria-label={`Убрать ${d.name}`}
              onClick={() => apply((p) => removeDecor(p, d.id))}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <div className="decor-grid">
            <NumberField label="X, м" value={d.x} onCommit={(x) => apply((p) => moveDecor(p, d.id, { x }))} />
            <NumberField label="Y, м" value={d.y} onCommit={(y) => apply((p) => moveDecor(p, d.id, { y }))} />
            <NumberField label="Поворот, °" value={d.angle} min={-360} max={360} step={15} digits={0} onCommit={(angle) => apply((p) => moveDecor(p, d.id, { angle }))} />
            <NumberField label="Масштаб" value={d.scale} min={0.05} max={20} step={0.05} digits={2} onCommit={(scale) => apply((p) => moveDecor(p, d.id, { scale }))} />
          </div>
        </div>
      ))}
      <details className="where-models">
        <summary>Где брать модели</summary>
        <ul>
          <li>
            <a href="https://vinish.dev/free-3d-models/stadiums-and-arenas" target="_blank" rel="noreferrer">
              vinish.dev
            </a>{' '}
            — десять моделей стадионов и арен: чаша, беговые дорожки, крытая трибуна, терраса, мачта с
            прожекторами, экран, турникеты, тоннель. GLB, настоящие метры, CC BY 4.0 (нужна ссылка на автора).
          </li>
          <li>
            <a href="https://polyhaven.com/models" target="_blank" rel="noreferrer">
              Poly Haven
            </a>{' '}
            — мебель, деревья, ограждения, текстуры и HDRI, CC0, без указания авторства.
          </li>
          <li>
            <a href="https://kenney.nl/assets" target="_blank" rel="noreferrer">
              Kenney
            </a>{' '}
            и{' '}
            <a href="https://quaternius.com" target="_blank" rel="noreferrer">
              Quaternius
            </a>{' '}
            — низкополигональные наборы, CC0.
          </li>
          <li>
            <a href="https://github.khronos.org/glTF-Assets/" target="_blank" rel="noreferrer">
              Khronos glTF Sample Assets
            </a>{' '}
            — эталонные модели для проверки, что ваш просмотрщик вообще работает.
          </li>
        </ul>
        <p className="muted small">
          Файлы хранятся в браузере (IndexedDB), а не в проекте: в JSON остаётся только имя и место. На
          другом компьютере модели не появятся, пока файл не загрузят снова — 3D об этом скажет.
        </p>
      </details>
    </section>
  );
}
