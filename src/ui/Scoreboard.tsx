import { normTitle, type Criterion, type Status } from '../core/norms';
import { runAim, setNorm, stopAim } from '../state/actions';
import { setState, useOutcome, useStore, type Outcome } from '../state/store';
import { num, short } from './format';
import { Icon } from './Icon';
import { NormSelect } from './NormSelect';

export interface Tile {
  id: string;
  label: string;
  hint: string;
  value: string;
  unit: string;
  limit: string;
  status: Status;
}

const gap = (c: Criterion) => (c.limit === undefined ? 0 : c.kind === 'min' ? c.value / c.limit : c.limit / Math.max(c.value, 1e-9));
const worst = (list: Criterion[]) => list.reduce((a, b) => (gap(b) < gap(a) ? b : a));

function tile(c: Criterion, label = c.short, hint = c.label): Tile {
  const limit = c.limit === undefined ? '' : `${c.kind === 'min' ? 'от' : 'до'} ${num(c.limit, c.digits === 3 ? 2 : 0)}`;
  return { id: c.id, label, hint, value: num(c.value, c.digits), unit: c.unit, limit, status: c.status };
}

/** На табло вертикальные плоскости сведены к худшей из четырёх; все значения — в отчёте. */
export function tilesOf({ criteria }: Outcome): Tile[] {
  const pick = (test: RegExp) => criteria.filter((c) => test.test(c.id));
  const tiles = pick(/^(avg|min|u2|u1|maur)$/).map((c) => tile(c));
  const vertical: [RegExp, string, string][] = [
    [/^ev\d$/, 'Eв ср', 'Вертикальная средняя, худшая из четырёх плоскостей'],
    [/^ev\dmin$/, 'Eв мин', 'Вертикальная минимальная, худшая из четырёх плоскостей'],
    [/^ev\du2$/, 'Eв мин/ср', 'Равномерность вертикальной Eмин/Eср, худшая плоскость'],
    [/^ev\du1$/, 'Eв мин/макс', 'Равномерность вертикальной Eмин/Eмакс, худшая плоскость'],
  ];
  for (const [test, label, hint] of vertical) {
    const list = pick(test).filter((c) => c.limit !== undefined);
    if (list.length) tiles.push(tile(worst(list), label, hint));
  }
  tiles.push(...pick(/^gr$/).map((c) => tile(c)));
  return tiles;
}

export const STATUS_TEXT: Record<Status, string> = {
  pass: 'выполнено',
  near: 'выполнено на пределе',
  fail: 'не выполнено',
  info: 'не нормируется',
};

export function verdict(criteria: Criterion[]): { ok: boolean; text: string } {
  const judged = criteria.filter((c) => c.limit !== undefined);
  const failed = judged.filter((c) => c.status === 'fail').length;
  return failed === 0
    ? { ok: true, text: 'Норма выполнена' }
    : { ok: false, text: `Не выполнено ${failed} из ${judged.length}` };
}

export function Scoreboard() {
  const outcome = useOutcome();
  const project = useStore((s) => s.project)!;
  const aiming = useStore((s) => s.aiming);
  const present = useStore((s) => s.present);
  if (!outcome || present) return null;
  const { ok, text } = verdict(outcome.criteria);

  return (
    <section className="scoreboard" aria-label={`Показатели: ${normTitle(outcome.norm)}`}>
      <div className="score-norm">
        <NormSelect label="Норма" value={project.normId} onChange={setNorm} sport={project.sport} />
        <button className={`verdict ${ok ? 'is-pass' : 'is-fail'}`} onClick={() => setState({ view: 'report' })} title="Все показатели — в отчёте">
          <Icon name={ok ? 'check' : 'cross'} size={16} />
          {text}
        </button>
      </div>
      <dl className="score-tiles">
        {tilesOf(outcome).map((t) => (
          <div key={t.id} className={`score-tile is-${t.status}`} title={`${t.hint}: ${STATUS_TEXT[t.status]}`}>
            <dt>{t.label}</dt>
            <dd>
              <span className="digits">{t.value}</span>
              {t.unit && <span className="unit">{t.unit}</span>}
            </dd>
            <dd className="limit">
              {t.status !== 'info' && <Icon name={t.status === 'fail' ? 'cross' : 'check'} size={13} />}
              {t.limit || 'без нормы'}
              <span className="sr-only">, {STATUS_TEXT[t.status]}</span>
            </dd>
          </div>
        ))}
        <div className="score-tile is-info" title="Установленная мощность прожекторов">
          <dt>Мощность</dt>
          <dd>
            <span className="digits">{short(outcome.results.power / 1000, 1)}</span>
            <span className="unit">кВт</span>
          </dd>
          <dd className="limit">{num(project.luminaires.length)} шт.</dd>
        </div>
      </dl>
      <div className="score-action">
        {aiming === null ? (
          <button className="button is-primary" onClick={() => void runAim()} title="Подобрать точки прицеливания под выбранную норму">
            <Icon name="target" />
            Навести автоматически
          </button>
        ) : (
          <button className="button" onClick={stopAim} aria-live="polite">
            <Icon name="stop" />
            Остановить, {Math.round(aiming * 100)} %
          </button>
        )}
      </div>
    </section>
  );
}
