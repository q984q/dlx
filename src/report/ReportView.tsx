import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { advice } from '../core/advice';
import { zoneMap, zoneOf } from '../core/zones';
import { aimAngles, MAX_TILT } from '../core/angles';
import { check, NORMS, normTitle, type Criterion, type Norm } from '../core/norms';
import { activeGrid } from '../core/project';
import { SPILL_ZONES } from '../core/spill';
import { FENCE_SIDES, fenceOf } from '../core/fence';
import { standHeight } from '../core/stands';
import { heightLabel, metricsOf } from '../core/variants';
import { Solver, type Results } from '../core/lighting';
import { summarize } from '../core/photometry';
import { gridPoint, luminaireFlux, typeOf, type Project, type ProjectInfo } from '../core/project';
import { drawPlan, fitCamera, lux, planBounds, type PlanStyle } from '../plan/draw';
import type { MapField } from '../plan/map-field';
import { bandColors, css } from '../plan/palette';
import { useMap } from '../plan/use-map';
import { download, fileBase, projectTitle, setInfo, setNorm } from '../state/actions';
import { sportOf } from '../core/sports';
import { pitchKit, pitchMarks } from '../plan/pitch-marks';
import { daylightOf } from '../core/daylight';
import { hallOf, mountName } from '../core/hall';
import { surfacesOf } from '../core/reflection';
import { useOutcome, useStore, type Outcome } from '../state/store';
import { date, lamps, masts, num, short } from '../ui/format';
import { Icon } from '../ui/Icon';
import { STATUS_TEXT, verdict } from '../ui/Scoreboard';
import { aimingCsv, valuesCsv } from './csv';
import { drawZoneFigure, MAST_COLORS } from './zones-figure';

export default function ReportView() {
  const project = useStore((s) => s.project)!;
  const origin = useStore((s) => s.origin);
  const outcome = useOutcome()!;
  const map = useMap(project, outcome.shown.z);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { norm, criteria, results } = outcome;
  const { ok, text } = verdict(criteria);
  const title = projectTitle(project, origin);
  const sport = sportOf(project);
  const hall = hallOf(project);
  const along = project.pitch.l >= project.pitch.w;
  const kit = pitchKit(pitchMarks(along ? project.pitch.l : project.pitch.w, along ? project.pitch.w : project.pitch.l, sport.id), sport.id);
  const shadedPoints = results.shade ? Array.from(results.shade).filter((v) => v > 0.5).length : 0;
  const fence = fenceOf(project);
  const shadedBy = project.stands && fence.enabled && fence.opaque ? 'В тени конструкций' : project.stands ? 'В тени трибуны' : 'В тени забора';

  const savePlan = () => canvas.current?.toBlob((b) => b && download(`${fileBase()}, план.png`, b), 'image/png');

  return (
    <div className="report-scroll">
      <div className="report-actions">
        <button className="button is-primary" onClick={() => window.print()}>
          <Icon name="print" />
          Печать или PDF
        </button>
        <button className="button" onClick={() => download(`${fileBase()}, наведение.csv`, aimingCsv(project))}>
          <Icon name="download" />
          Таблица наведения, CSV
        </button>
        <button className="button" onClick={() => download(`${fileBase()}, освещённость.csv`, valuesCsv(outcome))}>
          <Icon name="download" />
          Точки сетки, CSV
        </button>
        <button className="button" onClick={savePlan}>
          <Icon name="download" />
          План, PNG
        </button>
      </div>

      <article className="sheet">
        <header className="sheet-head">
          <h1>{title}</h1>
          <p>
            Светотехнический расчёт, {date(Date.now())} · {sport.name}
          </p>
          <div className="sheet-info">
            <InfoField name="object" label="Объект" value={project.info.object} />
            <InfoField name="customer" label="Заказчик" value={project.info.customer} />
            <InfoField name="author" label="Расчёт выполнил" value={project.info.author} />
          </div>
        </header>

        <Block title={`Проверка: ${normTitle(norm)}`}>
          <p className={`sheet-verdict ${ok ? 'is-pass' : 'is-fail'}`}>
            <Icon name={ok ? 'check' : 'cross'} />
            {text}
          </p>
          <Criteria criteria={criteria} />
          <p className="sheet-note">
            Источник норм: {norm.source}. {norm.note ?? ''}
          </p>
          {(project.evZ ?? 1) !== 1 && (
            <p className="sheet-note">
              Вертикальные плоскости посчитаны на {short(project.evZ ?? 1)} м над {sport.place === 'hall' ? 'полом' : 'покрытием'} — так задано в свойствах проекта; горизонталь
              по-прежнему на 1 м.
            </p>
          )}
        </Block>

        <Block title="Рекомендации">
          <Advice items={advice(project, norm, results, criteria)} />
          {sport.id !== 'football' && sport.id !== 'futsal' && (
            <p className="sheet-note">
              Советы и раскладки написаны для футбольного поля: размеры площадки и требования класса взяты для вида «{sport.name}», но схемы
              расстановки и тексты подсказок пока футбольные.
            </p>
          )}
        </Block>

        <Block title="План освещённости">
          <PlanFigure project={project} outcome={outcome} map={map} canvas={canvas} />
        </Block>

        <Block title="Установка">
          <dl className="sheet-facts">
            <Fact label="Площадка" value={`${sport.name}: ${short(project.pitch.l)} × ${short(project.pitch.w)} м`} />
            <Fact label="Разметка" value={kit} />
            {hall ? (
              <Fact
                label="Помещение"
                value={
                  `${hall.kind === 'dome' ? 'свод' : 'зал'}, ${short(hall.h, 1)} м до ${hall.kind === 'dome' ? 'конька' : 'потолка'}, ` +
                  `${mountName(hall.mount).toLowerCase()}` +
                  (hall.windows ? `, окна ${short(hall.windows.sill, 1)}–${short(hall.windows.top, 1)} м` : ', без окон')
                }
              />
            ) : null}
            <Fact
              label={hall ? 'Точки установки' : 'Мачты'}
              value={hall ? `${num(project.masts.length)} шт., высота ${heights(project)} м` : `${masts(project.masts.length)}, высота ${heights(project)} м`}
            />
            <Fact label="Прожекторы" value={num(project.luminaires.length)} />
            <Fact label="Мощность" value={`${num(results.power / 1000, 1)} кВт`} />
            <Fact label="Световой поток" value={`${num(results.flux / 1e6, 2)} Млм`} />
            <Fact label="Удельная мощность" value={`${num((results.power / (project.pitch.l * project.pitch.w) / Math.max(1, outcome.results.main.avg)) * 100, 2)} Вт/м² на 100 лк`} />
            <Fact label="Коэффициент эксплуатации" value={short(project.maintenance)} />
            {results.indirect ? (
              <Fact
                label="Переотражённый свет"
                value={`+${num(results.indirect.horizontal)} лк (${num(results.indirect.share * 100)} % от прямого), ρ ${num(results.indirect.surfaces.rho, 2)}`}
              />
            ) : hall ? (
              <Fact label="Переотражённый свет" value={`не учтён — считается только прямой (ρ поверхностей ${num(surfacesOf(project)?.rho ?? 0, 2)})`} />
            ) : null}
            <Fact label="Плоскости Eв" value={`${short(project.evZ ?? 1)} м над ${sport.place === 'hall' ? 'полом' : 'покрытием'}`} />
            {project.stands && !hall ? (
              <Fact
                label="Трибуны"
                value={
                  `${project.stands.rows} рядов по ${short(project.stands.tread, 2)} м, высота ${short(standHeight(project.stands), 2)} м, ` +
                  `отступ ${short(project.stands.gap, 0)} м${project.stands.behindGoals ? ', ещё за воротами' : ''}`
                }
              />
            ) : null}
            {fence.enabled && !hall ? (
              <Fact
                label="Ограда"
                value={`${short(fence.height, 1)} м, отступ ${short(fence.offset, 1)} м, ${fence.opaque ? 'глухой забор' : 'сетка'}, сторон: ${
                  FENCE_SIDES.filter((x) => fence.sides[x.id]).length
                } из 4`}
              />
            ) : null}
            {shadedPoints > 0 ? <Fact label={shadedBy} value={`${num(shadedPoints)} точек`} /> : null}
            {hall ? null : (
              <Fact
                label="За участком"
                value={`${num(results.spill.max, results.spill.limit < 10 ? 1 : 0)} лк, предел ${results.spill.zone} — ${num(results.spill.limit)} лк`}
              />
            )}
          </dl>
          <TypesTable project={project} />
        </Block>

        <Block title="Слепящее действие для игроков">
          <Glare results={results} norm={norm} hall={!!hall} />
        </Block>

        <DaylightBlock project={project} />
        {hall ? null : (
          <Block title="Засветка за пределами участка">
            <SpillTable results={results} />
          </Block>
        )}

        <Block title="Режимы и резервное освещение">
          <Modes project={project} results={results} norm={norm} />
        </Block>

        <Block title="Варианты">
          <VariantsTable project={project} outcome={outcome} />
        </Block>

        <Block title="Классы и требования">
          <p className="sheet-note">
            Что требует каждый класс и что получается в этом проекте сейчас (одни и те же точки, меняются только нормы). В последнем столбце — сколько
            требований класса выполнено; строку можно выбрать, и табло с протоколом пересчитаются под неё.
          </p>
          <ClassTable results={results} current={norm.id} />
        </Block>

        <Block title={`Освещённость в точках сетки, лк`} wide>
          <p className="sheet-note">
            {outcome.shown.nx} × {outcome.shown.ny} точек, высота {short(outcome.shown.z)} м, горизонтальная плоскость.
          </p>
          <ValuesTable outcome={outcome} />
        </Block>

        <Block title="Наведение прожекторов">
          <p className="sheet-note">
            Координаты в метрах, углы в градусах. Угол отсчитан от вертикали, азимут — от оси X против часовой стрелки, «куда светит» — место поля, куда
            попадает ось луча. Если строка помечена красным, луч уходит мимо поля.
          </p>
          <AimingTables project={project} />
        </Block>

        <Block title="Как посчитано">
          <p>
            Освещённость в точке — сумма прямого света всех прожекторов по их кривым силы света, умноженная на коэффициент эксплуатации. Отражённый
            свет и туман не учитываются. Трибуны затеняют поле: каждая точка проверяется на прямую видимость из каждого прожектора, и свет,
            перекрытый трибуной или глухим забором, в сумму не идёт — доля потерь видна в разделе «Установка». Сетка-рабица прозрачная и свет
            не держит; козырьки и опоры в модели не заданы. Засветка за участком считается на земле в полосах 5, 10, 20 и 30 м от границы освещаемой территории.
            Показатель GR посчитан по CIE 112 в 96 точках поля на высоте 1,75 м, взгляд
            через каждые 15° с наклоном 2° вниз, коэффициент отражения газона 0,2.
          </p>
          <p>
            Расчёт не проверяет цветопередачу, цветовую температуру и пульсацию. Резервное освещение считается по отказу каждого второго
            прожектора, а не по схеме питания: как именно запитаны группы, проверяет электрик. Перед согласованием результаты стоит подтвердить
            в сертифицированной программе или замером.
          </p>
        </Block>
      </article>
    </div>
  );
}

function Block({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`sheet-block${wide ? ' is-wide' : ''}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

function InfoField({ name, label, value }: { name: keyof ProjectInfo; label: string; value: string }) {
  return (
    <label className={value ? undefined : 'is-empty'}>
      <span>{label}</span>
      <input value={value} placeholder="Не указано" onChange={(e) => setInfo({ [name]: e.currentTarget.value })} />
    </label>
  );
}

function heights(p: Project): string {
  const h = [...new Set(p.masts.map((m) => m.h))].sort((a, b) => a - b);
  return h.length === 1 ? short(h[0]!) : `${short(h[0]!)}–${short(h[h.length - 1]!)}`;
}

function Criteria({ criteria }: { criteria: Criterion[] }) {
  const groups = [...new Set(criteria.map((c) => c.group))];
  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th scope="col">Показатель</th>
          <th scope="col">Расчёт</th>
          <th scope="col">Норма</th>
          <th scope="col">Выполнено</th>
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g}>
          <tr className="group">
            <th scope="colgroup" colSpan={4}>
              {g}
            </th>
          </tr>
          {criteria
            .filter((c) => c.group === g)
            .map((c) => (
              <tr key={c.id} className={`is-${c.status}`}>
                <th scope="row">{c.label}</th>
                <td>
                  {num(c.value, c.digits)} {c.unit}
                </td>
                <td>{c.limit === undefined ? 'нет' : `${c.kind === 'min' ? 'от' : 'до'} ${num(c.limit, c.digits === 3 ? 2 : 0)} ${c.unit}`}</td>
                <td>{STATUS_TEXT[c.status]}</td>
              </tr>
            ))}
        </tbody>
      ))}
    </table>
  );
}

function PlanFigure({ project, outcome, map, canvas }: { project: Project; outcome: Outcome; map: MapField; canvas: React.RefObject<HTMLCanvasElement | null> }) {
  const [ready, setReady] = useState(false);
  useEffect(() => void document.fonts.load("600 12px 'Sofia Sans Extra Condensed Variable'", '0лк').then(() => setReady(true)), []);
  const W = 1000;
  const H = useMemo(() => {
    const b = planBounds(project);
    const ratio = (b.y1 - b.y0) / Math.max(1, b.x1 - b.x0);
    return Math.round(Math.min(1100, Math.max(420, (W - 110) * ratio + 110)));
  }, [project]);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const k = 2;
    el.width = W * k;
    el.height = H * k;
    const ctx = el.getContext('2d')!;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const none: ReadonlySet<string> = new Set();
    const style: PlanStyle = {
      theme: 'paper',
      layers: { map: true, lines: true, values: true, rays: project.luminaires.length <= 60 },
      picked: none,
      linked: none,
      mastId: null,
      hover: null,
      text: 14,
      labels: true,
    };
    drawPlan(ctx, W, H, fitCamera(project, W, H, 55), project, outcome, map, style);
  }, [project, outcome, map, H, ready, canvas]);
  const colors = bandColors(map.levels.length, 'paper');
  return (
    <figure>
      <canvas ref={canvas} style={{ aspectRatio: `${W} / ${H}` }} aria-label="План поля с картой освещённости" />
      <figcaption>
        {colors.map((c, i) => (
          <span key={i}>
            <i style={{ background: css(c) }} />
            {i === 0 ? `до ${lux(map.levels[0] ?? 0, 0)}` : `от ${short(map.levels[i - 1]!)}`}
          </span>
        ))}
        <span>лк</span>
      </figcaption>
    </figure>
  );
}

function TypesTable({ project }: { project: Project }) {
  const used = project.types
    .map((t) => ({ t, own: project.luminaires.filter((l) => l.typeId === t.id) }))
    .filter((q) => q.own.length > 0);
  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th scope="col">Прожектор</th>
          <th scope="col">Штук</th>
          <th scope="col">Мощность, Вт</th>
          <th scope="col">Поток, лм</th>
          <th scope="col">Луч 50 %</th>
          <th scope="col">Файл фотометрии</th>
        </tr>
      </thead>
      <tbody>
        {used.map(({ t, own }) => {
          const s = summarize(t);
          const fluxes = [...new Set(own.map((l) => luminaireFlux(l, t)))].sort((a, b) => a - b);
          return (
            <tr key={t.id}>
              <th scope="row">{t.name}</th>
              <td>{own.length}</td>
              <td>{num(t.power, t.power % 1 ? 1 : 0)}</td>
              <td>{fluxes.length === 1 ? num(fluxes[0]!) : `${num(fluxes[0]!)}–${num(fluxes[fluxes.length - 1]!)}`}</td>
              <td>
                {num(s.beam50[0])}° × {num(s.beam50[1])}°
              </td>
              <td className="is-text">{t.source}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ValuesTable({ outcome }: { outcome: Outcome }) {
  const { shown: grid, shownValues: v } = outcome;
  const { low, high } = useMemo(() => {
    let low = 0;
    let high = 0;
    v.forEach((x, i) => {
      if (x < v[low]!) low = i;
      if (x > v[high]!) high = i;
    });
    return { low, high };
  }, [v]);
  const digits = v[high]! < 100 ? 1 : 0;
  const columns = Array.from({ length: grid.nx }, (_, i) => i);
  const rows = Array.from({ length: grid.ny }, (_, j) => grid.ny - 1 - j);
  return (
    <div className="values-scroll">
      <table className="values">
        <thead>
          <tr>
            <th scope="col">Y \ X, м</th>
            {columns.map((i) => (
              <th key={i} scope="col">
                {short(gridPoint(grid, i, 0)[0], 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j}>
              <th scope="row">{short(gridPoint(grid, 0, j)[1], 1)}</th>
              {columns.map((i) => {
                const k = j * grid.nx + i;
                return (
                  <td key={i} className={k === low ? 'is-low' : k === high ? 'is-high' : undefined}>
                    {lux(v[k]!, digits)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Рисунок «зоны → прожекторы»: поле на девять зон, в каждой — сколько прожекторов какой
 * мачты туда целится. Сразу видно, кто держит углы, а какая зона осталась тёмной.
 */
function ZonesFigure({ project }: { project: Project }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const W = 760;
  const H = Math.max(250, Math.round((W - 92) * (project.pitch.w / project.pitch.l) + 68));
  const map = useMemo(() => zoneMap(project), [project]);
  useEffect(() => void document.fonts.load("600 12px 'Sofia Sans Extra Condensed Variable'", '0лк').then(() => setReady(true)), []);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const k = 2;
    el.width = W * k;
    el.height = H * k;
    const ctx = el.getContext('2d')!;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawZoneFigure(ctx, W, H, project, map, 'paper');
  }, [project, map, H, ready, canvas]);
  const empty = map.zones.filter((z) => z.shares.length === 0).length;
  return (
    <figure className="zone-figure">
      <canvas ref={canvas} style={{ aspectRatio: `${W} / ${H}` }} aria-label="Зоны поля и прожекторы, которые в них светят" />
      <figcaption>
        {project.masts.map((m, i) => (
          <span key={m.id}>
            <i style={{ background: MAST_COLORS[i % MAST_COLORS.length] }} />
            {m.name} — {project.luminaires.filter((l) => l.mastId === m.id).length}
          </span>
        ))}
        {map.outside > 0 && <span>Мимо поля: {map.outside}</span>}
        {empty > 0 && <span>Зон без прожекторов: {empty}</span>}
      </figcaption>
    </figure>
  );
}

function AimingTables({ project }: { project: Project }) {
  const steep = project.luminaires.filter((l) => aimAngles(l).tilt > MAX_TILT).length;
  return (
    <>
      {steep > 0 && <p className="sheet-note">Положе 70° от вертикали стоят {lamps(steep)}: руководства FIFA и УЕФА советуют так не наводить.</p>}
      <ZonesFigure project={project} />
      <div className="aiming">
        {project.masts.map((m) => (
          <table key={m.id} className="sheet-table">
            <caption>
              {m.name}: X {short(m.x, 1)}, Y {short(m.y, 1)}, высота {short(m.h, 1)}
            </caption>
            <thead>
              <tr>
                <th scope="col">№</th>
                <th scope="col">X</th>
                <th scope="col">Y</th>
                <th scope="col">Угол</th>
                <th scope="col">Азимут</th>
                <th scope="col">Куда светит</th>
              </tr>
            </thead>
            <tbody>
              {project.luminaires
                .filter((l) => l.mastId === m.id)
                .map((l, i) => {
                  const a = aimAngles(l);
                  const where = zoneOf(project.pitch, l.aim[0], l.aim[1]);
                  return (
                    <tr key={l.id} title={typeOf(project, l)?.name}>
                      <th scope="row">{i + 1}</th>
                      <td>{num(l.aim[0], 1)}</td>
                      <td>{num(l.aim[1], 1)}</td>
                      <td>{num(a.tilt, 1)}</td>
                      <td>{num(a.azimuth, 1)}</td>
                      <td className={`is-text${where === 'мимо поля' ? ' cell-fail' : ''}`}>{where}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        ))}
      </div>
    </>
  );
}

/** Варианты установки: текущий расчёт и снимки, снятые кнопкой «Сохранить вариант». */
function VariantsTable({ project, outcome }: { project: Project; outcome: Outcome }) {
  const variants = project.variants ?? [];
  const current = metricsOf(project, outcome.results);
  const normName = (id: string) => {
    const n = NORMS.find((x) => x.id === id);
    return n ? normTitle(n) : 'свои требования';
  };
  const norm = outcome.norm;
  const rows = [
    {
      id: 'now',
      name: 'Сейчас',
      norm: normTitle(norm),
      setup: `${masts(project.masts.length)}, ${heightLabel(project)}, ${project.luminaires.length} шт.`,
      m: current,
      at: null as number | null,
    },
    ...variants.map((v) => ({
      id: v.id,
      name: v.name,
      norm: normName(v.normId),
      setup: `${masts(v.masts)}, ${v.height}, ${v.lamps} шт.`,
      m: v.metrics,
      at: v.at,
    })),
  ];
  return (
    <>
      <table className="sheet-table is-tight">
        <thead>
          <tr>
            <th scope="col">Вариант</th>
            <th scope="col">Класс</th>
            <th scope="col">Установка</th>
            <th scope="col">Eср, лк</th>
            <th scope="col">Eмин/Eср</th>
            <th scope="col">GR</th>
            <th scope="col">Eв, лк</th>
            <th scope="col">Мощность, кВт</th>
            <th scope="col">За участком, лк</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.id === 'now' ? 'group' : undefined}>
              <th scope="row">
                {r.name}
                {r.at ? <small className="variant-date"> {date(r.at)}</small> : null}
              </th>
              <td className="is-text">{r.norm}</td>
              <td className="is-text">{r.setup}</td>
              <td>{num(r.m.eh)}</td>
              <td>{num(r.m.u2, 2)}</td>
              <td>{num(r.m.gr)}</td>
              <td>{num(r.m.ev)}</td>
              <td>{num(r.m.power / 1000, 1)}</td>
              <td>{num(r.m.spill, r.m.spill < 10 ? 1 : 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sheet-note">
        {variants.length === 0
          ? 'Пока один вариант. Кнопка «Сохранить вариант» в свойствах проекта снимает показатели установки — после смены числа мачт, высоты или прожекторов их можно сравнить здесь.'
          : 'Показатели сняты в момент сохранения варианта; чтобы обновить — сохраните его заново. Строка «Сейчас» всегда считается по нынешнему проекту.'}
      </p>
    </>
  );
}

/** Засветка за границей участка: сколько света уходит на соседние территории. */
function SpillTable({ results }: { results: Results }) {
  const spill = results.spill;
  const digits = spill.limit < 10 ? 1 : 0;
  return (
    <>
      <table className="sheet-table is-tight">
        <thead>
          <tr>
            <th scope="col">Полоса от границы</th>
            <th scope="col">Наибольшая, лк</th>
            <th scope="col">Средняя, лк</th>
            <th scope="col">Предел зоны {spill.zone}, лк</th>
          </tr>
        </thead>
        <tbody>
          {spill.rows.map((r) => (
            <tr key={r.distance} className={r.max > spill.limit ? 'is-fail' : 'is-pass'}>
              <th scope="row">{r.distance} м</th>
              <td>{num(r.max, digits)}</td>
              <td>{num(r.avg, digits)}</td>
              <td>{num(spill.limit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`sheet-verdict ${spill.over ? 'is-fail' : 'is-pass'}`}>
        <Icon name={spill.over ? 'cross' : 'check'} />
        {spill.over
          ? `Засветка ${num(spill.max, digits)} лк в полосе ${num(spill.distance ?? 0)} м — выше предела зоны ${spill.zone}`
          : `Засветка за участком в пределах зоны ${spill.zone}: ${num(spill.max, digits)} лк из ${num(spill.limit)}`}
      </p>
      <p className="sheet-note">
        Граница участка — освещаемая территория вместе с опорами. Зона окружения выбирается в свойствах проекта: сейчас {spill.zone} — {SPILL_ZONES[spill.zone].where}. CIE 150 задаёт пределы 2 лк (E1),
        5 лк (E2), 10 лк (E3) и 25 лк (E4). Норма относится к вертикальной освещённости на окнах, здесь же
        посчитана горизонтальная на земле, поэтому значения — ориентир: превышение предела означает, что границу участка стоит защитить
        козырьками или наклоном крайних прожекторов внутрь поля.
      </p>
    </>
  );
}

/** Режимы мощности и резерв: сколько остаётся света при диммировании и при отказе половины прожекторов. */
function Modes({ project, results, norm }: { project: Project; results: Results; norm: Norm }) {
  const reserve = useMemo(() => {
    const keep = project.luminaires.filter((_, i) => i % 2 === 0);
    if (keep.length === 0) return null;
    const half = { ...project, luminaires: keep };
    return new Solver().solve(half, activeGrid(half));
  }, [project]);
  const fifa = norm.grid === 'fifa';
  const avg = fifa ? results.fifa.eh.avg : results.main.avg;
  const mode = (share: number) => num(avg * share);
  const reserveAvg = reserve ? (fifa ? reserve.fifa.eh.avg : reserve.main.avg) : 0;
  const need = /КФФ/.test(norm.family) ? (norm.eh.avg ?? 0) : 0;
  // Резерв по регламенту КФФ: 350 лк для категории 2, 800 — для 3, 900 — для 4 и 5.
  const reserveNeed = /КФФ/.test(norm.family)
    ? /4 и 5/.test(norm.name)
      ? 900
      : /Категория 3/.test(norm.name)
        ? 800
        : 350
    : 0;
  const rows = [
    { name: 'Матч, 100 % мощности', value: num(avg), note: need ? `норма ${num(need)} лк` : 'полный поток' },
    { name: 'Игра, 70 %', value: mode(0.7), note: 'режим «игра» регламента КФФ — от 1 000 лк' },
    { name: 'Тренировка, 36 %', value: mode(0.36), note: 'режим «тренировка» регламента КФФ — от 500 лк' },
    {
      name: 'Резерв: каждый второй прожектор',
      value: reserve ? num(reserveAvg) : '—',
      note: reserveNeed
        ? `нужно ${num(reserveNeed)} лк по регламенту КФФ — ${reserveAvg >= reserveNeed ? 'выполнено' : 'не выполнено'}`
        : 'КФФ: 350 лк (кат. 2), 800 лк (кат. 3), 900 лк (кат. 4–5)',
    },
  ];
  return (
    <>
      <table className="sheet-table is-tight">
        <thead>
          <tr>
            <th scope="col">Режим</th>
            <th scope="col">Eср, лк</th>
            <th scope="col" className="is-text">
              Зачем
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="is-info">
              <th scope="row">{r.name}</th>
              <td>{r.value}</td>
              <td className="is-text">{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sheet-note">
        Диммирование уменьшает поток пропорционально, поэтому освещённость считается умножением. Резерв посчитан честно: каждый второй прожектор
        выключен и расчёт повторён — так видно, что останется при отказе части установки.
      </p>
    </>
  );
}

function Advice({ items }: { items: ReturnType<typeof advice> }) {
  if (items.length === 0) return <p className="sheet-note">Замечаний нет.</p>;
  return (
    <ul className="advice">
      {items.map((a) => (
        <li key={a.id} className={`is-${a.tone}`}>
          <strong>{a.title}</strong>
          <span>{a.body}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Дневной свет: оценка КЕО по окнам зала. Это не протокол — считается геометрическая
 * составляющая плюс отражённая по методу раздельного потока, без солнца и затенения.
 */
function DaylightBlock({ project }: { project: Project }) {
  const zone = project.daylightZone ?? '3';
  const day = useMemo(() => daylightOf(project, zone), [project, zone]);
  if (!day) return null;
  const low = day.below * 100;
  const tone = day.avg >= day.need ? 'is-info' : 'is-fail';
  return (
    <Block title="Дневной свет (оценка)">
      <p className={`sheet-verdict ${tone}`}>
        КЕО в среднем {num(day.avg, 2)} %, наименьший {num(day.min, 2)} % при ориентире {num(day.need, 2)} % —{' '}
        {low > 50 ? `ниже ориентира на ${num(low)} % площади` : `${num(100 - low)} % площади не ниже ориентира`}
      </p>
      <dl className="sheet-facts">
        <Fact label="Остекление" value={`${num(day.glass, 1)} м², пропускание 0,72`} />
        <Fact label="От окон" value={`${num(day.sky, 2)} %`} />
        <Fact label="От отражений" value={`${num(day.reflected, 2)} %`} />
        <Fact label="Пояс светового климата" value={`${['I', 'II', 'III'][Number(zone) - 1] ?? zone}, боковое освещение`} />
        <Fact label="Наибольший КЕО" value={`${num(day.max, 2)} %`} />
      </dl>
      <p className="sheet-note">
        Оценка, а не протокол: небо сплошной облачности по МКО, окна — прямоугольные ленты на стенах, без солнца, инсоляции, затенения соседними
        зданиями, штор, переплётов и откосов. Отражённая составляющая — метод раздельного потока (BRE). Ориентир — 60 % от табличного КЕО для
        общественных зданий (СН РК 2.04-05-2002*, табл. 5): для залов это {num(day.need, 2)} % при поясе {['I', 'II', 'III'][Number(zone) - 1] ?? zone}.
        Спортивные сооружения из области применения этих норм исключены, поэтому значение служит для проверки решения, а не для сдачи.
      </p>
    </Block>
  );
}

function Glare({ results, norm, hall }: { results: Results; norm: Norm; hall: boolean }) {
  const observers = results.observers;
  const limit = norm.gr;
  const worst = observers.reduce((a, b) => (b.gr > a.gr ? b : a), observers[0]!);
  const over = limit === undefined ? 0 : observers.filter((o) => o.gr > limit).length;
  const worst5 = [...observers].sort((a, b) => b.gr - a.gr).slice(0, 5);
  const tone = limit === undefined ? 'is-info' : results.gr > limit ? 'is-fail' : 'is-pass';
  return (
    <>
      <p className={`sheet-verdict ${tone}`}>
        {limit !== undefined && <Icon name={tone === 'is-fail' ? 'cross' : 'check'} />}
        {limit === undefined
          ? `GR ${num(results.gr)} — выбранная норма слепящее действие не ограничивает`
          : `GR ${num(results.gr)} при пределе ${num(limit)} — ${results.gr > limit ? 'не выполнено' : 'выполнено'}`}
      </p>
      <dl className="sheet-facts">
        <Fact label="Худшая точка" value={`X ${short(worst.x, 1)}, Y ${short(worst.y, 1)} м`} />
        <Fact label="Направление взгляда" value={`${num(worst.azimuth)}°`} />
        <Fact label="Точек выше предела" value={limit === undefined ? '—' : `${over} из ${observers.length}`} />
        <Fact label="Высота глаз" value="1,75 м" />
      </dl>
      <table className="sheet-table is-tight">
        <caption>Пять самых слепящих точек</caption>
        <thead>
          <tr>
            <th scope="col">X, м</th>
            <th scope="col">Y, м</th>
            <th scope="col">GR</th>
            <th scope="col">Взгляд</th>
          </tr>
        </thead>
        <tbody>
          {worst5.map((o, i) => (
            <tr key={i} className={limit !== undefined && o.gr > limit ? 'is-fail' : 'is-pass'}>
              <td>{short(o.x, 1)}</td>
              <td>{short(o.y, 1)}</td>
              <td>{num(o.gr)}</td>
              <td>{num(o.azimuth)}°</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sheet-note">
        GR по CIE 112: игрок стоит в точке площадки, глаза на 1,75 м, взгляд поворачивается через 15° с наклоном 2° вниз. Показатель растёт, когда прожектор
        светит в сторону смотрящего.{' '}
        {hall
          ? 'Классы EN 12193 для залов слепящее действие не ограничивают, а ВСН 1-73 его не нормирует: значение приведено справочно. Ориентир для залов — GR до 50.'
          : 'В руководстве УЕФА предел для игровых полей — 50.'}
      </p>
    </>
  );
}

function ClassTable({ results, current }: { results: Results; current: string }) {
  const families = [...new Set(NORMS.map((n) => n.family))];
  return (
    <table className="sheet-table is-clickable">
      <thead>
        <tr>
          <th scope="col">Класс</th>
          <th scope="col">Eср, лк</th>
          <th scope="col">Eмин/Eср</th>
          <th scope="col">Eв, лк</th>
          <th scope="col">GR</th>
          <th scope="col">Сейчас, лк</th>
          <th scope="col">Сейчас Eмин/Eср</th>
          <th scope="col">Выполнено</th>
        </tr>
      </thead>
      {families.map((family) => (
        <tbody key={family}>
          <tr className="group">
            <th scope="colgroup" colSpan={8}>
              {family}
            </th>
          </tr>
          {NORMS.filter((n) => n.family === family).map((n) => {
            const list = check(n, results);
            const eh = n.grid === 'fifa' ? results.fifa.eh : results.main;
            const failed = list.filter((c) => c.status === 'fail').length;
            const checked = list.filter((c) => c.status !== 'info').length;
            const state = failed === 0 ? 'проходит' : failed === checked ? 'не проходит' : `${checked - failed} из ${checked}`;
            return (
              <tr
                key={n.id}
                className={`is-info${n.id === current ? ' is-current' : ''}`}
                onClick={() => setNorm(n.id)}
                title="Выбрать эту норму"
              >
                <th scope="row">{n.name}</th>
                <td>{n.eh.avg === undefined ? '—' : num(n.eh.avg)}</td>
                <td>{n.eh.u2 === undefined ? '—' : short(n.eh.u2, 2)}</td>
                <td>{n.ev?.avg === undefined ? '—' : num(n.ev.avg)}</td>
                <td>{n.gr === undefined ? '—' : num(n.gr)}</td>
                <td>{num(eh.avg)}</td>
                <td>{short(eh.u2, 2)}</td>
                <td className={failed === 0 ? 'cell-pass' : 'cell-fail'}>{state}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}
