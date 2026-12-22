import { useMemo, useRef, useState, type FormEvent } from 'react';
import { createProject, hallSpots, LAYOUTS, mastSpots, suggestDesign, suggestHeight, type DesignInput, type Layout } from '../core/design';
import { hallHeightFor, makeHall, MOUNTS, mountHeight } from '../core/hall';
import type { Hall } from '../core/project';
import { NORMS } from '../core/norms';
import { defaultNormOf, findSport } from '../core/sports';
import type { Photometry } from '../core/photometry';
import { DEG } from '../core/vec';
import library from '../library/luminaires.json';
import { notify, runAim, showProject } from '../state/actions';
import { setState } from '../state/store';
import { num } from './format';
import { Icon } from './Icon';
import { NormSelect } from './NormSelect';
import { SportPicker } from './SportPicker';
import { NumberField } from './NumberField';
import { Thumb } from './Thumb';

const LIBRARY = library as unknown as Photometry[];
/** Футбольные размеры сверх стандартного: их выбирают чаще всего. */
const PRESETS = [
  { id: 'big', name: 'Футбол 11 × 11', l: 105, w: 68, offset: 12 },
  { id: 'eight', name: 'Футбол 8 × 8', l: 60, w: 40, offset: 4 },
  { id: 'mini', name: 'Мини-футбол', l: 42, w: 22, offset: 2 },
];
/**
 * Школьные залы: ходовые размеры площадки и высоты. Высота — типовая практика
 * (в школьных залах чаще 6…10 м до ферм), а не требование нормы: её меняют в поле выше.
 */
const HALL_PRESETS = [
  { id: 'm24', name: '24 × 12', l: 24, w: 12, h: 6 },
  { id: 'm30', name: '30 × 18', l: 30, w: 18, h: 8 },
  { id: 'm36', name: '36 × 18', l: 36, w: 18, h: 8 },
  { id: 'm42', name: '42 × 24', l: 42, w: 24, h: 10 },
];
const AUTO = 'auto';

/** Отступ опор по умолчанию: у большого поля дальше, у площадки в зале — вплотную к стене. */
const offsetFor = (l: number, hall: boolean): number => (hall ? 2 : l >= 90 ? 12 : l >= 45 ? 5 : 3);

export function NewProject() {
  const [name, setName] = useState('');
  const [sportId, setSportId] = useState('football');
  const sport = findSport(sportId);
  const [size, setSize] = useState({ l: sport.pa.l, w: sport.pa.w });
  const [layout, setLayout] = useState<Layout>('sides4');
  const [offset, setOffset] = useState(offsetFor(sport.pa.l, sport.place === 'hall'));
  const [height, setHeight] = useState<number | null>(null);
  const [hallH, setHallH] = useState<number | null>(null);
  const [hallKind, setHallKind] = useState<Hall['kind']>('flat');
  const [mount, setMount] = useState<Hall['mount']>('ceiling');
  const [normId, setNormId] = useState('en-1');
  const [maintenance, setMaintenance] = useState(0.8);
  const [typeId, setTypeId] = useState(AUTO);
  const [perMast, setPerMast] = useState(8);
  const [progress, setProgress] = useState<number | null>(null);
  const cancelled = useRef(false);

  const inHall = sport.place === 'hall';
  // В зале высота задаётся потолком, а прожекторы висят ниже него на подвесе.
  const hall: Hall | undefined = inHall
    ? { ...makeHall(sportId), h: hallH ?? hallHeightFor(sportId, 'hall'), kind: hallKind, mount }
    : undefined;
  const h = inHall && hall ? mountHeight(hall) : (height ?? suggestHeight(layout, size.l, size.w, offset));
  const base = { ...size, sport: sportId, layout, offset, height: h, normId, maintenance, hall };
  const draft = useMemo(() => createProject({ ...base, name, type: LIBRARY[0]!, perMast: 1 }, []), [size, layout, offset, h, hallH, hallKind, mount]);
  const spots = hall ? hallSpots(layout, size.l, size.w, offset) : mastSpots(layout, size.l, size.w, offset);
  const elevation = Math.atan2(h, Math.min(...spots.map(([x, y]) => (layout === 'corners' ? Math.hypot(x, y) : Math.abs(y))))) / DEG;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    cancelled.current = false;
    let choice: Pick<DesignInput, 'type' | 'perMast'> = { type: LIBRARY.find((t) => t.id === typeId) ?? LIBRARY[0]!, perMast };
    let ok = true;
    if (typeId === AUTO) {
      setProgress(0);
      const search = suggestDesign(base, NORMS.find((n) => n.id === normId)!, LIBRARY);
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (cancelled.current) {
          setProgress(null);
          return;
        }
        const step = search.next();
        if (step.done) {
          choice = step.value;
          ok = step.value.ok;
          break;
        }
        setProgress(step.value);
      }
      setProgress(null);
    }
    showProject(createProject({ ...base, name, ...choice }, LIBRARY), '');
    setState({ view: 'plan' });
    await runAim();
    if (!ok) notify('С такими мачтами норма не выполняется. Поднимите мачты, добавьте ещё или выберите другой прожектор.');
  };

  return (
    <main className="start">
      <form className="new-form" onSubmit={submit}>
        <div className="panel-head">
          <button type="button" className="icon-button" onClick={() => setState({ dialog: 'projects' })} aria-label="Назад к проектам">
            <Icon name="back" />
          </button>
          <h1>Новый проект</h1>
        </div>

        <div className="field">
          <label htmlFor="new-name">Название</label>
          <div className="field-box">
            <input id="new-name" value={name} placeholder="Без названия" onChange={(e) => setName(e.currentTarget.value)} />
          </div>
        </div>

        <fieldset>
          <legend>Вид объекта</legend>
          <SportPicker
            value={sportId}
            onChange={(id) => {
              const next = findSport(id);
              setSportId(id);
              setSize({ l: next.pa.l, w: next.pa.w });
              setOffset(offsetFor(next.pa.l, next.place === 'hall'));
              setHeight(null);
              setNormId(defaultNormOf(next));
            }}
          />
        </fieldset>

        <fieldset>
          <legend>{sport.place === 'hall' ? 'Площадка' : 'Поле'}</legend>
          {sport.place === 'hall' && (
            <div className="chips" role="group" aria-label="Размеры школьного зала">
              {HALL_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={size.l === p.l && size.w === p.w}
                  title={`Типовой школьный зал: площадка ${p.l} × ${p.w} м, высота до ферм ${p.h} м`}
                  onClick={() => {
                    setSize({ l: p.l, w: p.w });
                    setOffset(offsetFor(p.l, true));
                    setHallH(p.h);
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
          {sport.id === 'football' && (
          <div className="chips">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={size.l === p.l && size.w === p.w}
                onClick={() => {
                  setSize({ l: p.l, w: p.w });
                  setOffset(p.offset);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
          )}
          <div className="fields">
            <NumberField label="Длина" unit="м" min={15} max={130} value={size.l} onChange={(l) => setSize({ ...size, l })} />
            <NumberField label="Ширина" unit="м" min={8} max={95} value={size.w} onChange={(w) => setSize({ ...size, w })} />
          </div>
          <p className="note">
            По линиям {sport.pa.l} × {sport.pa.w} м
            {sport.ta ? `, с зоной безопасности ${sport.ta.l} × ${sport.ta.w} м` : ''}. Сетка расчёта — по виду.
          </p>
        </fieldset>

        <fieldset>
          <legend>{inHall ? 'Зал и точки установки' : 'Мачты'}</legend>
          {inHall ? (
            <>
              <div className="chips" role="group" aria-label="Форма перекрытия">
                <button type="button" aria-pressed={hallKind === 'flat'} onClick={() => setHallKind('flat')}>
                  Зал
                </button>
                <button type="button" aria-pressed={hallKind === 'dome'} onClick={() => setHallKind('dome')}>
                  Купол
                </button>
              </div>
              <div className="chips" role="group" aria-label="Крепление прожекторов">
                {MOUNTS.map((m) => (
                  <button type="button" key={m.id} aria-pressed={mount === m.id} onClick={() => setMount(m.id)} title={m.hint}>
                    {m.name}
                  </button>
                ))}
              </div>
              <div className="fields">
                <NumberField
                  label={hallKind === 'dome' ? 'Высота до конька' : 'Высота зала'}
                  unit="м"
                  min={4}
                  max={40}
                  step={0.5}
                  value={hallH ?? hallHeightFor(sportId, 'hall')}
                  onChange={setHallH}
                  onClear={() => setHallH(null)}
                />
                <NumberField label="Отступ от площадки" unit="м" min={0.5} max={60} value={offset} onChange={setOffset} />
              </div>
              <p className="note">
                Прожекторы висят на {num(h)} м: ниже перекрытия на 1,5 м. Схема — {LAYOUTS.find((o) => o.id === layout)?.name.toLowerCase()}, точки стоят над полом зала,
                а не на газоне вокруг площадки. Дневной свет не считается: окна нужны, чтобы не ставить прожекторы вплотную к остеклению.
              </p>
            </>
          ) : null}
          <div className="layouts">
            {LAYOUTS.map((o) => (
              <label key={o.id} className="layout">
                <input type="radio" name="layout" checked={layout === o.id} onChange={() => setLayout(o.id)} />
                <LayoutIcon id={o.id} />
                <span>{o.name}</span>
              </label>
            ))}
          </div>
          {!inHall ? (
            <div className="fields">
              <NumberField label="Отступ от площадки" unit="м" min={0.5} max={60} value={offset} onChange={setOffset} />
              <NumberField label="Высота" unit="м" min={4} max={60} value={h} onChange={setHeight} onClear={() => setHeight(null)} />
            </div>
          ) : null}
          <p className={`note${!inHall && elevation < 24.5 ? ' is-warning' : ''}`}>
            {inHall ? 'Из центра площадки прожекторы видны под углом ' : 'Из центра площадки прожекторы видны под углом '}
            {num(elevation)}° к горизонту.
            {inHall
              ? ' В зале высоту ограничивают перекрытие и крепление: выше них прожекторы не повесить, зато и слепящее действие считается по GR.'
              : sport.id === 'football'
                ? elevation < 24.5
                  ? ' УЕФА советует от 25°: ниже будет слепить.'
                  : elevation > 45.5
                    ? ' УЕФА советует до 45°: выше тени становятся резкими.'
                    : ' УЕФА советует от 25° до 45°.'
                : ' Совет УЕФА про 25–45° относится к футболу; здесь смотрите на GR: чем ниже мачты, тем сильнее слепящее действие.'}
          </p>
        </fieldset>

        <fieldset>
          <legend>Норма и прожекторы</legend>
          <NormSelectField sport={sportId} value={normId} onChange={setNormId} />
          <div className="field">
            <label htmlFor="new-type">Прожектор</label>
            <select id="new-type" className="select" value={typeId} onChange={(e) => setTypeId(e.currentTarget.value)}>
              <option value={AUTO}>Подобрать по мощности и количеству</option>
              {LIBRARY.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}, {num(t.flux)} лм
                </option>
              ))}
            </select>
          </div>
          <div className="fields">
            {typeId !== AUTO && <NumberField label="На каждой мачте" unit="шт." min={1} max={120} digits={0} value={perMast} onChange={(v) => setPerMast(Math.round(v))} />}
            <NumberField label="Коэф. эксплуатации" min={0.3} max={1} step={0.01} value={maintenance} onChange={setMaintenance} />
          </div>
        </fieldset>

        {progress === null ? (
          <button className="button is-primary is-large" type="submit">
            Рассчитать
          </button>
        ) : (
          <button className="button is-large" type="button" onClick={() => (cancelled.current = true)}>
            <Icon name="stop" />
            Подбираю прожекторы, {Math.round(progress * 100)} %
          </button>
        )}
      </form>
      <div className="new-preview">
        <Thumb project={draft} light={false} />
      </div>
    </main>
  );
}

function NormSelectField({ sport, value, onChange }: { sport: string; value: string; onChange: (id: string) => void }) {
  const norm = NORMS.find((n) => n.id === value);
  return (
    <div className="field">
      <label htmlFor="new-norm">Норма</label>
      <NormSelect id="new-norm" value={value} onChange={onChange} withCustom={false} sport={sport} />
      {norm && (
        <span className="note">
          {norm.scope}. Средняя от {num(norm.eh.avg ?? 0)} лк{norm.ev ? `, вертикальная от ${num(norm.ev.avg ?? 0)} лк` : ''}.
        </span>
      )}
    </div>
  );
}

function LayoutIcon({ id }: { id: Layout }) {
  const spots = mastSpots(id, 30, 19, 3.6);
  return (
    <svg viewBox="-22 -15 44 30" aria-hidden="true">
      <rect x="-15" y="-9.5" width="30" height="19" />
      <path d="M0-9.5v19" />
      {spots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="2" />
      ))}
    </svg>
  );
}
